import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { unified } from "unified";
import { afterEach, describe, expect, test, vi } from "vitest";
import { languageFromPath, resolveLanguage } from "../ai/highlight";
import { Response, runnable, splitBlocks, tableToCsv, tableToMarkdown } from "../ai/response.tsx";
import { rehypeTextDirection } from "../ai/text-direction.ts";
import { FileTypeIcon } from "../icons/file-type";
import { Markdown, markdownLead, markdownOutline, setTaskChecked } from "./Markdown.tsx";
import { MarkdownDocument } from "./MarkdownDocument";
import { MarkdownMath } from "./MarkdownMath.tsx";
import { typeset } from "./math-typeset.ts";
import { markdownCacheSize, markdownRenderer } from "./render-cache.ts";

describe("markdown core", () => {
  test("languageFromPath: extensions and well-known filenames", () => {
    expect(languageFromPath("apps/web/src/main.tsx")).toBe("tsx");
    expect(languageFromPath("cmd/server/main.go")).toBe("go");
    expect(languageFromPath(".github/workflows/ci.yml")).toBe("yaml");
    expect(languageFromPath("scripts/release.sh")).toBe("bash");
    expect(languageFromPath("services/api/Dockerfile")).toBe("docker");
    expect(languageFromPath("Dockerfile.dev")).toBe("docker");
    expect(languageFromPath("Makefile")).toBe("make");
    expect(languageFromPath("go.mod")).toBe("go");
    expect(languageFromPath(".gitignore")).toBe("ini");
    expect(languageFromPath("C:\\repo\\tsconfig.json")).toBe("jsonc");
    expect(languageFromPath(".env.local")).toBe("dotenv");
    expect(languageFromPath("src/Main.KT")).toBe("kotlin");
    expect(languageFromPath("LICENSE")).toBeNull();
    expect(languageFromPath("notes.unknownext")).toBeNull();
    // The chat's fence names resolve as before.
    expect(resolveLanguage("ts")).toBe("typescript");
    expect(resolveLanguage("zsh")).toBe("bash");
    expect(resolveLanguage("klingon")).toBeNull();
    // Dialects with no grammar of their own read as their base language; assembly by its usual names (upstream #25865, #27899).
    expect(["luau", "xsd", "xsl", "xslt"].map(resolveLanguage)).toEqual([
      "lua",
      "xml",
      "xml",
      "xml",
    ]);
    expect(["asm", "s", "nasm", "assembly"].map(resolveLanguage)).toEqual([
      "asm",
      "asm",
      "asm",
      "asm",
    ]);
    expect(languageFromPath("game/Player.luau")).toBe("lua");
    expect(languageFromPath("boot/start.S")).toBe("asm");
  });

  test("a dialect's file wears its base language's mark (T3's #22455)", () => {
    const mark = (path: string) =>
      /href="#([^"]+)"/.exec(renderToStaticMarkup(createElement(FileTypeIcon, { path })))?.[1];
    expect(mark("game/player.lua")).toMatch(/lua/);
    expect(mark("game/Player.luau")).toBe(mark("game/player.lua"));
    expect([mark("schema.xsd"), mark("page.xsl"), mark("page.xslt")]).toEqual([
      mark("feed.xml"),
      mark("feed.xml"),
      mark("feed.xml"),
    ]);
  });

  test("markdownOutline: GitHub-style ids, deduplicated, inline markup stripped", () => {
    const outline = markdownOutline(
      [
        "# Caveman `Code`",
        "",
        "## Install",
        "",
        "```md",
        "# not a heading",
        "```",
        "",
        "## Install",
        "",
        "Setext title",
        "---",
        "",
        "### Café & *friends*",
      ].join("\n"),
    );
    expect(outline).toEqual([
      { depth: 1, text: "Caveman Code", id: "md-caveman-code" },
      { depth: 2, text: "Install", id: "md-install" },
      { depth: 2, text: "Install", id: "md-install-1" },
      { depth: 2, text: "Setext title", id: "md-setext-title" },
      { depth: 3, text: "Café & friends", id: "md-café--friends" },
    ]);
    const html = renderToStaticMarkup(
      createElement(Markdown, { source: "## Install\n\n## Install" }),
    );
    expect(html).toContain('id="md-install"');
    expect(html).toContain('id="md-install-1"');
  });

  // Markdown streams through Response's splitter; these pin the behaviour it relies on.
  test("splitBlocks: an unclosed fence stays one block while it streams", () => {
    const unclosed = "```ts\nconst a = 1;\n\nconst b = 2;\n";
    expect(splitBlocks(`Intro\n\n${unclosed}`).map((b) => b.text)).toEqual(["Intro\n", unclosed]);
    expect(splitBlocks("~~~\na\n\nb\n~~~\n\nAfter").map((b) => b.text)).toEqual([
      "~~~\na\n\nb\n~~~\n",
      "After",
    ]);
  });

  test("splitBlocks: a text with a footnote or a reference link stays one block, so its uses resolve", () => {
    const footnote =
      "Full jitter is best[^1].\n\nMore text.\n\n[^1]: https://aws.amazon.com/blogs/architecture/";
    expect(splitBlocks(footnote)).toEqual([{ text: footnote, offset: 0 }]);
    const reference = "See [the docs][d].\n\nThen ship.\n\n[d]: https://example.com/docs";
    expect(splitBlocks(reference)).toHaveLength(1);
    expect(splitBlocks("One.\n\nTwo [x](https://x.dev).").map((b) => b.text)).toEqual([
      "One.\n",
      "Two [x](https://x.dev).",
    ]);
    const html = renderToStaticMarkup(createElement(Response, { children: footnote }));
    expect(html).not.toContain("[^1]");
    expect(html).toContain('href="https://aws.amazon.com/blogs/architecture/"');
  });

  test("links: only http(s) and mailto open a tab; unsafe schemes lose their href", () => {
    const html = renderToStaticMarkup(
      createElement(Markdown, {
        source:
          "[web](https://example.com) [mail](mailto:a@b.co) [file](./README.md) [irc](irc://irc.libera.chat/x) [xmpp](xmpp:a@b) [js](javascript:alert(1)) [top](#install)",
      }),
    );
    const anchors = [...html.matchAll(/<a([^>]*)>([^<]*)<\/a>/g)].map(([, attrs, label]) => [
      label,
      /href="([^"]*)"/.exec(attrs!)?.[1] ?? null,
      /target="_blank"/.test(attrs!),
    ]);
    expect(anchors).toEqual([
      ["web", "https://example.com", true],
      ["mail", "mailto:a@b.co", true],
      ["file", "./README.md", false],
      ["irc", "irc://irc.libera.chat/x", false],
      ["xmpp", "xmpp:a@b", false],
      ["js", "", false],
      ["top", "#install", false],
    ]);
  });

  test("setTaskChecked: ticks the nth task as the reader numbers them, never one in a code block", () => {
    const doc = [
      "# Rollout",
      "",
      "- [ ] ship",
      "  1. [x] nested",
      "",
      "```md",
      "- [ ] not a task",
      "```",
      "",
      "* [X] last",
    ].join("\n");
    expect(setTaskChecked(doc, 0, true)).toBe(doc.replace("- [ ] ship", "- [x] ship"));
    expect(setTaskChecked(doc, 1, false)).toBe(doc.replace("1. [x] nested", "1. [ ] nested"));
    expect(setTaskChecked(doc, 2, false)).toBe(doc.replace("* [X] last", "* [ ] last"));
    expect(setTaskChecked(doc, 3, true)).toBeNull();
    // The renderer gives each box the same index.
    const html = renderToStaticMarkup(
      createElement(Markdown, { source: doc, onToggleTask: () => undefined }),
    );
    expect([...html.matchAll(/data-task="(\d)"/g)].map((m) => m[1])).toEqual(["0", "1", "2"]);
  });

  test("setTaskChecked: a box the reader draws live in a quote, an alert or a list item's first line ticks its source", () => {
    const doc = [
      "> [!NOTE]",
      "> - [ ] confirm with founder",
      "",
      "> > 1) [X] quoted twice",
      "",
      "- - [ ] same line as its parent",
    ].join("\n");
    const html = renderToStaticMarkup(
      createElement(Markdown, { source: doc, onToggleTask: () => undefined }),
    );
    expect([...html.matchAll(/data-task="(\d)"/g)].map((m) => m[1])).toEqual(["0", "1", "2"]);
    expect(html.match(/md-check-live/g)?.length).toBe(3);
    expect(setTaskChecked(doc, 0, true)).toBe(doc.replace("> - [ ] confirm", "> - [x] confirm"));
    expect(setTaskChecked(doc, 1, false)).toBe(doc.replace("1) [X] quoted", "1) [ ] quoted"));
    expect(setTaskChecked(doc, 2, true)).toBe(doc.replace("- - [ ] same", "- - [x] same"));
    expect(setTaskChecked("> - [x] done", 0, false)).toBe("> - [ ] done");
  });

  test("table copy and shell runs: Markdown and CSV escape their cells; a console transcript runs its prompts", () => {
    const rows = [
      ["Method", "Notes"],
      ["fs.read", 'reads "one" file, whole'],
      ["a|b", "x"],
    ];
    expect(tableToMarkdown(rows)).toBe(
      '| Method | Notes |\n| --- | --- |\n| fs.read | reads "one" file, whole |\n| a\\|b | x |',
    );
    expect(tableToCsv(rows)).toBe('Method,Notes\nfs.read,"reads ""one"" file, whole"\na|b,x');
    expect(runnable("pnpm test", "bash")).toBe("pnpm test");
    expect(runnable("$ pnpm i\nDone in 2s\n$ pnpm test", "console")).toBe("pnpm i\npnpm test");
    expect(runnable("const a = 1", "ts")).toBeNull();
    expect(runnable("   ", "sh")).toBeNull();
  });

  test("a shell block offers Run only where the host can run it; every block can wrap", () => {
    const md = "```bash\npnpm test\n```\n\n```ts\nconst a = 1\n```";
    const withRun = renderToStaticMarkup(
      createElement(Response, { onRun: () => undefined, children: md }),
    );
    expect(withRun.match(/Run in a terminal/g)?.length).toBe(2); // aria-label and title, one button
    expect(withRun.match(/aria-label="Wrap lines"/g)?.length).toBe(2);
    expect(renderToStaticMarkup(createElement(Response, { children: md }))).not.toContain(
      "Run in a terminal",
    );
    expect(
      renderToStaticMarkup(createElement(Markdown, { source: md, onRun: () => undefined })),
    ).toContain("Run in a terminal");
  });

  // Hosted text: pull request descriptions and comments as their host draws them.
  const hosted = (source: string, breaks = true) =>
    renderToStaticMarkup(createElement(Markdown, { source, hosted: { breaks } }));

  test("hosted: a bot's HTML draws as folds and badges, template comments vanish, document text keeps HTML as text", () => {
    const dependabot = [
      "Bumps [fast-uri](https://github.com/fastify/fast-uri) from 3.1.8 to 3.1.9.",
      "<details>",
      "<summary>Release notes</summary>",
      '<p><em>Sourced from <a href="https://github.com/fastify/fast-uri/releases">fast-uri\'s releases</a>.</em></p>',
      '<pre lang="sh"><code>npm install fast-uri@3.1.9\n</code></pre>',
      "</details>",
      "",
      "<!-- Please describe your change -->",
      "<sub>sub</sub> <kbd>Ctrl</kbd>",
    ].join("\n");
    const html = hosted(dependabot);
    expect(html).toContain("<details");
    expect(html).toMatch(/<summary[^>]*>.*Release notes/);
    expect(html).toContain('href="https://github.com/fastify/fast-uri/releases"');
    expect(html).toContain("npm install fast-uri@3.1.9");
    expect(html).not.toContain("&lt;details");
    expect(html).not.toContain("Please describe");
    expect(html).toContain("<sub>sub</sub>");
    expect(html).toMatch(/<kbd[^>]*>Ctrl<\/kbd>/);
    // The side-panel reader never renders HTML.
    expect(renderToStaticMarkup(createElement(Markdown, { source: dependabot }))).toContain(
      "&lt;details&gt;",
    );
  });

  test("hosted: nothing that runs, styles or frames survives the allow-list", () => {
    const html = hosted(
      [
        "Hi <script>alert(1)</script> there.",
        '<img src="https://x.dev/a.png" onerror="alert(2)">',
        '<a href="javascript:alert(3)">js</a> <a href="https://ok.dev" onclick="alert(4)">ok</a>',
        '<iframe src="https://evil.dev"></iframe><form action="https://evil.dev"><input name="q"></form>',
        "<style>body{display:none}</style>",
        '<div style="position:fixed;inset:0">overlay</div>',
        '<video src="javascript:alert(5)"></video>',
      ].join("\n\n"),
    );
    for (const bad of [
      "<script",
      "alert(1)",
      "onerror",
      "onclick",
      "javascript:",
      "<iframe",
      "<form",
      "display:none",
      "position:fixed",
      "<style",
    ])
      expect(html).not.toContain(bad);
    expect(html).toContain('href="https://ok.dev"');
    expect(html).toContain("overlay");
  });

  test("hosted: GitHub's newlines break lines; other hosts' join", () => {
    expect(hosted("Passing null threw:\nTypeError")).toMatch(/threw:<br\/>\s*TypeError/);
    expect(hosted("Passing null threw:\nTypeError", false)).not.toContain("<br/>");
  });

  test("hosted: an attachment link alone on its line is its media; one in a sentence stays a link", () => {
    const url = "https://github.com/user-attachments/assets/aafd7cea-9d18-4f28-a865-de7a11e104a4";
    const alone = hosted(`Before:\n${url}\nAfter:`);
    expect(alone).toMatch(
      new RegExp(`<img src="${url}"[^>]*data-attachment|<img[^>]*src="${url}"`),
    );
    expect(alone).not.toContain(`href="${url}"`);
    expect(hosted(`The clip ${url} shows it.`)).toContain(`href="${url}"`);
    expect(hosted(`Plain:\n\n${url}`, false)).toMatch(/<img[^>]*src=/);
  });

  test("hosted: an uploaded screenshot holds its box before it loads; :shortcodes: draw outside code", () => {
    const html = hosted(
      '<img width="2210" height="1530" alt="image" src="https://github.com/user-attachments/assets/e3df4516-7ca9-4c24-bb3f-c1d411591e64" />',
    );
    expect(html).toContain("aspect-ratio:2210 / 1530");
    expect(html).toContain("min(100%, 2210px, 924px)");
    expect(hosted(":robot: I have created a release `:robot:` :not_a_code:")).toMatch(
      /🤖 I have created a release <code[^>]*>:robot:<\/code> :not_a_code:/,
    );
  });

  test("markdownLead: the first paragraph, past headings, template comments and code", () => {
    expect(
      markdownLead(
        "<!-- Describe it -->\n\n## Summary\n\n```sh\nmake\n```\n\nFixes the **flaky** [test](https://x.dev).\n\nMore.",
      ),
    ).toBe("Fixes the flaky test.");
    expect(markdownLead("## Only a heading")).toBe("");
  });
});

describe("document outline", () => {
  afterEach(() => vi.restoreAllMocks());
  const countParses = () => vi.spyOn(Object.getPrototypeOf(unified), "parse");
  const render = (source: string) =>
    renderToStaticMarkup(createElement(MarkdownDocument, { source }));

  test("a cold document shares its heading parse with the outline, including references, alerts and duplicate slugs", () => {
    const body = [
      "# Shared cold document",
      "",
      "## Install [guide][docs] ![diagram](./diagram.png)",
      "",
      "## Install guide diagram",
      "",
      "> [!NOTE]",
      "> Read this.",
      ">",
      "> ### Quoted *heading*",
      "",
      "Café & *friends*",
      "---",
      "",
      "```md",
      "# not a heading",
      "```",
      "",
      "<div>",
      "# not an HTML heading",
      "</div>",
      "",
      "- [ ] first task",
      "",
      "[docs]: ./guide.md",
    ].join("\n");
    const parse = countParses();
    const html = render(`---\ntitle: Cold document\n---\n${body}`);
    expect(parse).toHaveBeenCalledTimes(1);
    const outline = markdownOutline(body);
    expect(parse).toHaveBeenCalledTimes(1);
    expect(outline.map((h) => h.id)).toEqual([
      "md-shared-cold-document",
      "md-install-guide-diagram",
      "md-install-guide-diagram-1",
      "md-quoted-heading",
      "md-café--friends",
    ]);
    expect([...html.matchAll(/<h[1-6][^>]* id="([^"]+)"/g)].map((m) => m[1])).toEqual(
      outline.map((h) => h.id),
    );
    expect(html).toContain('aria-label="Outline, 5 sections"');
    expect(html).toContain('href="./guide.md"');
    expect(html).toContain('data-task="0"');
  });

  test("changed and revisited documents get their own matching outlines without another parse", () => {
    const parse = countParses();
    const first = "# Shared changing document\n\n## Before";
    const next = first.replace("Before", "After");
    expect(render(first)).toContain('id="md-before"');
    expect(render(next)).toContain('id="md-after"');
    expect(render(first)).not.toContain('id="md-after"');
    // The bodies still parse on each mount; no additional outline parses or syntax trees are cached.
    expect(parse).toHaveBeenCalledTimes(3);
    expect(markdownOutline(next).at(-1)?.id).toBe("md-after");
    expect(markdownOutline(first).at(-1)?.id).toBe("md-before");
    expect(parse).toHaveBeenCalledTimes(3);
  });

  // Renders a 550 KB document: 2 to 4.4 s on CI runners, over vitest's 5 s default once on Windows.
  test(
    "an oversized source uses the independent outline fallback without evicting a small rendered outline",
    { timeout: 30_000 },
    () => {
      const small = "# Kept rendered outline\n\n## Section";
      render(small);
      const parse = countParses();
      const huge = "# Oversized cold document\n\n## Section\n\n" + "word ".repeat(110_000);
      expect(render(huge)).toContain('aria-label="Outline, 2 sections"');
      expect(parse).toHaveBeenCalledTimes(2);
      markdownOutline(small);
      expect(parse).toHaveBeenCalledTimes(2);
    },
  );

  test("outlines published by rendering obey the existing entry limit and recency policy", () => {
    const source = (i: number) => `# Rendered outline limit ${i}`;
    for (let i = 0; i < 32; i++) render(source(i));
    const parse = countParses();
    markdownOutline(source(0));
    expect(parse).not.toHaveBeenCalled();
    render(source(32));
    markdownOutline(source(0));
    expect(parse).toHaveBeenCalledTimes(1);
    markdownOutline(source(1));
    expect(parse).toHaveBeenCalledTimes(2);
  });

  test("hosted and streaming Markdown keep their own pipelines and do not cache partial document outlines", () => {
    const parse = countParses();
    const hosted = "# Hosted outline boundary\n\n[link](javascript:alert(1))";
    const html = renderToStaticMarkup(
      createElement(Markdown, { source: hosted, hosted: { breaks: true }, cacheOutline: true }),
    );
    expect(html).not.toContain('href="javascript:');
    const afterHosted = parse.mock.calls.length;
    markdownOutline(hosted);
    expect(parse).toHaveBeenCalledTimes(afterHosted + 1);
    const streaming = "# Partial outline boundary\n\n## Later";
    renderToStaticMarkup(
      createElement(Markdown, { source: streaming, streaming: true, cacheOutline: true }),
    );
    const afterStream = parse.mock.calls.length;
    markdownOutline(streaming);
    expect(parse).toHaveBeenCalledTimes(afterStream + 1);
  });
});

describe("math rendering", () => {
  const chat = (md: string, streaming = false) =>
    renderToStaticMarkup(<Response streaming={streaming}>{md}</Response>);

  test("formulas in an answer are math, in each delimiter models write; prices and shell variables stay prose", () => {
    expect(chat("Area is $\\pi r^2$ here.")).toContain(
      'data-math="inline" data-math-source="\\(\\pi r^2\\)"',
    );
    expect(chat("Or \\(a+b\\) inline.")).toContain('data-math-source="\\(a+b\\)"');
    expect(chat("$$\nE = mc^2\n$$")).toContain(
      'data-math="display" data-math-source="\\[\nE = mc^2\n\\]"',
    );
    expect(chat("\\[\nx\n\\]")).toContain('data-math="display"');
    for (const prose of [
      "It costs $5 and $10.",
      "Set $HOME before running.",
      "Plans are $5/$10 monthly.",
    ]) {
      const out = chat(prose);
      expect(out, prose).not.toContain('data-slot="math"');
      expect(out, prose).toContain(prose);
    }
    // Code keeps its dollars.
    expect(chat("Run `echo $x$` now.")).not.toContain('data-slot="math"');
  });

  test("a ```math fence draws once it closes; until then it shows as code", () => {
    const open = "```math\n\\frac{a}{b}";
    expect(chat(open, true)).not.toContain('data-slot="math"');
    expect(chat(`${open}\n\`\`\`\n\nThen more`, true)).toContain('data-math="display"');
    expect(chat(open)).toContain('data-math="display"');
  });

  test("a document reads LaTeX too; until KaTeX loads a formula shows its source", () => {
    const out = renderToStaticMarkup(
      <Markdown source={"# Energy\n\nWe have $E=mc^2$.\n\n```math\na^2+b^2=c^2\n```"} />,
    );
    expect(out).toContain('data-math="inline"');
    expect(out).toContain('data-math="display"');
    expect(out).toContain("\\(E=mc^2\\)");
  });

  test("KaTeX typesets with MathML for screen readers, and returns nothing for TeX it can't parse", () => {
    const html = typeset("\\frac{1}{2}", false);
    expect(html).toContain('class="katex"');
    expect(html).toContain("<math");
    expect(typeset("\\frac{1}{", false)).toBe("");
    // No active HTML from TeX: \href and \htmlClass need trust, which is off.
    expect(typeset("\\href{javascript:alert(1)}{x}", false)).not.toMatch(/<a\b|href=/);
  });

  test("a formula that fits is no Tab stop and has no scroll label; it becomes one only once it overflows (T3's #23954)", () => {
    const html = renderToStaticMarkup(<MarkdownMath tex="x^2" display />);
    expect(html).not.toContain("tabindex");
    expect(html).not.toContain("Scroll display equation");
    expect(html).toContain('aria-label="Display equation"');
  });
});

describe("outline cache", () => {
  afterEach(() => vi.restoreAllMocks());

  // Count the real parser, rather than substituting an outline implementation.
  const countParses = () => vi.spyOn(Object.getPrototypeOf(unified), "parse");

  test("revisiting the exact source reuses its outline without exposing cached objects", () => {
    const parse = countParses();
    const source =
      "# Cached outline\n\n## Install\n\n## Install\n\n```md\n# hidden\n```\n\n### Café & *friends*";
    const first = markdownOutline(source);
    const expected = first.map((entry) => ({ ...entry }));
    // A consumer may reorder/splice its array; runtime JS can also alter an entry despite readonly typing.
    first.reverse();
    Object.assign(first[0]!, { id: "consumer-change", text: "changed" });
    first.pop();
    expect(markdownOutline(source)).toEqual(expected);
    expect(parse).toHaveBeenCalledTimes(1);
    const edited = markdownOutline(source.replace("## Install", "## Start"));
    expect(edited.map((entry) => entry.id)).toEqual([
      "md-cached-outline",
      "md-start",
      "md-install",
      "md-café--friends",
    ]);
    expect(parse).toHaveBeenCalledTimes(2);
    expect(markdownOutline(source)).toEqual(expected);
    expect(parse).toHaveBeenCalledTimes(2);
  });

  test("entry pressure evicts the least recently used outline, not the one just revisited", () => {
    const source = (i: number) => `# Outline count limit ${i}`;
    for (let i = 0; i < 32; i++) markdownOutline(source(i));
    const parse = countParses();
    markdownOutline(source(0));
    expect(parse).not.toHaveBeenCalled();
    markdownOutline(source(32));
    markdownOutline(source(0));
    expect(parse).toHaveBeenCalledTimes(1);
    markdownOutline(source(1));
    expect(parse).toHaveBeenCalledTimes(2);
  });

  test("source size bounds retained outlines even below the entry limit", () => {
    const first = `# Outline size first\n\n${"a".repeat(300_000)}`;
    const second = `# Outline size second\n\n${"b".repeat(300_000)}`;
    markdownOutline(first);
    const parse = countParses();
    markdownOutline(first);
    expect(parse).not.toHaveBeenCalled();
    markdownOutline(second);
    markdownOutline(second);
    expect(parse).toHaveBeenCalledTimes(1);
    markdownOutline(first);
    expect(parse).toHaveBeenCalledTimes(2);
  });

  test("an oversized heading bypasses the cache without evicting a useful small outline", () => {
    const small = "# Outline kept beside oversized source";
    // The source fits alone, but its derived heading text and id exceed the combined budget.
    const huge = `# ${"z".repeat(200_000)}`;
    markdownOutline(small);
    const parse = countParses();
    expect(markdownOutline(huge)[0]!.text.length).toBe(200_000);
    expect(markdownOutline(huge)[0]!.text.length).toBe(200_000);
    markdownOutline(small);
    expect(parse).toHaveBeenCalledTimes(2);
  });
});

describe("render cache", () => {
  // Visible in the markup, so every URL attribute must pass through it.
  const urlTransform = (url: string) => `${url}#seen`;
  const REMARK = [remarkGfm];
  const REHYPE = [rehypeTextDirection];
  const render = markdownRenderer({
    remarkPlugins: REMARK,
    rehypePlugins: REHYPE,
    components: {},
    urlTransform,
  });

  test.each([
    '# Title\n\nText with `code`, **bold**, [a link](https://example.com "t") and https://bare.example.com.',
    "![shot](./shot.png) and [file](file:///C:/repo/a.ts) and [bad](javascript:alert(1))",
    "| a | b |\n| - | - |\n| x | [x](#frag) |\n\n- [ ] task\n- [x] done",
    "Footnote[^1] and ~~strike~~\n\n[^1]: the note",
  ])("draws what react-markdown draws, and the same element again: %j", (source) => {
    const expected = renderToStaticMarkup(
      <ReactMarkdown remarkPlugins={REMARK} rehypePlugins={REHYPE} urlTransform={urlTransform}>
        {source}
      </ReactMarkdown>,
    );
    const element = render(source, true);
    expect(renderToStaticMarkup(element)).toBe(expected);
    expect(render(source, true)).toBe(element);
  });

  test("the same plugin lists share one renderer; text drawn uncached is parsed afresh", () => {
    expect(
      markdownRenderer({
        remarkPlugins: REMARK,
        rehypePlugins: REHYPE,
        components: {},
        urlTransform,
      }),
    ).toBe(render);
    const first = render("Still *growing*", false);
    expect(render("Still *growing*", false)).not.toBe(first);
  });

  test("keeps what it has when one block far larger than the cache is drawn", () => {
    const element = render("Kept *message*", true);
    render("x".repeat(600_000), true);
    expect(render("Kept *message*", true)).toBe(element);
  });

  test("a streaming reply's finished blocks are kept; its open tail is not (T3's #27823)", () => {
    const before = markdownCacheSize().entries;
    renderToStaticMarkup(
      <Response streaming>{"Finished block, unique to this test\n\nStill growing"}</Response>,
    );
    expect(markdownCacheSize().entries).toBe(before + 1);
    // Finished, the whole reply is kept (the first block a hit, the last one new).
    renderToStaticMarkup(
      <Response>{"Finished block, unique to this test\n\nStill growing"}</Response>,
    );
    expect(markdownCacheSize().entries).toBe(before + 2);
    // A pull request's comment is kept too (T3's #27808); a file tab's document keeps only its outline.
    renderToStaticMarkup(
      <Markdown source={"A **comment** unique to this test"} hosted={{ breaks: true }} />,
    );
    expect(markdownCacheSize().entries).toBe(before + 3);
    renderToStaticMarkup(<Markdown source={"# A file unique to this test"} cacheOutline />);
    expect(markdownCacheSize().entries).toBe(before + 3);
  });

  test("a cached block still reads its context when it draws: the same element, shown with the strip, hides its image", () => {
    const source = "![proof, unique to this test](/tmp/proof.png)";
    expect(renderToStaticMarkup(<Response>{source}</Response>)).toContain("<img");
    const before = markdownCacheSize().entries;
    expect(renderToStaticMarkup(<Response hideImages>{source}</Response>)).not.toContain("<img");
    // A hit, not a second parse.
    expect(markdownCacheSize().entries).toBe(before);
  });
});
