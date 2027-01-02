// Consolidated test suite: Manager.lifecycle.test, Manager.streams.test, nodePtyConsoleList.test
import { assert, expect, it } from "@effect/vitest";
import { afterEach, describe } from "vitest";
import * as ProcessRunner from "../processRunner.ts";
import { type FakePtyProcess, terminalsOnFakePty } from "../testkit/fakePty.ts";
import * as TerminalManager from "./Manager.ts";
import * as NodePtyAdapter from "./NodePtyAdapter.ts";
import { DEFAULT_TERMINAL_ID, type TerminalAttachStreamEvent, type TerminalEvent } from "@caveman-app/protocol";
import * as PtyAdapter from "@caveman-app/shared/PtyAdapter";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Queue from "effect/Queue";
import * as NodeEvents from "node:events";
import * as NodeModule from "node:module";
import * as v8 from "node:v8";
import * as vm from "node:vm";

describe("Manager.lifecycle", () => {
const layer = Layer.mergeAll(ProcessRunner.layer, NodePtyAdapter.layer).pipe(
  Layer.provideMerge(NodeServices.layer),
);
const input = { threadId: "lifecycle", terminalId: "action", cwd: process.cwd() };

const makeFixture = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const logsDir = yield* fs.makeTempDirectoryScoped({ prefix: "terminal-lifecycle-" });
  const ptyAdapter = yield* PtyAdapter.PtyAdapter;
  const manager = yield* TerminalManager.makeWithOptions({
    logsDir,
    ptyAdapter,
    shellResolver: () => "/bin/sh",
    env: { ...process.env, ENV: "" },
    processKillGraceMs: 10,
    subprocessPollIntervalMs: 60_000,
    // Isolate launch classification from process-table races. The PTYs themselves are real.
    subprocessInspector: () => Effect.succeed({ hasRunningSubprocess: false, childCommand: null, processIds: [] }),
  });
  const events: TerminalEvent[] = [];
  const exits = yield* Queue.unbounded<void>();
  const unsubscribe = yield* manager.subscribe((event) => {
    events.push(event);
    return event.type === "exited" ? Queue.offer(exits, undefined).pipe(Effect.asVoid) : Effect.void;
  });
  yield* Effect.addFinalizer(() => Effect.sync(unsubscribe));
  return { manager, events, exits };
});

it.live("runs the requested command again when reopening an exited action terminal", () =>
  Effect.gen(function* () {
    if (process.platform === "win32") return;
    const { manager, events, exits } = yield* makeFixture;
    yield* manager.open({ ...input, command: "printf first-action" });
    yield* Queue.take(exits).pipe(Effect.timeout("3 seconds"));
    events.length = 0;
    yield* manager.open({ ...input, command: "printf second-action" });
    yield* Queue.take(exits).pipe(Effect.timeout("3 seconds"));
    const output = events.filter((event) => event.type === "output").map((event) => event.data).join("");
    expect(output).toContain("second-action");
  }).pipe(Effect.scoped, Effect.provide(layer)),
);

it.live("allows closeIdle to close the plain shell replacing an action on restart", () =>
  Effect.gen(function* () {
    if (process.platform === "win32") return;
    const { manager, events } = yield* makeFixture;
    yield* manager.open({ ...input, command: "exec /bin/sleep 30" });
    const restarted = yield* manager.restart({ ...input, cols: 80, rows: 24 });
    expect(restarted.status).toBe("running");
    yield* manager.closeIdle({ threadId: input.threadId });
    expect(events.some((event) => event.type === "closed")).toBe(true);
  }).pipe(Effect.scoped, Effect.provide(layer)),
);
});

describe("Manager.streams", () => {
v8.setFlagsFromString("--expose-gc");
const gc = vm.runInNewContext("gc") as () => void;
/** Bytes the heap holds once everything unreferenced is gone. */
const retained = () => {
  gc();
  gc();
  return process.memoryUsage().heapUsed;
};
const MiB = 1024 * 1024;

const terminal = { threadId: "thread-1", terminalId: DEFAULT_TERMINAL_ID };
const open = (terminalId: string) => ({
  ...terminal,
  terminalId,
  cwd: process.cwd(),
  cols: 80,
  rows: 24,
});

it.live(
  "a stream waiting for its thread's lock holds none of the output its snapshot will carry",
  () =>
    Effect.gen(function* () {
      const { pty, manager } = yield* terminalsOnFakePty({ historyByteLimit: 64 * 1024 });
      yield* manager.open(open(DEFAULT_TERMINAL_ID));
      const shell: FakePtyProcess = pty.processes[0]!;
      // Another terminal of the thread starting holds the thread's lock until its shell spawns.
      const hold = {
        spawning: yield* Deferred.make<void>(),
        release: yield* Deferred.make<void>(),
      };
      pty.hold = hold;
      const starting = yield* manager
        .open(open("other"))
        .pipe(Effect.forkChild({ startImmediately: true }));
      yield* Deferred.await(hold.spawning);
      const received: Array<TerminalAttachStreamEvent> = [];
      const observing = yield* manager
        .observeStream(terminal, (event) => Effect.sync(() => void received.push(event)))
        .pipe(Effect.forkChild({ startImmediately: true }));
      yield* Effect.sleep("20 millis");

      // A noisy program prints 48 MiB while the stream waits.
      const before = retained();
      const printed = yield* Deferred.make<void>();
      const stopWatching = yield* manager.subscribe((event) =>
        event.type === "output" && event.data.endsWith("last\n")
          ? Deferred.succeed(printed, undefined)
          : Effect.void,
      );
      for (let i = 0; i < 48; i++) shell.print(`${i}`.padEnd(MiB - 1, "x") + "\n");
      shell.print("last\n");
      yield* Deferred.await(printed);
      stopWatching();
      const whileWaiting = retained() - before;

      yield* Deferred.succeed(hold.release, undefined);
      yield* Fiber.join(starting);
      const stop = yield* Fiber.join(observing);
      const whileFollowing = retained() - before;
      stop();

      assert.deepEqual(
        received.map((event) => event.type),
        ["snapshot"],
      );
      assert.isTrue(
        received[0]?.type === "snapshot" && received[0].snapshot.history.endsWith("last\n"),
      );
      assert.isBelow(whileWaiting / MiB, 8);
      assert.isBelow(whileFollowing / MiB, 8);
    }),
);

it.live("an output already in a stream's snapshot is not sent again after it", () =>
  Effect.gen(function* () {
    const { pty, manager } = yield* terminalsOnFakePty();
    yield* manager.open(open(DEFAULT_TERMINAL_ID));
    const shell = pty.processes[0]!;
    // An earlier listener holds the fan-out of one output, which history already has, until the stream has its snapshot.
    const reached = yield* Deferred.make<void>();
    const release = yield* Deferred.make<void>();
    const stopHolding = yield* manager.subscribe((event) =>
      event.type === "output" && event.data === "in flight\n"
        ? Deferred.succeed(reached, undefined).pipe(Effect.andThen(Deferred.await(release)))
        : Effect.void,
    );
    shell.print("in flight\n");
    yield* Deferred.await(reached);
    const received: Array<TerminalAttachStreamEvent> = [];
    const after = yield* Deferred.make<void>();
    const stop = yield* manager.observeStream(terminal, (event) =>
      Effect.sync(() => void received.push(event)).pipe(
        Effect.andThen(
          event.type === "output" && event.data === "after\n"
            ? Deferred.succeed(after, undefined)
            : Effect.void,
        ),
      ),
    );
    yield* Deferred.succeed(release, undefined);
    shell.print("after\n");
    yield* Deferred.await(after);
    stop();
    stopHolding();

    assert.deepEqual(
      received.map((event) =>
        event.type === "snapshot"
          ? event.snapshot.history
          : event.type === "output"
            ? event.data
            : event.type,
      ),
      ["in flight\n", "after\n"],
    );
  }),
);
});

describe("nodePtyConsoleList", () => {
const requireCjs = NodeModule.createRequire(import.meta.url);
const childProcess: typeof import("node:child_process") = requireCjs("child_process");
const {
  WindowsPtyAgent,
}: {
  WindowsPtyAgent: {
    prototype: { _getConsoleProcessList(this: { _innerPid: number }): Promise<number[]> };
  };
} = requireCjs("node-pty/lib/windowsPtyAgent.js");
const originalFork = childProcess.fork;

const SHELL_PID = 4242;

function getConsoleProcessList(
  driveHelper: (helper: NodeEvents.EventEmitter) => void,
): Promise<number[]> {
  const helper = Object.assign(new NodeEvents.EventEmitter(), { kill: () => true });
  childProcess.fork = (() => {
    queueMicrotask(() => driveHelper(helper));
    return helper;
  }) as unknown as typeof childProcess.fork;
  return WindowsPtyAgent.prototype._getConsoleProcessList.call({ _innerPid: SHELL_PID });
}

describe("node-pty console process list helper", () => {
  afterEach(() => {
    childProcess.fork = originalFork;
  });

  it("returns the helper's list when it replies and then closes", async () => {
    const list = await getConsoleProcessList((helper) => {
      helper.emit("message", { consoleProcessList: [SHELL_PID, 5001, 5002] });
      helper.emit("exit", 0, null);
      helper.emit("close", 0, null);
    });
    expect(list).toEqual([SHELL_PID, 5001, 5002]);
  });

  it("keeps waiting for the reply when exit arrives before the IPC message", async () => {
    const list = await getConsoleProcessList((helper) => {
      helper.emit("exit", 0, null);
      helper.emit("message", { consoleProcessList: [SHELL_PID, 5001] });
      helper.emit("close", 0, null);
    });
    expect(list).toEqual([SHELL_PID, 5001]);
  });

  it("falls back to the shell PID when the helper closes without replying", async () => {
    const list = await getConsoleProcessList((helper) => {
      helper.emit("exit", 1, null);
      helper.emit("close", 1, null);
    });
    expect(list).toEqual([SHELL_PID]);
  });

  it("falls back to the shell PID when the helper fails to spawn", async () => {
    const list = await getConsoleProcessList((helper) => {
      helper.emit("error", Object.assign(new Error("spawn ENOENT"), { code: "ENOENT" }));
    });
    expect(list).toEqual([SHELL_PID]);
  });
});
});
