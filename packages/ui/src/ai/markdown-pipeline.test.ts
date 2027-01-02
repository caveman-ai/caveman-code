import { describe, expect, it, test } from "vitest";
import { CHIP_PAIR_CLASS, rehypeChipPunctuation } from "./chip-punctuation.ts";
import { createMarkdownBlocks, openMathLine } from "./markdown-blocks";
import { markdownImages, normalizeImageLinks, sourceKind } from "./markdown-images.ts";
import { rehypeTextDirection, textDirection } from "./text-direction.ts";

describe("chip-punctuation", () => {
  const text = (value: string) => ({ type: "text", value });
  const element = (tagName: string, children: object[]) => ({
    type: "element",
    tagName,
    properties: {} as Record<string, unknown>,
    children,
  });

  function paired(block: ReturnType<typeof element>) {
    rehypeChipPunctuation()({ type: "root", children: [block] });
    return block.children;
  }

  test("a link or inline code and the punctuation after it share one span (T3's #26871)", () => {
    const link = element("a", [text("a.ts")]);
    expect(paired(element("p", [text("See "), link, text("... next")]))).toEqual([
      text("See "),
      expect.objectContaining({
        tagName: "span",
        properties: { className: [CHIP_PAIR_CLASS] },
        children: [link, text("...")],
      }),
      text(" next"),
    ]);
    const code = element("code", [text("retry.go")]);
    expect(paired(element("p", [code, text(").")]))).toEqual([
      expect.objectContaining({ tagName: "span", children: [code, text(").")] }),
    ]);
  });

  test("words after a chip, and code blocks, are left alone", () => {
    const code = element("code", [text("a.ts")]);
    expect(paired(element("p", [code, text(" and more")]))).toEqual([code, text(" and more")]);
    const children = [element("code", [text("a.ts")]), text(".")];
    expect(paired(element("pre", [...children]))).toEqual(children);
  });
});

describe("markdown-blocks", () => {
  const finished = (md: string) => createMarkdownBlocks()(md, false);

  /** Feeds `md` to one splitter `step` characters at a time, as a stream does; each call's blocks with its prefix. */
  function stream(md: string, step: number) {
    const split = createMarkdownBlocks();
    const calls: Array<{ prefix: string; blocks: ReturnType<typeof finished> }> = [];
    for (let at = step; at < md.length; at += step)
      calls.push({ prefix: md.slice(0, at), blocks: split(md.slice(0, at), true) });
    calls.push({ prefix: md, blocks: split(md, false) });
    return calls;
  }

  const DOCS = [
    "Intro paragraph.\n\n## Heading\n\n- one\n- two\n\n  continued\n- three\n\nAfter the list.\n",
    "Para\n#not a heading\nstill para\n\n# Heading\n\n> quote\ncontinued lazily\n\n---\n\nEnd",
    "Table:\n\n| a | b |\n| --- | --- |\n| 1 | 2 |\n\nThen code:\n\n```ts\nconst a = 1;\n\nconst b = 2;\n```\n\n    indented\n\n    code\n\nDone.",
    "1. first\n\n2. second\n\n   nested para\n\n3. third\n\nPrice is $5 and $6.\n\n$$\nx^2\n\ny\n$$\n\nAfter math.",
    "Line one\n***\nLine two\n- item\n\n<div>\nhtml\n\n</div>\n\ntext",
    "Display math:\n\n\\[\na + b\n\nc\n\\]\n\nInline $$x^2$$ and \\[y\\] too.\n\n```\n$$\n```\n\nEnd.",
    "Intro:\n- - -\n- - x and more\nsetext\n===\n\n#x y is text\n# real heading\n<details>\nhidden\n</details>\n\na | b\n- | -\nc | d\n\n1. 50 items\n\nend",
  ];

  test("at every point of a stream, the blocks are exactly the blocks of the text so far", () => {
    for (const md of DOCS)
      for (const step of [1, 3, 7])
        for (const { prefix, blocks } of stream(md, step))
          expect(blocks, `${step}: ${JSON.stringify(prefix)}`).toEqual(finished(prefix));
  }, 120_000);

  test("a block keeps its line while the reply grows, so it is never drawn again elsewhere", () => {
    for (const md of DOCS) {
      const final = new Map(finished(md).map((b) => [b.offset, b.text]));
      for (const { blocks } of stream(md, 2))
        // Every block but the one at the end sits where the finished reply has a block.
        for (const block of blocks.slice(0, -1))
          expect(final.has(block.offset), JSON.stringify(block)).toBe(true);
    }
  }, 60_000);

  test("blocks rejoin to the source, at their line offsets", () => {
    for (const md of DOCS) {
      const lines = md.split("\n");
      for (const block of finished(md))
        expect(lines.slice(block.offset).join("\n").startsWith(block.text)).toBe(true);
    }
  });

  test("a block that starts on the line still being written draws on its own, and folds back if the line says so", () => {
    // "#" alone is an empty heading below the paragraph; "#x" makes it one paragraph again.
    const split = createMarkdownBlocks();
    expect(split("para\n#", true)).toEqual([
      { text: "para", offset: 0 },
      { text: "#", offset: 1 },
    ]);
    expect(split("para\n#x", true)).toEqual([{ text: "para\n#x", offset: 0 }]);
    expect(split("para\n#x\n\n# Title", true)).toEqual([
      { text: "para\n#x\n", offset: 0 },
      { text: "# Title", offset: 3 },
    ]);
  });

  test("display math holds everything from its unclosed opener open; a closed or one-line one doesn't", () => {
    expect(openMathLine(["a", "", "$$", "x", "", "y"])).toBe(2);
    expect(openMathLine(["a", "\\[", "x", "\\]", "b"])).toBe(5);
    expect(openMathLine(["$$x^2$$", "\\[y\\]", "```", "$$", "```"])).toBe(5);
    // Unclosed, the opener's lines are paragraphs; once "$$" closes them they are one math block at the opener's line.
    const split = createMarkdownBlocks();
    expect(split("Price $5.\n\n$$\nx^2\n\ny\n", true).map((b) => b.offset)).toEqual([0, 2, 5]);
    expect(split("Price $5.\n\n$$\nx^2\n\ny\n$$\n", true)).toEqual([
      { text: "Price $5.\n", offset: 0 },
      { text: "$$\nx^2\n\ny\n$$\n", offset: 2 },
    ]);
  });

  test("a list with blank lines between items and a lazy line is one block", () => {
    expect(finished("- a\n\n- b\n\n  more\n\nafter").map((b) => b.text)).toEqual([
      "- a\n\n- b\n\n  more\n",
      "after",
    ]);
  });

  test("a definition arriving later folds the reply into one block, so its uses above resolve", () => {
    const split = createMarkdownBlocks();
    expect(split("See [d].\n\nMore.\n\n", true)).toHaveLength(2);
    // Bounds move once a line is finished; so does a definition's.
    expect(split("See [d].\n\nMore.\n\n[d]: https://x.dev\n", true)).toEqual([
      { text: "See [d].\n\nMore.\n\n[d]: https://x.dev\n", offset: 0 },
    ]);
    expect(createMarkdownBlocks()("See [d].\n\nMore.\n\n[d]: https://x.dev", false)).toHaveLength(
      1,
    );
  });

  test("words added to a settled line extend the last block", () => {
    const split = createMarkdownBlocks();
    expect(split("One.\n\nTw", true)).toEqual([
      { text: "One.\n", offset: 0 },
      { text: "Tw", offset: 2 },
    ]);
    expect(split("One.\n\nTwo and", true)).toEqual([
      { text: "One.\n", offset: 0 },
      { text: "Two and", offset: 2 },
    ]);
    expect(split("One.\n\nTwo and three", true)).toEqual([
      { text: "One.\n", offset: 0 },
      { text: "Two and three", offset: 2 },
    ]);
  });

  test("text that doesn't extend the last call starts over", () => {
    const split = createMarkdownBlocks();
    split("One.\n\nTwo.\n\nThree", true);
    expect(split("Other.\n\nText", false).map((b) => b.text)).toEqual(["Other.\n", "Text"]);
  });
});

describe("markdown-images", () => {
  test("a path with spaces and parentheses becomes an image; valid ones stay byte for byte", () => {
    const md = [
      "Done. Proof:",
      "",
      "![After](/Users/me/Library/Application Support/Caveman Code (Dev)/after.png)",
      '![Titled](my shot.png "Caption")',
      "![Plain](/tmp/a.png) and ![Paren](/tmp/(x)/b.png)",
    ].join("\n");
    const out = normalizeImageLinks(md);
    expect(out.split("\n")).toEqual([
      "Done. Proof:",
      "",
      "![After](</Users/me/Library/Application Support/Caveman Code (Dev)/after.png>)",
      '![Titled](<my shot.png> "Caption")',
      "![Plain](/tmp/a.png) and ![Paren](/tmp/(x)/b.png)",
    ]);
    expect(normalizeImageLinks("no images here")).toBe("no images here");
  });

  test("code is never an image", () => {
    const md = ["```md", "![x](/a b.png)", "```", "`![y](/c d.png)` and ![z](/e f.png)"].join("\n");
    const out = normalizeImageLinks(md);
    expect(out).toContain("```md\n![x](/a b.png)\n```");
    expect(out).toContain("`![y](/c d.png)` and ![z](</e f.png>)");
    expect(markdownImages(out)).toEqual([{ alt: "z", src: "/e f.png", line: 4, column: 21 }]);
  });

  test("every inline image in order, with its line and column", () => {
    const md = [
      "Intro",
      "![one](/tmp/1.png) ![two](<./shots/2 b.png>)",
      "| a | ![cell](c.png) |",
      '![](https://example.com/x.png "t")',
    ].join("\n");
    expect(markdownImages(md)).toEqual([
      { alt: "one", src: "/tmp/1.png", line: 2, column: 0 },
      { alt: "two", src: "./shots/2 b.png", line: 2, column: 19 },
      { alt: "cell", src: "c.png", line: 3, column: 6 },
      { alt: "", src: "https://example.com/x.png", line: 4, column: 0 },
    ]);
  });

  test("what `![]()` names: audio and video play, other named files open, pictures and web images draw (T3 #21363)", () => {
    for (const src of [
      "/tmp/take.mp3",
      "out/voice.WAV",
      "<my take.m4a>",
      "data:audio/ogg;base64,AA",
    ])
      expect(sourceKind(src), src).toBe("audio");
    for (const src of ["/tmp/demo.mp4", "clip.webm?x=1", "https://cdn.example.com/a.mov"])
      expect(sourceKind(src), src).toBe("video");
    for (const src of ["out/report.pdf", "/tmp/notes.txt", "./data.csv"])
      expect(sourceKind(src), src).toBe("file");
    for (const src of [
      "/tmp/shot.png",
      "https://example.com/chart.php",
      "https://img.example.com/abc",
      "data:image/png;base64,AA",
      "/tmp/screenshot",
    ])
      expect(sourceKind(src), src).toBe("image");
    // The gallery strip takes pictures only; audio, video and other files stay in the text.
    expect(
      markdownImages("![a](/tmp/a.png) ![b](/tmp/b.mp3) ![c](out/c.pdf)").map((m) => m.src),
    ).toEqual(["/tmp/a.png"]);
  });

  test("an image line in a fenced README, after a fence indented inside it, is code: kept as written, out of the strip", () => {
    const readme = [
      "Here is your README:",
      "",
      "```markdown",
      "# Tool",
      "",
      "1. Install:",
      "",
      "    ```bash",
      "    npm i tool",
      "    ```",
      "",
      "![Demo](docs/my demo.png)",
      "```",
      "",
      "![After](/tmp/after.png)",
    ].join("\n");
    expect(normalizeImageLinks(readme)).toBe(readme);
    expect(markdownImages(readme)).toEqual([
      { alt: "After", src: "/tmp/after.png", line: 15, column: 0 },
    ]);
  });
});

describe("text-direction", () => {
  // Ported from T3 Code (MIT), apps/web/src/textDirection.test.ts @ 3690c86253 (#22777).

  describe("textDirection", () => {
    it.each([
      ["Arabic", "اكتب دالة تجمع الأرقام", "rtl"],
      ["Hebrew", "תקן את הבאג", "rtl"],
      ["English", "fix the failing test", "ltr"],
      [
        "Arabic that opens with an English term",
        "StrictMode: يعيد الـ render مرتين في التطوير",
        "rtl",
      ],
      ["English quoting one Arabic word", "translate the label مرحبا for the login screen", "ltr"],
      [
        "tied sentences use the whole-text word majority",
        "Done. تم إصلاح المشكلة في الملف الرئيسي",
        "rtl",
      ],
      ["a tie, by its first word", "React مكتبة", "ltr"],
      ["a tie that opens in Arabic", "مكتبة React", "rtl"],
      ["Arabic around numbers and punctuation", "عدّل السطر 42، ثم شغّل الاختبارات (3)", "rtl"],
      [
        "mostly Arabic sentences beside one long English one",
        "هذا مثال على paragraph يحتوي على نص عربي و English words معًا. Arabic text should flow right-to-left while English words like JavaScript, React, and API should remain left-to-right within the same line. الأرقام 1234567890 ورموز مثل @username و #hashtag و 100$ تظهر في الاتجاه الصحيح. هذه جملة لاختبار RTL rendering في المتصفح أو المحرر.",
        "rtl",
      ],
      [
        "mostly English sentences beside one Arabic one",
        "Run the migration first. ثم شغّل الاختبارات كلها. Then deploy to staging.",
        "ltr",
      ],
      [
        "Arabic with inline abbreviations",
        "هذه جملة عربية تتحدث عن e.g. React i.e. TypeScript JavaScript",
        "rtl",
      ],
      [
        "an abbreviation at a sentence boundary",
        "This long English sentence describes the technology sector in the U.S. هذه جملة عربية. وهذه جملة عربية أخرى.",
        "rtl",
      ],
    ])("reads %s", (_, text, direction) => {
      expect(textDirection(text)).toBe(direction);
    });

    it("leaves text without letters to its surroundings", () => {
      expect(textDirection("42 — 7 ✓")).toBeUndefined();
    });
  });

  describe("rehypeTextDirection", () => {
    const el = (tagName: string, ...children: object[]) => ({
      type: "element",
      tagName,
      properties: {},
      children,
    });
    const text = (value: string) => ({ type: "text", value });

    it("sets each top-level block's direction, leaves code blocks alone and isolates inline code", () => {
      const code = el("code", text("const x = 1; const y = 2; const z = 3"));
      const tree = {
        type: "root",
        children: [
          el("p", text("شغّل "), code, text(" ثم تحقق")),
          el("p", text("fix the test")),
          el("pre", el("code", text("مرحبا بالعالم"))),
        ],
      };
      rehypeTextDirection()(tree);
      const [rtl, ltr, pre] = tree.children as Array<{
        properties: Record<string, unknown>;
        children: Array<{ properties?: Record<string, unknown> }>;
      }>;
      expect(rtl!.properties.dir).toBe("rtl");
      expect(ltr!.properties.dir).toBe("ltr");
      expect(pre!.properties.dir).toBeUndefined();
      expect(code.properties).toEqual({ dir: "ltr" });
      expect(pre!.children[0]!.properties).toEqual({});
    });
  });
});
