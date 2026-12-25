// What a Chief's new chat starts on when the default engine has no model for it: what the Chief's own pick runs on.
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
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";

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
const start = async () => {
  const id = `ci-test${++n}`;
  const at = new Date().toISOString();
  const db = new DatabaseSync(config.dbPath, { timeout: 5_000 });
  db.prepare(
    "INSERT INTO chief_items (id, chief_id, text, title, state, rank, projects, source, proposal, created_at, updated_at) VALUES (?, ?, 'x', 'x', 'proposed', ?, ?, 'chief', ?, ?, ?)",
  ).run(
    id,
    chief,
    n,
    JSON.stringify([project]),
    JSON.stringify({
      project_ids: [project],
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
