// Consolidated test suite: wakeWatch.test, scheduleWake.test, traces.test, sessionUsage.test, macMoveRefusals.test, blobs.test, wipPack.test
import { expect, it } from "@effect/vitest";
import { describe, test } from "vitest";
import { testDevice } from "../session-protocol/devices.testkit.ts";
import { type WorkspaceRecord } from "../session-protocol/store.ts";
import { tempRoot } from "../session-protocol/testHarness.ts";
import {
  BLOB_CHUNK_BYTES,
  BLOB_MAX_BYTES,
  type BlobRef,
  BlobUnverified,
  getBlob,
  putBlob,
} from "./blobs.ts";
import { CloudError, type Identity } from "./identity.ts";
import { MAC_MOVE_REFUSALS, codeOf } from "./macMoveRefusals.ts";
import { makeScheduleWake } from "./scheduleWake.ts";
import { treeOf, usageEventOf } from "./sessionUsage.ts";
import {
  type TraceContext,
  initialTraceState,
  otlpRequest,
  stepSpan,
  traceEvent,
  traceIdOf,
} from "./traces.ts";
import { wakeWatch } from "./wakeWatch.ts";
import { mergeWipBundles, parseBundle } from "./wipPack.ts";
import { type SessionEvent, deviceCode } from "@caveman-app/session-protocol";
import * as Effect from "effect/Effect";
import { execFileSync } from "node:child_process";
import { createHash, generateKeyPairSync, randomBytes } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";

describe("wakeWatch", () => {
  test("a sleep counts once, whether the pass or the watch looks first after it; a long pass is no sleep", () => {
    let clock = 0;
    const watch = wakeWatch(() => clock);
    // Awake: the watch looks every second, the pass every 3 s.
    for (let i = 0; i < 10; i++) {
      clock += 1_000;
      expect(watch.look()).toBe(false);
    }
    // Asleep for 100 s; woken, the pass looks first, then the watch, in the same millisecond.
    clock += 100_000;
    expect(watch.look()).toBe(true);
    expect(watch.look()).toBe(false);
    expect(watch.wakes).toBe(1);
    // The other order after the next sleep.
    clock += 7_000;
    expect(watch.look()).toBe(true);
    expect(watch.look()).toBe(false);
    expect(watch.wakes).toBe(2);
    // A pass that runs 20 s while the watch keeps looking: no sleep.
    for (let i = 0; i < 20; i++) {
      clock += 1_000;
      expect(watch.look()).toBe(false);
    }
    expect(watch.wakes).toBe(2);
    // Exactly the gap is no sleep; past it is.
    clock += 6_000;
    expect(watch.look()).toBe(false);
    clock += 6_001;
    expect(watch.look()).toBe(true);
  });
});

describe("scheduleWake", () => {
  const NOW = Date.parse("2026-11-06T12:00:00.000Z");

  const harness = (refuse: ReadonlySet<string> = new Set()) => {
    const puts: Array<{ workspace: string; at: string | null }> = [];
    let next: number | undefined;
    let workspaces: ReadonlyArray<string> = ["ws-builder", "ws-chat"];
    const wake = makeScheduleWake({
      next: Effect.sync(() => next),
      workspaces: Effect.sync(() => workspaces),
      put: (workspace, at) =>
        refuse.has(workspace)
          ? Effect.fail("cave_code_workspace_archived")
          : Effect.sync(() => void puts.push({ workspace, at })),
      now: () => NOW,
    });
    return {
      puts,
      wake,
      setNext: (value: number | undefined) => void (next = value),
      setWorkspaces: (value: ReadonlyArray<string>) => void (workspaces = value),
    };
  };

  describe("a Cloud computer's wake time for its schedules", () => {
    it.effect("says the earliest next run once, and again only when it changes", () =>
      Effect.gen(function* () {
        const h = harness();
        h.setNext(NOW + 20 * 60_000);
        yield* h.wake;
        yield* h.wake;
        expect(h.puts).toEqual([{ workspace: "ws-builder", at: "2026-11-06T12:20:00.000Z" }]);
        h.setNext(NOW + 60 * 60_000);
        yield* h.wake;
        expect(h.puts.at(-1)).toEqual({ workspace: "ws-builder", at: "2026-11-06T13:00:00.000Z" });
      }),
    );

    it.effect(
      "says nothing while nothing is scheduled, and clears the time once nothing is left",
      () =>
        Effect.gen(function* () {
          const h = harness();
          yield* h.wake;
          expect(h.puts).toEqual([]);
          h.setNext(NOW + 60_000);
          yield* h.wake;
          h.setNext(undefined);
          yield* h.wake;
          expect(h.puts.at(-1)).toEqual({ workspace: "ws-builder", at: null });
        }),
    );

    it.effect(
      "never asks to be woken for what is due now: the runtime is awake and running it",
      () =>
        Effect.gen(function* () {
          const h = harness();
          h.setNext(NOW - 1_000);
          yield* h.wake;
          expect(h.puts).toEqual([]);
        }),
    );

    it.effect(
      "moves to another workspace when the first refuses, and keeps the one that took it",
      () =>
        Effect.gen(function* () {
          const h = harness(new Set(["ws-builder"]));
          h.setNext(NOW + 60_000);
          yield* h.wake;
          expect(h.puts).toEqual([{ workspace: "ws-chat", at: "2026-11-06T12:01:00.000Z" }]);
          h.setWorkspaces(["ws-other", "ws-chat"]);
          h.setNext(NOW + 120_000);
          yield* h.wake;
          expect(h.puts.at(-1)).toEqual({ workspace: "ws-chat", at: "2026-11-06T12:02:00.000Z" });
        }),
    );
  });
});

describe("traces", () => {
  let cursor = 0;
  const ev = (
    type: string,
    payload: unknown,
    at: string,
    extra: Partial<{ item_id: string; turn_id: string }> = {},
  ) =>
    ({ session_id: "s", cursor: ++cursor, at, type, payload, ...extra }) as unknown as SessionEvent;
  const ctx: TraceContext = {
    sessionId: "sesn_1",
    origin: "api",
    engine: "caveman",
    model: "claude-sonnet-5-5",
    agentName: "reviewer",
    caveSession: "sesn_1",
  };
  const attrs = (span: {
    attributes: ReadonlyArray<{ key: string; value: Record<string, unknown> }>;
  }) => Object.fromEntries(span.attributes.map((a) => [a.key, Object.values(a.value)[0]]));

  test("a turn is a gen_ai invoke_agent span with its tools under it and its usage on it; a stopped tool ends with the turn", () => {
    const state = initialTraceState("sesn_1");
    const spans = [
      ev("turn.started", { engine: "caveman" }, "2026-10-21T10:00:00.000Z", { turn_id: "t1" }),
      ev(
        "tool.started",
        { name: "command", title: "npm test", kind: "command", input: {} },
        "2026-10-21T10:00:01.000Z",
        { item_id: "c1" },
      ),
      ev("tool.done", { status: "failed", error: "exit 1" }, "2026-10-21T10:00:03.000Z", {
        item_id: "c1",
      }),
      ev(
        "tool.started",
        { name: "worktree", title: "git", kind: "command", input: {} },
        "2026-10-21T10:00:03.000Z",
        { item_id: "worktree:w" },
      ),
      ev(
        "tool.started",
        { name: "read", title: "a", kind: "read", input: {} },
        "2026-10-21T10:00:04.000Z",
        { item_id: "c2" },
      ),
      ev(
        "usage",
        {
          model: "claude-sonnet-5-5",
          input_tokens: 100,
          output_tokens: 20,
          cache_read_tokens: 50,
          cache_write_tokens: 0,
          cost: { usd: 0.01, basis: "list_price" },
        },
        "2026-10-21T10:00:05.000Z",
      ),
      ev("turn.done", { status: "completed" }, "2026-10-21T10:00:06.000Z", { turn_id: "t1" }),
    ].flatMap((e) => traceEvent(state, e, ctx));
    expect(spans.map((s) => s.name)).toEqual([
      "execute_tool command",
      "execute_tool read",
      "invoke_agent reviewer",
    ]);
    const [tool, cut, turn] = spans;
    expect(new Set(spans.map((s) => s.traceId))).toEqual(new Set([traceIdOf("sesn_1")]));
    expect(tool!.parentSpanId).toBe(turn!.spanId);
    expect(tool!.status).toEqual({ code: 2, message: "exit 1" });
    expect(cut!.status).toEqual({ code: 2, message: "the turn ended first" });
    expect(Number(BigInt(turn!.endTimeUnixNano) - BigInt(turn!.startTimeUnixNano)) / 1e6).toBe(
      6000,
    );
    expect(attrs(turn!)).toMatchObject({
      "gen_ai.operation.name": "invoke_agent",
      "gen_ai.agent.name": "reviewer",
      "gen_ai.usage.input_tokens": "100",
      "gen_ai.usage.output_tokens": "20",
      "gen_ai.response.model": "claude-sonnet-5-5",
      "x-cave-session": "sesn_1",
      "caveman.turn.outcome": "completed",
    });
    expect(attrs(tool!)).toMatchObject({
      "gen_ai.operation.name": "execute_tool",
      "gen_ai.tool.name": "command",
      "gen_ai.tool.call.id": "c1",
    });
    // The state round-trips through JSON (the outbox keeps it), and nothing is left open.
    expect(JSON.parse(JSON.stringify(state)).open).toEqual({});
    const request = otlpRequest(spans, { sessionId: "sesn_1", origin: "api" });
    expect(request.resourceSpans[0]!.scopeSpans[0]!.spans).toHaveLength(3);
  });

  test("an automation step is one span named <automation>__<step>, its session the run", () => {
    const span = stepSpan({
      sessionId: "sesn_2",
      automation: "triage",
      step: "label",
      runId: "r_1",
      attempt: 2,
      engine: "codex",
      start: "2026-10-21T10:00:00.000Z",
      end: "2026-10-21T10:01:00.000Z",
      status: "succeeded",
      costUsd: 0.2,
    });
    expect(span.name).toBe("invoke_agent triage__label");
    expect(attrs(span)).toMatchObject({
      "gen_ai.agent.name": "triage__label",
      "x-cave-session": "r_1",
      "caveman.automation.step.attempt": "2",
      "caveman.cost_usd": 0.2,
    });
    expect(span.traceId).toBe(traceIdOf("sesn_2"));
  });
});

describe("sessionUsage", () => {
  const record = (id: string, extra: { parent?: string; run?: string } = {}) =>
    ({
      workspace: {
        id,
        session_id: `s-${id}`,
        ...(extra.parent ? { parent_workspace_id: extra.parent } : {}),
      },
      session: { id: `s-${id}` },
      internal: {
        threadId: `t-${id}`,
        ...(extra.run
          ? { automation: { automation: "triage", run: extra.run, step: "fix", attempt: 1 } }
          : {}),
      },
    }) as unknown as WorkspaceRecord;

  const records = [
    record("lead"),
    record("child", { parent: "lead" }),
    record("grandchild", { parent: "child" }),
    record("other"),
    record("step1", { run: "run_1" }),
    record("step1-child", { parent: "step1" }),
    record("step-other-run", { run: "run_2" }),
  ];

  test("an API session's tree is its workspace and every child under it, never a neighbour", () => {
    const tree = treeOf({ localSessionId: "s-lead", start: { automation: null } }, records);
    expect([...tree.workspaces].sort()).toEqual(["child", "grandchild", "lead"]);
    expect([...tree.sessions].sort()).toEqual(["s-child", "s-grandchild", "s-lead"]);
  });

  test("an automation session's tree is its run's step workspaces and their children", () => {
    const tree = treeOf(
      { localSessionId: "automation:sesn_1", start: { automation: { run_id: "run_1" } } },
      records,
    );
    expect([...tree.workspaces].sort()).toEqual(["step1", "step1-child"]);
    expect(
      treeOf({ localSessionId: "pending:sesn_1", start: { automation: null } }, records).sessions,
    ).toEqual([]);
  });

  test("a call goes as Cloud's meter takes it; a web search is no model call; a cost Cloud would not take goes as null", () => {
    const usage = {
      model: "claude-sonnet-4-6",
      input_tokens: 10,
      output_tokens: 2,
      cache_read_tokens: 5,
      cache_write_tokens: 1,
      cost: { usd: 0.25, basis: "list_price" as const },
      billing: "api_key" as const,
    };
    expect(usageEventOf("s-lead:7", "sesn_1", "2026-10-21T10:00:00.000Z", usage)).toEqual({
      request_id: "s-lead:7",
      session_id: "sesn_1",
      model: "claude-sonnet-4-6",
      input_tokens: 10,
      output_tokens: 2,
      cache_read_tokens: 5,
      cache_write_tokens: 1,
      routed: false,
      cost: { usd: 0.25, basis: "list_price" },
      occurred_at: "2026-10-21T10:00:00.000Z",
    });
    expect(
      usageEventOf("spend:1", "sesn_1", "2026-10-21T10:00:00.000Z", { ...usage, bucket: "web" }),
    ).toBeUndefined();
    expect(
      usageEventOf("spend:2", "sesn_1", "2026-10-21T10:00:00.000Z", {
        ...usage,
        cost: { usd: 1, basis: "guessed" } as never,
      })?.cost,
    ).toBeNull();
    expect(
      usageEventOf("s-lead:8", "sesn_1", "2026-10-21T10:00:00.000Z", { ...usage, cost: null })
        ?.cost,
    ).toBeNull();
  });
});

describe("macMoveRefusals", () => {
  describe("Mac-to-Mac move refusals", () => {
    test("none names Cloud as where the chat was going; each names the Mac it is about", async () => {
      const phone = await testDevice("iPhone, Safari");
      const all: Record<string, string> = {
        movesOffHere: MAC_MOVE_REFUSALS.movesOffHere("Mac B"),
        notOnGitHub: MAC_MOVE_REFUSALS.notOnGitHub("Mac B"),
        movesOffThere: MAC_MOVE_REFUSALS.movesOffThere("Mac B"),
        signInAgain: MAC_MOVE_REFUSALS.signInAgain("Mac B"),
        spent: MAC_MOVE_REFUSALS.spent(),
        expired: MAC_MOVE_REFUSALS.expired(),
        notAllowed: MAC_MOVE_REFUSALS.notAllowed("Mac B", phone.device_id),
        notAllowedUnsigned: MAC_MOVE_REFUSALS.notAllowed("Mac B", undefined),
        repoMissing: MAC_MOVE_REFUSALS.repoMissing("octocat/hello", "Mac B"),
        notAllowedNote: MAC_MOVE_REFUSALS.notAllowedNote(phone.device_id, true),
        notAllowedNoteStranger: MAC_MOVE_REFUSALS.notAllowedNote(phone.device_id, false),
        notAllowedNoteUnsigned: MAC_MOVE_REFUSALS.notAllowedNote(undefined, false),
        expiredNote: MAC_MOVE_REFUSALS.expiredNote(),
        unverifiedNote: MAC_MOVE_REFUSALS.unverifiedNote(),
      };
      expect(Object.keys(all).sort()).toEqual(
        [
          ...Object.keys(MAC_MOVE_REFUSALS),
          "notAllowedUnsigned",
          "notAllowedNoteStranger",
          "notAllowedNoteUnsigned",
        ].sort(),
      );
      for (const [name, text] of Object.entries(all)) {
        expect([name, /\bto (Caveman )?Cloud\b|Cloud computer/i.test(text)]).toEqual([name, false]);
        if (
          !["spent", "expired", "expiredNote", "unverifiedNote"].includes(name) &&
          !name.startsWith("notAllowedNote")
        )
          expect([name, text.includes("Mac B")]).toEqual([name, true]);
      }
    });

    test("a refusal for want of an allowed device names the Mac, the device's code and where to allow it", async () => {
      const phone = await testDevice("iPhone, Safari");
      const code = deviceCode(phone.device_id);
      expect(MAC_MOVE_REFUSALS.notAllowed("Mac B", phone.device_id)).toBe(
        `Mac B takes a chat only from a device you allowed there, and the one that asked (${code}) isn't. Allow it on Mac B or on any of your Macs it takes approvals from (Settings, Devices), then move the chat again.`,
      );
      // A device removed here or on one of the person's Macs: named by its code, and never as one to allow.
      const removed = MAC_MOVE_REFUSALS.notAllowedNote(phone.device_id, true);
      expect(removed).toBe(
        `The device that asked (${code}) was removed from this Mac, so the chat stays here. Move it from this Mac, or from a device you allowed on this Mac or on any of your Macs it takes approvals from (Settings, Devices).`,
      );
      expect(removed).not.toMatch(/Allow it/);
      // A device waiting for the screen, or one this Mac never saw: the id is only Cloud's word (any key waits for the
      // screen with one hello), so this Mac's own chat never vouches for its code; the device itself is to ask, showing it.
      const stranger = MAC_MOVE_REFUSALS.notAllowedNote(phone.device_id, false);
      expect(stranger).not.toContain(code);
      expect(stranger).toContain("open Caveman Code on the device you want to move it from");
      // A device this Mac allows whose move waited too long, or whose signature does not hold: said as such, never "not allowed".
      for (const note of [MAC_MOVE_REFUSALS.expiredNote(), MAC_MOVE_REFUSALS.unverifiedNote()]) {
        expect(note).toContain("move it again");
        expect(note).not.toMatch(/allowed|doesn't know/);
      }
      // Unsigned, or an id Cloud made up: no code to name, still where to allow.
      for (const id of [undefined, "not-a-key"]) {
        expect(codeOf(id)).toBeUndefined();
        expect(MAC_MOVE_REFUSALS.notAllowed("Mac B", id)).toContain(
          "on Mac B or on any of your Macs it takes approvals from",
        );
      }
    });
  });
});

describe("blobs", () => {
  const identity: Identity = {
    cloudUrl: "http://cloud.test",
    runtimeId: "rt-1",
    organizationId: "org-1",
    computerId: "c-1",
    key: generateKeyPairSync("ed25519").privateKey,
  };
  const state = { cloudUrl: identity.cloudUrl, token: "token-1" };
  const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");

  /** Cloud's chunk routes over a Map, with every call it got. */
  function chunkCloud(options: { routes?: boolean; refuse?: number } = {}) {
    const held = new Map<string, Buffer>();
    const calls: Array<{ method: string; sha: string; headers: Record<string, string> }> = [];
    const fetchImpl = (async (url: string, init: RequestInit) => {
      const name = /\/journal\/blobs\/([0-9a-f]{64})$/.exec(url)![1]!;
      const method = init.method ?? "GET";
      calls.push({ method, sha: name, headers: init.headers as Record<string, string> });
      expect(url).toBe(
        `http://cloud.test/api/v1/code/runtime/sessions/s%201/journal/blobs/${name}`,
      );
      expect((init.headers as Record<string, string>).authorization).toBe("Bearer token-1");
      if (options.routes === false) return new Response("404 page not found", { status: 404 });
      if (method === "PUT") {
        if (options.refuse)
          return Response.json(
            {
              error: {
                code: "cave_code_blobs_full",
                message: "A chat's copy holds at most 256 MiB of large files.",
              },
            },
            { status: options.refuse },
          );
        const body = Buffer.from(init.body as Uint8Array);
        if (sha(body) !== name)
          return Response.json({ error: { code: "cave_code_blob_mismatch" } }, { status: 400 });
        held.set(name, body);
        return new Response(null, { status: 204 });
      }
      const found = held.get(name);
      if (found === undefined)
        return Response.json({ error: { code: "cave_not_found" } }, { status: 404 });
      return new Response(method === "HEAD" ? null : found, { status: 200 });
    }) as unknown as typeof fetch;
    return { held, calls, fetchImpl };
  }

  describe("a copy's large parts as chunks (AC-08)", () => {
    test("go up in chunks of at most 8 MiB under the lease, each once, and come back whole", async () => {
      const cloud = chunkCloud();
      const bytes = randomBytes(2 * BLOB_CHUNK_BYTES + 1024);
      const ref = (await putBlob(identity, state, "s 1", "lease-1", bytes, cloud.fetchImpl))!;
      expect(ref).toEqual({
        sha256: sha(bytes),
        bytes: bytes.length,
        chunks: [
          sha(bytes.subarray(0, BLOB_CHUNK_BYTES)),
          sha(bytes.subarray(BLOB_CHUNK_BYTES, 2 * BLOB_CHUNK_BYTES)),
          sha(bytes.subarray(2 * BLOB_CHUNK_BYTES)),
        ],
      });
      const puts = cloud.calls.filter((c) => c.method === "PUT");
      expect(puts.map((c) => c.sha)).toEqual(ref.chunks);
      for (const put of puts)
        expect(put.headers).toMatchObject({
          "x-caveman-lease": "lease-1",
          "x-caveman-blob-bytes": String(bytes.length),
          "content-type": "application/octet-stream",
        });
      // Again: Cloud holds every chunk, so none is sent twice.
      cloud.calls.length = 0;
      expect(await putBlob(identity, state, "s 1", "lease-2", bytes, cloud.fetchImpl)).toEqual(ref);
      expect(cloud.calls.map((c) => c.method)).toEqual(["HEAD", "HEAD", "HEAD"]);
      expect((await getBlob(identity, state, "s 1", ref, cloud.fetchImpl)).equals(bytes)).toBe(
        true,
      );
    });

    test("each chunk Cloud holds, sent or held already, is followed by the caller's turn to renew its lease, before the next chunk goes (m-8)", async () => {
      const cloud = chunkCloud();
      const bytes = randomBytes(2 * BLOB_CHUNK_BYTES + 1024);
      const seen: Array<string> = [];
      const onChunk = async () => void seen.push(cloud.calls.map((c) => c.method).join(","));
      await putBlob(identity, state, "s 1", "lease-1", bytes, cloud.fetchImpl, undefined, onChunk);
      expect(seen).toEqual(["HEAD,PUT", "HEAD,PUT,HEAD,PUT", "HEAD,PUT,HEAD,PUT,HEAD,PUT"]);
      seen.length = 0;
      cloud.calls.length = 0;
      await putBlob(identity, state, "s 1", "lease-1", bytes, cloud.fetchImpl, undefined, onChunk);
      expect(seen).toEqual(["HEAD", "HEAD,HEAD", "HEAD,HEAD,HEAD"]);
    });

    test("a Cloud without the routes answers no ref (the copy goes without, as before); one that refuses says why", async () => {
      expect(
        await putBlob(
          identity,
          state,
          "s 1",
          "lease-1",
          randomBytes(1024),
          chunkCloud({ routes: false }).fetchImpl,
        ),
      ).toBeUndefined();
      const refused = await putBlob(
        identity,
        state,
        "s 1",
        "lease-1",
        randomBytes(1024),
        chunkCloud({ refuse: 413 }).fetchImpl,
      ).catch((e: unknown) => e);
      expect(refused).toBeInstanceOf(CloudError);
      expect(refused).toMatchObject({ status: 413, code: "cave_code_blobs_full" });
    });

    test("a chunk that is missing or not what was copied, or a whole that is not, never comes back", async () => {
      const cloud = chunkCloud();
      const bytes = randomBytes(BLOB_CHUNK_BYTES + 10);
      const ref = (await putBlob(identity, state, "s 1", "lease-1", bytes, cloud.fetchImpl))!;
      const flip = (b: Buffer) => Buffer.concat([b.subarray(0, -1), Buffer.from([b.at(-1)! ^ 1])]);
      cloud.held.set(ref.chunks[1]!, flip(cloud.held.get(ref.chunks[1]!)!));
      await expect(getBlob(identity, state, "s 1", ref, cloud.fetchImpl)).rejects.toThrow(
        BlobUnverified,
      );
      await expect(getBlob(identity, state, "s 1", ref, cloud.fetchImpl)).rejects.toThrow(
        /not what was copied/,
      );
      cloud.held.delete(ref.chunks[1]!);
      await expect(getBlob(identity, state, "s 1", ref, cloud.fetchImpl)).rejects.toThrow(
        /is not with Caveman \(/,
      );
      await putBlob(identity, state, "s 1", "lease-1", bytes, cloud.fetchImpl);
      const lying: BlobRef = { ...ref, sha256: sha(Buffer.from("other")) };
      await expect(getBlob(identity, state, "s 1", lying, cloud.fetchImpl)).rejects.toThrow(
        /its work in progress is not what was copied/,
      );
    });

    test("a ref no writer could have made is refused before a chunk is asked for: whoever held the copy last wrote it", async () => {
      const cloud = chunkCloud();
      const bytes = randomBytes(1024);
      const ref = (await putBlob(identity, state, "s 1", "lease-1", bytes, cloud.fetchImpl))!;
      cloud.calls.length = 0;
      const refused: ReadonlyArray<unknown> = [
        // One valid chunk named ten times: each checks, and the reader would hold ten of them before the whole fails.
        { ...ref, chunks: Array.from({ length: 10 }, () => ref.chunks[0]!) },
        {
          ...ref,
          bytes: 10 * BLOB_CHUNK_BYTES,
          chunks: Array.from({ length: 10 }, () => ref.chunks[0]!),
        },
        {
          ...ref,
          bytes: BLOB_MAX_BYTES + 1,
          chunks: Array.from({ length: 9 }, () => ref.chunks[0]!),
        },
        { ...ref, bytes: 0, chunks: [] },
        { ...ref, bytes: 1.5 },
        { ...ref, chunks: ["../../holdings"] },
        { ...ref, chunks: [ref.chunks[0]!.toUpperCase()] },
        { ...ref, sha256: "nope" },
        { ...ref, chunks: "not a list" },
      ];
      for (const bad of refused)
        await expect(
          getBlob(identity, state, "s 1", bad as BlobRef, cloud.fetchImpl),
          JSON.stringify(bad),
        ).rejects.toThrow(BlobUnverified);
      expect(cloud.calls).toEqual([]);
      // A chunk longer than any chunk is never read on: the ref names 1 KiB, Cloud hands back more.
      cloud.held.set(ref.chunks[0]!, randomBytes(BLOB_CHUNK_BYTES + 1));
      await expect(getBlob(identity, state, "s 1", ref, cloud.fetchImpl)).rejects.toThrow(
        BlobUnverified,
      );
    });
  });
});

describe("wipPack", () => {
  const git = (cwd: string, args: ReadonlyArray<string>, input?: Buffer) =>
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], {
      cwd,
      ...(input ? { input } : {}),
      maxBuffer: 1 << 28,
    });
  const out = (cwd: string, ...args: Array<string>) => git(cwd, args).toString("utf8").trim();
  const REF = "refs/caveman/sessions/s1";

  /** origin with main, the source's clone of it, and a checkout made from origin (the computer's snapshot). */
  function world() {
    const root = tempRoot("wip-pack-");
    const origin = path.join(root, "origin.git");
    git(root, ["init", "--bare", "-q", "-b", "main", origin]);
    const source = path.join(root, "source");
    git(root, ["clone", "-q", origin, source]);
    fs.writeFileSync(
      path.join(source, "big.txt"),
      Array.from({ length: 4000 }, (_, i) => `line ${i} of the original\n`).join(""),
    );
    fs.writeFileSync(path.join(source, "README.md"), "hi\n");
    git(source, ["add", "-A"]);
    git(source, ["commit", "-qm", "init"]);
    git(source, ["push", "-q", "origin", "main"]);
    const target = path.join(root, "target");
    git(root, ["clone", "-q", origin, target]);
    return { root, origin, source, target };
  }

  /** The work in progress as a commit on HEAD (the index left as it was), and its bundle against the last one. */
  function copyTurn(source: string, last: string | undefined) {
    git(source, ["add", "-A"]);
    const tree = out(source, "write-tree");
    git(source, ["reset", "-q"]);
    const wip = out(source, "commit-tree", tree, "-p", "HEAD", "-m", "caveman: work in progress");
    git(source, ["update-ref", REF, wip]);
    const bundle = git(source, [
      "bundle",
      "create",
      "-q",
      "-",
      REF,
      "--not",
      "--remotes=origin",
      ...(last ? [last] : []),
    ]);
    return { wip, bundle };
  }

  /** The merged pack into `target`, as applyWip's script does: index it, then every prerequisite must be there. */
  function applyMerged(target: string, bundles: ReadonlyArray<Buffer>, wip: string) {
    const merged = mergeWipBundles(bundles)!;
    git(target, ["index-pack", "--stdin", "--fix-thin"], merged.pack);
    const checked = git(
      target,
      ["cat-file", "--batch-check"],
      Buffer.from(merged.prerequisites.map((id) => `${id}\n`).join("")),
    ).toString("utf8");
    const missing = checked.split("\n").filter((l) => l.endsWith(" missing"));
    if (missing.length === 0) git(target, ["update-ref", REF, wip]);
    return { merged, missing };
  }

  test("a chat's bundles of thirteen turns merge into one pack that brings the last turn's work in progress whole", () => {
    const { source, target } = world();
    const bundles: Array<Buffer> = [];
    let last: string | undefined;
    const big = path.join(source, "big.txt");
    const original = fs.readFileSync(big, "utf8");
    for (let turn = 1; turn <= 13; turn++) {
      // A little more of the big file each turn: its versions pack as deltas on the last bundle's (thin).
      fs.writeFileSync(
        big,
        original.replace(`line ${turn * 100} of`, `line ${turn * 100} changed in turn ${turn} of`),
      );
      fs.writeFileSync(path.join(source, `turn-${turn}.txt`), `turn ${turn}\n`);
      // The agent commits in turn 5; in turn 9 README goes back to what turn 2's bundle carried.
      if (turn === 2) fs.writeFileSync(path.join(source, "README.md"), "hi from turn 2\n");
      if (turn === 3) fs.writeFileSync(path.join(source, "README.md"), "hi from turn 3\n");
      if (turn === 9) fs.writeFileSync(path.join(source, "README.md"), "hi from turn 2\n");
      if (turn === 5) {
        git(source, ["add", "-A"]);
        git(source, ["commit", "-qm", "the agent's commit"]);
      }
      const made = copyTurn(source, last);
      bundles.push(made.bundle);
      last = made.wip;
    }
    // The bundles really are thin (deltas on objects the pack does not hold) for the merge to be worth checking.
    expect(bundles.every((b) => parseBundle(b) !== undefined)).toBe(true);
    expect(parseBundle(bundles[5]!)!.prerequisites.length).toBeGreaterThan(0);

    const { merged, missing } = applyMerged(target, bundles, last!);
    expect(missing).toEqual([]);
    expect(merged.tips.at(-1)).toBe(last);
    // Every object from the work in progress down to origin is there, and it is the source's very commit and tree.
    git(target, ["rev-list", "--objects", "--quiet", last!, "--not", "--remotes=origin"]);
    git(target, ["fsck", "--connectivity-only", "--no-dangling"]);
    expect(out(target, "rev-parse", `${last}^{tree}`)).toBe(
      out(source, "rev-parse", `${last}^{tree}`),
    );
    expect(out(target, "show", `${last}:README.md`)).toBe("hi from turn 2");
    expect(out(target, "show", `${last}:big.txt`)).toBe(fs.readFileSync(big, "utf8").trim());
    expect(out(target, "rev-parse", REF)).toBe(last);
  });

  test("a bundle built on a commit only the source has leaves that prerequisite missing, never a broken ref", () => {
    const { source, target } = world();
    // The source's origin/main names a commit GitHub never got (K9, a stale clone): its bundle builds on that commit,
    // which the target cannot have.
    git(source, ["commit", "-q", "--allow-empty", "-m", "a base only the source has"]);
    git(source, ["update-ref", "refs/remotes/origin/main", "HEAD"]);
    fs.writeFileSync(path.join(source, "work.txt"), "work\n");
    const made = copyTurn(source, undefined);
    const { missing } = applyMerged(target, [made.bundle], made.wip);
    expect(missing).toEqual([`${out(source, "rev-parse", "HEAD")} missing`]);
    expect(() => out(target, "rev-parse", "--verify", "--quiet", REF)).toThrow();
  });

  test("anything but a git bundle is not merged", () => {
    expect(mergeWipBundles([])).toBeUndefined();
    expect(mergeWipBundles([Buffer.from("# v9 git bundle\n\nPACK")])).toBeUndefined();
    expect(mergeWipBundles([Buffer.from("not a bundle")])).toBeUndefined();
    // A partial bundle (v3 with a filter) is not one this takes.
    expect(
      parseBundle(
        Buffer.from(
          "# v3 git bundle\n@filter=blob:none\n\nPACK\x00\x00\x00\x02\x00\x00\x00\x00" +
            "x".repeat(20),
        ),
      ),
    ).toBeUndefined();
  });
});
