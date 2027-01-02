// Consolidated test suite: clientEpoch.test, journalEpoch.test
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type DraftEvent } from "./projector.ts";
import * as Store from "./store.ts";
import { MODEL, createReady, makeConfig, makeRepo, startRuntime, tempRoot, until } from "./testHarness.ts";
import { type SessionEvent, connect, memoryOutbox } from "@caveman-app/session-protocol";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as fs from "node:fs";
import WebSocket from "ws";

describe("clientEpoch", () => {
const root = tempRoot("sp-client-epoch-");
let runtime: Awaited<ReturnType<typeof startRuntime>>;
let client: ReturnType<typeof connect>;
let sessions!: Store.SessionStore["Service"];
/** The route's own store (one instance: Store.layer is memoized), for writing and rewriting journals as the runtime does. */
class Grab extends Context.Service<Grab, { readonly ok: true }>()("test/clientEpoch/Grab") {}
const grab = Layer.effect(
  Grab,
  Effect.gen(function* () {
    sessions = yield* Store.SessionStore;
    return Grab.of({ ok: true });
  }),
).pipe(Layer.provide(Store.layer)) as Layer.Layer<Grab>;

beforeAll(async () => {
  runtime = await startRuntime(await makeConfig(), "fake-claude", undefined, { provide: grab });
  client = connect(runtime.url, runtime.token);
});
afterAll(async () => {
  client.close();
  await runtime.close();
  fs.rmSync(root, { recursive: true, force: true });
});

const run = <A>(effect: Effect.Effect<A>) => Effect.runPromise(effect);
const note = (title: string): DraftEvent => ({ at: new Date().toISOString(), type: "notification", payload: { level: "info", title } }) as DraftEvent;

async function chatWithEvents(title: string, n: number) {
  const repo = makeRepo(root, { "README.md": `${title}\n` });
  const workspace = await createReady(client, { request_id: `w-${title}`, repo: { path: repo }, title, engine: "claude-agent", options: { model: MODEL } });
  for (let i = 0; i < n; i++) await run(sessions.append(workspace.session_id, () => Effect.succeed({ events: [note(`${title} ${i}`)], value: undefined })));
  const head = (await run(sessions.getBySession(workspace.session_id)))!.session.head;
  return { workspace, head };
}


const rewrite = (sessionId: string, keep: number, title: string) =>
  run(
    sessions.transact(
      Effect.gen(function* () {
        yield* sessions.sql`DELETE FROM caveman_sp_events WHERE session_id = ${sessionId} AND cursor > ${keep}`;
        const record = (yield* sessions.getBySession(sessionId))!;
        const rewound = { ...record, session: { ...record.session, head: keep } };
        yield* sessions.putWorkspace(rewound);
        const { events, record: next } = yield* sessions.appendInTx(rewound, [note(title)]);
        return { value: next, published: events, changed: [], epochs: [{ session_id: sessionId, epoch: sessions.epochOf(sessionId) + 1 }] };
      }) as never,
    ),
  );
const titleOf = (e: SessionEvent) => (e.type === "notification" ? (e.payload as { title: string }).title : e.type);

test("a live subscription whose journal is rewritten drops what it showed and shows the new journal, nothing stale", async () => {
  const { workspace, head } = await chatWithEvents("live", 3);
  const shown: SessionEvent[] = [];
  const resets: number[] = [];
  const sub = await client.attach(workspace.session_id, 0, (e) => shown.push(e), { onReset: (epoch) => (resets.push(epoch), (shown.length = 0)) });
  await until(() => shown.length === head);
  expect(sub.epoch?.()).toBe(1);
  // The other computer's journal: one event fewer, then its own.
  await rewrite(workspace.session_id, head - 1, "from the other computer");
  await until(() => resets.length === 1 && shown.at(-1) !== undefined && titleOf(shown.at(-1)!) === "from the other computer");
  expect(resets).toEqual([2]);
  expect(shown.map((e) => e.cursor)).toEqual(Array.from({ length: head }, (_, i) => i + 1));
  expect(shown.map(titleOf)).not.toContain(`live 2`);
  expect(sub.epoch?.()).toBe(2);
  await sub.detach();
});

test("a cache from an old epoch is reset on attach, before anything of it is shown again", async () => {
  const { workspace, head } = await chatWithEvents("cached", 2);
  await rewrite(workspace.session_id, head - 1, "rewritten");
  const shown: SessionEvent[] = [];
  const resets: number[] = [];
  // A device that cached cursors 1..head of epoch 1.
  const sub = await client.attach(workspace.session_id, head, (e) => shown.push(e), { epoch: 1, onReset: (epoch) => resets.push(epoch) });
  await until(() => shown.length === head);
  expect(resets).toEqual([2]);
  expect(titleOf(shown.at(-1)!)).toBe("rewritten");
  await sub.detach();
});

test("a send left in a closed page's outbox runs once when the next page opens", async () => {
  const { workspace } = await chatWithEvents("outbox", 1);
  const outbox = memoryOutbox();
  // The first page sends a rename while its link is down (nothing listens there), and closes.
  const first = connect("ws://127.0.0.1:9/session/v1", runtime.token, undefined, { outbox });
  const lost = first.call("workspace.rename", { request_id: "rename-once", workspace_id: workspace.id, title: "Renamed after reload" });
  await until(() => outbox.entries.size === 1);
  first.close();
  await lost.catch(() => undefined);
  const restored: unknown[] = [];
  const second = connect(runtime.url, runtime.token, undefined, { outbox, onRestored: (_entry, outcome) => restored.push(outcome) });
  try {
    await until(() => restored.length === 1);
    expect(restored[0]).toMatchObject({ result: { title: "Renamed after reload" } });
    await until(() => outbox.entries.size === 0);
    // Sent again by hand with the same request id: the runtime's receipt answers, nothing runs twice.
    await expect(second.call("workspace.rename", { request_id: "rename-once", workspace_id: workspace.id, title: "Renamed after reload" })).resolves.toMatchObject({ title: "Renamed after reload" });
    const listed = (await second.call("workspace.list", {})).workspaces.find((w) => w.id === workspace.id)!;
    expect(listed.title).toBe("Renamed after reload");
  } finally {
    second.close();
  }
});
});

describe("journalEpoch", () => {
const root = tempRoot("sp-epoch-");
let runtime: Awaited<ReturnType<typeof startRuntime>>;
let client: ReturnType<typeof connect>;
let sessions!: Store.SessionStore["Service"];
/** The route's own store (one instance: Store.layer is memoized), for writing and rewriting journals as the runtime does. */
class Grab extends Context.Service<Grab, { readonly ok: true }>()("test/journalEpoch/Grab") {}
const grab = Layer.effect(
  Grab,
  Effect.gen(function* () {
    sessions = yield* Store.SessionStore;
    return Grab.of({ ok: true });
  }),
).pipe(Layer.provide(Store.layer)) as Layer.Layer<Grab>;

beforeAll(async () => {
  runtime = await startRuntime(await makeConfig(), "fake-claude", undefined, { provide: grab });
  client = connect(runtime.url, runtime.token);
});
afterAll(async () => {
  client.close();
  await runtime.close();
  fs.rmSync(root, { recursive: true, force: true });
});

const run = <A>(effect: Effect.Effect<A>) => Effect.runPromise(effect);
const note = (title: string): DraftEvent => ({ at: new Date().toISOString(), type: "notification", payload: { level: "info", title } }) as DraftEvent;

/** A raw Session Protocol client: every frame it got, and calls answered by id. */
async function rawClient() {
  const ws = new WebSocket(runtime.url, ["caveman.session.v1"], { headers: { authorization: `Bearer ${runtime.token()}` } });
  const frames: Array<{ id?: number; method?: string; params?: any; result?: any; error?: any }> = [];
  ws.on("message", (data) => frames.push(JSON.parse(String(data))));
  await new Promise((resolve, reject) => (ws.once("open", resolve), ws.once("error", reject)));
  let next = 1;
  const call = async (method: string, params: unknown) => {
    const id = next++;
    ws.send(JSON.stringify({ jsonrpc: "2.0", id, method, params }));
    await until(() => frames.some((f) => f.id === id));
    return frames.find((f) => f.id === id)!;
  };
  /** Events of `session` delivered after frame index `from`, in order. */
  const events = (session: string, from = 0) =>
    frames.slice(from).flatMap((f) =>
      f.method === "session.event" && f.params.session_id === session ? [f.params as SessionEvent] : f.method === "session.events" && f.params.session_id === session ? (f.params.events as Array<SessionEvent>) : [],
    );
  return { ws, frames, call, events };
}

async function chatWithEvents(title: string, n: number) {
  const repo = makeRepo(root, { "README.md": `${title}\n` });
  const workspace = await createReady(client, { request_id: `w-${title}`, repo: { path: repo }, title, engine: "claude-agent", options: { model: MODEL } });
  for (let i = 0; i < n; i++) await run(sessions.append(workspace.session_id, () => Effect.succeed({ events: [note(`${title} ${i}`)], value: undefined })));
  const head = (await run(sessions.getBySession(workspace.session_id)))!.session.head;
  return { workspace, head };
}

test("a client past the head or on another epoch is told reset and replays from the start; one in step is not", async () => {
  const { workspace, head } = await chatWithEvents("past head", 3);
  const raw = await rawClient();
  try {
    // A cursor past the head: this runtime lost a tail the client saw.
    const past = await raw.call("session.attach", { session_id: workspace.session_id, cursor: head + 5, epoch: 1, batch: true });
    expect(past.result).toMatchObject({ epoch: 1, reset: true, session: { head } });
    await until(() => raw.events(workspace.session_id).length === head);
    expect(raw.events(workspace.session_id).map((e) => e.cursor)).toEqual(Array.from({ length: head }, (_, i) => i + 1));

    // In step: nothing is replayed, and nothing is reset.
    const mark = raw.frames.length;
    const same = await raw.call("session.attach", { session_id: workspace.session_id, cursor: head, epoch: 1 });
    expect(same.result).toMatchObject({ epoch: 1, reset: false });
    // Another epoch's events: dropped and replayed.
    const other = await raw.call("session.attach", { session_id: workspace.session_id, cursor: 2, epoch: 7 });
    expect(other.result).toMatchObject({ epoch: 1, reset: true });
    await until(() => raw.events(workspace.session_id, mark).length === head);
    expect(raw.events(workspace.session_id, mark)[0]!.cursor).toBe(1);
  } finally {
    raw.ws.close();
  }
});

test("a rewritten journal ends a live attachment with journal_reset before its new events; attaching again resets", async () => {
  const { workspace, head } = await chatWithEvents("rewrite", 2);
  const raw = await rawClient();
  try {
    expect((await raw.call("session.attach", { session_id: workspace.session_id, cursor: head, epoch: 1 })).result).toMatchObject({ epoch: 1, reset: false });
    // The journal is rewritten (as an adopt or a rebuild from Cloud's copy does): one event fewer, then a new one.
    await run(
      sessions.transact(
        Effect.gen(function* () {
          yield* sessions.sql`DELETE FROM caveman_sp_events WHERE session_id = ${workspace.session_id} AND cursor = ${head}`;
          const record = (yield* sessions.getBySession(workspace.session_id))!;
          const rewound = { ...record, session: { ...record.session, head: head - 1 } };
          yield* sessions.putWorkspace(rewound);
          const { events, record: next } = yield* sessions.appendInTx(rewound, [note("from the other computer")]);
          return { value: next, published: events, changed: [], epochs: [{ session_id: workspace.session_id, epoch: 2 }] };
        }) as never,
      ),
    );
    await until(() => raw.frames.some((f) => f.method === "session.ended"));
    const ended = raw.frames.find((f) => f.method === "session.ended")!;
    expect(ended.params).toMatchObject({ session_id: workspace.session_id, error: { code: -32017, data: { reason: "journal_reset" } } });
    // Nothing of the new journal reached the old attachment.
    expect(raw.events(workspace.session_id).some((e) => e.type === "notification" && (e.payload as { title: string }).title === "from the other computer")).toBe(false);

    const again = await raw.call("session.attach", { session_id: workspace.session_id, cursor: head, epoch: 1, batch: true });
    expect(again.result).toMatchObject({ epoch: 2, reset: true });
    await until(() => raw.events(workspace.session_id).some((e) => e.type === "notification" && (e.payload as { title: string }).title === "from the other computer"));
    const listed = (await client.call("workspace.list", {})).workspaces.find((w) => w.id === workspace.id)!;
    expect(listed).toMatchObject({ epoch: 2, head, synced_through: null });
    // A rewrite with no event after it ends an attachment too.
    await raw.call("session.attach", { session_id: workspace.session_id, cursor: head, epoch: 2 });
    const before = raw.frames.filter((f) => f.method === "session.ended").length;
    await run(sessions.transact(Effect.succeed({ value: undefined, published: [], changed: [], epochs: [{ session_id: workspace.session_id, epoch: 3 }] })));
    await until(() => raw.frames.filter((f) => f.method === "session.ended").length === before + 1);
    expect(sessions.epochOf(workspace.session_id)).toBe(3);
  } finally {
    raw.ws.close();
  }
});
});
