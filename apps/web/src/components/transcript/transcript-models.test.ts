import { mediaRef } from "../../state/media.ts";
import { type ToolPart } from "../../state/tool-actions.ts";
import { type ToolItem, type TranscriptItem } from "../../state/transcript-model.ts";
import { placeQuote, quoteBlock } from "./QuoteSelection.tsx";
import { chatLink } from "./links.ts";
import { logLinks } from "./log-links.ts";
import { placeOf, readPlace, rememberPlace } from "./place.ts";
import { type HeldFold, type Row } from "./rows.ts";
import { seenItems } from "./seen.ts";
import { idleFolds } from "./settled-work.ts";
import { THINKING, stepLine } from "./step-line.ts";
import { detailKey } from "./work-disclosures.ts";
import { Response } from "@caveman-app/ui/ai/response";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, test, vi } from "vitest";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("components/transcript/links", () => {
  const root = "/Users/me/state/worktrees/repo/fix-retry--e658b536";

  test("a file an answer links opens in the chat's folder, at its line", () => {
    expect(chatLink("retry.ts#L2", root)).toEqual({ kind: "file", path: "retry.ts", line: 2 });
    expect(chatLink("./src/a.ts", root)).toEqual({ kind: "file", path: "src/a.ts" });
    expect(chatLink(`${root}/src/a.ts#L5`, root)).toEqual({
      kind: "file",
      path: "src/a.ts",
      line: 5,
    });
    expect(chatLink(`file://${root}/src/a.ts`, root)).toEqual({ kind: "file", path: "src/a.ts" });
    expect(chatLink("src/a.ts:12", root)).toEqual({ kind: "file", path: "src/a.ts", line: 12 });
    expect(chatLink("src/a.ts:12:4", root)).toEqual({ kind: "file", path: "src/a.ts", line: 12 });
    expect(chatLink("src/my%20file.ts", root)).toEqual({ kind: "file", path: "src/my file.ts" });
  });

  test("folder links retain an explicit directory hint; unmarked paths are checked on open", () => {
    expect(chatLink("apps/web/src/", root)).toEqual({
      kind: "file",
      path: "apps/web/src",
      directory: true,
    });
    expect(chatLink(`file://${root}/docs/design%20notes/`, root)).toEqual({
      kind: "file",
      path: "docs/design notes",
      directory: true,
    });
    expect(chatLink("apps/web/src", root)).toEqual({ kind: "file", path: "apps/web/src" });
  });

  test("HTML output links preserve explicit temporary paths, including file URLs and escaped spaces", () => {
    for (const href of [
      "/tmp/report.html",
      "file:///tmp/report.html",
      "file://localhost/tmp/report.html",
    ]) {
      expect(chatLink(href, root)).toEqual({ kind: "file", path: "/tmp/report.html" });
    }
    expect(chatLink("/tmp/my%20report.HTML?view=1#summary", null)).toEqual({
      kind: "file",
      path: "/tmp/my report.HTML",
    });
    expect(chatLink("~/reports/chart.htm", root)).toEqual({
      kind: "file",
      path: "~/reports/chart.htm",
    });
    expect(chatLink(`${root}/report.html`, root)).toEqual({ kind: "file", path: "report.html" });
    expect(chatLink("docs/report.htm", root)).toEqual({ kind: "file", path: "docs/report.htm" });
    for (const href of [
      `${root}/report.html#L12`,
      "/tmp/report.html#L12",
      `file://${root}/report.html#L12`,
      "docs/report.htm#L12",
    ]) {
      const target = chatLink(href, root);
      expect(target).toMatchObject({ kind: "file", line: 12 });
    }
    for (const href of [
      "//host/report.html",
      "javascript:report.html",
      "../report.html",
      "data:text/html,report.html",
    ])
      expect(chatLink(href, root)).toBeNull();
  });

  test("web links, anchors and non-HTML files outside the folder are not files", () => {
    expect(chatLink("https://github.com/x/y", root)).toBeNull();
    expect(chatLink("mailto:a@b.c", root)).toBeNull();
    expect(chatLink("#user-content-fn-1", root)).toEqual({
      kind: "anchor",
      id: "user-content-fn-1",
    });
    expect(chatLink("/etc/passwd", root)).toBeNull();
    expect(chatLink(`${root}-other/a.ts`, root)).toBeNull();
    expect(chatLink("../outside.ts", root)).toBeNull();
    // `~/` is the home folder: inside the chat's folder it opens there; anywhere else, or with no folder to infer it from, it can't (T3 #20950).
    expect(chatLink("~/state/worktrees/repo/fix-retry--e658b536/src/a.ts:3", root)).toEqual({
      kind: "file",
      path: "src/a.ts",
      line: 3,
    });
    expect(chatLink("~/.claude/CLAUDE.md", root)).toBeNull();
    expect(chatLink("~/notes.md", "/work/project")).toBeNull();
    expect(chatLink("~/notes.md", null)).toBeNull();
    // A `..` that climbs out of the folder is outside it, however it starts (T3 #22853).
    expect(chatLink(`${root}/../other/notes.md`, root)).toBeNull();
    expect(chatLink(`${root}/docs/a/../b.md`, root)).toEqual({ kind: "file", path: "docs/b.md" });
    expect(chatLink("javascript:alert(1)", root)).toBeNull();
    expect(chatLink("localhost:3000", root)).toBeNull();
    expect(chatLink("", root)).toBeNull();
    // A Cloud computer has no folder path to match an absolute path against.
    expect(chatLink(`${root}/a.ts`, null)).toBeNull();
  });

  /** What an answer's markdown hands the chat once Response has rendered it: each link's href and each media source. */
  function rendered(markdown: string): { hrefs: string[]; media: string[] } {
    const media: string[] = [];
    const html = renderToStaticMarkup(
      createElement(Response, {
        hideImages: true,
        media: (src: string) => (media.push(src), null),
        children: markdown,
      }),
    );
    const hrefs = [...html.matchAll(/href="([^"]*)"/g)].map((m) => m[1]!.replaceAll("&amp;", "&"));
    return { hrefs, media };
  }

  test("a Windows file an answer links opens in the chat's folder from the href the answer renders", () => {
    const winRoot = String.raw`C:\Users\me\proj`;
    const open = (markdown: string, root: string | null = winRoot) =>
      rendered(markdown).hrefs.map((href) => chatLink(href, root));
    expect(open(String.raw`See [app.ts](C:\Users\me\proj\src\app.ts)`)).toEqual([
      { kind: "file", path: "src/app.ts" },
    ]);
    expect(open("See [app.ts](C:/Users/me/proj/src/app.ts)")).toEqual([
      { kind: "file", path: "src/app.ts" },
    ]);
    expect(open(String.raw`See [app.ts](C:\Users\me\proj\src\app.ts#L12)`)).toEqual([
      { kind: "file", path: "src/app.ts", line: 12 },
    ]);
    expect(open(String.raw`See [app.ts](C:\Users\me\proj\src\app.ts:12)`)).toEqual([
      { kind: "file", path: "src/app.ts", line: 12 },
    ]);
    expect(open(String.raw`See [notes](<C:\Users\me\proj\docs\my notes.md>)`)).toEqual([
      { kind: "file", path: "docs/my notes.md" },
    ]);
    expect(open(String.raw`See [app.ts](~\proj\src\app.ts)`)).toEqual([
      { kind: "file", path: "src/app.ts" },
    ]);
    // Windows names a folder in any case; the engine may write the drive letter either way.
    expect(open(String.raw`See [app.ts](c:\users\me\proj\src\app.ts)`)).toEqual([
      { kind: "file", path: "src/app.ts" },
    ]);
    // A folder link's closing backslash would escape markdown's `)`; as the renderer encodes one that gets through:
    expect(chatLink("C:%5CUsers%5Cme%5Cproj%5Cdocs%5C", winRoot)).toEqual({
      kind: "file",
      path: "docs",
      directory: true,
    });
    // Outside the chat's folder, climbing out of it, or with no folder to match (a Cloud computer): nothing opens.
    expect(open(String.raw`See [ini](C:\Windows\system.ini)`)).toEqual([null]);
    expect(open(String.raw`See [x](C:\Users\me\proj\..\other\x.ts)`)).toEqual([null]);
    // A name that starts with a drive is a path on that drive's own folder (`D:x.ts`), never one in the chat's.
    expect(open("See [x](./D:x.ts) and [y](src/../D:y.ts)")).toEqual([null, null]);
    expect(open(String.raw`See [app.ts](C:\Users\me\proj\src\app.ts)`, null)).toEqual([null]);
    expect(open(String.raw`See [app.ts](C:\Users\me\proj\src\app.ts)`, root)).toEqual([null]);
  });

  test("a link to a network share never opens, however the answer writes it", () => {
    // Windows reads each of these as \\attacker.example\share\…: opening one would reach out to that host.
    const shares = [
      String.raw`[notes](\\attacker.example\share\notes.ts)`,
      String.raw`[notes](\\attacker.example\share\report.html)`,
      String.raw`[notes](%5C/attacker.example/share/notes.ts)`,
      String.raw`[notes](/%5Cattacker.example%5Cshare%5Creport.html)`,
      "[notes](%2F%2Fattacker.example%2Fshare%2Fnotes.ts)",
      "[notes](./%5C%5Cattacker.example%5Cshare%5Cnotes.ts)",
      "[notes](docs/../%5C/attacker.example/share/notes.ts)",
    ];
    for (const folder of [String.raw`C:\Users\me\proj`, root, null]) {
      expect(
        shares.flatMap((markdown) =>
          rendered(markdown).hrefs.map((href) => chatLink(href, folder)),
        ),
      ).toEqual(shares.map(() => null));
    }
  });

  test("a file an answer links opens by the name its link spells, decoded once however the path is written", () => {
    const winRoot = String.raw`C:\Users\me\proj`;
    const open = (markdown: string, folder: string) =>
      rendered(markdown).hrefs.map((href) => chatLink(href, folder));
    // A file literally named "report%20final.md": its link spells the % as %25.
    expect(open(`[r](file://${root}/report%2520final.md)`, root)).toEqual([
      { kind: "file", path: "report%20final.md" },
    ]);
    expect(open(`[r](${root}/report%2520final.md)`, root)).toEqual([
      { kind: "file", path: "report%20final.md" },
    ]);
    expect(open("[r](docs/report%2520final.md)", root)).toEqual([
      { kind: "file", path: "docs/report%20final.md" },
    ]);
    expect(open(String.raw`[r](C:\Users\me\proj\report%2520final.md)`, winRoot)).toEqual([
      { kind: "file", path: "report%20final.md" },
    ]);
    expect(open(String.raw`[r](~\proj\report%2520final.md)`, winRoot)).toEqual([
      { kind: "file", path: "report%20final.md" },
    ]);
    // A space or a # in a name, in the chat's folder or the file's own.
    expect(open("[a](</Users/me/my proj/src/a.ts>)", "/Users/me/my proj")).toEqual([
      { kind: "file", path: "src/a.ts" },
    ]);
    expect(open("[a](</Users/me/proj/issue%23 12.md#L3>)", "/Users/me/proj")).toEqual([
      { kind: "file", path: "issue# 12.md", line: 3 },
    ]);
    expect(open("[a](<docs/my notes.md:12>)", root)).toEqual([
      { kind: "file", path: "docs/my notes.md", line: 12 },
    ]);
    expect(open(String.raw`[a](<C:\Users\me\proj\docs\my notes.md:12>)`, winRoot)).toEqual([
      { kind: "file", path: "docs/my notes.md", line: 12 },
    ]);
  });

  test("a file an answer links is the file its escapes name, decoded once, in a folder with a space or an accent too", () => {
    const open = (markdown: string, at: string) =>
      rendered(markdown).hrefs.map((href) => chatLink(href, at));
    expect(open("See [a](/Users/josé/proj/docs/a.pdf)", "/Users/josé/proj")).toEqual([
      { kind: "file", path: "docs/a.pdf" },
    ]);
    expect(open("See [a](</Users/me/My Repo/docs/a.pdf>)", "/Users/me/My Repo")).toEqual([
      { kind: "file", path: "docs/a.pdf" },
    ]);
    // `%25` is a `%` in the file's name, however the path is written.
    expect(open("See [a](docs/a%2541.pdf)", "/repo")).toEqual([
      { kind: "file", path: "docs/a%41.pdf" },
    ]);
    expect(open("See [a](/repo/docs/a%2541.pdf)", "/repo")).toEqual([
      { kind: "file", path: "docs/a%41.pdf" },
    ]);
    expect(open("See [a](file:///repo/docs/a%2541.pdf)", "/repo")).toEqual([
      { kind: "file", path: "docs/a%41.pdf" },
    ]);
    expect(
      open(String.raw`See [a](C:\Users\me\proj\docs\a%2541.pdf)`, String.raw`C:\Users\me\proj`),
    ).toEqual([{ kind: "file", path: "docs/a%41.pdf" }]);
    // A `#` or `?` the answer escaped is part of the name, not a line or a query.
    expect(open("See [a](docs/a%23b.md)", "/repo")).toEqual([
      { kind: "file", path: "docs/a#b.md" },
    ]);
  });

  test("audio an answer plays from a Windows path is read from that path", () => {
    expect(rendered(String.raw`![talk](C:\rec\talk.mp3)`).media.map(mediaRef)).toEqual([
      { kind: "file", path: String.raw`C:\rec\talk.mp3` },
    ]);
    expect(rendered(String.raw`![talk](<C:\rec\my talk.mp3>)`).media.map(mediaRef)).toEqual([
      { kind: "file", path: String.raw`C:\rec\my talk.mp3` },
    ]);
    expect(rendered("![talk](C:/rec/talk.mp3)").media.map(mediaRef)).toEqual([
      { kind: "file", path: "C:/rec/talk.mp3" },
    ]);
    expect(rendered("![talk](/Users/me/rec/my%20talk.mp3)").media.map(mediaRef)).toEqual([
      { kind: "file", path: "/Users/me/rec/my talk.mp3" },
    ]);
  });
});

describe("components/transcript/log-links", () => {
  // A step's log links what it names: addresses, files in the chat's folder, and HTML pages anywhere.

  const root = "/Users/me/repo";
  const links = (text: string) => logLinks(text, root).filter((p) => typeof p !== "string");

  test("a server's address links, without the punctuation or the bracket around it", () => {
    expect(links("  ➜  Local:   http://localhost:5173/")).toEqual([
      { text: "http://localhost:5173/", url: "http://localhost:5173/" },
    ]);
    expect(links("(see https://example.com/a?b=1&c=2).")).toEqual([
      { text: "https://example.com/a?b=1&c=2", url: "https://example.com/a?b=1&c=2" },
    ]);
    expect(links("https://en.wikipedia.org/wiki/Foo_(bar), next")).toEqual([
      {
        text: "https://en.wikipedia.org/wiki/Foo_(bar)",
        url: "https://en.wikipedia.org/wiki/Foo_(bar)",
      },
    ]);
  });

  test("files in the chat's folder link at their line; a stack frame's file:// path too", () => {
    expect(links("FAIL src/retry.test.ts:12:5 expected 2")).toEqual([
      { text: "src/retry.test.ts:12:5", file: { path: "src/retry.test.ts", line: 12 } },
    ]);
    expect(links("    at run (/Users/me/repo/lib/a.js:3:1)")).toEqual([
      { text: "/Users/me/repo/lib/a.js:3:1", file: { path: "lib/a.js", line: 3 } },
    ]);
    expect(links("at file:///Users/me/repo/lib/b.mjs:7:2")).toEqual([
      { text: "file:///Users/me/repo/lib/b.mjs:7:2", file: { path: "lib/b.mjs", line: 7 } },
    ]);
    // A file URL is decoded once: a name holding an encoded % ("report%20final.mjs") opens by that name.
    expect(links("at file:///Users/me/repo/lib/report%2520final.mjs:7:2")).toEqual([
      {
        text: "file:///Users/me/repo/lib/report%2520final.mjs:7:2",
        file: { path: "lib/report%20final.mjs", line: 7 },
      },
    ]);
    expect(links("wrote --out=dist/report.html.")).toEqual([
      { text: "dist/report.html", file: { path: "dist/report.html" } },
    ]);
  });

  test("an HTML page links anywhere; any other file outside the folder does not", () => {
    expect(links("Saved /tmp/proof/page.html")).toEqual([
      { text: "/tmp/proof/page.html", file: { path: "/tmp/proof/page.html" } },
    ]);
    expect(links("cat /etc/hosts.conf")).toEqual([]);
  });

  test("folders, versions, host names and bare words stay text", () => {
    expect(links("cd /Users/me/repo/src && node v20.11.1 on example.com, done.")).toEqual([]);
    expect(links("ok 3 tests (1.2s)")).toEqual([]);
  });

  test("the pieces put back together are the text", () => {
    const text = "Local: http://localhost:3000/ and src/a.ts:4.\nnext";
    expect(
      logLinks(text, root)
        .map((p) => (typeof p === "string" ? p : p.text))
        .join(""),
    ).toBe(text);
    expect(logLinks("", root)).toEqual([""]);
  });
});

describe("components/transcript/place", () => {
  const box = (top: number, bottom: number) => ({ getBoundingClientRect: () => ({ top, bottom }) });

  test("the place is the first row still in view, and how far above the view its top sits", () => {
    const view = box(100, 700);
    const rows = [
      { id: "a", el: box(-300, 40) },
      { id: "b", el: box(40, 260) },
      { id: "c", el: box(260, 500) },
    ];
    expect(readPlace(view, rows)).toEqual({ row: "b", offset: -60 });
    // A row that only reaches the top edge is out of view.
    expect(
      readPlace(view, [
        { id: "a", el: box(0, 100) },
        { id: "b", el: box(100, 300) },
      ]),
    ).toEqual({ row: "b", offset: 0 });
    expect(readPlace(view, [{ id: "a", el: box(-200, 50) }])).toBeNull();
  });

  test("a chat's place is kept until the reader follows its end again", () => {
    rememberPlace("chat-1", { row: "r7", offset: -12 });
    expect(placeOf("chat-1")).toEqual({ row: "r7", offset: -12 });
    rememberPlace("chat-1", null);
    expect(placeOf("chat-1")).toBeUndefined();
  });

  test("only the most recent chats' places are kept", () => {
    for (let i = 0; i < 101; i++) rememberPlace(`many-${i}`, { row: "r", offset: 0 });
    expect(placeOf("many-0")).toBeUndefined();
    expect(placeOf("many-100")).toBeDefined();
  });
});

describe("components/transcript/quote", () => {
  test("a quote goes in the box behind > on each line, with a blank line to write under", () => {
    expect(quoteBlock("  the retry fires at once  ")).toBe("> the retry fires at once\n\n");
    expect(quoteBlock("first line\r\n\r\nthird line")).toBe("> first line\n>\n> third line\n\n");
  });

  test("at the caret when the box has it, else at the end, always on lines of its own", () => {
    const q = "> x\n\n";
    expect(placeQuote("", null, q)).toEqual({ at: 0, insert: q });
    expect(placeQuote("why is", null, q)).toEqual({ at: 6, insert: `\n\n${q}` });
    expect(placeQuote("why is\n", null, q)).toEqual({ at: 7, insert: `\n${q}` });
    expect(placeQuote("a\n\nb", 3, q)).toEqual({ at: 3, insert: q });
  });
});

describe("components/transcript/seen", () => {
  const reply = (id: string): TranscriptItem => ({
    kind: "assistant",
    id,
    text: id,
    streaming: true,
    at: "2026-11-06T00:00:00Z",
  });

  test("a returned snapshot settles items received while away, then new output is fresh again", () => {
    const seen = seenItems();
    seen.open([reply("old")]);
    expect(seen.isNew("new")).toBe(true);
    seen.catchUp([reply("old"), reply("new")]);
    expect(seen.isNew("old")).toBe(false);
    expect(seen.isNew("new")).toBe(false);
    expect(seen.isNew("next")).toBe(true);
    seen.add("next");
    expect(seen.isNew("next")).toBe(false);
  });

  test("catch-up includes a native subagent's nested messages", () => {
    const seen = seenItems();
    seen.open([reply("old")]);
    seen.catchUp([
      {
        kind: "subagent",
        id: "agent",
        title: "Nested agent",
        workspaceId: null,
        agent: "claude-agent",
        runner: null,
        summary: null,
        status: "running",
        startedAt: "2026-11-06T00:00:00Z",
        finishedAt: null,
        items: [reply("nested")],
      },
    ]);
    expect(seen.isNew("agent")).toBe(false);
    expect(seen.isNew("nested")).toBe(false);
    expect(seen.isNew("old")).toBe(false);
  });
});

describe("components/transcript/settled-work", () => {
  const fold: Row = {
    kind: "fold",
    id: "fold:work",
    speaker: true,
    ms: 1000,
    rows: [{ kind: "work", id: "work", speaker: false, items: [] }],
  };
  const held: HeldFold[] = [{ id: "fold:work", rows: ["work"] }];
  test("only automatically held completed work is eligible to settle", () => {
    expect(idleFolds([fold], held, new Map())).toEqual(held);
    expect(idleFolds([], held, new Map())).toEqual([]);
  });

  test("opened tool output protects its turn unless its group was explicitly closed", () => {
    const thought = {
      kind: "reasoning",
      id: "step",
      text: "Reading the retry loop.",
      streaming: false,
    } as const;
    const detailed: Row = {
      ...fold,
      rows: [{ kind: "work", id: "work", speaker: false, items: [thought] }],
    };
    expect(idleFolds([detailed], held, new Map([[detailKey("step"), true]]))).toEqual([]);
    expect(
      idleFolds(
        [detailed],
        held,
        new Map([
          [detailKey("step"), true],
          ["work", false],
        ]),
      ),
    ).toEqual(held);
  });
  test("explicit turn and nested work choices survive idle completion", () => {
    expect(idleFolds([fold], held, new Map([["fold:work", true]]))).toEqual([]);
    expect(idleFolds([fold], held, new Map([["fold:work", false]]))).toEqual([]);
    expect(idleFolds([fold], held, new Map([["work", true]]))).toEqual([]);
    expect(idleFolds([fold], held, new Map([["work", false]]))).toEqual(held);
  });
});

describe("components/transcript/step-line", () => {
  // A folded running turn says the kind of work, with what it is on beside it.

  const ROOT = "/private/tmp/water";
  const tool = (
    name: string,
    verb: string,
    subject: string,
    parts: ReadonlyArray<ToolPart>,
    command: string | null = null,
  ): ToolItem => ({
    kind: "tool",
    id: `${name}-${subject}`,
    verb,
    subject,
    parts,
    command,
    status: "running",
    startedAt: "2026-11-09T22:56:30.000Z",
    finishedAt: null,
    added: null,
    removed: null,
    output: "",
    name,
    input: {},
    result: null,
    icon: "read",
  });
  const read = (path: string) => tool("Read", "Reading", path, [{ action: "read", subject: path }]);
  const reading = tool("Read", "Reading", "Read", [{ action: "read", subject: "" }]);

  test("reads, lists and searches are one kind of work, Exploring, with the file or search beside it", () => {
    expect(stepLine(read(`${ROOT}/notes/note1.md`), null, ROOT)).toEqual({
      id: "explore",
      words: "Exploring",
      icon: "search",
      detail: "note1.md",
    });
    expect(
      stepLine(
        tool(
          "command",
          "Searching for",
          "water",
          [{ action: "search", subject: "water" }],
          'grep -rn "water" .',
        ),
        null,
        ROOT,
      ),
    ).toMatchObject({ words: "Exploring", detail: "water" });
    expect(
      stepLine(
        tool(
          "command",
          "Reading git history",
          "",
          [{ action: "history", subject: "" }],
          "git log --oneline",
        ),
        null,
        ROOT,
      ),
    ).toEqual({ id: "explore", words: "Exploring", icon: "search" });
  });

  test("a command says no shell; edits and web searches say their kind", () => {
    const sleep = tool(
      "command",
      "Running",
      "sleep 4 && wc -w notes/*.md",
      [{ action: "command", subject: "sleep 4 && wc -w notes/*.md" }],
      "sleep 4 && wc -w notes/*.md",
    );
    expect(stepLine(sleep, null, ROOT)).toEqual({
      id: "run",
      words: "Running a command",
      icon: "run",
    });
    expect(
      stepLine(
        tool("Edit", "Editing", "src/a.ts", [{ action: "edit", subject: "src/a.ts" }]),
        null,
        ROOT,
      ),
    ).toEqual({ id: "edit", words: "Editing files", icon: "edit", detail: "a.ts" });
    expect(
      stepLine(
        tool("WebSearch", "Fetching", "docs", [{ action: "web", subject: "docs" }]),
        null,
        ROOT,
      ),
    ).toMatchObject({ words: "Searching the web" });
  });

  test("a step whose name has not arrived keeps the name the line shows, never a blank, but only from its own kind", () => {
    const shown = stepLine(read(`${ROOT}/notes/note1.md`), null, ROOT);
    // The next read, its file still on its way: the line stays "Exploring note1.md" until note2.md arrives.
    expect(stepLine(reading, shown, ROOT)).toEqual(shown);
    expect(stepLine(read(`${ROOT}/notes/note2.md`), shown, ROOT).detail).toBe("note2.md");
    // After "Thinking" (a real pause), or from a command, the new read says its kind alone until its file arrives.
    expect(stepLine(reading, THINKING, ROOT)).toEqual({
      id: "explore",
      words: "Exploring",
      icon: "search",
    });
    const pendingCommand = tool("command", "Running a command", "", [
      { action: "command", subject: "" },
    ]);
    expect(stepLine(pendingCommand, shown, ROOT)).toEqual({
      id: "run",
      words: "Running a command",
      icon: "run",
    });
  });

  test("web searches, apps and pictures say their own kind, never a command", () => {
    const search = tool("WebSearch", "Searching the web for", "release notes", [
      { action: "web_search", subject: "release notes" },
    ]);
    expect(stepLine(search, null, ROOT)).toEqual({
      id: "web",
      words: "Searching the web",
      icon: "web",
      detail: "release notes",
    });
    expect(
      stepLine(
        tool("WebFetch", "Fetching", "https://example.com", [
          { action: "web", subject: "https://example.com" },
        ]),
        null,
        ROOT,
      ),
    ).toMatchObject({ words: "Searching the web" });
    expect(
      stepLine(
        tool("desktop", "Using", "Safari", [{ action: "desktop_click", subject: "Safari" }]),
        null,
        ROOT,
      ),
    ).toEqual({ id: "app", words: "Using an app", icon: "browser", detail: "Safari" });
    expect(
      stepLine(
        tool("image_generation", "Generating image", "", [
          { action: "image_generation", subject: "" },
        ]),
        null,
        ROOT,
      ),
    ).toMatchObject({ words: "Generating an image" });
    expect(
      stepLine(
        tool("mcp__linear__list", "Calling", "linear", [{ action: "mcp", subject: "linear" }]),
        null,
        ROOT,
      ),
    ).toMatchObject({ words: "Using a tool" });
    expect(
      stepLine(
        tool(
          "command",
          "Checking pull request",
          "#60",
          [{ action: "pr", subject: "#60" }],
          "gh pr view 60",
        ),
        null,
        ROOT,
      ),
    ).toMatchObject({ words: "Exploring" });
    expect(
      stepLine(
        tool("command", "Committing", "", [{ action: "commit", subject: "" }], "git commit -m x"),
        null,
        ROOT,
      ),
    ).toMatchObject({ words: "Running a command" });
  });

  test("the runtime's own tools say their kind: one on other threads names the first, a preview uses an app", () => {
    const own = (icon: ToolItem["icon"], threads?: ToolItem["threads"]): ToolItem => ({
      ...tool("mcp__caveman-code__x", "Sending to", "", [
        { action: "caveman", subject: "Sent to Fix checkout" },
      ]),
      icon,
      ...(threads ? { threads } : {}),
    });
    expect(
      stepLine(own("agent", [{ thread: { title: "Fix checkout" }, text: "Go" }]), null, ROOT),
    ).toEqual({
      id: "threads",
      words: "Working with other threads",
      icon: "agent",
      detail: "Fix checkout",
    });
    expect(stepLine(own("browser"), null, ROOT)).toMatchObject({
      id: "app",
      words: "Using an app",
    });
    expect(stepLine(own("mcp"), null, ROOT)).toMatchObject({ id: "other", words: "Using a tool" });
  });
});

describe("components/transcript/transcript-models", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  describe("components/transcript/links", () => {
    const root = "/Users/me/state/worktrees/repo/fix-retry--e658b536";

    test("a file an answer links opens in the chat's folder, at its line", () => {
      expect(chatLink("retry.ts#L2", root)).toEqual({ kind: "file", path: "retry.ts", line: 2 });
      expect(chatLink("./src/a.ts", root)).toEqual({ kind: "file", path: "src/a.ts" });
      expect(chatLink(`${root}/src/a.ts#L5`, root)).toEqual({
        kind: "file",
        path: "src/a.ts",
        line: 5,
      });
      expect(chatLink(`file://${root}/src/a.ts`, root)).toEqual({ kind: "file", path: "src/a.ts" });
      expect(chatLink("src/a.ts:12", root)).toEqual({ kind: "file", path: "src/a.ts", line: 12 });
      expect(chatLink("src/a.ts:12:4", root)).toEqual({ kind: "file", path: "src/a.ts", line: 12 });
      expect(chatLink("src/my%20file.ts", root)).toEqual({ kind: "file", path: "src/my file.ts" });
    });

    test("folder links retain an explicit directory hint; unmarked paths are checked on open", () => {
      expect(chatLink("apps/web/src/", root)).toEqual({
        kind: "file",
        path: "apps/web/src",
        directory: true,
      });
      expect(chatLink(`file://${root}/docs/design%20notes/`, root)).toEqual({
        kind: "file",
        path: "docs/design notes",
        directory: true,
      });
      expect(chatLink("apps/web/src", root)).toEqual({ kind: "file", path: "apps/web/src" });
    });

    test("HTML output links preserve explicit temporary paths, including file URLs and escaped spaces", () => {
      for (const href of [
        "/tmp/report.html",
        "file:///tmp/report.html",
        "file://localhost/tmp/report.html",
      ]) {
        expect(chatLink(href, root)).toEqual({ kind: "file", path: "/tmp/report.html" });
      }
      expect(chatLink("/tmp/my%20report.HTML?view=1#summary", null)).toEqual({
        kind: "file",
        path: "/tmp/my report.HTML",
      });
      expect(chatLink("~/reports/chart.htm", root)).toEqual({
        kind: "file",
        path: "~/reports/chart.htm",
      });
      expect(chatLink(`${root}/report.html`, root)).toEqual({ kind: "file", path: "report.html" });
      expect(chatLink("docs/report.htm", root)).toEqual({ kind: "file", path: "docs/report.htm" });
      for (const href of [
        `${root}/report.html#L12`,
        "/tmp/report.html#L12",
        `file://${root}/report.html#L12`,
        "docs/report.htm#L12",
      ]) {
        const target = chatLink(href, root);
        expect(target).toMatchObject({ kind: "file", line: 12 });
      }
      for (const href of [
        "//host/report.html",
        "javascript:report.html",
        "../report.html",
        "data:text/html,report.html",
      ])
        expect(chatLink(href, root)).toBeNull();
    });

    test("web links, anchors and non-HTML files outside the folder are not files", () => {
      expect(chatLink("https://github.com/x/y", root)).toBeNull();
      expect(chatLink("mailto:a@b.c", root)).toBeNull();
      expect(chatLink("#user-content-fn-1", root)).toEqual({
        kind: "anchor",
        id: "user-content-fn-1",
      });
      expect(chatLink("/etc/passwd", root)).toBeNull();
      expect(chatLink(`${root}-other/a.ts`, root)).toBeNull();
      expect(chatLink("../outside.ts", root)).toBeNull();
      // `~/` is the home folder: inside the chat's folder it opens there; anywhere else, or with no folder to infer it from, it can't (T3 #20950).
      expect(chatLink("~/state/worktrees/repo/fix-retry--e658b536/src/a.ts:3", root)).toEqual({
        kind: "file",
        path: "src/a.ts",
        line: 3,
      });
      expect(chatLink("~/.claude/CLAUDE.md", root)).toBeNull();
      expect(chatLink("~/notes.md", "/work/project")).toBeNull();
      expect(chatLink("~/notes.md", null)).toBeNull();
      // A `..` that climbs out of the folder is outside it, however it starts (T3 #22853).
      expect(chatLink(`${root}/../other/notes.md`, root)).toBeNull();
      expect(chatLink(`${root}/docs/a/../b.md`, root)).toEqual({ kind: "file", path: "docs/b.md" });
      expect(chatLink("javascript:alert(1)", root)).toBeNull();
      expect(chatLink("localhost:3000", root)).toBeNull();
      expect(chatLink("", root)).toBeNull();
      // A Cloud computer has no folder path to match an absolute path against.
      expect(chatLink(`${root}/a.ts`, null)).toBeNull();
    });

    /** What an answer's markdown hands the chat once Response has rendered it: each link's href and each media source. */
    function rendered(markdown: string): { hrefs: string[]; media: string[] } {
      const media: string[] = [];
      const html = renderToStaticMarkup(
        createElement(Response, {
          hideImages: true,
          media: (src: string) => (media.push(src), null),
          children: markdown,
        }),
      );
      const hrefs = [...html.matchAll(/href="([^"]*)"/g)].map((m) =>
        m[1]!.replaceAll("&amp;", "&"),
      );
      return { hrefs, media };
    }

    test("a Windows file an answer links opens in the chat's folder from the href the answer renders", () => {
      const winRoot = String.raw`C:\Users\me\proj`;
      const open = (markdown: string, root: string | null = winRoot) =>
        rendered(markdown).hrefs.map((href) => chatLink(href, root));
      expect(open(String.raw`See [app.ts](C:\Users\me\proj\src\app.ts)`)).toEqual([
        { kind: "file", path: "src/app.ts" },
      ]);
      expect(open("See [app.ts](C:/Users/me/proj/src/app.ts)")).toEqual([
        { kind: "file", path: "src/app.ts" },
      ]);
      expect(open(String.raw`See [app.ts](C:\Users\me\proj\src\app.ts#L12)`)).toEqual([
        { kind: "file", path: "src/app.ts", line: 12 },
      ]);
      expect(open(String.raw`See [app.ts](C:\Users\me\proj\src\app.ts:12)`)).toEqual([
        { kind: "file", path: "src/app.ts", line: 12 },
      ]);
      expect(open(String.raw`See [notes](<C:\Users\me\proj\docs\my notes.md>)`)).toEqual([
        { kind: "file", path: "docs/my notes.md" },
      ]);
      expect(open(String.raw`See [app.ts](~\proj\src\app.ts)`)).toEqual([
        { kind: "file", path: "src/app.ts" },
      ]);
      // Windows names a folder in any case; the engine may write the drive letter either way.
      expect(open(String.raw`See [app.ts](c:\users\me\proj\src\app.ts)`)).toEqual([
        { kind: "file", path: "src/app.ts" },
      ]);
      // A folder link's closing backslash would escape markdown's `)`; as the renderer encodes one that gets through:
      expect(chatLink("C:%5CUsers%5Cme%5Cproj%5Cdocs%5C", winRoot)).toEqual({
        kind: "file",
        path: "docs",
        directory: true,
      });
      // Outside the chat's folder, climbing out of it, or with no folder to match (a Cloud computer): nothing opens.
      expect(open(String.raw`See [ini](C:\Windows\system.ini)`)).toEqual([null]);
      expect(open(String.raw`See [x](C:\Users\me\proj\..\other\x.ts)`)).toEqual([null]);
      // A name that starts with a drive is a path on that drive's own folder (`D:x.ts`), never one in the chat's.
      expect(open("See [x](./D:x.ts) and [y](src/../D:y.ts)")).toEqual([null, null]);
      expect(open(String.raw`See [app.ts](C:\Users\me\proj\src\app.ts)`, null)).toEqual([null]);
      expect(open(String.raw`See [app.ts](C:\Users\me\proj\src\app.ts)`, root)).toEqual([null]);
    });

    test("a link to a network share never opens, however the answer writes it", () => {
      // Windows reads each of these as \\attacker.example\share\…: opening one would reach out to that host.
      const shares = [
        String.raw`[notes](\\attacker.example\share\notes.ts)`,
        String.raw`[notes](\\attacker.example\share\report.html)`,
        String.raw`[notes](%5C/attacker.example/share/notes.ts)`,
        String.raw`[notes](/%5Cattacker.example%5Cshare%5Creport.html)`,
        "[notes](%2F%2Fattacker.example%2Fshare%2Fnotes.ts)",
        "[notes](./%5C%5Cattacker.example%5Cshare%5Cnotes.ts)",
        "[notes](docs/../%5C/attacker.example/share/notes.ts)",
      ];
      for (const folder of [String.raw`C:\Users\me\proj`, root, null]) {
        expect(
          shares.flatMap((markdown) =>
            rendered(markdown).hrefs.map((href) => chatLink(href, folder)),
          ),
        ).toEqual(shares.map(() => null));
      }
    });

    test("a file an answer links opens by the name its link spells, decoded once however the path is written", () => {
      const winRoot = String.raw`C:\Users\me\proj`;
      const open = (markdown: string, folder: string) =>
        rendered(markdown).hrefs.map((href) => chatLink(href, folder));
      // A file literally named "report%20final.md": its link spells the % as %25.
      expect(open(`[r](file://${root}/report%2520final.md)`, root)).toEqual([
        { kind: "file", path: "report%20final.md" },
      ]);
      expect(open(`[r](${root}/report%2520final.md)`, root)).toEqual([
        { kind: "file", path: "report%20final.md" },
      ]);
      expect(open("[r](docs/report%2520final.md)", root)).toEqual([
        { kind: "file", path: "docs/report%20final.md" },
      ]);
      expect(open(String.raw`[r](C:\Users\me\proj\report%2520final.md)`, winRoot)).toEqual([
        { kind: "file", path: "report%20final.md" },
      ]);
      expect(open(String.raw`[r](~\proj\report%2520final.md)`, winRoot)).toEqual([
        { kind: "file", path: "report%20final.md" },
      ]);
      // A space or a # in a name, in the chat's folder or the file's own.
      expect(open("[a](</Users/me/my proj/src/a.ts>)", "/Users/me/my proj")).toEqual([
        { kind: "file", path: "src/a.ts" },
      ]);
      expect(open("[a](</Users/me/proj/issue%23 12.md#L3>)", "/Users/me/proj")).toEqual([
        { kind: "file", path: "issue# 12.md", line: 3 },
      ]);
      expect(open("[a](<docs/my notes.md:12>)", root)).toEqual([
        { kind: "file", path: "docs/my notes.md", line: 12 },
      ]);
      expect(open(String.raw`[a](<C:\Users\me\proj\docs\my notes.md:12>)`, winRoot)).toEqual([
        { kind: "file", path: "docs/my notes.md", line: 12 },
      ]);
    });

    test("a file an answer links is the file its escapes name, decoded once, in a folder with a space or an accent too", () => {
      const open = (markdown: string, at: string) =>
        rendered(markdown).hrefs.map((href) => chatLink(href, at));
      expect(open("See [a](/Users/josé/proj/docs/a.pdf)", "/Users/josé/proj")).toEqual([
        { kind: "file", path: "docs/a.pdf" },
      ]);
      expect(open("See [a](</Users/me/My Repo/docs/a.pdf>)", "/Users/me/My Repo")).toEqual([
        { kind: "file", path: "docs/a.pdf" },
      ]);
      // `%25` is a `%` in the file's name, however the path is written.
      expect(open("See [a](docs/a%2541.pdf)", "/repo")).toEqual([
        { kind: "file", path: "docs/a%41.pdf" },
      ]);
      expect(open("See [a](/repo/docs/a%2541.pdf)", "/repo")).toEqual([
        { kind: "file", path: "docs/a%41.pdf" },
      ]);
      expect(open("See [a](file:///repo/docs/a%2541.pdf)", "/repo")).toEqual([
        { kind: "file", path: "docs/a%41.pdf" },
      ]);
      expect(
        open(String.raw`See [a](C:\Users\me\proj\docs\a%2541.pdf)`, String.raw`C:\Users\me\proj`),
      ).toEqual([{ kind: "file", path: "docs/a%41.pdf" }]);
      // A `#` or `?` the answer escaped is part of the name, not a line or a query.
      expect(open("See [a](docs/a%23b.md)", "/repo")).toEqual([
        { kind: "file", path: "docs/a#b.md" },
      ]);
    });

    test("audio an answer plays from a Windows path is read from that path", () => {
      expect(rendered(String.raw`![talk](C:\rec\talk.mp3)`).media.map(mediaRef)).toEqual([
        { kind: "file", path: String.raw`C:\rec\talk.mp3` },
      ]);
      expect(rendered(String.raw`![talk](<C:\rec\my talk.mp3>)`).media.map(mediaRef)).toEqual([
        { kind: "file", path: String.raw`C:\rec\my talk.mp3` },
      ]);
      expect(rendered("![talk](C:/rec/talk.mp3)").media.map(mediaRef)).toEqual([
        { kind: "file", path: "C:/rec/talk.mp3" },
      ]);
      expect(rendered("![talk](/Users/me/rec/my%20talk.mp3)").media.map(mediaRef)).toEqual([
        { kind: "file", path: "/Users/me/rec/my talk.mp3" },
      ]);
    });
  });

  describe("components/transcript/log-links", () => {
    // A step's log links what it names: addresses, files in the chat's folder, and HTML pages anywhere.

    const root = "/Users/me/repo";
    const links = (text: string) => logLinks(text, root).filter((p) => typeof p !== "string");

    test("a server's address links, without the punctuation or the bracket around it", () => {
      expect(links("  ➜  Local:   http://localhost:5173/")).toEqual([
        { text: "http://localhost:5173/", url: "http://localhost:5173/" },
      ]);
      expect(links("(see https://example.com/a?b=1&c=2).")).toEqual([
        { text: "https://example.com/a?b=1&c=2", url: "https://example.com/a?b=1&c=2" },
      ]);
      expect(links("https://en.wikipedia.org/wiki/Foo_(bar), next")).toEqual([
        {
          text: "https://en.wikipedia.org/wiki/Foo_(bar)",
          url: "https://en.wikipedia.org/wiki/Foo_(bar)",
        },
      ]);
    });

    test("files in the chat's folder link at their line; a stack frame's file:// path too", () => {
      expect(links("FAIL src/retry.test.ts:12:5 expected 2")).toEqual([
        { text: "src/retry.test.ts:12:5", file: { path: "src/retry.test.ts", line: 12 } },
      ]);
      expect(links("    at run (/Users/me/repo/lib/a.js:3:1)")).toEqual([
        { text: "/Users/me/repo/lib/a.js:3:1", file: { path: "lib/a.js", line: 3 } },
      ]);
      expect(links("at file:///Users/me/repo/lib/b.mjs:7:2")).toEqual([
        { text: "file:///Users/me/repo/lib/b.mjs:7:2", file: { path: "lib/b.mjs", line: 7 } },
      ]);
      // A file URL is decoded once: a name holding an encoded % ("report%20final.mjs") opens by that name.
      expect(links("at file:///Users/me/repo/lib/report%2520final.mjs:7:2")).toEqual([
        {
          text: "file:///Users/me/repo/lib/report%2520final.mjs:7:2",
          file: { path: "lib/report%20final.mjs", line: 7 },
        },
      ]);
      expect(links("wrote --out=dist/report.html.")).toEqual([
        { text: "dist/report.html", file: { path: "dist/report.html" } },
      ]);
    });

    test("an HTML page links anywhere; any other file outside the folder does not", () => {
      expect(links("Saved /tmp/proof/page.html")).toEqual([
        { text: "/tmp/proof/page.html", file: { path: "/tmp/proof/page.html" } },
      ]);
      expect(links("cat /etc/hosts.conf")).toEqual([]);
    });

    test("folders, versions, host names and bare words stay text", () => {
      expect(links("cd /Users/me/repo/src && node v20.11.1 on example.com, done.")).toEqual([]);
      expect(links("ok 3 tests (1.2s)")).toEqual([]);
    });

    test("the pieces put back together are the text", () => {
      const text = "Local: http://localhost:3000/ and src/a.ts:4.\nnext";
      expect(
        logLinks(text, root)
          .map((p) => (typeof p === "string" ? p : p.text))
          .join(""),
      ).toBe(text);
      expect(logLinks("", root)).toEqual([""]);
    });
  });

  describe("components/transcript/place", () => {
    const box = (top: number, bottom: number) => ({
      getBoundingClientRect: () => ({ top, bottom }),
    });

    test("the place is the first row still in view, and how far above the view its top sits", () => {
      const view = box(100, 700);
      const rows = [
        { id: "a", el: box(-300, 40) },
        { id: "b", el: box(40, 260) },
        { id: "c", el: box(260, 500) },
      ];
      expect(readPlace(view, rows)).toEqual({ row: "b", offset: -60 });
      // A row that only reaches the top edge is out of view.
      expect(
        readPlace(view, [
          { id: "a", el: box(0, 100) },
          { id: "b", el: box(100, 300) },
        ]),
      ).toEqual({ row: "b", offset: 0 });
      expect(readPlace(view, [{ id: "a", el: box(-200, 50) }])).toBeNull();
    });

    test("a chat's place is kept until the reader follows its end again", () => {
      rememberPlace("chat-1", { row: "r7", offset: -12 });
      expect(placeOf("chat-1")).toEqual({ row: "r7", offset: -12 });
      rememberPlace("chat-1", null);
      expect(placeOf("chat-1")).toBeUndefined();
    });

    test("only the most recent chats' places are kept", () => {
      for (let i = 0; i < 101; i++) rememberPlace(`many-${i}`, { row: "r", offset: 0 });
      expect(placeOf("many-0")).toBeUndefined();
      expect(placeOf("many-100")).toBeDefined();
    });
  });

  describe("components/transcript/quote", () => {
    test("a quote goes in the box behind > on each line, with a blank line to write under", () => {
      expect(quoteBlock("  the retry fires at once  ")).toBe("> the retry fires at once\n\n");
      expect(quoteBlock("first line\r\n\r\nthird line")).toBe("> first line\n>\n> third line\n\n");
    });

    test("at the caret when the box has it, else at the end, always on lines of its own", () => {
      const q = "> x\n\n";
      expect(placeQuote("", null, q)).toEqual({ at: 0, insert: q });
      expect(placeQuote("why is", null, q)).toEqual({ at: 6, insert: `\n\n${q}` });
      expect(placeQuote("why is\n", null, q)).toEqual({ at: 7, insert: `\n${q}` });
      expect(placeQuote("a\n\nb", 3, q)).toEqual({ at: 3, insert: q });
    });
  });

  describe("components/transcript/seen", () => {
    const reply = (id: string): TranscriptItem => ({
      kind: "assistant",
      id,
      text: id,
      streaming: true,
      at: "2026-11-06T00:00:00Z",
    });

    test("a returned snapshot settles items received while away, then new output is fresh again", () => {
      const seen = seenItems();
      seen.open([reply("old")]);
      expect(seen.isNew("new")).toBe(true);
      seen.catchUp([reply("old"), reply("new")]);
      expect(seen.isNew("old")).toBe(false);
      expect(seen.isNew("new")).toBe(false);
      expect(seen.isNew("next")).toBe(true);
      seen.add("next");
      expect(seen.isNew("next")).toBe(false);
    });

    test("catch-up includes a native subagent's nested messages", () => {
      const seen = seenItems();
      seen.open([reply("old")]);
      seen.catchUp([
        {
          kind: "subagent",
          id: "agent",
          title: "Nested agent",
          workspaceId: null,
          agent: "claude-agent",
          runner: null,
          summary: null,
          status: "running",
          startedAt: "2026-11-06T00:00:00Z",
          finishedAt: null,
          items: [reply("nested")],
        },
      ]);
      expect(seen.isNew("agent")).toBe(false);
      expect(seen.isNew("nested")).toBe(false);
      expect(seen.isNew("old")).toBe(false);
    });
  });

  describe("components/transcript/settled-work", () => {
    const fold: Row = {
      kind: "fold",
      id: "fold:work",
      speaker: true,
      ms: 1000,
      rows: [{ kind: "work", id: "work", speaker: false, items: [] }],
    };
    const held: HeldFold[] = [{ id: "fold:work", rows: ["work"] }];
    test("only automatically held completed work is eligible to settle", () => {
      expect(idleFolds([fold], held, new Map())).toEqual(held);
      expect(idleFolds([], held, new Map())).toEqual([]);
    });

    test("opened tool output protects its turn unless its group was explicitly closed", () => {
      const thought = {
        kind: "reasoning",
        id: "step",
        text: "Reading the retry loop.",
        streaming: false,
      } as const;
      const detailed: Row = {
        ...fold,
        rows: [{ kind: "work", id: "work", speaker: false, items: [thought] }],
      };
      expect(idleFolds([detailed], held, new Map([[detailKey("step"), true]]))).toEqual([]);
      expect(
        idleFolds(
          [detailed],
          held,
          new Map([
            [detailKey("step"), true],
            ["work", false],
          ]),
        ),
      ).toEqual(held);
    });
    test("explicit turn and nested work choices survive idle completion", () => {
      expect(idleFolds([fold], held, new Map([["fold:work", true]]))).toEqual([]);
      expect(idleFolds([fold], held, new Map([["fold:work", false]]))).toEqual([]);
      expect(idleFolds([fold], held, new Map([["work", true]]))).toEqual([]);
      expect(idleFolds([fold], held, new Map([["work", false]]))).toEqual(held);
    });
  });

  describe("components/transcript/step-line", () => {
    // A folded running turn says the kind of work, with what it is on beside it.

    const ROOT = "/private/tmp/water";
    const tool = (
      name: string,
      verb: string,
      subject: string,
      parts: ReadonlyArray<ToolPart>,
      command: string | null = null,
    ): ToolItem => ({
      kind: "tool",
      id: `${name}-${subject}`,
      verb,
      subject,
      parts,
      command,
      status: "running",
      startedAt: "2026-11-09T22:56:30.000Z",
      finishedAt: null,
      added: null,
      removed: null,
      output: "",
      name,
      input: {},
      result: null,
      icon: "read",
    });
    const read = (path: string) =>
      tool("Read", "Reading", path, [{ action: "read", subject: path }]);
    const reading = tool("Read", "Reading", "Read", [{ action: "read", subject: "" }]);

    test("reads, lists and searches are one kind of work, Exploring, with the file or search beside it", () => {
      expect(stepLine(read(`${ROOT}/notes/note1.md`), null, ROOT)).toEqual({
        id: "explore",
        words: "Exploring",
        icon: "search",
        detail: "note1.md",
      });
      expect(
        stepLine(
          tool(
            "command",
            "Searching for",
            "water",
            [{ action: "search", subject: "water" }],
            'grep -rn "water" .',
          ),
          null,
          ROOT,
        ),
      ).toMatchObject({ words: "Exploring", detail: "water" });
      expect(
        stepLine(
          tool(
            "command",
            "Reading git history",
            "",
            [{ action: "history", subject: "" }],
            "git log --oneline",
          ),
          null,
          ROOT,
        ),
      ).toEqual({ id: "explore", words: "Exploring", icon: "search" });
    });

    test("a command says no shell; edits and web searches say their kind", () => {
      const sleep = tool(
        "command",
        "Running",
        "sleep 4 && wc -w notes/*.md",
        [{ action: "command", subject: "sleep 4 && wc -w notes/*.md" }],
        "sleep 4 && wc -w notes/*.md",
      );
      expect(stepLine(sleep, null, ROOT)).toEqual({
        id: "run",
        words: "Running a command",
        icon: "run",
      });
      expect(
        stepLine(
          tool("Edit", "Editing", "src/a.ts", [{ action: "edit", subject: "src/a.ts" }]),
          null,
          ROOT,
        ),
      ).toEqual({ id: "edit", words: "Editing files", icon: "edit", detail: "a.ts" });
      expect(
        stepLine(
          tool("WebSearch", "Fetching", "docs", [{ action: "web", subject: "docs" }]),
          null,
          ROOT,
        ),
      ).toMatchObject({ words: "Searching the web" });
    });

    test("a step whose name has not arrived keeps the name the line shows, never a blank, but only from its own kind", () => {
      const shown = stepLine(read(`${ROOT}/notes/note1.md`), null, ROOT);
      // The next read, its file still on its way: the line stays "Exploring note1.md" until note2.md arrives.
      expect(stepLine(reading, shown, ROOT)).toEqual(shown);
      expect(stepLine(read(`${ROOT}/notes/note2.md`), shown, ROOT).detail).toBe("note2.md");
      // After "Thinking" (a real pause), or from a command, the new read says its kind alone until its file arrives.
      expect(stepLine(reading, THINKING, ROOT)).toEqual({
        id: "explore",
        words: "Exploring",
        icon: "search",
      });
      const pendingCommand = tool("command", "Running a command", "", [
        { action: "command", subject: "" },
      ]);
      expect(stepLine(pendingCommand, shown, ROOT)).toEqual({
        id: "run",
        words: "Running a command",
        icon: "run",
      });
    });

    test("web searches, apps and pictures say their own kind, never a command", () => {
      const search = tool("WebSearch", "Searching the web for", "release notes", [
        { action: "web_search", subject: "release notes" },
      ]);
      expect(stepLine(search, null, ROOT)).toEqual({
        id: "web",
        words: "Searching the web",
        icon: "web",
        detail: "release notes",
      });
      expect(
        stepLine(
          tool("WebFetch", "Fetching", "https://example.com", [
            { action: "web", subject: "https://example.com" },
          ]),
          null,
          ROOT,
        ),
      ).toMatchObject({ words: "Searching the web" });
      expect(
        stepLine(
          tool("desktop", "Using", "Safari", [{ action: "desktop_click", subject: "Safari" }]),
          null,
          ROOT,
        ),
      ).toEqual({ id: "app", words: "Using an app", icon: "browser", detail: "Safari" });
      expect(
        stepLine(
          tool("image_generation", "Generating image", "", [
            { action: "image_generation", subject: "" },
          ]),
          null,
          ROOT,
        ),
      ).toMatchObject({ words: "Generating an image" });
      expect(
        stepLine(
          tool("mcp__linear__list", "Calling", "linear", [{ action: "mcp", subject: "linear" }]),
          null,
          ROOT,
        ),
      ).toMatchObject({ words: "Using a tool" });
      expect(
        stepLine(
          tool(
            "command",
            "Checking pull request",
            "#60",
            [{ action: "pr", subject: "#60" }],
            "gh pr view 60",
          ),
          null,
          ROOT,
        ),
      ).toMatchObject({ words: "Exploring" });
      expect(
        stepLine(
          tool("command", "Committing", "", [{ action: "commit", subject: "" }], "git commit -m x"),
          null,
          ROOT,
        ),
      ).toMatchObject({ words: "Running a command" });
    });

    test("the runtime's own tools say their kind: one on other threads names the first, a preview uses an app", () => {
      const own = (icon: ToolItem["icon"], threads?: ToolItem["threads"]): ToolItem => ({
        ...tool("mcp__caveman-code__x", "Sending to", "", [
          { action: "caveman", subject: "Sent to Fix checkout" },
        ]),
        icon,
        ...(threads ? { threads } : {}),
      });
      expect(
        stepLine(own("agent", [{ thread: { title: "Fix checkout" }, text: "Go" }]), null, ROOT),
      ).toEqual({
        id: "threads",
        words: "Working with other threads",
        icon: "agent",
        detail: "Fix checkout",
      });
      expect(stepLine(own("browser"), null, ROOT)).toMatchObject({
        id: "app",
        words: "Using an app",
      });
      expect(stepLine(own("mcp"), null, ROOT)).toMatchObject({
        id: "other",
        words: "Using a tool",
      });
    });
  });
});
