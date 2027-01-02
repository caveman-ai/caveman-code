import { BugReportOutbox, outboxDir } from "../../../packages/bug-report/src/node.ts";
import { APP_URL, contentSecurityPolicy, isOwnFrame, micOnly, serveAsset } from "../src/assets.ts";
import { BADGE_MAX, badgeCount } from "../src/badge.ts";
import {
  BROWSER_PARTITION,
  GUEST_PERMISSIONS,
  POPUP_WINDOW_OPTIONS,
  guestWindowOpenAction,
  isGuestUrl,
  mayAttach,
} from "../src/browser.ts";
import { DesktopBugReports, desktopEnvironment, runtimeStateDir } from "../src/bugReport.ts";
import { createCloseRouter, isCloseChord, windowCloseAction } from "../src/closeRouter.ts";
import {
  contextMenuTemplate,
  isOpenableLink,
  type ContextMenuActions,
  type ContextMenuInput,
} from "../src/contextMenu.ts";
import { folderToOpen, terminalCommand } from "../src/folders.ts";
import { chordOfInput, forwardedChords, normalizeChord } from "../src/guestKeys.ts";
import { HTML_PREVIEW_CSP, HTML_PREVIEW_ORIGIN, HtmlPreviews } from "../src/htmlPreview.ts";
import { KeepAwake, holdAwake, readKeepAwake, writeKeepAwake } from "../src/keepAwake.ts";
import { routeFromDeepLink } from "../src/links.ts";
import {
  askBeforeQuit,
  onQuitSignal,
  quitQuestion,
  stopAsking,
  workingHere,
} from "../src/quitGuard.ts";
import { RECOVERY_MAX, RECOVERY_WINDOW_MS, RendererRecovery } from "../src/rendererRecovery.ts";
import {
  DEFAULT_SIZE,
  initialBounds,
  readWindowState,
  sameState,
  writeWindowState,
} from "../src/windowState.ts";
import { spawnSync } from "node:child_process";
import { EventEmitter } from "node:events";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it, test, vi } from "vitest";

describe("assets", () => {
  const root = mkdtempSync(join(tmpdir(), "caveman-desktop-assets-"));
  mkdirSync(join(root, "assets"));
  writeFileSync(join(root, "index.html"), "<!doctype html><title>Caveman Code</title>");
  writeFileSync(join(root, "assets/app.js"), "console.log(1)");
  writeFileSync(join(tmpdir(), "caveman-desktop-secret.txt"), "secret");
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  const get = (path: string, accept = "*/*") =>
    serveAsset(new Request(`${APP_URL}${path}`, { headers: { accept } }), root);

  describe("serveAsset", () => {
    it("serves files with a type and the CSP", async () => {
      const res = await get("assets/app.js");
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toBe("text/javascript; charset=utf-8");
      expect(res.headers.get("content-security-policy")).toContain(
        "connect-src 'self' ws://127.0.0.1:*",
      );
      expect(res.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
      expect(res.headers.get("x-frame-options")).toBe("DENY");
      expect(res.headers.get("content-security-policy")).toContain(
        "frame-src 'self' caveman-code://html-preview blob: http://localhost:* http://127.0.0.1:* https:;",
      );
      expect(await res.text()).toBe("console.log(1)");
    });
    it("falls back to index.html for routes, not for missing assets", async () => {
      expect(await (await get("", "text/html")).text()).toContain("Caveman Code");
      expect(await (await get("inbox", "text/html")).text()).toContain("Caveman Code");
      expect((await get("assets/missing.js")).status).toBe(404);
    });
    it("never leaves the asset directory", async () => {
      expect((await get("..%2Fcaveman-desktop-secret.txt")).status).toBe(404);
      expect((await get("%00")).status).toBe(400);
      const other = await serveAsset(new Request("caveman-code://evil/index.html"), root);
      expect(other.status).toBe(404);
    });
    it("refuses writes", async () => {
      expect(
        (await serveAsset(new Request(`${APP_URL}index.html`, { method: "POST" }), root)).status,
      ).toBe(405);
    });
  });

  describe("routeFromDeepLink", () => {
    it("maps links to hash routes", () => {
      expect(routeFromDeepLink("caveman-code://w/abc")).toBe("/w/abc");
      expect(routeFromDeepLink("caveman-code://runs")).toBe("/runs");
      expect(routeFromDeepLink("caveman-code://app/#/settings/engines")).toBe("/settings/engines");
      expect(routeFromDeepLink("https://example.com/w/abc")).toBeNull();
      expect(routeFromDeepLink("not a url")).toBeNull();
    });
  });

  describe("isOwnFrame (gates the runtime bridge and permissions)", () => {
    it("accepts only pages on caveman-code://app/", () => {
      expect(isOwnFrame("caveman-code://app/")).toBe(true);
      expect(isOwnFrame("caveman-code://app/index.html#/runs")).toBe(true);
      for (const url of [
        "caveman-code://appx/",
        "caveman-code://w/123",
        "https://caveman-code://app/",
        "https://example.com/",
        "",
        undefined,
      ]) {
        expect(isOwnFrame(url)).toBe(false);
      }
    });
  });

  it("a call gets the microphone alone: never the camera or the screen", () => {
    expect(micOnly({ mediaTypes: ["audio"] })).toBe(true);
    expect(micOnly({ mediaTypes: ["audio", "video"] })).toBe(false);
    expect(micOnly({ mediaTypes: ["video"] })).toBe(false);
    expect(micOnly({ mediaTypes: [] })).toBe(false);
    expect(micOnly({})).toBe(false);
  });
});

describe("badge", () => {
  describe("Dock badge", () => {
    it("shows the page's count while the app is away, and nothing while it is in use", () => {
      expect(badgeCount(3, false)).toBe(3);
      expect(badgeCount(0, false)).toBe(0);
      expect(badgeCount(3, true)).toBe(0);
      expect(badgeCount(5_000, false)).toBe(BADGE_MAX);
    });

    it("ignores anything that is not a count", () => {
      for (const raw of [-1, 1.5, Number.NaN, "3", null, undefined, {}])
        expect(badgeCount(raw, false)).toBeNull();
    });
  });
});

describe("browser", () => {
  describe("side panel browser guests", () => {
    it("attach only in the browser's partition, on a web address", () => {
      expect(mayAttach({ partition: BROWSER_PARTITION, src: "https://github.com/" })).toBe(true);
      expect(mayAttach({ partition: BROWSER_PARTITION, src: "http://localhost:5173/" })).toBe(true);
      expect(mayAttach({ partition: BROWSER_PARTITION, src: "about:blank" })).toBe(true);
      expect(mayAttach({ src: "https://github.com/" })).toBe(false);
      expect(mayAttach({ partition: "persist:other", src: "https://github.com/" })).toBe(false);
      expect(mayAttach({ partition: BROWSER_PARTITION })).toBe(false);
      for (const src of [
        "file:///etc/passwd",
        "caveman-code://app/",
        "javascript:alert(1)",
        "data:text/html,x",
      ]) {
        expect(mayAttach({ partition: BROWSER_PARTITION, src })).toBe(false);
      }
    });
    it("never navigate off the web", () => {
      expect(isGuestUrl("https://example.com/a")).toBe(true);
      expect(isGuestUrl("file:///Users")).toBe(false);
      expect(isGuestUrl("caveman-code://app/settings")).toBe(false);
    });
    it("give a scripted popup (OAuth sign-in) a real, hardened window; links load in the tab", () => {
      expect(
        guestWindowOpenAction({
          url: "https://accounts.example.com/authorize",
          disposition: "new-window",
        }),
      ).toBe("popup");
      expect(
        guestWindowOpenAction({ url: "http://localhost:3000/a", disposition: "foreground-tab" }),
      ).toBe("navigate");
      expect(
        guestWindowOpenAction({ url: "http://localhost:3000/a", disposition: "background-tab" }),
      ).toBe("navigate");
      for (const url of [
        "",
        "about:blank",
        "caveman-code://app/",
        "file:///etc/passwd",
        "javascript:alert(1)",
      ]) {
        expect(guestWindowOpenAction({ url, disposition: "new-window" })).toBe("deny");
      }
      expect(POPUP_WINDOW_OPTIONS.webPreferences).toEqual({
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webviewTag: false,
      });
      expect("preload" in POPUP_WINDOW_OPTIONS.webPreferences).toBe(false);
    });
    it("let a page copy, go full screen in its panel, lock the pointer and reach loopback, and nothing else", () => {
      expect([...GUEST_PERMISSIONS].sort()).toEqual([
        "clipboard-sanitized-write",
        "fullscreen",
        "loopback-network",
        "pointerLock",
      ]);
      for (const p of [
        "notifications",
        "media",
        "geolocation",
        "openExternal",
        "clipboard-read",
        "clipboard-write",
        "local-network",
        "local-network-access",
        "keyboardLock",
      ]) {
        expect(GUEST_PERMISSIONS.has(p)).toBe(false);
      }
    });
  });
});

describe("bugReport", () => {
  describe("DesktopBugReports (the runtime is down)", () => {
    const setup = () => {
      const root = mkdtempSync(join(tmpdir(), "desktop-bug-"));
      const logDir = join(root, "logs");
      mkdirSync(logDir);
      const at = new Date().toISOString();
      writeFileSync(
        join(logDir, "desktop.log"),
        `${at} runtime: Error: listen EADDRINUSE with token=${"ghp_" + "a".repeat(36)} in /Users/ada/x\n${at} runtime: exited pid=1 code=1 signal=null`,
      );
      const stateDir = runtimeStateDir(join(root, "home"));
      const reports = new DesktopBugReports({
        logDir,
        runtimeStateDir: stateDir,
        env: { ...desktopEnvironment("2.0.0", "stable"), homeDir: "/Users/ada", userName: "ada" },
      });
      return { reports, stateDir };
    };

    it("prepares from this app's own log, redacted, with the template", () => {
      const { reports } = setup();
      const view = reports.prepare({
        surface: "runtime",
        error: { message: "The runtime kept stopping: listen EADDRINUSE" },
      });
      expect(view.drafted_by).toBe("template");
      expect(view.title).toBe("Runtime: The runtime kept stopping: listen EADDRINUSE");
      expect(view.files.map((f) => f.name)).toEqual(["desktop.log"]);
      expect(view.files[0]!.text).not.toContain("ghp_");
      expect(view.files[0]!.text).toContain("~/x");
      expect(view.meta).toMatchObject({
        app_version: "2.0.0",
        build_channel: "stable",
        surface: "runtime",
      });
    });

    it("refuses what the page cannot have meant, and falls back to 'other'", () => {
      const { reports } = setup();
      expect(reports.prepare({ surface: "../../etc", error: { message: 42 } }).meta.surface).toBe(
        "other",
      );
      expect(() => reports.queue({ report_id: "nope" })).toThrow(/no longer waiting/);
    });

    it("queues into the runtime's outbox for its next start, once", () => {
      const { reports, stateDir } = setup();
      const view = reports.prepare({ surface: "runtime", error: { message: "boom" } });
      const record = reports.queue({
        report_id: view.report_id,
        title: "Runtime won't start",
        summary: "s",
        include: { logs: true, screenshot: false, thread_excerpt: false, code: false },
      });
      expect(record).toMatchObject({
        report_id: view.report_id,
        state: "queued",
        title: "Runtime won't start",
      });
      expect(record.last_error).toContain("runs again");
      const outbox = new BugReportOutbox(outboxDir(stateDir));
      expect(outbox.parts(view.report_id)?.payload.includes).toEqual({
        logs: true,
        screenshot: false,
        threadExcerpt: false,
      });
      expect(reports.queue({ report_id: view.report_id }).report_id).toBe(view.report_id);
      expect(outbox.list()).toHaveLength(1);
    });
  });
});

describe("closeRouter", () => {
  test("the newest handler that takes the request wins; otherwise the window closes", () => {
    let closed = 0;
    const router = createCloseRouter(() => closed++);
    const calls: string[] = [];
    router.register(() => (calls.push("outer"), false));
    const off = router.register(() => (calls.push("panel"), true));
    router.request();
    expect(calls).toEqual(["panel"]);
    expect(closed).toBe(0);
    off();
    router.request();
    expect(calls).toEqual(["panel", "outer"]);
    expect(closed).toBe(1);
  });

  test("a throwing handler never keeps the window open", () => {
    let closed = 0;
    const router = createCloseRouter(() => closed++);
    router.register(() => {
      throw new Error("boom");
    });
    router.request();
    expect(closed).toBe(1);
  });

  test("only the bare ⌘W chord counts", () => {
    const base = {
      type: "keyDown",
      key: "w",
      meta: true,
      control: false,
      alt: false,
      shift: false,
    };
    expect(isCloseChord(base, "darwin")).toBe(true);
    expect(isCloseChord({ ...base, key: "W" }, "darwin")).toBe(true);
    expect(isCloseChord({ ...base, shift: true }, "darwin")).toBe(false);
    expect(isCloseChord({ ...base, type: "keyUp" }, "darwin")).toBe(false);
    expect(isCloseChord(base, "linux")).toBe(false);
    expect(isCloseChord({ ...base, meta: false, control: true }, "linux")).toBe(true);
  });

  const mac = { platform: "darwin" as const, quitting: false, smoke: false, fullScreen: false };

  test("closing the main window only hides it on macOS, so its page keeps posting notices while the app runs", () => {
    expect(windowCloseAction(mac)).toBe("hide");
    expect(windowCloseAction({ ...mac, fullScreen: true })).toBe("leave-full-screen");
  });

  test("the main window closes for real when the app or the updater quits, and in the smoke test", () => {
    expect(windowCloseAction({ ...mac, quitting: true })).toBe("close");
    expect(windowCloseAction({ ...mac, quitting: true, fullScreen: true })).toBe("close");
    expect(windowCloseAction({ ...mac, smoke: true })).toBe("close");
    expect(windowCloseAction({ ...mac, platform: "win32", quitting: true })).toBe("close");
    expect(windowCloseAction({ ...mac, platform: "linux", smoke: true })).toBe("close");
  });

  test("off macOS closing the main window quits the app, through the question before a quit", () => {
    expect(windowCloseAction({ ...mac, platform: "win32" })).toBe("quit");
    expect(windowCloseAction({ ...mac, platform: "win32", fullScreen: true })).toBe("quit");
    expect(windowCloseAction({ ...mac, platform: "linux" })).toBe("quit");
  });
});

describe("contextMenu", () => {
  const base: ContextMenuInput = {
    x: 10,
    y: 20,
    isEditable: false,
    selectionText: "",
    linkURL: "",
    mediaType: "none",
    misspelledWord: "",
    dictionarySuggestions: [],
    editFlags: { canCut: false, canCopy: false, canPaste: false, canSelectAll: false },
  };
  const actions = (): ContextMenuActions => ({
    edit: vi.fn(),
    replaceMisspelling: vi.fn(),
    learnSpelling: vi.fn(),
    copyText: vi.fn(),
    copyImageAt: vi.fn(),
    openExternal: vi.fn(),
  });
  const labels = (items: ReturnType<typeof contextMenuTemplate>) =>
    items.map((i) => (i.type === "separator" ? "---" : i.label));

  describe("context menu", () => {
    it("offers Cut, Copy, Paste and Select All in a text box, enabled as Chromium says", () => {
      const a = actions();
      const items = contextMenuTemplate(
        {
          ...base,
          isEditable: true,
          editFlags: { canCut: false, canCopy: false, canPaste: true, canSelectAll: true },
        },
        a,
      );
      expect(labels(items)).toEqual([
        "Cut",
        "Copy",
        "Paste",
        "Paste and Match Style",
        "Select All",
      ]);
      expect(items.map((i) => i.enabled)).toEqual([false, false, true, true, true]);
      // Shown beside the item, never registered over the Edit menu's.
      expect(items.every((i) => i.registerAccelerator === false)).toBe(true);
      items.find((i) => i.label === "Paste")!.click!();
      expect(a.edit).toHaveBeenCalledWith("paste");
    });

    it("puts spelling suggestions first for a misspelled word, at most five", () => {
      const a = actions();
      const items = contextMenuTemplate(
        {
          ...base,
          isEditable: true,
          misspelledWord: "teh",
          dictionarySuggestions: ["the", "ten", "tea", "tee", "toe", "tie"],
        },
        a,
      );
      expect(labels(items).slice(0, 7)).toEqual([
        "the",
        "ten",
        "tea",
        "tee",
        "toe",
        "Learn Spelling",
        "---",
      ]);
      items[0]!.click!();
      expect(a.replaceMisspelling).toHaveBeenCalledWith("the");
      items[5]!.click!();
      expect(a.learnSpelling).toHaveBeenCalledWith("teh");
      expect(
        labels(contextMenuTemplate({ ...base, isEditable: true, misspelledWord: "qzxv" }, a))[0],
      ).toBe("No Guesses Found");
    });

    it("copies a selection outside a text box, and shows nothing on the app's bare background", () => {
      expect(
        labels(
          contextMenuTemplate(
            {
              ...base,
              selectionText: "some words",
              editFlags: { ...base.editFlags, canCopy: true },
            },
            actions(),
          ),
        ),
      ).toEqual(["Copy"]);
      expect(contextMenuTemplate(base, actions())).toEqual([]);
      expect(contextMenuTemplate({ ...base, selectionText: "  \n" }, actions())).toEqual([]);
    });

    it("copies web and email links, never another scheme", () => {
      const a = actions();
      const link = contextMenuTemplate({ ...base, linkURL: "https://caveman.so/x" }, a);
      expect(labels(link)).toEqual(["Copy Link"]);
      link[0]!.click!();
      expect(a.copyText).toHaveBeenCalledWith("https://caveman.so/x");
      const mail = contextMenuTemplate({ ...base, linkURL: "mailto:hi@caveman.so" }, a);
      expect(labels(mail)).toEqual(["Copy Email Address"]);
      mail[0]!.click!();
      expect(a.copyText).toHaveBeenLastCalledWith("hi@caveman.so");
      expect(contextMenuTemplate({ ...base, linkURL: "javascript:alert(1)" }, a)).toEqual([]);
      expect(contextMenuTemplate({ ...base, linkURL: "file:///etc/passwd" }, a)).toEqual([]);
      expect(isOpenableLink("caveman-code://app/")).toBe(false);
    });

    it("copies the image under the pointer", () => {
      const a = actions();
      const items = contextMenuTemplate({ ...base, mediaType: "image" }, a);
      expect(labels(items)).toEqual(["Copy Image"]);
      items[0]!.click!();
      expect(a.copyImageAt).toHaveBeenCalledWith(10, 20);
    });

    it("gives a page in the side panel's browser Back, Forward and Reload, and a way out for its links", () => {
      const a = actions();
      const guest = {
        canGoBack: true,
        canGoForward: false,
        back: vi.fn(),
        forward: vi.fn(),
        reload: vi.fn(),
        inspect: vi.fn(),
      };
      const items = contextMenuTemplate(base, a, guest);
      expect(labels(items)).toEqual(["Back", "Forward", "Reload", "---", "Inspect Element"]);
      expect(items.map((i) => i.enabled)).toEqual([true, false, undefined, undefined, undefined]);
      items[0]!.click!();
      expect(guest.back).toHaveBeenCalled();
      const link = contextMenuTemplate({ ...base, linkURL: "https://example.com/" }, a, guest);
      expect(labels(link)).toEqual(["Open Link in Browser", "Copy Link", "---", "Inspect Element"]);
      link[0]!.click!();
      expect(a.openExternal).toHaveBeenCalledWith("https://example.com/");
    });

    it("ends every right-click in a browser page with Inspect Element at the pointer, and never offers it in the app", () => {
      const guest = {
        canGoBack: false,
        canGoForward: false,
        back: vi.fn(),
        forward: vi.fn(),
        reload: vi.fn(),
        inspect: vi.fn(),
      };
      const text = {
        ...base,
        x: 41,
        y: 77,
        isEditable: true,
        editFlags: { canCut: true, canCopy: true, canPaste: true, canSelectAll: true },
      };
      const items = contextMenuTemplate(text, actions(), guest);
      expect(labels(items).slice(-2)).toEqual(["---", "Inspect Element"]);
      items.at(-1)!.click!();
      expect(guest.inspect).toHaveBeenCalledWith(41, 77);
      expect(labels(contextMenuTemplate(text, actions()))).not.toContain("Inspect Element");
      expect(contextMenuTemplate(base, actions())).toEqual([]);
    });
  });
});

describe("folders", () => {
  test("only an absolute, existing directory", () => {
    const dir = mkdtempSync(join(tmpdir(), "caveman-folders-"));
    writeFileSync(join(dir, "f.txt"), "x");
    expect(folderToOpen(dir)).toBe(dir);
    expect(folderToOpen(`${dir}/./sub/..`)).toBe(dir);
    for (const raw of [
      join(dir, "f.txt"),
      join(dir, "missing"),
      "relative/path",
      "",
      `${dir}\0x`,
      42,
      null,
      undefined,
    ])
      expect(folderToOpen(raw)).toBeNull();
  });

  test("Terminal opens at the folder, as one argument", () => {
    expect(terminalCommand("/Users/me/My Project", "darwin")).toEqual({
      command: "open",
      args: ["-a", "Terminal", "/Users/me/My Project"],
    });
  });

  test("Windows opens Windows Terminal in the folder when it is installed, else a Command Prompt", () => {
    const env = {
      LOCALAPPDATA: "C:\\Users\\me\\AppData\\Local",
      ComSpec: "C:\\Windows\\system32\\cmd.exe",
    };
    const wt = "C:\\Users\\me\\AppData\\Local\\Microsoft\\WindowsApps\\wt.exe";
    // The folder is the new process's working directory, never part of a command line wt or cmd.exe would parse.
    expect(terminalCommand("C:\\src\\a;b & 100%", "win32", env, (path) => path === wt)).toEqual({
      command: wt,
      args: ["-d", "."],
      cwd: "C:\\src\\a;b & 100%",
    });
    // `start` opens cmd.exe by its full path: a bare name would be looked for in the folder first.
    expect(terminalCommand("C:\\src\\a;b & 100%", "win32", env, () => false)).toEqual({
      command: "C:\\Windows\\system32\\cmd.exe",
      args: ["/d", "/s", "/c", '"start "" "C:\\Windows\\system32\\cmd.exe""'],
      cwd: "C:\\src\\a;b & 100%",
      verbatim: true,
    });
    expect(terminalCommand("/home/me", "linux")).toBeNull();
  });

  test("Windows never runs a program by a path relative to the folder", () => {
    const cmd = "D:\\Win\\System32\\cmd.exe";
    for (const ComSpec of [
      undefined,
      "cmd.exe",
      "System32\\cmd.exe",
      "C:cmd.exe",
      'C:\\a"b\\cmd.exe',
    ]) {
      const terminal = terminalCommand(
        "C:\\src",
        "win32",
        { ComSpec, SystemRoot: "D:\\Win", LOCALAPPDATA: "AppData" },
        () => true,
      );
      expect(terminal).toEqual({
        command: cmd,
        args: ["/d", "/s", "/c", `"start "" "${cmd}""`],
        cwd: "C:\\src",
        verbatim: true,
      });
    }
    expect(terminalCommand("C:\\src", "win32", {}, () => false)?.command).toBe(
      "C:\\Windows\\System32\\cmd.exe",
    );
  });

  // Windows only: cmd.exe's own parsing of the line. `echo` in place of `start` prints what `start` would be given.
  test.runIf(process.platform === "win32")(
    "cmd.exe hands `start` a title and the full path",
    () => {
      const terminal = terminalCommand(tmpdir(), "win32", process.env, () => false)!;
      const echoed = spawnSync(
        terminal.command,
        terminal.args.map((arg) => arg.replace('"start ', '"echo ')),
        {
          cwd: terminal.cwd,
          windowsVerbatimArguments: terminal.verbatim,
          encoding: "utf8",
        },
      );
      expect(echoed.stdout.trim()).toBe(`"" "${terminal.command}"`);
    },
  );
});

describe("guestKeys", () => {
  const down = (
    code: string,
    key: string,
    mods: Partial<{ meta: boolean; control: boolean; alt: boolean; shift: boolean }> = {},
  ) => ({
    type: "keyDown",
    code,
    key,
    meta: false,
    control: false,
    alt: false,
    shift: false,
    ...mods,
  });

  test("a key press reads as the chord the app's keybindings write", () => {
    expect(chordOfInput(down("KeyK", "k", { meta: true }), true)).toBe("mod+k");
    expect(chordOfInput(down("KeyB", "B", { meta: true, shift: true }), true)).toBe("mod+shift+b");
    // ⌥ changes the key on a Mac ("∫"); the code does not.
    expect(chordOfInput(down("KeyB", "∫", { meta: true, alt: true }), true)).toBe("mod+alt+b");
    expect(chordOfInput(down("Backquote", "`", { control: true }), true)).toBe("ctrl+`");
    expect(chordOfInput(down("BracketLeft", "[", { meta: true }), true)).toBe("mod+[");
    expect(chordOfInput(down("Backslash", "|", { meta: true, shift: true }), true)).toBe(
      "mod+shift+\\",
    );
    // Off the Mac, mod is Ctrl.
    expect(chordOfInput(down("KeyK", "k", { control: true }), false)).toBe("mod+k");
    expect(chordOfInput({ ...down("KeyK", "k", { meta: true }), type: "keyUp" }, true)).toBeNull();
    expect(chordOfInput(down("MetaLeft", "Meta", { meta: true }), true)).toBeNull();
  });

  test("forwards the app's chords and the browser bar's, never typing", () => {
    const chords = forwardedChords([
      "mod+k",
      "mod+t",
      "shift+mod+B",
      "ctrl+`",
      "?",
      "shift+a",
      "",
      7,
    ]);
    for (const c of ["mod+k", "mod+t", "mod+shift+b", "ctrl+`", "mod+l", "mod+[", "mod+]"])
      expect(chords.has(c)).toBe(true);
    for (const c of ["?", "shift+a", "a", "mod+r"])
      expect(chords.has(normalizeChord(c))).toBe(false);
    // The page sent nothing yet: the browser bar's chords still work.
    expect([...forwardedChords([])]).toEqual(["mod+l", "mod+[", "mod+]"]);
  });
});

describe("htmlPreview", () => {
  test("HTML is an independently sandboxed response, never an app/IPC origin", async () => {
    const store = new HtmlPreviews();
    const html = '<!doctype html><script>document.body.dataset.ready="yes"</script>';
    const url = store.create(1, html)!;
    expect(url.startsWith(`${HTML_PREVIEW_ORIGIN}/`)).toBe(true);
    expect(isOwnFrame(url)).toBe(false);
    const response = store.serve(new Request(url));
    expect(response.status).toBe(200);
    expect(await response.text()).toBe(html);
    expect(response.headers.get("content-security-policy")).toBe(HTML_PREVIEW_CSP);
    expect(HTML_PREVIEW_CSP).toContain("sandbox allow-scripts allow-downloads");
    expect(HTML_PREVIEW_CSP).not.toContain("allow-same-origin");
    expect(HTML_PREVIEW_CSP).toContain("connect-src 'none'");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(contentSecurityPolicy()).toContain(HTML_PREVIEW_ORIGIN);
    // The authenticated app's script policy has not been weakened.
    expect(
      contentSecurityPolicy()
        .split(";")
        .find((d) => d.trim().startsWith("script-src")),
    ).toBe(" script-src 'self' 'wasm-unsafe-eval'");
    expect(await store.serve(new Request(url, { method: "HEAD" })).text()).toBe("");
    expect(store.serve(new Request(url, { method: "POST" })).status).toBe(405);
    expect(store.serve(new Request(`${url}/anything`)).status).toBe(404);
    // A page's fragment (an HTML render's theme) addresses the same page.
    expect(await store.serve(new Request(`${url}#t3-theme=%7B%7D`)).text()).toBe(html);
    store.release(2, url);
    expect(store.serve(new Request(url)).status).toBe(200);
    store.release(1, url);
    expect(store.serve(new Request(url)).status).toBe(404);
  });

  test("preview capabilities expire, close with their owner, and have finite count/byte budgets", () => {
    let now = 0;
    const store = new HtmlPreviews(() => now);
    const expired = store.create(1, "a")!;
    now = 3_600_001;
    expect(store.serve(new Request(expired)).status).toBe(404);
    const closed = store.create(1, "b")!;
    const other = store.create(2, "c")!;
    store.clearOwner(1);
    expect(store.serve(new Request(closed)).status).toBe(404);
    expect(store.serve(new Request(other)).status).toBe(200);
    for (let i = 0; i < 16; i++) store.create(2, "next");
    expect(store.serve(new Request(other)).status).toBe(404);
    const big = "x".repeat(8 * 1024 * 1024);
    const first = store.create(3, big)!;
    for (let i = 0; i < 8; i++) store.create(3, big);
    expect(store.serve(new Request(first)).status).toBe(404);
    expect(store.create(3, big.repeat(3))).toBeNull();
    expect(store.create(3, { html: "no" })).toBeNull();
  });
});

describe("keepAwake", () => {
  test("holds idle sleep off only while chats work, once", () => {
    const blocker = { start: vi.fn(() => 7), stop: vi.fn() };
    const k = new KeepAwake(blocker);
    k.set(false);
    expect(blocker.start).not.toHaveBeenCalled();
    k.set(true);
    k.set(true);
    expect(blocker.start).toHaveBeenCalledTimes(1);
    expect(blocker.start).toHaveBeenCalledWith("prevent-app-suspension");
    expect(k.holding).toBe(true);
    k.set(false);
    k.set(false);
    expect(blocker.stop).toHaveBeenCalledTimes(1);
    expect(blocker.stop).toHaveBeenCalledWith(7);
    expect(k.holding).toBe(false);
  });

  test("off unless the person turned it on", () => {
    const file = join(mkdtempSync(join(tmpdir(), "caveman-power-")), "power.json");
    expect(readKeepAwake(file)).toBe(false);
    writeFileSync(file, "{");
    expect(readKeepAwake(file)).toBe(false);
    writeKeepAwake(file, true);
    expect(readKeepAwake(file)).toBe(true);
    writeKeepAwake(file, false);
    expect(readKeepAwake(file)).toBe(false);
  });

  test("another device driving this Mac holds idle sleep off on power only, and lets go when the rule lapses (S13)", () => {
    const blocker = { start: vi.fn(() => 9), stop: vi.fn() };
    const k = new KeepAwake(blocker);
    const rule = {
      quitting: false,
      keepAwakeOn: false,
      workingChats: 0,
      remoteWanted: false,
      onBattery: false,
    };
    expect(holdAwake(rule)).toBe(false);
    // Driven, on power: held, whatever the chats setting says.
    k.set(holdAwake({ ...rule, remoteWanted: true }));
    expect(blocker.start).toHaveBeenCalledWith("prevent-app-suspension");
    expect(k.holding).toBe(true);
    // Unplugged: let go at once.
    k.set(holdAwake({ ...rule, remoteWanted: true, onBattery: true }));
    expect(blocker.stop).toHaveBeenCalledWith(9);
    expect(k.holding).toBe(false);
    // Plugged in again, then the 10 minutes pass (the runtime stops wanting it): held, then released.
    k.set(holdAwake({ ...rule, remoteWanted: true }));
    expect(k.holding).toBe(true);
    k.set(holdAwake({ ...rule, remoteWanted: false }));
    expect(k.holding).toBe(false);
    expect(blocker.start).toHaveBeenCalledTimes(2);
    expect(blocker.stop).toHaveBeenCalledTimes(2);
    // Quitting never holds; the person's own setting still holds on battery while chats work.
    expect(holdAwake({ ...rule, remoteWanted: true, quitting: true })).toBe(false);
    expect(holdAwake({ ...rule, keepAwakeOn: true, workingChats: 2, onBattery: true })).toBe(true);
    expect(holdAwake({ ...rule, keepAwakeOn: false, workingChats: 2 })).toBe(false);
  });
});

describe("links", () => {
  test("a caveman-code:// link becomes the client's hash route", () => {
    expect(routeFromDeepLink("caveman-code://w/0b8f2c1e")).toBe("/w/0b8f2c1e");
    expect(routeFromDeepLink("caveman-code://settings/general")).toBe("/settings/general");
    expect(routeFromDeepLink("caveman-code://chief")).toBe("/chief");
    expect(routeFromDeepLink("caveman-code://app/#/memory")).toBe("/memory");
    expect(routeFromDeepLink("caveman-code://app/")).toBe("/");
  });

  test("anything else is not a link to the app", () => {
    for (const raw of [
      "https://caveman.so/w/1",
      "javascript:alert(1)",
      "caveman://w/1",
      "not a url",
      "",
    ])
      expect(routeFromDeepLink(raw)).toBeNull();
  });
});

describe("quitGuard", () => {
  const here = (status: string) => ({ status, computer: { kind: "this_mac" } });

  test("counts only chats whose engine runs on this Mac", () => {
    expect(
      workingHere([
        here("working"),
        here("starting"),
        here("waiting"),
        here("idle"),
        here("needs_input"),
        here("failed"),
        here("archived"),
      ]),
    ).toBe(3);
    expect(
      workingHere([
        { status: "working", computer: { kind: "caveman_cloud" } },
        { status: "working", computer: { kind: "pool" } },
      ]),
    ).toBe(0);
    expect(workingHere([])).toBe(0);
  });

  test("says what quitting stops", () => {
    expect(quitQuestion(1).message).toBe("A chat is still working");
    expect(quitQuestion(1).detail).toContain("stops it on this Mac");
    expect(quitQuestion(3).message).toBe("3 chats are still working");
    expect(quitQuestion(3).detail).toContain("stops them");
  });

  test("asks until the person says not to, and a broken file means ask", () => {
    const file = join(mkdtempSync(join(tmpdir(), "caveman-quit-")), "quit.json");
    expect(askBeforeQuit(file)).toBe(true);
    writeFileSync(file, "{");
    expect(askBeforeQuit(file)).toBe(true);
    stopAsking(file);
    expect(askBeforeQuit(file)).toBe(false);
  });

  test("SIGINT and SIGTERM quit once, without the question, and not on Windows", () => {
    const proc = new EventEmitter();
    const quits: string[] = [];
    onQuitSignal(proc, "darwin", (signal) => quits.push(signal));
    proc.emit("SIGTERM");
    proc.emit("SIGINT");
    proc.emit("SIGTERM");
    expect(quits).toEqual(["SIGTERM"]);
    const ctrlC = new EventEmitter();
    const viaCtrlC: string[] = [];
    onQuitSignal(ctrlC, "linux", (signal) => viaCtrlC.push(signal));
    ctrlC.emit("SIGINT");
    expect(viaCtrlC).toEqual(["SIGINT"]);
    const windows = new EventEmitter();
    onQuitSignal(windows, "win32", () => quits.push("win32"));
    expect(windows.listenerCount("SIGTERM") + windows.listenerCount("SIGINT")).toBe(0);
  });
});

describe("rendererRecovery", () => {
  test("a crashed page reloads, a few times, then the person is asked", () => {
    const r = new RendererRecovery();
    for (let i = 0; i < RECOVERY_MAX; i++) expect(r.next("crashed", 1_000 + i)).toBe("reload");
    expect(r.next("oom", 2_000)).toBe("give-up");
    // Long after, a new crash reloads again.
    expect(r.next("crashed", 2_000 + RECOVERY_WINDOW_MS)).toBe("reload");
  });

  test("a page that was meant to go is left alone", () => {
    const r = new RendererRecovery();
    expect(r.next("clean-exit", 0)).toBe("ignore");
    expect(r.next("killed", 0)).toBe("reload");
    expect(r.next("abnormal-exit", 0)).toBe("reload");
  });
});

describe("windowState", () => {
  const laptop = { x: 0, y: 0, width: 1512, height: 982 };
  const external = { x: 1512, y: -200, width: 2560, height: 1440 };

  describe("window state", () => {
    it("round-trips through the file, rounded, and leaves no staging file behind", () => {
      const dir = mkdtempSync(join(tmpdir(), "caveman-window-"));
      const file = join(dir, "window-state.json");
      expect(readWindowState(file)).toBeNull();
      writeWindowState(file, {
        bounds: { x: 120.4, y: 90.6, width: 1111, height: 707 },
        maximized: true,
      });
      expect(readWindowState(file)).toEqual({
        bounds: { x: 120, y: 91, width: 1111, height: 707 },
        maximized: true,
      });
      expect(readdirSync(dir)).toEqual(["window-state.json"]);
    });

    it("ignores a file it did not write, a broken one, or bounds below the minimum size", () => {
      const file = join(mkdtempSync(join(tmpdir(), "caveman-window-")), "window-state.json");
      for (const body of [
        "{",
        "null",
        "[]",
        `{"bounds":{"x":"1","y":0,"width":900,"height":600}}`,
        `{"bounds":{"x":0,"y":0,"width":200,"height":100}}`,
      ]) {
        writeFileSync(file, body);
        expect(readWindowState(file)).toBeNull();
      }
      writeFileSync(file, `{"bounds":{"x":0,"y":0,"width":900,"height":600}}`);
      expect(readWindowState(file)).toEqual({
        bounds: { x: 0, y: 0, width: 900, height: 600 },
        maximized: false,
      });
    });

    it("reopens where it was on a display that is still there, else at the default size, centred", () => {
      const onLaptop = { bounds: { x: 120, y: 90, width: 1111, height: 707 }, maximized: false };
      expect(initialBounds(onLaptop, [laptop])).toEqual(onLaptop.bounds);
      const onExternal = {
        bounds: { x: 2000, y: -100, width: 1400, height: 900 },
        maximized: false,
      };
      expect(initialBounds(onExternal, [laptop, external])).toEqual(onExternal.bounds);
      // The external monitor was unplugged: never open off screen.
      expect(initialBounds(onExternal, [laptop])).toBe(DEFAULT_SIZE);
      // Straddling two displays is not wholly on either.
      expect(
        initialBounds({ bounds: { x: 1000, y: 0, width: 1200, height: 800 }, maximized: false }, [
          laptop,
          external,
        ]),
      ).toBe(DEFAULT_SIZE);
      expect(initialBounds(null, [laptop])).toBe(DEFAULT_SIZE);
      expect(initialBounds(onLaptop, [])).toBe(DEFAULT_SIZE);
    });

    it("tells a change from the state already saved", () => {
      const s = { bounds: { x: 1, y: 2, width: 900, height: 600 }, maximized: false };
      expect(sameState(null, s)).toBe(false);
      expect(sameState(s, { ...s })).toBe(true);
      expect(sameState(s, { ...s, maximized: true })).toBe(false);
      expect(sameState(s, { ...s, bounds: { ...s.bounds, x: 3 } })).toBe(false);
    });
  });
});
