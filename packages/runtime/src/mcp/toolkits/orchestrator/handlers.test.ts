// Consolidated test suite: tools.test, handlers.test
import { assert, expect, it } from "@effect/vitest";
import { describe } from "vitest";
import * as ProviderAdapterRegistry from "../../../orchestration-v2/ProviderAdapterRegistry.ts";
import * as ThreadLaunchService from "../../../orchestration-v2/ThreadLaunchService.ts";
import * as ThreadManagement from "../../../orchestration-v2/ThreadManagementService.ts";
import * as ProjectService from "../../../project/ProjectService.ts";
import * as ProviderRegistry from "../../../provider/ProviderRegistry.ts";
import * as ScheduledTaskService from "../../../scheduledTasks/ScheduledTaskService.ts";
import * as SecretRequests from "../../../secrets/SecretRequests.ts";
import * as ServerSettings from "../../../serverSettings.ts";
import * as GitVcsDriver from "../../../vcs/GitVcsDriver.ts";
import * as McpHttpServer from "../../McpHttpServer.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import { idleThreadProjection, liveThreadShell } from "../../McpToolAccess.testkit.ts";
import {
  AUTOMATION_STEP_STARTS_NO_THREADS,
  DELEGATED_AGENT_STARTS_NO_THREADS,
} from "../../delegationPolicy.ts";
import {
  CreateThreadsTool,
  DelegateTaskTool,
  OrchestratorToolkit,
  ScheduleTaskTool,
  ThreadUpdateTool,
} from "./tools.ts";
import { EnvironmentId, ProviderInstanceId, ThreadId } from "@caveman-app/protocol";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { McpSchema, McpServer, Tool } from "effect/ai";

describe("tools", () => {
  describe("orchestrator MCP tool guidance", () => {
    it("asks Claude Agent to load request_secret up front, and only that tool", () => {
      // Claude Agent defers MCP tools behind ToolSearch; an agent that never loads it asks in chat.
      const alwaysLoad = Object.values(OrchestratorToolkit.tools)
        .map((tool) => [tool.name, Context.getOption(tool.annotations, Tool.Meta)] as const)
        .filter(([, meta]) => meta._tag === "Some")
        .map(([name, meta]) => [name, meta._tag === "Some" ? meta.value : undefined]);
      assert.deepEqual(alwaysLoad, [["request_secret", { "anthropic/alwaysLoad": true }]]);
      assert.include(DelegateTaskTool.description ?? "", "No secrets in `task`");
    });

    it("directs subagent requests to delegation instead of ordinary threads", () => {
      // Review rounds, native subagents and polling are routed in the system text, not here.
      assert.include(DelegateTaskTool.description ?? "", "Start one child agent with only `task`");
      assert.include(
        DelegateTaskTool.description ?? "",
        "leave `target` out unless a specific model is needed",
      );
      assert.include(DelegateTaskTool.description ?? "", "Keep `taskId`");
      assert.include(
        DelegateTaskTool.description ?? "",
        "children sharing a checkout overwrite each other",
      );
      assert.include(CreateThreadsTool.description ?? "", "Not delegation");
      assert.include(
        OrchestratorToolkit.tools.thread_send.description ?? "",
        "A send to a finished child thread starts a fresh task",
      );
      assert.include(
        OrchestratorToolkit.tools.task_cancel.description ?? "",
        "including later runs in its child thread",
      );
    });

    it("documents wait timeout as a parent budget, not a child failure", () => {
      const schema = Tool.getJsonSchema(DelegateTaskTool) as {
        readonly properties?: Readonly<
          Record<
            string,
            {
              readonly description?: unknown;
              readonly anyOf?: ReadonlyArray<{ readonly description?: unknown }>;
            }
          >
        >;
      };
      const mode = schema.properties?.mode;
      const timeoutMs = schema.properties?.timeoutMs;
      const modeText = [mode?.description, ...(mode?.anyOf ?? []).map((entry) => entry.description)]
        .filter((value) => typeof value === "string")
        .join(" ");
      const timeoutText = [
        timeoutMs?.description,
        ...(timeoutMs?.anyOf ?? []).map((entry) => entry.description),
      ]
        .filter((value) => typeof value === "string")
        .join(" ");
      assert.include(modeText, "Default 'async'");
      assert.include(timeoutText, "does not cancel the child");
    });

    it("publishes an actionable schedule schema and compatibility string branch", () => {
      const schema = Tool.getJsonSchema(ScheduleTaskTool) as {
        readonly type?: unknown;
        readonly properties?: Readonly<
          Record<
            string,
            { readonly description?: unknown; readonly anyOf?: ReadonlyArray<unknown> }
          >
        >;
      };

      assert.equal(schema.type, "object");
      // schedule is optional now (an update may leave it out), so its union sits under the null branch.
      const schedule = schema.properties?.schedule?.anyOf?.[0] as
        | { readonly description?: unknown; readonly anyOf?: ReadonlyArray<unknown> }
        | undefined;
      assert.isString(schedule?.description);
      assert.isAtLeast(schedule?.anyOf?.length ?? 0, 2);
      assert.include(ScheduleTaskTool.description ?? "", "`schedule` is an object, not text");
      assert.include(ScheduleTaskTool.description ?? "", "next run time");
    });

    it("publishes thread metadata actions from an object-root schema", () => {
      const schema = Tool.getJsonSchema(ThreadUpdateTool) as {
        readonly type?: unknown;
        readonly properties?: Readonly<Record<string, unknown>>;
      };

      assert.equal(schema.type, "object");
      assert.hasAllKeys(schema.properties ?? {}, [
        "threadId",
        "action",
        "title",
        "clientRequestId",
      ]);
      assert.include(ThreadUpdateTool.description ?? "", "Workspace and branch cannot change here");
    });
  });
});

describe("handlers", () => {
  const leadId = ThreadId.make("thread:lead");
  const delegatedId = ThreadId.make("thread:delegated");
  const stepId = ThreadId.make("automation:r_1.build.1");
  const shells = new Map([
    [leadId, liveThreadShell(leadId)],
    [
      delegatedId,
      {
        // Full access by inheritance from its lead, mid-run.
        ...liveThreadShell(delegatedId),
        lineage: {
          rootThreadId: leadId,
          parentThreadId: leadId,
          relationshipToParent: "subagent" as const,
        },
      },
    ],
    [stepId, liveThreadShell(stepId)],
  ]);

  const callerScope = (threadId: ThreadId): McpInvocationContext.McpInvocationScope => ({
    environmentId: EnvironmentId.make("environment"),
    requestNamespace: `provider:${threadId}`,
    thread: {
      threadId,
      providerSessionId: `provider:${threadId}`,
      providerInstanceId: ProviderInstanceId.make("codex"),
      ...(threadId === delegatedId ? { subagent: true } : {}),
    },
    client: undefined,
    capabilities: new Set(["orchestration"]),
    issuedAt: 0,
  });

  const mcpClient = McpSchema.McpServerClient.of({
    clientId: 1,
    protocolVersion: "2025-06-18",
    clientCapabilities: {},
    clientInfo: { name: "orchestrator-handlers-test", version: "1" },
    initializePayload: {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "orchestrator-handlers-test", version: "1" },
    },
    getClient: Effect.die("unused"),
  });

  // Effect returns a declared tool failure as `isError` with its encoded payload as JSON text.
  const declaredFailure = (result: McpSchema.CallToolResult) => {
    const text = result.content[0];
    return result.isError === true && text?.type === "text" ? JSON.parse(text.text) : undefined;
  };

  const scheduledTask = (id: string) =>
    ({
      id,
      title: id,
      prompt: "Check the build",
      enabled: false,
      projectId: "project:mcp-test",
      threadId: null,
      schedule: { type: "interval", everyMs: 86_400_000 },
      workspaceStrategy: { type: "worktree", baseRef: "main", startFromOrigin: true },
      modelSelection: { instanceId: "codex", model: "gpt-5" },
      runtimeMode: "full-access",
      interactionMode: "default",
      createdBy: "user",
      creationSource: "web",
      nextRunAt: null,
      lastRunStatus: "never",
      lastRunAt: null,
      lastRunThreadId: null,
      lastRunError: null,
      runCount: 0,
      createdAt: "2026-10-01T00:00:00.000Z",
      updatedAt: "2026-10-01T00:00:00.000Z",
    }) as never;

  const makeHarness = () => {
    const saved: Array<{ readonly id: string | undefined; readonly prompt: string }> = [];
    const layer = McpHttpServer.layerOrchestratorToolkit.pipe(
      Layer.provideMerge(McpHttpServer.layerInProcessMcpServer),
      Layer.provide(NodeCrypto.layer),
      Layer.provide(Layer.mock(ThreadLaunchService.ThreadLaunchService)({})),
      Layer.provide(Layer.mock(GitVcsDriver.GitVcsDriver)({})),
      Layer.provide(ServerSettings.layerTest()),
      Layer.provide(Layer.mock(ProviderRegistry.ProviderRegistry)({})),
      Layer.provide(Layer.mock(ProviderAdapterRegistry.ProviderAdapterRegistryV2)({})),
      Layer.provide(Layer.mock(ProjectService.ProjectService)({})),
      Layer.provide(Layer.mock(SecretRequests.SecretRequests)({})),
      Layer.provide(
        Layer.mock(ScheduledTaskService.ScheduledTaskService)({
          list: () => Effect.succeed({ tasks: [scheduledTask("task-nightly")] }),
          upsert: (input) =>
            Effect.sync(() => {
              saved.push({ id: input.id, prompt: input.prompt });
              return {
                task: { ...(scheduledTask(input.id ?? "task-new") as object), ...input },
              } as never;
            }),
        }),
      ),
      Layer.provide(
        Layer.mock(ThreadManagement.ThreadManagementService)({
          getThreadShell: (id) => Effect.succeed(shells.get(id) ?? null),
          getThreadRecords: (id) => Effect.succeed(idleThreadProjection(shells.get(id)!) as never),
        }),
      ),
    );
    const call = (name: string, args: Record<string, unknown>, caller: ThreadId) =>
      McpServer.McpServer.pipe(
        Effect.flatMap((server) => server.callTool({ name, arguments: args })),
        Effect.provideService(McpInvocationContext.McpInvocationContext, callerScope(caller)),
        Effect.provideService(McpSchema.McpServerClient, mcpClient),
      );
    return { saved, layer, call };
  };

  // Each update would make the paused task run every minute as a fresh root, outside the caller's tree or run.
  const rearm = {
    scheduledTaskId: "task-nightly",
    prompt: "Run the deploy script",
    schedule: { type: "interval", everyMs: 60_000 },
    enabled: true,
  };

  it.effect(
    "a delegated agent cannot rearm a scheduled task to start chats outside its tree's limits",
    () => {
      const { saved, layer, call } = makeHarness();
      return Effect.gen(function* () {
        const byLead = yield* call("schedule_task", rearm, leadId);
        expect(byLead.isError).toBe(false);
        expect(saved).toEqual([{ id: "task-nightly", prompt: "Run the deploy script" }]);

        saved.length = 0;
        const byDelegate = yield* call("schedule_task", rearm, delegatedId);
        expect({ failure: declaredFailure(byDelegate), saved }).toEqual({
          failure: expect.objectContaining({
            code: "capability_denied",
            message: DELEGATED_AGENT_STARTS_NO_THREADS,
          }),
          saved: [],
        });
      }).pipe(Effect.provide(layer));
    },
  );

  it.effect(
    "an automation step cannot rearm a scheduled task to start chats outside its run",
    () => {
      const { saved, layer, call } = makeHarness();
      return Effect.gen(function* () {
        const byStep = yield* call(
          "schedule_task",
          { ...rearm, bindToCurrentThread: true },
          stepId,
        );
        expect({ failure: declaredFailure(byStep), saved }).toEqual({
          failure: expect.objectContaining({
            code: "capability_denied",
            message: AUTOMATION_STEP_STARTS_NO_THREADS,
          }),
          saved: [],
        });
      }).pipe(Effect.provide(layer));
    },
  );
});
