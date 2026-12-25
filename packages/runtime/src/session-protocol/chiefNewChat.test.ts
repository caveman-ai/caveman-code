// What a Chief's new chat starts on when the default engine has no model for it: what the Chief's own pick runs on.
import * as fs from "node:fs";
import * as path from "node:path";
import { DatabaseSync } from "node:sqlite";

import {
  ClaudeSettings,
  ProviderInstanceId,
  type ServerProvider,
  ThreadId,
} from "@caveman-app/protocol";
import { connect } from "@caveman-app/session-protocol";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";

// Claude Agent's proxy is up and Codex's is not; Auto is offered once `dir` holds a paid sign-in.
const proxyHome = vi.hoisted(() => ({ dir: undefined as string | undefined }));
vi.mock("../router/proxyLauncher.ts", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  appProxyUrl: () => "http://127.0.0.1:8787",
  codexProxyUrl: () => undefined,
  appProxyHome: () => proxyHome.dir,
}));

import { writeProxyCloud } from "../router/proxyLauncher.ts";
import { makePendingClaudeProvider } from "../provider/ClaudeProvider.ts";
import * as ProviderRegistry from "../provider/ProviderRegistry.ts";
import {
  makeConfig,
  makeRepo,
  orchestratorOf,
  startRuntime,
  tempRoot,
  until,
} from "./testHarness.ts";

const { probePending: _pending, ...claude } = Effect.runSync(
  makePendingClaudeProvider(Schema.decodeSync(ClaudeSettings)({})),
);
const OPUS = "claude-opus-5-5";
const effort = {
  id: "effort",
  label: "Effort",
  type: "select",
  options: [
    { id: "low", label: "Low" },
    { id: "high", label: "High" },
  ],
};
const provider = (
  instanceId: string,
  driver: string,
  auth: ServerProvider["auth"],
  models: ReadonlyArray<string>,
) =>
  ({
    ...claude,
    instanceId: ProviderInstanceId.make(instanceId),
    driver,
    installed: true,
    status: "ready",
    auth,
    models: models.map((slug) => ({
      slug,
      name: slug,
      isCustom: false,
      capabilities: { optionDescriptors: [effort] },
    })),
  }) as unknown as ServerProvider;
/** Claude Agent's active login (listed first), on a paid key. */
const key = provider(
  "claudeAgent-account-1a2b3c4d",
  "claudeAgent",
  { status: "authenticated", type: "apiKey" },
  [OPUS],
);
const plan = provider(
  "claudeAgent",
  "claudeAgent",
  { status: "authenticated", email: "ada@work.example", type: "max" },
  [OPUS],
);
const codex = provider("codex", "codex", { status: "authenticated" }, []);

let providers: Array<ServerProvider>;
let runtime: Awaited<ReturnType<typeof startRuntime>>;
let config: Awaited<ReturnType<typeof makeConfig>>;
let client: ReturnType<typeof connect>;
let project: string;
let chief: string;
let n = 0;

beforeAll(async () => {
  providers = [key, plan, codex];
  config = await makeConfig();
  runtime = await startRuntime(config, "fake-claude", undefined, {
    alsoAs: ["codex"],
    provide: Layer.succeed(ProviderRegistry.ProviderRegistry, {
      getProviders: Effect.sync(() => providers),
      refreshInstance: () => Effect.sync(() => providers),
    } as never),
  });
  client = connect(runtime.url, runtime.token);
  project = (
    await client.call("project.create", {
      request_id: "project",
      path: makeRepo(tempRoot("chief-new-chat-"), { "README.md": "app\n" }),
      name: "app",
    })
  ).id;
  chief = (await client.call("chief.get", {})).workspace.id;
  await client.call("settings.set", {
    request_id: "settings",
    settings: {
      default_engine: "codex",
      model_defaults: { [`claude-agent/${OPUS}`]: { effort: "low" } },
    },
  });
});
beforeEach(async () => {
  proxyHome.dir = undefined;
  providers = [key, plan, codex];
  // It names no login, so the Chief runs it on the plan.
  await client.call("chief.update", {
    request_id: `pick${++n}`,
    chief_id: chief,
    model: { engine: "claude-agent", model: OPUS },
  });
});
afterAll(async () => {
  client.close();
  await runtime.close();
});

/** Start on an item whose chat is drafted. */
const start = async (projectId = project) => {
  const id = `ci-test${++n}`;
  const at = new Date().toISOString();
  const db = new DatabaseSync(config.dbPath, { timeout: 5_000 });
  db.prepare(
    "INSERT INTO chief_items (id, chief_id, text, title, state, rank, projects, source, proposal, created_at, updated_at) VALUES (?, ?, 'x', 'x', 'proposed', ?, ?, 'chief', ?, ?, ?)",
  ).run(
    id,
    chief,
    n,
    JSON.stringify([projectId]),
    JSON.stringify({
      project_ids: [projectId],
      title: "Rename the script",
      brief: "Rename it.",
      quotes: [],
    }),
    at,
    at,
  );
  db.close();
  return client.call("chief.start", { request_id: `start${n}`, item_ids: [id] });
};

test("a chat starts on the login the Chief runs its pick on, with that model's saved effort, and its first message keeps both", async () => {
  const { items } = await start();
  const chat = items[0]!.workspace_ids[0]!;
  const thread = () =>
    Effect.runPromise(
      orchestratorOf(runtime).getThreadProjection(ThreadId.make(`caveman:${chat}`)),
    );
  await until(
    async () =>
      (await thread().catch(() => undefined))?.messages.some((m) =>
        m.text.includes("Rename it."),
      ) === true,
  );
  expect((await thread()).thread.modelSelection).toEqual({
    instanceId: "claudeAgent",
    model: OPUS,
    options: [{ id: "effort", value: "low" }],
  });
});

test("a default engine still being checked, or slow to list its models, is not left for another", async () => {
  for (const unfinished of [{ probePending: true }, { status: "warning" as const }]) {
    providers = [key, plan, { ...codex, ...unfinished }];
    await expect(start()).rejects.toMatchObject({
      error: { message: expect.stringContaining("no model is known for codex") },
    });
  }
});

test("a signed-out default engine has no models: the chat starts on the Chief's pick", async () => {
  providers = [key, plan, { ...codex, status: "error", auth: { status: "unauthenticated" } }];
  expect((await start()).items[0]!.workspace_ids).toHaveLength(1);
});

test("a picked model its login no longer lists starts nothing", async () => {
  providers = [key, provider("claudeAgent", "claudeAgent", plan.auth, ["claude-opus-6"]), codex];
  await expect(start()).rejects.toMatchObject({
    error: { message: expect.stringContaining("no model is known for codex") },
  });
});

test("an Auto pick, with Auto not offered, starts on the default model of its own login", async () => {
  providers = [
    provider("claudeAgent-account-1a2b3c4d", "claudeAgent", key.auth, ["claude-opus-6"]),
    plan,
    codex,
  ];
  await client.call("chief.update", {
    request_id: `pick${++n}`,
    chief_id: chief,
    model: { engine: "claude-agent", model: "caveman-auto" },
  });
  const { items } = await start();
  const id = ThreadId.make(`caveman:${items[0]!.workspace_ids[0]!}`);
  const thread = () =>
    Effect.runPromise(orchestratorOf(runtime).getThreadProjection(id)).catch(() => undefined);
  await until(async () => (await thread()) !== undefined);
  expect((await thread())!.thread.modelSelection).toMatchObject({
    instanceId: "claudeAgent",
    model: OPUS,
  });
});

test("a pick whose login is gone starts nothing on another", async () => {
  await client.call("chief.update", {
    request_id: `pick${++n}`,
    chief_id: chief,
    model: { engine: "claude-agent", model: OPUS, account_id: "claudeAgent:default" },
  });
  providers = [key, codex];
  await expect(start()).rejects.toMatchObject({
    error: { message: expect.stringContaining("no model is known for codex") },
  });
});

/** With Auto offered: a project whose checkout and committed Claude settings (what a chat's worktree has) differ. */
const autoProject = async (committed: object, local: object) => {
  proxyHome.dir = tempRoot("chief-new-chat-proxy-");
  writeProxyCloud(proxyHome.dir, {
    cloudUrl: "https://cloud.example",
    accessToken: "cave_free_login_fake",
    routingKey: "cave_paid_router_fake",
  });
  const repo = makeRepo(tempRoot("chief-new-chat-"), {
    ".claude/settings.json": JSON.stringify(committed),
  });
  fs.writeFileSync(path.join(repo, ".claude", "settings.local.json"), JSON.stringify(local));
  return (await client.call("project.create", { request_id: `project${++n}`, path: repo })).id;
};
const elsewhere = { env: { ANTHROPIC_BASE_URL: "https://llm.example.internal" } };
const anthropic = { env: { ANTHROPIC_BASE_URL: "https://api.anthropic.com" } };
const selectionOf = async (workspaceId: string) =>
  (
    await Effect.runPromise(
      orchestratorOf(runtime).getThreadProjection(ThreadId.make(`caveman:${workspaceId}`)),
    )
  ).thread.modelSelection;

test("an Auto pick starts on its login's default model where the chat's worktree can't run Auto", async () => {
  await client.call("chief.update", {
    request_id: `pick${++n}`,
    chief_id: chief,
    model: { engine: "claude-agent", model: "caveman-auto" },
  });
  const usual = await start(await autoProject({}, {}));
  expect(await selectionOf(usual.items[0]!.workspace_ids[0]!)).toMatchObject({
    instanceId: "claudeAgent",
    model: "caveman-auto",
  });
  const { items } = await start(await autoProject(elsewhere, anthropic));
  expect(items[0]!.workspace_ids).toHaveLength(1);
  expect(await selectionOf(items[0]!.workspace_ids[0]!)).toEqual({
    instanceId: "claudeAgent",
    model: OPUS,
    options: [{ id: "effort", value: "low" }],
  });
});

test("a default engine that runs Auto in the chat's worktree keeps the chat, whatever the checkout's own settings say", async () => {
  providers = [
    provider("claudeAgent", "claudeAgent", plan.auth, []),
    provider("codex", "codex", codex.auth, ["gpt-6-astra"]),
  ];
  await client.call("chief.update", {
    request_id: `pick${++n}`,
    chief_id: chief,
    model: { engine: "codex", model: "gpt-6-astra" },
  });
  const settings = (default_engine: "claude-agent" | "codex") =>
    client.call("settings.set", { request_id: `s${++n}`, settings: { default_engine } });
  await settings("claude-agent");
  try {
    const { items } = await start(await autoProject({}, elsewhere));
    expect(await selectionOf(items[0]!.workspace_ids[0]!)).toMatchObject({
      instanceId: "claudeAgent",
      model: "caveman-auto",
    });
  } finally {
    await settings("codex");
  }
});
