// Ported from T3 Code (MIT), apps/server/src/orchestration-v2/testkit/fixtures/opencode2_revert/output.ts @ 13aa882c22.
import { assert } from "@effect/vitest";
import type { ProviderReplayTranscript } from "@caveman-app/protocol";

import type { OrchestratorV2ScenarioResult } from "../../OrchestratorScenario.ts";
import {
  assertBaseProjection,
  assertSemanticProjectionIntegrity,
  assertVisibleUserMessagesExclude,
  assertVisibleUserMessagesInclude,
  OPENCODE2_REVERT_FIRST_PROMPT,
  OPENCODE2_REVERT_SECOND_PROMPT,
  projectionFor,
} from "../shared.ts";

export function assertOpenCode2RevertOutput(
  result: OrchestratorV2ScenarioResult,
  transcript: ProviderReplayTranscript,
) {
  assertBaseProjection({
    result,
    transcript,
    runCount: 2,
    runStatuses: ["completed", "rolled_back"],
  });
  const projection = projectionFor(result, transcript.scenario);
  assertSemanticProjectionIntegrity(projection);
  assertVisibleUserMessagesInclude(projection, [OPENCODE2_REVERT_FIRST_PROMPT]);
  assertVisibleUserMessagesExclude(projection, [OPENCODE2_REVERT_SECOND_PROMPT]);
  const kept = projection.providerTurns.find((turn) => turn.ordinal === 1);
  assert.equal(
    projection.providerThreads[0]?.nativeConversationHeadRef?.nativeId,
    kept?.nativeTurnRef?.nativeId,
  );
}
