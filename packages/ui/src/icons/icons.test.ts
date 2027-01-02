import { describe, expect, it } from "vitest";
import {
  appearFrames,
  DIM,
  FAINT,
  FOLDER,
  GLYPHS,
  glyphPaths,
  INK,
  PIXEL_PALETTE,
  SHADE,
  STATE_STRIPS,
} from "./glyphs";
import { PIXEL_ICON_NAMES, PIXEL_ICONS, type PixelIconName } from "./names";
import { box, cut, narrow, OWN_TOYS, px, SPARK, squash, stretch, toyFor } from "./toys";
import { CAST, DEFAULT_COMPANION, parseCompanion, type MascotBody } from "../mascot/cast";
import bat from "../mascot/cast/bat";
import bear from "../mascot/cast/bear";
import beaver from "../mascot/cast/beaver";
import bison from "../mascot/cast/bison";
import boar from "../mascot/cast/boar";
import cavewoman from "../mascot/cast/cavewoman";
import dino from "../mascot/cast/dino";
import elder from "../mascot/cast/elder";
import elk from "../mascot/cast/elk";
import glyptodon from "../mascot/cast/glyptodon";
import kid from "../mascot/cast/kid";
import mammoth from "../mascot/cast/mammoth";
import owl from "../mascot/cast/owl";
import petrock from "../mascot/cast/petrock";
import ptero from "../mascot/cast/ptero";
import rhino from "../mascot/cast/rhino";
import sabertooth from "../mascot/cast/sabertooth";
import sloth from "../mascot/cast/sloth";
import trike from "../mascot/cast/trike";
import wolf from "../mascot/cast/wolf";
import { MASCOT_POSES, type CastCharacter } from "../mascot/poses";

describe("glyphs", () => {
  const known = new Set([".", INK, SHADE, DIM, FAINT, ...Object.keys(PIXEL_PALETTE)]);
  const drawn = Object.entries(GLYPHS) as [PixelIconName, string[]][];
  const strips = [...Object.entries(STATE_STRIPS), ["folder", { frames: FOLDER }] as const].flatMap(
    ([name, s]) => s!.frames.map((f, i) => [`${name}#${i}`, f] as const),
  );

  function check(name: string, grid: string[], group: string) {
    expect(grid, name).toHaveLength(16);
    for (const row of grid) {
      expect(row, `${name}: row width`).toHaveLength(16);
      for (const ch of row) expect(known.has(ch), `${name}: unknown "${ch}"`).toBe(true);
    }
    const colours = new Set(grid.join("").replaceAll(".", ""));
    expect(colours.size, `${name}: colours`).toBeLessThanOrEqual(4);
    if (group !== "engine") {
      const edge = grid[0]! + grid[15]! + grid.map((r) => r[0]! + r[15]!).join("");
      expect(edge.replaceAll(".", ""), `${name}: 1px margin`).toBe("");
    }
  }

  describe("pixel glyphs", () => {
    it("draws every name except the mascot bust", () => {
      const missing = PIXEL_ICON_NAMES.filter(
        (n) => n !== "engine-caveman" && !GLYPHS[n as keyof typeof GLYPHS],
      );
      expect(missing).toEqual([]);
    });

    it.each(drawn)("%s keeps the grid rules", (name, grid) =>
      check(name, grid, PIXEL_ICONS[name].group),
    );

    it.each(strips)("strip frame %s keeps the grid rules", (name, grid) =>
      check(name, grid, "nav"),
    );

    it("state strips play 2 to 8 frames (the ring's 16 half steps) at 4 to 12 fps and rest on their glyph", () => {
      for (const [name, s] of Object.entries(STATE_STRIPS)) {
        const ring = name === "state-working" || name.startsWith("state-agents");
        expect(s.frames.length, name).toBeGreaterThanOrEqual(2);
        expect(s.frames.length, name).toBeLessThanOrEqual(ring ? 16 : 8);
        expect(s.fps, name).toBeGreaterThanOrEqual(4);
        expect(s.fps, name).toBeLessThanOrEqual(12);
        expect(s.frames[s.play === "once" ? s.frames.length - 1 : 0], name).toEqual(
          GLYPHS[name as keyof typeof GLYPHS],
        );
      }
    });

    it("the ring moves on every frame: no loop holds a drawing for two frames", () => {
      for (const [name, s] of Object.entries(STATE_STRIPS)) {
        if (name !== "state-working" && !name.startsWith("state-agents")) continue;
        s.frames.forEach((f, i) =>
          expect(f, `${name}#${i}`).not.toEqual(s.frames[(i + 1) % s.frames.length]),
        );
      }
    });

    it.each(drawn)(
      "%s dithers in: each frame adds pixels and the last is the glyph",
      (name, grid) => {
        const frames = appearFrames(grid);
        const count = (f: string[]) => f.join("").replaceAll(".", "").length;
        for (let i = 1; i < frames.length; i++)
          expect(count(frames[i]!), name).toBeGreaterThanOrEqual(count(frames[i - 1]!));
        expect(frames.at(-1)).toEqual(grid);
      },
    );

    it("paths cover exactly the drawn pixels", () => {
      for (const [name, grid] of drawn) {
        const painted = new Set<string>();
        for (const { char, d } of glyphPaths(grid)) {
          for (const m of d.matchAll(/M(\d+) (\d+)h(\d+)/g)) {
            const [x, y, w] = [Number(m[1]), Number(m[2]), Number(m[3])];
            for (let i = 0; i < w; i++) painted.add(`${x + i},${y},${char}`);
          }
        }
        const expected = new Set(
          grid.flatMap((row, y) =>
            [...row].flatMap((ch, x) => (ch === "." ? [] : [`${x},${y},${ch}`])),
          ),
        );
        expect(painted, name).toEqual(expected);
      }
    });
  });
});

describe("toys", () => {
  const drawn = PIXEL_ICON_NAMES.filter((n) => n !== "engine-caveman") as Exclude<
    (typeof PIXEL_ICON_NAMES)[number],
    "engine-caveman"
  >[];
  const known = new Set([INK, SHADE, DIM, FAINT, SPARK, ...Object.keys(PIXEL_PALETTE)]);
  const cells = (d: string) =>
    [...d.matchAll(/M(-?\d+) (-?\d+)h(\d+)/g)].flatMap((m) =>
      Array.from({ length: Number(m[3]) }, (_, i) => [Number(m[1]) + i, Number(m[2])] as const),
    );
  const rest = (name: (typeof drawn)[number]) =>
    new Set(px(GLYPHS[name]).map(([x, y, ch]) => `${x},${y},${ch}`));

  describe("icon toys", () => {
    it.each(drawn)("%s has a hover and a click, each a short run of held frames", (name) => {
      const { hover, pop } = toyFor(name);
      expect(hover.ms, `${name} hover`).toBeGreaterThanOrEqual(100);
      expect(hover.ms, `${name} hover`).toBeLessThanOrEqual(260);
      expect(pop.ms, `${name} click`).toBeGreaterThanOrEqual(110);
      expect(pop.ms, `${name} click`).toBeLessThanOrEqual(300);
      for (const book of [hover, pop]) {
        let t = 0;
        for (const f of book.frames) {
          expect(f.t).toBe(t);
          expect(f.ms).toBeGreaterThanOrEqual(40);
          expect(f.ms).toBeLessThanOrEqual(140);
          t += f.ms;
        }
        expect(t).toBe(book.ms);
      }
    });

    it.each(drawn)("%s draws every frame in its palette, inside its box, and moves", (name) => {
      const still = rest(name);
      const ground = Math.max(...[...still].map((c) => Number(c.split(",")[1])));
      for (const book of [toyFor(name).hover, toyFor(name).pop]) {
        let moved = false;
        for (const f of book.frames) {
          const here = new Set<string>();
          for (const { char, d } of f.paths) {
            expect(known.has(char), `${name}: unknown "${char}"`).toBe(true);
            for (const [x, y] of cells(d)) {
              expect(x, name).toBeGreaterThanOrEqual(0);
              expect(x, name).toBeLessThanOrEqual(15);
              expect(y, name).toBeGreaterThanOrEqual(0);
              expect(y, name).toBeLessThanOrEqual(15);
              here.add(`${x},${y},${char}`);
            }
          }
          // Nothing hops: the drawing keeps its feet.
          expect(
            Math.max(...[...here].map((c) => Number(c.split(",")[1]))),
            `${name} lifts off`,
          ).toBeGreaterThanOrEqual(ground - 1);
          if (here.size !== still.size || [...here].some((c) => !still.has(c))) moved = true;
        }
        expect(moved, name).toBe(true);
      }
    });

    it("gives the sidebar, the composer menu, calls and Settings their own toys", () => {
      for (const name of [
        "new",
        "search",
        "chief",
        "settings",
        "spaces",
        "automations",
        "review",
        "rocket",
        "attach",
        "goal",
        "grill-mode",
        "call",
        "mic",
        "secret",
        "repo",
      ] as const) {
        expect(OWN_TOYS).toContain(name);
      }
    });

    it("cuts a glyph into parts that together are the glyph", () => {
      for (const name of drawn) {
        const rig = cut(GLYPHS[name], { top: box(0, 0, 15, 6), left: (x) => x < 8 });
        const pixels = rig.flatMap(([, p]) => p.map(([x, y, ch]) => `${x},${y},${ch}`));
        expect(new Set(pixels).size, name).toBe(pixels.length);
        expect(new Set(pixels), name).toEqual(rest(name));
      }
    });

    it("squashes and stretches by whole rows, and narrows a drawing about its centre", () => {
      const bar = px(["....", ".##.", ".##.", ".##."]);
      expect(squash(bar, 2)).toEqual([
        [1, 2, "#"],
        [2, 2, "#"],
        [1, 3, "#"],
        [2, 3, "#"],
      ]);
      expect(stretch(bar, 2).length).toBe(8);
      const wide = px(["########"]);
      expect(narrow(wide, 2).map(([x]) => x)).toEqual([3, 4]);
    });
  });
});

describe("mascot cast", () => {
  const generated: Record<Exclude<CastCharacter, "caveman">, MascotBody> = {
    cavewoman,
    elder,
    kid,
    mammoth,
    sabertooth,
    wolf,
    bear,
    rhino,
    sloth,
    glyptodon,
    bison,
    elk,
    boar,
    beaver,
    owl,
    bat,
    dino,
    trike,
    ptero,
    petrock,
  };

  it("parses companion state with safe fallbacks", () => {
    for (const raw of [null, "", "{", "[]", "42", '{"character":"robot","tone":"green"}']) {
      expect(parseCompanion(raw)).toEqual(DEFAULT_COMPANION);
    }
    expect(parseCompanion('{"character":"dino","tone":"dark"}')).toEqual({
      character: "dino",
      tone: "dark",
    });
    expect(parseCompanion('{"character":"elder","tone":"blue"}')).toEqual({
      character: "elder",
      tone: DEFAULT_COMPANION.tone,
    });
  });

  it("every cast body stays within its frame budget, blinks, and matches skin flag", () => {
    const poseKeys = Object.keys(MASCOT_POSES).sort();
    const violations: string[] = [];
    for (const { id, skin } of CAST.filter((c) => c.id !== "caveman")) {
      const body = generated[id as keyof typeof generated];
      expect(Object.keys(body).sort(), id).toEqual(poseKeys);
      for (const [pose, sheet] of Object.entries(body)) {
        const width = MASCOT_POSES[pose as keyof typeof MASCOT_POSES].frames * 24;
        for (const [, d] of sheet.paths) {
          for (const [, x, y, n] of d.matchAll(/M(\d+) (\d+)h(\d+)/g)) {
            if (Number(x) + Number(n) > width || Number(y) >= 24) {
              violations.push(`${id}/${pose} out of bounds at ${x},${y}+${n}`);
            }
          }
        }
      }
      expect(body.idle.blink?.length, `${id} blink`).toBeGreaterThan(0);
      const hasSkin = Object.values(body).some((s) => s.paths.some(([t]) => t.startsWith("skin")));
      expect(hasSkin, `${id} skin`).toBe(skin);
    }
    expect(violations).toEqual([]);
  });
});
