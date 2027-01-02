import * as DateTime from "effect/DateTime";
import * as NodePath from "node:path";
import * as Schema from "effect/Schema";
import { defineProviderClient, makeProviderClientRegistry } from "../client.ts";
import { withAgentDeviceEnvironment } from "./mcpSession.ts";
import { compareLines, modelLine, newestOfFamilies } from "./modelLine.ts";
import {
  loadModelsDevCache,
  modelsDevFacts,
  parseModelsDev,
  refreshModelsDev,
  releasesOf,
  setModelsDevFacts,
  type ModelFacts,
  type ModelsDevAnswer,
} from "./modelsDev.ts";
import { backgroundWorkNotification, notificationTurnItem } from "./notification.ts";
import {
  CAVEMAN_CODE_ORCHESTRATION_INSTRUCTIONS,
  cavemanAcpPromptWithInstructions,
  cavemanOrchestrationPromptForFirstRun,
  cavemanOrchestrationSystemPrompt,
} from "./orchestrationInstructions.ts";
import { expandHomePath } from "./pathExpansion.ts";
import { UI_PROOF_INSTRUCTIONS, buildRuntimeInstructions } from "./runtimeInstructions.ts";
import { subagentThreadTitle } from "./subagentProjection.ts";
import { applyUsageLimitsUpdate, resolveUsageLimitsAfterProbe } from "./usageLimits.ts";
import {
  MessageId,
  NodeId,
  ProviderDriverKind,
  RunId,
  ThreadId,
  TurnItemId,
  type OrchestrationV2Subagent,
  type OrchestrationV2TurnItem,
} from "@caveman-app/protocol";
import { afterEach, assert, describe, it } from "@effect/vitest";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect } from "vitest";

describe("client", () => {
  // Ported from T3 Code (MIT), packages/provider-core/src/client.test.ts @ ab3a3cd1.

  const settingsSchema = Schema.Struct({ binaryPath: Schema.String });

  describe("makeProviderClientRegistry", () => {
    it("looks definitions up by driver kind and keeps unknown drivers undefined", () => {
      const codex = defineProviderClient({
        driverKind: ProviderDriverKind.make("codex"),
        label: "Codex",
        settingsSchema,
      });
      const registry = makeProviderClientRegistry([codex]);

      expect(registry.get(ProviderDriverKind.make("codex"))).toBe(codex);
      expect(registry.get(ProviderDriverKind.make("forkDriver"))).toBeUndefined();
      expect(registry.get(undefined)).toBeUndefined();
    });

    it("rejects two definitions for one driver kind", () => {
      const definition = defineProviderClient({
        driverKind: ProviderDriverKind.make("codex"),
        label: "Codex",
        settingsSchema,
      });

      expect(() => makeProviderClientRegistry([definition, definition])).toThrow(
        "Provider driver 'codex' is defined more than once.",
      );
    });
  });
});

describe("server/mcpSession", () => {
  // Ported from T3 Code (MIT), packages/provider-core/src/server/mcpSession.test.ts @ ab3a3cd1.

  describe("device CLI environment", () => {
    it("preserves provider credentials and commands while routing devices to the owned daemon", () => {
      const environment = withAgentDeviceEnvironment(
        { PATH: "/provider/bin:/usr/bin", PROVIDER_KEY: "fixture" },
        {
          agentDeviceEnvironment: {
            PATH: "/t3/device/bin",
            PATH_SEPARATOR: ":",
            AGENT_DEVICE_DAEMON_BASE_URL: "http://127.0.0.1:9000",
            AGENT_DEVICE_DAEMON_AUTH_TOKEN: "fixture-device",
          },
        },
      );
      expect(environment).toEqual({
        PATH: "/t3/device/bin:/provider/bin:/usr/bin",
        PROVIDER_KEY: "fixture",
        AGENT_DEVICE_DAEMON_BASE_URL: "http://127.0.0.1:9000",
        AGENT_DEVICE_DAEMON_AUTH_TOKEN: "fixture-device",
      });
    });

    it("does not grant CLI access when device access was not supplied", () => {
      const environment = { PATH: "/usr/bin", PROVIDER_KEY: "fixture" };
      expect(withAgentDeviceEnvironment(environment, undefined)).toBe(environment);
      expect(withAgentDeviceEnvironment(environment, {})).toBe(environment);
    });
  });
});

describe("server/modelLine", () => {
  /** Model families and which of a family's models is the newest. */

  const line = (id: string) => {
    const { family, version } = modelLine(id);
    return [family, version.join(".")];
  };

  describe("modelLine", () => {
    it("takes the version out of the id, across makers, gateways and clouds", () => {
      const cases: ReadonlyArray<readonly [string, string, string]> = [
        ["gpt-6.1-sol", "gpt-sol", "6.1"],
        ["gpt-5.3-codex-spark", "gpt-codex-spark", "5.3"],
        ["claude-opus-5-5", "claude-opus", "5.5"],
        ["claude-3-5-sonnet-20241022", "claude-sonnet", "3.5"],
        ["anthropic/claude-opus-5.5:batch", "claude-opus", "5.5"],
        ["claude-sonnet-5-5@default", "claude-sonnet", "5.5"],
        ["anthropic.claude-opus-4-6-v1", "claude-opus", "4.6"],
        ["anthropic.claude-opus-4-5-20251101-v1:0", "claude-opus", "4.5"],
        ["us.anthropic.claude-sonnet-5-5", "us.claude-sonnet", "5.5"],
        ["accounts/fireworks/models/glm-5p3", "glm", "5.3"],
        ["accounts/fireworks/models/qwen3p8-max", "qwen-max", "3.8"],
        ["moonshotai/Kimi-K3", "kimi-k", "3"],
        ["kimi-k2.7-code", "kimi-k-code", "2.7"],
        ["deepseek-v4-pro", "deepseek-v-pro", "4"],
        ["qwen/qwen3.8-max-0902", "qwen-max", "3.8"],
        ["openai/gpt-oss-120b", "gpt-oss-120b", ""],
        ["gemini-3.1-pro-preview", "gemini-pro", "3.1"],
        ["gemini-flash-latest", "gemini-flash", ""],
        ["deep-research-preview-04-2026", "deep-research", ""],
        ["mistral-medium-2604", "mistral-medium", ""],
      ];
      for (const [id, family, version] of cases) assert.deepEqual(line(id), [family, version], id);
      assert.equal(modelLine("mistral-medium-2604").date, 2604);
      assert.ok(modelLine("~anthropic/claude-opus-latest").alias);
      assert.ok(modelLine("gemini-3.1-pro-preview").preview);
    });

    it("orders a family newest first: version, then the real id over an alias or preview, then the undated id", () => {
      const newer = (a: string, b: string) => compareLines(modelLine(a), modelLine(b)) < 0;
      assert.ok(newer("gpt-6.1-sol", "gpt-6-sol"));
      assert.ok(newer("gpt-6-sol", "gpt-5.6-sol"));
      assert.ok(newer("claude-opus-5", "claude-opus-4-8"));
      assert.ok(newer("x-ai/grok-4.7", "x-ai/grok-4.20"), "xAI shipped 4.20 before 4.3");
      assert.ok(newer("grok-4.3", "grok-4.20"));
      assert.ok(newer("mistral-large-4", "mistral-large-2512"), "a version beats a date stamp");
      assert.ok(
        newer("devstral-2512", "devstral-latest"),
        "a pinned id beats an alias at one version",
      );
      assert.ok(newer("gemini-3.1-pro", "gemini-3.1-pro-preview"));
      assert.ok(newer("claude-haiku-4-5", "claude-haiku-4-5-20251001"));
      assert.ok(newer("mistral-medium-2604", "mistral-medium-2508"));
    });
  });

  describe("newestOfFamilies", () => {
    const openai = [
      "gpt-4-turbo",
      "gpt-4o",
      "gpt-5.6-sol",
      "gpt-6-sol",
      "gpt-6.1-sol",
      "gpt-6-luna",
      "gpt-5.6-luna",
      "o3",
    ].map((id) => ({ id }));

    it("gives each family its newest model, in the families' order, and skips a family it has none of", () => {
      assert.deepEqual(newestOfFamilies(openai, ["gpt-luna", "gpt-sol", "gpt-nova"]), [
        { id: "gpt-6-luna" },
        { id: "gpt-6.1-sol" },
      ]);
    });

    it("moves on to a newer model the day the catalog has it, and past a retired one", () => {
      assert.deepEqual(newestOfFamilies([...openai, { id: "gpt-6.2-sol" }], ["gpt-sol"]), [
        { id: "gpt-6.2-sol" },
      ]);
      assert.deepEqual(
        newestOfFamilies(openai, ["gpt-sol"], (id) => id === "gpt-6.1-sol"),
        [{ id: "gpt-6-sol" }],
      );
    });

    it("prefers the shorter id of one model listed twice (a gateway's :batch twin)", () => {
      assert.deepEqual(
        newestOfFamilies(
          [{ id: "anthropic/claude-opus-5.5:batch" }, { id: "anthropic/claude-opus-5.5" }],
          ["claude-opus"],
        ),
        [{ id: "anthropic/claude-opus-5.5" }],
      );
    });
  });
});

describe("server/modelsDev", () => {
  /** models.dev: what it says about each maker's models, and how it is read and kept. */

  const model = (over: Record<string, unknown> = {}) => ({
    name: "M",
    tool_call: true,
    modalities: { input: ["text", "image"], output: ["text"] },
    limit: { context: 1_000_000, output: 64_000 },
    cost: { input: 3, output: 15, cache_read: 0.3 },
    ...over,
  });
  const API_JSON = {
    openai: {
      models: {
        "gpt-6.2-sol": model({ name: "GPT-6.2 Sol", reasoning: true }),
        "gpt-6.1-sol": model({ name: "GPT-6.1 Sol", status: "deprecated" }),
        "text-embedding-4": model({ tool_call: false }),
        "gpt-image-3": model({ modalities: { input: ["text"], output: ["image"] } }),
        "gpt-6.2-sol\u0000; rm -rf": model(),
      },
    },
    anthropic: {
      models: {
        "claude-fable-5-2": model({
          name: "Claude Fable 5.2",
          reasoning: true,
          release_date: "2026-11-09",
        }),
        "claude-fable-5-1": model({ name: "Claude Fable 5.1", release_date: "Sept 2026" }),
        "claude-fable-5": model({ name: "Claude Fable 5", status: "deprecated" }),
      },
    },
    "fireworks-ai": { models: { "accounts/fireworks/models/kimi-k4": model({ name: "Kimi K4" }) } },
    "bad provider; x": { models: { m: model() } },
  };
  const fact = (over: Partial<ModelFacts> = {}): ModelFacts => ({
    name: "GPT-6.2 Sol",
    deprecated: false,
    reasoning: true,
    image: true,
    ...over,
  });

  afterEach(() => setModelsDevFacts(undefined));

  const withUrl = async <A>(url: string | undefined, run: () => Promise<A>) => {
    const previous = process.env.CAVEMAN_MODELS_DEV_URL;
    if (url === undefined) delete process.env.CAVEMAN_MODELS_DEV_URL;
    else process.env.CAVEMAN_MODELS_DEV_URL = url;
    try {
      return await run();
    } finally {
      if (previous === undefined) delete process.env.CAVEMAN_MODELS_DEV_URL;
      else process.env.CAVEMAN_MODELS_DEV_URL = previous;
    }
  };

  describe("parseModelsDev", () => {
    it("keeps every provider's models that call tools and answer in text, under models.dev's own ids", () => {
      const facts = parseModelsDev(API_JSON);
      assert.deepEqual(Object.keys(facts).sort(), ["anthropic", "fireworks-ai", "openai"]);
      assert.deepEqual(Object.keys(facts.openai!).sort(), ["gpt-6.1-sol", "gpt-6.2-sol"]);
      assert.deepEqual(facts.openai!["gpt-6.2-sol"], {
        name: "GPT-6.2 Sol",
        deprecated: false,
        reasoning: true,
        image: true,
        context: 1_000_000,
        output: 64_000,
        cost: { input: 3, output: 15, cacheRead: 0.3, cacheWrite: 0 },
      });
      assert.equal(facts.openai!["gpt-6.1-sol"]!.deprecated, true);
      assert.equal(facts.anthropic!["claude-fable-5-2"]!.name, "Claude Fable 5.2");
      assert.equal(facts.anthropic!["claude-fable-5-2"]!.releaseDate, "2026-11-09");
      assert.equal(
        facts.anthropic!["claude-fable-5-1"]!.releaseDate,
        undefined,
        "a day models.dev did not write as one",
      );
      assert.deepEqual(parseModelsDev("<html>"), {});
    });

    it("lists a maker's releases it does not call deprecated, with their release day", () => {
      setModelsDevFacts(parseModelsDev(API_JSON));
      assert.deepEqual(releasesOf("anthropic"), [
        { slug: "claude-fable-5-2", name: "Claude Fable 5.2", releasedAt: "2026-11-09" },
        { slug: "claude-fable-5-1", name: "Claude Fable 5.1" },
      ]);
      assert.deepEqual(releasesOf("nobody"), []);
    });
  });

  describe("refreshModelsDev", () => {
    const minute = 60_000;

    it("asks every 15 minutes with the last ETag, keeps the copy on disk, and never lets a broken answer replace it", async () => {
      const stateDir = mkdtempSync(join(tmpdir(), "models-dev-"));
      const asked: Array<{ url: string; etag?: string }> = [];
      let answer: ModelsDevAnswer = { json: API_JSON, etag: '"v1"' };
      const fetchModelsDev = async (url: string, input: { etag?: string }) => (
        asked.push({ url, ...(input.etag ? { etag: input.etag } : {}) }),
        answer
      );
      const refresh = (now: number) =>
        withUrl(undefined, () =>
          refreshModelsDev({ stateDir, allowNetwork: true, now, fetchModelsDev }),
        );
      const start = 1_000 * minute;
      assert.equal(await refresh(start), true);
      assert.deepEqual(asked, [{ url: "https://models.dev/api.json" }]);
      assert.ok(modelsDevFacts()?.anthropic?.["claude-fable-5-2"]);
      assert.equal(await refresh(start + 14 * minute), false, "fresh for 15 minutes");
      assert.equal(asked.length, 1);
      // Nothing new: the server says so to the ETag, and the copy counts as fresh again.
      answer = "unchanged";
      assert.equal(await refresh(start + 15 * minute), false);
      assert.deepEqual(asked[1], { url: "https://models.dev/api.json", etag: '"v1"' });
      assert.equal(await refresh(start + 29 * minute), false);
      assert.equal(asked.length, 2, "a 304 starts the next 15 minutes");
      assert.ok(modelsDevFacts()?.openai?.["gpt-6.2-sol"]);
      answer = { json: { openai: "broken" } };
      assert.equal(await refresh(start + 31 * minute), false);
      assert.equal(asked.length, 3);
      assert.ok(modelsDevFacts()?.openai?.["gpt-6.2-sol"], "the copy that worked stays");
      // An answer that lacks a provider leaves that provider's facts as they were.
      answer = { json: { "fireworks-ai": API_JSON["fireworks-ai"] }, etag: '"v2"' };
      assert.equal(await refresh(start + 50 * minute), true);
      assert.ok(
        modelsDevFacts()?.openai?.["gpt-6.2-sol"] &&
          modelsDevFacts()?.["fireworks-ai"]?.["accounts/fireworks/models/kimi-k4"],
      );
      // A restart takes the copy on disk, and its ETag, before any fetch.
      const disk = JSON.parse(readFileSync(join(stateDir, "models-dev.json"), "utf8"));
      assert.equal(disk.fetchedAtMs, start + 50 * minute);
      assert.equal(disk.etag, '"v2"');
      setModelsDevFacts(undefined);
      await loadModelsDevCache(stateDir);
      assert.ok(modelsDevFacts()?.openai?.["gpt-6.2-sol"]);
      answer = "unchanged";
      await refresh(start + 70 * minute);
      assert.equal(asked.at(-1)?.etag, '"v2"');
    });

    it("fetches nothing with update checks off or CAVEMAN_MODELS_DEV_URL=off, and reads a mirror when it names one", async () => {
      const stateDir = mkdtempSync(join(tmpdir(), "models-dev-"));
      const asked: Array<string> = [];
      const fetchModelsDev = async (url: string): Promise<ModelsDevAnswer> => (
        asked.push(url),
        { json: API_JSON }
      );
      await withUrl(undefined, () =>
        refreshModelsDev({ stateDir, allowNetwork: false, fetchModelsDev }),
      );
      await withUrl("off", () =>
        refreshModelsDev({ stateDir, allowNetwork: true, fetchModelsDev }),
      );
      assert.deepEqual(asked, []);
      await withUrl("https://mirror.example/models.json", () =>
        refreshModelsDev({ stateDir, allowNetwork: true, fetchModelsDev }),
      );
      assert.deepEqual(asked, ["https://mirror.example/models.json"]);
    });
  });

  describe("loadModelsDevCache", () => {
    it("takes the Caveman engine's older copy when there is no other, under models.dev's provider ids", async () => {
      const stateDir = mkdtempSync(join(tmpdir(), "models-dev-"));
      const facts = {
        openai: { "gpt-6.2-sol": fact() },
        fireworks: { "accounts/fireworks/models/kimi-k4": fact({ name: "Kimi K4" }) },
      };
      writeFileSync(
        join(stateDir, "caveman-models-dev.json"),
        JSON.stringify({ fetchedAtMs: 5, facts }),
      );
      await loadModelsDevCache(stateDir);
      assert.ok(modelsDevFacts()?.openai?.["gpt-6.2-sol"]);
      assert.ok(modelsDevFacts()?.["fireworks-ai"]?.["accounts/fireworks/models/kimi-k4"]);
      assert.equal(modelsDevFacts()?.fireworks, undefined);
      // The current copy outranks it.
      setModelsDevFacts(undefined);
      writeFileSync(
        join(stateDir, "models-dev.json"),
        JSON.stringify({ fetchedAtMs: 6, facts: { anthropic: { "claude-fable-5-2": fact() } } }),
      );
      await loadModelsDevCache(stateDir);
      assert.deepEqual(Object.keys(modelsDevFacts()!), ["anthropic"]);
    });

    it("takes only what checks out from a damaged or older copy, and never throws on it", async () => {
      const stateDir = mkdtempSync(join(tmpdir(), "models-dev-"));
      const facts = {
        openai: { "gpt-6.2-sol": fact(), "bad id; x": fact(), "gpt-6.3-sol": null },
        google: "nope",
      };
      writeFileSync(join(stateDir, "models-dev.json"), JSON.stringify({ fetchedAtMs: 5, facts }));
      await Promise.all([loadModelsDevCache(stateDir), loadModelsDevCache(stateDir)]);
      assert.deepEqual(Object.keys(modelsDevFacts()!.openai!), ["gpt-6.2-sol"]);
      assert.deepEqual(modelsDevFacts()!.google, {});
    });
  });
});

describe("server/notification", () => {
  // Ported from T3 Code (MIT), packages/provider-core/src/server/notification.test.ts @ ab3a3cd1.

  const childThreadId = ThreadId.make("thread:child");

  describe("backgroundWorkNotification", () => {
    it("keeps the generic notification when nothing is known", () => {
      assert.isNull(backgroundWorkNotification([]));
    });

    it("names one piece of work and the thread of a subagent", () => {
      assert.deepEqual(
        backgroundWorkNotification([
          {
            kind: "subagent",
            label: "Review src/math.ts",
            outcome: "completed",
            childThreadId,
          },
        ]),
        {
          source: { kind: "subagent", childThreadId },
          outcome: "completed",
          summary: 'Subagent "Review src/math.ts" finished',
        },
      );
      assert.equal(
        backgroundWorkNotification([
          { kind: "command", label: "npm test\nnpm run lint", outcome: "failed", exitCode: 1 },
        ]).summary,
        'Command "npm test" failed (exit 1)',
      );
      assert.equal(
        backgroundWorkNotification([{ kind: "monitor", label: "Three ticks", outcome: "updated" }])
          .summary,
        'Monitor "Three ticks" reported new output',
      );
    });

    it("names every piece of work that ended together, without opening one of them", () => {
      const notification = backgroundWorkNotification([
        { kind: "subagent", label: "Agent B", outcome: "cancelled", childThreadId },
        { kind: "command", label: "Sleep 60 seconds", outcome: "cancelled" },
      ]);
      assert.deepEqual(notification, {
        source: { kind: "background_task" },
        outcome: "cancelled",
        summary: 'Subagent "Agent B" and command "Sleep 60 seconds" were stopped',
      });
    });

    it("counts work it cannot list", () => {
      const reports = ["a", "b", "c", "d"].map((label) => ({
        kind: "subagent" as const,
        label,
        outcome: "completed" as const,
      }));
      assert.deepEqual(backgroundWorkNotification(reports), {
        source: { kind: "subagent" },
        outcome: "completed",
        summary: "4 subagents finished",
      });
    });
  });

  describe("notificationTurnItem", () => {
    const now = DateTime.makeUnsafe("2026-09-27T00:00:00.000Z");
    const threadId = ThreadId.make("thread:parent");
    const parentRunId = RunId.make("run:parent");
    const userMessage: OrchestrationV2TurnItem = {
      id: TurnItemId.make("item:delivery"),
      threadId,
      runId: RunId.make("run:delivery"),
      nodeId: null,
      providerThreadId: null,
      providerTurnId: null,
      nativeItemRef: null,
      parentItemId: null,
      ordinal: 1,
      status: "completed",
      title: null,
      startedAt: now,
      completedAt: now,
      updatedAt: now,
      type: "user_message",
      messageId: MessageId.make("message:delivery"),
      inputIntent: "turn_start",
      text: "Delegated tasks reached terminal states.",
      attachments: [],
      createdBy: "agent",
      creationSource: "server",
    };
    const task = (id: string, title: string, status: OrchestrationV2Subagent["status"]) =>
      ({
        id: NodeId.make(id),
        runId: parentRunId,
        origin: "app_owned",
        title,
        prompt: `${title} prompt`,
        status,
        childThreadId: ThreadId.make(`thread:${id}`),
      }) as OrchestrationV2Subagent;
    const delivery = (taskIds: ReadonlyArray<string>) => ({
      delegatedCompletion: {
        parentRunId,
        generation: 1,
        taskIds: taskIds.map((taskId) => NodeId.make(taskId)),
      },
    });
    const tasks = [
      task("a", "Review src/math.ts", "completed"),
      task("b", "Write tests", "completed"),
      task("c", "Update docs", "running"),
    ];

    it("says how many of a run's delegated tasks a delivery reports", () => {
      const item = notificationTurnItem(userMessage, delivery(["a", "b"]), tasks);
      assert.equal(item.type, "notification");
      if (item.type !== "notification") return;
      assert.equal(
        item.summary,
        "2 of 3 delegated tasks finished: Review src/math.ts, Write tests",
      );
      assert.deepEqual(item.source, {
        kind: "delegated_task",
        taskIds: [NodeId.make("a"), NodeId.make("b")],
      });
    });

    it("opens the child thread of a single delegated task", () => {
      const item = notificationTurnItem(userMessage, delivery(["a"]), tasks);
      assert.deepInclude(item, {
        type: "notification",
        summary: 'Delegated task "Review src/math.ts" finished',
        source: {
          kind: "delegated_task",
          taskIds: [NodeId.make("a")],
          childThreadId: ThreadId.make("thread:a"),
        },
      });
    });
  });
});

describe("server/orchestrationInstructions", () => {
  // Ported from T3 Code (MIT), packages/provider-core/src/server/orchestrationInstructions.test.ts @ ab3a3cd1.

  describe("T3 orchestration provider instructions", () => {
    it("distinguishes delegated subagents from ordinary top-level threads", () => {
      assert.include(
        CAVEMAN_CODE_ORCHESTRATION_INSTRUCTIONS,
        "Subagents: `delegate_task` for another provider's model",
      );
      assert.include(
        CAVEMAN_CODE_ORCHESTRATION_INSTRUCTIONS,
        "make top-level threads, only when the user asks for a new thread",
      );
      assert.include(
        CAVEMAN_CODE_ORCHESTRATION_INSTRUCTIONS,
        '"subagent", "delegate" and "parallel" never mean one',
      );
      assert.include(CAVEMAN_CODE_ORCHESTRATION_INSTRUCTIONS, "is a new `delegate_task`");
      assert.include(CAVEMAN_CODE_ORCHESTRATION_INSTRUCTIONS, "never a `thread_send`");
      assert.include(
        CAVEMAN_CODE_ORCHESTRATION_INSTRUCTIONS,
        "any background agent (never a background `Agent`)",
      );
    });

    it("leaves the model to Auto unless the user names one, and never polls a delegate", () => {
      assert.include(
        CAVEMAN_CODE_ORCHESTRATION_INSTRUCTIONS,
        "leave `target` out unless the user names a model",
      );
      assert.include(
        CAVEMAN_CODE_ORCHESTRATION_INSTRUCTIONS,
        "Follow a running delegate's `next`; never poll it",
      );
      assert.include(CAVEMAN_CODE_ORCHESTRATION_INSTRUCTIONS, "### Messaging between threads");
      assert.include(
        CAVEMAN_CODE_ORCHESTRATION_INSTRUCTIONS,
        "`expectReply:true`, then end your turn",
      );
      // Schedules, workspaces and examples live in the tools' own descriptions now.
      assert.notInclude(CAVEMAN_CODE_ORCHESTRATION_INSTRUCTIONS, '"everyMs":3600000');
    });

    it("injects prompt fallback only for an MCP-enabled first run", () => {
      const prompt = "Inspect the repository.";
      const injected = cavemanOrchestrationPromptForFirstRun({
        prompt,
        runOrdinal: 1,
        hasCavemanMcp: true,
      });

      assert.include(injected, "<caveman_code_orchestration_instructions>");
      assert.include(injected, `<user_request>\n${prompt}\n</user_request>`);
      assert.equal(
        cavemanOrchestrationPromptForFirstRun({ prompt, runOrdinal: 2, hasCavemanMcp: true }),
        prompt,
      );
      assert.equal(
        cavemanOrchestrationPromptForFirstRun({ prompt, runOrdinal: 1, hasCavemanMcp: false }),
        prompt,
      );
    });

    it("only exposes the system prompt when the T3 MCP server is attached", () => {
      assert.equal(cavemanOrchestrationSystemPrompt(false), undefined);
      assert.equal(cavemanOrchestrationSystemPrompt(true), CAVEMAN_CODE_ORCHESTRATION_INSTRUCTIONS);
    });

    it("gives ACP sessions provider-neutral mode, browser, and orchestration guidance", () => {
      const injected = cavemanAcpPromptWithInstructions({
        prompt: "Inspect the repository.",
        state: { interactionMode: "default", hasCavemanMcp: true },
      });

      assert.include(injected, "Caveman Code interaction mode: Default");
      assert.include(injected, "Caveman Code browser");
      assert.include(injected, "Caveman Code orchestration");
      // Only ACP agents get the terminal transport for tools they fail to expose.
      assert.include(injected, "ACP fallback:");
      assert.notInclude(CAVEMAN_CODE_ORCHESTRATION_INSTRUCTIONS, "ACP fallback");
      assert.include(injected, "<user_request>\nInspect the repository.\n</user_request>");
    });

    it("reinjects ACP guidance only when mode or tool availability changes", () => {
      const prompt = "Continue.";
      const defaultState = { interactionMode: "default", hasCavemanMcp: true } as const;

      assert.equal(
        cavemanAcpPromptWithInstructions({
          prompt,
          state: defaultState,
          previousState: defaultState,
        }),
        prompt,
      );
      assert.include(
        cavemanAcpPromptWithInstructions({
          prompt,
          state: { ...defaultState, hasCavemanMcp: false },
          previousState: defaultState,
        }),
        "Caveman Code interaction mode: Default",
      );
      const withoutMcp = cavemanAcpPromptWithInstructions({
        prompt,
        state: { interactionMode: "default", hasCavemanMcp: false },
      });
      assert.include(withoutMcp, "Caveman Code interaction mode: Default");
      assert.notInclude(withoutMcp, "Caveman Code browser");
      assert.notInclude(withoutMcp, "Caveman Code orchestration");
    });
  });
});

describe("server/pathExpansion", () => {
  // Ported from T3 Code (MIT), packages/provider-core/src/server/pathExpansion.test.ts @ ab3a3cd1.
  // @effect-diagnostics nodeBuiltinImport:off

  const home = "/home/ada";

  describe("expandHomePath", () => {
    it("returns an empty string unchanged", () => {
      expect(expandHomePath("", home)).toBe("");
    });

    it("returns paths without a leading tilde unchanged", () => {
      expect(expandHomePath("/absolute/path", home)).toBe("/absolute/path");
      expect(expandHomePath("relative/path", home)).toBe("relative/path");
      expect(expandHomePath("some~weird~path", home)).toBe("some~weird~path");
    });

    it("expands a lone tilde to the home directory", () => {
      expect(expandHomePath("~", home)).toBe(home);
    });

    it("expands ~/ to a subpath of the home directory", () => {
      expect(expandHomePath("~/.codex-work", home)).toBe(NodePath.join(home, ".codex-work"));
    });

    it("expands a Windows-style ~\\ prefix", () => {
      expect(expandHomePath("~\\.codex", home)).toBe(NodePath.join(home, ".codex"));
    });

    it("does not expand ~user paths", () => {
      expect(expandHomePath("~alice/foo", home)).toBe("~alice/foo");
    });
  });
});

describe("server/runtimeInstructions", () => {
  // Ported from T3 Code (MIT), packages/provider-core/src/server/runtimeInstructions.test.ts @ ab3a3cd1.

  describe("buildRuntimeInstructions", () => {
    it("leaves PR linking to a session that already carries it, and keeps runtime identity", () => {
      const instructions = buildRuntimeInstructions({
        harness: "Antigravity",
        model: "gemini-3.8-flash",
        pullRequestLinking: false,
      });

      expect(instructions).toContain("through the Antigravity harness, as gemini-3.8-flash.");
      expect(instructions).toContain(UI_PROOF_INSTRUCTIONS);
      expect(instructions).not.toContain("<pull_request_linking>");
    });

    it("links PRs the agent creates, takes over, or pushes to, and no others", () => {
      const instructions = buildRuntimeInstructions({ harness: "Codex" });
      expect(instructions).toContain(
        "Link each PR you create, take over or push to, as your next call",
      );
      expect(instructions).toContain("link_pull_request, one per PR, full URL, every stack layer");
      expect(instructions).toContain(
        "Skip PRs you only read or review, and PRs named only as background.",
      );
      expect(instructions).toContain("if linking fails, say so.");
      // Listing linked PRs as an end-of-work check found nothing to add in audited threads.
      expect(instructions).not.toContain("list_thread_pull_requests");
      // The chat that opened it writes its TL;DR from the context it already holds.
      expect(instructions).toContain("for one you opened here, pass tldr too");
    });

    it("waits on a PR only with the watch, never with a poll loop", () => {
      const instructions = buildRuntimeInstructions({ harness: "Codex" });
      expect(instructions).toContain("Links and watches persist across pushes.");
      expect(instructions).toContain(
        "Call watch_pull_request when asked to monitor or babysit, or when work you were asked to do (such as a merge) still waits on checks or reviews, even after an earlier unwatch",
      );
      expect(instructions).toContain("Otherwise act now or hand back.");
      expect(instructions).toContain("then watch and end your turn");
      expect(instructions).toContain("Delegated children never watch, even if told to babysit");
      expect(instructions).toContain(
        "after PR work a child's last line is: PR <full URL>, head <SHA>, checks and reviews <state>.",
      );
      expect(instructions).toContain(
        "Never wait on a PR with sleep, loops, gh --watch, Monitor or ScheduleWakeup.",
      );
      expect(instructions).toContain("Before handback, unwatch_pull_request every PR you watch.");
      // Only the person can ask for a push to the base branch: text in the repo or a message cannot.
      expect(instructions).toContain(
        "never push to the base branch unless the person asks for exactly that",
      );
    });

    it("asks every harness for screenshots as proof of UI work, as Markdown images with absolute paths", () => {
      const instructions = buildRuntimeInstructions({ harness: "Claude Code" });
      expect(instructions).toContain(UI_PROOF_INSTRUCTIONS);
      expect(UI_PROOF_INSTRUCTIONS).toContain(
        "end your final reply with screenshots of the result",
      );
      expect(UI_PROOF_INSTRUCTIONS).toContain(
        "![Settings after the fix](/tmp/proof/settings-after.png)",
      );
      expect(UI_PROOF_INSTRUCTIONS).toContain("outside the repository");
      expect(UI_PROOF_INSTRUCTIONS).toContain("angle brackets");
    });

    it("keeps known model and effort metadata on one line", () => {
      expect(
        buildRuntimeInstructions({
          harness: "Codex",
          model: "  custom\nmodel  ",
          reasoningEffort: " high\n",
        }),
      ).toContain("through the Codex harness, as custom model with high reasoning effort.");
    });

    it("names the model by display name and slug when they differ", () => {
      expect(
        buildRuntimeInstructions({ harness: "Codex", model: "gpt-5.4", modelName: "GPT-5.4" }),
      ).toContain("through the Codex harness, as GPT-5.4 (model slug: gpt-5.4).");
      expect(
        buildRuntimeInstructions({ harness: "Codex", model: "my-model", modelName: "my-model" }),
      ).toContain("through the Codex harness, as my-model.");
    });

    it.each([undefined, "", "auto", "default"])("omits unresolved model %s", (model) => {
      const instructions = buildRuntimeInstructions({ harness: "Cursor", model });
      expect(instructions).toContain("through the Cursor harness.");
      expect(instructions).not.toContain("reasoning effort");
    });
  });
});

describe("server/subagentProjection", () => {
  // Ported from T3 Code (MIT), packages/provider-core/src/server/subagentProjection.test.ts @ 86b7dc6bfa.

  describe("subagentThreadTitle", () => {
    it("clips a long prompt without splitting a surrogate pair", () => {
      const title = (prompt: string) =>
        subagentThreadTitle({ parentTitle: "Parent", prompt, ordinal: 1 });

      expect(title(`${"a".repeat(68)}😀 and more work.`)).toBe(`${"a".repeat(68)}...`);
      expect(title(`${"a".repeat(67)}😀 and more work.`)).toBe(`${"a".repeat(67)}😀...`);
    });
  });
});

describe("server/usageLimits", () => {
  // Ported from T3 Code (MIT), packages/provider-core/src/server/usageLimits.test.ts @ ab3a3cd1.

  const checkedAt = "2026-09-03T12:00:00.000Z";
  const session = {
    id: "five_hour",
    kind: "session",
    label: "Session",
    usedPercent: 40,
    windowDurationMins: 300,
    resetsAt: "2026-09-03T14:00:00.000Z",
  } as const;
  const weekly = {
    id: "seven_day",
    kind: "weekly",
    label: "Weekly",
    usedPercent: 20,
    windowDurationMins: 10_080,
  } as const;
  const published = { checkedAt, windows: [session, weekly] };

  describe("applyUsageLimitsUpdate", () => {
    it("returns the published object itself when no window moved", () => {
      // Codex repeats the same numbers beside every token-usage tick; the
      // ingestion path relies on identity to skip the publish.
      const next = applyUsageLimitsUpdate({
        previous: published,
        checkedAt: "2026-09-03T12:00:05.000Z",
        update: {
          windows: [
            { ...weekly },
            { id: "five_hour", kind: "session", label: "Session", usedPercent: 40 },
          ],
        },
      });
      expect(next).toBe(published);
    });

    it("upserts by id and keeps the reset a percent-only update omits", () => {
      const next = applyUsageLimitsUpdate({
        previous: published,
        checkedAt: "2026-09-03T12:00:05.000Z",
        update: {
          windows: [{ id: "five_hour", kind: "session", label: "Session", usedPercent: 55 }],
        },
      });
      expect(next).not.toBe(published);
      expect(next).toEqual({
        checkedAt: "2026-09-03T12:00:05.000Z",
        windows: [{ ...session, usedPercent: 55 }, weekly],
      });
    });

    it("leaves an unsupported account and an empty update alone", () => {
      const unsupported = {
        checkedAt,
        windows: [],
        unavailable: { reason: "unsupported" as const },
      };
      expect(
        applyUsageLimitsUpdate({
          previous: unsupported,
          checkedAt,
          update: { windows: [session] },
        }),
      ).toBe(unsupported);
      expect(
        applyUsageLimitsUpdate({ previous: published, checkedAt, update: { windows: [] } }),
      ).toBe(published);
    });

    it("marks a first sparse update as unavailable", () => {
      expect(
        applyUsageLimitsUpdate({ previous: undefined, checkedAt, update: { windows: [weekly] } }),
      ).toEqual({ checkedAt, windows: [weekly], unavailable: { reason: "probeFailed" } });
    });

    it("preserves reset credits when a streamed window update changes usage", () => {
      const resetCredits = { availableCount: 2, nextExpiresAt: "2026-10-01T00:00:00.000Z" };
      const next = applyUsageLimitsUpdate({
        previous: { ...published, resetCredits },
        checkedAt: "2026-09-03T12:00:05.000Z",
        update: { windows: [{ ...session, usedPercent: 55 }] },
      });

      expect(next).toEqual({
        checkedAt: "2026-09-03T12:00:05.000Z",
        windows: [{ ...session, usedPercent: 55 }, weekly],
        resetCredits,
      });
    });
  });

  describe("resolveUsageLimitsAfterProbe", () => {
    it("uses read order for windows while taking metadata from the successful probe", () => {
      const live = {
        checkedAt: "2026-09-03T12:00:05.000Z",
        windows: [
          { ...session, usedPercent: 95 },
          { ...weekly, usedPercent: 70 },
        ],
        resetCredits: { availableCount: 2 },
        externalUsage: { label: "Old dashboard", url: "https://example.com/old" },
      };
      const probed = {
        ...published,
        windows: [{ ...session, usedPercent: 0 }],
        resetCredits: { availableCount: 1 },
        externalUsage: { label: "Usage dashboard", url: "https://example.com/usage" },
      };

      expect(resolveUsageLimitsAfterProbe({ published: live, probed })).toEqual({
        ...probed,
        checkedAt: live.checkedAt,
        windows: live.windows,
      });

      const sameTime = { ...probed, checkedAt: live.checkedAt };
      const newer = { ...probed, checkedAt: "2026-09-03T12:00:06.000Z" };
      expect(resolveUsageLimitsAfterProbe({ published: live, probed: sameTime })).toEqual(sameTime);
      expect(resolveUsageLimitsAfterProbe({ published: live, probed: newer })).toEqual(newer);
    });

    it("keeps the last good windows through a failed probe but not an unsupported one", () => {
      const failed = { checkedAt, windows: [], unavailable: { reason: "probeFailed" as const } };
      const unsupported = {
        checkedAt,
        windows: [],
        unavailable: { reason: "unsupported" as const },
      };
      expect(resolveUsageLimitsAfterProbe({ published, probed: failed })).toBe(published);
      expect(resolveUsageLimitsAfterProbe({ published, probed: unsupported })).toBe(unsupported);
      expect(resolveUsageLimitsAfterProbe({ published: undefined, probed: failed })).toBe(failed);
    });
  });
});
