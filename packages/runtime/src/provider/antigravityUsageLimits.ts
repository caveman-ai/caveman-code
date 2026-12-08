import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";

import { makeUnavailableUsageLimits } from "@caveman-app/engine-core/server/usageLimits";

// Google's terms permit the unmodified ACP harness, but not using its OAuth
// credentials outside that runtime. ACP does not expose subscription limits;
// do not read acp_token.json or call Google's private quota endpoints here.
// https://antigravity.google/terms (section 6)
export function makeAntigravityUsageProbe() {
  return {
    probe: DateTime.now.pipe(
      Effect.map((now) =>
        makeUnavailableUsageLimits({
          checkedAt: DateTime.formatIso(now),
          reason: "unsupported",
        }),
      ),
    ),
    clear: Effect.void,
  };
}
