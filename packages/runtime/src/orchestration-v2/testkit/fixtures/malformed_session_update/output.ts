// Ported from T3 Code (MIT), apps/server/src/orchestration-v2/testkit/fixtures/malformed_session_update/output.ts @ 559c4b1f21.
import { assert } from "@effect/vitest";
import type { ProviderReplayTranscript } from "@caveman-app/protocol";

import type { OrchestratorV2ScenarioResult } from "../../OrchestratorScenario.ts";
import {
  assertAssistantTextIncludes,
  assertBaseProjection,
  assertSemanticProjectionIntegrity,
  assertTurnItemTypes,
  assertUserMessagesInclude,
  projectionFor,
} from "../shared.ts";
import { MALFORMED_SESSION_UPDATE_PROMPT } from "./input.ts";

export function assertMalformedSessionUpdateOutput(
  result: OrchestratorV2ScenarioResult,
  transcript: ProviderReplayTranscript,
) {
  assertBaseProjection({ result, transcript, runCount: 1, runStatuses: ["completed"] });
  const projection = projectionFor(result, transcript.scenario);
  assertSemanticProjectionIntegrity(projection);
  assertUserMessagesInclude(projection, [MALFORMED_SESSION_UPDATE_PROMPT]);
  assertTurnItemTypes(projection, ["user_message", "assistant_message"]);
  // The dropped update does not fail the turn.
  assert.notInclude(
    projection.turnItems.map((item) => item.type),
    "error",
  );
  assertAssistantTextIncludes(projection, "malformed update fixture ok");
}
