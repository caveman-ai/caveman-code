import * as source from "./source.ts";
import { type Filters } from "../../lib/facets.ts";
import { parsePatch, type DiffFile } from "../../panels/diff/parsePatch.ts";
import { GITHUB_CONNECT_PATH } from "../../state/cloud.ts";
import { type RuntimeState as ListedRuntime } from "../../state/sync/wire.ts";
import {
  askComputers,
  prChatParams,
  prPendingStart,
  startOnComputer,
  waitOnline,
} from "./askWhere.ts";
import { asksOf, filterPrs, matchPrText, prChips } from "./filter.ts";
import {
  agentTask,
  asksYou,
  excerptRows,
  fileKind,
  groupByRepo,
  groupQueue,
  guideDepth,
  guideLines,
  isShortChange,
  needsYou,
  prDestination,
  prFromUrl,
  prPath,
  readableBody,
} from "./model.ts";
import {
  hunkOwners,
  linesLeft,
  markPart,
  partAt,
  partRows,
  partViewed,
  partsOf,
  sectionsOf,
} from "./sections.ts";
import {
  CLOUD_DOES_NOT,
  NO_REPOSITORY,
  cloudReviewClient,
  reviewFrom,
  sourceTag,
} from "./source.ts";
import { findInDiff, isDefinition, isSymbol, repoHits, wordAt } from "./symbols.ts";
import {
  type ChatSummary,
  type PrGuideStop,
  type PrSummary,
  type RuntimeState,
} from "@caveman-app/session-protocol";
import { afterEach, describe, expect, it, test, vi } from "vitest";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("routes/review/askWhere", () => {
  const runtime = (
    runtime_id: string,
    name: string,
    over: Partial<RuntimeState> = {},
  ): RuntimeState =>
    ({
      runtime_id,
      computer_id: `c-${runtime_id}`,
      kind: "cloud",
      name,
      online: true,
      last_seen_at: "2026-10-21T20:00:00Z",
      ...over,
    }) as RuntimeState;
  const chat = (session_id: string, runtime_id: string, repo: string | undefined): ChatSummary =>
    ({ session_id, runtime_id, ...(repo === undefined ? {} : { repo }) }) as unknown as ChatSummary;
  const listOf = (runtimes: RuntimeState[], chats: ChatSummary[]) => ({
    runtimes: new Map(runtimes.map((r) => [r.runtime_id, r])),
    chats: new Map(chats.map((c) => [c.session_id, c])),
  });

  test("Ask offers the person's online Cloud computers that hold the pull request's repository, by name", () => {
    const list = listOf(
      [
        runtime("r-b", "widgets-2"),
        runtime("r-a", "widgets-1"),
        runtime("r-asleep", "widgets-3", { online: false }),
        runtime("r-other", "api-box"),
        runtime("r-mac", "Ada's Mac", { kind: "laptop" }),
        runtime("r-unknown", "fresh"),
        runtime("r-home", "the one this window is on"),
      ],
      [
        chat("s1", "r-a", "acme/widgets"),
        chat("s2", "r-b", "https://github.com/Acme/Widgets.git"),
        chat("s3", "r-asleep", "acme/widgets"),
        chat("s4", "r-other", "acme/api"),
        chat("s5", "r-mac", "acme/widgets"),
        chat("s6", "r-unknown", undefined),
        chat("s7", "r-home", "acme/widgets"),
      ],
    );
    // Another repository, a Mac, a computer of unknown repository and the window's own runtime are left out; an asleep
    // one comes after the awake ones, marked so Ask wakes it.
    expect(askComputers(list, "acme/widgets", ["r-home", null])).toEqual([
      { runtimeId: "r-a", computerId: "c-r-a", name: "widgets-1", asleep: false },
      { runtimeId: "r-b", computerId: "c-r-b", name: "widgets-2", asleep: false },
      { runtimeId: "r-asleep", computerId: "c-r-asleep", name: "widgets-3", asleep: true },
    ]);
    // A deleted computer is not offered.
    const deleted = listOf(
      [runtime("r-gone", "gone", { online: false, computer_state: "deleted" })],
      [chat("s9", "r-gone", "acme/widgets")],
    );
    expect(askComputers(deleted, "acme/widgets", [])).toEqual([]);
    expect(askComputers(null, "acme/widgets", [])).toEqual([]);
  });

  test("Ask waits for a computer it woke to come online in Cloud's list, hearing the list, and gives up plainly", async () => {
    let snapshot = listOf([runtime("r-z", "widgets-3", { online: false })], []);
    const listeners = new Set<() => void>();
    const list = {
      get: () => snapshot,
      subscribe: (fn: () => void) => (listeners.add(fn), () => void listeners.delete(fn)),
    };
    const waiting = waitOnline(list, { runtimeId: "r-z", name: "widgets-3" }, 5_000);
    // Other updates do not end the wait.
    snapshot = listOf(
      [runtime("r-z", "widgets-3", { online: false, computer_state: "starting" })],
      [],
    );
    for (const fn of listeners) fn();
    snapshot = listOf([runtime("r-z", "widgets-3", { online: true })], []);
    for (const fn of listeners) fn();
    await waiting;
    expect(listeners.size).toBe(0);
    // Already online: at once.
    await waitOnline(list, { runtimeId: "r-z", name: "widgets-3" }, 5_000);
    // Never comes up: the person reads that Cloud did not wake, never a computer's name.
    snapshot = listOf([runtime("r-z", "widgets-3", { online: false })], []);
    await expect(waitOnline(list, { runtimeId: "r-z", name: "widgets-3" }, 30)).rejects.toThrow(
      "Cloud didn't wake within 0 minutes.",
    );
    expect(listeners.size).toBe(0);
  });

  test("the chat on a Cloud computer names the repository by URL and the pull request, on an engine the computer runs", () => {
    const params = prChatParams({
      pr: { repo: "acme/widgets", number: 7 },
      engine: "claude-agent",
      title: "Ask: why",
      task: "Pull request #7 …",
      requestId: "r1",
    });
    expect(params).toEqual({
      request_id: "r1",
      repo: { url: "https://github.com/acme/widgets" },
      engine: "claude-agent",
      title: "Ask: why",
      task: { text: "Pull request #7 …" },
      pull_request: { number: 7 },
    });
    // An engine no Cloud computer runs: the Caveman engine there.
    expect(
      prChatParams({
        pr: { repo: "acme/widgets", number: 7 },
        engine: "cursor",
        title: "t",
        task: "x",
        requestId: "r2",
      }).engine,
    ).toBe("caveman");
  });

  test("on a new Cloud computer, what the Cloud page starts carries the pull request", () => {
    expect(
      prPendingStart("c-new", {
        pr: { repo: "acme/widgets", number: 7 },
        engine: "codex",
        title: "Fix: the test",
        task: "Fix it",
      }),
    ).toEqual({
      computer_id: "c-new",
      repo: "acme/widgets",
      engine: "codex",
      task: "Fix it",
      title: "Fix: the test",
      pull_request: 7,
    });
  });

  test("an asleep Cloud computer picked in Ask is woken, and the chat made there once its runtime is up; an awake one at once", async () => {
    let snapshot = listOf(
      [runtime("r-z", "widgets-3", { online: false, computer_state: "suspended" })],
      [],
    );
    const listeners = new Set<() => void>();
    const list = {
      get: () => snapshot,
      subscribe: (fn: () => void) => (listeners.add(fn), () => void listeners.delete(fn)),
    };
    const steps: string[] = [];
    const resume = async (computerId: string) => {
      steps.push(`resume ${computerId}`);
      // Cloud wakes it; its runtime comes online a moment later.
      setTimeout(() => {
        snapshot = listOf(
          [runtime("r-z", "widgets-3", { online: true, computer_state: "running" })],
          [],
        );
        for (const fn of listeners) fn();
      }, 20);
    };
    const create = async (runtimeId: string) => (
      steps.push(`create on ${runtimeId}, online ${snapshot.runtimes.get(runtimeId)?.online}`),
      "w-1"
    );
    const computer = { runtimeId: "r-z", computerId: "c-z", name: "widgets-3", asleep: true };
    expect(await startOnComputer({ computer, list, resume, create, waitMs: 5_000 })).toBe("w-1");
    expect(steps).toEqual(["resume c-z", "create on r-z, online true"]);
    // Picked asleep but awake by now: no wake.
    steps.length = 0;
    expect(await startOnComputer({ computer, list, resume, create })).toBe("w-1");
    expect(steps).toEqual(["create on r-z, online true"]);
    // A device that cannot reach Cloud's computer routes says so instead of waiting.
    snapshot = listOf([runtime("r-z", "widgets-3", { online: false })], []);
    await expect(startOnComputer({ computer, list, resume: undefined, create })).rejects.toThrow(
      "Cloud can't be reached from this device.",
    );
  });

  test("a computer Ask woke that came back under a new runtime id gets the chat on that runtime, not a wait that never ends", async () => {
    // Cloud mints a new runtime id at every wake: the computer is the same, and is looked up by its id.
    const listeners = new Set<() => void>();
    let runtimes = new Map<string, ListedRuntime>([
      [
        "r-old",
        {
          runtime_id: "r-old",
          computer_id: "c-9",
          kind: "cloud",
          name: "widgets-9",
          online: false,
          last_seen_at: "2026-11-09T00:00:00Z",
        },
      ],
    ]);
    const list = {
      get: () => ({ runtimes }),
      subscribe: (listener: () => void) => (
        listeners.add(listener),
        () => void listeners.delete(listener)
      ),
    };
    const computer = { runtimeId: "r-old", computerId: "c-9", name: "widgets-9", asleep: true };
    const resumed: string[] = [];
    const made: string[] = [];
    const starting = startOnComputer({
      computer,
      list,
      resume: async (id) => void resumed.push(id),
      create: async (runtimeId) => (made.push(runtimeId), "w-9"),
      waitMs: 5_000,
    });
    await Promise.resolve();
    runtimes = new Map<string, ListedRuntime>([
      ...runtimes,
      [
        "r-new",
        {
          runtime_id: "r-new",
          computer_id: "c-9",
          kind: "cloud",
          name: "widgets-9",
          online: true,
          last_seen_at: "2026-11-09T00:05:00Z",
          seq: 7,
        },
      ],
    ]);
    for (const listener of listeners) listener();
    expect(await starting).toBe("w-9");
    expect(resumed).toEqual(["c-9"]);
    expect(made).toEqual(["r-new"]);
    // Awake already under the new id when Ask is pressed: no wake, the chat goes there at once.
    expect(
      await startOnComputer({
        computer,
        list,
        resume: async () => void resumed.push("again"),
        create: async (runtimeId) => runtimeId,
      }),
    ).toBe("r-new");
    expect(resumed).toEqual(["c-9"]);
    expect(
      await waitOnline(list, { runtimeId: "r-old", computerId: "c-9", name: "widgets-9" }, 50),
    ).toBe("r-new");
    // Another computer's runtime never answers for this one.
    await expect(
      waitOnline(list, { runtimeId: "r-old", computerId: "c-other", name: "widgets-9" }, 30),
    ).rejects.toThrow("didn't wake");
  });
});

describe("routes/review/connect-path", () => {
  // One address for "connect GitHub in Caveman Cloud": the state's constant, which Review's Connect GitHub opens when
  // Cloud names no address of its own, and which the new chat's repo menu links to. source.ts keeps no copy of it.

  afterEach(() => vi.unstubAllGlobals());

  test("GITHUB_CONNECT_PATH is Cloud's own connect page, and Review does not define a second one", () => {
    expect(GITHUB_CONNECT_PATH).toBe("/cave-agent/code");
    expect("GITHUB_CONNECT_PATH" in source).toBe(false);
  });

  test("Connect GitHub opens that page in its own tab unless Cloud sent another address", () => {
    const open = vi.fn();
    vi.stubGlobal("window", { open });
    source.connectGitHub();
    source.connectGitHub("https://app.cave.test/cave-agent/code?next=review");
    expect(open.mock.calls).toEqual([
      [GITHUB_CONNECT_PATH, "_blank", "noopener"],
      ["https://app.cave.test/cave-agent/code?next=review", "_blank", "noopener"],
    ]);
  });
});

describe("routes/review/filter", () => {
  const pr = (over: Partial<PrSummary>): PrSummary => ({
    project_id: "p",
    repo: "o/r",
    host: "github.com",
    number: 1,
    title: "t",
    url: "https://github.com/o/r/pull/1",
    head_branch: "h",
    base_branch: "main",
    state: "open",
    additions: 0,
    deletions: 0,
    created_at: "2026-10-19T00:00:00Z",
    updated_at: "2026-10-19T00:00:00Z",
    review_requested: false,
    mine: false,
    ...over,
  });

  const prs = [
    pr({
      number: 1,
      title: "Fix the merge gate",
      head_branch: "fix/merge-gate",
      review_requested: true,
      checks: "failing",
      author: { login: "dana" },
      updated_at: "2026-10-19T03:00:00Z",
      additions: 10,
      deletions: 2,
    }),
    pr({
      number: 2,
      title: "Review guide writer",
      head_branch: "feat/guide",
      mine: true,
      checks: "passing",
      review: "approved",
      author: { login: "me" },
      labels: [{ name: "docs" }],
      updated_at: "2026-10-19T02:00:00Z",
      additions: 300,
      deletions: 40,
    }),
    pr({
      number: 3,
      title: "Draft: plugin filter bar",
      head_branch: "caveman/filter",
      state: "draft",
      workspace_id: "w1",
      author: { login: "dana" },
      repo: "o/other",
      updated_at: "2026-10-19T01:00:00Z",
      created_at: "2026-10-19T01:00:00Z",
    }),
  ];
  const none: Filters = { query: "", picked: {}, sort: "updated" };
  const ids = (f: Partial<Filters>) => filterPrs(prs, { ...none, ...f }).map((s) => s.pr.number);

  describe("asksOf", () => {
    it("says what a pull request asks of you", () => {
      expect(prs.map(asksOf)).toEqual([["needs_you"], ["mine"], ["draft", "chat"]]);
      expect(asksOf(pr({ review_requested: true, mine: true }))).toEqual(["mine"]);
    });
  });

  describe("matchPrText", () => {
    it("reads title, branch, number, author, repository and labels; marks title and branch", () => {
      expect(matchPrText(prs[0]!, "merge gate")!.ranges[0]).toEqual([
        [8, 13],
        [14, 18],
      ]);
      expect(matchPrText(prs[0]!, "fix/merge")!.ranges[1]).toEqual([[0, 9]]);
      expect(matchPrText(prs[0]!, "#1")).not.toBeNull();
      expect(matchPrText(prs[0]!, "dana")).not.toBeNull();
      expect(matchPrText(prs[2]!, "other")).not.toBeNull();
      expect(matchPrText(prs[1]!, "docs")).not.toBeNull();
      expect(matchPrText(prs[1]!, "docs zzz")).toBeNull();
    });
  });

  describe("prChips", () => {
    it("offers the facets that split the queue, with counts", () => {
      const g = prChips(prs, none);
      expect(g.map((x) => [x.key, x.chips.map((c) => [c.label, c.count])])).toEqual([
        [
          "ask",
          [
            ["Needs you", 1],
            ["Yours", 1],
            ["Draft", 1],
            ["Has a chat", 1],
          ],
        ],
        [
          "checks",
          [
            ["Passing", 1],
            ["Failing", 1],
          ],
        ],
        ["review", [["Approved", 1]]],
        [
          "repo",
          [
            ["o/r", 2],
            ["o/other", 1],
          ],
        ],
        [
          "author",
          [
            ["dana", 2],
            ["me", 1],
          ],
        ],
        ["label", [["docs", 1]]],
      ]);
    });
  });

  describe("filterPrs", () => {
    it("nothing set keeps everything, last updated first", () => {
      expect(ids({})).toEqual([1, 2, 3]);
    });
    it("facets combine; chips within a facet are any-of", () => {
      expect(ids({ picked: { author: ["dana"] } })).toEqual([1, 3]);
      expect(ids({ picked: { author: ["dana"], ask: ["draft", "mine"] } })).toEqual([3]);
      expect(ids({ picked: { checks: ["passing"] }, query: "guide" })).toEqual([2]);
    });
    it("sorts as asked; a query puts the best match first", () => {
      expect(ids({ sort: "title" })).toEqual([3, 1, 2]);
      expect(ids({ sort: "size" })).toEqual([2, 1, 3]);
      expect(ids({ sort: "created" })).toEqual([3, 1, 2]);
      expect(ids({ query: "guide" })).toEqual([2]);
      expect(ids({ query: "fi" })).toEqual([1, 3]);
    });
  });

  it("orders by the instant a host wrote, across offsets and fractions of a second (T3's #23588)", () => {
    const list = [
      pr({ number: 1, updated_at: "2026-07-05T01:00:00+02:00" }),
      pr({ number: 2, updated_at: "2026-07-05T00:30:00Z" }),
      pr({ number: 3, updated_at: "2026-07-05T00:30:00.5Z" }),
    ];
    expect(filterPrs(list, { ...none, sort: "updated" }).map((s) => s.pr.number)).toEqual([
      3, 2, 1,
    ]);
    const made = [
      pr({ number: 1, created_at: "2026-07-05T01:00:00+02:00" }),
      pr({ number: 2, created_at: "2026-07-05T00:30:00Z" }),
    ];
    expect(filterPrs(made, { ...none, sort: "created" }).map((s) => s.pr.number)).toEqual([2, 1]);
  });
});

describe("routes/review/model", () => {
  const pr = (over: Partial<PrSummary>): PrSummary => ({
    project_id: "p",
    repo: "o/r",
    host: "github.com",
    number: 1,
    title: "t",
    url: "https://github.com/o/r/pull/1",
    head_branch: "h",
    base_branch: "main",
    state: "open",
    additions: 0,
    deletions: 0,
    created_at: "2026-10-19T00:00:00Z",
    updated_at: "2026-10-19T00:00:00Z",
    review_requested: false,
    mine: false,
    ...over,
  });

  describe("groupQueue", () => {
    it("puts each pull request in its first matching group and drops empty groups", () => {
      const groups = groupQueue([
        pr({ number: 1, review_requested: true }),
        pr({ number: 2, mine: true, review_requested: true }),
        pr({ number: 3, state: "draft", review_requested: true }),
        pr({ number: 4, state: "merged", mine: true }),
        pr({ number: 5, mine: true, guide_ready: true }),
        pr({ number: 6, review_requested: true, guide_ready: true }),
      ]);
      expect(groups.map((g) => [g.id, g.prs.map((p) => p.number)])).toEqual([
        ["needs_you", [1, 6]],
        ["guides_ready", [5]],
        ["yours", [2]],
        ["drafts", [3]],
        ["closed", [4]],
      ]);
      expect(needsYou(groups.flatMap((g) => g.prs))).toBe(2);
    });
  });

  describe("excerptRows", () => {
    const rows = parsePatch(["@@ -10,4 +10,5 @@", " a", "-b", "+B", "+C", " d", " e"].join("\n"));
    it("keeps the removed rows between the new-side lines it shows", () => {
      expect(excerptRows(rows, "new", 11, 12).map((r) => `${r.kind}:${r.text}`)).toEqual([
        "add:B",
        "add:C",
      ]);
      expect(excerptRows(rows, "new", 10, 12).map((r) => `${r.kind}:${r.text}`)).toEqual([
        "ctx:a",
        "del:b",
        "add:B",
        "add:C",
      ]);
    });
    it("reads old-side numbers for an old excerpt and is empty outside the hunk", () => {
      expect(excerptRows(rows, "old", 11, 11).map((r) => r.text)).toEqual(["b"]);
      expect(excerptRows(rows, "new", 40, 50)).toEqual([]);
    });
  });

  describe("fileKind", () => {
    it("folds tests and generated files", () => {
      expect(fileKind("apps/web/src/a.tsx")).toBe("code");
      expect(fileKind("apps/web/src/a.test.ts")).toBe("test");
      expect(fileKind("pkg/x_test.go")).toBe("test");
      expect(fileKind("pnpm-lock.yaml")).toBe("generated");
      expect(fileKind("packages/session-protocol/schema/session-protocol.v1.json")).toBe(
        "generated",
      );
      // T3's #26563: evals are tests, and _generated/ or __generated__/ folders are generated.
      expect(fileKind("src/ranking.eval.ts")).toBe("test");
      expect(fileKind("evals/ranking.ts")).toBe("test");
      expect(fileKind("convex/_generated/api.d.ts")).toBe("generated");
      expect(fileKind("src/__generated__/graphql.ts")).toBe("generated");
      expect(fileKind("src/evaluate.ts")).toBe("code");
    });
  });

  describe("agentTask", () => {
    it("names the pull request, the passage and the ask, and nothing else", () => {
      const text = agentTask({
        pr: pr({ number: 7, title: "Gate merge", head_branch: "gate" }),
        mode: "fix",
        passage: { where: "src/a.ts:3-4", quote: "x\ny" },
        text: " use the rollup ",
      });
      expect(text).toContain("#7 “Gate merge”");
      expect(text).toContain("`gate`");
      expect(text).toContain("From src/a.ts:3-4:\n> x\n> y");
      expect(text.endsWith("use the rollup")).toBe(true);
    });
  });

  describe("readableBody", () => {
    it("drops a bot's HTML comments and badge tags, keeping its words", () => {
      expect(
        readableBody(
          '<!-- devin-review-comment {"id": 1} -->\n\n**Bug** here\n<a href="x"><picture><img src="y"></picture>Open in Devin</a>',
        ),
      ).toBe("**Bug** here\nOpen in Devin");
    });
  });

  describe("prPath", () => {
    it("is the project's page, with another repository on the host in the query", () => {
      expect(prPath({ project_id: "p 1", number: 12 })).toBe("/review/p%201/12");
      expect(prPath({ project_id: "p", number: 3, repo: "acme/other", host: "github.com" })).toBe(
        "/review/p/3?repo=acme%2Fother&host=github.com",
      );
    });
  });

  describe("prDestination", () => {
    it("opens beside the chat it was clicked in, else on the Review page", () => {
      expect(prDestination("w1", { project_id: "p", number: 4 })).toEqual({
        kind: "panel",
        workspaceId: "w1",
      });
      expect(prDestination(null, { project_id: "p", number: 4 })).toEqual({
        kind: "page",
        path: "/review/p/4",
      });
      expect(
        prDestination(undefined, { project_id: "p", number: 4, repo: "a/b", host: "github.com" }),
      ).toEqual({ kind: "page", path: "/review/p/4?repo=a%2Fb&host=github.com" });
    });
  });

  describe("prFromUrl", () => {
    const projects = [
      { id: "none" },
      { id: "widgets", repository: { host: "github.com", full_name: "acme/widgets" } },
      { id: "gadgets", repository: { host: "github.com", full_name: "acme/gadgets" } },
      { id: "lab", repository: { host: "gitlab.example.com", full_name: "lab/thing" } },
    ];
    it("opens a project's own pull request through that project", () => {
      expect(prFromUrl("https://github.com/acme/gadgets/pull/7", projects)).toEqual({
        project_id: "gadgets",
        number: 7,
      });
      // Case and trailing parts don't matter: GitHub links are case-insensitive and often point at a tab.
      expect(prFromUrl("https://github.com/Acme/Widgets/pull/12/files#diff-abc", projects)).toEqual(
        { project_id: "widgets", number: 12 },
      );
      expect(prFromUrl(" https://github.com/acme/widgets/pull/12?x=1 ", projects)).toEqual({
        project_id: "widgets",
        number: 12,
      });
    });
    it("reads another repository on a known host through the first project on that host", () => {
      expect(prFromUrl("https://github.com/other/repo/pull/2", projects)).toEqual({
        project_id: "widgets",
        number: 2,
        repo: "other/repo",
        host: "github.com",
      });
    });
    it("leaves a host no project is on, and anything that is not a pull request, to the browser", () => {
      expect(prFromUrl("https://codeberg.org/a/b/pull/1", projects)).toBeNull();
      expect(prFromUrl("https://github.com/acme/widgets/issues/12", projects)).toBeNull();
      expect(prFromUrl("https://github.com/acme/widgets/pull/", projects)).toBeNull();
      expect(prFromUrl("https://github.com/acme/widgets/pulls", projects)).toBeNull();
      expect(prFromUrl("https://github.com/acme/widgets/pull/12", [{ id: "none" }])).toBeNull();
    });
  });

  describe("guideLines", () => {
    it("counts code and tests, never lockfiles, generated files or snapshots", () => {
      const files = [
        { path: "src/upload.ts", additions: 6, deletions: 1 },
        { path: "src/upload.test.ts", additions: 2, deletions: 1 },
        { path: "pnpm-lock.yaml", additions: 900, deletions: 400 },
        { path: "src/__snapshots__/upload.test.ts.snap", additions: 40, deletions: 0 },
        { path: "api/schema/v1.json", additions: 30, deletions: 2 },
      ];
      expect(guideLines(files)).toBe(10);
    });
  });

  describe("isShortChange", () => {
    it("is short at or under the limit, never for an empty change or a limit of 0", () => {
      expect(isShortChange(10, 30)).toBe(true);
      expect(isShortChange(30, 30)).toBe(true);
      expect(isShortChange(31, 30)).toBe(false);
      expect(isShortChange(0, 30)).toBe(false);
      expect(isShortChange(5, 0)).toBe(false);
    });
  });

  describe("guideDepth", () => {
    it("keeps a written tour, whatever the size", () => {
      expect(guideDepth({ depth: "tour" }, true)).toBe("tour");
      // A guide from before depth existed is a tour.
      expect(guideDepth({}, true)).toBe("tour");
    });
    it("lets the size decide before a guide and over a TL;DR", () => {
      expect(guideDepth(null, true)).toBe("tldr");
      expect(guideDepth(undefined, false)).toBe("tour");
      expect(guideDepth({ depth: "tldr" }, true)).toBe("tldr");
      // A long change with only its chat's TL;DR so far: the tour is on its way.
      expect(guideDepth({ depth: "tldr" }, false)).toBe("tour");
    });
  });

  describe("groupByRepo", () => {
    it("puts repositories waiting on you first, then the one updated last, keeping each section's row order", () => {
      const groups = groupByRepo([
        pr({ number: 1, repo: "o/quiet", updated_at: "2026-10-22T00:00:00Z" }),
        pr({
          number: 2,
          repo: "o/busy",
          review_requested: true,
          checks: "failing",
          updated_at: "2026-10-20T00:00:00Z",
        }),
        pr({ number: 3, repo: "o/fresh", updated_at: "2026-10-23T00:00:00Z" }),
        pr({ number: 4, repo: "o/busy", updated_at: "2026-10-21T00:00:00Z" }),
        pr({ number: 5, repo: "o/busy", review_requested: true, mine: true }),
      ]);
      expect(groups.map((g) => g.repo)).toEqual(["o/busy", "o/fresh", "o/quiet"]);
      expect(groups[0]!.prs.map((p) => p.number)).toEqual([2, 4, 5]);
      expect(groups[0]).toMatchObject({ owner: "o", name: "busy", needsYou: 1, failing: 1 });
    });
    it("keeps two hosts' repositories of the same name apart", () => {
      expect(
        groupByRepo([
          pr({ repo: "o/r", host: "github.com" }),
          pr({ repo: "o/r", host: "gitlab.com" }),
        ]),
      ).toHaveLength(2);
    });
  });

  describe("asksYou", () => {
    it("is an open pull request asking for your review that is not yours", () => {
      expect(asksYou(pr({ review_requested: true }))).toBe(true);
      expect(asksYou(pr({ review_requested: true, mine: true }))).toBe(false);
      expect(asksYou(pr({ review_requested: true, state: "draft" }))).toBe(false);
    });
  });
});

describe("routes/review/sections", () => {
  const file = (path: string, patch: string, additions = 1, deletions = 1): DiffFile => ({
    path,
    status: "modified",
    additions,
    deletions,
    patch,
  });
  const hunk = (newStart: number, body: string[]) =>
    [`@@ -${newStart},${body.length - 1} +${newStart},${body.length - 1} @@`, ...body].join("\n");

  // install.js: three hunks at 10, 100 and 300; config.js: one; a lockfile; a test.
  const install = file(
    "installer/install.js",
    [
      hunk(10, [" a", "-b", "+B"]),
      hunk(100, [" c", "-d", "+D"]),
      hunk(300, [" e", "-f", "+F"]),
    ].join("\n"),
    3,
    3,
  );
  const config = file("src/config.js", hunk(5, [" x", "-y", "+Y"]));
  const lock = file("pnpm-lock.yaml", hunk(1, ["-v1", "+v2"]));
  const spec = file("tests/install.test.mjs", hunk(1, [" t", "+u"]), 1, 0);
  const binary: DiffFile = {
    path: "logo.png",
    status: "modified",
    additions: 0,
    deletions: 0,
    patch: "",
  };

  const stop = (title: string, over: Partial<PrGuideStop> = {}): PrGuideStop => ({
    title,
    summary: `${title}.`,
    attention: null,
    excerpts: [],
    files: [],
    notes: [],
    questions: [],
    ...over,
  });
  const ex = (path: string, start: number, end: number) => ({
    path,
    side: "new" as const,
    start,
    end,
    caption: "",
  });

  describe("sectionsOf", () => {
    test("without a tour: code, tests, then generated", () => {
      const s = sectionsOf([lock, spec, install, config], null);
      expect(s.map((x) => x.title)).toEqual(["Code", "Tests", "Generated and lockfiles"]);
      expect(s[0]!.parts.map((p) => [p.file.path, p.part, p.of])).toEqual([
        ["installer/install.js", 1, 1],
        ["src/config.js", 1, 1],
      ]);
    });

    test("a tour splits a file by the hunks each stop shows", () => {
      const stops = [
        stop("Add flag", {
          excerpts: [ex("installer/install.js", 10, 12), ex("src/config.js", 5, 6)],
        }),
        stop("Bun fallback", {
          excerpts: [ex("installer/install.js", 300, 301)],
          files: [{ path: "tests/install.test.mjs" }],
        }),
        stop("Lockfile", { files: [{ path: "pnpm-lock.yaml" }, { path: "logo.png" }] }),
      ];
      const s = sectionsOf([install, config, lock, spec, binary], stops);
      expect(s.map((x) => [x.id, x.title])).toEqual([
        ["stop-0", "Add flag"],
        ["stop-1", "Bun fallback"],
        ["stop-2", "Lockfile"],
      ]);
      // Hunk 1 (line 100) is nobody's: it stays with the hunk above it, in stop 0.
      expect(s[0]!.parts.map((p) => [p.file.path, p.hunks, p.part, p.of])).toEqual([
        ["installer/install.js", [0, 1], 1, 2],
        ["src/config.js", [0], 1, 1],
      ]);
      expect(s[1]!.parts.map((p) => [p.file.path, p.hunks, p.part, p.of])).toEqual([
        ["installer/install.js", [2], 2, 2],
        ["tests/install.test.mjs", [0], 1, 1],
      ]);
      // A split part counts its own hunks; a whole file the host's numbers.
      expect(s[1]!.parts[0]).toMatchObject({ additions: 1, deletions: 1 });
      expect(s[2]!.parts.map((p) => p.file.path)).toEqual(["pnpm-lock.yaml", "logo.png"]);
    });

    test("what no stop claims ends in Everything else; a stop with nothing in the diff drops", () => {
      const s = sectionsOf(
        [install, config],
        [
          stop("Gone", { excerpts: [ex("deleted.ts", 1, 3)] }),
          stop("Config", { files: [{ path: "src/config.js" }] }),
        ],
      );
      expect(s.map((x) => x.title)).toEqual(["Config", "Everything else"]);
      expect(s[1]!.parts[0]).toMatchObject({ hunks: [0, 1, 2], part: 1, of: 1 });
    });

    test("skim stops come after the stops with code", () => {
      const s = sectionsOf(
        [install, lock],
        [
          stop("Lockfile", { files: [{ path: "pnpm-lock.yaml" }] }),
          stop("Installer", { excerpts: [ex("installer/install.js", 10, 10)] }),
        ],
      );
      expect(s.map((x) => x.stop)).toEqual([1, 0]);
    });
  });

  describe("viewed parts", () => {
    const stops = [
      stop("One", { excerpts: [ex("installer/install.js", 10, 10)] }),
      stop("Two", { excerpts: [ex("installer/install.js", 300, 300)] }),
    ];
    const parts = partsOf(sectionsOf([install, config], stops));
    const [first, second] = parts.filter((p) => p.file === install);

    test("a split file goes to the host once all its parts are viewed", () => {
      const a = markPart(first!, true, parts, new Set(), new Set());
      expect(a).toEqual({ local: new Set([first!.key]), host: null });
      const b = markPart(second!, true, parts, new Set(), a.local);
      expect(b.host).toEqual({ path: install.path, viewed: true });
    });

    test("unmarking one part of a viewed file keeps the others", () => {
      const r = markPart(first!, false, parts, new Set([install.path]), new Set());
      expect(r).toEqual({
        local: new Set([second!.key]),
        host: { path: install.path, viewed: false },
      });
      expect(partViewed(second!, new Set(), r.local)).toBe(true);
    });

    test("a whole file is the host's mark alone", () => {
      const whole = parts.find((p) => p.file === config)!;
      expect(markPart(whole, true, parts, new Set(), new Set()).host).toEqual({
        path: config.path,
        viewed: true,
      });
      expect(markPart(whole, true, parts, new Set([config.path]), new Set()).host).toBeNull();
    });

    test("lines left and which part shows a line", () => {
      expect(linesLeft(parts, () => false)).toBe(
        parts.reduce((n, p) => n + p.additions + p.deletions, 0),
      );
      expect(linesLeft(parts, (p) => p.file === install)).toBe(2);
      expect(partAt(parts, install.path, 300)).toBe(second);
      expect(partAt(parts, install.path)).toBe(first);
      expect(partAt(parts, "nope.ts")).toBeNull();
    });
  });

  describe("partRows", () => {
    const stops = [
      stop("One", {
        excerpts: [ex("installer/install.js", 10, 10), ex("installer/install.js", 300, 300)],
      }),
      stop("Two", { excerpts: [ex("installer/install.js", 100, 100)] }),
    ];
    const parts = partsOf(sectionsOf([install], stops));
    const owners = hunkOwners(parts).get(install)!;
    const one = parts.find((p) => p.part === 1)!;
    const two = parts.find((p) => p.part === 2)!;
    const shape = (r: ReturnType<typeof partRows>) =>
      r.rows.map((row) =>
        r.bars.has(row)
          ? r.bars.get(row)!.kind === "gap"
            ? `gap:${(r.bars.get(row) as { hidden: number | null }).hidden}`
            : "elsewhere"
          : `${row.kind}:${row.newNo ?? row.oldNo}`,
      );

    test("hidden lines and the other section's hunk show as bars", () => {
      expect(shape(partRows(one, owners, new Map(), null))).toEqual([
        "gap:9",
        "ctx:10",
        "del:11",
        "add:11",
        "elsewhere",
        "ctx:300",
        "del:301",
        "add:301",
        "gap:null",
      ]);
      expect(shape(partRows(two, owners, new Map(), null))).toEqual([
        "elsewhere",
        "ctx:100",
        "del:101",
        "add:101",
        "elsewhere",
      ]);
      const r = partRows(two, owners, new Map(), null);
      expect(r.bars.get(r.rows[0]!)).toEqual({ kind: "elsewhere", changes: 1, part: one });
    });

    test("opened lines come from the file at the head", () => {
      const head = Array.from({ length: 310 }, (_, i) => `line ${i + 1}`);
      const r = partRows(
        one,
        owners,
        new Map([
          [0, { top: 0, bottom: 3 }],
          [3, { top: 2, bottom: 0 }],
        ]),
        head,
      );
      expect(shape(r).slice(0, 5)).toEqual(["gap:6", "ctx:7", "ctx:8", "ctx:9", "ctx:10"]);
      expect(r.rows[1]).toEqual({ kind: "ctx", text: "line 7", oldNo: 7, newNo: 7 });
      // The tail: 302..310, two opened, seven still hidden.
      expect(shape(r).slice(-3)).toEqual(["ctx:302", "ctx:303", "gap:7"]);
    });

    test("an added file has no gaps", () => {
      const added: DiffFile = {
        path: "new.js",
        status: "added",
        additions: 2,
        deletions: 0,
        patch: "@@ -0,0 +1,2 @@\n+a\n+b\n",
      };
      const [p] = partsOf(sectionsOf([added], null));
      expect(shape(partRows(p!, hunkOwners([p!]).get(added)!, new Map(), null))).toEqual([
        "add:1",
        "add:2",
      ]);
    });
  });
});

describe("routes/review/source", () => {
  // Where the Review page reads from (source.ts): a browser window with no Mac reads Cloud's Review routes on the
  // person's own session, in the shapes a runtime answers; a Mac's window and the desktop read This Mac as before.

  test("a browser window reads Cloud unless it is on a Mac; the desktop (no web window) reads its own Mac", () => {
    expect(reviewFrom(null)).toBe("mac");
    expect(reviewFrom({ home: { kind: "mac", name: "Studio" } })).toBe("mac");
    expect(reviewFrom({ home: { kind: "cloud", name: "Cloud" } })).toBe("cloud");
    expect(reviewFrom({ home: null })).toBe("cloud");
  });

  function recorder() {
    const sent: Array<{ path: string; method: string; body: unknown }> = [];
    const request = async (path: string, init: RequestInit = {}) => {
      sent.push({
        path,
        method: init.method ?? "GET",
        body: init.body === undefined ? undefined : JSON.parse(String(init.body)),
      });
      return new Response(
        JSON.stringify({ prs: [], viewers: {}, errors: [], github: "connected", ok: true }),
        { status: 200 },
      );
    };
    return { sent, client: cloudReviewClient(request) };
  }

  test("each read and change the page makes goes to Cloud's Review route for that pull request", async () => {
    const { sent, client } = recorder();
    const pr = { project_id: "p-cloud", number: 7, repo: "acme/api", host: "github.com" };
    const call = client.call as unknown as (method: string, params?: unknown) => Promise<unknown>;
    await call("pr.list", { state: "open" });
    await call("pr.get", pr);
    await call("pr.diff", pr);
    await call("pr.discussion", pr);
    await call("pr.review", { ...pr, request_id: "r1", verdict: "approve" });
    await call("pr.review", {
      ...pr,
      request_id: "r2",
      verdict: "request_changes",
      body: "Split it.",
    });
    await call("pr.comment", { ...pr, request_id: "r3", body: "Nice." });
    await call("pr.comment", {
      ...pr,
      request_id: "r4",
      body: "Here?",
      path: "src/login.ts",
      line: 3,
      side: "new",
    });
    await call("pr.comment", { ...pr, request_id: "r5", body: "Thanks.", thread_id: "61" });
    await call("pr.merge", { ...pr, request_id: "r6", method: "squash", head_sha: "abc" });
    const base = "/api/v1/code/reviews/acme/api/7";
    expect(sent).toEqual([
      { path: "/api/v1/code/reviews", method: "GET", body: undefined },
      { path: base, method: "GET", body: undefined },
      { path: `${base}/diff`, method: "GET", body: undefined },
      { path: `${base}/discussion`, method: "GET", body: undefined },
      // The request id and the address stay here: Cloud's route names the pull request, and the person is the session's.
      { path: `${base}/review`, method: "POST", body: { verdict: "approve" } },
      {
        path: `${base}/review`,
        method: "POST",
        body: { verdict: "request_changes", body: "Split it." },
      },
      { path: `${base}/comments`, method: "POST", body: { body: "Nice." } },
      {
        path: `${base}/comments`,
        method: "POST",
        body: { body: "Here?", path: "src/login.ts", line: 3, side: "new" },
      },
      { path: `${base}/comments`, method: "POST", body: { body: "Thanks.", thread_id: "61" } },
      { path: `${base}/merge`, method: "POST", body: { method: "squash", head_sha: "abc" } },
    ]);
  });

  test("what Cloud does not do is refused without asking it, and a pull request with no repository is not guessed", async () => {
    const { sent, client } = recorder();
    const call = client.call as unknown as (method: string, params?: unknown) => Promise<unknown>;
    const pr = { project_id: "p", number: 7, repo: "acme/api" };
    for (const method of [
      "pr.guide",
      "pr.viewed",
      "pr.resolve",
      "pr.ready",
      "pr.rerun",
      "pr.file",
      "pr.symbol",
      "pr.post_guide",
      "turn.submit",
    ]) {
      await expect(call(method, pr)).rejects.toThrow(CLOUD_DOES_NOT);
    }
    await expect(call("pr.get", { project_id: "p", number: 7 })).rejects.toThrow(NO_REPOSITORY);
    expect(sent).toEqual([]);
  });

  test("Cloud's queue is cached apart from a Mac's", () => {
    expect(sourceTag(recorder().client)).toBe(":cloud");
    expect(sourceTag({ call: async () => ({}) } as never)).toBe("");
    expect(sourceTag(null)).toBe("");
  });
});

describe("routes/review/symbols", () => {
  describe("what a click names", () => {
    test("the identifier under the caret, never a keyword or a number", () => {
      const line = "function resolveSetting(envValue, readFile) {";
      expect(wordAt(line, 12)).toBe("resolveSetting");
      expect(wordAt(line, 23)).toBe("resolveSetting"); // just after the last letter
      expect(wordAt(line, 3)).toBeNull(); // "function"
      expect(wordAt(line, 22 + 3)).toBe("envValue");
      expect(wordAt("x = 42", 5)).toBeNull();
      expect(isSymbol("$scope")).toBe(true);
      expect(isSymbol("return")).toBe(false);
    });
  });

  describe("isDefinition", () => {
    const yes: Array<[string, string]> = [
      ["function getDefaultMode(startDir) {", "getDefaultMode"],
      ["export async function resolveSetting(a) {", "resolveSetting"],
      ["const fs = require('fs');", "fs"],
      ["export const reviewGuide = (pr) => pr.guide;", "reviewGuide"],
      ["  const { files, omitted } = diff;", "omitted"],
      ["class PullRequestService extends Base {", "PullRequestService"],
      ["export type PrAddress = { a: 1 };", "PrAddress"],
      ["interface Hunk {", "Hunk"],
      ["  async readFile(path: string): Promise<string> {", "readFile"],
      ["  parseArgs(argv) {", "parseArgs"],
      ["  onSave: (anchor, text) => save(anchor),", "onSave"],
      ["  readonly oldStart: number;", "oldStart"],
      ["def resolve_setting(env_value):", "resolve_setting"],
      ["    def __init__(self):", "__init__"],
      ["func (s *Server) Handle(w http.ResponseWriter) {", "Handle"],
      ["func main() {", "main"],
      ["pub fn parse_patch(diff: &str) -> Vec<Line> {", "parse_patch"],
      ["install_hooks() {", "install_hooks"],
      ["  public static String render(Model m) {", "render"],
      ["CAVEMAN_HOME=/opt/caveman", "CAVEMAN_HOME"],
    ];
    test.each(yes)("%s defines %s", (line, name) => expect(isDefinition(line, name)).toBe(true));

    const no: Array<[string, string]> = [
      ["  const mode = getDefaultMode(dir);", "getDefaultMode"],
      ["  if (envValue !== null) return envValue;", "envValue"],
      ["  return resolveSetting(process.env.X, readFile);", "resolveSetting"],
      ["// resolveSetting walks the repo config", "resolveSetting"],
      ["  foo.bar = 1;", "bar"],
      ["  if (a == b) {", "a"],
    ];
    test.each(no)("%s only uses %s", (line, name) => expect(isDefinition(line, name)).toBe(false));
  });

  describe("findInDiff and repoHits", () => {
    const f: DiffFile = {
      path: "src/config.js",
      status: "modified",
      additions: 2,
      deletions: 1,
      patch: [
        "@@ -10,3 +10,4 @@",
        "-function getDefaultMode(dir) {",
        "+function resolveSetting(env, dir) {",
        "+  return resolveSetting(env);",
        " }",
        "+resolveSettingx();",
      ].join("\n"),
    };

    test("whole words, new side first, removed lines last", () => {
      expect(findInDiff([f], "resolveSetting").map((h) => [h.line, h.side, h.definition])).toEqual([
        [10, "new", true],
        [11, "new", false],
      ]);
      expect(findInDiff([f], "getDefaultMode")).toEqual([
        {
          path: "src/config.js",
          line: 10,
          side: "old",
          text: "function getDefaultMode(dir) {",
          definition: true,
        },
      ]);
    });

    test("the repository's lines, less what the diff shows", () => {
      const inDiff = findInDiff([f], "resolveSetting");
      const hits = [
        { path: "src/config.js", line: 10, text: "function resolveSetting(env, dir) {" },
        { path: "src/config.js", line: 80, text: "  resolveSetting(a);" },
        {
          path: "src/hooks/mode.js",
          line: 4,
          text: "const { resolveSetting } = require('./config');",
        },
      ];
      expect(
        repoHits(hits, "resolveSetting", "head", new Set([f.path]), inDiff).map(
          (h) => `${h.path}:${h.line}`,
        ),
      ).toEqual(["src/hooks/mode.js:4", "src/config.js:80"]);
      expect(
        repoHits(hits, "resolveSetting", "base", new Set([f.path]), inDiff).map(
          (h) => `${h.path}:${h.line}`,
        ),
      ).toEqual(["src/hooks/mode.js:4"]);
    });
  });
});
