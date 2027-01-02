// Consolidated test suite: classes.test, apply.test, env.test, schedule.test, drafts.test
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  ApplyError,
  appliedFrom,
  applyPlanFrom,
  renderApplied,
  renderHookSecrets,
} from "./apply.ts";
import { classTable, familyOf, isModelClass, modelForClass } from "./classes.ts";
import { draftSignature, draftsOf, splitProjectRef, worktreesOf } from "./drafts.ts";
import { LEVER_EVIDENCE, envSnapshot, offlineEnv } from "./env.ts";
import { nextFire } from "./schedule.ts";
import { HARNESS_LEVERS } from "@caveman-app/provider-caveman/levers";
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

describe("classes", () => {
  const provider = (...slugs: string[]) => ({ models: slugs.map((slug) => ({ slug })) }) as never;

  describe("model classes", () => {
    it("resolves a class within the engine model's provider prefix and family", () => {
      const p = provider(
        "openrouter/anthropic/claude-haiku-5-5",
        "anthropic/claude-opus-5-5",
        "anthropic/claude-sonnet-5-5",
        "anthropic/claude-haiku-5-5",
      );
      expect(
        modelForClass({ provider: p, model: "anthropic/claude-opus-5-5", modelClass: "fast" }),
      ).toBe("anthropic/claude-haiku-5-5");
      expect(
        modelForClass({ provider: p, model: "anthropic/claude-opus-5-5", modelClass: "base" }),
      ).toBe("anthropic/claude-sonnet-5-5");
      expect(
        modelForClass({
          provider: p,
          model: "anthropic/claude-sonnet-5-5",
          modelClass: "frontier",
        }),
      ).toBe("anthropic/claude-opus-5-5");
    });

    it("never crosses families: a GPT engine gets GPT classes", () => {
      const p = provider("gpt-6.1-sol", "gpt-6-astra", "gpt-6-luna", "claude-haiku-5-5");
      expect(classTable({ provider: p, model: "gpt-6.1-sol" })).toEqual({
        fast: "gpt-6-luna",
        base: "gpt-6-astra",
        frontier: "gpt-6.1-sol",
        source: "GPT class table",
      });
    });

    it("leaves a class out when the provider lists no such model", () => {
      expect(
        classTable({
          provider: provider("claude-opus-5-5", "claude-haiku-5-5"),
          model: "claude-opus-5-5",
        }),
      ).toEqual({
        fast: "claude-haiku-5-5",
        frontier: "claude-opus-5-5",
        source: "Claude class table",
      });
    });

    it("knows no class for an unknown family, and says what happens instead", () => {
      expect(familyOf("deepseek/deepseek-v4.1-flash")).toBeUndefined();
      expect(
        modelForClass({
          provider: provider("deepseek/deepseek-v4.1-flash"),
          model: "deepseek/deepseek-v4.1-flash",
          modelClass: "fast",
        }),
      ).toBeUndefined();
      expect(
        classTable({ provider: provider(), model: "deepseek/deepseek-v4.1-flash" }).source,
      ).toMatch(/no class table/);
    });

    it("recognizes the three class names only", () => {
      expect(["fast", "base", "frontier"].every(isModelClass)).toBe(true);
      expect(isModelClass("opus")).toBe(false);
      expect(isModelClass(undefined)).toBe(false);
    });
  });
});

describe("apply", () => {
  const answer = {
    automations: [
      {
        id: "aut_1",
        name: "intake",
        revision_id: "rev_1",
        state: "active",
        authority_diff: { widens: false, changes: [] },
        hook: { id: "hk_1", path: "/api/v1/code/hooks/hk_1", secret: "whsec_once" },
      },
      {
        id: "aut_2",
        name: "old",
        revision_id: null,
        state: "removed",
        authority_diff: { widens: false, changes: [] },
      },
      {
        id: "aut_3",
        name: "theirs",
        revision_id: "rev_3",
        state: "pending_approval",
        reason: "not_owner",
        authority_diff: { widens: false, changes: [] },
      },
      {
        id: "aut_4",
        name: "wider",
        revision_id: "rev_4",
        state: "pending_approval",
        reason: "widens",
        authority_diff: { widens: true, changes: [] },
      },
    ],
  };

  describe("an apply's answer", () => {
    it("keeps Cloud's removed state and why a revision waits, and a hook only with its secret", () => {
      const applied = appliedFrom(answer);
      expect(applied.map((a) => [a.name, a.state, a.reason ?? null])).toEqual([
        ["intake", "active", null],
        ["old", "removed", null],
        ["theirs", "pending_approval", "not_owner"],
        ["wider", "pending_approval", "widens"],
      ]);
      expect(applied[0]!.hook).toEqual({
        id: "hk_1",
        path: "/api/v1/code/hooks/hk_1",
        secret: "whsec_once",
      });
      expect(
        appliedFrom({
          automations: [{ ...answer.automations[0], hook: { id: "hk_1", path: "/x", secret: "" } }],
        })[0],
      ).not.toHaveProperty("hook");
    });

    it("reads as each state means, with the webhook's URL; the secret only in a terminal's own print", () => {
      const applied = appliedFrom(answer);
      const text = renderApplied({
        repo: "acme/api",
        automations: applied,
        skipped: [],
        origin: "https://app.caveman.so/",
      });
      expect(text).toContain(
        "intake  active: it fires from now on (revision rev_1)\n  webhook  POST https://app.caveman.so/api/v1/code/hooks/hk_1\n  secret   given once with this answer, apart from this text",
      );
      expect(text).toContain(
        "old  removed: this apply no longer carries its file, so Cloud stopped it",
      );
      expect(text).toContain(
        "theirs  waiting for its owner's approval, because you are not its owner (revision rev_3)",
      );
      expect(text).toContain(
        "wider  waiting for the owner's approval, because it widens what it may do (revision rev_4)",
      );
      expect(text).not.toContain("whsec_once");
      const printed = renderApplied({
        repo: "acme/api",
        automations: applied,
        skipped: [],
        origin: "https://app.caveman.so",
        secrets: true,
      });
      expect(printed).toContain(
        "  secret   whsec_once\n  Sign each body with it: X-Caveman-Signature: sha256=<hex HMAC-SHA256 of the body>.",
      );
      expect(renderHookSecrets(applied)).toBe(
        "Webhook secrets:\n  intake  whsec_once\n  Sign each body with it: X-Caveman-Signature: sha256=<hex HMAC-SHA256 of the body>. Caveman shows it this once; keep it where the sender reads it.",
      );
      expect(renderHookSecrets(applied.slice(1))).toBeUndefined();
    });
  });

  describe("what an apply would send", () => {
    it("refuses a Cloud file with more problems than a function call takes arguments, and lists them all", () => {
      const lines = 200_000;
      const text = `host: cloud\nsteps:\n  a: { prompt: hi }\n${"#\u200b\n".repeat(lines)}`;
      let refused: unknown;
      try {
        applyPlanFrom({
          sources: {
            files: [{ path: ".caveman/automations/a.yaml", text }],
            claude: [],
            problems: [],
          },
          registry: [],
          repo: "acme/api",
          commitSha: "abc",
        });
      } catch (error) {
        refused = error;
      }
      expect(refused).toBeInstanceOf(ApplyError);
      expect((refused as ApplyError).reason).toBe("invalid");
      expect((refused as ApplyError).message.endsWith(`\n\n${lines} errors`)).toBe(true);
    }, 600_000);
  });
});

describe("env", () => {
  const provider = (over: Record<string, unknown>) =>
    ({
      instanceId: "claudeAgent",
      enabled: true,
      installed: true,
      status: "ready",
      auth: { status: "authenticated", type: "apiKey" },
      models: [
        { slug: "claude-opus-5-5" },
        { slug: "claude-sonnet-5-5" },
        { slug: "claude-haiku-5-5" },
      ],
      ...over,
    }) as never;

  describe("the environment explain and check see", () => {
    it("resolves each engine's classes from its own model, and says why an engine cannot run", () => {
      const env = envSnapshot({
        defaultEngine: "claude-agent",
        engines: [
          {
            id: "claude-agent",
            provider: provider({ auth: { status: "authenticated", type: "claudeAi" } }),
            defaultModel: "claude-opus-5-5",
          },
          {
            id: "codex",
            provider: provider({
              instanceId: "codex",
              installed: false,
              models: [{ slug: "gpt-6-luna" }],
            }),
          },
          { id: "caveman" },
        ],
      });
      expect(env.classes["claude-agent"]).toEqual({
        fast: "claude-haiku-5-5",
        base: "claude-sonnet-5-5",
        frontier: "claude-opus-5-5",
        source: "Claude class table",
      });
      expect(env.engines).toEqual([
        { id: "claude-agent", available: true, subscription: true },
        { id: "codex", available: false, reason: "it is not installed" },
        { id: "caveman", available: false, reason: "it is not set up in Caveman Code" },
      ]);
      expect(env.servedTriggers).toEqual(["manual", "schedule", "github"]);
    });

    it("reads the class table beside a listed model when the default is Auto", () => {
      const env = envSnapshot({
        defaultEngine: "caveman",
        engines: [
          { id: "caveman", provider: provider({ instanceId: "caveman" }), defaultModel: "auto" },
        ],
      });
      expect(env.classes.caveman?.base).toBe("claude-sonnet-5-5");
    });

    it("sums the Caveman harness up in one measured row, then lists what it does, and says other engines get none of it", () => {
      const env = envSnapshot({
        defaultEngine: "codex",
        engines: [{ id: "codex", provider: provider({ instanceId: "codex" }) }],
      });
      const caveman = env.levers.filter((l) => l.engine === "caveman");
      expect(caveman[0]).toEqual({
        engine: "caveman",
        id: "all",
        label: "Caveman harness",
        on: true,
        evidence: LEVER_EVIDENCE,
      });
      // Measured against the classic engine it replaced, in the app's own runner.
      expect(LEVER_EVIDENCE).toMatch(/classic engine.*0\.47x.*48\/48.*44\/48/);
      // Everything provider-caveman says the harness does, in its words, each always on.
      expect(caveman.slice(1).map((l) => [l.id, l.label])).toEqual(Object.entries(HARNESS_LEVERS));
      for (const l of caveman) expect(l.label, l.id).toMatch(/^[A-Z]/);
      expect(caveman.every((l) => l.on)).toBe(true);
      expect(env.levers.find((l) => l.engine === "codex")).toMatchObject({
        on: false,
        evidence: "they run on the caveman engine only",
      });
    });

    it("names nothing of the classic engine: no compression, Keep, sidekick or engine binary", () => {
      const env = envSnapshot({ defaultEngine: "caveman", engines: [] });
      expect(env.levers.filter((l) => !l.on)).toEqual([]);
      expect(
        env.levers.some((l) => ["compression", "keep", "fusion", "logDigest"].includes(l.id)),
      ).toBe(false);
      expect(JSON.stringify(env.levers)).not.toMatch(/sidekick|compress|caveman-engine/i);
      expect(env.levers[0]!.evidence).toBe(LEVER_EVIDENCE);
    });

    it("offline, knows no engines and keeps the trigger home", () => {
      expect(offlineEnv("github-actions")).toMatchObject({
        host: "this-mac",
        engines: [],
        classes: {},
        triggerHome: "github-actions",
        offline: true,
      });
    });
  });
});

describe("schedule", () => {
  const iso = (ms: number | undefined) =>
    ms === undefined ? undefined : new Date(ms).toISOString();
  const at = (text: string) => Date.parse(text);

  describe("schedule next fire", () => {
    it("fires at a time of day in the file's time zone, not the machine's", () => {
      expect(
        iso(nextFire({ at: "09:00", timezone: "Europe/Amsterdam" }, at("2026-10-20T06:00:00Z"))),
      ).toBe("2026-10-20T07:00:00.000Z");
      expect(
        iso(nextFire({ at: "09:00", timezone: "America/New_York" }, at("2026-10-20T06:00:00Z"))),
      ).toBe("2026-10-20T13:00:00.000Z");
      expect(
        iso(nextFire({ at: "09:00", timezone: "Asia/Tokyo" }, at("2026-10-20T06:00:00Z"))),
      ).toBe("2026-10-21T00:00:00.000Z");
    });

    it("skips to the next listed weekday", () => {
      // Friday 2026-10-23 15:00 in New York: the next weekday morning is Monday.
      expect(
        iso(
          nextFire(
            {
              at: "09:00",
              timezone: "America/New_York",
              weekdays: ["mon", "tue", "wed", "thu", "fri"],
            },
            at("2026-10-23T19:00:00Z"),
          ),
        ),
      ).toBe("2026-10-26T13:00:00.000Z");
      expect(
        iso(
          nextFire(
            { at: "16:00", timezone: "Europe/Amsterdam", weekdays: ["fri"] },
            at("2026-10-20T12:00:00Z"),
          ),
        ),
      ).toBe("2026-10-23T14:00:00.000Z");
    });

    it("holds the wall-clock time across a DST change", () => {
      // Amsterdam leaves summer time on 2026-10-25: 09:00 is 07:00Z before and 08:00Z after.
      expect(
        iso(nextFire({ at: "09:00", timezone: "Europe/Amsterdam" }, at("2026-10-24T12:00:00Z"))),
      ).toBe("2026-10-25T08:00:00.000Z");
      // 02:30 happens twice that night; it fires once.
      const first = nextFire(
        { at: "02:30", timezone: "Europe/Amsterdam" },
        at("2026-10-24T12:00:00Z"),
      )!;
      expect(iso(first)).toBe("2026-10-25T00:30:00.000Z");
      expect(iso(nextFire({ at: "02:30", timezone: "Europe/Amsterdam" }, first + 1))).toBe(
        "2026-10-26T01:30:00.000Z",
      );
      // 02:30 does not exist on 2026-03-29; it runs an hour later that day.
      expect(
        iso(nextFire({ at: "02:30", timezone: "Europe/Amsterdam" }, at("2026-03-28T12:00:00Z"))),
      ).toBe("2026-03-29T01:30:00.000Z");
    });

    it("repeats an interval from the last fire, never faster than 5 minutes", () => {
      expect(nextFire({ every: "6h" }, 1_000)).toBe(1_000 + 6 * 3_600_000);
      expect(nextFire({ every: "1m" }, 0)).toBe(5 * 60_000);
    });

    it("fires a once at its date and time in the file's zone, then never again", () => {
      const once = { once: "2026-11-09 09:00", timezone: "Europe/Amsterdam" } as const;
      expect(iso(nextFire(once, at("2026-11-05T00:00:00Z")))).toBe("2026-11-09T08:00:00.000Z");
      expect(nextFire(once, at("2026-11-09T08:00:00Z"))).toBeUndefined();
      expect(
        iso(nextFire({ once: "2026-11-09T09:00", timezone: "UTC" }, at("2026-11-05T00:00:00Z"))),
      ).toBe("2026-11-09T09:00:00.000Z");
    });

    it("fires on month days, the last day included", () => {
      const monthEnd = { at: "18:00", timezone: "UTC", monthdays: ["last"] } as const;
      expect(iso(nextFire(monthEnd, at("2028-02-01T00:00:00Z")))).toBe("2028-02-29T18:00:00.000Z");
      const the31st = { at: "09:00", timezone: "UTC", monthdays: [31] } as const;
      expect(iso(nextFire(the31st, at("2027-04-01T00:00:00Z")))).toBe("2027-05-31T09:00:00.000Z");
    });

    it("fires every other week from its start", () => {
      const fortnightly = {
        at: "10:00",
        timezone: "UTC",
        weekdays: ["mon"],
        every: "2w",
        start: "2026-11-09",
      } as const;
      expect(iso(nextFire(fortnightly, at("2026-11-01T00:00:00Z")))).toBe(
        "2026-11-09T10:00:00.000Z",
      );
      expect(iso(nextFire(fortnightly, at("2026-11-09T10:00:00Z")))).toBe(
        "2026-11-23T10:00:00.000Z",
      );
    });

    it("reads cron in the file's zone", () => {
      expect(
        iso(
          nextFire(
            { cron: "0 9 * * 1-5", timezone: "America/New_York" },
            at("2026-10-30T14:00:00Z"),
          ),
        ),
      ).toBe("2026-11-02T14:00:00.000Z");
    });

    it("stops at until's last moment and after count runs", () => {
      const daily = {
        at: "23:30",
        timezone: "Europe/Amsterdam",
        start: "2026-11-09",
        until: "2026-11-10",
      } as const;
      expect(iso(nextFire(daily, at("2026-11-01T00:00:00Z")))).toBe("2026-11-09T22:30:00.000Z");
      expect(iso(nextFire(daily, at("2026-11-09T22:30:00Z")))).toBe("2026-11-10T22:30:00.000Z");
      expect(nextFire(daily, at("2026-11-10T22:30:00Z"))).toBeUndefined();
      expect(nextFire({ every: "6h", count: 2 }, 0, 1)).toBe(6 * 3_600_000);
      expect(nextFire({ every: "6h", count: 2 }, 0, 2)).toBeUndefined();
    });

    it("cannot fire without a valid zone or a time", () => {
      expect(nextFire({ at: "09:00", timezone: "Mars/Olympus" }, 0)).toBeUndefined();
      expect(nextFire({ at: "09:00" }, 0)).toBeUndefined();
      expect(nextFire({}, 0)).toBeUndefined();
    });
  });
});

describe("drafts", () => {
  const run = (cwd: string, ...args: string[]) =>
    execFileSync("git", ["-C", cwd, ...args], {
      encoding: "utf8",
      env: {
        ...process.env,
        GIT_AUTHOR_NAME: "t",
        GIT_AUTHOR_EMAIL: "t@t",
        GIT_COMMITTER_NAME: "t",
        GIT_COMMITTER_EMAIL: "t@t",
      },
    });
  const write = (root: string, rel: string, text: string) => {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), text);
  };
  const MERGED = ".caveman/automations/merged.yaml";

  let dir: string;
  let root: string;
  beforeEach(() => {
    dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "drafts-")));
    root = path.join(dir, "repo");
    fs.mkdirSync(root);
    run(root, "init", "-q", "-b", "main");
    write(root, MERGED, "steps: { a: { prompt: hi } }\n");
    run(root, "add", ".");
    run(root, "commit", "-qm", "init");
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  const textsAt = (rel: string) => new Map([[rel, fs.readFileSync(path.join(root, rel), "utf8")]]);
  const drafts = () =>
    draftsOf({
      root,
      checkout: textsAt(MERGED),
      defaultBranch: textsAt(MERGED),
      defaultRef: "main",
    });

  describe("worktreesOf", () => {
    it("lists the other worktrees on a branch, never the checkout itself or a detached one", () => {
      run(root, "worktree", "add", "-q", "-b", "chat-1", path.join(dir, "wt1"));
      run(root, "worktree", "add", "-q", "--detach", path.join(dir, "wt2"));
      expect(worktreesOf(root)).toEqual([{ path: path.join(dir, "wt1"), branch: "chat-1" }]);
      // Read from inside a worktree, the project's own checkout is one of the others.
      expect(worktreesOf(path.join(dir, "wt1")).map((w) => w.branch)).toEqual([]);
    });

    it("forgets a worktree whose folder is gone", () => {
      run(root, "worktree", "add", "-q", "-b", "chat-1", path.join(dir, "wt1"));
      fs.rmSync(path.join(dir, "wt1"), { recursive: true, force: true });
      expect(worktreesOf(root)).toEqual([]);
    });
  });

  describe("draftsOf", () => {
    it("finds a new file, uncommitted or committed on the branch, and a Me file", async () => {
      const wt = path.join(dir, "wt1");
      run(root, "worktree", "add", "-q", "-b", "chat-1", wt);
      write(wt, ".caveman/automations/fresh.yaml", "steps: { a: { prompt: new } }\n");
      write(wt, ".caveman/local/automations/mine.yaml", "steps: { a: { prompt: mine } }\n");
      expect((await drafts()).map((d) => [d.path, d.scope, d.worktree.branch])).toEqual([
        [".caveman/automations/fresh.yaml", "project", "chat-1"],
        [".caveman/local/automations/mine.yaml", "me", "chat-1"],
      ]);
      run(wt, "add", ".caveman/automations/fresh.yaml");
      run(wt, "commit", "-qm", "add");
      expect((await drafts()).map((d) => d.path)).toContain(".caveman/automations/fresh.yaml");
    });

    it("finds a branch's edit of a merged file, but never a stale copy the branch did not touch", async () => {
      const wt = path.join(dir, "wt1");
      run(root, "worktree", "add", "-q", "-b", "old", wt);
      // main moves on after the branch left: the branch's copy differs, yet it is not the branch's change.
      write(root, MERGED, "steps: { a: { prompt: newer } }\n");
      run(root, "commit", "-qam", "newer");
      expect(await drafts()).toEqual([]);
      write(wt, MERGED, "steps: { a: { prompt: edited } }\n");
      expect((await drafts()).map((d) => d.path)).toEqual([MERGED]);
    });

    it("skips a worktree file that matches the checkout", async () => {
      const wt = path.join(dir, "wt1");
      run(root, "worktree", "add", "-q", "-b", "chat-1", wt);
      expect(await drafts()).toEqual([]);
    });
  });

  describe("draftSignature", () => {
    it("moves when a worktree writes an automation file", () => {
      const wt = path.join(dir, "wt1");
      run(root, "worktree", "add", "-q", "-b", "chat-1", wt);
      const before = draftSignature(root);
      write(wt, ".caveman/automations/fresh.yaml", "x\n");
      expect(draftSignature(root)).not.toBe(before);
    });
  });

  describe("splitProjectRef", () => {
    it("reads a draft's branch after the first @, project ids keep their colons", () => {
      expect(splitProjectRef("caveman-repo:abc")).toEqual({ projectId: "caveman-repo:abc" });
      expect(splitProjectRef("caveman-repo:abc@caveman/chat-1")).toEqual({
        projectId: "caveman-repo:abc",
        branch: "caveman/chat-1",
      });
    });
  });
});
