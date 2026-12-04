// Ported from T3 Code (MIT), apps/server/src/persistence/Migrations/012_ProjectionThreadsInteractionMode.ts @ ab3a3cd1.
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  yield* sql`
    ALTER TABLE projection_threads
    ADD COLUMN interaction_mode TEXT NOT NULL DEFAULT 'default'
  `;
});
