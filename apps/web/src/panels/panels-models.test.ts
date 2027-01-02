import { chatLink } from "../components/transcript/links.ts";
import { fixedShortcuts } from "../shell/ShortcutHelp.tsx";
import { RuntimeContext, type RuntimeContextValue } from "../state/runtime.tsx";
import { builderPlace, onlyThese } from "./agents/AgentsSurface.tsx";
import { MARK, builderRow, builderState } from "./agents/states.ts";
import {
  HTML_FILE_SANDBOX,
  htmlFileDocument,
  htmlRead,
  isHtmlFile,
  type HtmlRead,
} from "./browser/htmlFile.ts";
import { watchAgentBrowser } from "./browser/watch.ts";
import { ariaChord, formatChord, matchesChord } from "./chrome.tsx";
import { answerFor, answered, failed, rangeOf, type Answer } from "./diff/answer.ts";
import {
  commentKey,
  keepComments,
  keptComments,
  reviewMessage,
  type LineComment,
  withComment,
  withoutComment,
} from "./diff/comments.ts";
import { contextRows, fileLines, gapBefore, hunksOf } from "./diff/hunks.ts";
import { diffPair, intraline } from "./diff/intraline.ts";
import { findMoves } from "./diff/moves.ts";
import {
  linesOf,
  maxLineNo,
  parsePatch,
  patchLines,
  reuseUnchanged,
  type DiffFile,
} from "./diff/parsePatch.ts";
import { patchFiles, relativeTo, toolCallDiff, toolCallPatch } from "./diff/tool-call-diff.ts";
import { scopeLabel, turnScope, turnScopes } from "./diff/turn-scope.ts";
import { CodePath, FileRefsContext, copiedPath, type FileRefActions } from "./files/FileChip.tsx";
import { codeRef, folderCandidate, touchedFile } from "./files/fileRefs.ts";
import {
  absolutePath,
  fileKind,
  fontType,
  formatBytes,
  matchIndices,
  mediaType,
  parentDirs,
  parseDelimited,
  resolveLink,
  type Entry,
  type Listing,
  typeAhead,
  visibleRows,
} from "./files/tree.ts";
import { TreeStore } from "./files/treeStore.ts";
import {
  isDirectory,
  resolveReference,
  stripRepeatedWorkspacePrefix,
} from "./files/workspaceRefs.ts";
import { asUrl } from "./launcher.tsx";
import { contain, toBox, toFrame } from "./live/fit.ts";
import {
  LIVE_MS,
  closeFloatingScreen,
  getFloatingScreen,
  isInUse,
  resetFloatingScreens,
} from "./live/float.ts";
import { browserSource, coalesce, modifiers, thumbButton, type InputEvent } from "./live/source.ts";
import { watchComputer } from "./live/watch.ts";
import { openFile } from "./openFile.ts";
import {
  activateTab,
  canMoveTabTo,
  closeTab,
  closeTabs,
  getPanel,
  getTabs,
  hostChanged,
  moveTab,
  moveTabTo,
  openSurface,
  resetPanels,
  setPanelOpen,
  setTabHost,
  setTabIdentity,
  stepAside,
  toggleSurface,
  type Tab,
  updateTab,
} from "./store.ts";
import { pressRun } from "./terminal/run.ts";
import { type Workspace } from "@caveman-app/session-protocol";
import { SessionProtocolError, type Client } from "@caveman-app/session-protocol/client";
import { MarkdownDocument } from "@caveman-app/ui/markdown/MarkdownDocument";
import { win32 } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, test, vi } from "vitest";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("panels/agents/states", () => {
  test("a delegated agent that was stopped reads Stopped once at rest, one that failed Failed, never Done", () => {
    // Stop on the lead leaves the agent's workspace idle; its lead's transcript saw the run end stopped.
    expect(builderState("idle", "stopped")).toEqual({ label: "Stopped", mark: "failed" });
    expect(builderState("idle", "failed")).toEqual({ label: "Failed", mark: "failed" });
    expect(builderState("idle", "done")).toMatchObject({ label: "Done" });
    expect(builderState("idle", undefined)).toMatchObject({ label: "Done" });
    // While it works or asks, its own state says so, whatever an earlier run ended as.
    expect(builderState("working", "failed")).toMatchObject({ label: "Working" });
    expect(builderState("needs_input", "failed")).toMatchObject({ label: "Needs input" });
    expect(builderState("failed", undefined)).toMatchObject({ label: "Failed" });
  });

  test("a builder's row reads what its lead's runtime says became of it, each state with its own label and shape", () => {
    const now = new Date("2026-11-10T20:00:00");
    const until = new Date("2026-11-10T23:08:00");
    const clock = until.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
    const rows = [
      builderRow({ status: "working", builder: { state: "working" } }, undefined, now),
      builderRow({ status: "idle", builder: { state: "done" } }, undefined, now),
      builderRow({ status: "idle", builder: { state: "merged" } }, undefined, now),
      builderRow(
        { status: "idle", builder: { state: "left_out", why: "conflicts in a.ts" } },
        undefined,
        now,
      ),
      builderRow(
        {
          status: "idle",
          builder: { state: "paused", until: until.toISOString(), plan: "Claude plan" },
        },
        undefined,
        now,
      ),
      builderRow(
        { status: "failed", builder: { state: "failed", why: "its agent stopped" } },
        undefined,
        now,
      ),
    ];
    expect(rows.map((r) => r.label)).toEqual([
      "Working",
      "Done",
      "Merged",
      "Left out: conflicts in a.ts",
      `Paused until ${clock}`,
      "Failed: its agent stopped",
    ]);
    expect(clock).toMatch(/^\d{1,2}:\d{2}\s?(AM|PM)$/);
    expect(rows[4]!.hint).toBe("Claude plan used up");
    // Never colour alone: each of the six reads in a shape of its own but working's and done's dots, which differ in label.
    const shapes = rows.map((r) =>
      MARK[r.mark]
        .split(" ")
        .filter((c) => !/^(bg|border)-(success|warning|destructive|muted-foreground)$/.test(c))
        .join(" "),
    );
    expect(new Set(shapes).size).toBe(5);
    // A paused builder whose plan named no time, and a why the runtime left out.
    expect(builderRow({ status: "idle", builder: { state: "paused" } }, undefined, now).label).toBe(
      "Paused",
    );
    expect(
      builderRow({ status: "idle", builder: { state: "left_out" } }, undefined, now).label,
    ).toBe("Left out");
    // From a runtime before the field: as it read before (a stopped run at rest reads Stopped, not Done).
    expect(builderRow({ status: "idle" }, "stopped", now)).toEqual(builderState("idle", "stopped"));
    expect(builderRow({ status: "working" }, undefined, now)).toEqual({
      label: "Working",
      mark: "working",
    });
  });

  test("the result row's click lists only the builders left out, by id where given, else by title", () => {
    const all = [
      { id: "w-1", title: "Port the settings page" },
      { id: "w-2", title: "Port the inbox" },
      { id: "w-3", title: "Port the theme" },
    ];
    expect(onlyThese(all, undefined)).toBe(all);
    expect(onlyThese(all, { ids: ["w-2"], titles: ["Port the theme"] }).map((b) => b.id)).toEqual([
      "w-2",
      "w-3",
    ]);
  });

  test("where a builder runs names Cloud or another Mac, never a Cloud computer", () => {
    const on = (computer: Workspace["computer"]) => builderPlace({ computer });
    expect(
      on({ id: "this-mac", kind: "this_mac", label: "MacBook", status: "online" }),
    ).toBeUndefined();
    expect(on({ id: "c-9", kind: "caveman_cloud", label: "acme-web", status: "online" })).toBe(
      "Cloud",
    );
    expect(on({ id: "mac-2", kind: "this_mac", label: "Studio", status: "online" })).toBe("Studio");
  });
});

describe("panels/browser/htmlFile", () => {
  beforeEach(() => {
    resetPanels();
    setTabIdentity("file", (p) => p.path);
    setTabIdentity("browser", (p) => (p.path ? `html:${p.path}` : "agent"));
  });

  test("a chat link or code chip opens an HTML browser tab, not the workspace reader", () => {
    for (const text of ["/tmp/report.html", "docs/report.htm", "~/my-report.HTML"]) {
      const link = chatLink(text, "/repo");
      expect(link?.kind).toBe("file");
      if (link?.kind !== "file") throw new Error("missing HTML link");
      const first = openFile("w", link.path);
      const chip = codeRef(text, "/repo")!;
      expect(openFile("w", chip.path)).toBe(first);
      expect(getPanel("w").tabs.find((t) => t.id === first)).toMatchObject({
        kind: "browser",
        params: { path: text, source: false },
        reveal: 1,
      });
      expect(getPanel("w").active).toBe(first);
    }
    expect(getPanel("w").tabs).toHaveLength(3);
    openFile("w", "/tmp/report.html", 12);
    expect(getPanel("w").tabs[0]?.params).toMatchObject({ source: true, line: 12 });
    openFile("w", "/tmp/report.html");
    expect(getPanel("w").tabs[0]?.params).toEqual({ path: "/tmp/report.html", source: false });
    openFile("w", "README.md", 4);
    expect(getPanel("w").tabs.at(-1)).toMatchObject({
      kind: "file",
      params: { path: "README.md", line: 4 },
    });
  });

  test("HTML classification agrees with T3's browser-file detector for HTML and source files", () => {
    // T3 browser/openFileInPreview.ts (13aa882c22), excluding its additional PDF support.
    const reference = (path: string) => /\.(?:html?|pdf)$/i.test(path.split(/[?#]/, 1)[0] ?? "");
    for (const path of [
      "report.html",
      "/tmp/REPORT.HTML",
      "a.htm",
      "foo.html.ts",
      "html",
      "a.h",
      "/tmp/image.png",
      "README.md",
      "report.html.bak",
    ]) {
      expect(isHtmlFile(path), path).toBe(reference(path));
    }
  });

  test("HTML runs without the app's origin; CSP precedes all agent markup and denies API calls", () => {
    const html = "<html><body><script>parent.document.body.remove()</script></body></html>";
    const rendered = htmlFileDocument(html);
    expect(rendered.endsWith(html)).toBe(true);
    expect(rendered.indexOf("Content-Security-Policy")).toBeLessThan(rendered.indexOf("<script>"));
    expect(rendered).toContain("connect-src 'none'");
    expect(rendered).toContain("base-uri 'none'");
    expect(rendered).toContain("form-action 'none'");
    expect(rendered).toContain("t.scrollIntoView()");
    expect(rendered).toContain("e.preventDefault()");
    expect(HTML_FILE_SANDBOX.split(" ")).toEqual(["allow-scripts", "allow-downloads"]);
  });

  test("an agent edit elsewhere or a reconnect re-reads the HTML in place: the same bytes keep the page, Reload starts over", () => {
    const page = "<h1>Report</h1><input>";
    const shown = htmlRead(htmlRead({ status: "loading" }, { read: "fresh" }), { html: page });
    expect(shown).toEqual({ status: "ready", html: page });
    // A diff.changed for src/other.ts, then a reconnect: each bumps the files version and reads the file again.
    let state: HtmlRead = shown;
    for (const _ of ["edit", "reconnect"]) {
      state = htmlRead(state, { read: "again" });
      expect(state).toBe(shown);
      state = htmlRead(state, { html: page });
      expect(state).toBe(shown);
    }
    // The agent rewrites the page itself: the preview shows the new one.
    expect(htmlRead(htmlRead(shown, { read: "again" }), { html: "<h1>Report v2</h1>" })).toEqual({
      status: "ready",
      html: "<h1>Report v2</h1>",
    });
    // Reload (and Retry) asks for a fresh page.
    expect(htmlRead(shown, { read: "fresh" })).toEqual({ status: "loading" });
  });
});

describe("panels/chord-labels", () => {
  test("a chord reads as the keyboard shows it: Mac glyphs in the Mac's order, words elsewhere", () => {
    expect(formatChord("mod+enter", true)).toBe("⌘↵");
    expect(formatChord("mod+enter", false)).toBe("Ctrl+Enter");
    expect(formatChord("mod+shift+b", true)).toBe("⇧⌘B");
    expect(formatChord("mod+shift+b", false)).toBe("Ctrl+Shift+B");
    expect(formatChord("mod+alt+]", true)).toBe("⌥⌘]");
    expect(formatChord("shift+mod+enter", true)).toBe("⇧⌘↵");
    expect(formatChord("alt+up", true)).toBe("⌥↑");
    expect(formatChord("mod++", true)).toBe("⌘+");
    expect(formatChord("ctrl+`", true)).toBe("⌃`");
    expect(formatChord("?", true)).toBe("?");
  });

  test("the shortcut list names the desktop menu's keys in the desktop app only", () => {
    const titles = (desktop: boolean) => fixedShortcuts(false, desktop).map((g) => g.title);
    expect(titles(true)).toContain("Desktop app");
    expect(titles(false)).not.toContain("Desktop app");
    const desktop = fixedShortcuts(false, true).find((g) => g.title === "Desktop app")!;
    expect(desktop.rows.map((r) => r.label)).toEqual([
      "New chat",
      "Settings",
      "Go to tab 1 to 8",
      "Go to the last tab",
      "Close the side panel's tab, the tab, then the window",
    ]);
  });
});

describe("panels/chrome-chords", () => {
  test("aria-keyshortcuts names keys the way assistive tech reads them, never with the ⌘ glyphs", () => {
    expect(ariaChord("mod+k", true)).toBe("Meta+K");
    expect(ariaChord("mod+k", false)).toBe("Control+K");
    expect(ariaChord("mod+shift+b", true)).toBe("Meta+Shift+B");
    expect(ariaChord("ctrl+`", true)).toBe("Control+`");
    expect(ariaChord("mod+alt+]", false)).toBe("Control+Alt+]");
    expect(ariaChord("mod+space", true)).toBe("Meta+Space");
    expect(ariaChord("?", true)).toBe("?");
  });

  test("off the Mac, AltGr types characters and never fires a chord; Ctrl+Alt still does", () => {
    // AltGr reports Ctrl+Alt: "~" on a German keyboard is AltGr on the key where a US one has "]".
    const press = (over: Partial<KeyboardEvent>, altGraph: boolean) =>
      ({
        key: "~",
        code: "BracketRight",
        metaKey: false,
        ctrlKey: true,
        altKey: true,
        shiftKey: false,
        getModifierState: (k: string) => altGraph && k === "AltGraph",
        ...over,
      }) as KeyboardEvent;
    expect(matchesChord(press({}, true), "mod+alt+]", false)).toBe(false);
    expect(matchesChord(press({ key: "]" }, false), "mod+alt+]", false)).toBe(true);
    // A Mac's Option is not AltGr: ⌥⌘] fires whatever the event says.
    expect(
      matchesChord(press({ ctrlKey: false, metaKey: true, key: "‘" }, true), "mod+alt+]", true),
    ).toBe(true);
  });
});

describe("panels/diff/answer", () => {
  const file = (path: string) => ({
    path,
    status: "added" as const,
    additions: 7,
    deletions: 0,
    patch: "@@ -0,0 +1 @@\n+x\n",
  });
  const all = rangeOf(undefined, undefined);
  const turn3 = rangeOf("checkpoint:2", "checkpoint:3");
  const none: Answer = { range: all, diff: null, error: null };

  test("after a scope switch the scope before's files never show under the new one's name, loading or failed", () => {
    const allChanges = answered(none, all, {
      from: "main",
      to: "WORKTREE",
      files: [file("all-only/a.ts"), file("all-only/b.ts")],
    });
    // Turn 3 picked in the scope menu: its fs.diff is out.
    expect(answerFor(allChanges, turn3)).toEqual({ range: turn3, diff: null, error: null });
    // It fails: the surface's own error with Retry, not all changes labelled Turn 3.
    expect(answerFor(failed(allChanges, turn3, "checkpoint not readable"), turn3)).toEqual({
      range: turn3,
      diff: null,
      error: "checkpoint not readable",
    });
  });

  test("a failed Refresh of the scope shown keeps its files and says why on the Refresh button", () => {
    const shown = answered(none, turn3, { from: "c2", to: "c3", files: [file("src/x.ts")] });
    const refreshed = answerFor(failed(shown, turn3, "relay closed"), turn3);
    expect(refreshed.diff).toBe(shown.diff);
    expect(refreshed.error).toBe("relay closed");
    // The next answer clears it and keeps the unchanged files' objects.
    const again = answered(refreshed, turn3, { from: "c2", to: "c3", files: [file("src/x.ts")] });
    expect(again).toEqual({ range: turn3, diff: shown.diff, error: null });
  });
});

describe("panels/diff/comments", () => {
  test("comments become one message in file and line order, each with its line's code", () => {
    const comments: LineComment[] = [
      {
        path: "webhook/retry.go",
        side: "new",
        line: 44,
        code: "  return s.now().Add(jitter(wait))",
        text: "Use the injected clock here too.",
      },
      {
        path: "docs/webhooks.md",
        side: "new",
        line: 12,
        code: "| 1 | 30 s |",
        text: " Say the cap. ",
      },
      {
        path: "webhook/retry.go",
        side: "old",
        line: 41,
        code: "return s.now().Add(wait).Truncate(time.Minute)",
        text: "Why was this here?",
      },
    ];
    expect(reviewMessage(comments)).toBe(
      [
        "Review comments on the changes:",
        "",
        "docs/webhooks.md:12\n`| 1 | 30 s |`\nSay the cap.",
        "",
        "webhook/retry.go, removed line 41\n`return s.now().Add(wait).Truncate(time.Minute)`\nWhy was this here?",
        "",
        "webhook/retry.go:44\n`return s.now().Add(jitter(wait))`\nUse the injected clock here too.",
      ].join("\n"),
    );
  });

  test("a line's key tells its side apart; comments are kept per chat until cleared", () => {
    expect(commentKey({ path: "a.ts", side: "new", line: 3 })).not.toBe(
      commentKey({ path: "a.ts", side: "old", line: 3 }),
    );
    const c: LineComment = { path: "a.ts", side: "new", line: 3, code: "x", text: "y" };
    keepComments("w1", [c]);
    expect(keptComments("w1")).toEqual([c]);
    expect(keptComments("w2")).toEqual([]);
    keepComments("w1", []);
    expect(keptComments("w1")).toEqual([]);
  });

  test("a second comment on a line keeps the first, and Remove takes away only the one beside it", () => {
    const anchor = { path: "src/a.ts", side: "new", line: 12, code: "const x = 1;" } as const;
    const first = withComment([], anchor, "rename this");
    // + on the same line again: LineNotes shows "rename this" above an empty box.
    const both = withComment(first, anchor, "and add a test");
    expect(both.map((c) => c.text)).toEqual(["rename this", "and add a test"]);
    expect(reviewMessage(both)).toBe(
      "Review comments on the changes:\n\nsrc/a.ts:12\n`const x = 1;`\nrename this\n\nsrc/a.ts:12\n`const x = 1;`\nand add a test",
    );
    expect(withoutComment(both, both[0]!).map((c) => c.text)).toEqual(["and add a test"]);
  });
});

describe("panels/diff/parsePatch", () => {
  const rows = (patch: string) => parsePatch(patch).map((l) => [l.kind, l.oldNo, l.newNo, l.text]);

  describe("parsePatch", () => {
    it("numbers lines across hunks from each header and skips the file headers", () => {
      const patch = [
        "diff --git a/x.go b/x.go",
        "index 1111111..2222222 100644",
        "--- a/x.go",
        "+++ b/x.go",
        "@@ -10,3 +10,4 @@ func A() {",
        " a",
        "-b",
        "+B",
        "+C",
        " d",
        "@@ -40,2 +41,2 @@",
        "-y",
        "+Y",
        " z",
        "",
      ].join("\n");
      expect(rows(patch)).toEqual([
        ["hunk", null, null, "@@ -10,3 +10,4 @@ func A() {"],
        ["ctx", 10, 10, "a"],
        ["del", 11, null, "b"],
        ["add", null, 11, "B"],
        ["add", null, 12, "C"],
        ["ctx", 12, 13, "d"],
        ["hunk", null, null, "@@ -40,2 +41,2 @@"],
        ["del", 40, null, "y"],
        ["add", null, 41, "Y"],
        ["ctx", 41, 42, "z"],
      ]);
    });

    it("reads added and deleted files", () => {
      expect(rows("new file mode 100644\n@@ -0,0 +1,2 @@\n+one\n+two\n")).toEqual([
        ["hunk", null, null, "@@ -0,0 +1,2 @@"],
        ["add", null, 1, "one"],
        ["add", null, 2, "two"],
      ]);
      expect(rows("deleted file mode 100644\n@@ -1,2 +0,0 @@\n-one\n-two\n")).toEqual([
        ["hunk", null, null, "@@ -1,2 +0,0 @@"],
        ["del", 1, null, "one"],
        ["del", 2, null, "two"],
      ]);
    });

    it("never counts \\ No newline, mid-hunk or at the end", () => {
      const patch =
        "@@ -1,2 +1,2 @@\n a\n-b\n\\ No newline at end of file\n+b\n\\ No newline at end of file\n";
      expect(rows(patch)).toEqual([
        ["hunk", null, null, "@@ -1,2 +1,2 @@"],
        ["ctx", 1, 1, "a"],
        ["del", 2, null, "b"],
        ["add", null, 2, "b"],
      ]);
    });

    it("keeps content that looks like a header, and blank context a tool trimmed", () => {
      expect(rows("@@ -1,3 +1,3 @@\n--- a comment\n+++ more\n\n x\n")).toEqual([
        ["hunk", null, null, "@@ -1,3 +1,3 @@"],
        ["del", 1, null, "-- a comment"],
        ["add", null, 1, "++ more"],
        ["ctx", 2, 2, ""],
        ["ctx", 3, 3, "x"],
      ]);
    });

    it("gives no rows for a binary or mode-only change, and sizes the gutter", () => {
      expect(parsePatch("Binary files a/logo.png and b/logo.png differ\n")).toEqual([]);
      expect(parsePatch("")).toEqual([]);
      expect(maxLineNo(parsePatch("@@ -98,2 +98,3 @@\n a\n+b\n c\n"))).toBe(100);
    });
  });

  describe("reuseUnchanged", () => {
    const file = (path: string, patch: string) => ({
      path,
      status: "modified" as const,
      additions: 1,
      deletions: 0,
      patch,
    });
    it("keeps unchanged file objects and the whole diff when nothing changed", () => {
      const a = file("a.go", "@@ -1 +1,2 @@\n x\n+y\n");
      const b = file("b.go", "@@ -1 +1,2 @@\n x\n+z\n");
      const prev = { from: "main", to: "WORKTREE", files: [a, b] };
      const same = reuseUnchanged(prev, {
        from: "main",
        to: "WORKTREE",
        files: [{ ...a }, { ...b }],
      });
      expect(same).toBe(prev);
      const changed = reuseUnchanged(prev, {
        from: "main",
        to: "WORKTREE",
        files: [{ ...a }, file("b.go", "@@ -1 +1,2 @@\n x\n+w\n")],
      });
      expect(changed).not.toBe(prev);
      expect(changed.files[0]).toBe(a);
      expect(changed.files[1]).not.toBe(b);
      expect(patchLines(changed.files[1]!)).toBe(3);
    });
  });
});

describe("panels/diff/review-model", () => {
  const file = (path: string, patch: string): DiffFile => ({
    path,
    status: "modified",
    additions: 0,
    deletions: 0,
    patch,
  });

  describe("hunksOf and gaps", () => {
    const f = file(
      "a.ts",
      [
        "@@ -3,3 +3,4 @@ function one",
        " a",
        "-b",
        "+b2",
        "+b3",
        " c",
        "@@ -20,2 +21,2 @@",
        " x",
        "-y",
        "+z",
        "",
      ].join("\n"),
    );

    test("reads each hunk's range, context and rows", () => {
      const [h0, h1] = hunksOf(f);
      expect(h0).toMatchObject({
        index: 0,
        oldStart: 3,
        oldCount: 3,
        newStart: 3,
        newCount: 4,
        context: "function one",
        additions: 2,
        deletions: 1,
      });
      expect(h0!.rows.map((r) => r.kind)).toEqual(["ctx", "del", "add", "add", "ctx"]);
      expect(h1).toMatchObject({ oldStart: 20, newStart: 21, additions: 1, deletions: 1 });
      expect(hunksOf(f)).toBe(hunksOf(f));
    });

    test("names the unchanged lines before, between and after hunks", () => {
      const hunks = hunksOf(f);
      expect(gapBefore(hunks, 0)).toEqual({ from: 1, to: 2, delta: 0 });
      // After the first hunk new runs one ahead: new 7..20 is old 6..19.
      expect(gapBefore(hunks, 1)).toEqual({ from: 7, to: 20, delta: 1 });
      expect(gapBefore(hunks, 2)).toEqual({ from: 23, to: null, delta: 1 });
      expect(gapBefore(hunks, 2, 30)).toEqual({ from: 23, to: 30, delta: 1 });
      expect(gapBefore(hunks, 2, 22)).toBeNull();
    });

    test("a deletion-only hunk and a new file", () => {
      const del = hunksOf(file("d.ts", "@@ -5,2 +4,0 @@\n-x\n-y\n"));
      expect(gapBefore(del, 0)).toEqual({ from: 1, to: 4, delta: 0 });
      expect(gapBefore(del, 1, 10)).toEqual({ from: 5, to: 10, delta: -2 });
      const added = hunksOf(file("n.ts", "@@ -0,0 +1,2 @@\n+a\n+b\n"));
      expect(gapBefore(added, 0)).toBeNull();
      expect(gapBefore(added, 1, 2)).toBeNull();
    });

    test("context rows carry both numbers", () => {
      expect(contextRows(["l1", "l2", "l3", "l4"], 2, 3, 1)).toEqual([
        { kind: "ctx", text: "l2", oldNo: 1, newNo: 2 },
        { kind: "ctx", text: "l3", oldNo: 2, newNo: 3 },
      ]);
      expect(fileLines("a\r\nb\n")).toEqual(["a", "b"]);
      expect(fileLines("")).toEqual([]);
    });
  });

  describe("intraline marks", () => {
    test("marks the words that changed, as one stretch", () => {
      const before = "// resolve the mode for a directory";
      const after = "// resolve a setting for a directory";
      const d = diffPair(before, after)!;
      expect(d.before.map(([s, e]) => before.slice(s, e))).toEqual(["the mode"]);
      expect(d.after.map(([s, e]) => after.slice(s, e))).toEqual(["a setting"]);
    });

    test("a rewrite is left unmarked, an indent change shows no marks", () => {
      expect(diffPair("const x = compute(a, b);", "return fetch(url).then(parse);")).toBeNull();
      expect(diffPair("  foo(bar);", "    foo(bar);")).toEqual({ before: [], after: [] });
    });

    test("pairs removed and added runs line by line", () => {
      const rows = linesOf(
        file(
          "a.ts",
          "@@ -1,3 +1,3 @@\n-let a = 1;\n-let b = 2;\n+let a = 10;\n+let b = 2; // two\n ctx\n",
        ),
      );
      const marks = intraline(rows);
      // rows[0] is the @@ header.
      // Line 2 only gained a comment: nothing of it was removed, so only its added side is marked.
      expect([...marks.keys()].sort()).toEqual([1, 3, 4]);
      expect(marks.get(1)!.map(([s, e]) => rows[1]!.text.slice(s, e))).toEqual(["1"]);
      expect(marks.get(3)!.map(([s, e]) => rows[3]!.text.slice(s, e))).toEqual(["10"]);
      expect(marks.get(4)!.map(([s, e]) => rows[4]!.text.slice(s, e))).toEqual(["// two"]);
    });
  });

  describe("moves", () => {
    test("a block removed in one file and added in another is a move both ways", () => {
      const from = file(
        "old.ts",
        "@@ -1,5 +1,1 @@\n keep\n-function moved() {\n-  const a = 1;\n-  return a + 1;\n-}\n",
      );
      const to = file(
        "new.ts",
        "@@ -1,1 +1,5 @@\n top\n+function moved() {\n+    const a = 1;\n+    return a + 1;\n+}\n",
      );
      const marks = findMoves([from, to]);
      const del = linesOf(from).filter((r) => r.kind === "del");
      const add = linesOf(to).filter((r) => r.kind === "add");
      expect(del.map((r) => marks.get(r)?.to)).toEqual(
        del.map(() => ({ path: "new.ts", line: 2, side: "new" })),
      );
      expect(add.map((r) => marks.get(r)?.to)).toEqual(
        add.map(() => ({ path: "old.ts", line: 2, side: "old" })),
      );
      expect(marks.get(del[0]!)?.first).toBe(true);
      expect(marks.get(del[1]!)?.first).toBe(false);
    });

    test("re-indenting in place is not a move, and short blocks are not either", () => {
      const indent = file(
        "a.ts",
        "@@ -1,3 +1,3 @@\n-alpha();\n-beta();\n-gamma();\n+  alpha();\n+  beta();\n+  gamma();\n",
      );
      expect(findMoves([indent]).size).toBe(0);
      const short = file(
        "b.ts",
        "@@ -1,2 +1,4 @@\n-alpha();\n-beta();\n x\n y\n+alpha();\n+beta();\n",
      );
      expect(findMoves([short]).size).toBe(0);
    });
  });
});

describe("panels/diff/tool-call-diff", () => {
  // After T3 Code's toolCallDiff tests (MIT, apps/web/src/lib/toolCallDiff.test.ts @ 441a4ebd65), read through our
  // own patch reader instead of upstream renderer.

  const added = (file: Parameters<typeof linesOf>[0]) =>
    linesOf(file)
      .filter((l) => l.kind === "add")
      .map((l) => l.text);
  const removed = (file: Parameters<typeof linesOf>[0]) =>
    linesOf(file)
      .filter((l) => l.kind === "del")
      .map((l) => l.text);

  describe("toolCallDiff", () => {
    test("a recorded hunk becomes a file without reading the repository, under its renamed path too", () => {
      for (const changes of [
        undefined,
        [{ operation: "update", old_path: "old.ts", path: "new.ts" }],
      ]) {
        const { files } = toolCallDiff({
          path: "old.ts",
          diff: "@@ -1 +1 @@\n-before\n+after\n",
          ...(changes ? { changes } : {}),
        });
        expect(files).toHaveLength(1);
        expect(files[0]!.path).toBe(changes ? "new.ts" : "old.ts");
        expect(files[0]!.status).toBe(changes ? "renamed" : "modified");
        expect(added(files[0]!)).toEqual(["after"]);
        expect(removed(files[0]!)).toEqual(["before"]);
      }
    });

    test("an added or deleted file's recorded content becomes a whole-file diff", () => {
      for (const operation of ["add", "delete"]) {
        for (const [content, ending] of [
          ["first\nsecond", ""],
          ["@@ -0,0 +1 @@\n+content", "\n"],
          ["@@ -1 +0,0 @@\n-content", "\n"],
          ["first\nsecond", "\n"],
          ["--- notes\nsecond", "\n"],
          ["diff --git notes\nsecond", "\n"],
          ["--- a/embedded.ts\n+++ b/embedded.ts\n@@ -1 +1 @@\n-before\n+after", "\n"],
          [
            "diff --git a/embedded.ts b/embedded.ts\n--- a/embedded.ts\n+++ b/embedded.ts\n@@ -1 +1 @@\n-before\n+after",
            "\n",
          ],
        ] as const) {
          const { files } = toolCallDiff({
            path: "file with spaces.ts",
            diff: `${content}${ending}`,
            changes: [{ operation, path: "file with spaces.ts" }],
          });
          expect(files).toHaveLength(1);
          const file = files[0]!;
          expect(file.path).toBe("file with spaces.ts");
          expect(file.status).toBe(operation === "add" ? "added" : "deleted");
          const lines = content.split("\n");
          expect(operation === "add" ? added(file) : removed(file)).toEqual(lines);
          expect(operation === "add" ? removed(file) : added(file)).toEqual([]);
        }
      }
    });

    test("content written without a diff stays out of the patch, empty content included", () => {
      for (const operation of ["add", "delete"]) {
        expect(
          toolCallDiff({ path: "empty.ts", diff: "", changes: [{ operation, path: "empty.ts" }] })
            .content,
        ).toEqual([
          {
            label: operation === "add" ? "Recorded content after" : "Recorded content before",
            text: "",
          },
        ]);
      }
      expect(toolCallDiff({ path: "a.ts", before: "before", after: "" })).toEqual({
        files: [],
        unreadable: null,
        content: [
          { label: "Recorded content before", text: "before" },
          { label: "Recorded content after", text: "" },
        ],
        truncated: false,
        omitted: 0,
      });
      expect(toolCallDiff({ path: "a.ts", after: "after" }).content).toEqual([
        { label: "Recorded content after", text: "after" },
      ]);
    });

    test("the transport's truncation mark comes off before content becomes a diff", () => {
      const suffix = "\n… output truncated for transport";
      const diff = toolCallDiff({
        path: "a.ts",
        diff: `first\nsecond${suffix}`,
        changes: [{ operation: "add", path: "a.ts" }],
      });
      expect(diff.truncated).toBe(true);
      expect(added(diff.files[0]!)).toEqual(["first", "second"]);
      expect(toolCallDiff({ path: "a.ts", after: `content${suffix}` })).toMatchObject({
        content: [{ label: "Recorded content after", text: "content" }],
        truncated: true,
      });
    });

    test("whole patches pass through, and text that is no patch is shown as it came", () => {
      for (const operation of ["add", "delete"]) {
        const diff = [
          "diff --git a/a.ts b/a.ts",
          `--- ${operation === "add" ? "/dev/null" : "a/a.ts"}`,
          `+++ ${operation === "add" ? "b/a.ts" : "/dev/null"}`,
          operation === "add" ? "@@ -0,0 +1 @@" : "@@ -1 +0,0 @@",
          operation === "add" ? "+content" : "-content",
          "",
        ].join("\n");
        expect(toolCallPatch({ path: "a.ts", diff, changes: [{ operation, path: "a.ts" }] })).toBe(
          diff,
        );
      }
      for (const diff of [
        undefined,
        "",
        "provider output",
        "--- a/a.ts\n+++ b/a.ts\n@@ -1 +1 @@\n-a\n+b\n",
      ]) {
        expect(toolCallPatch({ path: "a.ts", ...(diff === undefined ? {} : { diff }) })).toBe(diff);
      }
      expect(toolCallDiff({ path: "a.ts", diff: "provider output" })).toMatchObject({
        files: [],
        unreadable: "provider output",
      });
    });

    test("names the files a step changed that its patch leaves out", () => {
      const changes = [
        { operation: "update", path: "a.ts" },
        { operation: "update", path: "b.ts" },
      ];
      expect(
        toolCallDiff({
          path: "a.ts",
          diff: "--- a/a.ts\n+++ b/a.ts\n@@ -1 +1 @@\n-a\n+b\n",
          changes,
        }).omitted,
      ).toBe(1);
    });
  });

  describe("Claude Agent's recorded results", () => {
    test("an Edit's structured hunks keep their line numbers", () => {
      const result = {
        filePath: "/repo/wt/src/price.ts",
        oldString: "const price = 10;",
        newString: "const price = 12;",
        originalFile: "a\nb\nconst price = 10;\nc\n",
        structuredPatch: [
          {
            oldStart: 2,
            oldLines: 3,
            newStart: 2,
            newLines: 3,
            lines: [" b", "-const price = 10;", "+const price = 12;", " c"],
          },
        ],
        userModified: false,
        replaceAll: false,
      };
      const { files } = toolCallDiff({
        path: "/repo/wt/src/price.ts",
        diff: JSON.stringify(result),
      });
      expect(files).toHaveLength(1);
      expect(relativeTo("/repo/wt", files[0]!.path)).toBe("src/price.ts");
      expect(files[0]!.status).toBe("modified");
      expect(
        linesOf(files[0]!)
          .filter((l) => l.kind !== "hunk")
          .map((l) => [l.kind, l.oldNo, l.newNo, l.text]),
      ).toEqual([
        ["ctx", 2, 2, "b"],
        ["del", 3, null, "const price = 10;"],
        ["add", null, 3, "const price = 12;"],
        ["ctx", 4, 4, "c"],
      ]);
    });

    test("a Write that created a file shows its content added", () => {
      const { files } = toolCallDiff({
        path: "/repo/wt/notes.md",
        diff: JSON.stringify({
          type: "create",
          filePath: "/repo/wt/notes.md",
          content: "# Notes\nfirst\n",
          structuredPatch: [],
        }),
      });
      expect(files.map((f) => [f.status, f.additions, f.deletions])).toEqual([["added", 2, 0]]);
    });

    test("a result cut short in transport is shown as it came", () => {
      const cut = `${JSON.stringify({ filePath: "a.ts", structuredPatch: [] }).slice(0, 12)}\n… output truncated for transport`;
      expect(toolCallDiff({ path: "a.ts", diff: cut })).toMatchObject({
        files: [],
        truncated: true,
      });
    });
  });

  describe("patchFiles", () => {
    test("reads several files, keeping a deleted '--- ' line as content", () => {
      const files = patchFiles(
        [
          "diff --git a/src/a.ts b/src/a.ts",
          "index 1..2 100644",
          "--- a/src/a.ts",
          "+++ b/src/a.ts",
          "@@ -1,2 +1,2 @@",
          "--- a heading that was a line",
          "+new line",
          " kept",
          "diff --git a/b.md b/b.md",
          "new file mode 100644",
          "--- /dev/null",
          "+++ b/b.md",
          "@@ -0,0 +1 @@",
          "+hello",
          "\\ No newline at end of file",
          "",
        ].join("\n"),
      );
      expect(files.map((f) => [f.path, f.status, f.additions, f.deletions])).toEqual([
        ["src/a.ts", "modified", 1, 1],
        ["b.md", "added", 1, 0],
      ]);
      expect(removed(files[0]!)).toEqual(["-- a heading that was a line"]);
    });

    test("an unreadable text has no files", () => {
      expect(patchFiles("provider output")).toEqual([]);
    });
  });

  test("relativeTo names a path inside the chat's folder by its place there", () => {
    expect(relativeTo("/repo/wt", "/repo/wt/src/a.ts")).toBe("src/a.ts");
    expect(relativeTo("/repo/wt/", "/repo/wt/src/a.ts")).toBe("src/a.ts");
    expect(relativeTo("/repo/wt", "/elsewhere/a.ts")).toBe("/elsewhere/a.ts");
    expect(relativeTo(undefined, "src/a.ts")).toBe("src/a.ts");
    expect(relativeTo("/tmp/wt", "/private/tmp/wt/index.html")).toBe("index.html");
    expect(relativeTo("/private/var/wt", "/var/wt/index.html")).toBe("index.html");
  });
});

describe("panels/diff/turn-scope", () => {
  const own = (id: string) => ({ id, own: true });

  test("a turn diffs from the checkpoint the turn before ended at; the first turn from the base", () => {
    const cps = [own("c1"), own("c2"), own("c3")];
    expect(turnScope(cps, "c1")).toEqual({ turn: 1, to: "c1", latest: false });
    expect(turnScope(cps, "c2")).toEqual({ turn: 2, from: "c1", to: "c2", latest: false });
    expect(turnScope(cps, "c3")).toEqual({ turn: 3, from: "c2", to: "c3", latest: true });
    expect(scopeLabel(turnScope(cps, "c3"))).toBe("Latest turn");
    expect(scopeLabel(turnScope(cps, "c2"))).toBe("Turn 2");
    expect(scopeLabel(null)).toBe("All changes");
  });

  test("the menu lists the turns newest first", () => {
    expect(turnScopes([own("c1"), own("c2")]).map((s) => s.to)).toEqual(["c2", "c1"]);
  });

  test("a fork offers only turns whose both ends it can read", () => {
    const cps = [{ id: "src1", own: false }, { id: "src2", own: false }, own("f1"), own("f2")];
    // Copied turns name the source chat's checkpoints; the fork's first own turn started from one of them.
    expect(turnScope(cps, "src2")).toBeNull();
    expect(turnScope(cps, "f1")).toBeNull();
    expect(turnScope(cps, "f2")).toEqual({ turn: 4, from: "f1", to: "f2", latest: true });
    expect(turnScopes(cps).map((s) => s.to)).toEqual(["f2"]);
    expect(turnScope(cps, "gone")).toBeNull();
  });
});

describe("panels/files/FileChip", () => {
  // A code span in an answer: a chip with the file's mark when it names a file, else code.

  test("copied paths keep the chip's line and the computer's separators (T3 #21497, #19201)", () => {
    expect(
      copiedPath("/repo/.claude/worktrees/topic", { path: "src/main.ts", line: 12 }, false),
    ).toBe("src/main.ts:12");
    expect(
      copiedPath("/repo/.claude/worktrees/topic/", { path: "src/main.ts", line: 12 }, true),
    ).toBe("/repo/.claude/worktrees/topic/src/main.ts:12");
    expect(copiedPath("/repo", { path: "src", directory: true }, true)).toBe("/repo/src");
    expect(copiedPath("C:\\Users\\me\\repo", { path: "src/main.ts", line: 3 }, false)).toBe(
      "src\\main.ts:3",
    );
    expect(copiedPath("C:\\Users\\me\\repo\\", { path: "src/main.ts" }, true)).toBe(
      "C:\\Users\\me\\repo\\src\\main.ts",
    );
    expect(copiedPath(null, { path: "src/main.ts" }, true)).toBe("src/main.ts");
    // A host path outside the chat's folder is already whole: never joined to the folder.
    expect(copiedPath("/repo", { path: "/tmp/result.txt" }, true)).toBe("/tmp/result.txt");
    expect(copiedPath("/repo", { path: "/tmp/result.txt", line: 4 }, false)).toBe(
      "/tmp/result.txt:4",
    );
  });

  const actions: FileRefActions = {
    open: () => undefined,
    edit: null,
    editor: null,
    reveal: null,
    copy: () => undefined,
    canCopyFull: false,
    outside: () => false,
    touched: (name) => (name === "pilot.md" ? "notes/pilot.md" : null),
  };
  const render = (text: string) =>
    renderToStaticMarkup(
      createElement(
        RuntimeContext.Provider,
        {
          value: {
            client: null,
            engines: [],
            workspaces: [],
            refresh: async () => undefined,
          } as unknown as RuntimeContextValue,
        },
        createElement(
          FileRefsContext.Provider,
          { value: actions },
          createElement(CodePath, { text, root: "/repo", workspaceId: "w1" }),
        ),
      ),
    );

  test("a bare name the chat touched is a chip with its file mark; any other bare name stays code", () => {
    const chip = render("pilot.md");
    expect(chip).toContain('data-file-icon="markdown"');
    expect(chip).toContain('title="notes/pilot.md"');
    expect(render("questions.md")).toMatch(/^<code[^>]*>questions\.md<\/code>$/);
    // A path was a chip before and still is.
    expect(render("docs/plan.md")).toContain("data-file-icon");
  });
});

describe("panels/files/fileRefs", () => {
  const root = "/Users/me/repo";

  describe("codeRef", () => {
    test("explicit folder paths keep their kind, with spaces and absolute workspace paths", () => {
      expect(codeRef("src/", root)).toEqual({ path: "src", directory: true });
      expect(codeRef("docs/design notes/", root)).toEqual({
        path: "docs/design notes",
        directory: true,
      });
      expect(codeRef(`${root}/apps/web/`, root)).toEqual({ path: "apps/web", directory: true });
      expect(codeRef("./docs/../src/", root)).toEqual({ path: "src", directory: true });
      for (const invalid of [
        "../../outside/",
        "/etc/",
        "https://example.com/",
        "github.com/org/",
        "/v1/code/*/",
      ])
        expect(codeRef(invalid, root)).toBeNull();
    });

    test("ambiguous spans are candidates, not chips until a real folder is found", () => {
      for (const path of ["src", "apps/web/src", "origin/main", "docs/design notes"])
        expect(folderCandidate(path, root)).toEqual({ path });
      for (const invalid of [
        "pnpm test",
        "Effect.fail",
        "run()",
        "https://example.com",
        "../outside",
        "/etc/passwd",
        "a`b/c",
        "foo\nbar/",
      ])
        expect(folderCandidate(invalid, root), invalid).toBeNull();
      expect(codeRef("apps/web/src", root)).toBeNull();
    });
    test("paths with a slash and an extension, or a line", () => {
      expect(codeRef("docs/research/SEAMLESS_COMPUTERS_2026-10-17.md", root)).toEqual({
        path: "docs/research/SEAMLESS_COMPUTERS_2026-10-17.md",
      });
      expect(codeRef("packages/ui/src/ai/response.tsx:120", root)).toEqual({
        path: "packages/ui/src/ai/response.tsx",
        line: 120,
      });
      expect(codeRef("lifecycle.ts:12", root)).toEqual({ path: "lifecycle.ts", line: 12 });
      expect(codeRef("/Users/me/repo/CLAUDE.md", root)).toEqual({ path: "CLAUDE.md" });
      expect(codeRef(".github/workflows/ci.yml", root)).toEqual({
        path: ".github/workflows/ci.yml",
      });
      expect(codeRef("services/api/Dockerfile", root)).toEqual({ path: "services/api/Dockerfile" });
      expect(codeRef("./docs/../README.md", root)).toEqual({ path: "README.md" });
    });

    test("HTML documents are clickable even when the agent left them in a temporary folder", () => {
      for (const text of [
        "/tmp/report.html",
        "~/reports/report.htm",
        "/tmp/my report.HTML",
        "report.html",
      ]) {
        expect(codeRef(text, null), text).toEqual({ path: text });
      }
      expect(codeRef("/Users/me/repo/report.html", root)).toEqual({ path: "report.html" });
      for (const text of ["../report.html", "//host/report.html", "open /tmp/report.html"])
        expect(codeRef(text, root), text).toBeNull();
    });

    test("paths that leave the chat's folder stay code", () => {
      for (const text of [
        "/Users/someone-else/notes.md",
        "../../etc/passwd.txt",
        "/Users/me/repo/x.md:3",
      ]) {
        expect(codeRef(text, text.endsWith(":3") ? null : root), text).toBeNull();
      }
    });

    test("~/ is the home folder, never a folder named ~ in the chat's (T3 #20950)", () => {
      expect(codeRef("~/repo/src/a.ts:4", root)).toEqual({ path: "src/a.ts", line: 4 });
      for (const [text, at] of [
        ["~/.claude/CLAUDE.md", root],
        ["~/notes.md", "/work/project"],
        ["~/src/a.ts", null],
      ] as const) {
        expect(codeRef(text, at), text).toBeNull();
      }
    });

    test("a code span never opens, or looks for a folder at, a network share or another drive, however it is written", () => {
      // Windows reads each of these, decoded, as \\attacker.example\share\… or as a path on another drive. A chip reaches it when
      // clicked; a folder candidate as soon as the answer renders, when the chip asks whether it is a folder.
      const spans = [
        "%5C%5Cattacker.example%5Cshare%5Cx.ts:12",
        "%2F%2Fattacker.example%2Fshare%2Fx.ts:3",
        "./%5C%5Cattacker.example%5Cshare%5Cx.ts",
        "docs/../%5C/attacker.example/share/x.ts",
        "%5C%5Cattacker.example/share",
        "%2F%2Fattacker.example/share",
        String.raw`\\attacker.example\share\x.ts:12`,
        "//attacker.example/share/x.ts:3",
        "./D:x.ts",
        "a/../C:/x.ts:3",
      ];
      const winRoot = String.raw`C:\Users\me\repo`;
      const paths = spans
        .flatMap((text) => [codeRef(text, root), folderCandidate(text, root)])
        .flatMap((ref) => (ref ? [ref.path] : []));
      expect(
        paths.filter((path) => !win32.resolve(winRoot, path).startsWith(`${winRoot}\\`)),
      ).toEqual([]);
    });

    test("a code span opens the name it spells: nothing in it is percent-decoded", () => {
      expect(codeRef("docs/report%20final.md", root)).toEqual({ path: "docs/report%20final.md" });
      expect(codeRef("%5C%5Cattacker.example%5Cshare%5Cx.ts:12", root)).toEqual({
        path: "%5C%5Cattacker.example%5Cshare%5Cx.ts",
        line: 12,
      });
      expect(codeRef("docs/../%5C/attacker.example/share/x.ts", root)).toEqual({
        path: "%5C/attacker.example/share/x.ts",
      });
      expect(folderCandidate("%2F%2Fattacker.example/share", root)).toEqual({
        path: "%2F%2Fattacker.example/share",
      });
    });

    test("a Windows path names its folders with backslashes (T3's inline code paths)", () => {
      const win = "C:\\Users\\me\\proj";
      expect(codeRef("C:\\Users\\me\\proj\\src\\app.ts", win)).toEqual({ path: "src/app.ts" });
      expect(codeRef("c:\\users\\me\\proj\\services\\api\\Dockerfile", win)).toEqual({
        path: "services/api/Dockerfile",
      });
      expect(codeRef("C:\\Users\\me\\proj\\src\\app.ts:12", win)).toEqual({
        path: "src/app.ts",
        line: 12,
      });
      expect(codeRef("src\\components\\Button.tsx", win)).toEqual({
        path: "src/components/Button.tsx",
      });
      expect(codeRef("C:\\tmp\\report.html", win)).toEqual({ path: "C:\\tmp\\report.html" });
      // Outside the chat's folder, on a share, a Windows path on a Mac's chat, or a regex: code.
      for (const [text, at] of [
        ["C:\\Windows\\System32\\drivers\\etc\\hosts.txt", win],
        ["\\\\host\\share\\a.ts", win],
        ["\\\\host\\share\\r.html", win],
        ["C:\\Users\\me\\proj\\src\\app.ts", root],
        ["\\d+\\.ts$", root],
        ["C:\\Users\\me\\proj\\src\\", win],
      ] as const) {
        expect(codeRef(text, at), text).toBeNull();
      }
    });

    test("a regex's escapes are not Windows folders: the span stays code", () => {
      for (const text of [
        "foo\\.ts",
        "re\\.compile",
        "a\\.b\\.c",
        ".*\\.test\\.ts",
        "[a-z]+\\.json",
        "*\\.md",
        "src\\*.ts",
        '"src\\app.ts"',
      ]) {
        expect(codeRef(text, root), text).toBeNull();
      }
      // A Windows path into a dot folder, or through a route folder, is still one.
      expect(codeRef(".\\.github\\workflows\\ci.yml", root)).toEqual({
        path: ".github/workflows/ci.yml",
      });
      expect(codeRef("app\\[slug]\\page.tsx", root)).toEqual({ path: "app/[slug]/page.tsx" });
    });

    test("identifiers, refs, commands, versions and hosts stay code", () => {
      for (const text of [
        "Effect.fail",
        "LifecycleError",
        "lifecycle.ts",
        "origin/main",
        "save/automations-design-2026-10-16",
        "pnpm test",
        "glm-5.3",
        "models/qwen2.5",
        "github.com/acme/api",
        "/v1/code/*",
        ".env.local.example",
        "a`b/c.ts",
      ]) {
        expect(codeRef(text, root), text).toBeNull();
      }
    });
  });

  test("a bare file name is a file only when it names exactly one file the chat touched", () => {
    const known = ["notes/pilot.md", "recap-email.md", "a/README.md", "b/README.md"];
    expect(touchedFile("pilot.md", known)).toBe("notes/pilot.md");
    expect(touchedFile(" recap-email.md ", known)).toBe("recap-email.md");
    // Two touched files share the name: no guess.
    expect(touchedFile("README.md", known)).toBeNull();
    // Not touched, not a plain name, or no extension: code, not a file.
    expect(touchedFile("questions.md", known)).toBeNull();
    expect(touchedFile("pilot", ["pilot"])).toBeNull();
    expect(touchedFile("JSON.parse", ["JSON.parse"])).toBe("JSON.parse");
    expect(touchedFile("a b.md", ["a b.md"])).toBeNull();
  });
});

describe("panels/files/tree", () => {
  const dir = (path: string, ignored = false): Entry => ({
    name: path.split("/").pop()!,
    path,
    type: "dir",
    ...(ignored ? { ignored } : {}),
  });
  const file = (path: string): Entry => ({ name: path.split("/").pop()!, path, type: "file" });
  const FS: Record<string, Listing> = {
    "": { entries: [dir("apps"), dir("node_modules", true), file("README.md")], truncated: false },
    apps: { entries: [dir("apps/web"), file("apps/x.ts")], truncated: false },
    "apps/web": { entries: [file("apps/web/a.ts")], truncated: true },
  };

  test("visible rows: expanded, listed folders open in place; truncated and failed listings get a note", () => {
    const listings = new Map(Object.entries(FS));
    const shown = (expanded: string[], errors = new Map<string, string>()) =>
      visibleRows(listings, new Set(expanded), errors).map(
        (r) =>
          `${"  ".repeat(r.kind === "result" ? 0 : r.depth)}${r.kind === "entry" ? r.entry.name : r.kind === "note" ? `(${r.text})` : r.path}`,
      );
    expect(shown([])).toEqual(["apps", "node_modules", "README.md"]);
    expect(shown(["apps", "apps/web"])).toEqual([
      "apps",
      "  web",
      "    a.ts",
      "    (More entries not shown)",
      "  x.ts",
      "node_modules",
      "README.md",
    ]);
    // A collapsed parent hides an expanded child; a folder still loading shows nothing under it.
    expect(shown(["apps/web"])).toEqual(["apps", "node_modules", "README.md"]);
    expect(shown(["node_modules"])).toEqual(["apps", "node_modules", "README.md"]);
    expect(shown(["node_modules"], new Map([["node_modules", "EACCES"]]))).toEqual([
      "apps",
      "node_modules",
      "  (EACCES)",
      "README.md",
    ]);
    const web = visibleRows(listings, new Set(["apps"]))[1]!;
    expect(web.kind === "entry" && [web.pos, web.size, web.expanded]).toEqual([1, 2, false]);
  });

  test("reveal expands every folder above the path and lists them in order", async () => {
    const calls: string[] = [];
    const client = {
      call: async (_: string, p: { path: string }) => (
        calls.push(p.path),
        { path: p.path, ...FS[p.path]! }
      ),
    } as unknown as Client;
    const store = new TreeStore("w");
    store.reset(client);
    expect(parentDirs("apps/web/a.ts")).toEqual(["apps", "apps/web"]);
    await store.reveal("apps/web/a.ts");
    expect([...store.state.expanded]).toEqual(["apps", "apps/web"]);
    expect(calls).toEqual(["", "apps", "apps/web"]);
    expect(store.state.scrollTo).toBe("apps/web/a.ts");
    // A path that isn't listed stops waiting for its row.
    await store.reveal("apps/gone.ts");
    expect(store.state.scrollTo).toBeNull();
    // A folder reveals itself expanded; nothing is listed twice.
    store.collapseAll();
    await store.reveal("apps/web", true);
    expect([...store.state.expanded]).toEqual(["apps", "apps/web"]);
    expect(calls).toEqual(["", "apps", "apps/web"]);
  });

  test("a burst of listings renders once per frame; a request from before a reset can't clear a newer one", async () => {
    const fast = {
      call: async (_: string, p: { path: string }) => ({
        path: p.path,
        ...(FS[p.path] ?? { entries: [], truncated: false }),
      }),
    } as unknown as Client;
    const store = new TreeStore("w");
    store.reset(fast);
    let renders = 0;
    store.subscribe(() => renders++);
    await store.expandAll();
    await new Promise((r) => setTimeout(r, 40));
    expect([...store.state.expanded].sort()).toEqual(["apps", "apps/web"]); // node_modules is ignored
    expect(renders).toBe(1);

    let release: () => void = () => undefined;
    const slow = {
      call: () =>
        new Promise(
          (resolve) => (release = () => resolve({ path: "", entries: [], truncated: false })),
        ),
    } as unknown as Client;
    let calls = 0;
    const next = {
      call: () => (calls++, new Promise<never>(() => undefined)),
    } as unknown as Client;
    const s2 = new TreeStore("w2");
    s2.reset(slow);
    const old = s2.load("");
    s2.reset(next);
    void s2.load("");
    release();
    await old;
    expect(s2.state.listings.has("")).toBe(false); // the stale answer was dropped
    expect(s2.state.loading.has("")).toBe(true); // the newer request still owns the flag
    void s2.load("");
    expect(calls).toBe(1); // and its in-flight entry: no duplicate fs.list
  });

  // Deferred RPCs make the refresh race deterministic, including requests queued behind the concurrency cap.
  function deferredTree() {
    const calls: Array<{
      path: string;
      resolve: (listing: Listing) => void;
      reject: (error: Error) => void;
    }> = [];
    const store = new TreeStore("refresh");
    store.reset({
      call: (_: string, p: { path: string }) =>
        new Promise<Listing>((resolve, reject) => calls.push({ path: p.path, resolve, reject })),
    } as unknown as Client);
    return { store, calls };
  }
  const settle = async () => {
    for (let i = 0; i < 12; i++) await Promise.resolve();
  };
  const listing = (path: string): Listing => ({ entries: [file(path)], truncated: false });

  test("refresh during the initial root listing queues a fresh listing after the stale answer", async () => {
    const { store, calls } = deferredTree();
    const initial = store.load("");
    store.refresh();
    expect(calls.map((c) => c.path)).toEqual([""]); // share the pending request, then refresh
    calls[0]!.resolve(listing("old.ts"));
    await initial;
    await settle();
    expect(calls.map((c) => c.path)).toEqual(["", ""]);
    calls[1]!.resolve(listing("new.ts"));
    await settle();
    expect(store.state.listings.get("")).toEqual(listing("new.ts"));
    expect(store.state.loading.size).toBe(0);
  });

  test("refresh always requests the root, including after an initial failure", async () => {
    const { store, calls } = deferredTree();
    store.refresh();
    expect(calls.map((c) => c.path)).toEqual([""]);
    calls[0]!.reject(new Error("offline"));
    await settle();
    expect(store.state.errors.get("")).toBe("offline");
    store.refresh();
    expect(calls.map((c) => c.path)).toEqual(["", ""]);
    calls[1]!.resolve(FS[""]!);
    await settle();
    expect(store.state.listings.get("")).toEqual(FS[""]);
    expect(store.state.errors.size).toBe(0);
  });

  test("refresh includes visible pending and queued folders, but not folders hidden by a collapsed ancestor", async () => {
    const { store, calls } = deferredTree();
    // Root plus four folders: the fourth folder waits for one of the four RPC slots.
    const initial = store.load("");
    for (const d of ["apps", "apps/web", "docs", "packages"]) store.setExpanded(d, true);
    store.setExpanded("apps", false); // apps/web remains expanded but is hidden
    store.refresh();
    expect(calls.map((c) => c.path)).toEqual(["", "apps", "apps/web", "docs"]);
    for (const call of [...calls]) call.resolve(listing(`${call.path}/old.ts`));
    await initial;
    await settle();
    expect(calls.filter((c) => c.path === "apps")).toHaveLength(1);
    expect(calls.filter((c) => c.path === "apps/web")).toHaveLength(1);
    expect(calls.filter((c) => c.path === "docs")).toHaveLength(2);
    expect(calls.filter((c) => c.path === "")).toHaveLength(2);
    const packages = calls.find((c) => c.path === "packages")!;
    packages.resolve(listing("packages/old.ts"));
    await settle();
    expect(calls.filter((c) => c.path === "packages")).toHaveLength(2);
    for (const call of calls.slice(5)) call.resolve(listing(`${call.path}/new.ts`));
    await settle();
    expect(store.state.listings.get("packages")).toEqual(listing("packages/new.ts"));
    expect(store.state.listings.get("docs")).toEqual(listing("docs/new.ts"));
  });

  test("refresh preserves visible cached children, drops hidden cache, and retries visible failures", async () => {
    const { store, calls } = deferredTree();
    const initial = store.load("");
    store.setExpanded("apps", true);
    store.setExpanded("docs", true);
    store.setExpanded("hidden", true);
    calls[0]!.resolve(FS[""]!);
    calls[1]!.resolve(FS.apps!);
    calls[2]!.reject(new Error("EACCES"));
    calls[3]!.resolve(listing("hidden/old.ts"));
    await initial;
    await settle();
    store.setExpanded("hidden", false);
    store.refresh();
    expect(
      calls
        .slice(4)
        .map((c) => c.path)
        .sort(),
    ).toEqual(["", "apps", "docs"]);
    expect(store.state.listings.get("apps")).toEqual(FS.apps); // no blank frame while refreshing
    expect(store.state.listings.has("hidden")).toBe(false);
    for (const call of calls.slice(4)) call.resolve(listing(`${call.path}/new.ts`));
    await settle();
    expect(store.state.errors.has("docs")).toBe(false);
    expect(store.state.listings.get("docs")).toEqual(listing("docs/new.ts"));
  });

  test("markdown links resolve against the file's folder and stay in the workspace", () => {
    expect(resolveLink("docs/spec.md", "../README.md")).toEqual({
      kind: "file",
      path: "README.md",
    });
    expect(resolveLink("docs/spec.md", "./assets/x%20y.png")).toEqual({
      kind: "file",
      path: "docs/assets/x y.png",
    });
    expect(resolveLink("README.md", "/packages/ui/STYLE.md#L12")).toEqual({
      kind: "file",
      path: "packages/ui/STYLE.md",
      line: 12,
    });
    expect(resolveLink("docs/spec.md", "store.ts?raw=1#section")).toEqual({
      kind: "file",
      path: "docs/store.ts",
    });
    expect(resolveLink("README.md", "#the-log")).toEqual({ kind: "anchor", id: "the-log" });
    expect(resolveLink("README.md", "https://example.com/a")).toEqual({
      kind: "external",
      href: "https://example.com/a",
    });
    expect(resolveLink("README.md", "mailto:x@y.z")).toEqual({
      kind: "external",
      href: "mailto:x@y.z",
    });
    expect(resolveLink("README.md", "../secrets.txt")).toBeNull();
    for (const bad of [
      "javascript:alert(1)",
      " JavaScript:alert(1)",
      "data:text/html,x",
      "file:///etc/passwd",
      "//evil.example/x",
      "vscode://x",
    ])
      expect(resolveLink("README.md", bad)).toEqual({ kind: "blocked" });
    expect(absolutePath("/Users/me/repo/", "README.md")).toBe("/Users/me/repo/README.md");
  });

  /** What a markdown file hands the Files surface once the reader has rendered it: each link's href and each image's source. */
  function rendered(source: string): { hrefs: string[]; images: string[] } {
    const images: string[] = [];
    const html = renderToStaticMarkup(
      createElement(MarkdownDocument, { source, image: (src: string) => (images.push(src), null) }),
    );
    const hrefs = [...html.matchAll(/<a [^>]*href="([^"]*)"/g)].map((m) =>
      m[1]!.replaceAll("&amp;", "&"),
    );
    return { hrefs, images };
  }

  test("a markdown file's link or image never resolves to a network share or another drive, wherever the file sits", () => {
    // Windows reads each of these as \\attacker.example\share\…, or as a path on another drive: the image is read, and the share
    // reached, as soon as the file is previewed.
    const shares = [
      String.raw`\\attacker.example\share\x.png`,
      "%5C%5Cattacker.example%5Cshare%5Cx.png",
      "%5C/attacker.example/share/x.png",
      "%2F%2Fattacker.example%2Fshare%2Fx.png",
      "/%5C%5Cattacker.example%5Cshare%5Cx.png",
      "./%5C%5Cattacker.example%5Cshare%5Cx.png",
      "a/../%5C%5Cattacker.example%5Cshare%5Cx.png",
      "C%3A%5CUsers%5Cme%5Cx.png",
      "./D:x.png",
    ];
    const winRoot = String.raw`C:\Users\me\proj`;
    for (const [from, prefix] of [
      ["README.md", ""],
      ["docs/README.md", "../"],
    ] as const) {
      const markdown = shares
        .map((src) => `![x](${prefix}${src}) [x](${prefix}${src})`)
        .join("\n\n");
      const { hrefs, images } = rendered(markdown);
      expect(images).toHaveLength(shares.length);
      expect(hrefs).toHaveLength(shares.length);
      // Every file it opens, Windows reads inside the workspace.
      const files = [...images, ...hrefs].flatMap((href) => {
        const target = resolveLink(from, href);
        return target?.kind === "file" ? [target.path] : [];
      });
      expect(
        files.filter((file) => !win32.resolve(winRoot, file).startsWith(`${winRoot}\\`)),
      ).toEqual([]);
    }
  });

  test("a markdown file's link opens the name it spells, decoded once, and never climbs out through an encoded slash", () => {
    expect(resolveLink("docs/README.md", "report%2520final.md")).toEqual({
      kind: "file",
      path: "docs/report%20final.md",
    });
    expect(resolveLink("docs/README.md", "issue%23%2012.md#L3")).toEqual({
      kind: "file",
      path: "docs/issue# 12.md",
      line: 3,
    });
    expect(resolveLink("docs/README.md", "assets%2Fx.png")).toEqual({
      kind: "file",
      path: "docs/assets/x.png",
    });
    expect(resolveLink("docs/README.md", "..%2F..%2Fsecrets.txt")).toBeNull();
    // A malformed escape is left as written, not thrown from the click.
    expect(resolveLink("docs/README.md", "#%E0%A4%A")).toEqual({ kind: "anchor", id: "%E0%A4%A" });
    expect(resolveLink("docs/README.md", "notes.md#%E0%A4%A")).toEqual({
      kind: "file",
      path: "docs/notes.md",
    });
  });

  test("search highlights prefer the file name; type-ahead finds the next row by name", () => {
    expect(matchIndices("apps/web/src/panels/store.ts", "store")).toEqual([20, 21, 22, 23, 24]);
    expect(matchIndices("apps/web/src/panels/store.ts", "sts")).toEqual([20, 26, 27]);
    expect(matchIndices("apps/web/src/panels/store.ts", "panels store")).toEqual([
      13, 14, 15, 16, 17, 18, 20, 21, 22, 23, 24,
    ]);
    expect(matchIndices("a/b.ts", "zz")).toEqual([]);
    const rows = visibleRows(new Map(Object.entries(FS)), new Set(["apps"]));
    expect(typeAhead(rows, 0, "w")).toBe(1);
    expect(typeAhead(rows, 0, "re")).toBe(4);
    expect(typeAhead(rows, 1, "a")).toBe(0); // wraps
  });

  test("CSV: quotes, doubled quotes and newlines in fields; caps rows and columns", () => {
    expect(parseDelimited('a,b\r\n"x, y","say ""hi""\nthere"\n', ",").rows).toEqual([
      ["a", "b"],
      ["x, y", 'say "hi"\nthere'],
    ]);
    const big = parseDelimited(
      Array.from({ length: 300 }, (_, i) => `${i}\t${i}\t${i}`).join("\n"),
      "\t",
      200,
      2,
    );
    expect([big.rows.length, big.rows[0], big.moreRows, big.moreCols]).toEqual([
      200,
      ["0", "0"],
      true,
      true,
    ]);
  });

  test("the viewer plays audio and video and sets fonts; the rest stays text (T3 #21363, #21362)", () => {
    expect(["take.mp3", "a/voice.WAV", "demo.mp4", "clip.mov", "s.webm"].map(fileKind)).toEqual([
      "media",
      "media",
      "media",
      "media",
      "media",
    ]);
    expect(["Inter.ttf", "x.woff2", "y.otf"].map(fileKind)).toEqual(["font", "font", "font"]);
    expect([mediaType("demo.mp4"), mediaType("take.mp3"), fontType("x.woff2")]).toEqual([
      "video/mp4",
      "audio/mpeg",
      "font/woff2",
    ]);
    expect(["notes.md", "shot.png", "data.csv", "flow.mmd", "main.ts"].map(fileKind)).toEqual([
      "markdown",
      "image",
      "table",
      "diagram",
      "text",
    ]);
  });

  test("formatBytes picks its unit after rounding, so a size just under the next unit reads as that unit (T3's #26067)", () => {
    expect([0, 1023, 1024, 1536, 1_047_552].map(formatBytes)).toEqual([
      "0 B",
      "1023 B",
      "1 KB",
      "2 KB",
      "1023 KB",
    ]);
    expect(formatBytes(1023.6)).toBe("1 KB");
    expect(formatBytes(1_048_100)).toBe("1 MB");
    expect(formatBytes(1_048_576)).toBe("1 MB");
    expect(formatBytes(1.5 * 1024 ** 2)).toBe("1.5 MB");
    expect(formatBytes(10.2 * 1024 ** 2)).toBe("10 MB");
    expect(formatBytes(1_073_217_536)).toBe("1 GB");
    expect(formatBytes(2.5 * 1024 ** 3)).toBe("2.5 GB");
  });
});

describe("panels/files/treeStore", () => {
  const snapshot = (store: TreeStore) => store.getSnapshot();

  const listing = (path: string) => ({
    entries: [{ name: "file.ts", path: path ? `${path}/file.ts` : "file.ts", type: "file" }],
    truncated: false,
  });

  test("React reads only published snapshots while listing bursts remain available to tree operations", async () => {
    vi.useFakeTimers();
    try {
      const store = new TreeStore("burst");
      store.reset({
        call: async (_method: string, { path }: { path: string }) => listing(path),
      } as unknown as Client);
      const initial = snapshot(store);
      const notified = vi.fn();
      store.subscribe(notified);
      await store.load("");
      expect(store.state.listings.has("")).toBe(true);
      expect(snapshot(store)).toBe(initial);
      expect(initial.listings.size).toBe(0);
      expect(notified).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(16);
      const published = snapshot(store);
      expect(published).not.toBe(initial);
      expect(published.listings.has("")).toBe(true);
      expect(notified).toHaveBeenCalledTimes(1);

      await store.load("src");
      expect(snapshot(store)).toBe(published);
      expect(published.listings.has("src")).toBe(false);
      expect(published.loading.size).toBe(0);
      // An immediate user action flushes pending listings along with its own state.
      store.setQuery("file");
      expect(snapshot(store).query).toBe("file");
      expect(snapshot(store).listings.has("src")).toBe(true);
      expect(published.listings.has("src")).toBe(false);
      await vi.advanceTimersByTimeAsync(16);
      expect(notified).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  test("loading and error snapshots stay immutable through a failed listing and retry", async () => {
    vi.useFakeTimers();
    try {
      let reject: (reason: Error) => void = () => {};
      let fail = true;
      const store = new TreeStore("retry");
      store.reset({
        call: () =>
          fail
            ? new Promise((_resolve, no) => {
                reject = no;
              })
            : Promise.resolve(listing("")),
      } as unknown as Client);
      const pending = store.load("");
      await vi.advanceTimersByTimeAsync(16);
      const loading = snapshot(store);
      expect(loading.loading.has("")).toBe(true);
      reject(new Error("Listing failed"));
      await pending;
      expect(snapshot(store)).toBe(loading);
      expect(loading.loading.has("")).toBe(true);
      expect(loading.errors.size).toBe(0);

      await vi.advanceTimersByTimeAsync(16);
      const failed = snapshot(store);
      expect(failed.loading.size).toBe(0);
      expect(failed.errors.get("")).toBe("Listing failed");
      fail = false;
      await store.load("");
      expect(snapshot(store)).toBe(failed);
      expect(failed.errors.get("")).toBe("Listing failed");
      await vi.advanceTimersByTimeAsync(16);
      expect(snapshot(store).listings.has("")).toBe(true);
      expect(snapshot(store).errors.size).toBe(0);
      expect(failed.errors.get("")).toBe("Listing failed");
      expect(loading.loading.has("")).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  /** A client whose fs.list calls wait until the test settles them, in order. */
  function manualClient() {
    const calls: Array<{ path: string; settle: (paths?: ReadonlyArray<string>) => Promise<void> }> =
      [];
    let active = 0;
    let peak = 0;
    const client = {
      call: (_method: string, { path }: { path: string }) => {
        active++;
        peak = Math.max(peak, active);
        return new Promise((resolve) => {
          calls.push({
            path,
            settle: async (paths = []) => {
              active--;
              resolve({
                entries: paths.map((p) => ({
                  name: p,
                  path: p,
                  type: p.startsWith("folder") ? "dir" : "file",
                })),
                truncated: false,
              });
              // Let the store's continuations (its finally, a queued follow-up) run.
              for (let i = 0; i < 5; i++) await Promise.resolve();
            },
          });
        });
      },
    } as unknown as Client;
    return { client, calls, peak: () => peak, resetPeak: () => (peak = active) };
  }

  test("twenty overlapping refreshes list the folder three times: the first, the one in flight, one last (T3's #18421)", async () => {
    const fake = manualClient();
    const store = new TreeStore("coalesce");
    store.reset(fake.client);
    void store.load("");
    await fake.calls[0]!.settle(["a.ts"]);
    for (let i = 0; i < 20; i++) store.refresh();
    for (let i = 1; i < fake.calls.length; i++) await fake.calls[i]!.settle(["a.ts"]);
    expect(fake.calls).toHaveLength(3);
  });

  test("a refresh during the follow-up listing queues one more, and the last listing wins", async () => {
    const fake = manualClient();
    const store = new TreeStore("follow-up");
    store.reset(fake.client);
    void store.load("");
    store.refresh();
    await fake.calls[0]!.settle(["old.ts"]);
    expect(fake.calls).toHaveLength(2);
    store.refresh();
    store.refresh();
    await fake.calls[1]!.settle(["old.ts"]);
    expect(fake.calls).toHaveLength(3);
    await fake.calls[2]!.settle(["latest.ts"]);
    expect(store.state.listings.get("")?.entries.map((e) => e.path)).toEqual(["latest.ts"]);
    expect(store.state.loading.size).toBe(0);
  });

  test("callers share the follow-up and wait for the final listing", async () => {
    const fake = manualClient();
    const store = new TreeStore("shared");
    store.reset(fake.client);
    void store.load("");
    let done = false;
    const first = store.load("", true);
    const second = store.load("", true);
    expect(second).toBe(first);
    void first.then(() => (done = true));
    await fake.calls[0]!.settle();
    expect(done).toBe(false);
    await fake.calls[1]!.settle();
    expect(done).toBe(true);
  });

  test("refreshes keep the four-listing bound across folders", async () => {
    const fake = manualClient();
    const store = new TreeStore("bound");
    store.reset(fake.client);
    void store.load("");
    const folders = Array.from({ length: 8 }, (_, i) => `folder-${i}`);
    await fake.calls[0]!.settle(folders);
    for (const f of folders) store.setExpanded(f, true);
    fake.resetPeak();
    for (let i = 0; i < 3; i++) store.refresh();
    for (let i = 1; i < fake.calls.length; i++) await fake.calls[i]!.settle();
    expect(fake.peak()).toBeLessThanOrEqual(4);
  });

  test("a reset drops a queued follow-up for the old connection", async () => {
    const fake = manualClient();
    const store = new TreeStore("reset");
    store.reset(fake.client);
    void store.load("");
    store.refresh();
    const fresh = manualClient();
    store.reset(fresh.client);
    await fake.calls[0]!.settle(["stale.ts"]);
    expect(fake.calls).toHaveLength(1);
    expect(store.state.listings.has("")).toBe(false);
  });
});

describe("panels/files/workspaceRefs", () => {
  test("a repository-root path in a subfolder project drops the folder's own names (T3 #14510)", async () => {
    expect(stripRepeatedWorkspacePrefix("apps/web/src/a.ts", "/repo/apps/web")).toBe("src/a.ts");
    expect(stripRepeatedWorkspacePrefix("web/src/a.ts", "/repo/apps/web")).toBe("src/a.ts");
    expect(stripRepeatedWorkspacePrefix("Apps\\Web\\src\\a.ts", "C:\\repo\\apps\\web")).toBe(
      "src/a.ts",
    );
    for (const [path, root] of [
      ["src/a.ts", "/repo/apps/web"],
      ["/repo/apps/web/a.ts", "/repo/apps/web"],
      ["apps/web", "/repo/apps/web"],
    ] as const) {
      expect(stripRepeatedWorkspacePrefix(path, root), path).toBeNull();
    }
    const listing: Record<string, ReadonlyArray<Entry>> = {
      "apps/web/src": [],
      apps: [],
      src: [{ path: "src/a.ts", name: "a.ts", type: "file" }],
      "": [
        { path: "src", name: "src", type: "dir" },
        { path: "web", name: "web", type: "dir" },
      ],
      "web/src": [{ path: "web/src/b.ts", name: "b.ts", type: "file" }],
    };
    const call = vi.fn(async (_method: string, params: { path: string }) => ({
      entries: listing[params.path] ?? [],
      truncated: false,
    }));
    const client = { call } as unknown as Client;
    expect(
      await resolveReference(
        client,
        "w",
        { path: "apps/web/src/a.ts", line: 4 },
        [],
        "/repo/apps/web",
      ),
    ).toEqual({ path: "src/a.ts", line: 4 });
    expect(
      await resolveReference(client, "w", { path: "apps/web/src" }, [], "/repo/apps/web"),
    ).toEqual({ path: "src", directory: true });
    // The literal path wins when it is there, and nothing changes without the folder's path.
    expect(
      await resolveReference(client, "w", { path: "web/src/b.ts" }, [], "/repo/apps/web"),
    ).toEqual({ path: "web/src/b.ts" });
    expect(await resolveReference(client, "w2", { path: "apps/web/src/a.ts" }, [])).toEqual({
      path: "apps/web/src/a.ts",
    });
  });

  const entry = (path: string, type: "file" | "dir" = "dir") => ({
    path,
    name: path.split("/").at(-1)!,
    type,
  });
  const makeClient = (
    entries: ReadonlyArray<Entry> = [entry("src"), entry("README.md", "file")],
  ) => {
    const call = vi.fn(async (method: string) =>
      method === "fs.list"
        ? { entries, truncated: false }
        : { paths: ["lib/retry.ts", "src/longer/retry.ts"], truncated: false },
    );
    return { client: { call } as unknown as Client, call };
  };

  test("actual directories resolve without trailing slashes, including dotted names", async () => {
    const { client, call } = makeClient([entry("apps/web/src"), entry("apps/web/ui.v2")]);
    expect(await resolveReference(client, "w", { path: "apps/web/src" })).toEqual({
      path: "apps/web/src",
      directory: true,
    });
    expect(await resolveReference(client, "w", { path: "apps/web/ui.v2" })).toEqual({
      path: "apps/web/ui.v2",
      directory: true,
    });
    expect(call).toHaveBeenCalledTimes(1);
    expect(call).toHaveBeenCalledWith("fs.list", {
      workspace_id: "w",
      path: "apps/web",
      include_ignored: true,
    });
  });

  test("a folder hint never searches for a file with the same name", async () => {
    const { client, call } = makeClient();
    expect(await resolveReference(client, "w", { path: "src", directory: true })).toEqual({
      path: "src",
      directory: true,
    });
    expect(call).not.toHaveBeenCalled();
  });

  test("line references stay files and bare names still prefer this chat, then the shortest search match", async () => {
    const { client, call } = makeClient();
    expect(await resolveReference(client, "w", { path: "src", line: 2 }, ["app/src"])).toEqual({
      path: "app/src",
      line: 2,
    });
    expect(call).not.toHaveBeenCalled();
    expect(await resolveReference(client, "w", { path: "retry.ts", line: 12 })).toEqual({
      path: "lib/retry.ts",
      line: 12,
    });
    expect(await resolveReference(client, "w", { path: "src/retry.ts", line: 4 })).toEqual({
      path: "src/retry.ts",
      line: 4,
    });
  });

  test("concurrent code spans share listings, scopes stay separate, symlinks are not folders", async () => {
    const { client, call } = makeClient([entry("src"), { ...entry("linked"), type: "symlink" }]);
    expect(
      await Promise.all([
        isDirectory(client, "a", "src"),
        isDirectory(client, "a", "identifier"),
        isDirectory(client, "a", "linked"),
      ]),
    ).toEqual([true, false, false]);
    expect(call).toHaveBeenCalledTimes(1);
    await isDirectory(client, "b", "src");
    expect(call).toHaveBeenCalledTimes(2);
  });

  test("failed listing can retry, failed search falls back to a viewer error", async () => {
    const call = vi
      .fn()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce({ entries: [entry("src")] });
    const client = { call } as unknown as Client;
    expect(await isDirectory(client, "w", "src")).toBe(false);
    expect(await isDirectory(client, "w", "src")).toBe(true);
    call.mockRejectedValue(new Error("offline"));
    expect(await resolveReference(client, "w", { path: "missing.ts", line: 1 })).toEqual({
      path: "missing.ts",
      line: 1,
    });
  });

  test("opening a folder reveals all ancestors, clears search, expands the folder and focuses its row", async () => {
    const call = vi.fn(async (_method: string, { path }: { path: string }) => ({
      entries:
        path === ""
          ? [entry("apps")]
          : path === "apps"
            ? [entry("apps/web")]
            : path === "apps/web"
              ? [entry("apps/web/src")]
              : [entry("apps/web/src/main.ts", "file")],
      truncated: false,
    }));
    const store = new TreeStore("w");
    store.reset({ call } as unknown as Client);
    store.setQuery("old search");
    await store.reveal("apps/web/src", true);
    expect([...store.state.expanded]).toEqual(["apps", "apps/web", "apps/web/src"]);
    expect(store.state.query).toBe("");
    expect(store.state.scrollTo).toBe("apps/web/src");
    expect(call).toHaveBeenCalledTimes(4);
  });
});

describe("panels/launcher", () => {
  test("asUrl: addresses become URLs, file names stay files in the launcher", () => {
    expect(asUrl("localhost:3000/x")).toBe("http://localhost:3000/x");
    expect(asUrl("app.localhost:3000")).toBe("http://app.localhost:3000");
    expect(asUrl(":5173")).toBe("http://localhost:5173");
    expect(asUrl("192.168.1.5:8080")).toBe("http://192.168.1.5:8080");
    expect(asUrl("bbc.co.uk")).toBe("https://bbc.co.uk");
    expect(asUrl("https://a.b/c")).toBe("https://a.b/c");
    for (const file of ["main.go", "README.md", "build.sh", "lib.so", "a b.com", "foo.test"])
      expect(asUrl(file)).toBeNull();
    expect(asUrl("foo.test", true)).toBe("https://foo.test");
    expect(asUrl("javascript:alert(1)", true)).toBeNull();
  });
});

describe("panels/live/live", () => {
  const frame = { width: 1280, height: 800 };

  test("a wide box letterboxes left and right; points map to frame pixels and back", () => {
    const box = { width: 1000, height: 400 }; // frame drawn 640x400 at x=180
    expect(contain(box, frame)).toEqual({ x: 180, y: 0, scale: 0.5 });
    expect(toFrame({ x: 180, y: 0 }, box, frame)).toEqual({ x: 0, y: 0 });
    expect(toFrame({ x: 500, y: 200 }, box, frame)).toEqual({ x: 640, y: 400 });
    expect(toFrame({ x: 820, y: 400 }, box, frame)).toEqual({ x: 1280, y: 800 });
    expect(toBox({ x: 640, y: 400 }, box, frame)).toEqual({ x: 500, y: 200 });
    // In the bars: nothing, unless a drag that left the frame is clamped to its edge.
    expect(toFrame({ x: 100, y: 200 }, box, frame)).toBeNull();
    expect(toFrame({ x: 100, y: 200 }, box, frame, "center", true)).toEqual({ x: 0, y: 400 });
  });

  test("a tall box letterboxes top and bottom; round trips are exact", () => {
    const box = { width: 320, height: 600 }; // frame drawn 320x200 at y=200
    expect(contain(box, frame)).toEqual({ x: 0, y: 200, scale: 0.25 });
    const p = { x: 977, y: 313 };
    expect(toFrame(toBox(p, box, frame), box, frame)).toEqual(p);
    expect(toFrame({ x: 10, y: 150 }, box, frame)).toBeNull();
    expect(toFrame({ x: 10, y: 10 }, box, { width: 0, height: 0 })).toBeNull();
  });

  test("a page pinned to the top letterboxes below it only", () => {
    const box = { width: 320, height: 600 };
    expect(contain(box, frame, "top")).toEqual({ x: 0, y: 0, scale: 0.25 });
    expect(toFrame({ x: 160, y: 100 }, box, frame, "top")).toEqual({ x: 640, y: 400 });
    expect(toBox({ x: 640, y: 400 }, box, frame, "top")).toEqual({ x: 160, y: 100 });
    expect(toFrame({ x: 160, y: 300 }, box, frame, "top")).toBeNull();
  });

  test("modifiers are the CDP bitmask", () => {
    const none = { altKey: false, ctrlKey: false, metaKey: false, shiftKey: false };
    expect(modifiers(none)).toBe(0);
    expect(modifiers({ ...none, altKey: true })).toBe(1);
    expect(modifiers({ ...none, ctrlKey: true })).toBe(2);
    expect(modifiers({ ...none, metaKey: true })).toBe(4);
    expect(modifiers({ ...none, shiftKey: true })).toBe(8);
    expect(modifiers({ altKey: true, ctrlKey: true, metaKey: true, shiftKey: true })).toBe(15);
  });

  test("a frame's batch keeps order, collapses runs of moves and sums runs of wheels", () => {
    const q: InputEvent[] = [];
    const move = (x: number, mods = 0): InputEvent => ({
      type: "pointer",
      action: "move",
      x,
      y: 1,
      modifiers: mods,
    });
    for (const e of [move(1), move(2), move(3)]) coalesce(q, e);
    expect(q).toEqual([move(3)]);
    coalesce(q, { type: "pointer", action: "down", x: 3, y: 1, button: "left", modifiers: 0 });
    coalesce(q, move(4));
    coalesce(q, move(5, 8)); // shift changed: a new move, not a replacement
    coalesce(q, { type: "wheel", x: 5, y: 1, dx: 0, dy: 10, modifiers: 0 });
    coalesce(q, { type: "wheel", x: 6, y: 2, dx: 2, dy: 30, modifiers: 0 });
    coalesce(q, { type: "key", action: "down", key: "a", code: "KeyA", modifiers: 0 });
    coalesce(q, { type: "wheel", x: 6, y: 2, dx: 0, dy: 5, modifiers: 0 });
    expect(q).toEqual([
      move(3),
      { type: "pointer", action: "down", x: 3, y: 1, button: "left", modifiers: 0 },
      move(4),
      move(5, 8),
      { type: "wheel", x: 6, y: 2, dx: 2, dy: 40, modifiers: 0 },
      { type: "key", action: "down", key: "a", code: "KeyA", modifiers: 0 },
      { type: "wheel", x: 6, y: 2, dx: 0, dy: 5, modifiers: 0 },
    ]);
  });

  test("a refused input batch means control moved elsewhere; other failures don't", async () => {
    const raf = globalThis.requestAnimationFrame;
    globalThis.requestAnimationFrame = (cb: FrameRequestCallback) =>
      Number(setTimeout(() => cb(0), 0));
    try {
      for (const [reason, lost] of [
        ["user_in_control", 1],
        ["forbidden", 1],
        ["internal", 0],
      ] as const) {
        const batches: unknown[] = [];
        const client = {
          on: () => () => undefined,
          call: (_method: string, params: { events: unknown[] }) => {
            batches.push(params.events);
            return Promise.reject(
              new SessionProtocolError({ code: -32013, message: "no", data: { reason } }),
            );
          },
        } as unknown as Client;
        let losses = 0;
        const source = browserSource(client, "w1");
        source.onControlLost(() => losses++);
        source.input(
          { type: "key", action: "down", key: "a", code: "KeyA", modifiers: 0 },
          { type: "key", action: "up", key: "a", code: "KeyA", modifiers: 0 },
        );
        await new Promise((r) => setTimeout(r, 5));
        expect(batches).toHaveLength(1);
        expect(losses).toBe(lost);
      }
    } finally {
      globalThis.requestAnimationFrame = raf;
    }
  });

  test("views of one screen share its stream: the fastest rate wins, and only the last to stop ends it", async () => {
    const calls: Array<{ enabled: boolean; max_fps?: number }> = [];
    const client = {
      on: () => () => undefined,
      call: (_method: string, params: { enabled: boolean; max_fps?: number }) => {
        calls.push({
          enabled: params.enabled,
          ...(params.max_fps === undefined ? {} : { max_fps: params.max_fps }),
        });
        return Promise.resolve({});
      },
    } as unknown as Client;
    const source = browserSource(client, "shared");
    const panel = {};
    const float = {};
    expect(await source.start(panel, 10)).toBe("live");
    await source.start(float, 2);
    expect(calls.map((c) => c.max_fps)).toEqual([10, 10]);
    await source.start(float, 30);
    source.stop(panel);
    expect(calls.slice(2)).toEqual([
      { enabled: true, max_fps: 30 },
      { enabled: true, max_fps: 30 },
    ]);
    source.stop(panel);
    expect(calls).toHaveLength(4);
    source.stop(float);
    expect(calls.at(-1)).toEqual({ enabled: false });
  });

  test("a mouse's thumb buttons are Back and Forward; the others are not (T3's #22522)", () => {
    expect(thumbButton(3)).toBe("back");
    expect(thumbButton(4)).toBe("forward");
    expect([0, 1, 2, 5].map(thumbButton)).toEqual([null, null, null, null]);
  });
});

describe("panels/live/watch", () => {
  /** A client that only delivers notifications; `emit` plays the runtime. */
  function fakeClient() {
    const handlers = new Map<string, Set<(p: unknown) => void>>();
    const client = {
      on: (name: string, h: (p: unknown) => void) => {
        const set = handlers.get(name) ?? new Set();
        handlers.set(name, set);
        set.add(h);
        return () => set.delete(h);
      },
    } as unknown as Client;
    const emit = (name: string, params: object) => handlers.get(name)?.forEach((h) => h(params));
    const listening = () => [...handlers.values()].reduce((n, s) => n + s.size, 0);
    return { client, emit, listening };
  }

  beforeEach(() => {
    resetPanels();
    resetFloatingScreens();
    setTabIdentity("browser", (p) => (p.backend === "agent" ? "agent" : "page"));
    setTabIdentity("computer", "one");
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  test("the agent's first browser activity opens its tab once, quietly; other workspaces don't count", () => {
    const { client, emit, listening } = fakeClient();
    const stop = watchAgentBrowser({ client, workspaceId: "w1" });
    emit("browser.pointer", { workspace_id: "w2", x: 1, y: 1, phase: "move", seq: 1 });
    expect(getPanel("w1").tabs).toEqual([]);
    emit("browser.pointer", { workspace_id: "w1", x: 1, y: 1, phase: "move", seq: 2 });
    emit("browser.state", {
      workspace_id: "w1",
      url: "http://localhost:3000/",
      title: "App",
      loading: false,
      can_go_back: false,
      can_go_forward: false,
      controller: "agent",
    });
    const panel = getPanel("w1");
    expect(panel.open).toBe(false);
    expect(panel.tabs).toMatchObject([
      {
        id: "browser:agent",
        kind: "browser",
        params: { backend: "agent" },
        attention: true,
        reveal: 0,
      },
    ]);
    stop();
    expect(listening()).toBe(0);
  });

  test("the computer's first frame or state opens the Computer tab once", () => {
    const { client, emit, listening } = fakeClient();
    const stop = watchComputer({ client, workspaceId: "w1" });
    emit("computer.state", { workspace_id: "w1", controller: "agent", width: 1280, height: 800 });
    emit("computer.frame", {
      workspace_id: "w1",
      mime_type: "image/jpeg",
      data: "",
      width: 1280,
      height: 800,
    });
    expect(getPanel("w1").tabs).toMatchObject([{ id: "computer", attention: true, reveal: 0 }]);
    stop();
    expect(listening()).toBe(0);
  });

  const PAGE = {
    workspace_id: "w1",
    url: "http://localhost:3000/",
    title: "App",
    loading: false,
    can_go_back: false,
    can_go_forward: false,
    controller: "agent",
  } as const;
  const SCREEN = { workspace_id: "w1", controller: "agent", width: 1280, height: 800 } as const;

  test("the agent showing a page floats its browser over the chat; closing lasts until it shows one again", () => {
    const { client, emit } = fakeClient();
    const stop = watchAgentBrowser({ client, workspaceId: "w1" });
    // A navigation a watching window hears floats nothing; the agent's preview_open (reveal) does, in its own chat only.
    emit("browser.state", PAGE);
    expect(getFloatingScreen("w1")).toBeNull();
    emit("browser.state", { ...PAGE, reveal: true });
    expect(getFloatingScreen("w1")).toBe("browser");
    expect(getFloatingScreen("w2")).toBeNull();
    closeFloatingScreen("w1");
    emit("browser.state", { ...PAGE, title: "Next" });
    expect(getFloatingScreen("w1")).toBeNull();
    emit("browser.state", { ...PAGE, reveal: true });
    expect(getFloatingScreen("w1")).toBe("browser");
    stop();
  });

  test("a screen the side panel is showing doesn't float; with the panel closed it does", () => {
    const { client, emit } = fakeClient();
    const stop = watchComputer({ client, workspaceId: "w1" });
    emit("computer.state", SCREEN);
    activateTab("w1", "computer");
    emit("computer.state", { ...SCREEN, reveal: true });
    expect(getFloatingScreen("w1")).toBeNull();
    setPanelOpen("w1", false);
    // Watched in the side panel, it is put away: using it floats nothing; asking to show it again does.
    emit("computer.state", { ...SCREEN, active: true });
    expect(getFloatingScreen("w1")).toBeNull();
    expect(isInUse("w1", "computer")).toBe(true);
    emit("computer.state", { ...SCREEN, reveal: true });
    expect(getFloatingScreen("w1")).toBe("computer");
    stop();
  });

  test("the agent using its browser floats it without asking; closing lasts until it asks to show a page", () => {
    const { client, emit } = fakeClient();
    const stop = watchAgentBrowser({ client, workspaceId: "w1" });
    emit("browser.state", { ...PAGE, active: true });
    expect(getFloatingScreen("w1")).toBe("browser");
    expect(isInUse("w1", "browser")).toBe(true);
    expect(isInUse("w2", "browser")).toBe(false);
    closeFloatingScreen("w1");
    emit("browser.state", { ...PAGE, active: true });
    expect(getFloatingScreen("w1")).toBeNull();
    // Still in use: the tab and the header's button say so.
    expect(isInUse("w1", "browser")).toBe(true);
    emit("browser.state", { ...PAGE, reveal: true });
    expect(getFloatingScreen("w1")).toBe("browser");
    stop();
  });

  test("in use lapses a while after the agent's last use, and at once when its turn ends", () => {
    vi.useFakeTimers();
    const { client, emit } = fakeClient();
    const stop = watchAgentBrowser({ client, workspaceId: "w1" });
    emit("browser.state", { ...PAGE, active: true });
    vi.advanceTimersByTime(LIVE_MS - 1000);
    emit("browser.state", { ...PAGE, active: true });
    vi.advanceTimersByTime(LIVE_MS - 1000);
    expect(isInUse("w1", "browser")).toBe(true);
    vi.advanceTimersByTime(1000);
    expect(isInUse("w1", "browser")).toBe(false);
    emit("browser.state", { ...PAGE, active: true });
    emit("workspace.changed", { id: "w2", status: "idle" });
    expect(isInUse("w1", "browser")).toBe(true);
    emit("workspace.changed", { id: "w1", status: "idle" });
    expect(isInUse("w1", "browser")).toBe(false);
    stop();
  });

  test("using one screen doesn't take the float from the other; asking to show it does", () => {
    const browser = fakeClient();
    const computer = fakeClient();
    const stops = [
      watchAgentBrowser({ client: browser.client, workspaceId: "w1" }),
      watchComputer({ client: computer.client, workspaceId: "w1" }),
    ];
    browser.emit("browser.state", { ...PAGE, reveal: true });
    computer.emit("computer.state", { ...SCREEN, active: true });
    expect(getFloatingScreen("w1")).toBe("browser");
    expect(isInUse("w1", "computer")).toBe(true);
    computer.emit("computer.state", { ...SCREEN, active: true, reveal: true });
    expect(getFloatingScreen("w1")).toBe("computer");
    stops.forEach((stop) => stop());
  });
});

describe("panels/store", () => {
  const W = "w1";
  beforeEach(() => {
    resetPanels();
    setTabIdentity("diff", "one");
    setTabIdentity("file", (p) => p.path);
    setTabIdentity("terminal", "many");
  });

  test("opening the same thing activates its tab and bumps reveal; many-kinds get their own tab", () => {
    const a = openSurface(W, "file", { path: "src/a.ts" });
    openSurface(W, "diff", {});
    const again = openSurface(W, "file", { path: "src/a.ts", line: 40 });
    expect(again).toBe(a);
    const s = getPanel(W);
    expect(s.tabs.map((t) => t.id)).toEqual(["file:src/a.ts", "diff"]);
    expect(s.active).toBe(a);
    expect(s.tabs[0]!.reveal).toBe(1);
    expect(s.tabs[0]!.params).toEqual({ path: "src/a.ts", line: 40 });
    const t1 = openSurface(W, "terminal", {});
    const t2 = openSurface(W, "terminal", {});
    expect(t1).not.toBe(t2);
  });

  test("closing picks the right neighbour, else the left; the last close hides the panel", () => {
    const a = openSurface(W, "terminal", {});
    const b = openSurface(W, "terminal", {});
    const c = openSurface(W, "terminal", {});
    activateTab(W, b);
    closeTab(W, b);
    expect(getPanel(W).active).toBe(c);
    closeTab(W, c);
    expect(getPanel(W).active).toBe(a);
    closeTabs(W, () => true);
    expect(getPanel(W)).toMatchObject({ open: false, active: null, tabs: [] });
  });

  test("a quiet open flags the tab without stealing focus; activating clears it", () => {
    const mine = openSurface(W, "diff", {});
    const agent = openSurface(W, "terminal", {}, { focus: false });
    expect(getPanel(W).active).toBe(mine);
    expect(getPanel(W).tabs.find((t) => t.id === agent)!.attention).toBe(true);
    activateTab(W, agent);
    expect(getPanel(W).tabs.find((t) => t.id === agent)!.attention).toBe(false);
    // The tab in view never carries attention.
    updateTab(W, agent, { attention: true });
    expect(getPanel(W).tabs.find((t) => t.id === agent)!.attention).toBe(false);
  });

  test("opening a file replaces the bare tree tab; hiding keeps tabs; showing an empty panel opens a launcher", () => {
    setTabIdentity("files", "one");
    openSurface(W, "files", {});
    openSurface(W, "file", { path: "README.md" });
    expect(getPanel(W).tabs.map((t) => t.kind)).toEqual(["file"]);
    setPanelOpen(W, false);
    expect(getPanel(W).tabs).toHaveLength(1);
    resetPanels();
    setPanelOpen(W, true);
    expect(getPanel(W).tabs.map((t) => t.kind)).toEqual(["new"]);
  });

  test("moveTab reorders; unchanged state keeps its identity", () => {
    const a = openSurface(W, "terminal", {});
    const b = openSurface(W, "terminal", {});
    moveTab(W, b, 0);
    expect(getPanel(W).tabs.map((t) => t.id)).toEqual([b, a]);
    const before = getPanel(W);
    moveTab(W, b, 0);
    updateTab(W, "gone", { title: "x" });
    expect(getPanel(W)).toBe(before);
  });

  test("replace puts the opened tab in the launcher tab's place", () => {
    const a = openSurface(W, "terminal", {});
    const launcher = openSurface(W, "terminal", {});
    const b = openSurface(W, "diff", {});
    const file = openSurface(W, "file", { path: "x.md" }, { replace: launcher });
    expect(getPanel(W).tabs.map((t) => t.id)).toEqual([a, file, b]);
    expect(getPanel(W).active).toBe(file);
  });

  test("review fixes: replace index with a tab ahead, quiet file open re-picks active, showing clears attention, params merge", () => {
    setTabIdentity("files", "one");
    const f = openSurface(W, "file", { path: "f.ts" });
    const a = openSurface(W, "terminal", {});
    const launcher = openSurface(W, "terminal", {});
    const b = openSurface(W, "diff", {});
    openSurface(W, "file", { path: "f.ts" }, { replace: launcher });
    expect(getPanel(W).tabs.map((t) => t.id)).toEqual([a, f, b]);

    resetPanels();
    const tree = openSurface(W, "files", {});
    expect(getPanel(W).active).toBe(tree);
    const quiet = openSurface(W, "file", { path: "x.ts" }, { focus: false });
    expect(getPanel(W).active).toBe(quiet);

    resetPanels();
    openSurface(W, "terminal", {}, { focus: false });
    setPanelOpen(W, true);
    expect(getPanel(W).tabs[0]!.attention).toBe(false);

    resetPanels();
    setTabIdentity("terminal", (p) => p.command ?? "x");
    const t = openSurface(W, "terminal", { command: "pnpm dev" });
    updateTab(W, t, { params: { terminalId: "t9" } });
    const again = openSurface(W, "terminal", { command: "pnpm dev" });
    expect(again).toBe(t);
    expect(getPanel(W).tabs.find((x) => x.id === again)!.params).toEqual({
      command: "pnpm dev",
      terminalId: "t9",
    });
    const before = getPanel(W);
    activateTab(W, again);
    expect(getPanel(W)).toBe(before);
  });

  test("re-opening a file without a line drops the old one", () => {
    const f = openSurface(W, "file", { path: "a.ts", line: 9 });
    openSurface(W, "file", { path: "a.ts" });
    expect(getPanel(W).tabs.find((t) => t.id === f)!.params).toEqual({ path: "a.ts" });
  });

  test("Changes opened without a turn shows them all again; a checkpoint's Changes picks its turn", () => {
    const d = openSurface(W, "diff", { turn: "checkpoint:2" });
    expect(getPanel(W).tabs.find((t) => t.id === d)!.params).toEqual({ turn: "checkpoint:2" });
    openSurface(W, "diff", {});
    expect(getPanel(W).tabs.find((t) => t.id === d)!.params).toEqual({});
    openSurface(W, "diff", { turn: "checkpoint:1" });
    openSurface(W, "diff", { path: "a.ts" });
    expect(getPanel(W).tabs.find((t) => t.id === d)!.params).toEqual({ path: "a.ts" });
  });

  test("Changes opened without a file doesn't scroll back to (and expand) the file a turn's row revealed", () => {
    const d = openSurface(W, "diff", { turn: "checkpoint:1", path: "src/x.ts" });
    // The scope menu's pick.
    openSurface(W, "diff", { turn: "checkpoint:2" });
    expect(getPanel(W).tabs.find((t) => t.id === d)!.params).toEqual({ turn: "checkpoint:2" });
    openSurface(W, "diff", { path: "src/x.ts" });
    // The pane's Changes card, "Show all changes", /diff.
    openSurface(W, "diff", {});
    expect(getPanel(W).tabs.find((t) => t.id === d)!.params).toEqual({});
  });

  test("a step's diff shows in the one Changes tab, and Changes opened any other way shows the checkout's again", () => {
    const d = openSurface(W, "diff", { item: "item-7" });
    expect(getPanel(W).tabs.find((t) => t.id === d)!.params).toEqual({ item: "item-7" });
    openSurface(W, "diff", { turn: "checkpoint:2" });
    expect(getPanel(W).tabs.find((t) => t.id === d)!.params).toEqual({ turn: "checkpoint:2" });
    openSurface(W, "diff", { item: "item-8" });
    openSurface(W, "diff", {});
    expect(getPanel(W).tabs.find((t) => t.id === d)!.params).toEqual({});
  });

  /** A split view that hosts the tabs in `hosted` (panes/store.ts plays this part in the app). */
  function fakeHost() {
    const hosted = new Set<string>();
    const host = {
      hosted,
      reveal: vi.fn(),
      retarget: vi.fn((_: string, from: string, to: string) => {
        hosted.delete(from);
        hosted.add(to);
      }),
      host: (id: string) => {
        hosted.add(id);
        hostChanged();
      },
    };
    setTabHost({
      hosts: (w, id) => w === W && hosted.has(id),
      reveal: host.reveal,
      retarget: host.retarget,
    });
    return host;
  }

  test("a tab in a pane of its own leaves the strip: the panel goes on with its neighbour, and closes with none left", () => {
    const host = fakeHost();
    const a = openSurface(W, "terminal", {});
    const b = openSurface(W, "terminal", {});
    stepAside(W, b);
    host.host(b);
    expect(getPanel(W).tabs.map((t) => t.id)).toEqual([a]);
    expect(getPanel(W)).toMatchObject({ open: true, active: a });
    // Every tab is still the workspace's: its surface finds itself, and its pane can close back into the strip.
    expect(getTabs(W).map((t) => t.id)).toEqual([a, b]);
    stepAside(W, a);
    host.host(a);
    expect(getPanel(W)).toMatchObject({ open: false, tabs: [] });
    // Showing the panel with every tab in a pane opens a launcher in it.
    setPanelOpen(W, true);
    expect(getPanel(W).tabs.map((t) => t.kind)).toEqual(["new"]);
  });

  test("opening a tab that is in a pane shows its pane, not the panel", () => {
    const host = fakeHost();
    const a = openSurface(W, "file", { path: "a.ts" });
    const b = openSurface(W, "file", { path: "b.ts" });
    host.host(a);
    expect(openSurface(W, "file", { path: "a.ts", line: 9 })).toBe(a);
    expect(host.reveal).toHaveBeenCalledWith(W, a);
    expect(getPanel(W).active).toBe(b);
    expect(getTabs(W).find((t) => t.id === a)!.params).toEqual({ path: "a.ts", line: 9 });
    activateTab(W, a);
    expect(host.reveal).toHaveBeenCalledTimes(2);
    // Quietly (an agent's open): no pane comes forward.
    openSurface(W, "file", { path: "a.ts" }, { focus: false });
    expect(host.reveal).toHaveBeenCalledTimes(2);
  });

  test("a tab that replaces one in a pane takes its pane; the panel stays as it was", () => {
    const host = fakeHost();
    setPanelOpen(W, false);
    const f = openSurface(W, "file", { path: "a.ts" }, { focus: false });
    host.host(f);
    const g = openSurface(W, "file", { path: "b.ts" }, { replace: f });
    expect(host.retarget).toHaveBeenCalledWith(W, f, g);
    expect(getTabs(W).map((t) => t.id)).toEqual([g]);
    expect(getPanel(W)).toMatchObject({ open: false, tabs: [] });
    expect(host.reveal).not.toHaveBeenCalled();
  });

  test("closing the strip's tabs leaves the ones in panes alone", () => {
    const host = fakeHost();
    const a = openSurface(W, "terminal", {});
    const b = openSurface(W, "terminal", {});
    host.host(a);
    const strip = getPanel(W).tabs;
    expect(strip.map((t) => t.id)).toEqual([b]);
    closeTabs(W, (t) => strip.includes(t));
    expect(getTabs(W).map((t) => t.id)).toEqual([a]);
  });

  test("a tab moves to another workspace's panel with its params and title, in front there", () => {
    const pr = openSurface(W, "file", { path: "README.md" });
    updateTab(W, pr, { title: "Read me" });
    const moved = moveTabTo(W, pr, "w2");
    expect(getTabs(W)).toEqual([]);
    expect(getPanel("w2")).toMatchObject({ open: true, active: moved });
    expect(getTabs("w2")[0]).toMatchObject({
      kind: "file",
      params: { path: "README.md" },
      title: "Read me",
    });
  });

  test("a tab doesn't move to a panel whose workspace shows the same thing in a pane of its own", () => {
    const host = fakeHost();
    // The same file in both workspaces; the one in W is in a pane (the fake host hosts W's tabs only).
    const inPane = openSurface(W, "file", { path: "PR.md" });
    host.host(inPane);
    const there = openSurface("w2", "file", { path: "PR.md" });
    expect(canMoveTabTo("w2", there, W)).toBe(false);
    expect(moveTabTo("w2", there, W)).toBeNull();
    expect(getTabs("w2").map((t) => t.id)).toEqual([there]);
    expect(host.reveal).not.toHaveBeenCalled();
    // A copy only in W's strip: the move lands on it, and W's panel shows it.
    host.hosted.delete(inPane);
    hostChanged();
    expect(canMoveTabTo("w2", there, W)).toBe(true);
    expect(moveTabTo("w2", there, W)).toBe(inPane);
    expect(getTabs("w2")).toEqual([]);
    expect(getPanel(W).active).toBe(inPane);
  });

  test("a kind's key shows its tab in a pane of its own rather than opening another", () => {
    const host = fakeHost();
    const term = openSurface(W, "terminal", {});
    const file = openSurface(W, "file", { path: "a.ts" });
    host.host(term);
    toggleSurface(W, "terminal");
    expect(host.reveal).toHaveBeenCalledWith(W, term);
    expect(getTabs(W).filter((t) => t.kind === "terminal")).toHaveLength(1);
    expect(getPanel(W).active).toBe(file);
    // One in the strip still wins, and pressing again hides the panel.
    const strip = openSurface(W, "terminal", {});
    activateTab(W, file);
    toggleSurface(W, "terminal");
    expect(getPanel(W)).toMatchObject({ open: true, active: strip });
    toggleSurface(W, "terminal");
    expect(getPanel(W).open).toBe(false);
  });
});

describe("panels/terminal/run", () => {
  const W = "w1";
  beforeEach(() => {
    resetPanels();
    // surfaces.tsx: a command has one tab.
    setTabIdentity("terminal", (p) => (p.command ? `run:${p.command}` : "shell"));
  });

  /** The workspace's computer: each term.open starts a new terminal. */
  function computer() {
    const opened: string[] = [];
    const closed: string[] = [];
    const client = {
      call: async (method: string, p: { command?: string; terminal_id?: string }) => {
        if (method === "term.open") return { terminal_id: `T${opened.push(p.command!)}` };
        if (method === "term.close") closed.push(p.terminal_id!);
        return {};
      },
    };
    return { client: client as never, opened, closed };
  }

  const tab = () => getPanel(W).tabs.find((t): t is Tab<"terminal"> => t.kind === "terminal")!;
  const settle = () => new Promise((r) => setTimeout(r, 0));

  test("pressing Run on a shell block again ends the last run and starts the command anew", async () => {
    const { client, opened, closed } = computer();
    pressRun(client, W, "pnpm test");
    await settle();
    // The tab's surface starts a command it was opened on without a terminal, and records it.
    if (!tab().params.terminalId) updateTab(W, tab().id, { params: { terminalId: "T1" } });
    expect(tab().params).toEqual({ command: "pnpm test", terminalId: "T1" });
    // It exits ("Exited with code 0"), and the person presses Run again.
    pressRun(client, W, "pnpm test");
    await settle();
    // The tab shows a new terminal (TerminalSurface's reveal shows a terminalId it isn't showing), not the old exit.
    expect({ terminalId: tab().params.terminalId, closed, opened: opened.length }).toEqual({
      terminalId: "T2",
      closed: ["T1"],
      opened: 2,
    });
    expect(getPanel(W).tabs).toHaveLength(1);
  });

  test("pressing Run while not connected brings the last run forward, so no second copy starts beside it once connected", async () => {
    const { client, opened, closed } = computer();
    pressRun(client, W, "pnpm dev");
    await settle();
    expect(tab().params.terminalId).toBe("T1");
    // The connection drops while the server runs, and the person presses Run: nothing can end T1 now.
    pressRun(null, W, "pnpm dev");
    // The tab keeps T1, so once connected it attaches to it instead of starting the command again beside it.
    expect(tab().params).toEqual({ command: "pnpm dev", terminalId: "T1" });
    // Connected again, a press ends T1 and starts it anew.
    pressRun(client, W, "pnpm dev");
    await settle();
    expect({ terminalId: tab().params.terminalId, closed, opened: opened.length }).toEqual({
      terminalId: "T2",
      closed: ["T1"],
      opened: 2,
    });
  });

  test("pressing Run while not connected on a command that never ran opens its tab, which starts it once connected", () => {
    pressRun(null, W, "pnpm test");
    expect(tab().params).toEqual({ command: "pnpm test" });
    expect(tab().params.terminalId).toBeUndefined();
  });
});
