// Ported from T3 Code (MIT), apps/server/src/orchestration-v2/testkit/fixtures/opencode2_revert/input.ts @ 13aa882c22.
import {
  OPENCODE2_REVERT_FIRST_PROMPT,
  OPENCODE2_REVERT_SECOND_PROMPT,
  type OrchestratorFixtureInput,
} from "../shared.ts";

export function openCode2RevertInput(): OrchestratorFixtureInput {
  return {
    steps: [
      { type: "message", text: OPENCODE2_REVERT_FIRST_PROMPT },
      { type: "message", text: OPENCODE2_REVERT_SECOND_PROMPT },
      { type: "rollback", checkpointScopeSuffix: "root", checkpointSuffix: "1" },
      { type: "await_run_status", targetRunIndex: 2, status: "rolled_back" },
    ],
  };
}
