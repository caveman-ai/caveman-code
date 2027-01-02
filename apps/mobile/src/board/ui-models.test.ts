import { cssMask, samples, smooth, windowed } from "../components/edgeRamp";
import { bubbleFolds } from "../components/transcript/lines";
import { holdBack } from "../components/transcript/markdown-parse";
import { chatMove, chiefMove, type Stack } from "../nav/moves";
import {
  activityOf,
  cloudOf,
  openRunOf,
  published,
  runHeadline,
  startingAgents,
  startingAutomations,
  statusOf,
  statusRest,
  triggerKind,
  type Run,
} from "../screens/pages/automations-model";
import { modelName } from "./catalog";
import { DEVICES, THIS_MAC, deviceById } from "./model";
import {
  addProject,
  blocked,
  candidates,
  isProject,
  macReachable,
  pairedMac,
  placeOf,
  projects,
  readTyped,
  searchNote,
  settle,
} from "./places";
import { world } from "./world";
import { describe, expect, it } from "vitest";

describe("board/catalog", () => {
  // A model is shown by its name, never by its engine's raw id (catalog.ts modelName): the catalog's name where it knows
  // the model, however the engine writes the id, else a name made from the id itself.

  describe("a model's name from its engine's id", () => {
    it("is the catalog's name for an id the catalog lists", () => {
      expect(modelName("claude-sonnet-5-5", "claude-agent")).toBe("Sonnet 5.5");
      expect(modelName("anthropic/claude-opus-5-5", "caveman")).toBe("Claude Opus 5.5");
      expect(modelName("gpt-5-5", "codex")).toBe("GPT-5.5");
      expect(modelName("auto", "caveman")).toBe("Auto");
    });
    it("knows the board's short name for Claude Agent", () => {
      expect(modelName("claude-sonnet-5-5", "claude")).toBe("Sonnet 5.5");
    });
    it("finds a listed model through a vendor before the id, dots for hyphens, a date or a context after it", () => {
      expect(modelName("openai/gpt-5.5")).toBe("GPT-5.5");
      expect(modelName("openai/gpt-5.5", "codex")).toBe("GPT-5.5");
      expect(modelName("claude-sonnet-5-5-20260101", "claude-agent")).toBe("Sonnet 5.5");
      expect(modelName("claude-opus-5-5[1m]", "claude-agent")).toBe("Opus 5.5");
      expect(modelName("us.anthropic.claude-sonnet-5-5-20260101-v1:0", "claude-agent")).toBe(
        "Sonnet 5.5",
      );
    });
    it("looks in the chat's own engine first, then in every engine", () => {
      // Claude Agent names it without the vendor; the Caveman engine, which runs many vendors, with it.
      expect(modelName("claude-sonnet-5-5", "claude-agent")).toBe("Sonnet 5.5");
      expect(modelName("claude-sonnet-5-5")).toBe("Claude Sonnet 5.5");
      expect(modelName("gpt-5-4-mini", "caveman")).toBe("GPT-5.4 mini");
    });
    it("keeps a name that is already a name", () => {
      expect(modelName("Opus 5.5", "claude")).toBe("Opus 5.5");
      expect(modelName("Auto", "caveman")).toBe("Auto");
      expect(modelName("GPT-6.1 Sol", "codex")).toBe("GPT-6.1 Sol");
    });
  });

  describe("a model the catalog does not know", () => {
    it("reads as its id without the vendor and the date, in title case", () => {
      expect(modelName("claude-haiku-4-5-20251001")).toBe("Claude Haiku 4.5");
      expect(modelName("anthropic/claude-haiku-4-5", "caveman")).toBe("Claude Haiku 4.5");
      expect(modelName("claude-haiku-4-5-20251001", "claude")).toBe("Claude Haiku 4.5");
      expect(modelName("claude-3.5-sonnet@20241022")).toBe("Claude 3.5 Sonnet");
      expect(modelName("xai/grok-5-1-latest")).toBe("Grok 5.1");
    });
    it("writes GPT the way OpenAI does, and keeps what follows the version", () => {
      expect(modelName("gpt-5.5-codex", "codex")).toBe("GPT-5.5 Codex");
      expect(modelName("gpt-4o-2024-08-06")).toBe("GPT-4o");
      expect(modelName("o4-mini")).toBe("o4-mini");
    });
    it("puts a family's letters in capitals", () => {
      expect(modelName("zai/glm-6")).toBe("GLM 6");
      expect(modelName("moonshotai/kimi-k4")).toBe("Kimi K4");
    });
    it("never hands back a raw id, and says nothing for no model", () => {
      for (const id of [
        "anthropic/claude-haiku-4-5",
        "claude-haiku-4-5-20251001",
        "gpt-5.5-codex",
        "openai/gpt-5.5",
        "chatgpt/openai/gpt-7",
      ]) {
        expect(modelName(id)).not.toMatch(/[/_]|-\d{8}$|^[a-z]/);
      }
      expect(modelName("")).toBe("");
      expect(modelName("  ")).toBe("");
    });
  });
});

describe("board/places", () => {
  // Where the phone's work lives, off the screen: what a field holds, which computer can take a project, where a chat in
  // it settles, and that a project added once is one project everywhere.

  const cloud = DEVICES.find((d) => d.kind === "cloud")!;
  const studio = DEVICES.find((d) => d.kind === "mac" && !d.self)!;

  describe("readTyped", () => {
    it("reads a folder's path, a GitHub link or owner/name, and words to search by", () => {
      expect(readTyped("~/code/notes/")).toEqual({
        kind: "path",
        place: { name: "notes", path: "~/code/notes" },
        needle: "~/code/notes",
      });
      expect(readTyped("https://github.com/caveman-ai/caveman-v4.git")).toMatchObject({
        kind: "repo",
        place: { name: "caveman-v4", github: "caveman-ai/caveman-v4" },
      });
      expect(readTyped("acme/docs-site")).toMatchObject({
        kind: "repo",
        place: { github: "acme/docs-site" },
      });
      expect(readTyped("  relay ")).toEqual({ kind: "search", needle: "relay" });
    });
  });

  describe("the scripted world", () => {
    it("runs every chat where its project can: nothing runs in Cloud or on another Mac from a folder on no GitHub", () => {
      const chats = world(Date.parse("2026-11-10T09:00:00.000Z")).chats;
      expect(chats.length).toBeGreaterThan(10);
      const wrong = chats
        .filter((c) => blocked(placeOf(c.repo), deviceById(c.device)) !== null)
        .map((c) => `${c.id}: ${c.repo} on ${c.device}`);
      expect(wrong).toEqual([]);
      // So the box's default place, the last chat's, is one a new chat can start on.
      const last = chats
        .filter((c) => !c.parent)
        .reduce((a, b) => (b.startedAt > a.startedAt ? b : a));
      expect(blocked(placeOf(last.repo), deviceById(last.device))).toBeNull();
    });
  });

  describe("which computer can take a project", () => {
    it("is the paired Mac, by its name, never This Mac", () => {
      expect(pairedMac()?.id).toBe(THIS_MAC);
      expect(pairedMac()?.name).not.toMatch(/this mac/i);
    });

    it("keeps a folder on no GitHub on the paired Mac, and lets a GitHub repository run anywhere", () => {
      const folder = addProject({ name: "notes", path: "~/Documents/notes" });
      const repo = placeOf("caveman-code");
      expect(folder?.github).toBeUndefined();
      expect(blocked(folder, cloud)).toBe("Cloud needs this project on GitHub.");
      expect(blocked(folder, studio)).toMatch(/folder on/);
      expect(blocked(folder, deviceById(THIS_MAC))).toBeNull();
      for (const device of DEVICES) expect(blocked(repo, device)).toBeNull();
    });

    it("moves a chat in a folder off a computer that can't take it, and keeps one that can", () => {
      expect(settle(placeOf("notes"), cloud).id).toBe(THIS_MAC);
      expect(settle(placeOf("caveman-code"), cloud).id).toBe(cloud.id);
    });
  });

  describe("adding a project", () => {
    it("adds a repository once, wherever it is added, and finds it again by link or name", () => {
      const before = projects.get().length;
      const site = addProject({ name: "docs-site", github: "acme/docs-site" });
      expect(projects.get()).toHaveLength(before + 1);
      const typed = readTyped("github.com/acme/docs-site");
      expect(typed.kind === "repo" && addProject(typed.place)).toBe(site);
      expect(isProject({ name: "docs-site" }, projects.get())).toBe(true);
      expect(projects.get()).toHaveLength(before + 1);
      // Only on GitHub and the Mac answers: it is cloned onto the Mac.
      expect(site.path).toBe(macReachable() ? "~/code/docs-site" : undefined);
    });

    it("searches the Mac's checkouts while it answers, and says nothing over the list", () => {
      expect(macReachable()).toBe(true);
      expect(searchNote()).toBeNull();
      expect(candidates().some((p) => !p.github)).toBe(true);
    });
  });
});

describe("components/edgeRamp", () => {
  // The edges' ramps (edgeRamp.ts): flat at both ends, so neither end of a band draws a line across the page, and
  // sampled densely enough that no line of text straddles a big step in the dim or the blur.

  describe("smooth", () => {
    it("runs 0 to 1 and holds outside", () => {
      expect(smooth(-1)).toBe(0);
      expect(smooth(0)).toBe(0);
      expect(smooth(0.5)).toBeCloseTo(0.5);
      expect(smooth(1)).toBe(1);
      expect(smooth(2)).toBe(1);
    });

    it("is flat where it starts and where it ends", () => {
      const step = 0.01;
      expect(smooth(step) - smooth(0)).toBeLessThan(0.001);
      expect(smooth(1) - smooth(1 - step)).toBeLessThan(0.001);
    });
  });

  describe("windowed", () => {
    it("hands a layer in between its two strengths", () => {
      expect(windowed(0.1, 0.25, 0.55)).toBe(0);
      expect(windowed(0.4, 0.25, 0.55)).toBeCloseTo(0.5);
      expect(windowed(0.9, 0.25, 0.55)).toBe(1);
    });
  });

  describe("samples", () => {
    it("covers the box from its top to its foot, a few points apart", () => {
      const ys = samples(78, 4);
      expect(ys[0]).toBe(0);
      expect(ys[ys.length - 1]).toBe(78);
      for (let i = 1; i < ys.length; i++) expect(ys[i]! - ys[i - 1]!).toBeLessThanOrEqual(4);
    });
  });

  describe("a bottom band's dim", () => {
    it("never steps more than 7% between neighbouring stops, on the thread's 78 pt ramp", () => {
      const ramp = 78;
      const dim = (y: number) => 0.92 * smooth(y / ramp);
      const ys = samples(ramp, 4);
      for (let i = 1; i < ys.length; i++)
        expect(Math.abs(dim(ys[i]!) - dim(ys[i - 1]!))).toBeLessThan(0.07);
    });
  });

  describe("cssMask", () => {
    it("writes px stops from clear to whole", () => {
      const mask = cssMask(40, (y) => y / 40, 20);
      expect(mask).toBe(
        "linear-gradient(to bottom, rgba(0,0,0,0.000) 0.0px, rgba(0,0,0,0.500) 20.0px, rgba(0,0,0,1.000) 40.0px)",
      );
    });
  });
});

describe("components/transcript/lines", () => {
  // Pure reading of the transcript (lines.ts, markdown-parse.ts): a bubble never folds from a measurement taken at a
  // passing narrow width, and a streaming table never shows a raw "|" row or a header with nothing under it.

  const FOLD = 8 * 22;

  describe("your bubble", () => {
    it("doesn't fold a 40-character message measured at width 8", () => {
      expect(
        bubbleFolds(
          "Then run the whole transcript suite again",
          { height: 900, width: 8 },
          290,
          FOLD,
        ),
      ).toBe(false);
    });
    it("folds a long message by its words alone", () => {
      expect(bubbleFolds("x".repeat(700), null, 290, FOLD)).toBe(true);
      expect(
        bubbleFolds(Array.from({ length: 10 }, () => "line").join("\n"), null, 290, FOLD),
      ).toBe(true);
    });
    it("folds a shorter one by its height only when measured at a real width", () => {
      const text = "word ".repeat(100);
      expect(bubbleFolds(text, { height: 300, width: 280 }, 290, FOLD)).toBe(true);
      expect(bubbleFolds(text, { height: 300, width: 120 }, 290, FOLD)).toBe(false);
    });
  });

  describe("a streaming table", () => {
    const table = "Files:\n\n| File | Lines |\n|---|---|\n| Transcript.tsx | +30 |\n";
    it("sets a row as its words arrive once the delimiter is in, closed so it never reads as a raw '|' line", () => {
      expect(holdBack(`${table}| lines.ts | +1`)).toBe(`${table}| lines.ts | +1 |`);
      expect(holdBack(`${table}| lines.ts |`)).toBe(`${table}| lines.ts |`);
      expect(holdBack(`${table}| `)).toBe(table.slice(0, -1));
    });
    it("holds the whole table until its delimiter row is in", () => {
      expect(holdBack("Files:\n\n| File | Lines |\n")).toBe("Files:\n");
      expect(holdBack("Files:\n\n| File | Lines |\n|---|--")).toBe("Files:\n");
    });
    it("leaves a table whose delimiter is in, and text with no table, as they are", () => {
      expect(holdBack(table)).toBe(table);
      expect(holdBack("Plain words still arriving")).toBe("Plain words still arriving");
    });
  });
});

describe("screens/pages/automations-model", () => {
  // What the opened automation and agent pages say, off the screen: a run's one line (its title, its live words, the one
  // thing wrong, else its first sentence), which run shows open, the status line's rest, what starts it, the version
  // Cloud runs and what Publish would make, and an agent's activity, gathered from the automations that run it and the
  // chats that used it, newest first.

  const NOW = new Date(2026, 10, 7, 12, 0).getTime();
  const run = (over: Partial<Run>): Run => ({
    id: "r",
    status: "succeeded",
    who: "On schedule",
    startedAt: NOW,
    model: "Opus 5.5",
    steps: [],
    ...over,
  });

  describe("runHeadline", () => {
    it("leads with the run's own title, running or done", () => {
      expect(
        runHeadline(
          run({ status: "running", title: "Reviewing #479", live: "Reading archived.ts" }),
        ),
      ).toBe("Reviewing #479");
      expect(runHeadline(run({ title: "Reviewed #476", summary: "Left a review on #476." }))).toBe(
        "Reviewed #476",
      );
    });

    it("says its live words while it runs without a title", () => {
      expect(runHeadline(run({ status: "running", live: "Reading archived.ts" }))).toBe(
        "Reading archived.ts",
      );
      expect(runHeadline(run({ status: "queued" }))).toBe("Queued");
    });

    it("says the one thing wrong when it failed", () => {
      expect(
        runHeadline(
          run({
            status: "failed",
            why: { reason: "The command failed", words: "pnpm install exited 1" },
          }),
        ),
      ).toBe("pnpm install exited 1");
      expect(runHeadline(run({ status: "failed", why: { reason: "The command failed" } }))).toBe(
        "The command failed",
      );
      expect(runHeadline(run({ status: "failed" }))).toBe("Failed");
    });

    it("takes the first sentence of its closing words, as plain words", () => {
      expect(runHeadline(run({ summary: "Quiet night: one merge, nothing waits on you." }))).toBe(
        "Quiet night: one merge, nothing waits on you",
      );
      expect(
        runHeadline(
          run({ summary: "Three merges, and the relay test flaked twice. Nothing else." }),
        ),
      ).toBe("Three merges, and the relay test flaked twice");
      expect(runHeadline(run({ summary: "**2 merged** and `main` is green\n\nMore below." }))).toBe(
        "2 merged and main is green",
      );
      expect(runHeadline(run({ summary: "Good morning. Overnight:" }))).toBe("Good morning");
    });

    it("falls back on how it went", () => {
      expect(runHeadline(run({}))).toBe("Worked");
      expect(runHeadline(run({ status: "cancelled" }))).toBe("Cancelled");
    });
  });

  describe("openRunOf", () => {
    const runs = [run({ id: "a" }), run({ id: "b" })];

    it("opens the newest until you pick one", () => {
      expect(openRunOf(runs, undefined)).toBe("a");
      expect(openRunOf([], undefined)).toBeNull();
    });

    it("keeps the one you picked while it is there, else the newest", () => {
      expect(openRunOf(runs, "b")).toBe("b");
      expect(openRunOf(runs, "gone")).toBe("a");
    });

    it("stays folded once you fold it", () => {
      expect(openRunOf(runs, null)).toBeNull();
    });
  });

  describe("statusRest", () => {
    const all = startingAutomations(NOW);
    const of = (id: string) => all.find((a) => a.id === id)!;
    const when = () => "Mon 9:00 AM";

    it("says when a schedule runs next", () => {
      expect(statusRest(of("dependency-check"), when)).toBe("Next run Mon 9:00 AM");
    });

    it("says what starts one an event starts", () => {
      expect(statusRest(of("pr-review"), when)).toBe("Pull request opened or updated");
    });

    it("says Run now still works once paused, and that its triggers wait when they're off", () => {
      expect(statusRest(of("flaky-watch"), when)).toBe("Run now still works");
      expect(statusRest(of("release-notes"), when)).toBe("Its triggers wait");
    });
  });

  describe("statusOf", () => {
    const all = startingAutomations(NOW);
    const of = (id: string) => all.find((a) => a.id === id)!;

    it("says Active, Paused, or why its triggers are off", () => {
      expect(statusOf(of("morning-summary"))).toEqual({ word: "Active", tone: "success" });
      expect(statusOf(of("flaky-watch"))).toEqual({ word: "Paused", tone: "muted" });
      expect(statusOf(of("release-notes"))).toMatchObject({ word: "Not on main", tone: "warning" });
    });

    it("says its newest run failed, in red, rather than a green Active", () => {
      expect(statusOf(of("dependency-check"))).toEqual({
        word: "Last run failed",
        tone: "destructive",
      });
      const paused = { ...of("dependency-check"), enabled: false };
      expect(statusOf(paused).word).toBe("Paused");
    });
  });

  describe("triggerKind", () => {
    it("tells GitHub's events, schedules and by hand apart", () => {
      expect(triggerKind("Pull request opened or updated")).toBe("github");
      expect(triggerKind("On new issues")).toBe("github");
      expect(triggerKind("Every night at 2:00 AM")).toBe("schedule");
      expect(triggerKind("Weekdays at 8:30 AM")).toBe("schedule");
      expect(triggerKind("By hand only")).toBe("manual");
      expect(triggerKind("When CI fails twice")).toBe("event");
    });
  });

  describe("cloudOf and published", () => {
    const [reviewer, triage, writer] = startingAgents(NOW);

    it("names the version Cloud runs and what Publish would make", () => {
      expect(cloudOf(reviewer!)).toEqual({ label: "v3", tone: "same", action: null });
      expect(cloudOf(triage!)).toEqual({
        label: "v1, changed here",
        tone: "changed",
        action: "Publish v2",
      });
      expect(cloudOf(writer!)).toEqual({ label: "Not published", tone: "none", action: "Publish" });
    });

    it("makes the next version, the same as the file here", () => {
      expect(cloudOf(published(triage!))).toEqual({ label: "v2", tone: "same", action: null });
      expect(cloudOf(published(writer!))).toEqual({ label: "v1", tone: "same", action: null });
    });
  });

  describe("activityOf", () => {
    const all = startingAutomations(NOW);
    const [reviewer, triage, writer] = startingAgents(NOW);

    it("gathers the runs of the automations that run it and the chats that used it, newest first", () => {
      const seen = activityOf(reviewer!, all);
      expect(seen.map((x) => x.title)).toEqual([
        "Reviewing #479",
        "Reviewed #476",
        "Approved #471",
        "Second look at #468",
      ]);
      expect(seen[0]).toMatchObject({
        status: "running",
        via: "Review new pull requests",
        automation: "pr-review",
      });
      expect(seen[3]).toMatchObject({ via: "adm-zip under onnxruntime" });
      expect(seen[3]!.automation).toBeUndefined();
    });

    it("takes only its own project's automations", () => {
      const elsewhere = all.map((a) =>
        a.id === "pr-review" ? { ...a, project: "Caveman Cloud" } : a,
      );
      expect(activityOf(reviewer!, elsewhere).map((x) => x.id)).toEqual(["c-rv-1"]);
    });

    it("is empty for an agent nothing has used", () => {
      expect(activityOf(writer!, all)).toEqual([]);
      expect(activityOf(triage!, all)).toHaveLength(3);
    });
  });
});

describe("nav/moves", () => {
  // The stack's one rule for opening a chat or a Chief (moves.ts), on the stacks the Chief-to-chat hand-off produced:
  // the From link in a subagent went back over its own parent and pushed it again, a Chief opened from a chat's Details
  // stacked a second live copy of itself, and two taps in one frame pushed the same screen twice.

  /** A stack from its screens bottom to top, "Chief:oona" or "Thread:audit", the last one on top. */
  const stack = (...names: string[]): Stack => ({
    index: names.length - 1,
    routes: names.map((n, i) => {
      const [name, id] = n.split(":");
      return { name: name!, key: `${name}-${i}`, params: id ? { id } : undefined };
    }),
  });

  /** Applies a move the way nav/ref.ts does, for reading the stack after it. */
  function after(
    s: Stack,
    move: ReturnType<typeof chatMove>,
    name: "Thread" | "Chief",
    id: string,
  ): string[] {
    const names = s.routes
      .slice(0, s.index + 1)
      .map(
        (r) =>
          `${r.name}${(r.params as { id?: string } | undefined)?.id ? `:${(r.params as { id: string }).id}` : ""}`,
      );
    if (move.kind === "stay") return names;
    if (move.kind === "back") return names.slice(0, names.length - move.count);
    if (move.kind === "replace") return [...names.slice(0, -1), `${name}:${id}`];
    return [...names, ...move.ids.map((chat) => `${name}:${chat}`)];
  }

  describe("opening a chat", () => {
    it("goes back to a parent that sits right under its subagent, never pushes it again", () => {
      const s = stack("Home", "Chief:home", "Thread:audit", "Thread:audit-composer");
      const move = chatMove(s, ["audit"]);
      expect(move).toEqual({ kind: "back", count: 1, key: "Thread-2" });
      expect(after(s, move, "Thread", "audit")).toEqual(["Home", "Chief:home", "Thread:audit"]);
    });

    it("does nothing for the chat on top: a second tap in the same frame", () => {
      const s = stack("Home", "Chief:grug", "Thread:audit", "Thread:audit-thread");
      expect(chatMove(s, ["audit", "audit-thread"])).toEqual({ kind: "stay", key: "Thread-3" });
    });

    it("pushes a subagent over its parent on top", () => {
      const s = stack("Home", "Chief:home", "Thread:audit");
      const move = chatMove(s, ["audit", "audit-thread"]);
      expect(move).toEqual({ kind: "push", ids: ["audit-thread"] });
      expect(after(s, move, "Thread", "audit-thread")).toEqual([
        "Home",
        "Chief:home",
        "Thread:audit",
        "Thread:audit-thread",
      ]);
    });

    it("puts a subagent's parents in under it when they aren't on top", () => {
      const s = stack("Home", "Chief:home");
      expect(chatMove(s, ["audit", "audit-composer"])).toEqual({
        kind: "push",
        ids: ["audit", "audit-composer"],
      });
    });

    it("starts from the nearest relative on top in a deeper family", () => {
      expect(chatMove(stack("Home", "Thread:a"), ["a", "b", "c"])).toEqual({
        kind: "push",
        ids: ["b", "c"],
      });
      expect(chatMove(stack("Home", "Thread:b"), ["a", "b", "c"])).toEqual({
        kind: "push",
        ids: ["c"],
      });
    });

    it("pushes over a Chief, and over a chat of another family", () => {
      expect(chatMove(stack("Home", "Chief:oona"), ["hero"])).toEqual({
        kind: "push",
        ids: ["hero"],
      });
      expect(chatMove(stack("Home", "Thread:hero"), ["audit"])).toEqual({
        kind: "push",
        ids: ["audit"],
      });
    });

    it("leaves a chat further down where it is, so a link never throws away the screens you came through", () => {
      expect(
        chatMove(stack("Home", "Thread:audit", "Chief:oona", "Thread:hero"), ["audit"]),
      ).toEqual({ kind: "push", ids: ["audit"] });
    });

    it("never puts a parent on again from a sibling on top (Search, a toast, a link to another of its agents)", () => {
      const s = stack("Home", "Chief:home", "Thread:audit", "Thread:audit-thread");
      const move = chatMove(s, ["audit", "audit-composer"]);
      expect(move).toEqual({ kind: "push", ids: ["audit-composer"] });
      expect(after(s, move, "Thread", "audit-composer")).toEqual([
        "Home",
        "Chief:home",
        "Thread:audit",
        "Thread:audit-thread",
        "Thread:audit-composer",
      ]);
    });

    it("puts a chat on again when it sits deeper in the run of chats, never pushing nothing", () => {
      expect(chatMove(stack("Home", "Thread:x", "Thread:y", "Thread:z"), ["x"])).toEqual({
        kind: "push",
        ids: ["x"],
      });
    });

    it("matches by id, not by name: another chat right under is no reason to go back", () => {
      expect(chatMove(stack("Home", "Thread:hero", "Thread:audit"), ["copy"])).toEqual({
        kind: "push",
        ids: ["copy"],
      });
    });

    describe("in the top's place (the strip's up arrow, a sibling, Next)", () => {
      it("goes back to the parent under it", () => {
        expect(
          chatMove(stack("Home", "Thread:audit", "Thread:audit-composer"), ["audit"], "inPlace"),
        ).toEqual({ kind: "back", count: 1, key: "Thread-1" });
      });
      it("takes the top's place when it isn't under it", () => {
        const s = stack("Home", "Thread:audit-composer");
        const move = chatMove(s, ["audit"], "inPlace");
        expect(move).toEqual({ kind: "replace" });
        expect(after(s, move, "Thread", "audit")).toEqual(["Home", "Thread:audit"]);
      });
      it("never replaces a screen with itself", () => {
        expect(
          chatMove(stack("Home", "Thread:audit-thread"), ["audit", "audit-thread"], "inPlace"),
        ).toEqual({ kind: "stay", key: "Thread-1" });
      });
      it("goes back rather than leave the same chat twice in a row", () => {
        expect(chatMove(stack("Home", "Thread:x", "Chief:grug"), ["x"], "inPlace")).toEqual({
          kind: "back",
          count: 1,
          key: "Thread-1",
        });
      });
    });
  });

  describe("opening a Chief", () => {
    it("goes back to the one already on the stack, never a second live copy", () => {
      const s = stack("Home", "Chief:oona", "Thread:hero");
      const move = chiefMove(s, "oona");
      expect(move).toEqual({ kind: "back", count: 1, key: "Chief-1" });
      expect(after(s, move, "Chief", "oona")).toEqual(["Home", "Chief:oona"]);
    });

    it("goes back however far down it is", () => {
      expect(
        chiefMove(stack("Home", "Chief:oona", "Thread:hero", "Thread:hero-sub"), "oona"),
      ).toEqual({ kind: "back", count: 2, key: "Chief-1" });
    });

    it("does nothing for the Chief on top: a second tap in the same frame", () => {
      expect(chiefMove(stack("Home", "Chief:grug"), "grug")).toEqual({
        kind: "stay",
        key: "Chief-1",
      });
    });

    it("matches by id, not by name: another Chief on the stack is no reason to go back", () => {
      const s = stack("Home", "Chief:grug", "Thread:audit");
      const move = chiefMove(s, "oona");
      expect(move).toEqual({ kind: "push", ids: ["oona"] });
      expect(after(s, move, "Chief", "oona")).toEqual([
        "Home",
        "Chief:grug",
        "Thread:audit",
        "Chief:oona",
      ]);
    });

    it("goes back to the nearest when the stack somehow holds two", () => {
      expect(
        chiefMove(stack("Home", "Chief:oona", "Thread:hero", "Chief:oona", "Thread:copy"), "oona"),
      ).toEqual({ kind: "back", count: 1, key: "Chief-3" });
    });

    describe("in the top's place (its menu's other Chiefs, Next)", () => {
      it("goes back to it when it is on the stack", () => {
        expect(
          chiefMove(stack("Home", "Chief:oona", "Thread:hero", "Chief:grug"), "oona", "inPlace"),
        ).toEqual({ kind: "back", count: 2, key: "Chief-1" });
      });
      it("takes the top's place when it isn't", () => {
        expect(chiefMove(stack("Home", "Chief:grug"), "oona", "inPlace")).toEqual({
          kind: "replace",
        });
      });
    });
  });
});
