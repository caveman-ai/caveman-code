import { CloudError, SignedOut, phoneCloud, type SecretStore } from "../live/cloud";
import {
  NO_PULLS,
  canMerge,
  connectUrl,
  footOf,
  groupOf,
  listView,
  mergeMethod,
  pullKey,
  waitingGroups,
  waitingOnReview,
} from "./model";
import { createPulls } from "./store";
import { DIFF, HEAD, NOW, PRS, TALK, ago, detail, refusal, standIn, summary } from "./testing";
import {
  CONNECT_GITHUB,
  GROUP_LABEL,
  ageOf,
  askText,
  checksSaid,
  couldNotRead,
  mergeBar,
  mergeQuestion,
  passes,
  readable,
  refusedWords,
  reviewsSaid,
  rowLine,
  stateLine,
  unreadWords,
  waitLine,
} from "./words";
import { describe, expect, it } from "vitest";

describe("pulls/cloud", () => {
  // The phone's seven calls to Cloud's Review routes (live/cloud.ts, CONTRACT §12), against a fetch that records what
  // was asked: each call's route and method, the body it sends, the sign-in it sends it on, and what Cloud's refusals
  // come back as.

  interface Asked {
    method: string;
    path: string;
    bearer: string | null;
    body: unknown;
  }

  /** Cloud's answers by "METHOD path"; anything else is 404. The person is signed in unless told otherwise. */
  function cloudWith(answers: Record<string, { status?: number; body: unknown }>, signedIn = true) {
    const asked: Asked[] = [];
    const kept = new Map<string, string>(
      signedIn
        ? [
            [
              "caveman.cloud.session",
              JSON.stringify({
                access_token: "sign-in-token",
                refresh_token: "refresh",
                email: "ada@example.com",
              }),
            ],
          ]
        : [],
    );
    const secrets: SecretStore = {
      get: async (key) => kept.get(key) ?? null,
      set: async (key, value) => void kept.set(key, value),
      delete: async (key) => void kept.delete(key),
    };
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      const method = init?.method ?? "GET";
      asked.push({
        method,
        path: url.pathname,
        bearer: new Headers(init?.headers).get("authorization"),
        body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined,
      });
      const answer = answers[`${method} ${url.pathname}`] ?? {
        status: 404,
        body: { error: { code: "cave_not_found", message: "cave_not_found" } },
      };
      return new Response(JSON.stringify(answer.body), {
        status: answer.status ?? 200,
        headers: { "content-type": "application/json" },
      });
    }) as typeof fetch;
    return { cloud: phoneCloud({ url: "https://cloud.test", secrets, fetch: fetchImpl }), asked };
  }

  const PULL = "/api/v1/code/reviews/acme/api/7";

  describe("reading", () => {
    it("lists what waits on the sign-in itself, never the relay's bearer", async () => {
      const { cloud, asked } = cloudWith({
        "GET /api/v1/code/reviews": {
          body: {
            prs: PRS,
            viewers: { "github.com": "ada" },
            errors: [
              {
                project_id: "p-mobile",
                repo: "acme/mobile",
                message: "Connect GitHub to see its pull requests.",
              },
            ],
            github: "connected",
          },
        },
      });
      const list = await cloud.reviews();
      expect(asked).toEqual([
        {
          method: "GET",
          path: "/api/v1/code/reviews",
          bearer: "Bearer sign-in-token",
          body: undefined,
        },
      ]);
      expect(list?.prs.map((pr) => pr.number)).toEqual([7, 12, 8, 31, 40]);
      expect(list?.errors).toEqual([
        { repo: "acme/mobile", message: "Connect GitHub to see its pull requests." },
      ]);
      expect(list?.github).toBe("connected");
      expect(list?.connect_url).toBeUndefined();
    });

    it("says GitHub is not connected, with where it connects", async () => {
      const { cloud } = cloudWith({
        "GET /api/v1/code/reviews": {
          body: {
            prs: [],
            viewers: {},
            errors: [],
            unavailable: "Connect GitHub to review pull requests here.",
            github: "not_connected",
            connect_url: "/cave-agent/code",
          },
        },
      });
      expect(await cloud.reviews()).toEqual({
        prs: [],
        errors: [],
        github: "not_connected",
        connect_url: "/cave-agent/code",
      });
    });

    it("lists nothing from a Cloud that keeps Review from this sign-in, or serves none", async () => {
      expect(
        await cloudWith({
          "GET /api/v1/code/reviews": {
            status: 403,
            body: {
              error: {
                code: "cave_agent_operation_forbidden",
                message: "cave_agent_operation_forbidden",
              },
            },
          },
        }).cloud.reviews(),
      ).toBeNull();
      expect(await cloudWith({}).cloud.reviews()).toBeNull();
    });

    it("leaves out a row it cannot name, and reads an answer with no list as an empty one", async () => {
      const { cloud } = cloudWith({
        "GET /api/v1/code/reviews": {
          body: {
            prs: [PRS[0], { title: "no number" }, null, "x"],
            errors: [{ repo: "acme/tv" }, 3],
          },
        },
      });
      const list = await cloud.reviews();
      expect(list?.prs.map((pr) => pr.number)).toEqual([7]);
      expect(list?.errors).toEqual([]);
      expect(
        (await cloudWith({ "GET /api/v1/code/reviews": { body: null } }).cloud.reviews())?.prs,
      ).toEqual([]);
    });

    it("reads one pull request by its repository and number", async () => {
      const { cloud, asked } = cloudWith({ [`GET ${PULL}`]: { body: detail() } });
      const pr = await cloud.pull("acme/api", 7);
      expect(asked).toEqual([
        { method: "GET", path: PULL, bearer: "Bearer sign-in-token", body: undefined },
      ]);
      expect(pr.title).toBe("Stop the login redirect loop");
      expect(pr.can).toEqual({
        merge: true,
        review: true,
        comment: true,
        merge_methods: ["squash", "merge"],
        ready: false,
      });
      expect(pr.checks_list.map((check) => check.name)).toEqual(["test", "lint", "typecheck"]);
    });

    it("offers nothing Cloud did not say the person may do", async () => {
      const { cloud } = cloudWith({
        [`GET ${PULL}`]: {
          body: {
            number: 7,
            title: "Bare",
            repo: "acme/api",
            state: "open",
            can: { merge: "yes", merge_methods: ["squash", "fast-forward"], ready: true },
          },
        },
      });
      const pr = await cloud.pull("acme/api", 7);
      expect(pr.can).toEqual({
        merge: false,
        review: false,
        comment: false,
        merge_methods: ["squash"],
        ready: false,
      });
      expect([pr.body, pr.mergeable, pr.checks_list, pr.files, pr.reviewers]).toEqual([
        "",
        "unknown",
        [],
        [],
        [],
      ]);
    });

    it("reads its patches and its discussion from their own routes", async () => {
      const { cloud, asked } = cloudWith({
        [`GET ${PULL}/diff`]: {
          body: { ...DIFF, files: [...DIFF.files, { path: "bin/logo.png" }] },
        },
        [`GET ${PULL}/discussion`]: { body: { items: [...TALK, { type: "guide" }] } },
      });
      const diff = await cloud.pullDiff("acme/api", 7);
      expect(diff.files.map((f) => f.path)).toEqual(["src/auth/login.ts"]);
      expect(diff.omitted).toEqual(["src/auth/next.ts"]);
      expect(diff.head_sha).toBe(DIFF.head_sha);
      expect((await cloud.pullDiscussion("acme/api", 7)).map((item) => item.id)).toEqual([
        "51",
        "review-91",
        "61",
      ]);
      expect(asked.map((a) => `${a.method} ${a.path}`)).toEqual([
        `GET ${PULL}/diff`,
        `GET ${PULL}/discussion`,
      ]);
    });

    it("names a repository's owner and name each in its own part of the path", async () => {
      const { cloud, asked } = cloudWith({});
      await cloud.pull("acme co/api#1", 7).catch(() => undefined);
      expect(asked[0]?.path).toBe("/api/v1/code/reviews/acme%20co/api%231/7");
    });

    it("asks Cloud nothing for what names no pull request", async () => {
      const { cloud, asked } = cloudWith({});
      for (const [repo, number] of [
        ["api", 7],
        ["acme/api/extra", 7],
        ["acme/api", 0],
        ["acme/api", Number.NaN],
        ["/api", 7],
      ] as const) {
        await expect(cloud.pull(repo, number)).rejects.toMatchObject({
          name: "CloudError",
          status: 404,
        });
      }
      expect(asked).toEqual([]);
    });
  });

  describe("changing", () => {
    const ok = { body: { ok: true } };

    it("approves with no body", async () => {
      const { cloud, asked } = cloudWith({ [`POST ${PULL}/review`]: ok });
      await cloud.reviewPull("acme/api", 7, { verdict: "approve" });
      expect(asked).toEqual([
        {
          method: "POST",
          path: `${PULL}/review`,
          bearer: "Bearer sign-in-token",
          body: { verdict: "approve" },
        },
      ]);
    });

    it("asks for changes, and comments as a review, with what was said", async () => {
      const { cloud, asked } = cloudWith({ [`POST ${PULL}/review`]: ok });
      await cloud.reviewPull("acme/api", 7, {
        verdict: "request_changes",
        body: "Check the expiry first.",
      });
      await cloud.reviewPull("acme/api", 7, { verdict: "comment", body: "Reads well." });
      expect(asked.map((a) => a.body)).toEqual([
        { verdict: "request_changes", body: "Check the expiry first." },
        { verdict: "comment", body: "Reads well." },
      ]);
    });

    it("comments on the pull request, on a line of it, or in reply to a thread", async () => {
      const { cloud, asked } = cloudWith({ [`POST ${PULL}/comments`]: ok });
      await cloud.commentOnPull("acme/api", 7, { body: "Thanks." });
      await cloud.commentOnPull("acme/api", 7, {
        body: "Here.",
        path: "src/auth/login.ts",
        line: 14,
      });
      await cloud.commentOnPull("acme/api", 7, {
        body: "Was this.",
        path: "src/auth/login.ts",
        line: 11,
        side: "old",
      });
      await cloud.commentOnPull("acme/api", 7, { body: "Agreed.", thread_id: "61" });
      expect(asked.map((a) => `${a.method} ${a.path}`)).toEqual(
        Array(4).fill(`POST ${PULL}/comments`),
      );
      expect(asked.map((a) => a.body)).toEqual([
        { body: "Thanks." },
        { body: "Here.", path: "src/auth/login.ts", line: 14 },
        { body: "Was this.", path: "src/auth/login.ts", line: 11, side: "old" },
        { body: "Agreed.", thread_id: "61" },
      ]);
    });

    it("merges by a method, with the head it was read at when it has one", async () => {
      const { cloud, asked } = cloudWith({ [`POST ${PULL}/merge`]: ok });
      await cloud.mergePull("acme/api", 7, { method: "squash", head_sha: "abc123" });
      await cloud.mergePull("acme/api", 7, { method: "rebase" });
      expect(asked.map((a) => [a.method, a.path, a.body])).toEqual([
        ["POST", `${PULL}/merge`, { method: "squash", head_sha: "abc123" }],
        ["POST", `${PULL}/merge`, { method: "rebase" }],
      ]);
    });
  });

  describe("refusals", () => {
    it("comes back as Cloud said it: GitHub's own words when GitHub refused", async () => {
      const { cloud } = cloudWith({
        [`POST ${PULL}/merge`]: {
          status: 409,
          body: {
            error: {
              code: "cave_code_github_refused",
              message: "At least 1 approving review is required.",
            },
          },
        },
      });
      const refused = await cloud
        .mergePull("acme/api", 7, { method: "squash" })
        .catch((error: unknown) => error);
      expect(refused).toBeInstanceOf(CloudError);
      expect(refused).toMatchObject({
        status: 409,
        code: "cave_code_github_refused",
        message: "At least 1 approving review is required.",
      });
    });

    it("carries where GitHub connects when no link is kept for the repository", async () => {
      const { cloud } = cloudWith({
        [`GET ${PULL}`]: {
          status: 409,
          body: {
            error: {
              code: "cave_code_github_not_connected",
              message: "Connect GitHub to review pull requests here.",
              details: { connect_url: "/cave-agent/code" },
            },
          },
        },
      });
      await expect(cloud.pull("acme/api", 7)).rejects.toMatchObject({
        status: 409,
        code: "cave_code_github_not_connected",
        details: { connect_url: "/cave-agent/code" },
      });
    });

    it("is 404 for a pull request the person cannot see", async () => {
      await expect(cloudWith({}).cloud.pull("acme/api", 99)).rejects.toMatchObject({
        status: 404,
        code: "cave_not_found",
      });
      await expect(
        cloudWith({}).cloud.reviewPull("acme/api", 99, { verdict: "approve" }),
      ).rejects.toMatchObject({ status: 404 });
    });

    it("asks nobody anything while nobody is signed in", async () => {
      const { cloud, asked } = cloudWith({}, false);
      await expect(cloud.reviews()).rejects.toBeInstanceOf(SignedOut);
      await expect(cloud.mergePull("acme/api", 7, { method: "squash" })).rejects.toBeInstanceOf(
        SignedOut,
      );
      expect(asked).toEqual([]);
    });
  });
});

describe("pulls/model", () => {
  // Which pull requests the Needs you list holds and in which group (the web's queue model), what the list draws in
  // each state, which changes a pull request's foot offers, and where "Connect GitHub" opens.

  const numbers = (prs: ReadonlyArray<{ number: number }>) => prs.map((pr) => pr.number);

  describe("the list's groups", () => {
    it("puts a pull request in the web's group for it, first match first", () => {
      expect(PRS.map(groupOf)).toEqual(["needs_you", "needs_you", "yours", "drafts", "others"]);
      // A draft that asks for the person's review is a draft; their own with a review asked of them is theirs.
      expect(
        groupOf(
          summary({ number: 1, title: "t", repo: "a/b", state: "draft", review_requested: true }),
        ),
      ).toBe("drafts");
      expect(
        groupOf(
          summary({ number: 1, title: "t", repo: "a/b", mine: true, review_requested: true }),
        ),
      ).toBe("yours");
      expect(
        groupOf(summary({ number: 1, title: "t", repo: "a/b", state: "merged", mine: true })),
      ).toBe("closed");
    });

    it("holds what waits on the person's review, then their own open ones, in the order Cloud sent them", () => {
      const groups = waitingGroups(PRS);
      expect(groups.map((g) => g.id)).toEqual(["needs_you", "yours"]);
      expect(numbers(groups[0]!.prs)).toEqual([7, 12]);
      expect(numbers(groups[1]!.prs)).toEqual([8]);
    });

    it("leaves out drafts, everyone else's open pull requests, and a group with nothing in it", () => {
      expect(waitingGroups(PRS.filter((pr) => pr.number === 31 || pr.number === 40))).toEqual([]);
      expect(waitingGroups(PRS.filter((pr) => pr.mine)).map((g) => g.id)).toEqual(["yours"]);
    });

    it("counts what waits on the person's review", () => {
      expect(waitingOnReview(PRS)).toBe(2);
      expect(waitingOnReview([])).toBe(0);
    });
  });

  describe("what the Needs you list draws of pull requests", () => {
    const read = { reading: false, problem: null };

    it("draws nothing before it was asked for, or where this Caveman serves no Review to a phone", () => {
      expect(listView({ list: null, ...read })).toBe(NO_PULLS);
    });

    it("says Loading while it is read for the first time, and keeps what it has while it is read again", () => {
      expect(listView({ list: null, reading: true, problem: null })).toEqual({ kind: "loading" });
      expect(
        listView({ list: { prs: PRS, errors: [], connect: null }, reading: true, problem: null })
          .kind,
      ).toBe("rows");
    });

    it("says why it could not be read while there is nothing older to show", () => {
      expect(
        listView({ list: null, reading: false, problem: "Couldn't load pull requests." }),
      ).toEqual({ kind: "problem", words: "Couldn't load pull requests." });
      expect(
        listView({
          list: { prs: PRS, errors: [], connect: null },
          reading: false,
          problem: "Couldn't load pull requests.",
        }).kind,
      ).toBe("rows");
    });

    it("offers to connect GitHub where Cloud keeps no link, and lists nothing beside it", () => {
      expect(
        listView({
          list: { prs: [], errors: [], connect: "https://cloud.test/cave-agent/code" },
          ...read,
        }),
      ).toEqual({ kind: "connect", url: "https://cloud.test/cave-agent/code" });
    });

    it("draws the two groups, with the repositories it could not read said once under them", () => {
      const view = listView({
        list: {
          prs: PRS,
          errors: [{ repo: "acme/mobile", message: "Connect GitHub to see its pull requests." }],
          connect: null,
        },
        ...read,
      });
      expect(view.kind).toBe("rows");
      if (view.kind !== "rows") return;
      expect(view.groups.map((g) => [g.id, numbers(g.prs)])).toEqual([
        ["needs_you", [7, 12]],
        ["yours", [8]],
      ]);
      expect(view.note).toBe(
        "Could not read acme/mobile: Connect GitHub to see its pull requests.",
      );
    });

    it("draws nothing when nothing waits and everything could be read: the page's own empty state stays", () => {
      expect(listView({ list: { prs: [], errors: [], connect: null }, ...read })).toBe(NO_PULLS);
      expect(
        listView({
          list: { prs: PRS.filter((pr) => pr.number === 40), errors: [], connect: null },
          ...read,
        }),
      ).toBe(NO_PULLS);
    });

    it("still says what it could not read when nothing else is listed", () => {
      expect(
        listView({
          list: {
            prs: [],
            errors: [{ repo: "acme/mobile", message: "Connect GitHub to see its pull requests." }],
            connect: null,
          },
          ...read,
        }),
      ).toEqual({
        kind: "rows",
        groups: [],
        note: "Could not read acme/mobile: Connect GitHub to see its pull requests.",
      });
    });
  });

  describe("a pull request's foot", () => {
    it("offers only what Cloud says the person may do", () => {
      expect(footOf(detail(), true)).toEqual({
        approve: true,
        changes: true,
        comment: true,
        merge: "squash",
        ask: true,
      });
      expect(
        footOf(
          detail({
            can: { merge: false, review: false, comment: true, merge_methods: [], ready: false },
          }),
          true,
        ),
      ).toEqual({ approve: false, changes: false, comment: true, merge: null, ask: true });
      expect(
        footOf(
          detail({
            can: { merge: false, review: false, comment: false, merge_methods: [], ready: false },
          }),
          false,
        ),
      ).toEqual({ approve: false, changes: false, comment: false, merge: null, ask: false });
    });

    it("offers Merge only where it can work: the person may, it is open, and GitHub names nothing in its way", () => {
      expect(canMerge(detail())).toBe(true);
      expect(canMerge(detail({ mergeable: "unknown" }))).toBe(true);
      expect(canMerge(detail({ mergeable: "conflicting" }))).toBe(false);
      expect(canMerge(detail({ mergeable: "blocked" }))).toBe(false);
      expect(canMerge(detail({ state: "draft" }))).toBe(false);
      expect(canMerge(detail({ state: "merged" }))).toBe(false);
      expect(canMerge(detail({ can: { ...detail().can, merge: false } }))).toBe(false);
    });

    it("merges by the first method the repository allows, squash where it names none", () => {
      expect(mergeMethod(detail())).toBe("squash");
      expect(
        mergeMethod(detail({ can: { ...detail().can, merge_methods: ["rebase", "merge"] } })),
      ).toBe("rebase");
      expect(mergeMethod(detail({ can: { ...detail().can, merge_methods: [] } }))).toBe("squash");
    });

    it("offers a chat about it only while it is open or a draft, and only where a chat can start in Cloud", () => {
      expect(footOf(detail({ state: "draft" }), true).ask).toBe(true);
      expect(footOf(detail({ state: "merged" }), true).ask).toBe(false);
      expect(footOf(detail({ state: "closed" }), true).ask).toBe(false);
      expect(footOf(detail(), false).ask).toBe(false);
    });
  });

  describe("where Connect GitHub opens", () => {
    const cloud = "https://cloud.test";

    it("opens the address Cloud sent: relative to Cloud itself, or absolute", () => {
      expect(connectUrl("/cave-agent/code", cloud)).toBe("https://cloud.test/cave-agent/code");
      expect(connectUrl("/cave-agent/code?install=7", cloud)).toBe(
        "https://cloud.test/cave-agent/code?install=7",
      );
      expect(connectUrl("https://github.com/apps/caveman/installations/new", cloud)).toBe(
        "https://github.com/apps/caveman/installations/new",
      );
    });

    it("opens Cloud's own page where it sent none", () => {
      expect(connectUrl(undefined, cloud)).toBe("https://cloud.test/cave-agent/code");
      expect(connectUrl("  ", cloud)).toBe("https://cloud.test/cave-agent/code");
      expect(connectUrl(7, cloud)).toBe("https://cloud.test/cave-agent/code");
    });

    it("never hands a browser anything but https, or Cloud's own origin (a test Cloud on http)", () => {
      expect(connectUrl("javascript:alert(1)", cloud)).toBe("https://cloud.test/cave-agent/code");
      expect(connectUrl("http://elsewhere.test/x", cloud)).toBe(
        "https://cloud.test/cave-agent/code",
      );
      expect(connectUrl("/cave-agent/code", "http://127.0.0.1:8641")).toBe(
        "http://127.0.0.1:8641/cave-agent/code",
      );
    });
  });

  describe("a pull request's key", () => {
    it("is its repository, whatever its case, and its number", () => {
      expect(pullKey("Acme/API", 7)).toBe("acme/api#7");
      expect(pullKey("acme/api", 7)).toBe(pullKey("ACME/api", 7));
    });
  });
});

describe("pulls/store", () => {
  // What the phone holds of the person's pull requests (store.ts) against a stand-in Cloud: the list as it is read, a
  // pull request as it opens, each change sent once and read back, what a refusal leaves behind, and that nothing of
  // one person's shows to the next.

  const ADA = "ada@example.com";
  const KEY = pullKey("acme/api", 7);

  function setup(start?: Parameters<typeof standIn>[0], retryMs: ReadonlyArray<number> = []) {
    const stage = standIn(start);
    const said: string[] = [];
    const pulls = createPulls({
      cloud: async () => stage.cloud,
      say: (text) => void said.push(text),
      now: () => NOW,
      retryMs,
    });
    return { ...stage, said, pulls, pull: () => pulls.store.get().pulls[KEY]! };
  }

  describe("the list", () => {
    it("is read when asked for, and says Loading only until its first answer", async () => {
      const { pulls, named } = setup();
      const reading = pulls.readList(ADA);
      expect(listView(pulls.store.get())).toEqual({ kind: "loading" });
      await reading;
      expect(named("reviews")).toHaveLength(1);
      expect(pulls.store.get().list?.prs).toBe(PRS);
      const again = pulls.readList(ADA);
      expect(listView(pulls.store.get()).kind).toBe("rows");
      await again;
      expect(named("reviews")).toHaveLength(2);
    });

    it("is read once for everyone who asks while it is out", async () => {
      const { pulls, named } = setup();
      await Promise.all([pulls.readList(ADA), pulls.readList(ADA)]);
      expect(named("reviews")).toHaveLength(1);
    });

    it("works out where GitHub connects, relative to Cloud itself", async () => {
      const { pulls } = setup({
        list: { prs: [], errors: [], github: "not_connected", connect_url: "/cave-agent/code" },
      });
      await pulls.readList(ADA);
      expect(listView(pulls.store.get())).toEqual({
        kind: "connect",
        url: "https://cloud.test/cave-agent/code",
      });
    });

    it("reads a refusal for want of a GitHub link as the same one thing to do", async () => {
      const { pulls, fail } = setup();
      fail("reviews", refusal.notConnected("/cave-agent/code?next=review"));
      await pulls.readList(ADA);
      expect(listView(pulls.store.get())).toEqual({
        kind: "connect",
        url: "https://cloud.test/cave-agent/code?next=review",
      });
    });

    it("draws nothing where this Caveman serves no Review to a phone", async () => {
      const { pulls } = setup({ list: null });
      await pulls.readList(ADA);
      expect(listView(pulls.store.get())).toEqual({ kind: "none" });
    });

    it("is read again by itself when what failed passes by itself, and says nothing meanwhile", async () => {
      const { pulls, fail, named } = setup(undefined, [1, 1]);
      fail("reviews", refusal.offline());
      await pulls.readList(ADA);
      expect(named("reviews")).toHaveLength(2);
      expect(pulls.store.get().problem).toBeNull();
      expect(listView(pulls.store.get()).kind).toBe("rows");
    });

    it("says why once it still cannot be read, and keeps what it read before", async () => {
      const { pulls, fail } = setup(undefined, [1]);
      fail("reviews", refusal.offline(), true);
      await pulls.readList(ADA);
      expect(listView(pulls.store.get())).toEqual({
        kind: "problem",
        words: "No network. Pull requests load when you're back online.",
      });

      const kept = setup();
      await kept.pulls.readList(ADA);
      kept.fail("reviews", refusal.busy(), true);
      await kept.pulls.readList(ADA);
      expect(listView(kept.pulls.store.get()).kind).toBe("rows");
    });

    it("is not asked for twice over what will not pass", async () => {
      const { pulls, fail, named } = setup(undefined, [1, 1]);
      fail("reviews", refusal.notFound(), true);
      await pulls.readList(ADA);
      expect(named("reviews")).toHaveLength(1);
    });
  });

  describe("a pull request", () => {
    it("is read with its discussion as it opens; its patches only once a file is opened", async () => {
      const { pulls, pull, named, calls } = setup();
      const opening = pulls.open(ADA, "acme/api", 7);
      expect(pull().reading).toBe(true);
      await opening;
      expect(calls.map((c) => c.call).sort()).toEqual(["pull", "pullDiscussion"]);
      expect(named("pull")[0]?.args).toEqual(["acme/api", 7]);
      expect(pull()).toMatchObject({ reading: false, problem: null, diff: null });
      expect(pull().detail?.title).toBe("Stop the login redirect loop");
      expect(pull().discussion).toHaveLength(3);

      await pulls.readDiff("acme/api", 7);
      await pulls.readDiff("acme/api", 7);
      expect(named("pullDiff")).toHaveLength(1);
      expect(pull().diff?.files.map((f) => f.path)).toEqual(["src/auth/login.ts"]);
    });

    it("says why it could not be read, with where GitHub connects when that is why", async () => {
      const lost = setup();
      lost.fail("pull", refusal.notFound());
      await lost.pulls.open(ADA, "acme/api", 7);
      expect(lost.pull()).toMatchObject({
        detail: null,
        reading: false,
        problem: { words: "Can't find this pull request in your projects." },
      });
      expect(lost.pull().problem?.connect).toBeUndefined();

      const unlinked = setup();
      unlinked.fail("pull", refusal.notConnected());
      await unlinked.pulls.open(ADA, "acme/api", 7);
      expect(unlinked.pull().problem).toEqual({
        words: "Connect GitHub to review pull requests here.",
        connect: "https://cloud.test/cave-agent/code",
      });
    });

    it("shows the pull request even when its discussion could not be read", async () => {
      const { pulls, pull, fail } = setup();
      fail("pullDiscussion", refusal.busy());
      await pulls.open(ADA, "acme/api", 7);
      expect(pull().detail).not.toBeNull();
      expect(pull()).toMatchObject({
        discussion: null,
        discussionProblem: "Couldn't load the discussion.",
      });
    });

    it("drops the patches it read once the head has moved", async () => {
      const { pulls, pull, held } = setup();
      await pulls.open(ADA, "acme/api", 7);
      await pulls.readDiff("acme/api", 7);
      await pulls.open(ADA, "acme/api", 7);
      expect(pull().diff).not.toBeNull();
      held.detail = detail({ head_sha: "f".repeat(40) });
      await pulls.open(ADA, "acme/api", 7);
      expect(pull().diff).toBeNull();
    });
  });

  describe("a change", () => {
    it("approves, reads the pull request again, then says so", async () => {
      const { pulls, pull, named, said } = setup();
      await pulls.open(ADA, "acme/api", 7);
      const approving = pulls.approve("acme/api", 7);
      expect(pull().busy).toEqual({ change: "approve", since: NOW });
      expect(said).toEqual([]);
      expect(await approving).toBe(true);
      expect(named("reviewPull")[0]?.args).toEqual(["acme/api", 7, { verdict: "approve" }]);
      expect(named("pull")).toHaveLength(2);
      expect(named("pullDiscussion")).toHaveLength(2);
      expect(pull().busy).toBeNull();
      expect(said).toEqual(["Approved"]);
    });

    it("asks for changes with what was typed, trimmed, and never without it", async () => {
      const { pulls, named, said } = setup();
      await pulls.open(ADA, "acme/api", 7);
      expect(await pulls.requestChanges("acme/api", 7, "   ")).toBe(false);
      expect(named("reviewPull")).toHaveLength(0);
      expect(await pulls.requestChanges("acme/api", 7, "  Check the expiry first.\n")).toBe(true);
      expect(named("reviewPull")[0]?.args).toEqual([
        "acme/api",
        7,
        { verdict: "request_changes", body: "Check the expiry first." },
      ]);
      expect(said).toEqual(["Changes requested"]);
    });

    it("comments on the pull request", async () => {
      const { pulls, named, said } = setup();
      await pulls.open(ADA, "acme/api", 7);
      expect(await pulls.comment("acme/api", 7, "Thanks for this.")).toBe(true);
      expect(named("commentOnPull")[0]?.args).toEqual([
        "acme/api",
        7,
        { body: "Thanks for this." },
      ]);
      expect(await pulls.comment("acme/api", 7, "")).toBe(false);
      expect(named("commentOnPull")).toHaveLength(1);
      expect(said).toEqual(["Commented"]);
    });

    it("merges by the repository's first method, with the head it was read at, and reads it merged", async () => {
      const { pulls, pull, named, said } = setup();
      await pulls.open(ADA, "acme/api", 7);
      expect(await pulls.merge("acme/api", 7)).toBe(true);
      expect(named("mergePull")[0]?.args).toEqual([
        "acme/api",
        7,
        { method: "squash", head_sha: HEAD },
      ]);
      expect(pull().detail).toMatchObject({
        state: "merged",
        can: { merge: false, review: false },
      });
      expect(said).toEqual(["Merged"]);
      // Merged, there is nothing left to merge: Cloud is not asked.
      expect(await pulls.merge("acme/api", 7)).toBe(false);
      expect(named("mergePull")).toHaveLength(1);
    });

    it("reads a merged pull request as merged even when the read after it fails", async () => {
      const { pulls, pull, fail } = setup();
      await pulls.open(ADA, "acme/api", 7);
      fail("pull", refusal.busy(), true);
      expect(await pulls.merge("acme/api", 7)).toBe(true);
      expect(pull().detail).toMatchObject({
        state: "merged",
        can: { merge: false, review: false },
      });
      expect(pull().busy).toBeNull();
    });

    it("asks Cloud for no merge GitHub would refuse: conflicts, a draft, or no right to", async () => {
      for (const over of [
        { mergeable: "conflicting" as const },
        { state: "draft" as const },
        { can: { ...detail().can, merge: false } },
      ]) {
        const { pulls, named } = setup({ detail: detail(over) });
        await pulls.open(ADA, "acme/api", 7);
        expect(await pulls.merge("acme/api", 7)).toBe(false);
        expect(named("mergePull")).toHaveLength(0);
      }
    });

    it("says GitHub's own words when GitHub refuses, says nothing in the toast, and is not sent again", async () => {
      const { pulls, pull, fail, named, said } = setup(undefined, [1, 1]);
      await pulls.open(ADA, "acme/api", 7);
      fail(
        "mergePull",
        refusal.github("At least 1 approving review is required by reviewers with write access."),
      );
      expect(await pulls.merge("acme/api", 7)).toBe(false);
      expect(pull().refused).toEqual({
        change: "merge",
        words: "At least 1 approving review is required by reviewers with write access.",
      });
      expect(pull().busy).toBeNull();
      expect(named("mergePull")).toHaveLength(1);
      expect(named("pull")).toHaveLength(1);
      expect(said).toEqual([]);
    });

    it("is sent once even when nothing was reached: an approval that may have arrived is never sent twice", async () => {
      const { pulls, pull, fail, named } = setup(undefined, [1, 1]);
      await pulls.open(ADA, "acme/api", 7);
      fail("reviewPull", refusal.offline(), true);
      expect(await pulls.approve("acme/api", 7)).toBe(false);
      expect(named("reviewPull")).toHaveLength(1);
      expect(pull().refused).toEqual({ change: "approve", words: "No network. Not approved." });
    });

    it("answers false when a comment is refused, so what was typed stays where it was typed", async () => {
      const { pulls, pull, fail, said } = setup();
      await pulls.open(ADA, "acme/api", 7);
      fail("commentOnPull", refusal.notConnected());
      expect(await pulls.comment("acme/api", 7, "Half a thought")).toBe(false);
      expect(pull().refused).toEqual({
        change: "comment",
        words: "Connect GitHub to review pull requests here.",
        connect: "https://cloud.test/cave-agent/code",
      });
      expect(said).toEqual([]);
      // The next try clears what the last one said.
      const again = pulls.comment("acme/api", 7, "Half a thought");
      expect(pull().refused).toBeNull();
      expect(await again).toBe(true);
    });

    it("lets nothing else be sent while one is on its way", async () => {
      const { pulls, named } = setup();
      await pulls.open(ADA, "acme/api", 7);
      const first = pulls.approve("acme/api", 7);
      expect(await pulls.approve("acme/api", 7)).toBe(false);
      expect(await pulls.comment("acme/api", 7, "Also this")).toBe(false);
      await first;
      expect(named("reviewPull")).toHaveLength(1);
      expect(named("commentOnPull")).toHaveLength(0);
    });
  });

  describe("another person", () => {
    it("starts from nothing: no list and no pull request of whoever was signed in before", async () => {
      const { pulls } = setup();
      await pulls.readList(ADA);
      await pulls.open(ADA, "acme/api", 7);
      const reading = pulls.readList("bob@example.com");
      expect(pulls.store.get()).toMatchObject({ person: "bob@example.com", list: null, pulls: {} });
      await reading;
      expect(pulls.store.get().list?.prs).toBe(PRS);
    });

    it("is never shown an answer that was on its way for the last one", async () => {
      const { pulls, cloud } = setup();
      const theirs = { prs: [PRS[2]!], errors: [], github: "connected" as const };
      const answers: Array<
        (list: typeof theirs | { prs: typeof PRS; errors: []; github: "connected" }) => void
      > = [];
      cloud.reviews = () => new Promise((resolve) => void answers.push(resolve));
      const first = pulls.readList(ADA);
      const second = pulls.readList("bob@example.com");
      while (answers.length < 2) await new Promise((resolve) => setTimeout(resolve, 1));
      // Bob's answer comes first, then the one that was on its way for Ada.
      answers[1]!(theirs);
      await second;
      answers[0]!({ prs: PRS, errors: [], github: "connected" });
      await first;
      expect(pulls.store.get()).toMatchObject({ person: "bob@example.com", reading: false });
      expect(pulls.store.get().list?.prs).toBe(theirs.prs);
    });
  });
});

describe("pulls/words", () => {
  // Every sentence a person reads about a pull request on the phone: the list's rows and its one line about what it
  // could not read, a pull request's state and checks, the merge question, the first message of a chat started from
  // one, and what a failed read or a refused change says. None of them names a status code, Cloud's raw answer or a
  // word the vocabulary leaves out.

  describe("a row in the list", () => {
    it("says where the pull request is and how long ago it changed", () => {
      expect(rowLine(PRS[0]!, NOW)).toBe("acme/api #7 · 40m");
      expect(rowLine(PRS[1]!, NOW)).toBe("acme/api #12 · 3h");
      expect(rowLine({ repo: "acme/api", number: 9, updated_at: "" }, NOW)).toBe("acme/api #9");
    });

    it("counts an age in minutes, hours and days, as the phone's other rows do", () => {
      expect(ageOf(ago(0), NOW)).toBe("now");
      expect(ageOf(ago(59), NOW)).toBe("59m");
      expect(ageOf(ago(60), NOW)).toBe("1h");
      expect(ageOf(ago(60 * 47), NOW)).toBe("1d");
      expect(ageOf("not a time", NOW)).toBe("");
    });

    it("names the groups as the web's queue does", () => {
      expect(GROUP_LABEL.needs_you).toBe("Needs your review");
      expect(GROUP_LABEL.yours).toBe("Yours");
    });

    it("says once which repositories Cloud could not read, in the web's words", () => {
      expect(couldNotRead([])).toBeNull();
      expect(
        couldNotRead([
          { repo: "acme/mobile", message: "Connect GitHub to see its pull requests." },
        ]),
      ).toBe("Could not read acme/mobile: Connect GitHub to see its pull requests.");
      expect(
        couldNotRead([
          { repo: "acme/mobile", message: "Connect GitHub to see its pull requests." },
          { repo: "acme/tv", message: "Connect GitHub to see its pull requests." },
          { repo: "acme/mobile", message: "again" },
        ]),
      ).toBe("Could not read acme/mobile, acme/tv: Connect GitHub to see its pull requests.");
    });
  });

  describe("a pull request's page", () => {
    it("says who opened it, what goes into what, and where", () => {
      expect(stateLine(PRS[0]!)).toEqual({
        author: "bob",
        branches: "main ← fix-login",
        repo: "acme/api",
      });
      expect(stateLine({ ...PRS[0]!, author: undefined }).author).toBe("");
    });

    it("says how many checks pass and names each that fails", () => {
      expect(checksSaid(detail().checks_list)).toEqual({
        line: "2 of 3 checks pass",
        failing: ["test"],
        mark: "fail",
      });
      expect(
        checksSaid([
          { name: "test", status: "passed" },
          { name: "lint", status: "passed" },
        ]),
      ).toEqual({ line: "2 of 2 checks pass", failing: [], mark: "pass" });
      expect(
        checksSaid([
          { name: "test", status: "passed" },
          { name: "e2e", status: "pending" },
          { name: "docs", status: "skipped" },
        ]),
      ).toEqual({ line: "1 of 2 checks pass · 1 running", failing: [], mark: "running" });
      expect(checksSaid([{ name: "test", status: "passed" }])?.line).toBe("1 check passes");
      expect(checksSaid([{ name: "test", status: "failed" }])?.line).toBe("1 check fails");
      expect(checksSaid([{ name: "test", status: "pending" }])?.line).toBe("1 check running");
    });

    it("says nothing of checks where there are none, or only skipped ones", () => {
      expect(checksSaid([])).toBeNull();
      expect(checksSaid([{ name: "docs", status: "skipped" }])).toBeNull();
    });

    it("says who reviewed it and how, then who is still asked", () => {
      expect(
        reviewsSaid([
          { login: "carol", state: "commented" },
          { login: "ada", state: "pending" },
        ]),
      ).toBe("carol reviewed · waiting on ada");
      expect(
        reviewsSaid([
          { login: "bob", state: "approved" },
          { login: "dan", state: "changes_requested" },
        ]),
      ).toBe("bob approved · dan asked for changes");
      expect(
        reviewsSaid([
          { login: "ada", state: "pending" },
          { login: "eve", state: "pending" },
        ]),
      ).toBe("waiting on ada, eve");
      expect(reviewsSaid([])).toBeNull();
    });

    it("says what bars a merge only for an open pull request GitHub names something for", () => {
      expect(mergeBar(detail({ mergeable: "conflicting" }))).toBe("Conflicts with main");
      expect(mergeBar(detail({ mergeable: "blocked" }))).toBe("Blocked by a branch rule");
      expect(mergeBar(detail({ mergeable: "clean" }))).toBeNull();
      expect(mergeBar(detail({ mergeable: "unknown" }))).toBeNull();
      expect(mergeBar(detail({ mergeable: "conflicting", state: "merged" }))).toBeNull();
    });

    it("asks the merge once, names its method on the button, and says so when checks fail", () => {
      expect(mergeQuestion(detail(), "squash")).toEqual({
        title: "Merge #7?",
        line: "fix-login into main on acme/api. Some checks fail.",
        confirm: "Squash and merge",
        failing: true,
      });
      expect(mergeQuestion(detail({ checks_list: [] }), "rebase")).toEqual({
        title: "Merge #7?",
        line: "fix-login into main on acme/api.",
        confirm: "Rebase and merge",
        failing: false,
      });
    });

    it("reads a bot's comment without its markup", () => {
      expect(
        readable(
          "<!-- bot -->\n<details><summary>Report</summary>\n\nAll good.\n</details>\n\n\n\nDone.",
        ),
      ).toBe("Report\n\nAll good.\n\nDone.");
      expect(readable("  \n")).toBe("");
    });

    it("counts a wait's seconds once one has passed", () => {
      expect(waitLine("Merging", NOW, NOW + 400)).toBe("Merging…");
      expect(waitLine("Merging", NOW, NOW + 3_200)).toBe("Merging… 3s");
      expect(waitLine("Approving", NOW, NOW - 50)).toBe("Approving…");
    });
  });

  describe("the first message of a chat about a pull request", () => {
    const text = askText(PRS[0]!);

    it("names the pull request, its repository, its address and its head branch, then the web's Ask instruction", () => {
      expect(text.split("\n")).toEqual([
        "About pull request #7: “Stop the login redirect loop” in acme/api (https://github.com/acme/api/pull/7), head branch `fix-login`.",
        "Answer the question below about this pull request. Read the code on its head branch; change nothing.",
        "",
        "Explain this: what it does and why.",
      ]);
    });

    it("never says the chat is on the head branch: a chat the phone starts begins on the repository's own", () => {
      expect(text).not.toMatch(/you are on/i);
    });

    it("opens with what the chat is titled by", () => {
      expect(text.split(/[:.!?\n]/)[0]).toBe("About pull request #7");
    });
  });

  describe("what could not be read", () => {
    it("says the network is gone, and that it loads by itself", () => {
      expect(unreadWords(refusal.offline(), "list")).toBe(
        "No network. Pull requests load when you're back online.",
      );
      expect(unreadWords(refusal.offline(), "pull")).toBe(
        "No network. Loads when you're back online.",
      );
    });

    it("says what failed where Cloud answered and nothing could be read", () => {
      expect(unreadWords(refusal.busy(), "list")).toBe("Couldn't load pull requests.");
      expect(unreadWords(refusal.busy(), "pull")).toBe("Couldn't load this pull request.");
      expect(unreadWords(refusal.busy(), "discussion")).toBe("Couldn't load the discussion.");
      expect(unreadWords(refusal.busy(), "patch")).toBe("Couldn't load this file's lines.");
    });

    it("says the one thing to do: connect GitHub, sign in again, or look on the Mac", () => {
      expect(unreadWords(refusal.notConnected(), "pull")).toBe(CONNECT_GITHUB);
      expect(unreadWords(Object.assign(new Error("gone"), { name: "SignedOut" }), "list")).toBe(
        "Sign in to Caveman again (Settings > Account).",
      );
      expect(
        unreadWords(
          Object.assign(new Error("cave_agent_operation_forbidden"), {
            name: "CloudError",
            status: 403,
            code: "cave_agent_operation_forbidden",
          }),
          "pull",
        ),
      ).toBe("Review it on your Mac (Review).");
      expect(unreadWords(refusal.notFound(), "pull")).toBe(
        "Can't find this pull request in your projects.",
      );
    });

    it("is tried again by itself only where what failed passes by itself", () => {
      expect(passes(refusal.offline())).toBe(true);
      expect(passes(refusal.busy())).toBe(true);
      expect(passes(refusal.notFound())).toBe(false);
      expect(passes(refusal.github("No."))).toBe(false);
      expect(passes(refusal.notConnected())).toBe(false);
    });
  });

  describe("a change that was refused", () => {
    it("says GitHub's own words where GitHub refused it", () => {
      expect(
        refusedWords(
          refusal.github("At least 1 approving review is required by reviewers with write access."),
          "merge",
        ),
      ).toBe("At least 1 approving review is required by reviewers with write access.");
      expect(
        refusedWords(
          refusal.github("Head branch was modified. Review and try the merge again."),
          "merge",
        ),
      ).toBe("Head branch was modified. Review and try the merge again.");
    });

    it("says GitHub refused it where Cloud passed on no sentence of GitHub's", () => {
      expect(refusedWords(refusal.github("Caveman answered 409."), "approve")).toBe(
        "GitHub refused it.",
      );
      expect(refusedWords(refusal.github("cave_code_github_refused"), "approve")).toBe(
        "GitHub refused it.",
      );
      expect(refusedWords(refusal.github(""), "approve")).toBe("GitHub refused it.");
    });

    it("says what did not happen when nothing was reached, and what failed otherwise", () => {
      expect(refusedWords(refusal.offline(), "approve")).toBe("No network. Not approved.");
      expect(refusedWords(refusal.offline(), "changes")).toBe("No network. Not sent.");
      expect(refusedWords(refusal.offline(), "comment")).toBe("No network. Not sent.");
      expect(refusedWords(refusal.offline(), "merge")).toBe("No network. Not merged.");
      expect(refusedWords(refusal.busy(), "approve")).toBe("Couldn't approve.");
      expect(refusedWords(refusal.busy(), "comment")).toBe("Couldn't send.");
      expect(refusedWords(refusal.busy(), "merge")).toBe("Couldn't merge.");
    });

    it("says the one thing to do where that is why", () => {
      expect(refusedWords(refusal.notConnected(), "approve")).toBe(CONNECT_GITHUB);
      expect(refusedWords(refusal.notFound(), "merge")).toBe(
        "Can't find this pull request in your projects.",
      );
    });

    it("never shows a status code, a code name or Cloud's raw answer", () => {
      const errors = [
        refusal.busy(),
        refusal.notFound(),
        refusal.offline(),
        refusal.notConnected(),
        refusal.github("cave_code_github_refused"),
        Object.assign(new Error("That Cloud computer is full."), {
          name: "CloudError",
          status: 409,
          code: "cave_code_computer_full",
        }),
      ];
      for (const error of errors) {
        for (const said of [
          refusedWords(error, "approve"),
          refusedWords(error, "merge"),
          refusedWords(error, "comment"),
          unreadWords(error, "list"),
          unreadWords(error, "pull"),
        ]) {
          expect(said).not.toMatch(/\d{3}|cave_|Caveman answered|Cloud computer|Failed to fetch/);
          expect(said).not.toMatch(/try again|retry/i);
        }
      }
    });
  });
});
