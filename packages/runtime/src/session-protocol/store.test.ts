// Consolidated test suite: store.test, store.lastReply.test
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import { ProjectSecrets } from "../secrets/ProjectSecrets.ts";
import * as Store from "./store.ts";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as ManagedRuntime from "effect/ManagedRuntime";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

describe("store", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sp-store-"));
  // The database as the daemon opens it.
  const runtime = ManagedRuntime.make(
    Store.layer.pipe(
      Layer.provide(Layer.succeed(ProjectSecrets, {} as never)),
      Layer.provideMerge(SqlitePersistence.layerFromPath(path.join(dir, "state.sqlite"))),
      Layer.provide(NodeServices.layer),
    ) as Layer.Layer<Store.SessionStore>,
  );
  let store!: Store.SessionStore["Service"];
  const run = <A>(effect: Effect.Effect<A, never, Store.SessionStore>) =>
    runtime.runPromise(effect);

  beforeAll(async () => {
    store = await run(Effect.service(Store.SessionStore));
  });
  afterAll(async () => {
    await runtime.dispose();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  // A device derives the same id before this runtime has made the chat (apps/web state/sync/message-id.ts, whose
  // test pins the same value): the two may never come to differ.
  test("the workspace id of a chat Cloud placed here is the one a device already opened it under", () => {
    expect(Store.placedWorkspaceId("0195A1B2-C3D4-7E5F-8A9B-0C1D2E3F4A5B")).toBe(
      "dacebe5f-f933-4d69-abb0-bd3245cac8a4",
    );
    expect(Store.placedWorkspaceId("0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b")).toBe(
      "dacebe5f-f933-4d69-abb0-bd3245cac8a4",
    );
  });

  describe("receipts", () => {
    test("recording a receipt sweeps expired ones through an index, not a scan of every live receipt", async () => {
      // The sweep putReceipt runs before each insert.
      const plan = await run(
        store.sql<{
          detail: string;
        }>`EXPLAIN QUERY PLAN DELETE FROM caveman_sp_receipts WHERE expires_at <= ${Date.now()}`.pipe(
          Effect.orDie,
        ),
      );
      expect(plan.map((step) => step.detail)).toEqual([
        expect.stringMatching(/^SEARCH caveman_sp_receipts USING (COVERING )?INDEX /),
      ]);
    });

    test("a receipt answers its request until it expires, and the next one recorded sweeps it away", async () => {
      // Recorded already past its lifetime.
      await run(
        store.putReceipt(
          "local",
          "browser.input",
          "r-short",
          { paramsHash: "h1", result: { ok: 1 } },
          -1,
        ),
      );
      await run(
        store.putReceipt(
          "local",
          "turn.submit",
          "r-long",
          { paramsHash: "h2", result: { ok: 2 } },
          60_000,
        ),
      );
      expect(await run(store.getReceipt("local", "browser.input", "r-short"))).toBeUndefined();
      expect(await run(store.getReceipt("local", "turn.submit", "r-long"))).toEqual({
        paramsHash: "h2",
        result: { ok: 2 },
      });
      await run(
        store.putReceipt(
          "local",
          "browser.input",
          "r-next",
          { paramsHash: "h3", result: null },
          60_000,
        ),
      );
      const left = await run(
        store.sql<{
          request_id: string;
        }>`SELECT request_id FROM caveman_sp_receipts ORDER BY request_id`.pipe(Effect.orDie),
      );
      expect(left.map((row) => row.request_id)).toEqual(["r-long", "r-next"]);
    });
  });
});

describe("store.lastReply", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sp-last-reply-"));
  const dbPath = path.join(dir, "state.sqlite");
  const secrets = {
    scrubber: Effect.succeed({
      scrub: (text: string) => text.replaceAll("sk-live-123", "[secret:STRIPE_KEY]"),
      scrubDeep: <A>(value: A) => value,
    }),
  };
  const open = () =>
    ManagedRuntime.make(
      Store.layer.pipe(
        Layer.provide(Layer.succeed(ProjectSecrets, secrets as never)),
        Layer.provideMerge(SqlitePersistence.layerFromPath(dbPath)),
        Layer.provide(NodeServices.layer),
      ) as Layer.Layer<Store.SessionStore>,
    );

  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

  test("a chat answered before last_reply gets its own agent's newest answer, scrubbed, once at the next start", async () => {
    const first = open();
    await first.runPromise(
      Effect.gen(function* () {
        const store = yield* Store.SessionStore;
        const chat = (id: string) =>
          ({
            workspace: {
              id,
              title: id,
              status: "idle",
              session_id: `s-${id}`,
              created_at: "2026-11-01T00:00:00Z",
              updated_at: "2026-11-01T00:00:00Z",
              activity: { last_outcome: "completed" },
            },
            session: { id: `s-${id}`, head: 0 },
            internal: { threadId: `t-${id}` },
          }) as unknown as Store.WorkspaceRecord;
        yield* store.putWorkspace(chat("w1"));
        yield* store.putWorkspace(chat("w2"));
        const event = (
          session: string,
          cursor: number,
          role: string,
          text: string,
          parent?: string,
        ) =>
          store.sql`INSERT INTO caveman_sp_events (session_id, cursor, type, at, event) VALUES (${session}, ${cursor}, 'message.done', '2026-11-01T00:00:00Z',
          ${JSON.stringify({ session_id: session, cursor, type: "message.done", at: "2026-11-01T00:00:00Z", payload: { role, text }, ...(parent ? { parent_item_id: parent } : {}) })})`.pipe(
            Effect.orDie,
          );
        yield* event("s-w1", 1, "assistant", "First answer");
        yield* event("s-w1", 2, "assistant", "**Charged** the card with sk-live-123");
        yield* event("s-w1", 3, "assistant", "A subagent's summary", "sub1");
        yield* event("s-w1", 4, "user", "thanks");
        yield* event("s-w2", 1, "user", "hello");
        // As a runtime from before last_reply left it: the backfill not yet run.
        yield* store.sql`DELETE FROM caveman_sp_kv WHERE key = 'activity.last_reply'`.pipe(
          Effect.orDie,
        );
      }),
    );
    await first.dispose();

    const second = open();
    const [w1, w2] = await second.runPromise(
      Effect.gen(function* () {
        const store = yield* Store.SessionStore;
        return [yield* store.getWorkspace("w1"), yield* store.getWorkspace("w2")] as const;
      }),
    );
    await second.dispose();
    expect(w1?.workspace.activity).toEqual({
      last_outcome: "completed",
      last_reply: "Charged the card with [secret:STRIPE_KEY]",
    });
    // Never answered: nothing to say.
    expect(w2?.workspace.activity).toEqual({ last_outcome: "completed" });
  });
});
