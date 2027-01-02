import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { describe, expect, it, test } from "vitest";
import { closedFence, linkAction, Response, splitBlocks, urlTransform } from "./response.tsx";
import { closeInline, stableStreamingTail } from "./streaming-markdown";

describe("response links and url safety", () => {
test("a link in an answer leaves the app only for the web and mail; a file link is held for the chat", () => {
  expect(linkAction("https://github.com/x/y/pull/1")).toBe("external");
  expect(linkAction("mailto:a@b.c")).toBe("external");
  expect(linkAction("#user-content-fn-1")).toBe("anchor");
  // A relative href would navigate the hash-routed app itself away (react-router's 404).
  expect(linkAction("retry.ts#L2")).toBe("hold");
  expect(linkAction("/Users/me/repo/retry.ts")).toBe("hold");
  expect(linkAction("file:///Users/me/repo/retry.ts")).toBe("hold");
  expect(linkAction("#")).toBe("hold");
  expect(linkAction(undefined)).toBe("hold");
});

test("file links keep their href for the click handler; unsafe schemes still lose theirs", () => {
  expect(urlTransform("file:///Users/me/repo/a.ts", "href")).toBe("file:///Users/me/repo/a.ts");
  expect(urlTransform("src/a.ts:12", "href")).toBe("src/a.ts:12");
  expect(urlTransform("javascript:alert(1)", "href")).toBe("");
  expect(urlTransform("localhost:3000", "href")).toBe("");
  expect(urlTransform("file:///etc/passwd", "src")).toBe("");
  const html = renderToStaticMarkup(createElement(Response, { children: "[web](https://x.dev) [file](retry.ts#L2)" }));
  expect(html).toContain('href="https://x.dev" target="_blank"');
  expect(html).toContain('href="retry.ts#L2"');
  expect(html).not.toContain('href="retry.ts#L2" target');
});

test("a Windows file an answer links or embeds keeps its drive path, as a POSIX path does", () => {
  for (const path of [String.raw`C:\Users\me\proj\src\app.ts`, "C:/Users/me/proj/src/app.ts", "C:%5CUsers%5Cme%5Capp.ts"]) {
    expect(urlTransform(path, "href")).toBe(path);
    expect(urlTransform(path, "src")).toBe(path);
  }
  expect(urlTransform("c:alert(1)", "href")).toBe("");
  // The renderer percent-encodes every destination, a space in a POSIX path too; the chat's chatLink and mediaRef
  // decode it (apps/web links.test.ts follows these to the file they open).
  const link = renderToStaticMarkup(createElement(Response, { children: String.raw`See [app.ts](C:\Users\me\proj\src\app.ts) and [b](</Users/me/my b.ts>)` }));
  expect([...link.matchAll(/href="([^"]*)"/g)].map((m) => m[1])).toEqual(["C:%5CUsers%5Cme%5Cproj%5Csrc%5Capp.ts", "/Users/me/my%20b.ts"]);
  const played: string[] = [];
  const media = (src: string) => (played.push(src), createElement("span", { "data-media": src }));
  renderToStaticMarkup(createElement(Response, { media, children: "![talk](/Users/me/rec/talk.mp3)" }));
  renderToStaticMarkup(createElement(Response, { media, children: String.raw`![talk](C:\rec\talk.mp3)` }));
  expect(played).toEqual(["/Users/me/rec/talk.mp3", "C:%5Crec%5Ctalk.mp3"]);
});
});

describe("response rendering and hideImages", () => {
const html = (md: string, hideImages = true) => renderToStaticMarkup(<Response hideImages={hideImages}>{md}</Response>);

test("hideImages: the strip's images leave the text, with the paragraphs and bullets that only held them", () => {
  const out = html(["Proof:", "", "![wide](/Users/me/My App (Dev)/wide.png)", "", "- ![phone](</tmp/a b.png>)", "- ![dark](/tmp/dark.png)", "", "After ![inline](/tmp/i.png) text."].join("\n"));
  expect(out).not.toContain("<img");
  expect(out).not.toContain("<ul");
  expect(out).not.toContain("<li");
  expect(out).toContain("<p");
  expect(out).toContain("Proof:");
  expect(out).toContain("After  text.");
});

test("hideImages: while a live reply fades in, the bullets and paragraphs that only held strip images leave too", () => {
  // revealOnMount={false}: the text already here shows whole, so the fade is the only difference from a finished reply.
  const live = (md: string) => renderToStaticMarkup(<Response paced streaming revealOnMount={false} hideImages>{md}</Response>);
  const list = live(["Screenshots:", "- ![before](/tmp/shots/before.png)", "- ![after](/tmp/shots/after.png)", "", "Both screens match the mockup."].join("\n"));
  expect(list).toContain("word-fading");
  expect(list).not.toContain("<img");
  expect(list).not.toContain("<ul");
  expect(list).not.toContain("<li");
  const paragraph = live(["Proof:", "", "![wide](/tmp/wide.png)", "", "That is the new [header](https://x.dev)."].join("\n"));
  expect(paragraph.match(/<p/g)).toHaveLength(2);
});

test("hideImages: an image the strip can't see stays in the text", () => {
  // A reference image (its definition in the same block; splitBlocks parses blocks apart).
  const out = html(["[shot]: /tmp/ref.png", "![ref][shot]"].join("\n"));
  expect(out).toContain('src="/tmp/ref.png"');
});

test("without hideImages every image draws", () => {
  expect(html("![wide](/tmp/wide.png)", false)).toContain('src="/tmp/wide.png"');
});

test("a streaming mermaid fence draws once its closing fence arrives (T3 #18308)", () => {
  const open = "Here:\n\n```mermaid\ngraph TD\n  A-->B";
  const streamed = (md: string) => renderToStaticMarkup(<Response streaming>{md}</Response>);
  expect(streamed(open)).not.toContain('data-slot="mermaid"');
  expect(streamed(open)).toContain("graph TD");
  // Closed (closedFence below) or finished, it draws: that needs a DOM, so the browser check covers it.
});

test("closedFence: only a real closer, of the opener's kind and length, closes", () => {
  const fence = (text: string, code: string) => closedFence({ position: { start: { offset: 0 }, end: { offset: text.length } } }, text, code);
  expect(fence("```mermaid\na\n```", "a")).toBe(true);
  expect(fence("````mermaid\na\n```", "a")).toBe(false);
  expect(fence("~~~mermaid\na\n```", "a")).toBe(false);
  expect(fence("```mermaid\na\n```b", "a\n```b")).toBe(false);
  expect(fence("```mermaid\na\r", "a")).toBe(false);
  expect(closedFence(undefined, "```\na\n```", "a")).toBe(false);
});

test("a Windows path keeps its backslashes; an escape outside a path still escapes", () => {
  const out = html(String.raw`Saved to C:\Users\me\.t3\_build and \*this\*.`, false);
  expect(out).toContain(String.raw`C:\Users\me\.t3\_build`);
  expect(out).toContain("*this*.");
});

test("an image alone on its line under a label keeps its line; an inline badge stays inline", () => {
  const own = html("**Palette**\n![Palette](/tmp/palette.png)\n**Hero**", false);
  expect(own).toMatch(/Palette<\/strong><br\/>\s*<img[^>]*palette\.png[^>]*\/><br\/>\s*<strong/);
  const inline = html("Built [![CI](/ci.svg)](/ci)\nand wrapped", false);
  expect(inline).not.toContain("<br");
});

test("audio and video play in place through the host, other files are their chip, and none join the strip (T3 #21363)", () => {
  const out = renderToStaticMarkup(
    <Response hideImages media={(src, kind) => <span data-media={kind}>{src}</span>} inlineCode={(text) => <span data-chip>{text}</span>}>
      {"Listen: ![take](/tmp/take.mp3)\n\n![demo](/tmp/demo.mp4)\n\n![report](out/report.pdf)\n\n![shot](/tmp/shot.png)"}
    </Response>,
  );
  expect(out).toContain(`<span data-media="audio">/tmp/take.mp3</span>`);
  expect(out).toContain(`<span data-media="video">/tmp/demo.mp4</span>`);
  expect(out).toContain(`<span data-chip="true">out/report.pdf</span>`);
  expect(out).not.toContain("shot.png");
  // Without a host, a web address still plays.
  expect(html("![t](https://example.com/t.mp3)", false)).toContain(`<audio controls="" preload="metadata" src="https://example.com/t.mp3"`);
});

test("a file `![]()` names reaches the host as the answer wrote it, not as the renderer percent-encodes it", () => {
  const md = "![spec](C:\\docs\\spec.pdf)\n\n![notes](<docs/my notes.pdf>)";
  // The host's file chip reads it as a link's destination; without one, a code span's chip gets its path.
  const named = renderToStaticMarkup(<Response hideImages file={(path) => <span data-file>{path}</span>} inlineCode={(text) => <span data-chip>{text}</span>}>{md}</Response>);
  expect(named).toContain(`<span data-file="true">C:\\docs\\spec.pdf</span>`);
  expect(named).toContain(`<span data-file="true">docs/my notes.pdf</span>`);
  expect(named).not.toContain("data-chip");
  const code = renderToStaticMarkup(<Response hideImages inlineCode={(text) => <span data-chip>{text}</span>}>{md}</Response>);
  expect(code).toContain(`<span data-chip="true">C:\\docs\\spec.pdf</span>`);
  // With neither, its path shows as written.
  expect(html("![](C:\\docs\\spec.pdf)")).toContain(">C:\\docs\\spec.pdf</span>");
});

test("a fence line indented four spaces past its opener is code: the block stays whole and the prose after it stays prose", () => {
  const readme = ["Here is your README:", "", "```markdown", "# Tool", "", "1. Install:", "", "    ```bash", "    npm i tool", "    ```", "", "## Usage", "", "Run it.", "```", "", "Done."].join("\n");
  expect(splitBlocks(readme).map((b) => b.text)).toEqual(["Here is your README:\n", readme.split("\n").slice(2, 16).join("\n"), "Done."]);
  const out = renderToStaticMarkup(<Response>{readme}</Response>);
  expect(out).not.toContain("<h2");
  expect(out).toMatch(/<p[^>]*>Done\.<\/p>/);
  const template = ["```python", 'PROMPT = """', "Reply as:", "    ```json", '    {"ok": true}', "    ```", '"""', "", "def main():", "    pass", "```", "", "Done."].join("\n");
  expect(splitBlocks(template).map((b) => b.offset)).toEqual([0, 12]);
  // A fence opened inside a list item still closes at its own indent.
  expect(splitBlocks("1. Install:\n\n    ```bash\n    npm i\n    ```\n\nDone.").map((b) => b.offset)).toEqual([0, 6]);
});

test("an image line the reply draws as code stays as written and out of the strip; the image after the fence goes to it", () => {
  const readme = ["Here is your README:", "", "```markdown", "1. Install:", "", "    ```bash", "    npm i tool", "    ```", "", "![Demo](docs/my demo.png)", "```", "", "![After](/tmp/after.png)"].join("\n");
  const out = html(readme);
  expect(out).toContain("![Demo](docs/my demo.png)");
  expect(out).not.toContain("after.png");
});

// Whitespace between top-level blocks collapses in the rendered reply.
const whole = (md: string) => renderToStaticMarkup(<ReactMarkdown remarkPlugins={[remarkGfm]}>{md}</ReactMarkdown>).replace(/>\s+</g, "><").trim();

test.each([
  "# Title\n\nFirst paragraph with `code` and **bold**.\n\nSecond [link](https://example.com).",
  "```ts\nconst a = 1;\n\n\nconst b = 2;\n```\n\nafter",
 // An indented fence in a list item that the item's end closes; the ``` after it opens a fence of its own (upstream #28285).
  "- a\n\n  ```\n  x\n\n```\n\nb",
  "- a\n\n  ```\n  x\n\ny\n\n  ```\n\nb",
])("each streamed block draws as the whole reply does, at every prefix: %j", (text) => {
  for (let end = 0; end <= text.length; end++) {
    const source = text.slice(0, end);
    const blocks = splitBlocks(source);
    expect(blocks.map((b) => b.text).join("\n")).toBe(source);
    expect(blocks.map((b) => whole(b.text)).join("")).toBe(whole(source));
  }
});

test("a bare URL keeps its trailing underscores and tildes (T3 #27794)", () => {
  const out = html("See https://example.com/docs/a_b__ and https://example.com/~user~ now.");
  expect(out).toContain('href="https://example.com/docs/a_b__"');
  expect(out).toContain('href="https://example.com/~user~"');
  // A written link is left alone.
  expect(html("[docs](https://example.com/x)_")).toContain('href="https://example.com/x"');
});
});

describe("artifact-template directives", () => {
const DIRECTIVE = '::artifact-template{artifact_kind="image" display_name="Editorial portrait" gallery_kind="imagegen" skill_directory="/Users/test/.codex/skills/artifact-template-portrait" skill_name="artifact-template-portrait"}';
const render = (text: string, active = false, streaming = false) => renderToStaticMarkup(<Response onUseArtifactTemplate={active ? () => {} : undefined} streaming={streaming}>{text}</Response>);
const literal = (text: string) => {
  const html = render(text);
  expect(html).toContain("::artifact-template");
  expect(html).not.toContain('data-slot="artifact-template"');
  expect(html).not.toContain("Use template");
};

describe("artifact-template result cards (T3 Markdown behavior)", () => {
  it.each([false, true])("draws an accessible imagegen card, streaming=%s", (streaming) => {
    const html = render(DIRECTIVE, true, streaming);
    expect(html).toContain('role="group" aria-label="Editorial portrait template"');
    expect(html).toContain('data-artifact-kind="image" data-gallery-kind="imagegen"');
    expect(html).toContain("Image template");
    expect(html).toContain('type="button"');
    expect(html).toContain("Use template");
    expect(html).not.toContain("::artifact-template");
    expect(html).not.toMatch(/<p(?:\s|>)/); // no block card nested in a paragraph
    expect(html).not.toContain("skill_directory"); // local paths are metadata, not links or requests
  });

  it("is passive outside a composer-backed timeline", () => {
    const html = render(DIRECTIVE);
    expect(html).toContain('data-slot="artifact-template"');
    expect(html).not.toContain("Use template");
  });

  it.each([
    ["document", "Document template"], ["presentation", "Presentation template"],
    ["spreadsheet", "Spreadsheet template"], ["site", "Site template"],
    ["google-docs", "Google Doc template"], ["google-slides", "Google Slides template"],
    ["google-sheets", "Google Sheet template"], ["email", "Email template"], ["slack", "Slack template"],
  ])("uses the shared label and icon mapping for %s", (kind, label) => {
    expect(render(DIRECTIVE.replace('artifact_kind="image"', `artifact_kind="${kind}"`))).toContain(label);
  });

  it.each([
    DIRECTIVE.replace('skill_directory="/Users/test/.codex/skills/artifact-template-portrait" ', ""),
    DIRECTIVE.replace('skill_directory="/Users/test/.codex/skills/artifact-template-portrait"', 'skill_directory="relative/skill"'),
    DIRECTIVE.replace('artifact_kind="image"', 'artifact_kind="unknown"'),
    DIRECTIVE.replace('gallery_kind="imagegen"', 'gallery_kind="unknown"'),
    DIRECTIVE.replace('display_name="Editorial portrait"', 'display_name="  "'),
    DIRECTIVE.replace('skill_name="artifact-template-portrait"', 'skill_name="portrait"'),
    DIRECTIVE.slice(0, -1),
    `\\${DIRECTIVE}`,
    DIRECTIVE.replace("::artifact-template", "::artifact-template-extra"),
    `Example: ${DIRECTIVE}`,
    `\`${DIRECTIVE}\``,
    `\`\`\`text\n${DIRECTIVE}\n\`\`\``,
    `~~~markdown\n${DIRECTIVE}\n~~~`,
    `    ${DIRECTIVE}`,
  ])("preserves invalid and example directives as literal Markdown: %s", literal);

  it.each([
    ["four-space-indented fence", `\`\`\`md\n    \`\`\`\n\n${DIRECTIVE}\n\n\`\`\``],
    ["tab-indented fence", `\`\`\`md\n\t\`\`\`\n\n${DIRECTIVE}\n\n\`\`\``],
    ["HTML comment", `<!--\n\n${DIRECTIVE}\n\n-->`],
    ["preformatted HTML", `<pre>\n\n${DIRECTIVE}\n\n</pre>`],
    ["script HTML", `<script>\n\n${DIRECTIVE}\n\n</script>`],
    ["style HTML", `<style>\n\n${DIRECTIVE}\n\n</style>`],
  ])("preserves the whole-source context of %s", (_name, source) => {
    for (const streaming of [false, true]) {
      const html = render(source, true, streaming);
      expect(html).not.toContain('data-slot="artifact-template"');
      expect(html).not.toContain("Use template");
      const mixed = render(`${DIRECTIVE}\n\n${source}\n\n${DIRECTIVE}`, true, streaming);
      expect(mixed.match(/data-slot="artifact-template"/g)).toHaveLength(2);
    }
  });

  it("handles adjacent cards and nested Markdown without losing surrounding prose", () => {
    const html = render(`Before\n\n${DIRECTIVE}\n${DIRECTIVE.replace("Editorial portrait", "Product scene")}\n\nAfter\n\n> ${DIRECTIVE}`);
    expect(html.match(/data-slot="artifact-template"/g)).toHaveLength(3);
    expect(html).toContain("Before");
    expect(html).toContain("After");
    expect(html).toContain("<blockquote");
    expect(html).toContain("Product scene");
  });

  it("escapes template names rather than rendering HTML", () => {
    const html = render(DIRECTIVE.replace("Editorial portrait", "<script>alert(1)</script>"));
    expect(html).toContain("&lt;script&gt;");
    expect(html).not.toContain("<script>");
  });

  it("only promotes valid directives outside code, even in one unsplit block", () => {
    const html = render(`[doc]: https://example.com\n\n\`${DIRECTIVE}\`\n\n${DIRECTIVE}\n\n\`\`\`text\n${DIRECTIVE}\n\`\`\``);
    expect(html.match(/data-slot="artifact-template"/g)).toHaveLength(1);
    expect(html.match(/::artifact-template/g)).toHaveLength(2);
  });
});
});

describe("streaming markdown stabilization", () => {
const render = (md: string, streaming: boolean) => renderToStaticMarkup(createElement(Response, { streaming, children: md }));
const BLOCK_TAGS = /<(p|ul|ol|li|h[1-6]|table|thead|tbody|tr|th|td|blockquote|pre|hr)[\s>]/g;
const blockTags = (html: string) => [...html.matchAll(BLOCK_TAGS)].map((m) => m[1]);
const ENTITIES: Record<string, string> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#x27;": "'" };
// What the reader sees: the text without tags, buttons' labels left out (a code block's Copy), whitespace collapsed.
const visible = (html: string) =>
  html
    .replace(/<button[\s\S]*?<\/button>/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&[#a-z0-9]+;/g, (e) => ENTITIES[e] ?? e)
    // A code block's header counts its lines as they arrive.
    .replace(/\b\d+ lines?\b/g, "")
    .replace(/\s+/g, " ")
    .trim();

const DOCS = {
  prose: [
    "I'll look at the **repository layout** first, then the `README.md` and the [design docs](docs/).",
    "",
    "## What it is",
    "",
    "Caveman Code is a *desktop app* with a ~~web~~ local runtime. It has:",
    "",
    "- an Electron shell (`apps/desktop`)",
    "- a React client in **apps/web**",
    "  - nested: the transcript",
    "1. first step",
    "2. second step with `code` and **bold _mixed_ text**",
    "",
    "> A quote about snake_case_names and 2 * 3 = 6.",
    "",
    "Done.",
  ].join("\n"),
  code: [
    "Here is the flow:",
    "",
    "```ts",
    "export function title(text: string) {",
    "  return text.slice(0, 40); // `trim` **not** markdown",
    "}",
    "```",
    "",
    "And after the fence, a final line with a [link](https://example.com/a_b).",
  ].join("\n"),
  mixed: [
    "**Locating the title flow**",
    "",
    "Titles come from `generateTitle()`:",
    "1. The runtime asks a small model",
    "   ```ts",
    "   await title(text)",
    "   ```",
    "2. The web shows it",
    "",
    "### Notes",
    "Bold across a **soft",
    "break** and *nested **strong** text* end.",
    "",
    "- [x] done item",
    "- [ ] open item with ![img](a.png) inside",
  ].join("\n"),
  labels: [
    "It is the main bet.",
    "",
    "**What lives here.**",
    "- `apps/desktop`: the Electron shell",
    "- **Runtime**: one server per computer",
    "1. `pnpm dev` starts it",
  ].join("\n"),
  table: [
    "| File | Role |",
    "| --- | :--: |",
    "| `titles.ts` | makes the **title** |",
    "| `chat.ts` | calls it |",
    "",
    "That's the table.",
  ].join("\n"),
};

describe("a streaming reply never reshapes", () => {
  it.each(Object.entries(DOCS))("%s: every prefix draws as the start of the finished reply", (_name, doc) => {
    const finalHtml = render(doc, false);
    const finalTags = blockTags(finalHtml);
    const finalText = visible(finalHtml);
    for (let n = 1; n <= doc.length; n++) {
      const html = render(doc.slice(0, n), true);
      const text = visible(html);
      // No marker drawn as text that the finished reply draws as markup (a literal "**", a pipe row, a "-").
      expect(finalText.startsWith(text), `prefix ${n}: ${JSON.stringify(doc.slice(0, n))}\n  draws ${JSON.stringify(text)}`).toBe(true);
      // No block that turns into another kind (a paragraph into a list, a table or a heading).
      const tags = blockTags(html);
      expect(finalTags.slice(0, tags.length), `prefix ${n}: ${JSON.stringify(doc.slice(0, n))}`).toEqual(tags);
    }
  }, 60_000);

  it("draws the finished reply exactly as it is", () => {
    // React's own ids (a code block's useId) follow the component tree, which blocks deepen; the DOM is the same.
    const ids = (html: string) => html.replace(/_R_[0-9a-z]+_/g, "_R_");
    for (const doc of Object.values(DOCS)) expect(ids(render(doc, true))).toBe(ids(render(doc, false).replace('data-slot="response"', 'data-slot="response" data-streaming="true"')));
  });
});

describe("stableStreamingTail", () => {
  it("shows a first word at once", () => {
    expect(stableStreamingTail("Ok")).toBe("Ok");
    expect(stableStreamingTail("I'll loo")).toBe("I'll loo");
  });

  it("holds a line that is only a block marker so far", () => {
    for (const marker of ["-", "- ", "1", "1.", "##", "```ts", "|", "| --- |", ">", "**", "- `", "1. **"]) {
      expect(stableStreamingTail(`Intro\n\n${marker}`)).toBe("Intro\n\n");
    }
  });

  it("shows an open fence as the code so far, and holds what may be its closing fence", () => {
    expect(stableStreamingTail("```ts\nconst a = 1;\nconst b")).toBe("```ts\nconst a = 1;\nconst b");
    expect(stableStreamingTail("```ts\nconst a = 1;\n``")).toBe("```ts\nconst a = 1;\n");
  });

  it("holds a table until its delimiter row is whole, then grows it a row at a time", () => {
    expect(stableStreamingTail("Intro\n\n| a | b |\n| --")).toBe("Intro\n");
    expect(stableStreamingTail("| a | b |\n| --- | --- |\n| 1 | 2 |\n| 3 |")).toBe("| a | b |\n| --- | --- |\n| 1 | 2 |");
  });

  it("closes the emphasis, code and links the unfinished paragraph opened", () => {
    expect(closeInline("the **impor")).toBe("the **impor**");
    expect(closeInline("a *b **c")).toBe("a *b **c***");
    expect(closeInline("run `make te")).toBe("run `make te`");
    expect(closeInline("see **")).toBe("see ");
    expect(closeInline("see [the do")).toBe("see the do");
    expect(closeInline("see [the docs](https://exa")).toBe("see the docs");
    expect(closeInline("2 * 3 and snake_case_name")).toBe("2 * 3 and snake_case_name");
    expect(closeInline("~~old")).toBe("~~old~~");
    expect(closeInline("**done** and `x`")).toBe("**done** and `x`");
  });
});
});
