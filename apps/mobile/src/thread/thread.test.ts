import { type Item } from "../board/model";
import { locate, planChat, planTurn, stoppedAfter, turnsOf } from "./fold";
import { awayOf, createFollow, holdOf, scrolled, touch } from "./follow";
import {
  CATCH_SPAN_MS,
  ENTER_MS,
  ENTER_WORDS,
  FADE_MS,
  HOLD_MS,
  REENTRY_MS,
  WORD_MS,
  fadeOf,
  startGear,
  stepGear,
} from "./pace";
import { describe, expect, it } from "vitest";

describe("thread/fold", () => {
  // The fold as data (fold.ts): a finished turn keeps only its answer out of the fold (and a roster still out), an
  // opened turn says each item once in order, and a search hit finds its turn and the fold to open.

  const T0 = 1_700_000_000_000;
  const you = (id: string, text: string, at: number): Item => ({ kind: "you", id, text, at });
  const said = (id: string, text: string, at: number, phase?: "commentary" | "final"): Item => ({
    kind: "text",
    id,
    text,
    at,
    phase,
  });
  const run = (id: string, startedAt: number, endedAt?: number): Item => ({
    kind: "work",
    id,
    steps: [{ tool: "edit", text: "Edited ChiefChat.tsx", detail: "+3 −40" }],
    startedAt,
    endedAt,
  });

  // The fold chat's "Sorry, wrong one" turn: commentary that says what it will do, its run, a short final answer.
  const shortAnswer: Item[] = [
    you("u1", "Sorry, wrong one. Leave the Chief for now, just the thread.", T0),
    said("c1", "Okay. I'll put ChiefChat.tsx back the way it was.", T0 + 2_000, "commentary"),
    run("w1", T0 + 3_000, T0 + 170_000),
    said(
      "a1",
      "ChiefChat.tsx is back as it was; only the thread folds. Nothing else moved.",
      T0 + 180_000,
      "final",
    ),
  ];

  describe("a finished turn", () => {
    it("keeps only its final answer out of the fold, however short the answer", () => {
      const [plan] = planChat({ items: shortAnswer, phase: "ready" });
      expect(plan!.state).toBe("finished");
      const kept = plan!.segments.flatMap((s) => s.kept.map((k) => k.item.id));
      expect(kept).toEqual(["a1"]);
    });

    it("keeps a roster out of the fold only while one of its children is still out", () => {
      const items: Item[] = [
        ...shortAnswer.slice(0, 3),
        { kind: "agents", id: "g1", children: ["k1", "k2"] },
        shortAnswer[3]!,
      ];
      const working = planChat({ items, phase: "ready" }, (id) =>
        id === "k2" ? "working" : "done",
      )[0]!;
      expect(working.segments.flatMap((s) => s.kept.map((k) => k.item.id))).toEqual(["g1", "a1"]);
      const done = planChat({ items, phase: "ready" }, () => "done")[0]!;
      expect(done.segments.flatMap((s) => s.kept.map((k) => k.item.id))).toEqual(["a1"]);
    });

    it("opened, says each item exactly once, in the order it happened", () => {
      const [plan] = planChat({ items: shortAnswer, phase: "ready" });
      const order: string[] = [];
      for (const seg of plan!.segments) {
        for (const item of seg.folded) order.push(item.id);
        for (const k of seg.kept) order.push(k.item.id);
      }
      expect(order).toEqual(["c1", "w1", "a1"]);
      expect(new Set(order).size).toBe(order.length);
    });

    it("splits at a steer, the steer itself in neither fold", () => {
      const items: Item[] = [
        you("u1", "Fold the turns", T0),
        run("w1", T0 + 1_000, T0 + 60_000),
        { kind: "you", id: "s1", text: "Also the Chief", at: T0 + 90_000, steer: true },
        run("w2", T0 + 91_000, T0 + 150_000),
        said("a1", "Both fold now.", T0 + 160_000, "final"),
      ];
      // Marked a steer when it was sent, it joins the turn it steered.
      const turn = turnsOf(items)[0]!;
      const plan = planTurn(turn, { latest: true, chat: { phase: "ready" }, before: null });
      expect(plan.segments.map((s) => s.folded.map((i) => i.id))).toEqual([["w1"], ["w2"]]);
      expect(plan.segments[1]!.steer?.id).toBe("s1");
    });
  });

  describe("a search hit inside a chat", () => {
    const chat = [
      ...shortAnswer,
      you("u2", "Add a date line", T0 + 4_000_000),
      said("c2", "I'll measure the gap in 48s.", T0 + 4_001_000, "commentary"),
      run("w2", T0 + 4_002_000, T0 + 4_050_000),
      said("a2", "Done.", T0 + 4_060_000, "final"),
      you("u3", "Thanks", T0 + 5_000_000),
      said("a3", "Any time.", T0 + 5_001_000, "final"),
    ];
    it("finds its turn, and the fold to open when it is folded away", () => {
      const plans = planChat({ items: chat, phase: "ready" });
      // The turn before the latest, which the chat opens without (it is paged in), its commentary under the fold.
      expect(locate(plans, "c2")).toEqual({ index: 1, key: "u2", folds: ["u2:0"] });
    });
    it("finds words that are out of any fold without opening one", () => {
      const plans = planChat({ items: chat, phase: "ready" });
      expect(locate(plans, "a2")).toEqual({ index: 1, key: "u2", folds: [] });
      expect(locate(plans, "u1")).toEqual({ index: 0, key: "u1", folds: [] });
      expect(locate(plans, "nope")).toBeNull();
    });
  });

  describe("the line a stopped turn ends on", () => {
    it("says you stopped it where you did, and only that it stopped where nobody is known to have", () => {
      expect(stoppedAfter(41_000)).toBe("You stopped after 41s");
      expect(stoppedAfter(null)).toBe("You stopped it");
      // A computer's chat: its runtime does not say who stopped a turn (you on another device, or the computer itself).
      expect(stoppedAfter(41_000, true)).toBe("Stopped after 41s");
      expect(stoppedAfter(null, true)).toBe("Stopped");
    });
  });
});

describe("thread/follow", () => {
  // Following the end (follow.ts): only a hand lets go of it. A queued follow-up that runs to its end with nobody
  // touching the phone keeps the reader at the end through every shrink and clamp, its turn folds, and the jump circle
  // never shows.

  describe("following the end", () => {
    it("holds through a queued follow-up that runs to settle with no input", () => {
      const f = createFollow();
      const began = 1_000;
      let now = began;
      // The answer streams: the list glides after each line (ours), landing at the end.
      for (let i = 0; i < 20; i++) {
        now += 16;
        scrolled(f, { now, distance: 6, ours: true });
        scrolled(f, { now, distance: 0, ours: true });
      }
      // The turn before it folds away: the content shrinks 1503 → 1321, the browser clamps the offset back by 182.
      // That scroll isn't the screen's own, and it isn't a hand's.
      now += 16;
      scrolled(f, { now, distance: 182, ours: false });
      expect(f.following).toBe(true);
      // The room under the sent turn comes and goes: still not a hand.
      now += 16;
      scrolled(f, { now, distance: 52, ours: false });
      expect(f.following).toBe(true);
      // The turn finishes: nothing holds it open, so it folds now.
      expect(holdOf(f, { touching: false, began, inView: true })).toBe(null);
      // And the jump circle stays away: the room under a sent turn is no distance from the end.
      expect(awayOf(0, 0)).toBe(false);
      expect(awayOf(52, 52)).toBe(false);
    });

    it("lets go when a hand scrolls away, and holds a turn you are reading inside", () => {
      const f = createFollow();
      const began = 1_000;
      // A wheel turned up at the end lets go before the list has moved.
      touch(f, 2_000, 0, true);
      expect(f.following).toBe(false);
      expect(holdOf(f, { touching: false, began, inView: true })).toBe("view");
      // Scrolled out of it: the turn folds.
      expect(holdOf(f, { touching: false, began, inView: false })).toBe(null);
      // Back within 4pt of the end: following again.
      scrolled(f, { now: 3_000, distance: 2, ours: false });
      expect(f.following).toBe(true);
    });

    it("lets go when a drag that began at the end moves away, but not long after the hand lifted", () => {
      const f = createFollow();
      touch(f, 1_000, 0);
      expect(f.following).toBe(true);
      scrolled(f, { now: 1_050, distance: 40, ours: false });
      expect(f.following).toBe(false);
      const g = createFollow();
      touch(g, 1_000, 0);
      scrolled(g, { now: 5_000, distance: 40, ours: false });
      expect(g.following).toBe(true);
    });

    it("doesn't hold a turn for a hand that let go before it began", () => {
      const f = createFollow();
      touch(f, 500, 100);
      expect(holdOf(f, { touching: false, began: 1_000, inView: true })).toBe(null);
      expect(holdOf(f, { touching: true, began: 1_000, inView: true })).toBe("release");
    });

    it("measures away from the last real row", () => {
      expect(awayOf(300, 0)).toBe(true);
      expect(awayOf(300, 290)).toBe(false);
      expect(awayOf(17, 0)).toBe(true);
    });
  });
});

describe("thread/pace", () => {
  // The two gears' hysteresis (pace.ts): catch-up starts at 8 words or 120ms behind, holds at least 250ms, lets go only
  // at 2 words and 40ms, and can't start again for 250ms; each word fades in over 150ms from its own reveal.

  const FRAME = 1000 / 60;

  describe("the gears", () => {
    it("lets out one word every 33ms on the smooth gear", () => {
      let g = startGear(0);
      for (let t = 0; t < 33 * 4; t += FRAME) g = stepGear(g, 5, 0, t, FRAME);
      expect(g.catching).toBe(false);
      expect(Math.floor(g.shown)).toBe(4);
    });

    it("starts catching up at 8 words behind, or the oldest waiting 120ms", () => {
      expect(stepGear(startGear(0), ENTER_WORDS, 0, 0, FRAME).catching).toBe(true);
      expect(stepGear(startGear(0), ENTER_WORDS - 1, 0, 0, FRAME).catching).toBe(false);
      expect(stepGear(startGear(0), 3, ENTER_MS, 0, FRAME).catching).toBe(true);
    });

    it("closes a backlog over about 180ms, never slower than the smooth gear", () => {
      const g = stepGear(startGear(0), 36, 0, 0, FRAME);
      expect(g.shown).toBeCloseTo((36 / CATCH_SPAN_MS) * FRAME, 5);
      const small = stepGear({ shown: 0, catching: true, since: 0 }, 1, 0, 300, FRAME);
      expect(small.shown).toBeCloseTo(FRAME / WORD_MS, 5);
    });

    it("holds catch-up at least 250ms, even once caught up", () => {
      let g = stepGear(startGear(0), 10, 0, 0, FRAME);
      g = stepGear({ ...g, shown: 10 }, 10, 0, HOLD_MS - 1, FRAME);
      expect(g.catching).toBe(true);
      g = stepGear(g, 10, 0, HOLD_MS, FRAME);
      expect(g.catching).toBe(false);
    });

    it("lets go only at 2 words or fewer and the oldest 40ms or less", () => {
      const catching = { shown: 0, catching: true, since: 0 };
      expect(stepGear(catching, 3, 0, 1000, FRAME).catching).toBe(true);
      expect(stepGear(catching, 2, 41, 1000, FRAME).catching).toBe(true);
      expect(stepGear(catching, 2, 40, 1000, FRAME).catching).toBe(false);
    });

    it("can't start catching up again for 250ms after it let go", () => {
      const resting = { shown: 0, catching: false, since: 1000 };
      expect(stepGear(resting, 20, 0, 1000 + REENTRY_MS - 1, FRAME).catching).toBe(false);
      expect(stepGear(resting, 20, 0, 1000 + REENTRY_MS, FRAME).catching).toBe(true);
    });

    it("never lets out more than has arrived", () => {
      const g = stepGear(startGear(4), 5, 0, 0, 1000);
      expect(g.shown).toBe(5);
    });

    it("steadies at a smooth pace on a stream faster than the smooth gear, without lurching", () => {
      // 4 words every 90ms (about 44 a second), for 3s.
      let g = startGear(0);
      let last = 0;
      let biggest = 0;
      for (let t = 0; t < 3000; t += FRAME) {
        const arrived = (Math.floor(t / 90) + 1) * 4;
        const next = Math.floor(g.shown);
        const waited = next < arrived ? t - Math.floor(next / 4) * 90 : 0;
        g = stepGear(g, arrived, waited, t, FRAME);
        biggest = Math.max(biggest, Math.floor(g.shown) - last);
        last = Math.floor(g.shown);
      }
      expect(biggest).toBeLessThanOrEqual(2);
    });
  });

  describe("the fade", () => {
    it("runs each word from nothing to full ink over 150ms from its own reveal", () => {
      expect(fadeOf(1000, 1000)).toBe(0);
      expect(fadeOf(1000, 1000 + FADE_MS / 2)).toBeCloseTo(0.5, 5);
      expect(fadeOf(1000, 1000 + FADE_MS)).toBe(1);
      // A frame never takes a word from under 85% to full ink: the last step is at most one frame's share.
      expect(1 - fadeOf(1000, 1000 + FADE_MS - FRAME)).toBeLessThan(0.15);
    });
  });
});
