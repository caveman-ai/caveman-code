// Ported from T3 Code (MIT), apps/server/src/orchestration-v2/testkit/fixtures/claude_result_is_error/input.ts @ ab3a3cd1.
import {
  CLAUDE_RESULT_IS_ERROR_FOLLOW_UP,
  CLAUDE_RESULT_IS_ERROR_PROMPT,
  type OrchestratorFixtureInput,
} from "../shared.ts";

/**
 * Recorded from thread 47763f5e run 1 (2026-07-01): the SDK reports API-level
 * failures (401 auth, 529 overloaded, …) as a result with subtype "success"
 * but is_error: true, alongside a synthetic-model assistant message carrying
 * the error text. The run must finalize as failed with the API error on the
 * failure item — not as a completed run — and the session must stay usable
 * for the next turn.
 */
export function claudeResultIsErrorInput(): OrchestratorFixtureInput {
  return {
    steps: [
      { type: "message", text: CLAUDE_RESULT_IS_ERROR_PROMPT },
      { type: "message", text: CLAUDE_RESULT_IS_ERROR_FOLLOW_UP },
    ],
  };
}
