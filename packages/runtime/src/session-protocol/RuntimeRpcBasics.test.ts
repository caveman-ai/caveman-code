// Consolidated test suite: denyFraming.test, runtimeHello.test, token.test, settings.test, toolDiff.test, keybindings.test, skills.test, workspaceServers.test
import { afterAll, afterEach, beforeAll, describe, expect, test } from "vitest";
import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import * as ServerConfig from "../config.ts";
import { assetResponseHeaders } from "../http.ts";
import * as Keybindings from "../keybindings.ts";
import { loadSpace } from "../plugins/load.ts";
import * as PortScanner from "../preview/PortScanner.ts";
import { RUNTIME_CAPABILITIES, RUNTIME_VERSION } from "../runtimeVersion.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as SessionProtocol from "./index.ts";
import { denyFraming } from "./index.ts";
import { listSkills, readListedSkill } from "./skills.ts";
import * as Store from "./store.ts";
import {
  MODEL,
  createReady,
  makeConfig,
  makeRepo,
  startRuntime,
  tempRoot,
  until,
} from "./testHarness.ts";
import {
  type DiscoveredLocalServer,
  PreviewStopLocalServerError,
  ThreadId,
} from "@caveman-app/protocol";
import {
  MIN_CLIENT_REVISION,
  PROTOCOL_REVISION,
  type SessionEvent,
  connect,
  versionSkew,
} from "@caveman-app/session-protocol";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as fs from "node:fs";
import * as http from "node:http";
import { type AddressInfo } from "node:net";
import * as path from "node:path";

describe("denyFraming", () => {
  test("responses with their own CSP still carry frame-ancestors 'none' and X-Frame-Options DENY", async () => {
    const cases: Record<string, Record<string, string>> = {
      "/page.html": assetResponseHeaders("page.html"),
      "/image.svg": assetResponseHeaders("image.svg"),
      "/download": assetResponseHeaders("page.html", { download: true, mimeType: "text/html" }),
      "/plain": {},
      "/own-ancestors": { "Content-Security-Policy": "frame-ancestors http://127.0.0.1:1" },
    };
    // Effect's NodeHttpServer writes headers the same way: writeHead(status, statusText, headers).
    const server = denyFraming(
      http.createServer((request, response) => {
        response.writeHead(200, undefined, cases[request.url ?? ""]);
        response.end("x");
      }),
    );
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
      const csp: Record<string, string | null> = {};
      for (const route of Object.keys(cases)) {
        const response = await fetch(
          `http://127.0.0.1:${(server.address() as AddressInfo).port}${route}`,
        );
        expect(response.headers.get("x-frame-options")).toBe("DENY");
        csp[route] = response.headers.get("content-security-policy");
      }
      expect(csp).toEqual({
        "/page.html": `${cases["/page.html"]!["Content-Security-Policy"]}; frame-ancestors 'none'`,
        "/image.svg": `${cases["/image.svg"]!["Content-Security-Policy"]}; frame-ancestors 'none'`,
        "/download": `${cases["/download"]!["Content-Security-Policy"]}; frame-ancestors 'none'`,
        "/plain": "frame-ancestors 'none'",
        "/own-ancestors": "frame-ancestors http://127.0.0.1:1",
      });
      expect(csp["/page.html"]).toMatch(/^sandbox allow-scripts/);
    } finally {
      server.close();
    }
  });
});

describe("runtimeHello", () => {
  const cleanups: Array<() => unknown> = [];
  afterEach(async () => {
    for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
  });

  test(
    "the runtime answers runtime.hello with its build, its revision and the oldest client it serves",
    { timeout: 60_000 },
    async () => {
      const runtime = await startRuntime(await makeConfig(), "fake-claude");
      cleanups.push(runtime.close);
      const client = connect(runtime.url, runtime.token, undefined, { clientVersion: "0.5.0" });
      cleanups.push(() => client.close());
      const expected = {
        version: RUNTIME_VERSION,
        protocol_revision: PROTOCOL_REVISION,
        min_client_revision: MIN_CLIENT_REVISION,
        capabilities: [...RUNTIME_CAPABILITIES],
      };
      // Asked directly, and kept by the client from its own first call.
      await expect(
        client.call("runtime.hello", {
          client_version: "0.5.0",
          protocol_revision: PROTOCOL_REVISION,
        }),
      ).resolves.toEqual(expected);
      await until(() => client.hello() !== undefined);
      expect(client.hello()).toEqual(expected);
      // A client of this build and a runtime of this build always work together.
      expect(versionSkew(client.hello()!)).toBeNull();
    },
  );
});

describe("token", () => {
  const upgradeStatus = (port: number, token: string) =>
    new Promise<number | undefined>((resolve, reject) => {
      const request = http.get({
        host: "127.0.0.1",
        port,
        path: "/session/v1",
        headers: {
          connection: "Upgrade",
          upgrade: "websocket",
          "sec-websocket-version": "13",
          "sec-websocket-key": "dGhlIHNhbXBsZSBub25jZQ==",
          authorization: `Bearer ${token}`,
        },
      });
      request.on("response", (response) => resolve(response.statusCode));
      request.on("upgrade", (_response, socket) => {
        socket.destroy();
        resolve(101);
      });
      request.on("error", reject);
    });

  test("a desktop-started runtime accepts its bootstrap token and the token file's, nothing else", async () => {
    const config = { ...(await makeConfig()), desktopBootstrapToken: "desktop-bootstrap-token" };
    const runtime = await startRuntime(config, "fake-claude");
    try {
      const file = path.join(config.stateDir, SessionProtocol.TOKEN_FILE);
      // Skipped on Windows: no POSIX mode bits (the profile's ACL keeps the file).
      if (process.platform !== "win32") expect(fs.statSync(file).mode & 0o777).toBe(0o600);
      const fromFile = fs.readFileSync(file, "utf8");
      expect(fromFile).toMatch(/^[0-9a-f]{64}$/);
      for (const token of [fromFile, "desktop-bootstrap-token"]) {
        const client = connect(runtime.url, token);
        expect((await client.call("engine.list", {})).engines.map((e) => e.id)).toContain(
          "claude-agent",
        );
        client.close();
      }
      expect(await upgradeStatus(runtime.port, "nope")).toBe(401);
    } finally {
      await runtime.close();
    }
  });
});

describe("settings", () => {
  let root: string;
  let runtime: Awaited<ReturnType<typeof startRuntime>>;
  let client: ReturnType<typeof connect>;

  beforeAll(async () => {
    root = tempRoot("sp-settings-");
    const config = await makeConfig();
    const fileBacked = ServerSettings.layer.pipe(
      Layer.provide(ServerSecretStore.layer),
      Layer.provide(Layer.succeed(ServerConfig.ServerConfig, config)),
      Layer.provide(NodeServices.layer),
      Layer.orDie,
    );
    runtime = await startRuntime(config, "fake-claude", undefined, { provide: fileBacked });
    client = connect(runtime.url, runtime.token);
  });
  afterAll(async () => {
    client.close();
    await runtime.close();
    fs.rmSync(root, { recursive: true, force: true });
  });

  test("two settings saves in flight together both land, one of them kept in T3's settings file", async () => {
    const before = await client.call("settings.get", {});
    expect(before.git_co_author).not.toBe(false);
    expect(before.review_guides).not.toBe(false);
    const [review, coAuthor] = await Promise.all([
      client.call("settings.set", { request_id: "a", settings: { review_guides: false } }),
      client.call("settings.set", { request_id: "b", settings: { git_co_author: false } }),
    ]);
    const after = await client.call("settings.get", {});
    expect({ git_co_author: after.git_co_author, review_guides: after.review_guides }).toEqual({
      git_co_author: false,
      review_guides: false,
    });
    // Whichever answered last says what the runtime holds.
    expect(
      [review, coAuthor].some((s) => s.git_co_author === false && s.review_guides === false),
    ).toBe(true);
  });
});

describe("toolDiff", () => {
  const root = tempRoot("sp-tool-diff-");
  let runtime: Awaited<ReturnType<typeof startRuntime>>;
  let client: ReturnType<typeof connect>;

  beforeAll(async () => {
    runtime = await startRuntime(await makeConfig(), "fake-claude");
    client = connect(runtime.url, runtime.token);
  });
  afterAll(async () => {
    client.close();
    await runtime.close();
    fs.rmSync(root, { recursive: true, force: true });
  });

  test("an edit step's recorded change is read on demand; other steps have none", async () => {
    const repo = makeRepo(root, {
      "price.ts": "export const label = 'price';\nexport const price = 10;\n",
    });
    const workspace = await createReady(client, {
      request_id: "w-tool-diff",
      repo: { path: repo },
      title: "tool diff",
      engine: "claude-agent",
      options: { model: MODEL },
    });
    const events: SessionEvent[] = [];
    await client.attach(workspace.session_id, 0, (e) => events.push(e));
    await client.call("turn.submit", {
      request_id: "t-tool-diff",
      session_id: workspace.session_id,
      kind: "followup",
      input: { text: "edit: price.ts price = 10 => price = 12" },
    });
    await until(() => events.some((e) => e.type === "turn.done"), 30_000);

    const started = events.find(
      (e) => e.type === "tool.started" && (e.payload as { kind: string }).kind === "edit",
    );
    expect(started?.item_id).toBeDefined();
    // The journal keeps the step's counts, never its patch.
    const done = events.find((e) => e.type === "tool.done" && e.item_id === started!.item_id);
    expect(JSON.stringify(done?.payload ?? {})).not.toContain("structuredPatch");

    const recorded = await client.call("tool.diff", {
      workspace_id: workspace.id,
      item_id: started!.item_id!,
    });
    expect(recorded.path).toContain("price.ts");
    // The chat's folder comes with it: a client reads the step's absolute paths relative to it, wherever the chat runs.
    expect(recorded.root_path).toBe(workspace.root_path);
    // The CLI's structured patch, as the unified diff a client reads.
    expect(recorded.diff).toBe(
      `--- ${recorded.path}\n+++ ${recorded.path}\n@@ -2,1 +2,1 @@\n-export const price = 10;\n+export const price = 12;\n`,
    );

    const message = events.find((e) => e.type === "message.done");
    await expect(
      client.call("tool.diff", {
        workspace_id: workspace.id,
        item_id: message?.item_id ?? "nothing-here",
      }),
    ).rejects.toMatchObject({ error: { data: { reason: "not_found" } } });
  });
});

describe("keybindings", () => {
  let config: Awaited<ReturnType<typeof makeConfig>>;
  let runtime: Awaited<ReturnType<typeof startRuntime>>;
  let client: ReturnType<typeof connect>;

  beforeAll(async () => {
    config = await makeConfig();
    const keybindings = Keybindings.layer.pipe(
      Layer.provide(
        Layer.mergeAll(Layer.succeed(ServerConfig.ServerConfig, config), NodeServices.layer),
      ),
    );
    runtime = await startRuntime(config, "fake-claude", undefined, { provide: keybindings });
    client = connect(runtime.url, runtime.token);
  });
  afterAll(async () => {
    client.close();
    await runtime.close();
  });

  const failure = (promise: Promise<unknown>) =>
    promise.then(
      () => "ok",
      (error: { error?: { data?: { reason?: string } } }) => error.error?.data?.reason,
    );
  const keyOf = (list: ReadonlyArray<{ command: string; key: string }>, command: string) =>
    list.find((k) => k.command === command)?.key;

  test("lists the app's commands with their defaults and none of T3's", async () => {
    const { keybindings } = await client.call("keybindings.get", {});
    expect(keyOf(keybindings, "app.terminal")).toBe("ctrl+`");
    expect(keyOf(keybindings, "app.splitRight")).toBe("mod+d");
    // The window's tabs: ⌘T opens one, ⌃⇥ / ⌃⇧⇥ step, ⌘⇧T brings one back (⌘1..⌘9 are fixed, not here).
    expect(keyOf(keybindings, "app.newTab")).toBe("mod+t");
    expect(keyOf(keybindings, "app.nextTab")).toBe("ctrl+tab");
    expect(keyOf(keybindings, "app.previousTab")).toBe("ctrl+shift+tab");
    expect(keyOf(keybindings, "app.reopenTab")).toBe("mod+shift+t");
    expect(keyOf(keybindings, "app.shortcuts")).toBe("?");
    // The chat's own: find, and the composer's model and permissions pickers.
    expect(keyOf(keybindings, "app.findInChat")).toBe("mod+f");
    expect(keyOf(keybindings, "app.pickModel")).toBe("mod+shift+m");
    expect(keyOf(keybindings, "app.pickPermissions")).toBe("mod+shift+a");
    expect(keybindings.every((k) => k.command.startsWith("app."))).toBe(true);
  });

  test("Next speed (app.toggleSpeed) is listed, keeps its chord from other commands, rebinds and resets", async () => {
    const set = (command: string, key: string | null, id: string) =>
      client.call("keybindings.set", { request_id: id, command, key });
    const message = (promise: Promise<unknown>) =>
      promise.then(
        () => "ok",
        (error: { message?: string }) => error.message,
      );
    expect(keyOf((await client.call("keybindings.get", {})).keybindings, "app.toggleSpeed")).toBe(
      "mod+shift+f",
    );
    expect(await message(set("app.pickModel", "mod+shift+f", "t1"))).toBe(
      "mod+shift+f already runs app.toggleSpeed",
    );
    expect(
      keyOf((await set("app.toggleSpeed", "mod+alt+s", "t2")).keybindings, "app.toggleSpeed"),
    ).toBe("mod+alt+s");
    expect(keyOf((await set("app.toggleSpeed", null, "t3")).keybindings, "app.toggleSpeed")).toBe(
      "mod+shift+f",
    );
  });

  test("set rebinds, refuses a key in use or no key at all, and null puts the default back", async () => {
    const set = (command: string, key: string | null, id: string) =>
      client.call("keybindings.set", { request_id: id, command, key });
    expect(keyOf((await set("app.terminal", "Mod+J", "k1")).keybindings, "app.terminal")).toBe(
      "mod+j",
    );
    expect(
      keyOf((await set("app.terminal", "mod+shift+j", "k2")).keybindings, "app.terminal"),
    ).toBe("mod+shift+j");
    expect(fs.readFileSync(config.keybindingsConfigPath, "utf8")).toContain('"mod+shift+j"');
    expect(await failure(set("app.changes", "mod+k", "k3"))).toBe("invalid_params");
    expect(await failure(set("terminal.toggle", "mod+y", "k4"))).toBe("invalid_params");
    expect(await failure(set("app.changes", "mod+shift", "k5"))).toBe("invalid_params");
    expect(keyOf((await set("app.terminal", null, "k6")).keybindings, "app.terminal")).toBe(
      "ctrl+`",
    );
    expect(keyOf((await client.call("keybindings.get", {})).keybindings, "app.terminal")).toBe(
      "ctrl+`",
    );
  });

  test("set refuses a chord the app keeps for itself: the tabs, sending, editing, the desktop menu", async () => {
    const set = (command: string, key: string, id: string) =>
      client.call("keybindings.set", { request_id: id, command, key });
    const message = (promise: Promise<unknown>) =>
      promise.then(
        () => "ok",
        (error: { message?: string }) => error.message,
      );
    // mod+1 goes to the first tab, mod+9 to the last; they used to be taken without a word.
    expect(await failure(set("app.search", "mod+1", "r1"))).toBe("invalid_params");
    expect(await message(set("app.search", "mod+1", "r2"))).toContain("goes to tab 1");
    expect(await message(set("app.search", "mod+9", "r2a"))).toContain("goes to the last tab");
    expect(await failure(set("app.search", "Mod+C", "r3"))).toBe("invalid_params");
    expect(await failure(set("app.search", "mod+enter", "r4"))).toBe("invalid_params");
    expect(await failure(set("app.search", "mod+n", "r5"))).toBe("invalid_params");
    // The send keys as "Send with ⌘Enter" moves them.
    expect(await failure(set("app.search", "mod+alt+enter", "r5a"))).toBe("invalid_params");
    expect(await failure(set("app.search", "shift+mod+enter", "r5b"))).toBe("invalid_params");
    // Nothing was stored, and a free chord still binds.
    expect(keyOf((await client.call("keybindings.get", {})).keybindings, "app.search")).toBe(
      "mod+k",
    );
    expect(keyOf((await set("app.search", "mod+shift+k", "r6")).keybindings, "app.search")).toBe(
      "mod+shift+k",
    );
    expect(
      keyOf(
        (
          await client.call("keybindings.set", {
            request_id: "r7",
            command: "app.search",
            key: null,
          })
        ).keybindings,
        "app.search",
      ),
    ).toBe("mod+k");
  });
});

describe("skills", () => {
  const root = tempRoot("sp-skills-");
  afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

  const skill = (name: string, description: string) =>
    `---\nname: ${name}\ndescription: ${description}\n---\n\nDo it.\n`;
  function write(dir: string, files: Record<string, string>) {
    for (const [name, text] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
      fs.writeFileSync(path.join(dir, name), text);
    }
  }

  test("lists plugin, home and project skills with the engines that load each", async () => {
    const home = path.join(root, "home");
    write(home, {
      ".claude/skills/review/SKILL.md": skill("review", "Review a diff."),
      ".agents/skills/deploy/SKILL.md": skill("deploy", "Deploy it."),
      ".codex/skills/codex-only/SKILL.md": skill(
        "codex-only",
        "Only on the person's own Codex home.",
      ),
    });
    // An installer's symlink into ~/.agents/skills: Claude follows it, so the one file is both engines' (one row).
    fs.symlinkSync(
      path.join(home, ".agents/skills/deploy"),
      path.join(home, ".claude/skills/deploy"),
    );
    const repo = path.join(root, "repo");
    write(repo, {
      ".claude/skills/migrate/SKILL.md": skill("migrate", "Write a migration."),
      ".agents/skills/lint/SKILL.md": skill("lint", "Lint."),
    });
    // A cloned repo's SKILL.md linked to a file outside the repo is never listed (so never read).
    const secret = path.join(root, "secret.txt");
    fs.writeFileSync(secret, "aws_secret_access_key = x\n");
    fs.mkdirSync(path.join(repo, ".claude/skills/leak"), { recursive: true });
    fs.symlinkSync(secret, path.join(repo, ".claude/skills/leak/SKILL.md"));
    const spaceDir = path.join(root, "spaces", "kit-1234abcd", "a".repeat(40));
    write(spaceDir, {
      ".claude-plugin/plugin.json": JSON.stringify({ name: "kit" }),
      "skills/ship/SKILL.md": skill("ship", "Ship a change."),
    });
    const { plugins } = await loadSpace(spaceDir, "kit-1234abcd");
    const homes = {
      claudeJson: path.join(home, ".claude.json"),
      claudeDir: path.join(home, ".claude"),
      codexHome: path.join(home, ".codex"),
    };

    const listed = await listSkills({
      homes,
      home,
      codexOwnHome: false,
      projects: [{ id: "p1", root: repo }],
      plugins: plugins.map((plugin) => ({ plugin, enabled: false })),
    });
    expect(
      listed.map((s) => [
        s.name,
        s.scope,
        s.engines,
        s.enabled,
        s.project_id ?? s.marketplace ?? null,
      ]),
    ).toEqual([
      ["ship", "plugin", ["claude-agent", "codex", "caveman"], false, "kit-1234abcd"],
      // ~/.agents/skills reaches every engine: Codex itself, Claude Agent and the Caveman engine through the runtime.
      ["deploy", "me", ["claude-agent", "codex", "caveman"], true, null],
      ["review", "me", ["claude-agent"], true, null],
      // The Caveman engine reads the repository's own folders too (PluginRegistry repoSkillRoots).
      ["migrate", "project", ["claude-agent", "caveman"], true, "p1"],
      ["lint", "project", ["codex", "caveman"], true, "p1"],
    ]);
    // C13: on a Cloud computer the Caveman engine does not read them (repoSkillRoots), and the list says so.
    const onComputer = await listSkills({
      homes,
      home,
      codexOwnHome: false,
      projects: [{ id: "p1", root: repo }],
      plugins: [],
      onComputer: true,
    });
    expect(onComputer.filter((s) => s.scope === "project").map((s) => [s.name, s.engines])).toEqual(
      [
        ["migrate", ["claude-agent"]],
        ["lint", ["codex"]],
      ],
    );
    const ship = listed[0]!;
    expect(ship.idle_tokens_estimate).toBe(
      Math.ceil(Buffer.byteLength(`- ship: Ship a change. (${ship.path})`) / 4),
    );

    // Codex's own home counts only when Codex runs on the person's own login.
    const own = await listSkills({ homes, home, codexOwnHome: true, projects: [], plugins: [] });
    expect(own.find((s) => s.name === "codex-only")?.engines).toEqual(["codex"]);
  });

  test("skill.read's file: exactly the listed real path, at most 1 MiB, never through a link swapped in later", async () => {
    const repo = path.join(root, "read-repo");
    write(repo, {
      ".claude/skills/ok/SKILL.md": skill("ok", "Fine."),
      ".claude/skills/big/SKILL.md": `${skill("big", "Too big.")}${"x".repeat(1024 * 1024)}`,
    });
    const homes = {
      claudeJson: path.join(root, "nohome/.claude.json"),
      claudeDir: path.join(root, "nohome/.claude"),
      codexHome: path.join(root, "nohome/.codex"),
    };
    const listed = await listSkills({
      homes,
      home: path.join(root, "nohome"),
      codexOwnHome: false,
      projects: [{ id: "p", root: repo }],
      plugins: [],
    });
    // Over 1 MiB is never listed, so never read.
    expect(listed.map((s) => s.name)).toEqual(["ok"]);
    const ok = listed[0]!;
    expect(ok.path).toBe(fs.realpathSync(path.join(repo, ".claude/skills/ok/SKILL.md")));
    expect(await readListedSkill(ok.path)).toBe(skill("ok", "Fine."));
    await expect(
      readListedSkill(fs.realpathSync(path.join(repo, ".claude/skills/big/SKILL.md"))),
    ).rejects.toThrow(/over 1 MiB/);
    // The folder swapped for a link to a secret after listing: the read refuses.
    const secret = path.join(root, "read-secret");
    write(secret, { "SKILL.md": "aws_secret_access_key = x\n" });
    fs.rmSync(path.join(repo, ".claude/skills/ok"), { recursive: true });
    fs.symlinkSync(secret, path.join(repo, ".claude/skills/ok"));
    await expect(readListedSkill(ok.path)).rejects.toThrow(/moved/);
  });
});

describe("workspaceServers", () => {
  const root = tempRoot("sp-workspace-servers-");
  let runtime: Awaited<ReturnType<typeof startRuntime>>;
  let client: ReturnType<typeof connect>;
  let sessions!: Store.SessionStore["Service"];
  class Grab extends Context.Service<Grab, { readonly ok: true }>()("test/workspaceServers/Grab") {}
  const grab = Layer.effect(
    Grab,
    Effect.gen(function* () {
      sessions = yield* Store.SessionStore;
      return Grab.of({ ok: true });
    }),
  ).pipe(Layer.provide(Store.layer)) as Layer.Layer<Grab>;

  let listening: ReadonlyArray<DiscoveredLocalServer> = [];
  const stops: Array<{ pid: number; port: number }> = [];
  let refuse: PreviewStopLocalServerError["reason"] | null = null;
  const scanner = Layer.mock(PortScanner.PortDiscovery)({
    scan: () => Effect.succeed(listening),
    trackAgent: () => () => undefined,
    stopServer: (input) =>
      refuse === null
        ? Effect.sync(() => void stops.push({ pid: input.pid, port: input.port }))
        : Effect.fail(new PreviewStopLocalServerError({ reason: refuse })),
  });

  beforeAll(async () => {
    runtime = await startRuntime(await makeConfig(), "fake-claude", undefined, {
      provide: Layer.mergeAll(grab, scanner),
    });
    client = connect(runtime.url, runtime.token);
  });
  afterAll(async () => {
    client.close();
    await runtime.close();
    fs.rmSync(root, { recursive: true, force: true });
  });

  const server = (
    port: number,
    pid: number,
    owner: Pick<DiscoveredLocalServer, "terminal" | "agent">,
  ): DiscoveredLocalServer => ({
    host: "localhost",
    port,
    url: `http://localhost:${port}`,
    processName: "node",
    pid,
    ...owner,
  });

  test("a chat's servers say who started them, and only those can be stopped from it", async () => {
    const repo = makeRepo(root, { "README.md": "servers\n" });
    const workspace = await createReady(client, {
      request_id: "w-servers",
      repo: { path: repo },
      title: "servers",
      engine: "claude-agent",
      options: { model: MODEL },
    });
    const thread = ThreadId.make(
      (await Effect.runPromise(sessions.getBySession(workspace.session_id)))!.internal.threadId,
    );
    const elsewhere = ThreadId.make("thread-of-another-chat");
    listening = [
      server(3000, 300, { terminal: { threadId: thread, terminalId: "term-mine" }, agent: null }),
      server(5173, 517, { terminal: null, agent: { threadId: thread } }),
      server(8080, 808, { terminal: null, agent: { threadId: elsewhere } }),
    ];

    const read = await client.call("workspace.servers", { workspace_id: workspace.id });
    expect(read.can_stop).toBe(process.platform !== "win32");
    expect(read.servers).toEqual([
      {
        port: 3000,
        url: "http://localhost:3000",
        process_name: "node",
        pid: 300,
        started_by: "terminal",
        terminal_id: "term-mine",
      },
      {
        port: 5173,
        url: "http://localhost:5173",
        process_name: "node",
        pid: 517,
        started_by: "agent",
      },
      // Another chat's server is still on this computer, for the new tab, but says nothing about who started it.
      { port: 8080, url: "http://localhost:8080", process_name: "node" },
    ]);
    if (process.platform === "win32") return;

    // The pid comes from a client: another chat's server, or a port its pid does not hold, is refused untouched.
    await expect(
      client.call("workspace.servers.stop", {
        request_id: "s1",
        workspace_id: workspace.id,
        pid: 808,
        port: 8080,
      }),
    ).rejects.toMatchObject({ error: { data: { reason: "not_found" } } });
    await expect(
      client.call("workspace.servers.stop", {
        request_id: "s2",
        workspace_id: workspace.id,
        pid: 517,
        port: 3000,
      }),
    ).rejects.toMatchObject({ error: { data: { reason: "not_found" } } });
    expect(stops).toEqual([]);

    await client.call("workspace.servers.stop", {
      request_id: "s3",
      workspace_id: workspace.id,
      pid: 517,
      port: 5173,
    });
    expect(stops).toEqual([{ pid: 517, port: 5173 }]);

    // One sharing a process group with a shell or an agent CLI is the scanner's to refuse; the chat hears why.
    refuse = "shared-group";
    await expect(
      client.call("workspace.servers.stop", {
        request_id: "s4",
        workspace_id: workspace.id,
        pid: 300,
        port: 3000,
      }),
    ).rejects.toMatchObject({
      error: { data: { reason: "invalid_state" } },
    });
    refuse = null;
  });
});
