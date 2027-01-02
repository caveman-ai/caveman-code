import { type Item } from "../board/model";
import { cellsOf, gridPng, rgb } from "./png";
import {
  ackFor,
  bestVoice,
  forSpeech,
  levelOf,
  readingMs,
  replyTo,
  smooth,
  type VoiceInfo,
  voiceRank,
} from "./speaking";
import { MASCOT_SPRITES } from "@caveman-app/ui/mascot/sprites";
import { inflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";

describe("system/png", () => {
  // The faces' PNGs (png.ts, faces.ts): a real PNG that a standard decoder reads back cell for cell.

  /** Reads back what gridPng wrote: size and RGBA pixels. */
  function decode(png: Uint8Array) {
    const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
    expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    let at = 8;
    let width = 0;
    let height = 0;
    const data: Uint8Array[] = [];
    while (at < png.length) {
      const len = view.getUint32(at);
      const type = String.fromCharCode(...png.subarray(at + 4, at + 8));
      if (type === "IHDR") {
        width = view.getUint32(at + 8);
        height = view.getUint32(at + 12);
      }
      if (type === "IDAT") data.push(png.subarray(at + 8, at + 8 + len));
      at += 12 + len;
    }
    const raw = inflateSync(Buffer.concat(data));
    return {
      width,
      height,
      pixel: (x: number, y: number) => [
        ...raw.subarray(y * (1 + width * 4) + 1 + x * 4, y * (1 + width * 4) + 5 + x * 4),
      ],
    };
  }

  describe("gridPng", () => {
    it("writes a PNG a standard decoder reads back, cell for cell", () => {
      const png = gridPng(4, 3, (x, y) => (x === y ? "#f09c2d" : null));
      const { width, height, pixel } = decode(png);
      expect([width, height]).toEqual([12, 12]);
      expect(pixel(4, 4)).toEqual([...rgb("#f09c2d"), 255]);
      expect(pixel(5, 3)).toEqual([...rgb("#f09c2d"), 255]);
      expect(pixel(4, 0)).toEqual([0, 0, 0, 0]);
    });

    it("spans more than one stored block for a big face", () => {
      const png = gridPng(24, 8, () => "#123456");
      const { width, pixel } = decode(png);
      expect(width).toBe(192);
      expect(pixel(191, 191)).toEqual([0x12, 0x34, 0x56, 255]);
    });
  });

  describe("cellsOf", () => {
    it("paints frame 0 of the caveman's idle sheet and nothing past it", () => {
      const grid = cellsOf(MASCOT_SPRITES.body.idle.paths, { outline: "#000000" });
      const filled = grid.filter(Boolean).length;
      expect(filled).toBeGreaterThan(100);
      expect(grid.length).toBe(24 * 24);
    });
  });
});

describe("system/speaking", () => {
  // Talking out loud (system/speaking.ts): a line as it's said, the voice it's said in, the microphone's level, and the
  // agent's reply to what voice chat sent.

  describe("forSpeech", () => {
    it("says markdown as plain words", () => {
      expect(forSpeech("Merged **#491**. CI was `green`.")).toBe(
        "Merged number 491. CI was green.",
      );
      expect(forSpeech("See [the runs page](https://example.com/runs) → done")).toBe(
        "See the runs page to done.",
      );
      expect(forSpeech("Read https://github.com/caveman/app/pull/12 first")).toBe(
        "Read github.com first.",
      );
      expect(forSpeech("_quietly_ and __loudly__")).toBe("quietly and loudly.");
    });

    it("drops code and makes lines and list items sentences", () => {
      expect(
        forSpeech("Done:\n```ts\nconst x = 1;\n```\n- Fixed the timeout\n- Added a test"),
      ).toBe("Done: Fixed the timeout. Added a test.");
      expect(forSpeech("## Summary\n2 need you · 1 working")).toBe(
        "Summary. 2 need you, 1 working.",
      );
    });

    it("cuts a long reply where a sentence ends", () => {
      const long = `${"This is a sentence that goes on for a while. ".repeat(12)}`;
      const said = forSpeech(long);
      expect(said.length).toBeLessThanOrEqual(320);
      expect(said.endsWith(".")).toBe(true);
      const runOn = "word ".repeat(100);
      expect(forSpeech(runOn, 40).endsWith("…")).toBe(true);
    });

    it("says nothing for nothing", () => {
      expect(forSpeech("   \n ")).toBe("");
    });
  });

  describe("the voice", () => {
    const v = (
      identifier: string,
      language: string,
      quality = "Default",
      name = identifier.split(".").at(-1) ?? "",
    ): VoiceInfo => ({ identifier, language, quality, name });
    const voices = [
      v("com.apple.voice.compact.en-US.Samantha", "en-US"),
      v("com.apple.speech.synthesis.voice.Fred", "en-US"),
      v("com.apple.eloquence.en-US.Rocko", "en-US"),
      v("com.apple.voice.enhanced.en-GB.Daniel", "en-GB", "Enhanced"),
      v("com.apple.voice.premium.en-US.Zoe", "en-US"),
      v("com.apple.voice.premium.fr-FR.Audrey", "fr-FR"),
    ];

    it("picks premium over enhanced over compact, never a novelty voice or another language", () => {
      expect(bestVoice(voices)?.identifier).toBe("com.apple.voice.premium.en-US.Zoe");
      expect(bestVoice(voices.filter((x) => !x.identifier.includes("premium")))?.identifier).toBe(
        "com.apple.voice.enhanced.en-GB.Daniel",
      );
      expect(voiceRank(voices[1]!)).toBeLessThan(0);
      expect(voiceRank(voices[2]!)).toBeLessThan(0);
      expect(voiceRank(voices[5]!)).toBeLessThan(0);
      expect(bestVoice([voices[1]!, voices[5]!])).toBeNull();
    });

    it("prefers the phone's own English at the same quality", () => {
      const two = [
        v("com.apple.voice.enhanced.en-US.Evan", "en-US", "Enhanced"),
        v("com.apple.voice.enhanced.en-GB.Daniel", "en-GB", "Enhanced"),
      ];
      expect(bestVoice(two)?.language).toBe("en-US");
      expect(bestVoice(two, "GB")?.language).toBe("en-GB");
    });
  });

  describe("the microphone's level", () => {
    it("maps decibels to 0..1", () => {
      expect(levelOf(-160)).toBe(0);
      expect(levelOf(-55)).toBe(0);
      expect(levelOf(-35)).toBeCloseTo(0.5);
      expect(levelOf(0)).toBe(1);
      expect(levelOf(undefined)).toBe(0);
      expect(levelOf(Number.NaN)).toBe(0);
    });

    it("rises fast and falls slowly", () => {
      expect(smooth(0, 1)).toBeCloseTo(0.7);
      expect(smooth(1, 0)).toBeCloseTo(0.7);
    });
  });

  describe("what voice chat hears back", () => {
    const you = (text: string, at: number): Item => ({ kind: "you", id: `y${at}`, text, at });
    const said = (text: string, at: number): Item => ({ kind: "text", id: `t${at}`, text, at });

    it("finds the chat it went to, then the agent's first words after it", () => {
      const chats = [
        {
          id: "other",
          items: [you("Make the relay test stop flaking", 100), said("Old answer", 200)],
        },
        { id: "new", items: [you("Make the relay  test stop flaking", 1000)] },
      ];
      expect(replyTo(chats, "make the relay test stop flaking", 1000)).toEqual({
        chat: "new",
        text: null,
      });
      const answered = [
        chats[0]!,
        {
          id: "new",
          items: [
            ...chats[1]!.items,
            { kind: "work" as const, id: "w", steps: [], startedAt: 1100 },
            said("Fixed it. Try it.", 1200),
          ],
        },
      ];
      expect(replyTo(answered, "Make the relay test stop flaking", 1000)).toEqual({
        chat: "new",
        text: "Fixed it. Try it.",
      });
    });

    it("is nothing until the message is on the board", () => {
      expect(
        replyTo([{ id: "a", items: [you("Something else", 1000)] }], "Ship it", 1000),
      ).toBeNull();
      expect(replyTo([{ id: "a", items: [you("Ship it", 10)] }], "Ship it", 5000)).toBeNull();
      expect(replyTo([{ id: "a", items: [you("Ship it", 5000)] }], "  ", 5000)).toBeNull();
    });

    it("acknowledges in turn, and reads as long as a bubble did", () => {
      expect(ackFor(0)).toBe("On it.");
      expect(ackFor(5)).not.toBe(ackFor(4));
      expect(readingMs("one two")).toBe(2800);
      expect(readingMs(Array(20).fill("w").join(" "))).toBe(5600);
    });
  });
});
