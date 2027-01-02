// Consolidated test suite: delegationPolicy.test, threadAccess.test, clientToolThreads.test, advertisedJsonSchema.test, ThreadMetadataMcpService.test, McpInvocationContext.test
import { expect, it } from "@effect/vitest";
import { afterEach, describe, test } from "vitest";
import {
  claudeClientMcp,
  claudeMcpQueryOverrides,
} from "../orchestration-v2/Adapters/ClaudeAdapterV2.ts";
import {
  codexMcpServersOf,
  codexThreadRuntimeParams,
} from "../orchestration-v2/Adapters/CodexAdapterV2.ts";
import { OrchestratorProjectionError } from "../orchestration-v2/Orchestrator.ts";
import * as ThreadManagement from "../orchestration-v2/ThreadManagementService.ts";
import * as McpInvocationContext from "./McpInvocationContext.ts";
import { liveThreadShell } from "./McpToolAccess.testkit.ts";
import * as ThreadMetadataMcp from "./ThreadMetadataMcpService.ts";
import { advertisedJsonSchema } from "./advertisedJsonSchema.ts";
import { cavemanRuntimeTools } from "./cavemanRuntimeTools.ts";
import { clientToolThreads } from "./clientToolThreads.ts";
import {
  anchorModel,
  defaultChildModel,
  delegationRefusal,
  resolveChildSelection,
} from "./delegationPolicy.ts";
import { readThread } from "./threadAccess.ts";
import { ProjectToolkit } from "./toolkits/project/tools.ts";
import { ThreadToolkit } from "./toolkits/thread/tools.ts";
import {
  EnvironmentId,
  McpCapabilityUnavailableError,
  PreviewAutomationUnavailableError,
  ProviderInstanceId,
  ThreadId,
} from "@caveman-app/protocol";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import { Tool } from "effect/ai";

describe("delegationPolicy", () => {
  const provider = (...slugs: string[]) => ({ models: slugs.map((slug) => ({ slug })) }) as never;

  describe("agents at once", () => {
    // Settings > Agents: eight at once, two levels deep, a thousand tokens.
    const settings = { maxDepth: 2, maxConcurrent: 8, treeTokenCeiling: 1000 };
    const full = (atOnce: number) =>
      `Not delegated: ${atOnce} delegated agents are already working in this task. Wait for one to finish (its result wakes you), then delegate again.`;

    it("Settings' number is how many work at once under a chat, and the refusal says it", () => {
      expect(
        delegationRefusal(settings, { callerDepth: 0, running: 7, tokens: 0 }),
      ).toBeUndefined();
      expect(delegationRefusal(settings, { callerDepth: 0, running: 8, tokens: 0 })).toBe(full(8));
      expect(
        delegationRefusal(
          { ...settings, maxConcurrent: 32 },
          { callerDepth: 0, running: 31, tokens: 0 },
        ),
      ).toBeUndefined();
      expect(
        delegationRefusal(
          { ...settings, maxConcurrent: 32 },
          { callerDepth: 0, running: 32, tokens: 0 },
        ),
      ).toBe(full(32));
    });

    it("how deep agents nest and the tree's token ceiling hold beside it", () => {
      expect(delegationRefusal(settings, { callerDepth: 2, running: 0, tokens: 0 })).toContain(
        "at most 2 levels",
      );
      expect(delegationRefusal(settings, { callerDepth: 0, running: 0, tokens: 1000 })).toContain(
        "used their budget",
      );
    });
  });

  describe("child model selection", () => {
    const anthropic = provider(
      "anthropic/claude-opus-5-5",
      "anthropic/claude-sonnet-5-5",
      "anthropic/claude-haiku-5-5",
      "openai/gpt-6-luna",
    );

    it("resolves a class within the parent model's provider and family", () => {
      const resolve = (model: string) =>
        defaultChildModel({
          provider: anthropic,
          parentModel: "anthropic/claude-opus-5-5",
          agentType: { model },
        });
      expect(resolve("fast")).toBe("anthropic/claude-haiku-5-5");
      expect(resolve("base")).toBe("anthropic/claude-sonnet-5-5");
      expect(resolve("frontier")).toBe("anthropic/claude-opus-5-5");
      // An alias still works, an unknown family gets no class.
      expect(resolve("haiku")).toBe("anthropic/claude-haiku-5-5");
      expect(
        defaultChildModel({
          provider: provider("deepseek/deepseek-v4.1-flash"),
          parentModel: "deepseek/deepseek-v4.1-flash",
          agentType: { model: "fast" },
        }),
      ).toBeUndefined();
    });

    it("on the parent's engine resolves like defaultChildModel; another engine's child takes only an exact id", () => {
      expect(
        resolveChildSelection({
          provider: anthropic,
          parentModel: "anthropic/claude-sonnet-5-5",
          sameEngine: true,
          wanted: "frontier",
        }),
      ).toBe("anthropic/claude-opus-5-5");
      expect(
        resolveChildSelection({
          provider: anthropic,
          parentModel: "anthropic/claude-sonnet-5-5",
          sameEngine: true,
          wanted: undefined,
        }),
      ).toBeUndefined();
      expect(
        resolveChildSelection({
          provider: anthropic,
          parentModel: "x",
          sameEngine: false,
          wanted: "frontier",
        }),
      ).toBeUndefined();
      expect(
        resolveChildSelection({
          provider: anthropic,
          parentModel: "x",
          sameEngine: false,
          wanted: "openai/gpt-6-luna",
        }),
      ).toBe("openai/gpt-6-luna");
    });

    it("under an Auto lead, a class anchors on the engine's first model of a family the table knows (as steps do)", () => {
      const auto = provider(
        "caveman-auto",
        "anthropic/claude-sonnet-5-5",
        "anthropic/claude-haiku-5-5",
        "anthropic/claude-opus-5-5",
      );
      expect(anchorModel(auto, "caveman-auto")).toBe("anthropic/claude-sonnet-5-5");
      expect(anchorModel(auto, "auto")).toBe("anthropic/claude-sonnet-5-5");
      expect(anchorModel(auto, "anthropic/claude-opus-5-5")).toBe("anthropic/claude-opus-5-5");
      expect(
        defaultChildModel({
          provider: auto,
          parentModel: "caveman-auto",
          agentType: { model: "fast" },
        }),
      ).toBe("anthropic/claude-haiku-5-5");
      expect(
        resolveChildSelection({
          provider: auto,
          parentModel: "caveman-auto[1m]",
          sameEngine: true,
          wanted: "frontier",
        }),
      ).toBe("anthropic/claude-opus-5-5");
      expect(
        defaultChildModel({ provider: auto, parentModel: "auto", agentType: { model: "haiku" } }),
      ).toBe("anthropic/claude-haiku-5-5");
    });
  });
});

describe("threadAccess", () => {
  const bareId = ThreadId.make("5d0b4a3e-8c1f-4a52-9d37-2f6c7e1b9a04");
  const client: McpInvocationContext.McpInvocationScope = {
    environmentId: EnvironmentId.make("environment:thread-access"),
    requestNamespace: "client:thread-access",
    thread: undefined,
    client: { sessionId: "thread-access", label: "Claude Code", access: "full-access" },
    capabilities: new Set(["orchestration"]),
    issuedAt: 1,
  };

  const readBare = (existing: ReadonlyArray<ThreadId>) =>
    readThread(bareId).pipe(
      Effect.flip,
      Effect.provideService(McpInvocationContext.McpInvocationContext, client),
      Effect.provide(
        Layer.mock(ThreadManagement.ThreadManagementService)({
          getThreadShell: (threadId) =>
            Effect.succeed(existing.includes(threadId) ? liveThreadShell(threadId) : null),
        }),
      ),
    );

  it.effect("points a bare uuid at the mcp: thread it belongs to", () =>
    Effect.gen(function* () {
      const error = yield* readBare([ThreadId.make(`mcp:${bareId}`)]);

      expect(error.code).toBe("thread_not_found");
      expect(error.message).toBe(`The thread was not found. Did you mean \`mcp:${bareId}\`?`);
    }),
  );

  it.effect("keeps the plain message for an id that matches nothing", () =>
    Effect.gen(function* () {
      const error = yield* readBare([]);

      expect(error.code).toBe("thread_not_found");
      expect(error.message).toBe("The thread was not found.");
    }),
  );
});

describe("clientToolThreads", () => {
  const tool = {
    name: "lookup_order",
    description: "Looks an order up.",
    input_schema: { type: "object", properties: { id: { type: "string" } } },
  };
  const session = (threadId: string) => ({
    environmentId: EnvironmentId.make("env"),
    threadId: ThreadId.make(threadId),
    providerSessionId: "mcp-session",
    providerInstanceId: ProviderInstanceId.make("claudeAgent"),
    endpoint: "http://127.0.0.1:43123/mcp",
    authorizationHeader: "Bearer thread-token",
    browserToolsAvailable: false,
  });

  afterEach(() => clientToolThreads.clear());

  test("Claude Agent: the client server and its allow rules for a thread with custom tools, nothing for any other", () => {
    clientToolThreads.set("caveman:with", [tool]);
    expect(claudeClientMcp("caveman:without", session("caveman:without"))).toBeUndefined();
    const client = claudeClientMcp("caveman:with", session("caveman:with"))!;
    expect(client.server).toMatchObject({
      type: "http",
      url: "http://127.0.0.1:43123/mcp/client",
      headers: { Authorization: "Bearer thread-token" },
    });
    expect(client.allowedTools).toEqual(["mcp__client__lookup_order"]);
    expect(
      claudeMcpQueryOverrides({
        mcpSession: session("caveman:with"),
        readOnlySandbox: false,
        clientRules: client.allowedTools,
      }).allowedTools,
    ).toContain("mcp__client__lookup_order");
  });

  test("Codex: the client server is in the thread's config only when it has custom tools", () => {
    const servers = (clientTools?: boolean) =>
      codexMcpServersOf(
        codexThreadRuntimeParams({
          mcpSession: session("caveman:with"),
          ...(clientTools ? { clientTools } : {}),
        }).config,
      ) as Record<string, Record<string, unknown>>;
    expect(servers().client).toBeUndefined();
    expect(servers(true).client).toMatchObject({
      url: "http://127.0.0.1:43123/mcp/client",
      http_headers: { Authorization: "Bearer thread-token" },
      default_tools_approval_mode: "approve",
    });
  });

  test("the Caveman engine: the client tools declared for that thread (provider-caveman attaches the server)", () => {
    clientToolThreads.set("caveman:with", [tool]);
    const client = cavemanRuntimeTools.client!;
    expect(client.tools("caveman:without")).toEqual([]);
    expect(client.tools("caveman:with")).toEqual([
      {
        tool: "lookup_order",
        description: "Looks an order up.",
        input: tool.input_schema,
        timeoutMs: 24 * 60 * 60 * 1_000,
      },
    ]);
    expect(client.endpoint("http://127.0.0.1:43123/mcp")).toBe("http://127.0.0.1:43123/mcp/client");
  });
});

describe("advertisedJsonSchema", () => {
  it("drops JSON noise, merges tagged unions, and keeps null that was declared", () => {
    const Every = Schema.Struct({ ms: Schema.Int });
    const tool = Tool.make("example", {
      parameters: Schema.Struct({
        threadId: Schema.optional(Schema.NullOr(Schema.String)),
        beforeRunId: Schema.NullOr(Schema.String),
        limit: Schema.optional(Schema.Int),
        // Indistinguishable from `optional(String)` in JSON, so its null is dropped too.
        cursor: Schema.optionalKey(Schema.NullOr(Schema.String)),
        every: Schema.Union([Every, Schema.fromJsonString(Every)]),
        target: Schema.optional(
          Schema.NullOr(
            Schema.Union([
              Schema.Struct({ kind: Schema.Literal("url"), url: Schema.String }),
              Schema.Struct({ kind: Schema.Literal("number"), number: Schema.Int }),
            ]),
          ),
        ),
      }),
    });

    expect(advertisedJsonSchema(tool)).toEqual({
      type: "object",
      properties: {
        threadId: { anyOf: [{ type: "string" }, { type: "null" }] },
        beforeRunId: { anyOf: [{ type: "string" }, { type: "null" }] },
        limit: { type: "integer" },
        cursor: { type: "string" },
        every: { type: "object", properties: { ms: { type: "integer" } }, required: ["ms"] },
        target: {
          anyOf: [
            {
              type: "object",
              properties: {
                kind: { type: "string", enum: ["url", "number"] },
                url: { type: "string" },
                number: { type: "integer" },
              },
              required: ["kind"],
            },
            { type: "null" },
          ],
        },
      },
      required: ["beforeRunId", "every"],
    });
  });

  it("offers agents the null that moves a queued run to the end or clears a project field", () => {
    const nullable = (tool: Tool.Any, names: ReadonlyArray<string>) => {
      const { properties } = advertisedJsonSchema(tool) as {
        readonly properties: Record<string, { readonly anyOf?: ReadonlyArray<{ type?: unknown }> }>;
      };
      return Object.fromEntries(
        names.map((name) => [
          name,
          properties[name]?.anyOf?.some((branch) => branch.type === "null") ?? false,
        ]),
      );
    };

    expect(nullable(ThreadToolkit.tools.queue, ["beforeRunId"])).toEqual({ beforeRunId: true });
    expect(
      nullable(ProjectToolkit.tools.project_update, [
        "defaultModelSelection",
        "projectIcon",
        "faviconPath",
        "defaultThreadEnvMode",
      ]),
    ).toEqual({
      defaultModelSelection: true,
      projectIcon: true,
      faviconPath: true,
      defaultThreadEnvMode: true,
    });
  });
});

describe("ThreadMetadataMcpService", () => {
  const threadId = ThreadId.make("thread:metadata-caller");
  const scope: McpInvocationContext.McpInvocationScope = {
    environmentId: EnvironmentId.make("environment:metadata-test"),
    requestNamespace: "provider-session:metadata-test",
    thread: {
      threadId,
      providerSessionId: "provider-session:metadata-test",
      providerInstanceId: ProviderInstanceId.make("codex"),
    },
    client: undefined,
    capabilities: new Set(["orchestration"]),
    issuedAt: 1,
  };

  function layerService(
    getThreadShell: ThreadManagement.ThreadManagementService["Service"]["getThreadShell"],
  ) {
    return ThreadMetadataMcp.layer.pipe(
      Layer.provide(
        Layer.merge(
          Layer.mock(ThreadManagement.ThreadManagementService)({
            getThreadShell,
            getThreadRecords: () => Effect.die("projection must not load after shell failure"),
          } satisfies Partial<ThreadManagement.ThreadManagementService["Service"]>),
          NodeCrypto.layer,
        ),
      ),
    );
  }

  const updateCallingThread = Effect.gen(function* () {
    const service = yield* ThreadMetadataMcp.ThreadMetadataMcpService;
    return yield* service.update(scope, {
      action: "rename",
      title: "Renamed thread",
      clientRequestId: "metadata-caller-classification",
    });
  });

  it.effect("reports an absent calling thread as thread_not_found", () =>
    Effect.gen(function* () {
      const error = yield* updateCallingThread.pipe(
        Effect.provide(layerService(() => Effect.succeed(null))),
        Effect.flip,
      );

      expect(error.code).toBe("thread_not_found");
    }),
  );

  it.effect("keeps calling-thread storage failures as orchestration errors", () =>
    Effect.gen(function* () {
      const error = yield* updateCallingThread.pipe(
        Effect.provide(
          layerService(() =>
            Effect.fail(
              new OrchestratorProjectionError({
                threadId,
                cause: new Error("storage unavailable"),
              }),
            ),
          ),
        ),
        Effect.flip,
      );

      expect(error.code).toBe("orchestration_error");
    }),
  );
});

describe("McpInvocationContext", () => {
  it.effect("reports the scoped credential context when preview capability is unavailable", () => {
    const invocation: McpInvocationContext.McpInvocationScope = {
      environmentId: EnvironmentId.make("environment-1"),
      requestNamespace: "provider-session-1",
      thread: {
        threadId: ThreadId.make("thread-1"),
        providerSessionId: "provider-session-1",
        providerInstanceId: ProviderInstanceId.make("codex"),
      },
      client: undefined,
      capabilities: new Set(),
      issuedAt: 1,
    };

    return Effect.gen(function* () {
      const error = yield* McpInvocationContext.requireMcpCapability("preview").pipe(
        Effect.provideService(McpInvocationContext.McpInvocationContext, invocation),
        Effect.flip,
      );

      expect(error).toBeInstanceOf(PreviewAutomationUnavailableError);
      expect(error).toMatchObject({
        capability: "preview",
        environmentId: invocation.environmentId,
        threadId: invocation.thread?.threadId,
        providerSessionId: invocation.thread?.providerSessionId,
        providerInstanceId: invocation.thread?.providerInstanceId,
      });
      expect(error.message).toContain("MCP credential does not grant the preview capability");
      expect(error.message).toContain("use a headless browser from the shell");
    });
  });

  it.effect("reports other missing capabilities with the neutral error", () => {
    const invocation: McpInvocationContext.McpInvocationScope = {
      environmentId: EnvironmentId.make("environment-1"),
      requestNamespace: "provider-session-1",
      thread: {
        threadId: ThreadId.make("thread-1"),
        providerSessionId: "provider-session-1",
        providerInstanceId: ProviderInstanceId.make("codex"),
      },
      client: undefined,
      capabilities: new Set(["preview"]),
      issuedAt: 1,
    };

    return Effect.gen(function* () {
      const error = yield* McpInvocationContext.requireMcpCapability("pull-requests").pipe(
        Effect.provideService(McpInvocationContext.McpInvocationContext, invocation),
        Effect.flip,
      );

      expect(error).toBeInstanceOf(McpCapabilityUnavailableError);
      expect(error).toMatchObject({
        capability: "pull-requests",
        threadId: invocation.thread?.threadId,
      });

      const scope = yield* McpInvocationContext.requireMcpCapability("preview").pipe(
        Effect.provideService(McpInvocationContext.McpInvocationContext, invocation),
      );
      expect(scope).toBe(invocation);
    });
  });

  it.effect("refuses thread-owned capabilities to a caller signed in from outside a thread", () => {
    const invocation: McpInvocationContext.McpInvocationScope = {
      environmentId: EnvironmentId.make("environment-1"),
      requestNamespace: "client:session-1",
      thread: undefined,
      client: { sessionId: "session-1", label: "Claude Code", access: "auto" },
      capabilities: new Set(["preview", "orchestration"]),
      issuedAt: 1,
    };

    return Effect.gen(function* () {
      const error = yield* McpInvocationContext.requireThreadMcpCapability("preview").pipe(
        Effect.provideService(McpInvocationContext.McpInvocationContext, invocation),
        Effect.flip,
      );
      expect(error).toBeInstanceOf(PreviewAutomationUnavailableError);
      expect(error).toMatchObject({ capability: "preview", environmentId: "environment-1" });
      expect(error.threadId).toBeUndefined();
    });
  });
});
