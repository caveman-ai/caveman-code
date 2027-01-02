// Consolidated test suite: clientToken.test, hosted.test, pin.test, engineSignins.test, heartbeatRepos.test, profileSync.test
import { afterEach, describe, expect, it, test } from "vitest";
import { spaceIdFor } from "../plugins/spaces.ts";
import { makeAccountStore } from "../session-protocol/account.ts";
import { type AccountSession, type AccountStore } from "./account.ts";
import { DESKTOP_TOKEN_ROUTE, desktopTokenOf, relayUrlOf } from "./clientToken.ts";
import { FollowedLogins, followedLogins, toolsLoginFiles } from "./engineLogins.ts";
import {
  enginesSignedIn,
  followedLogin,
  loginsFrom,
  onEnginesChanged,
  setEnginesSignedIn,
  setFollowedLogin,
} from "./engineSignins.ts";
import { MAX_HEARTBEAT_REPOS, heartbeatRepos, repoHash } from "./heartbeatRepos.ts";
import {
  HOSTED_CLOUD,
  cloudGateway,
  creditsFit,
  creditsGatewayFor,
  onCavemanHost,
  serviceOrigin,
} from "./hosted.ts";
import { KEY_FILE, RECORD_FILE, pinAllows, pinnedCloud, readIdentity } from "./identity.ts";
import { type Profile } from "./profile.ts";
import { type LocalItem, heldItem, itemsOf, keyOf } from "./profileMerge.ts";
import { blockedHere, withHeldSpaces } from "./profileSync.ts";
import { CREDITS_GATEWAY_URL } from "@caveman-app/provider-caveman/server";
import * as Effect from "effect/Effect";
import { generateKeyPairSync, randomUUID } from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

describe("clientToken", () => {
  const jwtish = (exp: number) =>
    `${Buffer.from(JSON.stringify({ exp })).toString("base64url")}.sig`;

  describe("cloud.client_token: the desktop's narrowed token (security review L4, C1's mint)", () => {
    const session = {
      cloud_url: "https://cloud.test",
      access_token: jwtish(Date.now() / 1000 + 900),
      refresh_token: "refresh-secret",
    };
    const store = (): AccountStore => {
      let kept: AccountSession | undefined = session;
      return { load: async () => kept, save: async (next) => void (kept = next) };
    };
    const answering = (
      status: number,
      body: unknown,
      seen: Array<{ url: string; method: string | undefined; auth: string | null; body: unknown }>,
    ) =>
      (async (url: string, init: RequestInit) => {
        seen.push({
          url,
          method: init.method,
          auth: new Headers(init.headers).get("authorization"),
          body: init.body === undefined ? undefined : JSON.parse(String(init.body)),
        });
        return new Response(JSON.stringify(body), {
          status,
          headers: { "content-type": "application/json" },
        });
      }) as typeof fetch;

    it("asks Cloud's mint with the sign-in's bearer and hands out the minted token, never the sign-in's own", async () => {
      const seen: Array<{
        url: string;
        method: string | undefined;
        auth: string | null;
        body: unknown;
      }> = [];
      const now = Date.now();
      const out = await desktopTokenOf(
        store(),
        session,
        now,
        answering(
          200,
          { token: "cvdt_narrow", expires_at: new Date(now + 3_600_000).toISOString() },
          seen,
        ),
      );
      expect(out).toEqual({
        token: "cvdt_narrow",
        expires_at: new Date(now + 3_600_000).toISOString(),
        api_url: "https://cloud.test",
        relay_url: "wss://cloud.test/relay/v1/runtimes",
      });
      expect(JSON.stringify(out)).not.toContain(session.access_token);
      expect(JSON.stringify(out)).not.toContain("refresh-secret");
      expect(seen).toEqual([
        {
          url: `https://cloud.test${DESKTOP_TOKEN_ROUTE}`,
          method: "POST",
          auth: `Bearer ${session.access_token}`,
          body: {},
        },
      ]);
      expect(DESKTOP_TOKEN_ROUTE).toBe("/api/v1/code/desktop-token");
      // A longer expiry than an hour is cut to one.
      const long = await desktopTokenOf(
        store(),
        session,
        now,
        answering(
          200,
          { token: "cvdt_long", expires_at: new Date(now + 5 * 3_600_000).toISOString() },
          [],
        ),
      );
      expect(Date.parse(long.expires_at)).toBe(now + 3_600_000);
    });

    it("never falls back to the sign-in's access token: a missing route, a refusal or no token fails", async () => {
      await expect(
        desktopTokenOf(
          store(),
          session,
          Date.now(),
          answering(404, { error: { code: "cave_not_found", message: "no route" } }, []),
        ),
      ).rejects.toThrow();
      await expect(
        desktopTokenOf(
          store(),
          session,
          Date.now(),
          answering(503, { error: { code: "cave_unavailable", message: "down" } }, []),
        ),
      ).rejects.toThrow();
      await expect(
        desktopTokenOf(store(), session, Date.now(), answering(200, { nothing: true }, [])),
      ).rejects.toThrow();
      await expect(
        desktopTokenOf(
          store(),
          session,
          Date.now(),
          answering(200, { token: "cvdt_x", expires_at: "soon" }, []),
        ),
      ).rejects.toThrow();
      expect(relayUrlOf("http://127.0.0.1:8080")).toBe("ws://127.0.0.1:8080/relay/v1/runtimes");
    });
  });
});

describe("hosted", () => {
  const OWN = "https://app.customer.example";

  test("the hosted Cloud keeps Caveman's gateway; another Cloud only the one its grant named", () => {
    expect(cloudGateway({ cloud_url: HOSTED_CLOUD })).toBe(CREDITS_GATEWAY_URL);
    expect(
      cloudGateway({ cloud_url: HOSTED_CLOUD, gateway_url: "https://gateway.elsewhere.example" }),
    ).toBe(CREDITS_GATEWAY_URL);
    expect(cloudGateway({ cloud_url: OWN, gateway_url: "https://gateway.customer.example" })).toBe(
      "https://gateway.customer.example",
    );
    expect(cloudGateway({ cloud_url: OWN })).toBeUndefined();
    // A credits key keeps no gateway for the hosted Cloud (stored as before) and its own Cloud's otherwise.
    expect(creditsGatewayFor({ cloud_url: HOSTED_CLOUD })).toBeUndefined();
    expect(
      creditsGatewayFor({ cloud_url: OWN, gateway_url: "https://gateway.customer.example" }),
    ).toBe("https://gateway.customer.example");
  });

  test("a held credits key fits only the Cloud that would mint it", () => {
    const own = { cloud_url: OWN, gateway_url: "https://gateway.customer.example" };
    expect(creditsFit({}, { cloud_url: HOSTED_CLOUD })).toBe(true);
    expect(creditsFit({ gateway: "https://gateway.customer.example" }, own)).toBe(true);
    // The hosted Cloud's key on a company's Cloud, and the reverse.
    expect(creditsFit({}, own)).toBe(false);
    expect(
      creditsFit({ gateway: "https://gateway.customer.example" }, { cloud_url: HOSTED_CLOUD }),
    ).toBe(false);
    expect(creditsFit({ gateway: "https://gateway.other.example" }, own)).toBe(false);
  });

  test("a Cloud's gateway is an http(s) origin, and a Caveman host only for Caveman's own Cloud", () => {
    expect(serviceOrigin(OWN, "https://gateway.customer.example")).toBe(
      "https://gateway.customer.example",
    );
    expect(serviceOrigin(OWN, "https://gateway.customer.example/")).toBe(
      "https://gateway.customer.example",
    );
    expect(serviceOrigin("http://127.0.0.1:3000", "http://127.0.0.1:8787")).toBe(
      "http://127.0.0.1:8787",
    );
    for (const bad of [
      undefined,
      "",
      42,
      "ftp://gateway.customer.example",
      "https://user:pw@gateway.customer.example",
      "https://gateway.customer.example/v1",
      "https://gateway.customer.example?x=1",
      "not a url",
    ]) {
      expect(serviceOrigin(OWN, bad)).toBeUndefined();
    }
    // A company install that left its gateway pointed at ours: not taken.
    expect(serviceOrigin(OWN, "https://gateway.caveman.so")).toBeUndefined();
    expect(serviceOrigin(OWN, "https://caveman.so")).toBeUndefined();
    expect(serviceOrigin(HOSTED_CLOUD, "https://gateway.caveman.so")).toBe(
      "https://gateway.caveman.so",
    );
    expect([
      onCavemanHost("https://api.caveman.so/x"),
      onCavemanHost("https://caveman.so"),
      onCavemanHost("https://notcaveman.so"),
      onCavemanHost("https://caveman.so.example"),
    ]).toEqual([true, true, false, false]);
  });
});

describe("pin", () => {
  const saved = {
    pin: process.env.CAVEMAN_CLOUD_URL,
    tools: process.env.CAVEMAN_RUNTIME_TOOLS_ADDRESS,
  };
  afterEach(() => {
    for (const [name, value] of [
      ["CAVEMAN_CLOUD_URL", saved.pin],
      ["CAVEMAN_RUNTIME_TOOLS_ADDRESS", saved.tools],
    ] as const) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });

  const enrolledWith = (cloudUrl: string) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "caveman-pin-"));
    const { privateKey } = generateKeyPairSync("ed25519");
    fs.writeFileSync(path.join(dir, KEY_FILE), privateKey.export({ format: "pem", type: "pkcs8" }));
    fs.writeFileSync(
      path.join(dir, RECORD_FILE),
      JSON.stringify({
        cloud_url: cloudUrl,
        runtime_id: randomUUID(),
        organization_id: randomUUID(),
        computer_id: randomUUID(),
      }),
    );
    return dir;
  };

  test("the pin is an origin, or the raw value when it is none, and never on a Cloud computer", () => {
    expect(pinnedCloud({})).toBeUndefined();
    expect(pinnedCloud({ CAVEMAN_CLOUD_URL: "  " })).toBeUndefined();
    expect(pinnedCloud({ CAVEMAN_CLOUD_URL: "https://app.customer.example/" })).toEqual({
      cloudUrl: "https://app.customer.example",
      valid: true,
    });
    expect(pinnedCloud({ CAVEMAN_CLOUD_URL: "http://app.customer.example" })).toEqual({
      cloudUrl: "http://app.customer.example",
      valid: false,
    });
    expect(
      pinnedCloud({
        CAVEMAN_CLOUD_URL: "https://app.customer.example",
        CAVEMAN_RUNTIME_TOOLS_ADDRESS: "/run/tools.sock",
      }),
    ).toBeUndefined();
    expect(pinAllows(HOSTED_CLOUD, undefined)).toBe(true);
    expect(pinAllows(HOSTED_CLOUD, { cloudUrl: "https://app.customer.example", valid: true })).toBe(
      false,
    );
    // A pin that is no Cloud URL allows no Cloud at all.
    expect(
      pinAllows("https://app.customer.example", { cloudUrl: "app.customer.example", valid: false }),
    ).toBe(false);
  });

  test("an enrollment and a sign-in kept for another Cloud read as none under the pin", async () => {
    const hosted = enrolledWith(HOSTED_CLOUD);
    expect(readIdentity(hosted)?.cloudUrl).toBe(HOSTED_CLOUD);
    const store = await Effect.runPromise(makeAccountStore);
    await store.save({ cloud_url: HOSTED_CLOUD, access_token: "cave_access_hosted_0123456789" });

    process.env.CAVEMAN_CLOUD_URL = "https://app.customer.example";
    expect(readIdentity(hosted)).toBeUndefined();
    expect(await store.load()).toBeUndefined();
    expect(readIdentity(enrolledWith("https://app.customer.example"))?.cloudUrl).toBe(
      "https://app.customer.example",
    );
    await store.save({
      cloud_url: "https://app.customer.example",
      access_token: "cave_access_own_0123456789",
    });
    expect((await store.load())?.cloud_url).toBe("https://app.customer.example");

    // The pin gone, what was kept for the hosted Cloud is as it was.
    delete process.env.CAVEMAN_CLOUD_URL;
    expect(readIdentity(hosted)?.cloudUrl).toBe(HOSTED_CLOUD);
  });
});

describe("engineSignins", () => {
  afterEach(() => {
    setEnginesSignedIn(undefined);
    setFollowedLogin(undefined);
    onEnginesChanged(() => {});
  });

  test("the heartbeat's engines are a sorted set, unknown until first said, and only a change wakes the heartbeat", () => {
    let beats = 0;
    onEnginesChanged(() => beats++);
    expect(enginesSignedIn()).toBeUndefined();
    setEnginesSignedIn(["codex", "claude", "codex"]);
    expect(enginesSignedIn()).toEqual(["claude", "codex"]);
    setEnginesSignedIn(["claude", "codex"]);
    expect(beats).toBe(1);
    setEnginesSignedIn([]);
    expect(enginesSignedIn()).toEqual([]);
    expect(beats).toBe(2);
  });

  test("a sign-in that follows the person counts once the code that keeps it says so", async () => {
    // engineLogins.ts holds none off a Cloud computer.
    expect(await followedLogin("claude-agent")).toBe(false);
    setFollowedLogin(async (engine) => engine === "codex");
    expect(await followedLogin("codex")).toBe(true);
    expect(await followedLogin("claude-agent")).toBe(false);
  });

  test("an engine counts when its CLI says it is signed in here, when the runtime holds its vault key, or when a sign-in follows the person", async () => {
    const none = () => false;
    expect(await loginsFrom([], none)).toEqual([]);
    // The CLI's own word: installed and authenticated. Not installed, or signed out, is not a login.
    expect(
      await loginsFrom(
        [
          { engine: "claude-agent", installed: true, authenticated: true },
          { engine: "codex", installed: true, authenticated: false },
        ],
        none,
      ),
    ).toEqual(["claude"]);
    expect(
      await loginsFrom([{ engine: "claude-agent", installed: false, authenticated: true }], none),
    ).toEqual([]);
    // Another engine's login (Cursor, OpenCode) is not one of these.
    expect(
      await loginsFrom([{ engine: "opencode", installed: true, authenticated: true }], none),
    ).toEqual([]);
    // The person's vault key for Codex, held for a chat here.
    expect(await loginsFrom([], (engine) => engine === "codex")).toEqual(["codex"]);
    // A sign-in made on another of their computers; a check that fails counts as none.
    setFollowedLogin(async (engine) => engine === "claude-agent");
    expect(await loginsFrom([], none)).toEqual(["claude"]);
    setFollowedLogin(async () => {
      throw new Error("Cloud unreachable");
    });
    expect(await loginsFrom([], none)).toEqual([]);
  });

  test("a sign-in Cloud says follows the person counts on this computer through engineLogins.ts, without a stand-in", async () => {
    const none = () => false;
    // The runtime's own followed sign-ins, joined to a Cloud that lists a ready Codex sign-in for this person.
    const logins = new FollowedLogins();
    setFollowedLogin((engine) => logins.hasLogin(engine));
    expect(await loginsFrom([], none)).toEqual([]);
    const cloud = {
      list: async () => [
        { engine: "codex", status: "ready" },
        { engine: "claude", status: "revoked" },
      ],
      lanes: async () => ({ followed: [] }),
      get: async () => undefined,
      refresh: async () => Promise.reject(new Error("unused")),
      put: async () => ({ version: 1 }),
      remove: async () => undefined,
    };
    logins.connect({
      cloud,
      files: toolsLoginFiles(undefined),
      paths: { claude: async () => "/nowhere/claude", codex: async () => "/nowhere/codex" },
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(await loginsFrom([], none)).toEqual(["codex"]);
    // By default the heartbeat asks the runtime's own instance, which holds none off a Cloud computer.
    setFollowedLogin(undefined);
    expect(followedLogins.connected).toBe(false);
    expect(await loginsFrom([], none)).toEqual([]);
  });
});

describe("heartbeatRepos", () => {
  describe("repoHash", () => {
    // The same vectors as Caveman Cloud runtime_repos_test.go TestGitHubRepoHash: Cloud hashes "github.com/<owner>/<name>".
    it("hashes every spelling of a GitHub remote as Cloud hashes its owner/name", () => {
      const widgets = "f60ecdb16e5e8e829d8346f19a25e2304ed38ace98f1c958ce4fd3792c2e8126";
      for (const remote of [
        "https://github.com/acme/widgets.git",
        "git@github.com:Acme/Widgets.git",
        "ssh://git@github.com/acme/widgets",
        "https://user:token@github.com/acme/widgets/",
        "https://github.com:443/acme/widgets",
      ])
        expect(repoHash(remote), remote).toBe(widgets);
      expect(repoHash("https://github.com/octocat/Hello-World")).toBe(
        "409d4eb48c9806c1dbc355a97835e651c55d946bc0e9d226c55cb47d68a13596",
      );
    });
    it("hashes nothing that is not a host and a repository path", () => {
      for (const remote of [
        "/Users/me/code/web",
        "file:///Users/me/code/web",
        "C:\\code\\web",
        "",
        "web",
      ])
        expect(repoHash(remote), remote).toBeUndefined();
    });
    it("hashes only GitHub remotes: Cloud matches nothing else, so a Mac's other checkouts are never named to it", () => {
      for (const remote of [
        "https://gitlab.com/acme/widgets.git",
        "git@gitlab.com:acme/widgets.git",
        "https://git.internal.acme.dev/team/widgets",
        "ssh://git@bitbucket.org/acme/widgets",
      ])
        expect(repoHash(remote), remote).toBeUndefined();
    });
  });

  describe("heartbeatRepos", () => {
    /** Checkouts by folder: its origin (null: none, or a folder gone) and HEAD. */
    const reading = (checkouts: Record<string, { remote: string | null; head?: string }>) => ({
      remote: async (dir: string) => checkouts[dir]?.remote,
      head: (dir: string) => checkouts[dir]?.head,
    });

    it("keeps one entry per repository, a commit head or none, never a path", async () => {
      const head = "a".repeat(40);
      const checkouts = {
        "/Users/me/code/widgets": { remote: "https://github.com/acme/widgets.git", head },
        "/Users/me/code/widgets-2": {
          remote: "git@github.com:acme/widgets.git",
          head: "b".repeat(40),
        },
        "/Users/me/code/local-only": { remote: "/Users/me/code/local-only", head },
        "/Users/me/code/tools": { remote: "https://gitlab.com/acme/private-tools.git", head },
        "/Users/me/code/web": { remote: "https://github.com/acme/web", head: "not a commit" },
        "/Users/me/code/no-origin": { remote: null, head },
      };
      const list = await heartbeatRepos(Object.keys(checkouts), reading(checkouts));
      expect(list).toEqual([
        { remote_hash: repoHash("https://github.com/acme/widgets")!, head },
        { remote_hash: repoHash("https://github.com/acme/web")!, head: "" },
      ]);
      expect(JSON.stringify(list)).not.toContain("/Users/me");
    });

    it("counts Cloud's cap in GitHub repositories, after other remotes, folders gone and second checkouts are left out", async () => {
      // More folders than the cap (projects first, then discovery's), most of them not GitHub repositories of their own:
      // the repository past the first 200 folders is still named, since it is the 31st repository.
      const checkouts: Record<string, { remote: string | null; head?: string }> = {};
      for (let i = 0; i < 150; i++)
        checkouts[`/p/gitlab-${i}`] = { remote: `https://gitlab.com/acme/r${i}` };
      for (let i = 0; i < 40; i++) checkouts[`/p/gone-${i}`] = { remote: null };
      for (let i = 0; i < 30; i++)
        checkouts[`/p/web-${i}`] = {
          remote: `https://github.com/acme/web-${i % 2 === 0 ? "a" : "b"}${Math.floor(i / 2)}`,
        };
      checkouts["/p/past-the-folders"] = {
        remote: "https://github.com/acme/past",
        head: "c".repeat(40),
      };
      const list = await heartbeatRepos(Object.keys(checkouts), reading(checkouts));
      expect(Object.keys(checkouts).length).toBeGreaterThan(MAX_HEARTBEAT_REPOS);
      expect(list).toHaveLength(31);
      expect(list).toContainEqual({
        remote_hash: repoHash("https://github.com/acme/past")!,
        head: "c".repeat(40),
      });
    });

    it("names none when the Mac has more repositories than Cloud keeps: a list cut short would refuse a Mac that has the chat's", async () => {
      const dirs = Array.from({ length: MAX_HEARTBEAT_REPOS + 1 }, (_, i) => `/p/r${i}`);
      const remote = async (dir: string) => `https://github.com/acme/${dir.slice(3)}`;
      expect(await heartbeatRepos(dirs, { remote, head: () => undefined })).toBeUndefined();
      expect(
        await heartbeatRepos(dirs.slice(0, MAX_HEARTBEAT_REPOS), { remote, head: () => undefined }),
      ).toHaveLength(MAX_HEARTBEAT_REPOS);
      // A second checkout of a repository already named never counts toward the cap.
      expect(
        await heartbeatRepos([...dirs.slice(0, MAX_HEARTBEAT_REPOS), "/p/r0"], {
          remote,
          head: () => undefined,
        }),
      ).toHaveLength(MAX_HEARTBEAT_REPOS);
    });
  });
});

describe("profileSync", () => {
  const url = "https://github.com/acme/kit.git";
  const sid = spaceIdFor(url);

  test("while a marketplace is held here, which of its plugins are off is Cloud's, so none turn on by themselves", () => {
    const remote = itemsOf({
      version: 2,
      plugins: {
        spaces: [{ url, commit: "b".repeat(40), enabled: true }],
        disabled: [`lint@${sid}`, "other@elsewhere"],
        servers: [],
        installed: [],
        trustedHooks: [],
      },
      skills: [],
    } as Profile);
    const local = new Map<string, LocalItem>([
      [
        keyOf("space", url),
        heldItem("space", url, "it is not checked out on This Mac yet", {
          url,
          commit: "b".repeat(40),
        }),
      ],
    ]);
    const out = withHeldSpaces(local, remote);
    expect(out.has(keyOf("disabled", `lint@${sid}`))).toBe(true);
    // Only the held marketplace's: another's turned-off list stays this Mac's own.
    expect(out.has(keyOf("disabled", "other@elsewhere"))).toBe(false);
  });

  test("a server whose definition here holds a key is never replaced by Cloud's", () => {
    const remote = itemsOf({
      version: 2,
      plugins: {
        spaces: [],
        disabled: [],
        servers: [
          {
            name: "gh",
            command: "npx",
            args: ["gh-mcp"],
            source: "manual",
            enabled: true,
            cloud: "runs",
          },
        ],
        installed: [],
        trustedHooks: [],
      },
      skills: [],
    } as Profile);
    const local = heldItem("server", "gh", "its command line or URL holds a credential", {
      name: "gh",
      command: "npx",
      args: ["gh-mcp", "--token", "x"],
    });
    const blocked = blockedHere(
      { skillFolders: new Map() },
      { claudeDir: "/nonexistent/.claude", codexHome: "/nonexistent/.codex" } as never,
      "/nonexistent",
    );
    expect(blocked(remote.get(keyOf("server", "gh")), local)).toMatch(/holds a key/);
    expect(blocked(remote.get(keyOf("server", "gh")), undefined)).toBeUndefined();
  });
});
