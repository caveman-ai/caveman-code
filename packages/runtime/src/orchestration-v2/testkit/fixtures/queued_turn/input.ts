// Ported from T3 Code (MIT), apps/server/src/orchestration-v2/testkit/fixtures/queued_turn/input.ts @ ab3a3cd1.
import {
  MULTI_TURN_FIRST_PROMPT,
  MULTI_TURN_SECOND_PROMPT,
  type OrchestratorFixtureInput,
} from "../shared.ts";

export function queuedTurnInput(): OrchestratorFixtureInput {
  return {
    steps: [
      { type: "message", text: MULTI_TURN_FIRST_PROMPT },
      { type: "queue_message", text: MULTI_TURN_SECOND_PROMPT },
    ],
  };
}
