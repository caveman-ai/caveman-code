import {
  deriveActiveWorkStartedAt,
  deriveSubagentElapsedMs,
  formatDuration,
} from "./orchestrationTiming.ts";
import {
  boundedSnapshotProjection,
  omitLocalVisibleTurnItems,
  restoreLocalVisibleTurnItems,
} from "./orchestrationV2BoundedSnapshot.ts";
import {
  backgroundWorkHoldsCompletion,
  derivePendingBackgroundWork,
  turnItemUpdateCanEndBackgroundWork,
} from "./orchestrationV2PendingBackgroundWork.ts";
import {
  createOrchestrationV2TurnItemVisibility,
  isOrchestrationV2TurnItemVisible,
} from "./orchestrationV2Timeline.ts";
import {
  NodeId,
  ProviderInstanceId,
  ProviderThreadId,
  RunId,
  ThreadId,
  TurnItemId,
  type OrchestrationV2PendingBackgroundTask,
  type OrchestrationV2ProjectedTurnItem,
  type OrchestrationV2ThreadProjection,
  type OrchestrationV2TurnItem,
} from "@caveman-app/protocol";
import { describe, expect, it } from "vitest";

describe("orchestrationTiming", () => {
  // Ported from T3 Code (MIT), packages/shared/src/orchestrationTiming.test.ts @ ab3a3cd1.

  describe("formatDuration", () => {
    it.each([
      [0, "1ms"],
      [250, "250ms"],
      [1_500, "1.5s"],
      [9_950, "10s"],
      [22_000, "22s"],
      [59_499, "59s"],
      [59_500, "1m"],
      [59_999, "1m"],
      [60_000, "1m"],
      [65_000, "1m 5s"],
      [119_500, "2m"],
      [3_599_499, "59m 59s"],
      [3_599_500, "1h"],
      [3_600_000, "1h"],
      [3_601_000, "1h 1s"],
      [3_660_000, "1h 1m"],
      [3_661_000, "1h 1m 1s"],
      [7_199_500, "2h"],
      [25_190_000, "6h 59m 50s"],
      [90_061_000, "25h 1m 1s"],
    ])("formats %d ms as %s", (durationMs, expected) => {
      expect(formatDuration(durationMs)).toBe(expected);
    });

    it.each([-1, NaN, Infinity, -Infinity])("handles invalid durations: %s", (durationMs) => {
      expect(formatDuration(durationMs)).toBe("0ms");
    });
  });

  describe("deriveActiveWorkStartedAt", () => {
    it.each([null, "2026-09-06T23:34:00.000Z"])(
      "does not time a superseded turn when the active turn differs",
      (sendStartedAt) => {
        expect(
          deriveActiveWorkStartedAt(
            {
              runId: "old",
              requestedAt: "2026-09-06T23:33:00.000Z",
              startedAt: null,
              completedAt: null,
            },
            { orchestrationStatus: "running", activeRunId: "new" },
            sendStartedAt,
          ),
        ).toBe(sendStartedAt);
      },
    );

    it("stops timing a turn that failed before its provider started", () => {
      expect(
        deriveActiveWorkStartedAt(
          {
            runId: "turn-1",
            requestedAt: "2026-09-06T23:33:00.000Z",
            startedAt: null,
            completedAt: "2026-09-06T23:33:05.000Z",
          },
          { orchestrationStatus: "error", activeRunId: null },
          null,
        ),
      ).toBeNull();
    });
    // The gap this closes. The projector stamps startedAt in the same update
    // that moves the session to "running", so during provider spin-up the turn
    // is requested with no startedAt and the session is "starting". Returning
    // null there blinks the working indicator out between "Setting up
    // worktree..." and "Working for 0s".
    it("counts from requestedAt while the provider is still starting", () => {
      expect(
        deriveActiveWorkStartedAt(
          {
            runId: "turn-1",
            requestedAt: "2026-09-06T23:33:00.000Z",
            startedAt: null,
            completedAt: null,
          },
          { orchestrationStatus: "starting", activeRunId: null },
          null,
        ),
      ).toBe("2026-09-06T23:33:00.000Z");
    });

    it("prefers the turn's own startedAt once the provider reports it", () => {
      expect(
        deriveActiveWorkStartedAt(
          {
            runId: "turn-1",
            requestedAt: "2026-09-06T23:33:00.000Z",
            startedAt: "2026-09-06T23:33:05.000Z",
            completedAt: null,
          },
          { orchestrationStatus: "running", activeRunId: "turn-1" },
          null,
        ),
      ).toBe("2026-09-06T23:33:05.000Z");
    });

    // requestedAt must not leak past the end of the work.
    it("stops counting once the turn has settled", () => {
      expect(
        deriveActiveWorkStartedAt(
          {
            runId: "turn-1",
            requestedAt: "2026-09-06T23:33:00.000Z",
            startedAt: "2026-09-06T23:33:05.000Z",
            completedAt: "2026-09-06T23:33:09.000Z",
          },
          { orchestrationStatus: "idle", activeRunId: null },
          null,
        ),
      ).toBeNull();
    });

    // A session restarting with no new turn must not resurrect the old one.
    it("does not count a settled turn while a session is starting again", () => {
      expect(
        deriveActiveWorkStartedAt(
          {
            runId: "turn-1",
            requestedAt: "2026-09-06T23:33:00.000Z",
            startedAt: "2026-09-06T23:33:05.000Z",
            completedAt: "2026-09-06T23:33:09.000Z",
          },
          { orchestrationStatus: "starting", activeRunId: null },
          null,
        ),
      ).toBeNull();
    });

    it("falls back to the caller's send timestamp when there is no turn yet", () => {
      expect(deriveActiveWorkStartedAt(null, null, "2026-09-06T23:33:00.000Z")).toBe(
        "2026-09-06T23:33:00.000Z",
      );
    });
  });

  describe("deriveSubagentElapsedMs", () => {
    const startedAt = "2026-09-21T12:00:00.000Z";
    const completedAt = "2026-09-21T12:00:10.000Z";
    const now = Date.parse("2026-09-21T13:00:00.000Z");
    it.each(["idle", "completed", "failed", "cancelled", "interrupted"] as const)(
      "does not count the age of %s work with unknown completion timing",
      (status) => {
        expect(deriveSubagentElapsedMs({ status, startedAt, completedAt: null }, now)).toBeNull();
        expect(deriveSubagentElapsedMs({ status, startedAt, completedAt }, now)).toBe(10_000);
      },
    );
    it("counts a resumed activation despite a stale previous completion timestamp", () => {
      expect(deriveSubagentElapsedMs({ status: "running", startedAt, completedAt }, now)).toBe(
        3_600_000,
      );
      expect(
        deriveSubagentElapsedMs({ status: "running", startedAt: null, completedAt: null }, now),
      ).toBeNull();
    });
  });
});

describe("orchestrationV2BoundedSnapshot", () => {
  // Ported from T3 Code (MIT), packages/shared/src/orchestrationV2BoundedSnapshot.test.ts @ ab3a3cd1.

  const PARENT = ThreadId.make("thread:compact-parent");
  const CHILD = ThreadId.make("thread:compact-child");
  const RUN = RunId.make("run:compact");

  function item(
    threadId: ThreadId,
    id: string,
    ordinal: number,
    type: "command_execution" | "run_interrupt_request" | "fork" = "command_execution",
  ): OrchestrationV2TurnItem {
    return {
      id: TurnItemId.make(id),
      type,
      threadId,
      runId: type === "command_execution" ? null : RUN,
      nodeId: null,
      providerThreadId: null,
      providerTurnId: null,
      nativeItemRef: null,
      parentItemId: null,
      ordinal,
      status: "completed",
      title: id,
      input: id,
      exitCode: 0,
      startedAt: null,
      completedAt: null,
      updatedAt: "2026-10-01T00:00:00.000Z",
    } as unknown as OrchestrationV2TurnItem;
  }

  function row(
    visibility: OrchestrationV2ProjectedTurnItem["visibility"],
    sourceThreadId: ThreadId,
    value: OrchestrationV2TurnItem,
  ): Omit<OrchestrationV2ProjectedTurnItem, "position"> {
    return { visibility, sourceThreadId, sourceItemId: value.id, item: value };
  }

  function projection(input: {
    readonly visible: ReadonlyArray<Omit<OrchestrationV2ProjectedTurnItem, "position">>;
    readonly turnItems: ReadonlyArray<OrchestrationV2TurnItem>;
  }): OrchestrationV2ThreadProjection {
    return {
      thread: { id: CHILD },
      turnItems: [...input.turnItems],
      visibleTurnItems: input.visible.map((value, position) => ({ ...value, position })),
    } as unknown as OrchestrationV2ThreadProjection;
  }

  /** Fork child: inherited parent rows, synthetic marker, local rows, retained interrupt request. */
  function forkWindow() {
    const inherited = [item(PARENT, "parent-1", 1), item(PARENT, "parent-2", 2)];
    const marker = item(PARENT, "fork-marker", 3, "fork");
    const local = [item(CHILD, "child-1", 1), item(CHILD, "child-2", 2), item(CHILD, "child-3", 3)];
    const retainedRequest = item(CHILD, "interrupt-request", 0, "run_interrupt_request");
    return {
      local,
      retainedRequest,
      projection: projection({
        visible: [
          ...inherited.map((value) => row("inherited", PARENT, value)),
          row("synthetic", PARENT, marker),
          ...local.map((value) => row("local", CHILD, value)),
        ],
        turnItems: [...local, retainedRequest],
      }),
    };
  }

  describe("compact bounded snapshot turnItems", () => {
    it("omits only local visible items and restores the exact list and order", () => {
      const { projection: full, local, retainedRequest } = forkWindow();
      const compact = omitLocalVisibleTurnItems(full);

      expect(compact).not.toBeNull();
      // Inherited and synthetic rows never had turnItems; the retained request stays.
      expect(compact!.turnItems).toEqual([retainedRequest]);
      expect(compact!.visibleTurnItems).toBe(full.visibleTurnItems);

      const restored = restoreLocalVisibleTurnItems(compact!);
      expect(restored.turnItems).toEqual([...local, retainedRequest]);
      expect(restored).toEqual(full);
    });

    it("round-trips through JSON as a separately decoded client would see it", () => {
      const { projection: full } = forkWindow();
      const wire = JSON.parse(JSON.stringify(omitLocalVisibleTurnItems(full)));
      expect(
        boundedSnapshotProjection({ projection: wire, turnItemsOmitLocalVisible: true }),
      ).toEqual(JSON.parse(JSON.stringify(full)));
    });

    it("treats rows sourced from the thread itself as local", () => {
      const own = item(CHILD, "own", 1);
      const full = projection({ visible: [row("inherited", CHILD, own)], turnItems: [own] });
      const compact = omitLocalVisibleTurnItems(full);
      expect(compact?.turnItems).toEqual([]);
      expect(restoreLocalVisibleTurnItems(compact!)).toEqual(full);
    });

    it("refuses shapes it cannot restore exactly", () => {
      const [first, second] = [item(CHILD, "a", 1), item(CHILD, "b", 2)];
      const visible = [row("local", CHILD, first), row("local", CHILD, second)];
      // Different order than the visible rows.
      expect(omitLocalVisibleTurnItems(projection({ visible, turnItems: [second, first] }))).toBe(
        null,
      );
      // Equal content but a different object: restoring would not be provably exact.
      expect(
        omitLocalVisibleTurnItems(projection({ visible, turnItems: [{ ...first }, second] })),
      ).toBe(null);
      // A local row without its turn item.
      expect(omitLocalVisibleTurnItems(projection({ visible, turnItems: [first] }))).toBe(null);
    });

    it("sends nothing compact when no local rows are visible", () => {
      const inherited = item(PARENT, "parent", 1);
      const request = item(CHILD, "interrupt-request", 0, "run_interrupt_request");
      expect(
        omitLocalVisibleTurnItems(
          projection({ visible: [row("inherited", PARENT, inherited)], turnItems: [request] }),
        ),
      ).toBe(null);
    });

    it("leaves unmarked snapshots untouched", () => {
      const { projection: full } = forkWindow();
      expect(boundedSnapshotProjection({ projection: full })).toBe(full);
    });
  });
});

describe("orchestrationV2PendingBackgroundWork", () => {
  // Ported from T3 Code (MIT), packages/shared/src/orchestrationV2PendingBackgroundWork.test.ts @ ab3a3cd1.

  describe("turnItemUpdateCanEndBackgroundWork", () => {
    it.each([
      ["a finished subagent", true, { type: "subagent", status: "completed" }],
      ["a failed background command", true, { type: "command_execution", status: "failed" }],
      ["an idle dynamic tool", true, { type: "dynamic_tool", status: "idle" }],
      ["a running command's output", false, { type: "command_execution", status: "running" }],
      ["a waiting subagent", false, { type: "subagent", status: "waiting" }],
      ["a finished assistant message", false, { type: "assistant_message", status: "completed" }],
    ] as const)("%s: %s", (_case, canEnd, item) => {
      expect(turnItemUpdateCanEndBackgroundWork(item)).toBe(canEnd);
    });
  });

  describe("backgroundWorkHoldsCompletion", () => {
    const task = (
      taskId: string,
      kind: OrchestrationV2PendingBackgroundTask["kind"],
      awaited?: true,
    ): OrchestrationV2PendingBackgroundTask => ({
      taskId,
      kind,
      ...(awaited === undefined ? {} : { awaited }),
    });

    it.each([
      ["nothing pending", false, []],
      ["a dev server", false, [task("dev", "command")]],
      ["two long-lived shells", false, [task("web", "command"), task("api", "command")]],
      ["a dev server's watchdog monitor", false, [task("watch", "monitor")]],
      ["a command the agent waits on", true, [task("tests", "command", true)]],
      ["a monitor the agent waits on", true, [task("ci", "monitor", true)]],
      ["a subagent", true, [task("review", "subagent")]],
      ["a command and a monitor", false, [task("dev", "command"), task("watch", "monitor")]],
      ["a command and a subagent", true, [task("dev", "command"), task("review", "subagent")]],
      // Also what an unknown or missing kind decodes to.
      ["work the provider cannot name", true, [task("opaque", "background_task")]],
    ] as const)("with %s pending, holds completion: %s", (_case, holds, tasks) => {
      expect(backgroundWorkHoldsCompletion(tasks)).toBe(holds);
    });
  });

  describe("derivePendingBackgroundWork", () => {
    it("takes each subagent item's instance from its joined owner", () => {
      const owner = ProviderInstanceId.make("claude-owner");
      const tasks = derivePendingBackgroundWork({
        latestRun: { id: "run-1" as never, ordinal: 1, status: "completed" },
        providerThreads: [],
        turnItems: [
          {
            id: "owned-item",
            owningProviderInstanceId: owner,
            type: "subagent",
            status: "running",
            title: null,
          },
          { id: "unknown-item", type: "subagent", status: "running", title: null },
        ],
      });
      expect(tasks).toEqual([
        { taskId: "owned-item", kind: "subagent", providerInstanceId: owner },
        { taskId: "unknown-item", kind: "subagent" },
      ]);
    });

    it("takes a roster subagent's instance from its owning provider thread", () => {
      const owner = ProviderInstanceId.make("claude-owner");
      const tasks = derivePendingBackgroundWork({
        latestRun: { id: "run-1" as never, ordinal: 1, status: "completed" },
        providerThreads: [
          {
            id: ProviderThreadId.make("pt-owner"),
            providerInstanceId: owner,
            pendingBackgroundTasks: [
              {
                taskId: "roster-item",
                kind: "subagent",
                providerInstanceId: ProviderInstanceId.make("other"),
              },
            ],
          },
        ],
        turnItems: [],
      });
      expect(tasks).toEqual([
        { taskId: "roster-item", kind: "subagent", providerInstanceId: owner },
      ]);
    });

    it("returns empty while the latest run is not settled", () => {
      const tasks = derivePendingBackgroundWork({
        latestRun: { id: "run-1" as never, ordinal: 1, status: "running" },
        providerThreads: [
          {
            id: "pt-1" as never,
            pendingBackgroundTasks: [{ taskId: "bg-1", description: "sleep 20", kind: "command" }],
          },
        ],
        turnItems: [
          {
            id: "item-1" as never,
            type: "command_execution",
            status: "running",
            title: "npm test",
            nativeItemRef: null,
            input: "npm test",
          },
        ],
      });
      expect(tasks).toEqual([]);
    });

    it("does not keep a settled parent waiting for an idle child", () => {
      expect(
        derivePendingBackgroundWork({
          latestRun: { id: "run-1" as never, ordinal: 1, status: "completed" },
          providerThreads: [],
          turnItems: [{ id: "idle-child", type: "subagent", status: "idle", title: "Review" }],
        }),
      ).toEqual([]);
    });

    it("returns pending work when the latest run is waiting (post-success, pre-checkpoint)", () => {
      const tasks = derivePendingBackgroundWork({
        latestRun: { id: "run-1" as never, ordinal: 1, status: "waiting" },
        providerThreads: [{ id: "pt-1" as never }],
        turnItems: [
          {
            id: "item-1" as never,
            type: "command_execution",
            status: "running",
            title: "npm test",
            nativeItemRef: { nativeId: "cmd-1" },
            input: "npm test",
          },
        ],
      });
      expect(tasks).toEqual([{ taskId: "cmd-1", description: "npm test", kind: "command" }]);
    });

    it("still returns empty when the latest run is running even with background items", () => {
      const tasks = derivePendingBackgroundWork({
        latestRun: { id: "run-1" as never, ordinal: 1, status: "running" },
        providerThreads: [
          {
            id: "pt-1" as never,
            pendingBackgroundTasks: [{ taskId: "bg-1", description: "sleep 20", kind: "command" }],
          },
        ],
        turnItems: [
          {
            id: "item-1" as never,
            type: "subagent",
            status: "running",
            title: "review",
            nativeItemRef: { nativeId: "sub-1" },
            prompt: "review",
          },
        ],
      });
      expect(tasks).toEqual([]);
    });

    it("excludes rolled_back items when the latest run is waiting", () => {
      const tasks = derivePendingBackgroundWork({
        latestRun: { id: "run-2" as never, ordinal: 2, status: "waiting" },
        providerThreads: [{ id: "pt-1" as never }],
        runs: [
          { id: "run-1" as never, ordinal: 1, status: "rolled_back" },
          { id: "run-2" as never, ordinal: 2, status: "waiting" },
        ],
        turnItems: [
          {
            id: "item-old" as never,
            type: "command_execution",
            status: "running",
            title: "from rolled-back run",
            runId: "run-1",
            nativeItemRef: { nativeId: "cmd-old" },
            input: "sleep 99",
          },
          {
            id: "item-new" as never,
            type: "command_execution",
            status: "running",
            title: "still pending",
            runId: "run-2",
            nativeItemRef: { nativeId: "cmd-new" },
            input: "npm test",
          },
        ],
      });
      expect(tasks).toEqual([
        {
          taskId: "cmd-new",
          description: "still pending",
          kind: "command",
        },
      ]);
    });

    it("returns the provider-thread roster after settlement", () => {
      const tasks = derivePendingBackgroundWork({
        latestRun: { id: "run-1" as never, ordinal: 1, status: "completed" },
        providerThreads: [
          {
            id: "pt-1" as never,
            pendingBackgroundTasks: [
              { taskId: "bg-1", description: "Run Codex review", kind: "command" },
            ],
          },
        ],
        turnItems: [],
        activeProviderThreadId: "pt-1",
      });
      expect(tasks).toEqual([{ taskId: "bg-1", description: "Run Codex review", kind: "command" }]);
    });

    it("includes nonterminal turn items and excludes completed ones", () => {
      const tasks = derivePendingBackgroundWork({
        latestRun: { id: "run-1" as never, ordinal: 1, status: "completed" },
        providerThreads: [{ id: "pt-1" as never }],
        turnItems: [
          {
            id: "item-1" as never,
            type: "command_execution",
            status: "running",
            title: "npm test",
            nativeItemRef: { nativeId: "cmd-1" },
            input: "npm test",
          },
          {
            id: "item-2" as never,
            type: "command_execution",
            status: "completed",
            title: "done",
            nativeItemRef: { nativeId: "cmd-2" },
            input: "echo done",
          },
        ],
      });
      expect(tasks).toEqual([{ taskId: "cmd-1", description: "npm test", kind: "command" }]);
    });

    it("trims normalized background-work descriptions", () => {
      const base = {
        latestRun: { id: "run-1" as never, ordinal: 1, status: "completed" as const },
        providerThreads: [
          {
            id: "pt-1" as never,
            pendingBackgroundTasks: [
              {
                taskId: "native-task",
                description: "  native background work  ",
                kind: "background_task" as const,
              },
            ],
          },
        ],
      };
      expect(
        derivePendingBackgroundWork({
          ...base,
          turnItems: [
            {
              id: "item-command" as never,
              type: "command_execution",
              status: "running",
              title: "  npm test  ",
              nativeItemRef: null,
            },
            {
              id: "item-tool" as never,
              type: "dynamic_tool",
              status: "running",
              title: null,
              nativeItemRef: null,
              toolName: "  browser.search  ",
            } as never,
          ],
        }),
      ).toEqual([
        {
          taskId: "native-task",
          description: "native background work",
          kind: "background_task",
        },
        {
          taskId: "item-command",
          description: "npm test",
          kind: "command",
        },
        {
          taskId: "item-tool",
          description: "browser.search",
          kind: "background_task",
        },
      ]);
    });

    it("dedupes roster entries against turn items by native task id", () => {
      const tasks = derivePendingBackgroundWork({
        latestRun: { id: "run-1" as never, ordinal: 1, status: "completed" },
        providerThreads: [
          {
            id: "pt-1" as never,
            pendingBackgroundTasks: [
              { taskId: "task-9", description: "Agent review", kind: "background_task" },
            ],
          },
        ],
        turnItems: [
          {
            id: "item-sub" as never,
            type: "subagent",
            status: "running",
            title: "Agent review",
            nativeItemRef: { nativeId: "task-9" },
            prompt: "review the plan",
          },
        ],
      });
      expect(tasks).toEqual([
        { taskId: "task-9", description: "Agent review", kind: "background_task" },
      ]);
    });

    it("excludes Grok persistent monitors", () => {
      const tasks = derivePendingBackgroundWork({
        latestRun: { id: "run-1" as never, ordinal: 1, status: "completed" },
        providerThreads: [{ id: "pt-1" as never }],
        turnItems: [
          {
            id: "item-1" as never,
            type: "dynamic_tool",
            status: "running",
            title: "monitor logs",
            nativeItemRef: { nativeId: "mon-1" },
            input: { persistent: true, command: "tail -f" },
          },
          {
            id: "item-2" as never,
            type: "dynamic_tool",
            status: "running",
            title: "finite monitor",
            nativeItemRef: { nativeId: "mon-2" },
            input: { persistent: false, command: "sleep 5" },
          },
        ],
      });
      expect(tasks).toEqual([
        { taskId: "mon-2", description: "finite monitor", kind: "background_task" },
      ]);
    });

    it("returns multiple tasks with stable ordering from insertion", () => {
      const tasks = derivePendingBackgroundWork({
        latestRun: { id: "run-1" as never, ordinal: 1, status: "completed" },
        providerThreads: [
          {
            id: "pt-1" as never,
            pendingBackgroundTasks: [
              { taskId: "bg-1", description: "first", kind: "command" },
              { taskId: "bg-2", description: "second", kind: "command" },
            ],
          },
        ],
        turnItems: [
          {
            id: "item-1" as never,
            type: "command_execution",
            status: "running",
            title: "third",
            nativeItemRef: { nativeId: "cmd-3" },
            input: "third",
          },
        ],
      });
      expect(tasks.map((task) => task.taskId)).toEqual(["bg-1", "bg-2", "cmd-3"]);
    });

    it("excludes turn items owned by a rolled_back run", () => {
      const tasks = derivePendingBackgroundWork({
        latestRun: { id: "run-1" as never, ordinal: 1, status: "rolled_back" },
        providerThreads: [{ id: "pt-1" as never }],
        runs: [{ id: "run-1" as never, ordinal: 1, status: "rolled_back" }],
        turnItems: [
          {
            id: "item-1" as never,
            type: "command_execution",
            status: "running",
            title: "abandoned",
            runId: "run-1",
            nativeItemRef: { nativeId: "cmd-1" },
            input: "sleep 99",
          },
        ],
      });
      expect(tasks).toEqual([]);
    });

    it("returns empty when the latest run is rolled_back even with a nonempty roster", () => {
      const tasks = derivePendingBackgroundWork({
        latestRun: { id: "run-1" as never, ordinal: 1, status: "rolled_back" },
        providerThreads: [
          {
            id: "pt-1" as never,
            pendingBackgroundTasks: [{ taskId: "bg-1", description: "sleep 20", kind: "command" }],
          },
        ],
        turnItems: [
          {
            id: "item-1" as never,
            type: "command_execution",
            status: "running",
            title: "abandoned",
            runId: "run-1",
            nativeItemRef: { nativeId: "cmd-1" },
            input: "sleep 99",
          },
        ],
      });
      expect(tasks).toEqual([]);
    });

    it("excludes an older rolled_back nonterminal item when the latest run is completed", () => {
      const tasks = derivePendingBackgroundWork({
        latestRun: { id: "run-2" as never, ordinal: 2, status: "completed" },
        providerThreads: [{ id: "pt-1" as never }],
        runs: [
          { id: "run-1" as never, ordinal: 1, status: "rolled_back" },
          { id: "run-2" as never, ordinal: 2, status: "completed" },
        ],
        turnItems: [
          {
            id: "item-old" as never,
            type: "command_execution",
            status: "running",
            title: "from rolled-back run",
            runId: "run-1",
            nativeItemRef: { nativeId: "cmd-old" },
            input: "sleep 99",
          },
          {
            id: "item-new" as never,
            type: "command_execution",
            status: "running",
            title: "still pending",
            runId: "run-2",
            nativeItemRef: { nativeId: "cmd-new" },
            input: "npm test",
          },
        ],
      });
      expect(tasks).toEqual([
        {
          taskId: "cmd-new",
          description: "still pending",
          kind: "command",
        },
      ]);
    });

    it("does not reclassify an older active run as background work", () => {
      const tasks = derivePendingBackgroundWork({
        latestRun: { id: "run-2" as never, ordinal: 2, status: "cancelled" },
        providerThreads: [
          {
            id: "pt-1" as never,
            pendingBackgroundTasks: [{ taskId: "provider-task", kind: "background_task" }],
          },
        ],
        runs: [
          { id: "run-1" as never, ordinal: 1, status: "running" },
          { id: "run-2" as never, ordinal: 2, status: "cancelled" },
        ],
        turnItems: [
          {
            id: "item-active" as never,
            type: "command_execution",
            status: "running",
            title: "foreground work",
            runId: "run-1",
            nativeItemRef: { nativeId: "cmd-active" },
            input: "vp check",
          },
        ],
      });

      expect(tasks).toEqual([]);
    });

    it("includes items with a null run id even when runs list has rolled_back rows", () => {
      const tasks = derivePendingBackgroundWork({
        latestRun: { id: "run-1" as never, ordinal: 1, status: "completed" },
        providerThreads: [{ id: "pt-1" as never }],
        runs: [{ id: "run-1" as never, ordinal: 1, status: "rolled_back" }],
        turnItems: [
          {
            id: "item-null-run" as never,
            type: "command_execution",
            status: "running",
            title: "orphan item",
            runId: null,
            nativeItemRef: { nativeId: "cmd-null" },
            input: "echo orphan",
          },
        ],
      });
      expect(tasks).toEqual([
        {
          taskId: "cmd-null",
          description: "orphan item",
          kind: "command",
        },
      ]);
    });
  });

  describe("derivePendingBackgroundWork kinds", () => {
    it("keeps the roster's kinds and names turn items by their type", () => {
      const tasks = derivePendingBackgroundWork({
        latestRun: { id: "run-1" as never, ordinal: 1, status: "completed" },
        providerThreads: [
          {
            id: "pt-1" as never,
            pendingBackgroundTasks: [
              { taskId: "bash", kind: "command" },
              { taskId: "tests", kind: "command", awaited: true },
              { taskId: "watch", kind: "monitor" },
              { taskId: "workflow", kind: "background_task" },
            ],
          },
        ],
        turnItems: [
          {
            id: "item-sub" as never,
            type: "subagent",
            status: "running",
            title: "Review src/math.ts",
            nativeItemRef: { nativeId: "sub" },
            childThreadId: "thread:child" as never,
          },
          {
            id: "item-cmd" as never,
            type: "command_execution",
            status: "running",
            title: null,
            nativeItemRef: { nativeId: "cmd" },
            input: "npm test",
          },
        ],
      });
      expect(tasks).toEqual([
        { taskId: "bash", kind: "command" },
        { taskId: "tests", kind: "command", awaited: true },
        { taskId: "watch", kind: "monitor" },
        { taskId: "workflow", kind: "background_task" },
        {
          taskId: "sub",
          description: "Review src/math.ts",
          kind: "subagent",
          childThreadId: "thread:child",
        },
        { taskId: "cmd", description: "npm test", kind: "command" },
      ]);
    });

    describe("pull request watches", () => {
      const watch = {
        startedAt: "2026-10-05T00:00:00.000Z",
        headSha: null,
        failedChecks: [],
        passed: false,
        passedChecks: [],
        remarksThrough: "2026-10-05T00:00:00.000Z",
        remarkIds: [],
        conflicting: false,
        wakes: 0,
      };
      const link = (
        number: number,
        extra: {
          source?: "agent" | "stack-dismissed";
          watched?: boolean;
          state?: "open" | "closed" | "merged";
        },
      ) => ({
        host: "github.com",
        repository: "acme/app",
        number,
        url: `https://github.com/acme/app/pull/${number}`,
        source: extra.source ?? "agent",
        snapshot: extra.state === undefined ? null : { state: extra.state },
        ...(extra.watched === false ? {} : { watch }),
      });
      const pullRequests = [
        link(1, {}),
        link(2, { watched: false }),
        link(3, { source: "stack-dismissed" }),
        link(4, { state: "merged" }),
        link(5, { state: "closed" }),
      ];

      it("keeps a settled run waiting on each visible watch, as an awaited monitor", () => {
        const tasks = derivePendingBackgroundWork({
          latestRun: { id: "run-1" as never, ordinal: 1, status: "completed" },
          providerThreads: [],
          turnItems: [],
          pullRequests,
        });
        expect(tasks).toEqual([
          {
            taskId: "pull-request-watch:github.com/acme/app#1",
            description: "Watching pull request #1",
            kind: "monitor",
            awaited: true,
          },
          {
            taskId: "pull-request-watch:github.com/acme/app#5",
            description: "Watching pull request #5",
            kind: "monitor",
            awaited: true,
          },
        ]);
        expect(backgroundWorkHoldsCompletion(tasks)).toBe(true);
      });

      it("keeps a thread that never ran waiting on its watch", () => {
        expect(
          derivePendingBackgroundWork({
            latestRun: null,
            providerThreads: [],
            turnItems: [],
            pullRequests,
          }).map((task) => task.taskId),
        ).toEqual([
          "pull-request-watch:github.com/acme/app#1",
          "pull-request-watch:github.com/acme/app#5",
        ]);
      });

      it("lists no watch while a run is active", () => {
        expect(
          derivePendingBackgroundWork({
            latestRun: { id: "run-1" as never, ordinal: 1, status: "running" },
            providerThreads: [],
            turnItems: [],
            pullRequests,
          }),
        ).toEqual([]);
      });
    });
  });
});

describe("orchestrationV2Timeline", () => {
  // Ported from T3 Code (MIT), packages/shared/src/orchestrationV2Timeline.test.ts @ ab3a3cd1.

  const runId = RunId.make("run:timeline-visibility");
  const nodeId = NodeId.make("node:timeline-visibility");
  const otherRunId = RunId.make("run:timeline-visibility:other");
  const otherNodeId = NodeId.make("node:timeline-visibility:other");
  type VisibilityInput = Parameters<typeof createOrchestrationV2TurnItemVisibility>[0];

  const ordinaryStatuses = [
    "preparing",
    "queued",
    "starting",
    "running",
    "waiting",
    "completed",
    "interrupted",
    "failed",
  ] as const;

  describe.each([
    ["point", isOrchestrationV2TurnItemVisible],
    [
      "indexed",
      (input: Parameters<typeof isOrchestrationV2TurnItemVisible>[0]) =>
        createOrchestrationV2TurnItemVisibility(input)(input.item),
    ],
  ] as const)("%s timeline visibility", (_, isVisible) => {
    it("hides unpaired interruption results from superseded attempts", () => {
      expect(
        isVisible({
          item: { type: "run_interrupt_result", runId, nodeId },
          runs: [{ id: runId, status: "running" }],
          attempts: [{ runId, rootNodeId: nodeId, status: "superseded" }],
          items: [{ type: "run_interrupt_result", runId, nodeId }],
        }),
      ).toBe(false);
    });

    it.each([
      { status: "running", visible: true },
      { status: "cancelled", visible: true },
      { status: "rolled_back", visible: false },
    ] as const)(
      "keeps paired superseded results unless the run is rolled back ($status)",
      ({ status, visible }) => {
        expect(
          isVisible({
            item: { type: "run_interrupt_result", runId, nodeId },
            runs: [{ id: runId, status }],
            attempts: [{ runId, rootNodeId: nodeId, status: "superseded" }],
            items: [
              { type: "run_interrupt_request", runId, nodeId },
              { type: "run_interrupt_result", runId, nodeId },
            ],
          }),
        ).toBe(visible);
      },
    );

    it("keeps interruption results from terminal attempts without a request", () => {
      expect(
        isVisible({
          item: { type: "run_interrupt_result", runId, nodeId },
          runs: [{ id: runId, status: "interrupted" }],
          attempts: [{ runId, rootNodeId: nodeId, status: "interrupted" }],
          items: [{ type: "run_interrupt_result", runId, nodeId }],
        }),
      ).toBe(true);
    });

    it("keeps interruption results from terminal attempts with a request", () => {
      expect(
        isVisible({
          item: { type: "run_interrupt_result", runId, nodeId },
          runs: [{ id: runId, status: "interrupted" }],
          attempts: [{ runId, rootNodeId: nodeId, status: "interrupted" }],
          items: [
            { type: "run_interrupt_request", runId, nodeId },
            { type: "run_interrupt_result", runId, nodeId },
          ],
        }),
      ).toBe(true);
    });

    it("hides queued user messages once their run is cancelled", () => {
      expect(
        isVisible({
          item: { type: "user_message", inputIntent: "queued_turn", runId, nodeId },
          runs: [{ id: runId, status: "cancelled" }],
          attempts: [],
          items: [{ type: "user_message", inputIntent: "queued_turn", runId, nodeId }],
        }),
      ).toBe(false);
    });

    it("keeps queued user messages while their run is queued", () => {
      expect(
        isVisible({
          item: { type: "user_message", inputIntent: "queued_turn", runId, nodeId },
          runs: [{ id: runId, status: "queued" }],
          attempts: [],
          items: [{ type: "user_message", inputIntent: "queued_turn", runId, nodeId }],
        }),
      ).toBe(true);
    });

    it("keeps non-queued user messages on cancelled runs", () => {
      expect(
        isVisible({
          item: { type: "user_message", inputIntent: "turn_start", runId, nodeId },
          runs: [{ id: runId, status: "cancelled" }],
          attempts: [],
          items: [{ type: "user_message", inputIntent: "turn_start", runId, nodeId }],
        }),
      ).toBe(true);
    });

    it("does not hide an interruption because another attempt was superseded", () => {
      expect(
        isVisible({
          item: { type: "run_interrupt_result", runId, nodeId },
          runs: [{ id: runId, status: "interrupted" }],
          attempts: [
            {
              runId,
              rootNodeId: NodeId.make("node:timeline-visibility:older"),
              status: "superseded",
            },
            { runId, rootNodeId: nodeId, status: "interrupted" },
          ],
          items: [{ type: "run_interrupt_result", runId, nodeId }],
        }),
      ).toBe(true);
    });

    it.each([
      ...ordinaryStatuses.map((status) => ({ status, hidden: [] })),
      { status: "cancelled", hidden: ["queued"] },
      {
        status: "rolled_back",
        hidden: [
          "queued",
          "start",
          "steer",
          "promoted",
          "legacy",
          "assistant",
          "request",
          "result",
        ],
      },
    ] satisfies ReadonlyArray<{
      status: VisibilityInput["runs"][number]["status"];
      hidden: string[];
    }>)("keeps the correct transcript rows for $status runs", ({ status, hidden }) => {
      const rows = [
        { id: "queued", type: "user_message", inputIntent: "queued_turn", runId, nodeId },
        { id: "start", type: "user_message", inputIntent: "turn_start", runId, nodeId },
        { id: "steer", type: "user_message", inputIntent: "steer", runId, nodeId },
        {
          id: "promoted",
          type: "user_message",
          inputIntent: "promoted_queued_to_steer",
          runId,
          nodeId,
        },
        { id: "legacy", type: "user_message", runId, nodeId },
        { id: "assistant", type: "assistant_message", inputIntent: "queued_turn", runId, nodeId },
        { id: "request", type: "run_interrupt_request", runId, nodeId },
        { id: "result", type: "run_interrupt_result", runId, nodeId },
        { id: "null", type: "user_message", inputIntent: "queued_turn", runId: null, nodeId },
        {
          id: "missing",
          type: "user_message",
          inputIntent: "queued_turn",
          runId: otherRunId,
          nodeId,
        },
      ] satisfies ReadonlyArray<VisibilityInput["items"][number] & { id: string }>;
      const input = {
        runs: [{ id: runId, status }],
        attempts: [],
        items: rows,
      } satisfies VisibilityInput;
      expect(rows.filter((item) => isVisible({ ...input, item })).map((item) => item.id)).toEqual(
        [
          "queued",
          "start",
          "steer",
          "promoted",
          "legacy",
          "assistant",
          "request",
          "result",
          "null",
          "missing",
        ].filter((id) => !hidden.some((hiddenId) => hiddenId === id)),
      );
    });

    it.each([
      { name: "empty history", runs: [], attempts: [] },
      {
        name: "ordinary attempts",
        runs: [{ id: runId, status: "completed" }],
        attempts: [{ runId, rootNodeId: nodeId, status: "completed" }],
      },
    ] satisfies ReadonlyArray<Pick<VisibilityInput, "runs" | "attempts"> & { name: string }>)(
      "keeps all rows with $name",
      ({ runs, attempts }) => {
        const items = [
          { type: "user_message", inputIntent: "queued_turn", runId, nodeId },
          { type: "run_interrupt_result", runId, nodeId },
          { type: "assistant_message", runId: null, nodeId: null },
        ] satisfies VisibilityInput["items"];
        expect(items.filter((item) => isVisible({ item, runs, attempts, items }))).toEqual(items);
      },
    );

    it.each([
      { name: "unpaired", runId, nodeId, requests: [], visible: false },
      { name: "second root", runId, nodeId: otherNodeId, requests: [], visible: false },
      { name: "other run", runId: otherRunId, nodeId, requests: [], visible: true },
      {
        name: "unknown root",
        runId,
        nodeId: NodeId.make("node:unknown"),
        requests: [],
        visible: true,
      },
      { name: "null run", runId: null, nodeId, requests: [], visible: true },
      { name: "null node", runId, nodeId: null, requests: [], visible: true },
      { name: "other request", runId, nodeId, requests: [otherRunId], visible: false },
      { name: "null request", runId, nodeId, requests: [null], visible: false },
      { name: "paired request", runId, nodeId, requests: [runId], visible: true },
    ] satisfies ReadonlyArray<{
      name: string;
      runId: VisibilityInput["items"][number]["runId"];
      nodeId: VisibilityInput["items"][number]["nodeId"];
      requests: VisibilityInput["items"][number]["runId"][];
      visible: boolean;
    }>)("matches superseded roots and requests for $name results", (row) => {
      const item = { type: "run_interrupt_result", runId: row.runId, nodeId: row.nodeId } as const;
      const requests = row.requests.map((requestRunId) => ({
        type: "run_interrupt_request" as const,
        runId: requestRunId,
        nodeId: otherNodeId,
      }));
      for (const items of [
        [...requests, item],
        [item, ...requests],
      ]) {
        expect(
          isVisible({
            item,
            runs: [],
            attempts: [
              { runId, rootNodeId: nodeId, status: "superseded" },
              { runId, rootNodeId: otherNodeId, status: "superseded" },
            ],
            items,
          }),
        ).toBe(row.visible);
      }
    });
  });

  describe("indexed timeline visibility", () => {
    it.each([
      ...ordinaryStatuses.flatMap(
        (status) =>
          [
            { statuses: ["rolled_back", status], visible: true, ordinaryVisible: true },
            { statuses: ["cancelled", status], visible: true, ordinaryVisible: true },
            { statuses: [status, "rolled_back"], visible: false, ordinaryVisible: false },
            { statuses: [status, "cancelled"], visible: false, ordinaryVisible: true },
          ] as const,
      ),
      { statuses: ["rolled_back", "cancelled"], visible: false, ordinaryVisible: true },
      { statuses: ["cancelled", "rolled_back"], visible: false, ordinaryVisible: false },
      {
        statuses: ["rolled_back", "running", "cancelled", "completed"],
        visible: true,
        ordinaryVisible: true,
      },
    ] satisfies ReadonlyArray<{
      statuses: ReadonlyArray<VisibilityInput["runs"][number]["status"]>;
      visible: boolean;
      ordinaryVisible: boolean;
    }>)(
      "uses the last duplicate run status in $statuses",
      ({ statuses, visible, ordinaryVisible }) => {
        const queued = { type: "user_message", inputIntent: "queued_turn", runId, nodeId } as const;
        const ordinary = { type: "assistant_message", runId, nodeId } as const;
        const isVisible = createOrchestrationV2TurnItemVisibility({
          runs: statuses.map((status) => ({ id: runId, status })),
          attempts: [],
          items: [queued, ordinary],
        });
        expect(isVisible(queued)).toBe(visible);
        expect(isVisible(ordinary)).toBe(ordinaryVisible);
      },
    );

    it("preserves frozen rows and reads fresh status and attempt snapshots", () => {
      const item = Object.freeze({ type: "run_interrupt_result", runId, nodeId } as const);
      const queued = Object.freeze({
        type: "user_message",
        inputIntent: "queued_turn",
        runId,
        nodeId,
      } as const);
      const items = Object.freeze([item, queued]);
      const attempts = Object.freeze([
        Object.freeze({ runId, rootNodeId: nodeId, status: "superseded" } as const),
      ]);
      const runs = Object.freeze([Object.freeze({ id: runId, status: "running" } as const)]);
      const input = Object.freeze({ runs, attempts, items });
      const before = structuredClone(input);
      const visible = items.filter(createOrchestrationV2TurnItemVisibility(input));
      expect(visible).toEqual([queued]);
      expect(visible[0]).toBe(queued);
      expect(input).toEqual(before);
      expect(
        items.filter(createOrchestrationV2TurnItemVisibility({ ...input, attempts: [] })),
      ).toEqual(items);
      expect(
        items.filter(
          createOrchestrationV2TurnItemVisibility({
            ...input,
            runs: [{ id: runId, status: "cancelled" }],
          }),
        ),
      ).toEqual([]);
      expect(
        items.filter(
          createOrchestrationV2TurnItemVisibility({
            ...input,
            items: [...items, { type: "run_interrupt_request", runId, nodeId: null }],
          }),
        ),
      ).toEqual(items);
    });
  });
});
