// Ported from T3 Code (MIT), packages/provider-core/src/server/usage.test.ts @ ab3a3cd1.
import { describe, expect, it } from "@effect/vitest";

import { totalTokens } from "./usage.ts";

describe("totalTokens", () => {
  it("does not add reasoning on top of output", () => {
    expect(
      totalTokens({
        uncachedInputTokens: 10,
        cachedInputTokens: 20,
        cacheCreationTokens: 30,
        outputTokens: 40,
        reasoningTokens: 25,
      }),
    ).toBe(100);
  });
});
