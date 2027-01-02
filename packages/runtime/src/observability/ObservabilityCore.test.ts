// Consolidated test suite: config.test, Observability.test, HeapAttribution.test
import { assert, it } from "@effect/vitest";
import { describe } from "vitest";
import * as ServerConfig from "../config.ts";
import * as ResourceAttribution from "../resourceTelemetry/ResourceAttribution.ts";
import * as HeapAttribution from "./HeapAttribution.ts";
import * as Observability from "./Observability.ts";
import * as OtelEnvironment from "@caveman-app/shared/otelEnvironment";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Tracer from "effect/Tracer";
import { FetchHttpClient } from "effect/http";
import * as TestClock from "effect/testing/TestClock";

describe("config", () => {
  describe("otlpResource", () => {
    const resource = (resourceAttributes: Record<string, string>) =>
      ServerConfig.otlpResource(
        { mode: "web", otelEnvironment: { ...OtelEnvironment.none, resourceAttributes } },
        "box-1",
      );

    it("names the host, unless OTEL_RESOURCE_ATTRIBUTES already does", () => {
      assert.equal(resource({}).attributes["host.name"], "box-1");
      assert.equal(resource({ "host.name": "from-env" }).attributes["host.name"], "from-env");
      assert.equal(resource({ "host.name": "" }).attributes["host.name"], "box-1");
    });
  });
});

describe("Observability", () => {
  const MB = 1024 * 1024;

  const layer = Observability.layer.pipe(
    Layer.provide(
      Layer.mergeAll(
        ServerConfig.layerTest(process.cwd(), { prefix: "caveman-observability-test-" }),
        ResourceAttribution.layer,
        // OTLP export is off in the test config; the layer still names its client.
        FetchHttpClient.layer,
      ),
    ),
    Layer.provide(NodeServices.layer),
  );

  it.layer(layer)("Observability", (it) => {
    it.effect("records how much a span grew the heap on the runtime's spans", () =>
      Effect.gen(function* () {
        let retained: Array<Array<number>> = [];
        const span = yield* Effect.gen(function* () {
          // About 64 MB of small arrays: on the V8 heap, unlike typed arrays' buffers.
          retained = Array.from({ length: 1024 }, (_, index) =>
            Array.from({ length: 8 * 1024 }, () => index),
          );
          return yield* Effect.currentSpan;
        }).pipe(Effect.withSpan("test.allocates"));
        const growth = span.attributes.get("memory.heap_growth_bytes");
        assert.isNumber(growth);
        // Well above the 8 MB attribution floor, with room for a collection during the span.
        assert.isAtLeast(growth as number, 16 * MB);
        assert.lengthOf(retained, 1024);
      }),
    );
  });
});

describe("HeapAttribution", () => {
  const MB = 1024 * 1024;

  it.effect("names the span that grew the heap in a spike, not an older open or ended one", () =>
    Effect.gen(function* () {
      const ended: Array<Tracer.NativeSpan> = [];
      const inner = Tracer.make({
        span(options) {
          const span = new Tracer.NativeSpan(options);
          const end = span.end.bind(span);
          span.end = (endTime, exit) => {
            end(endTime, exit);
            ended.push(span);
          };
          return span;
        },
      });
      let heap = 300 * MB;
      const attribution = yield* HeapAttribution.make(inner, () => heap);
      yield* attribution.run;
      // The sampler's baseline: heap before the spans allocate.
      yield* TestClock.adjust("1 second");
      const open = (name: string) =>
        attribution.tracer.span({
          name,
          parent: Option.none(),
          annotations: Context.empty(),
          links: [],
          startTime: 0n,
          kind: "internal",
          root: false,
          sampled: true,
        });

      const subscription = open("ws.rpc.orchestration.subscribeShell");
      const old = open("ProjectionStore.getSnapshot");
      // Slow drift never spikes, but leaves the long-lived span far above its start.
      for (let step = 0; step < 5; step++) {
        heap += 80 * MB;
        yield* TestClock.adjust("11 seconds");
        if (step === 1) old.end(1n, undefined as never);
      }
      const small = open("ProjectionStore.getThreadShell");
      const big = open("ProjectionStore.getThreadProjection");
      heap += 2 * MB;
      small.end(1n, undefined as never);
      heap += 198 * MB;
      yield* TestClock.adjust("2 seconds");

      const spike = ended.find((span) => span.name === "server.heap.spike");
      assert.isDefined(spike);
      assert.deepEqual(spike!.attributes.get("suspects"), [
        "ProjectionStore.getThreadProjection +200 MB",
      ]);
      big.end(2n, undefined as never);
      subscription.end(3n, undefined as never);
      assert.equal(big.attributes.get("memory.heap_growth_bytes"), 200 * MB);
      assert.isUndefined(small.attributes.get("memory.heap_growth_bytes"));
      assert.equal(old.attributes.get("memory.heap_growth_bytes"), 160 * MB);
    }),
  );
});
