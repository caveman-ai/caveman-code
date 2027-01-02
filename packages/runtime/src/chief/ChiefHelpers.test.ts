// Consolidated test suite: retiredLimits.test, choice.test, about.test
import { describe, expect, test } from "vitest";
import { type ChiefLogin, chiefModelChoice, retireLimitDefaults } from "./Chief.ts";
import { keyTerms, ownWords, queryTerms, score } from "./about.ts";
import { crewContract } from "./prompt.ts";

describe("retiredLimits", () => {
  test("limits saved at their retired defaults go (an install never changed reads as no limit); other values stay", () => {
    const old = retireLimitDefaults({
      theme: "dark",
      chief_max_concurrent: 4,
      chief_daily_cap_usd: 20,
      chief_daily_turns: 200,
      chief_ask_above_chats: 3,
    });
    expect(old).toEqual({ kept: { theme: "dark", chief_ask_above_chats: 3 }, changed: true });

    const chosen = { chief_max_concurrent: 6, chief_daily_cap_usd: 5, chief_daily_turns: 0 };
    expect(retireLimitDefaults(chosen)).toEqual({ kept: chosen, changed: false });
    expect(retireLimitDefaults({})).toEqual({ kept: {}, changed: false });
  });
});

describe("choice", () => {
  const plan = ["chatgpt/openai/gpt-6-luna"];
  const deepseek = ["deepseek/deepseek-v4"];
  const own: ChiefLogin = { engine: "claude-agent", account_id: "claudeAgent:default", plan: true };
  const work: ChiefLogin = {
    engine: "claude-agent",
    account_id: "claudeAgent-account-1a2b3c4d",
    plan: true,
  };
  const claudeKey: ChiefLogin = {
    engine: "claude-agent",
    account_id: "claudeAgent-account-5e6f7a8b",
    plan: false,
  };
  const chatgpt: ChiefLogin = { engine: "codex", account_id: "codex", plan: true };
  const openaiKey: ChiefLogin = { engine: "codex", account_id: "codex-account-9c0d", plan: false };
  const opus = { engine: "claude-agent", model: "claude-opus-5-5" };
  const astra = { engine: "codex", model: "gpt-6-astra" };

  test("with nothing picked: Auto from the connected set, else a Claude plan, else nothing; never a paid key or Codex", () => {
    expect(chiefModelChoice({ pick: undefined, connected: plan, logins: [] })).toEqual({
      choice: "auto",
      dropped: false,
    });
    expect(chiefModelChoice({ pick: null, connected: deepseek, logins: [] })).toEqual({
      choice: "auto",
      dropped: false,
    });
    // The engine's fast floor first; a Claude plan when it is all there is.
    expect(chiefModelChoice({ pick: undefined, connected: deepseek, logins: [own] })).toEqual({
      choice: "auto",
      dropped: false,
    });
    expect(chiefModelChoice({ pick: undefined, connected: [], logins: [own] })).toEqual({
      choice: "login",
      dropped: false,
      login: own,
    });
    expect(chiefModelChoice({ pick: undefined, connected: [], logins: [claudeKey, own] })).toEqual({
      choice: "login",
      dropped: false,
      login: own,
    });
    // A paid key or a Codex login alone: nothing runs a Chief that picked nothing (it captures, and offers the pick).
    expect(chiefModelChoice({ pick: undefined, connected: [], logins: [claudeKey] })).toEqual({
      choice: "none",
      dropped: false,
    });
    expect(
      chiefModelChoice({ pick: undefined, connected: [], logins: [openaiKey, chatgpt] }),
    ).toEqual({ choice: "none", dropped: false });
    expect(chiefModelChoice({ pick: undefined, connected: [], logins: [] })).toEqual({
      choice: "none",
      dropped: false,
    });
  });

  test("a pick holds while its account is connected, and gives way once it is gone", () => {
    expect(
      chiefModelChoice({
        pick: { engine: "caveman", model: deepseek[0]! },
        connected: deepseek,
        logins: [],
      }).choice,
    ).toBe("pick");
    expect(chiefModelChoice({ pick: opus, connected: [], logins: [own] }).choice).toBe("pick");
    // The key was removed: Auto on what is left, and the Chief says so.
    expect(
      chiefModelChoice({
        pick: { engine: "caveman", model: deepseek[0]! },
        connected: plan,
        logins: [],
      }),
    ).toEqual({ choice: "auto", dropped: true });
    // The Claude login is gone: Auto on the engine, or nothing.
    expect(chiefModelChoice({ pick: opus, connected: plan, logins: [] })).toEqual({
      choice: "auto",
      dropped: true,
    });
    expect(chiefModelChoice({ pick: opus, connected: [], logins: [] })).toEqual({
      choice: "none",
      dropped: true,
    });
    // A harness outside Claude Agent and Codex never runs the Chief: its pick is never kept.
    expect(
      chiefModelChoice({
        pick: { engine: "cursor", model: "composer-2" },
        connected: plan,
        logins: [own],
      }),
    ).toEqual({ choice: "auto", dropped: true });
  });

  test("a Codex pick runs on its login, a ChatGPT plan or an API key", () => {
    expect(
      chiefModelChoice({
        pick: { ...astra, account_id: openaiKey.account_id },
        connected: plan,
        logins: [chatgpt, openaiKey],
      }),
    ).toEqual({ choice: "pick", dropped: false, login: openaiKey });
    // One that names no login runs on Codex's active login, listed first.
    expect(chiefModelChoice({ pick: astra, connected: [], logins: [own, openaiKey] })).toEqual({
      choice: "pick",
      dropped: false,
      login: openaiKey,
    });
    // Its login gone: what nothing picked runs on, never another Codex login it did not pick.
    expect(
      chiefModelChoice({
        pick: { ...astra, account_id: openaiKey.account_id },
        connected: [],
        logins: [chatgpt],
      }),
    ).toEqual({ choice: "none", dropped: true });
    expect(
      chiefModelChoice({
        pick: { ...astra, account_id: openaiKey.account_id },
        connected: [],
        logins: [chatgpt, own],
      }),
    ).toEqual({ choice: "login", dropped: true, login: own });
  });

  test("a pick on one of several Claude logins runs on that login, a plan or a key, and gives way once that login is gone", () => {
    expect(
      chiefModelChoice({
        pick: { ...opus, account_id: work.account_id },
        connected: [],
        logins: [own, work],
      }).login,
    ).toBe(work);
    expect(
      chiefModelChoice({
        pick: { ...opus, account_id: claudeKey.account_id },
        connected: [],
        logins: [own, claudeKey],
      }).login,
    ).toBe(claudeKey);
    // The other login is still there, but the pick named this one.
    expect(
      chiefModelChoice({
        pick: { ...opus, account_id: work.account_id },
        connected: [],
        logins: [own],
      }),
    ).toEqual({ choice: "login", dropped: true, login: own });
    // A picked key that is gone never moves the Chief onto another key.
    expect(
      chiefModelChoice({
        pick: { ...opus, account_id: claudeKey.account_id },
        connected: [],
        logins: [{ ...claudeKey, account_id: "claudeAgent-account-other" }],
      }),
    ).toEqual({ choice: "none", dropped: true });
    // A pick that names no login runs on a plan, never on the active Claude login when that one is on an API key.
    expect(chiefModelChoice({ pick: opus, connected: [], logins: [claudeKey, work] })).toEqual({
      choice: "pick",
      dropped: false,
      login: work,
    });
    // Its engine's one login, a key: the picker names no login then.
    expect(chiefModelChoice({ pick: opus, connected: [], logins: [claudeKey] })).toEqual({
      choice: "pick",
      dropped: false,
      login: claudeKey,
    });
  });
});

describe("about", () => {
  const WINDOWS_GOAL =
    "i need you to realyl dig deep into all of the things that could potentially break when installing caveman code from scratch on windows and macos. " +
    "my friend's windows laptop took forever to onboard, the setup was really slow.";
  const RAW_TITLE = WINDOWS_GOAL.slice(0, 80);

  describe("key terms", () => {
    test("a chat titled with its note's filler is about what the note goes on to say: the platforms lead, the filler and the project's name do not", () => {
      const terms = keyTerms({ title: RAW_TITLE, goal: WINDOWS_GOAL, project: "caveman-code" });
      expect(terms.slice(0, 2)).toEqual(["windows", "macos"]);
      expect(terms).toContain("installing");
      for (const filler of [
        "need",
        "dig",
        "deep",
        "things",
        "potentially",
        "brea",
        "caveman",
        "code",
      ])
        expect(terms).not.toContain(filler);
      expect(terms.length).toBeLessThanOrEqual(6);
    });

    test("a title the Chief wrote counts most; where the person's latest ask turned counts too", () => {
      const terms = keyTerms({
        title: "Stripe webhooks",
        goal: "Wire the stripe webhooks into billing.",
        ask: "now also the refund flow on the dashboard",
      });
      expect(terms.slice(0, 2)).toEqual(["stripe", "webhooks"]);
      expect(terms).toContain("refund");
    });

    test("a task the Chief started reads as its brief: not its crew rules, change set footer or report contract", () => {
      const task = `Goal: fix the gemini wrap bug.\n\n<crew_rules>\nUse pnpm\n</crew_rules>\n\n${crewContract("Chief")}`;
      expect(ownWords(task)).toBe("Goal: fix the gemini wrap bug.");
      expect(keyTerms({ goal: ownWords(task) })).toEqual(["fix", "gemini", "wrap", "bug"]);
      expect(
        ownWords("see https://github.com/o/r/pull/42 and [that chat](t3-context://thread/abc)"),
      ).toBe("see #42 and that chat");
    });
  });

  describe("search score", () => {
    test('"the windows session" finds the chat by its goal, not by the words that only point at a chat', () => {
      const terms = queryTerms("help the windows session out w that");
      expect(terms).toEqual(["window"]);
      const windows = score(terms, { title: RAW_TITLE, goal: WINDOWS_GOAL });
      const other = score(terms, {
        title: "Fix the gemini wrap",
        goal: "Fix the gemini wrap bug in the session list.",
      });
      expect(windows.score).toBeGreaterThan(0);
      expect(windows.matched).toEqual(["window (goal)"]);
      expect(other.score).toBe(0);
    });

    test("aliases, stems and word starts match; a title or key term outweighs a latest answer", () => {
      expect(
        score(queryTerms("the mac onboarding one"), { title: "x", goal: "slow onboard on macOS" })
          .matched,
      ).toEqual(["macos (goal)", "onboard (goal)"]);
      expect(
        score(queryTerms("installs"), { title: "x", goal: "installing from scratch" }).score,
      ).toBe(2);
      expect(
        score(queryTerms("#42"), {
          title: "x",
          answer: ownWords("PR: https://github.com/o/r/pull/42"),
        }).score,
      ).toBe(1);
      expect(score(queryTerms("billing"), { title: "Billing page" }).score).toBeGreaterThan(
        score(queryTerms("billing"), { title: "x", answer: "billing" }).score,
      );
      expect(
        score(queryTerms("auth"), { title: "x", branch: "caveman/fix-auth-redirect-1a2b3c" })
          .matched,
      ).toEqual(["auth (branch)"]);
      // The repository a chat works in finds it when nothing it says names that repository.
      expect(
        score(queryTerms("cloud"), { title: "Fix the relay reconnect", repos: ["cloud"] }).matched,
      ).toEqual(["cloud (repos)"]);
    });
  });
});
