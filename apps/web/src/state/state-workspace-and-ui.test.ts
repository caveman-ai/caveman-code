import { waitingLine } from "../components/pane/WaitingOn.tsx";
import { restoreRefs, type ThreadRef } from "../components/thread-refs.ts";
import { useLiveCommandOutput } from "../components/transcript/LiveOutput.tsx";
import { THIS_COMPUTER } from "../lib/platform.ts";
import { PHONE_QUERY } from "../lib/screen.ts";
import { useLive } from "../panels/live/LiveView.tsx";
import { computerSource } from "../panels/live/source.ts";
import { hslToHex } from "../panels/terminal/theme.ts";
import { bringingUnfinished } from "../routes/onboarding/model.ts";
import { goToActions } from "../shell/goto-actions.ts";
import {
  getWallpaperPick,
  getWallpaperSnapshot,
  resetWallpaper,
  setWallpaper,
  setWallpaperMatchingTheme,
} from "../wallpaper/store.ts";
import { actionIcon, actionId, latestRuns, runLength } from "./actions.ts";
import { MONO_FONTS, applyAppearance } from "./appearance.ts";
import {
  REPORT_EVENT,
  desktopBackend,
  excerptSent,
  filesSent,
  initialInclude,
  removedLine,
  reportPart,
  reportProblem,
  reportedError,
  runtimeBackend,
  statusLine,
  threadExcerpt,
  type Include,
  typed,
} from "./bug-report.ts";
import { cacheExpiry } from "./cache-expiry.ts";
import { cavemanVersionOnce } from "./caveman-version.ts";
import { chatServers, serverKey, serverMeta, stopChatServer } from "./chat-servers.ts";
import { MAX_SHOWN, cloudOfferTitle, mayOfferCloud, readCloudOffer } from "./cloud-offer.ts";
import {
  ASK_AGAIN_MS,
  CLOUD_FAILED_LINE,
  CLOUD_WAKING,
  CloudWait,
  notStarting,
  readyRuntime,
} from "./cloud-wait.ts";
import {
  adoptPendingStart,
  chooseRuntime,
  chosenRuntime,
  cloudStartOptions,
  confirmPendingStart,
  holdFollow,
  holdPendingStart,
  pendingFollow,
  pendingStart,
  pendingStartParams,
  startLink,
  type CloudRuntime,
  type PendingStart,
  type RuntimesAnswer,
} from "./cloud.ts";
import {
  DRAFTS_KEY,
  flushDrafts,
  keepDraft,
  keptDraft,
  readDraft,
  type DraftStorage,
  writeDraft,
} from "./composer-drafts.ts";
import { funnelStep, reportPageErrors } from "./desktop.ts";
import { keepVouching, type AgentsKeyClient, vouchAgentsKey } from "./device-key.ts";
import { mount } from "./dom.test-support.ts";
import {
  ciLine,
  cloudUnavailable,
  environmentLine,
  failureCopy,
  foldLine,
  httpsUrl,
  lineDiff,
  listOf,
  missingValues,
  runOnLabel,
  servicesOf,
  sizeOf,
  startWaitsForValues,
  stepProgress,
  summaryLine,
  type EnvironmentAnswer,
  withSize,
} from "./environment.ts";
import { generatedOf, legacyGenerated, resultLine } from "./generated.ts";
import {
  SYNC_LABEL,
  cardFolded,
  cardSteps,
  hasConnection,
  setupDone,
  type Progress,
} from "./getting-started.ts";
import {
  buildPrompt,
  buildState,
  choiceKey,
  roundReply,
  sendOnce,
  turnMode,
  type SendState,
} from "./grill.ts";
import { imagePrompt, isImageGeneration } from "./image-generation.ts";
import {
  DEFAULT_SNOOZE_OPTIONS,
  applyInbox,
  archivesAt,
  canSnooze,
  chatLife,
  customSnooze,
  inboxSection,
  isSnoozed,
  pickSnooze,
  pinnedChats,
  queueSections,
  snoozeOptionFrom,
  snoozeOptionText,
  snoozePresets,
  tidyable,
  waitsOnYou,
  wakeLabel,
  withSnoozeOption,
} from "./inbox-state.ts";
import {
  chatStage,
  chatStatuses,
  hasWorkToLand,
  type InboxView,
  type SourceView,
  type WorkspaceView,
  unmergedWork,
} from "./model.ts";
import { mergeNewer, needsYouCount, noticesBetween, titleFor } from "./notifications.ts";
import { agentsAtWork, agentsOf, clock, latestStep, newestActivity, type AtWork } from "./now.ts";
import {
  RedirectHeld,
  declineForRedirect,
  noteTarget,
  type WaitingApproval,
  waitingApprovals,
} from "./redirect.ts";
import {
  ChatClientScope,
  RuntimeFixture,
  chatClientFor,
  type RuntimeContextValue,
  useRuntimeClient,
} from "./runtime.tsx";
import { SettingsSaves, saveFailure } from "./settings-saves.ts";
import {
  bringingNow,
  forgetBringing,
  onBringingFinished,
  readKept,
  startBringing,
} from "./setup-import.ts";
import {
  SIDEBAR_TOP,
  SIDEBAR_WIDTH,
  clampSidebarWidth,
  keyedSidebarTop,
  keyedSidebarWidth,
  readSidebarLayout,
  settleSidebarTop,
  sidebarDrawerOpen,
  sidebarTopStops,
  snapSidebarTop,
  toggleSidebar,
} from "./sidebar-layout.ts";
import { firstSkewed, skewSentence } from "./skew.ts";
import {
  LID_NOTE_TITLE,
  continueNote,
  isContinueNote,
  lidStoppedEnds,
  lidStops,
  pressContinue,
  recordLidOutcome,
  resetLidStops,
  stoppedByLid,
  type ContinueState,
  withLidOutcome,
} from "./sleep-stop.ts";
import {
  SEVERAL_REPOSITORIES_MOVE,
  addableSources,
  chatSources,
  cloudLeavesOut,
  cloudPill,
  cloudSources,
  createSources,
  groupChanges,
  leftOutSources,
  pathInSource,
  rememberLeftOut,
  sourceLine,
  sourcePullRequests,
  sourcesFor,
  sourcesLabel,
  staysOnMacLine,
  tickedSources,
  toggleSource,
  withoutLabel,
} from "./sources.ts";
import {
  SETTLED_CHATS,
  chatCount,
  dayKey,
  readSyncOffer,
  showsSyncOffer,
  type SyncOfferInput,
} from "./sync-offer.ts";
import { type ChatListSnapshot } from "./sync/chat-list.ts";
import { noticeable } from "./sync/chats-view.ts";
import {
  fakeCloud,
  fakeRuntimeClient,
  runtime,
  summary,
  until,
} from "./sync/fakes.test-support.ts";
import { SyncHub } from "./sync/hub.ts";
import { memoryKv } from "./sync/kv.ts";
import { onlyPage } from "./sync/pages.ts";
import { waitLine } from "./sync/web-window.ts";
import { type ChatSummary } from "./sync/wire.ts";
import {
  pairThemes,
  parseJsonc,
  parseVsCodeTheme,
  readZip,
  themesFromVsix,
  vsCodeColor,
} from "./theme-import.ts";
import { previewThemeSelection } from "./theme-selection.ts";
import {
  BUILT_IN_THEMES,
  CAVEMAN_THEME_ID,
  THEME_TOKEN_NAMES,
  contrast,
  ensureContrast,
  findTheme,
  hexToHslTriple,
  themeHalf,
  themeTokens,
} from "./themes.ts";
import {
  actionVerb,
  iconOf,
  isDesktopTool,
  lineOf,
  plainCommand,
  readCommand,
  readDesktop,
  summarizeParts,
  type ToolPart,
} from "./tool-actions.ts";
import {
  diffPreview,
  docSummary,
  fromMarkdown,
  mergeFiles,
  turnEdits,
} from "./transcript-artifacts.ts";
import { exportName, transcriptMarkdown } from "./transcript-export.ts";
import { type Artifact, type ToolItem, type TranscriptItem } from "./transcript-model.ts";
import { SessionModel, resetTime } from "./transcript.ts";
import { unseenSessions } from "./unseen.ts";
import { applyWorkspaceChange, catchUpMs, withPushes } from "./workspace-feed.ts";
import {
  isAbsolutePath,
  outsideWorkspace,
  sameArtifacts,
  withWorkspacePaths,
  workspacePath,
  workspaceText,
} from "./workspace-paths.ts";
import {
  finalizeReport,
  prepareReport,
  type ReportEnvironment,
} from "@caveman-app/bug-report/node";
import {
  LEGACY_RUNTIME,
  PROTOCOL_REVISION,
  SessionProtocolError,
  type BugReportPrepared,
  type CloudComputerRow,
  type Environment,
  type EnvironmentBuild,
  type Project,
  type ProjectSource,
  type RuntimeHello,
  type SessionEvent,
  type Settings,
  type SnoozeOption,
  type Workspace,
} from "@caveman-app/session-protocol";
import { type Client, type ConnectionState } from "@caveman-app/session-protocol/client";
import {
  newDeviceKeyPair,
  type DeviceKey,
  verifyStatement,
  webCryptoDeviceKey,
} from "@caveman-app/session-protocol/devices";
import { editsOf, preparedView } from "@caveman-app/shared/bugReportWire";
import { mkdtempSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deflateRawSync, gunzipSync } from "node:zlib";
import { Fragment, createElement, useMemo } from "react";
import { afterEach, beforeEach, describe, expect, it, test, vi } from "vitest";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("state/actions", () => {
  test("each command's latest run, from its terminals", () => {
    const runs = latestRuns([
      {
        terminal_id: "t1",
        title: "pnpm test",
        command: "pnpm test",
        cwd: ".",
        created_at: "2026-10-18T10:00:00.000Z",
        exited: true,
        exit_code: 1,
        exited_at: "2026-10-18T10:00:04.000Z",
      },
      {
        terminal_id: "t2",
        title: "pnpm test",
        command: "pnpm test",
        cwd: ".",
        created_at: "2026-10-18T10:01:00.000Z",
        exited: true,
        exit_code: 0,
        exited_at: "2026-10-18T10:01:04.200Z",
      },
      {
        terminal_id: "t3",
        title: "pnpm dev",
        command: "pnpm dev",
        cwd: ".",
        created_at: "2026-10-18T10:02:00.000Z",
        exited: false,
      },
      {
        terminal_id: "t4",
        title: "Terminal",
        cwd: ".",
        created_at: "2026-10-18T10:03:00.000Z",
        exited: false,
      },
      {
        terminal_id: "t5",
        title: "sleep 9",
        command: "sleep 9",
        cwd: ".",
        created_at: "2026-10-18T10:04:00.000Z",
        exited: true,
        exit_code: 0,
        signal: "2",
        exited_at: "2026-10-18T10:04:01.000Z",
      },
    ]);
    expect(runs.get("pnpm test")).toEqual({
      state: "passed",
      terminalId: "t2",
      startedAt: Date.parse("2026-10-18T10:01:00.000Z"),
      endedAt: Date.parse("2026-10-18T10:01:04.200Z"),
      code: 0,
    });
    expect(runs.get("pnpm dev")).toMatchObject({ state: "running", terminalId: "t3" });
    // Ctrl-C ends a run with code 0 and a signal: not a pass.
    expect(runs.get("sleep 9")).toMatchObject({ state: "failed", code: null });
    // A plain shell is no action's run.
    expect(runs.size).toBe(3);
  });

  test("a run's length reads short", () => {
    expect(runLength(4_200)).toBe("4.2s");
    expect(runLength(18_000)).toBe("18s");
    expect(runLength(125_000)).toBe("2m 05s");
    expect(runLength(3_780_000)).toBe("1h 3m");
  });

  test("a new action's id is free and fits script.<id>.run", () => {
    expect(actionId("Deploy preview", new Set())).toBe("deploy-preview");
    expect(actionId("Deploy preview", new Set(["deploy-preview", "deploy-preview-2"]))).toBe(
      "deploy-preview-3",
    );
    expect(actionId("db:migrate", new Set())).toBe("db-migrate");
    expect(actionId("🚀", new Set())).toBe("action");
    expect(actionId("a very long name for an action indeed", new Set())).toMatch(
      /^[a-z0-9][a-z0-9-]{0,23}$/,
    );
  });

  test("an action without an icon gets one from its words", () => {
    expect(actionIcon({ name: "Test", command: "pnpm test" })).toBe("test");
    expect(actionIcon({ name: "Typecheck", command: "pnpm typecheck" })).toBe("lint");
    expect(actionIcon({ name: "db:migrate", command: "pnpm run db:migrate" })).toBe("configure");
    expect(actionIcon({ name: "Dev server", command: "pnpm dev" })).toBe("play");
    expect(actionIcon({ name: "Anything", command: "x", icon: "debug" })).toBe("debug");
  });
});

describe("state/appearance", () => {
  /** Just the parts of <html> applyAppearance touches. */
  function fakeHtml() {
    const classes = new Set<string>(["dark"]);
    const props = new Map<string, string>();
    const html = {
      classList: {
        toggle: (name: string, on: boolean) => (on ? classes.add(name) : classes.delete(name)),
      },
      style: {
        colorScheme: "",
        fontSize: "",
        setProperty: (name: string, value: string) => props.set(name, value),
        removeProperty: (name: string) =>
          name === "font-size" ? (html.style.fontSize = "") : props.delete(name),
      },
      dataset: {} as Record<string, string>,
    };
    vi.stubGlobal("document", { documentElement: html });
    return { html, classes, props };
  }

  afterEach(() => vi.unstubAllGlobals());

  describe("MONO_FONTS", () => {
    it("names every concrete face before a generic keyword, and ends on monospace", () => {
      for (const { stack } of Object.values(MONO_FONTS)) {
        if (stack === null) continue;
        const families = stack.split(",").map((f) => f.trim());
        const firstGeneric = families.findIndex((f) => /^(ui-monospace|monospace)$/.test(f));
        expect(
          families.slice(firstGeneric).every((f) => !/^"?SF Mono"?$|^SFMono-Regular$/.test(f)),
          stack,
        ).toBe(true);
        expect(families.at(-1)).toBe("monospace");
      }
    });
  });

  describe("applyAppearance", () => {
    it("applies theme, text size, code font and density, and undoes them back to the defaults", () => {
      const { html, classes, props } = fakeHtml();
      vi.stubGlobal("matchMedia", () => ({ matches: false }));
      // SF Mono is the default now (fonts.css, ); JetBrains Mono is the one a person picks.
      applyAppearance({
        theme: "light",
        text_size: "larger",
        mono_font: "jetbrains_mono",
        density: "compact",
      });
      expect(classes.has("dark")).toBe(false);
      expect(html.style.colorScheme).toBe("light");
      expect(html.style.fontSize).toBe("20px");
      expect(props.get("--font-jetbrains")).toContain("JetBrains Mono");
      expect(html.dataset.density).toBe("compact");

      applyAppearance({ theme: "dark" });
      expect(classes.has("dark")).toBe(true);
      expect(html.style.fontSize).toBe("");
      expect(props.has("--font-jetbrains")).toBe(false);
      expect(html.dataset.density).toBeUndefined();
    });

    it("spreads a colour theme over the deck tokens, wears a one-sided theme's side, and clears it all for Caveman", () => {
      const { html, classes, props } = fakeHtml();
      vi.stubGlobal("matchMedia", () => ({ matches: false }));
      applyAppearance({ theme: "light", color_theme: "catppuccin-mocha" });
      expect(classes.has("dark")).toBe(false);
      expect(props.get("--background")).toBe(hexToHslTriple("#eff1f5"));
      expect(html.dataset.theme).toBe("catppuccin-mocha");

      applyAppearance({ theme: "light", color_theme: "monokai" });
      expect(classes.has("dark")).toBe(true);
      expect(props.get("--background")).toBe(hexToHslTriple("#272822"));

      applyAppearance({
        theme: "dark",
        color_theme: "custom:mine",
        custom_themes: [{ id: "custom:mine", name: "Mine", dark: findTheme("nord").dark! }],
      });
      expect(props.get("--background")).toBe(hexToHslTriple("#2e3440"));

      // The desktop is told the theme's own side, never one read back from prefers-color-scheme (that would loop).
      const setTheme = vi.fn();
      vi.stubGlobal("window", { cavemanDesktop: { setTheme } });
      vi.stubGlobal("matchMedia", () => ({ matches: true }));
      applyAppearance({ theme: "system", color_theme: "monokai" });
      vi.stubGlobal("matchMedia", () => ({ matches: false }));
      applyAppearance({ theme: "system", color_theme: "monokai" });
      applyAppearance({ theme: "system", color_theme: "nord" });
      expect(setTheme.mock.calls).toEqual([["dark"], ["dark"], ["system"]]);

      applyAppearance({ theme: "dark", color_theme: "caveman" });
      expect([...props.keys()].filter((k) => k !== "--font-jetbrains")).toEqual([]);
      expect(html.dataset.theme).toBeUndefined();
    });

    it("follows the OS for System", () => {
      const { classes } = fakeHtml();
      vi.stubGlobal("matchMedia", () => ({ matches: true }));
      applyAppearance({ theme: "system" });
      expect(classes.has("dark")).toBe(true);
      vi.stubGlobal("matchMedia", () => ({ matches: false }));
      applyAppearance({});
      expect(classes.has("dark")).toBe(false);
    });
  });
});

describe("state/bug-report", () => {
  // The preview's promise: what it shows is exactly what Send sends. These run the
  // real pipeline (prepareReport, preparedView, finalizeReport from
  // @caveman-app/shared) and hold the page's model to it.

  const env: ReportEnvironment = {
    appVersion: "1.4.0",
    buildChannel: "stable",
    platform: "darwin",
    osVersion: "25",
    arch: "arm64",
    homeDir: "/Users/ada",
    userName: "ada",
  };

  function prepared() {
    const dir = mkdtempSync(join(tmpdir(), "web-report-"));
    const at = new Date().toISOString();
    const log = join(dir, "desktop.log");
    const events = join(dir, "events.log");
    writeFileSync(log, `${at} runtime: failed for ada@x.io with Bearer abc123def456ghi`);
    writeFileSync(events, `${at} provider: \`\`\`\nsecret code\n\`\`\``);
    for (const f of [log, events]) utimesSync(f, Date.now() / 1000, Date.now() / 1000);
    const report = prepareReport(
      {
        surface: "chat",
        error: { name: "TypeError", message: "boom" },
        context: { providerId: "codex", threadId: "t1" },
        threadExcerpt: "person: hi\n```\nconst x = 1\n```",
        screenshot: new Uint8Array([1, 2, 3]),
      },
      [
        { name: "desktop.log", path: log, code: false },
        { name: "provider-events.log", path: events, code: true },
      ],
      env,
    );
    // Through JSON, as the wire carries it.
    return { report, view: JSON.parse(JSON.stringify(preparedView(report))) as BugReportPrepared };
  }

  const tarNames = (gz: Buffer) => {
    const tar = gunzipSync(gz);
    const names: string[] = [];
    for (let at = 0; at + 512 <= tar.length;) {
      const name = tar
        .subarray(at, at + 100)
        .toString("utf8")
        .replace(/\0.*$/s, "");
      if (!name) break;
      names.push(name);
      at +=
        512 +
        Math.ceil(parseInt(tar.subarray(at + 124, at + 136).toString("ascii"), 8) / 512) * 512;
    }
    return names;
  };

  describe("the preview shows exactly what Send sends", () => {
    const draft = {
      title: "  Chat   crashed  ",
      summary: ["What happened\nIt broke. Key sk-", "ant-api03-zzzzzzzzzzzzzzzzzzzz"].join(""),
      note: "me: ada@x.io",
    };
    const cases: ReadonlyArray<Include> = [
      { logs: true, screenshot: false, thread_excerpt: false, code: false },
      { logs: true, screenshot: true, thread_excerpt: true, code: false },
      { logs: true, screenshot: true, thread_excerpt: true, code: true },
      { logs: false, screenshot: false, thread_excerpt: true, code: false },
      { logs: false, screenshot: false, thread_excerpt: false, code: false },
    ];
    it.each(cases)("with %o", (include) => {
      const { report, view } = prepared();
      const sent = finalizeReport(report, editsOf({ ...draft, include }));
      const { redaction: _shownRedaction, ...shown } = reportPart(view, draft, include);
      const { redaction, ...actual } = sent.payload;
      expect(shown).toEqual(actual);
      expect(redaction.version).toBe(view.redaction.version);
      // The files and excerpt the preview lists are the logs part's entries.
      const expected = [
        ...filesSent(view, include).map((f) => `logs/${f.name}`),
        ...(excerptSent(view, include) !== undefined ? ["thread-excerpt.txt"] : []),
      ];
      expect(sent.logs ? tarNames(sent.logs) : []).toEqual(expected);
      expect(sent.screenshot !== undefined).toBe(include.screenshot);
    });

    it("starts with only the logs on", () => {
      const { view } = prepared();
      expect(initialInclude(view)).toEqual({
        logs: true,
        screenshot: false,
        thread_excerpt: false,
        code: false,
      });
      expect(initialInclude({ files: [] }).logs).toBe(false);
    });

    it("keeps code out of the excerpt unless code is on", () => {
      const { view } = prepared();
      expect(
        excerptSent(view, { logs: true, screenshot: false, thread_excerpt: true, code: false }),
      ).not.toContain("const x");
      expect(
        excerptSent(view, { logs: true, screenshot: false, thread_excerpt: true, code: true }),
      ).toContain("const x");
      expect(
        excerptSent(view, { logs: true, screenshot: false, thread_excerpt: false, code: true }),
      ).toBeUndefined();
    });

    it("warns when the person types a secret", () => {
      expect(
        typed(["my key is gh", "p_abcdefghijklmnopqrstuvwxyz0123456789"].join(""), { code: false }),
      ).toMatchObject({ removed: 1 });
      expect(typed("it crashed twice", { code: false }).removed).toBe(0);
    });
  });

  describe("removedLine", () => {
    it("says what the rules removed, grouped", () => {
      expect(removedLine({ email: 2, bearer: 1, openai_key: 1, home_path: 14 })).toBe(
        "Removed 2 emails, 2 keys, tokens or passwords and your name in 14 paths.",
      );
      expect(removedLine({})).toBeNull();
    });
  });

  describe("threadExcerpt", () => {
    const items = [
      { kind: "user", id: "1", text: "fix the build", at: "", delivery: "message" },
      { kind: "tool", id: "2" },
      { kind: "reasoning", id: "3", text: "secret thoughts", streaming: false },
      { kind: "assistant", id: "4", text: "x".repeat(3000), streaming: false, at: "" },
      { kind: "notice", id: "5", tone: "error", text: "The engine stopped: 500" },
      { kind: "notice", id: "6", tone: "info", text: "model switched" },
    ] as unknown as ReadonlyArray<TranscriptItem>;

    it("keeps messages, answers and errors, never tools or reasoning, newest last and bounded", () => {
      const text = threadExcerpt(items);
      expect(text.startsWith("person: fix the build")).toBe(true);
      expect(text.endsWith("error: The engine stopped: 500")).toBe(true);
      expect(text).not.toContain("secret thoughts");
      expect(text).not.toContain("model switched");
      expect(text).toContain("[…]");
      expect(threadExcerpt(items, 100).length).toBeLessThanOrEqual(100);
    });
  });

  describe("backends and plumbing", () => {
    it("calls the runtime's methods with the request and the person's edits", async () => {
      const call = vi.fn(async (method: string) => ({ method }));
      const backend = runtimeBackend({ call } as never);
      await backend.prepare(
        { surface: "chat", error: { message: "x" }, threadId: "t1", threadExcerpt: "e" },
        "AAAA",
      );
      expect(call).toHaveBeenLastCalledWith("bug_report.prepare", {
        surface: "chat",
        error: { message: "x" },
        thread_id: "t1",
        thread_excerpt: "e",
        screenshot_png_base64: "AAAA",
      });
      await backend.send(
        "r1",
        { title: "t", summary: "s", note: " " },
        { logs: true, screenshot: false, thread_excerpt: false, code: false },
      );
      expect(call).toHaveBeenLastCalledWith(
        "bug_report.send",
        expect.objectContaining({
          report_id: "r1",
          title: "t",
          summary: "s",
          include: { logs: true, screenshot: false, thread_excerpt: false, code: false },
        }),
      );
      expect(call.mock.calls.at(-1)![1 as never]).not.toHaveProperty("note");
    });

    it("queues through the desktop when the runtime is down, with no model to describe it", async () => {
      const bridge = {
        screenshot: vi.fn(),
        prepare: vi.fn(async () => ({}) as BugReportPrepared),
        queue: vi.fn(async () => ({}) as never),
        done: vi.fn(),
      };
      const backend = desktopBackend(bridge);
      expect(backend.describe).toBeUndefined();
      await backend.send(
        "r1",
        { title: "t", summary: "s", note: "n" },
        { logs: true, screenshot: false, thread_excerpt: false, code: false },
      );
      expect(bridge.queue).toHaveBeenCalledWith(
        expect.objectContaining({ report_id: "r1", note: "n" }),
      );
    });

    it("opens the preview by event and sends nothing", () => {
      const target = new EventTarget();
      vi.stubGlobal("window", target);
      const seen: unknown[] = [];
      target.addEventListener(REPORT_EVENT, (e) => seen.push((e as CustomEvent).detail));
      reportProblem({ surface: "runtime", error: { message: "gone" } });
      expect(seen).toEqual([{ surface: "runtime", error: { message: "gone" } }]);
      vi.unstubAllGlobals();
    });

    it("reads any thrown value as an error", () => {
      expect(reportedError(new TypeError("bad"))).toMatchObject({
        name: "TypeError",
        message: "bad",
      });
      expect(reportedError("plain")).toEqual({ message: "plain" });
      expect(reportedError({ code: 1 })).toEqual({ message: '{"code":1}' });
    });

    it("says where a report stands", () => {
      expect(statusLine({ state: "sent", server_status: "fixed", fixed_in_version: "1.5.0" })).toBe(
        "Fixed in 1.5.0",
      );
      expect(statusLine({ state: "sent", server_status: "received", duplicate_of: "x" })).toBe(
        "Sent: others reported this too",
      );
      expect(statusLine({ state: "queued", last_error: "Couldn't reach Caveman." })).toBe(
        "Couldn't reach Caveman.",
      );
      expect(statusLine({ state: "failed" })).toBe("Not sent");
    });
  });
});

describe("state/cache-expiry", () => {
  const at = "2026-10-20T12:00:00.000Z";
  const now = Date.parse(at);
  const report = (model = "claude-sonnet-4-6") => ({ model, at });
  const event = (
    cursor: number,
    type: SessionEvent["type"],
    payload: unknown,
    extra = {},
  ): SessionEvent => ({ session_id: "s", cursor, at, type, payload, ...extra }) as SessionEvent;
  const usage = (over = {}) => ({
    model: "claude-sonnet-4-6",
    input_tokens: 20,
    output_tokens: 10,
    cache_read_tokens: 100,
    cache_write_tokens: 0,
    cost: null,
    ...over,
  });

  describe("default-retention estimates (not provider guarantees)", () => {
    test.each([
      [0, "~5m remaining"],
      [30_000, "~4m 30s remaining"],
      [299_001, "~1s remaining"],
      [300_000, "Likely expired"],
      [86_400_000, "Likely expired"],
    ])("Claude at age %i", (age, label) => {
      expect(cacheExpiry(report("anthropic/claude-opus-4-6"), now + age).label).toBe(label);
    });
    test.each([
      [0, "~5m–10m remaining"],
      [300_000, "May expire within ~5m"],
      [599_999, "May expire within ~1s"],
      [600_000, "Likely expired"],
    ])("OpenAI at age %i", (age, label) => {
      expect(cacheExpiry(report("openai/gpt-5.4"), now + age).label).toBe(label);
    });
    test.each(["o1", "o3-mini", "o4-mini", "gpt-5.4"])("recognizes %s", (model) => {
      expect(cacheExpiry(report(model), now).label).toBe("~5m–10m remaining");
    });
    test.each([null, undefined])("no report: %s", (r) =>
      expect(cacheExpiry(r, now).label).toBe("No cache reported"),
    );
    test.each(["unknown", "gemini-3", "my-gpt-proxy", "openrouter/claude-opus-4-6"])(
      "does not guess %s",
      (model) => {
        expect(cacheExpiry(report(model), now).label).toBe("Expiry unavailable");
      },
    );
    test("rejects invalid timestamps and clock skew", () => {
      expect(cacheExpiry({ ...report(), at: "bad" }, now).label).toBe("Expiry unavailable");
      expect(cacheExpiry(report(), now - 1).label).toBe("Expiry unavailable");
      expect(cacheExpiry(report(), NaN).label).toBe("Expiry unavailable");
    });
    test("every countdown second agrees with an independent deadline calculation", () => {
      for (let seconds = 0; seconds < 300; seconds++) {
        const label = cacheExpiry(report(), now + seconds * 1000).label;
        const parts = /^~(?:(\d+)m)?(?: ?(\d+)s)? remaining$/.exec(label)!;
        expect(Number(parts[1] ?? 0) * 60 + Number(parts[2] ?? 0)).toBe(300 - seconds);
      }
    });
  });

  describe("real transcript event folding", () => {
    test("reads and writes refresh from event time, never from replay/open time; duplicates cannot refresh", () => {
      const m = new SessionModel();
      m.apply(event(1, "usage", usage()));
      expect(m.cacheReport).toEqual(report());
      expect(cacheExpiry(m.cacheReport, now + 600_000).label).toBe("Likely expired");
      const later = new Date(now + 60_000).toISOString();
      m.apply(
        event(2, "usage", usage({ cache_read_tokens: 0, cache_write_tokens: 100 }), { at: later }),
      );
      expect(cacheExpiry(m.cacheReport, now + 60_000).label).toBe("~5m remaining");
      m.apply(event(2, "usage", usage(), { at: new Date(now + 120_000).toISOString() }));
      expect(m.cacheReport?.at).toBe(later);
      m.apply(event(3, "context.updated", { used_tokens: 5000, window_tokens: 200_000 }));
      expect(m.cacheReport?.at).toBe(later);
      expect(m.snapshot().items).toEqual([]);
    });
    test("zero cached tokens clear the previous report", () => {
      const m = new SessionModel();
      m.apply(event(1, "usage", usage()));
      m.apply(event(2, "usage", usage({ cache_read_tokens: 0 })));
      expect(m.cacheReport).toBeNull();
    });
    test.each([
      ["session.restored", { at: 0 }],
      ["compaction.started", {}],
      ["compaction.done", { status: "completed" }],
      ["turn.started", { engine: "codex", model: "gpt-5.4" }],
      ["model.routed", { model: "gpt-5.4" }],
    ] as const)("%s invalidates an old prefix", (type, payload) => {
      const m = new SessionModel();
      m.apply(event(1, "usage", usage()));
      m.apply(event(2, type, payload));
      expect(m.cacheReport).toBeNull();
    });
    test("a subagent's usage or route does not replace the main context's report", () => {
      const m = new SessionModel();
      m.apply(event(1, "usage", usage()));
      m.apply(event(2, "usage", usage({ model: "gpt-5.4" }), { parent_item_id: "subagent" }));
      m.apply(event(3, "model.routed", { model: "gpt-5.4" }, { parent_item_id: "subagent" }));
      expect(m.cacheReport).toEqual(report());
    });
  });
});

describe("state/caveman-version", () => {
  describe("cavemanVersionOnce", () => {
    test("asks once per chat and message: toggling back or a remount reads what came back", async () => {
      let asks = 0;
      const ask = () => (asks++, Promise.resolve("Same answer."));
      expect(await cavemanVersionOnce("s1", "m1", ask)).toBe("Same answer.");
      expect(await cavemanVersionOnce("s1", "m1", ask)).toBe("Same answer.");
      expect(asks).toBe(1);
      // Another message, or the same id in another chat, is its own rewrite.
      await cavemanVersionOnce("s1", "m2", ask);
      await cavemanVersionOnce("s2", "m1", ask);
      expect(asks).toBe(3);
    });

    test("two asks while the first is out share it", async () => {
      let asks = 0;
      let finish!: (text: string) => void;
      const ask = () => (asks++, new Promise<string>((resolve) => (finish = resolve)));
      const a = cavemanVersionOnce("s3", "m1", ask);
      const b = cavemanVersionOnce("s3", "m1", ask);
      finish("short");
      expect(await Promise.all([a, b])).toEqual(["short", "short"]);
      expect(asks).toBe(1);
    });

    test("a failed ask is forgotten, so trying again asks again", async () => {
      let asks = 0;
      const failing = () => (asks++, Promise.reject(new Error("engine_unavailable")));
      await expect(cavemanVersionOnce("s4", "m1", failing)).rejects.toThrow("engine_unavailable");
      expect(await cavemanVersionOnce("s4", "m1", () => (asks++, Promise.resolve("ok")))).toBe(
        "ok",
      );
      expect(asks).toBe(2);
    });
  });
});

describe("state/chat-client-scope", () => {
  // A pane showing a chat on another computer talks to it through the sync hub's pooled connection (PaneFrame's
  // ChatClientScope), not the window's own. What its surfaces set up on that connection (a command's live output, the
  // Computer view's screencast, a terminal's attach) is gone when it drops; they set it up again when `connection`
  // changes. The real SyncHub, runtime pool, ChatClientScope and surface hooks; the box's socket is a fake.

  // A page's animation frames, which node has none of: LiveOutput renders a command's output once per frame.
  Object.assign(globalThis, {
    requestAnimationFrame: (cb: () => void) => setTimeout(cb, 0),
    cancelAnimationFrame: clearTimeout,
  });

  const hubs: SyncHub[] = [];
  afterEach(() => {
    for (const hub of hubs.splice(0)) hub.stop();
  });

  /** A window on This Mac with a chat that runs on a Cloud computer, open in a pane: the box's socket, as the pool holds it. */
  async function paneOnTheBox() {
    const cloud = fakeCloud();
    const home = fakeRuntimeClient();
    const box = fakeRuntimeClient();
    let socket: ((state: ConnectionState, error?: Error) => void) | undefined;
    const hub = new SyncHub({
      pages: onlyPage(),
      api: cloud.api,
      kv: memoryKv(),
      home: () => ({ runtimeId: "rt-mac", client: home.client }),
      endpoint: (id) => ({ url: `wss://relay.test/${id}`, token: "t" }),
      connect: ((
        _url: string,
        _token: unknown,
        onState?: (state: ConnectionState, error?: Error) => void,
      ) => {
        socket = onState;
        queueMicrotask(() => onState?.("open"));
        return box.client;
      }) as never,
    });
    hubs.push(hub);
    hub.start();
    cloud.runtime(runtime("rt-box"));
    cloud.put(summary("s1", { runtime_id: "rt-box", workspace_id: "w1" }));
    await until(() => hub.summary("s1") !== undefined);
    // The pane's transcript reads the chat from the box, holding its connection (useSession, hub.openFeed).
    hub.openFeed("s1", { reset: () => undefined, apply: () => undefined }, () => undefined);
    await until(() => hub.pool.link("rt-box") === "open");

    const Watch = () => (useLiveCommandOutput("w1", "item-1", true), null);
    const Screen = () => {
      const { client, connection } = useRuntimeClient();
      const source = useMemo(() => (client ? computerSource(client, "w1") : null), [client]);
      useLive(source, true, connection);
      return null;
    };
    // The window's own runtime stays up throughout: its reconnect counter never moves.
    const window = {
      status: "connected",
      client: home.client,
      connection: 1,
    } as unknown as RuntimeContextValue;
    const page = await mount(null);
    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
    const surfaces = createElement(Fragment, null, createElement(Watch), createElement(Screen));
    await page.render(
      createElement(RuntimeFixture, {
        value: window,
        children: createElement(ChatClientScope, {
          client: chatClientFor(hub, "s1"),
          children: surfaces,
        }),
      }),
    );
    await page.settle();
    const count = (method: string) =>
      box.calls.filter(
        (c) => c.method === method && (c.params as { enabled?: boolean }).enabled !== false,
      ).length;
    return {
      socket: (state: ConnectionState, error?: Error) => socket!(state, error),
      page,
      watches: () => count("tool.watch"),
      screencasts: () => count("computer.screencast"),
    };
  }

  test("a chat on another computer: its live command output and Computer view come back after that computer's connection drops", async () => {
    const pane = await paneOnTheBox();
    expect({ watches: pane.watches(), screencasts: pane.screencasts() }).toEqual({
      watches: 1,
      screencasts: 1,
    });

    // The relay link to the box blips and reconnects: the runtime forgot this connection's watch and screencast.
    pane.socket("connecting");
    pane.socket("open");
    await pane.page.settle();
    expect({ watches: pane.watches(), screencasts: pane.screencasts() }).toEqual({
      watches: 2,
      screencasts: 2,
    });
  });

  test("a chat on another computer: a path that went under its connection, which says open again, sets them up again too", async () => {
    const pane = await paneOnTheBox();
    // connectDirect: the relay went while the direct channel carried the calls, so what was set up on it is gone.
    pane.socket("open");
    await pane.page.settle();
    expect({ watches: pane.watches(), screencasts: pane.screencasts() }).toEqual({
      watches: 2,
      screencasts: 2,
    });
  });
});

describe("state/chat-servers", () => {
  describe("chatServers", () => {
    test("keeps only the servers this chat started, by port", () => {
      const read = chatServers({
        servers: [
          {
            port: 5173,
            url: "http://localhost:5173",
            process_name: "node",
            pid: 41,
            started_by: "agent",
          },
          // Another chat's, or one nobody here started: listed for the new tab, not for this chat.
          { port: 8080, url: "http://localhost:8080", process_name: "python3" },
          {
            port: 3000,
            url: "http://localhost:3000",
            pid: 42,
            started_by: "terminal",
            terminal_id: "term-1",
          },
        ],
        can_stop: true,
      });
      expect(read.canStop).toBe(true);
      expect(read.servers).toEqual([
        {
          port: 3000,
          url: "http://localhost:3000",
          pid: 42,
          startedBy: "terminal",
          processName: null,
          terminalId: "term-1",
        },
        {
          port: 5173,
          url: "http://localhost:5173",
          pid: 41,
          startedBy: "agent",
          processName: "node",
          terminalId: null,
        },
      ]);
    });

    test("an older runtime's answer lists none and can't stop", () => {
      expect(
        chatServers({
          servers: [{ port: 5173, url: "http://localhost:5173", process_name: "node" }],
        }),
      ).toEqual({ servers: [], canStop: false });
    });

    test("a server without a pid can't be stopped, so it isn't listed as the chat's", () => {
      expect(
        chatServers({
          servers: [{ port: 5173, url: "http://localhost:5173", started_by: "agent" }],
          can_stop: true,
        }).servers,
      ).toEqual([]);
    });
  });

  test("serverMeta says who started it, then its process", () => {
    const base = { port: 1, url: "http://localhost:1", pid: 7, terminalId: null };
    expect(serverMeta({ ...base, startedBy: "agent", processName: "node" })).toBe("Agent · node");
    expect(serverMeta({ ...base, startedBy: "terminal", processName: null })).toBe("Terminal");
    expect(serverKey({ pid: 7, port: 1 })).toBe("7:1");
  });

  describe("stopChatServer", () => {
    const refused = (reason: string) =>
      new SessionProtocolError({
        code: -32004,
        message: "shares a process group",
        data: { reason },
      } as never);
    const clientThat = (fail: Error | null) => {
      const calls: Array<{ method: string; params: unknown }> = [];
      const client = {
        call: async (method: string, params: unknown) => {
          calls.push({ method, params });
          if (fail) throw fail;
          return {};
        },
      } as unknown as Client;
      return { client, calls };
    };
    const terminalServer = {
      pid: 7,
      port: 5173,
      startedBy: "terminal" as const,
      terminalId: "term-1",
    };

    test("asks the runtime to stop the server's job", async () => {
      const { client, calls } = clientThat(null);
      const runs: string[] = [];
      await stopChatServer(client, "w1", terminalServer, async (_c, _w, t) => void runs.push(t));
      expect(calls).toMatchObject([
        { method: "workspace.servers.stop", params: { workspace_id: "w1", pid: 7, port: 5173 } },
      ]);
      expect(runs).toEqual([]);
    });

    test("an action's own process (its terminal's group) stops as its run does", async () => {
      const { client } = clientThat(refused("invalid_state"));
      const runs: string[] = [];
      await stopChatServer(client, "w1", terminalServer, async (_c, _w, t) => void runs.push(t));
      expect(runs).toEqual(["term-1"]);
    });

    test("an agent's server the runtime refuses says why; no terminal is touched", async () => {
      const { client } = clientThat(refused("invalid_state"));
      const runs: string[] = [];
      await expect(
        stopChatServer(
          client,
          "w1",
          { ...terminalServer, startedBy: "agent", terminalId: null },
          async (_c, _w, t) => void runs.push(t),
        ),
      ).rejects.toThrow("shares a process group");
      expect(runs).toEqual([]);
    });

    test("a server that is gone is not retried through its terminal", async () => {
      const { client } = clientThat(refused("not_found"));
      await expect(
        stopChatServer(client, "w1", terminalServer, async () => undefined),
      ).rejects.toBeInstanceOf(SessionProtocolError);
    });
  });
});

describe("state/cloud-offer", () => {
  // The one-time offer to use a subscription in Cloud (state/cloud-offer.ts): what it reads back from storage, when a
  // Cloud start may show it, and what it says.

  const CLAUDE = { engine: "claude-agent", approve: "Claude" } as const;
  const CHATGPT = { engine: "codex", approve: "ChatGPT" } as const;

  describe("what is read back", () => {
    test("nothing, damaged or foreign storage reads as never asked", () => {
      for (const raw of [
        null,
        "",
        "{",
        "null",
        "7",
        '{"answer":"maybe","shown":"2"}',
        '{"shown":-3}',
      ]) {
        expect(readCloudOffer(raw)).toEqual({ answer: null, shown: 0 });
      }
    });

    test("an answer and how often the offer was shown are kept", () => {
      expect(readCloudOffer('{"answer":"no","shown":2}')).toEqual({ answer: "no", shown: 2 });
      expect(readCloudOffer('{"answer":"yes","shown":1.9}')).toEqual({ answer: "yes", shown: 1 });
      expect(readCloudOffer('{"answer":null,"shown":1}')).toEqual({ answer: null, shown: 1 });
    });
  });

  describe("when a Cloud start shows it", () => {
    test("the first time, when a plan here could be carried to Cloud", () => {
      expect(mayOfferCloud({ answer: null, shown: 0 }, [CLAUDE])).toBe(true);
    });

    test("never once answered, whichever the answer", () => {
      expect(mayOfferCloud({ answer: "yes", shown: 1 }, [CLAUDE])).toBe(false);
      expect(mayOfferCloud({ answer: "no", shown: 1 }, [CLAUDE])).toBe(false);
    });

    test("not when there is nothing to approve (no plan login here, or it is connected already)", () => {
      expect(mayOfferCloud({ answer: null, shown: 0 }, [])).toBe(false);
    });

    test("an offer shows the first time only, answered or not, then is left to Settings", () => {
      expect(mayOfferCloud({ answer: null, shown: MAX_SHOWN - 1 }, [CLAUDE])).toBe(true);
      expect(mayOfferCloud({ answer: null, shown: MAX_SHOWN }, [CLAUDE])).toBe(false);
    });
  });

  describe("what it says", () => {
    test("names the subscription, or both", () => {
      expect(cloudOfferTitle([CLAUDE])).toBe("Use your Claude subscription here too?");
      expect(cloudOfferTitle([CHATGPT])).toBe("Use your ChatGPT subscription here too?");
      expect(cloudOfferTitle([CLAUDE, CHATGPT])).toBe(
        "Use your Claude and ChatGPT subscriptions here too?",
      );
    });
  });
});

describe("state/cloud-start-options", () => {
  // What a chat started on Cloud takes from the turn picked for it, through the #start link anyone can send: the model,
  // effort, speed and mode, never permissions or a login, and a start that picked permissions is refused, not run on others.

  const store = (m: Map<string, string>) => ({
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  });
  const adopt = (start: Record<string, unknown>) => {
    const session = new Map<string, string>();
    adoptPendingStart({
      location: {
        hash: new URL(startLink("https://app.caveman.so/code/", start as never)).hash,
        pathname: "/code/",
        search: "",
      },
      history: { replaceState: () => undefined },
      sessionStorage: store(session),
      localStorage: store(new Map()),
    } as unknown as Parameters<typeof adoptPendingStart>[0]);
    return store(session);
  };
  const base = {
    computer_id: "c1",
    repo: "acme/app",
    engine: "claude-agent",
    task: "Fix the header",
  };

  test("a Cloud start takes the model, effort, speed and mode picked, and leaves this computer's login behind", () => {
    expect(
      cloudStartOptions({
        model: "claude-opus",
        effort: "high",
        speed: "fast",
        mode: "grill",
        account_id: "acct-work",
      } as never),
    ).toEqual({ model: "claude-opus", effort: "high", speed: "fast", mode: "grill" });
    expect(cloudStartOptions({})).toBeUndefined();
  });

  test("a Cloud start that picked permissions is refused, so the box keeps it", () => {
    expect(() => cloudStartOptions({ model: "claude-opus", access: "ask" })).toThrow(
      /Permissions picked here can't go with a chat started on Cloud/,
    );
  });

  test("a #start link keeps its picks through the person's Start and onto the chat it starts, and nothing a link may not set", () => {
    const session = adopt({
      ...base,
      options: {
        model: "claude-opus",
        effort: "high",
        access: "full",
        account_id: "acct",
        mode: "yolo",
        speed: 3,
      },
    });
    expect(pendingStart(session)?.options).toEqual({ model: "claude-opus", effort: "high" });
    confirmPendingStart(session);
    expect(pendingStartParams(pendingStart(session)!, "r1", true).options).toEqual({
      model: "claude-opus",
      effort: "high",
    });
    // A link without picks starts on the computer's defaults.
    expect(pendingStartParams(pendingStart(adopt(base))!, "r1", true)).not.toHaveProperty(
      "options",
    );
  });
});

describe("state/cloud-wait", () => {
  // A chat on its way to Cloud from a browser window (cloud-wait.ts): what the front door's wait was, as state. The
  // window waits for the chat's place, goes there by itself, and asks for the place again while it does not come up.

  const storage = () => {
    const data = new Map<string, string>();
    return {
      data,
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
      removeItem: (k: string) => void data.delete(k),
    };
  };
  const online = () => new Date().toISOString();
  const box = (id: string, computer: string, lastSeen: string | null = online()): CloudRuntime => ({
    id,
    name: "acme-web",
    computer_id: computer,
    computer_name: "acme-web",
    computer_driver: "boat",
    last_seen_at: lastSeen,
  });
  const row = (id: string, over: Partial<CloudComputerRow> = {}): CloudComputerRow =>
    ({
      id,
      name: "acme-web",
      driver: "boat",
      size: "4cpu-16gb",
      desired_state: "running",
      observed_state: "starting",
      observed_reason: "booting",
      updated_at: online(),
      ...over,
    }) as CloudComputerRow;
  const START: Omit<PendingStart, "from_link"> = {
    computer_id: "c-web",
    workspace_id: "w1",
    repo: "acme/web",
    engine: "caveman",
    task: "Fix the login page",
  };

  function world(runtimes: CloudRuntime[] = []) {
    const session = storage();
    const local = storage();
    const state = {
      runtimes,
      computers: [] as CloudComputerRow[],
      asked: 0,
      ran: [] as string[],
      now: 1_000_000,
      chosen: [] as string[],
    };
    const wait = new CloudWait({
      session,
      local,
      runtimes: async (): Promise<RuntimesAnswer> => (
        state.asked++,
        { signedIn: true, runtimes: state.runtimes }
      ),
      computers: async () => ({ computers: state.computers }),
      run: async (id) => void state.ran.push(id),
      choose: (r) => (state.chosen.push(r.id), chooseRuntime(local, r)),
      now: () => state.now,
      everyMs: 5,
    });
    return { session, local, state, wait };
  }
  const until = async (check: () => boolean) => {
    for (let i = 0; i < 400 && !check(); i++) await new Promise((r) => setTimeout(r, 5));
    expect(check()).toBe(true);
  };

  test("a chat started in Cloud waits on one line with its seconds, and the window goes to its place the moment it runs", async () => {
    const w = world();
    holdPendingStart(w.session, START);
    w.wait.start();
    await until(() => w.wait.get().waiting !== null);
    expect(w.wait.get()).toEqual({
      waiting: { computerId: "c-web", since: 1_000_000 },
      linked: null,
      failed: null,
    });
    expect(waitLine(CLOUD_WAKING, w.wait.get().waiting!.since, 1_008_200)).toBe("Waking Cloud… 8s");
    expect(w.state.chosen).toEqual([]);

    // A reload meanwhile: the wait counts on from when it began.
    w.wait.stop();
    w.state.now = 1_020_000;
    const again = new CloudWait({
      session: w.session,
      local: w.local,
      runtimes: async () => ({ signedIn: true, runtimes: w.state.runtimes }),
      choose: (r) => (w.state.chosen.push(r.id), chooseRuntime(w.local, r)),
      now: () => w.state.now,
      everyMs: 5,
    });
    again.start();
    await until(() => again.get().waiting !== null);
    expect(again.get().waiting).toEqual({ computerId: "c-web", since: 1_000_000 });

    // Its computer's runtime answers: the window is put there, and the start runs on it (shell/PendingCloudStart).
    w.state.runtimes = [box("rt-web", "c-web")];
    await until(() => w.state.chosen.length === 1);
    expect(chosenRuntime(w.local)?.id).toBe("rt-web");
    expect(again.get()).toEqual({ waiting: null, linked: null, failed: null });
    expect(pendingStart(w.session)?.task).toBe("Fix the login page");
    again.stop();
  });

  test("a window that waits for nothing asks Cloud nothing", async () => {
    const w = world([box("rt-web", "c-web")]);
    w.wait.start();
    await new Promise((r) => setTimeout(r, 40));
    expect(w.state.asked).toBe(0);
    expect(w.wait.get()).toEqual({ waiting: null, linked: null, failed: null });
    w.wait.stop();
  });

  test("a start that came in a link waits for the person's Start before the window goes to its computer; Discard goes back", async () => {
    const w = world([box("rt-web", "c-web")]);
    chooseRuntime(w.local, null);
    w.session.setItem("caveman.cloud.start", JSON.stringify({ ...START, from_link: true }));
    w.wait.start();
    await until(() => w.wait.get().linked !== null);
    // Its computer is up, and nothing connected to it: anyone can send a link.
    expect(w.state.chosen).toEqual([]);
    expect(w.wait.get().linked).toMatchObject({
      start: { task: "Fix the login page", from_link: true },
      runtime: { id: "rt-web" },
    });
    w.wait.confirm();
    expect(w.state.chosen).toEqual(["rt-web"]);
    expect(pendingStart(w.session)?.from_link).toBeUndefined();
    w.wait.stop();

    const other = world([box("rt-web", "c-web")]);
    other.session.setItem("caveman.cloud.start", JSON.stringify({ ...START, from_link: true }));
    other.wait.start();
    await until(() => other.wait.get().linked !== null);
    expect(other.wait.discard()).toMatchObject({ task: "Fix the login page" });
    expect(pendingStart(other.session)).toBeNull();
    expect(other.state.chosen).toEqual([]);
    expect(other.wait.get()).toEqual({ waiting: null, linked: null, failed: null });
    other.wait.stop();
  });

  test("a place that cannot start: the wait goes on, Cloud's reason is kept for whoever asks, and it is asked for again by itself", async () => {
    const w = world();
    holdPendingStart(w.session, START);
    w.state.computers = [
      row("c-web", {
        observed_state: "failed",
        observed_reason: "create instance: quota exceeded in ams (boat 503)",
      }),
    ];
    w.wait.start();
    await until(() => w.wait.get().failed !== null);
    expect(w.wait.get()).toMatchObject({
      waiting: { computerId: "c-web" },
      failed: "create instance: quota exceeded in ams (boat 503)",
    });
    // What the person reads is ours; the raw reason is behind a click.
    expect(CLOUD_FAILED_LINE).toBe("Cloud couldn't start. Trying again.");
    // Asked for again at once, then at most every ASK_AGAIN_MS, however often Cloud is read meanwhile.
    await new Promise((r) => setTimeout(r, 40));
    expect(w.state.ran).toEqual(["c-web"]);
    w.state.now += ASK_AGAIN_MS;
    await until(() => w.state.ran.length === 2);

    // It comes up after all: the window goes there, and says nothing more of the failure.
    w.state.computers = [row("c-web", { observed_state: "running" })];
    w.state.runtimes = [box("rt-web", "c-web")];
    await until(() => w.state.chosen.length === 1);
    expect(w.wait.get()).toEqual({ waiting: null, linked: null, failed: null });
    w.wait.stop();
  });

  test("Cancel gives the start up and hands back what it would have sent, so the words are never lost", async () => {
    const w = world();
    holdPendingStart(w.session, START);
    w.wait.start();
    await until(() => w.wait.get().waiting !== null);
    expect(w.wait.discard()).toMatchObject({ task: "Fix the login page", repo: "acme/web" });
    expect(pendingStart(w.session)).toBeNull();
    expect(w.wait.get().waiting).toBeNull();
    // Its computer coming up later moves nothing.
    w.state.runtimes = [box("rt-web", "c-web")];
    w.wait.kick();
    await new Promise((r) => setTimeout(r, 40));
    expect(w.state.chosen).toEqual([]);
    w.wait.stop();
  });

  test("a chat that moved to Cloud says where it is in its own pane: the window follows it there without a line of its own", async () => {
    const w = world();
    const win = { sessionStorage: w.session, localStorage: w.local } as unknown as Pick<
      Window,
      "sessionStorage" | "localStorage"
    >;
    holdFollow(win, { computer_id: "c-web", workspace_id: "w9" });
    w.wait.start();
    await new Promise((r) => setTimeout(r, 30));
    expect(w.wait.get()).toEqual({ waiting: null, linked: null, failed: null });
    w.state.runtimes = [box("rt-web", "c-web")];
    await until(() => w.state.chosen.length === 1);
    expect(pendingFollow(w.session)).toBeNull();
    w.wait.stop();
  });

  test("a place answers once its runtime was heard within two heartbeats; a failed computer says why, one on its way does not", () => {
    const now = Date.parse("2026-11-10T12:00:00.000Z");
    const heard = (ago: number) => new Date(now - ago).toISOString();
    expect(
      readyRuntime(
        [box("rt-old", "c-web", heard(10 * 60_000)), box("rt-new", "c-web", heard(5_000))],
        "c-web",
        now,
      )?.id,
    ).toBe("rt-new");
    expect(
      readyRuntime([box("rt-old", "c-web", heard(10 * 60_000))], "c-web", now),
    ).toBeUndefined();
    expect(
      readyRuntime(
        [{ ...box("rt-mac", "c-web", heard(1_000)), computer_driver: "local" }],
        "c-web",
        now,
      ),
    ).toBeUndefined();
    expect(notStarting(row("c-web"))).toBeNull();
    expect(notStarting(row("c-web", { observed_state: "failed", observed_reason: "  " }))).toBe(
      "Cloud gave no reason.",
    );
    expect(notStarting(undefined)).toBeNull();
  });
});

describe("state/composer-drafts", () => {
  const memory = (): DraftStorage & { data: Map<string, string> } => {
    const data = new Map<string, string>();
    return {
      data,
      getItem: (k) => data.get(k) ?? null,
      setItem: (k, v) => void data.set(k, v),
      removeItem: (k) => void data.delete(k),
    };
  };

  test("a chat's draft comes back after leaving it, with its pills; sending (an empty draft) clears it", () => {
    const s = memory();
    const ref: ThreadRef = { id: 7, workspace_id: "w2", title: "Auth fix", start: 4, end: 13 };
    writeDraft(s, "chat:w1", { text: "see @Auth fix and finish", refs: [ref] });
    writeDraft(s, "new-chat", { text: "a new idea", refs: [] });
    const back = readDraft(s, "chat:w1")!;
    expect(back.text).toBe("see @Auth fix and finish");
    expect(back.refs).toEqual([{ workspace_id: "w2", title: "Auth fix", start: 4, end: 13 }]);
    expect(restoreRefs(back.text, back.refs).map((r) => [r.title, r.start, r.end])).toEqual([
      ["Auth fix", 4, 13],
    ]);
    writeDraft(s, "chat:w1", { text: "", refs: [] });
    expect(readDraft(s, "chat:w1")).toBeNull();
    expect(readDraft(s, "new-chat")?.text).toBe("a new idea");
    writeDraft(s, "new-chat", { text: "  ", refs: [] });
    expect(s.data.has(DRAFTS_KEY)).toBe(false);
  });

  test("drafts are capped (newest kept) and a broken store reads as empty", () => {
    const s = memory();
    for (let i = 0; i < 55; i++)
      writeDraft(s, `chat:${i}`, { text: `draft ${i}`, refs: [] }, 1000 + i);
    expect(readDraft(s, "chat:0")).toBeNull();
    expect(readDraft(s, "chat:54")?.text).toBe("draft 54");
    expect(Object.keys(JSON.parse(s.data.get(DRAFTS_KEY)!) as object)).toHaveLength(50);
    s.data.set(DRAFTS_KEY, "{not json");
    expect(readDraft(s, "chat:54")).toBeNull();
    // A huge paste is not stored.
    writeDraft(s, "chat:big", { text: "x".repeat(100_001), refs: [] });
    expect(readDraft(s, "chat:big")).toBeNull();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  // Composer.tsx keeps each edit (keepDraft), flushes its box when it unmounts (flushDrafts) and reads it back on mount
  // (keptDraft).
  test("a pasted log too long to store comes back after leaving the box, and goes once the box is sent", () => {
    const s = memory();
    vi.stubGlobal("localStorage", s);
    keepDraft("new-chat:log", { text: "a short note", refs: [] });
    flushDrafts("new-chat:log");
    const log = "x".repeat(150_000);
    keepDraft("new-chat:log", { text: log, refs: [] });
    flushDrafts("new-chat:log");
    expect(keptDraft("new-chat:log")?.text.length).toBe(log.length);
    // Never stored, and the older short draft is not what comes back after a reload.
    expect(readDraft(s, "new-chat:log")).toBeNull();
    keepDraft("new-chat:log", { text: "", refs: [] });
    flushDrafts("new-chat:log");
    expect(keptDraft("new-chat:log")).toBeNull();
  });

  test("a pasted log too long to store outlives the background write while the box stays open", () => {
    vi.useFakeTimers();
    vi.stubGlobal("localStorage", memory());
    const log = "y".repeat(150_000);
    keepDraft("chief:log", { text: log, refs: [] });
    vi.advanceTimersByTime(300);
    expect(keptDraft("chief:log")?.text.length).toBe(log.length);
    // Cut back under the limit, it is stored again.
    keepDraft("chief:log", { text: "y", refs: [] });
    vi.advanceTimersByTime(300);
    expect(keptDraft("chief:log")?.text).toBe("y");
    expect(readDraft(localStorage as DraftStorage, "chief:log")?.text).toBe("y");
  });

  test("a kept pill whose text no longer matches is dropped, the rest get fresh ids", () => {
    const text = "@Auth fix and /review";
    const refs = [
      { workspace_id: "w2", title: "Auth fix", start: 0, end: 9 },
      { workspace_id: "w3", title: "Gone", start: 2, end: 7 },
      { workspace_id: "", title: "review", skill: "review", start: 14, end: 21 },
    ];
    const out = restoreRefs(text, refs);
    expect(out.map((r) => r.title)).toEqual(["Auth fix", "review"]);
    expect(new Set(out.map((r) => r.id)).size).toBe(2);
  });
});

describe("state/desktop", () => {
  afterEach(() => vi.unstubAllGlobals());

  test("page errors reach the desktop by name only, and nothing happens in a browser", () => {
    const listeners = new Map<string, (event: unknown) => void>();
    const telemetry = { step: vi.fn(), crash: vi.fn(), choice: vi.fn(), set: vi.fn() };
    vi.stubGlobal("window", {
      cavemanDesktop: { telemetry },
      addEventListener: (type: string, fn: (event: unknown) => void) => listeners.set(type, fn),
    });
    reportPageErrors();
    listeners.get("error")?.({ error: new TypeError("secret at /Users/me/code.ts") });
    listeners.get("unhandledrejection")?.({ reason: "a string, not an Error" });
    expect(telemetry.crash.mock.calls).toEqual([["TypeError"], ["NonError"]]);
    funnelStep("first_workspace");
    expect(telemetry.step).toHaveBeenCalledWith("first_workspace");

    vi.stubGlobal("window", { addEventListener: vi.fn() });
    reportPageErrors();
    funnelStep("welcome_shown");
    expect(vi.mocked(window.addEventListener)).not.toHaveBeenCalled();
  });
});

describe("state/device-key", () => {
  afterEach(() => vi.useRealTimers());

  const family = { organization_id: "org-1", user_id: "user-1" };
  const key = async (name: string, kind?: "mac") =>
    webCryptoDeviceKey({ ...(await newDeviceKeyPair()), name, ...(kind ? { kind } : {}) });

  /** This Mac's runtime as its screen sees it: its agents key, under This Mac's name, vouched for once a vouch lands. */
  function runtime(agents: DeviceKey | undefined) {
    const calls: Array<{ method: string; params: any }> = [];
    let vouched = false;
    const landed = Promise.withResolvers<void>();
    const client = {
      call: async (method: string, params: any) => {
        calls.push({ method, params });
        if (method === "device.agents")
          return {
            ...(agents
              ? { agents: { device_id: agents.device_id, public_key: agents.public_key } }
              : {}),
            name: "Studio",
            vouched,
          };
        vouched = true;
        landed.resolve();
        return { vouched: true };
      },
    } as unknown as AgentsKeyClient;
    return { client, calls, vouch: landed.promise };
  }

  test("the desktop's screen vouches for its own runtime's agents key once per person, under This Mac's name; never a browser, never again once done", async () => {
    const [desktop, browser, agents] = [
      await key("Studio", "mac"),
      await key("Mac, Chrome"),
      await key("agents"),
    ];
    const own = runtime(agents);
    await vouchAgentsKey(own.client, family, async () => desktop);
    expect(own.calls.map((c) => c.method)).toEqual(["device.agents", "device.vouch"]);
    const vouch = own.calls[1]!.params.statement;
    expect(await verifyStatement(vouch)).toEqual(vouch);
    expect(vouch).toMatchObject({
      kind: "agents",
      organization_id: "org-1",
      user_id: "user-1",
      device_id: agents.device_id,
      public_key: agents.public_key,
      name: "Studio",
      signer: { device_id: desktop.device_id },
    });
    expect(vouch).not.toHaveProperty("role");
    // Every later list refresh: nothing asked again for this runtime and person.
    await vouchAgentsKey(own.client, family, async () => desktop);
    await vouchAgentsKey(own.client, family, async () => desktop);
    expect(own.calls).toHaveLength(2);
    // Another person signed in on it: asked once for them.
    await vouchAgentsKey(own.client, { ...family, user_id: "user-2" }, async () => desktop);
    expect(own.calls.map((c) => c.method).slice(2)).toEqual(["device.agents"]);

    // A runtime whose log already holds the vouch, or with no agents key (no desktop app): nothing signed.
    const done = runtime(agents);
    await done.client.call("device.vouch", {} as never);
    await vouchAgentsKey(done.client, family, async () => desktop);
    expect(done.calls.map((c) => c.method)).toEqual(["device.vouch", "device.agents"]);
    const headless = runtime(undefined);
    await vouchAgentsKey(headless.client, family, async () => desktop);
    expect(headless.calls.map((c) => c.method)).toEqual(["device.agents"]);
    // A browser's key never vouches, nor asks.
    const fromBrowser = runtime(agents);
    await vouchAgentsKey(fromBrowser.client, family, async () => browser);
    expect(fromBrowser.calls).toEqual([]);
    // A failure is tried again on the next call.
    const flaky = runtime(agents);
    await expect(
      vouchAgentsKey(flaky.client, family, async () =>
        Promise.reject(new Error("keychain locked")),
      ),
    ).rejects.toThrow(/keychain/);
    await vouchAgentsKey(flaky.client, family, async () => desktop);
    expect(flaky.calls.map((c) => c.method)).toEqual(["device.agents", "device.vouch"]);
  });

  test("a vouch that failed is tried again, later each time, until it goes, and never after the screen stopped it", async () => {
    const [desktop, agents] = [await key("Studio", "mac"), await key("agents")];
    // The waits are the ones keepVouching asks for, not however late a busy machine runs them.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    let failures = 2;
    const own = runtime(agents);
    const start = Date.now();
    const attempts: Array<number> = [];
    const flaky = async () => {
      attempts.push(Date.now() - start);
      if (failures-- > 0) throw new Error("keychain locked");
      return desktop;
    };
    const stop = keepVouching(own.client, family, { own: flaky, waitMs: 20, maxMs: 200 });
    await vi.advanceTimersByTimeAsync(60);
    expect(attempts).toEqual([0, 20, 60]);
    await own.vouch;
    expect(own.calls.map((c) => c.method)).toEqual(["device.agents", "device.vouch"]);
    expect(vi.getTimerCount()).toBe(0);
    stop();
    // Stopped (the screen went): nothing is tried again.
    const never = runtime(agents);
    const tried: Array<number> = [];
    const stopNow = keepVouching(
      never.client,
      { ...family, user_id: "user-9" },
      { own: async () => (tried.push(1), Promise.reject(new Error("locked"))), waitMs: 20 },
    );
    await vi.advanceTimersByTimeAsync(5);
    stopNow();
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(80);
    expect(tried).toHaveLength(1);
  });
});

describe("state/environment", () => {
  const steps = (statuses: Array<EnvironmentBuild["steps"][number]["status"]>) =>
    ["clone", "services", "setup", "check", "snapshot", "restore_check"].map((name, i) => ({
      name,
      status: statuses[i] ?? "pending",
    }));
  const build = (over: Partial<EnvironmentBuild> = {}): EnvironmentBuild => ({
    id: "b1",
    status: "running",
    steps: steps(["done", "done", "running"]),
    log_tail: "",
    failure: null,
    gaps: [],
    started_at: "2026-10-18T10:00:00Z",
    finished_at: null,
    ...over,
  });
  const env = (over: Partial<Environment> = {}): Environment => ({
    repo: "acme/web",
    branch: "main",
    state: "not_set_up",
    source: "none",
    config: null,
    updated_by: null,
    updated_at: null,
    secret_names: [],
    sizes: ["2x8", "4x16", "8x32", "16x64"],
    max_size: "4x16",
    services: { postgres: ["15", "16", "17"] },
    snapshot: null,
    build: null,
    ...over,
  });
  const answer = (
    e: Environment | null,
    over: Partial<EnvironmentAnswer> = {},
  ): EnvironmentAnswer => ({ environment: e, available: true, ...over });

  it("the run-on pill has three states and no more, amber never red; a Cloud that cannot be picked says why", () => {
    expect(runOnLabel(null)).toEqual({ chip: "Cloud", tone: "idle" });
    // Not set up yet (Caveman sets it up with the first chat), set up, updating, or set up with a failed check or
    // update beside it: the chat starts either way, so the pill is the one word.
    expect(runOnLabel(answer(env()))).toEqual({ chip: "Cloud", tone: "idle" });
    const done = build({
      status: "succeeded",
      steps: steps(["done", "done", "done", "done", "done", "done"]),
    });
    for (const ready of [
      env({ state: "ready", build: done }),
      env({ state: "ready", build: build() }),
      env({ state: "ready_with_gaps", build: { ...done, gaps: ["pnpm test failed"] } }),
      env({ state: "ready", build: build({ status: "failed" }) }),
    ]) {
      expect(runOnLabel(answer(ready))).toEqual({ chip: "Cloud", tone: "ok" });
    }
    expect(runOnLabel(answer(env({ state: "setting_up", build: build() })))).toEqual({
      chip: "Cloud · setting up 2/5",
      tone: "busy",
    });
    expect(runOnLabel(answer(env({ state: "setting_up" })))).toEqual({
      chip: "Cloud · setting up",
      tone: "busy",
    });
    expect(
      runOnLabel(answer(env({ state: "failed", build: build({ status: "failed" }) }))),
    ).toEqual({ chip: "Cloud · setup failed", tone: "warn", failed: true });
    // No pill says what a person need not know.
    for (const state of [
      "not_set_up",
      "setting_up",
      "failed",
      "ready_with_gaps",
      "ready",
    ] as const) {
      expect(
        runOnLabel(answer(env({ state, build: build({ status: "failed", gaps: ["x"] }) }))).chip,
      ).not.toMatch(/ready|gaps|snapshot|bare|computer/i);
    }

    // Why Cloud cannot be picked: our words, never the runtime's (which name servers and what they prepare).
    expect(
      runOnLabel(answer(null, { available: false, reason: "Cloud computers are off for Acme." }))
        .disabled,
    ).toBe("Cloud is off. Ask your admin.");
    expect(
      runOnLabel(
        answer(null, {
          available: false,
          reason: "This Caveman server doesn't set up repos for Cloud computers yet.",
        }),
      ).disabled,
    ).toBe("Cloud is off. Ask your admin.");
    expect(runOnLabel(answer(null, { available: false })).disabled).toBe(
      "Cloud is off. Ask your admin.",
    );
    expect(
      runOnLabel(
        answer(null, {
          available: false,
          reason: "Sign in to Caveman to set up Cloud computers (Settings, Remote control).",
        }),
      ).disabled,
    ).toBe("Sign in to use Cloud (Settings > Account).");
    expect(cloudUnavailable("Open this repo's Cloud setup from Caveman Code on your Mac.")).toBe(
      "Change Cloud setup on your Mac (Settings > Environments).",
    );
    // A project with no repository on GitHub.
    expect(runOnLabel(answer(null)).disabled).toBe("Cloud needs this project on GitHub.");

    expect(
      stepProgress(build({ steps: steps(["done", "done", "done", "done", "done", "done"]) }), null),
    ).toBe("5/5");
    // With a service, Services is a step the person sees.
    expect(stepProgress(build(), '[services]\npostgres = "16"\n')).toBe("3/6");
  });

  it("a repo's row in Settings, Environments: its state, and when one that is set up was", () => {
    const now = Date.parse("2026-10-18T12:00:00Z");
    const snapshot = { commit: "4f2c1a0deadbeef", built_at: "2026-10-18T10:00:00Z", checks: [] };
    const done = build({
      status: "succeeded",
      steps: steps(["done", "done", "done", "done", "done", "done"]),
    });
    expect(environmentLine(null)).toEqual({ tone: "idle", text: "Checking Cloud…" });
    expect(
      environmentLine(answer(null, { available: false, reason: "Sign in to Caveman" })),
    ).toEqual({ tone: "idle", text: "Sign in to use Cloud (Settings > Account)." });
    expect(environmentLine(answer(env()))).toEqual({
      tone: "idle",
      text: "Not set up. Its first chat in Cloud sets it up.",
    });
    expect(environmentLine(answer(env({ state: "setting_up", build: build() })))).toEqual({
      tone: "busy",
      text: "Setting up 2/5",
    });
    expect(
      environmentLine(
        answer(
          env({
            state: "failed",
            build: build({
              status: "failed",
              failure: { kind: "command", step: "setup", message: "pnpm install exited 1" },
            }),
          }),
        ),
      ),
    ).toEqual({
      tone: "warn",
      text: "Setup failed: pnpm install exited 1",
    });
    expect(environmentLine(answer(env({ state: "ready", snapshot, build: done })), now)).toEqual({
      tone: "ok",
      text: "Set up · 4f2c1a0, 2 h ago",
    });
    // An update running: the earlier setup still serves.
    expect(environmentLine(answer(env({ state: "ready", snapshot, build: build() })), now)).toEqual(
      { tone: "ok", text: "Set up · 4f2c1a0, 2 h ago · updating now" },
    );
    expect(
      environmentLine(
        answer(env({ state: "ready", snapshot, build: build({ status: "failed" }) })),
        now,
      ),
    ).toEqual({ tone: "warn", text: "Set up · 4f2c1a0, 2 h ago · the last update failed" });
    expect(
      environmentLine(
        answer(
          env({
            state: "ready_with_gaps",
            snapshot,
            build: { ...done, gaps: ["pnpm test failed"] },
          }),
        ),
        now,
      ),
    ).toEqual({ tone: "warn", text: "Set up · 4f2c1a0, 2 h ago · a check failed" });
  });

  it("the fold line, and the failure table's copy and buttons", () => {
    const done = build({
      status: "succeeded",
      finished_at: "2026-10-18T10:04:12Z",
      steps: steps(["done", "done", "done", "done", "done", "done"]),
    });
    const snapshot = {
      commit: "4f2c1a0deadbeef",
      built_at: "2026-10-18T10:04:12Z",
      checks: [
        { command: "pnpm typecheck", ok: true, seconds: 12 },
        { command: "pnpm test", ok: true, seconds: 41 },
      ],
    };
    expect(foldLine(done, snapshot)).toBe("Set up in 4m 12s · 2 checks passed");
    expect(
      foldLine(done, {
        ...snapshot,
        checks: [snapshot.checks[0]!, { ...snapshot.checks[1]!, ok: false }],
      }),
    ).toBe("Set up in 4m 12s · 1 of 2 checks passed");

    const now = Date.parse("2026-10-18T12:00:00Z");
    const failed = (failure: EnvironmentBuild["failure"], log_tail = "") =>
      build({
        status: "failed",
        failure,
        log_tail,
        steps: steps(["done", "done", "failed", "skipped", "skipped", "skipped"]),
      });
    expect(
      failureCopy(
        failed({ kind: "command", step: "setup", message: "pnpm install exited 1" }),
        env({ snapshot }),
        now,
      ),
    ).toEqual({
      text: "Setup failed at step 2: pnpm install exited 1. Chats keep using the setup from 2 h ago.",
      actions: ["fix", "log"],
    });
    expect(
      failureCopy(
        failed({ kind: "command", step: "setup", message: "pnpm install exited 1" }),
        env(),
        now,
      ).text,
    ).toContain("Chats start without setup until it works.");
    expect(
      failureCopy(
        failed({
          kind: "registry_auth",
          step: "setup",
          message: "npm.pkg.github.com refused the install (401)",
        }),
        env(),
        now,
      ),
    ).toEqual({
      text: "npm.pkg.github.com refused the install (401). Setup needs NPM_TOKEN as a build secret: shared for this repository, read only while it builds.",
      actions: ["add_build_secret"],
      value: "NPM_TOKEN",
    });
    expect(
      failureCopy(
        failed(
          { kind: "command", step: "setup", message: "pnpm install exited 1" },
          'ERR_PNPM_OUTDATED_LOCKFILE  Cannot install with "frozen-lockfile" because pnpm-lock.yaml is not up to date',
        ),
        env(),
        now,
      ),
    ).toEqual({
      text: "pnpm-lock.yaml doesn't match its manifest on the default branch. That's in the repository, not the setup.",
      actions: ["log"],
    });
    expect(
      failureCopy(
        failed({ kind: "timeout", step: "setup", message: "past 30 minutes" }),
        env(),
        now,
      ).text,
    ).toMatch(/^Setup ran past its time limit at setup\./);
    expect(
      failureCopy(
        failed({
          kind: "too_big",
          step: "clone",
          message: "Asks for 8x32; this install allows up to 4x16",
        }),
        env(),
        now,
      ),
    ).toEqual({
      text: "Asks for 8x32; this install allows up to 4x16.",
      actions: ["use_size"],
      size: "4x16",
    });
    // A setup Cloud never started is Cloud's side: no setup chat for it, only the log.
    expect(
      failureCopy(
        failed({
          kind: "start",
          step: "clone",
          message: "no node had room for 16x64 within 10 minutes",
        }),
        env(),
        now,
      ),
    ).toEqual({
      text: "Cloud couldn't start the setup: no node had room for 16x64 within 10 minutes. The setup itself didn't run, so Rebuild tries it again. Chats start without setup until it works.",
      actions: ["log"],
    });
  });

  it("reads and writes the parts of computer.toml the panel shows", () => {
    const text =
      '[setup]\nrun = [\n  "pnpm install --frozen-lockfile",\n]\ncheck = ["pnpm typecheck", "pnpm test"]\n\n[services]\npostgres = "16"\nredis = "7"\n';
    expect(listOf(text, "setup", "check")).toEqual(["pnpm typecheck", "pnpm test"]);
    expect(listOf(text, "setup", "run")).toEqual(["pnpm install --frozen-lockfile"]);
    expect(servicesOf(text)).toEqual([
      { name: "postgres", version: "16" },
      { name: "redis", version: "7" },
    ]);
    expect(sizeOf(text)).toBeUndefined();
    const sized = withSize(text, "8x32");
    expect(sizeOf(sized)).toBe("8x32");
    expect(sizeOf(withSize(sized, "16x64"))).toBe("16x64");
    expect(withSize(sized, "16x64").match(/\[computer\]/g)).toHaveLength(1);
    expect(missingValues(env({ secret_names: ["A", "B", "C"] }), ["B"])).toEqual(["A", "C"]);
  });

  it("a Cloud start waits only for values this Mac's .env files can give", () => {
    const here = new Map([["STRIPE_KEY", ".env.local"]]);
    // Stored names not known yet: nothing to decide on.
    expect(startWaitsForValues(null, [], new Map())).toBe(true);
    // Still looking through the .env files: wait rather than start without values that may be there.
    expect(startWaitsForValues([], ["STRIPE_KEY"], null)).toBe(true);
    expect(startWaitsForValues([], ["STRIPE_KEY"], here)).toBe(true);
    // Missing, but this Mac has none of them: the start goes; the agent asks when it needs one.
    expect(startWaitsForValues([], ["SENTRY_DSN"], new Map())).toBe(false);
    // Nothing missing (all set, or added or skipped on this start).
    expect(startWaitsForValues(["STRIPE_KEY"], [], new Map())).toBe(false);
  });

  it("a row says first when the setup chat's fix waits for the person", () => {
    const failedEnv = env({
      state: "failed",
      build: build({
        status: "failed",
        failure: { kind: "command", step: "setup", message: "pnpm install exited 1" },
      }),
    });
    const chat = {
      workspace_id: "w1",
      session_id: "s1",
      state: "review" as const,
      builds: 2,
      started_at: "2026-10-23T10:00:00Z",
      proposal: { config: "x", build_id: "b2", summary: "Adds libvips." },
    };
    expect(environmentLine(answer(failedEnv, { setup_chat: chat }))).toEqual({
      tone: "warn",
      text: "Fix ready for review",
    });
    // Agents' proposals are cards of their own: the line stays the setup's.
    expect(
      environmentLine(
        answer(failedEnv, {
          proposals: [
            {
              id: "p1",
              workspace_id: "w2",
              summary: "Install libvips",
              why: "sharp failed",
              at: "2026-10-23T10:00:00Z",
            },
          ],
        }),
      ).text,
    ).toBe("Setup failed: pnpm install exited 1");
    // A working chat waits for nobody: the build's own line.
    expect(
      environmentLine(answer(failedEnv, { setup_chat: { ...chat, state: "working" } })).text,
    ).toBe("Setup failed: pnpm install exited 1");
  });

  it("a build secret left on disk: the setup wasn't saved, and the setup chat can fix how setup writes it", () => {
    const now = Date.parse("2026-10-18T12:00:00Z");
    expect(
      failureCopy(
        build({
          status: "failed",
          failure: {
            kind: "secret_on_disk",
            step: "snapshot",
            message: "NPM_TOKEN's value is in /home/caveman/.npmrc",
          },
        }),
        env(),
        now,
      ),
    ).toEqual({
      text: "Setup left a build secret in a file, so it wasn't saved and no chat got it: NPM_TOKEN's value is in /home/caveman/.npmrc. Have setup read it from the environment (npm reads ${NPM_TOKEN} in .npmrc) or delete the file before it ends. Chats start without setup until it works.",
      actions: ["fix", "log"],
    });
  });

  it("CI on the built commit says whether it's the repo or the setup", () => {
    expect(
      ciLine({ commit: "abc1234def5678", state: "failing", failing: ["lint", "test"] }),
    ).toEqual({
      tone: "warn",
      text: "CI on abc1234 is failing too: lint, test. That's the repository, not the Cloud setup.",
    });
    expect(ciLine({ commit: "abc1234def5678", state: "passing", failing: [] })).toEqual({
      tone: "ok",
      text: "Passes in CI on abc1234, so the Cloud setup is what differs.",
    });
    expect(ciLine({ commit: "main", state: "pending", failing: [] })?.text).toBe(
      "CI on main is still running.",
    );
    expect(
      ciLine({
        commit: "abc1234def5678",
        state: "failing",
        failing: ["a", "b", "c", "d", "e", "f"],
      })?.text,
    ).toBe(
      "CI on abc1234 is failing too: a, b, c, d +2. That's the repository, not the Cloud setup.",
    );
    expect(ciLine({ commit: "abc1234def5678", state: "unknown", failing: [] })).toBeNull();
    expect(ciLine(null)).toBeNull();
  });

  it("diffs a proposal against the setup in use, folded to its changes", () => {
    const before = '[setup]\nrun = ["pnpm install --frozen-lockfile"]\ncheck = ["pnpm test"]\n';
    const after =
      '[system]\npackages = ["libvips"]\n\n[setup]\nrun = ["pnpm install --frozen-lockfile"]\ncheck = ["pnpm test"]\n';
    expect(lineDiff(before, after)).toEqual([
      { kind: "add", text: "[system]" },
      { kind: "add", text: 'packages = ["libvips"]' },
      { kind: "add", text: "" },
      { kind: "same", text: "[setup]" },
      { kind: "same", text: 'run = ["pnpm install --frozen-lockfile"]' },
      { kind: "same", text: 'check = ["pnpm test"]' },
    ]);
    // Nothing saved yet: all of it is new.
    expect(lineDiff("", "a\nb\n")).toEqual([
      { kind: "add", text: "a" },
      { kind: "add", text: "b" },
    ]);
    // Far-apart changes fold the untouched middle.
    const long = Array.from({ length: 20 }, (_, i) => `line ${i}`);
    const changed = long.map((l, i) => (i === 1 ? "first" : i === 18 ? "last" : l));
    const diff = lineDiff(long.join("\n"), changed.join("\n"), 1);
    expect(diff.filter((l) => l === null)).toHaveLength(1);
    expect(diff.filter((l) => l?.kind === "del").map((l) => l!.text)).toEqual([
      "line 1",
      "line 18",
    ]);
    expect(lineDiff("same\n", "same\n")).toEqual([]);
  });

  it("an organization's environment reads its state and who set it up", () => {
    const now = Date.parse("2026-10-23T12:00:00Z");
    const row = {
      repo: "acme/billing",
      branch: "main",
      source: "cloud" as const,
      updated_by: "Ada",
      updated_at: "2026-10-23T10:00:00Z",
      snapshot_built_at: "2026-10-23T11:00:00Z",
    };
    expect(summaryLine({ ...row, state: "ready" }, now)).toEqual({
      tone: "ok",
      text: "Set up · 1 h ago · by Ada",
    });
    expect(summaryLine({ ...row, state: "ready_with_gaps" }, now).text).toBe(
      "Set up · 1 h ago · by Ada · a check failed",
    );
    expect(summaryLine({ ...row, state: "ready_with_gaps" }, now).tone).toBe("warn");
    expect(summaryLine({ ...row, state: "failed", snapshot_built_at: null }, now)).toEqual({
      tone: "warn",
      text: "Setup failed · set up by Ada · 2 h ago",
    });
    expect(
      summaryLine(
        {
          ...row,
          state: "not_set_up",
          updated_by: null,
          updated_at: null,
          snapshot_built_at: null,
        },
        now,
      ),
    ).toEqual({ tone: "idle", text: "Not set up" });
  });

  it("links from a server or an agent only when they are https", () => {
    expect(httpsUrl("https://github.com/acme/web/actions/runs/1")).toBe(
      "https://github.com/acme/web/actions/runs/1",
    );
    expect(httpsUrl("javascript:alert(1)")).toBeUndefined();
    expect(httpsUrl("http://github.com/acme/web")).toBeUndefined();
    expect(httpsUrl("file:///etc/passwd")).toBeUndefined();
    expect(httpsUrl("not a url")).toBeUndefined();
    expect(httpsUrl(undefined)).toBeUndefined();
  });
});

describe("state/generated", () => {
  // What a person reads of a message the runtime wrote for the agent: one quiet line, or a lead's builders' one result
  // row, never the instructions and never the bracket lines older history carries.

  const result = (
    over: Partial<Parameters<typeof generatedOf>[0]["builders_result"] & object> = {},
  ) => ({
    total: 30,
    merged: 28,
    left_out: [
      { workspace_id: "w-7", title: "Port the theme", why: "conflicts in a.ts" },
      { title: "Port the inbox", why: "its tests fail" },
    ],
    pull_requests: [{ number: 128, url: "https://github.com/acme/web/pull/128" }],
    ...over,
  });

  test("the builders' one result reads as one row: merged of total, how many are left out, the pull requests", () => {
    const one = generatedOf({
      text: "Your builders have finished: (instructions)",
      generated: { shown: "Builders finished" },
      builders_result: result(),
    })!;
    expect(one.line).toBe("28 of 30 merged · 2 left out · PR #128");
    expect(one.result!.leftOut).toEqual([
      { workspaceId: "w-7", title: "Port the theme", why: "conflicts in a.ts" },
      { title: "Port the inbox", why: "its tests fail" },
    ]);
    // One pull request per repository; none, with why.
    const two = generatedOf({
      text: "",
      generated: { shown: "" },
      builders_result: result({
        pull_requests: [
          { number: 128, url: "https://github.com/acme/web/pull/128", repo: "acme/web" },
          { number: 57, url: "https://github.com/acme/api/pull/57", repo: "acme/api" },
        ],
      }),
    })!;
    expect(two.line).toBe("28 of 30 merged · 2 left out · PR #128, #57");
    const none = generatedOf({
      text: "",
      generated: { shown: "" },
      builders_result: result({
        pull_requests: [],
        problem: "GitHub refused the pull request: the branch is protected.",
      }),
    })!;
    expect(none.line).toBe("28 of 30 merged · 2 left out · no pull request");
    expect(none.result!.problem).toBe("GitHub refused the pull request: the branch is protected.");
    // All merged: nothing left out to say.
    expect(
      resultLine(
        generatedOf({
          text: "",
          generated: { shown: "" },
          builders_result: result({ merged: 30, left_out: [] }),
        })!.result!,
      ),
    ).toBe("30 of 30 merged · PR #128");
  });

  test("a builder's own result is its one line, naming its sender only when the line does not", () => {
    const from = { workspace_id: "w-3", title: "Port the settings page" };
    expect(
      generatedOf({
        text: "[Builder …] long instructions",
        from,
        generated: { shown: "Port the settings page finished" },
      }),
    ).toEqual({ line: "Port the settings page finished", fromChat: true });
    expect(
      generatedOf({ text: "Carry on.", from, generated: { shown: "Plan reset, carrying on" } }),
    ).toEqual({
      line: "Plan reset, carrying on",
      fromChat: true,
      sender: { title: "Port the settings page", workspaceId: "w-3" },
    });
    // The person's own words, and another chat's agent's message, are not the runtime's.
    expect(generatedOf({ text: "Ship it" })).toBeNull();
    expect(generatedOf({ text: "Can you look at the API?", from })).toBeNull();
  });

  test("history before the field: the bracket lines read as the same quiet rows, never shown as they are", () => {
    expect(
      legacyGenerated(
        '[Builder "Port the settings page" finished its turn (on this computer, workspace ws_1)]\nIt is done.',
      )?.line,
    ).toBe("Port the settings page finished");
    expect(legacyGenerated('[Builder "Port the inbox" was stopped (by its lead)]')?.line).toBe(
      "Port the inbox stopped",
    );
    expect(legacyGenerated('[Builder "Port the theme" failed (its agent exited)]')?.line).toBe(
      "Port the theme failed",
    );
    const summary = legacyGenerated(
      "[Caveman Code] Your builders have finished. 28 of 30 branches are merged into caveman/port-settings: … Not in: X (it still conflicts). One pull request carries it all, with a note from each builder: https://github.com/acme/web/pull/128",
    )!;
    expect(summary.line).toBe("28 of 30 merged · 2 left out · PR #128");
    expect(summary.result!.pullRequests).toEqual([
      { number: 128, url: "https://github.com/acme/web/pull/128" },
    ]);
    expect(legacyGenerated("[Caveman Code] Your builders have finished.")?.line).toBe(
      "Agents finished",
    );
    expect(legacyGenerated("Ship it")).toBeNull();
    expect(legacyGenerated("Why does [Builder x] fail?")).toBeNull();
  });

  test("the transcript marks such a message generated, so it is drawn as a row and never as the person's bubble", () => {
    let cursor = 0;
    const ev = (payload: unknown): SessionEvent =>
      ({
        session_id: "s1",
        cursor: ++cursor,
        at: "2026-11-10T12:00:00.000Z",
        type: "message.done",
        item_id: `m${cursor}`,
        payload,
      }) as SessionEvent;
    const m = new SessionModel();
    m.apply(ev({ role: "user", text: "Ship it" }));
    m.apply(
      ev({
        role: "user",
        text: "(instructions for the lead)",
        generated: { shown: "Builders finished" },
        builders_result: result(),
      }),
    );
    m.apply(
      ev({
        role: "user",
        text: '[Builder "Port the inbox" finished its turn (on this computer, workspace ws_2)]',
        from: { workspace_id: "w-2", title: "Port the inbox" },
      }),
    );
    const users = m.snapshot().items.filter((i) => i.kind === "user");
    expect(users.map((u) => (u.kind === "user" ? (u.generated?.line ?? null) : null))).toEqual([
      null,
      "28 of 30 merged · 2 left out · PR #128",
      "Port the inbox finished",
    ]);
  });
});

describe("state/getting-started", () => {
  const plugin = (installed: boolean, connections: number, needsConnect = false) => ({
    installed,
    needs_connect: needsConnect,
    includes: {
      skills: 0,
      mcp_servers: connections,
      connections,
      hooks: 0,
      commands: 0,
      agents: 0,
      rules: 0,
    },
  });

  test("a connection counts once a plugin that signs in is installed and signed in", () => {
    expect(hasConnection([])).toBe(false);
    expect(hasConnection([plugin(false, 1)])).toBe(false);
    expect(hasConnection([plugin(true, 0)])).toBe(false);
    expect(hasConnection([plugin(true, 1, true)])).toBe(false);
    expect(hasConnection([plugin(true, 0), plugin(true, 1)])).toBe(true);
  });

  test("the card folds to its header once the first task is done, unless the person chose otherwise", () => {
    // Untouched: open while there is nothing yet, one line once chats fill the sidebar.
    expect(cardFolded(null, false)).toBe(false);
    expect(cardFolded(null, true)).toBe(true);
    // The person's own choice stands either way.
    expect(cardFolded("open", true)).toBe(false);
    expect(cardFolded("folded", false)).toBe(true);
  });

  const NOTHING: Progress = { engine: false, connections: false, task: false, automation: false };
  const ALL: Progress = { engine: true, connections: true, task: true, automation: true };
  const ids = (steps: ReturnType<typeof cardSteps>) =>
    steps.map((s) => `${s.id}${s.done ? ":done" : ""}${s.urgent ? "!" : ""}`);

  test("a step that waits on the person keeps an untouched card open, and never unfolds one they folded", () => {
    expect(cardFolded(null, true, true)).toBe(false);
    expect(cardFolded("folded", true, true)).toBe(true);
    // Setup hidden or done: what was put off shows open.
    expect(cardFolded("done", true, true)).toBe(false);
    expect(cardFolded("hidden", true, true)).toBe(false);
  });

  test("the setup steps alone, where nothing was put off", () => {
    expect(
      ids(cardSteps({ card: null, progress: NOTHING, sync: null, syncAsk: null, devices: [] })),
    ).toEqual(["engine", "connections", "task", "automation"]);
    // The runtime has not said what is set up: nothing to list.
    expect(
      cardSteps({ card: null, progress: null, sync: null, syncAsk: null, devices: [] }),
    ).toEqual([]);
    // Sync offered and not turned on: a step to open when the person wants it (the prompt never opens by itself), not an urgency.
    expect(
      ids(cardSteps({ card: null, progress: NOTHING, sync: "ask", syncAsk: null, devices: [] })),
    ).toEqual(["engine", "sync", "connections", "task", "automation"]);
  });

  test("a sync step put off earlier on this device stays here, after the engine and marked", () => {
    const steps = cardSteps({
      card: null,
      progress: { ...NOTHING, engine: true },
      sync: "ask",
      syncAsk: "later",
      devices: [],
    });
    expect(ids(steps)).toEqual(["engine:done", "sync!", "connections", "task", "automation"]);
    expect(steps[1]!.label).toBe(SYNC_LABEL);
    // Turned on: ticked with the rest.
    expect(
      ids(cardSteps({ card: null, progress: NOTHING, sync: "on", syncAsk: "later", devices: [] })),
    ).toEqual(["engine", "sync:done", "connections", "task", "automation"]);
    // Hidden from here too: not offered again.
    expect(
      ids(cardSteps({ card: null, progress: NOTHING, sync: "ask", syncAsk: "never", devices: [] })),
    ).toEqual(["engine", "connections", "task", "automation"]);
  });

  test("a device whose question was closed leads the card, by its name", () => {
    const steps = cardSteps({
      card: null,
      progress: NOTHING,
      sync: "ask",
      syncAsk: "later",
      devices: [{ id: "d1", name: "Chrome on Mac" }],
    });
    expect(ids(steps)).toEqual([
      "device:d1!",
      "engine",
      "sync!",
      "connections",
      "task",
      "automation",
    ]);
    expect(steps[0]!.label).toBe("Allow Chrome on Mac");
  });

  test("setup hidden or done, the card keeps only what still waits on the person", () => {
    for (const card of ["hidden", "done"] as const) {
      expect(
        ids(
          cardSteps({
            card,
            progress: ALL,
            sync: "ask",
            syncAsk: "later",
            devices: [{ id: "d1", name: "iPhone" }],
          }),
        ),
      ).toEqual(["device:d1!", "sync!"]);
      // Nothing waits: no card. Sync that is on is not a step to show for.
      expect(cardSteps({ card, progress: ALL, sync: "on", syncAsk: null, devices: [] })).toEqual(
        [],
      );
      expect(cardSteps({ card, progress: ALL, sync: null, syncAsk: null, devices: [] })).toEqual(
        [],
      );
    }
    expect(setupDone(ALL)).toBe(true);
    expect(setupDone({ ...ALL, automation: false })).toBe(false);
    expect(setupDone(null)).toBe(false);
  });
});

describe("state/grill", () => {
  test("a round's reply holds one answer per question, in order; typed words win while Other is the choice", () => {
    const ids = ["store", "ttl", "pw", "who"].map((id) => ({ id, multiSelect: false }));
    expect(
      roundReply(ids, {
        store: { optionIds: ["pg"], text: "", own: false },
        ttl: { optionIds: ["30d"], text: "  7 days, sliding ", own: true },
        pw: { optionIds: ["all"], text: "   ", own: true },
        // Typed, then moved back to an option: the option answers, the words wait.
        who: { optionIds: ["people"], text: "robots", own: false },
      }),
    ).toEqual({
      kind: "question",
      answers: [
        { question_id: "store", option_ids: ["pg"] },
        { question_id: "ttl", option_ids: [], text: "7 days, sliding" },
        { question_id: "pw", option_ids: ["all"] },
        { question_id: "who", option_ids: ["people"] },
      ],
    });
    // Nothing sends while a question has neither an option nor words.
    expect(
      roundReply(ids.slice(0, 2), {
        store: { optionIds: ["pg"], text: "", own: false },
        ttl: { optionIds: [], text: " ", own: true },
      }),
    ).toBeNull();
  });

  test("a multi-select question answers with every option picked, and its own words beside them", () => {
    const qs = [{ id: "os", multiSelect: true }];
    expect(roundReply(qs, { os: { optionIds: ["mac", "linux"], text: "", own: false } })).toEqual({
      kind: "question",
      answers: [{ question_id: "os", option_ids: ["mac", "linux"] }],
    });
    expect(roundReply(qs, { os: { optionIds: ["mac"], text: " BSD ", own: true } })).toEqual({
      kind: "question",
      answers: [{ question_id: "os", option_ids: ["mac"], text: "BSD" }],
    });
    expect(roundReply(qs, { os: { optionIds: [], text: "", own: true } })).toBeNull();
  });

  test("the radio keys: arrows step through the options and Other and wrap, digits jump, nothing else is ours", () => {
    // Three options; Other is index 3.
    expect(choiceKey("ArrowDown", 0, 3)).toBe(1);
    expect(choiceKey("ArrowRight", 2, 3)).toBe(3);
    expect(choiceKey("ArrowDown", 3, 3)).toBe(0);
    expect(choiceKey("ArrowUp", 0, 3)).toBe(3);
    expect(choiceKey("ArrowLeft", 3, 3)).toBe(2);
    expect(choiceKey("1", 2, 3)).toBe(0);
    expect(choiceKey("4", 0, 3)).toBe(3);
    expect(choiceKey("5", 0, 3)).toBeNull();
    expect(choiceKey("0", 0, 3)).toBeNull();
    expect(choiceKey(" ", 0, 3)).toBeNull();
    expect(choiceKey("Enter", 0, 3)).toBeNull();
    expect(choiceKey("Tab", 0, 3)).toBeNull();
  });

  test("a turn asks for a mode only when the user changed it here; never re-asserts the one shown", () => {
    // Untouched (the chip matches the session as this client sees it, stale or not): no mode.
    expect(turnMode(true, "grill", true)).toEqual({});
    expect(turnMode(true, "default", false)).toEqual({});
    expect(turnMode(true, undefined, false)).toEqual({});
    // Toggled in this client.
    expect(turnMode(true, "default", true)).toEqual({ mode: "grill" });
    expect(turnMode(true, "grill", false)).toEqual({ mode: "default" });
    // Handed to an engine without grill mode, still in it: the chip's × still leaves; it never asks to grill.
    expect(turnMode(false, "grill", false)).toEqual({ mode: "default" });
    expect(turnMode(false, "grill", true)).toEqual({});
    expect(turnMode(false, "default", true)).toEqual({});
  });

  const settle = () => new Promise((r) => setTimeout(r));

  test("Build it sends once per card: a double click, clicks after it went through, and a remounted card do nothing; a failure allows a retry", async () => {
    const states: SendState[] = [];
    let sends = 0;
    let fail = true;
    const send = () => {
      sends++;
      return fail ? Promise.reject(new Error("offline")) : Promise.resolve();
    };
    const show = (s: SendState) => void states.push(s);
    const click = () => sendOnce("s1:grill.finished:9", send, show);
    click();
    click();
    await settle();
    expect(sends).toBe(1);
    expect(states).toEqual(["sending", "idle"]);

    fail = false;
    click();
    click();
    await settle();
    click();
    await settle();
    expect(sends).toBe(2);
    expect(states).toEqual(["sending", "idle", "sending", "sent"]);

    // The pane or workspace switched and back: a new mount starts from what was sent, and its click does nothing.
    expect(buildState("s1:grill.finished:9")).toBe("sent");
    const remounted: SendState[] = [];
    sendOnce("s1:grill.finished:9", send, (s) => void remounted.push(s));
    await settle();
    expect(sends).toBe(2);
    expect(remounted).toEqual([]);
    // Another session's card with the same item id is its own.
    expect(buildState("s2:grill.finished:9")).toBe("idle");
  });

  test("Build it's words", () => {
    expect(buildPrompt("docs/plan.md")).toBe("Build what we agreed in docs/plan.md.");
  });
});

describe("state/image-generation", () => {
  function generation(
    name: string,
    result?: unknown,
    status: "completed" | "failed" | "declined" = "completed",
  ) {
    const model = new SessionModel();
    const apply = (type: SessionEvent["type"], payload: unknown, cursor: number) =>
      model.apply({
        session_id: "images",
        item_id: "image1",
        turn_id: "turn1",
        cursor,
        type,
        payload,
        at: "2026-10-22T12:00:00Z",
      } as SessionEvent);
    apply(
      "tool.started",
      { name, title: name, kind: "other", input: { prompt: "An orange moon" } },
      1,
    );
    if (result !== undefined)
      apply(
        "tool.done",
        { status, result, ...(status === "failed" ? { error: "Generation limit reached" } : {}) },
        2,
      );
    return model.snapshot();
  }

  describe("native and MCP image generation through the transcript entry point", () => {
    test("saved_paths creates ordered generated-image artifacts without inline bytes", () => {
      const saved_paths = ["/tmp/first moon.png", "C:\\work\\second.webp"];
      for (const name of [
        "image_generation",
        "images.generate_image",
        "mcp__studio__generate_images",
      ]) {
        const view = generation(name, { saved_paths, revised_prompt: "Revised" });
        expect(view.artifacts.map((a) => a.kind === "image" && a.src)).toEqual(saved_paths);
        expect(view.artifacts.map((a) => a.title)).toEqual([
          "Generated image 1",
          "Generated image 2",
        ]);
        expect(generation(name, { saved_paths }, "failed").artifacts).toEqual([]);
      }
      expect(generation("ordinary_tool", { saved_paths }).artifacts).toEqual([]);
    });
    test("saved_paths cannot introduce network/active-media or over-budget artifacts", () => {
      for (const saved_paths of [
        ["https://example.com/a.png"],
        ["//host/a.png"],
        ["/tmp/a.svg"],
        Array(9).fill("/tmp/a.png"),
        [["/", "x"].join("").repeat(5_000) + ".png"],
      ]) {
        expect(generation("images.generate_image", { saved_paths }).artifacts).toEqual([]);
      }
    });
    test.each([
      "image_generation",
      "imageGeneration",
      "generate_image",
      "generate_images",
      "imagegen",
      "mcp__art__generate_image",
      "art.image_gen",
    ])("recognizes %s", (name) => {
      expect(isImageGeneration(name)).toBe(true);
      const view = generation(name);
      expect(view.items[0]).toMatchObject({
        kind: "tool",
        verb: "Generating image",
        parts: [{ action: "image_generation", subject: "" }],
      });
      expect(view.artifacts).toEqual([]);
    });
    test.each([
      "read_image",
      "image_view",
      "not_image_generation",
      "imagegen/delete",
      "image_generation_extra",
      "browser_take_screenshot",
    ])("does not reclassify %s", (name) => {
      expect(isImageGeneration(name)).toBe(false);
    });
    test.each(["/tmp/generated image.png", "C:\\work\\Moon.PNG", "output/art.webp"])(
      "uses the native saved path %s, without duplicating base64",
      (saved_path) => {
        const view = generation("image_generation", {
          saved_path,
          result: "AAAA",
          revised_prompt: "A moon above a lake",
          transparent_background: true,
        });
        expect(view.artifacts).toEqual([
          {
            kind: "image",
            id: "image1:image:0",
            itemId: "image1",
            title: "Generated image",
            meta: "Generated image",
            src: saved_path,
            alt: "Generated image",
            line: null,
          },
        ]);
        expect(view.items[0]).toMatchObject({ verb: "Generated image", status: "done" });
      },
    );
    test("supports older Codex servers' base64 PNG output", () => {
      expect(
        generation("image_generation", { result: "iVBORw0KGgo=\n" }).artifacts[0],
      ).toMatchObject({ src: "data:image/png;base64,iVBORw0KGgo=" });
    });
    test("supports multiple raster MCP image blocks without interpreting SVG", () => {
      const view = generation("mcp__art__generate_image", {
        content: [
          { type: "image", mimeType: "image/png", data: "AAAA" },
          { type: "image", mimeType: "image/jpeg", data: "BBBB" },
          { type: "image", mimeType: "image/svg+xml", data: "<svg/>" },
        ],
      });
      expect(view.artifacts.map((a) => a.title)).toEqual([
        "Generated image 1",
        "Generated image 2",
      ]);
      expect(view.artifacts.map((a) => a.kind === "image" && a.src)).toEqual([
        "data:image/png;base64,AAAA",
        "data:image/jpeg;base64,BBBB",
      ]);
    });
    test.each(["failed", "declined"] as const)(
      "a %s generation exposes no misleading image",
      (status) => {
        const view = generation("image_generation", { result: "AAAA" }, status);
        expect(view.artifacts).toEqual([]);
        expect(view.items[0]).toMatchObject({
          status: status === "declined" ? "denied" : "failed",
        });
      },
    );
    test.each([
      {},
      { result: "<svg onload=evil()/>" },
      { result: "https://example.com/x.png" },
      { saved_path: "/tmp/secret.txt" },
    ])("invalid or empty results do not create broken image artifacts: %j", (result) => {
      expect(generation("image_generation", result).artifacts).toEqual([]);
    });
    test("dynamic Codex inputImage blocks reach generated cards, raster-only and capped", () => {
      const data = "data:image/png;base64,iVBORw0KGgo=";
      const result = Array.from({ length: 12 }, () => ({ type: "inputImage", imageUrl: data }));
      const images = generation("image_generation", result).artifacts;
      expect(images).toHaveLength(8);
      expect(images[0]).toMatchObject({ kind: "image", src: data });
      expect(
        generation("image_generation", [
          { type: "inputImage", imageUrl: "data:image/svg+xml;base64,AAAA" },
        ]).artifacts,
      ).toEqual([]);
    });
    test("failure labels never say an image was generated", () => {
      expect(generation("image_generation", {}, "failed").items[0]).toMatchObject({
        verb: "Image generation failed",
      });
      expect(generation("image_generation", {}, "declined").items[0]).toMatchObject({
        verb: "Cancelled image generation",
      });
    });
    test("prefers the engine's revised prompt and falls back to the request", () => {
      expect(
        imagePrompt({ input: { prompt: " Request " }, result: { revised_prompt: " Revised " } }),
      ).toBe("Revised");
      expect(imagePrompt({ input: { prompt: " Request " }, result: null })).toBe("Request");
      expect(imagePrompt({ input: {}, result: {} })).toBeNull();
    });
  });
});

describe("state/image-view", () => {
  test.each(["completed", "failed", "declined"] as const)(
    "native view_image is an image read, never generation: %s",
    (status) => {
      const model = new SessionModel();
      const apply = (type: SessionEvent["type"], payload: unknown, cursor: number) =>
        model.apply({
          type,
          payload,
          cursor,
          at: "2026-10-22T12:00:00Z",
          session_id: "images",
          turn_id: "turn",
          item_id: "view",
        } as SessionEvent);
      apply(
        "tool.started",
        { name: "view_image", title: "view_image", kind: "other", input: { path: "/tmp/art.png" } },
        1,
      );
      expect(model.snapshot().items[0]).toMatchObject({
        kind: "tool",
        verb: "Viewing",
        icon: "read",
        subject: "/tmp/art.png",
      });
      expect(model.snapshot().artifacts).toEqual([]);
      apply("tool.done", { status }, 2);
      expect(model.snapshot().items[0]).toMatchObject({
        verb: "Viewed",
        parts: [{ action: "image_view", subject: "/tmp/art.png" }],
      });
      expect(model.snapshot().artifacts).toEqual(
        status === "completed"
          ? [
              {
                kind: "image",
                id: "view:image:0",
                itemId: "view",
                title: "art.png",
                meta: "Viewed image",
                src: "/tmp/art.png",
                alt: "art.png",
                line: null,
              },
            ]
          : [],
      );
    },
  );

  test.each(["/tmp/secret.txt", "/tmp/art.svg"])(
    "image reads do not promote unsupported files: %s",
    (path) => {
      const model = new SessionModel();
      model.apply({
        type: "tool.started",
        payload: { name: "view_image", title: "view_image", kind: "other", input: { path } },
        cursor: 1,
        at: "2026-10-22T12:00:00Z",
        session_id: "s",
        item_id: "view",
      });
      model.apply({
        type: "tool.done",
        payload: { status: "completed" },
        cursor: 2,
        at: "2026-10-22T12:00:01Z",
        session_id: "s",
        item_id: "view",
      });
      expect(model.snapshot().artifacts).toEqual([]);
    },
  );

  test("Claude Agent's Read of an image is a viewed image; a read of any other file is not", () => {
    const model = new SessionModel();
    const read = (id: string, file_path: string, cursor: number) => {
      model.apply({
        type: "tool.started",
        payload: { name: "Read", title: `Read ${file_path}`, kind: "read", input: { file_path } },
        cursor,
        at: "2026-11-07T02:22:56Z",
        session_id: "s",
        item_id: id,
      });
      model.apply({
        type: "tool.done",
        payload: { status: "completed" },
        cursor: cursor + 1,
        at: "2026-11-07T02:22:57Z",
        session_id: "s",
        item_id: id,
      });
    };
    read("shot", "/tmp/proof/p-people.png", 1);
    read("code", "/tmp/proof/notes.md", 3);
    expect(model.snapshot().artifacts.filter((a) => a.kind === "image")).toEqual([
      {
        kind: "image",
        id: "shot:image:0",
        itemId: "shot",
        title: "p-people.png",
        meta: "Viewed image",
        src: "/tmp/proof/p-people.png",
        alt: "p-people.png",
        line: null,
      },
    ]);
  });
});

describe("state/inbox-state", () => {
  // T3 Code's client rules for done, snooze and pin (threadSettled.ts), on Workspace.inbox.

  const NOW = Date.parse("2026-10-20T12:00:00Z");
  const inbox = (over: Partial<InboxView>): InboxView => ({
    doneAt: null,
    snoozedUntil: null,
    snoozedAt: null,
    pinnedAt: null,
    ...over,
  });
  const w = (id: string, over: Partial<WorkspaceView>): WorkspaceView =>
    ({
      id,
      title: id,
      repo: "api",
      state: "completed",
      asleep: false,
      parentId: null,
      createdAt: "2026-10-20T09:00:00Z",
      updatedAt: "2026-10-20T10:00:00Z",
      unread: false,
      ...over,
    }) as WorkspaceView;
  const snoozed = (over: Partial<WorkspaceView> = {}) =>
    w("s", {
      inbox: inbox({ snoozedUntil: "2026-10-20T15:00:00Z", snoozedAt: "2026-10-20T11:00:00Z" }),
      ...over,
    });

  test("a snooze holds until its time, unless the chat raised its hand since", () => {
    expect(isSnoozed(snoozed(), NOW)).toBe(true);
    expect(isSnoozed(snoozed(), Date.parse("2026-10-20T15:00:00Z"))).toBe(false);
    // It asks something, or a turn failed after the snooze: back in the list.
    expect(isSnoozed(snoozed({ state: "needs_input" }), NOW)).toBe(false);
    expect(isSnoozed(snoozed({ state: "failed", updatedAt: "2026-10-20T11:30:00Z" }), NOW)).toBe(
      false,
    );
    // A turn that finished after the snooze (a background wake, say) keeps it asleep (T3 #22202).
    expect(isSnoozed(snoozed({ state: "completed", updatedAt: "2026-10-20T11:30:00Z" }), NOW)).toBe(
      true,
    );
    // Its last change came before the snooze: it stays asleep.
    expect(isSnoozed(snoozed({ state: "failed", updatedAt: "2026-10-20T10:30:00Z" }), NOW)).toBe(
      true,
    );
    expect(isSnoozed(snoozed({ state: "working", updatedAt: "2026-10-20T11:30:00Z" }), NOW)).toBe(
      true,
    );
  });

  test("no snooze while it asks something or a message waits to start", () => {
    expect(canSnooze(w("a", { state: "needs_input" }))).toBe(false);
    expect(canSnooze(w("a", { state: "queued" }))).toBe(false);
    expect(canSnooze(w("a", { state: "working" }))).toBe(true);
  });

  const activity = (turnStartedAt: string) => ({
    ask: null,
    turnStartedAt,
    lastOutcome: null,
    turnEndedAt: null,
    todos: null,
    readyToBuild: false,
  });

  test("the queue view: pinned, then needs you, working, ready for review, and only what was called done in Done", () => {
    const all = [
      snoozed(),
      w("s-late", {
        inbox: inbox({ snoozedUntil: "2026-10-21T09:00:00Z", snoozedAt: "2026-10-20T11:00:00Z" }),
      }),
      w("d-old", { inbox: inbox({ doneAt: "2026-10-18T10:00:00Z" }) }),
      w("d", { inbox: inbox({ doneAt: "2026-10-19T10:00:00Z" }) }),
      w("p2", { inbox: inbox({ pinnedAt: "2026-10-20T09:00:00Z" }) }),
      w("p1", { inbox: inbox({ pinnedAt: "2026-10-19T09:00:00Z" }) }),
      w("old", { updatedAt: "2026-10-19T10:00:00Z" }),
      // Its agent asks the person: the agent waits on them, the lead waits on its agent (at work).
      w("new", { updatedAt: "2026-10-20T11:30:00Z" }),
      // An agent stays under its lead, unless it asks the person something.
      w("agent", { parentId: "new" }),
      w("asking", { parentId: "new", state: "needs_input", updatedAt: "2026-10-20T11:00:00Z" }),
      w("gone", { state: "archived" }),
      // A snooze it has raised its hand through no longer holds: back in the list. Its failure was seen: it finished,
      // so it is the person's to review until they call it done.
      snoozed({ id: "woke", state: "failed", updatedAt: "2026-10-20T11:40:00Z" }),
      // A failure nobody has looked at needs the person.
      w("broke", { state: "failed", unread: true, updatedAt: "2026-10-20T11:20:00Z" }),
      // Work not on its base yet waits for review: files or commits of its own, or a pull request still open.
      w("dirty", { updatedAt: "2026-10-20T11:10:00Z", unmerged: { files: 3, commits: 0 } }),
      w("pr", {
        updatedAt: "2026-10-20T11:05:00Z",
        pullRequest: { number: 4, url: "u", state: "open" },
      }),
      // A plan waiting to be built is the person's to review.
      w("plan", {
        updatedAt: "2026-10-20T10:30:00Z",
        activity: { ...activity("x"), turnStartedAt: null, readyToBuild: true },
      }),
      // Landed (a merged pull request), or nothing to land at all: still ready for review until it is called done.
      w("merged", {
        updatedAt: "2026-10-20T11:15:00Z",
        unmerged: { files: 0, commits: 2 },
        pullRequest: { number: 5, url: "u", state: "merged" },
      }),
      // The person's word wins: marked done with work on its branch, it is done.
      w("d-dirty", {
        unmerged: { files: 1, commits: 1 },
        inbox: inbox({ doneAt: "2026-10-20T08:00:00Z" }),
      }),
      // At work by when its turn started, so a row holds still while its events move updated_at.
      w("busy-old", {
        state: "working",
        updatedAt: "2026-10-20T11:55:00Z",
        activity: activity("2026-10-20T10:00:00Z"),
      }),
      w("busy-new", {
        state: "working",
        updatedAt: "2026-10-20T11:50:00Z",
        activity: activity("2026-10-20T11:50:00Z"),
      }),
      // A lead whose own turn ended while its agent works is at work, not finished.
      w("lead", { updatedAt: "2026-10-20T11:00:00Z" }),
      w("helper", { parentId: "lead", state: "working" }),
    ];
    expect(inboxSection(all[0]!, NOW)).toBe("snoozed");
    const ids = (list: ReadonlyArray<WorkspaceView>) => list.map((x) => x.id);
    const q = queueSections(all, chatStatuses(all), NOW);
    expect(ids(q.pinned)).toEqual(["p1", "p2"]);
    expect(ids(q.needs)).toEqual(["broke", "asking"]);
    expect(ids(q.working)).toEqual(["busy-new", "new", "lead", "busy-old"]);
    expect(ids(q.review)).toEqual(["woke", "merged", "dirty", "pr", "plan", "old"]);
    expect(ids(q.snoozed)).toEqual(["s", "s-late"]);
    // Only the chats called done, by when each was called done, newest first.
    expect(ids(q.done)).toEqual(["d-dirty", "d", "d-old"]);
    expect(ids(pinnedChats(all))).toEqual(["p1", "p2"]);
  });

  test("a done chat is archived the set number of days after it was marked done, unless it is kept", () => {
    const done = w("d", { inbox: inbox({ doneAt: "2026-10-19T10:00:00Z" }) });
    expect(archivesAt(done, 7)).toBe(Date.parse("2026-10-26T10:00:00Z"));
    expect(archivesAt(done, null)).toBeNull();
    expect(archivesAt(done, undefined)).toBeNull();
    // A pull request still under way keeps it, as the runtime's sweep does (dueForArchive); a merged one does not.
    expect(
      archivesAt({ ...done, pullRequest: { number: 1, url: "u", state: "open" } }, 7),
    ).toBeNull();
    expect(
      archivesAt({ ...done, pullRequest: { number: 1, url: "u", state: "draft" } }, 7),
    ).toBeNull();
    expect(archivesAt({ ...done, pullRequest: { number: 1, url: "u", state: "merged" } }, 7)).toBe(
      Date.parse("2026-10-26T10:00:00Z"),
    );
    expect(archivesAt(w("open", {}), 7)).toBeNull();
  });

  test("an action's change, as T3's orchestrator makes it", () => {
    const at = new Date(NOW);
    const now = at.toISOString();
    expect(applyInbox(undefined, { do: "done" }, "2026-10-20T10:00:00Z", at)).toEqual({
      done_at: now,
    });
    // Done unpins and clears snooze; pinning clears done and snooze.
    expect(applyInbox({ pinned_at: "x", visited_at: "v" }, { do: "done" }, "", at)).toEqual({
      done_at: now,
      visited_at: "v",
    });
    expect(applyInbox({ snoozed_until: "u", snoozed_at: "s" }, { do: "done" }, "", at)).toEqual({
      done_at: now,
    });
    expect(
      applyInbox({ done_at: "d", snoozed_until: "u", snoozed_at: "s" }, { do: "pin" }, "", at),
    ).toEqual({ pinned_at: now });
    expect(applyInbox({ done_at: "d" }, { do: "reopen" }, "", at)).toBeUndefined();
    expect(
      applyInbox({ pinned_at: "p" }, { do: "snooze", until: "2026-10-21T09:00:00.000Z" }, "", at),
    ).toEqual({ pinned_at: "p", snoozed_until: "2026-10-21T09:00:00.000Z", snoozed_at: now });
    expect(
      applyInbox({ snoozed_until: "u", snoozed_at: "s" }, { do: "wake" }, "", at),
    ).toBeUndefined();
    // Seen never moves the mark back; unread puts it just before the chat's last change.
    expect(
      applyInbox(
        { visited_at: "2026-10-20T11:00:00.000Z" },
        { do: "seen", through: "2026-10-20T10:00:00.000Z" },
        "",
        at,
      ),
    ).toEqual({ visited_at: "2026-10-20T11:00:00.000Z" });
    expect(applyInbox(undefined, { do: "unread" }, "2026-10-20T10:00:00.000Z", at)).toEqual({
      visited_at: "2026-10-20T09:59:59.999Z",
    });
  });

  test("snooze presets, a custom time and the wake label", () => {
    const ids = snoozePresets(new Date(2026, 9, 20, 12, 0)).map((p) => p.id);
    expect(ids).toEqual([
      "after:60",
      "after:180",
      "at:today:18:00",
      "at:tomorrow:09:00",
      "at:monday:09:00",
    ]);
    // This evening until 6:00 PM passes; next week is left out when tomorrow is that Monday (a Sunday).
    expect(snoozePresets(new Date(2026, 9, 20, 17, 30)).map((p) => p.id)).toContain(
      "at:today:18:00",
    );
    expect(snoozePresets(new Date(2026, 9, 20, 18, 0)).map((p) => p.id)).not.toContain(
      "at:today:18:00",
    );
    expect(snoozePresets(new Date(2026, 9, 25, 12, 0)).map((p) => p.id)).not.toContain(
      "at:monday:09:00",
    );
    const local = new Date(2026, 9, 20, 12, 0);
    expect(customSnooze("2026-10-21", "09:30", local)).toBe(
      new Date(2026, 9, 21, 9, 30).toISOString(),
    );
    expect(customSnooze("2026-10-19", "09:30", local)).toBeNull();
    expect(customSnooze("2026-02-30", "09:30", local)).toBeNull();
    expect(wakeLabel("2026-10-20T12:40:00Z", NOW)).toBe("40m");
    expect(wakeLabel("2026-10-20T15:00:00Z", NOW)).toBe("3h");
    expect(wakeLabel("2026-10-22T12:00:00Z", NOW)).toBe("2d");
    expect(wakeLabel("2026-10-20T11:00:00Z", NOW)).toBe("now");
  });

  // T3 Code's snooze preset tests (#26208), on our menu.
  const at = (y: number, m: number, d: number, h = 0, min = 0) => new Date(y, m - 1, d, h, min);
  const time = (d: Date) => `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
  const menu = (now: Date, options?: ReadonlyArray<SnoozeOption>) =>
    snoozePresets(now, options, time).map((p) => `${p.label} ${p.when}`);

  test("custom snooze options list soonest first and name the day when the label does not", () => {
    // Wednesday 20:00.
    expect(
      menu(at(2026, 4, 8, 20), [
        { kind: "at", day: "monday", time: "18:00" },
        { kind: "at", day: "tomorrow", time: "21:00" },
        { kind: "after", minutes: 360 },
        { kind: "after", minutes: 180 },
      ]),
    ).toEqual(["In 3 hours 23:00", "In 6 hours Thu 2:00", "Tomorrow 21:00", "Next week Mon 18:00"]);
  });

  test("a today option drops once its time passes, and a weekday on that day moves to next week", () => {
    // Monday 18:30.
    const presets = snoozePresets(at(2026, 4, 13, 18, 30), [
      { kind: "at", day: "today", time: "18:00" },
      { kind: "at", day: "monday", time: "09:00" },
    ]);
    expect(presets.map((p) => p.id)).toEqual(["at:monday:09:00"]);
    expect(new Date(presets[0]!.until)).toEqual(at(2026, 4, 20, 9));
  });

  test("labels follow the real day gap: a Monday option on Sunday is Tomorrow, a weekday a week out is Next", () => {
    const options: ReadonlyArray<SnoozeOption> = [
      { kind: "at", day: "tomorrow", time: "21:00" },
      { kind: "at", day: "monday", time: "18:00" },
      { kind: "at", day: "friday", time: "17:00" },
    ];
    // Sunday 14:00.
    expect(menu(at(2026, 8, 30, 14), options)).toEqual([
      "Tomorrow 18:00",
      "Tomorrow 21:00",
      "Friday 17:00",
    ]);
    // Friday 10:00: today's 17:00 is a week away.
    expect(menu(at(2026, 10, 2, 10), options)).toEqual([
      "Tomorrow 21:00",
      "Next week Mon 18:00",
      "Next Friday 17:00",
    ]);
  });

  test("two options that wake in the same minute show one row", () => {
    // Sunday, so Tomorrow 9:00 and Next week 9:00 are the same Monday.
    expect(menu(at(2026, 8, 30, 7, 1))).toEqual([
      "In 1 hour 8:01",
      "In 3 hours 10:01",
      "This evening 18:00",
      "Tomorrow 9:00",
    ]);
    const now = at(2026, 4, 8, 15);
    now.setSeconds(25);
    expect(
      menu(now, [
        { kind: "after", minutes: 180 },
        { kind: "at", day: "today", time: "18:00" },
      ]),
    ).toEqual(["In 3 hours 18:00"]);
  });

  test("a picked wait starts at the pick; a picked set time keeps the wake the menu showed", () => {
    const options: ReadonlyArray<SnoozeOption> = [
      { kind: "at", day: "today", time: "18:30" },
      { kind: "after", minutes: 180 },
    ];
    const shown = snoozePresets(at(2026, 4, 8, 15), options);
    expect(
      pickSnooze(
        shown.find((p) => p.id === "after:180")!,
        at(2026, 4, 8, 15, 30),
        options,
      ),
    ).toBe(at(2026, 4, 8, 18, 30).toISOString());
    // Sunday 23:59: "Tomorrow" means Monday 9:00, even when the pick lands after midnight.
    const late = snoozePresets(at(2026, 8, 30, 23, 59));
    expect(
      pickSnooze(
        late.find((p) => p.id === "at:tomorrow:09:00")!,
        at(2026, 8, 31, 0, 1),
      ),
    ).toBe(at(2026, 8, 31, 9).toISOString());
  });

  test("Settings' snooze editor: an option's text, what the Add row makes, and the list it saves", () => {
    expect(snoozeOptionText({ kind: "after", minutes: 90 }, time)).toBe("In 90 minutes");
    expect(snoozeOptionText({ kind: "at", day: "friday", time: "16:30" }, time)).toBe(
      "Friday at 16:30",
    );
    expect(snoozeOptionFrom({ kind: "after", amount: "2", unit: "days" })).toEqual({
      kind: "after",
      minutes: 2880,
    });
    expect(snoozeOptionFrom({ kind: "after", amount: "31", unit: "days" })).toBeNull();
    expect(snoozeOptionFrom({ kind: "after", amount: "0", unit: "hours" })).toBeNull();
    expect(snoozeOptionFrom({ kind: "after", amount: "1.5", unit: "hours" })).toBeNull();
    expect(snoozeOptionFrom({ kind: "at", day: "today", time: "9:00" })).toBeNull();
    expect(snoozeOptionFrom({ kind: "at", day: "today", time: "09:00" })).toEqual({
      kind: "at",
      day: "today",
      time: "09:00",
    });
    const eight = Array.from({ length: 8 }, (_, i): SnoozeOption => ({
      kind: "after",
      minutes: i + 1,
    }));
    expect(withSnoozeOption(eight, { kind: "after", minutes: 99 })).toBe(eight);
    expect(withSnoozeOption(DEFAULT_SNOOZE_OPTIONS, { kind: "after", minutes: 60 })).toBe(
      DEFAULT_SNOOZE_OPTIONS,
    );
    expect(withSnoozeOption(DEFAULT_SNOOZE_OPTIONS, { kind: "after", minutes: 30 })).toHaveLength(
      6,
    );
  });

  test("Tidy takes the old chats: nothing left for the person, quiet for a day, and read or called done", () => {
    const old = "2026-10-18T11:00:00Z";
    const all = [
      w("done", { updatedAt: old, unread: true, inbox: inbox({ doneAt: "2026-10-19T11:00:00Z" }) }),
      w("quiet", { updatedAt: "2026-10-19T11:00:00Z" }),
      w("merged", { updatedAt: old, pullRequest: { number: 5, url: "", state: "merged" } }),
      // Called done an hour ago, finished an hour ago, or never read: not old yet.
      w("done-today", { updatedAt: old, inbox: inbox({ doneAt: "2026-10-20T11:00:00Z" }) }),
      w("fresh", { updatedAt: "2026-10-20T11:00:00Z" }),
      w("unseen", { updatedAt: old, unread: true }),
      // Its work has not landed: a pull request under way, or files its base does not have. Done or not.
      w("in-review", {
        updatedAt: old,
        inbox: inbox({ doneAt: old }),
        pullRequest: { number: 4, url: "", state: "open" },
      }),
      w("unlanded", {
        updatedAt: old,
        inbox: inbox({ doneAt: old }),
        unmerged: { files: 2, commits: 0 },
      }),
      // Kept by the person, at work, asking, or on screen: never.
      w("pinned", { updatedAt: old, inbox: inbox({ pinnedAt: old }) }),
      w("pinned-done", { updatedAt: old, inbox: inbox({ doneAt: old, pinnedAt: old }) }),
      w("asleep", {
        updatedAt: old,
        inbox: inbox({
          doneAt: old,
          snoozedUntil: "2026-10-21T09:00:00Z",
          snoozedAt: "2026-10-20T11:00:00Z",
        }),
      }),
      w("busy", { state: "working", updatedAt: old }),
      w("asks", { state: "needs_input", updatedAt: old }),
      w("open", { updatedAt: old }),
      // A lead goes with its agents, read or not, and stays while one of them works or moved within the day.
      w("lead", { updatedAt: old }),
      w("agent", { parentId: "lead", updatedAt: old, unread: true }),
      w("lead-busy", { updatedAt: old }),
      w("agent-busy", { parentId: "lead-busy", state: "working" }),
      w("lead-fresh", { updatedAt: old }),
      w("agent-fresh", { parentId: "lead-fresh", updatedAt: "2026-10-20T11:30:00Z" }),
      // An agent called done within the day keeps its lead and itself, as a lead called done would.
      w("lead-agent-done", { updatedAt: old }),
      w("agent-done-today", {
        parentId: "lead-agent-done",
        updatedAt: old,
        inbox: inbox({ doneAt: "2026-10-20T11:00:00Z" }),
      }),
      w("gone", { state: "archived", updatedAt: old }),
    ];
    const ids = tidyable(all, chatStatuses(all), new Set(["open"]), NOW).map((x) => x.id);
    expect(ids.sort()).toEqual(["agent", "done", "lead", "merged", "quiet"]);
  });

  test("the Queue bell: a chat on Needs you, or a pinned one that asks; never a snoozed one before it wakes", () => {
    const lit = (all: WorkspaceView[], now = NOW) => {
      const statuses = chatStatuses(all);
      return waitsOnYou(queueSections(all, statuses, now), statuses);
    };
    expect(lit([w("quiet", {})])).toBe(false);
    expect(lit([w("asking", { state: "needs_input" })])).toBe(true);
    // Its pin keeps it off Needs you, but it still waits on the person.
    expect(
      lit([
        w("pinned", { state: "needs_input", inbox: inbox({ pinnedAt: "2026-10-20T09:00:00Z" }) }),
      ]),
    ).toBe(true);
    expect(lit([w("pinned", { inbox: inbox({ pinnedAt: "2026-10-20T09:00:00Z" }) })])).toBe(false);
    // An unseen failure from before its snooze waits until the snooze ends.
    const sleeper = snoozed({ state: "failed", unread: true, updatedAt: "2026-10-20T10:30:00Z" });
    expect(lit([sleeper])).toBe(false);
    expect(lit([sleeper], Date.parse("2026-10-20T15:00:00Z"))).toBe(true);
  });

  test("the sidebar by topic files a chat as the queue does: live on Pinned, Needs you, Working and Ready for review", () => {
    const all = [
      snoozed(),
      w("d", { inbox: inbox({ doneAt: "2026-10-19T10:00:00Z" }) }),
      w("p", { inbox: inbox({ pinnedAt: "2026-10-19T09:00:00Z" }) }),
      w("read", {}),
      w("broke", { state: "failed", unread: true }),
      w("busy", { state: "working" }),
      w("dirty", { unmerged: { files: 3, commits: 0 } }),
      w("lead", {}),
      w("helper", { parentId: "lead", state: "working" }),
    ];
    const statuses = chatStatuses(all);
    const q = queueSections(all, statuses, NOW);
    const live = new Set([...q.pinned, ...q.needs, ...q.working, ...q.review].map((x) => x.id));
    for (const chat of all.filter((x) => x.parentId === null)) {
      const expected = live.has(chat.id)
        ? "live"
        : q.snoozed.some((x) => x.id === chat.id)
          ? "snoozed"
          : "done";
      expect([chat.id, chatLife(chat, NOW)]).toEqual([chat.id, expected]);
    }
  });
});

describe("state/notifications-sync", () => {
  // Needs-you across computers: a chat on a Cloud computer or another Mac raises the notice, the title count and the
  // badge from Cloud's list as this runtime's own chats do, one notice per transition whichever source reports it.

  const settings = { needs_input: true, turn_done: true };
  const HOME = "rt-mac";
  const at = (min: number) =>
    new Date(Date.parse("2026-10-21T12:00:00.000Z") + min * 60_000).toISOString();
  const local = (id: string, status: Workspace["status"], min: number): Workspace => ({
    id,
    title: `Local ${id}`,
    repo: { url: "https://github.com/acme/app" },
    base_ref: "main",
    branch: "main",
    engine: "caveman",
    computer: { id: "c-mac", kind: "this_mac", label: "This Mac", status: "online" },
    session_id: `s-${id}`,
    status,
    created_at: at(0),
    updated_at: at(min),
  });
  const list = (chats: ChatSummary[]): ChatListSnapshot => ({
    status: "live",
    chats: new Map(chats.map((c) => [c.session_id, c])),
    runtimes: new Map([["rt-box", runtime("rt-box")]]),
    seq: 1,
    ready: true,
  });
  const boxChat = (status: ChatSummary["status"], min: number, extra: Partial<ChatSummary> = {}) =>
    summary("s-box", {
      workspace_id: "w-box",
      runtime_id: "rt-box",
      where: { kind: "cloud", name: "api-box" },
      title: "Go 1.26 upgrade",
      status,
      last_activity_at: at(min),
      ...extra,
    });
  const homeChat = (status: ChatSummary["status"], min: number) =>
    summary("s-w1", {
      workspace_id: "w1",
      runtime_id: HOME,
      where: { kind: "laptop", name: "Julius's MacBook" },
      status,
      last_activity_at: at(min),
    });

  /** A window's notice loop: whole views (the poll, the list stream) and single pushes (workspace.changed). */
  const window = () => {
    let known: Map<string, Workspace> | null = null;
    const posted: string[] = [];
    const step = (next: Map<string, Workspace>) => {
      const before = known;
      known = next;
      if (before)
        for (const { notice } of noticesBetween(before, next, settings))
          posted.push(`${notice.title}: ${notice.body}`);
    };
    return {
      posted,
      view: (raw: Workspace[], chats: ChatSummary[]) =>
        step(
          mergeNewer(
            known ?? new Map(),
            noticeable(new Map(raw.map((w) => [w.id, w])), list(chats), HOME).values(),
            true,
          ),
        ),
      push: (w: Workspace) => known && step(mergeNewer(known, [w], false)),
      count: () => needsYouCount(known ?? new Map()),
    };
  };

  test("a chat on a Cloud computer that starts needing you raises one notice and counts in the title", () => {
    const win = window();
    win.view([local("w1", "idle", 1)], [boxChat("working", 1)]);
    win.view(
      [local("w1", "idle", 1)],
      [boxChat("needs_you", 2, { needs_you: { kind: "approval", summary: "Run the migration?" } })],
    );
    expect(win.posted).toEqual(["Needs you: Go 1.26 upgrade"]);
    expect(win.count()).toBe(1);
    expect(titleFor(win.count())).toBe("(1) Caveman Code");
    // The list stream sends the chat again (a read mark changed elsewhere): no second notice.
    win.view(
      [local("w1", "idle", 1)],
      [boxChat("needs_you", 2, { person: { seen_cursor: 9, pinned: false } })],
    );
    expect(win.posted).toHaveLength(1);
    // It finishes there.
    win.view([local("w1", "idle", 1)], [boxChat("idle", 3)]);
    expect(win.posted).toEqual(["Needs you: Go 1.26 upgrade"]);
    expect(win.count()).toBe(0);
  });

  test("this runtime's own chat that needs you is one notice, whether its push or Cloud's list says it first", () => {
    const win = window();
    win.view([local("w1", "working", 1)], [homeChat("working", 1)]);
    // The runtime's push first, then the poll and Cloud's list agree.
    win.push(local("w1", "needs_input", 2));
    win.view([local("w1", "needs_input", 2)], [homeChat("needs_you", 2)]);
    expect(win.posted).toEqual(["Needs you: Local w1"]);
    // Cloud's list alone (the push and poll lag) changes nothing for a chat this runtime holds: its own word wins.
    const other = window();
    other.view([local("w1", "working", 1)], [homeChat("working", 1)]);
    other.view([local("w1", "working", 1)], [homeChat("needs_you", 2)]);
    expect(other.posted).toEqual([]);
  });

  test("a chat the lid moved to a Cloud computer is Cloud's: its parked record here raises nothing, its state there does", () => {
    const win = window();
    const moved = (status: ChatSummary["status"], min: number) =>
      summary("s-w1", {
        workspace_id: "w1",
        runtime_id: "rt-box",
        where: { kind: "cloud", name: "api-box" },
        status,
        last_activity_at: at(min),
      });
    win.view([local("w1", "parked", 1)], [moved("working", 1)]);
    win.view([local("w1", "parked", 1)], [moved("needs_you", 2)]);
    win.view([local("w1", "parked", 1)], [moved("needs_you", 2)]);
    expect(win.posted).toEqual(["Needs you: Chat s-w1"]); // Cloud's title, the chat's own now
  });
});

describe("state/now", () => {
  const item = (x: Partial<TranscriptItem> & { kind: TranscriptItem["kind"] }) =>
    x as TranscriptItem;
  const tool = (id: string, status: ToolItem["status"], over: Partial<ToolItem> = {}) =>
    item({
      kind: "tool",
      id,
      verb: status === "running" ? "Running" : "Ran",
      subject: `cmd ${id}`,
      status,
      icon: "run",
      startedAt: "2026-10-17T10:00:05Z",
      output: "",
      ...over,
    });
  const sub = (
    id: string,
    status: "running" | "done",
    items: TranscriptItem[],
    over: Record<string, unknown> = {},
  ) =>
    item({
      kind: "subagent",
      id,
      title: `agent ${id}`,
      workspaceId: null,
      agent: null,
      runner: null,
      summary: null,
      status,
      startedAt: "",
      finishedAt: null,
      items,
      ...over,
    });

  describe("subagents", () => {
    it("lists nested ones after their parent, with depth, steps, an open question and their own transcript", () => {
      const ask = item({
        kind: "ask",
        id: "k",
        askKind: "approval",
        prompt: "?",
        options: [],
        resolution: null,
      });
      const inner = sub("i", "running", [ask]);
      const outer = sub("o", "done", [tool("a", "done"), inner], {
        workspaceId: "w2",
        summary: "did it",
      });
      const list = agentsOf([item({ kind: "user" }), outer]);
      expect(list.map((a) => [a.id, a.depth, a.steps, a.asking])).toEqual([
        ["o", 1, 1, false],
        ["i", 2, 0, true],
      ]);
      expect(list[0]!.step).toBeNull();
      expect(list[0]!.items).toHaveLength(2);
    });

    it("says what a running one is doing this second", () => {
      const [a] = agentsOf([
        sub("x", "running", [
          tool("x1", "done"),
          tool("x2", "running", { verb: "Reading", subject: "retry.go" }),
        ]),
      ]);
      expect(a!.step).toEqual({ text: "Reading retry.go", icon: "run", live: true });
    });
  });

  describe("agents at work", () => {
    const chat = (id: string, status: "working" | "needs_input" | "idle") => ({
      id,
      title: `chat ${id}`,
      status,
      created_at: "2026-10-17T09:00:00Z",
    });

    it("lists running subagents, nested ones included, and the chats still at work, each once", () => {
      const nested = sub("n", "running", [], { startedAt: "2026-10-17T10:02:00Z" });
      const native = sub("a", "running", [nested], { startedAt: "2026-10-17T10:01:00Z" });
      const delegated = sub("d", "done", [], {
        workspaceId: "w1",
        startedAt: "2026-10-17T10:00:00Z",
      });
      const list = agentsAtWork(
        [native, delegated, sub("x", "done", [])],
        [chat("w1", "working"), chat("w2", "needs_input"), chat("w3", "idle")],
      );
      expect(list.map((a) => [a.id, a.startedAt, a.asking])).toEqual([
        // The delegated agent's chat says it still works; its transcript row says when it started.
        ["w1", "2026-10-17T10:00:00Z", false],
        ["w2", "2026-10-17T09:00:00Z", true],
        ["a", "2026-10-17T10:01:00Z", false],
        ["n", "2026-10-17T10:02:00Z", false],
      ]);
    });

    it("is empty once everything stopped", () => {
      expect(
        agentsAtWork([sub("d", "running", [], { workspaceId: "w1" })], [chat("w1", "idle")]),
      ).toEqual([]);
    });

    it("says what each is doing, and which step is newest", () => {
      const early = sub("e", "running", [
        tool("e1", "running", {
          verb: "Running",
          subject: "go test ./...",
          startedAt: "2026-10-17T10:00:05Z",
        }),
      ]);
      const late = sub("l", "running", [
        tool("l1", "running", {
          verb: "Reading",
          subject: "retry.go",
          startedAt: "2026-10-17T10:03:00Z",
        }),
      ]);
      const quiet = sub("q", "running", []);
      const list = agentsAtWork([late, early, quiet], []);
      expect(list.map((a) => [a.id, a.activity])).toEqual([
        ["l", "Reading retry.go"],
        ["e", "Running go test ./..."],
        ["q", null],
      ]);
      expect(newestActivity(list)?.id).toBe("l");
      expect(newestActivity([list[2]!])).toBeNull();
    });
  });

  describe("the waiting strip's line", () => {
    const at = (id: string, activity: string | null, activityAt = ""): AtWork => ({
      id,
      title: `agent ${id}`,
      startedAt: "",
      asking: false,
      activity,
      activityAt,
    });
    it("one agent: its name and what it does", () => {
      expect(waitingLine([at("a", "Reading retry.go")])).toEqual({
        who: "agent a",
        activity: "Reading retry.go",
      });
      expect(waitingLine([at("a", null)])).toEqual({ who: "agent a", activity: null });
    });
    it("several: the newest activity, else every name", () => {
      expect(
        waitingLine([
          at("a", "Ran tests", "2026-10-17T10:00:00Z"),
          at("b", "Reading retry.go", "2026-10-17T10:01:00Z"),
        ]),
      ).toEqual({ who: "agent b:", activity: "Reading retry.go" });
      expect(waitingLine([at("a", null), at("b", null)])).toEqual({
        who: "agent a, agent b",
        activity: null,
      });
    });
  });

  describe("latest step", () => {
    it("is the newest thing since the person last spoke", () => {
      const said = item({ kind: "assistant", text: "Old plan", streaming: false });
      expect(
        latestStep([
          said,
          item({ kind: "user" }),
          tool("t", "running", { subject: "go test ./..." }),
        ]),
      ).toEqual({ text: "Running go test ./...", icon: "run", live: true });
      expect(latestStep([said, item({ kind: "user" })])).toBeNull();
      expect(latestStep([item({ kind: "reasoning", text: "", streaming: true })])).toEqual({
        text: "Thinking",
        icon: "thinking",
        live: true,
      });
    });
  });

  describe("clock", () => {
    it("never changes width within a unit", () => {
      expect(clock(8_000)).toBe("8s");
      expect(clock(248_000)).toBe("4m 08s");
      expect(clock(3_840_000)).toBe("1h 04m");
    });
  });
});

describe("state/redirect", () => {
  // A message sent while approvals wait declines them and redirects the agent (upstream #21503).

  const approval = (id: string, resolution: string | null = null, deny = true): TranscriptItem => ({
    kind: "ask",
    id,
    askKind: "approval",
    prompt: "Run make?",
    options: [
      { id: `${id}:allow`, label: "Allow", description: null, decision: "allow" },
      ...(deny
        ? [{ id: `${id}:deny`, label: "Deny", description: null, decision: "deny" as const }]
        : []),
    ],
    resolution,
    questions: [],
    round: null,
    answers: null,
  });

  describe("waitingApprovals", () => {
    test("lists unanswered approvals, a native subagent's too, with their Deny", () => {
      const question: TranscriptItem = {
        ...(approval("q") as Extract<TranscriptItem, { kind: "ask" }>),
        askKind: "question",
      };
      const sub = {
        kind: "subagent",
        id: "s",
        items: [approval("inner")],
      } as unknown as TranscriptItem;
      expect(
        waitingApprovals([
          approval("a"),
          approval("b", "Allow"),
          question,
          sub,
          approval("c", null, false),
        ]),
      ).toEqual([
        { askId: "a", denyId: "a:deny", feedback: false },
        { askId: "inner", denyId: "inner:deny", feedback: false },
        { askId: "c", denyId: null, feedback: false },
      ]);
    });
  });

  describe("noteTarget", () => {
    const takesNote = (id: string): TranscriptItem => ({
      ...(approval(id) as Extract<TranscriptItem, { kind: "ask" }>),
      acceptsFeedback: true,
    });
    test("a message answers the one approval waiting as its deny's note, when its engine takes one (T3's #23657)", () => {
      const waiting = waitingApprovals([takesNote("a")]);
      expect(waiting).toEqual([{ askId: "a", denyId: "a:deny", feedback: true }]);
      expect(noteTarget(waiting, 0)).toEqual({ askId: "a", denyId: "a:deny", feedback: true });
    });
    test("several waiting, one that takes no note, or a message with attachments redirects as before", () => {
      expect(noteTarget(waitingApprovals([takesNote("a"), takesNote("b")]), 0)).toBeNull();
      expect(noteTarget(waitingApprovals([approval("a")]), 0)).toBeNull();
      expect(noteTarget(waitingApprovals([takesNote("a")]), 1)).toBeNull();
      expect(noteTarget([], 0)).toBeNull();
    });
  });

  describe("declineForRedirect", () => {
    const nobodyFirst = () => false;
    test("declines each approval with its Deny, in order", async () => {
      const calls: string[] = [];
      const approvals: WaitingApproval[] = [
        { askId: "a", denyId: "a:deny", feedback: false },
        { askId: "b", denyId: "b:deny", feedback: false },
      ];
      await declineForRedirect(
        approvals,
        async (ask, option) => void calls.push(`${ask}=${option}`),
        nobodyFirst,
        () => approvals,
      );
      expect(calls).toEqual(["a=a:deny", "b=b:deny"]);
    });

    test("skips an approval with no Deny", async () => {
      const calls: string[] = [];
      await declineForRedirect(
        [{ askId: "a", denyId: null, feedback: false }],
        async (ask) => void calls.push(ask),
        nobodyFirst,
        () => [],
      );
      expect(calls).toEqual([]);
    });

    test("a refused decline holds the message", async () => {
      await expect(
        declineForRedirect(
          [{ askId: "a", denyId: "a:deny", feedback: false }],
          () => Promise.reject(new Error("offline")),
          nobodyFirst,
          () => [],
        ),
      ).rejects.toBeInstanceOf(RedirectHeld);
    });

    test("an approval answered first elsewhere waits no more, so the message still goes", async () => {
      const elsewhere = new Error("answered");
      await expect(
        declineForRedirect(
          [{ askId: "a", denyId: "a:deny", feedback: false }],
          () => Promise.reject(elsewhere),
          (e) => e === elsewhere,
          () => [],
        ),
      ).resolves.toBeUndefined();
    });

    test("an approval that arrived during the declines holds the message for the next send", async () => {
      const declined: WaitingApproval = { askId: "a", denyId: "a:deny", feedback: false };
      await expect(
        declineForRedirect(
          [declined],
          async () => undefined,
          nobodyFirst,
          () => [declined, { askId: "late", denyId: "late:deny", feedback: false }],
        ),
      ).rejects.toThrow(/Another one arrived/);
    });
  });
});

describe("state/settings-saves", () => {
  const base = {
    default_engine: "caveman",
    theme: "system",
    text_size: "default",
    density: "comfortable",
  } as unknown as Settings;

  test("a control shows its new value before the runtime answers, then the runtime's answer", () => {
    const saves = new SettingsSaves();
    saves.polled(base, saves.asking());
    const id = saves.begin({ text_size: "large" });
    expect(saves.view()?.text_size).toBe("large");
    saves.succeed(id, { ...base, text_size: "large" });
    expect(saves.view()?.text_size).toBe("large");
    expect(saves.saving).toBe(false);
  });

  test("a refused save takes back only its own change; a later one stays", () => {
    const saves = new SettingsSaves();
    saves.polled(base, saves.asking());
    const first = saves.begin({ text_size: "large" });
    saves.begin({ density: "compact" });
    saves.fail(first);
    expect(saves.view()?.text_size).toBe("default");
    expect(saves.view()?.density).toBe("compact");
  });

  test("an answer to an earlier save keeps the later unanswered change showing", () => {
    const saves = new SettingsSaves();
    saves.polled(base, saves.asking());
    const first = saves.begin({ theme: "dark" });
    saves.begin({ theme: "light" });
    saves.succeed(first, { ...base, theme: "dark" });
    expect(saves.view()?.theme).toBe("light");
  });

  test("a poll that answers mid-save never undoes the change; after it, polls are taken again", () => {
    const saves = new SettingsSaves();
    saves.polled(base, saves.asking());
    const id = saves.begin({ density: "compact" });
    expect(saves.polled(base, saves.asking())).toBe(false);
    expect(saves.view()?.density).toBe("compact");
    saves.succeed(id, { ...base, density: "compact" });
    expect(saves.polled({ ...base, density: "comfortable" }, saves.asking())).toBe(true);
    expect(saves.view()?.density).toBe("comfortable");
  });

  test("a poll asked before a save that was answered before the poll came back never undoes it", () => {
    const saves = new SettingsSaves();
    saves.polled(base, saves.asking());
    const asked = saves.asking();
    const id = saves.begin({ density: "compact" });
    saves.succeed(id, { ...base, density: "compact" });
    expect(saves.polled(base, asked)).toBe(false);
    expect(saves.view()?.density).toBe("compact");
    // Nor one asked before a save that was refused: what the runtime holds comes with the next poll.
    const before = saves.asking();
    saves.fail(saves.begin({ theme: "dark" }));
    expect(saves.polled(base, before)).toBe(false);
    expect(saves.polled(base, saves.asking())).toBe(true);
  });

  test("a patch replaces whole keys, as settings.set does", () => {
    const saves = new SettingsSaves();
    saves.polled(
      { ...base, notifications: { needs_input: true, turn_done: true } } as unknown as Settings,
      saves.asking(),
    );
    saves.begin({ notifications: { needs_input: false, turn_done: true } } as never);
    expect(saves.view()?.notifications).toEqual({ needs_input: false, turn_done: true });
  });

  test("nothing shows before the first Settings arrive", () => {
    const saves = new SettingsSaves();
    saves.begin({ theme: "dark" });
    expect(saves.view()).toBeNull();
  });

  test("Settings the runtime already said (a launch snapshot) are what a save shows over and a refusal goes back to", () => {
    const saves = new SettingsSaves(base);
    const id = saves.begin({ theme: "dark" });
    expect(saves.view()).toEqual({ ...base, theme: "dark" });
    saves.fail(id);
    expect(saves.view()).toEqual(base);
  });

  test("a failed save says what failed and that the control went back, in plain words", () => {
    expect(saveFailure(new Error("chief_daily_turns must be at most 100000."))).toBe(
      "Couldn't save that change: chief_daily_turns must be at most 100000. It's back to what was saved.",
    );
    expect(saveFailure(undefined)).toBe("Couldn't save that change. It's back to what was saved.");
  });
});

describe("state/setup-import", () => {
  const item = { from: "claude", kind: "plugin", name: "figma" } as const;

  function client() {
    const answers: Array<(r: unknown) => void> = [];
    const call = vi.fn(() => new Promise((resolve) => answers.push(resolve)));
    return { client: { call } as never, call, answer: (r: unknown) => answers.shift()!(r) };
  }

  it("brings the setup over once: Back then Continue never starts a second import over the first", async () => {
    forgetBringing();
    const { client: c, call, answer } = client();
    const finished = vi.fn();
    const off = onBringingFinished(finished);
    expect(startBringing(c, [item], ["1 plugin"])).toBe(true);
    expect(bringingNow()).toEqual({ state: "running", parts: ["1 plugin"] });
    // Running: a second Continue starts nothing.
    expect(startBringing(c, [item], ["1 plugin"])).toBe(false);
    answer({ imported: 1, failed: [] });
    await vi.waitFor(() => expect(finished).toHaveBeenCalledTimes(1));
    expect(bringingNow()).toEqual({ state: "done", parts: ["1 plugin"], imported: 1, failed: [] });
    // Done: still nothing, unless Plugins brings the rest on purpose.
    expect(startBringing(c, [item], ["1 plugin"])).toBe(false);
    expect(call).toHaveBeenCalledTimes(1);
    off();
  });

  it("a run that didn't all come is offered again, and a retry starts a new one", async () => {
    forgetBringing();
    const { client: c, call, answer } = client();
    startBringing(c, [item], ["1 plugin"]);
    answer({ imported: 0, failed: [{ ref: item, reason: "offline" }] });
    await vi.waitFor(() => expect(bringingNow()?.state).toBe("done"));
    expect(bringingUnfinished(bringingNow())).toBe(true);
    expect(startBringing(c, [item], ["1 plugin"], true)).toBe(true);
    expect(call).toHaveBeenCalledTimes(2);
  });

  it("a run the app never saw answer (it quit, or the page reloaded) reads as interrupted", () => {
    expect(readKept(JSON.stringify({ state: "running", parts: ["20 MCP servers"] }))).toEqual({
      state: "interrupted",
      parts: ["20 MCP servers"],
    });
    expect(bringingUnfinished(readKept(JSON.stringify({ state: "running", parts: [] })))).toBe(
      true,
    );
    expect(readKept(null)).toBeNull();
    expect(readKept("not json")).toBeNull();
    expect(bringingUnfinished({ state: "done", parts: [], imported: 3, failed: [] })).toBe(false);
  });
});

describe("state/sidebar-layout", () => {
  const storage = (items: Record<string, string>) => ({ getItem: (k: string) => items[k] ?? null });

  test("the sidebar starts shown at its usual width; a stored shape comes back, kept within bounds", () => {
    expect(readSidebarLayout(storage({}))).toEqual({ hidden: false, width: SIDEBAR_WIDTH.default });
    expect(
      readSidebarLayout(storage({ "caveman.sidebarHidden": "1", "caveman.sidebarWidth": "300" })),
    ).toEqual({ hidden: true, width: 300 });
    expect(readSidebarLayout(storage({ "caveman.sidebarWidth": "9000" })).width).toBe(
      SIDEBAR_WIDTH.max,
    );
    expect(readSidebarLayout(storage({ "caveman.sidebarWidth": "wide" })).width).toBe(
      SIDEBAR_WIDTH.default,
    );
  });

  test("a dragged width is whole pixels within bounds", () => {
    expect(clampSidebarWidth(100)).toBe(SIDEBAR_WIDTH.min);
    expect(clampSidebarWidth(301.6)).toBe(302);
    expect(clampSidebarWidth(Number.NaN)).toBe(SIDEBAR_WIDTH.default);
  });

  test("the edge moves with the arrow keys, further with Shift, to a bound with Home and End", () => {
    expect(keyedSidebarWidth(272, "ArrowRight", false)).toBe(288);
    expect(keyedSidebarWidth(272, "ArrowLeft", true)).toBe(SIDEBAR_WIDTH.min);
    expect(keyedSidebarWidth(272, "End", false)).toBe(SIDEBAR_WIDTH.max);
    expect(keyedSidebarWidth(272, "Home", false)).toBe(SIDEBAR_WIDTH.min);
    expect(keyedSidebarWidth(272, "a", false)).toBeNull();
  });

  test("the top settles folded under a row, whole near all of it, and at the dragged height between", () => {
    expect(settleSidebarTop(SIDEBAR_TOP.fold - 1, 300)).toBe(0);
    expect(settleSidebarTop(SIDEBAR_TOP.fold, 300)).toBe(SIDEBAR_TOP.fold);
    expect(settleSidebarTop(140.4, 300)).toBe(140);
    expect(settleSidebarTop(297, 300)).toBeNull();
    expect(settleSidebarTop(300, 300)).toBeNull();
  });

  // A top of rows: three of 29px, a heading, then five of 33px.
  const edges = [28, 57, 86, 123, 155, 188, 221, 254, 287];
  const full = 295;

  test("the top stops folded, under each of its rows, and at all of it", () => {
    expect(sidebarTopStops(edges, full)).toEqual([0, ...edges, full]);
    // A row shorter than a fold, or one ending at the very foot, is no stop of its own.
    expect(sidebarTopStops([12, 40, 293], 295)).toEqual([0, 40, 295]);
  });

  test("a drag rests on the nearest stop, so a row shows whole or not at all", () => {
    const stops = sidebarTopStops(edges, full);
    // Five rows of 33px; let go a little under the third and three show.
    expect(snapSidebarTop(229, stops)).toBe(221);
    expect(snapSidebarTop(240, stops)).toBe(254);
    expect(snapSidebarTop(10, stops)).toBe(0);
    expect(snapSidebarTop(400, stops)).toBe(full);
  });

  test("the arrow keys move the hairline a row, Home folds and End shows all", () => {
    const stops = sidebarTopStops(edges, full);
    expect(keyedSidebarTop(full, stops, "ArrowUp")).toBe(287);
    expect(keyedSidebarTop(254, stops, "ArrowUp")).toBe(221);
    expect(keyedSidebarTop(28, stops, "ArrowUp")).toBe(0);
    expect(keyedSidebarTop(0, stops, "ArrowUp")).toBe(0);
    expect(keyedSidebarTop(0, stops, "ArrowDown")).toBe(28);
    expect(keyedSidebarTop(287, stops, "ArrowDown")).toBe(full);
    expect(keyedSidebarTop(200, stops, "Home")).toBe(0);
    expect(keyedSidebarTop(0, stops, "End")).toBe(full);
    expect(keyedSidebarTop(200, stops, "a")).toBeNull();
  });

  test("on a phone the sidebar's toggle opens and shuts its drawer; the wide window's tucked-away shape is left alone", () => {
    const items = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => items.get(k) ?? null,
      setItem: (k: string, v: string) => items.set(k, v),
    });
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === PHONE_QUERY }));
    toggleSidebar();
    expect(sidebarDrawerOpen()).toBe(true);
    expect(items.has("caveman.sidebarHidden")).toBe(false);
    toggleSidebar();
    expect(sidebarDrawerOpen()).toBe(false);
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    toggleSidebar();
    expect(items.get("caveman.sidebarHidden")).toBe("1");
    expect(sidebarDrawerOpen()).toBe(false);
    vi.unstubAllGlobals();
  });
});

describe("state/skew", () => {
  const at = (protocol_revision: number, min_client_revision = 0): RuntimeHello => ({
    version: "x",
    protocol_revision,
    min_client_revision,
    capabilities: [],
  });

  test("one sentence each: an older Cloud computer updates when it wakes or now, an older Mac updates itself", () => {
    expect(
      skewSentence(
        { skew: "runtime_older", name: "api-box", kind: "cloud", computerId: "c1" },
        true,
      ),
    ).toBe(
      "api-box runs an older Caveman Code than this app needs; it updates the next time it wakes, or now.",
    );
    expect(skewSentence({ skew: "runtime_older", name: "api-box", kind: "cloud" }, false)).toBe(
      "api-box runs an older Caveman Code than this page needs; it updates the next time it wakes, or now.",
    );
    expect(
      skewSentence({ skew: "runtime_older", name: "Julius's MacBook", kind: "laptop" }, false),
    ).toBe(
      "Julius's MacBook runs an older Caveman Code than this page needs; update Caveman Code on it.",
    );
  });

  test("a newer runtime than this client: the app updates, a page reloads", () => {
    const nightlyMac = { skew: "client_older", name: "Julius's MacBook", kind: "laptop" } as const;
    expect(skewSentence(nightlyMac, true)).toBe(
      "Julius's MacBook runs a newer Caveman Code than this app; update the app to keep working with it.",
    );
    expect(skewSentence(nightlyMac, false)).toBe(
      "Julius's MacBook runs a newer Caveman Code than this page; reload it, or use the Caveman Code app.",
    );
  });

  test("the window's own runtime first, then the first other one whose answer does not fit; none that has not answered", () => {
    const fine = { hello: at(PROTOCOL_REVISION), name: "This Mac", kind: "laptop" } as const;
    const old = {
      hello: LEGACY_RUNTIME,
      name: "old box",
      kind: "cloud",
      computerId: "c-old",
    } as const;
    const silent = { hello: undefined, name: "asleep", kind: "cloud" } as const;
    const needsNewer = {
      hello: at(PROTOCOL_REVISION + 1, PROTOCOL_REVISION + 1),
      name: "nightly Mac",
      kind: "laptop",
      computerId: undefined,
    } as const;
    // Revision 0 runtimes work with this client (they keep their -32601 fallbacks): nothing to say.
    expect(firstSkewed([fine, old, silent])).toBeNull();
    expect(firstSkewed([fine, old, needsNewer])).toEqual({
      skew: "client_older",
      name: "nightly Mac",
      kind: "laptop",
    });
  });
});

describe("state/sleep-stop", () => {
  // A page's local storage, in node.
  const store = new Map<string, string>();
  beforeEach(() => {
    store.clear();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    });
    resetLidStops();
  });

  let cursor = 0;
  const at = "2026-11-21T10:00:00.000Z";
  const ev = (
    type: SessionEvent["type"],
    payload: unknown,
    extra: Partial<SessionEvent> = {},
  ): SessionEvent =>
    ({ session_id: "s1", cursor: ++cursor, at, type, payload, ...extra }) as SessionEvent;

  function chat(...events: SessionEvent[]) {
    const m = new SessionModel();
    // Numbered in the order given, whatever order they were made in.
    events.forEach((e, i) => m.apply({ ...e, cursor: i + 1 } as SessionEvent));
    return m.snapshot().items;
  }

  const turn = (...tail: SessionEvent[]) => [
    ev("message.done", { role: "user", text: "Fix the build" }, { item_id: "u1" }),
    ev("turn.started", { engine: "caveman" }),
    ev(
      "tool.started",
      { name: "Read", title: "Read main.ts", kind: "read", input: {} },
      { item_id: "t1" },
    ),
    ev("tool.done", { status: "completed" }, { item_id: "t1" }),
    ev(
      "tool.started",
      { name: "Bash", title: "Run npm test", kind: "command", input: { command: "npm test" } },
      { item_id: "t2" },
    ),
    ...tail,
  ];

  test("a turn stopped right after the runtime's lid note reads as a sleep stop", () => {
    const items = chat(
      ...turn(
        ev("notification", { level: "info", title: LID_NOTE_TITLE, body: "Moves on with a plan." }),
        ev("turn.done", { status: "interrupted" }),
      ),
    );
    expect(items.findLast((i) => i.kind === "turn_end")).toMatchObject({
      outcome: "interrupted",
      stoppedBy: "sleep",
    });
  });

  test("an ordinary stop, a finished turn and a note from an earlier turn are not sleep stops", () => {
    expect(
      chat(...turn(ev("turn.done", { status: "interrupted" }))).findLast(
        (i) => i.kind === "turn_end",
      ),
    ).not.toHaveProperty("stoppedBy");
    expect(
      chat(
        ...turn(
          ev("notification", { level: "info", title: LID_NOTE_TITLE }),
          ev("turn.done", { status: "completed" }),
        ),
      ).findLast((i) => i.kind === "turn_end"),
    ).not.toHaveProperty("stoppedBy");
    // The note belonged to a turn that went on and finished; the next turn's own stop is the person's.
    const later = chat(
      ...turn(
        ev("notification", { level: "info", title: LID_NOTE_TITLE }),
        ev("turn.done", { status: "completed" }),
      ),
      ev("turn.started", { engine: "caveman" }),
      ev("turn.done", { status: "interrupted" }),
    );
    expect(later.findLast((i) => i.kind === "turn_end")).not.toHaveProperty("stoppedBy");
  });

  test("stoppedByLid: a stop between the lid closing and a minute after the Mac woke", () => {
    const lid = {
      at: Date.parse("2026-11-21T10:00:00Z"),
      woke: Date.parse("2026-11-21T10:30:00Z"),
    };
    expect(stoppedByLid("2026-11-21T10:00:00.500Z", [lid])).toBe(true);
    expect(stoppedByLid("2026-11-21T09:59:59Z", [lid])).toBe(true);
    expect(stoppedByLid("2026-11-21T10:30:40Z", [lid])).toBe(true);
    expect(stoppedByLid("2026-11-21T09:50:00Z", [lid])).toBe(false);
    expect(stoppedByLid("2026-11-21T10:32:00Z", [lid])).toBe(false);
    expect(stoppedByLid("2026-11-21T10:10:00Z", undefined)).toBe(false);
    expect(stoppedByLid("not a time", [lid])).toBe(false);
  });

  test("withLidOutcome keeps a lid per chat and drops what is a week old", () => {
    const woke = Date.parse("2026-11-21T10:30:00Z");
    const old = { at: woke - 9 * 864e5, woke: woke - 9 * 864e5 };
    const kept = withLidOutcome(
      { a: [old], b: [old] },
      { moving: 1, paused: 1, chats: ["a"], at: woke - 1000 },
      woke,
    );
    expect(kept).toEqual({ a: [{ at: woke - 1000, woke }] });
    // No time, no record.
    expect(withLidOutcome({}, { moving: 0, paused: 1, chats: ["a"] }, woke)).toEqual({});
  });

  test("recordLidOutcome survives a reload through local storage", () => {
    recordLidOutcome({ moving: 0, paused: 1, chats: ["s9"], at: 1_000 }, 5_000);
    expect(lidStops()).toEqual({ s9: [{ at: 1_000, woke: 5_000 }] });
    resetLidStops();
    expect(lidStops()).toEqual({ s9: [{ at: 1_000, woke: 5_000 }] });
  });

  test("the note says what the runtime's restartNote says for a chat that stopped when its computer slept", () => {
    const items = chat(
      ...turn(
        ev("notification", { level: "info", title: LID_NOTE_TITLE }),
        ev("turn.done", { status: "interrupted" }),
      ),
    );
    const end = items.findLast((i) => i.kind === "turn_end")!;
    // Pinned to packages/runtime/src/cloudLink/moveEngines.ts restartNote(turn, { cause: "stopped" }): same lines, same order.
    expect(continueNote(items, end.id)).toBe(
      [
        "[Caveman Code] Your last turn stopped when this computer went to sleep, and continues now.",
        "These tools already ran before it stopped; their effects on files are here:\n- Read main.ts (completed)\n- npm test (stopped before it finished)",
        "The person asked:\nFix the build",
        "Carry on from where it stopped. Don't run a command again unless you need its result again.",
      ].join("\n\n"),
    );
  });

  test("the note with no tool and no message, and for a turn that isn't there", () => {
    const items = chat(
      ev("turn.started", { engine: "caveman" }),
      ev("turn.done", { status: "interrupted" }),
    );
    expect(continueNote(items, items.at(-1)!.id)).toBe(
      [
        "[Caveman Code] Your last turn stopped when this computer went to sleep, and continues now.",
        "No tool had run yet.",
        "Carry on from where it stopped. Don't run a command again unless you need its result again.",
      ].join("\n\n"),
    );
    expect(continueNote(items, "nope")).toBeUndefined();
  });

  test("the note lists at most 20 tools, only the last turn's, and a failed or declined tool says so", () => {
    const many = Array.from({ length: 22 }, (_, i) => [
      ev(
        "tool.started",
        { name: "Read", title: `Read f${i}.ts`, kind: "read", input: {} },
        { item_id: `m${i}` },
      ),
      ev(
        "tool.done",
        { status: i === 0 ? "failed" : i === 1 ? "declined" : "completed" },
        { item_id: `m${i}` },
      ),
    ]).flat();
    const items = chat(
      ev("message.done", { role: "user", text: "first" }, { item_id: "u0" }),
      ev("turn.started", { engine: "caveman" }),
      ev(
        "tool.started",
        { name: "Read", title: "Read old.ts", kind: "read", input: {} },
        { item_id: "old" },
      ),
      ev("tool.done", { status: "completed" }, { item_id: "old" }),
      ev("turn.done", { status: "completed" }),
      ev("message.done", { role: "user", text: "second" }, { item_id: "u1" }),
      ev("turn.started", { engine: "caveman" }),
      ...many,
      ev("turn.done", { status: "interrupted" }),
    );
    const note = continueNote(items, items.at(-1)!.id)!;
    expect(note).not.toContain("old.ts");
    expect(note).toContain("- Read f0.ts (failed)");
    expect(note).toContain("- Read f1.ts (declined)");
    expect(note).toContain("- and 2 more");
    expect(note).toContain("The person asked:\nsecond");
  });

  test("the follow-up reads as a quiet row, not the person's bubble", () => {
    const items = chat(...turn(ev("turn.done", { status: "interrupted" })));
    const note = continueNote(items, items.at(-1)!.id)!;
    expect(isContinueNote(note)).toBe(true);
    expect(isContinueNote("Please continue")).toBe(false);
    expect(legacyGenerated(note)?.line).toBe("Continued after your computer slept");
    const m = new SessionModel();
    m.echo("m9", note);
    expect(m.snapshot().items[0]).toMatchObject({
      kind: "user",
      generated: { line: "Continued after your computer slept" },
    });
  });

  test("lidStoppedEnds: a lid stops one turn; the person's own stop after Continue is theirs", () => {
    const lid = {
      at: Date.parse("2026-11-21T10:00:00Z"),
      woke: Date.parse("2026-11-21T10:30:00Z"),
    };
    const timed = (
      time: string,
      type: SessionEvent["type"],
      payload: unknown,
      extra: Partial<SessionEvent> = {},
    ) => ev(type, payload, { at: time, ...extra });
    const items = chat(
      timed(
        "2026-11-21T09:58:00Z",
        "message.done",
        { role: "user", text: "Fix the build" },
        { item_id: "u1" },
      ),
      timed("2026-11-21T09:58:00Z", "turn.started", { engine: "caveman" }),
      timed("2026-11-21T10:00:01Z", "turn.done", { status: "interrupted" }),
      // Continue, then Stop, within a minute of the Mac waking.
      timed(
        "2026-11-21T10:30:10Z",
        "message.done",
        { role: "user", text: "Carry on" },
        { item_id: "u2" },
      ),
      timed("2026-11-21T10:30:10Z", "turn.started", { engine: "caveman" }),
      timed("2026-11-21T10:30:20Z", "turn.done", { status: "interrupted" }),
    );
    const ends = items.filter((i) => i.kind === "turn_end").map((i) => i.id);
    expect([...lidStoppedEnds(items, [lid])]).toEqual([ends[0]]);
    // A turn begun after the Mac woke is never the lid's, even with no earlier stop in the window.
    expect([
      ...lidStoppedEnds(items.slice(items.findIndex((i) => i.id === ends[0]) + 1), [lid]),
    ]).toEqual([]);
    expect(lidStoppedEnds(items, undefined).size).toBe(0);
  });

  test("the note lists the tools a subagent ran, in order, as restartNote does", () => {
    const items = chat(
      ev("message.done", { role: "user", text: "Look around" }, { item_id: "u1" }),
      ev("turn.started", { engine: "caveman" }),
      ev(
        "tool.started",
        { name: "Read", title: "Read a.ts", kind: "read", input: {} },
        { item_id: "t1" },
      ),
      ev("tool.done", { status: "completed" }, { item_id: "t1" }),
      ev("subagent.started", { title: "Explore" }, { item_id: "sub1" }),
      ev(
        "tool.started",
        { name: "Read", title: "Read b.ts", kind: "read", input: {} },
        { item_id: "t2", parent_item_id: "sub1" },
      ),
      ev("tool.done", { status: "completed" }, { item_id: "t2", parent_item_id: "sub1" }),
      ev("turn.done", { status: "interrupted" }),
    );
    expect(continueNote(items, items.at(-1)!.id)).toContain(
      "- Read a.ts (completed)\n- Read b.ts (completed)",
    );
  });

  test("pressContinue sends one follow-up however many presses land, and comes back up only after a failure", async () => {
    const state = { current: "idle" as ContinueState };
    const shown: ContinueState[] = [];
    let release!: () => void;
    const send = vi.fn(() => new Promise<void>((r) => (release = r)));
    const first = pressContinue(state, send, (s) => shown.push(s));
    // A second press while the first is in flight does nothing.
    await pressContinue(state, send, (s) => shown.push(s));
    release();
    await first;
    // Nor does one after it went.
    await pressContinue(state, send, (s) => shown.push(s));
    expect(send).toHaveBeenCalledTimes(1);
    expect(shown).toEqual(["sending", "sent"]);

    const failed = { current: "idle" as ContinueState };
    const boom = vi.fn(() => Promise.reject(new Error("offline")));
    await pressContinue(failed, boom, () => undefined);
    expect(failed.current).toBe("idle");
    await pressContinue(failed, boom, () => undefined);
    expect(boom).toHaveBeenCalledTimes(2);
  });
});

describe("state/sources", () => {
  // A project with several sources: what a chat can still add, which sources a new chat works in and what it sends,
  // what keeps a start off Cloud, and changed files under their source. A chat in one source is left exactly as it was.

  const link = (full_name: string, host = "github.com") => ({
    host,
    full_name,
    web_url: `https://${host}/${full_name}`,
    clone_url: `https://${host}/${full_name}.git`,
  });
  const API: ProjectSource = {
    kind: "repo",
    name: "api",
    repository: link("acme/api"),
    path: "/Users/me/code/api",
  };
  const WEB: ProjectSource = { kind: "repo", name: "web", repository: link("acme/web") };
  const NOTES: ProjectSource = { kind: "folder", name: "notes", path: "/Users/me/notes" };
  const TOOLS: ProjectSource = { kind: "repo", name: "tools", path: "/Users/me/code/tools" };
  const SOURCES = [API, WEB, NOTES];
  const project = (sources?: ReadonlyArray<ProjectSource>): Project =>
    ({
      id: "p1",
      name: "api",
      path: API.path!,
      repository: API.repository!,
      ...(sources ? { sources } : {}),
    }) as Project;

  const pr = (number: number, state: "open" | "draft" | "merged" = "open") => ({
    number,
    url: `https://github.com/x/pull/${number}`,
    state,
  });
  const chat = (over: Partial<Workspace> = {}): Workspace =>
    ({
      id: "w1",
      title: "t",
      repo: { path: API.path! },
      base_ref: "main",
      branch: "caveman/fix",
      engine: "caveman",
      computer: { id: "this_mac", kind: "this_mac", label: "This Mac", status: "online" },
      session_id: "s1",
      status: "idle",
      ...over,
    }) as Workspace;
  const SEVERAL = chat({
    source: "api",
    pull_request: pr(12),
    checkouts: [
      {
        name: "web",
        repo: { url: "https://github.com/acme/web.git" },
        repository: link("acme/web"),
        base_ref: "main",
        branch: "caveman/fix",
        pull_request: pr(7, "draft"),
      },
      { name: "notes", repo: { path: NOTES.path! }, base_ref: "", branch: "", folder: true },
    ],
  });

  function storage(): Pick<Storage, "getItem" | "setItem"> {
    const kept = new Map<string, string>();
    return { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => void kept.set(k, v) };
  }

  test("a chat in one source reads as no sources at all", () => {
    expect(chatSources(chat())).toBeNull();
    expect(chatSources(undefined)).toBeNull();
    expect(chatSources(SEVERAL)?.checkouts?.map((c) => c.name)).toEqual(["web", "notes"]);
  });

  test("a chat is offered the sources of its project it does not work in yet", () => {
    expect(addableSources(project(SOURCES), chat()).map((s) => s.name)).toEqual(["web", "notes"]);
    expect(
      addableSources(
        project(SOURCES),
        chat({ source: "api", checkouts: [SEVERAL.checkouts![0]!] }),
      ).map((s) => s.name),
    ).toEqual(["notes"]);
    expect(addableSources(project(SOURCES), SEVERAL)).toEqual([]);
    // A chat that started in another source of the project (workspace.create's project_id) is offered the project's own.
    expect(
      addableSources(
        project(SOURCES),
        chat({ repo: { url: "https://github.com/acme/web.git" } }),
      ).map((s) => s.name),
    ).toEqual(["api", "notes"]);
  });

  test("nothing is offered where nothing can be added", () => {
    expect(addableSources(project(), chat())).toEqual([]);
    expect(addableSources(undefined, chat())).toEqual([]);
    expect(addableSources(project(SOURCES), chat({ status: "archived" }))).toEqual([]);
    expect(addableSources(project(SOURCES), chat({ kind: "chief" } as Partial<Workspace>))).toEqual(
      [],
    );
    // A plain folder stays on its Mac: a chat on a Cloud computer is offered the repositories only.
    const cloud = chat({
      computer: { id: "c1", kind: "caveman_cloud", label: "Cloud", status: "online" },
    });
    expect(addableSources(project(SOURCES), cloud).map((s) => s.name)).toEqual(["web"]);
  });

  test("a new chat works in every source until the person leaves one out, and the first is always in", () => {
    expect(tickedSources(SOURCES, []).map((s) => s.name)).toEqual(["api", "web", "notes"]);
    expect(tickedSources(SOURCES, ["notes", "api"]).map((s) => s.name)).toEqual(["api", "web"]);
    expect(toggleSource(SOURCES, [], "notes")).toEqual(["notes"]);
    expect(toggleSource(SOURCES, ["notes"], "notes")).toEqual([]);
    expect(toggleSource(SOURCES, [], "api")).toEqual([]);
    // A source the project no longer has is forgotten with the next change.
    expect(toggleSource(SOURCES, ["gone"], "web")).toEqual(["web"]);
  });

  test("the pick is remembered per project", () => {
    const kept = storage();
    expect(leftOutSources(kept, "p1")).toEqual([]);
    rememberLeftOut(kept, "p1", ["notes"]);
    rememberLeftOut(kept, "p2", ["web"]);
    expect(leftOutSources(kept, "p1")).toEqual(["notes"]);
    expect(leftOutSources(kept, "p2")).toEqual(["web"]);
    rememberLeftOut(kept, "p1", []);
    expect(leftOutSources(kept, "p1")).toEqual([]);
    expect(leftOutSources(kept, "p2")).toEqual(["web"]);
    expect(leftOutSources({ getItem: () => "not json" }, "p1")).toEqual([]);
  });

  test('the chip names what the chat works in, never "all" or "only"', () => {
    expect(sourcesLabel(SOURCES)).toBe(SOURCES.map((x) => x.name).join(", "));
    expect(sourcesLabel([API])).toBe("api");
    expect(sourcesLabel([API, NOTES])).toBe("api, notes");
  });

  test("workspace.create names sources only when more than the first is ticked", () => {
    expect(createSources([API])).toEqual({});
    expect(createSources([API, WEB])).toEqual({ sources: ["api", "web"] });
    expect(createSources(SOURCES)).toEqual({ sources: ["api", "web", "notes"] });
  });

  test("Cloud is started without what it cannot have, and the pill says so; nothing asks the person to untick", () => {
    expect(cloudLeavesOut([API, WEB])).toEqual([]);
    expect(cloudLeavesOut([API])).toEqual([]);
    expect(cloudLeavesOut([API, WEB, NOTES]).map((x) => x.name)).toEqual(["notes"]);
    expect(cloudLeavesOut([API, NOTES, TOOLS]).map((x) => x.name)).toEqual(["notes", "tools"]);
    // Only GitHub: a repository hosted elsewhere stays on the Mac too.
    expect(
      cloudLeavesOut([
        API,
        { kind: "repo", name: "lab", repository: link("acme/lab", "gitlab.com") },
      ]).map((x) => x.name),
    ).toEqual(["lab"]);
    // The project's own is the Cloud row's to refuse, never left out.
    expect(cloudLeavesOut([NOTES, API])).toEqual([]);

    // Where it runs decides what it works in; the ticks themselves stay the person's.
    expect(sourcesFor([API, WEB, NOTES], false).map((x) => x.name)).toEqual([
      "api",
      "web",
      "notes",
    ]);
    expect(sourcesFor([API, WEB, NOTES], true).map((x) => x.name)).toEqual(["api", "web"]);

    expect(withoutLabel([])).toBeNull();
    expect(withoutLabel([NOTES])).toBe("without notes");
    expect(withoutLabel([NOTES, TOOLS])).toBe("without notes and tools");
    expect(withoutLabel([NOTES, TOOLS, WEB])).toBe("without notes and 2 more");

    expect(cloudPill("Cloud", null)).toBe("Cloud");
    expect(cloudPill("Cloud", "without notes")).toBe("Cloud · without notes");
    expect(cloudPill("Cloud · setting up 3/5", "without notes")).toBe(
      "Cloud · without notes · setting up 3/5",
    );
    expect(cloudPill("Cloud · setup failed", null)).toBe("Cloud · setup failed");
  });

  test("a chat in several repositories is told it stays on this Mac before Send, only while chats keep going in Cloud", () => {
    expect(staysOnMacLine(2, true, "this Mac")).toBe(
      "Chats in several repositories stay on this Mac.",
    );
    expect(staysOnMacLine(3, true, "this Mac")).toBe(
      "Chats in several repositories stay on this Mac.",
    );
    // One repository moves; and with the setting off nothing moves, so there is nothing to say.
    expect(staysOnMacLine(1, true, "this Mac")).toBeNull();
    expect(staysOnMacLine(2, false, "this Mac")).toBeNull();
    // One switch decides it: the line goes when chats in several repositories move.
    expect(SEVERAL_REPOSITORIES_MOVE).toBe(false);
  });

  test("a Cloud start names the other repositories as checkouts and every repository as its sources", () => {
    expect(cloudSources([API])).toEqual({});
    expect(cloudSources([API, WEB])).toEqual({
      checkouts: [{ repo: "acme/web" }],
      sources: ["acme/api", "acme/web"],
    });
  });

  test("changed files sit under their source, in the chat's order, with the path inside it", () => {
    const files = [
      "web/src/app.ts",
      "api/src/server.ts",
      "README.md",
      "api/package.json",
      "notes/todo.md",
    ];
    const groups = groupChanges(chatSources(SEVERAL)!, files, (f) => f);
    expect(groups.map((g) => g.name)).toEqual(["api", "web", "notes", ""]);
    expect(groups[0]!.items.map((i) => i.path)).toEqual(["src/server.ts", "package.json"]);
    expect(groups[0]!.items.map((i) => i.item)).toEqual(["api/src/server.ts", "api/package.json"]);
    expect(groups[0]!.source).toMatchObject({
      name: "api",
      primary: true,
      branch: "caveman/fix",
      pull_request: { number: 12 },
    });
    expect(groups[1]!.source).toMatchObject({
      name: "web",
      primary: false,
      pull_request: { number: 7, state: "draft" },
    });
    expect(groups[2]!.source).toMatchObject({ name: "notes", folder: true });
    // A file in the chat's folder itself is in no source: its path is as given.
    expect(groups[3]).toMatchObject({ name: "", source: null, items: [{ path: "README.md" }] });
    expect(pathInSource(chatSources(SEVERAL)!, "web/src/app.ts")).toBe("src/app.ts");
    expect(pathInSource(chatSources(SEVERAL)!, "README.md")).toBe("README.md");
  });

  test("each source's pull request, the primary's first, with the repository Review reads another's through", () => {
    expect(sourcePullRequests(chatSources(SEVERAL)!)).toEqual([
      { source: "api", pr: pr(12) },
      { source: "web", pr: pr(7, "draft"), repo: "acme/web", host: "github.com" },
    ]);
  });

  test("a source in one line: its repository, else what it is", () => {
    expect(sourceLine(API)).toBe("acme/api");
    expect(sourceLine(NOTES)).toBe("Folder");
    expect(sourceLine(TOOLS, "this Mac")).toBe("Repository on this Mac");
  });

  test("a chat in several sources has work to land while any one of them does", () => {
    const open = { number: 7, url: "u", state: "open" as const };
    const merged = { number: 12, url: "u", state: "merged" as const };
    const view = (sources: ReadonlyArray<SourceView>) => ({
      unread: false,
      sources,
      ...(sources[0]?.pullRequest ? { pullRequest: sources[0].pullRequest } : {}),
    });
    // The primary's pull request merged, another source's still open: not done.
    expect(
      hasWorkToLand(
        view([
          { name: "api", pullRequest: merged },
          { name: "web", pullRequest: open },
        ]),
      ),
    ).toBe(true);
    expect(
      chatStage(
        null,
        view([
          { name: "api", pullRequest: merged },
          { name: "web", pullRequest: open },
        ]),
      ),
    ).toBe("review");
    expect(
      hasWorkToLand(
        view([
          { name: "api", pullRequest: merged },
          { name: "web", pullRequest: merged },
        ]),
      ),
    ).toBe(false);
    expect(
      hasWorkToLand(view([{ name: "api" }, { name: "web", unmerged: { files: 2, commits: 0 } }])),
    ).toBe(true);
    expect(hasWorkToLand(view([{ name: "api" }, { name: "notes" }]))).toBe(false);
    // A chat in one source is read as before.
    expect(hasWorkToLand({ pullRequest: merged, unmerged: { files: 0, commits: 2 } })).toBe(false);
    expect(hasWorkToLand({ unmerged: { files: 1, commits: 0 } })).toBe(true);
  });

  test("what waits to land with no pull request to say so, summed over the sources that have none", () => {
    const open = { number: 7, url: "u", state: "open" as const };
    expect(unmergedWork({ unmerged: { files: 3, commits: 2 } })).toEqual({ files: 3, commits: 2 });
    expect(unmergedWork({ pullRequest: open, unmerged: { files: 3, commits: 2 } })).toBeUndefined();
    expect(
      unmergedWork({
        sources: [
          { name: "api", pullRequest: open, unmerged: { files: 9, commits: 9 } },
          { name: "web", unmerged: { files: 1, commits: 1 } },
          { name: "docs", unmerged: { files: 2, commits: 0 } },
        ],
      }),
    ).toEqual({ files: 3, commits: 1 });
    expect(
      unmergedWork({ sources: [{ name: "api", pullRequest: open }, { name: "web" }] }),
    ).toBeUndefined();
  });
});

describe("state/sync-offer", () => {
  // The one quiet sync offer (state/sync-offer.ts): what it reads back, when a line may show, and what counts as a chat.

  const ASK = { available: true, on: false, ask: true } as const;
  /** A settled person on a second day with sync on offer and nothing in the way. */
  const settled: SyncOfferInput = {
    saved: { firstDay: "2026-11-20", chats: 1, answer: null },
    firstSession: false,
    today: "2026-11-21",
    sync: ASK,
    syncChats: undefined,
    dialogOpen: false,
    running: false,
    hosted: false,
  };
  const but = (over: Partial<SyncOfferInput>): SyncOfferInput => ({ ...settled, ...over });

  describe("what is read back", () => {
    test("nothing, damaged or foreign storage reads as a device never seen", () => {
      for (const raw of [
        null,
        "",
        "{",
        "null",
        "7",
        '{"firstDay":"yesterday","chats":"3","answer":"maybe"}',
        '{"chats":-2}',
      ]) {
        expect(readSyncOffer(raw)).toEqual({ firstDay: null, chats: 0, answer: null });
      }
    });

    test("the first day, the chats seen and the answer are kept", () => {
      expect(readSyncOffer('{"firstDay":"2026-11-20","chats":4.9,"answer":"off"}')).toEqual({
        firstDay: "2026-11-20",
        chats: 4,
        answer: "off",
      });
      expect(readSyncOffer('{"firstDay":"2026-11-20","chats":0,"answer":"on"}').answer).toBe("on");
    });
  });

  describe("what counts as a day and a chat", () => {
    test("a day is the local calendar day, not 24 hours", () => {
      expect(dayKey(new Date(2026, 10, 21, 23, 59))).toBe("2026-11-21");
      expect(dayKey(new Date(2026, 10, 22, 0, 1))).toBe("2026-11-22");
      expect(dayKey(new Date(2026, 0, 5))).toBe("2026-01-05");
    });

    test("sub-chats, automation steps and chats put away are not chats the person started", () => {
      const w = (over: Partial<Parameters<typeof chatCount>[0][number]> = {}) => ({
        parentId: null,
        state: "completed" as const,
        ...over,
      });
      expect(
        chatCount([
          w(),
          w(),
          w({ parentId: "ws-1" }),
          w({ automationStep: true }),
          w({ state: "archived" }),
          w({ state: "working" }),
        ]),
      ).toBe(3);
      expect(chatCount([])).toBe(0);
    });
  });

  describe("when the line shows", () => {
    test("on the second day, with sync on offer and nothing in the way", () => {
      expect(showsSyncOffer(settled)).toBe(true);
    });

    test("after the third chat, still on the first day", () => {
      const sameDay = { firstDay: "2026-11-21", chats: SETTLED_CHATS - 1, answer: null } as const;
      expect(showsSyncOffer(but({ saved: sameDay }))).toBe(false);
      expect(showsSyncOffer(but({ saved: { ...sameDay, chats: SETTLED_CHATS } }))).toBe(true);
    });

    test("never in the first session, however many chats there are", () => {
      expect(showsSyncOffer(but({ firstSession: true }))).toBe(false);
      expect(
        showsSyncOffer(
          but({ firstSession: true, saved: { firstDay: "2026-11-21", chats: 9, answer: null } }),
        ),
      ).toBe(false);
    });

    test("never while a chat is running or the sync dialog is open", () => {
      expect(showsSyncOffer(but({ running: true }))).toBe(false);
      expect(showsSyncOffer(but({ dialogOpen: true }))).toBe(false);
    });

    test("never once answered, here or anywhere (the setting, Settings, the dialog, the line itself)", () => {
      expect(showsSyncOffer(but({ saved: { ...settled.saved, answer: "on" } }))).toBe(false);
      expect(showsSyncOffer(but({ saved: { ...settled.saved, answer: "off" } }))).toBe(false);
      expect(showsSyncOffer(but({ syncChats: true }))).toBe(false);
      expect(showsSyncOffer(but({ syncChats: false }))).toBe(false);
      expect(showsSyncOffer(but({ sync: { available: true, on: true } }))).toBe(false);
      expect(showsSyncOffer(but({ sync: { available: true, on: false, ask: false } }))).toBe(false);
    });

    test("never where this Caveman offers no sync, or in a browser window", () => {
      expect(showsSyncOffer(but({ sync: { available: false, on: false, ask: true } }))).toBe(false);
      expect(showsSyncOffer(but({ sync: null }))).toBe(false);
      expect(showsSyncOffer(but({ sync: undefined }))).toBe(false);
      expect(showsSyncOffer(but({ hosted: true }))).toBe(false);
    });

    test("a device that has not been seen yet is not settled", () => {
      expect(showsSyncOffer(but({ saved: { firstDay: null, chats: 0, answer: null } }))).toBe(
        false,
      );
    });
  });
});

describe("state/theme-import", () => {
  /** A minimal zip (deflate), enough to stand in for a .vsix. */
  function zip(files: Record<string, string>): Uint8Array {
    const enc = new TextEncoder();
    const locals: Uint8Array[] = [];
    const centrals: Uint8Array[] = [];
    let offset = 0;
    for (const [name, text] of Object.entries(files)) {
      const n = enc.encode(name);
      const raw = enc.encode(text);
      const data = new Uint8Array(deflateRawSync(raw));
      const local = new Uint8Array(30 + n.length + data.length);
      const lv = new DataView(local.buffer);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(8, 8, true);
      lv.setUint32(18, data.length, true);
      lv.setUint32(22, raw.length, true);
      lv.setUint16(26, n.length, true);
      local.set(n, 30);
      local.set(data, 30 + n.length);
      const central = new Uint8Array(46 + n.length);
      const cv = new DataView(central.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(10, 8, true);
      cv.setUint32(20, data.length, true);
      cv.setUint32(24, raw.length, true);
      cv.setUint16(28, n.length, true);
      cv.setUint32(42, offset, true);
      central.set(n, 46);
      locals.push(local);
      centrals.push(central);
      offset += local.length;
    }
    const size = centrals.reduce((s, c) => s + c.length, 0);
    const end = new Uint8Array(22);
    const ev = new DataView(end.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(8, centrals.length, true);
    ev.setUint16(10, centrals.length, true);
    ev.setUint32(12, size, true);
    ev.setUint32(16, offset, true);
    const out = new Uint8Array(offset + size + 22);
    let at = 0;
    for (const part of [...locals, ...centrals, end]) {
      out.set(part, at);
      at += part.length;
    }
    return out;
  }

  const mocha = {
    name: "Mocha",
    type: "dark",
    colors: {
      "editor.background": "#1e1e2e",
      "editor.foreground": "#cdd6f4",
      "sideBar.background": "#181825",
      "button.background": "#cba6f7",
      "list.hoverBackground": "#cdd6f41a",
      "terminal.ansiRed": "#f38ba8",
      "terminal.ansiBlue": "#89b4fa",
    },
    tokenColors: [
      { scope: ["comment", "punctuation.definition.comment"], settings: { foreground: "#9399b2" } },
    ],
  };

  describe("VS Code themes", () => {
    it("parses JSONC: comments and trailing commas, but not inside strings", () => {
      expect(parseJsonc('{ // c\n "a": "x//y", /* b */ "b": [1, 2,], }')).toEqual({
        a: "x//y",
        b: [1, 2],
      });
      expect(parseJsonc('{ "a": "x,]", "b": "q\\"/*", }')).toEqual({ a: "x,]", b: 'q"/*' });
      expect(parseJsonc('{ "a": 1, // last\n }')).toEqual({ a: 1 });
      expect(() => parseJsonc('{ "a": 1 /* never closed')).toThrow(/never closed/);
    });

    it("reads colours: short forms, alpha flattened over the panel, nothing else", () => {
      expect(vsCodeColor("#ABC", "#000000")).toBe("#aabbcc");
      expect(vsCodeColor("#ffffff80", "#000000")).toBe("#808080");
      expect(vsCodeColor("red", "#000000")).toBeNull();
      expect(vsCodeColor("#fff; x: y", "#000000")).toBeNull();
    });

    it("maps the workbench, terminal and syntax colours onto a palette, the gaps from GitHub", () => {
      const t = parseVsCodeTheme(mocha);
      expect(t).toMatchObject({ name: "Mocha", appearance: "dark" });
      expect(t.palette).toMatchObject({
        panel: "#1e1e2e",
        shell: "#181825",
        text: "#cdd6f4",
        dim: "#9399b2",
        accent: "#cba6f7",
        red: "#f38ba8",
        blue: "#89b4fa",
      });
      expect(t.palette.hover).toMatch(/^#[0-9a-f]{6}$/);
      expect(t.palette.green).toBe("#3fb950");
      expect(parseVsCodeTheme({ colors: { "editor.background": "#fdf6e3" } }).appearance).toBe(
        "light",
      );
      expect(() => parseVsCodeTheme({ hello: 1 })).toThrow(/Not a VS Code theme/);
    });

    it("pairs light and dark: one light with every dark, or by the name less its side", () => {
      const d = (name: string) => ({ ...parseVsCodeTheme(mocha), name });
      const l = (name: string) => ({
        ...parseVsCodeTheme({ colors: { "editor.background": "#eff1f5" } }),
        name,
      });
      const cat = pairThemes([d("Mocha"), d("Frappé"), l("Latte")], "cat");
      expect(cat.map((t) => [t.id, !!t.dark, !!t.light])).toEqual([
        ["custom:cat-mocha", true, true],
        ["custom:cat-frappe", true, true],
      ]);
      const gruv = pairThemes(
        [
          d("Gruvbox Dark Hard"),
          d("Gruvbox Dark Soft"),
          l("Gruvbox Light Soft"),
          l("Gruvbox Light Hard"),
        ],
        "gruvbox",
      );
      expect(gruv.map((t) => t.name)).toEqual(["Gruvbox Hard", "Gruvbox Soft"]);
      expect(gruv.every((t) => t.dark && t.light)).toBe(true);
      expect(pairThemes([d("A"), d("B"), l("C"), l("D")], "x")).toHaveLength(4);
      // Names that slug alike still get their own ids.
      expect(pairThemes([d("Theme"), d("Theme+")], "x").map((t) => t.id)).toEqual([
        "custom:x-theme",
        "custom:x-theme-2",
      ]);
    });
  });

  describe(".vsix", () => {
    it("reads every contributed theme, following includes, with ids the protocol accepts", async () => {
      const vsix = zip({
        "extension/package.json": JSON.stringify({
          contributes: {
            themes: [
              { label: "Night", uiTheme: "vs-dark", path: "./themes/night.json" },
              { label: "Day", uiTheme: "vs", path: "./themes/day.json" },
            ],
          },
        }),
        "extension/themes/base.json": JSON.stringify({
          colors: { "editor.foreground": "#cdd6f4", "terminal.ansiRed": "#f38ba8" },
        }),
        "extension/themes/night.json":
          '{ "include": "./base.json", // dark\n "colors": { "editor.background": "#1e1e2e", }, }',
        "extension/themes/day.json": JSON.stringify({
          colors: { "editor.background": "#eff1f5", "editor.foreground": "#4c4f69" },
        }),
      });
      expect([...readZip(vsix).keys()]).toContain("extension/themes/base.json");
      const [night, ...rest] = await themesFromVsix(vsix, "acme.night-owl");
      expect(rest).toHaveLength(0);
      expect(night).toMatchObject({
        id: "custom:acme-night-owl-night",
        name: "Night",
        source: "acme.night-owl",
      });
      expect(night!.dark).toMatchObject({ panel: "#1e1e2e", text: "#cdd6f4", red: "#f38ba8" });
      expect(night!.light).toMatchObject({ panel: "#eff1f5", text: "#4c4f69" });
      expect(night!.id).toMatch(/^custom:[a-z0-9][a-z0-9-]{0,63}$/);
    });

    it("skips a theme it can't read and keeps the rest", async () => {
      const vsix = zip({
        "extension/package.json": JSON.stringify({
          contributes: {
            themes: [
              { label: "Old", path: "./old.tmTheme" },
              { label: "Broken", path: "./broken.json" },
              { label: "Good", uiTheme: "vs-dark", path: "./good.json" },
            ],
          },
        }),
        "extension/broken.json": "{ not json",
        "extension/good.json": JSON.stringify({ colors: { "editor.background": "#101010" } }),
      });
      expect((await themesFromVsix(vsix, "x")).map((t) => t.name)).toEqual(["Good"]);
      const none = zip({
        "extension/package.json": JSON.stringify({
          contributes: { themes: [{ label: "Old", path: "./old.tmTheme" }] },
        }),
      });
      await expect(themesFromVsix(none, "x")).rejects.toThrow(/tmTheme/);
    });

    it("refuses an extension with no themes, or a file that isn't a zip", async () => {
      await expect(themesFromVsix(zip({ "extension/package.json": "{}" }), "x")).rejects.toThrow(
        /no colour themes/,
      );
      expect(() =>
        readZip(new TextEncoder().encode("not a zip at all, just text padding it out")),
      ).toThrow(/Not a .vsix/);
    });
  });
});

describe("state/theme-selection", () => {
  const base = { theme: "dark", color_theme: "caveman" } as Settings;

  beforeEach(() => {
    vi.stubGlobal("document", {
      documentElement: {
        classList: { toggle: vi.fn() },
        dataset: {},
        style: { setProperty: vi.fn(), removeProperty: vi.fn() },
      },
    });
    setWallpaper({ source: "mist", effect: "glass", blur: 8, dim: 15, matchTheme: true });
  });
  afterEach(() => vi.unstubAllGlobals());

  test("a command-palette theme pick selects its wallpaper and a failed save restores the earlier picture and dials", () => {
    const action = goToActions("Mint Drift", base, false, "").find(
      (candidate) => "settings" in candidate.act,
    );
    if (!action || !("settings" in action.act)) throw new Error("Missing theme action");
    const previous = getWallpaperPick();
    const { rollback } = previewThemeSelection(base, action.act.settings);
    expect(getWallpaperSnapshot().source).toBe("super-visuals-mint-drift");
    expect(getWallpaperPick()).toMatchObject({ source: "theme", effect: "none", blur: 0, dim: 0 });
    rollback(base);
    expect(getWallpaperPick()).toEqual(previous);
    expect(getWallpaperSnapshot().source).toBe("mist");
  });

  test("failure leaves a newer manual wallpaper or dial change alone", () => {
    const { rollback } = previewThemeSelection(base, { color_theme: "super-visuals-mint-drift" });
    setWallpaper({ source: "none", blur: 12 });
    rollback(base);
    expect(getWallpaperPick()).toMatchObject({ source: "none", blur: 12 });
  });

  test("an earlier failed pick cannot undo a later selection from another surface", () => {
    const earlier = previewThemeSelection(base, { color_theme: "super-visuals-mint-drift" });
    previewThemeSelection(base, { color_theme: "super-visuals-dune-above-blue-sea" });
    earlier.rollback(base);
    expect(getWallpaperSnapshot().source).toBe("super-visuals-dune-above-blue-sea");
  });

  test.each([false, true])(
    "failed rapid picks restore the original manual wallpaper (reverse answers: %s)",
    (reverse) => {
      const previous = getWallpaperPick();
      const first = previewThemeSelection(base, { color_theme: "super-visuals-mint-drift" });
      const second = previewThemeSelection(base, {
        color_theme: "super-visuals-dune-above-blue-sea",
      });
      const attempts = reverse ? [second, first] : [first, second];
      for (const attempt of attempts) attempt.rollback(base);
      expect(getWallpaperPick()).toEqual(previous);
    },
  );

  test("a failed later pick restores the last successful picture, even if its answer arrived later", () => {
    const first = previewThemeSelection(base, { color_theme: "super-visuals-mint-drift" });
    const second = previewThemeSelection(base, {
      color_theme: "super-visuals-dune-above-blue-sea",
    });
    second.rollback({ ...base, color_theme: "super-visuals-mint-drift" });
    first.commit();
    expect(getWallpaperSnapshot().source).toBe("super-visuals-mint-drift");
    expect(getWallpaperPick().source).toBe("theme");
  });

  test.each(["super-visuals-mint-drift", "mist", "none"])(
    "manual picture %s survives theme picks from either surface",
    (source) => {
      setWallpaper({ source, effect: "glass", blur: 8 });
      const before = getWallpaperPick();
      const selection = previewThemeSelection(base, {
        color_theme: "super-visuals-dune-above-blue-sea",
      });
      selection.commit();
      expect(getWallpaperPick()).toEqual(before);
      expect(getWallpaperSnapshot().source).toBe(source);
    },
  );

  test("unlinking freezes the image; reset and later theme picks cannot relink it", () => {
    previewThemeSelection(base, { color_theme: "super-visuals-mint-drift" }).commit();
    setWallpaper({ blur: 8 });
    setWallpaperMatchingTheme(false);
    expect(getWallpaperPick()).toMatchObject({
      source: "super-visuals-mint-drift",
      matchTheme: false,
      blur: 8,
    });
    resetWallpaper();
    previewThemeSelection(base, { color_theme: "super-visuals-dune-above-blue-sea" }).commit();
    expect(getWallpaperSnapshot().source).toBe("super-visuals-mint-drift");
    expect(getWallpaperPick().matchTheme).toBe(false);
    setWallpaper({ blur: 8 });
    setWallpaperMatchingTheme(true);
    expect(getWallpaperSnapshot()).toMatchObject({
      source: "super-visuals-dune-above-blue-sea",
      matchTheme: true,
      blur: 8,
    });
  });

  test("a color-only theme retains the previous matching image, and the next wallpaper theme follows again", () => {
    previewThemeSelection(base, { color_theme: "super-visuals-mint-drift" }).commit();
    previewThemeSelection(base, { color_theme: "github" }).commit();
    expect(getWallpaperSnapshot()).toMatchObject({
      source: "super-visuals-mint-drift",
      matchTheme: true,
    });
    previewThemeSelection(base, { color_theme: "super-visuals-dune-above-blue-sea" }).commit();
    expect(getWallpaperSnapshot().source).toBe("super-visuals-dune-above-blue-sea");
  });
});

describe("state/themes", () => {
  const HEX = /^#[0-9a-f]{6}$/;

  describe("built-in themes", () => {
    it("have unique ids, Caveman first, and every other theme at least one palette of #rrggbb colours", () => {
      expect(BUILT_IN_THEMES[0]!.id).toBe(CAVEMAN_THEME_ID);
      expect(new Set(BUILT_IN_THEMES.map((t) => t.id)).size).toBe(BUILT_IN_THEMES.length);
      for (const t of BUILT_IN_THEMES.slice(1)) {
        expect(t.dark ?? t.light, t.id).toBeDefined();
        for (const p of [t.dark, t.light])
          for (const [k, v] of Object.entries(p ?? {})) expect(v, `${t.id}.${k}`).toMatch(HEX);
      }
    });

    it("read: body text 7:1, secondary text 4.5:1 and state colours 3:1 on the panel", () => {
      for (const t of BUILT_IN_THEMES) {
        for (const side of ["dark", "light"] as const) {
          const p = t[side];
          if (!p) continue;
          const tokens = themeTokens(p, side);
          const hex = (name: string) => hslToHex(tokens[`--${name}`]!);
          const at = `${t.id} ${side}`;
          expect(Object.keys(tokens).sort(), at).toEqual([...THEME_TOKEN_NAMES].sort());
          // hsl triples round to 0.1, so allow a hair under each bar.
          expect(contrast(hex("foreground"), hex("background")), at).toBeGreaterThan(6.9);
          expect(contrast(hex("muted-foreground"), hex("background")), at).toBeGreaterThan(4.4);
          for (const s of ["destructive", "success", "warning", "info", "primary"])
            expect(contrast(hex(s), hex("background")), `${at} ${s}`).toBeGreaterThan(2.9);
          expect(
            contrast(hex("primary-foreground"), hex("primary")),
            `${at} on primary`,
          ).toBeGreaterThan(3);
          // The effort chip's red and purple text, on the composer card, the popover and its hover fill.
          for (const tier of ["effort-max", "effort-ultra", "speed"])
            for (const on of ["card", "popover", "accent"])
              expect(contrast(hex(tier), hex(on)), `${at} ${tier} on ${on}`).toBeGreaterThan(4.4);
        }
      }
    });
  });

  describe("theme helpers", () => {
    it("round-trips hex through the deck's H S% L% triples", () => {
      for (const hex of ["#1e1e2e", "#eff1f5", "#ff79c6", "#000000", "#ffffff"])
        expect(hslToHex(hexToHslTriple(hex))).toBe(hex);
    });

    it("lifts a faint colour to the contrast asked for, and leaves a readable one alone", () => {
      expect(ensureContrast("#ffffff", "#000000", 7)).toBe("#ffffff");
      const lifted = ensureContrast("#6272a4", "#282a36", 4.5);
      expect(contrast(lifted, "#282a36")).toBeGreaterThanOrEqual(4.5);
    });

    it("falls back to Caveman for unknown ids, and a one-sided theme wears its side", () => {
      expect(findTheme("nope").id).toBe(CAVEMAN_THEME_ID);
      expect(findTheme(undefined).id).toBe(CAVEMAN_THEME_ID);
      expect(themeHalf(findTheme("monokai"), "light").appearance).toBe("dark");
      expect(themeHalf(findTheme("catppuccin-mocha"), "light").palette?.panel).toBe("#eff1f5");
      expect(themeHalf(findTheme(CAVEMAN_THEME_ID), "light")).toEqual({
        appearance: "light",
        palette: null,
      });
      const custom = { id: "custom:x", name: "X", light: findTheme("github").light! };
      expect(findTheme("custom:x", [custom]).name).toBe("X");
    });
  });
});

describe("state/tool-actions", () => {
  const read = (command: string) => readCommand(command).map((p) => [p.action, p.subject]);
  const said = (command: string) => {
    const line = lineOf(readCommand(command), true);
    return [line.verb, line.subject].filter(Boolean).join(" ");
  };

  test("a command says what it did, past the cd an agent opens with and the shell Codex wraps it in", () => {
    expect(read(`cd "/Users/me/repo" && sed -n 1,80p src/retry.go`)).toEqual([
      ["read", "src/retry.go"],
    ]);
    expect(read(`/bin/zsh -lc "rg -n 'retryPolicy' src --glob '*.go'"`)).toEqual([
      ["search", "retryPolicy in src"],
    ]);
    expect(
      read(`cd ~/repo && grep -rn "a\\|b" packages/runtime/src | grep -v test | head -20 || true`),
    ).toEqual([["search", "a|b in packages/runtime/src"]]);
    expect(read("ls -la apps/web/src")).toEqual([["list", "apps/web/src"]]);
    expect(said("ls")).toBe("Listed files");
    expect(said("ls apps/web/src/state; ls /repo/apps/web/src/components; cat package.json")).toBe(
      "Listed 2 folders, read package.json",
    );
    expect(read(`find . -name "*.test.ts" -not -path "*/node_modules/*"`)).toEqual([
      ["search", "*.test.ts"],
    ]);
    expect(read("cat package.json tsconfig.json")).toEqual([
      ["read", "package.json, tsconfig.json"],
    ]);
  });

  test("a command that did several things says each, in order, done and while it runs", () => {
    const command = `cd /repo && sed -n 1,40p src/a.ts; grep -n "retry" src/b.ts; sed -n 1,9p src/c.ts`;
    expect(said(command)).toBe("Read 2 files, searched for retry in src/b.ts");
    expect(lineOf(readCommand(command), false)).toEqual({
      verb: "Reading",
      subject: "src/a.ts",
      then: "searching for retry in src/b.ts",
    });
    expect(said("git status --short && git log --oneline -3 && git diff --stat")).toBe(
      "Checked git status, read git history, viewed changes",
    );
    // A step it cannot read is still counted, never dropped.
    expect(
      said(`cat > /tmp/probe.mjs <<'EOF'\nconsole.log(1)\nEOF\nnode /tmp/probe.mjs --flag`),
    ).toBe("Wrote probe.mjs, ran a command");
    // Separators and pauses say nothing.
    expect(said(`echo "== a"; sleep 2; curl -s http://localhost:5173/health`)).toBe(
      "Fetched http://localhost:5173/health",
    );
    expect(said("sleep 20 && echo finished")).toBe("Waited 20s");
  });

  test("tests, checks, builds and installs by what they do, naming the package or file", () => {
    expect(
      read(
        "pnpm --filter @caveman-app/web exec vitest run --config ../../vitest.config.ts src/state/transcript.test.ts",
      ),
    ).toEqual([["test", "src/state/transcript.test.ts"]]);
    expect(read("pnpm -C apps/web test")).toEqual([["test", "apps/web"]]);
    expect(said("timeout 300 go test -count=1 ./cloud/...")).toBe("Tested ./cloud/...");
    expect(said("npm test")).toBe("Ran tests");
    expect(said("make test-postgres-integration")).toBe("Ran tests");
    expect(said("pnpm typecheck 2>&1 | tail -20")).toBe("Type-checked");
    expect(said("npx tsc --noEmit -p tsconfig.json")).toBe("Type-checked");
    expect(said("cargo clippy")).toBe("Linted");
    expect(said("pnpm install --frozen-lockfile")).toBe("Installed dependencies");
    expect(said("pnpm add -D vitest")).toBe("Installed vitest");
    expect(said("python3 -m pytest tests/test_retry.py")).toBe("Tested tests/test_retry.py");
  });

  test("git and GitHub by what they did", () => {
    expect(
      said(
        `git commit --only -m "$(cat <<'EOF'\nfix(web): commands say what they did\n\nBody.\nEOF\n)" -- apps/web`,
      ),
    ).toBe("Committed fix(web): commands say what they did");
    expect(said("git add apps/web/src/a.ts && git commit -am wip")).toBe(
      "Staged apps/web/src/a.ts, committed wip",
    );
    expect(said("git push -u origin caveman/fix")).toBe("Pushed caveman/fix");
    expect(said("git fetch -q origin && git merge --ff-only origin/main")).toBe(
      "Fetched origin, merged origin/main",
    );
    expect(said("git show 9773f66 --stat")).toBe("Viewed 9773f66");
    expect(said("git -C ../app log --oneline -5")).toBe("Read git history");
    expect(said("gh pr view 123 --json title,body -q .title")).toBe("Checked pull request #123");
    expect(said(`gh pr create --title "Commands say what they did" --body x`)).toBe(
      "Opened pull request Commands say what they did",
    );
    expect(said("gh run view 991 --log-failed")).toBe("Checked CI run 991");
    expect(said(`gh api repos/acme/app/pulls/7/comments --jq '.[].body'`)).toBe(
      "Called GitHub repos/acme/app/pulls/7/comments",
    );
  });

  test("files changed by hand, scripts and databases", () => {
    expect(said("mkdir -p /tmp/probe && rm -rf /tmp/old")).toBe("Created probe, deleted old");
    expect(said(`sed -i '' 's/a/b/' src/a.ts`)).toBe("Edited src/a.ts");
    expect(said("mv src/a.ts src/b.ts")).toBe("Moved src/a.ts → src/b.ts");
    expect(said(`python3 -I - <<'EOF'\nprint(1)\nEOF`)).toBe("Ran a Python script");
    expect(said(`node -e "console.log(1)"`)).toBe("Ran a Node script");
    expect(said(`sqlite3 -readonly "file:/data/state.sqlite?mode=ro" "select 1;"`)).toBe(
      "Queried state.sqlite",
    );
  });

  test("what it cannot read says Ran and the command, without the cd", () => {
    expect(read(`cd "/Users/me/repo" && ./scripts/g.sh https://x.dev 6`)).toEqual([
      ["command", "./scripts/g.sh https://x.dev 6"],
    ]);
    expect(read("command -v node")).toEqual([["command", "command -v node"]]);
    expect(read("for f in a b; do wc -l $f; done")).toEqual([
      ["command", "for f in a b; do wc -l $f; done"],
    ]);
    expect(plainCommand(`/bin/bash -lc "cd /repo && node -e \\"x\\""`)).toBe(`node -e "x"`);
  });

  test("a part with no subject takes its bare verbs", () => {
    const parts: ToolPart[] = [{ action: "test", subject: "" }];
    expect([actionVerb("test", "", false), lineOf(parts, true).verb]).toEqual([
      "Running tests",
      "Ran tests",
    ]);
    expect(actionVerb("test", "apps/web", true)).toBe("Tested");
  });

  test("a call held for approval says all it would do, and wears the run mark when it runs anything", () => {
    const parts = readCommand(
      `cat >> tasks.test.js <<'EOF'\ntest('x', () => {});\nEOF\nnode --test`,
    );
    expect(lineOf(parts, false)).toEqual({
      verb: "Writing",
      subject: "tasks.test.js",
      then: "running tests",
    });
    // A first step that names nothing carries the rest in its verb.
    expect(
      lineOf(
        [
          { action: "test", subject: "" },
          { action: "write", subject: "a.js" },
        ],
        false,
      ),
    ).toEqual({ verb: "Running tests, writing a.js", subject: "" });
    expect(iconOf(parts)).toBe("run");
    expect(iconOf(readCommand("cat > a.txt <<'EOF'\nhi\nEOF"))).toBe("edit");
  });

  test("a run that wrote and edited files says it once, by file", () => {
    const parts: ToolPart[] = [
      { action: "write", subject: "tasks.js" },
      { action: "write", subject: "tasks.test.js" },
      { action: "edit", subject: "tasks.test.js" },
      { action: "test", subject: "" },
    ];
    expect(summarizeParts(parts)).toBe("Changed 2 files, ran tests");
    expect(summarizeParts([{ action: "edit", subject: "tasks.js" }])).toBe("Edited tasks.js");
  });

  test("the desktop tool is known in every engine's spelling, and nothing else is", () => {
    expect(
      ["mcp__caveman-code__desktop", "caveman-code.desktop", "mcp__caveman_code__desktop"].every(
        isDesktopTool,
      ),
    ).toBe(true);
    expect(
      [
        "desktop",
        "mcp__caveman-code__browser",
        "mcp__other__desktop",
        "caveman-code.desktop_x",
      ].some(isDesktopTool),
    ).toBe(false);
  });

  test("a desktop call says what it did in which app, like Codex says computer use", () => {
    const line = (input: unknown, done: boolean) => {
      const l = lineOf([readDesktop(input)], done);
      return [l.verb, l.subject].filter(Boolean).join(" ");
    };
    expect(line({ app: "Safari", command: "snapshot" }, false)).toBe("Looking at Safari");
    expect(line({ app: "Safari", command: "snapshot" }, true)).toBe("Looked at Safari");
    expect(line({ app: "Safari", command: "click", args: { ref_id: "@a:e5" } }, true)).toBe(
      "Clicked in Safari",
    );
    expect(line({ app: "Notes", command: "type", args: { text: "hi" } }, false)).toBe(
      "Typing in Notes",
    );
    expect(line({ app: "Notes", command: "set-value" }, true)).toBe("Typed in Notes");
    expect(line({ app: "Finder", command: "press", args: { combo: "cmd+n" } }, true)).toBe(
      "Pressed keys in Finder",
    );
    expect(line({ app: "Safari", command: "scroll" }, true)).toBe("Scrolled Safari");
    expect(line({ app: "Calendar", command: "launch" }, true)).toBe("Opened Calendar");
    expect(line({ app: "Calendar", command: "close-app" }, false)).toBe("Quitting Calendar");
    expect(line({ app: "Calendar", command: "move-window" }, true)).toBe("Arranged Calendar");
    // The clipboard and Notification Center by name; a call on a ref alone by its bare verb.
    expect(line({ command: "clipboard-get" }, true)).toBe("Looked at Clipboard");
    expect(line({ command: "list-notifications" }, true)).toBe("Looked at Notification Center");
    expect(line({ command: "click", args: { ref_id: "@a:e5" } }, true)).toBe("Clicked");
    expect(line({ app: "Safari" }, true)).toBe("Used Safari");
    expect(line(null, true)).toBe("Used an app");
  });

  test("a desktop call of several steps says its most significant one: any act beats a look", () => {
    const steps = (...commands: string[]) =>
      readDesktop({ app: "Safari", steps: commands.map((command) => ({ command })) });
    expect(steps("snapshot", "click", "snapshot")).toEqual({
      action: "desktop_click",
      subject: "Safari",
    });
    expect(steps("click", "type", "press")).toEqual({ action: "desktop_type", subject: "Safari" });
    expect(steps("snapshot", "find")).toEqual({ action: "desktop_look", subject: "Safari" });
    expect(steps("launch", "snapshot", "click")).toEqual({
      action: "desktop_open",
      subject: "Safari",
    });
    expect(iconOf([steps("click")])).toBe("other");
  });

  test("a run of desktop calls sums up as the apps it used", () => {
    const part = (app: string, command: string) => readDesktop({ app, command });
    expect(
      summarizeParts([part("Safari", "snapshot"), part("Safari", "click"), part("Safari", "type")]),
    ).toBe("Used Safari");
    expect(summarizeParts([part("Safari", "click"), part("Notes", "type")])).toBe("Used 2 apps");
    expect(summarizeParts([...readCommand("cat a.ts"), part("Safari", "click")])).toBe(
      "Read a.ts, used Safari",
    );
  });
});

describe("state/transcript-artifacts", () => {
  let cursor = 0;
  const at = "2026-10-15T08:00:00.000Z";
  const ev = (
    type: SessionEvent["type"],
    payload: unknown,
    extra: Partial<SessionEvent> = {},
  ): SessionEvent =>
    ({ session_id: "s1", cursor: ++cursor, at, type, payload, ...extra }) as SessionEvent;

  const md = [
    "Here is the fix:", // 1
    "", // 2
    '```go title="retry.go"', // 3
    "func Next() {}", // 4
    "```", // 5
    "", // 6
    "| Attempt | Wait |", // 7
    "|---|---:|", // 8
    "| 1 | 30s |", // 9
    "| 2 | 1m |", // 10
    "", // 11
    "![load test](https://example.com/load.png) and https://github.com/acme/api/pull/12 (again: https://github.com/acme/api/pull/12)", // 12
    "  ~~~", // 13: an indented, unclosed fence runs to the end
    "  | not | a table |",
    "  |---|---|",
  ].join("\n");

  test("markdown: fenced code (by line), GFM tables, images, PR links once; nothing inside a fence", () => {
    const found = fromMarkdown("a1", md);
    expect(found.map((a) => [a.kind, a.id, a.title, a.meta])).toEqual([
      ["code", "a1:code:3", "retry.go", "1 line"],
      ["table", "a1:table:7", "Table: Attempt, Wait", "2 columns, 2 rows"],
      ["image", "a1:image:12:0", "load test", "Image"],
      ["pr", "a1:pr:acme/api#12", "Pull request #12", "acme/api"],
      ["code", "a1:code:13", "Code", "2 lines"],
    ]);
    const table = found[1]!;
    expect(table.kind === "table" && table.rows).toEqual([
      ["1", "30s"],
      ["2", "1m"],
    ]);
    const last = found[4]!;
    expect(last.kind === "code" && last.code).toBe("| not | a table |\n|---|---|");
  });

  test("tools: edits carry a mini diff, writes are creates, commands keep output, screenshots are images", () => {
    cursor = 0;
    const m = new SessionModel();
    for (const e of [
      ev(
        "tool.started",
        {
          name: "Edit",
          title: "webhook/retry.go",
          kind: "edit",
          input: { file_path: "/w/webhook/retry.go", old_string: "a\nb", new_string: "c" },
        },
        { item_id: "t1" },
      ),
      ev(
        "tool.done",
        { status: "completed", result: { additions: 1, deletions: 2 } },
        { item_id: "t1" },
      ),
      ev(
        "tool.started",
        {
          name: "Write",
          title: "docs/notes.md",
          kind: "edit",
          input: { file_path: "docs/notes.md", content: "# Notes\nhi\n" },
        },
        { item_id: "t2" },
      ),
      ev("tool.done", { status: "completed" }, { item_id: "t2" }),
      ev(
        "tool.started",
        { name: "bash", title: "go test ./...", kind: "command", input: {} },
        { item_id: "t3" },
      ),
      ev("tool.output", { text: "ok\n41 passed\n" }, { item_id: "t3" }),
      ev("tool.done", { status: "completed" }, { item_id: "t3" }),
      ev(
        "tool.started",
        { name: "screenshot", title: "localhost:4101", kind: "browser", input: {} },
        { item_id: "t4" },
      ),
      ev(
        "tool.done",
        { status: "completed", result: { image: { mime_type: "image/png", data: "AAAA" } } },
        { item_id: "t4" },
      ),
      ev(
        "plan.updated",
        { kind: "todos", steps: [{ text: "Jitter", status: "pending" }] },
        { item_id: "p1" },
      ),
      ev("context.updated", { used_tokens: 26_000, window_tokens: 200_000 }),
    ])
      m.apply(e);
    const v = m.snapshot();
    expect(v.context).toEqual({ used: 26_000, window: 200_000 });
    expect(v.items.map((i) => i.kind)).toEqual(["tool", "tool", "tool", "tool", "plan"]);
    const write = v.items[1]!;
    expect(write.kind === "tool" && [write.verb, write.icon]).toEqual(["Created", "create"]);
    expect(v.artifacts.map((a) => [a.kind, a.title, a.meta])).toEqual([
      ["file", "retry.go", "+1 −2"],
      ["file", "notes.md", "Created, 2 lines"],
      ["terminal", "go test ./...", "Output, 2 lines"],
      ["browser", "localhost:4101", "Screenshot"],
    ]);
    const edit = v.artifacts[0]!;
    expect(edit.kind === "file" && edit.diff).toBe("-a\n-b\n+c");
    expect(diffPreview("@@\n x\n-a\n+b\n+c\n-d\n+e", 4)).toEqual(["-a", "+b", "+c", "-d"]);
    const shot = v.artifacts[3]!;
    expect(shot.kind === "browser" && shot.src).toBe("data:image/png;base64,AAAA");
    // Unchanged snapshot -> the same artifact array (the side panel doesn't re-render).
    m.apply(
      ev("usage", {
        model: "m",
        input_tokens: 1,
        output_tokens: 1,
        cache_read_tokens: 0,
        cache_write_tokens: 0,
        cost: null,
      }),
    );
    expect(m.snapshot().artifacts).toBe(v.artifacts);
  });

  test("html_render: a finished page is a page artifact; a running, failed or imitated one is not", () => {
    cursor = 0;
    const m = new SessionModel();
    // As a real Claude Agent turn journals it (the tool's MCP name, its result the runtime's page reference).
    const page = {
      attachmentId:
        "caveman-d4f4d5c1-91ed-4b56-9ac5-af0363294e52-3220b046-bb3d-4d78-ba76-430474aba72a-html",
      title: "Model picker foot",
      height: 750,
      heights: [
        [320, 797],
        [728, 745],
        [1144, 710],
      ],
    };
    for (const e of [
      ev(
        "tool.started",
        {
          name: "mcp__t3-code__html_render",
          title: "mcp__t3-code__html_render",
          kind: "mcp",
          input: { title: "Model picker foot", height: 750, html: "<!doctype html><p>x</p>" },
        },
        { item_id: "h1" },
      ),
      ev("tool.done", { status: "completed", result: { htmlRender: page } }, { item_id: "h1" }),
      ev(
        "tool.started",
        {
          name: "mcp__t3-code__html_render",
          title: "mcp__t3-code__html_render",
          kind: "mcp",
          input: {},
        },
        { item_id: "h2" },
      ),
      ev("tool.done", { status: "failed", result: { htmlRender: page } }, { item_id: "h2" }),
      ev(
        "tool.started",
        { name: "mcp__other__lookalike", title: "lookalike", kind: "mcp", input: {} },
        { item_id: "h3" },
      ),
      ev("tool.done", { status: "completed", result: { htmlRender: page } }, { item_id: "h3" }),
      ev(
        "tool.started",
        {
          name: "mcp__t3-code__html_render",
          title: "mcp__t3-code__html_render",
          kind: "mcp",
          input: {},
        },
        { item_id: "h4" },
      ),
    ])
      m.apply(e);
    const pages = m.snapshot().artifacts.filter((a) => a.kind === "page");
    expect(pages.map((a) => [a.id, a.title, a.meta])).toEqual([
      ["h1:page", "Model picker foot", "Page"],
    ]);
    expect(pages[0]!.kind === "page" && pages[0]!.page).toEqual({
      ...page,
      heights: [
        [320, 797],
        [728, 745],
        [1144, 710],
      ],
    });
  });

  test("mergeFiles: one entry per path (counts summed, at the last place) and per PR URL", () => {
    const file = (
      id: string,
      path: string,
      change: "edited" | "created",
      added: number,
      removed: number,
    ) =>
      ({
        kind: "file",
        id,
        itemId: id,
        title: path,
        meta: "",
        path,
        change,
        added,
        removed,
        diff: `+${id}`,
        status: "done",
      }) as const;
    const pr = (id: string) =>
      ({
        kind: "pr",
        id,
        itemId: id,
        title: "PR",
        meta: "",
        url: "https://github.com/a/b/pull/1",
        repo: "a/b",
        number: 1,
      }) as const;
    const merged = mergeFiles([
      file("t1", "b.go", "created", 30, 0),
      pr("p1"),
      file("t2", "a.go", "edited", 2, 1),
      file("t3", "b.go", "edited", 3, 1),
      pr("p2"),
    ]);
    expect(merged.map((a) => [a.id, a.meta])).toEqual([
      ["t2", ""],
      ["t3", "Created, +33 −1"],
      ["p2", ""],
    ]);
    const b = merged[1]!;
    expect(b.kind === "file" && [b.change, b.diff]).toEqual(["created", "+t1\n@@\n+t3"]);
  });

  test("mergeFiles: edits no call counted stay Edited, never +0 −0", () => {
    const file = (
      id: string,
      change: "edited" | "created",
      added: number | null,
      removed: number | null,
    ) =>
      ({
        kind: "file",
        id,
        itemId: id,
        title: "a.ts",
        meta: "",
        path: "a.ts",
        change,
        added,
        removed,
        diff: null,
        status: "done",
      }) as const;
    expect(
      mergeFiles([file("t1", "edited", null, null), file("t2", "edited", null, null)]).map(
        (a) => a.meta,
      ),
    ).toEqual(["Edited"]);
    expect(
      mergeFiles([file("t1", "created", null, null), file("t2", "edited", null, null)]).map(
        (a) => a.meta,
      ),
    ).toEqual(["Created"]);
    // One counted call is enough to count: the others add nothing they didn't report.
    expect(
      mergeFiles([file("t1", "edited", null, null), file("t2", "edited", 4, 1)]).map((a) => a.meta),
    ).toEqual(["+4 −1"]);
  });

  test("turnEdits: each turn's own edits, its subagents' included, merged per file and ending at its turn_end", () => {
    const file = (itemId: string, path: string, added: number | null) =>
      ({
        kind: "file",
        id: `${itemId}:file`,
        itemId,
        title: path,
        meta: "",
        path,
        change: "edited",
        added,
        removed: added === null ? null : 0,
        diff: null,
        status: "done",
      }) as const;
    const items = [
      { kind: "user", id: "u1" },
      { kind: "tool", id: "t1" },
      { kind: "subagent", id: "s1", items: [{ kind: "tool", id: "t2" }] },
      { kind: "tool", id: "t3" },
      { kind: "turn_end", id: "e1" },
      { kind: "user", id: "u2" },
      { kind: "turn_end", id: "e2" },
      { kind: "tool", id: "t4" },
      { kind: "turn_end", id: "e3" },
    ] as never;
    const artifacts = [
      file("t1", "/elsewhere/a.ts", 2),
      file("t2", "b.ts", null),
      file("t3", "/elsewhere/a.ts", 3),
      file("t4", "c.ts", 1),
    ];
    const turns = turnEdits(items, artifacts);
    expect([...turns.keys()]).toEqual(["e1", "e3"]);
    expect(turns.get("e1")!.map((a) => [a.path, a.added])).toEqual([
      ["b.ts", null],
      ["/elsewhere/a.ts", 5],
    ]);
    expect(turns.get("e3")!.map((a) => a.path)).toEqual(["c.ts"]);
    // A later turn streaming (new item lists, the same finished turns): each finished turn keeps its very list, so its
    // row's `edited` prop is the same and the row skips its render (upstream #27420).
    const streaming = [
      ...(items as unknown as Array<{ kind: string; id: string }>),
      { kind: "assistant", id: "a4", text: "wor" },
    ] as never;
    const again = turnEdits(streaming, [...artifacts]);
    expect(again.get("e1")).toBe(turns.get("e1"));
    expect(again.get("e3")).toBe(turns.get("e3"));
    // A turn's own files changing makes a new list.
    expect(
      turnEdits(items, [...artifacts.slice(0, 3), file("t4", "d.ts", 1)])
        .get("e3")!
        .map((a) => a.path),
    ).toEqual(["d.ts"]);
  });

  test("a patch over several files: one file artifact per file it left, in its order, each with its own id; a turn's card lists them all", () => {
    cursor = 0;
    const m = new SessionModel();
    m.apply(ev("turn.started", { engine: "codex" }, { turn_id: "t1" }));
    const files = [
      { path: "/w/d.ts", old_path: "/w/c.ts", status: "renamed" },
      { path: "/w/e.ts", status: "deleted" },
      { path: "/w/a.ts", status: "added" },
      { path: "/w/b.ts", status: "modified" },
    ];
    m.apply(
      ev(
        "tool.started",
        { name: "edit", title: "/w/c.ts", kind: "edit", input: { path: "/w/c.ts" }, files },
        { item_id: "patch", turn_id: "t1" },
      ),
    );
    m.apply(ev("tool.done", { status: "completed" }, { item_id: "patch", turn_id: "t1" }));
    m.apply(ev("turn.done", { status: "completed" }, { item_id: "end", turn_id: "t1" }));
    const view = m.snapshot();
    const found = view.artifacts.filter((a) => a.kind === "file");
    // The deleted file (index 1) has nothing to open; the others keep their place in the patch, the first the one-file id.
    expect(found.map((a) => [a.id, a.title, a.kind === "file" && a.change, a.meta])).toEqual([
      ["patch:file", "d.ts", "edited", "Moved from c.ts"],
      ["patch:file:2", "a.ts", "created", "Created"],
      ["patch:file:3", "b.ts", "edited", "Edited"],
    ]);
    expect(
      found.every(
        (a) => a.kind === "file" && a.added === null && a.removed === null && a.diff === null,
      ),
    ).toBe(true);
    const end = view.items.find((i) => i.kind === "turn_end")!;
    expect(
      turnEdits(view.items, view.artifacts)
        .get(end.id)!
        .map((a) => a.path),
    ).toEqual(["/w/d.ts", "/w/a.ts", "/w/b.ts"]);
  });

  test("an attached image draws from its bytes, a large one from its store id; one that came with neither (an older journal) draws no card", () => {
    const m = new SessionModel();
    m.apply(ev("turn.started", { engine: "claude-agent" }, { turn_id: "t9" }));
    m.apply(
      ev(
        "message.done",
        {
          role: "user",
          text: "look",
          attachments: [
            { type: "image", name: "dot.png", mime_type: "image/png", data: "iVBORw0KGgo=" },
            {
              type: "image",
              name: "huge.png",
              mime_type: "image/png",
              data: "",
              id: "caveman-t-1-png",
            },
            { type: "image", name: "old.png", mime_type: "image/png", data: "" },
            { type: "file", name: "notes.md", mime_type: "text/markdown", data: "" },
          ],
        },
        { turn_id: "t9", item_id: "u9" },
      ),
    );
    expect(
      m.snapshot().artifacts.map((a) => [a.kind, a.title, a.kind === "image" ? a.src : ""]),
    ).toEqual([
      ["image", "dot.png", "data:image/png;base64,iVBORw0KGgo="],
      ["image", "huge.png", "caveman-attachment:caveman-t-1-png"],
    ]);
  });

  test("proof: a path with spaces is an image; tools' image blocks and a builder's result are screenshots too", () => {
    cursor = 0;
    const m = new SessionModel();
    const shot = "/Users/me/Library/Application Support/Caveman Code (Dev)/after.png";
    for (const e of [
      ev(
        "tool.started",
        { name: "browser_take_screenshot", title: "playwright", kind: "mcp", input: {} },
        { item_id: "t1" },
      ),
      ev(
        "tool.done",
        {
          status: "completed",
          result: {
            content: [
              { type: "text", text: "saved" },
              { type: "image", data: "BBBB", mimeType: "image/png" },
              { type: "image", data: "<svg/>", mimeType: "image/svg+xml" },
            ],
          },
        },
        { item_id: "t1" },
      ),
      ev(
        "tool.started",
        { name: "Read", title: "shot.png", kind: "read", input: {} },
        { item_id: "t2" },
      ),
      ev(
        "tool.done",
        {
          status: "completed",
          result: [
            { type: "image", source: { type: "base64", media_type: "image/JPEG", data: "CCCC" } },
          ],
        },
        { item_id: "t2" },
      ),
      ev(
        "subagent.started",
        { title: "Settings page", workspace_id: "w2", agent: "codex" },
        { item_id: "b1" },
      ),
      ev(
        "subagent.done",
        { status: "completed", summary: "Done.\n\n![Settings, dark](/tmp/settings-dark.png)" },
        { item_id: "b1" },
      ),
      ev(
        "message.done",
        {
          role: "assistant",
          text: `Fixed it.\n\n![After the fix](${shot})\n\n\`![not](/a b.png)\``,
        },
        { item_id: "a1" },
      ),
    ])
      m.apply(e);
    const v = m.snapshot();
    expect(
      v.artifacts.map((a) => [
        a.kind,
        a.id,
        a.kind === "image" || a.kind === "browser" ? a.src : null,
      ]),
    ).toEqual([
      ["image", "t1:image:0", "data:image/png;base64,BBBB"],
      ["image", "t2:image:0", "data:image/jpeg;base64,CCCC"],
      ["image", "b1:image:3:0", "/tmp/settings-dark.png"],
      ["image", "a1:image:3:0", shot],
    ]);
    // A builder's item is a new object every snapshot; its images are not.
    m.apply(
      ev("usage", {
        model: "m",
        input_tokens: 1,
        output_tokens: 1,
        cache_read_tokens: 0,
        cache_write_tokens: 0,
        cost: null,
      }),
    );
    expect(m.snapshot().artifacts).toBe(v.artifacts);
  });

  test("docSummary: the title and opening words of a spec", () => {
    const spec = [
      "---",
      "status: draft",
      "---",
      "# One session, any computer: local, Cloud and device handoff",
      "",
      "Status: **research** and design draft, 2026-10-17. See [WHY](README.md) and `README.md`.",
      "Not authority.",
      "",
      "## The answer",
      "More.",
    ].join("\n");
    expect(docSummary(spec)).toEqual({
      title: "One session, any computer: local, Cloud and device handoff",
      excerpt:
        "Status: research and design draft, 2026-10-17. See WHY and README.md. Not authority.",
    });
    expect(
      docSummary(
        "---\ntitle: 'Grill decisions'\n---\n\n| a | b |\n|---|---|\n\n- item\n\nBody text here.",
      ),
    ).toEqual({ title: "Grill decisions", excerpt: "Body text here." });
    expect(docSummary("```md\n# not a heading\n```\n\nPlain intro.")).toEqual({
      title: null,
      excerpt: "Plain intro.",
    });
    expect(docSummary("Setext title\n===\n\nIntro.")).toEqual({
      title: "Setext title",
      excerpt: "Intro.",
    });
    expect(docSummary("")).toEqual({ title: null, excerpt: null });
  });

  test("docSummary: a doc's fenced example holding another fence never lends its code to the card", () => {
    const example = [
      "````md",
      "```bash",
      "# install deps",
      "npm i",
      "```",
      "````",
      "",
      "# Setup guide",
      "",
      "How to set up.",
    ].join("\n");
    expect(docSummary(`---\nstatus: draft\n---\n${example}`)).toEqual({
      title: "Setup guide",
      excerpt: "How to set up.",
    });
    // An opener with an info string never closes a fence; a bare closer at least as long does.
    expect(
      docSummary(["```md", "```bash", "# install deps", "```", "", "Plain intro."].join("\n")),
    ).toEqual({ title: null, excerpt: "Plain intro." });
    expect(
      docSummary(
        ["````", "# in the example", "```", "still code", "````", "", "Plain intro."].join("\n"),
      ),
    ).toEqual({ title: null, excerpt: "Plain intro." });
  });
});

describe("state/transcript-export", () => {
  const tool = (
    verb: string,
    subject: string,
    extra: Partial<Record<"added" | "removed", number>> & { status?: string } = {},
  ) => ({
    kind: "tool",
    id: subject,
    verb,
    subject,
    parts: [],
    command: null,
    status: extra.status ?? "done",
    added: extra.added ?? null,
    removed: extra.removed ?? null,
  });

  test("a chat as Markdown: messages in full, tools one line each, plans as checklists, reasoning left out", () => {
    const items = [
      {
        kind: "user",
        id: "u1",
        text: "Fix it like [Auth flow](t3-context://v1/thread/w_1) did",
        at: "",
        delivery: "message",
      },
      { kind: "reasoning", id: "r1", text: "secret thoughts", streaming: false },
      tool("Read", "src/auth.ts"),
      tool("Edited", "src/auth.ts", { added: 3, removed: 1 }),
      tool("Ran", "pnpm `test`", { status: "failed" }),
      {
        kind: "plan",
        id: "p1",
        steps: [
          { text: "Patch", status: "completed" },
          { text: "Ship", status: "pending" },
        ],
      },
      { kind: "assistant", id: "a1", text: "Done.", streaming: false, at: "" },
      { kind: "turn_end", id: "e1", outcome: "completed", at: "", cursor: 9 },
      { kind: "user", id: "u2", text: "Thanks", at: "", delivery: "message" },
    ] as unknown as TranscriptItem[];
    expect(
      transcriptMarkdown("Fix auth", "Claude Agent", items, new Date("2026-10-17T12:00:00Z")),
    ).toBe(
      [
        "# Fix auth",
        "_Exported from Caveman Code on 2026-10-17. Engine: Claude Agent._",
        "## You",
        "Fix it like @Auth flow did",
        "## Claude Agent",
        "- Read `src/auth.ts`\n- Edited `src/auth.ts` (+3 −1)\n- Ran `pnpm 'test'` (failed)",
        "- [x] Patch\n- [ ] Ship",
        "Done.",
        "## You",
        "Thanks",
      ].join("\n\n") + "\n",
    );
  });

  test("the file is named after the chat", () => {
    expect(exportName("Fix webhook retry storm!")).toBe("fix-webhook-retry-storm.md");
    expect(exportName("???")).toBe("chat.md");
  });
});

describe("state/transcript-queued", () => {
  // A send queued in Caveman Cloud shows in the transcript as the person's message, dimmed, with its status; the
  // runtime's own message for that request id takes its place, so it never shows twice.

  const userDone = (cursor: number, id: string, text: string): SessionEvent =>
    ({
      session_id: "s1",
      cursor,
      at: "2026-10-21T12:00:00.000Z",
      type: "message.done",
      item_id: id,
      payload: { role: "user", text },
    }) as SessionEvent;
  const users = (m: SessionModel) => m.snapshot().items.filter((i) => i.kind === "user");

  test("a queued send shows dimmed with its line, updates in place, and the runtime's message replaces it", () => {
    const m = new SessionModel();
    expect(m.queued("sp-msg:1", "Also run it on Safari", "Queued · waking api-box")).toBe(true);
    expect(users(m)).toMatchObject([
      {
        id: "sp-msg:1",
        text: "Also run it on Safari",
        pending: true,
        queued: "Queued · waking api-box",
      },
    ]);
    expect(m.queued("sp-msg:1", "Also run it on Safari", "Queued · waking api-box")).toBe(false); // nothing changed
    expect(m.queued("sp-msg:1", "Also run it on Safari", "Delivered · api-box")).toBe(true);
    expect(users(m)[0]).toMatchObject({ queued: "Delivered · api-box" });
    m.apply(userDone(1, "sp-msg:1", "Also run it on Safari"));
    expect(users(m)).toHaveLength(1);
    expect(users(m)[0]).not.toHaveProperty("queued");
    expect(users(m)[0]).not.toHaveProperty("pending");
    // A late status for it changes nothing: the runtime's message is there.
    expect(m.queued("sp-msg:1", "Also run it on Safari", "Queued · waking api-box")).toBe(false);
    expect(users(m)).toHaveLength(1);
  });

  test("a send whose message already arrived is never shown again as queued", () => {
    const m = new SessionModel();
    m.apply(userDone(1, "sp-msg:2", "hi"));
    expect(m.queued("sp-msg:2", "hi", "Queued · waking api-box")).toBe(false);
    expect(users(m)).toHaveLength(1);
    expect(users(m)[0]).not.toHaveProperty("queued");
  });

  test("the composer's own echo of a send becomes the queued one in place", () => {
    const m = new SessionModel();
    m.echo("sp-msg:3", "hi");
    expect(m.queued("sp-msg:3", "hi", "Waiting for Julius's MacBook")).toBe(true);
    expect(users(m)).toMatchObject([
      { id: "sp-msg:3", pending: true, queued: "Waiting for Julius's MacBook" },
    ]);
  });

  test("a stop shows at once, the turn's end settles it, and a refused stop is taken back", () => {
    const m = new SessionModel();
    m.apply({
      session_id: "s1",
      cursor: 1,
      at: "2026-10-21T12:00:00.000Z",
      type: "turn.started",
      payload: { engine: "caveman" },
    } as SessionEvent);
    expect(m.snapshot().stopping).toBeUndefined();
    m.stop("stop-1");
    expect(m.snapshot()).toMatchObject({ running: true, stopping: true });
    m.unstop("stop-1");
    expect(m.snapshot().stopping).toBeUndefined();
    m.stop("stop-2");
    m.apply({
      session_id: "s1",
      cursor: 2,
      at: "2026-10-21T12:00:01.000Z",
      type: "turn.done",
      payload: { status: "interrupted" },
    } as SessionEvent);
    expect(m.snapshot()).toMatchObject({ running: false });
    expect(m.snapshot().stopping).toBeUndefined();
    // Nothing to stop: a stop with no turn running shows nothing.
    m.stop("stop-3");
    expect(m.snapshot().stopping).toBeUndefined();
  });
});

describe("state/transcript", () => {
  let cursor = 0;
  const at = "2026-10-15T08:00:00.000Z";
  const ev = (
    type: SessionEvent["type"],
    payload: unknown,
    extra: Partial<SessionEvent> = {},
  ): SessionEvent =>
    ({ session_id: "s1", cursor: ++cursor, at, type, payload, ...extra }) as SessionEvent;

  test("turn harness attribution: reducer retains the original harness through updates after a switch", () => {
    cursor = 0;
    const m = new SessionModel();
    for (const event of [
      ev("message.done", { role: "user", text: "check it" }, { item_id: "u1" }),
      ev("turn.started", { engine: "codex", model: "gpt-6.1-luna" }),
      ev("message.delta", { text: "Checking." }, { item_id: "a1" }),
      ev("reasoning.delta", { text: "Read first." }, { item_id: "r1" }),
      ev(
        "tool.started",
        { name: "Read", title: "Read main.ts", kind: "read", input: {} },
        { item_id: "tool1" },
      ),
      ev(
        "plan.updated",
        { kind: "todos", steps: [{ text: "Check", status: "in_progress" }] },
        { item_id: "plan1" },
      ),
      ev(
        "error",
        { reason: "engine_unavailable", message: "Retrying", retry: { attempt: 1 } },
        { item_id: "retry1" },
      ),
      ev(
        "ask.user",
        {
          kind: "approval",
          title: "Run?",
          options: [{ id: "yes", label: "Allow", decision: "allow" }],
        },
        { item_id: "ask1" },
      ),
      ev("subagent.started", { title: "Explore" }, { item_id: "sub1" }),
      ev(
        "message.done",
        { role: "assistant", text: "Explored." },
        { item_id: "nested1", parent_item_id: "sub1" },
      ),
      ev("turn.done", { status: "completed" }),
    ])
      m.apply(event);
    const before = m.snapshot();
    expect(before.items[0]).not.toHaveProperty("engine");
    expect(before.items.slice(1).every((i) => i.engine === "codex")).toBe(true);
    const sub = before.items.find((i) => i.kind === "subagent")!;
    expect(sub.kind === "subagent" && sub.items[0]?.engine).toBe("codex");

    // Switching the current turn, even without model metadata, cannot relabel existing items on an update.
    m.apply(ev("turn.started", { engine: "claude-agent" }));
    for (const event of [
      ev("message.done", { role: "assistant", text: "Checked." }, { item_id: "a1" }),
      ev("tool.done", { status: "completed" }, { item_id: "tool1" }),
      ev(
        "plan.updated",
        { kind: "todos", steps: [{ text: "Check", status: "completed" }] },
        { item_id: "plan1" },
      ),
      ev(
        "error",
        { reason: "engine_unavailable", message: "Retrying again", retry: { attempt: 2 } },
        { item_id: "retry1" },
      ),
      ev(
        "ask.resolved",
        { outcome: "answered", response: { kind: "approval", option_id: "yes" } },
        { item_id: "ask1" },
      ),
      ev("subagent.done", { status: "completed" }, { item_id: "sub1" }),
    ])
      m.apply(event);
    const after = m.snapshot();
    expect(after.items.map((i) => [i.id, i.engine])).toEqual(
      before.items.map((i) => [i.id, i.engine]),
    );
    expect(after.items.find((i) => i.id === "a1")).toMatchObject({
      engine: "codex",
      text: "Checked.",
      streaming: false,
    });
    expect(before.items.find((i) => i.id === "a1")).toMatchObject({
      engine: "codex",
      text: "Checking.",
    });
    m.apply(ev("message.done", { role: "assistant", text: "New harness." }, { item_id: "a2" }));
    expect(m.snapshot().items.at(-1)).toMatchObject({
      engine: "claude-agent",
      text: "New harness.",
    });
  });

  test("a subagent the person stopped reads stopped, told apart from one that failed", () => {
    cursor = 0;
    const m = new SessionModel();
    for (const e of [
      ev("message.done", { role: "user", text: "look around" }, { item_id: "u1" }),
      ev("turn.started", { engine: "claude-agent" }),
      ev("subagent.started", { title: "Explore" }, { item_id: "stopped", turn_id: "r1" }),
      ev("subagent.started", { title: "Build" }, { item_id: "broken", turn_id: "r1" }),
      ev("subagent.started", { title: "Read" }, { item_id: "fine", turn_id: "r1" }),
      ev("subagent.done", { status: "completed" }, { item_id: "fine", turn_id: "r1" }),
      ev(
        "subagent.done",
        { status: "failed", summary: "crashed" },
        { item_id: "broken", turn_id: "r1" },
      ),
      // Stop: the runtime ends the subagent it cut off "interrupted" (projector.ts).
      ev("subagent.done", { status: "interrupted" }, { item_id: "stopped", turn_id: "r1" }),
      ev("turn.done", { status: "interrupted" }, { turn_id: "r1" }),
    ])
      m.apply(e);
    const status = new Map(
      m.snapshot().items.flatMap((i) => (i.kind === "subagent" ? [[i.id, i.status] as const] : [])),
    );
    expect(Object.fromEntries(status)).toEqual({
      stopped: "stopped",
      broken: "failed",
      fine: "done",
    });
  });

  test("folds a turn into user, assistant, tool, subagent and ask items; drops usage", () => {
    cursor = 0;
    const m = new SessionModel();
    const events: SessionEvent[] = [
      ev("message.done", { role: "user", text: "fix it" }, { item_id: "u1" }),
      ev("turn.started", { engine: "caveman" }),
      ev("message.delta", { text: "Found " }, { item_id: "a1" }),
      ev("message.delta", { text: "the cause." }, { item_id: "a1" }),
      ev(
        "tool.started",
        { name: "bash", title: "go test ./...", kind: "command", input: {} },
        { item_id: "t1" },
      ),
      ev("tool.output", { text: "ok\n" }, { item_id: "t1" }),
      ev("tool.done", { status: "completed" }, { item_id: "t1" }),
      ev("subagent.started", { title: "Explore" }, { item_id: "sa1" }),
      ev(
        "tool.started",
        { name: "read", title: "retry.go", kind: "read", input: {} },
        { item_id: "t2", parent_item_id: "sa1" },
      ),
      ev("tool.done", { status: "completed" }, { item_id: "t2", parent_item_id: "sa1" }),
      ev("subagent.done", { status: "completed" }, { item_id: "sa1" }),
      ev("usage", {
        model: "m",
        input_tokens: 1,
        output_tokens: 1,
        cache_read_tokens: 0,
        cache_write_tokens: 0,
        cost: { usd: 0.01, basis: "billed" },
      }),
      ev(
        "ask.user",
        {
          kind: "question",
          questions: [
            {
              id: "q1",
              prompt: "Redis or Postgres?",
              options: [{ id: "pg", label: "Postgres" }],
              multi_select: false,
              allow_text: true,
            },
          ],
        },
        { item_id: "k1" },
      ),
    ];
    for (const e of events) m.apply(e);

    let v = m.snapshot();
    expect(v.running).toBe(true);
    expect(v.items.map((i) => i.kind)).toEqual(["user", "assistant", "tool", "subagent", "ask"]);
    const assistant = v.items[1]!;
    expect(assistant.kind === "assistant" && assistant.text).toBe("Found the cause.");
    const tool = v.items[2]!;
    // A shell command says what it did, and keeps the command its line opens to.
    expect(
      tool.kind === "tool" && [tool.verb, tool.subject, tool.command, tool.status, tool.output],
    ).toEqual(["Tested", "./...", "go test ./...", "done", "ok\n"]);
    const sub = v.items[3]!;
    expect(sub.kind === "subagent" && sub.items.map((i) => i.kind === "tool" && i.subject)).toEqual(
      ["retry.go"],
    );
    expect(v.pendingAsk?.prompt).toBe("Redis or Postgres?");

    m.apply(
      ev(
        "ask.resolved",
        {
          outcome: "answered",
          response: { kind: "question", answers: [{ question_id: "q1", option_ids: ["pg"] }] },
        },
        { item_id: "k1" },
      ),
    );
    m.apply(ev("turn.done", { status: "completed" }));
    v = m.snapshot();
    expect(v.pendingAsk).toBeNull();
    expect(v.running).toBe(false);
    const ask = v.items[4]!;
    expect(ask.kind === "ask" && ask.resolution).toBe("Postgres");
  });

  test("ignores events at or below the last cursor", () => {
    cursor = 0;
    const m = new SessionModel();
    const e = ev("message.delta", { text: "x" }, { item_id: "a" });
    m.apply(e);
    m.apply(e);
    const item = m.snapshot().items[0]!;
    expect(item.kind === "assistant" && item.text).toBe("x");
  });

  test("queue.updated bumps queueVersion (the queue strip re-reads) and adds nothing to the transcript", () => {
    cursor = 0;
    const m = new SessionModel();
    expect(m.snapshot().queueVersion).toBe(0);
    m.apply(ev("queue.updated", { turns: [{ turn_id: "t2", text: "then test", queued_at: at }] }));
    m.apply(ev("queue.updated", { turns: [] }));
    expect(m.snapshot()).toMatchObject({ queueVersion: 2, items: [] });
  });

  test("session.restored drops what came after its turn; goal.updated sets and clears the goal", () => {
    cursor = 0;
    const m = new SessionModel();
    for (const e of [
      ev("message.done", { role: "user", text: "one" }, { item_id: "u1" }),
      ev("turn.started", { engine: "claude-agent" }),
      ev("message.done", { role: "assistant", text: "did one" }, { item_id: "a1" }),
      ev("turn.done", { status: "completed" }),
      ev("goal.updated", { objective: "Ship it", native: false }),
      ev("message.done", { role: "user", text: "two" }, { item_id: "u2" }),
      ev("turn.started", { engine: "claude-agent" }),
      ev("subagent.started", { title: "Explore" }, { item_id: "sa1" }),
      ev("message.done", { role: "assistant", text: "did two" }, { item_id: "a2" }),
      ev("turn.done", { status: "completed" }),
    ])
      m.apply(e);
    expect(m.snapshot().goal).toEqual({ objective: "Ship it", native: false });
    const end = m.snapshot().items.find((i) => i.kind === "turn_end")!;
    expect(end.kind === "turn_end" && end.cursor).toBe(4);

    m.apply(ev("session.restored", { at: 4, branch_workspace_id: "w2" }));
    const v = m.snapshot();
    expect(
      v.items.map((i) => (i.kind === "user" || i.kind === "assistant" ? i.text : i.kind)),
    ).toEqual(["one", "did one", "turn_end", "restored"]);
    expect(v.items.at(-1)).toMatchObject({ kind: "restored", branchWorkspaceId: "w2" });
    // A later item with a dropped id comes back as new.
    m.apply(ev("message.done", { role: "user", text: "two again" }, { item_id: "u2" }));
    expect(m.snapshot().items.at(-1)).toMatchObject({ kind: "user", text: "two again" });

    m.apply(ev("goal.updated", { objective: null, native: false }));
    expect(m.snapshot().goal).toBeNull();
  });

  test("a user-role message another thread wrote keeps its sender; the person's own has none", () => {
    cursor = 0;
    const m = new SessionModel();
    m.apply(ev("message.done", { role: "user", text: "mine" }, { item_id: "u1" }));
    m.apply(
      ev(
        "message.done",
        {
          role: "user",
          text: "done: see [Auth](t3-context://v1/thread/ws_a)",
          from: { workspace_id: "ws_a", title: "Auth" },
        },
        { item_id: "u2" },
      ),
    );
    // A sender with no workspace (a delegated child) still says who it is.
    m.apply(
      ev(
        "message.done",
        { role: "user", text: "child done", from: { title: "Child task" } },
        { item_id: "u3" },
      ),
    );
    const [mine, peer, child] = m.snapshot().items;
    expect(mine).not.toHaveProperty("from");
    expect(peer).toMatchObject({
      kind: "user",
      text: "done: see [Auth](t3-context://v1/thread/ws_a)",
      from: { workspace_id: "ws_a", title: "Auth" },
    });
    expect(child).toMatchObject({ kind: "user", from: { title: "Child task" } });
  });

  test("a message an outside agent sent keeps its name and says it is an outside agent, with no thread to open", () => {
    cursor = 0;
    const m = new SessionModel();
    m.apply(
      ev(
        "message.done",
        { role: "user", text: "Add a retry to the webhook", from: { title: "Grok", agent: true } },
        { item_id: "u1" },
      ),
    );
    const [sent] = m.snapshot().items;
    expect(sent).toMatchObject({ kind: "user", from: { title: "Grok", agent: true } });
    expect(sent).not.toHaveProperty("from.workspace_id");
  });

  test("a thought stops streaming once the next item lands, not at the turn's end", () => {
    cursor = 0;
    const m = new SessionModel();
    m.apply(ev("turn.started", { engine: "claude" }));
    m.apply(ev("reasoning.delta", { text: "Load the tool first." }, { item_id: "r1" }));
    expect(m.snapshot().items[0]).toMatchObject({ kind: "reasoning", streaming: true });
    m.apply(
      ev(
        "tool.started",
        { name: "bash", title: "head docs/DIRECTION.md", kind: "command", input: {} },
        { item_id: "t1" },
      ),
    );
    let v = m.snapshot();
    expect(v.running).toBe(true);
    expect(v.items[0]).toMatchObject({
      kind: "reasoning",
      streaming: false,
      text: "Load the tool first.",
    });
    // A late delta for the same thought adds its text without animating it again.
    m.apply(ev("reasoning.delta", { text: " Then ask." }, { item_id: "r1" }));
    v = m.snapshot();
    expect(v.items[0]).toMatchObject({ streaming: false, text: "Load the tool first. Then ask." });
    m.apply(ev("reasoning.delta", { text: "Now the round." }, { item_id: "r2" }));
    expect(m.snapshot().items.map((i) => i.kind === "reasoning" && i.streaming)).toEqual([
      false,
      false,
      true,
    ]);
  });

  test("compaction, routing and retries become their own lines", () => {
    cursor = 0;
    const m = new SessionModel();
    for (const e of [
      ev("turn.started", { engine: "caveman" }),
      ev("model.routed", { model: "anthropic/claude-opus-5-5" }, { item_id: "r1" }),
      ev("model.routed", { model: "anthropic/claude-opus-5-5" }, { item_id: "r2" }),
      ev("compaction.started", {}, { item_id: "c1" }),
    ])
      m.apply(e);
    let v = m.snapshot();
    // Same model again: no second line.
    expect(v.items.map((i) => i.kind)).toEqual(["route", "compaction"]);
    expect(v.items[1]).toMatchObject({ status: "running", before: null });

    for (const e of [
      ev(
        "compaction.done",
        { status: "completed", before_tokens: 182000, after_tokens: 31000 },
        { item_id: "c1" },
      ),
      ev("compaction.done", { status: "completed" }, { item_id: "c2" }),
      ev(
        "error",
        {
          reason: "engine_unavailable",
          message: "Overloaded",
          retry: { attempt: 1, max_attempts: 5 },
        },
        { item_id: "e1" },
      ),
      ev(
        "error",
        {
          reason: "engine_unavailable",
          message: "Overloaded",
          retry: { attempt: 2, max_attempts: 5 },
        },
        { item_id: "e1" },
      ),
      ev("model.routed", { model: "anthropic/claude-sonnet-5-5" }, { item_id: "r3" }),
    ])
      m.apply(e);
    v = m.snapshot();
    expect(v.items.map((i) => i.kind)).toEqual([
      "route",
      "compaction",
      "compaction",
      "retry",
      "route",
    ]);
    expect(v.items[1]).toMatchObject({ status: "done", before: 182000, after: 31000 });
    expect(v.items[2]).toMatchObject({ status: "done", before: null });
    expect(v.items[3]).toMatchObject({ kind: "retry", attempt: 2, max: 5 });
    expect(v.items[4]).toMatchObject({ model: "anthropic/claude-sonnet-5-5" });

    // A turn that stops mid-compaction does not leave it running.
    m.apply(ev("compaction.started", {}, { item_id: "c3" }));
    m.apply(ev("turn.done", { status: "interrupted" }));
    expect(m.snapshot().items.find((i) => i.id === "c3")).toMatchObject({ status: "failed" });
  });

  test("a route line shows when the model changes from the last surviving route of its thread or builder", () => {
    cursor = 0;
    const m = new SessionModel();
    const routes = () => {
      const v = m.snapshot();
      const sub = v.items.find((i) => i.kind === "subagent");
      return {
        root: v.items.filter((i) => i.kind === "route").length,
        builder: sub?.kind === "subagent" ? sub.items.filter((i) => i.kind === "route").length : 0,
      };
    };
    m.apply(ev("turn.started", { engine: "caveman" }));
    m.apply(ev("model.routed", { model: "anthropic/claude-opus-5-5" }, { item_id: "r1" }));
    m.apply(ev("turn.done", { status: "completed" }));
    const done = cursor;
    m.apply(ev("turn.started", { engine: "caveman" }));
    m.apply(ev("model.routed", { model: "anthropic/claude-sonnet-5-5" }, { item_id: "r2" }));
    m.apply(ev("subagent.started", { title: "Review" }, { item_id: "sa1" }));
    m.apply(
      ev(
        "model.routed",
        { model: "anthropic/claude-opus-5-5" },
        { item_id: "r3", parent_item_id: "sa1" },
      ),
    );
    expect(routes()).toEqual({ root: 2, builder: 1 });
    // The builder's route does not count for the parent: sonnet again is no change there.
    m.apply(ev("model.routed", { model: "anthropic/claude-sonnet-5-5" }, { item_id: "r4" }));
    expect(routes().root).toBe(2);
    // Restored to the first turn: the sonnet route is gone, so routing to sonnet shows again.
    m.apply(ev("session.restored", { at: done }));
    m.apply(ev("model.routed", { model: "anthropic/claude-sonnet-5-5" }, { item_id: "r5" }));
    expect(routes().root).toBe(2);
  });

  test("grill: a round keeps every question, its body and pick; one answer per question folds it; grill.finished and the mode", () => {
    cursor = 0;
    const m = new SessionModel();
    m.apply(ev("turn.started", { engine: "claude-agent", mode: "grill" }));
    expect(m.snapshot().mode).toBe("grill");
    const options = [
      { id: "pg", label: "Postgres", description: "One table" },
      { id: "redis", label: "Redis" },
    ];
    m.apply(
      ev(
        "ask.user",
        {
          kind: "question",
          round: 2,
          questions: [
            {
              id: "store",
              prompt: "Where do sessions live?",
              detail: "**Today** it is stateless.",
              options,
              recommended: "pg",
              multi_select: false,
              allow_text: true,
            },
            {
              id: "ttl",
              prompt: "How long?",
              options: [{ id: "30d", label: "30 days" }],
              recommended: "nope",
              multi_select: false,
              allow_text: true,
            },
            {
              id: "where",
              prompt: "Which clients?",
              options: [
                { id: "web", label: "Web" },
                { id: "mac", label: "Mac" },
              ],
              multi_select: true,
              allow_text: true,
            },
          ],
        },
        { item_id: "k1" },
      ),
    );
    const asked = m.snapshot().pendingAsk!;
    expect(asked).toMatchObject({ round: 2, answers: null, resolution: null });
    expect(asked.questions).toEqual([
      {
        id: "store",
        prompt: "Where do sessions live?",
        detail: "**Today** it is stateless.",
        options: [
          { id: "pg", label: "Postgres", description: "One table" },
          { id: "redis", label: "Redis", description: null },
        ],
        recommended: "pg",
        multiSelect: false,
      },
      // A recommendation that names no option is dropped.
      {
        id: "ttl",
        prompt: "How long?",
        detail: null,
        options: [{ id: "30d", label: "30 days", description: null }],
        recommended: null,
        multiSelect: false,
      },
      {
        id: "where",
        prompt: "Which clients?",
        detail: null,
        options: [
          { id: "web", label: "Web", description: null },
          { id: "mac", label: "Mac", description: null },
        ],
        recommended: null,
        multiSelect: true,
      },
    ]);

    m.apply(
      ev(
        "ask.resolved",
        {
          outcome: "answered",
          response: {
            kind: "question",
            answers: [
              { question_id: "store", option_ids: ["pg"] },
              { question_id: "ttl", option_ids: [], text: "7 days" },
              { question_id: "where", option_ids: ["web", "mac"], text: "CLI" },
            ],
          },
        },
        { item_id: "k1" },
      ),
    );
    const answered = m.snapshot().items.at(-1)!;
    expect(answered.kind === "ask" && [answered.resolution, answered.answers]).toEqual([
      "Postgres; 7 days; Web, Mac, CLI",
      [
        { questionId: "store", optionIds: ["pg"], text: null },
        { questionId: "ttl", optionIds: [], text: "7 days" },
        { questionId: "where", optionIds: ["web", "mac"], text: "CLI" },
      ],
    ]);

    m.apply(
      ev(
        "grill.finished" as SessionEvent["type"],
        { doc_path: "docs/", summary: "Postgres, 7 days." },
        { item_id: "g1" },
      ),
    );
    expect(m.snapshot().items.at(-1)).toEqual({
      kind: "grill_finished",
      id: "g1",
      docPath: "docs/",
      summary: "Postgres, 7 days.",
    });

    // Approvals are no round; a turn that names no mode keeps the last one.
    m.apply(
      ev(
        "ask.user",
        {
          kind: "approval",
          title: "Run it?",
          options: [{ id: "accept", label: "Allow", decision: "allow" }],
        },
        { item_id: "k2" },
      ),
    );
    expect(m.snapshot().pendingAsk).toMatchObject({ round: null, questions: [] });
    // An engine that repeats its title as the detail (the Caveman engine's "Run sleep 120") shows the line once.
    m.apply(
      ev(
        "ask.user",
        {
          kind: "approval",
          title: "Run ls",
          detail: "Run ls",
          options: [{ id: "accept", label: "Allow", decision: "allow" }],
        },
        { item_id: "k3" },
      ),
    );
    expect(m.snapshot().pendingAsk).toMatchObject({ prompt: "Run ls" });
    // Full access and it asked anyway: the card says why, and why at all; a reason that only repeats the title is dropped.
    m.apply(
      ev(
        "ask.user",
        {
          kind: "approval",
          title: "Run rm",
          reason: "Dangerous rm on a variable path",
          full_access_override: "engine_check",
          options: [],
        },
        { item_id: "k4" },
      ),
    );
    expect(m.snapshot().pendingAsk).toMatchObject({
      reason: "Dangerous rm on a variable path",
      fullAccessOverride: "engine_check",
    });
    m.apply(
      ev(
        "ask.user",
        { kind: "approval", title: "Run rm", reason: "Run rm", options: [] },
        { item_id: "k5" },
      ),
    );
    expect(m.snapshot().pendingAsk).not.toHaveProperty("reason");
    m.apply(ev("turn.started", { engine: "claude-agent" }));
    expect(m.snapshot().mode).toBe("grill");
    m.apply(ev("turn.started", { engine: "claude-agent", mode: "default" }));
    expect(m.snapshot().mode).toBe("default");
  });

  test("the mode comes from the attach reply; the backlog replayed after it does not override it, live turns do", () => {
    // A reload while Build it is queued behind a grill turn: the session is default, the backlog's last turn.started says grill.
    cursor = 0;
    const m = new SessionModel();
    m.setMode("default", 3);
    m.apply(ev("turn.started", { engine: "claude-agent", mode: "grill" })); // 1
    m.apply(ev("message.done", { role: "user", text: "sessions" }, { item_id: "u1" })); // 2
    m.apply(ev("turn.started", { engine: "claude-agent", mode: "grill" })); // 3: still backlog
    expect(m.snapshot().mode).toBe("default");
    m.apply(ev("turn.started", { engine: "claude-agent", mode: "grill" })); // 4: live
    expect(m.snapshot().mode).toBe("grill");

    // Replayed before the reply lands: the reply still wins.
    cursor = 0;
    const late = new SessionModel();
    late.apply(ev("turn.started", { engine: "claude-agent", mode: "grill" }));
    late.setMode("default", 1);
    expect(late.snapshot().mode).toBe("default");
    // A local set after turn.submit keeps the head.
    late.setMode("grill");
    late.apply(ev("turn.started", { engine: "claude-agent", mode: "default" })); // 2: live
    expect(late.snapshot().mode).toBe("default");
  });

  test("todos are one list per id, updated where it first showed", () => {
    cursor = 0;
    const m = new SessionModel();
    m.apply(
      ev(
        "plan.updated",
        { kind: "todos", steps: [{ text: "Jitter", status: "in_progress" }] },
        { item_id: "p1" },
      ),
    );
    m.apply(ev("message.done", { role: "assistant", text: "on it" }, { item_id: "a1" }));
    m.apply(
      ev(
        "plan.updated",
        { kind: "todos", steps: [{ text: "Jitter", status: "completed" }] },
        { item_id: "p1" },
      ),
    );
    const v = m.snapshot();
    expect(v.items.map((i) => i.kind)).toEqual(["plan", "assistant"]);
    expect(v.items[0]).toEqual({
      kind: "plan",
      id: "p1:plan",
      steps: [{ text: "Jitter", status: "completed" }],
    });
  });

  test("a stored proposed plan (plan mode, before grill mode) shows nothing and keeps the todos", () => {
    cursor = 0;
    const m = new SessionModel();
    m.apply(
      ev(
        "plan.updated",
        { kind: "todos", steps: [{ text: "Jitter", status: "in_progress" }] },
        { item_id: "p1" },
      ),
    );
    m.apply(
      ev(
        "plan.updated",
        { kind: "proposed", steps: [], markdown: "# Plan\n\n1. Jitter" },
        { item_id: "p2" },
      ),
    );
    const v = m.snapshot();
    expect(v.items).toEqual([
      { kind: "plan", id: "p1:plan", steps: [{ text: "Jitter", status: "in_progress" }] },
    ]);
    expect(v.plan).toEqual([{ text: "Jitter", status: "in_progress" }]);
  });

  test("the Caveman engine's reads and kills of a running command name what they did and the command", () => {
    cursor = 0;
    const m = new SessionModel();
    m.apply(
      ev(
        "tool.started",
        {
          name: "command",
          title: "sleep 20 && echo finished",
          kind: "command",
          input: { command: "sleep 20 && echo finished" },
        },
        { item_id: "t1" },
      ),
    );
    m.apply(ev("tool.done", { status: "completed" }, { item_id: "t1" }));
    m.apply(
      ev(
        "tool.started",
        {
          name: "bash",
          title: "sleep 20 && echo finished",
          kind: "other",
          input: { action: "read", sessionId: "1", waitMs: 3000 },
        },
        { item_id: "t2" },
      ),
    );
    m.apply(ev("tool.done", { status: "completed" }, { item_id: "t2" }));
    m.apply(
      ev(
        "tool.started",
        {
          name: "bash",
          title: "sleep 20 && echo finished",
          kind: "other",
          input: { action: "kill", sessionId: "1" },
        },
        { item_id: "t3" },
      ),
    );
    const rows = m
      .snapshot()
      .items.map((i) => (i.kind === "tool" ? `${i.verb} ${i.subject}` : i.kind));
    expect(rows).toEqual([
      "Waited 20s",
      "Checked sleep 20 && echo finished",
      "Stopping sleep 20 && echo finished",
    ]);
  });

  test("Claude's Read, titled with its own name, says the path once; an edit or a command keeps its title", () => {
    cursor = 0;
    const m = new SessionModel();
    const file = "/Users/me/state/worktrees/repo/chat/retry.ts";
    m.apply(
      ev(
        "tool.started",
        { name: "Read", title: `Read ${file}`, kind: "read", input: { file_path: file } },
        { item_id: "t1" },
      ),
    );
    m.apply(ev("tool.done", { status: "completed" }, { item_id: "t1" }));
    m.apply(
      ev(
        "tool.started",
        { name: "edit", title: file, kind: "edit", input: { path: file } },
        { item_id: "t2" },
      ),
    );
    m.apply(
      ev(
        "tool.started",
        {
          name: "command",
          title: "command -v node",
          kind: "command",
          input: { command: "command -v node" },
        },
        { item_id: "t3" },
      ),
    );
    m.apply(
      ev(
        "tool.started",
        { name: "Grep", title: "Grep", kind: "search", input: { pattern: "retry\\(" } },
        { item_id: "t4" },
      ),
    );
    const rows = m
      .snapshot()
      .items.map((i) => (i.kind === "tool" ? `${i.verb} ${i.subject}` : i.kind));
    expect(rows).toEqual([
      `Read ${file}`,
      `Editing ${file}`,
      "Running command -v node",
      "Searching for retry\\(",
    ]);
  });

  test("a web search says its query and opens to its sources; a page read says its site and opens to the page", () => {
    cursor = 0;
    const m = new SessionModel();
    const page = "https://www.fifa.com/en/tournaments/mens/worldcup/canadamexicousa2026/tickets";
    m.apply(
      ev(
        "tool.started",
        {
          name: "web_search",
          title: "FIFA World Cup 2026 ticket pricing",
          kind: "web",
          input: { queries: ["FIFA World Cup 2026 ticket pricing"] },
        },
        { item_id: "w1" },
      ),
    );
    m.apply(
      ev(
        "tool.started",
        { name: "web_fetch", title: "fifa.com", kind: "web", input: { url: page } },
        { item_id: "w2" },
      ),
    );
    const line = (i: TranscriptItem) =>
      i.kind === "tool" ? [`${i.verb} ${i.subject}`, i.icon, i.sources] : i.kind;
    expect(m.snapshot().items.map(line)).toEqual([
      ["Searching the web for FIFA World Cup 2026 ticket pricing", "web", []],
      ["Fetching fifa.com", "web", [{ title: null, url: page }]],
    ]);
    m.apply(
      ev(
        "tool.done",
        {
          status: "completed",
          result: [
            { title: "Tickets - FIFA World Cup 2026™", url: page },
            {
              url: "https://www.aljazeera.com/sports/2026/5/6/fifa-chief-infantino-defends-world-cup-ticket-prices",
            },
            { title: "dup", url: page },
            { title: "no", url: "javascript:alert(1)" },
          ],
        },
        { item_id: "w1" },
      ),
    );
    m.apply(ev("tool.done", { status: "completed" }, { item_id: "w2" }));
    expect(m.snapshot().items.map(line)).toEqual([
      [
        "Searched the web for FIFA World Cup 2026 ticket pricing",
        "web",
        [
          { title: "Tickets - FIFA World Cup 2026™", url: page },
          {
            title: null,
            url: "https://www.aljazeera.com/sports/2026/5/6/fifa-chief-infantino-defends-world-cup-ticket-prices",
          },
        ],
      ],
      ["Fetched fifa.com", "web", [{ title: null, url: page }]],
    ]);
  });

  test("a page read takes the title and address its engine reports; a session from before web_fetch reads its pages too", () => {
    cursor = 0;
    const m = new SessionModel();
    m.apply(
      ev(
        "tool.started",
        {
          name: "web_fetch",
          title: "docs.python.org",
          kind: "web",
          input: { url: "https://docs.python.org/3/library/asyncio.html" },
        },
        { item_id: "f1" },
      ),
    );
    m.apply(
      ev(
        "tool.done",
        {
          status: "completed",
          result: [
            { title: "asyncio", url: "https://docs.python.org/3/library/asyncio.html" },
            { url: "https://docs.python.org/3/" },
          ],
        },
        { item_id: "f1" },
      ),
    );
    // Before the runtime told them apart, a WebFetch was a web_search titled by its address, its result the page's text.
    m.apply(
      ev(
        "tool.started",
        {
          name: "web_search",
          title: "https://example.com/",
          kind: "web",
          input: { queries: ["https://example.com/"] },
        },
        { item_id: "f2" },
      ),
    );
    m.apply(
      ev(
        "tool.done",
        {
          status: "completed",
          result: [{ url: "https://example.com/", snippet: "Example Domain" }],
        },
        { item_id: "f2" },
      ),
    );
    // A search that never said its query (an ACP agent's, titled by its label) searched the web.
    m.apply(
      ev(
        "tool.started",
        { name: "web_search", title: "Web search", kind: "web", input: {} },
        { item_id: "s1" },
      ),
    );
    m.apply(ev("tool.done", { status: "completed" }, { item_id: "s1" }));
    const rows = m
      .snapshot()
      .items.map((i) => (i.kind === "tool" ? [i.verb, i.subject, i.icon, i.sources] : i.kind));
    expect(rows).toEqual([
      [
        "Fetched",
        "docs.python.org",
        "web",
        [{ title: "asyncio", url: "https://docs.python.org/3/library/asyncio.html" }],
      ],
      ["Fetched", "example.com", "web", [{ title: null, url: "https://example.com/" }]],
      ["Searched the web", "", "web", []],
    ]);
  });

  test("a steered or queued message keeps how it was sent, for its Steered / From queue label", () => {
    cursor = 0;
    const m = new SessionModel();
    m.apply(ev("message.done", { role: "user", text: "fix it" }, { item_id: "u1" }));
    m.apply(
      ev(
        "message.done",
        { role: "user", text: "and the docs", delivery: "steer" },
        { item_id: "u2" },
      ),
    );
    m.apply(
      ev("message.done", { role: "user", text: "then ship", delivery: "queue" }, { item_id: "u3" }),
    );
    expect(m.snapshot().items.map((i) => (i.kind === "user" ? i.delivery : i.kind))).toEqual([
      "message",
      "steer",
      "queue",
    ]);
  });

  test("usage adds to the session's tokens and never carries a price into the view", () => {
    cursor = 0;
    const m = new SessionModel();
    m.apply(
      ev("usage", {
        model: "m",
        input_tokens: 1000,
        output_tokens: 200,
        cache_read_tokens: 3000,
        cache_write_tokens: 50,
        cost: { usd: 0.42, basis: "list_price" },
      }),
    );
    m.apply(
      ev("usage", {
        model: "m",
        input_tokens: 10,
        output_tokens: 5,
        cache_read_tokens: 0,
        cache_write_tokens: 0,
        cost: null,
      }),
    );
    const v = m.snapshot();
    expect(v.tokens).toBe(4265);
    expect(v.items).toEqual([]);
    expect(JSON.stringify(v)).not.toContain("0.42");
  });

  test("a native subagent's steps and result file under its row, and an end the engine corrects replaces what showed", () => {
    // The order the runtime journals Claude's Agent tool in (the recorded `subagent` fixture): rows, steps, a summary end, the full result.
    cursor = 0;
    const m = new SessionModel();
    const sa = "turn-item:task%3Aa1%3Asubagent";
    const result = "message:task%3Aa1%3Aresult";
    for (const e of [
      ev(
        "message.done",
        { role: "user", text: "Spawn a subagent to read package.json" },
        { item_id: "u1" },
      ),
      ev("turn.started", { engine: "claude-agent" }),
      ev(
        "subagent.started",
        { title: "Read package.json", agent: "claude-agent" },
        { item_id: sa, turn_id: "r1" },
      ),
      ev(
        "tool.started",
        { name: "Read", title: "Read package.json", kind: "read", input: { path: "package.json" } },
        { item_id: "toolu_1", parent_item_id: sa, turn_id: "r1" },
      ),
      ev(
        "subagent.started",
        { title: "Deeper look", agent: "claude-agent" },
        { item_id: "sa2", parent_item_id: sa, turn_id: "r1" },
      ),
      ev(
        "message.delta",
        { text: "Nested " },
        { item_id: "m2", parent_item_id: "sa2", turn_id: "r1" },
      ),
      ev(
        "message.done",
        { role: "assistant", text: "Nested ok" },
        { item_id: "m2", parent_item_id: "sa2", turn_id: "r1" },
      ),
      ev(
        "subagent.done",
        { status: "completed", summary: "Nested ok" },
        { item_id: "sa2", parent_item_id: sa, turn_id: "r1" },
      ),
      ev(
        "tool.done",
        { status: "completed" },
        { item_id: "toolu_1", parent_item_id: sa, turn_id: "r1" },
      ),
      ev(
        "subagent.done",
        { status: "completed", summary: "Read package.json" },
        { item_id: sa, turn_id: "r1" },
      ),
      ev(
        "message.done",
        { role: "assistant", text: "Read package.json" },
        { item_id: result, parent_item_id: sa, turn_id: "r1" },
      ),
      ev(
        "subagent.done",
        { status: "completed", summary: "Here is package.json: {}" },
        { item_id: sa, turn_id: "r1" },
      ),
      ev(
        "message.done",
        { role: "assistant", text: "Here is package.json: {}" },
        { item_id: result, parent_item_id: sa, turn_id: "r1" },
      ),
      ev(
        "message.done",
        { role: "assistant", text: "Both read." },
        { item_id: "a1", turn_id: "r1" },
      ),
      ev("turn.done", { status: "completed" }),
    ])
      m.apply(e);
    const v = m.snapshot();
    expect(v.items.map((i) => i.kind)).toEqual(["user", "subagent", "assistant", "turn_end"]);
    const sub = v.items[1]!;
    if (sub.kind !== "subagent") throw new Error("no subagent row");
    expect([sub.status, sub.summary]).toEqual(["done", "Here is package.json: {}"]);
    expect(sub.items.map((i) => (i.kind === "assistant" ? `${i.kind}:${i.text}` : i.kind))).toEqual(
      ["tool", "subagent", "assistant:Here is package.json: {}"],
    );
    const nested = sub.items[1]!;
    expect(
      nested.kind === "subagent" && nested.items.map((i) => i.kind === "assistant" && i.text),
    ).toEqual(["Nested ok"]);
  });

  test("the runtime's own tools read in words in every engine's spelling, never as mcp__caveman-code__… names", () => {
    cursor = 0;
    const m = new SessionModel();
    // The Caveman engine's spelling (non-word characters become _), Claude's, and Codex's.
    m.apply(
      ev(
        "tool.started",
        {
          name: "mcp__caveman_code__delegate_task",
          title: "mcp__caveman_code__delegate_task",
          kind: "mcp",
          input: { task: "CHILD" },
        },
        { item_id: "d1" },
      ),
    );
    m.apply(
      ev(
        "tool.started",
        {
          name: "mcp__caveman-code__thread_send",
          title: "mcp__caveman-code__thread_send",
          kind: "mcp",
          input: {},
        },
        { item_id: "d2" },
      ),
    );
    m.apply(
      ev(
        "tool.started",
        {
          name: "caveman-code.thread_wait",
          title: "caveman-code.thread_wait",
          kind: "mcp",
          input: {},
        },
        { item_id: "d3" },
      ),
    );
    let tools = m.snapshot().items.filter((i) => i.kind === "tool");
    expect(tools.map((t) => t.kind === "tool" && [t.verb, t.subject])).toEqual([
      ["Delegating a child task", ""],
      ["Sending to a thread", ""],
      ["Waiting for a thread", ""],
    ]);
    m.apply(ev("tool.done", { status: "completed" }, { item_id: "d1" }));
    m.apply(ev("tool.done", { status: "failed", error: "limit_reached" }, { item_id: "d2" }));
    tools = m.snapshot().items.filter((i) => i.kind === "tool");
    expect(tools.slice(0, 2).map((t) => t.kind === "tool" && [t.verb, t.status])).toEqual([
      ["Delegated a child task", "done"],
      ["Send to a thread", "failed"],
    ]);
    // Legacy stored calls still read in words after the server rename.
    m.apply(
      ev(
        "tool.started",
        {
          name: "mcp__t3-code__t3_thread_send",
          title: "mcp__t3-code__t3_thread_send",
          kind: "mcp",
          input: {},
        },
        { item_id: "legacy" },
      ),
    );
    const legacy = m.snapshot().items.at(-1)!;
    expect(legacy.kind === "tool" && legacy.verb).toBe("Sending to a thread");
    // An action tool reads as its action; a transcript from before the merge still reads the same.
    m.apply(
      ev(
        "tool.started",
        {
          name: "mcp__caveman-code__preview_act",
          title: "mcp__caveman-code__preview_act",
          kind: "mcp",
          input: { action: "click", locator: "text=Send" },
        },
        { item_id: "a1" },
      ),
    );
    m.apply(
      ev(
        "tool.started",
        {
          name: "mcp__caveman-code__preview_click",
          title: "mcp__caveman-code__preview_click",
          kind: "mcp",
          input: { locator: "text=Send" },
        },
        { item_id: "a2" },
      ),
    );
    m.apply(
      ev(
        "tool.started",
        {
          name: "caveman-code.queue",
          title: "caveman-code.queue",
          kind: "mcp",
          input: { action: "list" },
        },
        { item_id: "a3" },
      ),
    );
    m.apply(
      ev(
        "tool.started",
        {
          name: "caveman-code.queue_list",
          title: "caveman-code.queue_list",
          kind: "mcp",
          input: {},
        },
        { item_id: "a4" },
      ),
    );
    const acts = m
      .snapshot()
      .items.filter((i) => i.kind === "tool")
      .slice(-4);
    expect(acts.map((t) => t.kind === "tool" && t.verb)).toEqual([
      "Clicking in the preview browser",
      "Clicking in the preview browser",
      "Listing queued messages",
      "Listing queued messages",
    ]);
    // Another server's tool keeps its own name.
    m.apply(
      ev(
        "tool.started",
        {
          name: "mcp__github__create_issue",
          title: "mcp__github__create_issue",
          kind: "mcp",
          input: {},
        },
        { item_id: "g1" },
      ),
    );
    const other = m.snapshot().items.at(-1)!;
    expect(other.kind === "tool" && other.verb).toBe("Calling");
  });

  test("a tool on other threads names them, opens to what it said there, and its run's summary says it in words", () => {
    cursor = 0;
    const m = new SessionModel();
    const tools = () => m.snapshot().items.filter((i): i is ToolItem => i.kind === "tool");
    const checkout = { workspace_id: "w-checkout", title: "Fix checkout" };
    m.apply(
      ev(
        "tool.started",
        {
          name: "mcp__caveman-code__thread_send",
          title: "mcp__caveman-code__thread_send",
          kind: "mcp",
          input: { threadId: "caveman:b", message: "Land **it**" },
          threads: [checkout],
        },
        { item_id: "s1" },
      ),
    );
    expect(tools()[0]).toMatchObject({
      verb: "Sending to Fix checkout",
      subject: "",
      icon: "agent",
      threads: [{ thread: checkout, text: "Land **it**" }],
    });
    m.apply(
      ev(
        "tool.done",
        { status: "completed", result: { threadId: "caveman:b" } },
        { item_id: "s1" },
      ),
    );
    expect(tools()[0]).toMatchObject({
      verb: "Sent to Fix checkout",
      status: "done",
      threads: [{ thread: checkout }],
      parts: [{ action: "caveman", subject: "Sent to Fix checkout" }],
    });
    // A question, and an answer to one.
    m.apply(
      ev(
        "tool.started",
        {
          name: "caveman-code.thread_send",
          title: "",
          kind: "mcp",
          input: { threadId: "caveman:b", message: "Which?", expectReply: true },
          threads: [checkout],
        },
        { item_id: "s2" },
      ),
    );
    m.apply(
      ev(
        "tool.started",
        {
          name: "caveman-code.thread_send",
          title: "",
          kind: "mcp",
          input: { threadId: "caveman:b", message: "This", inReplyTo: "m1" },
          threads: [checkout],
        },
        { item_id: "s3" },
      ),
    );
    expect(
      tools()
        .slice(1)
        .map((t) => t.verb),
    ).toEqual(["Asking Fix checkout", "Replying to Fix checkout"]);
    // A thread the runtime did not know reads as before, and still opens to its message.
    m.apply(
      ev(
        "tool.started",
        {
          name: "mcp__caveman-code__thread_send",
          title: "",
          kind: "mcp",
          input: { threadId: "gone", message: "Hello" },
        },
        { item_id: "s4" },
      ),
    );
    m.apply(ev("tool.done", { status: "failed", error: "thread_not_found" }, { item_id: "s4" }));
    expect(tools()[3]).toMatchObject({
      verb: "Send to a thread",
      status: "failed",
      threads: [{ thread: null, text: "Hello" }],
    });
    // Its run's summary never says it was sent.
    expect(summarizeParts(tools()[3]!.parts)).toBe("Tried to send to a thread");
    // A read says nothing there: it names the thread, which its line opens.
    m.apply(
      ev(
        "tool.started",
        {
          name: "mcp__caveman-code__thread_read",
          title: "",
          kind: "mcp",
          input: { threadId: "caveman:b" },
          threads: [checkout],
        },
        { item_id: "r1" },
      ),
    );
    m.apply(ev("tool.done", { status: "completed" }, { item_id: "r1" }));
    expect(tools()[4]).toMatchObject({
      verb: "Read Fix checkout",
      threads: [{ thread: checkout, text: null }],
    });
    expect(summarizeParts(tools().flatMap((t) => t.parts))).toBe("Used 5 Caveman Code tools");
    expect(
      summarizeParts([
        ...tools()[0]!.parts,
        ...tools()[4]!.parts,
        { action: "read", subject: "a.ts" },
      ]),
    ).toBe("Sent to Fix checkout, read Fix checkout, read a.ts");
  });

  test("a new thread goes by its input's title until the runtime names what it made; create_threads pairs each with its prompt", () => {
    cursor = 0;
    const m = new SessionModel();
    const tools = () => m.snapshot().items.filter((i): i is ToolItem => i.kind === "tool");
    m.apply(
      ev(
        "tool.started",
        {
          name: "mcp__caveman-code__thread_launch",
          title: "",
          kind: "mcp",
          input: { title: "Fix login", message: "Go" },
        },
        { item_id: "l1" },
      ),
    );
    expect(tools()[0]).toMatchObject({
      verb: "Starting Fix login",
      threads: [{ thread: { title: "Fix login" }, text: "Go" }],
    });
    m.apply(
      ev(
        "tool.done",
        { status: "completed", threads: [{ workspace_id: "w-a", title: "Fix login" }] },
        { item_id: "l1" },
      ),
    );
    expect(tools()[0]).toMatchObject({
      verb: "Started Fix login",
      threads: [{ thread: { workspace_id: "w-a", title: "Fix login" }, text: "Go" }],
    });
    m.apply(
      ev(
        "tool.started",
        {
          name: "mcp__caveman-code__create_threads",
          title: "",
          kind: "mcp",
          input: { threads: [{ prompt: "A" }, { prompt: "B" }, { prompt: "C" }] },
        },
        { item_id: "c1" },
      ),
    );
    expect(tools()[1]).toMatchObject({
      verb: "Creating threads",
      threads: [
        { thread: null, text: "A" },
        { thread: null, text: "B" },
        { thread: null, text: "C" },
      ],
    });
    const made = [
      { workspace_id: "w1", title: "One" },
      { workspace_id: "w2", title: "Two" },
      { workspace_id: "w3", title: "Three" },
    ];
    m.apply(ev("tool.done", { status: "completed", threads: made }, { item_id: "c1" }));
    expect(tools()[1]).toMatchObject({
      verb: "Started 3 threads",
      threads: made.map((thread, i) => ({ thread, text: ["A", "B", "C"][i] })),
    });
  });

  test("a delegate_task row gives way to its agent's card once both are there, in either order; one that failed stays", () => {
    cursor = 0;
    const m = new SessionModel();
    const kinds = () =>
      m.snapshot().items.map((i) => (i.kind === "tool" ? `tool:${i.verb}` : i.kind));
    const delegate = (id: string, task: string, cardFirst: boolean) => {
      m.apply(
        ev(
          "tool.started",
          {
            name: "mcp__caveman-code__delegate_task",
            title: "",
            kind: "mcp",
            input: { title: "Review", task: "Review it" },
          },
          { item_id: id },
        ),
      );
      const card = () =>
        m.apply(
          ev(
            "subagent.started",
            { title: "Review", workspace_id: `w-${task}`, task_id: task },
            { item_id: `card-${task}` },
          ),
        );
      if (cardFirst) card();
      m.apply(ev("tool.done", { status: "completed", result: { taskId: task } }, { item_id: id }));
      if (!cardFirst) card();
    };
    m.apply(
      ev(
        "tool.started",
        {
          name: "mcp__caveman-code__delegate_task",
          title: "",
          kind: "mcp",
          input: { title: "Review", task: "Review it" },
        },
        { item_id: "d0" },
      ),
    );
    expect(kinds()).toEqual(["tool:Delegating Review"]);
    m.apply(ev("tool.done", { status: "failed", error: "limit_reached" }, { item_id: "d0" }));
    delegate("d1", "node:t1", true);
    delegate("d2", "node:t2", false);
    expect(kinds()).toEqual(["tool:Delegate Review", "subagent", "subagent"]);
    // A row settled before its card: the card stands where the row stood, ahead of what came after it.
    delegate("d3", "node:t3", false);
    m.apply(ev("message.done", { role: "assistant", text: "Both are on it." }, { item_id: "a1" }));
    m.apply(
      ev(
        "tool.started",
        {
          name: "mcp__caveman-code__delegate_task",
          title: "",
          kind: "mcp",
          input: { title: "Docs", task: "Write it" },
        },
        { item_id: "d4" },
      ),
    );
    // Claude Agent keeps the MCP envelope: the task id is inside its text block.
    m.apply(
      ev(
        "tool.done",
        {
          status: "completed",
          result: { content: [{ type: "text", text: JSON.stringify({ taskId: "node:t4" }) }] },
        },
        { item_id: "d4" },
      ),
    );
    m.apply(
      ev(
        "tool.started",
        { name: "Read", title: "Read a.ts", kind: "read", input: {} },
        { item_id: "r1" },
      ),
    );
    m.apply(ev("reasoning.delta", { text: "Now the tests" }, { item_id: "th1" }));
    m.apply(
      ev(
        "subagent.started",
        { title: "Docs", workspace_id: "w-t4", task_id: "node:t4" },
        { item_id: "card-node:t4" },
      ),
    );
    expect(kinds().slice(3)).toEqual([
      "subagent",
      "assistant",
      "subagent",
      "tool:Reading",
      "reasoning",
    ]);
    // A thought streaming at the end goes on: the card landed before it, not after.
    const thought = m.snapshot().items.at(-1)!;
    expect(thought.kind === "reasoning" && thought.streaming).toBe(true);
    const failed = m.snapshot().items[0]!;
    expect(failed.kind === "tool" && failed.threads).toEqual([
      { thread: { title: "Review" }, text: "Review it" },
    ]);
  });

  test("each finished turn keeps the checkpoint it ended at, in either order; a restore drops the later ones", () => {
    cursor = 0;
    const m = new SessionModel();
    const turn = (id: string, checkpointFirst: boolean) => {
      m.apply(ev("message.done", { role: "user", text: `do ${id}` }, { item_id: `u-${id}` }));
      m.apply(ev("turn.started", { engine: "claude-agent" }, { turn_id: id }));
      const checkpoint = () =>
        m.apply(
          ev(
            "checkpoint.created",
            { checkpoint_id: `checkpoint:${id}`, ref: `refs/t3/${id}` },
            { turn_id: id },
          ),
        );
      if (checkpointFirst) checkpoint();
      m.apply(ev("turn.done", { status: "completed" }, { turn_id: id }));
      if (!checkpointFirst) checkpoint();
      return cursor;
    };
    // The runtime reports a checkpoint just before its turn.done (checkpoint.captured); a late one still lands.
    // turn() returns the cursor of its last event: here the turn.done, which a restore names.
    const firstDone = turn("t1", true);
    turn("t2", false);
    let v = m.snapshot();
    const ends = v.items.filter((i) => i.kind === "turn_end");
    expect(ends.map((i) => i.kind === "turn_end" && i.checkpoint)).toEqual([
      "checkpoint:t1",
      "checkpoint:t2",
    ]);
    expect(v.checkpoints).toEqual([
      { id: "checkpoint:t1", own: true },
      { id: "checkpoint:t2", own: true },
    ]);
    // Restored to the first turn: the second turn's checkpoint goes with it.
    m.apply(ev("session.restored", { at: firstDone }));
    v = m.snapshot();
    expect(v.checkpoints.map((c) => c.id)).toEqual(["checkpoint:t1"]);
  });

  test("a turn's end carries the files it changed, in either order, and closes its card once they are kept or undone", () => {
    cursor = 0;
    const m = new SessionModel();
    const files = [{ path: "pilot.md", additions: 45, deletions: 0 }];
    m.apply(ev("turn.started", { engine: "claude-agent" }, { turn_id: "t1" }));
    m.apply(
      ev(
        "checkpoint.created",
        { checkpoint_id: "checkpoint:t1", ref: "refs/t3/t1", files },
        { turn_id: "t1" },
      ),
    );
    m.apply(ev("turn.done", { status: "completed" }, { turn_id: "t1" }));
    // A checkpoint that lands after its turn.done brings its files too.
    m.apply(ev("turn.started", { engine: "claude-agent" }, { turn_id: "t2" }));
    m.apply(ev("turn.done", { status: "completed" }, { turn_id: "t2" }));
    m.apply(
      ev(
        "checkpoint.created",
        { checkpoint_id: "checkpoint:t2", ref: "refs/t3/t2", files: [] },
        { turn_id: "t2" },
      ),
    );
    const ends = () => m.snapshot().items.flatMap((i) => (i.kind === "turn_end" ? [i] : []));
    expect(ends().map((e) => [e.checkpoint, e.files, e.resolved])).toEqual([
      ["checkpoint:t1", files, undefined],
      ["checkpoint:t2", [], undefined],
    ]);
    m.apply(
      ev(
        "checkpoint.resolved",
        { checkpoint_id: "checkpoint:t1", resolution: "undone", files: ["pilot.md"] },
        { turn_id: "t1" },
      ),
    );
    expect(ends()[0]!.resolved).toBe("undone");
    // An older checkpoint with no files says nothing about them (no card, not an empty one).
    m.apply(ev("turn.started", { engine: "claude-agent" }, { turn_id: "t3" }));
    m.apply(
      ev(
        "checkpoint.created",
        { checkpoint_id: "checkpoint:t3", ref: "refs/t3/t3" },
        { turn_id: "t3" },
      ),
    );
    m.apply(ev("turn.done", { status: "completed" }, { turn_id: "t3" }));
    expect(ends()[2]).not.toHaveProperty("files");
  });

  test("a huge turn's end carries the files the runtime listed and the total over all of them", () => {
    cursor = 0;
    const m = new SessionModel();
    const files = Array.from({ length: 200 }, (_, i) => ({
      path: `vendor/${i}.ts`,
      additions: 2,
      deletions: 1,
    }));
    const files_total = { count: 250, additions: 500, deletions: 250 };
    m.apply(ev("turn.started", { engine: "claude-agent" }, { turn_id: "t1" }));
    m.apply(
      ev(
        "checkpoint.created",
        { checkpoint_id: "checkpoint:t1", ref: "refs/t3/t1", files, files_total },
        { turn_id: "t1" },
      ),
    );
    m.apply(ev("turn.done", { status: "completed" }, { turn_id: "t1" }));
    const end = m.snapshot().items.find((i) => i.kind === "turn_end");
    expect(end).toMatchObject({ checkpoint: "checkpoint:t1", filesTotal: files_total });
    expect(end?.kind === "turn_end" && end.files).toHaveLength(200);
  });

  test("a fork's copied checkpoints are not its own", () => {
    cursor = 0;
    const m = new SessionModel();
    m.apply(
      ev(
        "checkpoint.created",
        { checkpoint_id: "checkpoint:src", ref: "refs/t3/src" },
        { turn_id: "src" },
      ),
    );
    m.apply(ev("turn.done", { status: "completed" }, { turn_id: "src" }));
    m.setForkedAt(cursor);
    m.apply(
      ev(
        "checkpoint.created",
        { checkpoint_id: "checkpoint:own", ref: "refs/t3/own" },
        { turn_id: "own" },
      ),
    );
    expect(m.snapshot().checkpoints).toEqual([
      { id: "checkpoint:src", own: false },
      { id: "checkpoint:own", own: true },
    ]);
  });

  test("a memory notification is a memory row carrying the notes' ids, never a plain notice", () => {
    cursor = 0;
    const m = new SessionModel();
    m.apply(
      ev("message.done", { role: "user", text: "Remember: tests run in UTC." }, { item_id: "u1" }),
    );
    m.apply(ev("turn.started", { engine: "codex" }));
    m.apply(
      ev("notification", {
        level: "info",
        title: "Remembered · Tests in UTC",
        memory: { kind: "remembered", notes: [{ id: "n1", name: "Tests in UTC" }] },
      }),
    );
    m.apply(ev("notification", { level: "info", title: "Compression off: proxy unavailable" }));
    const items = m.snapshot().items;
    expect(items.map((i) => i.kind)).toEqual(["user", "memory", "notice"]);
    expect(items[1]).toMatchObject({
      kind: "memory",
      action: "remembered",
      notes: [{ id: "n1", name: "Tests in UTC" }],
      at,
    });
  });

  test("a Chief's moment is a moment row carrying its notification's line, never a plain notice", () => {
    cursor = 0;
    const m = new SessionModel();
    const moment = {
      kind: "needs_you" as const,
      workspace_id: "ws-1",
      item_id: "ci-1",
      text: "Which port?",
      ask: { id: "ask-1", kind: "question" as const },
    };
    m.apply(
      ev(
        "notification",
        { level: "info", title: "Fix the login redirect needs you", body: "Which port?", moment },
        { item_id: "mo-1" },
      ),
    );
    expect(m.snapshot().items).toEqual([
      {
        kind: "moment",
        id: "mo-1",
        at,
        moment,
        text: "Fix the login redirect needs you\nWhich port?",
      },
    ]);
  });

  const reaction = (message: string, emoji: "👍" | "👀" | "✅" | "❤️") =>
    ev("notification", {
      level: "info",
      title: `Reacted ${emoji}`,
      moment: { kind: "reaction", message_id: message, emoji },
    });

  test("a Chief's reaction is its message's badge, never a transcript item", () => {
    cursor = 0;
    const m = new SessionModel();
    expect(m.snapshot().reactions.size).toBe(0);
    m.apply(
      ev("message.done", { role: "user", text: "Queue the docs pass" }, { item_id: "user-1" }),
    );
    m.apply(reaction("user-1", "👍"));
    const view = m.snapshot();
    expect(view.items.map((i) => i.id)).toEqual(["user-1"]);
    expect([...view.reactions]).toEqual([["user-1", "👍"]]);
    // One that arrives before its message (or for one this view never held) still waits under that message's id.
    m.apply(reaction("user-2", "👀"));
    expect(m.snapshot().items.map((i) => i.id)).toEqual(["user-1"]);
    expect(m.snapshot().reactions.get("user-2")).toBe("👀");
  });

  test("a later reaction on the same message takes the earlier one's place; the same one again changes nothing", () => {
    cursor = 0;
    const m = new SessionModel();
    m.apply(
      ev("message.done", { role: "user", text: "Fix the flaky test" }, { item_id: "user-1" }),
    );
    m.apply(ev("message.done", { role: "user", text: "And the docs" }, { item_id: "user-2" }));
    m.apply(reaction("user-1", "👀"));
    m.apply(reaction("user-2", "👍"));
    m.apply(reaction("user-1", "✅"));
    const view = m.snapshot();
    expect(Object.fromEntries(view.reactions)).toEqual({ "user-1": "✅", "user-2": "👍" });
    expect(view.items.map((i) => i.kind)).toEqual(["user", "user"]);
    // Repeating the latest leaves the map as it was, so no row re-renders for it.
    m.apply(reaction("user-1", "✅"));
    expect(m.snapshot().reactions).toBe(view.reactions);
  });

  test("session.restored drops the reactions that came after its point, and the one they replaced shows again", () => {
    cursor = 0;
    const m = new SessionModel();
    m.apply(ev("message.done", { role: "user", text: "Ship it" }, { item_id: "user-1" }));
    m.apply(reaction("user-1", "👍"));
    const kept = cursor;
    m.apply(reaction("user-1", "❤️"));
    m.apply(ev("message.done", { role: "user", text: "And tag it" }, { item_id: "user-2" }));
    m.apply(reaction("user-2", "👀"));
    expect(Object.fromEntries(m.snapshot().reactions)).toEqual({ "user-1": "❤️", "user-2": "👀" });
    m.apply(ev("session.restored", { at: kept }));
    expect(Object.fromEntries(m.snapshot().reactions)).toEqual({ "user-1": "👍" });
  });

  test("retrieve unavailable renders as a compression notice after the person's message", () => {
    cursor = 0;
    const m = new SessionModel();
    m.apply(ev("turn.started", { engine: "claude-agent" }, { turn_id: "retrieve" }));
    m.apply(
      ev(
        "message.done",
        { role: "user", text: "fix it" },
        { turn_id: "retrieve", item_id: "user-retrieve" },
      ),
    );
    m.apply(
      ev(
        "notification",
        { level: "info", title: "Compression off: retrieve unavailable" },
        { turn_id: "retrieve" },
      ),
    );
    expect(m.snapshot().items).toMatchObject([
      { kind: "user" },
      { kind: "notice", text: "Compression off: retrieve unavailable" },
    ]);
  });

  test("an approval carries the tool call it waits on, as its line shows it", () => {
    cursor = 0;
    const m = new SessionModel();
    m.apply(ev("turn.started", { engine: "claude-agent" }, { turn_id: "t1" }));
    m.apply(
      ev(
        "tool.started",
        {
          name: "command",
          title: "git log --oneline -1",
          kind: "command",
          input: { command: "git log --oneline -1" },
        },
        { item_id: "tool-1", turn_id: "t1" },
      ),
    );
    m.apply(
      ev(
        "ask.user",
        {
          kind: "approval",
          title: "Show the latest commit",
          detail: "Show the latest commit",
          tool_item_id: "tool-1",
          options: [{ id: "accept", label: "Allow", decision: "allow" }],
        },
        { item_id: "k1", turn_id: "t1" },
      ),
    );
    m.apply(
      ev(
        "ask.user",
        {
          kind: "approval",
          title: "Push",
          options: [{ id: "accept", label: "Allow", decision: "allow" }],
        },
        { item_id: "k2", turn_id: "t1" },
      ),
    );
    const asks = m.snapshot().items.filter((i) => i.kind === "ask");
    expect(asks.map((a) => a.kind === "ask" && a.waitsOn)).toEqual([
      { icon: "run", subject: "git log --oneline -1" },
      undefined,
    ]);
    // The step it holds, by id: its line waits on the person until the answer comes.
    expect(asks.map((a) => a.kind === "ask" && a.toolItemId)).toEqual(["tool-1", undefined]);
  });

  test("an approval's options keep what each decides, so the card can lead with the one that lets the step run", () => {
    cursor = 0;
    const m = new SessionModel();
    m.apply(ev("turn.started", { engine: "claude-agent" }, { turn_id: "t1" }));
    m.apply(
      ev(
        "ask.user",
        {
          kind: "approval",
          title: "Push",
          options: [
            { id: "accept", label: "Allow", decision: "allow" },
            { id: "decline", label: "Deny", decision: "deny" },
          ],
        },
        { item_id: "k1", turn_id: "t1" },
      ),
    );
    const ask = m.snapshot().items.find((i) => i.kind === "ask");
    expect(ask?.kind === "ask" && ask.options.map((o) => o.decision)).toEqual(["allow", "deny"]);
  });

  test("an approval whose deny takes a note says so; one with no deny, or from an engine that takes none, does not", () => {
    cursor = 0;
    const m = new SessionModel();
    m.apply(ev("turn.started", { engine: "claude-agent" }, { turn_id: "t1" }));
    const options = [
      { id: "accept", label: "Allow", decision: "allow" },
      { id: "decline", label: "Deny", decision: "deny" },
    ];
    m.apply(
      ev(
        "ask.user",
        { kind: "approval", title: "Run rm -rf build", accepts_feedback: true, options },
        { item_id: "k1", turn_id: "t1" },
      ),
    );
    m.apply(
      ev(
        "ask.user",
        { kind: "approval", title: "Push", accepts_feedback: true, options: options.slice(0, 1) },
        { item_id: "k2", turn_id: "t1" },
      ),
    );
    m.apply(
      ev(
        "ask.user",
        { kind: "approval", title: "Push", options },
        { item_id: "k3", turn_id: "t1" },
      ),
    );
    const asks = m.snapshot().items.filter((i) => i.kind === "ask");
    expect(asks.map((a) => a.kind === "ask" && a.acceptsFeedback)).toEqual([
      true,
      undefined,
      undefined,
    ]);
  });

  test("a question's options keep their previews; a blank one is none", () => {
    cursor = 0;
    const m = new SessionModel();
    m.apply(ev("turn.started", { engine: "claude-agent" }, { turn_id: "t1" }));
    m.apply(
      ev(
        "ask.user",
        {
          kind: "question",
          questions: [
            {
              id: "layout",
              prompt: "Which layout?",
              options: [
                {
                  id: "side",
                  label: "Sidebar",
                  description: "Nav on the left",
                  preview: "┌──┬───┐\n│▤ │   │",
                },
                { id: "top", label: "Top bar", preview: " " },
              ],
              multi_select: false,
              allow_text: true,
            },
          ],
        },
        { item_id: "q1", turn_id: "t1" },
      ),
    );
    const ask = m.snapshot().pendingAsk!;
    expect(ask.options).toEqual([
      {
        id: "side",
        label: "Sidebar",
        description: "Nav on the left",
        preview: "┌──┬───┐\n│▤ │   │",
      },
      { id: "top", label: "Top bar", description: null },
    ]);
    expect(ask.questions[0]!.options[0]).toMatchObject({ preview: "┌──┬───┐\n│▤ │   │" });
  });

  test("a patch over several files says each, opens to each, and settles as one line of what it did", () => {
    cursor = 0;
    const m = new SessionModel();
    m.apply(ev("turn.started", { engine: "codex" }, { turn_id: "t1" }));
    const files = [
      { path: "/w/src/d.ts", old_path: "/w/src/c.ts", status: "renamed" },
      { path: "/w/src/e.ts", status: "deleted" },
      { path: "/w/src/a.ts", status: "added" },
      { path: "/w/src/b.ts", status: "modified" },
    ];
    m.apply(
      ev(
        "tool.started",
        { name: "edit", title: "/w/src/c.ts", kind: "edit", input: { path: "/w/src/c.ts" }, files },
        { item_id: "patch", turn_id: "t1" },
      ),
    );
    const running = m.snapshot().items.find((i) => i.kind === "tool")!;
    expect(running).toMatchObject({
      verb: "Moving",
      subject: "/w/src/c.ts → /w/src/d.ts",
      then: "deleting /w/src/e.ts, creating /w/src/a.ts, editing /w/src/b.ts",
      icon: "edit",
      files: [
        { path: "/w/src/d.ts", oldPath: "/w/src/c.ts", status: "renamed" },
        { path: "/w/src/e.ts", oldPath: null, status: "deleted" },
        { path: "/w/src/a.ts", oldPath: null, status: "added" },
        { path: "/w/src/b.ts", oldPath: null, status: "modified" },
      ],
    });
    m.apply(ev("tool.done", { status: "completed" }, { item_id: "patch", turn_id: "t1" }));
    const done = m.snapshot().items.find((i) => i.kind === "tool")!;
    expect(done).toMatchObject({
      verb: "Moved /w/src/c.ts → /w/src/d.ts, deleted e.ts, created a.ts, edited b.ts",
      subject: "",
    });
    expect(done.kind === "tool" && done.parts.length).toBe(4);
    // Every file it edited reads as an edit of that file: "Edited a.ts, b.ts".
    m.apply(
      ev(
        "tool.started",
        {
          name: "edit",
          title: "/w/a.ts",
          kind: "edit",
          input: { path: "/w/a.ts" },
          files: [
            { path: "/w/a.ts", status: "modified" },
            { path: "/w/b.ts", status: "modified" },
          ],
        },
        { item_id: "patch2", turn_id: "t1" },
      ),
    );
    m.apply(ev("tool.done", { status: "completed" }, { item_id: "patch2", turn_id: "t1" }));
    expect(m.snapshot().items.find((i) => i.id === "patch2")).toMatchObject({
      verb: "Edited",
      subject: "/w/a.ts, /w/b.ts",
    });
    // One file and no list: as before.
    m.apply(
      ev(
        "tool.started",
        { name: "edit", title: "/w/one.ts", kind: "edit", input: { path: "/w/one.ts" } },
        { item_id: "edit3", turn_id: "t1" },
      ),
    );
    expect(m.snapshot().items.find((i) => i.id === "edit3")).not.toHaveProperty("files");
  });

  test("a notice raised as a message goes out reads under that message; an older one stays where it was", () => {
    cursor = 0;
    const m = new SessionModel();
    const t = (s: number) => new Date(Date.parse(at) + s * 1000).toISOString();
    m.apply(
      ev(
        "notification",
        { level: "warning", title: "Uncommitted changes were not put back" },
        { at: t(0) },
      ),
    );
    // The runtime's order: the notice, then the turn, then the person's message (sent at once).
    m.apply(
      ev(
        "notification",
        { level: "info", title: "Compression off: proxy unavailable" },
        { at: t(120) },
      ),
    );
    m.apply(ev("turn.started", { engine: "claude-agent" }, { turn_id: "r1", at: t(120) }));
    m.apply(
      ev(
        "message.done",
        { role: "user", text: "fix it" },
        { item_id: "u1", turn_id: "r1", at: t(121) },
      ),
    );
    m.apply(
      ev(
        "message.done",
        { role: "assistant", text: "Fixed." },
        { item_id: "a1", turn_id: "r1", at: t(125) },
      ),
    );
    const v = m.snapshot();
    expect(v.items.map((i) => (i.kind === "notice" ? i.text : i.kind))).toEqual([
      "Uncommitted changes were not put back",
      "user",
      "Compression off: proxy unavailable",
      "assistant",
    ]);
  });

  test("a streamed answer's deltas find their row from the end of a long chat, not by walking it", () => {
    const m = new SessionModel();
    let c = 0;
    const e = (type: SessionEvent["type"], payload: unknown, extra: Partial<SessionEvent> = {}) =>
      m.apply({ session_id: "s", cursor: ++c, at, type, payload, ...extra } as SessionEvent);
    for (let i = 0; i < 300; i++) {
      e("message.done", { role: "user", text: `turn ${i}` }, { item_id: `u${i}` });
      e("turn.started", { engine: "claude-agent" });
      e("message.done", { role: "assistant", text: "done" }, { item_id: `a${i}` });
      e("turn.done", { status: "completed" });
    }
    e("message.done", { role: "user", text: "one more" }, { item_id: "u-last" });
    e("turn.started", { engine: "claude-agent" });
    // Count the rows the search for each delta's row looks at (it was every row of the chat, from the top, per delta).
    let visits = 0;
    const count = <T>(search: (this: T[], pred: (v: T, i: number, a: T[]) => unknown) => number) =>
      function (this: T[], pred: (v: T, i: number, a: T[]) => unknown) {
        return search.call(this, (v, i, arr) => (visits++, pred(v, i, arr)));
      };
    const [findIndex, findLastIndex] = [Array.prototype.findIndex, Array.prototype.findLastIndex];
    const first = vi
      .spyOn(Array.prototype, "findIndex")
      .mockImplementation(count(findIndex) as never);
    const last = vi
      .spyOn(Array.prototype, "findLastIndex")
      .mockImplementation(count(findLastIndex) as never);
    try {
      for (let d = 0; d < 200; d++) e("message.delta", { text: "word " }, { item_id: "a-last" });
    } finally {
      first.mockRestore();
      last.mockRestore();
    }
    const answer = m.snapshot().items.at(-1);
    expect(answer?.kind === "assistant" && answer.text.length).toBe(1000);
    expect(visits).toBeLessThan(200 * 4);
  });

  test("after a restore, a subagent's tool still takes its output", () => {
    cursor = 0;
    const m = new SessionModel();
    m.apply(ev("message.done", { role: "user", text: "go" }, { item_id: "u1" }));
    m.apply(ev("turn.started", { engine: "claude-agent" }));
    m.apply(ev("turn.done", { status: "completed" }));
    const done = cursor;
    m.apply(ev("message.done", { role: "user", text: "more" }, { item_id: "u2" }));
    m.apply(ev("session.restored", { at: done }));
    m.apply(ev("message.done", { role: "user", text: "again" }, { item_id: "u3" }));
    m.apply(ev("turn.started", { engine: "claude-agent" }));
    m.apply(ev("subagent.started", { title: "Explore" }, { item_id: "sa1" }));
    m.apply(
      ev(
        "tool.started",
        { name: "read", title: "retry.go", kind: "read", input: {} },
        { item_id: "t1", parent_item_id: "sa1" },
      ),
    );
    m.apply(
      ev("tool.output", { text: "package retry\n" }, { item_id: "t1", parent_item_id: "sa1" }),
    );
    const sub = m.snapshot().items.find((i) => i.kind === "subagent");
    expect(sub?.kind === "subagent" && sub.items.map((i) => i.kind === "tool" && i.output)).toEqual(
      ["package retry\n"],
    );
    expect(m.snapshot().items.map((i) => i.kind)).toEqual([
      "user",
      "turn_end",
      "restored",
      "user",
      "subagent",
    ]);
  });

  test("a message shows as it is sent; the runtime's message.done takes its place, and a refused send takes it back", () => {
    cursor = 0;
    const m = new SessionModel();
    m.apply(ev("message.done", { role: "assistant", text: "Done." }, { item_id: "a0" }));
    m.echo("sp-msg:1", "and the tests");
    let v = m.snapshot();
    expect(v.items.map((i) => [i.kind, i.kind === "user" && i.pending === true])).toEqual([
      ["assistant", false],
      ["user", true],
    ]);
    m.apply(ev("turn.started", { engine: "claude-agent" }));
    m.apply(ev("message.done", { role: "user", text: "and the tests" }, { item_id: "sp-msg:1" }));
    v = m.snapshot();
    // One row, in its place, now the runtime's.
    expect(v.items.map((i) => [i.kind, i.kind === "user" && i.pending === true])).toEqual([
      ["assistant", false],
      ["user", false],
    ]);
    m.unecho("sp-msg:1");
    expect(m.snapshot().items).toHaveLength(2);
    m.echo("sp-msg:2", "queued instead");
    m.unecho("sp-msg:2");
    expect(m.snapshot().items).toHaveLength(2);
  });

  test("a new chat's worktree row reads Setting up worktree, then Set up worktree, with its branch", () => {
    cursor = 0;
    const m = new SessionModel();
    const input = { path: "/w/repo/fix-abc", branch: "caveman/fix-abc123", base_ref: "main" };
    m.apply(ev("message.done", { role: "user", text: "fix it" }, { item_id: "sp-msg:1" }));
    m.apply(
      ev(
        "tool.started",
        { name: "worktree", kind: "command", title: "git worktree add /w/repo/fix-abc", input },
        { item_id: "worktree:w1" },
      ),
    );
    let tool = m.snapshot().items[1]!;
    expect(tool.kind === "tool" && [tool.verb, tool.subject, tool.status]).toEqual([
      "Setting up worktree",
      "caveman/fix-abc123",
      "running",
    ]);
    m.apply(ev("tool.done", { status: "completed" }, { item_id: "worktree:w1" }));
    tool = m.snapshot().items[1]!;
    expect(tool.kind === "tool" && [tool.verb, tool.status]).toEqual(["Set up worktree", "done"]);
  });

  test("a move says where the chat went and why, once", () => {
    cursor = 0;
    const m = new SessionModel();
    const time = new Date(at).toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    for (const e of [
      ev("session.parked", { reason: "move", to: "cloud", cause: "lid" }),
      ev("session.resumed", { computer_id: "cmp_cloud" }),
      ev("session.parked", { reason: "move", to: "this_mac", cause: "user" }),
      ev("session.resumed", { computer_id: "this-mac" }),
      ev("session.parked", { reason: "move", to: "cloud", cause: "asleep" }),
      ev("session.resumed", { computer_id: "cmp_cloud" }),
      ev("session.parked", { reason: "user" }),
      ev("session.resumed", { computer_id: "cmp_cloud" }),
      // Pushed to another of the person's Macs: that Mac by its name, never this one.
      ev("session.parked", { reason: "move", to: "this_mac", cause: "user", name: "Mac B" }),
    ])
      m.apply(e);
    expect(m.snapshot().items.map((i) => i.kind === "notice" && i.text)).toEqual([
      `Moved to Cloud when the lid closed at ${time}.`,
      `Moved to ${THIS_COMPUTER} at ${time}.`,
      `Moved to Cloud at ${time} while ${THIS_COMPUTER} slept.`,
      "Parked.",
      "Session resumed.",
      `Moved to Mac B at ${time}.`,
    ]);
  });

  test("a move that did not go through says so, and the chat carries on where it is", () => {
    cursor = 0;
    const m = new SessionModel();
    m.apply(ev("session.parked", { reason: "move", to: "cloud", cause: "lid" }));
    m.apply(
      ev("session.resumed", {
        computer_id: "this-mac",
        move_failed: "This Caveman Cloud runs no Cloud computers",
      }),
    );
    // One line, in place of "Moved to Cloud…".
    expect(m.snapshot().items.map((i) => i.kind === "notice" && [i.tone, i.text])).toEqual([
      ["warning", "Didn't move: This Caveman Cloud runs no Cloud computers. It carries on here."],
    ]);
    expect(m.snapshot().movedTo).toBeNull();
  });

  test("a shell command's line says what it did; its approval, its terminal card and its line's opening keep the command as it ran", () => {
    cursor = 0;
    const m = new SessionModel();
    const command = `cd "/Users/me/repo" && sed -n 1,40p src/a.ts; grep -n retry src/b.ts`;
    m.apply(
      ev(
        "tool.started",
        { name: "command", title: command, kind: "command", input: { command } },
        { item_id: "t1" },
      ),
    );
    m.apply(
      ev(
        "ask.user",
        {
          kind: "approval",
          title: "Run it?",
          tool_item_id: "t1",
          options: [{ id: "accept", label: "Allow", decision: "allow" }],
        },
        { item_id: "k1" },
      ),
    );
    let tool = m.snapshot().items[0]!;
    expect(tool.kind === "tool" && [tool.verb, tool.subject, tool.then, tool.icon]).toEqual([
      "Reading",
      "src/a.ts",
      "searching for retry in src/b.ts",
      "read",
    ]);
    const ask = m.snapshot().items[1]!;
    expect(ask.kind === "ask" && ask.waitsOn).toEqual({ icon: "run", subject: command });
    m.apply(ev("tool.output", { text: "1: retry\n" }, { item_id: "t1" }));
    m.apply(ev("tool.done", { status: "completed" }, { item_id: "t1" }));
    tool = m.snapshot().items[0]!;
    // Settled, the line is the done line alone: no `then` left over from while it ran.
    expect(tool.kind === "tool" && [tool.verb, tool.subject, tool.then, tool.command]).toEqual([
      "Read a.ts, searched for retry in src/b.ts",
      "",
      undefined,
      command,
    ]);
    expect(
      m.snapshot().artifacts.map((a) => a.kind === "terminal" && [a.title, a.command]),
    ).toEqual([["sed -n 1,40p src/a.ts; grep -n retry src/b.ts", command]]);
    // A shell write names its file but leaves the file cards to the engine's own edits.
    m.apply(
      ev(
        "tool.started",
        { name: "command", title: "cat > notes.md <<'EOF'\nhi\nEOF", kind: "command", input: {} },
        { item_id: "t2" },
      ),
    );
    expect(m.snapshot().artifacts.filter((a) => a.kind === "file")).toEqual([]);
  });

  test("a web call fetches an address or searches the web for words", () => {
    cursor = 0;
    const m = new SessionModel();
    m.apply(
      ev(
        "tool.started",
        { name: "web_search", title: "effect 4 release notes", kind: "web", input: {} },
        { item_id: "w1" },
      ),
    );
    m.apply(
      ev(
        "tool.started",
        { name: "web_search", title: "https://effect.website/blog", kind: "web", input: {} },
        { item_id: "w2" },
      ),
    );
    const rows = m
      .snapshot()
      .items.map((i) => (i.kind === "tool" ? `${i.verb} ${i.subject}` : i.kind));
    expect(rows).toEqual([
      "Searching the web for effect 4 release notes",
      "Fetching effect.website",
    ]);
  });

  test("a call shows its turns once: the note the person said is the spoken turn, handed to the Chief", () => {
    cursor = 0;
    const m = new SessionModel();
    m.apply(ev("voice.call", { call_id: "vc-1", state: "started" }));
    m.apply(
      ev("voice.turn", { call_id: "vc-1", role: "voice", text: "Hey. Want the walkthrough?" }),
    );
    // The note's message can land before its spoken turn: the turn takes its place.
    m.apply(ev("message.done", { role: "user", text: "add dark mode to runs" }, { item_id: "u1" }));
    m.apply(
      ev("voice.turn", {
        call_id: "vc-1",
        role: "person",
        text: "add dark mode to runs",
        handoff: { item_id: "ci-1", text: "add dark mode to runs" },
      }),
    );
    // Words shown first, handed off a moment later (an empty handoff turn), and a note arriving after its turn.
    m.apply(ev("voice.turn", { call_id: "vc-1", role: "person", text: "and the logs page" }));
    m.apply(
      ev("voice.turn", {
        call_id: "vc-1",
        role: "person",
        text: "",
        handoff: { item_id: "ci-2", text: "and the logs page" },
      }),
    );
    m.apply(ev("message.done", { role: "user", text: "and the logs page" }, { item_id: "u2" }));
    m.apply(
      ev("voice.call", { call_id: "vc-1", state: "ended", duration_ms: 42_000, reason: "goodbye" }),
    );
    const items = m.snapshot().items as ReadonlyArray<TranscriptItem>;
    expect(
      items.map((i) =>
        i.kind === "spoken"
          ? `${i.role}${i.handoff ? "→chief" : ""}: ${i.text}`
          : i.kind === "call"
            ? `call ${i.state}`
            : i.kind,
      ),
    ).toEqual([
      "call started",
      "voice: Hey. Want the walkthrough?",
      "person→chief: add dark mode to runs",
      "person→chief: and the logs page",
      "call ended",
    ]);
    const end = items.at(-1)!;
    expect(end.kind === "call" && [end.durationMs, end.reason]).toEqual([42_000, "goodbye"]);
  });

  const callRows = (m: SessionModel) =>
    m
      .snapshot()
      .items.map((i) =>
        i.kind === "spoken"
          ? `${i.role}${i.handoff ? "→chief" : ""}: ${i.text}`
          : i.kind === "call"
            ? `call ${i.state}`
            : i.kind === "user"
              ? `${i.id}: ${i.text}`
              : i.kind,
      );

  test("a note typed in the Chief after a call shows, though a note said on the call had its words", () => {
    cursor = 0;
    const m = new SessionModel();
    m.apply(ev("voice.call", { call_id: "vc-1", state: "started" }));
    // Queued delivery: the spoken turn first, the note's own message after it.
    m.apply(
      ev("voice.turn", {
        call_id: "vc-1",
        role: "person",
        text: "check the build",
        handoff: { item_id: "ci-1", text: "check the build" },
      }),
    );
    m.apply(
      ev(
        "message.done",
        { role: "user", text: "check the build", delivery: "steer" },
        { item_id: "u-voice" },
      ),
    );
    m.apply(
      ev("voice.call", { call_id: "vc-1", state: "ended", duration_ms: 10_000, reason: "goodbye" }),
    );
    // Later the same words typed in the Chief's box (chief.capture), and a scheduled task that says them.
    m.apply(ev("message.done", { role: "user", text: "check the build" }, { item_id: "u-typed" }));
    m.apply(
      ev(
        "message.done",
        { role: "user", text: "check the build", scheduled_task: { task_id: "t1" } },
        { item_id: "u-task" },
      ),
    );
    expect(callRows(m)).toEqual([
      "call started",
      "person→chief: check the build",
      "call ended",
      "u-typed: check the build",
      "u-task: check the build",
    ]);
  });

  test("a note said on a call never takes the place of an earlier message with the same words", () => {
    cursor = 0;
    const m = new SessionModel();
    m.apply(ev("message.done", { role: "user", text: "check the build" }, { item_id: "u-before" }));
    m.apply(ev("turn.started", { engine: "claude-agent" }));
    m.apply(ev("turn.done", { status: "completed" }));
    m.apply(ev("voice.call", { call_id: "vc-1", state: "started" }));
    m.apply(
      ev("voice.turn", {
        call_id: "vc-1",
        role: "person",
        text: "check the build",
        handoff: { item_id: "ci-1", text: "check the build" },
      }),
    );
    m.apply(
      ev(
        "message.done",
        { role: "user", text: "check the build", delivery: "steer" },
        { item_id: "u-voice" },
      ),
    );
    expect(callRows(m)).toEqual([
      "u-before: check the build",
      "turn_end",
      "call started",
      "person→chief: check the build",
    ]);
  });

  test("a command shown as it starts takes its command when the call's input is whole, keeping its output", () => {
    cursor = 0;
    const m = new SessionModel();
    // Claude Agent shows a call as the model begins it, before its input is whole: a command with none yet.
    m.apply(
      ev(
        "tool.started",
        { name: "command", title: "", kind: "command", input: { command: "" } },
        { item_id: "t1" },
      ),
    );
    const [early] = m.snapshot().items;
    expect(early?.kind === "tool" && [early.verb, early.subject]).toEqual([
      "Running a command",
      "",
    ]);
    m.apply(ev("tool.output", { text: "line-1\n" }, { item_id: "t1" }));
    const command = "for i in 1 2 3 4 5; do echo line-$i; sleep 1; done";
    m.apply(
      ev(
        "tool.started",
        { name: "command", title: command, kind: "command", input: { command } },
        { item_id: "t1" },
      ),
    );
    const [row] = m.snapshot().items;
    expect(row).toMatchObject({
      kind: "tool",
      status: "running",
      output: "line-1\n",
      verb: "Running",
      subject: command,
      command,
    });
    m.apply(ev("tool.done", { status: "completed", result: { exit_code: 0 } }, { item_id: "t1" }));
    const [done] = m.snapshot().items;
    expect(done).toMatchObject({ kind: "tool", status: "done", verb: "Ran", subject: command });
  });

  test("a custom tool call is an ask for its result: its name, description and input, then what was sent back", () => {
    cursor = 0;
    const m = new SessionModel();
    m.apply(ev("turn.started", { engine: "claude-agent" }));
    m.apply(
      ev(
        "ask.user",
        {
          kind: "tool",
          name: "lookup_order",
          description: "Looks an order up.",
          input: { id: "ord_7" },
        },
        { item_id: "tool:1" },
      ),
    );
    const ask = m.snapshot().items.at(-1)!;
    expect(ask.kind === "ask" && [ask.askKind, ask.prompt, ask.tool, ask.resolution]).toEqual([
      "tool",
      "lookup_order: Looks an order up.",
      { name: "lookup_order", input: '{\n  "id": "ord_7"\n}' },
      null,
    ]);
    m.apply(
      ev(
        "ask.resolved",
        { outcome: "answered", response: { kind: "tool", content: "shipped", is_error: false } },
        { item_id: "tool:1" },
      ),
    );
    const answered = m.snapshot().items.at(-1)!;
    expect(answered.kind === "ask" && answered.resolution).toBe("Result sent");
  });

  test("the chat's agent files are offered for publishing; a deleted one is not", () => {
    cursor = 0;
    const m = new SessionModel();
    m.apply(
      ev("diff.changed", {
        files: [
          { path: ".caveman/agents/triager.md", status: "added", additions: 20, deletions: 0 },
          { path: ".caveman/agents/old.md", status: "deleted", additions: 0, deletions: 9 },
          { path: ".claude/agents/x.md", status: "added", additions: 3, deletions: 0 },
          { path: "src/a.ts", status: "modified", additions: 1, deletions: 1 },
        ],
      }),
    );
    expect(m.snapshot().agentFiles).toEqual([".caveman/agents/triager.md"]);
  });

  test("a Caveman plan or credits limit is a warning that says until when and leads to the plan; a time that does not parse is never shown", () => {
    cursor = 0;
    const m = new SessionModel();
    const resets = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
    m.apply(
      ev("engine.status", {
        engine: "caveman",
        rate_limit: { limited: true, resets_at: resets },
        message: "Your Caveman plan's 5-hour usage window is used up.",
      }),
    );
    m.apply(
      ev("engine.status", {
        engine: "caveman",
        rate_limit: { limited: true },
        message: "No Caveman plan usage or credits are left for this model.  <b>Top up</b>",
      }),
    );
    m.apply(
      ev("engine.status", {
        engine: "caveman",
        rate_limit: { limited: true, resets_at: "not a time" },
        message: "Your Caveman plan's weekly usage window is used up.",
      }),
    );
    m.apply(
      ev("engine.status", { engine: "codex", rate_limit: { limited: true, resets_at: "garbage" } }),
    );
    expect(m.snapshot().items).toEqual([
      {
        kind: "notice",
        id: expect.any(String),
        tone: "warning",
        text: `Your Caveman plan's 5-hour usage window is used up. Resets ${resetTime(resets)}.`,
        action: "account",
      },
      // Text only, as sent: the chat renders it as text, never as markup.
      {
        kind: "notice",
        id: expect.any(String),
        tone: "warning",
        text: "No Caveman plan usage or credits are left for this model. <b>Top up</b>",
        action: "account",
      },
      {
        kind: "notice",
        id: expect.any(String),
        tone: "warning",
        text: "Your Caveman plan's weekly usage window is used up.",
        action: "account",
      },
      { kind: "notice", id: expect.any(String), tone: "warning", text: "Rate limited." },
    ]);
  });

  test("a reset time reads as a time today and a date and time later", () => {
    const now = new Date(2026, 9, 23, 12, 0);
    expect(resetTime(new Date(2026, 9, 23, 15, 0).toISOString(), now)).toBe("3:00 PM");
    expect(resetTime(new Date(2026, 9, 27, 9, 30).toISOString(), now)).toBe("Oct 27, 9:30 AM");
    for (const bad of [undefined, "", "soon", "2026-13-45T99:00:00Z"])
      expect(resetTime(bad, now)).toBeUndefined();
  });

  test("each item carries the model its turn started on, and keeps it when the next turn names another", () => {
    cursor = 0;
    const m = new SessionModel();
    m.apply(ev("message.done", { role: "user", text: "draft them" }, { item_id: "u1" }));
    m.apply(ev("turn.started", { engine: "caveman", model: "openrouter/x-ai/grok-4.7" }));
    m.apply(ev("message.delta", { text: "Three drafts" }, { item_id: "a1" }));
    m.apply(ev("turn.done", { status: "completed" }));
    m.apply(ev("message.done", { role: "user", text: "again" }, { item_id: "u2" }));
    // A turn that names no model attributes none (never the previous turn's).
    m.apply(ev("turn.started", { engine: "caveman" }));
    m.apply(ev("message.delta", { text: "Again." }, { item_id: "a2" }));
    m.apply(
      ev("message.done", { role: "assistant", text: "Three drafts are in." }, { item_id: "a1" }),
    );
    const items = m.snapshot().items;
    expect(items.find((i) => i.id === "u1")).not.toHaveProperty("turnModel");
    expect(items.find((i) => i.id === "a1")).toMatchObject({
      turnModel: "openrouter/x-ai/grok-4.7",
      text: "Three drafts are in.",
    });
    expect(items.find((i) => i.id === "a2")).not.toHaveProperty("turnModel");
  });

  test("the desktop tool's row says what it did in which app, in every engine's spelling", () => {
    cursor = 0;
    const m = new SessionModel();
    m.apply(
      ev(
        "tool.started",
        {
          name: "mcp__caveman-code__desktop",
          title: "desktop",
          kind: "mcp",
          input: { app: "Safari", command: "snapshot" },
        },
        { item_id: "d1" },
      ),
    );
    m.apply(
      ev(
        "tool.started",
        {
          name: "caveman-code.desktop",
          title: "desktop",
          kind: "mcp",
          input: {
            app: "Notes",
            steps: [{ command: "snapshot" }, { command: "type", args: { text: "hi" } }],
          },
        },
        { item_id: "d2" },
      ),
    );
    m.apply(
      ev(
        "tool.started",
        {
          name: "mcp__caveman_code__desktop",
          title: "desktop",
          kind: "mcp",
          input: { command: "click", args: { ref_id: "@a:e5" } },
        },
        { item_id: "d3" },
      ),
    );
    const running = m.snapshot().items.filter((i) => i.kind === "tool");
    expect(running.map((t) => t.kind === "tool" && [t.verb, t.subject, t.icon])).toEqual([
      ["Looking at", "Safari", "other"],
      ["Typing in", "Notes", "other"],
      ["Clicking", "", "other"],
    ]);
    for (const id of ["d1", "d2", "d3"])
      m.apply(ev("tool.done", { status: "completed" }, { item_id: id }));
    const done = m.snapshot().items.filter((i) => i.kind === "tool");
    expect(done.map((t) => t.kind === "tool" && `${t.verb} ${t.subject}`.trim())).toEqual([
      "Looked at Safari",
      "Typed in Notes",
      "Clicked",
    ]);
  });

  test("a turn on another model or effort gets a switch divider before the message that opened it", () => {
    cursor = 0;
    const m = new SessionModel();
    for (const event of [
      ev("message.done", { role: "user", text: "hi" }, { item_id: "u1" }),
      ev("turn.started", { engine: "claude-agent", model: "claude-opus-5-5", effort: "xhigh" }),
      ev("message.done", { role: "assistant", text: "Hi." }, { item_id: "a1" }),
      ev("turn.done", { status: "completed" }),
      ev("message.done", { role: "user", text: "again" }, { item_id: "u2" }),
      ev("turn.started", { engine: "claude-agent", model: "claude-opus-5-5", effort: "xhigh" }),
      ev("turn.done", { status: "completed" }),
      ev("message.done", { role: "user", text: "what is this app?" }, { item_id: "u3" }),
      ev("turn.started", { engine: "claude-agent", model: "claude-sonnet-5-5", effort: "medium" }),
      ev("message.done", { role: "assistant", text: "Caveman Code." }, { item_id: "a3" }),
      ev("turn.done", { status: "completed" }),
    ])
      m.apply(event);
    const kinds = m.snapshot().items.map((i) => (i.kind === "user" ? i.text : i.kind));
    expect(kinds).toEqual([
      "hi",
      "assistant",
      "turn_end",
      "again",
      "turn_end",
      "switch",
      "what is this app?",
      "assistant",
      "turn_end",
    ]);
    const sw = m.snapshot().items.find((i) => i.kind === "switch");
    expect(sw).toMatchObject({
      from: { model: "claude-opus-5-5", effort: "xhigh" },
      to: { model: "claude-sonnet-5-5", effort: "medium" },
    });
  });

  test("a turn that names no model (Auto) never borrows the last turn's: turnModel is the running turn's own", () => {
    cursor = 0;
    const m = new SessionModel();
    m.apply(ev("turn.started", { engine: "claude-agent", model: "claude-opus-5-5" }));
    expect(m.snapshot().turnModel).toBe("claude-opus-5-5");
    m.apply(ev("turn.done", { status: "completed" }));
    expect(m.snapshot().turnModel).toBeUndefined();
    m.apply(ev("turn.started", { engine: "claude-agent" }));
    const auto = m.snapshot();
    expect(auto.running).toBe(true);
    expect(auto.turnModel).toBeUndefined();
    // The last model-bearing start still stands for what the composer offers next.
    expect(auto.turn?.model).toBe("claude-opus-5-5");
  });
});

describe("state/unseen", () => {
  test("chats let go of stay attached, the most recent ones; the oldest detaches past the limit", () => {
    const unseen = unseenSessions(2);
    const detached: string[] = [];
    const a = {};
    const b = {};
    const c = {};
    unseen.keep(a, () => detached.push("a"));
    unseen.keep(b, () => detached.push("b"));
    expect(detached).toEqual([]);
    unseen.keep(c, () => detached.push("c"));
    expect(detached).toEqual(["a"]);
    expect(unseen.has(a)).toBe(false);
    expect(unseen.has(b) && unseen.has(c)).toBe(true);
  });

  test("a chat shown again is taken back still attached, and no longer counts against the limit", () => {
    const unseen = unseenSessions(1);
    const detached: string[] = [];
    const a = {};
    const b = {};
    unseen.keep(a, () => detached.push("a"));
    expect(unseen.take(a)).toBe(true);
    expect(unseen.take(a)).toBe(false);
    unseen.keep(b, () => detached.push("b"));
    expect(detached).toEqual([]);
  });

  test("let go of again, a chat counts as the most recent", () => {
    const unseen = unseenSessions(2);
    const detached: string[] = [];
    const a = {};
    const b = {};
    const c = {};
    unseen.keep(a, () => detached.push("a"));
    unseen.keep(b, () => detached.push("b"));
    unseen.keep(a, () => detached.push("a"));
    unseen.keep(c, () => detached.push("c"));
    expect(detached).toEqual(["b"]);
  });
});

describe("state/workspace-feed", () => {
  const ws = (id: string, over: Partial<Workspace> = {}): Workspace =>
    ({
      id,
      title: id,
      status: "idle",
      updated_at: "2026-10-17T10:00:00Z",
      ...over,
    }) as unknown as Workspace;
  const list = (...all: Workspace[]) => new Map(all.map((w) => [w.id, w]));

  test("a pushed change lands at once, keeping the chat's place", () => {
    const before = list(ws("a"), ws("b"));
    const after = applyWorkspaceChange(
      before,
      ws("b", { status: "working", updated_at: "2026-10-17T10:01:00Z" }),
    );
    expect([...after.keys()]).toEqual(["a", "b"]);
    expect(after.get("b")?.status).toBe("working");
  });

  test("a new chat goes first, as workspace.list orders them", () => {
    expect([...applyWorkspaceChange(list(ws("a")), ws("new")).keys()]).toEqual(["new", "a"]);
  });

  test("an archived chat leaves the list; the Chief never joins it", () => {
    expect([
      ...applyWorkspaceChange(list(ws("a"), ws("b")), ws("a", { status: "archived" })).keys(),
    ]).toEqual(["b"]);
    const before = list(ws("a"));
    expect(applyWorkspaceChange(before, ws("chief", { kind: "chief" }))).toBe(before);
    expect(applyWorkspaceChange(before, ws("gone", { status: "archived" }))).toBe(before);
  });

  test("a push that changes nothing keeps the same list, so nothing re-renders", () => {
    const before = list(ws("a"));
    expect(applyWorkspaceChange(before, ws("a"))).toBe(before);
  });

  test("a poll that read the store before a push does not undo it; an older push loses to a newer poll", () => {
    const polled = list(ws("a", { status: "working", updated_at: "2026-10-17T10:00:00Z" }));
    expect(
      withPushes(polled, [
        ws("a", { status: "needs_input", updated_at: "2026-10-17T10:00:05Z" }),
      ]).get("a")?.status,
    ).toBe("needs_input");
    const newer = list(ws("a", { status: "idle", updated_at: "2026-10-17T10:00:09Z" }));
    expect(
      withPushes(newer, [ws("a", { status: "working", updated_at: "2026-10-17T10:00:05Z" })]).get(
        "a",
      )?.status,
    ).toBe("idle");
    // A chat archived while the poll was out stays gone.
    expect(
      withPushes(polled, [ws("a", { status: "archived", updated_at: "2026-10-17T10:00:05Z" })]).has(
        "a",
      ),
    ).toBe(false);
  });

  test("the catch-up poll is slow, slower while nobody is looking", () => {
    expect(catchUpMs(true)).toBeGreaterThanOrEqual(5_000);
    expect(catchUpMs(false)).toBeGreaterThan(catchUpMs(true));
  });
});

describe("state/workspace-paths", () => {
  const root = "/Users/me/state/worktrees/repo/fix-retry--e658b536";

  test("a path inside the chat's folder reads relative to it; anything else stays as it was", () => {
    expect(workspacePath(`${root}/retry.ts`, root)).toBe("retry.ts");
    expect(workspacePath(`${root}/src/a/b.ts`, `${root}/`)).toBe("src/a/b.ts");
    expect(workspacePath(root, root)).toBe(".");
    // A sibling folder that only shares the prefix is outside.
    expect(workspacePath(`${root}-other/retry.ts`, root)).toBe(`${root}-other/retry.ts`);
    expect(workspacePath("/etc/hosts", root)).toBe("/etc/hosts");
    expect(workspacePath("src/a.ts", root)).toBe("src/a.ts");
    expect(workspacePath(`${root}/retry.ts`, null)).toBe(`${root}/retry.ts`);
    // macOS: /tmp is /private/tmp, and an engine may report either.
    expect(workspacePath("/private/tmp/w/docs/a.md", "/tmp/w")).toBe("docs/a.md");
    expect(workspacePath("/tmp/w/docs/a.md", "/private/tmp/w/")).toBe("docs/a.md");
    expect(workspacePath("/private/var/w", "/var/w")).toBe(".");
    expect(isAbsolutePath("/x")).toBe(true);
    expect(isAbsolutePath("C:\\x")).toBe(true);
    expect(isAbsolutePath("src/x")).toBe(false);
  });

  test("a path inside a Windows folder reads relative to it, written with either separator in any case", () => {
    const win = String.raw`C:\Users\me\proj`;
    expect(workspacePath(String.raw`C:\Users\me\proj\src\app.ts`, win)).toBe("src/app.ts");
    expect(workspacePath("C:/Users/me/proj/src/app.ts", `${win}\\`)).toBe("src/app.ts");
    expect(workspacePath(String.raw`c:\users\me\proj`, win)).toBe(".");
    expect(workspacePath(String.raw`C:\Users\me\proj-other\a.ts`, win)).toBe(
      String.raw`C:\Users\me\proj-other\a.ts`,
    );
    expect(workspacePath(String.raw`C:\Users\me\proj\..\other\a.ts`, win)).toBe(
      String.raw`C:\Users\me\proj\..\other\a.ts`,
    );
    expect(workspacePath("src/a.ts", win)).toBe("src/a.ts");
  });

  test("file artifacts take the relative path fs.read accepts; the list is kept when nothing changes", () => {
    const file = (path: string): Artifact => ({
      kind: "file",
      id: `${path}:file`,
      itemId: path,
      title: "retry.ts",
      meta: "Edited",
      path,
      change: "edited",
      added: null,
      removed: null,
      diff: null,
      status: "done",
    });
    const code: Artifact = {
      kind: "code",
      id: "c",
      itemId: "a",
      title: "TypeScript",
      meta: "3 lines",
      code: "x",
      language: "ts",
      line: 1,
    };
    const out = withWorkspacePaths([file(`${root}/retry.ts`), code], root);
    expect(out.map((a) => (a.kind === "file" ? a.path : a.kind))).toEqual(["retry.ts", "code"]);
    const relative = [file("retry.ts"), code];
    expect(withWorkspacePaths(relative, root)).toBe(relative);
    expect(withWorkspacePaths(out, null)).toBe(out);
    // The same artifacts again (a streamed token): the same copy, so no transcript row sees a new prop (upstream #27420).
    const list = [file(`${root}/retry.ts`), code];
    expect(withWorkspacePaths(list, root)).toBe(withWorkspacePaths(list, root));
    const grown = [...list, file(`${root}/b.ts`)];
    expect(withWorkspacePaths(grown, root)[0]).toBe(withWorkspacePaths(list, root)[0]);
    expect(sameArtifacts(withWorkspacePaths([...list], root), withWorkspacePaths(list, root))).toBe(
      true,
    );
    // Another folder reads them afresh.
    expect(
      withWorkspacePaths(list, "/Users/me").map((a) => (a.kind === "file" ? a.path : a.kind)),
    ).toEqual([`state/worktrees/repo/fix-retry--e658b536/retry.ts`, "code"]);
  });

  test("a line's text names a file in the chat's folder relatively, whichever spelling of macOS's /tmp the engine used", () => {
    expect(workspaceText(`Edited ${root}/retry.ts`, root)).toBe("Edited retry.ts");
    expect(workspaceText("/private/tmp/wt/index.html", "/tmp/wt")).toBe("index.html");
    expect(workspaceText("/tmp/wt/index.html and /private/tmp/wt/a.ts", "/private/tmp/wt")).toBe(
      "index.html and a.ts",
    );
    expect(workspaceText("/tmp/wt", "/tmp/wt")).toBe(".");
  });

  test("a line's text names a file in a Windows chat's folder relatively, whichever separator and case the engine used", () => {
    const win = String.raw`C:\Users\me\proj`;
    expect(workspaceText(String.raw`Edited C:\Users\me\proj\src\a.ts`, win)).toBe(
      String.raw`Edited src\a.ts`,
    );
    expect(workspaceText("Read C:/Users/me/proj/src/a.ts", `${win}\\`)).toBe("Read src/a.ts");
    expect(workspaceText(String.raw`c:\users\me\proj\a.ts, C:\Users\me\proj\b.ts`, win)).toBe(
      "a.ts, b.ts",
    );
    expect(workspaceText("C:/Users/me/proj", win)).toBe(".");
    // A sibling folder that only shares the prefix is outside.
    expect(workspaceText(String.raw`C:\Users\me\proj-other\a.ts`, win)).toBe(
      String.raw`C:\Users\me\proj-other\a.ts`,
    );
    expect(
      workspaceText(String.raw`Read \\server\share\proj\a.ts`, String.raw`\\server\share\proj`),
    ).toBe("Read a.ts");
  });

  test("a path is outside the chat's folder only when it stays absolute against it", () => {
    expect(outsideWorkspace("src/a.ts", "/repo")).toBe(false);
    expect(outsideWorkspace("/repo/src/a.ts", "/repo")).toBe(false);
    expect(outsideWorkspace("/private/tmp/w/a.ts", "/tmp/w")).toBe(false);
    expect(outsideWorkspace("/tmp/result.txt", "/repo")).toBe(true);
    expect(outsideWorkspace("C:\\Users\\me\\repo\\a.ts", "C:\\Users\\me\\repo")).toBe(false);
    expect(outsideWorkspace("D:\\out.txt", "C:\\Users\\me\\repo")).toBe(true);
  });
});
