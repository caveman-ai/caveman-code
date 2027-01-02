import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { ProjectId } from "./baseSchemas.ts";
import { OrchestrationDispatchCommandError } from "./orchestrationDispatch.ts";
import { OrchestrationProjectShell } from "./orchestrationProject.ts";
import {
  OrchestratorMcpCreateThreadsInput,
  OrchestratorMcpDelegateTaskInput,
  OrchestratorMcpDelegateTaskResult,
  OrchestratorMcpThreadInterruptInput,
  OrchestratorMcpThreadListInput,
  OrchestratorMcpThreadReadInput,
  OrchestratorMcpThreadSendInput,
  OrchestratorMcpThreadWaitInput,
} from "./orchestratorMcp.ts";
import {
  ProjectCreatePayload,
  ProjectFaviconPath,
  ProjectMutation,
  ProjectReadFileError,
  ProjectSearchContentsError,
  ProjectSearchContentsInput,
  ProjectSearchEntriesError,
  ProjectSearchEntriesInput,
  ProjectUpdatePayload,
  ProjectWriteFileError,
  ReceivedProjectIcon,
  StoredProjectIcon,
} from "./project.ts";
import { ThreadMetadataMcpUpdateInput } from "./threadMetadataMcp.ts";
import { ThreadPullRequestLink } from "./threadPullRequest.ts";
import { assert, describe, expect, it, it as effectIt } from "@effect/vitest";

describe("orchestrationDispatch", () => {
  // Ported from T3 Code (MIT), packages/contracts/src/orchestrationDispatch.test.ts @ ab3a3cd1.

  const decodeDispatchCommandError = Schema.decodeUnknownEffect(OrchestrationDispatchCommandError);

  it.effect("decodes a dispatch error after its bootstrap thread was deleted", () =>
    Effect.gen(function* () {
      const error = yield* decodeDispatchCommandError({
        _tag: "OrchestrationDispatchCommandError",
        message: "Failed to create worktree.",
        bootstrapThreadDisposition: "deleted",
      });

      assert.strictEqual(error.bootstrapThreadDisposition, "deleted");
    }),
  );

  it.effect("decodes a dispatch error before its bootstrap thread was created", () =>
    Effect.gen(function* () {
      const error = yield* decodeDispatchCommandError({
        _tag: "OrchestrationDispatchCommandError",
        message: "A separate worktree requires a base commit.",
        bootstrapThreadDisposition: "not-created",
      });

      assert.strictEqual(error.bootstrapThreadDisposition, "not-created");
    }),
  );
});

describe("orchestratorMcp", () => {
  // Ported from T3 Code (MIT), packages/contracts/src/orchestratorMcp.test.ts @ ab3a3cd1.

  const decodeCreateThreadsInput = Schema.decodeUnknownSync(OrchestratorMcpCreateThreadsInput);
  const decodeDelegateTaskInput = Schema.decodeUnknownSync(OrchestratorMcpDelegateTaskInput);
  const decodeDelegateTaskResult = Schema.decodeUnknownSync(OrchestratorMcpDelegateTaskResult);
  const decodeThreadInterruptInput = Schema.decodeUnknownSync(OrchestratorMcpThreadInterruptInput);
  const decodeThreadListInput = Schema.decodeUnknownSync(OrchestratorMcpThreadListInput);
  const decodeThreadReadInput = Schema.decodeUnknownSync(OrchestratorMcpThreadReadInput);
  const decodeThreadSendInput = Schema.decodeUnknownSync(OrchestratorMcpThreadSendInput);
  const decodeThreadWaitInput = Schema.decodeUnknownSync(OrchestratorMcpThreadWaitInput);

  describe("orchestrator MCP contracts", () => {
    it("reads an empty target string as absent, so the child inherits", () => {
      const decoded = decodeDelegateTaskInput({
        task: "Run it",
        target: { providerInstanceId: "", model: " ", driverKind: "" },
        mode: "async",
      });
      expect(decoded.target).toEqual({});
      expect(
        decodeDelegateTaskInput({
          task: "Run it",
          target: { providerInstanceId: "codex", model: "gpt-6.1-sol" },
        }).target,
      ).toEqual({
        providerInstanceId: "codex",
        model: "gpt-6.1-sol",
      });
      expect(() => decodeDelegateTaskInput({ task: "Run it", target: { model: 3 } })).toThrow();
    });

    it("accepts explicit worktree isolation and keeps shared delegation as the default", () => {
      expect(decodeDelegateTaskInput({ task: "Review changes" }).isolation).toBeUndefined();
      expect(
        decodeDelegateTaskInput({ task: "Review changes", isolation: "worktree" }).isolation,
      ).toBe("worktree");
      expect(() =>
        decodeDelegateTaskInput({ task: "Review changes", isolation: "copy" }),
      ).toThrow();
    });
    it("decodes cross-provider delegated task requests and durable results", () => {
      const request = decodeDelegateTaskInput({
        task: "Inspect the workspace and report the result.",
        target: {
          providerInstanceId: "claudeAgent",
          model: "claude-sonnet-4-6",
        },
        mode: "wait",
        timeoutMs: 5_000,
        clientRequestId: "delegate-1",
        runtimeMode: "inherit",
        interactionMode: "inherit",
      });
      const result = decodeDelegateTaskResult({
        taskId: "node-task-1",
        childThreadId: "thread-child-1",
        childRunId: "run-child-1",
        childNodeId: "node-task-1",
        status: "completed",
        workState: "result_available",
        hasPendingChildRuns: false,
        providerInstanceId: "claudeAgent",
        model: "claude-sonnet-4-6",
        summary: "Workspace inspected.",
        resultContextTransferId: "context-transfer-result-1",
        latestTerminalRunId: "run-child-1",
        latestTerminalStatus: "completed",
        latestTerminalSummary: "Workspace inspected.",
        latestTerminalResultContextTransferId: "context-transfer-result-1",
        hasPendingQuestion: false,
        waitTimedOut: false,
      });

      expect(request.target?.providerInstanceId).toBe("claudeAgent");
      expect(result.status).toBe("completed");
      expect(result.summary).toBe("Workspace inspected.");
    });

    it("decodes target model options in canonical and shorthand shapes", () => {
      const canonical = decodeDelegateTaskInput({
        task: "Say hello.",
        target: {
          providerInstanceId: "codex",
          model: "gpt-5.6-luna",
          options: [{ id: "reasoning", value: "low" }],
        },
      });
      const shorthand = decodeDelegateTaskInput({
        task: "Say hello.",
        target: {
          providerInstanceId: "codex",
          model: "gpt-5.6-luna",
          options: { reasoning: "low", fastMode: true },
        },
      });

      expect(canonical.target?.options).toEqual([{ id: "reasoning", value: "low" }]);
      expect(shorthand.target?.options).toEqual([
        { id: "reasoning", value: "low" },
        { id: "fastMode", value: true },
      ]);
    });

    it("rejects target model options that are not strings or booleans", () => {
      expect(() =>
        decodeDelegateTaskInput({
          task: "Say hello.",
          target: {
            providerInstanceId: "codex",
            model: "gpt-5.6-luna",
            // Must fail loudly instead of being dropped like legacy persistence.
            options: { reasoning: 3 },
          },
        }),
      ).toThrow();
      expect(() =>
        decodeDelegateTaskInput({
          task: "Say hello.",
          target: {
            providerInstanceId: "codex",
            model: "gpt-5.6-luna",
            options: [{ id: "reasoning", value: null }],
          },
        }),
      ).toThrow();
    });

    it("decodes mixed prompted and empty thread batches", () => {
      const request = decodeCreateThreadsInput({
        clientRequestId: "threads-1",
        threads: [
          { title: "Inherited empty thread" },
          {
            prompt: "Review the API.",
            target: { driverKind: "claudeAgent" },
            runtimeMode: "approval-required",
          },
        ],
      });

      expect(request.threads).toHaveLength(2);
      expect(request.threads[0]?.prompt).toBeUndefined();
      expect(request.threads[1]?.target?.driverKind).toBe("claudeAgent");
    });

    it("decodes project-scoped thread orchestration requests", () => {
      expect(
        decodeThreadListInput({
          statuses: ["running", "completed"],
          includeSubagents: false,
          limit: 25,
        }).statuses,
      ).toEqual(["running", "completed"]);
      expect(
        decodeThreadReadInput({
          threadId: "thread-loop-1",
          view: "activity",
          afterPosition: 10,
        }).afterPosition,
      ).toBe(10);
      expect(
        decodeThreadSendInput({
          threadId: "thread-loop-1",
          message: "Continue with the next iteration.",
          mode: "steer",
          clientRequestId: "send-loop-2",
        }).mode,
      ).toBe("steer");
      expect(
        decodeThreadWaitInput({
          threadId: "thread-loop-1",
          runId: "run-loop-2",
          timeoutMs: 5_000,
        }).runId,
      ).toBe("run-loop-2");
      expect(
        decodeThreadInterruptInput({
          threadId: "thread-loop-1",
          reason: "Loop converged.",
        }).reason,
      ).toBe("Loop converged.");
    });
  });
});

describe("project", () => {
  // Ported from T3 Code (MIT), packages/contracts/src/project.test.ts @ ab3a3cd1.

  const decodeProjectCreatePayload = Schema.decodeUnknownSync(ProjectCreatePayload);
  const decodeProjectUpdatePayload = Schema.decodeUnknownSync(ProjectUpdatePayload);
  const decodeProjectMutation = Schema.decodeUnknownSync(ProjectMutation);
  const decodeSearchEntriesInput = Schema.decodeUnknownSync(ProjectSearchEntriesInput);
  const decodeSearchContentsInput = Schema.decodeUnknownSync(ProjectSearchContentsInput);

  describe("project search inputs", () => {
    it("allows an empty entries query for bounded frecency browsing", () => {
      const decoded = decodeSearchEntriesInput({
        cwd: "/workspace",
        query: "   ",
        limit: 10,
        kind: "file",
      });
      expect(decoded.query).toBe("");
    });

    it("preserves whitespace in content search queries", () => {
      const decoded = decodeSearchContentsInput({
        cwd: "/workspace",
        query: " foo ",
        limit: 10,
        caseSensitive: false,
        wholeWord: false,
        useRegex: false,
      });
      expect(decoded.query).toBe(" foo ");
    });
  });

  describe("project RPC errors", () => {
    it("derives stable messages from structured request context while retaining causes", () => {
      const cause = new Error("sensitive platform detail");
      const searchError = new ProjectSearchEntriesError({
        cwd: "/workspace",
        queryLength: "authorization: Bearer secret-token".length,
        limit: 20,
        failure: "search_index_search_failed",
        normalizedCwd: "/workspace",
        detail: "index unavailable",
        cause,
      });
      const readError = new ProjectReadFileError({
        cwd: "/workspace",
        relativePath: "src/index.ts",
        failure: "operation_failed",
        operation: "read",
        operationPath: "/workspace/src/index.ts",
        resolvedPath: "/workspace/src/index.ts",
        cause,
      });

      expect(searchError.message).toBe("Failed to search workspace entries in '/workspace'.");
      expect(searchError.message).not.toContain(cause.message);
      expect(searchError.normalizedCwd).toBe("/workspace");
      expect(searchError.queryLength).toBe("authorization: Bearer secret-token".length);
      expect(searchError).not.toHaveProperty("query");
      expect(searchError.message).not.toMatch(/Bearer|secret-token/);
      expect(searchError.cause).toBe(cause);
      expect(readError.message).toBe(
        "Failed to read workspace file 'src/index.ts' in '/workspace'.",
      );
      expect(readError.message).not.toContain(cause.message);
      expect(readError.cause).toBe(cause);

      const contentSearchError = new ProjectSearchContentsError({
        cwd: "/workspace",
        queryLength: "authorization: Bearer secret-token".length,
        limit: 100,
        failure: "search_index_search_failed",
        cause,
      });
      expect(contentSearchError.message).toBe(
        "Failed to search workspace contents in '/workspace'.",
      );
      expect(contentSearchError.message).not.toContain(cause.message);
      expect(contentSearchError).not.toHaveProperty("query");
      expect(contentSearchError.cause).toBe(cause);
    });

    it("decodes legacy message-only errors during rolling upgrades", () => {
      const decodeSearchError = Schema.decodeUnknownSync(ProjectSearchEntriesError);
      const decodeWriteError = Schema.decodeUnknownSync(ProjectWriteFileError);

      const searchError = decodeSearchError({
        _tag: "ProjectSearchEntriesError",
        message: "Legacy project search failure.",
        query: "legacy sensitive query",
      });
      const writeError = decodeWriteError({
        _tag: "ProjectWriteFileError",
        message: "Legacy project write failure.",
      });

      expect(searchError.message).toBe("Legacy project search failure.");
      expect(searchError.cwd).toBeUndefined();
      expect(searchError.queryLength).toBeUndefined();
      expect(searchError).not.toHaveProperty("query");
      expect(searchError.failure).toBeUndefined();
      expect(writeError.message).toBe("Legacy project write failure.");
      expect(writeError.relativePath).toBeUndefined();
      expect(writeError.failure).toBeUndefined();
    });
  });

  describe("shared project payloads", () => {
    it("preserves omitted, false, and null values through RPC envelopes", () => {
      const create = decodeProjectCreatePayload({
        title: " Example ",
        workspaceRoot: "/workspace",
        createWorkspaceRootIfMissing: false,
      });
      const update = decodeProjectUpdatePayload({
        autoPull: false,
        defaultModelSelection: null,
        faviconPath: null,
      });
      const envelope = { commandId: "command", projectId: "project" };
      expect(decodeProjectMutation({ type: "project.create", ...envelope, ...create })).toEqual({
        type: "project.create",
        ...envelope,
        title: "Example",
        workspaceRoot: "/workspace",
        createWorkspaceRootIfMissing: false,
      });
      expect(decodeProjectMutation({ type: "project.update", ...envelope, ...update })).toEqual({
        type: "project.update",
        ...envelope,
        autoPull: false,
        defaultModelSelection: null,
        faviconPath: null,
      });
      expect(Object.hasOwn(create, "scripts")).toBe(false);
      expect(Object.hasOwn(update, "title")).toBe(false);
      // Internal RPC callers may explicitly supply undefined, as before the extraction.
      expect(
        decodeProjectMutation({ type: "project.update", ...envelope, title: undefined }),
      ).toHaveProperty("title", undefined);
    });
  });

  const decodeFaviconPath = Schema.decodeUnknownEffect(ProjectFaviconPath);

  effectIt.effect("project favicon paths accept only supported image files", () =>
    Effect.gen(function* () {
      assert.strictEqual(yield* decodeFaviconPath("brand/icon.svg"), "brand/icon.svg");
      assert.strictEqual(
        yield* decodeFaviconPath("Resources/AppIcon.icns"),
        "Resources/AppIcon.icns",
      );
      assert.strictEqual((yield* Effect.exit(decodeFaviconPath(".env")))._tag, "Failure");
    }),
  );

  const decodeProjectUpdateEffect = Schema.decodeUnknownEffect(ProjectUpdatePayload);
  const decodeUpdateIcon = (projectIcon: unknown) =>
    Effect.map(decodeProjectUpdateEffect({ projectIcon }), (update) => update.projectIcon);

  effectIt.effect("project icon overrides accept Lucide icons, colors, and emoji", () =>
    Effect.gen(function* () {
      const lucide = { kind: "lucide", name: "alarm-clock", color: "violet" } as const;
      assert.deepEqual(yield* decodeUpdateIcon(lucide), lucide);
      const emoji = { kind: "emoji", emoji: "👩🏽‍💻" } as const;
      assert.deepEqual(yield* decodeUpdateIcon(emoji), emoji);
      const invalid = yield* Effect.exit(
        decodeUpdateIcon({ kind: "lucide", name: "Alarm Clock", color: "ultraviolet" }),
      );
      assert.strictEqual(invalid._tag, "Failure");
    }),
  );

  effectIt.effect("project monograms validate text and palette colors", () =>
    Effect.gen(function* () {
      for (const text of ["A", "T3", "É", "文書", "कि", "किखि", "e\u0301"]) {
        assert.deepEqual(yield* decodeUpdateIcon({ kind: "monogram", color: "violet", text }), {
          kind: "monogram",
          text,
          color: "violet",
        });
      }
      for (const projectIcon of [
        { kind: "monogram", text: "", color: "blue" },
        { kind: "monogram", text: "\u0301", color: "blue" },
        { kind: "monogram", text: "A B", color: "blue" },
        { kind: "monogram", text: "🚀", color: "blue" },
        { kind: "monogram", text: "T3", color: "ultraviolet" },
      ]) {
        assert.strictEqual((yield* Effect.exit(decodeUpdateIcon(projectIcon)))._tag, "Failure");
      }
    }),
  );

  const decodeStoredIcon = Schema.decodeUnknownEffect(StoredProjectIcon);
  const encodeStoredIcon = Schema.encodeEffect(StoredProjectIcon);
  const decodeReceivedIcon = Schema.decodeUnknownEffect(ReceivedProjectIcon);
  const encodeReceivedIcon = Schema.encodeEffect(ReceivedProjectIcon);
  const decodeProjectShell = Schema.decodeUnknownEffect(OrchestrationProjectShell);

  effectIt.effect("sends and stores icons in their plain shape", () =>
    Effect.gen(function* () {
      for (const icon of [
        { kind: "monogram", text: "क्ष्म", color: "violet" },
        { kind: "lucide", name: "alarm-clock", color: "blue" },
        { kind: "emoji", emoji: "🚀" },
      ] as const) {
        assert.deepEqual(yield* encodeReceivedIcon(icon), icon);
        assert.deepEqual(yield* encodeStoredIcon(icon), icon);
        assert.deepEqual(yield* decodeReceivedIcon(icon), icon);
      }
    }),
  );

  effectIt.effect("reads monograms stored in the pre-v2 fallback shape", () =>
    Effect.gen(function* () {
      const monogram = { kind: "monogram", text: "T3", color: "violet" } as const;
      const fallback = { kind: "lucide", name: "folder-code", color: "violet" } as const;
      for (const legacy of [
        { ...fallback, monogramText: "T3" },
        { ...fallback, monogram: "T3" },
      ]) {
        assert.deepEqual(yield* decodeStoredIcon(legacy), monogram);
        assert.deepEqual(yield* decodeReceivedIcon(legacy), monogram);
      }
    }),
  );

  effectIt.effect("an icon kind from a newer server shows the default icon", () =>
    Effect.gen(function* () {
      assert.isNull(yield* decodeReceivedIcon({ kind: "image", url: "https://example.com/a.png" }));
      const shell = yield* decodeProjectShell({
        id: "project-1",
        title: "Project",
        workspaceRoot: "/tmp/project",
        defaultModelSelection: null,
        scripts: [],
        projectIcon: { kind: "image", url: "https://example.com/a.png" },
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
      });
      assert.isNull(shell.projectIcon);
      // A known kind with a broken payload still fails.
      const broken = yield* Effect.exit(decodeReceivedIcon({ kind: "emoji" }));
      assert.strictEqual(broken._tag, "Failure");
    }),
  );
});

describe("threadMetadataMcp", () => {
  // Ported from T3 Code (MIT), packages/contracts/src/threadMetadataMcp.test.ts @ ab3a3cd1.

  const decodeUpdate = Schema.decodeUnknownSync(ThreadMetadataMcpUpdateInput);

  describe("ThreadMetadataMcpUpdateInput", () => {
    it("decodes each metadata action with only its required fields", () => {
      assert.deepEqual(decodeUpdate({ action: "rename", title: "Release follow-up" }), {
        action: "rename",
        title: "Release follow-up",
      });
      assert.deepEqual(decodeUpdate({ action: "regenerate_title" }), {
        action: "regenerate_title",
      });
    });

    it("rejects missing action data and fields from another action", () => {
      assert.throws(() => decodeUpdate({ action: "rename" }));
      assert.throws(() => decodeUpdate({ action: "regenerate_title", title: "Not allowed" }));
    });

    it("rejects unknown actions", () => {
      assert.throws(() => decodeUpdate({ action: "move_workspace" }));
      // Pull requests are linked with link_pull_request and unlink_pull_request.
      assert.throws(() => decodeUpdate({ action: "link_pull_request" }));
    });

    it("rejects malformed client request ids without normalizing valid keys", () => {
      const validKey = "metadata-\ud83d\ude80-1";
      assert.equal(
        decodeUpdate({ action: "regenerate_title", clientRequestId: validKey }).clientRequestId,
        validKey,
      );
      assert.throws(() =>
        decodeUpdate({ action: "regenerate_title", clientRequestId: "metadata-\ud800" }),
      );
      assert.throws(() =>
        decodeUpdate({ action: "regenerate_title", clientRequestId: "metadata-\udc00" }),
      );
    });
  });
});

describe("threadPullRequest", () => {
  // Ported from T3 Code (MIT), packages/contracts/src/threadPullRequest.test.ts @ ab3a3cd1.

  const decodeLinks = Schema.decodeUnknownEffect(Schema.Array(ThreadPullRequestLink));

  it.effect("decodes thread pull request links with snapshot and stack", () =>
    Effect.gen(function* () {
      const links = yield* decodeLinks([
        {
          host: "github.com",
          repository: "acme/example-app",
          number: 42,
          url: "https://github.com/acme/example-app/pull/42",
          source: "agent",
          linkedAt: "2026-01-01T00:00:00.000Z",
          snapshot: null,
          stack: null,
        },
        {
          host: "github.com",
          repository: "acme/example-app",
          number: 43,
          url: "https://github.com/acme/example-app/pull/43",
          source: "stack",
          linkedAt: "2026-01-01T00:01:00.000Z",
          snapshot: {
            state: "open",
            title: "Layer two",
            headBranch: "feature/stack-2",
            baseBranch: "feature/stack-1",
            isDraft: false,
            updatedAt: "2026-01-01T00:02:00.000Z",
            syncedAt: "2026-01-01T00:03:00.000Z",
          },
          stack: {
            kind: "native",
            id: "7",
            number: 3,
            url: "https://github.com/acme/example-app/stacks/3",
            base: "main",
            layers: [
              { number: 42, headBranch: "feature/stack-1", state: "open" },
              { number: 43, headBranch: "feature/stack-2", state: "open" },
            ],
          },
        },
      ]);

      assert.strictEqual(links.length, 2);
      assert.strictEqual(links[1]?.stack?.layers.length, 2);
      assert.strictEqual(links[1]?.snapshot?.state, "open");
    }),
  );

  it.effect("decodes a watch saved before passed checks were recorded", () =>
    Effect.gen(function* () {
      const [link] = yield* decodeLinks([
        {
          host: "github.com",
          repository: "acme/example-app",
          number: 42,
          url: "https://github.com/acme/example-app/pull/42",
          source: "agent",
          linkedAt: "2026-01-01T00:00:00.000Z",
          snapshot: null,
          stack: null,
          watch: {
            startedAt: "2026-01-01T00:00:00.000Z",
            headSha: "abc123",
            failedChecks: [],
            passed: true,
            remarksThrough: "2026-01-01T00:00:00.000Z",
            remarkIds: [],
            conflicting: false,
            wakes: 0,
          },
        },
      ]);

      assert.deepStrictEqual(link?.watch?.passedChecks, []);
    }),
  );
});
