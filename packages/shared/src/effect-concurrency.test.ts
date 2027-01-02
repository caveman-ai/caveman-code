import * as Cause from "effect/Cause";
import * as DateTime from "effect/DateTime";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as KeyedLock from "./KeyedLock.ts";
import * as Logger from "effect/Logger";
import * as NetService from "./Net.ts";
import * as NodeNet from "node:net";
import * as Queue from "effect/Queue";
import * as Ref from "effect/Ref";
import * as Scope from "effect/Scope";
import { makeDrainableWorker } from "./DrainableWorker.ts";
import { makeKeyedCoalescingWorker } from "./KeyedCoalescingWorker.ts";
import { projectThreadAwarenessV2 } from "./agentAwareness.ts";
import {
  ProviderInstanceId,
  RuntimeRequestId,
  type EnvironmentId,
  type OrchestrationV2ThreadShell,
  type Project,
  type ThreadId,
} from "@caveman-app/protocol";
import { assert, describe, expect, it } from "@effect/vitest";
import { vi } from "vitest";

describe("DrainableWorker", () => {
  // Ported from T3 Code (MIT), packages/shared/src/DrainableWorker.test.ts @ ab3a3cd1.

  const captureErrorLogs = () => {
    const loggedErrors: Array<unknown> = [];
    const logger = Logger.make(({ logLevel, cause }) => {
      if (logLevel === "Error") loggedErrors.push(Cause.squash(cause));
    });
    return { loggedErrors, loggerLayer: Logger.layer([logger], { mergeWithExisting: false }) };
  };

  describe("makeDrainableWorker", () => {
    it.effect("logs a failed or defective item and keeps processing later items", () => {
      const { loggedErrors, loggerLayer } = captureErrorLogs();

      return Effect.scoped(
        Effect.gen(function* () {
          const processed: string[] = [];
          const workerFiber = yield* Deferred.make<Fiber.Fiber<unknown, unknown>>();
          const worker = yield* makeDrainableWorker((item: string) =>
            Effect.gen(function* () {
              yield* Deferred.succeed(workerFiber, yield* Effect.fiber);
              if (item === "fail") return yield* Effect.fail("typed failure");
              if (item === "die") return yield* Effect.die("defect");
              if (item === "interrupt") return yield* Effect.interrupt;
              processed.push(item);
            }),
          );

          yield* worker.enqueue("fail");
          yield* worker.enqueue("die");
          yield* worker.enqueue("interrupt");
          yield* worker.enqueue("ok");

          // A stopped worker never drains; its exit settles the race instead of a hang.
          yield* Effect.raceFirst(worker.drain, Fiber.await(yield* Deferred.await(workerFiber)));

          expect(processed).toEqual(["ok"]);
          // The item that interrupted itself was cancelled, not failed.
          expect(loggedErrors).toEqual(["typed failure", "defect"]);
        }),
      ).pipe(Effect.provide(loggerLayer));
    });

    it.effect("stops quietly when its scope closes during an item", () => {
      const { loggedErrors, loggerLayer } = captureErrorLogs();

      return Effect.gen(function* () {
        const scope = yield* Scope.make();
        const processed: string[] = [];
        const workerFiber = yield* Deferred.make<Fiber.Fiber<unknown, unknown>>();
        const worker = yield* makeDrainableWorker((item: string) =>
          Effect.gen(function* () {
            processed.push(item);
            yield* Deferred.succeed(workerFiber, yield* Effect.fiber);
            return yield* Effect.never;
          }),
        ).pipe(Scope.provide(scope));

        yield* worker.enqueue("block");
        yield* worker.enqueue("later");
        const fiber = yield* Deferred.await(workerFiber);
        yield* Scope.close(scope, Exit.void);

        expect(Exit.hasInterrupts(yield* Fiber.await(fiber))).toBe(true);
        expect(processed).toEqual(["block"]);
        expect(loggedErrors).toEqual([]);

        // Queued and late items are dropped with the queue, so drain resolves at once.
        yield* worker.enqueue("after close");
        const drained = yield* Effect.forkChild(worker.drain, { startImmediately: true });
        expect(drained.pollUnsafe()).toEqual(Exit.void);
        expect(processed).toEqual(["block"]);
      }).pipe(Effect.provide(loggerLayer));
    });

    it.live("waits for work enqueued during active processing before draining", () =>
      Effect.scoped(
        Effect.gen(function* () {
          const processed: string[] = [];
          const firstStarted = yield* Deferred.make<void>();
          const releaseFirst = yield* Deferred.make<void>();
          const secondStarted = yield* Deferred.make<void>();
          const releaseSecond = yield* Deferred.make<void>();

          const worker = yield* makeDrainableWorker((item: string) =>
            Effect.gen(function* () {
              if (item === "first") {
                yield* Deferred.succeed(firstStarted, undefined).pipe(Effect.orDie);
                yield* Deferred.await(releaseFirst);
              }

              if (item === "second") {
                yield* Deferred.succeed(secondStarted, undefined).pipe(Effect.orDie);
                yield* Deferred.await(releaseSecond);
              }

              processed.push(item);
            }),
          );

          yield* worker.enqueue("first");
          yield* Deferred.await(firstStarted);

          const drained = yield* Deferred.make<void>();
          yield* Effect.forkChild(
            worker.drain.pipe(
              Effect.tap(() => Deferred.succeed(drained, undefined).pipe(Effect.orDie)),
            ),
          );

          yield* worker.enqueue("second");
          yield* Deferred.succeed(releaseFirst, undefined);
          yield* Deferred.await(secondStarted);

          expect(yield* Deferred.isDone(drained)).toBe(false);

          yield* Deferred.succeed(releaseSecond, undefined);
          yield* Deferred.await(drained);

          expect(processed).toEqual(["first", "second"]);
        }),
      ),
    );
  });
});

describe("KeyedCoalescingWorker", () => {
  // Ported from T3 Code (MIT), packages/shared/src/KeyedCoalescingWorker.test.ts @ ab3a3cd1.

  describe("makeKeyedCoalescingWorker", () => {
    it.live("lets a queued key drain before a continuously updated key finishes", () =>
      Effect.scoped(
        Effect.gen(function* () {
          const processed: string[] = [];
          const busyStarted = yield* Deferred.make<void>();
          const releaseBusy = yield* Deferred.make<void>();

          const worker = yield* makeKeyedCoalescingWorker<string, number, never, never>({
            merge: (_current, next) => next,
            process: (key, value): Effect.Effect<void> =>
              Effect.gen(function* () {
                processed.push(`${key}:${value}`);
                if (key !== "busy") return;

                if (value === 1) {
                  yield* Deferred.succeed(busyStarted, undefined);
                  yield* Deferred.await(releaseBusy);
                }
                if (value < 4) yield* worker.enqueue(key, value + 1);
              }),
          });

          yield* worker.enqueue("busy", 1);
          yield* Deferred.await(busyStarted);
          yield* worker.enqueue("quiet", 1);
          yield* Deferred.succeed(releaseBusy, undefined);
          yield* worker.drainKey("quiet");
          yield* worker.drainKey("busy");

          expect(processed).toEqual(["busy:1", "quiet:1", "busy:2", "busy:3", "busy:4"]);
        }),
      ),
    );

    it.live("merges updates while waiting behind another key and drains the merged batch", () =>
      Effect.scoped(
        Effect.gen(function* () {
          const processed: string[] = [];
          const busyStarted = yield* Deferred.make<void>();
          const releaseBusy = yield* Deferred.make<void>();
          const quietStarted = yield* Deferred.make<void>();
          const releaseQuiet = yield* Deferred.make<void>();
          const mergedStarted = yield* Deferred.make<void>();
          const releaseMerged = yield* Deferred.make<void>();

          const worker = yield* makeKeyedCoalescingWorker<string, string, never, never>({
            merge: (current, next) => `${current}+${next}`,
            process: (key, value) =>
              Effect.gen(function* () {
                processed.push(`${key}:${value}`);
                if (value === "first") {
                  yield* Deferred.succeed(busyStarted, undefined);
                  yield* Deferred.await(releaseBusy);
                } else if (key === "quiet") {
                  yield* Deferred.succeed(quietStarted, undefined);
                  yield* Deferred.await(releaseQuiet);
                } else if (value === "a+b+c") {
                  yield* Deferred.succeed(mergedStarted, undefined);
                  yield* Deferred.await(releaseMerged);
                }
              }),
          });

          yield* worker.enqueue("busy", "first");
          yield* Deferred.await(busyStarted);
          yield* worker.enqueue("quiet", "quiet");
          yield* worker.enqueue("busy", "a");
          yield* Deferred.succeed(releaseBusy, undefined);
          yield* Deferred.await(quietStarted);
          expect(processed).toEqual(["busy:first", "quiet:quiet"]);
          yield* worker.enqueue("busy", "b");
          yield* worker.enqueue("busy", "c");

          const drained = yield* Deferred.make<void>();
          yield* Effect.forkChild(
            worker.drainKey("busy").pipe(Effect.andThen(Deferred.succeed(drained, undefined))),
            { startImmediately: true },
          );
          expect(yield* Deferred.isDone(drained)).toBe(false);

          yield* Deferred.succeed(releaseQuiet, undefined);
          yield* Deferred.await(mergedStarted);
          expect(yield* Deferred.isDone(drained)).toBe(false);
          yield* Deferred.succeed(releaseMerged, undefined);
          yield* Deferred.await(drained);
          yield* worker.drainKey("quiet");

          expect(processed).toEqual(["busy:first", "quiet:quiet", "busy:a+b+c"]);
        }),
      ),
    );

    it.live("waits for latest work enqueued during active processing before draining the key", () =>
      Effect.scoped(
        Effect.gen(function* () {
          const processed: string[] = [];
          const firstStarted = yield* Deferred.make<void>();
          const releaseFirst = yield* Deferred.make<void>();
          const secondStarted = yield* Deferred.make<void>();
          const releaseSecond = yield* Deferred.make<void>();

          const worker = yield* makeKeyedCoalescingWorker<string, string, never, never>({
            merge: (_current, next) => next,
            process: (key, value) =>
              Effect.gen(function* () {
                processed.push(`${key}:${value}`);

                if (value === "first") {
                  yield* Deferred.succeed(firstStarted, undefined).pipe(Effect.orDie);
                  yield* Deferred.await(releaseFirst);
                }

                if (value === "second") {
                  yield* Deferred.succeed(secondStarted, undefined).pipe(Effect.orDie);
                  yield* Deferred.await(releaseSecond);
                }
              }),
          });

          yield* worker.enqueue("terminal-1", "first");
          yield* Deferred.await(firstStarted);

          const drained = yield* Deferred.make<void>();
          yield* Effect.forkChild(
            worker
              .drainKey("terminal-1")
              .pipe(Effect.tap(() => Deferred.succeed(drained, undefined).pipe(Effect.orDie))),
          );

          yield* worker.enqueue("terminal-1", "second");
          yield* Deferred.succeed(releaseFirst, undefined);
          yield* Deferred.await(secondStarted);

          expect(yield* Deferred.isDone(drained)).toBe(false);

          yield* Deferred.succeed(releaseSecond, undefined);
          yield* Deferred.await(drained);

          expect(processed).toEqual(["terminal-1:first", "terminal-1:second"]);
        }),
      ),
    );

    it.live("requeues pending work for a key after a processor failure and keeps draining", () =>
      Effect.scoped(
        Effect.gen(function* () {
          const processed: string[] = [];
          const firstStarted = yield* Deferred.make<void>();
          const releaseFailure = yield* Deferred.make<void>();
          const secondProcessed = yield* Deferred.make<void>();

          const worker = yield* makeKeyedCoalescingWorker<string, string, string, never>({
            merge: (_current, next) => next,
            process: (key, value) =>
              Effect.gen(function* () {
                processed.push(`${key}:${value}`);

                if (value === "first") {
                  yield* Deferred.succeed(firstStarted, undefined).pipe(Effect.orDie);
                  yield* Deferred.await(releaseFailure);
                  return yield* Effect.fail("boom");
                }

                if (value === "second") {
                  yield* Deferred.succeed(secondProcessed, undefined).pipe(Effect.orDie);
                }
              }),
          });

          yield* worker.enqueue("terminal-1", "first");
          yield* Deferred.await(firstStarted);
          yield* worker.enqueue("terminal-2", "quiet");
          yield* worker.enqueue("terminal-1", "second");
          yield* Deferred.succeed(releaseFailure, undefined);
          yield* Deferred.await(secondProcessed);
          yield* worker.drainKey("terminal-1");

          expect(processed).toEqual(["terminal-1:first", "terminal-2:quiet", "terminal-1:second"]);
        }),
      ),
    );
  });
});

describe("KeyedLock", () => {
  // Ported from T3 Code (MIT), packages/shared/src/KeyedLock.test.ts @ ab3a3cd1.

  describe("KeyedLock", () => {
    it.effect("runs one holder of a key at a time, waiters in the order they queued", () =>
      Effect.gen(function* () {
        const lock = yield* KeyedLock.make<string>();
        const events = yield* Ref.make<ReadonlyArray<string>>([]);
        const record = (event: string) => Ref.update(events, (current) => [...current, event]);
        const firstEntered = yield* Deferred.make<void>();
        const releaseFirst = yield* Deferred.make<void>();

        const first = yield* lock
          .withLock(
            "key",
            record("first:start").pipe(
              Effect.andThen(Deferred.succeed(firstEntered, undefined)),
              Effect.andThen(Deferred.await(releaseFirst)),
              Effect.andThen(record("first:end")),
            ),
          )
          .pipe(Effect.forkChild);
        yield* Deferred.await(firstEntered);
        const second = yield* lock.withLock("key", record("second")).pipe(Effect.forkChild);
        const third = yield* lock.withLock("key", record("third")).pipe(Effect.forkChild);
        yield* Effect.yieldNow;
        assert.deepStrictEqual(yield* Ref.get(events), ["first:start"]);

        yield* Deferred.succeed(releaseFirst, undefined);
        yield* Fiber.joinAll([first, second, third]);
        assert.deepStrictEqual(yield* Ref.get(events), [
          "first:start",
          "first:end",
          "second",
          "third",
        ]);
      }),
    );

    it.effect("runs holders of different keys concurrently", () =>
      Effect.gen(function* () {
        const lock = yield* KeyedLock.make<string>();
        const entered = yield* Queue.unbounded<string>();
        const release = yield* Deferred.make<void>();
        const hold = (key: string) =>
          lock.withLock(
            key,
            Queue.offer(entered, key).pipe(Effect.andThen(Deferred.await(release))),
          );

        const holders = yield* Effect.forEach(["a", "b"], hold, { concurrency: "unbounded" }).pipe(
          Effect.forkChild,
        );
        // Both enter while the other still holds its key.
        const both = new Set([yield* Queue.take(entered), yield* Queue.take(entered)]);
        assert.deepStrictEqual(both, new Set(["a", "b"]));
        yield* Deferred.succeed(release, undefined);
        yield* Fiber.join(holders);
      }),
    );

    it.effect("keeps no lock for a key once its holders and waiters are gone", () =>
      Effect.gen(function* () {
        const lock = yield* KeyedLock.make<string>();
        const entered = yield* Deferred.make<void>();
        const release = yield* Deferred.make<void>();

        const holder = yield* lock
          .withLock(
            "key",
            Deferred.succeed(entered, undefined).pipe(Effect.andThen(Deferred.await(release))),
          )
          .pipe(Effect.forkChild);
        yield* Deferred.await(entered);
        // A waiter that gives up and one that runs.
        const abandoned = yield* lock.withLock("key", Effect.void).pipe(Effect.forkChild);
        const waiting = yield* lock.withLock("key", Effect.void).pipe(Effect.forkChild);
        yield* Effect.yieldNow;
        assert.deepStrictEqual(yield* lock.activeKeys, ["key"]);

        yield* Fiber.interrupt(abandoned);
        // The holder and the other waiter still need the lock.
        assert.deepStrictEqual(yield* lock.activeKeys, ["key"]);
        yield* Deferred.succeed(release, undefined);
        yield* Fiber.joinAll([holder, waiting]);
        // A holder that fails releases its key too.
        assert.strictEqual(
          yield* lock.withLock("other", Effect.fail("boom")).pipe(Effect.flip),
          "boom",
        );

        assert.deepStrictEqual(yield* lock.activeKeys, []);
      }),
    );

    it.effect("keeps working after the scope that made it closes", () =>
      Effect.gen(function* () {
        // Services built per request hand their lock to work that outlives the build.
        const lock = yield* Effect.scoped(KeyedLock.make<string>());
        assert.strictEqual(yield* lock.withLock("key", Effect.succeed("ran")), "ran");
      }),
    );

    it.effect("runs the effect in the caller's scope", () =>
      Effect.gen(function* () {
        const lock = yield* KeyedLock.make<string>();
        const finalized = yield* Ref.make(false);
        const callerScope = yield* Scope.make();

        yield* lock
          .withLock(
            "key",
            Effect.addFinalizer(() => Ref.set(finalized, true)),
          )
          .pipe(Scope.provide(callerScope));
        // The finalizer belongs to the caller, so releasing the lock leaves it.
        assert.isFalse(yield* Ref.get(finalized));
        yield* Scope.close(callerScope, Exit.void);
        assert.isTrue(yield* Ref.get(finalized));
      }),
    );
  });
});

describe("Net", () => {
  // Ported from T3 Code (MIT), packages/shared/src/Net.test.ts @ ab3a3cd1.

  const closeServer = (server: NodeNet.Server) =>
    Effect.sync(() => {
      try {
        server.close();
      } catch {
        // Ignore cleanup failures in tests.
      }
    });

  const getPort = (server: NodeNet.Server): number => {
    const address = server.address();
    return typeof address === "object" && address !== null ? address.port : 0;
  };

  const openServer = (host?: string): Effect.Effect<NodeNet.Server, NetService.NetError> =>
    Effect.callback<NodeNet.Server, NetService.NetError>((resume) => {
      const server = NodeNet.createServer();
      let settled = false;

      const settle = (effect: Effect.Effect<NodeNet.Server, NetService.NetError>) => {
        if (settled) return;
        settled = true;
        resume(effect);
      };

      server.once("error", (cause) => {
        settle(
          Effect.fail(new NetService.NetError({ message: "Failed to open test server", cause })),
        );
      });

      if (host) {
        server.listen(0, host, () => settle(Effect.succeed(server)));
      } else {
        server.listen(0, () => settle(Effect.succeed(server)));
      }

      return closeServer(server);
    });

  it.layer(NetService.layer)("NetService", (it) => {
    describe("Net helpers", () => {
      it.effect("reserveLoopbackPort returns a positive loopback port", () =>
        Effect.gen(function* () {
          const net = yield* NetService.NetService;
          const port = yield* net.reserveLoopbackPort();

          assert.ok(port > 0);
        }),
      );

      it.effect.each(["EAFNOSUPPORT", "EADDRNOTAVAIL"])(
        "keeps ports available when IPv6 binds fail with %s",
        (code) =>
          Effect.gen(function* () {
            const net = yield* NetService.NetService;
            const port = yield* net.reserveLoopbackPort();
            const listen = NodeNet.Server.prototype.listen;
            const spy = vi.spyOn(NodeNet.Server.prototype, "listen").mockImplementation(function (
              this: NodeNet.Server,
              ...args
            ) {
              const [options] = args;
              if (options?.host === "::1" || options?.host === "::") {
                process.nextTick(() =>
                  this.emit("error", Object.assign(new Error(code), { code })),
                );
                return this;
              }
              return listen.apply(this, args);
            });
            try {
              assert.equal(yield* net.isPortAvailableOnLoopback(port), true);
              assert.equal(yield* net.canListenOnHost(port, "::"), true);
            } finally {
              spy.mockRestore();
            }
          }),
      );

      it.effect("isPortAvailableOnLoopback reports false for an occupied port", () =>
        Effect.acquireUseRelease(
          openServer("127.0.0.1"),
          (server) =>
            Effect.gen(function* () {
              const net = yield* NetService.NetService;
              const port = getPort(server);

              const available = yield* net.isPortAvailableOnLoopback(port);
              assert.equal(available, false);
            }),
          closeServer,
        ),
      );

      it.effect("findAvailablePort returns preferred when it is free", () =>
        Effect.gen(function* () {
          const net = yield* NetService.NetService;
          const preferred = yield* net.reserveLoopbackPort();

          const resolved = yield* net.findAvailablePort(preferred);
          assert.equal(resolved, preferred);
        }),
      );

      it.effect("findAvailablePort falls back when a wildcard listener occupies IPv4", () =>
        Effect.acquireUseRelease(
          openServer("0.0.0.0"),
          (server) =>
            Effect.gen(function* () {
              const net = yield* NetService.NetService;
              const preferred = getPort(server);

              const resolved = yield* net.findAvailablePort(preferred);
              assert.ok(resolved > 0);
              assert.notEqual(resolved, preferred);
            }),
          closeServer,
        ),
      );
    });
  });
});

describe("agentAwareness", () => {
  // Ported from T3 Code (MIT), packages/shared/src/agentAwareness.test.ts @ ab3a3cd1.

  const NOW = "2026-05-22T12:00:00.000Z";

  const project = {
    title: "t3code",
  } satisfies Pick<Project, "title">;

  describe("projectThreadAwarenessV2", () => {
    const updatedAt = DateTime.makeUnsafe(NOW);
    const v2Thread = (
      overrides: Partial<
        Pick<
          OrchestrationV2ThreadShell,
          | "activityRunStatus"
          | "latestRunStopRequested"
          | "status"
          | "pendingBackgroundTasks"
          | "pendingRuntimeRequest"
          | "lineage"
        >
      > = {},
    ) => ({
      id: "thread-2" as ThreadId,
      lineage: {
        rootThreadId: "thread-2" as ThreadId,
        parentThreadId: null,
        relationshipToParent: null,
      },
      title: "Integrate orchestration",
      modelSelection: { instanceId: ProviderInstanceId.make("codex"), model: "gpt-5.4" },
      status: "running" as const,
      pendingRuntimeRequest: null,
      updatedAt,
      ...overrides,
    });

    it("projects V2 run state", () => {
      expect(
        projectThreadAwarenessV2({
          environmentId: "env-1" as EnvironmentId,
          project,
          thread: v2Thread(),
        }),
      ).toMatchObject({ phase: "running", headline: "Agent is working" });
    });

    it("does not announce completion after a manual stop", () => {
      const input = {
        environmentId: "env-1" as EnvironmentId,
        project,
        thread: v2Thread({ status: "completed" }),
      };
      expect(projectThreadAwarenessV2(input)?.phase).toBe("completed");
      expect(
        projectThreadAwarenessV2({
          ...input,
          thread: { ...input.thread, latestRunStopRequested: true },
        }),
      ).toBeNull();
    });

    it.each(["running", "completed", "failed"] as const)(
      "does not publish %s subagent activity",
      (status) => {
        expect(
          projectThreadAwarenessV2({
            environmentId: "env-1" as EnvironmentId,
            project,
            thread: v2Thread({
              status,
              lineage: {
                rootThreadId: "parent" as ThreadId,
                parentThreadId: "parent" as ThreadId,
                relationshipToParent: "subagent",
              },
            }),
          }),
        ).toBeNull();
      },
    );

    it("keeps an older activity run visible over a newer cancelled run", () => {
      expect(
        projectThreadAwarenessV2({
          environmentId: "env-1" as EnvironmentId,
          project,
          thread: v2Thread({ status: "cancelled", activityRunStatus: "running" }),
        }),
      ).toMatchObject({ phase: "running", headline: "Agent is working" });
    });

    it.each([
      ["only a dev server", "completed", [{ taskId: "dev", kind: "command" }]],
      ["a dev server's watchdog monitor", "completed", [{ taskId: "watch", kind: "monitor" }]],
      [
        "a command the agent waits on",
        "running",
        [{ taskId: "tests", kind: "command", awaited: true }],
      ],
      [
        "a dev server and a subagent",
        "running",
        [
          { taskId: "dev", kind: "command" },
          { taskId: "review", kind: "subagent" },
        ],
      ],
    ] as const)("reports a completed run waiting on %s as %s", (_case, phase, tasks) => {
      expect(
        projectThreadAwarenessV2({
          environmentId: "env-1" as EnvironmentId,
          project,
          thread: v2Thread({ status: "completed", pendingBackgroundTasks: tasks }),
        }),
      ).toMatchObject({ phase });
    });

    it("prioritizes V2 user-input requests", () => {
      expect(
        projectThreadAwarenessV2({
          environmentId: "env-1" as EnvironmentId,
          project,
          thread: v2Thread({
            pendingRuntimeRequest: {
              id: RuntimeRequestId.make("request-1"),
              kind: "user_input",
              createdAt: updatedAt,
            },
          }),
        }),
      ).toMatchObject({ phase: "waiting_for_input", headline: "Waiting for input" });
    });

    it("reports an async question as input only after the working run completes", () => {
      const input = {
        environmentId: "env-1" as EnvironmentId,
        project,
        thread: v2Thread({
          pendingRuntimeRequest: {
            id: RuntimeRequestId.make("request-async"),
            kind: "user_input",
            createdAt: updatedAt,
            blocking: false,
          },
        }),
      };
      expect(projectThreadAwarenessV2(input)).toMatchObject({
        phase: "running",
        headline: "Agent is working",
      });
      expect(
        projectThreadAwarenessV2({ ...input, thread: { ...input.thread, status: "completed" } }),
      ).toMatchObject({ phase: "waiting_for_input", headline: "Waiting for input" });
    });

    it("does not present authentication refreshes as user approvals", () => {
      expect(
        projectThreadAwarenessV2({
          environmentId: "env-1" as EnvironmentId,
          project,
          thread: v2Thread({
            pendingRuntimeRequest: {
              id: RuntimeRequestId.make("request-auth-refresh"),
              kind: "auth_refresh",
              createdAt: updatedAt,
            },
          }),
        }),
      ).toMatchObject({ phase: "running", headline: "Agent is working" });
    });
  });
});
