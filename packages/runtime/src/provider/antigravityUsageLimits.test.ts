import { expect, it } from "@effect/vitest";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as TestClock from "effect/testing/TestClock";

import { makeAntigravityUsageProbe } from "./antigravityUsageLimits.ts";

it.effect("reports unsupported limits without filesystem or HTTP services", () =>
  Effect.gen(function* () {
    // This environment has neither filesystem nor HTTP access: status refreshes
    // must leave Google's saved credentials and private endpoints to its harness.
    const start = DateTime.makeUnsafe("2026-12-04T12:00:00Z");
    yield* TestClock.setTime(DateTime.toEpochMillis(start));
    const usage = makeAntigravityUsageProbe();
    const first = yield* usage.probe;
    expect(first).toEqual({
      checkedAt: DateTime.formatIso(start),
      windows: [],
      unavailable: { reason: "unsupported" },
    });
    expect(first).not.toHaveProperty("credentialFingerprint");

    yield* usage.clear;
    yield* TestClock.adjust("1 second");
    const refreshed = yield* usage.probe;
    expect(refreshed.unavailable).toEqual({ reason: "unsupported" });
    expect(refreshed.checkedAt).not.toBe(first.checkedAt);
  }),
);
