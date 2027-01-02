import * as Schema from "effect/Schema";
import { EnvironmentId, ThreadId } from "./baseSchemas.ts";
import {
  GitCommandError,
  GitPreparePullRequestThreadInput,
  GitPreparePullRequestThreadResult,
  GitResolvePullRequestResult,
  GitRunStackedActionInput,
  GitRunStackedActionResult,
  VcsCreateWorktreeInput,
  VcsStatusLocalResult,
} from "./git.ts";
import {
  CONFIGURED_LOCAL_SERVER_URLS_MAX_ITEMS,
  ConfiguredLocalServerUrls,
  DiscoveredLocalServer,
  PREVIEW_URL_MAX_LENGTH,
  PreviewEvent,
  PreviewNavStatus,
  PreviewSessionSnapshot,
  PreviewViewportSetting,
} from "./preview.ts";
import {
  PreviewAutomationError,
  PreviewAutomationHost,
  PreviewAutomationInvalidSelectorError,
  PreviewAutomationOpenInput,
  PreviewAutomationResizeInput,
  PreviewAutomationResizeResult,
  PreviewAutomationStatus,
} from "./previewAutomation.ts";
import { ProviderInstanceId } from "./providerInstance.ts";
import {
  PullRequestActionInput,
  PullRequestCapabilities,
  PullRequestDetail,
  PullRequestFilesViewedResult,
  PullRequestListInput,
  PullRequestListResult,
  PullRequestReviewerRequestInput,
  PullRequestSetFilesViewedInput,
  PullRequestSubmitReviewInput,
  pullRequestHostOf,
  resolvePullRequestAuthorFilter,
} from "./pullRequest.ts";
import {
  MIN_SCHEDULED_TASK_INTERVAL_MS,
  ScheduledTaskListWebhookDeliveriesResult,
  ScheduledTaskSchedule,
  ScheduledTaskUpsertSchedule,
  ScheduledTaskWebhookDeliverySummary,
  isWebhookDedupeTemplate,
} from "./scheduledTask.ts";
import { SourceControlProviderKind } from "./sourceControl.ts";
import {
  DEFAULT_TERMINAL_ID,
  TerminalAttachInput,
  TerminalClearInput,
  TerminalCloseInput,
  TerminalError,
  TerminalEvent,
  TerminalOpenInput,
  TerminalProviderEnvironmentError,
  TerminalResizeInput,
  TerminalSessionSnapshot,
  TerminalThreadInput,
  TerminalWriteInput,
} from "./terminal.ts";
import { describe, expect, it } from "vitest";

describe("git", () => {
  // Ported from T3 Code (MIT), packages/contracts/src/git.test.ts @ ab3a3cd1.

  const decodeGitCommandError = Schema.decodeUnknownSync(Schema.toCodecJson(GitCommandError));
  const decodeCreateWorktreeInput = Schema.decodeUnknownSync(VcsCreateWorktreeInput);
  const decodePreparePullRequestThreadInput = Schema.decodeUnknownSync(
    GitPreparePullRequestThreadInput,
  );
  const decodePreparePullRequestThreadResult = Schema.decodeUnknownSync(
    GitPreparePullRequestThreadResult,
  );
  const decodeRunStackedActionInput = Schema.decodeUnknownSync(GitRunStackedActionInput);
  const decodeRunStackedActionResult = Schema.decodeUnknownSync(GitRunStackedActionResult);
  const decodeResolvePullRequestResult = Schema.decodeUnknownSync(GitResolvePullRequestResult);
  const decodeVcsStatusLocalResult = Schema.decodeUnknownSync(VcsStatusLocalResult);

  describe("GitCommandError", () => {
    it("decodes an unknown failure reason as absent", () => {
      const error = decodeGitCommandError({
        _tag: "GitCommandError",
        operation: "GitVcsDriver.createWorktree",
        command: "git",
        cwd: "/repo",
        detail: "git worktree add failed",
        reason: "added_by_a_newer_server",
      });

      expect(error.reason).toBeUndefined();
      expect(error.message).toBe(
        "Git command failed in GitVcsDriver.createWorktree (/repo): git worktree add failed",
      );
    });
  });

  describe("VcsCreateWorktreeInput", () => {
    it("accepts omitted newRefName for existing-refName worktrees", () => {
      const parsed = decodeCreateWorktreeInput({
        cwd: "/repo",
        refName: "feature/existing",
        path: "/tmp/worktree",
      });

      expect(parsed.newRefName).toBeUndefined();
      expect(parsed.refName).toBe("feature/existing");
    });

    it("accepts baseRefName metadata for a new worktree ref", () => {
      const parsed = decodeCreateWorktreeInput({
        cwd: "/repo",
        refName: "0123456789abcdef",
        newRefName: "feature/new",
        baseRefName: "origin/main",
        path: "/tmp/worktree",
      });

      expect(parsed.baseRefName).toBe("origin/main");
    });
  });

  describe("GitPreparePullRequestThreadInput", () => {
    it("accepts pull request references and mode", () => {
      const parsed = decodePreparePullRequestThreadInput({
        cwd: "/repo",
        reference: "#42",
        mode: "worktree",
      });

      expect(parsed.reference).toBe("#42");
      expect(parsed.mode).toBe("worktree");
    });
  });

  describe("GitPreparePullRequestThreadResult", () => {
    it("defaults legacy responses to the pull request head", () => {
      const parsed = decodePreparePullRequestThreadResult({
        pullRequest: {
          number: 42,
          title: "PR threads",
          url: "https://github.com/pingdotgg/codething-mvp/pull/42",
          baseBranch: "main",
          headBranch: "feature/pr-threads",
          state: "open",
        },
        branch: "feature/pr-threads",
        worktreePath: "/tmp/pr-threads",
      });

      expect(parsed.isOnPullRequestHead).toBe(true);
    });

    it("preserves an explicit stale pull request checkout result", () => {
      const parsed = decodePreparePullRequestThreadResult({
        pullRequest: {
          number: 42,
          title: "PR threads",
          url: "https://github.com/pingdotgg/codething-mvp/pull/42",
          baseBranch: "main",
          headBranch: "feature/pr-threads",
          state: "open",
        },
        branch: "feature/pr-threads",
        worktreePath: "/tmp/pr-threads",
        isOnPullRequestHead: false,
      });

      expect(parsed.isOnPullRequestHead).toBe(false);
    });
  });

  describe("GitResolvePullRequestResult", () => {
    it("decodes resolved pull request metadata", () => {
      const parsed = decodeResolvePullRequestResult({
        pullRequest: {
          number: 42,
          title: "PR threads",
          url: "https://github.com/pingdotgg/codething-mvp/pull/42",
          baseBranch: "main",
          headBranch: "feature/pr-threads",
          state: "open",
        },
      });

      expect(parsed.pullRequest.number).toBe(42);
      expect(parsed.pullRequest.headBranch).toBe("feature/pr-threads");
    });
  });

  describe("GitRunStackedActionInput", () => {
    it("accepts explicit stacked actions and requires a client-provided actionId", () => {
      const parsed = decodeRunStackedActionInput({
        actionId: "action-1",
        cwd: "/repo",
        action: "create_pr",
      });

      expect(parsed.actionId).toBe("action-1");
      expect(parsed.action).toBe("create_pr");
    });

    it("preserves leading and trailing whitespace in file paths", () => {
      const parsed = decodeRunStackedActionInput({
        actionId: "action-1",
        cwd: "/repo",
        action: "commit",
        filePaths: [" leading.txt", "trailing.txt "],
      });

      expect(parsed.filePaths).toEqual([" leading.txt", "trailing.txt "]);
    });

    it("rejects an empty file path", () => {
      expect(() =>
        decodeRunStackedActionInput({
          actionId: "action-1",
          cwd: "/repo",
          action: "commit",
          filePaths: [""],
        }),
      ).toThrow();
    });
  });

  describe("VcsStatusLocalResult", () => {
    it("preserves leading and trailing whitespace in working-tree paths", () => {
      const parsed = decodeVcsStatusLocalResult({
        isRepo: true,
        hasPrimaryRemote: true,
        isDefaultRef: false,
        refName: "main",
        hasWorkingTreeChanges: true,
        workingTree: {
          files: [
            { path: " leading.txt", insertions: 1, deletions: 0 },
            { path: "trailing.txt ", insertions: 0, deletions: 1 },
          ],
          insertions: 1,
          deletions: 1,
        },
      });

      expect(parsed.workingTree.files.map((file) => file.path)).toEqual([
        " leading.txt",
        "trailing.txt ",
      ]);
    });

    it("rejects an empty working-tree path", () => {
      expect(() =>
        decodeVcsStatusLocalResult({
          isRepo: true,
          hasPrimaryRemote: true,
          isDefaultRef: false,
          refName: "main",
          hasWorkingTreeChanges: true,
          workingTree: {
            files: [{ path: "", insertions: 0, deletions: 0 }],
            insertions: 0,
            deletions: 0,
          },
        }),
      ).toThrow();
    });
  });

  describe("GitRunStackedActionResult", () => {
    it("decodes a server-authored completion toast", () => {
      const parsed = decodeRunStackedActionResult({
        action: "commit_push",
        branch: {
          status: "created",
          name: "feature/server-owned-toast",
        },
        commit: {
          status: "created",
          commitSha: "89abcdef01234567",
          subject: "feat: move toast state into git manager",
        },
        push: {
          status: "pushed",
          branch: "feature/server-owned-toast",
          upstreamBranch: "origin/feature/server-owned-toast",
        },
        pr: {
          status: "skipped_not_requested",
        },
        toast: {
          title: "Pushed 89abcde to origin/feature/server-owned-toast",
          description: "feat: move toast state into git manager",
          cta: {
            kind: "run_action",
            label: "Create PR",
            action: {
              kind: "create_pr",
            },
          },
        },
      });

      expect(parsed.toast.cta.kind).toBe("run_action");
      if (parsed.toast.cta.kind === "run_action") {
        expect(parsed.toast.cta.action.kind).toBe("create_pr");
      }
    });
  });
});

describe("preview", () => {
  // Ported from T3 Code (MIT), packages/contracts/src/preview.test.ts @ ab3a3cd1.

  const decodePreviewEvent = Schema.decodeUnknownSync(PreviewEvent);
  const decodeSnapshot = Schema.decodeUnknownSync(PreviewSessionSnapshot);
  const decodeNavStatus = Schema.decodeUnknownSync(PreviewNavStatus);
  const decodeServer = Schema.decodeUnknownSync(DiscoveredLocalServer);
  const decodeConfiguredLocalServerUrls = Schema.decodeUnknownSync(ConfiguredLocalServerUrls);
  const decodeViewport = Schema.decodeUnknownSync(PreviewViewportSetting);
  const decodeResizeInput = Schema.decodeUnknownSync(PreviewAutomationResizeInput);
  const decodeOpenInput = Schema.decodeUnknownSync(PreviewAutomationOpenInput);
  const decodeResizeResult = Schema.decodeUnknownSync(PreviewAutomationResizeResult);
  const decodeAutomationHost = Schema.decodeUnknownSync(PreviewAutomationHost);
  const decodeAutomationError = Schema.decodeUnknownSync(PreviewAutomationError);
  const decodeAutomationStatus = Schema.decodeUnknownSync(PreviewAutomationStatus);

  describe("PreviewAutomationOpenInput", () => {
    it("accepts the inline preview visibility flag", () => {
      expect(decodeOpenInput({ open: false })).toEqual({ open: false });
    });

    it("retains the legacy show visibility alias", () => {
      expect(decodeOpenInput({ show: false })).toEqual({ show: false });
    });
  });

  describe("PreviewNavStatus", () => {
    it("decodes Idle", () => {
      expect(decodeNavStatus({ _tag: "Idle" })).toEqual({ _tag: "Idle" });
    });

    it("decodes Loading with title", () => {
      expect(
        decodeNavStatus({ _tag: "Loading", url: "http://localhost:5173/", title: "" }),
      ).toEqual({
        _tag: "Loading",
        url: "http://localhost:5173/",
        title: "",
      });
    });

    it("decodes LoadFailed with code/description", () => {
      expect(
        decodeNavStatus({
          _tag: "LoadFailed",
          url: "https://example.com/",
          title: "Example",
          code: -105,
          description: "ERR_NAME_NOT_RESOLVED",
        }),
      ).toEqual({
        _tag: "LoadFailed",
        url: "https://example.com/",
        title: "Example",
        code: -105,
        description: "ERR_NAME_NOT_RESOLVED",
      });
    });

    it("rejects empty url", () => {
      expect(() => decodeNavStatus({ _tag: "Loading", url: "", title: "" })).toThrow();
    });
  });

  describe("PreviewSessionSnapshot", () => {
    it("round-trips a Success snapshot", () => {
      const snapshot = decodeSnapshot({
        threadId: "thread-1",
        tabId: "preview-thread-1",
        navStatus: {
          _tag: "Success",
          url: "http://localhost:5173/",
          title: "Vite App",
        },
        canGoBack: false,
        canGoForward: false,
        updatedAt: "2026-01-01T00:00:00.000Z",
      });
      expect(snapshot.tabId).toBe("preview-thread-1");
      expect(snapshot.navStatus._tag).toBe("Success");
    });
  });

  describe("PreviewViewportSetting", () => {
    it("decodes fill, freeform, and preset modes", () => {
      expect(decodeViewport({ _tag: "fill" })).toEqual({ _tag: "fill" });
      expect(decodeViewport({ _tag: "freeform", width: 1024, height: 768 })).toEqual({
        _tag: "freeform",
        width: 1024,
        height: 768,
      });
      expect(
        decodeViewport({
          _tag: "preset",
          presetId: "iphone-15-pro",
          width: 393,
          height: 852,
        }),
      ).toMatchObject({ _tag: "preset", presetId: "iphone-15-pro" });
    });

    it("rejects unsafe dimensions and oversized render areas", () => {
      expect(() => decodeViewport({ _tag: "freeform", width: 100, height: 800 })).toThrow();
      expect(() => decodeViewport({ _tag: "freeform", width: 3840, height: 3840 })).toThrow();
    });
  });

  describe("PreviewAutomationResizeInput", () => {
    it("requires fields that match the selected mode", () => {
      expect(decodeResizeInput({ mode: "fill" })).toEqual({ mode: "fill" });
      expect(
        decodeResizeInput({ mode: "preset", preset: "pixel-7", orientation: "landscape" }),
      ).toMatchObject({ mode: "preset", preset: "pixel-7" });
      expect(() => decodeResizeInput({ mode: "preset", preset: "pixel-8" })).toThrow();
      expect(() => decodeResizeInput({ mode: "freeform", width: 1024 })).toThrow();
      expect(() => decodeResizeInput({ mode: "fill", width: 1024, height: 768 })).toThrow();
    });

    it("allows fill-mode measurements below the minimum selectable fixed size", () => {
      expect(
        decodeResizeResult({
          tabId: "preview-t",
          setting: { _tag: "fill" },
          viewport: { width: 180, height: 120 },
        }).viewport,
      ).toEqual({ width: 180, height: 120 });
    });
  });

  describe("preview automation tab targeting", () => {
    it("accepts an explicit tab and rejects contradictory open behavior", () => {
      expect(decodeResizeInput({ tabId: "tab-app", mode: "fill" })).toMatchObject({
        tabId: "tab-app",
        mode: "fill",
      });
      expect(decodeOpenInput({ tabId: "tab-app", reuseExistingTab: true })).toMatchObject({
        tabId: "tab-app",
        reuseExistingTab: true,
      });
      expect(() => decodeOpenInput({ tabId: "tab-app", reuseExistingTab: false })).toThrow();
    });
  });

  describe("PreviewAutomationHost", () => {
    it("accepts legacy hosts and current operation advertisements", () => {
      expect(decodeAutomationHost({ clientId: "legacy", environmentId: "environment-1" })).toEqual({
        clientId: "legacy",
        environmentId: "environment-1",
      });
      expect(
        decodeAutomationHost({
          clientId: "current",
          environmentId: "environment-1",
          supportedOperations: ["status", "resize"],
        }).supportedOperations,
      ).toEqual(["status", "resize"]);
    });
  });

  describe("PreviewAutomationError", () => {
    it("preserves a typed non-editable target failure", () => {
      const error = decodeAutomationError({
        _tag: "PreviewAutomationTargetNotEditableError",
        operation: "type",
        environmentId: "environment-1",
        threadId: "thread-1",
        providerSessionId: "provider-session-1",
        providerInstanceId: "codex",
        clientId: "client-1",
        connectionId: "connection-1",
        requestId: "request-1",
        tabId: "tab-1",
        timeoutMs: 1_000,
        remoteTag: "PreviewAutomationTargetNotEditableError",
        remoteMessageLength: 12,
        cause: {},
        selectorKind: "focused-element",
      });

      expect(error._tag).toBe("PreviewAutomationTargetNotEditableError");
      if (error._tag === "PreviewAutomationTargetNotEditableError") {
        expect(error.selectorKind).toBe("focused-element");
        expect(error.message).toBe("Preview automation type requires an editable focused element.");
      }
    });
  });

  describe("PreviewAutomationStatus", () => {
    it("accepts old hosts without viewport data and exposes it from current hosts", () => {
      const base = {
        available: true,
        visible: false,
        tabId: "preview-t",
        url: "https://example.com",
        title: "Example",
        loading: false,
      };
      expect(decodeAutomationStatus(base)).toEqual(base);
      expect(
        decodeAutomationStatus({
          ...base,
          viewportSetting: { _tag: "preset", presetId: "pixel-8", width: 412, height: 915 },
          viewport: { width: 412, height: 915 },
        }).viewport,
      ).toEqual({ width: 412, height: 915 });
    });
  });

  describe("PreviewEvent", () => {
    it("decodes opened", () => {
      const event = decodePreviewEvent({
        type: "opened",
        threadId: "t",
        tabId: "preview-t",
        createdAt: "2026-01-01T00:00:00.000Z",
        serverEpoch: "server-a",
        revision: 1,
        snapshot: {
          threadId: "t",
          tabId: "preview-t",
          navStatus: { _tag: "Idle" },
          canGoBack: false,
          canGoForward: false,
          updatedAt: "2026-01-01T00:00:00.000Z",
        },
      });
      expect(event.type).toBe("opened");
    });

    it("decodes failed with code/description", () => {
      const event = decodePreviewEvent({
        type: "failed",
        threadId: "t",
        tabId: "preview-t",
        createdAt: "2026-01-01T00:00:00.000Z",
        serverEpoch: "server-a",
        revision: 1,
        url: "https://example.com/",
        title: "",
        code: -105,
        description: "ERR_NAME_NOT_RESOLVED",
      });
      expect(event.type).toBe("failed");
      if (event.type === "failed") {
        expect(event.code).toBe(-105);
      }
    });

    it("decodes resized with tab viewport state", () => {
      const event = decodePreviewEvent({
        type: "resized",
        threadId: "t",
        tabId: "preview-t",
        createdAt: "2026-01-01T00:00:00.000Z",
        serverEpoch: "server-a",
        revision: 1,
        snapshot: {
          threadId: "t",
          tabId: "preview-t",
          navStatus: { _tag: "Idle" },
          canGoBack: false,
          canGoForward: false,
          viewport: { _tag: "freeform", width: 1024, height: 768 },
          updatedAt: "2026-01-01T00:00:00.000Z",
        },
      });
      expect(event.type).toBe("resized");
    });

    it("decodes closed without snapshot", () => {
      const event = decodePreviewEvent({
        type: "closed",
        threadId: "t",
        tabId: "preview-t",
        createdAt: "2026-01-01T00:00:00.000Z",
        serverEpoch: "server-a",
        revision: 1,
      });
      expect(event.type).toBe("closed");
    });
  });

  describe("DiscoveredLocalServer", () => {
    it("decodes a server with process metadata", () => {
      const server = decodeServer({
        host: "localhost",
        port: 5173,
        url: "http://localhost:5173",
        processName: "node",
        pid: 12345,
        terminal: null,
      });
      expect(server.port).toBe(5173);
      expect(server.processName).toBe("node");
    });

    it("decodes a server without process metadata", () => {
      const server = decodeServer({
        host: "localhost",
        port: 3000,
        url: "http://localhost:3000",
        processName: null,
        pid: null,
        terminal: null,
      });
      expect(server.processName).toBeNull();
    });

    it("rejects invalid ports", () => {
      expect(() =>
        decodeServer({
          host: "localhost",
          port: 0,
          url: "http://localhost:0",
          processName: null,
          pid: null,
          terminal: null,
        }),
      ).toThrow();
      expect(() =>
        decodeServer({
          host: "localhost",
          port: 70000,
          url: "http://localhost:70000",
          processName: null,
          pid: null,
          terminal: null,
        }),
      ).toThrow();
    });
  });

  describe("ConfiguredLocalServerUrls", () => {
    it("bounds the number and length of probe candidates", () => {
      expect(() =>
        decodeConfiguredLocalServerUrls(
          Array.from(
            { length: CONFIGURED_LOCAL_SERVER_URLS_MAX_ITEMS + 1 },
            (_, index) => `http://localhost:${3_000 + index}`,
          ),
        ),
      ).toThrow();
      expect(() =>
        decodeConfiguredLocalServerUrls([`http://localhost/${"a".repeat(PREVIEW_URL_MAX_LENGTH)}`]),
      ).toThrow();
    });
  });

  describe("PreviewAutomationInvalidSelectorError", () => {
    const invalidSelector = (selectorKind: "locator" | "selector") =>
      new PreviewAutomationInvalidSelectorError({
        operation: "click",
        environmentId: EnvironmentId.make("environment-1"),
        threadId: ThreadId.make("thread-1"),
        providerSessionId: "session-1",
        providerInstanceId: ProviderInstanceId.make("claude"),
        clientId: "desktop",
        connectionId: "connection-1",
        requestId: "request-1",
        timeoutMs: 15_000,
        remoteTag: "Error",
        remoteMessageLength: 0,
        cause: null,
        selectorKind,
        selectorLength: 42,
      });

    it("tells agents which locator forms are accepted and where CSS goes", () => {
      const { message } = invalidSelector("locator");
      expect(message).toContain("aria-ref=");
      expect(message).toMatch(/role/);
      expect(message).toMatch(/text/);
      expect(message).toMatch(/CSS[^.]*\bselector\b/);
    });

    it("points an invalid CSS selector at the locator alternative", () => {
      const { message } = invalidSelector("selector");
      expect(message).toMatch(/CSS/);
      expect(message).toMatch(/\blocator\b/);
      expect(message).toContain("aria-ref=");
    });
  });
});

describe("pullRequest", () => {
  // Ported from T3 Code (MIT), packages/contracts/src/pullRequest.test.ts @ ab3a3cd1.

  const decodeListResult = Schema.decodeUnknownSync(Schema.toCodecJson(PullRequestListResult));
  const decodeDetail = Schema.decodeUnknownSync(Schema.toCodecJson(PullRequestDetail));
  const decodeListInput = Schema.decodeUnknownSync(PullRequestListInput);
  const decodeReviewerRequest = Schema.decodeUnknownSync(PullRequestReviewerRequestInput);
  const decodeAction = Schema.decodeUnknownSync(Schema.toCodecJson(PullRequestActionInput));
  const decodeReview = Schema.decodeUnknownSync(Schema.toCodecJson(PullRequestSubmitReviewInput));
  const decodeSetFilesViewed = Schema.decodeUnknownSync(PullRequestSetFilesViewedInput);
  const decodeFilesViewed = Schema.decodeUnknownSync(PullRequestFilesViewedResult);

  const LIST_RESULT: PullRequestListResult = {
    viewers: { "github.com": "bilal", "gitlab.com": "bilal.hassan" },
    providers: [
      {
        host: "github.com",
        kind: SourceControlProviderKind.make("github"),
        searchesOnHost: true,
        projectCount: 1,
        configured: true,
        detail: null,
      },
      {
        host: "gitlab.com",
        kind: SourceControlProviderKind.make("gitlab"),
        searchesOnHost: true,
        projectCount: 1,
        configured: false,
        detail: "glab is not installed.",
      },
    ],
    entries: [
      {
        provider: SourceControlProviderKind.make("github"),
        host: "github.com",
        projectId: "project-1" as PullRequestListResult["entries"][number]["projectId"],
        projectTitle: "t3code",
        repository: "acme/example-app",
        number: 1,
        title: "Add a pull requests page",
        url: "https://github.com/acme/example-app/pull/1",
        author: { login: "octocat", name: null, avatarUrl: null },
        headBranch: "feat/page",
        baseBranch: "main",
        state: "open",
        isDraft: false,
        mergeability: "mergeable",
        additions: 1,
        deletions: 0,
        createdAt: "2026-07-01T00:00:00Z",
        updatedAt: "2026-07-02T00:00:00Z",
        viewerReviewRequested: false,
        labels: [{ name: "backend", color: null }],
      },
    ],
    errors: [],
    truncated: false,
    nextCursors: { "github.com acme/example-app": "2026-07-02T00:00:00Z|1|1" },
  };

  describe("PullRequestListResult", () => {
    it("separates Forgejo HTTP ports while preserving other provider host identities", () => {
      const identity = {
        canonicalKey: "forge.example/team/repo",
        locator: { remoteUrl: "http://forge.example:3000/team/repo.git" },
      };
      expect(pullRequestHostOf(identity, SourceControlProviderKind.make("forgejo"))).toBe(
        "forge.example:3000",
      );
      expect(pullRequestHostOf(identity, SourceControlProviderKind.make("gitlab"))).toBe(
        "forge.example",
      );
      expect(
        pullRequestHostOf(
          { ...identity, locator: { remoteUrl: "ssh://git@forge.example:2222/team/repo.git" } },
          SourceControlProviderKind.make("forgejo"),
        ),
      ).toBe("forge.example");
    });
    /**
     * The RPC builds this codec at call time, so a shape it cannot lower — an open-keyed record
     * with an optional value, for one — fails as an interrupted request rather than as a schema
     * error. Building it here turns that into a test failure instead.
     */
    it("round-trips through the JSON codec the RPC serializes with", () => {
      const codec = Schema.toCodecJson(PullRequestListResult);

      const decoded = Schema.decodeSync(codec)(Schema.encodeUnknownSync(codec)(LIST_RESULT));

      expect(decoded).toStrictEqual(LIST_RESULT);
    });

    it("loads a newer server's list response, dropping unknown provider actions in order", () => {
      const decoded = decodeListResult({
        ...LIST_RESULT,
        providers: [{ ...LIST_RESULT.providers[0], actions: ["close", "archive", "merge"] }],
      });

      expect(decoded).toEqual({
        ...LIST_RESULT,
        providers: [{ ...LIST_RESULT.providers[0], actions: ["close", "merge"] }],
      });
    });

    it("keys a viewer by host, so two hosts of one kind stay separate accounts", () => {
      const decoded = decodeListResult({
        ...LIST_RESULT,
        viewers: { "github.com": "bilal", "github.acme.dev": "b.hassan" },
      });

      expect(decoded.viewers["github.com"]).toBe("bilal");
      expect(decoded.viewers["github.acme.dev"]).toBe("b.hassan");
    });
  });

  describe("PullRequestListInput", () => {
    it("trims a search, so what is sent is what was typed", () => {
      expect(decodeListInput({ state: "open", query: "  page  " }).query).toBe("page");
    });

    it("has no search when none was asked for", () => {
      expect(decodeListInput({ state: "open" }).query).toBeUndefined();
    });

    it("bounds a search, because it travels into a command and a query string", () => {
      expect(decodeListInput({ state: "open", query: "p".repeat(200) }).query).toHaveLength(200);
      expect(() => decodeListInput({ state: "open", query: "p".repeat(201) })).toThrow();
    });

    it("takes back the continuation a result handed out, keyed the way it arrived", () => {
      const cursors = { "github.com acme/example-app": "2026-07-02T00:00:00Z|99|1,2" };

      expect(decodeListInput({ state: "open", cursors }).cursors).toStrictEqual(cursors);
    });

    it("has no continuation when the listing is being read from the top", () => {
      expect(decodeListInput({ state: "open" }).cursors).toBeUndefined();
    });

    it("bounds a continuation, because it comes back from the page and goes into a filter", () => {
      const long = (length: number) => ({ "github.com acme/web": "c".repeat(length) });
      expect(decodeListInput({ state: "open", cursors: long(4096) })).toBeDefined();
      expect(() => decodeListInput({ state: "open", cursors: long(4097) })).toThrow();
    });
  });

  describe("PullRequestReviewerRequestInput", () => {
    const ref = { projectId: "p1", repository: "acme/web", number: 1 };
    const reviewer = { id: "octocat", kind: "user" };

    it("carries the same shape whichever direction the request goes", () => {
      // One operation, turned around: `requested` is the whole difference between asking somebody
      // for a review and taking the request back.
      for (const requested of [true, false]) {
        expect(decodeReviewerRequest({ ...ref, reviewers: [reviewer], requested }).requested).toBe(
          requested,
        );
      }
    });

    it("refuses a request that names nobody, which no host would do anything with", () => {
      expect(() => decodeReviewerRequest({ ...ref, reviewers: [], requested: true })).toThrow();
    });

    it("bounds the reviewers, because they travel into a body the page composed", () => {
      const many = (count: number) =>
        Array.from({ length: count }, (_, index) => ({ id: `user${index}`, kind: "user" }));
      expect(
        decodeReviewerRequest({ ...ref, reviewers: many(25), requested: true }).reviewers,
      ).toHaveLength(25);
      expect(() =>
        decodeReviewerRequest({ ...ref, reviewers: many(26), requested: true }),
      ).toThrow();
    });

    it("keeps a team apart from a person, which is a different thing to ask", () => {
      expect(
        decodeReviewerRequest({
          ...ref,
          reviewers: [reviewer, { id: "web-platform", kind: "team" }],
          requested: true,
        }).reviewers.map((entry) => entry.kind),
      ).toEqual(["user", "team"]);
    });
  });

  describe("updating a branch that has fallen behind its base", () => {
    const ref = { projectId: "project-1", repository: "acme/web", number: 7 };

    it("carries the way the branch should be brought up to date", () => {
      expect(
        decodeAction({ ...ref, action: "update-branch", updateMethod: "rebase" }),
      ).toMatchObject({
        action: "update-branch",
        updateMethod: "rebase",
      });
    });

    it("takes the action without a method, which is the host's own default", () => {
      expect(decodeAction({ ...ref, action: "update-branch" }).updateMethod).toBeUndefined();
    });

    it("refuses a way no host offers", () => {
      expect(() =>
        decodeAction({ ...ref, action: "update-branch", updateMethod: "squash" }),
      ).toThrow();
    });
  });

  describe("leaving a merge for the host to make once it is ready", () => {
    const ref = { projectId: "project-1", repository: "acme/web", number: 7 };

    it("carries the strategy the deferred merge should use, as merging now does", () => {
      expect(
        decodeAction({ ...ref, action: "enable-auto-merge", mergeMethod: "squash" }),
      ).toMatchObject({ action: "enable-auto-merge", mergeMethod: "squash" });
    });

    it("takes the arming back without a strategy, because there is nothing to choose", () => {
      expect(decodeAction({ ...ref, action: "disable-auto-merge" }).mergeMethod).toBeUndefined();
    });
  });

  describe("reverting a merged pull request", () => {
    it("carries a standalone branch deletion action", () => {
      expect(
        decodeAction({
          projectId: "project-1",
          repository: "acme/web",
          number: 7,
          action: "delete-branch",
        }).action,
      ).toBe("delete-branch");
    });
    it("carries the revert action without merge options", () => {
      const action = decodeAction({
        projectId: "project-1",
        repository: "acme/web",
        number: 7,
        action: "revert",
      });

      expect(action.action).toBe("revert");
      expect(action.mergeMethod).toBeUndefined();
    });
  });

  describe("approving fork workflows", () => {
    it("carries workflow approval as its own action", () => {
      const action = decodeAction({
        projectId: "project-1",
        repository: "acme/web",
        number: 7,
        action: "approve-workflows",
      });

      expect(action.action).toBe("approve-workflows");
    });
  });

  describe("PullRequestCapabilities", () => {
    const decodeCapabilities = Schema.decodeUnknownSync(PullRequestCapabilities);
    const base = {
      diff: true,
      comment: true,
      actions: [],
      mergeMethods: [],
      search: true,
      review: { inlineComment: true, reply: true, resolve: true, verdicts: [] },
      reviewers: { request: true, listCandidates: true },
    };

    it("decodes a server that says nothing about reactions as a server with none", () => {
      expect(decodeCapabilities(base).reactions).toBeUndefined();
    });

    it("only offers branch deletion when the server advertises it", () => {
      expect(decodeCapabilities(base).deleteBranch).toBeUndefined();
      expect(decodeCapabilities({ ...base, deleteBranch: true }).deleteBranch).toBe(true);
    });

    it("loads a newer server's detail response, dropping unknown options in order", () => {
      const options = {
        actions: ["close", "archive", "merge"],
        verdicts: ["request-changes", "block", "approve"],
        updateMethods: ["rebase", "fast-forward", "merge"],
      };
      const detail = {
        ...LIST_RESULT.entries[0],
        workspaceRoot: "/workspace/t3code",
        body: "",
        changedFiles: 1,
        mergedAt: null,
        closedAt: null,
        reviewers: [],
        checks: [],
        mergeCapabilities: { merge: true, squash: true, rebase: true },
        capabilities: {
          ...base,
          actions: options.actions,
          mergeMethods: ["squash", "fast-forward", "merge"],
          updateMethods: options.updateMethods,
          review: { ...base.review, verdicts: options.verdicts },
        },
        viewerPermissions: { ...options, comment: true, resolve: true, requestReviewers: true },
      };
      const decoded = decodeDetail(detail);

      expect(decoded.capabilities).toEqual({
        ...base,
        actions: ["close", "merge"],
        mergeMethods: ["squash", "merge"],
        updateMethods: ["rebase", "merge"],
        review: { ...base.review, verdicts: ["request-changes", "approve"] },
      });
      expect(decoded.viewerPermissions).toEqual({
        actions: ["close", "merge"],
        verdicts: ["request-changes", "approve"],
        updateMethods: ["rebase", "merge"],
        comment: true,
        resolve: true,
        requestReviewers: true,
      });
      expect(decoded.title).toBe(detail.title);
    });
  });

  describe("pull request mutation requests", () => {
    it("still rejects unknown actions, merge methods, and review verdicts on the wire", () => {
      const ref = { projectId: "project-1", repository: "acme/web", number: 7 };

      expect(() => decodeAction({ ...ref, action: "archive" })).toThrow();
      expect(() =>
        decodeAction({ ...ref, action: "merge", mergeMethod: "fast-forward" }),
      ).toThrow();
      const review = { ...ref, body: "", comments: [], verdict: "approve" };
      expect(decodeReview(review).verdict).toBe("approve");
      expect(() => decodeReview({ ...review, verdict: "block" })).toThrow();
    });
  });

  describe("naming the reader as the author to narrow by", () => {
    it("reads me as whoever is signed in, however it is written", () => {
      expect(resolvePullRequestAuthorFilter("me", "octocat")).toBe("octocat");
      expect(resolvePullRequestAuthorFilter("@me", "octocat")).toBe("octocat");
      expect(resolvePullRequestAuthorFilter("  ME  ", "octocat")).toBe("octocat");
    });

    it("leaves any other name as it was typed", () => {
      expect(resolvePullRequestAuthorFilter(" mercedes ", "octocat")).toBe("mercedes");
      expect(resolvePullRequestAuthorFilter("me-too", "octocat")).toBe("me-too");
    });

    it("stands as typed where the host has not said who the reader is", () => {
      expect(resolvePullRequestAuthorFilter("me", null)).toBe("me");
      expect(resolvePullRequestAuthorFilter("me", "  ")).toBe("me");
    });
  });

  describe("naming the file a tick belongs to", () => {
    // A space on either end of a name is part of the name as far as git is concerned. The patch on
    // screen and the environment's record of what was cleared are both keyed by it, so a path
    // tidied in transit ticks a file that does not exist and leaves the one on screen unticked.
    it("keeps the spaces around a path being ticked", () => {
      expect(
        decodeSetFilesViewed({
          projectId: "p1",
          repository: "group/project",
          number: 7,
          files: [{ path: "docs/readme.md ", viewed: true }],
        }).files,
      ).toEqual([{ path: "docs/readme.md ", viewed: true }]);
    });

    it("keeps the spaces around a path being reported back", () => {
      expect(
        decodeFilesViewed({
          files: [{ path: " leading.md", state: "viewed" }],
          truncated: false,
        }).files,
      ).toEqual([{ path: " leading.md", state: "viewed" }]);
    });

    it("still refuses a path that is nothing at all", () => {
      expect(() =>
        decodeSetFilesViewed({
          projectId: "p1",
          repository: "group/project",
          number: 7,
          files: [{ path: "", viewed: true }],
        }),
      ).toThrow();
    });

    it("refuses a batch larger than a reader can press", () => {
      // Every element of a batch is a statement of its own inside one transaction on an
      // environment-kept host, or a field of its own in one GraphQL document on GitHub, so what a
      // client may send has to be bounded rather than trusted to be a burst of presses.
      const press = (path: string) => ({ path, viewed: true });
      const batch = (count: number) => ({
        projectId: "p1",
        repository: "group/project",
        number: 7,
        files: Array.from({ length: count }, (_, at) => press(`src/f${at}.ts`)),
      });

      expect(() => decodeSetFilesViewed(batch(500))).not.toThrow();
      expect(() => decodeSetFilesViewed(batch(501))).toThrow();
    });

    it("refuses a path far longer than any real one", () => {
      expect(() =>
        decodeSetFilesViewed({
          projectId: "p1",
          repository: "group/project",
          number: 7,
          files: [{ path: `src/${"a".repeat(4096)}.ts`, viewed: true }],
        }),
      ).toThrow();
    });
  });
});

describe("scheduledTask", () => {
  // Ported from T3 Code (MIT), packages/contracts/src/scheduledTask.test.ts @ ab3a3cd1.

  const decodeSchedule = Schema.decodeUnknownSync(ScheduledTaskSchedule);
  const decodeUpsertSchedule = Schema.decodeUnknownSync(ScheduledTaskUpsertSchedule);
  const decodeDeliverySummary = Schema.decodeSync(ScheduledTaskWebhookDeliverySummary);
  const decodeDeliveryList = Schema.decodeUnknownSync(ScheduledTaskListWebhookDeliveriesResult);

  it("rejects a long unterminated dotted dedupe key without excessive backtracking", () => {
    const template = "{{body." + "a.".repeat(5000) + "x";
    const startedAt = performance.now();
    const valid = isWebhookDedupeTemplate(template);
    const elapsedMs = performance.now() - startedAt;
    expect(valid).toBe(false);
    expect(elapsedMs).toBeLessThan(50);
    for (const field of ["replayKey", "coalesceKey"]) {
      expect(() =>
        decodeUpsertSchedule({ type: "webhook", dedupe: { [field]: template } }),
      ).toThrow();
    }
  });

  it.each(["duplicate", "coalesced", "future_outcome"])(
    "decodes delivery outcome %s",
    (outcome) => {
      expect(
        decodeDeliverySummary({
          id: "delivery:test",
          taskId: "scheduled-task:test",
          receivedAt: "2026-10-20T00:00:00.000Z",
          method: "POST",
          contentType: null,
          bodyBytes: 0,
          outcome,
          signatureVerified: false,
          missingFields: [],
          error: null,
        }).outcome,
      ).toBe(outcome);
    },
  );

  describe("ScheduledTaskSchedule", () => {
    it("keeps legacy sub-minute persisted schedules readable", () => {
      expect(
        decodeSchedule({
          type: "interval",
          everyMs: MIN_SCHEDULED_TASK_INTERVAL_MS - 1,
        }),
      ).toEqual({
        type: "interval",
        everyMs: MIN_SCHEDULED_TASK_INTERVAL_MS - 1,
      });
    });

    it("still rejects corrupt non-positive persisted intervals", () => {
      expect(() => decodeSchedule({ type: "interval", everyMs: 0 })).toThrow();
    });
  });

  describe("schedules added after the first release", () => {
    it("still reads every schedule persisted before them", () => {
      for (const stored of [
        { type: "interval", everyMs: 300_000 },
        { type: "fixed_time", timeOfDay: "9:00" },
        { type: "fixed_time", timeOfDay: "09:00", weekdays: [1, 2, 3, 4, 5] },
        { type: "webhook", signature: null },
      ]) {
        expect(decodeSchedule(stored)).toEqual(stored);
      }
    });

    // Ports T3 Code 4ac97be2b6 (#28104).
    it("accepts a one-time run only with an offset", () => {
      for (const runAt of ["2026-11-03T09:00Z", "2026-11-03T09:00:00.000-08:00"]) {
        expect(decodeUpsertSchedule({ type: "once", runAt })).toEqual({ type: "once", runAt });
      }
      for (const runAt of [
        "2026-11-03T09:00",
        "2026-13-03T09:00Z",
        "2026-02-30T09:00Z",
        "9999-12-31T23:30-01:00",
        "0000-01-01T00:00+00:01",
        "tomorrow",
      ]) {
        expect(() => decodeUpsertSchedule({ type: "once", runAt })).toThrow();
      }
    });

    it("accepts every-N-days and every-N-weeks only in their own shape", () => {
      const base = { type: "fixed_time", timeOfDay: "09:00" } as const;
      expect(decodeUpsertSchedule({ ...base, everyDays: 3 })).toEqual({ ...base, everyDays: 3 });
      expect(decodeUpsertSchedule({ ...base, everyWeeks: 2, weekdays: [1] })).toEqual({
        ...base,
        everyWeeks: 2,
        weekdays: [1],
      });
      expect(() => decodeUpsertSchedule({ ...base, everyWeeks: 2 })).toThrow(/needs weekdays/);
      expect(() => decodeUpsertSchedule({ ...base, everyDays: 2, weekdays: [1] })).toThrow(
        /no weekdays/,
      );
      expect(() => decodeUpsertSchedule({ ...base, everyDays: 2, everyWeeks: 2 })).toThrow();
      expect(() => decodeUpsertSchedule({ ...base, everyDays: 0 })).toThrow();
    });

    it("accepts month days 1 to 31 and -1 for the last day", () => {
      const monthly = { type: "monthly", timeOfDay: "08:30", days: [1, 15, 31, -1] } as const;
      expect(decodeUpsertSchedule(monthly)).toEqual(monthly);
      for (const days of [[], [0], [32], [-2]]) {
        expect(() => decodeUpsertSchedule({ ...monthly, days })).toThrow();
      }
    });

    it("takes a cron expression only with a real time zone", () => {
      const cron = {
        type: "cron",
        expression: "0 9 * * 1-5",
        timeZone: "Europe/Amsterdam",
      } as const;
      expect(decodeUpsertSchedule(cron)).toEqual(cron);
      expect(decodeUpsertSchedule({ ...cron, expression: "@daily" })).toEqual({
        ...cron,
        expression: "@daily",
      });
      expect(() => decodeUpsertSchedule({ ...cron, timeZone: "Mars/Olympus" })).toThrow();
      expect(() => decodeUpsertSchedule({ type: "cron", expression: "0 9 * * 1" })).toThrow();
      expect(() => decodeUpsertSchedule({ ...cron, expression: "0 9 * *" })).toThrow();
    });

    it("takes a start, an end and a run count on repeats, in order", () => {
      const bounded = {
        type: "interval",
        everyMs: 3_600_000,
        startAt: "2026-11-09T09:00:00.000Z",
        until: "2026-11-30T09:00:00.000Z",
        maxRuns: 5,
      } as const;
      expect(decodeUpsertSchedule(bounded)).toEqual(bounded);
      expect(() => decodeUpsertSchedule({ ...bounded, until: "2026-11-01T09:00:00.000Z" })).toThrow(
        /until is before startAt/,
      );
      expect(() => decodeUpsertSchedule({ ...bounded, maxRuns: 0 })).toThrow();
      expect(() =>
        decodeUpsertSchedule({ type: "fixed_time", timeOfDay: "09:00", timeZone: "Nowhere/City" }),
      ).toThrow();
    });
  });

  describe("ScheduledTaskUpsertSchedule", () => {
    it("accepts interval schedules at the one-minute minimum", () => {
      expect(
        decodeUpsertSchedule({
          type: "interval",
          everyMs: MIN_SCHEDULED_TASK_INTERVAL_MS,
        }),
      ).toEqual({
        type: "interval",
        everyMs: MIN_SCHEDULED_TASK_INTERVAL_MS,
      });
    });

    it("rejects interval schedules more frequent than once per minute", () => {
      expect(() =>
        decodeUpsertSchedule({
          type: "interval",
          everyMs: MIN_SCHEDULED_TASK_INTERVAL_MS - 1,
        }),
      ).toThrow();
    });
  });

  it.each(["literal", " ", "\t\n", "{{body.bad", "{{unknown.field}}"])(
    "rejects invalid dedupe template %s",
    (replayKey) => {
      expect(() => decodeUpsertSchedule({ type: "webhook", dedupe: { replayKey } })).toThrow();
      expect(() =>
        decodeUpsertSchedule({ type: "webhook", dedupe: { coalesceKey: replayKey } }),
      ).toThrow();
    },
  );
  describe("webhook filters", () => {
    const accepts = (filters: unknown) => {
      try {
        decodeUpsertSchedule({ type: "webhook", filters });
        return true;
      } catch {
        return false;
      }
    };

    it("keeps valid filters", () => {
      const filters = [
        { path: "headers.x-github-event", op: "equals", value: "pull_request" },
        { path: "body.action", op: "in", value: ["opened", "labeled"] },
        { path: "body.label.name", op: "startsWith", value: "agent:" },
        { path: "query.source", op: "exists" },
      ];
      expect(decodeUpsertSchedule({ type: "webhook", filters })).toEqual({
        type: "webhook",
        filters,
      });
      expect(decodeSchedule({ type: "webhook", signature: null, filters })).toMatchObject({
        filters,
      });
    });

    it("rejects empty or unknown paths, unknown ops, and values that do not fit the op", () => {
      expect(accepts([{ path: "", op: "exists" }])).toBe(false);
      expect(accepts([{ path: "  ", op: "exists" }])).toBe(false);
      expect(accepts([{ path: "request", op: "exists" }])).toBe(false);
      expect(accepts([{ path: "header.x-github-event", op: "exists" }])).toBe(false);
      expect(accepts([{ path: "body.action", op: "in", value: "opened" }])).toBe(false);
      expect(accepts([{ path: "body.action", op: "in", value: [] }])).toBe(false);
      for (const value of ["", " opened", "opened ", "a,b"]) {
        expect(accepts([{ path: "body.action", op: "in", value: [value] }])).toBe(false);
      }
      expect(accepts([{ path: "body.label.name", op: "in", value: ["needs review"] }])).toBe(true);
      expect(accepts([{ path: "body.action", op: "equals" }])).toBe(false);
      expect(accepts([{ path: "body.action", op: "matches", value: "^opened$" }])).toBe(false);
    });

    it("allows at most 16 filters", () => {
      const sixteen = Array.from({ length: 16 }, () => ({ path: "body.action", op: "exists" }));
      expect(accepts(sixteen)).toBe(true);
      expect(accepts([...sixteen, { path: "body.action", op: "exists" }])).toBe(false);
    });
  });

  describe("ScheduledTaskWebhookDeliverySummary", () => {
    it("decodes an outcome this client does not know yet", () => {
      const summary = {
        id: "delivery:1",
        taskId: "scheduled-task:1",
        receivedAt: "2026-10-20T00:00:00.000Z",
        method: "POST",
        contentType: null,
        bodyBytes: 0,
        outcome: "some_future_outcome",
        signatureVerified: false,
        missingFields: [],
        error: null,
      };
      expect(decodeDeliveryList({ deliveries: [summary] }).deliveries[0]?.outcome).toBe(
        "some_future_outcome",
      );
    });
  });
});

describe("terminal", () => {
  // Ported from T3 Code (MIT), packages/contracts/src/terminal.test.ts @ ab3a3cd1.

  const encodeTerminalError = Schema.encodeUnknownSync(TerminalError);
  const decodeTerminalError = Schema.decodeUnknownSync(TerminalError);

  function decodeSync<S extends Schema.Top>(schema: S, input: unknown): Schema.Schema.Type<S> {
    return Schema.decodeUnknownSync(schema as never)(input) as Schema.Schema.Type<S>;
  }

  function decodes<S extends Schema.Top>(schema: S, input: unknown): boolean {
    try {
      Schema.decodeUnknownSync(schema as never)(input);
      return true;
    } catch {
      return false;
    }
  }

  describe("TerminalProviderEnvironmentError", () => {
    it("round-trips its required cause without exposing it in the message", () => {
      const cause = { operation: "read-secret", detail: "secret backend unavailable" };
      const error = new TerminalProviderEnvironmentError({
        providerInstanceId: ProviderInstanceId.make("codex_work"),
        cause,
      });
      const encoded = encodeTerminalError(error);
      const decoded = decodeTerminalError(encoded);

      expect(decoded).toMatchObject({
        _tag: "TerminalProviderEnvironmentError",
        providerInstanceId: "codex_work",
        cause,
      });
      expect(decoded.message).toBe(
        "Could not prepare the terminal environment for provider instance: codex_work",
      );
      expect(decoded.message).not.toContain("secret backend unavailable");
    });
  });

  describe("TerminalOpenInput", () => {
    it("accepts valid open input", () => {
      expect(
        decodes(TerminalOpenInput, {
          threadId: "thread-1",
          terminalId: DEFAULT_TERMINAL_ID,
          cwd: "/tmp/project",
          cols: 120,
          rows: 40,
        }),
      ).toBe(true);
    });

    it("accepts ultrawide terminal dimensions from xterm fit", () => {
      expect(
        decodes(TerminalOpenInput, {
          threadId: "thread-1",
          terminalId: DEFAULT_TERMINAL_ID,
          cwd: "/tmp/project",
          cols: 423,
          rows: 40,
        }),
      ).toBe(true);
    });

    it("rejects invalid bounds", () => {
      expect(
        decodes(TerminalOpenInput, {
          threadId: "thread-1",
          terminalId: DEFAULT_TERMINAL_ID,
          cwd: "/tmp/project",
          cols: 10,
          rows: 0,
        }),
      ).toBe(false);
    });

    it("requires terminalId — the client must always pick an id", () => {
      expect(
        decodes(TerminalOpenInput, {
          threadId: "thread-1",
          cwd: "/tmp/project",
          cols: 100,
          rows: 24,
        }),
      ).toBe(false);
    });

    it("accepts optional env overrides", () => {
      const parsed = decodeSync(TerminalOpenInput, {
        threadId: "thread-1",
        terminalId: DEFAULT_TERMINAL_ID,
        cwd: "/tmp/project",
        worktreePath: "/tmp/project/.t3/worktrees/feature-a",
        cols: 100,
        rows: 24,
        env: {
          T3CODE_PROJECT_ROOT: "/tmp/project",
          CUSTOM_FLAG: "1",
        },
        providerInstanceId: "codex_work",
      });
      expect(parsed.env).toMatchObject({
        T3CODE_PROJECT_ROOT: "/tmp/project",
        CUSTOM_FLAG: "1",
      });
      expect(parsed.worktreePath).toBe("/tmp/project/.t3/worktrees/feature-a");
      expect(parsed.providerInstanceId).toBe("codex_work");
    });

    it("rejects invalid env keys", () => {
      expect(
        decodes(TerminalOpenInput, {
          threadId: "thread-1",
          cwd: "/tmp/project",
          cols: 100,
          rows: 24,
          env: {
            "bad-key": "1",
          },
        }),
      ).toBe(false);
    });

    it("rejects invalid provider instance ids", () => {
      for (const providerInstanceId of ["", "1invalid", "invalid id"]) {
        expect(
          decodes(TerminalOpenInput, {
            threadId: "thread-1",
            terminalId: DEFAULT_TERMINAL_ID,
            cwd: "/tmp/project",
            providerInstanceId,
          }),
        ).toBe(false);
      }
    });
  });

  describe("TerminalAttachInput", () => {
    it("accepts explicit inactive-session restart intent", () => {
      const parsed = decodeSync(TerminalAttachInput, {
        threadId: "thread-1",
        terminalId: DEFAULT_TERMINAL_ID,
        cwd: "/tmp/project",
        restartIfNotRunning: true,
      });

      expect(parsed.restartIfNotRunning).toBe(true);
    });
  });

  describe("TerminalWriteInput", () => {
    it("accepts non-empty data", () => {
      expect(
        decodes(TerminalWriteInput, {
          threadId: "thread-1",
          terminalId: DEFAULT_TERMINAL_ID,
          data: "echo hello\n",
        }),
      ).toBe(true);
    });

    it("rejects empty data", () => {
      expect(
        decodes(TerminalWriteInput, {
          threadId: "thread-1",
          terminalId: DEFAULT_TERMINAL_ID,
          data: "",
        }),
      ).toBe(false);
    });

    it("rejects missing terminalId", () => {
      expect(
        decodes(TerminalWriteInput, {
          threadId: "thread-1",
          data: "echo hello\n",
        }),
      ).toBe(false);
    });
  });

  describe("TerminalThreadInput", () => {
    it("trims thread ids", () => {
      const parsed = decodeSync(TerminalThreadInput, { threadId: " thread-1 " });
      expect(parsed.threadId).toBe("thread-1");
    });
  });

  describe("TerminalResizeInput", () => {
    it("accepts valid size", () => {
      expect(
        decodes(TerminalResizeInput, {
          threadId: "thread-1",
          terminalId: DEFAULT_TERMINAL_ID,
          cols: 80,
          rows: 24,
        }),
      ).toBe(true);
    });

    it("rejects missing terminalId", () => {
      expect(
        decodes(TerminalResizeInput, {
          threadId: "thread-1",
          cols: 80,
          rows: 24,
        }),
      ).toBe(false);
    });
  });

  describe("TerminalClearInput", () => {
    it("requires terminalId", () => {
      expect(decodes(TerminalClearInput, { threadId: "thread-1" })).toBe(false);
    });

    it("accepts an explicit terminalId", () => {
      const parsed = decodeSync(TerminalClearInput, {
        threadId: "thread-1",
        terminalId: DEFAULT_TERMINAL_ID,
      });
      expect(parsed.terminalId).toBe(DEFAULT_TERMINAL_ID);
    });
  });

  describe("TerminalCloseInput", () => {
    it("accepts optional deleteHistory", () => {
      expect(
        decodes(TerminalCloseInput, {
          threadId: "thread-1",
          deleteHistory: true,
        }),
      ).toBe(true);
    });
  });

  describe("TerminalSessionSnapshot", () => {
    const isoTimestamp = "2026-01-01T00:00:00.000Z";

    it("accepts running snapshots", () => {
      expect(
        decodes(TerminalSessionSnapshot, {
          threadId: "thread-1",
          terminalId: DEFAULT_TERMINAL_ID,
          cwd: "/tmp/project",
          worktreePath: null,
          status: "running",
          pid: 1234,
          history: "hello\n",
          exitCode: null,
          exitSignal: null,
          label: "Primary",
          updatedAt: isoTimestamp,
        }),
      ).toBe(true);
    });
  });

  describe("TerminalEvent", () => {
    const isoTimestamp = "2026-01-01T00:00:00.000Z";

    it("accepts output events", () => {
      expect(
        decodes(TerminalEvent, {
          type: "output",
          threadId: "thread-1",
          terminalId: DEFAULT_TERMINAL_ID,
          data: "line\n",
        }),
      ).toBe(true);
    });

    it("accepts exited events", () => {
      expect(
        decodes(TerminalEvent, {
          type: "exited",
          threadId: "thread-1",
          terminalId: DEFAULT_TERMINAL_ID,
          exitCode: 0,
          exitSignal: null,
        }),
      ).toBe(true);
    });

    it("accepts closed events", () => {
      expect(
        decodes(TerminalEvent, {
          type: "closed",
          threadId: "thread-1",
          terminalId: DEFAULT_TERMINAL_ID,
        }),
      ).toBe(true);
    });

    it("accepts activity events", () => {
      expect(
        decodes(TerminalEvent, {
          type: "activity",
          threadId: "thread-1",
          terminalId: DEFAULT_TERMINAL_ID,
          hasRunningSubprocess: true,
          label: "vim",
        }),
      ).toBe(true);
    });

    it("accepts started events with snapshot worktree metadata", () => {
      expect(
        decodes(TerminalEvent, {
          type: "started",
          threadId: "thread-1",
          terminalId: DEFAULT_TERMINAL_ID,
          snapshot: {
            threadId: "thread-1",
            terminalId: DEFAULT_TERMINAL_ID,
            cwd: "/tmp/project/.t3/worktrees/feature-a",
            worktreePath: "/tmp/project/.t3/worktrees/feature-a",
            status: "running",
            pid: 1234,
            history: "",
            exitCode: null,
            exitSignal: null,
            label: "Primary",
            updatedAt: isoTimestamp,
          },
        }),
      ).toBe(true);
    });
  });
});
