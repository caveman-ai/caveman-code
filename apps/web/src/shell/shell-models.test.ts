import * as Schema from "effect/Schema";
import { IS_MAC } from "../lib/platform.ts";
import { chatStatuses, engineLine, foldersForSidebar, type WorkspaceView } from "../state/model.ts";
import { fitPath, projectTally } from "./SidebarPeek.tsx";
import { foldOpen, manyLine, opensForChild } from "./builder-fold.ts";
import { CHIEF_TEMPLATES, freeName, templateOf } from "./chief-templates.ts";
import { heldByConfirmation, inConfirmation } from "./confirmation-keys.ts";
import { carriesProject, droppedName, droppedProjects, importedLine } from "./drop-project.ts";
import { completion, goToActions, newChatLeads, sections, stepFilter } from "./goto-actions.ts";
import {
  blocking,
  planMeter,
  planName,
  readKept,
  resetLabel,
  rowText,
  sidebarWindows,
  turnEnded,
  type Credits,
  type UsageWindow,
  windowTone,
  workingKey,
} from "./plan-meter-model.ts";
import { arrangedSidebarRows, mergeSidebarRows } from "./sidebar-order-model.ts";
import {
  dismissTidy,
  runTidy,
  tidyBusy,
  tidyGone,
  tidyNotice,
  type TidyPort,
  undoTidy,
} from "./tidy-sweep.ts";
import { leafAreas, stepArea } from "./workspace-focus.ts";
import { ChiefAvatar, type Settings, type Workspace, usedPct } from "@caveman-app/session-protocol";
import { afterEach, describe, expect, it, test, vi } from "vitest";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("shell/builder-fold", () => {
  test("a chat's fold of agents starts shut, even with agents at work or asking", () => {
    expect(foldOpen({ choice: null, live: 0, viewingChild: false })).toBe(false);
    expect(foldOpen({ choice: null, live: 3, viewingChild: false })).toBe(false);
    expect(foldOpen({ choice: null, live: 12, viewingChild: false })).toBe(false);
  });

  test("one of its agents on screen opens it, unless many are live", () => {
    expect(foldOpen({ choice: null, live: 3, viewingChild: true })).toBe(true);
    expect(foldOpen({ choice: null, live: 12, viewingChild: true })).toBe(false);
  });

  test("the person's own open or shut holds over the default", () => {
    expect(foldOpen({ choice: true, live: 0, viewingChild: false })).toBe(true);
    expect(foldOpen({ choice: false, live: 3, viewingChild: true })).toBe(false);
    // An agent coming on screen opens it with a few live, never with many.
    expect(opensForChild(3, true)).toBe(true);
    expect(opensForChild(12, true)).toBe(false);
    expect(opensForChild(3, false)).toBe(false);
  });

  test("the shut fold's count line: how many agents, how many work, how many need the person", () => {
    expect(manyLine(12, 9, 0).join(" · ")).toBe("12 agents · 9 working");
    expect(manyLine(30, 24, 2).join(" · ")).toBe("30 agents · 24 working · 2 need you");
    expect(manyLine(8, 0, 1).join(" · ")).toBe("8 agents · 1 needs you");
  });
});

describe("shell/chief-templates", () => {
  // The ready-made Chiefs under the Chiefs section's +: four, each a character of its own, a role the runtime takes as
  // it is (one line, at most 140 characters, so the greeting knows it again), a soul in the starter's headings and three
  // missions. A second one of a kind is made under a free name, since the runtime refuses a taken one.

  /** The runtime's limit on a role (packages/runtime/src/chief/Chief.ts ROLE_MAX). */
  const ROLE_MAX = 140;

  describe("CHIEF_TEMPLATES", () => {
    test("are the Maintainer, the Reviewer, the Technical Writer and Triage, in that order", () => {
      expect(CHIEF_TEMPLATES.map((t) => t.name)).toEqual([
        "Maintainer",
        "Reviewer",
        "Technical Writer",
        "Triage",
      ]);
    });

    test("have unique ids, names and characters, each one the protocol accepts", () => {
      const unique = (values: ReadonlyArray<string>) => new Set(values).size === values.length;
      expect(unique(CHIEF_TEMPLATES.map((t) => t.id))).toBe(true);
      expect(unique(CHIEF_TEMPLATES.map((t) => t.name.toLowerCase()))).toBe(true);
      expect(unique(CHIEF_TEMPLATES.map((t) => t.avatar.character))).toBe(true);
      for (const t of CHIEF_TEMPLATES)
        expect(Schema.decodeUnknownSync(ChiefAvatar)(t.avatar)).toEqual(t.avatar);
    });

    test("each name and line read whole on one row of the + menu", () => {
      // About what fits beside the character in its 300px menu at 13px (measured in the running app).
      for (const t of CHIEF_TEMPLATES)
        expect(t.name.length + t.line.length, t.name).toBeLessThanOrEqual(36);
    });

    test("each role is one first-person line of at most 140 characters, kept by the runtime as written", () => {
      for (const t of CHIEF_TEMPLATES) {
        expect(t.role.length, t.name).toBeLessThanOrEqual(ROLE_MAX);
        expect(t.role, t.name).toMatch(/^I /);
        // The runtime keeps a role trimmed with its spaces collapsed (cleanRole): written so, it comes back equal.
        expect(t.role.replace(/\s+/g, " ").trim(), t.name).toBe(t.role);
      }
      expect(new Set(CHIEF_TEMPLATES.map((t) => t.role)).size).toBe(CHIEF_TEMPLATES.length);
    });

    test("each soul fills the starter's two headings with short lines", () => {
      for (const t of CHIEF_TEMPLATES) {
        expect(t.soul, t.name).toMatch(/^# Soul\n\n## Standing instructions\n- /);
        expect(t.soul, t.name).toMatch(/\n## Crew rules\n- /);
        const lines = t.soul.split("\n").filter((l) => l.startsWith("- "));
        expect(lines.length, t.name).toBeGreaterThanOrEqual(6);
        // Texting length: no line runs on.
        for (const line of lines) expect(line.length, line).toBeLessThanOrEqual(100);
      }
    });

    test("each offers three missions: a short title, one line under it, and the note sent", () => {
      for (const t of CHIEF_TEMPLATES) {
        expect(t.missions, t.name).toHaveLength(3);
        expect(new Set(t.missions.map((m) => m.title)).size, t.name).toBe(3);
        for (const m of t.missions) {
          expect(m.title.length, m.title).toBeLessThanOrEqual(30);
          expect(m.line.length, m.line).toBeLessThanOrEqual(50);
          expect(m.note.trim(), m.title).not.toBe("");
          expect(m.icon, m.title).toBeDefined();
        }
      }
    });
  });

  describe("templateOf", () => {
    test("knows a Chief made from a template by its role, and not once the person edits it", () => {
      for (const t of CHIEF_TEMPLATES) expect(templateOf(t.role)).toBe(t);
      const maintainer = CHIEF_TEMPLATES[0]!;
      expect(templateOf(` ${maintainer.role} `)).toBe(maintainer);
      expect(templateOf(`${maintainer.role} And the deploys.`)).toBeUndefined();
      expect(templateOf(undefined)).toBeUndefined();
      expect(templateOf("")).toBeUndefined();
    });
  });

  describe("freeName", () => {
    test("keeps the name while no Chief has it, else numbers it as the runtime numbers Chiefs", () => {
      expect(freeName("Maintainer", ["Ugg", "Thog"])).toBe("Maintainer");
      // Taken, compared trimmed and case-blind as the runtime compares names.
      expect(freeName("Maintainer", [" maintainer "])).toBe("Maintainer 2");
      expect(freeName("Maintainer", ["Maintainer", "MAINTAINER 2"])).toBe("Maintainer 3");
      expect(freeName("Triage", ["Maintainer", "Triage 2"])).toBe("Triage");
    });
  });
});

describe("shell/confirmation-keys", () => {
  // No DOM here: a target is anything with closest(), as an Element has.
  const inside = { closest: (s: string) => (s.includes("[data-confirmation]") ? {} : null) };
  const outside = { closest: () => null };
  const key = (
    target: unknown,
    k: string,
    code: string,
    mods: { mod?: boolean; shift?: boolean; alt?: boolean } = {},
  ) =>
    ({
      target,
      key: k,
      code,
      metaKey: IS_MAC && !!mods.mod,
      ctrlKey: !IS_MAC && !!mods.mod,
      shiftKey: !!mods.shift,
      altKey: !!mods.alt,
      isComposing: false,
      keyCode: 0,
      getModifierState: () => false,
    }) as unknown as KeyboardEvent;

  test("inside a confirmation the app's chords are used up: a tab's ⌘1, New tab, the sidebar (T3's #27157)", () => {
    expect(inConfirmation(inside as never)).toBe(true);
    expect(inConfirmation(outside as never)).toBe(false);
    expect(inConfirmation(null)).toBe(false);
    expect(heldByConfirmation(key(inside, "1", "Digit1", { mod: true }))).toBe(true);
    expect(heldByConfirmation(key(inside, "t", "KeyT", { mod: true }))).toBe(true);
    expect(heldByConfirmation(key(inside, "b", "KeyB", { mod: true }))).toBe(true);
    expect(heldByConfirmation(key(inside, "d", "KeyD", { mod: true, shift: true }))).toBe(true);
  });

  test("the dialog's own keys, copy and the same chords outside a confirmation pass", () => {
    for (const [k, code] of [
      ["Enter", "Enter"],
      ["Escape", "Escape"],
      ["Tab", "Tab"],
      [" ", "Space"],
    ] as const)
      expect(heldByConfirmation(key(inside, k, code))).toBe(false);
    expect(heldByConfirmation(key(inside, "c", "KeyC", { mod: true }))).toBe(false);
    expect(heldByConfirmation(key(outside, "1", "Digit1", { mod: true }))).toBe(false);
    expect(heldByConfirmation(key(outside, "t", "KeyT", { mod: true }))).toBe(false);
    // Mid-composition nothing is a chord.
    expect(
      heldByConfirmation({
        ...key(inside, "t", "KeyT", { mod: true }),
        isComposing: true,
      } as KeyboardEvent),
    ).toBe(false);
  });
});

describe("shell/drop-project", () => {
  const data =
    (by: Record<string, string>) =>
    (type: string): string =>
      by[type] ?? "";

  describe("carriesProject", () => {
    test("files and editors' file lists only where their paths reach the runtime; links anywhere", () => {
      expect(carriesProject(["Files"], true)).toBe(true);
      expect(carriesProject(["Files"], false)).toBe(false);
      expect(carriesProject(["codefiles", "resourceurls"], true)).toBe(true);
      expect(carriesProject(["application/vnd.code.uri-list"], false)).toBe(false);
      expect(carriesProject(["text/uri-list", "text/plain"], false)).toBe(true);
      expect(carriesProject(["text/plain"], true)).toBe(false);
    });
  });

  describe("droppedProjects", () => {
    test("Finder: each file or folder once, as dropped", () => {
      expect(
        droppedProjects(
          ["/Users/me/code/app", "/Users/me/code/app/", "/Users/me/notes.txt", ""],
          data({}),
          true,
        ),
      ).toEqual([{ path: "/Users/me/code/app" }, { path: "/Users/me/notes.txt" }]);
    });

    test("VS Code and its forks: file links and their own lists, decoded, once", () => {
      const drop = data({
        "text/uri-list": "file:///Users/me/My%20App/README.md",
        "application/vnd.code.uri-list":
          "file:///Users/me/My%20App/README.md\nfile:///c%3A/work/x.ts",
        codefiles: JSON.stringify(["/Users/me/My App/README.md"]),
        resourceurls: JSON.stringify(["file:///Users/me/other", "vscode-remote://ssh/x"]),
      });
      expect(droppedProjects([], drop, true)).toEqual([
        { path: "/Users/me/My App/README.md" },
        { path: "c:/work/x.ts" },
        { path: "/Users/me/other" },
      ]);
    });

    test("without paths, GitHub links name their repository; other links and comments are skipped", () => {
      const list = [
        "# a comment",
        "https://github.com/acme/widget/blob/main/src/index.ts",
        "https://github.com/Acme/Widget",
        "https://example.com/page",
        "https://github.com/acme/other.git",
      ].join("\r\n");
      expect(droppedProjects([], data({ "text/uri-list": list }), true)).toEqual([
        { url: "https://github.com/acme/widget" },
        { url: "https://github.com/acme/other" },
      ]);
    });

    test("in a browser, paths and file links add nothing", () => {
      expect(
        droppedProjects(
          ["/Users/me/app"],
          data({ "text/uri-list": "file:///Users/me/app" }),
          false,
        ),
      ).toEqual([]);
    });

    test("names what it adds", () => {
      expect(droppedName({ path: "/Users/me/code/app" })).toBe("app");
      expect(droppedName({ path: "/Users/me/code/app/README.md" })).toBe("app");
      expect(droppedName({ path: "/Users/me/code/.config" })).toBe(".config");
      expect(droppedName({ url: "https://github.com/acme/widget" })).toBe("widget");
    });
  });

  describe("importedLine", () => {
    test("says what came in; nothing when there was nothing new", () => {
      expect(importedLine("app", { imported: 1, already: 0, skipped: 0 })).toBe(
        "1 chat from Claude Code and Codex came into app.",
      );
      expect(importedLine("app", { imported: 3, already: 2, skipped: 1 })).toBe(
        "3 chats from Claude Code and Codex came into app.",
      );
      expect(importedLine("app", { imported: 0, already: 2, skipped: 0 })).toBeNull();
      expect(importedLine("app", { imported: 0, already: 0, skipped: 0 })).toBeNull();
      expect(importedLine("app", { imported: 0, already: 0, skipped: 2 })).toBe(
        "app's Claude Code and Codex chats could not be brought in.",
      );
    });
  });
});

describe("shell/goto-actions", () => {
  const settings = (over: Partial<Settings> = {}) =>
    ({
      theme: "dark",
      text_size: "default",
      color_theme: "caveman",
      ...over,
    }) as unknown as Settings;
  const labels = (query: string, s: Settings | null = settings(), hidden = false) =>
    goToActions(query, s, hidden, "⌘B").map((a) => a.label);

  test("⌘K switches light and dark, offering only the modes you are not in", () => {
    expect(labels("light")).toContain("Light mode");
    expect(labels("dark")).not.toContain("Dark mode");
    // "theme" alone lists the modes, not all twenty colour themes.
    expect(labels("theme")).toEqual(["Light mode", "Follow the system's light or dark"]);
    expect(
      goToActions("light", settings(), false, "⌘B").find((a) => a.label === "Light mode")?.act,
    ).toEqual({ settings: { theme: "light" } });
  });

  test("text size steps one size from where it is, and stops at either end", () => {
    expect(goToActions("bigger", settings({ text_size: "large" }), false, "⌘B")[0]?.act).toEqual({
      settings: { text_size: "larger" },
    });
    expect(labels("bigger", settings({ text_size: "larger" }))).toEqual([]);
    expect(labels("smaller", settings({ text_size: "small" }))).toEqual([]);
    expect(labels("font")).toEqual(["Bigger text", "Smaller text"]);
  });

  test("a colour theme is one word away; the one you wear is not offered", () => {
    expect(labels("dracula")).toEqual(["Dracula theme"]);
    expect(goToActions("dracula", settings(), false, "⌘B")[0]?.act).toEqual({
      settings: { color_theme: "dracula" },
    });
    expect(labels("dracula", settings({ color_theme: "dracula" }))).toEqual([]);
    expect(labels("nord theme")).toEqual(["Nord theme"]);
  });

  test("the sidebar row says what it will do and its key", () => {
    expect(goToActions("sidebar", settings(), false, "⌘B")).toEqual([
      {
        key: "sidebar",
        label: "Hide sidebar",
        description: "Projects and chats (⌘B)",
        act: { sidebar: "toggle" },
      },
    ]);
    expect(labels("sidebar", settings(), true)).toEqual(["Show sidebar"]);
  });

  test("nothing before something is typed or before Settings arrive", () => {
    expect(labels("")).toEqual([]);
    expect(labels("light", null)).toEqual([]);
  });

  test("the top row's name is typed ahead when it begins with what was typed", () => {
    expect(completion("plu", "Plugins")).toBe("gins");
    expect(completion("PLU", "Plugins")).toBe("gins");
    expect(completion("gins", "Plugins")).toBe("");
    expect(completion("Plugins", "Plugins")).toBe("");
    expect(completion("", "Plugins")).toBe("");
    expect(completion(" ", " Plugins")).toBe("");
  });

  test("New chat leads once the search answers and nothing matched by its words", () => {
    expect(newChatLeads("fix the login", true, [])).toBe(true);
    expect(newChatLeads("fix the login", true, [{ byMeaning: true }])).toBe(true);
    expect(newChatLeads("fix the login", true, [{ byMeaning: true }, {}])).toBe(false);
    // Before the answer, a chat about to be found must not lose Enter to New chat.
    expect(newChatLeads("fix the login", false, [])).toBe(false);
    expect(newChatLeads("  ", true, [])).toBe(false);
  });

  test("the list reads as sections, and the arrows still step through one list", () => {
    const rows = [
      { section: "Top hit" },
      { section: "Chats" },
      { section: "Chats" },
      { section: "Go to" },
    ];
    expect(sections(rows).map((s) => [s.name, s.rows.map((r) => r.index)])).toEqual([
      ["Top hit", [0]],
      ["Chats", [1, 2]],
      ["Go to", [3]],
    ]);
    expect(sections([])).toEqual([]);
  });

  test("the Actions filter lists every action before anything is typed, without the colour themes", () => {
    expect(goToActions("", settings(), false, "⌘B", true).map((a) => a.label)).toEqual([
      "Light mode",
      "Follow the system's light or dark",
      "Bigger text",
      "Smaller text",
      "Hide sidebar",
      "Report a problem",
    ]);
    expect(goToActions("", null, false, "⌘B", true)).toEqual([]);
  });

  test("the arrows step through the filters and go round", () => {
    expect(stepFilter("all", 1)).toBe("chats");
    expect(stepFilter("all", -1)).toBe("settings");
    expect(stepFilter("settings", 1)).toBe("all");
  });
});

describe("shell/plan-meter-model", () => {
  // Local times, so the labels read the same in every time zone: Thursday 22 October 2026, 10:00.
  const NOW = new Date(2026, 9, 22, 10, 0);
  const at = (day: number, hour: number, minute = 0) =>
    new Date(2026, 9, day, hour, minute).toISOString();
  const $ = (dollars: number) => Math.round(dollars * 1e6);
  /** A limit as the protocol carries it: whole percent used and a reset, never its size. */
  const win = (window: string, used_pct: number, resets_at?: string): UsageWindow => ({
    window,
    used_pct,
    ...(resets_at ? { resets_at } : {}),
  });
  // Pro: the windows are whatever Cloud sends (a week and a month; a 5-hour window too while Cloud meters one).
  const pro = (windows: ReadonlyArray<UsageWindow>, over: Partial<Credits> = {}): Credits => ({
    plan: "pro",
    seats: 1,
    windows,
    balance_micros: 0,
    grants: [],
    use_balance: true,
    ...over,
  });
  const meter = (credits: Credits | null | undefined, signed_in = true) =>
    planMeter(credits === undefined ? { signed_in } : { signed_in, credits }, NOW);

  describe("which limits the sidebar shows", () => {
    const names = (ws: ReadonlyArray<UsageWindow>) => sidebarWindows(ws).map((w) => w.window);

    it("shows the week alone, however full the month or the 5 hours are", () => {
      expect(names([win("week", 58), win("month", 45)])).toEqual(["week"]);
      expect(names([win("week", 28), win("month", 80)])).toEqual(["week"]);
      expect(names([win("5h", 88), win("week", 7), win("month", 99)])).toEqual(["week"]);
    });

    it("adds the 5 hours or the month once it is used up: then it is why turns stop", () => {
      // A 5-hour window that straddles a weekly reset: the week just started over, the 5 hours still hold what was used.
      expect(names([win("5h", 100), win("week", 7), win("month", 33)])).toEqual(["5h", "week"]);
      expect(names([win("week", 60), win("month", 100)])).toEqual(["week", "month"]);
    });

    it("shows the fullest limit of a plan with no week, and none without windows", () => {
      expect(names([win("month", 42), win("5h", 12)])).toEqual(["month"]);
      expect(sidebarWindows([])).toEqual([]);
    });

    it("reads an older runtime's cap and use in dollars as the percent, and ignores a window with no cap", () => {
      const old = [
        { window: "week", cap_micros: 0, used_micros: 0 },
        { window: "month", cap_micros: $(20), used_micros: $(5) },
      ] as unknown as ReadonlyArray<UsageWindow>;
      expect(sidebarWindows(old)).toEqual([{ window: "month", used_pct: 25 }]);
    });
  });

  describe("tone and percent", () => {
    it("turns amber at 80% used and red at the limit", () => {
      expect(windowTone(0)).toBe("normal");
      expect(windowTone(79)).toBe("normal");
      expect(windowTone(80)).toBe("amber");
      expect(windowTone(99)).toBe("amber");
      expect(windowTone(100)).toBe("cap");
    });

    it("rounds a percent down, so 99.5% reads 99 and 100 shows only once the limit is reached or passed", () => {
      expect(usedPct(0, $(7))).toBe(0);
      expect(usedPct($(2.8), $(7))).toBe(40);
      expect(usedPct($(5.6), $(7))).toBe(80);
      expect(usedPct($(6.965), $(7))).toBe(99);
      expect(usedPct($(6.999), $(7))).toBe(99);
      expect(usedPct($(7), $(7))).toBe(100);
      // Open holds can carry it past the limit.
      expect(usedPct($(9), $(7))).toBe(100);
      expect(usedPct(-5, $(7))).toBe(0);
    });
  });

  describe("reset labels, in local time", () => {
    it("says today, tomorrow, a weekday within the week, else the date", () => {
      expect(resetLabel(at(22, 15), NOW)).toBe("Resets today 3:00 PM");
      expect(resetLabel(at(23, 9, 30), NOW)).toBe("Resets tomorrow 9:30 AM");
      expect(resetLabel(at(27, 15), NOW)).toBe("Resets Tue 3:00 PM");
      expect(resetLabel(at(28, 23, 59), NOW)).toBe("Resets Wed 11:59 PM");
      // Seven days on is the same weekday as today: the date says it plainly.
      expect(resetLabel(at(29, 9), NOW)).toBe("Resets Oct 29");
      expect(resetLabel(new Date(2026, 10, 1, 0, 0).toISOString(), NOW)).toBe("Resets Nov 1");
    });

    it("says nothing without a time, and never a reset in the past", () => {
      expect(resetLabel(undefined, NOW)).toBeUndefined();
      expect(resetLabel("not a date", NOW)).toBeUndefined();
      expect(resetLabel(at(22, 9), NOW)).toBe("Resetting now");
    });
  });

  describe("the meter", () => {
    it("shows nothing without an answer, signed out, or on a Cloud that sells no plans", () => {
      expect(planMeter(null, NOW)).toBeNull();
      expect(planMeter(undefined, NOW)).toBeNull();
      expect(meter(pro([win("week", 14)]), false)).toBeNull();
      expect(meter(null)).toBeNull();
      expect(meter(undefined)).toBeNull();
    });

    it("shows the plan and its week as a share, never in dollars", () => {
      const m = meter(
        pro([win("week", 58, at(27, 15)), win("month", 47, at(31, 0))], {
          balance_micros: $(12.34),
        }),
      );
      expect(m).toMatchObject({ kind: "windows", plan: "Pro", creditsCarryOn: false });
      if (m?.kind !== "windows") throw new Error("windows");
      expect(m.bar).toEqual({
        window: "week",
        label: "This week",
        percent: 58,
        tone: "normal",
        resets: "Resets Tue 3:00 PM",
      });
      expect(m.words).toBe("Pro plan, this week: 58% used");
      // The popover: the week, its bar and when it resets; the month is in Settings > Plan.
      expect(m.rows.map((r) => [r.label, r.percent, r.resets])).toEqual([
        ["This week", 58, "Resets Tue 3:00 PM"],
      ]);
      // Each row in the popover reads its percent and its reset beside the bar.
      expect(m.rows.map(rowText)).toEqual(["58% · Resets Tue 3:00 PM"]);
      // No dollars at all: the person's credits are in Settings > Plan, not here.
      expect(JSON.stringify(m)).not.toMatch(/\$\d|12\.34|balance/);
    });

    it("reads an older runtime's answer in dollars as the same percent", () => {
      const old = [
        { window: "week", cap_micros: $(7), used_micros: $(4.1), resets_at: at(27, 15) },
      ] as unknown as ReadonlyArray<UsageWindow>;
      const m = meter(pro(old));
      expect(m?.kind === "windows" && [m.bar.percent, m.words]).toEqual([
        58,
        "Pro plan, this week: 58% used",
      ]);
    });

    it("is amber from 80% used", () => {
      const m = meter(pro([win("week", 85, at(27, 15)), win("month", 60)]));
      expect(m?.kind === "windows" && [m.bar.tone, m.bar.percent]).toEqual(["amber", 85]);
    });

    it("is red at the cap, says when it resets, and whether credits carry on meanwhile", () => {
      const capped = pro([win("week", 100, at(27, 15)), win("month", 70)], {
        balance_micros: $(12.34),
      });
      const m = meter(capped);
      expect(
        m?.kind === "windows" && [m.bar.tone, m.bar.percent, m.bar.resets, m.creditsCarryOn],
      ).toEqual(["cap", 100, "Resets Tue 3:00 PM", true]);
      expect(m?.words).toBe("Pro plan, this week: used up. Resets Tue 3:00 PM");
      expect(m?.kind === "windows" && rowText(m.bar)).toBe("Used up · Resets Tue 3:00 PM");
      expect(meter({ ...capped, use_balance: false })).toMatchObject({ creditsCarryOn: false });
      expect(meter({ ...capped, balance_micros: 0 })).toMatchObject({ creditsCarryOn: false });
    });

    it("shows the week while the 5 hours or the month have room, and the one used up once it is", () => {
      const m = meter(
        pro([win("month", 33), win("5h", 88, at(22, 13)), win("week", 40, at(29, 9))]),
      );
      expect(m).toMatchObject({ words: "Pro plan, this week: 40% used" });
      expect(m?.kind === "windows" && m.rows.map((r) => [r.label, r.percent])).toEqual([
        ["This week", 40],
      ]);
      const five = meter(
        pro([win("month", 33), win("5h", 100, at(22, 13)), win("week", 40, at(29, 9))]),
      );
      expect(five).toMatchObject({ words: "Pro plan, 5 hours: used up. Resets today 1:00 PM" });
      expect(five?.kind === "windows" && five.rows.map((r) => [r.label, r.percent])).toEqual([
        ["5 hours", 100],
        ["This week", 40],
      ]);
    });

    it("names the limit that holds turns longest when two are used up: the one that resets last", () => {
      // The 5 hours start over at 1 PM, the week on Tuesday: turns wait for the week.
      const both = meter(
        pro([win("5h", 100, at(22, 13)), win("week", 100, at(27, 15)), win("month", 60)]),
      );
      expect(both).toMatchObject({ words: "Pro plan, this week: used up. Resets Tue 3:00 PM" });
      // The month at its cap outlasts a used-up week.
      expect(
        meter(pro([win("week", 100, at(27, 15)), win("month", 100, at(31, 0))])),
      ).toMatchObject({ words: "Pro plan, this month: used up. Resets Oct 31" });
      // A limit with no reset named holds longest; nothing used up blocks nothing.
      expect(blocking([win("5h", 100), win("week", 100, at(27, 15))])?.window).toBe("5h");
      expect(blocking([win("week", 99, at(27, 15))])).toBeUndefined();
    });

    it("shows Free as its name alone: its credits are in Settings > Plan", () => {
      expect(meter(pro([], { plan: "free", balance_micros: $(12.34) }))).toEqual({
        kind: "credits",
        plan: "Free",
        words: "Free plan",
      });
      expect(meter(pro([], { plan: "free" }))).toEqual({
        kind: "credits",
        plan: "Free",
        words: "Free plan",
      });
    });

    it("names a plan without its price: what it costs is in Settings > Plan", () => {
      const offer = {
        catalog_version: 21,
        purchasable: true,
        top_up: { min_usd: 5, max_usd: 500, expires_days: 365 },
        plans: [
          ["pro", "Pro"],
          ["go", "Pro $60"],
          ["max", "Max $100"],
          ["max20", "Max $200"],
          ["team", "Team"],
        ].map(([plan, label]) => ({
          plan: plan!,
          label: label!,
          usd_month: 20,
          usd_year: 200,
          per_seat: false,
          up_to_usd: 60,
          on_sale: true,
        })),
      };
      const plans = ["pro", "go", "max", "max20", "team"].map(
        (plan) =>
          planMeter({ signed_in: true, credits: pro([win("week", 14)], { plan }), offer }, NOW)
            ?.plan,
      );
      expect(plans).toEqual(["Pro", "Pro", "Max", "Max", "Team"]);
      expect(["Pro", "Pro $60", "Max $1,000", "Team", "Max 20"].map(planName)).toEqual([
        "Pro",
        "Pro",
        "Max",
        "Team",
        "Max 20",
      ]);
    });
  });

  describe("freshness", () => {
    it("notices a turn ending, not one starting", () => {
      const rows = (pairs: ReadonlyArray<[string, string]>) =>
        pairs.map(([id, state]) => ({ id, state }));
      expect(
        workingKey(
          rows([
            ["b", "working"],
            ["a", "working"],
            ["c", "completed"],
          ]),
        ),
      ).toBe("a,b");
      expect(turnEnded("", "a")).toBe(false);
      expect(turnEnded("a", "a,b")).toBe(false);
      expect(turnEnded("a,b", "b")).toBe(true);
      expect(turnEnded("a", "")).toBe(true);
      // One ended as another started: still an end.
      expect(turnEnded("a", "b")).toBe(true);
    });

    it("keeps the last answer for the next launch, and reads anything else as none", () => {
      const kept = { signed_in: true, credits: pro([win("week", 14)]) };
      expect(readKept(JSON.stringify(kept))).toEqual({ ...kept, offer: null });
      // What a build from before 2026-11-09 kept, limits and plans in dollars: only the percent and the headline are read.
      const old = {
        signed_in: true,
        credits: {
          ...pro([]),
          windows: [{ window: "week", cap_micros: $(7), used_micros: $(4.1) }],
          models: [{ model: "z-ai/glm-5.3", rate_permille: 3000 }],
          computers: {
            kept: 1,
            kept_limit: 10,
            awake_gib: 16,
            awake_gib_limit: 160,
            max_size: "4x16",
            spent_micros: $(2.9),
          },
        },
        offer: {
          catalog_version: 21,
          purchasable: true,
          plans: [
            {
              plan: "pro",
              label: "Pro",
              usd_month: 20,
              usd_year: 192,
              included_usd: 20,
              window_week_pct: 35,
              per_seat: false,
              up_to_usd: 60,
              on_sale: true,
            },
          ],
          rates: [{ model: "z-ai/glm-5.3", rate_permille: 3000 }],
          computer_minute_micros: { default: 3333 },
          top_up: { min_usd: 5, max_usd: 500, expires_days: 365 },
        },
      };
      const read = readKept(JSON.stringify(old));
      expect(read?.credits?.windows).toEqual([win("week", 58)]);
      expect(JSON.stringify(read)).not.toMatch(
        /cap_micros|used_micros|spent_micros|included_usd|window_week_pct|rate_permille|computer_minute_micros|"rates"|"models"/,
      );
      expect(read?.offer?.plans).toEqual([
        {
          plan: "pro",
          label: "Pro",
          usd_month: 20,
          usd_year: 192,
          per_seat: false,
          up_to_usd: 60,
          on_sale: true,
        },
      ]);
      expect(readKept(null)).toBeNull();
      expect(readKept("{")).toBeNull();
      expect(readKept(JSON.stringify({ signed_in: false }))).toBeNull();
      expect(readKept(JSON.stringify({ signed_in: true, credits: null }))).toBeNull();
      expect(
        readKept(
          JSON.stringify({
            signed_in: true,
            credits: { plan: "pro", windows: [{ window: "week" }], balance_micros: 0 },
          }),
        ),
      ).toBeNull();
    });
  });
});

describe("shell/sidebar-order-model", () => {
  describe("filtered sidebar ordering", () => {
    test("first save keeps hidden projects in their original slots after clearing the filter", () => {
      const ids = ["app", "hidden", "studio", "other"];
      const full = arrangedSidebarRows(ids, []);
      const saved = mergeSidebarRows(full, ["app", "studio"], ["studio", "app"]);
      expect(saved).toEqual(["studio", "hidden", "app", "other"]);
      expect(arrangedSidebarRows(ids, saved)).toEqual(saved);
    });

    test("later filtered moves preserve the saved hidden slots and append new projects", () => {
      const full = arrangedSidebarRows(
        ["app", "hidden", "studio", "new"],
        ["studio", "hidden", "app", "removed"],
      );
      expect(mergeSidebarRows(full, ["studio", "app"], ["app", "studio"])).toEqual([
        "app",
        "hidden",
        "studio",
        "new",
      ]);
    });

    test("unfiltered moves and a filter with one project retain every current row", () => {
      const full = ["app", "studio", "other"];
      expect(mergeSidebarRows(full, full, ["other", "app", "studio"])).toEqual([
        "other",
        "app",
        "studio",
      ]);
      expect(mergeSidebarRows(full, ["studio"], ["studio"])).toEqual(full);
    });
  });
});

describe("shell/sidebar-peek", () => {
  // The sidebar's hover card: a project's counts share one base, and a long path keeps the project's own folder.

  const chat = (id: string, over: Partial<WorkspaceView> = {}): WorkspaceView =>
    ({
      id,
      title: id,
      repo: "/r",
      state: "idle",
      asleep: false,
      parentId: null,
      projectId: "p",
      unread: false,
      updatedAt: "2026-10-23T10:00:00Z",
      createdAt: "2026-10-23T09:00:00Z",
      computer: { kind: "this_mac", label: "This Mac" },
      engine: { id: "codex", label: "Codex" },
      ...over,
    }) as WorkspaceView;

  const tally = (workspaces: WorkspaceView[]) => {
    const [folder] = foldersForSidebar([{ id: "p", name: "p", path: "/r" }], workspaces);
    return projectTally(folder!, chatStatuses(workspaces));
  };

  test("a project counts chats, not their agents: a lead whose agents work is one chat at work", () => {
    const lead = chat("lead");
    const agents = [
      chat("a1", { parentId: "lead", state: "working" }),
      chat("a2", { parentId: "lead", state: "working" }),
    ];
    expect(tally([lead, ...agents, chat("other")])).toMatchObject({ needs: 0, atWork: 1 });
  });

  test("a chat whose agent asks something needs you, and is not also counted at work", () => {
    const lead = chat("lead", { state: "working" });
    const asking = chat("a1", {
      parentId: "lead",
      state: "needs_input",
      activity: {
        ask: { kind: "approval", prompt: "Run it?" },
        turnStartedAt: null,
        lastOutcome: null,
        turnEndedAt: null,
        todos: null,
        readyToBuild: false,
      },
    });
    expect(tally([lead, asking])).toMatchObject({ needs: 1, atWork: 0 });
  });

  test("a project's last activity is its newest chat or agent", () => {
    expect(
      tally([chat("a"), chat("b", { parentId: "a", updatedAt: "2026-10-23T11:00:00Z" })]).newest,
    ).toBe("2026-10-23T11:00:00Z");
    expect(
      projectTally({ project: { id: "p", name: "p", path: null }, rows: [], count: 0 }, new Map()),
    ).toEqual({ needs: 0, atWork: 0, newest: null });
  });

  test("a long path folds its middle folders and keeps its own", () => {
    expect(fitPath("~/Desktop/GitHub/example-app")).toBe("~/Desktop/GitHub/example-app");
    expect(fitPath("~/Documents/work/clients/acme-industries/platform/sdk-python")).toBe(
      "~/…/platform/sdk-python",
    );
    expect(fitPath("C:\\Users\\me\\Documents\\work\\clients\\acme-industries\\platform\\sdk")).toBe(
      "C:\\…\\acme-industries\\platform\\sdk",
    );
    // A folder name longer than the card still shows whole; the line's own truncation takes over.
    expect(fitPath("~/a/a-very-long-folder-name-that-alone-is-wider-than-the-card")).toBe(
      "~/…/a-very-long-folder-name-that-alone-is-wider-than-the-card",
    );
  });

  test("a chat an outside agent started names it beside the engine, never in its place", () => {
    expect(engineLine(chat("a", { startedBy: "Claude Code" }), "Claude Agent")).toBe(
      "Claude Agent · Claude Code",
    );
    expect(engineLine(chat("b"), "Codex")).toBe("Codex");
  });
});

describe("shell/tidy-sweep", () => {
  const DONE_AT = "2026-11-05T10:00:00.000Z";

  /** A runtime that archives and restores; `keeps` whether its restore honours keep_done, as one from after it does. */
  function runtime(
    over: { keeps?: boolean; restoreFails?: ReadonlySet<string>; doneFails?: boolean } = {},
  ) {
    const calls: string[] = [];
    const said: string[] = [];
    const port: TidyPort = {
      archive: async (id) => void calls.push(`archive ${id}`),
      restore: async (id, keepDone) => {
        calls.push(`restore ${id}${keepDone ? " keep_done" : ""}`);
        if (over.restoreFails?.has(id)) throw new Error(`${id} has no branch`);
        return {
          id,
          ...(keepDone && over.keeps !== false ? { inbox: { done_at: DONE_AT } } : {}),
        } as unknown as Workspace;
      },
      markDone: async (id) => {
        calls.push(`done ${id}`);
        if (over.doneFails) throw new Error("the runtime is busy");
      },
      refresh: async () => undefined,
      announce: (text) => void said.push(text),
    };
    return { port, calls, said };
  }

  const chat = (id: string, doneAt: string | null = null) => ({
    id,
    inbox: { doneAt, snoozedUntil: null, snoozedAt: null, pinnedAt: null },
  });
  const settled = () => new Promise<void>((done) => setTimeout(done, 10));
  const until = async (ok: () => boolean) => {
    for (let i = 0; i < 200 && !ok(); i++) await settled();
    expect(ok()).toBe(true);
  };

  afterEach(async () => {
    await until(() => !tidyBusy());
    dismissTidy();
  });

  test("the sweep and its Undo bar are the module's, not a sidebar's: nothing mounted, the bar is there and Undo works", async () => {
    const { port, calls, said } = runtime();
    const sweep = runTidy(port, [chat("lead"), chat("agent", DONE_AT)]);
    // At once, before anything is archived: the bar, and both rows gone from the lists.
    expect(tidyNotice()).toMatchObject({ text: "Archived 2 chats", undo: "offered" });
    await sweep;
    expect(tidyGone().size).toBe(0);
    expect(tidyNotice()).toMatchObject({ text: "Archived 2 chats", undo: "offered" });
    expect(said).toEqual(["Archived 2 chats."]);

    undoTidy();
    expect(tidyNotice()).toMatchObject({ text: "Restoring…", undo: "running" });
    await until(() => tidyNotice() === null);
    // The lead first, then its agent; the done one back done from when it was, never marked done again from now.
    expect(calls).toEqual([
      "archive lead",
      "archive agent",
      "restore lead",
      "restore agent keep_done",
    ]);
    expect(said.at(-1)).toBe("Restored 2 chats.");
  });

  test("Undo on a runtime from before keep_done marks the done chats done again; a mark that fails leaves them restored, never 'stayed archived'", async () => {
    const { port, calls, said } = runtime({ keeps: false, doneFails: true });
    await runTidy(port, [chat("a", DONE_AT), chat("b")]);
    undoTidy();
    await until(() => !tidyBusy());
    expect(calls).toEqual(["archive a", "archive b", "restore a keep_done", "done a", "restore b"]);
    // Both are back: the bar goes, and what was said names the Done shelf.
    expect(tidyNotice()).toBeNull();
    expect(said.at(-1)).toBe("Restored 2 chats; 1 left the Done shelf: the runtime is busy");
  });

  test("a chat that could not be restored is the one the bar says stayed archived", async () => {
    const { port, said } = runtime({ restoreFails: new Set(["b"]) });
    await runTidy(port, [chat("a"), chat("b")]);
    undoTidy();
    await until(() => !tidyBusy());
    expect(tidyNotice()).toMatchObject({
      text: "1 chat stayed archived",
      why: "b has no branch",
      undo: "over",
    });
    expect(said.at(-1)).toBe("1 chat could not be restored: b has no branch");
  });

  test("Undo while it still archives stops at the next chat and restores only what it took", async () => {
    const { port, calls } = runtime();
    const sweep = runTidy(port, [chat("a"), chat("b"), chat("c")]);
    undoTidy();
    await sweep;
    await until(() => tidyNotice() === null);
    expect(calls).toEqual([]);
    // A second press while one runs is ignored: its Undo is never replaced under it.
    const again = runtime();
    const first = runTidy(again.port, [chat("x")]);
    await runTidy(again.port, [chat("y")]);
    await first;
    expect(again.calls).toEqual(["archive x"]);
  });
});

describe("shell/workspace-focus", () => {
  test("F6 steps through the areas and wraps both ways; from outside any, it starts at an end", () => {
    expect(stepArea(4, 0, 1)).toBe(1);
    expect(stepArea(4, 3, 1)).toBe(0);
    expect(stepArea(4, 0, -1)).toBe(3);
    expect(stepArea(4, -1, 1)).toBe(0);
    expect(stepArea(4, -1, -1)).toBe(3);
    expect(stepArea(0, -1, 1)).toBe(-1);
  });

  test("an area holding others counts only when none of them shows (a page with panes is its panes)", () => {
    const page = { id: "page", kids: ["conversation", "composer", "panel"] };
    const parts = page.kids.map((id) => ({ id, kids: [] as string[] }));
    const sidebar = { id: "sidebar", kids: [] as string[] };
    const contains = (outer: { kids: string[] }, inner: { id: string }) =>
      outer.kids.includes(inner.id);
    expect(leafAreas([sidebar, page, ...parts], contains).map((a) => a.id)).toEqual([
      "sidebar",
      "conversation",
      "composer",
      "panel",
    ]);
    // Review or the Chief: no pane inside, so the page is the area.
    expect(leafAreas([sidebar, { id: "page", kids: [] }], contains).map((a) => a.id)).toEqual([
      "sidebar",
      "page",
    ]);
  });
});
