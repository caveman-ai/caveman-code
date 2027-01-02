// Consolidated test suite: serverRuntimeStartup.test, serverRuntimeStartup.autoPull.test, serverActivation.test, serverLifecycleEvents.test
import { assert, expect, it } from "@effect/vitest";
import { describe } from "vitest";
import * as EnvironmentAuth from "./auth/EnvironmentAuth.ts";
import * as ServerConfig from "./config.ts";
import * as ServerEnvironment from "./environment/ServerEnvironment.ts";
import * as Keybindings from "./keybindings.ts";
import * as EffectWorker from "./orchestration-v2/EffectWorker.ts";
import * as Orchestrator from "./orchestration-v2/Orchestrator.ts";
import { projectIdFor } from "./orchestration-v2/ProjectCommands.ts";
import * as ProjectStore from "./orchestration-v2/ProjectStore.ts";
import * as ProviderRuntimeRecovery from "./orchestration-v2/ProviderRuntimeRecoveryService.ts";
import * as ProviderSessionManager from "./orchestration-v2/ProviderSessionManager.ts";
import * as ThreadLaunch from "./orchestration-v2/ThreadLaunchService.ts";
import * as ThreadManagement from "./orchestration-v2/ThreadManagementService.ts";
import * as LegacyV1ThreadImporter from "./orchestration-v2/legacy/LegacyV1ThreadImporter.ts";
import * as ExternalLauncher from "./process/externalLauncher.ts";
import * as ProjectService from "./project/ProjectService.ts";
import * as ServerActivation_2 from "./serverActivation.ts";
import { ServerActivation } from "./serverActivation.ts";
import * as ServerLifecycleEvents from "./serverLifecycleEvents.ts";
import * as ServerRuntimeStartup from "./serverRuntimeStartup.ts";
import * as ServerSettings from "./serverSettings.ts";
import * as GitVcsDriver from "./vcs/GitVcsDriver.ts";
import {
  DEFAULT_MODEL,
  DEFAULT_SERVER_SETTINGS,
  EnvironmentId,
  ProjectId,
  ProviderInstanceId,
} from "@caveman-app/protocol";
import { DEFAULT_SIGNAL_EXPORT } from "@caveman-app/shared/observability";
import * as OtelEnvironment from "@caveman-app/shared/otelEnvironment";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import { assertTrue } from "@effect/vitest/utils";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Ref from "effect/Ref";
import { HttpServer } from "effect/http";
import * as NetAddress from "effect/net/NetAddress";

describe("serverRuntimeStartup", () => {
  it("uses the canonical Codex model for auto-bootstrap", () => {
    assert.deepEqual(ServerRuntimeStartup.getAutoBootstrapThreadModelSelection(), {
      instanceId: ProviderInstanceId.make("codex"),
      model: DEFAULT_MODEL,
    });
  });

  it.effect("starts without scanning or rebuilding projection history", () =>
    Effect.gen(function* () {
      const calls = yield* Ref.make<ReadonlyArray<string>>([]);
      const record = (label: string) => Ref.update(calls, (current) => [...current, label]);

      const result = yield* ServerRuntimeStartup.runOrderedV2StartupPhases({
        importLegacyShells: record("import"),
        recover: record("recover").pipe(Effect.as({ closedRequests: 2 })),
        recoverDelegatedTasks: record("delegated"),
        startEffectWorker: record("worker"),
        autoBootstrap: record("bootstrap").pipe(Effect.as({ projectId: "project-1" })),
      });

      // Delegated recovery reads the runs recovery terminalizes, and settles them
      // before the worker runs restart continuations that would otherwise race it.
      assert.deepEqual(yield* Ref.get(calls), [
        "import",
        "recover",
        "delegated",
        "worker",
        "bootstrap",
      ]);
      assert.deepEqual(result, {
        recovery: { closedRequests: 2 },
        bootstrap: { projectId: "project-1" },
      });
    }),
  );

  it.effect("interrupts the effect worker when awareness relay startup fails", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const workerInterrupted = yield* Ref.make(false);
        const workerFiberRef = yield* Ref.make<Fiber.Fiber<void, never> | null>(null);

        const exit = yield* ServerRuntimeStartup.startEffectWorkerWithRelay({
          runWorker: Effect.never.pipe(Effect.ensuring(Ref.set(workerInterrupted, true))),
          startRelay: Effect.yieldNow.pipe(
            Effect.andThen(Effect.die("awareness relay startup failed")),
          ),
          workerFiberRef,
        }).pipe(Effect.exit);

        assert.isTrue(Exit.isFailure(exit));
        assert.isTrue(yield* Ref.get(workerInterrupted));
        assert.isNull(yield* Ref.get(workerFiberRef));
      }),
    ),
  );

  it.effect("queues commands until startup signals readiness", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const gate = yield* ServerRuntimeStartup.makeCommandGate;
        const count = yield* Ref.make(0);
        const queued = yield* gate
          .enqueueCommand(Ref.updateAndGet(count, (value) => value + 1))
          .pipe(Effect.forkScoped);

        yield* Effect.yieldNow;
        assert.equal(yield* Ref.get(count), 0);
        yield* gate.signalCommandReady;
        assert.equal(yield* Fiber.join(queued), 1);
      }),
    ),
  );

  it.effect("enqueueCommand fails queued work when readiness fails", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const commandGate = yield* ServerRuntimeStartup.makeCommandGate;
        const failure = yield* Deferred.make<void, never>();

        const queuedCommandFiber = yield* commandGate
          .enqueueCommand(Deferred.await(failure).pipe(Effect.as("should-not-run")))
          .pipe(Effect.forkScoped);

        yield* commandGate.failCommandReady(
          new ServerRuntimeStartup.ServerRuntimeStartupError({
            mode: "web",
            host: "127.0.0.1",
            port: 3773,
            cause: new Error("test startup failure"),
          }),
        );

        const error = yield* Effect.flip(Fiber.join(queuedCommandFiber));
        assert.equal(error.message, "Server runtime startup failed before command readiness.");
      }),
    ),
  );

  it.effect("resolveWelcomeBase derives cwd and project name from server config", () =>
    Effect.gen(function* () {
      const welcome = yield* ServerRuntimeStartup.resolveWelcomeBase.pipe(
        Effect.provideService(ServerConfig.ServerConfig, {
          cwd: "/tmp/startup-project",
        } as never),
      );

      assert.deepStrictEqual(welcome, {
        cwd: "/tmp/startup-project",
        projectName: "startup-project",
      });
    }),
  );

  it.effect("automatic pull only updates enabled, behind, clean default-branch checkouts", () =>
    Effect.gen(function* () {
      const pulled: string[] = [];
      const git = {
        statusDetails: (cwd: string) =>
          Effect.succeed({
            isRepo: true,
            isDefaultBranch: cwd !== "/feature",
            hasUpstream: true,
            hasWorkingTreeChanges: cwd === "/dirty",
            aheadCount: cwd === "/ahead" ? 1 : 0,
            behindCount: cwd === "/current" ? 0 : 1,
          } as never),
        pullCurrentBranch: (cwd: string) =>
          Effect.sync(() => {
            pulled.push(cwd);
            return {
              status: "pulled" as const,
              refName: "main",
              upstreamRef: "origin/main",
            };
          }),
      } as unknown as GitVcsDriver.GitVcsDriver["Service"];
      const project = (workspaceRoot: string) =>
        ({ id: ProjectId.make(workspaceRoot), workspaceRoot }) as never;
      const overrides = (entries: Record<string, boolean>) => ({
        ...DEFAULT_SERVER_SETTINGS,
        projectSettingsOverrides: Object.fromEntries(
          Object.entries(entries).map(([root, defaultAutoPull]) => [
            ProjectId.make(root),
            { defaultAutoPull },
          ]),
        ),
      });

      yield* ServerRuntimeStartup.autoPullProjects(
        [
          project("/clean"),
          project("/current"),
          project("/dirty"),
          project("/ahead"),
          project("/feature"),
          project("/disabled"),
        ],
        overrides({
          "/clean": true,
          "/current": true,
          "/dirty": true,
          "/ahead": true,
          "/feature": true,
          "/disabled": false,
        }),
      ).pipe(Effect.provideService(GitVcsDriver.GitVcsDriver, git));

      assert.deepStrictEqual(pulled, ["/clean"]);

      pulled.length = 0;
      yield* ServerRuntimeStartup.autoPullProjects(
        [project("/inherited"), project("/opted-out"), project("/dirty")],
        { ...overrides({ "/opted-out": false }), defaultAutoPull: true },
      ).pipe(Effect.provideService(GitVcsDriver.GitVcsDriver, git));
      assert.deepStrictEqual(pulled, ["/inherited"]);

      // Ours: a Caveman Code project is never pulled, even with pulling on everywhere.
      pulled.length = 0;
      yield* ServerRuntimeStartup.autoPullProjects(
        [{ id: projectIdFor("/caveman"), workspaceRoot: "/caveman" } as never],
        { ...DEFAULT_SERVER_SETTINGS, defaultAutoPull: true },
      ).pipe(Effect.provideService(GitVcsDriver.GitVcsDriver, git));
      assert.deepStrictEqual(pulled, []);
    }),
  );
});

describe("serverRuntimeStartup.autoPull", () => {
  it.effect("parks automatic pull until activation without delaying command readiness", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const activation = yield* Deferred.make<void>();
        const prepared = yield* Deferred.make<void>();
        const commitTrial = yield* Deferred.make<void>();
        const statusCalled = yield* Deferred.make<string>();
        const statusInterrupted = yield* Deferred.make<void>();
        const cwd = "/auto-pull-project";
        const updatedAt = "2026-01-01T00:00:00.000Z";
        const snapshot = {
          projects: [
            {
              id: ProjectId.make("auto-pull-project"),
              title: "Auto pull project",
              workspaceRoot: cwd,
              repositoryIdentity: null,
              defaultModelSelection: null,
              scripts: [],
              createdAt: updatedAt,
              updatedAt,
              deletedAt: null,
            },
          ],
          updatedAt,
        };
        const recovery = {
          terminalizedRuns: 0,
          stoppedSessions: 0,
          closedRequests: 0,
          retiredEffects: 0,
          requeuedEffects: 0,
        };
        const importSummary = { importedThreadCount: 0, importedMessageCount: 0 };
        const dependencies: Layer.Layer<
          Layer.Services<ReturnType<typeof ServerRuntimeStartup.layerWithOptions>>
        > = Layer.mergeAll(
          Layer.mock(ServerConfig.ServerConfig)({
            ...(yield* ServerConfig.deriveServerPaths(cwd, undefined).pipe(
              Effect.provide(Path.layer),
            )),
            baseDir: cwd,
            logLevel: "Error",
            traceMinLevel: "Info",
            traceTimingEnabled: false,
            traceBatchWindowMs: 200,
            traceMaxBytes: 1024,
            traceMaxFiles: 1,
            otlpTracesUrl: undefined,
            otlpMetricsUrl: undefined,
            otlpLogsUrl: undefined,
            otlpTracesExport: DEFAULT_SIGNAL_EXPORT,
            otlpMetricsExport: DEFAULT_SIGNAL_EXPORT,
            otlpLogsExport: DEFAULT_SIGNAL_EXPORT,
            otelEnvironment: OtelEnvironment.none,
            staticDir: undefined,
            devAllowedOrigins: [],
            desktopBootstrapToken: undefined,
            logWebSocketEvents: false,
            mode: "desktop",
            cwd,
            host: "localhost",
            port: 3773,
            devUrl: undefined,
            noBrowser: true,
            startupPresentation: "browser",
            autoBootstrapProjectFromCwd: false,
          }),
          Layer.mock(Keybindings.Keybindings)({ start: Effect.void }),
          Layer.mock(LegacyV1ThreadImporter.LegacyV1ThreadImporter)({
            pendingThreadCount: Effect.succeed(0),
            reconcileShells: Effect.succeed(importSummary),
            importPendingTranscripts: Effect.succeed(importSummary),
          }),
          Layer.mock(ProviderRuntimeRecovery.ProviderRuntimeRecoveryService)({
            recover: Effect.succeed(recovery),
            prepareForShutdown: Effect.void,
            reconcile: () => Effect.succeed(recovery),
          }),
          Layer.mock(Orchestrator.OrchestratorV2)({ recoverDelegatedTasks: Effect.void }),
          Layer.mock(ProviderSessionManager.ProviderSessionManagerV2)({ shutdown: Effect.void }),
          Layer.mock(EffectWorker.OrchestrationEffectWorkerV2)({ runOnce: Effect.never }),
          Layer.mock(ServerLifecycleEvents.ServerLifecycleEvents)({
            publish: (event) => Effect.succeed({ ...event, sequence: 1 }),
          }),
          Layer.mock(ServerSettings.ServerSettingsService)({
            start: Effect.void,
            getSettings: Effect.succeed({ ...DEFAULT_SERVER_SETTINGS, defaultAutoPull: true }),
          }),
          Layer.mock(ServerEnvironment.ServerEnvironment)({
            getDescriptor: Effect.succeed({
              environmentId: EnvironmentId.make("auto-pull-environment"),
              label: "Test environment",
              platform: { os: "darwin", arch: "arm64" },
              serverVersion: "0.0.0-test",
              capabilities: { repositoryIdentity: true },
            }),
          }),
          Layer.mock(ProjectStore.ProjectStoreV2)({
            listShells: () => Effect.succeed(snapshot.projects),
          }),
          Layer.mock(ProjectService.ProjectService)({ snapshot: Effect.succeed(snapshot) }),
          Layer.mock(ThreadManagement.ThreadManagementService)({
            getShellSnapshot: () =>
              Effect.succeed({
                schemaVersion: 1,
                snapshotSequence: 0,
                threads: [],
                archivedThreads: [],
              }),
          }),
          Layer.mock(ThreadLaunch.ThreadLaunchService)({}),
          Layer.mock(GitVcsDriver.GitVcsDriver)({
            statusDetails: (root) =>
              Deferred.succeed(statusCalled, root).pipe(
                Effect.andThen(Effect.never),
                Effect.onInterrupt(() => Deferred.succeed(statusInterrupted, undefined)),
              ),
          }),
          NodeCrypto.layer,
          Layer.mock(EnvironmentAuth.EnvironmentAuth)({}),
          Layer.mock(ExternalLauncher.ExternalLauncher)({}),
          Layer.mock(HttpServer.HttpServer)({
            address: NetAddress.inetAddressFromIpStringUnsafe("127.0.0.1", 3773),
          }),
          Path.layer,
        );

        yield* Effect.gen(function* () {
          const startup = yield* ServerRuntimeStartup.ServerRuntimeStartup;
          yield* startup.markHttpListening;

          // A reverted, awaited pull reaches statusDetails instead of the
          // pre-activation gate (T3's update trial; here the auxiliary-parked hook).
          // Race the two receipts so that regression fails without a timeout.
          yield* Effect.raceFirst(Deferred.await(prepared), Deferred.await(statusCalled));
          expect(yield* Deferred.isDone(activation)).toBe(false);
          expect(yield* Deferred.isDone(statusCalled)).toBe(false);
          expect(yield* Deferred.isDone(prepared)).toBe(true);

          yield* Deferred.succeed(commitTrial, undefined);
          yield* Deferred.await(activation);
          expect(yield* Deferred.await(statusCalled)).toBe(cwd);
          // statusDetails can never finish; readiness must not depend on it.
          yield* startup.awaitCommandReady;
        }).pipe(
          Effect.provide(
            ServerRuntimeStartup.layerWithOptions({
              activate: Deferred.succeed(activation, undefined).pipe(Effect.asVoid),
              awaitAuxiliaryParked: Deferred.succeed(prepared, undefined).pipe(
                Effect.andThen(Deferred.await(commitTrial)),
              ),
            }).pipe(Layer.provide(dependencies)),
          ),
          Effect.provideService(ServerActivation, Deferred.await(activation)),
        );
        expect(yield* Deferred.isDone(statusInterrupted)).toBe(true);
      }),
    ),
  );
});

describe("serverActivation", () => {
  it.effect("proves a root is parked before returning and releases it with one gate", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const activation = yield* Deferred.make<void>();
        const ran = yield* Deferred.make<void>();

        yield* ServerActivation_2.forkParked(Deferred.succeed(ran, undefined)).pipe(
          Effect.provideService(ServerActivation_2.ServerActivation, Deferred.await(activation)),
        );
        expect(yield* Deferred.isDone(ran)).toBe(false);

        yield* Deferred.succeed(activation, undefined);
        yield* Deferred.await(ran);
        expect(yield* Deferred.isDone(ran)).toBe(true);
      }),
    ),
  );
});

describe("serverLifecycleEvents", () => {
  it.effect(
    "publishes lifecycle events without subscribers and snapshots the latest welcome/ready",
    () =>
      Effect.gen(function* () {
        const lifecycleEvents = yield* ServerLifecycleEvents.ServerLifecycleEvents;
        const environment = {
          environmentId: EnvironmentId.make("environment-test"),
          label: "Test environment",
          platform: { os: "darwin" as const, arch: "arm64" as const },
          serverVersion: "0.0.0-test",
          capabilities: { repositoryIdentity: true },
        };

        const welcome = yield* lifecycleEvents
          .publish({
            version: 1,
            type: "welcome",
            payload: {
              environment,
              cwd: "/tmp/project",
              projectName: "project",
            },
          })
          .pipe(Effect.timeoutOption("50 millis"));
        assertTrue(Option.isSome(welcome));
        assert.equal(welcome.value.sequence, 1);

        const ready = yield* lifecycleEvents
          .publish({
            version: 1,
            type: "ready",
            payload: {
              at: "2026-01-01T00:00:00.000Z",
              environment,
            },
          })
          .pipe(Effect.timeoutOption("50 millis"));
        assertTrue(Option.isSome(ready));
        assert.equal(ready.value.sequence, 2);

        yield* lifecycleEvents.publish({
          version: 1,
          type: "legacyThreadMigration",
          payload: {
            status: "running",
            totalThreadCount: 12,
          },
        });
        yield* lifecycleEvents.publish({
          version: 1,
          type: "legacyThreadMigration",
          payload: {
            status: "complete",
            totalThreadCount: 12,
          },
        });

        const snapshot = yield* lifecycleEvents.snapshot;
        assert.equal(snapshot.sequence, 4);
        assert.deepEqual(snapshot.events.map((event) => event.type).toSorted(), [
          "legacyThreadMigration",
          "ready",
          "welcome",
        ]);
        const migration = snapshot.events.find((event) => event.type === "legacyThreadMigration");
        assert.equal(migration?.payload.status, "complete");
      }).pipe(Effect.provide(ServerLifecycleEvents.layer)),
  );
});
