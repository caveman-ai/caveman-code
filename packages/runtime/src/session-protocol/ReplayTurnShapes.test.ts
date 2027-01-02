// Consolidated test suite: webSearch.test, museUsage.test, cavemanSpend.test, nativeSubagents.test, chiefPicker.test, replyShape.test, imageView.test
import { assert, it } from "@effect/vitest";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { ClaudeOrchestratorReplayHarness } from "../orchestration-v2/Adapters/ClaudeAdapterV2.testkit.ts";
import * as ClaudeAdapterV2 from "../orchestration-v2/Adapters/ClaudeAdapterV2.ts";
import {
  CodexOrchestratorReplayHarness,
  layer as codexRegistry,
} from "../orchestration-v2/Adapters/CodexAdapterV2.testkit.ts";
import {
  MuseOrchestratorReplayHarness,
  materializeMuseReplayWorkspace,
} from "../orchestration-v2/Adapters/MuseAdapterV2.testkit.ts";
import * as ProviderAdapterRegistry from "../orchestration-v2/ProviderAdapterRegistry.ts";
import { provideDeterministicTestRuntime } from "../orchestration-v2/testkit/DeterministicRuntime.ts";
import { runOrchestratorV2ProviderReplayScenario } from "../orchestration-v2/testkit/ProviderReplayHarness.ts";
import { materializeReplayTranscriptRuntimeInstructions } from "../orchestration-v2/testkit/ReplayRuntimeInstructions.ts";
import {
  MUSE_MODEL_SELECTION,
  SUBAGENT_PROMPT,
  WEB_SEARCH_PROMPT,
  materializeFixtureInput,
} from "../orchestration-v2/testkit/fixtures/shared.ts";
import { subagentV2Input } from "../orchestration-v2/testkit/fixtures/subagent_v2/input.ts";
import { makePendingClaudeProvider } from "../provider/ClaudeProvider.ts";
import * as ProviderRegistry from "../provider/ProviderRegistry.ts";
import { emptyThreadState, projectEvent } from "./projector.ts";
import {
  MODEL,
  PROMPT,
  createReady,
  makeConfig,
  makeRepo,
  orchestratorOf,
  startRuntime,
  tempRoot,
  until,
} from "./testHarness.ts";
import * as CodexReplay from "@caveman-app/codex-app-server/replay";
import * as IdAllocator from "@caveman-app/engine-core/server/IdAllocator";
import * as McpProviderSessions from "@caveman-app/engine-core/server/McpProviderSessions";
import * as TestProviderHost from "@caveman-app/engine-testing/TestProviderHost";
import { makeProviderReplayGate } from "@caveman-app/engine-testing/replayGate";
import { readProviderReplayTranscript } from "@caveman-app/engine-testing/replayTranscript";
import { checkpointWorkspace } from "@caveman-app/engine-testing/replayWorkspace";
import {
  ClaudeSettings,
  CommandId,
  type OrchestrationV2DomainEvent,
  ProviderDriverKind,
  ProviderInstanceId,
  type ServerProvider,
  ThreadId,
} from "@caveman-app/protocol";
import {
  CAVEMAN_PROVIDER,
  CavemanAdapterV2Driver,
  makeCavemanAdapterV2,
} from "@caveman-app/provider-caveman/server";
import { fauxModel, scriptedStream } from "@caveman-app/provider-caveman/testing";
import { type SessionEvent, connect } from "@caveman-app/session-protocol";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";
import * as fs from "node:fs";
import * as path from "node:path";

describe("webSearch", () => {
  const root = tempRoot("sp-web-search-");
  afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

  test("Claude's WebSearch reaches the chat as a search titled by its query, with its sources as titles and addresses", async () => {
    const transcript = await Effect.runPromise(
      readProviderReplayTranscript(
        new URL(
          "../orchestration-v2/testkit/fixtures/web_search/claude_transcript.ndjson",
          import.meta.url,
        ),
      ).pipe(
        Effect.provide(NodeServices.layer),
        Effect.flatMap((raw) =>
          ClaudeOrchestratorReplayHarness.decodeTranscript(
            materializeReplayTranscriptRuntimeInstructions(raw, {
              driver: ProviderDriverKind.make("claudeAgent"),
              model: MODEL,
            }),
          ),
        ),
      ),
    );
    const repo = makeRepo(root, { "README.md": "hi\n" });
    const runtime = await startRuntime(await makeConfig(), transcript, makeProviderReplayGate([]));
    const client = connect(runtime.url, runtime.token);
    try {
      const chat = await client.call("workspace.create", {
        request_id: "w",
        repo: { path: repo },
        title: "Tickets",
        engine: "claude-agent",
        options: { model: MODEL },
      });
      const events: Array<SessionEvent> = [];
      await client.attach(chat.session_id, 0, (e) => events.push(e));
      await client.call("turn.submit", {
        request_id: "t1",
        session_id: chat.session_id,
        kind: "followup",
        input: { text: WEB_SEARCH_PROMPT },
      });
      await until(() => events.some((e) => e.type === "turn.done"), 30_000);

      const web = events.filter((e) => e.type === "tool.started" && e.payload.kind === "web");
      expect(web.map((e) => e.payload)).toEqual([
        {
          name: "web_search",
          title: "FIFA World Cup 2026 ticket pricing",
          kind: "web",
          input: { queries: ["FIFA World Cup 2026 ticket pricing"] },
        },
      ]);
      const done = events.find(
        (e): e is Extract<SessionEvent, { type: "tool.done" }> =>
          e.type === "tool.done" && e.item_id === web[0]!.item_id,
      );
      expect(done?.payload.status).toBe("completed");
      const sources = (done?.payload.result ?? []) as ReadonlyArray<Record<string, unknown>>;
      expect(sources.length).toBeGreaterThan(1);
      expect(sources[0]).toEqual({
        title: "Tickets - FIFA World Cup 2026™",
        url: "https://www.fifa.com/en/tournaments/mens/worldcup/canadamexicousa2026/tickets",
      });
      // Only a title and an http(s) address each, every address once.
      for (const source of sources) {
        expect(Object.keys(source).every((key) => key === "title" || key === "url")).toBe(true);
        expect(String(source.url)).toMatch(/^https?:\/\//);
      }
      expect(new Set(sources.map((s) => s.url)).size).toBe(sources.length);
    } finally {
      client.close();
      await runtime.close();
    }
  }, 60_000);
});

describe("museUsage", () => {
  describe("a Muse turn's usage", () => {
    it.effect("a recorded four-call Muse turn records the whole turn's tokens, once", () =>
      Effect.gen(function* () {
        const recorded = yield* readProviderReplayTranscript(
          new URL(
            "../orchestration-v2/testkit/fixtures/subagent_v2/muse_transcript.ndjson",
            import.meta.url,
          ),
        ).pipe(Effect.provide(NodeServices.layer));
        const replay = materializeReplayTranscriptRuntimeInstructions(recorded, {
          driver: "muse" as never,
          model: MUSE_MODEL_SELECTION.model,
        });
        const fixtureInput = subagentV2Input();
        const workspace = yield* checkpointWorkspace("subagent_v2", fixtureInput.workspaceFiles);
        const transcript = yield* MuseOrchestratorReplayHarness.decodeTranscript(
          yield* materializeMuseReplayWorkspace(replay, workspace),
        );
        const materialized = yield* materializeFixtureInput({
          scenario: "subagent_v2",
          fixtureInput,
          driver: "muse" as never,
          modelSelection: MUSE_MODEL_SELECTION,
        }).pipe(Effect.provide(IdAllocator.layer), provideDeterministicTestRuntime);
        const result = yield* runOrchestratorV2ProviderReplayScenario(
          {
            name: "subagent_v2/muse",
            transcript,
            commands: materialized.commands,
            steps: materialized.steps,
            projectionThreadIds: materialized.projectionThreadIds,
            runtimePolicyOverride: { cwd: workspace },
          },
          MuseOrchestratorReplayHarness,
        ).pipe(provideDeterministicTestRuntime);

        const state = emptyThreadState();
        const usage = (result.domainEvents as ReadonlyArray<OrchestrationV2DomainEvent>).flatMap(
          (event) =>
            projectEvent(state, event, {
              at: "2026-11-06T00:00:00.000Z",
              displayText: () => undefined,
            }).events.filter((e) => e.type === "usage"),
        );
        // Four calls of 32,900 + 33,144 + 33,360 + 33,545 input tokens, 98,899 of them cache reads, and 370 output tokens.
        assert.deepStrictEqual(
          usage.map((e) => {
            const { input_tokens, cache_read_tokens, output_tokens } = e.payload as Record<
              string,
              number
            >;
            return { input_tokens, cache_read_tokens, output_tokens };
          }),
          [{ input_tokens: 132949 - 98899, cache_read_tokens: 98899, output_tokens: 370 }],
        );
      }).pipe(Effect.scoped),
    );
  });
});

describe("cavemanSpend", () => {
  let runtime: Awaited<ReturnType<typeof startRuntime>>;
  let client: ReturnType<typeof connect>;
  let root: string;

  beforeAll(async () => {
    root = tempRoot("sp-caveman-spend-");
    const host = TestProviderHost.layer().pipe(Layer.provide(NodeServices.layer));
    const scripted: typeof CavemanAdapterV2Driver = {
      ...CavemanAdapterV2Driver,
      create: (input) =>
        makeCavemanAdapterV2({
          instanceId: input.instanceId,
          settings: { ...input.config, enabled: input.enabled },
          engine: {
            streamFn: scriptedStream([
              {
                text: "Caveman done.",
                usage: { input: 100, output: 20, cacheRead: 30, cacheWrite: 10 },
              },
            ]),
            model: fauxModel({ priced: true }),
          },
        }).pipe(Effect.orDie),
    };
    const registry = ProviderAdapterRegistry.layerFromDrivers({
      drivers: [scripted],
      configMap: {
        [ProviderInstanceId.make("caveman")]: {
          driver: CAVEMAN_PROVIDER,
          config: { optimization: "off" },
        },
      },
    }).pipe(
      Layer.provide(Layer.mergeAll(host, IdAllocator.layer, NodeServices.layer)),
      Layer.orDie,
    );
    runtime = await startRuntime(await makeConfig(), "fake-claude", undefined, {
      provide: host,
      registry,
    });
    client = connect(runtime.url, runtime.token);
  });
  afterAll(async () => {
    client.close();
    await runtime.close();
    fs.rmSync(root, { recursive: true, force: true });
  });

  test("a finished Caveman turn emits one priced usage event and spend.summary counts it under the Caveman engine", async () => {
    await client.call("engine.account.add", {
      request_id: "k1",
      engine: "caveman",
      provider: "anthropic",
      key: ["sk-", "ant-caveman-spend-test-0123456789"].join(""),
    });
    const repo = makeRepo(root, { "README.md": "hi\n" });
    const w = await client.call("workspace.create", {
      request_id: "w1",
      repo: { path: repo },
      title: "caveman spend",
      engine: "caveman",
      options: { model: "anthropic/claude-haiku-4-5" },
      task: { text: "say done" },
    });
    const events: Array<SessionEvent> = [];
    await client.attach(w.session_id, 0, (e) => events.push(e));
    await until(() => events.some((e) => e.type === "turn.done"), 30_000);
    expect(
      events.flatMap((e) =>
        e.type === "message.done" && e.payload.role === "assistant" ? [e.payload.text] : [],
      ),
    ).toEqual(["Caveman done."]);
    await until(() => events.some((e) => e.type === "usage"), 5_000);

    const usage = events.filter((e) => e.type === "usage");
    expect(usage).toHaveLength(1);
    const payload = usage[0]!.payload;
    // Input is reported apart from cache reads and writes.
    expect(payload).toMatchObject({
      engine: "caveman",
      input_tokens: 100,
      output_tokens: 20,
      cache_read_tokens: 30,
      cache_write_tokens: 10,
    });
    expect(payload.cost?.basis).toBe("list_price");
    expect(payload.cost?.usd).toBeGreaterThan(0);

    const byEngine = await client.call("spend.summary", { group_by: "engine" });
    expect(byEngine.rows.find((r) => r.key === "caveman")).toMatchObject({
      input_tokens: 100,
      output_tokens: 20,
      measured_usd: payload.cost!.usd,
      basis: "list_price",
    });
  });
});

describe("nativeSubagents", () => {
  const root = tempRoot("sp-native-subagents-");
  afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

  test("a native subagent's steps and result are journaled inside its row, and the chat lists it", async () => {
    const transcript = await Effect.runPromise(
      readProviderReplayTranscript(
        new URL(
          "../orchestration-v2/testkit/fixtures/subagent/claude_transcript.ndjson",
          import.meta.url,
        ),
      ).pipe(
        Effect.provide(NodeServices.layer),
        Effect.flatMap((raw) =>
          ClaudeOrchestratorReplayHarness.decodeTranscript(
            materializeReplayTranscriptRuntimeInstructions(raw, {
              driver: ProviderDriverKind.make("claudeAgent"),
              model: MODEL,
            }),
          ),
        ),
      ),
    );
    const repo = makeRepo(root, { "README.md": "hi\n" });
    const runtime = await startRuntime(await makeConfig(), transcript, makeProviderReplayGate([]));
    const client = connect(runtime.url, runtime.token);
    try {
      const lead = await client.call("workspace.create", {
        request_id: "lead",
        repo: { path: repo },
        title: "Lead",
        engine: "claude-agent",
        options: { model: MODEL },
      });
      const events: Array<SessionEvent> = [];
      await client.attach(lead.session_id, 0, (e) => events.push(e));
      await client.call("turn.submit", {
        request_id: "t1",
        session_id: lead.session_id,
        kind: "followup",
        input: { text: SUBAGENT_PROMPT },
      });
      await until(() => events.some((e) => e.type === "turn.done"), 30_000);
      const turn = events.find((e) => e.type === "turn.started")!.turn_id;

      const started = events.filter((e) => e.type === "subagent.started");
      expect(started.map((e) => e.payload)).toEqual([
        { title: "Read package.json", agent: "claude-agent" },
        { title: "Read tsconfig.json", agent: "claude-agent" },
      ]);
      for (const [subagent, content] of [
        [started[0]!, "claude-read-only-fixture"],
        [started[1]!, "ES2022"],
      ] as const) {
        const inside = events.filter((e) => e.parent_item_id === subagent.item_id);
        // Its own Read, opened after the row and closed, then its result; never its prompt as a person's message.
        expect(inside.map((e) => e.type)).toEqual([
          "tool.started",
          "tool.done",
          "message.done",
          "message.done",
        ]);
        expect(inside[0]).toMatchObject({ payload: { name: "Read" } });
        expect(inside[0]!.cursor).toBeGreaterThan(subagent.cursor);
        expect(inside.every((e) => e.turn_id === turn)).toBe(true);
        // The CLI first ends it with a summary, then with its full result: the correction goes out on the same items.
        expect(inside.at(-1)).toMatchObject({
          type: "message.done",
          payload: { role: "assistant" },
        });
        expect((inside.at(-1)!.payload as { text: string }).text).toContain(content);
        const done = events.filter(
          (e) => e.type === "subagent.done" && e.item_id === subagent.item_id,
        );
        expect((done.at(-1)!.payload as { summary?: string }).summary).toContain(content);
      }
      // The child threads' own turns, titles and checkpoints never reach the chat.
      expect(
        events.filter((e) => e.type === "turn.started" || e.type === "turn.done"),
      ).toHaveLength(2);
      expect(
        events.some(
          (e) =>
            e.type === "message.done" &&
            e.payload.role === "user" &&
            e.parent_item_id !== undefined,
        ),
      ).toBe(false);

      const listed = await client.call("workspace.get", { workspace_id: lead.id });
      expect(listed.title).toBe("Lead");
      // A subagent ends when its first subagent.done lands (the later correction keeps that time).
      const endedAt = (itemId: string | undefined) =>
        events.find((e) => e.type === "subagent.done" && e.item_id === itemId)!.at;
      expect(listed.subagents).toEqual([
        {
          item_id: started[0]!.item_id,
          title: "Read package.json",
          agent: "claude-agent",
          status: "completed",
          started_at: started[0]!.at,
          ended_at: endedAt(started[0]!.item_id),
        },
        {
          item_id: started[1]!.item_id,
          title: "Read tsconfig.json",
          agent: "claude-agent",
          status: "completed",
          started_at: started[1]!.at,
          ended_at: endedAt(started[1]!.item_id),
        },
      ]);
      // What the chat is at (Workspace.activity): its own turn ended, and its subagents' turns never counted; its latest
      // answer is the lead's own summary, never a subagent's result.
      expect(listed.activity).toEqual({
        last_outcome: "completed",
        turn_ended_at: expect.any(String),
        last_reply: expect.stringMatching(/^Both subagents completed in parallel!/),
      });
    } finally {
      client.close();
      await runtime.close();
    }
  }, 60_000);
});

describe("chiefPicker", () => {
  const { probePending: _pending, ...claude } = Effect.runSync(
    makePendingClaudeProvider(Schema.decodeSync(ClaudeSettings)({})),
  );
  const login = (instanceId: string, auth: ServerProvider["auth"]): ServerProvider => ({
    ...claude,
    instanceId: ProviderInstanceId.make(instanceId),
    driver: ClaudeAdapterV2.CLAUDE_PROVIDER,
    installed: true,
    status: "ready",
    auth,
    models: [{ slug: "claude-opus-5-5", name: "Opus 5.5", isCustom: false, capabilities: null }],
  });

  test("with one Claude plan beside a Claude login on an API key, the Chief's Claude sections are the composer's: one per login", async () => {
    const plan = login(ClaudeAdapterV2.CLAUDE_DEFAULT_INSTANCE_ID, {
      status: "authenticated",
      email: "ada@work.example",
      type: "max",
    });
    const apiKey = login("claudeAgent-account-1a2b3c4d", {
      status: "authenticated",
      type: "apiKey",
      label: "Claude API Key",
    });
    let providers = [plan, apiKey];
    const registry = Layer.succeed(ProviderRegistry.ProviderRegistry, {
      getProviders: Effect.sync(() => providers),
      refreshInstance: () => Effect.sync(() => providers),
    } as never);
    const runtime = await startRuntime(await makeConfig(), "fake-claude", undefined, {
      provide: registry,
    });
    const client = connect(runtime.url, runtime.token);
    // A project, so it has a Chief.
    await client.call("project.create", {
      request_id: "chief-project",
      path: makeRepo(tempRoot("chief-picker-"), { "README.md": "chief\n" }),
      name: "chief-project",
    });
    /** Each picker's Claude Agent sections for a pick on the plan's login: the composer's (runner.ts sectionOf), the Chief's. */
    const sections = async () => {
      const engine = (await client.call("engine.list", {})).engines.find(
        (e) => e.id === "claude-agent",
      )!;
      const composer =
        engine.auth.accounts.length > 1 ? "claude-agent#claudeAgent:default" : "claude-agent";
      const { picker } = await client.call("chief.get", {});
      const chief = (picker ?? [])
        .filter((o) => o.engine === "claude-agent")
        .map((o) => (o.account_id ? `${o.engine}#${o.account_id}` : o.engine));
      return { composer: [composer], chief };
    };
    try {
      expect(await sections()).toEqual({
        composer: ["claude-agent#claudeAgent:default"],
        chief: ["claude-agent#claudeAgent:default", "claude-agent#claudeAgent-account-1a2b3c4d"],
      });
      // Only the plan wears the plan's quiet label.
      const { picker } = await client.call("chief.get", {});
      expect((picker ?? []).filter((o) => o.engine === "claude-agent").map((o) => o.label)).toEqual(
        ["Plan · via Claude Code", undefined],
      );
      // The plan alone: one section in each, named by its engine.
      providers = [plan];
      expect(await sections()).toEqual({ composer: ["claude-agent"], chief: ["claude-agent"] });
    } finally {
      client.close();
      await runtime.close();
    }
  });
});

describe("replyShape", () => {
  let root: string;
  let runtime: Awaited<ReturnType<typeof startRuntime>>;
  let client: ReturnType<typeof connect>;
  /** What the stand-in CLI wrote (SMOKE_CLAUDE_TRACE): when it has streamed a reply, whatever the client was shown of it. */
  let trace: string;
  const streamedByCli = () =>
    fs.existsSync(trace)
      ? fs
          .readFileSync(trace, "utf8")
          .trim()
          .split("\n")
          .map(
            (line) =>
              JSON.parse(line) as {
                what: string;
                frame: {
                  type?: string;
                  event?: { type?: string; message?: { id: string }; delta?: { text?: string } };
                };
              },
          )
      : [];

  beforeAll(async () => {
    root = tempRoot("sp-reply-shape-");
    trace = path.join(root, "claude-trace.ndjson");
    process.env.SMOKE_CLAUDE_TRACE = trace;
    runtime = await startRuntime(await makeConfig(), "fake-claude");
    client = connect(runtime.url, runtime.token);
  });
  afterAll(async () => {
    client.close();
    await runtime.close();
    fs.rmSync(root, { recursive: true, force: true });
  });

  /** The assistant's replies as a client ends up with them: each item's last message.done. */
  const replies = (events: ReadonlyArray<SessionEvent>) => {
    const last = new Map<string, string>();
    for (const e of events)
      if (e.type === "message.done" && e.payload.role === "assistant" && e.item_id)
        last.set(e.item_id, e.payload.text);
    return last;
  };

  test("an answer, three tool calls and a sign-off reach the client in that order, both replies whole", async () => {
    const w = await client.call("workspace.create", {
      request_id: "w-shape",
      repo: { path: makeRepo(root, { "README.md": "hi\n" }) },
      engine: "claude-agent",
      options: { model: MODEL },
    });
    const events: Array<SessionEvent> = [];
    await client.attach(w.session_id, 0, (e) => events.push(e));
    // Long enough to stream past the secret scrub's hold-back (secrets.ts), as a real answer does.
    const answer =
      "I'm the Chief for your Caveman Code setup. I coordinate your work: you type notes, and I sort each one, answering quick questions, queueing things for later, or starting chats that do the actual coding in your projects. I don't write or run code myself; the chats do that, and I keep you posted when something's ready.";
    await client.call("turn.submit", {
      request_id: "t-shape",
      session_id: w.session_id,
      kind: "followup",
      input: { text: `chief-shape: ${answer}` },
    });
    await until(() => events.some((e) => e.type === "turn.done"), 60_000);

    // Both replies whole, each its own item: the streamed answer completed by its snapshot, not cut or merged.
    const said = [...replies(events)].filter(([, text]) => text.trim() !== "");
    expect(said.map(([, text]) => text)).toEqual([
      answer,
      "All set. Let me know what you'd like to work on.",
    ]);
    // In order: the answer, the three calls, the sign-off.
    // (The chat's worktree setup is a row of its own, before the turn.)
    const order = events.flatMap((e) =>
      e.type === "tool.started" && !e.item_id?.startsWith("worktree:")
        ? ["tool"]
        : e.type === "message.done" && e.payload.role === "assistant" && e.payload.text.trim()
          ? ["reply"]
          : [],
    );
    expect(order).toEqual(["reply", "tool", "tool", "tool", "reply"]);
  }, 90_000);

  test("a reply a steer cuts off mid-stream is withdrawn; the turn answers the steer", async () => {
    const w = await client.call("workspace.create", {
      request_id: "w-cut",
      repo: { path: makeRepo(root, { "README.md": "hi\n" }) },
      engine: "claude-agent",
      options: { model: MODEL },
    });
    const events: Array<SessionEvent> = [];
    await client.attach(w.session_id, 0, (e) => events.push(e));
    // As long as a real first sentence and a half, so it streams to the client before the steer.
    const partial =
      "I'm the Chief for your Caveman Code setup. You type notes to me, and I sort each one: I answer quick questions, queue things for later, and start chats that do the coding in your projects. When one of them";
    const running = await client.call("turn.submit", {
      request_id: "t-cut",
      session_id: w.session_id,
      kind: "followup",
      input: { text: `steer-cut: ${partial}` },
    });
    // The CLI has streamed the half reply (and holds it, unfinished) before the steer arrives.
    const cutMessage = () => {
      const frames = streamedByCli().filter(
        (f) => f.what === "out" && f.frame.type === "stream_event",
      );
      const start = frames.findLast((f) => f.frame.event?.type === "message_start");
      const text = frames
        .slice(frames.indexOf(start!))
        .map((f) => f.frame.event?.delta?.text ?? "")
        .join("");
      return start && text === partial ? start.frame.event!.message!.id : undefined;
    };
    await until(() => cutMessage() !== undefined, 30_000);
    const steered = await client.call("turn.submit", {
      request_id: "t-steer",
      session_id: w.session_id,
      kind: "steer",
      input: { text: "s" },
    });
    expect(steered).toEqual({ turn_id: running.turn_id, disposition: "steered" });
    await until(() => events.some((e) => e.type === "turn.done"), 60_000);

    const final = replies(events);
    // The cut-off item ends empty: nothing kept of the half line (its item is the streamed block's, `<message>:text:0`).
    const cutItem = [...final.keys()].find((id) =>
      id.includes(encodeURIComponent(`${cutMessage()}:text:0`)),
    );
    expect(cutItem).toBeDefined();
    expect(final.get(cutItem!)).toBe("");
    // What the person reads: the steer's answer, and nothing that starts like the half line.
    const shown = [...final.values()].filter((text) => text.trim() !== "");
    expect(shown).toEqual(["smoke ok: s"]);
    expect(events.find((e) => e.type === "turn.done")?.payload).toMatchObject({
      status: "completed",
    });
  }, 90_000);
});

describe("imageView", () => {
  const modelModule = new URL("../../../../apps/web/src/state/transcript.ts", import.meta.url).href;

  test("native image views stay structured, viewable and replayable; unfinished/invalid views expose no image", async () => {
    const { SessionModel } = (await import(modelModule)) as {
      SessionModel: new () => {
        apply(event: SessionEvent): void;
        snapshot(): {
          artifacts: ReadonlyArray<{ kind: string; src?: string }>;
          items: ReadonlyArray<{ kind: string; name?: string; verb?: string; status?: string }>;
        };
      };
    };
    const root = tempRoot("sp-image-view-");
    const config = await makeConfig();
    const bytes = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMIWFDxHwAFFAJo4L9/vgAAAABJRU5ErkJggg==",
      "base64",
    );
    const file = path.join(root, "viewed.png");
    fs.writeFileSync(file, bytes);
    const repo = makeRepo(root, { "README.md": "hello\n" });
    const raw = await Effect.runPromise(
      readProviderReplayTranscript(
        new URL(
          "../orchestration-v2/testkit/fixtures/simple/codex_transcript.ndjson",
          import.meta.url,
        ),
      ).pipe(Effect.provide(NodeServices.layer)),
    );
    const threadId = "01a13ebb-87b9-7671-bc05-8d1ba7413b9c";
    const turnId = "01a13ebb-8815-75c2-9e99-dfc2aeaeb880";
    const views = [
      { id: "viewed", path: file, phases: ["started", "completed"] },
      { id: "completion-only", path: file, phases: ["completed"] },
      { id: "unfinished", path: file, phases: ["started"] },
      { id: "invalid", path: "//untrusted/image.png", phases: ["started", "completed"] },
    ];
    const entries = views.flatMap((view) =>
      view.phases.map((phase) => ({
        type: "emit_inbound" as const,
        label: `view/${view.id}/${phase}`,
        frame: {
          method: `item/${phase}`,
          params: {
            threadId,
            turnId,
            item: { type: "imageView", id: view.id, path: view.path },
            ...(phase === "started"
              ? { startedAtMs: 1792053843032 }
              : { completedAtMs: 1792053843048 }),
          },
        },
      })),
    );
    const end = raw.entries.findIndex(
      (e) => e.type === "emit_inbound" && e.label === "turn/completed",
    );
    const generation = {
      type: "emit_inbound" as const,
      label: "generated/completed",
      frame: {
        method: "item/completed",
        params: {
          threadId,
          turnId,
          item: {
            type: "imageGeneration",
            id: "generated",
            status: "completed",
            result: bytes.toString("base64"),
          },
          completedAtMs: 1792053843048,
        },
      },
    };
    const transcript = await Effect.runPromise(
      CodexOrchestratorReplayHarness.decodeTranscript({
        ...raw,
        entries: [...raw.entries.slice(0, end), ...entries, generation, ...raw.entries.slice(end)],
      }),
    );
    const driver = await Effect.runPromise(CodexReplay.makeReplayDriver(transcript));
    const registry = codexRegistry({ transcript, driver, serverConfig: config }).pipe(
      Layer.provide(McpProviderSessions.layer),
      Layer.orDie,
    );
    const runtime = await startRuntime(config, "fake-claude", undefined, {
      registry,
      realResourceCleanup: true,
    });
    const client = connect(runtime.url, runtime.token);
    try {
      const workspace = await createReady(client, {
        request_id: "views",
        repo: { path: repo },
        title: "Image views",
        engine: "codex",
        options: { model: "gpt-5-nano" },
      });
      for (const entry of transcript.entries) {
        const frame =
          entry.type === "expect_outbound"
            ? (entry.frame as { method?: string; params?: object })
            : undefined;
        if (frame?.method === "turn/start")
          Object.assign(frame.params!, { cwd: workspace.root_path });
      }
      const events: SessionEvent[] = [];
      const model = new SessionModel();
      const attached = await client.attach(workspace.session_id, 0, (e) => {
        events.push(e);
        model.apply(e);
      });
      await client.call("turn.submit", {
        request_id: "view-turn",
        session_id: workspace.session_id,
        kind: "followup",
        input: { text: PROMPT },
      });
      await until(() => events.some((e) => e.type === "turn.done"), 30_000);
      expect((await Effect.runPromise(Ref.get(driver.state))).failure?.message).toBeUndefined();
      const ids = new Set(
        events
          .filter((e) => e.type === "tool.started" && e.payload.name === "view_image")
          .map((e) => e.item_id),
      );
      expect(ids.size).toBe(4);
      const done = events.filter(
        (e): e is Extract<SessionEvent, { type: "tool.done" }> =>
          e.type === "tool.done" && ids.has(e.item_id),
      );
      expect(done).toHaveLength(4);
      expect(done.map((e) => e.payload.status).sort()).toEqual([
        "completed",
        "completed",
        "declined",
        "failed",
      ]);
      const images = model.snapshot().artifacts.filter((a) => a.kind === "image");
      expect(images).toHaveLength(3);
      expect(images.slice(0, 2).map((a) => a.src)).toEqual([file, file]);
      const generated = images[2]!.src!;
      expect(path.dirname(generated)).toBe(config.attachmentsDir);
      expect(fs.readFileSync(generated)).toEqual(bytes);
      expect(
        model
          .snapshot()
          .items.filter((i) => i.name === "view_image" && i.status === "done")
          .map((i) => i.verb),
      ).toEqual(["Viewed", "Viewed"]);
      const image = await client.call("media.read", { workspace_id: workspace.id, path: file });
      expect(Buffer.from(image.data, "base64")).toEqual(bytes);
      expect(done.find((e) => e.payload.status === "failed")?.payload.error).toBe(
        "Image view has an invalid path.",
      );
      const replayModel = new SessionModel();
      await attached.detach();
      const replay: SessionEvent[] = [];
      await client.attach(workspace.session_id, 0, (e) => {
        replay.push(e);
        replayModel.apply(e);
      });
      await until(() => replay.some((e) => e.type === "turn.done"));
      expect(replayModel.snapshot().artifacts).toEqual(model.snapshot().artifacts);
      // Drive the public orchestrator entry point used by the application's thread-delete action,
      // including its actual production layer wiring, event commit and asynchronous cleanup outbox.
      await Effect.runPromise(
        orchestratorOf(runtime).dispatch({
          type: "thread.delete",
          commandId: CommandId.make("delete-view-images"),
          threadId: ThreadId.make(`caveman:${workspace.id}`),
        }),
      );
      await until(() => !fs.existsSync(generated));
      expect(fs.readFileSync(file)).toEqual(bytes); // Deletion never removes the provider's viewed image.
    } finally {
      client.close();
      await runtime.close();
      fs.rmSync(root, { recursive: true, force: true });
      fs.rmSync(config.baseDir, { recursive: true, force: true });
    }
  }, 60_000);
});
