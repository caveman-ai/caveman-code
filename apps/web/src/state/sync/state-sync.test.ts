import { budgetOf } from "../../components/LatencyOverlay.tsx";
import { chatLink } from "../../components/transcript/links.ts";
import { type CloudRuntime, type QueuedStart } from "../cloud.ts";
import { type WorkspaceView } from "../model.ts";
import { ChatFeed, type FeedState } from "./chat-feed.ts";
import { type ChatListSnapshot } from "./chat-list.ts";
import {
  chatWorkspace,
  formerRoot,
  liveRuntimes,
  mergeChats,
  noticeable,
  runtimeNow,
  type WhereView,
  whereOf,
} from "./chats-view.ts";
import { CloudError, cloudApi, cookieAuth, webPerson } from "./cloud-api.ts";
import { DesktopCloudToken, desktopPerson } from "./desktop-cloud.ts";
import { deviceHooks, registerDeviceHooks } from "./device-hooks.ts";
import {
  event,
  fakeCloud,
  fakeRuntimeClient,
  idbOrderedKv,
  runtime,
  summary,
  until,
} from "./fakes.test-support.ts";
import { SyncHub } from "./hub.ts";
import { LOCAL_SCOPE, memoryKv, personScope, scopedKv, type Kv } from "./kv.ts";
import {
  LatencyMeter,
  eventDelay,
  quantile,
  reportLatency,
  statusDelay,
  type LatencyReport,
} from "./latency.ts";
import { heldFeed, sourceLine } from "./lines.ts";
import { placedWorkspaceId, submittedMessageId } from "./message-id.ts";
import { cloudConnections, orderWithFirst, type CloudConnection } from "./model-connections.ts";
import { runtimeOutbox } from "./outbox.ts";
import { onlyPage, type Pages } from "./pages.ts";
import { windowPresence } from "./presence.ts";
import { UNSENT_MS } from "./sender.ts";
import { TranscriptCache } from "./transcript-cache.ts";
import { WakeHints } from "./wake.ts";
import {
  CLOUD_OFF_LINE,
  DOWNLOAD_URL,
  MAC_HERE_LINE,
  MAC_ONLY_LINE,
  SYNC_LINE,
  asCloudRuntime,
  canGetMacApp,
  chatPlaces,
  followed,
  freeWay,
  macHere,
  macNext,
  macSteps,
  quietHome,
  startCard,
  type MacAnswer,
  type MacHere,
  type WebWindow,
  waitLine,
  webSteps,
  webWindow,
} from "./web-window.ts";
import { type CallState, type ChatSummary, type CopyPage, type RuntimeState } from "./wire.ts";
import { type SessionEvent, type Workspace } from "@caveman-app/session-protocol";
import {
  ConnectionClosed,
  connect,
  type Client,
  type ConnectionState,
  type Outbox,
} from "@caveman-app/session-protocol/client";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("state/sync/chats-view", () => {
  const local = (
    id: string,
    session: string,
    over: Partial<WorkspaceView> = {},
  ): WorkspaceView => ({
    id,
    title: `Local ${id}`,
    repo: "app",
    repoRef: { path: "/src/app" },
    branch: "main",
    state: "completed",
    asleep: false,
    detail: null,
    engine: { id: "caveman", label: "Caveman" },
    computer: { kind: "this_mac", label: "This Mac" },
    parentId: null,
    sessionId: session,
    projectId: "p1",
    createdAt: "2026-10-21T10:00:00.000Z",
    updatedAt: "2026-10-21T11:00:00.000Z",
    unread: true,
    ...over,
  });
  const list = (chats: ChatSummary[], runtimes: RuntimeState[] = []): ChatListSnapshot => ({
    status: "live",
    chats: new Map(chats.map((c) => [c.session_id, c])),
    runtimes: new Map(runtimes.map((r) => [r.runtime_id, r])),
    seq: 9,
    ready: true,
  });
  const HOME = "rt-mac";

  test("a chat in both the Cloud list and this runtime's list is one row, where the person left it", () => {
    const rows = mergeChats(
      [local("w1", "s1"), local("w2", "s2")],
      list(
        [
          summary("s1", {
            workspace_id: "w1",
            runtime_id: HOME,
            where: { kind: "laptop", name: "Julius's MacBook" },
            head: 4,
            person: { seen_cursor: 4, pinned: false },
          }),
          summary("s3"),
        ],
        [runtime("rt-cloud-1")],
      ),
      HOME,
    );
    expect(rows.map((r) => r.id)).toEqual(["w1", "w2", "w-s3"]);
    expect(rows.filter((r) => r.sessionId === "s1")).toHaveLength(1);
    // Read on another device: read here too.
    expect(rows[0]!.unread).toBe(false);
    expect(rows[0]!.computer.kind).toBe("this_mac");
    expect(rows[0]!.synced?.remote).toBe(false);
    expect(rows[2]!.synced?.remote).toBe(true);
  });

  test("a chat the lid moved to a Cloud computer keeps its row and says where it runs now", () => {
    const rows = mergeChats(
      [local("w1", "s1", { state: "queued", asleep: true })],
      list(
        [
          summary("s1", {
            workspace_id: "w1",
            runtime_id: "rt-cloud-1",
            status: "working",
            head: 9,
          }),
        ],
        [runtime("rt-cloud-1")],
      ),
      HOME,
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: "w1",
      projectId: "p1",
      state: "working",
      asleep: false,
      computer: { kind: "caveman_cloud", label: "Cloud computer 1" },
    });
    expect(rows[0]!.synced).toMatchObject({
      remote: true,
      where: { kind: "cloud", runtimeId: "rt-cloud-1", online: true },
    });
  });

  test("chats on two Cloud computers and another Mac, with an asleep computer, map to rows", () => {
    const rows = mergeChats(
      [],
      list(
        [
          summary("a", {
            runtime_id: "rt-1",
            where: { kind: "cloud", name: "api-box" },
            status: "needs_you",
            needs_you: { kind: "approval", summary: "Run the migration?" },
          }),
          summary("b", { runtime_id: "rt-2", where: { kind: "cloud", name: "web-box" } }),
          summary("c", {
            runtime_id: "rt-laptop",
            where: { kind: "laptop", name: "Work MacBook" },
          }),
          summary("d", { kind: "chief" }),
          summary("e", { archived: true }),
        ],
        [
          runtime("rt-1"),
          runtime("rt-2", { online: false, computer_state: "suspended" }),
          runtime("rt-laptop", { kind: "laptop", online: false }),
        ],
      ),
      HOME,
    );
    expect(rows.map((r) => r.sessionId)).toEqual(["a", "b", "c"]);
    expect(rows[0]).toMatchObject({
      state: "needs_input",
      activity: { ask: { kind: "approval", prompt: "Run the migration?" } },
    });
    expect(rows[1]).toMatchObject({
      asleep: true,
      synced: { where: { kind: "cloud", online: false, asleep: true } },
    });
    expect(rows[2]).toMatchObject({
      computer: { kind: "laptop", label: "Work MacBook" },
      synced: { where: { online: false } },
    });
  });

  test("no Cloud list: this runtime's chats as they are", () => {
    const mine = [local("w1", "s1")];
    expect(mergeChats(mine, null, HOME)).toBe(mine);
  });

  test("a synced chat's pins, done and snooze are Cloud's, not the runtime's", () => {
    const rows = mergeChats(
      [
        local("w1", "s1", {
          inbox: {
            doneAt: null,
            snoozedUntil: null,
            snoozedAt: null,
            pinnedAt: "2026-10-20T00:00:00.000Z",
          },
        }),
      ],
      list([
        summary("s1", {
          workspace_id: "w1",
          runtime_id: HOME,
          person: { seen_cursor: 0, pinned: false, done_at: "2026-10-21T09:00:00.000Z" },
        }),
      ]),
      HOME,
    );
    expect(rows[0]!.inbox).toEqual({
      doneAt: "2026-10-21T09:00:00.000Z",
      snoozedUntil: null,
      snoozedAt: null,
      pinnedAt: null,
    });
  });

  test("a builder on a Cloud computer sits under its lead, wherever the lead runs", () => {
    const rows = mergeChats(
      [local("w-lead", "s-lead")],
      list([
        summary("s-b1", { kind: "builder", parent_session_id: "s-lead" }),
        summary("s-b2", { kind: "builder", parent_session_id: "s-cloud-lead" }),
        summary("s-cloud-lead", { workspace_id: "w-cloud-lead" }),
      ]),
      HOME,
    );
    expect(rows.find((r) => r.sessionId === "s-b1")?.parentId).toBe("w-lead");
    expect(rows.find((r) => r.sessionId === "s-b2")?.parentId).toBe("w-cloud-lead");
  });

  test("a chat the lid moved reads as Cloud says: the turn the move cut on this runtime does not make it Stopped", () => {
    const cut = {
      ask: null,
      turnStartedAt: null,
      lastOutcome: "interrupted" as const,
      turnEndedAt: null,
      todos: null,
      readyToBuild: false,
    };
    const rows = mergeChats(
      [local("w1", "s1", { activity: cut, unread: true })],
      list(
        [summary("s1", { workspace_id: "w1", runtime_id: "rt-cloud-1", status: "idle", head: 9 })],
        [runtime("rt-cloud-1")],
      ),
      HOME,
    );
    expect(rows[0]!.activity).toBeUndefined();
    // On this runtime still, its own last turn is its word.
    const here = mergeChats(
      [local("w1", "s1", { activity: cut })],
      list([summary("s1", { workspace_id: "w1", runtime_id: HOME, head: 9 })]),
      HOME,
    );
    expect(here[0]!.activity).toEqual(cut);
  });

  test("a chat on another Mac running mail from a chat here says whose it is, so only the asking chat tells the person", () => {
    const seen = noticeable(
      new Map(),
      list([
        summary("s-helper", { kind: "chat", status: "working", asked_by_session_id: "s-asker" }),
        summary("s-other", { kind: "chat" }),
      ]),
      HOME,
    );
    expect(seen.get("w-s-helper")?.asked_by_session_id).toBe("s-asker");
    expect(seen.get("w-s-other")).not.toHaveProperty("asked_by_session_id");
  });

  test("every chat on a Cloud computer reads as a workspace that keeps its lead, the same object until Cloud's word on it changes", () => {
    const lead = summary("s-lead", { workspace_id: "w-lead" });
    const builder = summary("s-b1", {
      workspace_id: "w-b1",
      kind: "builder",
      parent_session_id: "s-lead",
      status: "working",
    });
    const first = noticeable(new Map(), list([lead, builder]), HOME);
    expect(first.get("w-b1")?.parent_workspace_id).toBe("w-lead");
    expect(
      chatWorkspace(builder, whereOf(builder, new Map(), HOME), undefined, "w-lead")
        .parent_workspace_id,
    ).toBe("w-lead");
    // Another chat changed: this one's workspace is the one a pane already holds, so nothing that shows it re-renders.
    const again = noticeable(new Map(), list([lead, builder, summary("s-other")]), HOME);
    expect(again.get("w-b1")).toBe(first.get("w-b1"));
  });

  // markMovedAway's parked record: this Mac's worktree and the ports it allocated there stay on it.
  const parked: Workspace = {
    id: "w1",
    title: "Fix login",
    repo: { url: "https://github.com/acme/app" },
    base_ref: "main",
    branch: "fix-login",
    engine: "caveman",
    computer: { id: "this-mac", kind: "this_mac", label: "MacBook", status: "online" },
    session_id: "s1",
    status: "parked",
    root_path: "/Users/dev/.caveman/worktrees/app-fix-login",
    ports: { web: 4310 },
    project_id: "p1",
    created_at: "2026-10-21T10:00:00.000Z",
    updated_at: "2026-10-21T11:00:00.000Z",
  };
  const movedTo = () => [
    summary("s1", { workspace_id: "w1", runtime_id: "rt-cloud-1", status: "working" }),
    summary("s1", {
      workspace_id: "w1",
      runtime_id: "rt-studio",
      where: { kind: "laptop", name: "Studio" },
      status: "working",
    }),
  ];
  const moveRuntimes = new Map(
    [runtime("rt-cloud-1"), runtime("rt-studio", { kind: "laptop" })].map((r) => [r.runtime_id, r]),
  );

  test("a chat this Mac moved to another computer opens with none of this Mac's checkout paths or ports", () => {
    for (const chat of movedTo()) {
      const shown = chatWorkspace(chat, whereOf(chat, moveRuntimes, HOME), parked);
      expect(shown.computer.kind).not.toBe("this_mac");
      // Copy absolute path, the environment card's ports and the localhost server links read these: none is where it runs.
      expect(shown).not.toHaveProperty("root_path");
      expect(shown).not.toHaveProperty("ports");
      // The chat itself is the one this Mac knew.
      expect(shown).toMatchObject({
        id: "w1",
        branch: "fix-login",
        project_id: "p1",
        status: "working",
      });
    }
  });

  test("a chat this Mac moved to another computer still opens its earlier turns' files: this Mac's path reads relative to the chat's folder", () => {
    for (const chat of movedTo()) {
      const shown = chatWorkspace(chat, whereOf(chat, moveRuntimes, HOME), parked);
      // An answer from before the move links the file by this Mac's checkout; the moved branch has it at src/login.ts.
      expect(chatLink(`${parked.root_path}/src/login.ts#L12`, formerRoot(shown))).toEqual({
        kind: "file",
        path: "src/login.ts",
        line: 12,
      });
      expect(shown).not.toHaveProperty("root_path");
    }
    // Only a chat this Mac held has one: a chat Cloud's list alone knows, and a record of this runtime's own, have none.
    const elsewhere = movedTo()[0]!;
    expect(formerRoot(chatWorkspace(elsewhere, whereOf(elsewhere, moveRuntimes, HOME)))).toBeNull();
    expect(formerRoot(parked)).toBeNull();
  });

  test("a runtime Cloud has never heard from (last_seen_at null) is older word of its computer than one it has", () => {
    const heard = runtime("heard", {
      computer_id: "box",
      seq: 4,
      last_seen_at: "2026-11-16T11:00:00.000Z",
    });
    const never = runtime("never", { computer_id: "box", seq: 4, last_seen_at: null });
    expect(
      liveRuntimes(
        new Map([
          [never.runtime_id, never],
          [heard.runtime_id, heard],
        ]),
      ).get("box")?.runtime_id,
    ).toBe("heard");
    expect(
      liveRuntimes(
        new Map([
          [heard.runtime_id, heard],
          [never.runtime_id, never],
        ]),
      ).get("box")?.runtime_id,
    ).toBe("heard");
  });
});

describe("state/sync/cloud-api", () => {
  // Cloud's copy read over HTTP (cloudApi.events) as a chat's feed reads it, on a fetch that behaves as the platform's
  // does: an aborted request rejects, and its body stops with the abort's reason. A socket that died while a page was out
  // (the laptop slept, the Wi-Fi changed) never answers at all.

  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const auth = {
    base: "https://cloud.test",
    headers: async () => ({}),
    renew: async () => false,
    credentials: "omit" as const,
  };
  const page = (cursors: number[]): CopyPage => ({
    epoch: 1,
    events: cursors.map((cursor) => ({
      cursor,
      at: "2026-11-07T10:00:00.000Z",
      type: "message.delta",
      event: { type: "message.delta", payload: { text: `e${cursor}` } },
    })),
    through: cursors.at(-1) ?? 0,
    more: false,
  });

  /** The request went out on a socket that is gone: nothing ever comes back, until it is aborted. */
  const dead = (signal: AbortSignal | null | undefined) =>
    new Promise<Response>((_, reject) =>
      signal?.addEventListener("abort", () => reject(signal.reason), { once: true }),
    );

  /** An answer whose body arrives in `chunks`, each `after` ms after the one before; it stops there unless `end`. */
  const streamed = (
    signal: AbortSignal | null | undefined,
    chunks: ReadonlyArray<{ readonly after: number; readonly text: string }>,
    end: boolean,
  ) => {
    const encoder = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        let failed = false;
        signal?.addEventListener(
          "abort",
          () => ((failed = true), controller.error(signal.reason)),
          {
            once: true,
          },
        );
        let at = 0;
        for (const chunk of chunks)
          setTimeout(
            () => !failed && controller.enqueue(encoder.encode(chunk.text)),
            (at += chunk.after),
          );
        if (end) setTimeout(() => !failed && controller.close(), at);
      },
    });
    return new Response(body, { status: 200, headers: { "content-type": "application/json" } });
  };

  test("a copy read stuck on a dead socket gives way within a minute: the chat shows Cloud's copy instead of loading on", async () => {
    const asked: string[] = [];
    const fetchImpl = (async (url: string, init?: RequestInit) => {
      asked.push(url);
      return asked.length === 1
        ? dead(init?.signal)
        : new Response(JSON.stringify(page([1, 2])), { status: 200 });
    }) as typeof fetch;
    const api = cloudApi(auth, fetchImpl);
    const shown: number[] = [];
    const states: FeedState["kind"][] = [];
    const feed = new ChatFeed({
      sessionId: "s1",
      sink: {
        reset: () => void (shown.length = 0),
        apply: (e: SessionEvent) => void shown.push(e.cursor),
      },
      copy: (epoch, after) => api.events("s1", epoch, after),
      epochHint: () => 1,
      onState: (s) => states.push(s.kind),
    });
    // The chat's computer went to sleep: the hub reads Cloud's copy. That read went out on the dead socket.
    feed.use({ kind: "copy" });
    await vi.advanceTimersByTimeAsync(0);
    expect(asked).toHaveLength(1);
    // Cloud's list says the copy moved on: the feed asks again behind the read that is still out.
    feed.copyAdvanced();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(asked).toHaveLength(2);
    expect(shown).toEqual([1, 2]);
    expect(states.at(-1)).toBe("copy");
    feed.close();
  });

  test("a copy page whose body stops arriving mid-way fails within a minute, so the next read is not held behind it", async () => {
    const api = cloudApi(auth, (async (_url: string, init?: RequestInit) =>
      streamed(
        init?.signal,
        [{ after: 10, text: '{"epoch":1,"events":[' }],
        false,
      )) as typeof fetch);
    const read = api.events("s1", 1, 0).then(
      () => "answered",
      () => "failed",
    );
    await vi.advanceTimersByTimeAsync(60_000);
    expect(await Promise.race([read, Promise.resolve("still out")])).toBe("failed");
  });

  test("a large copy page that keeps arriving, however slowly, is read whole", async () => {
    const whole = JSON.stringify(page([1, 2, 3]));
    const thirds = [whole.slice(0, 40), whole.slice(40, 80), whole.slice(80)];
    // Each part comes well apart, the whole page taking longer than any one silence the read allows.
    const api = cloudApi(auth, (async (_url: string, init?: RequestInit) =>
      streamed(
        init?.signal,
        thirds.map((text) => ({ after: 20_000, text })),
        true,
      )) as typeof fetch);
    const read = api.events("s1", 1, 0);
    await vi.advanceTimersByTimeAsync(60_000);
    expect((await read).events.map((e) => e.cursor)).toEqual([1, 2, 3]);
  });
});

describe("state/sync/computer-update", () => {
  // Update now (panels/live/OlderImage.tsx) through Cloud's routes from every device: the web tab Cloud serves on its
  // session cookie, the desktop at Cloud's own origin on the bearer its runtime mints (DesktopCloudToken).

  const recording = (status: number, body: unknown) => {
    const seen: Array<{ url: string; init: RequestInit }> = [];
    const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
      seen.push({ url: String(url), init: init ?? {} });
      return new Response(JSON.stringify(body), { status });
    }) as typeof fetch;
    return { seen, fetchImpl };
  };

  test("on the desktop, Update now goes to Cloud's origin on the runtime's token, never a cookie", async () => {
    const client = {
      call: async () => ({
        token: "tok-1",
        expires_at: new Date(Date.now() + 3_600_000).toISOString(),
        api_url: "https://cloud.test",
        relay_url: "wss://cloud.test/relay/v1/runtimes",
      }),
    } as unknown as Client;
    const { seen, fetchImpl } = recording(200, { id: "c 1" });
    await cloudApi(new DesktopCloudToken(() => client).auth(), fetchImpl).update("c 1");
    expect(seen).toHaveLength(1);
    expect(seen[0]!.url).toBe("https://cloud.test/api/v1/code/computers/c%201/update");
    expect(seen[0]!.init.method).toBe("POST");
    expect(seen[0]!.init.credentials).toBe("omit");
    expect((seen[0]!.init.headers as Record<string, string>).authorization).toBe("Bearer tok-1");
  });

  test("on the web Cloud serves, Update now rides the session cookie with the CSRF header, and a refusal reads as Cloud wrote it", async () => {
    const ok = recording(200, {});
    await cloudApi(cookieAuth(ok.fetchImpl), ok.fetchImpl).update("c1");
    expect(ok.seen[0]!.url).toBe("/api/v1/code/computers/c1/update");
    expect(ok.seen[0]!.init.credentials).toBe("same-origin");
    expect((ok.seen[0]!.init.headers as Record<string, string>)["x-cave-csrf"]).toBe("1");
    expect(JSON.stringify(ok.seen[0]!.init.headers)).not.toMatch(/authorization/i);
    const refused = recording(409, {
      error: {
        code: "cave_code_computer_pinned",
        message: "This computer is pinned to its build.",
      },
    });
    const error = await cloudApi(cookieAuth(refused.fetchImpl), refused.fetchImpl)
      .update("c1")
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(CloudError);
    expect((error as CloudError).message).toBe("This computer is pinned to its build.");
  });
});

describe("state/sync/desktop-cloud", () => {
  const runtimeHanding = (tokens: Array<{ token: string; expires_at: string }>) => {
    const asked: string[] = [];
    const client = {
      call: async (method: string) => {
        asked.push(method);
        const next = tokens.shift();
        if (!next) throw new Error("not signed in");
        return {
          ...next,
          api_url: "https://cloud.test",
          relay_url: "wss://cloud.test/relay/v1/runtimes",
        };
      },
    } as unknown as Client;
    return { client, asked };
  };

  test("the desktop asks its runtime for a Cloud token once, and again only near its expiry", async () => {
    let now = Date.parse("2026-10-21T12:00:00.000Z");
    const { client, asked } = runtimeHanding([
      { token: "t1", expires_at: "2026-10-21T12:10:00.000Z" },
      { token: "t2", expires_at: "2026-10-21T13:00:00.000Z" },
    ]);
    const tokens = new DesktopCloudToken(
      () => client,
      () => now,
    );
    expect(tokens.endpoint("rt-1")).toBeNull(); // no relay URL before the first token
    await Promise.all([tokens.get(), tokens.get()]);
    expect(asked).toEqual(["cloud.client_token"]);
    now += 9.5 * 60_000; // within a minute of expiring
    expect((await tokens.get()).token).toBe("t2");
    const endpoint = tokens.endpoint("rt 1")!;
    expect(endpoint.url).toBe("wss://cloud.test/relay/v1/runtimes/rt%201");
    expect(await (endpoint.token as () => Promise<string>)()).toBe("t2");
  });

  test("Cloud's chat routes go to Cloud's origin with the bearer, never a cookie, and a 401 asks for a new token", async () => {
    const { client } = runtimeHanding([
      { token: "old", expires_at: "2026-10-21T13:00:00.000Z" },
      { token: "new", expires_at: "2026-10-21T13:00:00.000Z" },
    ]);
    const tokens = new DesktopCloudToken(
      () => client,
      () => Date.parse("2026-10-21T12:00:00.000Z"),
    );
    const seen: Array<{
      url: string;
      auth: string | undefined;
      credentials: RequestCredentials | undefined;
    }> = [];
    const fetchImpl = (async (url: string, init: RequestInit) => {
      const auth = (init.headers as Record<string, string>).authorization;
      seen.push({ url, auth, credentials: init.credentials });
      return auth === "Bearer new"
        ? Response.json({ chats: [], runtimes: [], seq: 3 })
        : new Response("", { status: 401 });
    }) as typeof fetch;
    const api = cloudApi(tokens.auth(), fetchImpl);
    await expect(api.list()).resolves.toEqual({ chats: [], runtimes: [], seq: 3 });
    expect(seen).toEqual([
      {
        url: "https://cloud.test/api/v1/code/chats?archived=false",
        auth: "Bearer old",
        credentials: "omit",
      },
      {
        url: "https://cloud.test/api/v1/code/chats?archived=false",
        auth: "Bearer new",
        credentials: "omit",
      },
    ]);
  });
});

describe("state/sync/hub-teardown", () => {
  function gate() {
    const entered = Promise.withResolvers<void>();
    const released = Promise.withResolvers<void>();
    return {
      entered: entered.promise,
      release: () => released.resolve(),
      wait: () => (entered.resolve(), released.promise),
    };
  }

  function localHub(kv: Kv, home = fakeRuntimeClient()) {
    const hub = new SyncHub({
      pages: onlyPage(),
      api: null,
      kv,
      home: () => ({ runtimeId: "rt", client: home.client }),
      endpoint: () => null,
    });
    hub.start();
    return { hub, home };
  }

  test("stopping waits for an accepted append before the next fixture clears the device store", async () => {
    const device = memoryKv();
    const held = gate();
    let hold = true;
    const kv: Kv = {
      ...device,
      get: async <T>(key: string) => {
        const value = await device.get<T>(key);
        if (key === `${LOCAL_SCOPE}tx/index` && hold) {
          hold = false;
          await held.wait();
        }
        return value;
      },
    };
    const { hub } = localHub(kv);
    const oldCache = hub.cache;
    const writing = oldCache.append("s1", 1, [event("s1", 1)]);
    await held.entered;
    let stopped = false;
    const stopping = Promise.resolve(hub.stop()).then(() => {
      stopped = true;
    });
    const nextFixture = stopping.then(() => device.clear(""));
    try {
      await Promise.resolve();
      expect(stopped, "stop must not finish while an accepted append can still write").toBe(false);
    } finally {
      held.release();
      await Promise.all([writing, nextFixture]);
      await hub.stop();
    }
    const nextCache = new TranscriptCache(scopedKv(device, LOCAL_SCOPE));
    expect(await nextCache.load("s1")).toBeNull();
    await oldCache.append("s1", 1, [event("s1", 1), event("s1", 2)]);
    await hub.store().put("late", "old fixture");
    expect(await nextCache.load("s1")).toBeNull();
    expect(await device.get(`${LOCAL_SCOPE}late`)).toBeUndefined();
  });

  test("stop persists the feed's final events so an offline reopen paints the complete transcript", async () => {
    const device = memoryKv();
    const { hub, home } = localHub(device);
    home.append("s1");
    const shown: number[] = [];
    const feed = hub.openFeed(
      "s1",
      { reset: () => undefined, apply: (e) => void shown.push(e.cursor) },
      () => undefined,
    );
    try {
      await until(() => feed.current().kind === "live");
      await feed.writeCache();
      home.append("s1");
      expect(shown).toEqual([1, 2]);
      await hub.stop();
      expect(
        (await new TranscriptCache(scopedKv(device, LOCAL_SCOPE)).load("s1"))?.events.map(
          (e) => e.cursor,
        ),
      ).toEqual([1, 2]);
    } finally {
      await hub.stop();
    }
  });

  test("a prefetch answered after stop cannot write into a later fixture", async () => {
    const device = memoryKv();
    const cloud = fakeCloud();
    cloud.put(summary("s1", { synced_through: 1 }));
    cloud.copy("s1", 1, [event("s1", 1)]);
    const held = gate();
    const hub = new SyncHub({
      pages: onlyPage(),
      api: {
        ...cloud.api,
        events: async (...args) => (await held.wait(), cloud.api.events(...args)),
      },
      kv: device,
      home: () => ({ runtimeId: null, client: null }),
      endpoint: () => null,
    });
    hub.start();
    await until(() => hub.summary("s1") !== undefined);
    const fetching = hub.prefetchTails();
    await held.entered;
    try {
      await hub.stop();
      await device.clear("");
    } finally {
      held.release();
      await fetching;
      await hub.stop();
    }
    expect([...device.data.keys()]).toEqual([]);
  });

  test("stop waits for writes already delegated to the scoped store and leaves them persisted", async () => {
    const device = memoryKv();
    const held = gate();
    const { hub } = localHub({
      ...device,
      put: async (key, value) => {
        await held.wait();
        await device.put(key, value);
      },
    });
    const store = hub.store();
    const writing = store.put("pending", "kept");
    await held.entered;
    let stopped = false;
    const stopping = hub.stop().then(() => {
      stopped = true;
    });
    try {
      // A cache operation is not needed for this write: the scoped store owns its completion.
      await hub.cache.close();
      expect(stopped).toBe(false);
    } finally {
      held.release();
      await Promise.all([writing, stopping]);
    }
    expect(await device.get(`${LOCAL_SCOPE}pending`)).toBe("kept");
    await store.delete("pending");
    expect(await device.get(`${LOCAL_SCOPE}pending`)).toBe("kept");
  });

  test("a synchronous StrictMode stop/start keeps accepting final transcript events", async () => {
    const device = memoryKv();
    const { hub, home } = localHub(device);
    const firstCache = hub.cache;
    const stopping = hub.stop();
    hub.start();
    await stopping;
    expect(hub.cache).toBe(firstCache);
    home.append("s1");
    const feed = hub.openFeed(
      "s1",
      { reset: () => undefined, apply: () => undefined },
      () => undefined,
    );
    try {
      await until(() => feed.current().kind === "live");
    } finally {
      await hub.stop();
    }
    expect(
      (await new TranscriptCache(scopedKv(device, LOCAL_SCOPE)).load("s1"))?.events.map(
        (e) => e.cursor,
      ),
    ).toEqual([1]);
  });

  test("a restart during shutdown waits for the previous append before reading and extending it", async () => {
    const device = memoryKv();
    const held = gate();
    let hold = true;
    const { hub } = localHub({
      ...device,
      get: async <T>(key: string) => {
        const value = await device.get<T>(key);
        if (hold && key === `${LOCAL_SCOPE}tx/index`) {
          hold = false;
          await held.wait();
        }
        return value;
      },
    });
    const writing = hub.cache.append("s1", 1, [event("s1", 1)]);
    await held.entered;
    const stopping = hub.stop();
    await Promise.resolve(); // Shutdown has started; unlike the synchronous StrictMode replay.
    hub.start();
    const extending = hub.cache.append("s1", 1, [event("s1", 2)]);
    held.release();
    try {
      await Promise.all([writing, stopping, extending]);
      expect((await hub.cache.load("s1"))?.events.map((e) => e.cursor)).toEqual([1, 2]);
    } finally {
      await hub.stop();
    }
  });

  test("a cached read completing after its feed closed never paints into the old sink", async () => {
    const device = memoryKv();
    const held = gate();
    const { hub } = localHub(device);
    await hub.cache.append("s1", 1, [event("s1", 1)]);
    const load = hub.cache.load.bind(hub.cache);
    hub.cache.load = async (session) => {
      const cached = await load(session);
      await held.wait();
      return cached;
    };
    const shown: number[] = [];
    hub.openFeed(
      "s1",
      { reset: () => undefined, apply: (e) => void shown.push(e.cursor) },
      () => undefined,
    );
    await held.entered;
    const stopping = hub.stop();
    held.release();
    await stopping;
    expect(shown).toEqual([]);
  });

  test("sign-in and sign-out callbacks after stop cannot open a new writable scope", async () => {
    const device = memoryKv();
    const { hub } = localHub(device);
    await hub.stop();
    const cache = hub.cache;
    const store = hub.store();
    hub.useCloud(fakeCloud().api, "late-sign-in");
    await hub.signedOut();
    expect(hub.cache).toBe(cache);
    expect(hub.store()).toBe(store);
    await hub.cache.append("s1", 1, [event("s1", 1)]);
    expect([...device.data.keys()]).toEqual([]);
  });

  test("wiping a scope waits for a delegated write before clearing it", async () => {
    const device = memoryKv();
    const held = gate();
    const store = scopedKv(
      {
        ...device,
        put: async (key, value) => {
          await held.wait();
          await device.put(key, value);
        },
      },
      LOCAL_SCOPE,
    );
    const writing = store.put("secret", "old person");
    await held.entered;
    const wiping = store.wipe();
    held.release();
    await Promise.all([writing, wiping]);
    expect([...device.data.keys()]).toEqual([]);
  });

  test("signing the same person back in waits for the old wipe before keeping a new call", async () => {
    const device = memoryKv();
    const held = gate();
    const cloud = fakeCloud();
    const { hub } = localHub({
      ...device,
      put: async (key, value) => {
        if (key === `${personScope("alice")}outbox/cloud/old`) await held.wait();
        await device.put(key, value);
      },
    });
    hub.useCloud(cloud.api, "alice");
    const oldWrite = hub.store().put("outbox/cloud/old", { request_id: "old" });
    await held.entered;
    const wiping = hub.signedOut();
    hub.useCloud(cloud.api, "alice");
    const keeping = hub.store().put("outbox/cloud/new", { request_id: "new" });
    held.release();
    try {
      await Promise.all([oldWrite, wiping, keeping]);
      expect(await hub.store().get("outbox/cloud/new")).toEqual({ request_id: "new" });
      expect(await hub.store().get("outbox/cloud/old")).toBeUndefined();
    } finally {
      await hub.stop();
    }
  });

  test("stop includes a sign-out clear still in flight even when the new scope has no work", async () => {
    const device = memoryKv();
    const held = gate();
    const { hub } = localHub({
      ...device,
      clear: async (prefix) => {
        if (prefix === personScope("alice")) await held.wait();
        await device.clear(prefix);
      },
    });
    hub.useCloud(fakeCloud().api, "alice");
    const wiping = hub.signedOut();
    await held.entered;
    let stopped = false;
    const stopping = hub.stop().then(() => {
      stopped = true;
    });
    try {
      // Drain this task's microtasks while the real clear remains explicitly blocked.
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(stopped).toBe(false);
    } finally {
      held.release();
      await Promise.all([wiping, stopping]);
    }
  });

  test("a queued chat loaded before start is restored instead of discarded", async () => {
    const device = memoryKv();
    const cloud = fakeCloud();
    const start: QueuedStart = {
      session_id: "s-new",
      workspace_id: "w-new",
      call: {
        id: "call-start",
        request_id: "req-1",
        method: "workspace.create",
        status: "queued",
        created_at: "2026-11-13T12:00:00.000Z",
      },
      start: {
        computer_id: "box",
        workspace_id: "placed",
        repo: "acme/api",
        engine: "caveman",
        task: "Keep this queued chat",
        request_id: "req-1",
        with_task: true,
      },
    };
    cloud.startCall(start.session_id, start.call);
    await device.put(`${personScope("alice")}chats/starts`, [start]);
    const hub = new SyncHub({
      pages: onlyPage(),
      api: cloud.api,
      person: "alice",
      kv: device,
      home: () => ({ runtimeId: null, client: null }),
      endpoint: () => null,
    });
    try {
      // startOf is populated before showStart finishes hashing and publishes the restored chat.
      await until(() => hub.summary("s-new")?.workspace_id === "w-new");
      hub.start();
      expect(hub.startOf("s-new")).toMatchObject(start);
      expect(hub.summary("s-new")?.workspace_id).toBe("w-new");
    } finally {
      await hub.stop();
    }
  });
});

describe("state/sync/hub", () => {
  /** The device's store as IndexedDB applies it (each read and write a moment later, in the order made). */
  const deviceStore = () => idbOrderedKv(memoryKv());

  const hubs: SyncHub[] = [];
  afterEach(() => {
    for (const h of hubs.splice(0)) h.stop();
  });

  /** A window: This Mac's runtime as its own, Cloud's list, and fake runtimes behind the pool. */
  const windowOn = (
    cloud: ReturnType<typeof fakeCloud>,
    runtimes: Record<string, ReturnType<typeof fakeRuntimeClient>>,
    home = fakeRuntimeClient(),
  ) => {
    const opened: string[] = [];
    const hub = new SyncHub({
      pages: onlyPage(),
      api: cloud.api,
      kv: deviceStore(),
      home: () => ({ runtimeId: "rt-mac", client: home.client }),
      endpoint: (id) => ({ url: `wss://relay.test/${id}`, token: "t" }),
      connect: ((url: string, _token: unknown, onState?: (s: ConnectionState) => void) => {
        const id = url.split("/").pop()!;
        opened.push(id);
        queueMicrotask(() => onState?.("open"));
        return runtimes[id]!.client;
      }) as never,
    });
    hubs.push(hub);
    hub.start();
    return { hub, home, opened };
  };
  const view = () => {
    const shown: number[] = [];
    return {
      shown,
      sink: {
        reset: () => void (shown.length = 0),
        apply: (e: SessionEvent) => void shown.push(e.cursor),
      },
    };
  };

  test("a chat that moves from This Mac to a Cloud computer keeps its view: no reload, no duplicate, no gap", async () => {
    const cloud = fakeCloud();
    const box = fakeRuntimeClient();
    cloud.runtime(runtime("rt-box"));
    cloud.put(
      summary("s1", { runtime_id: "rt-mac", where: { kind: "laptop", name: "Julius's MacBook" } }),
    );
    const { hub, home, opened } = windowOn(cloud, { "rt-box": box });
    for (let i = 0; i < 3; i++) home.append("s1");
    await until(() => hub.summary("s1") !== undefined);
    const v = view();
    const states: string[] = [];
    hub.openFeed("s1", v.sink, (s) => states.push(s.kind));
    await until(() => v.shown.length === 3);
    expect(opened).toEqual([]); // This Mac's own chat: no pooled connection

    // The lid moves it: the box adopted cursors 1..3 (same epoch here) and goes on.
    box.journal("s1").events = home.journal("s1").events.slice();
    box.append("s1");
    box.append("s1");
    cloud.put(
      summary("s1", {
        runtime_id: "rt-box",
        where: { kind: "cloud", name: "api-box" },
        status: "working",
      }),
    );
    await until(() => v.shown.length === 5);
    expect(v.shown).toEqual([1, 2, 3, 4, 5]);
    expect(opened).toEqual(["rt-box"]);
    expect(box.attaches.at(-1)).toMatchObject({ session: "s1", cursor: 3 });
    expect(hub.elsewhere("s1")).toBe(true);
  });

  test("a Cloud computer that falls asleep: the view reads Cloud's copy, then the computer again when it wakes", async () => {
    const cloud = fakeCloud();
    const box = fakeRuntimeClient();
    cloud.runtime(runtime("rt-box"));
    cloud.put(summary("s1", { runtime_id: "rt-box" }));
    const { hub } = windowOn(cloud, { "rt-box": box });
    for (let i = 0; i < 4; i++) box.append("s1");
    await until(() => hub.summary("s1") !== undefined);
    const v = view();
    const states: string[] = [];
    hub.openFeed("s1", v.sink, (s) => states.push(s.kind));
    await until(() => v.shown.length === 4);

    box.append("s1");
    cloud.copy("s1", 1, box.journal("s1").events.slice());
    cloud.runtime(runtime("rt-box", { online: false, computer_state: "suspended" }));
    await until(() => states.at(-1) === "copy");
    expect(v.shown).toEqual([1, 2, 3, 4, 5]);
    expect(box.active()).toBe(0); // no socket held on a sleeping computer

    box.append("s1");
    cloud.runtime(runtime("rt-box", { online: true, computer_state: "running" }));
    await until(() => v.shown.length === 6 && states.at(-1) === "live");
    expect(v.shown).toEqual([1, 2, 3, 4, 5, 6]);
  });

  test("a send to a sleeping computer's chat is queued in Cloud and shows as queued", async () => {
    const cloud = fakeCloud();
    cloud.runtime(runtime("rt-box", { online: false, computer_state: "suspended" }));
    cloud.put(summary("s1", { runtime_id: "rt-box" }));
    const { hub } = windowOn(cloud, {});
    await until(() => hub.summary("s1") !== undefined);
    const client = hub.clientFor("s1");
    const result = await client.call("turn.submit", {
      request_id: "r1",
      session_id: "s1",
      kind: "followup",
      input: { text: "hi" },
    });
    // The composer's echo stays: the transcript shows it, dimmed, with where it waits.
    expect(result).toMatchObject({ disposition: "started" });
    expect(hub.queuedCalls("s1")[0]).toMatchObject({
      call: { status: "queued" },
      text: "hi",
      line: "Queued · waking Cloud computer 1",
      itemId: await submittedMessageId("s1", "r1"),
    });
    expect(cloud.posted).toEqual([{ session: "s1", request_id: "r1", method: "turn.submit" }]);
    // Anything else needs the computer, and says so.
    await expect(client.call("queue.list", { session_id: "s1" })).rejects.toThrow(
      "Cloud is asleep. This works once it's awake.",
    );
    // It ran there: Cloud's list says done, the line goes.
    cloud.put(
      summary("s1", {
        runtime_id: "rt-box",
        calls: [
          {
            id: "call-1",
            request_id: "r1",
            method: "turn.submit",
            status: "done",
            created_at: "2026-10-21T12:00:00.000Z",
          },
        ],
      }),
    );
    await until(() => hub.queuedCalls("s1").length === 0);
  });

  test("a stop queued for a sleeping computer leaves the line above the composer once it ran: Cloud's list just stops listing it", async () => {
    const cloud = fakeCloud();
    cloud.runtime(runtime("rt-box", { online: false, computer_state: "suspended" }));
    cloud.put(summary("s1", { runtime_id: "rt-box" }));
    const { hub } = windowOn(cloud, {});
    await until(() => hub.summary("s1") !== undefined);
    await hub.clientFor("s1").call("turn.interrupt", { request_id: "r1", session_id: "s1" });
    // Cloud's list carries a chat's open calls only: queued or delivered.
    const call: CallState = {
      id: "call-1",
      request_id: "r1",
      method: "turn.interrupt",
      status: "queued",
      created_at: "2026-10-21T12:00:00.000Z",
    };
    cloud.put(summary("s1", { runtime_id: "rt-box", calls: [call] }));
    await until(() => hub.summary("s1")?.calls.length === 1);
    expect(hub.queuedCalls("s1")).toMatchObject([
      { call: { status: "queued" }, line: "Queued · waking Cloud computer 1" },
    ]);
    // The computer woke, ran it and slept again: the list has no word of it any more.
    cloud.ran("s1", "r1");
    cloud.put(summary("s1", { runtime_id: "rt-box", calls: [] }));
    await until(() => hub.summary("s1")?.calls.length === 0);
    expect(hub.queuedCalls("s1")).toEqual([]);
  });

  test("a call that ran before this window read a list carrying it leaves its line too; one Cloud has not listed yet stays", async () => {
    const cloud = fakeCloud();
    cloud.runtime(runtime("rt-box", { online: false, computer_state: "suspended" }));
    cloud.put(summary("s1", { runtime_id: "rt-box" }));
    const asked = vi.spyOn(cloud.api, "callState");
    const { hub } = windowOn(cloud, {});
    await until(() => hub.summary("s1") !== undefined);
    await hub.clientFor("s1").call("turn.interrupt", { request_id: "r1", session_id: "s1" });
    // Cloud handed it over and the computer ran it before the list said anything of it: the next summary has no word of it.
    cloud.ran("s1", "r1");
    cloud.put(summary("s1", { runtime_id: "rt-box", title: "Ran" }));
    await until(() => hub.summary("s1")?.title === "Ran");
    await until(() => hub.queuedCalls("s1").length === 0).catch(() => undefined);
    expect(hub.queuedCalls("s1")).toEqual([]);
    // A summary Cloud wrote before it queued the next call does not list that one either, though Cloud holds it.
    await hub.clientFor("s1").call("turn.interrupt", { request_id: "r2", session_id: "s1" });
    cloud.put(summary("s1", { runtime_id: "rt-box", title: "Written before r2" }));
    await until(() => asked.mock.calls.some(([, requestId]) => requestId === "r2"));
    await Promise.all(asked.mock.results.map((r) => r.value));
    await new Promise((r) => setTimeout(r, 0));
    expect(hub.queuedCalls("s1")).toMatchObject([
      { call: { request_id: "r2", status: "queued" }, line: "Queued · waking Cloud computer 1" },
    ]);
  });

  test("a send to a reachable computer's chat goes over the relay, not through Cloud", async () => {
    const cloud = fakeCloud();
    const box = fakeRuntimeClient();
    cloud.runtime(runtime("rt-box"));
    cloud.put(summary("s1", { runtime_id: "rt-box" }));
    const { hub, opened } = windowOn(cloud, { "rt-box": box });
    await until(() => hub.summary("s1") !== undefined);
    await hub.clientFor("s1").call("turn.submit", {
      request_id: "r1",
      session_id: "s1",
      kind: "followup",
      input: { text: "hi" },
    });
    expect(box.calls.map((c) => c.method)).toEqual(["turn.submit"]);
    expect(cloud.posted).toEqual([]);
    expect(opened).toEqual(["rt-box"]);
  });

  test("on the web, the tab's own Mac asleep: its chats read from Cloud's copy and sends queue in Cloud", async () => {
    const cloud = fakeCloud();
    const mac = fakeRuntimeClient();
    cloud.runtime(runtime("rt-mac", { kind: "laptop", online: false }));
    cloud.put(
      summary("s1", { runtime_id: "rt-mac", where: { kind: "laptop", name: "Julius's MacBook" } }),
    );
    cloud.copy(
      "s1",
      1,
      [1, 2].map(() => mac.append("s1")),
    );
    const hub = new SyncHub({
      pages: onlyPage(),
      api: cloud.api,
      kv: deviceStore(),
      home: () => ({ runtimeId: "rt-mac", client: mac.client }),
      endpoint: () => null,
      homeLocal: false,
    });
    hubs.push(hub);
    hub.start();
    await until(() => hub.summary("s1") !== undefined);
    const v = view();
    const states: string[] = [];
    hub.openFeed("s1", v.sink, (s) => states.push(s.kind));
    await until(() => states.at(-1) === "copy" && v.shown.length === 2);
    expect(mac.attaches).toEqual([]);
    expect(hub.routeFor("s1")).toEqual({ via: "cloud" });
  });

  test("a queued send's line follows Cloud: waiting for the Mac, then delivered", async () => {
    const cloud = fakeCloud();
    cloud.runtime(runtime("rt-mac", { kind: "laptop", online: false }));
    cloud.put(
      summary("s1", { runtime_id: "rt-mac", where: { kind: "laptop", name: "Julius's MacBook" } }),
    );
    const { hub } = windowOn(cloud, {});
    await until(() => hub.summary("s1") !== undefined);
    await hub.clientFor("s1").call("turn.submit", {
      request_id: "r1",
      session_id: "s1",
      kind: "followup",
      input: { text: "hi" },
    });
    const at = "2026-10-21T12:00:00.000Z";
    cloud.put(
      summary("s1", {
        runtime_id: "rt-mac",
        where: { kind: "laptop", name: "Julius's MacBook" },
        calls: [
          {
            id: "call-1",
            request_id: "r1",
            method: "turn.submit",
            status: "queued",
            created_at: at,
            waiting: { reason: "laptop_asleep" },
          },
        ],
      }),
    );
    await until(() => hub.queuedCalls("s1")[0]?.line === "Waiting for Julius's MacBook");
    // Cloud moved it to a Cloud computer and delivered it there.
    cloud.put(
      summary("s1", {
        runtime_id: "rt-box",
        where: { kind: "cloud", name: "api-box" },
        calls: [
          {
            id: "call-1",
            request_id: "r1",
            method: "turn.submit",
            status: "delivered",
            created_at: at,
          },
        ],
      }),
    );
    await until(() => hub.queuedCalls("s1")[0]?.line === "Delivered · api-box");
  });

  test("a web tab's own Mac that Cloud says is asleep: its chats go through the hub; on the desktop they never do", async () => {
    const cloud = fakeCloud();
    cloud.runtime(runtime("rt-mac", { kind: "laptop", online: false }));
    cloud.put(
      summary("s1", { runtime_id: "rt-mac", where: { kind: "laptop", name: "Julius's MacBook" } }),
    );
    const mac = fakeRuntimeClient();
    const web = new SyncHub({
      pages: onlyPage(),
      api: cloud.api,
      kv: deviceStore(),
      home: () => ({ runtimeId: "rt-mac", client: mac.client }),
      endpoint: () => null,
      homeLocal: false,
    });
    const desktop = new SyncHub({
      pages: onlyPage(),
      api: cloud.api,
      kv: deviceStore(),
      home: () => ({ runtimeId: "rt-mac", client: mac.client }),
      endpoint: () => null,
      homeLocal: true,
    });
    hubs.push(web, desktop);
    web.start();
    desktop.start();
    await until(() => web.summary("s1") !== undefined && desktop.summary("s1") !== undefined);
    expect(web.throughHub("s1")).toBe(true);
    expect(desktop.throughHub("s1")).toBe(false);
    cloud.runtime(runtime("rt-mac", { kind: "laptop", online: true }));
    await until(() => web.list?.get().runtimes.get("rt-mac")?.online === true);
    expect(web.throughHub("s1")).toBe(false);
  });

  // ------------------------------------------------------------ F-1: the device store is one person's

  test("one device, two people: the next person never sees the last one's list, transcripts or waiting calls; sign-out wipes them", async () => {
    const kv = deviceStore();
    const deviceOf = (person: string, cloud: ReturnType<typeof fakeCloud>) => {
      const hub = new SyncHub({
        pages: onlyPage(),
        api: null,
        kv,
        home: () => ({ runtimeId: null, client: null }),
        endpoint: () => null,
      });
      hubs.push(hub);
      hub.start();
      hub.useCloud(cloud.api, person);
      return hub;
    };
    // Alice: a chat, its transcript cached, and a send Cloud has not confirmed (Cloud went down) waiting on the device.
    const alice = fakeCloud();
    alice.runtime(runtime("rt-a", { online: false }));
    for (let i = 1; i <= 5; i++)
      alice.put(
        summary("alice-chat", { runtime_id: "rt-a", title: "Alice's secret plan", head: i }),
      );
    const a = deviceOf("org-1:alice", alice);
    await until(() => a.summary("alice-chat") !== undefined);
    await a.list!.flush();
    await a.cache.append(
      "alice-chat",
      1,
      [1, 2].map(
        (c) =>
          ({
            session_id: "alice-chat",
            cursor: c,
            at: "2026-10-21T12:00:00.000Z",
            type: "message.delta",
            payload: { text: "secret" },
          }) as SessionEvent,
      ),
    );
    alice.setDown(true);
    void a
      .clientFor("alice-chat")
      .call("turn.submit", {
        request_id: "ra",
        session_id: "alice-chat",
        kind: "followup",
        input: { text: "ship it" },
      })
      .catch(() => undefined);
    await until(() => [...kv.data.keys()].some((k) => k.includes("outbox/cloud/ra")));
    a.stop();

    // Bob on the same device, before and after his list arrives: nothing of Alice's, his stream from his own seq.
    const bob = fakeCloud();
    bob.put(summary("bob-chat", { title: "Bob's chat" }));
    let release = () => undefined as void;
    const listed = new Promise<void>((r) => (release = r));
    const bobApi = { ...bob.api, list: async () => (await listed, bob.api.list()) };
    const b = deviceOf("org-1:bob", { ...bob, api: bobApi });
    await new Promise((r) => setTimeout(r, 30));
    expect([...b.list!.get().chats.keys()]).toEqual([]);
    release();
    await until(() => b.summary("bob-chat") !== undefined);
    expect([...b.list!.get().chats.keys()]).toEqual(["bob-chat"]);
    expect(bob.streamAfters[0]).toBe(bob.seq());
    expect(await b.cache.load("alice-chat")).toBeNull();
    await new Promise((r) => setTimeout(r, 30));
    expect(bob.posted).toEqual([]);

    // Alice again: hers is still hers. Then she signs out, and nothing of hers is left on the device.
    await b.list!.flush();
    b.stop();
    alice.setDown(false);
    const again = deviceOf("org-1:alice", alice);
    await until(() => again.summary("alice-chat") !== undefined);
    expect((await again.cache.load("alice-chat"))?.events).toHaveLength(2);
    const hers = again.cache;
    await again.signedOut();
    expect(again.hasCloud()).toBe(false);
    // A write still in flight from before lands nowhere.
    await hers.append(
      "alice-chat",
      1,
      [3].map(
        (c) =>
          ({
            session_id: "alice-chat",
            cursor: c,
            at: "2026-10-21T12:00:00.000Z",
            type: "message.delta",
            payload: { text: "late" },
          }) as SessionEvent,
      ),
    );
    expect(
      [...kv.data.keys()].filter((k) => k.includes(encodeURIComponent("org-1:alice"))),
    ).toEqual([]);
    expect([...kv.data.keys()].some((k) => k.includes(encodeURIComponent("org-1:bob")))).toBe(true);
  });

  test("signing out closes the person's sender: it takes over nothing more from their outbox", async () => {
    const cloud = fakeCloud();
    let watching = 0;
    const pages: Pages = { ...onlyPage(), onGone: () => (watching++, () => void watching--) };
    const hub = new SyncHub({
      pages,
      api: cloud.api,
      kv: deviceStore(),
      home: () => ({ runtimeId: null, client: null }),
      endpoint: () => null,
    });
    hubs.push(hub);
    expect(watching).toBe(1);
    await hub.signedOut();
    expect(watching).toBe(0);
  });

  test("a device store from before scopes is dropped: nobody can say whose it was", async () => {
    const kv = deviceStore();
    await kv.put("chats/list", { chats: [summary("old")], runtimes: [], seq: 9 });
    await kv.put("tx/index", { old: { epoch: 1, through: 1, bytes: 1, used_at: 1 } });
    await kv.put("outbox/cloud/r1", { request_id: "r1" });
    const cloud = fakeCloud();
    const hub = new SyncHub({
      pages: onlyPage(),
      api: cloud.api,
      person: "org-1:bob",
      kv,
      home: () => ({ runtimeId: null, client: null }),
      endpoint: () => null,
    });
    hubs.push(hub);
    hub.start();
    await until(() => hub.list!.get().ready);
    expect(hub.summary("old")).toBeUndefined();
    await until(() => ![...kv.data.keys()].some((k) => /^(chats|tx|outbox)\//.test(k)));
  });

  test("who is signed in: the web asks Cloud on its cookie (renewed once); the desktop reads its runtime's enrollment", async () => {
    const answers: Array<[number, unknown]> = [
      [200, { user: { id: "u-1", organization_id: "org-1", email: "a@x.dev" } }],
    ];
    const fetchFake = (async (url: string) => {
      if (url === "/api/v1/auth/refresh") return new Response(null, { status: 401 });
      const [status, body] = answers.shift()!;
      return new Response(JSON.stringify(body), { status });
    }) as typeof fetch;
    expect(await webPerson(fetchFake)).toBe("org-1:u-1");
    answers.push([401, {}]);
    expect(await webPerson(fetchFake)).toBeNull();
    answers.push([503, {}]);
    await expect(webPerson(fetchFake)).rejects.toThrow("503");
    expect(desktopPerson({ cloud_url: "https://cloud.test", runtime_id: "rt-1" })).toBe(
      "https://cloud.test rt-1",
    );
    expect(desktopPerson({ cloud_url: "https://cloud.test" })).toBeNull();
  });

  // ------------------------------------------------------------ X-3: a send never waits on a runtime it cannot reach

  /** Sockets the relay refuses until `accept`, recording every frame sent on any of them. */
  const relaySockets = () => {
    const frames: string[] = [];
    let accepting = false;
    let opened = 0;
    const socket = () => {
      const ws = {
        readyState: 0,
        onopen: null as null | (() => void),
        onerror: null as null | (() => void),
        onclose: null as null | ((e: { code: number; reason: string }) => void),
        onmessage: null as null | ((m: { data: string }) => void),
        send: (frame: string) => void frames.push(frame),
        close: () => void (ws.readyState = 3),
      };
      setTimeout(() => {
        if (!accepting) return ws.onerror?.();
        opened++;
        ws.readyState = 1;
        ws.onopen?.();
      }, 5);
      return ws as unknown as WebSocket;
    };
    return { frames, socket, accept: () => (accepting = true), opened: () => opened };
  };

  test(
    "a send the relay cannot carry although Cloud lists its computer online goes to Cloud's queue, and the runtime never gets it later",
    { timeout: 15_000 },
    async () => {
      const cloud = fakeCloud();
      cloud.runtime(runtime("rt-box"));
      cloud.put(summary("s1", { runtime_id: "rt-box" }));
      const relay = relaySockets();
      const kv = deviceStore();
      const hub = new SyncHub({
        pages: onlyPage(),
        api: cloud.api,
        kv,
        home: () => ({ runtimeId: "rt-mac", client: fakeRuntimeClient().client }),
        endpoint: (id) => ({ url: `wss://relay.test/${id}`, token: "" }),
        connect: ((url: string, token: string, onState: never, options: object) =>
          connect(url, token, onState, { ...options, socket: relay.socket })) as never,
      });
      hubs.push(hub);
      hub.start();
      await until(() => hub.summary("s1") !== undefined);
      const client = hub.clientFor("s1");
      const send = client.call("turn.submit", {
        request_id: "r1",
        session_id: "s1",
        kind: "followup",
        input: { text: "fix the tests" },
      });
      // A stop right behind it follows it to Cloud's queue, in order.
      const stop = client.call("turn.interrupt", { request_id: "r2", session_id: "s1" });
      await expect(send).resolves.toMatchObject({ disposition: "started" });
      await stop;
      expect(cloud.posted).toEqual([
        { session: "s1", request_id: "r1", method: "turn.submit" },
        { session: "s1", request_id: "r2", method: "turn.interrupt" },
      ]);
      expect(hub.queuedCalls("s1").map((q) => q.call.request_id)).toEqual(["r1", "r2"]);
      expect(await runtimeOutbox(kv, "rt-box", "c-rt-box", onlyPage()).load()).toEqual([]);
      // The relay reaches the computer again (and Cloud's list says so), and the computer ran both from Cloud's queue:
      // nothing of either goes out on it.
      relay.accept();
      cloud.runtime(runtime("rt-box"));
      cloud.ran("s1", "r1");
      cloud.ran("s1", "r2");
      await until(() => hub.reachable("rt-box"));
      void hub
        .clientFor("s1")
        .call("turn.submit", {
          request_id: "r3",
          session_id: "s1",
          kind: "followup",
          input: { text: "next" },
        })
        .catch(() => undefined);
      await until(() => relay.frames.some((f) => f.includes('"r3"')), 5_000);
      await new Promise((r) => setTimeout(r, 50));
      expect(relay.frames.some((f) => f.includes('"r1"') || f.includes('"r2"'))).toBe(false);
    },
  );

  /** Sockets that neither open nor fail (a relay the network left hanging) until `openNewest`, recording every frame. */
  const hangingRelay = () => {
    const frames: string[] = [];
    const sockets: Array<{ readyState: number; onopen: null | (() => void) }> = [];
    const socket = () => {
      const ws = {
        readyState: 0,
        onopen: null as null | (() => void),
        onerror: null as null | (() => void),
        onclose: null as null | ((e: { code: number; reason: string }) => void),
        onmessage: null as null | ((m: { data: string }) => void),
        send: (frame: string) => void frames.push(frame),
        close: () => void (ws.readyState = 3),
      };
      sockets.push(ws);
      return ws as unknown as WebSocket;
    };
    const openNewest = () => {
      const ws = sockets.findLast((s) => s.readyState === 0)!;
      ws.readyState = 1;
      ws.onopen?.();
    };
    return { frames, sockets, socket, openNewest };
  };

  test(
    "a stop right behind a send that waited out a hanging relay follows it to Cloud's queue, though the relay opens before Cloud hands the send over",
    { timeout: 20_000 },
    async () => {
      const cloud = fakeCloud();
      cloud.runtime(runtime("rt-box"));
      cloud.put(summary("s1", { runtime_id: "rt-box" }));
      const relay = hangingRelay();
      const hub = new SyncHub({
        pages: onlyPage(),
        api: cloud.api,
        kv: deviceStore(),
        home: () => ({ runtimeId: "rt-mac", client: fakeRuntimeClient().client }),
        endpoint: (id) => ({ url: `wss://relay.test/${id}`, token: "" }),
        connect: ((url: string, token: string, onState: never, options: object) =>
          connect(url, token, onState, { ...options, socket: relay.socket })) as never,
      });
      hubs.push(hub);
      hub.start();
      await until(() => hub.summary("s1") !== undefined);
      const client = hub.clientFor("s1");
      const send = client.call("turn.submit", {
        request_id: "r1",
        session_id: "s1",
        kind: "followup",
        input: { text: "fix the tests" },
      });
      void client
        .call("turn.interrupt", { request_id: "r2", session_id: "s1" })
        .catch(() => undefined);
      // The relay neither opens nor fails for UNSENT_MS: the send goes to Cloud's queue. Its link reads "connecting", so
      // routeFor still names the runtime for the stop.
      await expect(send).resolves.toMatchObject({ disposition: "started" });
      await until(() => relay.sockets.some((s) => s.readyState === 0));
      relay.openNewest();
      await until(
        () =>
          cloud.posted.some((p) => p.request_id === "r2") ||
          relay.frames.some((f) => f.includes('"r2"')),
      );
      // The runtime would run a stop that came over the relay before the send Cloud still holds.
      expect(
        relay.frames
          .filter((f) => f.includes('"r2"'))
          .map((f) => (JSON.parse(f) as { method: string }).method),
      ).toEqual([]);
      expect(cloud.posted.map((p) => p.request_id)).toEqual(["r1", "r2"]);
    },
  );

  /**
   * A relay that carries sockets, turns them away (the computer is not connected to it) or leaves them hanging, as `set`
   * says when each one is tried; `dropOpen` loses the open one (1006). Every frame is recorded with its socket.
   */
  const flakyRelay = () => {
    const frames: Array<{
      readonly socket: number;
      readonly method: string;
      readonly requestId?: string;
    }> = [];
    type Socket = {
      readyState: number;
      onopen: null | (() => void);
      onerror: null | (() => void);
      onclose: null | ((e: { code: number; reason: string }) => void);
      onmessage: null | ((m: { data: string }) => void);
      send: (frame: string) => void;
      close: () => void;
    };
    const sockets: Socket[] = [];
    let mode: "carry" | "refuse" | "hang" = "carry";
    const socket = () => {
      const n = sockets.length;
      const ws: Socket = {
        readyState: 0,
        onopen: null,
        onerror: null,
        onclose: null,
        onmessage: null,
        send: (frame) => {
          const { method, params } = JSON.parse(frame) as {
            method: string;
            params?: { request_id?: string };
          };
          frames.push({
            socket: n,
            method,
            ...(params?.request_id !== undefined ? { requestId: params.request_id } : {}),
          });
        },
        close: () => void (ws.readyState = 3),
      };
      sockets.push(ws);
      setTimeout(() => {
        if (ws.readyState !== 0 || mode === "hang") return;
        if (mode === "refuse") return ws.onerror?.();
        ws.readyState = 1;
        ws.onopen?.();
      }, 5);
      return ws as unknown as WebSocket;
    };
    const dropOpen = () => {
      const ws = sockets.find((s) => s.readyState === 1)!;
      ws.readyState = 3;
      ws.onclose?.({ code: 1006, reason: "" });
    };
    return { frames, socket, dropOpen, set: (next: typeof mode) => (mode = next) };
  };

  const hubOn = (cloud: ReturnType<typeof fakeCloud>, relay: { socket: () => WebSocket }) => {
    const hub = new SyncHub({
      pages: onlyPage(),
      api: cloud.api,
      kv: deviceStore(),
      home: () => ({ runtimeId: "rt-mac", client: fakeRuntimeClient().client }),
      endpoint: (id) => ({ url: `wss://relay.test/${id}`, token: "" }),
      connect: ((url: string, token: string, onState: never, options: object) =>
        connect(url, token, onState, { ...options, socket: relay.socket })) as never,
    });
    hubs.push(hub);
    hub.start();
    return hub;
  };

  test(
    "a send out on the relay when the pool lets its connection go goes to Cloud's queue ahead of the stop behind it, and never out on the relay again",
    { timeout: 15_000 },
    async () => {
      const cloud = fakeCloud();
      cloud.runtime(runtime("rt-box"));
      cloud.put(summary("s1", { runtime_id: "rt-box" }));
      const relay = flakyRelay();
      const hub = hubOn(cloud, relay);
      await until(() => hub.summary("s1") !== undefined);
      const client = hub.clientFor("s1");
      const send = client
        .call("turn.submit", {
          request_id: "r1",
          session_id: "s1",
          kind: "followup",
          input: { text: "fix the tests" },
        })
        .then(
          (result) => result,
          (error: unknown) => error,
        );
      await until(() => relay.frames.some((f) => f.requestId === "r1"));
      // The link goes with the send on it unanswered, and the relay then says the computer is not connected: nobody holds
      // the connection, so the pool closes it.
      relay.set("refuse");
      relay.dropOpen();
      await until(() => !hub.reachable("rt-box"));
      const stop = client.call("turn.interrupt", { request_id: "r2", session_id: "s1" });
      await stop;
      expect(cloud.posted.map((p) => p.request_id)).toEqual(["r1", "r2"]);
      expect(await send).toMatchObject({ disposition: "started" });
      expect(await runtimeOutbox(hub.store(), "rt-box", "c-rt-box", onlyPage()).load()).toEqual([]);
      // The relay reaches the computer again, which ran both from Cloud's queue: neither goes out on it again.
      relay.set("carry");
      cloud.ran("s1", "r1");
      cloud.ran("s1", "r2");
      cloud.runtime(runtime("rt-box"));
      await until(() => hub.reachable("rt-box"));
      void hub
        .clientFor("s1")
        .call("turn.submit", {
          request_id: "r3",
          session_id: "s1",
          kind: "followup",
          input: { text: "next" },
        })
        .catch(() => undefined);
      await until(() => relay.frames.some((f) => f.requestId === "r3"), 5_000);
      await new Promise((r) => setTimeout(r, 50));
      expect(
        relay.frames
          .filter((f) => f.requestId === "r1" || f.requestId === "r2")
          .map((f) => f.socket),
      ).toEqual([0]);
    },
  );

  test(
    "a stop behind a send out on the relay when the relay goes for good reaches Cloud's queue behind the send within UNSENT_MS",
    { timeout: 15_000 },
    async () => {
      const cloud = fakeCloud();
      cloud.runtime(runtime("rt-box"));
      cloud.put(summary("s1", { runtime_id: "rt-box" }));
      const relay = flakyRelay();
      const hub = hubOn(cloud, relay);
      await until(() => hub.summary("s1") !== undefined);
      const client = hub.clientFor("s1");
      const send = client
        .call("turn.submit", {
          request_id: "r1",
          session_id: "s1",
          kind: "followup",
          input: { text: "fix the tests" },
        })
        .then(
          (result) => result,
          (error: unknown) => error,
        );
      await until(() => relay.frames.some((f) => f.requestId === "r1"));
      // The link goes with the send on it unanswered, and every later socket hangs: the link reads "connecting" for good,
      // so routeFor names the runtime for the stop, and the chat's open view would hold the connection.
      relay.set("hang");
      relay.dropOpen();
      const stop = client.call("turn.interrupt", { request_id: "r2", session_id: "s1" }).then(
        (result) => result,
        (error: unknown) => error,
      );
      await until(() => cloud.posted.length >= 2, UNSENT_MS + 2_000).catch(() => undefined);
      expect(cloud.posted.map((p) => p.request_id)).toEqual(["r1", "r2"]);
      expect(await send).toMatchObject({ disposition: "started" });
      expect(await stop).toEqual({});
      expect(relay.frames.filter((f) => f.requestId === "r2")).toEqual([]);
    },
  );

  test("a call that went out with no answer is not sent again once its chat moved, changed epoch or waited too long", async () => {
    const cloud = fakeCloud();
    cloud.runtime(runtime("rt-box"));
    cloud.runtime(runtime("rt-mac", { kind: "laptop" }));
    cloud.put(summary("s1", { runtime_id: "rt-box", epoch: 2 }));
    cloud.put(summary("s2", { runtime_id: "rt-mac", epoch: 1 }));
    const { hub } = windowOn(cloud, {});
    await until(() => hub.summary("s2") !== undefined);
    const entry = (session_id: string, epoch: number, at = Date.now()) => ({
      request_id: "r",
      method: "turn.submit" as const,
      params: { request_id: "r", session_id },
      at,
      epoch,
    });
    const box = hub.resendable("rt-box");
    expect(box(entry("s1", 2))).toBe(true);
    expect(box(entry("s1", 1))).toBe(false); // the journal was rewritten since
    expect(box(entry("s2", 1))).toBe(false); // the chat runs on the Mac now
    expect(box(entry("s1", 2, Date.now() - 11 * 60_000))).toBe(false); // the night the Mac slept
    expect(box(entry("unlisted", 1))).toBe(true);
    // The window's own runtime, as it is when asked.
    expect(hub.resendable(null)(entry("s2", 1))).toBe(true);
    expect(hub.resendable(null)(entry("s1", 2))).toBe(false);
  });

  test("after a reload, a send that went out is posted to Cloud's queue only while Cloud's list still places its chat where it went out, on that epoch", async () => {
    const cloud = fakeCloud();
    cloud.runtime(runtime("rt-box"));
    cloud.runtime(runtime("rt-c"));
    cloud.put(summary("s1", { runtime_id: "rt-c", epoch: 1 })); // moved off rt-box since
    cloud.put(summary("s2", { runtime_id: "rt-box", epoch: 2 })); // its journal rewritten since
    cloud.put(summary("s3", { runtime_id: "rt-box", epoch: 1 }));
    // What the page before the reload left in the sender's outbox: each went out on rt-box's connection at epoch 1.
    const kv = deviceStore();
    for (const session_id of ["s1", "s2", "s3"]) {
      const request_id = `${session_id}-out`;
      kv.data.set(`${personScope("")}outbox/cloud/${request_id}`, {
        request_id,
        method: "turn.submit",
        params: {
          session_id,
          call: { request_id, input: { text: "hi" } },
          wentOut: true,
          runtime: "rt-box",
        },
        at: Date.now() - 60_000,
        epoch: 1,
      });
    }
    const hub = new SyncHub({
      pages: onlyPage(),
      api: cloud.api,
      kv,
      home: () => ({ runtimeId: "rt-mac", client: null }),
      endpoint: () => null,
    });
    hubs.push(hub);
    hub.start();
    await until(() => ![...kv.data.keys()].some((key) => key.includes("outbox/cloud/")));
    expect(cloud.posted.map((p) => p.request_id)).toEqual(["s3-out"]);
  });

  test("Move to from a device that does not hold the chat is the person's move, through Cloud, whether its computer is up or asleep", async () => {
    const cloud = fakeCloud();
    const box = fakeRuntimeClient();
    cloud.runtime(runtime("rt-mac", { kind: "laptop", computer_id: "c-mac" }));
    cloud.runtime(runtime("rt-box", { computer_id: "c-box" }));
    cloud.runtime(runtime("rt-two", { computer_id: "c-two", online: false }));
    cloud.put(summary("s1", { runtime_id: "rt-box" }));
    cloud.put(summary("s2", { runtime_id: "rt-two" }));
    const { hub } = windowOn(cloud, { "rt-box": box });
    await until(() => hub.summary("s2") !== undefined);
    await expect(
      hub
        .clientFor("s1")
        .call("session.move", { request_id: "m1", session_id: "s1", to: { computer_id: "c-two" } }),
    ).resolves.toEqual({ pending: true });
    await hub
      .clientFor("s2")
      .call("session.move", { request_id: "m2", session_id: "s2", to: "cloud" });
    expect(cloud.moves).toEqual([
      { session: "s1", to: { computer_id: "c-two" } },
      { session: "s2", to: "cloud" },
    ]);
    expect(box.calls.map((c) => c.method)).toEqual([]);
    // Checking needs the chat's computer: asked there when it is up; an asleep one leaves it to the move.
    await hub.clientFor("s1").call("session.move.check", { session_id: "s1", to: "cloud" });
    expect(box.calls.map((c) => c.method)).toEqual(["session.move.check"]);
    await expect(
      hub.clientFor("s2").call("session.move.check", { session_id: "s2", to: "cloud" }),
    ).resolves.toEqual({ login: null });
  });

  test("This Mac is never sent to the chat's computer, which would read it as the Mac the chat came from: the window's own runtime pulls it (C2)", async () => {
    const cloud = fakeCloud();
    const box = fakeRuntimeClient();
    // The chat came from Mac A; this window is Mac B's (its home runtime, rt-mac), awake beside a Cloud computer that is up, and one asleep.
    cloud.runtime(runtime("rt-mac", { kind: "laptop", computer_id: "c-mac" }));
    cloud.runtime(runtime("rt-mac-a", { kind: "laptop", computer_id: "c-mac-a" }));
    cloud.runtime(runtime("rt-box", { computer_id: "c-box" }));
    cloud.runtime(runtime("rt-two", { computer_id: "c-two", online: false }));
    cloud.put(summary("s1", { runtime_id: "rt-box" }));
    cloud.put(summary("s2", { runtime_id: "rt-two" }));
    const { hub } = windowOn(cloud, { "rt-box": box });
    await until(() => hub.summary("s2") !== undefined);
    for (const session of ["s1", "s2"]) {
      await expect(
        hub.clientFor(session).call("session.move", {
          request_id: `m-${session}`,
          session_id: session,
          to: "this_mac",
        }),
      ).rejects.toThrow(/own window/);
      await expect(
        hub.clientFor(session).call("session.move.check", { session_id: session, to: "this_mac" }),
      ).rejects.toThrow(/own window/);
    }
    expect(box.calls).toEqual([]);
    expect(cloud.moves).toEqual([]);
  });

  test("Move to from another device carries its request id and this device's signature over exactly that move", async () => {
    const signed: Array<unknown> = [];
    registerDeviceHooks({
      moveFields: async (move) => (
        signed.push(move),
        { device: { device_id: "phone-1", at: "2026-10-21T23:00:00.000Z", signature: "sig" } }
      ),
    });
    try {
      const cloud = fakeCloud();
      cloud.runtime(runtime("rt-mac", { kind: "laptop", computer_id: "c-mac" }));
      cloud.runtime(runtime("rt-box", { computer_id: "c-box" }));
      cloud.put(summary("s1", { runtime_id: "rt-mac" }));
      const { hub } = windowOn(cloud, {});
      await until(() => hub.summary("s1") !== undefined);
      await hub
        .clientFor("s1")
        .call("session.move", { request_id: "m1", session_id: "s1", to: { computer_id: "c-box" } });
      expect(signed).toEqual([
        { session_id: "s1", request_id: "m1", to: { computer_id: "c-box" } },
      ]);
      expect(cloud.moveExtras).toEqual([
        {
          request_id: "m1",
          device: { device_id: "phone-1", at: "2026-10-21T23:00:00.000Z", signature: "sig" },
        },
      ]);
      // A move to a Mac that Move to signed already (moveParams) goes with that signature: one key operation per move.
      const own = { device_id: "phone-1", at: "2026-10-21T23:01:00.000Z", signature: "sig-2" };
      await hub.clientFor("s1").call("session.move", {
        request_id: "m2",
        session_id: "s1",
        to: { computer_id: "c-mac-2" },
        device: own,
      });
      expect(signed).toHaveLength(1);
      expect(cloud.moveExtras.at(-1)).toEqual({ request_id: "m2", device: own });
    } finally {
      registerDeviceHooks({});
    }
  });

  // ------------------------------------------------------------ K11: following a move without lag

  test("a chat the lid moves to a Cloud computer still taking it over is followed the moment the list says it has it", async () => {
    const cloud = fakeCloud();
    const box = fakeRuntimeClient();
    cloud.runtime(runtime("rt-box", { computer_id: "c-box" }));
    cloud.put(
      summary("s1", {
        runtime_id: "rt-mac",
        where: { kind: "laptop", name: "Julius's MacBook" },
        head: 2,
        synced_through: 2,
      }),
    );
    const { hub, home } = windowOn(cloud, { "rt-box": box });
    for (let i = 0; i < 2; i++) home.append("s1");
    await until(() => hub.summary("s1") !== undefined);
    const v = view();
    const states: string[] = [];
    hub.openFeed("s1", v.sink, (s) => states.push(s.kind));
    await until(() => v.shown.length === 2);

    // The lid: Cloud names the box at once; the box is still adopting the chat, so it refuses the subscription.
    box.refuse("not_found");
    cloud.copy("s1", 1, home.journal("s1").events.slice());
    cloud.put(
      summary("s1", {
        runtime_id: "rt-box",
        where: { kind: "cloud", name: "api-box" },
        status: "working",
        head: 2,
        synced_through: 2,
      }),
    );
    await until(() => states.at(-1) === "ended");
    const refusedAt = Date.now();

    // It has the chat now and says so in its summary: the view follows it at once, not after the 2 s back-off.
    box.refuse(undefined);
    box.journal("s1").events = home.journal("s1").events.slice();
    box.append("s1", "smoke ok");
    cloud.put(
      summary("s1", {
        runtime_id: "rt-box",
        where: { kind: "cloud", name: "api-box" },
        status: "working",
        head: 3,
        synced_through: 2,
      }),
    );
    await until(() => v.shown.length === 3, 1_000);
    expect(Date.now() - refusedAt).toBeLessThan(1_000);
    expect(v.shown).toEqual([1, 2, 3]);
    expect(states.at(-1)).toBe("live");
  });

  test("a chat This Mac let go of before the list named its new computer is followed there on one subscription, let go on close", async () => {
    const cloud = fakeCloud();
    const box = fakeRuntimeClient();
    cloud.runtime(runtime("rt-box"));
    cloud.put(
      summary("s1", {
        runtime_id: "rt-mac",
        where: { kind: "laptop", name: "Julius's MacBook" },
        head: 2,
        synced_through: 2,
      }),
    );
    const { hub, home } = windowOn(cloud, { "rt-box": box });
    for (let i = 0; i < 2; i++) home.append("s1");
    await until(() => hub.summary("s1") !== undefined);
    const v = view();
    const states: string[] = [];
    hub.openFeed("s1", v.sink, (s) => states.push(s.kind));
    await until(() => v.shown.length === 2 && states.at(-1) === "live");

    // The move: This Mac's lease goes first, then the box adopts the chat and its summary names it (a new seq too).
    home.end("lease_lost");
    await until(() => states.at(-1) === "ended");
    box.journal("s1").events = home.journal("s1").events.slice();
    cloud.put(
      summary("s1", {
        runtime_id: "rt-box",
        where: { kind: "cloud", name: "api-box" },
        status: "working",
        head: 2,
        synced_through: 2,
      }),
    );
    await until(() => states.at(-1) === "live");
    await new Promise((r) => setTimeout(r, 0));
    expect(box.active(), "subscriptions the open chat holds on the box").toBe(1);
    hub.close("s1");
    await new Promise((r) => setTimeout(r, 0));
    expect(box.active(), "subscriptions left on the box after the chat closed").toBe(0);
  });

  test("a chat on a computer this device has not heard come on line is followed once the chat's own summary says it is", async () => {
    const cloud = fakeCloud();
    const box = fakeRuntimeClient();
    // The box's runtime is fresh: its own "on line" change has not reached this device; the list knows it off line.
    cloud.runtime({ ...runtime("rt-box", { online: false, computer_state: "starting" }), seq: 1 });
    cloud.put(
      summary("s1", {
        runtime_id: "rt-box",
        where: { kind: "cloud", name: "api-box", online: false },
      }),
    );
    for (let i = 0; i < 2; i++) box.append("s1");
    cloud.copy("s1", 1, box.journal("s1").events.slice());
    const { hub, opened } = windowOn(cloud, { "rt-box": box });
    await until(() => hub.summary("s1") !== undefined);
    const v = view();
    const states: string[] = [];
    hub.openFeed("s1", v.sink, (s) => states.push(s.kind));
    await until(() => states.at(-1) === "copy");
    expect(opened).toEqual([]);
    // It adopted the chat and wrote its summary, which says it is on line: attach now, not when Cloud's runtime change comes.
    box.append("s1");
    cloud.put(
      summary("s1", {
        runtime_id: "rt-box",
        where: { kind: "cloud", name: "api-box", online: true },
        status: "working",
        head: 3,
      }),
    );
    await until(() => v.shown.length === 3 && states.at(-1) === "live");
    expect(opened).toEqual(["rt-box"]);
    // A newer word from the runtime itself wins again.
    cloud.runtime({
      ...runtime("rt-box", { online: false, computer_state: "suspended" }),
      seq: 1_000,
    });
    await until(() => states.at(-1) === "copy");
  });

  test("a chat that goes home lets go of its Cloud computer's connection at once, so a deleted computer is never retried", async () => {
    const cloud = fakeCloud();
    const box = fakeRuntimeClient();
    cloud.runtime(runtime("rt-box"));
    cloud.put(summary("s1", { runtime_id: "rt-box" }));
    const { hub, home } = windowOn(cloud, { "rt-box": box });
    await until(() => hub.summary("s1") !== undefined);
    hub.openFeed("s1", view().sink, () => undefined);
    await until(() => hub.pool.openRuntimes().includes("rt-box"));
    // Home: the chat is on This Mac again; its lid-made computer is about to be deleted.
    home.journal("s1").events = box.journal("s1").events.slice();
    cloud.put(
      summary("s1", { runtime_id: "rt-mac", where: { kind: "laptop", name: "Julius's MacBook" } }),
    );
    await until(() => hub.pool.openRuntimes().length === 0, 1_000);
  });

  // ------------------------------------------------------------ K4: a Mac that has not allowed this device yet

  test("a Mac that has not allowed this browser: its chat reads from Cloud's copy with why; a send waits for the Mac, never in Cloud, and goes once allowed", async () => {
    const before = deviceHooks();
    let pending = true;
    const listeners = new Set<() => void>();
    registerDeviceHooks({
      approval: (id) =>
        id === "rt-mac" && pending
          ? {
              state: "pending",
              title: "Waiting for MacBook Pro to allow this browser",
              detail:
                "On MacBook Pro, choose Allow when it asks, and check it shows 482913. You only do this once.",
            }
          : null,
      onApproval: (l) => (listeners.add(l), () => void listeners.delete(l)),
    });
    try {
      const cloud = fakeCloud();
      const mac = fakeRuntimeClient();
      cloud.runtime(runtime("rt-mac", { kind: "laptop", name: "MacBook Pro" }));
      cloud.put(
        summary("s1", {
          runtime_id: "rt-mac",
          where: { kind: "laptop", name: "MacBook Pro" },
          head: 2,
          synced_through: 2,
        }),
      );
      cloud.copy(
        "s1",
        1,
        [1, 2].map(() => mac.append("s1")),
      );
      // The Mac's connection holds every call until the Mac allows this device (its handshake waits for that).
      let allow = () => undefined as void;
      const allowed = new Promise<void>((r) => (allow = r));
      const gated: Client = {
        ...mac.client,
        call: ((method: never, params: never, options: never) =>
          allowed.then(() => mac.client.call(method, params, options))) as Client["call"],
      };
      const opened: string[] = [];
      const hub = new SyncHub({
        pages: onlyPage(),
        api: cloud.api,
        kv: deviceStore(),
        home: () => ({ runtimeId: "rt-alpha", client: fakeRuntimeClient().client }),
        endpoint: (id) => ({ url: `wss://relay.test/${id}`, token: "" }),
        connect: ((url: string, _token: unknown, onState?: (s: ConnectionState) => void) => {
          opened.push(url.split("/").pop()!);
          queueMicrotask(() => onState?.("open"));
          return gated;
        }) as never,
      });
      hubs.push(hub);
      hub.start();
      await until(() => hub.summary("s1") !== undefined);
      const v = view();
      const states: string[] = [];
      hub.openFeed("s1", v.sink, (s) => states.push(s.kind));
      await until(() => v.shown.length === 2 && states.at(-1) === "copy");
      expect(mac.attaches).toEqual([]); // the Mac serves nothing to this browser yet: never asked
      expect(opened).toEqual(["rt-mac"]); // its connection stays open, so its question to the person stays up
      expect(hub.approvalFor("rt-mac")?.detail).toContain("482913");
      expect(hub.routeFor("s1")).toMatchObject({ via: "runtime" });
      expect(hub.routeFor("s1")).not.toHaveProperty("orCloud");

      const result = await hub.clientFor("s1").call("turn.submit", {
        request_id: "r1",
        session_id: "s1",
        kind: "followup",
        input: { text: "hi" },
      });
      expect(result).toMatchObject({ disposition: "started" });
      expect(hub.queuedCalls("s1")).toMatchObject([
        { text: "hi", line: "Waiting for MacBook Pro to allow this browser" },
      ]);
      expect(cloud.posted).toEqual([]); // Cloud would hand it to a Mac that refuses it

      // The person allows this browser on the Mac: the send goes, and the view reads the Mac from where the copy ended.
      pending = false;
      allow();
      for (const l of listeners) l();
      await until(() => mac.calls.some((c) => c.method === "turn.submit"));
      await until(() => mac.attaches.length === 1);
      expect(mac.attaches[0]).toMatchObject({ cursor: 2 });
      await until(() => hub.queuedCalls("s1").every((q) => q.line === null));
    } finally {
      registerDeviceHooks(before);
    }
  });

  // ------------------------------------------------------------ S14

  test("typing in an asleep Cloud computer's chat wakes it instead of warming an engine; a Mac is never asked", async () => {
    const cloud = fakeCloud();
    cloud.runtime(runtime("rt-box", { online: false, computer_state: "suspended" }));
    cloud.runtime(runtime("rt-laptop", { kind: "laptop", online: false }));
    cloud.put(summary("s1", { runtime_id: "rt-box", computer_id: "c-box" }));
    cloud.put(
      summary("s2", {
        runtime_id: "rt-laptop",
        computer_id: "c-laptop",
        where: { kind: "laptop", name: "Work MacBook" },
      }),
    );
    const { hub } = windowOn(cloud, {});
    await until(() => hub.summary("s2") !== undefined);
    await hub
      .clientFor("s1")
      .call("turn.prewarm", { request_id: "p1", session_id: "s1", options: {} });
    await hub
      .clientFor("s1")
      .call("turn.prewarm", { request_id: "p2", session_id: "s1", options: {} });
    await hub
      .clientFor("s2")
      .call("turn.prewarm", { request_id: "p3", session_id: "s2", options: {} });
    expect(cloud.wakeHints).toEqual([{ computerId: "c-box", reason: "typing" }]);
  });

  test("a reachable computer's chat is warmed over its connection while typing, on any device", async () => {
    const cloud = fakeCloud();
    const box = fakeRuntimeClient();
    cloud.runtime(runtime("rt-box"));
    cloud.put(summary("s1", { runtime_id: "rt-box" }));
    const { hub } = windowOn(cloud, { "rt-box": box });
    await until(() => hub.summary("s1") !== undefined);
    await hub
      .clientFor("s1")
      .call("turn.prewarm", { request_id: "p1", session_id: "s1", options: {} });
    expect(box.calls.map((c) => c.method)).toEqual(["turn.prewarm"]);
    expect(cloud.wakeHints).toEqual([]);
  });

  test("a device that connects wakes nothing: not for chats active a minute ago, not when someone comes to it", async () => {
    const cloud = fakeCloud();
    const recent = new Date(Date.now() - 60_000).toISOString();
    cloud.runtime(runtime("rt-a", { online: false, computer_state: "suspended" }));
    cloud.runtime(runtime("rt-c", { online: false, computer_state: "suspended" }));
    cloud.put(summary("a1", { runtime_id: "rt-a", computer_id: "c-a", last_activity_at: recent }));
    cloud.put(
      summary("c1", {
        runtime_id: "rt-c",
        computer_id: "c-c",
        last_activity_at: recent,
        status: "needs_you",
        needs_you: { kind: "approval", summary: "Deploy?" },
      }),
    );
    let here = false;
    const listeners = new Set<() => void>();
    const presence = {
      active: () => here,
      subscribe: (l: () => void) => (listeners.add(l), () => void listeners.delete(l)),
    };
    const hub = new SyncHub({
      pages: onlyPage(),
      api: cloud.api,
      kv: deviceStore(),
      home: () => ({ runtimeId: null, client: null }),
      endpoint: () => null,
      presence,
    });
    hubs.push(hub);
    hub.start();
    await until(() => hub.list?.get().status === "live" && hub.summary("c1") !== undefined);
    here = true;
    for (const l of listeners) l();
    await new Promise((r) => setTimeout(r, 30));
    expect(cloud.wakeHints).toEqual([]);
    expect(cloud.resumes).toEqual([]);
  });

  test("an open chat wakes nothing, however long it is read and though it needs you; opening something that needs its computer does, once", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const cloud = fakeCloud();
      const old = new Date(Date.now() - 3 * 60 * 60_000).toISOString();
      cloud.runtime(runtime("rt-a", { online: false, computer_state: "suspended" }));
      cloud.runtime(runtime("rt-c", { online: false, computer_state: "suspended" }));
      cloud.runtime(runtime("rt-laptop", { kind: "laptop", online: false }));
      cloud.put(summary("a1", { runtime_id: "rt-a", computer_id: "c-a", last_activity_at: old }));
      cloud.put(
        summary("c1", {
          runtime_id: "rt-c",
          computer_id: "c-c",
          last_activity_at: old,
          status: "needs_you",
          needs_you: { kind: "approval", summary: "Deploy?" },
        }),
      );
      cloud.put(
        summary("m1", {
          runtime_id: "rt-laptop",
          computer_id: "c-laptop",
          last_activity_at: old,
          where: { kind: "laptop", name: "Work MacBook" },
        }),
      );
      const { hub } = windowOn(cloud, {});
      await vi.waitUntil(() => hub.summary("m1") !== undefined);
      hub.openFeed("a1", view().sink, () => undefined);
      hub.openFeed("c1", view().sink, () => undefined);
      hub.openFeed("m1", view().sink, () => undefined);
      vi.advanceTimersByTime(10 * 60_000);
      expect(cloud.wakeHints).toEqual([]);
      expect(cloud.resumes).toEqual([]);
      // Its changes or its pull request need the computer: that asks for it, within the device's bound, and never a Mac.
      expect(hub.wake("a1", "open")).toBe(true);
      expect(hub.wake("a1", "open")).toBe(false);
      expect(hub.wake("m1", "open")).toBe(false);
      expect(cloud.wakeHints).toEqual([{ computerId: "c-a", reason: "open" }]);
    } finally {
      vi.useRealTimers();
    }
  });

  test("a send to an asleep Cloud computer's chat wakes it once: one call in Cloud's queue, which wakes it, and no hint beside", async () => {
    const cloud = fakeCloud();
    cloud.runtime(runtime("rt-a", { online: false, computer_state: "suspended" }));
    cloud.put(summary("a1", { runtime_id: "rt-a", computer_id: "c-a" }));
    const { hub } = windowOn(cloud, {});
    await until(() => hub.summary("a1") !== undefined);
    const send = {
      request_id: "r1",
      session_id: "a1",
      kind: "followup",
      input: { text: "carry on" },
      options: {},
    } as never;
    await hub.clientFor("a1").call("turn.submit", send);
    // Sent again (a reload, a retry): the same call, by its request id.
    await hub.clientFor("a1").call("turn.submit", send);
    expect(new Set(cloud.posted.map((c) => `${c.session}/${c.request_id}/${c.method}`))).toEqual(
      new Set(["a1/r1/turn.submit"]),
    );
    expect(cloud.queued()).toEqual(["a1/r1"]);
    expect(cloud.wakeHints).toEqual([]);
    expect(cloud.resumes).toEqual([]);
  });

  test("the tails of needs-you, working and recent chats are kept warm in the cache from Cloud's copy, bounded", async () => {
    const cloud = fakeCloud();
    cloud.runtime(runtime("rt-box", { online: false, computer_state: "suspended" }));
    const at = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
    const ids = Array.from({ length: 10 }, (_, i) => `r${i}`);
    for (const [i, id] of ids.entries()) {
      cloud.put(
        summary(id, {
          runtime_id: "rt-box",
          last_activity_at: at(i + 10),
          head: 3,
          synced_through: 3,
        }),
      );
      cloud.copy(
        id,
        1,
        [1, 2, 3].map(
          (c) =>
            ({
              session_id: id,
              cursor: c,
              at: at(1),
              type: "message.delta",
              payload: { text: `${id}-${c}` },
            }) as SessionEvent,
        ),
      );
    }
    cloud.put(
      summary("ask", {
        runtime_id: "rt-box",
        status: "needs_you",
        last_activity_at: at(500),
        head: 2,
        synced_through: 2,
      }),
    );
    cloud.copy(
      "ask",
      1,
      [1, 2].map(
        (c) =>
          ({
            session_id: "ask",
            cursor: c,
            at: at(1),
            type: "message.delta",
            payload: { text: `a${c}` },
          }) as SessionEvent,
      ),
    );
    const { hub } = windowOn(cloud, {});
    await until(() => hub.summary("ask") !== undefined);
    const loads: string[] = [];
    const load = hub.cache.load.bind(hub.cache);
    hub.cache.load = (id) => (loads.push(id), load(id));
    expect(await hub.prefetchTails()).toBe(8);
    expect(await hub.prefetchTails()).toBe(0);
    expect(loads).toEqual([]); // how much is held is read from the index, not by loading whole transcripts
    hub.cache.load = load;
    expect((await hub.cache.load("ask"))?.events.map((e) => e.cursor)).toEqual([1, 2]); // needs you first, though oldest
    expect((await hub.cache.load("r0"))?.events).toHaveLength(3);
    expect(await hub.cache.load("r9")).toBeNull(); // past the bound
    // A second pass finds them warm and fetches nothing; the ninth and tenth stay cold (the bound holds).
    expect(await hub.prefetchTails()).toBe(0);
    expect(await hub.cache.load("r8")).toBeNull();
  });

  test("a chat gone from the list (deleted, or no longer synced) leaves the device's cache too", async () => {
    const cloud = fakeCloud();
    cloud.put(summary("s1"));
    const { hub } = windowOn(cloud, {});
    await until(() => hub.summary("s1") !== undefined);
    await hub.cache.append("s1", 1, [event("s1", 1), event("s1", 2)]);
    cloud.gone("s1");
    await until(() => hub.summary("s1") === undefined);
    expect(await hub.cache.held("s1")).toBeNull();
  });

  test("hovering a row opens its computer's connection before the click", async () => {
    const cloud = fakeCloud();
    const box = fakeRuntimeClient();
    cloud.runtime(runtime("rt-box"));
    cloud.put(summary("s1", { runtime_id: "rt-box" }));
    const { hub, opened } = windowOn(cloud, { "rt-box": box });
    await until(() => hub.summary("s1") !== undefined);
    hub.preconnect("s1");
    expect(opened).toEqual(["rt-box"]);
    expect(hub.pool.openRuntimes()).toEqual(["rt-box"]);
  });

  test("Join your other Mac's connection is its own, outside the pool, with the handshake it is given; none where the Mac cannot be reached", () => {
    const cloud = fakeCloud();
    const seen: Array<{ url: string; handshake: unknown }> = [];
    const join = async () => undefined;
    const hub = new SyncHub({
      pages: onlyPage(),
      api: cloud.api,
      kv: deviceStore(),
      home: () => ({ runtimeId: "rt-own", client: fakeRuntimeClient().client }),
      endpoint: (id) => (id === "rt-gone" ? null : { url: `wss://relay.test/${id}`, token: "t" }),
      connect: ((
        url: string,
        _token: unknown,
        _onState: unknown,
        options: { handshake?: unknown },
      ) => {
        seen.push({ url, handshake: options.handshake });
        return fakeRuntimeClient().client;
      }) as never,
    });
    hubs.push(hub);
    expect(hub.connectOnce("rt-a", join)).not.toBeNull();
    expect(seen).toEqual([{ url: "wss://relay.test/rt-a", handshake: join }]);
    // The pool holds nothing for it: a pooled connection to that Mac keeps its own handshake.
    expect(hub.pool.openRuntimes()).toEqual([]);
    expect(hub.connectOnce("rt-gone", join)).toBeNull();
  });

  // Cloud mints a new runtime id at every wake of a Cloud computer (cloud-computers CONTRACT §5.3): whatever here
  // remembers the old one looks the computer up again by its computer id.
  const BOX = { computer_id: "c-1", kind: "cloud" as const };

  test("the runtime a chat is on is its computer's newest one on line; a Mac's, and a chat that moved, stay as their summary says", () => {
    const chat = summary("s1", { runtime_id: "rt-1" });
    const of = (...states: Array<ReturnType<typeof runtime>>) =>
      new Map(states.map((r) => [r.runtime_id, r]));
    // Nothing newer, or nothing known: where its summary says.
    expect(runtimeNow(chat, of())).toBe("rt-1");
    expect(runtimeNow(chat, of(runtime("rt-1", { ...BOX, seq: 4 })))).toBe("rt-1");
    // Asleep, then awake under a new id: the chat is on the new one, whether the old one was heard to go or not.
    expect(
      runtimeNow(
        chat,
        of(runtime("rt-1", { ...BOX, online: false, seq: 5 }), runtime("rt-2", { ...BOX, seq: 9 })),
      ),
    ).toBe("rt-2");
    expect(
      runtimeNow(
        chat,
        of(runtime("rt-1", { ...BOX, seq: 4 }), runtime("rt-2", { ...BOX, seq: 9 })),
      ),
    ).toBe("rt-2");
    expect(runtimeNow(chat, of(runtime("rt-2", { ...BOX, seq: 9 })))).toBe("rt-2");
    // Its summary already names the new one, and the old one's last word still reads on line: the summary holds.
    expect(
      runtimeNow(
        { ...chat, runtime_id: "rt-2" },
        of(runtime("rt-1", { ...BOX, seq: 4 }), runtime("rt-2", { ...BOX, seq: 9 })),
      ),
    ).toBe("rt-2");
    // The new one not on line yet (still waking), another computer's runtime, a Mac's second enrolment: not this chat's.
    expect(
      runtimeNow(
        chat,
        of(runtime("rt-1", { ...BOX, online: false }), runtime("rt-2", { ...BOX, online: false })),
      ),
    ).toBe("rt-1");
    expect(runtimeNow(chat, of(runtime("rt-9", { computer_id: "c-9", seq: 9 })))).toBe("rt-1");
    const mac = summary("s2", {
      runtime_id: "rt-mac",
      computer_id: "c-mac",
      where: { kind: "laptop", name: "A Mac" },
    });
    expect(
      runtimeNow(mac, of(runtime("rt-mac-2", { computer_id: "c-mac", kind: "laptop", seq: 9 }))),
    ).toBe("rt-mac");
    expect(
      [
        ...liveRuntimes(
          of(
            runtime("rt-1", { ...BOX, seq: 4 }),
            runtime("rt-2", { ...BOX, seq: 9 }),
            runtime("rt-mac", { kind: "laptop" }),
          ),
        ).values(),
      ].map((r) => r.runtime_id),
    ).toEqual(["rt-2"]);
  });

  test("a Cloud computer that sleeps and wakes under a new runtime id: the open chat carries on there, and so do its sends", async () => {
    const cloud = fakeCloud();
    const before = fakeRuntimeClient();
    const after = fakeRuntimeClient();
    cloud.runtime(runtime("rt-box", BOX));
    cloud.put(summary("s1", { runtime_id: "rt-box" }));
    const { hub, opened } = windowOn(cloud, { "rt-box": before, "rt-box-2": after });
    for (let i = 0; i < 3; i++) before.append("s1");
    await until(() => hub.summary("s1") !== undefined);
    const v = view();
    const states: string[] = [];
    hub.openFeed("s1", v.sink, (s) => states.push(s.kind));
    await until(() => v.shown.length === 3 && states.at(-1) === "live");

    // Asleep: the view reads Cloud's copy.
    cloud.copy("s1", 1, before.journal("s1").events.slice());
    cloud.runtime(runtime("rt-box", { ...BOX, online: false, computer_state: "suspended" }));
    await until(() => states.at(-1) === "copy");

    // Awake under a new runtime id, on the same disk: Cloud's list names the new runtime, and no summary yet.
    after.journal("s1").events = before.journal("s1").events.slice();
    after.append("s1");
    cloud.runtime(runtime("rt-box-2", { ...BOX, computer_state: "running" }));
    await until(() => v.shown.length === 4 && states.at(-1) === "live");
    expect(v.shown).toEqual([1, 2, 3, 4]);
    expect(opened).toEqual(["rt-box", "rt-box-2"]);
    // From where the view stood: nothing shown twice, nothing skipped.
    expect(after.attaches.at(-1)).toMatchObject({ session: "s1", cursor: 3 });
    expect(hub.summary("s1")?.runtime_id).toBe("rt-box-2");
    expect(hub.viaFor("s1")).toBe("relay");
    // A send goes to the runtime the computer woke as, not to Cloud's queue and never to the old id.
    await hub.clientFor("s1").call("turn.submit", {
      request_id: "r1",
      session_id: "s1",
      kind: "followup",
      input: { text: "go on" },
    } as never);
    expect(after.calls.map((c) => c.method)).toEqual(["turn.submit"]);
    expect(before.calls).toEqual([]);
    expect(cloud.posted).toEqual([]);
    // Its summary catches up, naming the same runtime: nothing moves.
    after.append("s1");
    cloud.put(summary("s1", { runtime_id: "rt-box-2", status: "working" }));
    await until(() => v.shown.length === 5);
    expect(opened).toEqual(["rt-box", "rt-box-2"]);
  });

  test("the relay refuses a Cloud computer's old runtime id and no event told of the new one: Cloud's list is read again and the chat follows its computer", async () => {
    const cloud = fakeCloud();
    const after = fakeRuntimeClient();
    cloud.runtime(runtime("rt-box", BOX));
    cloud.put(summary("s1", { runtime_id: "rt-box" }));
    // This device's stream is half open: what Cloud says from now on never reaches it.
    cloud.goSilent(true);
    const opened: string[] = [];
    const hub = new SyncHub({
      pages: onlyPage(),
      api: cloud.api,
      kv: deviceStore(),
      home: () => ({ runtimeId: "rt-mac", client: null }),
      endpoint: (id) => ({ url: `wss://relay.test/${id}`, token: "t" }),
      connect: ((
        url: string,
        _token: unknown,
        onState?: (s: ConnectionState, error?: Error) => void,
      ) => {
        const id = url.split("/").pop()!;
        opened.push(id);
        // The old id was revoked when its computer stopped: the relay refuses the upgrade, which a client reads as 1006.
        queueMicrotask(() =>
          id === "rt-box"
            ? onState?.("closed", new ConnectionClosed(1006, "refused"))
            : onState?.("open"),
        );
        return (id === "rt-box" ? fakeRuntimeClient() : after).client;
      }) as never,
    });
    hubs.push(hub);
    hub.start();
    await until(() => hub.summary("s1") !== undefined);
    for (let i = 0; i < 2; i++) after.append("s1");
    // The computer woke as rt-box-2 meanwhile; Cloud's list knows, this device was never told.
    cloud.runtime(runtime("rt-box-2", { ...BOX, seq: 9 }));
    const lists = cloud.lists();
    const v = view();
    const states: string[] = [];
    hub.openFeed("s1", v.sink, (s) => states.push(s.kind));
    await until(() => v.shown.length === 2 && states.at(-1) === "live");
    expect(opened).toEqual(["rt-box", "rt-box-2"]);
    expect(hub.summary("s1")?.runtime_id).toBe("rt-box-2");
    // One read of the list for it, not one per retry.
    expect(cloud.lists()).toBe(lists + 1);
  });

  test("a send that went out to a Cloud computer before it woke under a new runtime id goes out again after a reload; one to a computer the chat left does not", async () => {
    const cloud = fakeCloud();
    cloud.runtime(runtime("rt-box-2", BOX));
    cloud.put(summary("s1", { runtime_id: "rt-box-2" }));
    cloud.put(summary("s2", { runtime_id: "rt-other", computer_id: "c-2" }));
    const { hub } = windowOn(cloud, {});
    await until(() => hub.summary("s2") !== undefined);
    const entry = (session_id: string, computer?: string) => ({
      request_id: `r-${session_id}`,
      method: "turn.submit" as const,
      params: { session_id, ...(computer ? { computer } : {}) },
      at: Date.now(),
      epoch: 1,
    });
    // rt-box is gone from Cloud's list: the entry itself says which computer it was on.
    expect(hub.resendable("rt-box")(entry("s1", "c-1"))).toBe(true);
    expect(hub.resendable("rt-box")(entry("s1"))).toBe(false);
    expect(hub.resendable("rt-box-2")(entry("s1"))).toBe(true);
    // Another computer's runtime, and a rewritten journal: never.
    expect(hub.resendable("rt-box")(entry("s2", "c-1"))).toBe(false);
    expect(hub.resendable("rt-box")({ ...entry("s1", "c-1"), epoch: 2 })).toBe(false);
  });

  test("the connection to a Cloud computer keeps its waiting calls under the computer, where the runtime it wakes as finds them; a Mac's keeps them under its runtime", async () => {
    const cloud = fakeCloud();
    cloud.runtime(runtime("rt-box", BOX));
    cloud.runtime(runtime("rt-mac-2", { computer_id: "c-mac-2", kind: "laptop" }));
    cloud.put(summary("s1", { runtime_id: "rt-box" }));
    cloud.put(
      summary("s2", {
        runtime_id: "rt-mac-2",
        computer_id: "c-mac-2",
        where: { kind: "laptop", name: "Mac 2" },
      }),
    );
    const kv = deviceStore();
    const outboxes = new Map<string, Outbox>();
    const hub = new SyncHub({
      pages: onlyPage(),
      api: cloud.api,
      kv,
      home: () => ({ runtimeId: "rt-mac", client: null }),
      endpoint: (id) => ({ url: `wss://relay.test/${id}`, token: "t" }),
      connect: ((
        url: string,
        _token: unknown,
        onState: ((s: ConnectionState) => void) | undefined,
        options: { outbox: Outbox },
      ) => {
        outboxes.set(url.split("/").pop()!, options.outbox);
        queueMicrotask(() => onState?.("open"));
        return fakeRuntimeClient().client;
      }) as never,
    });
    hubs.push(hub);
    hub.start();
    await until(() => hub.summary("s2") !== undefined);
    hub.preconnect("s1");
    hub.preconnect("s2");
    const waiting = (request_id: string, session_id: string) => ({
      request_id,
      method: "turn.submit" as const,
      params: { session_id, request_id },
      at: Date.now(),
    });
    await outboxes.get("rt-box")!.put(waiting("r1", "s1"));
    await outboxes.get("rt-mac-2")!.put(waiting("r2", "s2"));
    expect(
      [...kv.data.keys()]
        .filter((k) => k.includes("outbox/"))
        .map((k) => k.slice(k.indexOf("outbox/"))),
    ).toEqual(["outbox/computer/c-1/r1", "outbox/runtime/rt-mac-2/r2"]);
    // The computer sleeps and wakes as rt-box-2, which the chat's summary names before the runtime's own change gets here.
    cloud.runtime(runtime("rt-box", { ...BOX, online: false, computer_state: "suspended" }));
    cloud.put(
      summary("s1", {
        runtime_id: "rt-box-2",
        where: { kind: "cloud", name: "Cloud computer 1", online: true },
      }),
    );
    await until(() => hub.summary("s1")?.runtime_id === "rt-box-2");
    hub.preconnect("s1");
    expect((await outboxes.get("rt-box-2")!.load()).map((e) => e.request_id)).toEqual(["r1"]);
  });

  /** A chat New chat started in Cloud, as Cloud answered its placement: the session, the id its computer will give it, and the start's call. */
  const queuedStart = (): QueuedStart => ({
    session_id: "s-new",
    workspace_id: "w-new",
    call: {
      id: "call-start",
      request_id: "req-1",
      method: "workspace.create",
      status: "queued",
      created_at: "2026-11-13T12:00:00.000Z",
    },
    start: {
      computer_id: "c-rt-box",
      workspace_id: "placed-1",
      repo: "acme/api",
      engine: "caveman",
      task: "Rename the billing route",
      request_id: "req-1",
      with_task: true,
    },
  });

  test("a chat started in Cloud is the person's from Send: listed on Cloud with its message waiting, until its computer's own summary takes its place", async () => {
    const cloud = fakeCloud();
    const { hub } = windowOn(cloud, {});
    const start = queuedStart();
    cloud.startCall(start.session_id, start.call);
    await hub.startQueued(start);
    // Listed as its own summary will be, on "Cloud", under the id its computer will give it: the chat opens now.
    expect(hub.summary("s-new")).toMatchObject({
      workspace_id: "w-new",
      title: "Rename the billing route",
      repo: "acme/api",
      engine: "caveman",
      where: { kind: "cloud", name: "Cloud" },
      status: "idle",
    });
    expect(hub.startAt("w-new")?.session_id).toBe("s-new");
    // Its first message shows as a send queued in Cloud does, under the id the runtime's own message will carry.
    expect(hub.queuedCalls("s-new")).toEqual([
      {
        call: start.call,
        line: "Queued · waking Cloud",
        text: "Rename the billing route",
        itemId: await submittedMessageId("s-new", "req-1:task"),
      },
    ]);
    // Its computer made it: Cloud's list carries it, and that summary is the chat from here.
    cloud.ran("s-new", "req-1");
    cloud.runtime(runtime("rt-box"));
    cloud.put(
      summary("s-new", {
        workspace_id: "w-new",
        runtime_id: "rt-box",
        computer_id: "c-rt-box",
        title: "Rename the billing route",
      }),
    );
    await until(() => hub.startOf("s-new") === undefined);
    expect(hub.summary("s-new")).toMatchObject({ runtime_id: "rt-box", workspace_id: "w-new" });
    expect(hub.startMoved("w-new")).toBeUndefined();
    // The start ran: nothing of the queue stays under the message, which is the runtime's own from here.
    await until(() => hub.queuedCalls("s-new").length === 0);
  });

  test("a start outlives the page that made it, and one its computer did not run is this window's to run: said failed, taken live, then let go", async () => {
    const cloud = fakeCloud();
    const kv = deviceStore();
    const page = () => {
      const hub = new SyncHub({
        pages: onlyPage(),
        api: cloud.api,
        kv,
        home: () => ({ runtimeId: "rt-mac", client: null }),
        endpoint: (id) => ({ url: `wss://relay.test/${id}`, token: "t" }),
        connect: ((_url: string, _token: unknown, onState?: (s: ConnectionState) => void) => {
          queueMicrotask(() => onState?.("open"));
          return fakeRuntimeClient().client;
        }) as never,
      });
      hubs.push(hub);
      hub.start();
      return hub;
    };
    const first = page();
    const start = queuedStart();
    cloud.startCall(start.session_id, start.call);
    await first.startQueued(start);
    await until(() => [...kv.data.keys()].some((k) => k.endsWith("chats/starts")));
    first.stop();
    // A computer on a runtime from before queued starts took the mail and ran nothing: Cloud says the call failed.
    cloud.ran("s-new", "req-1", "failed");
    const second = page();
    await until(() => second.startsFailed().length === 1);
    expect(second.summary("s-new")).toMatchObject({ workspace_id: "w-new" });
    expect(second.startsFailed()[0]).toMatchObject({
      session_id: "s-new",
      start: { request_id: "req-1", workspace_id: "placed-1" },
    });
    // The window runs it as its own call, under the same request id: the message waits for that, with no word of the queue.
    second.startLive("s-new");
    expect(second.startsFailed()).toEqual([]);
    expect(second.queuedCalls("s-new")[0]).toMatchObject({
      text: "Rename the billing route",
      line: null,
    });
    // It ran (or the person gave it up): the chat this window showed meanwhile goes.
    second.startSettled("s-new");
    expect(second.summary("s-new")).toBeUndefined();
    expect(second.startOf("s-new")).toBeUndefined();
  });

  test("a chat its computer made under another id than the one it opened under is followed there", async () => {
    const cloud = fakeCloud();
    const { hub } = windowOn(cloud, {});
    const start = queuedStart();
    cloud.startCall(start.session_id, start.call);
    await hub.startQueued(start);
    cloud.runtime(runtime("rt-box"));
    cloud.put(
      summary("s-new", { workspace_id: "w-other", runtime_id: "rt-box", computer_id: "c-rt-box" }),
    );
    await until(() => hub.startOf("s-new") === undefined);
    expect(hub.startMoved("w-new")).toBe("w-other");
  });
});

describe("state/sync/latency", () => {
  afterEach(() => vi.useRealTimers());

  test("p50 and p95 per path and way, over the last samples", () => {
    const meter = new LatencyMeter();
    for (let ms = 1; ms <= 100; ms++) meter.record("event", "relay", ms);
    meter.record("event", "direct", 12);
    meter.record("open", "cache", -3); // two clocks: never below zero
    expect(meter.stats()).toEqual([
      { path: "event", via: "direct", count: 1, p50: 12, p95: 12 },
      { path: "event", via: "relay", count: 100, p50: 50, p95: 95 },
      { path: "open", via: "cache", count: 1, p50: 0, p95: 0 },
    ]);
    for (let i = 0; i < 300; i++) meter.record("send", "relay", 7);
    expect(meter.stats().find((s) => s.path === "send")?.count).toBe(200);
    expect(quantile([], 0.5)).toBe(0);
  });

  test("an event's delay counts from its runtime's commit, to the millisecond when the runtime says it", () => {
    const now = Date.parse("2026-10-21T12:00:00.250Z");
    expect(eventDelay({ at: "2026-10-21T12:00:00.200Z" }, now)).toBe(50);
    expect(eventDelay({ at: "2026-10-21T12:00:00.000Z", committed_ms: now - 8 }, now)).toBe(8);
  });

  test("a status change's delay counts from the runtime's stamp; no change, or a stamp from before an outage, is no sample", () => {
    const now = Date.parse("2026-10-22T12:00:00.400Z");
    const working = { status: "working", last_activity_at: "2026-10-22T12:00:00.100Z" };
    expect(statusDelay({ status: "idle" }, working, now)).toBe(300);
    expect(statusDelay({ status: "working" }, working, now)).toBeUndefined();
    expect(statusDelay(undefined, working, now)).toBeUndefined();
    expect(
      statusDelay(
        { status: "idle" },
        { status: "working", last_activity_at: "2026-10-22T11:58:00.000Z" },
        now,
      ),
    ).toBeUndefined();
    expect(
      statusDelay({ status: "idle" }, { status: "working", last_activity_at: "not a time" }, now),
    ).toBeUndefined();
  });

  test("the report goes to Cloud a minute at a time while there is something new, and stops for a Cloud without the ingest", async () => {
    vi.useFakeTimers();
    const meter = new LatencyMeter();
    const sent: LatencyReport[] = [];
    let answer: "ok" | "missing" | "down" = "down";
    const api = {
      latency: async (report: LatencyReport) => {
        if (answer === "down") throw new TypeError("fetch failed");
        if (answer === "missing") throw new CloudError(404, undefined, "not found");
        sent.push(report);
      },
    };
    const stop = reportLatency(meter, api, "web", 60_000);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(sent).toEqual([]); // nothing measured yet
    meter.record("event", "relay", 40);
    await vi.advanceTimersByTimeAsync(60_000); // Cloud down: tried, not counted as sent
    answer = "ok";
    await vi.advanceTimersByTimeAsync(60_000);
    expect(sent).toEqual([
      {
        client: "web",
        window_s: 60,
        label: "measured",
        paths: [{ path: "event", via: "relay", count: 1, p50_ms: 40, p95_ms: 40 }],
      },
    ]);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(sent).toHaveLength(1); // nothing new
    answer = "missing";
    meter.record("event", "relay", 41);
    await vi.advanceTimersByTimeAsync(60_000);
    answer = "ok";
    meter.record("event", "relay", 42);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(sent).toHaveLength(1); // that Cloud has no ingest: not asked again
    stop();
  });

  test("a Cloud that does not know a path or way yet refuses the report: the others still go, and that one is not sent again", async () => {
    vi.useFakeTimers();
    const meter = new LatencyMeter();
    const sent: LatencyReport["paths"][] = [];
    let asked = 0;
    const api = {
      latency: async (report: LatencyReport) => {
        asked++;
        // An older Cloud: no "list" way, and the whole report refused for it.
        if (report.paths.some((p) => p.via === "list"))
          throw new CloudError(
            400,
            "cave_bad_request",
            "via is loopback, relay, direct, copy, queue or cache.",
          );
        sent.push(report.paths);
      },
    };
    const stop = reportLatency(meter, api, "desktop", 60_000);
    meter.record("event", "relay", 40);
    meter.record("status", "list", 250);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(sent).toEqual([[{ path: "event", via: "relay", count: 1, p50_ms: 40, p95_ms: 40 }]]);
    expect(asked).toBe(3); // the report, then each path alone
    meter.record("event", "relay", 30);
    meter.record("status", "list", 260);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(sent).toEqual([
      [{ path: "event", via: "relay", count: 1, p50_ms: 40, p95_ms: 40 }],
      [{ path: "event", via: "relay", count: 1, p50_ms: 30, p95_ms: 30 }],
    ]);
    expect(asked).toBe(4); // the refused path is no longer sent
    stop();
  });

  test("each sample is reported once: a report covers what was measured since the last one; a Cloud that keeps no telemetry is not asked again", async () => {
    vi.useFakeTimers();
    const meter = new LatencyMeter();
    const sent: LatencyReport["paths"][] = [];
    let answer: "ok" | "busy" | "none" = "ok";
    const api = {
      latency: async (report: LatencyReport) => {
        if (answer === "busy") throw new CloudError(429, "cave_rate_limited", "slow down");
        if (answer === "none") throw new CloudError(503, undefined, "no telemetry store");
        sent.push(report.paths);
      },
    };
    const stop = reportLatency(meter, api, "desktop", 60_000);
    for (const ms of [10, 20, 30]) meter.record("send", "relay", ms);
    await vi.advanceTimersByTimeAsync(60_000);
    meter.record("send", "relay", 500);
    answer = "busy"; // not taken: these wait for the next round, with what comes meanwhile
    await vi.advanceTimersByTimeAsync(60_000);
    answer = "ok";
    meter.record("send", "relay", 700);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(sent).toEqual([
      [{ path: "send", via: "relay", count: 3, p50_ms: 20, p95_ms: 30 }],
      [{ path: "send", via: "relay", count: 2, p50_ms: 500, p95_ms: 700 }],
    ]);
    expect(meter.stats()[0]?.count).toBe(5); // the overlay still shows the rolling window
    answer = "none";
    meter.record("send", "relay", 1);
    await vi.advanceTimersByTimeAsync(60_000);
    answer = "ok";
    meter.record("send", "relay", 2);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(sent).toHaveLength(2);
    stop();
  });

  test("wake hints are bounded like Cloud bounds them: one per computer per 30 s, five per device per minute", () => {
    let now = 0;
    const asked: string[] = [];
    const hints = new WakeHints(
      { wakeHint: async (id, reason) => void asked.push(`${id}:${reason}`) },
      () => now,
    );
    expect(hints.hint("c1", "typing")).toBe(true);
    expect(hints.hint("c1", "typing")).toBe(false);
    now += 30_000;
    expect(hints.hint("c1", "open")).toBe(true);
    for (const id of ["c2", "c3", "c4"]) expect(hints.hint(id, "open")).toBe(true);
    expect(hints.hint("c5", "open")).toBe(false); // five in this minute already
    now += 60_000;
    expect(hints.hint("c5", "open")).toBe(true);
    expect(asked).toEqual(["c1:typing", "c1:open", "c2:open", "c3:open", "c4:open", "c5:open"]);
  });

  test("the overlay marks what breaks a budget this device can hold alone", () => {
    expect(budgetOf("event", "direct")).toBe(50);
    expect(budgetOf("event", "loopback")).toBe(50);
    expect(budgetOf("open", "cache")).toBe(100);
    expect(budgetOf("event", "relay")).toBeNull();
  });

  test("the meter's snapshot keeps its identity until a sample changes it", () => {
    const meter = new LatencyMeter();
    const empty = meter.snapshot();
    expect(meter.snapshot()).toBe(empty);
    meter.record("open", "cache", 20);
    const one = meter.snapshot();
    expect(one).not.toBe(empty);
    expect(one).toHaveLength(1);
    expect(meter.snapshot()).toBe(one);
  });
});

describe("state/sync/lines", () => {
  const where = (over: Partial<WhereView>): WhereView => ({
    kind: "cloud",
    name: "api-box",
    runtimeId: "r",
    computerId: "c",
    online: true,
    asleep: false,
    ...over,
  });

  test("a live chat says nothing; every other state says why and that it comes back", () => {
    expect(sourceLine({ kind: "live" }, where({}))).toBeNull();
    expect(sourceLine({ kind: "loading" }, where({}))).toBeNull();
    expect(sourceLine({ kind: "reconnecting" }, where({}))).toBe("Reconnecting");
    expect(
      sourceLine(
        { kind: "ended", reason: "lease_lost", message: "This chat moved to another computer." },
        where({}),
      ),
    ).toBe("This chat moved to another computer. Reconnecting");
    expect(sourceLine({ kind: "copy", through: 4 }, where({ online: false, asleep: true }))).toBe(
      "Asleep. Sending wakes it.",
    );
    expect(
      sourceLine(
        { kind: "copy", through: 4 },
        where({ kind: "laptop", name: "Julius's MacBook", online: false }),
      ),
    ).toBe("Julius's MacBook is asleep. Sending continues this chat on a Cloud computer.");
    expect(sourceLine({ kind: "copy", through: 4 }, where({ online: true }))).toBe(
      "Can't reach api-box right now. Showing Caveman's copy. Reconnecting",
    );
  });

  test("once a send waits for an asleep Cloud computer, the line says it is waking, not that sending would wake it", () => {
    expect(
      sourceLine({ kind: "copy", through: 4 }, where({ online: false, asleep: true }), true),
    ).toBe("Waking api-box");
    expect(sourceLine({ kind: "copy", through: 4 }, where({ online: false }), true)).toBe(
      "Waking api-box",
    );
    expect(
      sourceLine(
        { kind: "copy", through: 4 },
        where({ kind: "laptop", name: "Julius's MacBook", online: false }),
        true,
      ),
    ).toBe("Julius's MacBook is asleep. Sending continues this chat on a Cloud computer.");
  });

  test("a Mac that has not allowed this device: the line says so, with the code to check, whatever the view reads", () => {
    const approval = {
      title: "Waiting for MacBook Pro to allow this browser",
      detail:
        "On MacBook Pro, choose Allow when it asks, and check it shows 482913. You only do this once.",
    };
    expect(
      sourceLine(
        { kind: "copy", through: 2 },
        where({ kind: "laptop", name: "MacBook Pro" }),
        false,
        approval,
      ),
    ).toBe(
      "Waiting for MacBook Pro to allow this browser. On MacBook Pro, choose Allow when it asks, and check it shows 482913. You only do this once.",
    );
    expect(
      sourceLine(
        { kind: "loading" },
        where({ kind: "laptop", name: "MacBook Pro" }),
        false,
        approval,
      ),
    ).toContain("482913");
  });

  test("a reattach says Reconnecting only once it is overdue: a chat shown again says nothing, so nothing jumps", () => {
    expect(sourceLine(heldFeed({ kind: "reconnecting" }, false), where({}))).toBeNull();
    expect(sourceLine(heldFeed({ kind: "reconnecting" }, true), where({}))).toBe("Reconnecting");
    // Every other state reads as it is.
    const ended = { kind: "ended", reason: "closed", message: "The runtime stopped." } as const;
    expect(heldFeed(ended, false)).toBe(ended);
    expect(heldFeed(null, false)).toBeNull();
  });
});

describe("state/sync/mac-here", () => {
  // The person's Mac as a browser window stands with it (web-window.ts macHere), the one next step it names (macNext)
  // and the three steps to it (macSteps): a window with no computer behind it says where the Mac is, never nothing.

  const list = (...all: RuntimeState[]) => ({
    runtimes: new Map(all.map((r) => [r.runtime_id, r])),
  });
  const mac = (id: string, over: Partial<RuntimeState> = {}) =>
    runtime(id, { kind: "laptop", name: id, online: true, ...over });
  const nobody = () => undefined;
  const never = () => false;
  const said = (answers: Record<string, MacAnswer>) => (id: string) => answers[id];

  test("no Mac signed in: the download is the step, and none of the three is done", () => {
    for (const runtimes of [null, list(), list(runtime("box", { kind: "cloud" }))]) {
      const here = macHere(runtimes, nobody, never);
      expect(here).toEqual({ kind: "none" });
      expect(macNext(here, true)?.action).toEqual({ kind: "download", label: "Download for Mac" });
      expect(macSteps(here).map((s) => s.done)).toEqual([false, false, false]);
    }
    expect(DOWNLOAD_URL).toBe("https://caveman.so/download");
  });

  test("no Mac signed in, on a computer that is not a Mac: it says the app is Mac only today and the web works, and offers no download", () => {
    const next = macNext({ kind: "none" }, false);
    expect(next).toEqual({
      title: "The desktop app is Mac only today",
      line: "The desktop app is Mac only today. The web app works now.",
      action: null,
    });
    // The Mac's own steps (open it, allow this browser) do not depend on what this browser runs on.
    expect(macNext({ kind: "asleep", name: "Studio" }, false)?.title).toBe(
      "Open Caveman Code on Studio",
    );
  });

  test("a Mac that is not on line is named, with nothing for this browser to press", () => {
    const here = macHere(list(mac("Studio", { online: false })), nobody, () => true);
    expect(here).toEqual({ kind: "asleep", name: "Studio" });
    expect(macNext(here)).toMatchObject({ title: "Open Caveman Code on Studio", action: null });
    expect(macSteps(here)).toEqual([
      { id: "get", label: "Get Caveman Code for Mac", done: true },
      { id: "open", label: "Open it on Studio", done: false },
      { id: "allow", label: "Allow this browser", done: false },
    ]);
    // A Mac removed in Cloud is no Mac.
    expect(macHere(list(mac("Old", { computer_state: "deleted" })), nobody, never)).toEqual({
      kind: "none",
    });
  });

  test("on line and never asked: connecting is the step, to that Mac", () => {
    const studio = mac("Studio");
    const here = macHere(list(studio), nobody, never);
    expect(here).toEqual({
      kind: "ask",
      name: "Studio",
      place: { kind: "mac", name: "Studio", runtimeId: "Studio", computerId: studio.computer_id },
    });
    expect(macNext(here)?.action).toMatchObject({ kind: "connect", label: "Connect to Studio" });
    expect(macSteps(here).map((s) => s.done)).toEqual([true, true, false]);
  });

  test("the Mac's screen is asking: what to do there, with this browser's own code", () => {
    const here = macHere(
      list(mac("Studio")),
      said({ Studio: { status: "pending", code: "TQ4-K9P" } }),
      never,
    );
    expect(here).toEqual({ kind: "waiting", name: "Studio", code: "TQ4-K9P" });
    expect(macNext(here)).toMatchObject({
      line: "On Studio, choose Allow, and check it shows TQ4-K9P. You only do this once.",
      action: null,
    });
    expect(
      macNext(macHere(list(mac("Studio")), said({ Studio: { status: "pending" } }), never))?.line,
    ).toBe("On Studio, choose Allow. You only do this once.");
  });

  test("refused, it says how to undo that; let in, nothing is left to do", () => {
    const refused = macHere(
      list(mac("Studio")),
      said({ Studio: { status: "refused" } }),
      () => true,
    );
    expect(refused).toEqual({ kind: "refused", name: "Studio" });
    expect(macNext(refused)?.action).toBeNull();
    const ready = macHere(list(mac("Studio")), nobody, () => true);
    expect(ready).toEqual({ kind: "ready", name: "Studio" });
    expect(macNext(ready)).toBeNull();
    expect(macSteps(ready).every((s) => s.done)).toBe(true);
  });

  test("with several Macs on line, the one furthest along is the one spoken of", () => {
    const macs = list(mac("Air"), mac("Studio"), mac("Mini", { online: false }));
    // One let this browser in: the window is as good as on it, whatever the other says.
    expect(macHere(macs, said({ Air: { status: "refused" } }), (id) => id === "Studio")).toEqual({
      kind: "ready",
      name: "Studio",
    });
    // One is asking now: that question comes before connecting to another.
    expect(macHere(macs, said({ Air: { status: "pending", code: "AAA" } }), never)).toMatchObject({
      kind: "waiting",
      name: "Air",
    });
    // A refusal on one Mac does not hide another that was never asked.
    expect(macHere(macs, said({ Air: { status: "refused" } }), never)).toMatchObject({
      kind: "ask",
      name: "Studio",
    });
  });

  test("Macs Cloud has never heard from are spoken of, and never break the window", () => {
    // A Mac signed in during its first run has no link yet (it runs once sync or Remote control is on): Cloud's list
    // says last_seen_at null for it, ordered last_seen_at DESC NULLS LAST, then by id. Two of them on one account threw
    // here, above every error screen, and the window drew nothing (0.1.5, signed in on a second Mac).
    const fresh = (id: string) => mac(id, { online: false, last_seen_at: null });
    expect(macHere(list(fresh("Air"), fresh("Mini")), nobody, never)).toEqual({
      kind: "asleep",
      name: "Air",
    });
    // One heard from comes first; the never heard from after it, whatever the order they arrive in.
    const heard = mac("Studio", { online: false, last_seen_at: "2026-11-16T11:00:00.000Z" });
    expect(macHere(list(fresh("Air"), heard, fresh("Mini")), nobody, never)).toEqual({
      kind: "asleep",
      name: "Studio",
    });
    expect(macHere(list(heard, fresh("Air"), fresh("Mini")), nobody, never)).toEqual({
      kind: "asleep",
      name: "Studio",
    });
    // On line, it is the one to connect to.
    expect(macHere(list(fresh("Air"), mac("Studio"), fresh("Mini")), nobody, never)).toMatchObject({
      kind: "ask",
      name: "Studio",
    });
  });

  const app = (nothingYet: boolean): WebWindow => ({ kind: "app", failed: false, nothingYet });

  test("off a Mac with no Mac of theirs: the web app's steps, never the Mac's", () => {
    const none = { kind: "none" } as const;
    expect(webSteps(none, app(true), "on", null, false)).toEqual([
      { id: "chat", label: "Start a chat in Cloud", done: false },
    ]);
    // Chats exist: the step is done. Cloud says there is no plan: choosing one comes first.
    expect(webSteps(none, app(false), "on", null, false)?.map((s) => s.done)).toEqual([true]);
    expect(
      webSteps(none, app(true), "on", true, false)?.map((s) => [s.id, s.label, s.done]),
    ).toEqual([
      ["plan", "Choose a plan", false],
      ["chat", "Start a chat in Cloud", false],
    ]);
    // A plan is only offered when Cloud says the account has none; unknown is not offered.
    expect(webSteps(none, app(true), "on", false, false)?.map((s) => s.id)).toEqual(["chat"]);
    // Cloud off: nothing here can be done, so nothing is offered.
    expect(webSteps(none, app(true), "off", true, false)).toEqual([]);
    expect(webSteps(none, { kind: "loading" }, "on", null, false)).toEqual([]);
    for (const s of webSteps(none, app(true), "on", true, false) ?? [])
      expect(s.label).not.toMatch(/mac/i);
  });

  test("on a Mac, or with a Mac of theirs signed in: the Mac steps apply", () => {
    expect(webSteps({ kind: "none" }, app(true), "on", null, true)).toBeNull();
    expect(
      webSteps({ kind: "asleep", name: "Ada's MacBook" }, app(true), "on", null, false),
    ).toBeNull();
    expect(
      webSteps({ kind: "waiting", name: "Ada's MacBook" }, app(true), "on", true, false),
    ).toBeNull();
  });
});

describe("state/sync/message-id", () => {
  // The runtime derives both ids itself (packages/runtime session-protocol/store.ts); its store.test.ts pins the same
  // values, so a device and a computer can never come to name one chat or one message differently.
  test("the id a Cloud computer gives the chat Cloud placed is told here before the computer has it", async () => {
    expect(await placedWorkspaceId("0195A1B2-C3D4-7E5F-8A9B-0C1D2E3F4A5B")).toBe(
      "dacebe5f-f933-4d69-abb0-bd3245cac8a4",
    );
    // Cloud's ids are read whatever their case.
    expect(await placedWorkspaceId("0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b")).toBe(
      "dacebe5f-f933-4d69-abb0-bd3245cac8a4",
    );
  });

  test("a chat's first message is the request `<start's request id>:task`", async () => {
    expect(await submittedMessageId("ses-1", "req-1:task")).toMatch(/^sp-msg:[0-9a-f]{24}$/);
    expect(await submittedMessageId("ses-1", "req-1:task")).not.toBe(
      await submittedMessageId("ses-1", "req-1"),
    );
  });
});

describe("state/sync/model-connections", () => {
  // The person's connections in Caveman Cloud, written from a page that holds their own Cloud session (a Cloud
  // computer's runtime may change none): which routes are asked, with what, and that no write keeps what was pasted.

  const auth = {
    base: "https://cloud.test",
    headers: async () => ({ authorization: "Bearer client" }),
    renew: async () => false,
    credentials: "omit" as const,
  };
  const plan = (id: string, position: number): CloudConnection => ({
    id,
    kind: "claude_plan",
    provider: "anthropic",
    label: "",
    position,
    status: "ready",
    serves: ["claude-agent"],
  });

  /** A Cloud that keeps an ordered list and records every request made of it. */
  function cloud(start: ReadonlyArray<CloudConnection>) {
    let connections = [...start];
    const asked: Array<{
      method: string;
      path: string;
      body: unknown;
      headers: Record<string, string>;
    }> = [];
    const fetchImpl = (async (url: string, init: RequestInit = {}) => {
      const path = url.replace("https://cloud.test", "");
      const method = init.method ?? "GET";
      const body = typeof init.body === "string" ? JSON.parse(init.body) : undefined;
      asked.push({ method, path, body, headers: init.headers as Record<string, string> });
      const answer = (value: unknown, status = 200) =>
        new Response(JSON.stringify(value), {
          status,
          headers: { "content-type": "application/json" },
        });
      if (method === "POST" && path === "/api/v1/code/model-connections") {
        if (body.token === "refused")
          return answer(
            {
              error: {
                code: "cave_code_connection_refused",
                message: "Anthropic did not accept that token.",
              },
            },
            400,
          );
        connections = [...connections, plan("new", connections.length)];
        return answer({ connection: connections.at(-1) }, 201);
      }
      if (method === "PATCH" && path === "/api/v1/code/model-connections/order") {
        connections = (body.ids as string[]).map((id, position) => ({
          ...connections.find((c) => c.id === id)!,
          position,
        }));
        return answer({});
      }
      if (method === "DELETE") {
        connections = connections
          .filter((c) => `/api/v1/code/model-connections/${c.id}` !== path)
          .map((c, position) => ({ ...c, position }));
        return new Response(null, { status: 204 });
      }
      // Cloud lists in no promised order: position says it.
      return answer({ connections: [...connections].reverse(), kinds: {} });
    }) as unknown as typeof fetch;
    return { api: cloudConnections(auth, fetchImpl), asked };
  }

  test("the list is Cloud's model-connections route, on the person's own session", async () => {
    const { api, asked } = cloud([plan("a", 0)]);
    expect((await api.list()).connections.map((c) => c.id)).toEqual(["a"]);
    expect(asked).toEqual([
      {
        method: "GET",
        path: "/api/v1/code/model-connections",
        body: undefined,
        headers: { accept: "application/json", authorization: "Bearer client" },
      },
    ]);
  });

  test("a Claude plan is added by the token its CLI printed, sent once, and the answer is the list", async () => {
    const { api, asked } = cloud([plan("a", 0)]);
    const list = await api.addClaudePlan("the-pasted-token");
    expect(asked[0]).toMatchObject({
      method: "POST",
      path: "/api/v1/code/model-connections",
      body: { kind: "claude_plan", token: "the-pasted-token" },
    });
    expect(asked[0]!.headers).toMatchObject({
      "content-type": "application/json",
      "x-cave-csrf": "1",
    });
    // Nothing after the one POST carries the token again.
    expect(JSON.stringify(asked.slice(1))).not.toContain("the-pasted-token");
    expect(list.connections.map((c) => c.id).sort()).toEqual(["a", "new"]);
    expect(JSON.stringify(list)).not.toContain("the-pasted-token");
  });

  test("a token Cloud refuses fails in Cloud's own words", async () => {
    const { api } = cloud([]);
    const error = await api.addClaudePlan("refused").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(CloudError);
    expect((error as CloudError).message).toBe("Anthropic did not accept that token.");
  });

  test("use first sends the whole order, read from Cloud first, with every id once", async () => {
    const { api, asked } = cloud([plan("a", 0), plan("b", 1), plan("c", 2)]);
    const list = await api.moveToTop("c");
    expect(asked.map((r) => `${r.method} ${r.path}`)).toEqual([
      "GET /api/v1/code/model-connections",
      "PATCH /api/v1/code/model-connections/order",
      "GET /api/v1/code/model-connections",
    ]);
    expect(asked[1]!.body).toEqual({ ids: ["c", "a", "b"] });
    expect([...list.connections].sort((x, y) => x.position - y.position).map((c) => c.id)).toEqual([
      "c",
      "a",
      "b",
    ]);
  });

  test("the order with one id first keeps every other id once, in place", () => {
    expect(orderWithFirst(["a", "b", "c"], "b")).toEqual(["b", "a", "c"]);
    expect(orderWithFirst(["a", "b", "c"], "a")).toEqual(["a", "b", "c"]);
    // An id Cloud does not list changes nothing.
    expect(orderWithFirst(["a", "b"], "z")).toEqual(["a", "b"]);
  });

  test("remove deletes the connection by its id and answers what is left", async () => {
    const { api, asked } = cloud([plan("a", 0), plan("b/2", 1)]);
    const list = await api.remove("a");
    expect(asked[0]).toMatchObject({ method: "DELETE", path: "/api/v1/code/model-connections/a" });
    expect(list.connections.map((c) => c.id)).toEqual(["b/2"]);
    // An id is one path segment, whatever it holds.
    await api.remove("b/2");
    expect(asked.at(-2)).toMatchObject({
      method: "DELETE",
      path: "/api/v1/code/model-connections/b%2F2",
    });
  });

  /** Cloud's 404 for a path it has no route for, and for a connection that is not there: the same code, two sentences. */
  const NO_ROUTE = { code: "cave_not_found", message: "No route matches this path." };
  const NO_CONNECTION = { code: "cave_not_found", message: "Connection not found." };
  const answering = (
    error: { code: string; message: string },
    list?: ReadonlyArray<CloudConnection>,
  ) =>
    (async (_url: string, init: RequestInit = {}) =>
      (init.method ?? "GET") === "GET" && list !== undefined
        ? new Response(JSON.stringify({ connections: list }), { status: 200 })
        : new Response(JSON.stringify({ error: { type: "cave_gateway_error", ...error } }), {
            status: 404,
            headers: { "content-type": "application/json" },
          })) as unknown as typeof fetch;
  const refusal = (asked: Promise<unknown>) =>
    asked.then(
      () => undefined,
      (e: unknown) => e,
    );

  test("a Cloud from before connections: the list and adding to it say it needs an update, never 'No route matches this path.'", async () => {
    const older = cloudConnections(auth, answering(NO_ROUTE));
    for (const asked of [older.list(), older.addClaudePlan(["sk-", "ant-oat01-pasted"].join(""))]) {
      const error = await refusal(asked);
      expect(error).toBeInstanceOf(CloudError);
      expect(error).toMatchObject({
        status: 404,
        code: "cave_not_found",
        message: "Your Caveman Cloud needs an update before it can connect plans.",
      });
    }
  });

  test("a 404 on a route that names a connection is that connection, not an older Cloud: 'Connection not found.'", async () => {
    // Cloud master's answer for a connection that is gone (registry.go notFound), and an older Cloud's for the route.
    for (const error of [NO_CONNECTION, NO_ROUTE]) {
      const cloud = cloudConnections(auth, answering(error, [plan("a", 0), plan("b", 1)]));
      for (const asked of [cloud.remove("gone"), cloud.moveToTop("b")])
        expect(await refusal(asked)).toMatchObject({
          status: 404,
          code: "cave_not_found",
          message: "Connection not found.",
        });
    }
  });
});

describe("state/sync/presence", () => {
  afterEach(() => vi.useRealTimers());

  const device = () => {
    const win = new EventTarget();
    const doc = Object.assign(new EventTarget(), {
      visibilityState: "visible" as DocumentVisibilityState,
    });
    // `lag`: the clock falls a little behind the timers, as a loaded machine's can.
    const clock = { lag: 0 };
    const presence = windowPresence(
      win as Window,
      doc as unknown as Document,
      () => Date.now() - clock.lag,
      60_000,
    );
    const changes: boolean[] = [];
    presence.subscribe(() => changes.push(presence.active()));
    return { win, doc, presence, changes, clock };
  };

  test("someone is at the device while its window is visible and had input lately; changes are told once each", () => {
    vi.useFakeTimers();
    const { win, doc, presence, changes } = device();
    expect(presence.active()).toBe(false); // launched, nobody has touched it
    win.dispatchEvent(new Event("pointermove"));
    win.dispatchEvent(new Event("keydown"));
    expect(presence.active()).toBe(true);
    doc.visibilityState = "hidden";
    doc.dispatchEvent(new Event("visibilitychange"));
    doc.visibilityState = "visible";
    doc.dispatchEvent(new Event("visibilitychange"));
    vi.advanceTimersByTime(59_999);
    expect(presence.active()).toBe(true);
    vi.advanceTimersByTime(1); // no input for the whole window: idle
    expect(presence.active()).toBe(false);
    expect(changes).toEqual([true, false, true, false]);
  });

  test("going idle is told even when the idle timer fires before the clock says the window is up", () => {
    vi.useFakeTimers();
    const { win, presence, changes, clock } = device();
    win.dispatchEvent(new Event("keydown"));
    clock.lag = 5;
    vi.advanceTimersByTime(60_000); // the timer fires; the clock still reads 5 ms short
    vi.advanceTimersByTime(5);
    expect(presence.active()).toBe(false);
    expect(changes).toEqual([true, false]);
  });
});

describe("state/sync/start-card", () => {
  // A first visit in a browser window (web-window.ts): who can get the desktop app, the free way beside the plans, and
  // the card a signed-in account with nothing yet is shown, with its one quiet line about sync.

  const APP = (nothingYet: boolean): WebWindow => ({ kind: "app", failed: false, nothingYet });

  test("the desktop app is for a Mac: Windows, Linux, an iPhone and an iPad are told it is not", () => {
    expect(canGetMacApp({ platform: "MacIntel", userAgent: "Macintosh", maxTouchPoints: 0 })).toBe(
      true,
    );
    expect(canGetMacApp({ userAgentData: { platform: "macOS" }, platform: "MacIntel" })).toBe(true);
    expect(canGetMacApp({ platform: "Win32", userAgent: "Windows NT 10.0" })).toBe(false);
    expect(canGetMacApp({ userAgentData: { platform: "Windows" } })).toBe(false);
    expect(canGetMacApp({ platform: "Linux x86_64" })).toBe(false);
    // They type with Command, so the shortcuts count them as a Mac (lib/platform.ts); no Mac app runs on them.
    expect(canGetMacApp({ platform: "iPhone" })).toBe(false);
    expect(canGetMacApp({ platform: "iPad" })).toBe(false);
    // An iPad asking for the desktop site calls itself a Mac, with a touch screen.
    expect(canGetMacApp({ platform: "MacIntel", userAgent: "Macintosh", maxTouchPoints: 5 })).toBe(
      false,
    );
    expect(canGetMacApp(undefined)).toBe(false);
  });

  test("the free way: the download on a Mac, the plain line on any other computer", () => {
    expect(freeWay(true)).toEqual({
      title: "Run it free on your computer",
      line: "Caveman Code runs on your own subscriptions and keys. No plan needed.",
      action: { label: "Download for Mac", url: DOWNLOAD_URL },
    });
    expect(freeWay(false)).toEqual({
      title: "Run it free on your computer",
      line: MAC_ONLY_LINE,
      action: null,
    });
    expect(MAC_ONLY_LINE).toBe("The desktop app is Mac only today. The web app works now.");
  });

  test("nothing yet and no Mac: the card has the free way, then Cloud with a plan, and the sync line", () => {
    const none: MacHere = { kind: "none" };
    expect(startCard(APP(true), none, { free: true, canMac: true })).toEqual({
      title: "Ways to start",
      rows: [
        {
          id: "free",
          title: "Run it free on your computer",
          line: "Caveman Code runs on your own subscriptions and keys. No plan needed.",
          action: { kind: "download", label: "Download for Mac" },
        },
        {
          id: "cloud",
          title: "Run it in Cloud",
          line: "Chats in Cloud come with a plan. Connect a repository, then send.",
          action: { kind: "unlock", label: "See plans" },
        },
      ],
      sync: "Turn on sync on your Mac to see your chats here",
    });
    expect(SYNC_LINE).toBe("Turn on sync on your Mac to see your chats here");
  });

  test("on a computer that is not a Mac the free row says so and has nothing to press; a plan is offered only to a Free account", () => {
    const card = startCard(APP(true), { kind: "none" }, { free: false, canMac: false })!;
    expect(card.rows[0]).toMatchObject({ id: "free", line: MAC_ONLY_LINE, action: null });
    // Cloud has not said, or the account holds a plan: no plans button.
    expect(card.rows[1]!.action).toBeNull();
    expect(
      startCard(APP(true), { kind: "none" }, { free: null, canMac: false })!.rows[1]!.action,
    ).toBeNull();
  });

  test("a Mac that is not on line is named instead of the download, and the sync line still shows", () => {
    const card = startCard(
      APP(true),
      { kind: "asleep", name: "Studio" },
      { free: true, canMac: true },
    )!;
    expect(card.rows[0]).toEqual({
      id: "mac",
      title: "Open Caveman Code on Studio",
      line: "Studio isn't on line. Open Caveman Code there and keep sync on.",
      action: null,
    });
    expect(card.sync).toBe(SYNC_LINE);
  });

  test("no card once there is a chat, a Mac on line, or no app yet", () => {
    const way = { free: true, canMac: true };
    // Synced chats are here: nothing to say about sync, nothing to start.
    expect(startCard(APP(false), { kind: "none" }, way)).toBeNull();
    const place = { kind: "mac", name: "Studio", runtimeId: "r", computerId: "c" } as const;
    for (const mac of [
      { kind: "ask", name: "Studio", place },
      { kind: "waiting", name: "Studio" },
      { kind: "refused", name: "Studio" },
      { kind: "ready", name: "Studio" },
    ] as const)
      expect(startCard(APP(true), mac, way)).toBeNull();
    expect(startCard({ kind: "loading" }, { kind: "none" }, way)).toBeNull();
    expect(startCard({ kind: "signed_out" }, { kind: "none" }, way)).toBeNull();
  });
});

describe("state/sync/web-window", () => {
  // A browser window Caveman Cloud serves has no runtime of its own (web-window.ts): its sidebar is Cloud's list of every
  // chat, an open chat rides the pool and follows its computer across a wake, and nothing here wakes a computer but a
  // send. The hub, the list and the feeds are the real ones; Cloud and the runtimes behind the relay are the fakes.

  const hubs: SyncHub[] = [];
  afterEach(() => {
    for (const h of hubs.splice(0)) h.stop();
  });

  /** A web window: no runtime of its own, Cloud's list, and fake runtimes behind the relay's pool. */
  const webWindowOn = (
    cloud: ReturnType<typeof fakeCloud>,
    runtimes: Record<string, ReturnType<typeof fakeRuntimeClient>>,
  ) => {
    const opened: string[] = [];
    const hub = new SyncHub({
      pages: onlyPage(),
      api: cloud.api,
      kv: idbOrderedKv(memoryKv()),
      home: () => ({ runtimeId: null, client: null }),
      endpoint: (id) => ({ url: `wss://relay.test/${id}`, token: "" }),
      connect: ((url: string, _token: unknown, onState?: (s: ConnectionState) => void) => {
        const id = url.split("/").pop()!;
        opened.push(id);
        queueMicrotask(() => onState?.("open"));
        return runtimes[id]!.client;
      }) as never,
    });
    hubs.push(hub);
    hub.start();
    return { hub, opened };
  };
  const view = () => {
    const shown: number[] = [];
    return {
      shown,
      sink: {
        reset: () => void (shown.length = 0),
        apply: (e: SessionEvent) => void shown.push(e.cursor),
      },
    };
  };
  const list = (runtimes: RuntimeState[]): Pick<ChatListSnapshot, "runtimes"> => ({
    runtimes: new Map(runtimes.map((r) => [r.runtime_id, r])),
  });
  const never = () => false;
  const always = () => true;

  test("a web window with no runtime of its own lists every chat from Cloud, on a Mac and in Cloud, one row each", async () => {
    const cloud = fakeCloud();
    cloud.runtime(
      runtime("rt-studio", { kind: "laptop", name: "Studio", computer_id: "c-studio" }),
    );
    cloud.runtime(runtime("rt-web", { name: "acme-web", computer_id: "c-web" }));
    cloud.runtime(
      runtime("rt-api", {
        name: "acme-api",
        computer_id: "c-api",
        online: false,
        computer_state: "suspended",
      }),
    );
    cloud.put(
      summary("s-mac", {
        runtime_id: "rt-studio",
        computer_id: "c-studio",
        where: { kind: "laptop", name: "Studio" },
        repo: "acme/web",
      }),
    );
    cloud.put(
      summary("s-web", {
        runtime_id: "rt-web",
        computer_id: "c-web",
        where: { kind: "cloud", name: "acme-web" },
        repo: "acme/web",
      }),
    );
    cloud.put(
      summary("s-api", {
        runtime_id: "rt-api",
        computer_id: "c-api",
        where: { kind: "cloud", name: "acme-api" },
        repo: "acme/api",
      }),
    );
    // The Chief, a setup chat and an automation's have their own pages.
    cloud.put(
      summary("s-chief", { runtime_id: "rt-studio", computer_id: "c-studio", kind: "chief" }),
    );
    const { hub, opened } = webWindowOn(cloud, {});
    await until(() => hub.list?.get().chats.size === 4);
    const rows = mergeChats([], hub.list!.get(), hub.homeRuntimeId());
    expect(rows.map((r) => [r.sessionId, r.computer.kind, r.synced?.where.kind, r.asleep])).toEqual(
      [
        ["s-mac", "laptop", "laptop", false],
        ["s-web", "caveman_cloud", "cloud", false],
        ["s-api", "caveman_cloud", "cloud", true],
      ],
    );
    // Every row is read through the hub: there is no runtime here to read it from.
    expect(rows.every((r) => r.synced?.remote === true && hub.throughHub(r.sessionId!))).toBe(true);
    // Listing them opened no connection and woke nothing.
    expect(opened).toEqual([]);
    expect(cloud.wakeHints).toEqual([]);
    expect(cloud.resumes).toEqual([]);
  });

  test("opening a chat connects through the pool, and it follows its computer across a wake to the runtime it woke as", async () => {
    const cloud = fakeCloud();
    const first = fakeRuntimeClient();
    const woken = fakeRuntimeClient();
    cloud.runtime(runtime("rt-1", { computer_id: "c-web", seq: 1 }));
    cloud.put(
      summary("s1", { runtime_id: "rt-1", computer_id: "c-web", head: 2, synced_through: 2 }),
    );
    first.append("s1");
    first.append("s1");
    cloud.copy("s1", 1, first.journal("s1").events.slice());
    const { hub, opened } = webWindowOn(cloud, { "rt-1": first, "rt-2": woken });
    await until(() => hub.summary("s1") !== undefined);
    const v = view();
    const states: string[] = [];
    hub.openFeed("s1", v.sink, (s) => states.push(s.kind));
    await until(() => v.shown.length === 2);
    expect(opened).toEqual(["rt-1"]);

    // It falls asleep: read from Cloud's copy, and the chat says so. Nothing is woken for the open chat.
    cloud.runtime(
      runtime("rt-1", { computer_id: "c-web", online: false, computer_state: "suspended", seq: 2 }),
    );
    await until(() => states.at(-1) === "copy");
    const where = mergeChats([], hub.list!.get(), null)[0]!.synced!.where;
    expect(sourceLine({ kind: "copy", through: 2 }, where)).toBe("Asleep. Sending wakes it.");
    expect(cloud.wakeHints).toEqual([]);

    // Cloud wakes it under a new runtime id (CONTRACT 5.3): the open chat carries on there, and so does its next send.
    for (const e of first.journal("s1").events) woken.journal("s1").events.push(e);
    woken.append("s1");
    cloud.runtime(runtime("rt-2", { computer_id: "c-web", seq: 3 }));
    await until(() => v.shown.length === 3);
    expect(v.shown).toEqual([1, 2, 3]);
    expect(opened).toEqual(["rt-1", "rt-2"]);
    await hub.clientFor("s1").call("turn.submit", {
      request_id: "r1",
      session_id: "s1",
      kind: "followup",
      input: { text: "go on" },
      options: {},
    } as never);
    expect(woken.calls.map((c) => c.method)).toEqual(["turn.submit"]);
    expect(cloud.posted).toEqual([]);
  });

  test("a send to a chat whose place is asleep wakes it once, and the chat then says it is waking", async () => {
    const cloud = fakeCloud();
    cloud.runtime(
      runtime("rt-1", { computer_id: "c-web", online: false, computer_state: "suspended" }),
    );
    cloud.put(summary("s1", { runtime_id: "rt-1", computer_id: "c-web" }));
    const { hub, opened } = webWindowOn(cloud, {});
    await until(() => hub.summary("s1") !== undefined);
    hub.openFeed("s1", view().sink, () => undefined);
    await hub.clientFor("s1").call("turn.submit", {
      request_id: "r1",
      session_id: "s1",
      kind: "followup",
      input: { text: "go on" },
      options: {},
    } as never);
    // One call in Cloud's queue, which wakes the computer for it; no hint beside, no connection tried.
    expect(cloud.queued()).toEqual(["s1/r1"]);
    expect(cloud.wakeHints).toEqual([]);
    expect(cloud.resumes).toEqual([]);
    expect(opened).toEqual([]);
    const queued = hub.queuedCalls("s1");
    expect(queued.map((q) => q.call.status)).toEqual(["queued"]);
    // Since when it wakes, for the line's seconds.
    expect(hub.wakingSince("s1")).toBe(Date.parse(queued[0]!.call.created_at));
    expect(waitLine("Waking Cloud", 1_000, 5_400)).toBe("Waking Cloud… 4s");
  });

  test("the runtime a web window quietly uses: a Mac that let this browser in, else a running Cloud computer, else none", () => {
    const studio = runtime("rt-studio", {
      kind: "laptop",
      name: "Studio",
      last_seen_at: "2026-11-10T10:00:00.000Z",
    });
    const web = runtime("rt-web", {
      computer_id: "c-web",
      last_seen_at: "2026-11-10T09:00:00.000Z",
    });
    const api = runtime("rt-api", {
      computer_id: "c-api",
      last_seen_at: "2026-11-10T11:00:00.000Z",
    });
    // A Mac that has not allowed this browser is never used by itself: it asks when one of its chats is opened.
    expect(quietHome(list([studio, web]), null, never)).toBe("rt-web");
    expect(quietHome(list([studio, web]), null, always)).toBe("rt-studio");
    // The one it has stays while it is on line; a Mac that comes back does not take the window over.
    expect(quietHome(list([studio, web, api]), "rt-web", always)).toBe("rt-web");
    expect(quietHome(list([studio, { ...web, online: false }, api]), "rt-web", never)).toBe(
      "rt-api",
    );
    // Asleep, deleted or refused by the relay: never one of those, so nothing is woken for the window.
    expect(
      quietHome(list([{ ...web, online: false, computer_state: "suspended" }]), "rt-web", always),
    ).toBeNull();
    expect(quietHome(list([{ ...web, computer_state: "deleted" }]), null, always)).toBeNull();
    expect(quietHome(list([web, api]), null, always, new Set(["rt-api"]))).toBe("rt-web");
    // A Cloud computer that woke under a new id: its newest runtime on line, never the one it left.
    const woken = runtime("rt-web-2", {
      computer_id: "c-web",
      seq: 9,
      last_seen_at: "2026-11-10T12:00:00.000Z",
    });
    expect(quietHome(list([{ ...web, seq: 3 }, woken]), null, never)).toBe("rt-web-2");
    expect(quietHome(list([]), null, always)).toBeNull();
    expect(quietHome(null, "rt-web", always)).toBeNull();
  });

  test("a window put on a Cloud computer follows it to the runtime it woke as; a Mac's runtime is its enrolment", () => {
    const chosen: CloudRuntime = {
      id: "rt-1",
      name: "acme-web",
      computer_id: "c-web",
      computer_name: "acme-web",
      computer_driver: "boat",
      last_seen_at: null,
    };
    const asleep = runtime("rt-1", { computer_id: "c-web", online: false, seq: 4 });
    const woken = runtime("rt-2", { computer_id: "c-web", seq: 5, name: "acme-web" });
    expect(followed(chosen, list([asleep]))).toBeUndefined();
    expect(followed(chosen, list([asleep, woken]))).toMatchObject({
      id: "rt-2",
      computer_id: "c-web",
      computer_driver: "boat",
    });
    expect(followed({ ...chosen, id: "rt-2" }, list([asleep, woken]))).toBeUndefined();
    const mac = asCloudRuntime(
      runtime("rt-studio", { kind: "laptop", name: "Studio", computer_id: "c-studio" }),
    );
    expect(mac).toMatchObject({ id: "rt-studio", name: "Studio", computer_driver: "local" });
    expect(
      followed(mac, list([runtime("rt-other", { kind: "laptop", computer_id: "c-studio" })])),
    ).toBeUndefined();
  });

  test("where a new chat can run: Cloud, or a Mac that is on line by its name; with neither, one sentence each on what to do", () => {
    const studio = runtime("rt-studio", {
      kind: "laptop",
      name: "Studio",
      computer_id: "c-studio",
    });
    const air = runtime("rt-air", {
      kind: "laptop",
      name: "Air",
      computer_id: "c-air",
      online: false,
    });
    const box = runtime("rt-web", { name: "acme-web" });
    // A Cloud computer is never a place by name: Cloud is one place.
    expect(chatPlaces(list([studio, air, box]), true)).toEqual({
      places: [
        { kind: "cloud", name: "Cloud" },
        { kind: "mac", name: "Studio", runtimeId: "rt-studio", computerId: "c-studio" },
      ],
      cloud: "on",
      lines: [],
    });
    expect(chatPlaces(list([air]), true).places).toEqual([{ kind: "cloud", name: "Cloud" }]);
    // Cloud off for the organization, a Mac on line: the Mac alone, and nothing to explain.
    expect(chatPlaces(list([studio]), false)).toMatchObject({
      places: [{ kind: "mac", name: "Studio" }],
      cloud: "off",
      lines: [],
    });
    // Cloud off and no Mac on line: it says so, and what to do.
    expect(chatPlaces(list([air]), false)).toEqual({
      places: [],
      cloud: "off",
      lines: [CLOUD_OFF_LINE, MAC_HERE_LINE],
    });
    expect(CLOUD_OFF_LINE).toBe("Cloud is off. Ask your admin.");
    expect(MAC_HERE_LINE).toBe(
      "To use your Mac here, turn on Settings > Remote control in Caveman Code on it.",
    );
    // Until Cloud has said, nothing is claimed either way.
    expect(chatPlaces(null, null)).toEqual({ places: [], cloud: null, lines: [] });
  });

  test("what the window shows: signed out, loading, nothing yet, and a list that cannot load over what it last had", () => {
    const chats = (size: number) => ({ size });
    expect(webWindow(null, null)).toEqual({ kind: "loading" });
    expect(webWindow(false, null)).toEqual({ kind: "signed_out" });
    // Cloud ended the sign-in while the window was open.
    expect(webWindow(true, { status: "signed_out", ready: true, chats: chats(3) })).toEqual({
      kind: "signed_out",
    });
    expect(webWindow(true, null)).toEqual({ kind: "loading" });
    expect(webWindow(true, { status: "loading", ready: false, chats: chats(0) })).toEqual({
      kind: "loading",
    });
    // A first visit: no chat anywhere.
    expect(webWindow(true, { status: "live", ready: true, chats: chats(0) })).toEqual({
      kind: "app",
      failed: false,
      nothingYet: true,
    });
    expect(webWindow(true, { status: "live", ready: true, chats: chats(2) })).toEqual({
      kind: "app",
      failed: false,
      nothingYet: false,
    });
    // Cloud cannot be reached: the app stays, on what this device kept, and says it is trying again.
    expect(webWindow(true, { status: "reconnecting", ready: true, chats: chats(2) })).toEqual({
      kind: "app",
      failed: true,
      nothingYet: false,
    });
    expect(webWindow(true, { status: "reconnecting", ready: false, chats: chats(0) })).toEqual({
      kind: "app",
      failed: true,
      nothingYet: false,
    });
  });

  test("a list that cannot load is asked for again by itself, and the window says so meanwhile", async () => {
    const cloud = fakeCloud();
    cloud.put(summary("s1"));
    cloud.setDown(true);
    const { hub } = webWindowOn(cloud, {});
    await until(() => hub.list?.get().status === "reconnecting");
    expect(webWindow(true, hub.list!.get())).toEqual({
      kind: "app",
      failed: true,
      nothingYet: false,
    });
    // Cloud is back: nobody pressed anything.
    cloud.setDown(false);
    await until(() => hub.list?.get().status === "live", 10_000);
    expect(webWindow(true, hub.list!.get())).toEqual({
      kind: "app",
      failed: false,
      nothingYet: false,
    });
    expect(cloud.lists()).toBeGreaterThanOrEqual(1);
  });

  test("a chat in Cloud that Cloud names no runtime for is asleep: its computer's runtime ended with its sleep", async () => {
    const cloud = fakeCloud();
    // The computer slept: its runtime is gone from Cloud's list, and the chat's row names none (or the one that ended).
    cloud.put(
      summary("s-none", {
        runtime_id: null as unknown as string,
        computer_id: "c-web",
        where: { kind: "cloud", name: "acme-web" },
      }),
    );
    cloud.put(
      summary("s-ended", {
        runtime_id: "rt-ended",
        computer_id: "c-web",
        where: { kind: "cloud", name: "acme-web" },
      }),
    );
    // A Mac that is off line is not "asleep" in Cloud's sense: its line says the Mac is asleep, by name.
    cloud.put(
      summary("s-mac", {
        runtime_id: "rt-off",
        computer_id: "c-studio",
        where: { kind: "laptop", name: "Studio" },
      }),
    );
    const { hub, opened } = webWindowOn(cloud, {});
    await until(() => hub.list?.get().chats.size === 3);
    const rows = mergeChats([], hub.list!.get(), hub.homeRuntimeId());
    expect(Object.fromEntries(rows.map((r) => [r.sessionId, r.asleep]))).toEqual({
      "s-none": true,
      "s-ended": true,
      "s-mac": false,
    });
    // Its chat says so in one line, with no machine's name in it.
    expect(
      sourceLine(
        { kind: "copy", through: 2 },
        rows.find((r) => r.sessionId === "s-none")!.synced!.where,
      ),
    ).toBe("Asleep. Sending wakes it.");
    expect(opened).toEqual([]);
    expect(cloud.wakeHints).toEqual([]);
  });
});
