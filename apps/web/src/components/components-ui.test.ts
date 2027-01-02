import offer from "../routes/settings/code-plans-offer.fixture.json";
import { THIS_COMPUTER, thisComputer } from "../lib/platform.ts";
import { PRIVATE_WORDS, planDollars } from "../routes/settings/plan-dollars.fixture.ts";
import { type UpdateState } from "../state/desktop.ts";
import { type WorkspaceView } from "../state/model.ts";
import { type TranscriptItem } from "../state/transcript-model.ts";
import { levelsOf } from "./ChiefControls.tsx";
import { updateLine } from "./DesktopAppSettings.tsx";
import { otherRuntimes } from "./RuntimeTargets.tsx";
import { showsSyncPrompt, syncAnswer } from "./SyncPrompt.tsx";
import {
  EMPTY,
  INKS,
  MAX_PIXELS,
  arrowHead,
  clock,
  commit,
  copyName,
  copyScale,
  fitScale,
  halo,
  isSlip,
  redo,
  toolForKey,
  type Mark,
  type TextEdit,
  undo,
  withText,
} from "./annotate/model.ts";
import { cloneWay } from "./clone-error.ts";
import {
  CloudAvailableSwitch,
  connectorCloudView,
  optInRepository,
  profileItemFor,
  profileItemView,
  serverKeysWhere,
  type ProfileStatus,
} from "./cloud/trust.tsx";
import { fileBox, takeFilesIn, type FileBox, watchFileBoxes } from "./compose-event.ts";
import {
  COMMANDS,
  engineCommandsFor,
  leadingCommand,
  leadingSlash,
  noteUse,
  rank,
  score,
  skillMentions,
  skillToken,
  skillsFor,
  slashTrigger,
  tildePath,
} from "./composer-complete.ts";
import { findHits, hitCount, occurrences, shownText, stepHit } from "./find/chat-find.ts";
import { jumpTo, onJump, takeJump } from "./find/jump.ts";
import { findable, rowHolds } from "./find/useChatFind.ts";
import { amplitude, markWidth, settleMessageJump, swell } from "./message-rail/MessageRail.tsx";
import { fullWindow, pickOffer } from "./offers-model.ts";
import {
  ago,
  answers,
  candidateSections,
  candidatesFor,
  parentLabel,
  parseAddQuery,
  readAddField,
} from "./project-candidates.ts";
import { historyKey, promptEntries, stepPrompt } from "./prompt-history.ts";
import { markTyped, renamedTo } from "./rename-field.ts";
import { mask } from "./secrets/SecretSheet.tsx";
import { settle } from "./secrets/useSecretCatch.ts";
import {
  EMPTY_DRAFT,
  changeDraft,
  draftFromWire,
  matchChats,
  pieces,
  pillDeletion,
  pluginMention,
  refEdit,
  relink,
  serializeDraft,
  snapCaret,
  type Draft,
} from "./thread-refs.ts";
import { rows } from "./transcript/rows.ts";
import { typesCharacter } from "./type-to-focus.ts";
import {
  COLUMN_STATS,
  grew,
  offersUnlock,
  paidPlan,
  planColumns,
  recommended,
  unlockedLine,
  usageSlot,
} from "./unlock-model.ts";
import {
  extractKnownSecrets,
  formatThreadReference,
  type AccountSummary,
  type ChiefProfile,
  type CloudStatus,
  type CodeOffer,
  type EngineDescriptor,
  type ProjectCandidate,
} from "@caveman-app/session-protocol";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, test, vi } from "vitest";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("components/DesktopAppSettings", () => {
  const base: UpdateState = {
    status: "idle",
    version: "0.4.2",
    channel: "stable",
    buildChannel: "stable",
    next: null,
    message: null,
    percent: null,
    failed: null,
    notes: [],
    notApplied: null,
  };

  test("Settings > General says where the updater is in one sentence", () => {
    expect(
      updateLine({
        ...base,
        status: "disabled",
        message: "Updates are off in development builds.",
      }),
    ).toBe("Updates are off in development builds.");
    expect(updateLine({ ...base, status: "checking", channel: "nightly" })).toBe(
      "Checking for Nightly updates…",
    );
    expect(
      updateLine({
        ...base,
        status: "downloading",
        next: "0.4.3-nightly.20261109.12",
        percent: 40,
      }),
    ).toBe("Downloading 0.4.3-nightly.20261109.12 (40%)…");
    expect(updateLine({ ...base, status: "ready", next: "0.4.3" })).toBe(
      "0.4.3 is ready. It installs when you quit, or now.",
    );
    expect(updateLine({ ...base, status: "error", failed: "check", message: "offline" })).toBe(
      "Couldn't check for updates: offline.",
    );
    expect(
      updateLine({
        ...base,
        status: "error",
        failed: "download",
        next: "0.4.3",
        message: "checksum",
      }),
    ).toBe("Couldn't download 0.4.3: checksum. It tries again at the next check.");
    expect(updateLine({ ...base, status: "current" })).toBe("Up to date.");
  });

  test("a Nightly build switched back to Stable says it stays until a newer Stable, never older", () => {
    expect(
      updateLine({
        ...base,
        status: "current",
        version: "0.4.3-nightly.20261109.12",
        buildChannel: "nightly",
      }),
    ).toBe("Up to date: this Nightly build stays until a Stable release newer than it is out.");
  });

  test("an older desktop's state, without channels, still reads", () => {
    expect(updateLine({ status: "ready", version: "0.1.0", next: "0.2.0" })).toBe(
      "0.2.0 is ready. It installs when you quit, or now.",
    );
    expect(updateLine({ status: "checking", version: "0.1.0" })).toBe(
      "Checking for Stable updates…",
    );
  });
});

describe("components/RuntimeTargets", () => {
  test("the new chat dialog offers every other online runtime of yours, Macs first, never the window's own twice", () => {
    const runtimes = [
      {
        runtime_id: "rt-cloud-b",
        computer_id: "pc-cloud-b",
        name: "widgets",
        kind: "cloud" as const,
        online: true,
      },
      {
        runtime_id: "rt-mac",
        computer_id: "pc-mac",
        name: "Julius's MacBook",
        kind: "laptop" as const,
        online: true,
      },
      {
        runtime_id: "rt-studio",
        computer_id: "pc-studio",
        name: "Studio",
        kind: "laptop" as const,
        online: false,
      },
      {
        runtime_id: "rt-cloud-a",
        computer_id: "pc-cloud-a",
        name: "api",
        kind: "cloud" as const,
        online: true,
      },
      {
        runtime_id: "rt-home",
        computer_id: "pc-home",
        name: "This one",
        kind: "laptop" as const,
        online: true,
      },
      {
        runtime_id: "rt-own",
        computer_id: "pc-own",
        name: "",
        kind: "laptop" as const,
        online: true,
      },
    ];
    expect(otherRuntimes(runtimes, ["rt-home", null]).map((t) => t.runtimeId)).toEqual([
      "rt-own",
      "rt-mac",
      "rt-cloud-a",
      "rt-cloud-b",
    ]);
    expect(otherRuntimes(runtimes, ["rt-home", "rt-own"]).map((t) => t.name)).toEqual([
      "Julius's MacBook",
      "api",
      "widgets",
    ]);
    expect(otherRuntimes(runtimes, [undefined]).find((t) => t.runtimeId === "rt-own")?.name).toBe(
      "A Mac",
    );
    expect(otherRuntimes([], [])).toEqual([]);
  });

  test("each other runtime carries its computer, the target a move names", () => {
    const runtimes = [
      {
        runtime_id: "rt-studio",
        computer_id: "pc-studio",
        name: "Studio",
        kind: "laptop" as const,
        online: true,
      },
      {
        runtime_id: "rt-box",
        computer_id: "pc-box",
        name: "api",
        kind: "cloud" as const,
        online: true,
      },
    ];
    expect(otherRuntimes(runtimes, []).map((t) => [t.runtimeId, t.computerId])).toEqual([
      ["rt-studio", "pc-studio"],
      ["rt-box", "pc-box"],
    ]);
  });
});

describe("components/annotate/model", () => {
  const box: Mark = { kind: "rect", color: "#e5484d", width: 4, from: [0, 0], to: [10, 10] };
  const line: Mark = { kind: "line", color: "#e5484d", width: 4, from: [0, 0], to: [10, 0] };
  const words: Mark = { kind: "text", color: "#e5484d", size: 18, at: [5, 5], text: "here" };

  describe("history", () => {
    it("takes steps back and puts them back", () => {
      const one = commit(EMPTY, [box]);
      const two = commit(one, [box, line]);
      expect(undo(two).marks).toEqual([box]);
      expect(undo(undo(two)).marks).toEqual([]);
      expect(redo(undo(two)).marks).toEqual([box, line]);
    });

    it("stops at either end", () => {
      expect(undo(EMPTY)).toBe(EMPTY);
      const one = commit(EMPTY, [box]);
      expect(redo(one)).toBe(one);
    });

    it("a new step drops what was taken back", () => {
      const back = undo(commit(commit(EMPTY, [box]), [box, line]));
      const next = commit(back, [box, words]);
      expect(next.future).toEqual([]);
      expect(redo(next)).toBe(next);
    });

    it("the same marks are no step", () => {
      const one = commit(EMPTY, [box]);
      expect(commit(one, one.marks)).toBe(one);
    });

    it("clearing can be taken back", () => {
      const cleared = commit(commit(EMPTY, [box, line]), []);
      expect(cleared.marks).toEqual([]);
      expect(undo(cleared).marks).toEqual([box, line]);
    });
  });

  describe("withText", () => {
    const fresh: TextEdit = {
      index: null,
      color: "#ffffff",
      size: 20,
      at: [3, 4],
      text: "fix this  \n",
    };

    it("adds new words, without the space typed after them", () => {
      expect(withText([box], fresh)).toEqual([
        box,
        { kind: "text", color: "#ffffff", size: 20, at: [3, 4], text: "fix this" },
      ]);
    });

    it("keeps a line break inside the words", () => {
      expect(withText([], { ...fresh, text: "one\ntwo" })[0]).toMatchObject({ text: "one\ntwo" });
    });

    it("nothing typed is no mark", () => {
      const marks = [box];
      expect(withText(marks, { ...fresh, text: "  \n " })).toBe(marks);
    });

    it("changes words taken up again, in their place", () => {
      const next = withText([box, words, line], {
        index: 1,
        color: words.color,
        size: 18,
        at: [5, 5],
        text: "there",
      });
      expect(next).toEqual([box, { ...words, text: "there" }, line]);
    });

    it("words taken up and left alone are no step", () => {
      const marks = [box, words];
      expect(
        withText(marks, { index: 1, color: words.color, size: 18, at: [5, 5], text: "here" }),
      ).toBe(marks);
    });

    it("words emptied are removed", () => {
      expect(
        withText([box, words], { index: 1, color: words.color, size: 18, at: [5, 5], text: "" }),
      ).toEqual([box]);
    });
  });

  describe("fitScale", () => {
    it("shows a screenshot whole, a phone's too", () => {
      expect(fitScale(2000, 1000, 1000, 800)).toBe(0.5);
      expect(fitScale(1000, 2000, 1000, 800)).toBe(0.4);
      expect(fitScale(1170, 2532, 1400, 800)).toBeCloseTo(800 / 2532);
    });

    it("grows a small image, up to 3x", () => {
      expect(fitScale(200, 100, 1000, 800)).toBe(3);
      expect(fitScale(400, 300, 1000, 800)).toBe(2.5);
      expect(fitScale(50, 60, 1000, 800)).toBe(3);
    });

    it("a full-page capture takes the width and scrolls, at no more than its own size", () => {
      expect(fitScale(1440, 12000, 1000, 800)).toBeCloseTo(1000 / 1440);
      expect(fitScale(800, 9000, 1000, 800)).toBe(1);
    });

    it("is 1 before the stage or the picture has a size", () => {
      expect(fitScale(0, 0, 1000, 800)).toBe(1);
      expect(fitScale(100, 100, -48, -48)).toBe(1);
    });
  });

  describe("copyScale", () => {
    it("a picture shown at its size or smaller is copied at its size", () => {
      expect(copyScale(2000, 1000, 0.5)).toBe(1);
      expect(copyScale(1280, 800, 1)).toBe(1);
    });

    it("one shown enlarged is copied at the next whole multiple, so marks sized for the screen still read", () => {
      // 18px words on a 300 x 150 crop shown at 3x are 6px of its own pixels: 18px again in a 900 x 450 copy.
      expect(copyScale(300, 150, 3)).toBe(3);
      expect(copyScale(1000, 700, 1.2)).toBe(2);
      expect(copyScale(400, 300, 2.5)).toBe(3);
    });

    it("never asks for more pixels than a canvas draws", () => {
      expect(copyScale(5000, 4000, 0.2)).toBeCloseTo(Math.sqrt(MAX_PIXELS / (5000 * 4000)));
      const k = copyScale(3000, 2500, 1.4);
      expect(k).toBeGreaterThan(1);
      expect(3000 * k * 2500 * k).toBeLessThanOrEqual(MAX_PIXELS + 1);
    });
  });

  describe("shapes", () => {
    it("a drag shorter than the minimum is a click", () => {
      expect(isSlip([0, 0], [2, 2], 4)).toBe(true);
      expect(isSlip([0, 0], [3, 4], 4)).toBe(false);
    });

    it("an arrow's head sits on its tip, square to the shaft", () => {
      const { neck, wings } = arrowHead([0, 0], [100, 0], 4);
      expect(neck).toEqual([82, 0]);
      expect(wings).toEqual([
        [82, 9],
        [82, -9],
      ]);
    });

    it("a short arrow keeps a head shorter than itself", () => {
      const { neck } = arrowHead([0, 0], [10, 0], 4);
      expect(neck[0]).toBeCloseTo(3);
    });

    it("an arrow with no length has a head anyway", () => {
      const { neck, wings } = arrowHead([5, 5], [5, 5], 4);
      for (const n of [...neck, ...wings.flat()]) expect(Number.isFinite(n)).toBe(true);
    });
  });

  describe("halo", () => {
    it("is dark around light inks and light around the rest", () => {
      const dark = "rgba(0, 0, 0, 0.6)";
      const light = "rgba(255, 255, 255, 0.9)";
      const by = Object.fromEntries(INKS.map((ink) => [ink.label, halo(ink.value)]));
      expect(by).toEqual({
        Red: light,
        Orange: dark,
        Yellow: dark,
        Green: light,
        Blue: light,
        White: dark,
        Black: light,
      });
    });
  });

  describe("toolForKey", () => {
    it("names a tool by its key, in either case", () => {
      expect(["p", "R", "o", "a", "L", "t"].map(toolForKey)).toEqual([
        "pen",
        "rect",
        "ellipse",
        "arrow",
        "line",
        "text",
      ]);
      expect(toolForKey("x")).toBeNull();
      expect(toolForKey("Enter")).toBeNull();
    });
  });

  describe("copyName", () => {
    it("names the copy after the file", () => {
      expect(copyName("shot.png", true, "image/png")).toBe("shot-annotated.png");
      expect(copyName("photo.JPG", true, "image/jpeg")).toBe("photo-annotated.jpg");
      expect(copyName("run.webm", false, "image/png")).toBe("run-frame.png");
    });

    it("a copy marked up again keeps one suffix", () => {
      expect(copyName("shot-annotated.png", true, "image/png")).toBe("shot-annotated.png");
      expect(copyName("run-frame.png", true, "image/png")).toBe("run-annotated.png");
    });

    it("a name with no extension, or none at all, still gets one", () => {
      expect(copyName("Pasted image", true, "image/png")).toBe("Pasted image-annotated.png");
      expect(copyName("", true, "image/png")).toBe("image-annotated.png");
    });
  });

  describe("clock", () => {
    it("reads minutes, seconds and tenths", () => {
      expect(clock(0)).toBe("0:00.0");
      expect(clock(7.46)).toBe("0:07.4");
      expect(clock(67.4)).toBe("1:07.4");
      expect(clock(Number.NaN)).toBe("0:00.0");
      expect(clock(Number.POSITIVE_INFINITY)).toBe("0:00.0");
    });
  });
});

describe("components/chief-controls", () => {
  const profile = (own: Partial<Pick<ChiefProfile, "autonomy" | "updates">> = {}) =>
    own as Pick<ChiefProfile, "autonomy" | "updates">;

  describe("a Chief's levels", () => {
    test("its own autonomy, else Settings', else Start; updates are never read", () => {
      expect(levelsOf(null, null).autonomy.id).toBe(2);
      expect(levelsOf(profile(), { chief_autonomy: 1 }).autonomy.id).toBe(1);
      expect(
        levelsOf(profile({ autonomy: 3, updates: "results" }), { chief_autonomy: 1 }).autonomy.id,
      ).toBe(3);
      // Set back to Settings' (null while the save is under way) reads as unset.
      expect(levelsOf({ autonomy: null } as never, null).autonomy.id).toBe(2);
      expect(Object.keys(levelsOf(profile({ updates: "everything" }), null))).toEqual(["autonomy"]);
    });
  });
});

describe("components/clone-error", () => {
  describe("cloneWay", () => {
    test("a failed login is a sign in", () => {
      expect(
        cloneWay("could not clone https://github.com/acme/widget.git: authentication failed"),
      ).toBe("sign-in");
      expect(
        cloneWay(
          "could not clone acme/widget: repository not found, or private and git has no sign-in for it here",
        ),
      ).toBe("sign-in");
      expect(
        cloneWay(
          "GitHub refused the credentials for acme/widget: sign in to GitHub again, then retry.",
        ),
      ).toBe("sign-in");
      expect(
        cloneWay(
          "fatal: could not read Username for 'https://github.com': terminal prompts disabled",
        ),
      ).toBe("sign-in");
      expect(cloneWay("git@github.com: Permission denied (publickey).")).toBe("sign-in");
      expect(cloneWay("The requested URL returned error: 403")).toBe("sign-in");
    });
    test("a network error, a timeout or anything unknown is a retry", () => {
      expect(cloneWay("could not clone https://github.com/acme/widget.git: network error")).toBe(
        "retry",
      );
      expect(
        cloneWay("Couldn't reach GitHub to read acme/widget; check the connection and retry."),
      ).toBe("retry");
      expect(cloneWay("could not clone acme/widget: git did not finish")).toBe("retry");
      expect(cloneWay("could not clone acme/widget: repository not found")).toBe("retry");
      // A refusal on this computer's disk is not a GitHub sign-in; only SSH's publickey refusal is.
      expect(cloneWay("fatal: could not create work tree dir 'widget': Permission denied")).toBe(
        "retry",
      );
      expect(cloneWay("git@github.com: Permission denied (publickey).")).toBe("sign-in");
      expect(cloneWay("Request timed out")).toBe("retry");
      expect(cloneWay("")).toBe("retry");
    });
  });
});

describe("components/cloud/trust", () => {
  describe("a connector's Cloud badge", () => {
    it("offers Move to Cloud for a sign-in this Mac made before linking, and only for that", () => {
      expect(
        connectorCloudView({ status: "connected", held_by: "this_computer", auth: "oauth" }),
      ).toMatchObject({ label: `${THIS_COMPUTER} only — signed in before Cloud`, move: true });
      expect(
        connectorCloudView({ status: "connected", held_by: "cloud", auth: "oauth" }),
      ).toMatchObject({ label: "Sign-in on Cloud", move: false });
      // This Mac's gh login is not moved: Cloud's GitHub login is connected in the console.
      expect(
        connectorCloudView({ status: "connected", held_by: "this_computer", auth: "github" }),
      ).toMatchObject({ move: false });
      expect(
        connectorCloudView({
          status: "needs_sign_in",
          problem: "Linear refused the refresh token.",
        }),
      ).toMatchObject({ label: "Reconnect", move: false });
      expect(connectorCloudView({ status: "needs_sign_in" })).toBeNull();
    });

    it("shows the Mac-only endpoint even while its OAuth connection still needs sign-in", () => {
      const reason = "it reaches 127.0.0.1, a service on This Mac";
      const item = { kind: "server" as const, id: "loopback", cloud: "mac_only" as const, reason };
      expect(
        connectorCloudView(
          { status: "needs_sign_in", problem: "Sign in to the server", auth: "oauth" },
          item,
        ),
      ).toEqual({
        tone: "neutral",
        label: `${THIS_COMPUTER} only — ${reason}`,
        title: `${THIS_COMPUTER} only: ${reason}`,
        move: false,
      });
    });

    it("does not mistake a Cloud-held sign-in for a reachable MCP endpoint", () => {
      const item = {
        kind: "server" as const,
        id: "private",
        cloud: "needs_runtime" as const,
        reason: "the private network must be available on the computer",
      };
      expect(
        connectorCloudView({ status: "connected", held_by: "cloud", auth: "oauth" }, item),
      ).toEqual({
        tone: "yellow",
        label: `Needs setup in Cloud — ${item.reason}`,
        title: `Your Cloud computers get it, but ${item.reason}.`,
        move: false,
      });
    });

    it("says why only this Mac holds a sign-in Cloud cannot make, and offers no move", () => {
      const reason =
        "Signed in on this Mac only, because Caveman Cloud refused it: The server did not answer, so Caveman cannot find how to sign in to it.";
      for (const status of ["connected", "signing_in"]) {
        expect(
          connectorCloudView({
            status,
            held_by: "this_computer",
            held_reason: reason,
            auth: "oauth",
          }),
        ).toEqual({
          tone: "neutral",
          label: `${THIS_COMPUTER} only — Cloud can't sign in to it`,
          title: reason,
          move: false,
        });
      }
    });
  });

  describe("a plugin, server or skill's Cloud badge", () => {
    it("claims only what This Mac checked: a server is synced, never shown working, until it lists its tools on a computer", () => {
      expect(profileItemView({ kind: "server", id: "files", cloud: "runs" })).toMatchObject({
        tone: "green",
        label: "Synced to Cloud",
      });
      expect(profileItemView({ kind: "plugin", id: "kit@kit", cloud: "runs" })).toMatchObject({
        tone: "green",
        label: "Works in Cloud",
      });
      // Kept on there, but missing something: not "This Mac only".
      expect(
        profileItemView({
          kind: "server",
          id: "local",
          cloud: "needs_runtime",
          reason:
            "it runs ./server.js from the folder it starts in, so a Cloud computer needs that file too",
        }),
      ).toMatchObject({
        tone: "yellow",
        label:
          "Needs setup in Cloud — it runs ./server.js from the folder it starts in, so a Cloud computer needs that file too",
      });
      expect(
        profileItemView({
          kind: "server",
          id: "dev",
          cloud: "mac_only",
          reason: "it reaches 127.0.0.1, a service on This Mac",
        }),
      ).toMatchObject({
        tone: "neutral",
        label: `${THIS_COMPUTER} only — it reaches 127.0.0.1, a service on This Mac`,
      });
      // A skill without some of its files, or one of several folders of its name, is not shown as working.
      expect(
        profileItemView({
          kind: "skill",
          id: "deploy",
          cloud: "runs",
          reason: "left out: bin/tool (a binary file: only text syncs)",
        }),
      ).toMatchObject({
        tone: "yellow",
        label: "Partly in Cloud — left out: bin/tool (a binary file: only text syncs)",
      });
    });

    it("finds a home skill's line by its path, so same-named folders each show their own outcome", () => {
      const status: ProfileStatus = {
        state: "ok",
        items: [
          {
            kind: "skill",
            id: "deploy",
            cloud: "runs",
            reason: "~/.codex/skills/deploy, named the same with other files, stays on This Mac",
            path: "/h/.claude/skills/deploy/SKILL.md",
          },
          {
            kind: "skill",
            id: "deploy",
            cloud: "skipped",
            reason: "~/.claude/skills/deploy has a skill of the same name with other files",
            path: "/h/.codex/skills/deploy/SKILL.md",
          },
        ],
      };
      expect(
        profileItemFor(status, "skill", ["deploy"], "/h/.codex/skills/deploy/SKILL.md")?.cloud,
      ).toBe("skipped");
      expect(
        profileItemFor(status, "skill", ["deploy"], "/h/.claude/skills/deploy/SKILL.md")?.cloud,
      ).toBe("runs");
      expect(
        profileItemFor(status, "skill", ["deploy"], "/h/.agents/skills/other/SKILL.md"),
      ).toBeUndefined();
      // A runtime that names no paths (a Cloud computer's own lines) cannot say anything about a home folder.
      expect(
        profileItemFor(
          { state: "ok", items: [{ kind: "skill", id: "deploy", cloud: "runs" }] },
          "skill",
          ["deploy"],
          "/h/.claude/skills/deploy/SKILL.md",
        ),
      ).toBeNull();
    });
  });

  describe("server keys on Cloud computers", () => {
    it("says who else can read them where servers share the agents' user", () => {
      expect(serverKeysWhere("linear", true)).toBe(
        "the linear server's process; commands your agents run on that computer can read them too",
      );
      expect(serverKeysWhere("linear", false)).toBe(
        "the linear server's process, which runs as its own user there, apart from the commands your agents run",
      );
    });
  });

  describe("Use on Cloud when starting a Cloud workspace", () => {
    it("answers Cloud's refusal instead of failing the start", async () => {
      const refused = {
        call: () =>
          Promise.reject({ error: { code: -32000, message: "Caveman Cloud did not answer." } }),
      };
      await expect(
        optInRepository(refused as never, { url: "https://github.com/acme/widgets" }),
      ).resolves.toBe("Caveman Cloud did not answer.");
      const sent: Array<[string, unknown]> = [];
      const ok = {
        call: (m: string, p: unknown) => (
          sent.push([m, p]),
          Promise.resolve({
            repository: "github.com/acme/widgets",
            available: true,
            names: ["API_TOKEN"],
          })
        ),
      };
      await expect(
        optInRepository(ok as never, { url: "https://github.com/acme/widgets" }),
      ).resolves.toBeUndefined();
      expect(sent).toEqual([
        [
          "cloud.secrets.set_available",
          {
            request_id: expect.any(String),
            repo: { url: "https://github.com/acme/widgets" },
            available: true,
          },
        ],
      ]);
    });
  });

  describe("Settings > Secrets: a repository's Cloud switch", () => {
    const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

    it("names the values Cloud holds while the switch is off, instead of saying they stay on this computer", () => {
      // Add from this Mac sent STRIPE_KEY (cloud.secrets.set_available with names); the repository's switch stayed off.
      const html = renderToStaticMarkup(
        createElement(CloudAvailableSwitch, {
          target: "repository",
          owner: "github.com/acme/gadgets",
          names: ["AWS_SECRET", "STRIPE_KEY"],
          held: ["STRIPE_KEY"],
          available: false,
          onSet: async () => {},
        }),
      );
      expect(html).toContain('aria-checked="false"');
      expect(text(html)).not.toContain("the values stay on");
      expect(text(html)).toContain("Caveman keeps an encrypted copy of STRIPE_KEY");
      expect(text(html)).toContain(`The other values stay on ${thisComputer}.`);
    });

    it("says the values stay on this computer when Cloud holds none of them", () => {
      const html = renderToStaticMarkup(
        createElement(CloudAvailableSwitch, {
          target: "repository",
          owner: "github.com/acme/gadgets",
          names: ["AWS_SECRET", "STRIPE_KEY"],
          held: [],
          available: false,
          onSet: async () => {},
        }),
      );
      expect(text(html)).toContain(
        `Off: the values stay on ${thisComputer}. Cloud computers start without them.`,
      );
    });
  });
});

describe("components/compose-event", () => {
  const box = (): FileBox => ({ take: async () => null, focus: () => undefined });

  it("a box on screen takes pictures for its name, until it goes", () => {
    const a = box();
    expect(fileBox("chat")).toBeNull();
    const gone = takeFilesIn("chat", a);
    expect(fileBox("chat")).toBe(a);
    expect(fileBox("other")).toBeNull();
    expect(fileBox(null)).toBeNull();
    gone();
    expect(fileBox("chat")).toBeNull();
  });

  it("the same chat in two panes: the later box takes them, and the first still does once the later goes", () => {
    const first = box();
    const later = box();
    const firstGone = takeFilesIn("chat", first);
    const laterGone = takeFilesIn("chat", later);
    expect(fileBox("chat")).toBe(later);
    laterGone();
    expect(fileBox("chat")).toBe(first);
    firstGone();
    expect(fileBox("chat")).toBeNull();
  });

  it("the first of two going leaves the later one", () => {
    const first = box();
    const later = box();
    const firstGone = takeFilesIn("chat", first);
    const laterGone = takeFilesIn("chat", later);
    firstGone();
    expect(fileBox("chat")).toBe(later);
    laterGone();
  });

  it("says so whenever a box comes or goes", () => {
    const watcher = vi.fn();
    const stop = watchFileBoxes(watcher);
    const gone = takeFilesIn("chat", box());
    gone();
    expect(watcher).toHaveBeenCalledTimes(2);
    stop();
    takeFilesIn("chat", box())();
    expect(watcher).toHaveBeenCalledTimes(2);
  });
});

describe("components/composer-complete", () => {
  const names = (q: string) =>
    rank(
      COMMANDS,
      q,
      (c) => c.names,
      (c) => `cmd:${c.id}`,
      (c) => c.description,
    ).map((r) => r.name);

  test("the scorer: whole name, then its start, a word's start, anywhere, then letters in order", () => {
    const order = ["review", "reviewer-guide", "code-review", "prereview", "rxexvxiew"].map(
      (t) => score("review", t)?.score ?? -1,
    );
    expect([...order].sort((a, b) => b - a)).toEqual(order);
    expect(score("comm", "caveman-commit")?.hits).toEqual([8, 9, 10, 11]);
    // Letters in order take the word starts: "cc" lights the two c's that begin words.
    expect(score("cc", "caveman-commit")?.hits).toEqual([0, 8]);
    expect(score("xyz", "review")).toBeNull();
    expect(score("re", "frontend-design")).toBeNull(); // two scattered letters mid-word: noise
    expect(score("rnt", "frontend-design")).not.toBeNull();
    expect(score("", "anything")).toEqual({ score: 0, hits: [] });
  });

  test("commands rank as you type, an alias answers under its own name, a description word answers last", () => {
    expect(names("rev")[0]).toBe("review");
    expect(names("mod")[0]).toBe("model");
    expect(names("clear")[0]).toBe("clear"); // /new's alias, shown as typed
    expect(names("approvals")[0]).toBe("approvals");
    expect(names("comp")[0]).toBe("compact");
    expect(names("summarize")).toContain("compact"); // its description
    expect(names("")).toEqual(COMMANDS.map((c) => c.names[0]));
  });

  test("what was picked lately wins a tie", () => {
    const before = names("")[0];
    noteUse("cmd:settings");
    expect(names("")[0]).toBe("settings");
    expect(names("s")[0]).toBe("settings"); // ties with status, skills, shell…; picked last
    expect(names("st")[0]).toBe("status"); // a better match still wins over a recent one
    noteUse(`cmd:${COMMANDS.find((c) => c.names[0] === before)!.id}`);
  });

  test("the / trigger: commands only when it opens the message, skills anywhere after a space, never in a word or a pill", () => {
    expect(slashTrigger("/", 1)).toEqual({ start: 0, query: "", commands: true });
    expect(slashTrigger("  /rev", 6)).toEqual({ start: 2, query: "rev", commands: true });
    expect(slashTrigger("fix it /cav", 11)).toEqual({ start: 7, query: "cav", commands: false });
    expect(slashTrigger("and/or", 6)).toBeNull();
    expect(slashTrigger("/review now", 11)).toBeNull(); // a space ends it
    // A path is no command, wherever the caret sits in it (upstream #19671).
    expect(slashTrigger("Run /tmp/build.sh", 17)).toBeNull();
    expect(slashTrigger("/etc/hosts", 10)).toBeNull();
    expect(slashTrigger("Use /etc/hosts now", "Use /et".length)).toBeNull();
    expect(slashTrigger("/rev now", 4)).toEqual({ start: 0, query: "rev", commands: true });
    const pill = {
      id: 1,
      workspace_id: "",
      skill: "caveman-commit",
      title: "caveman-commit",
      start: 0,
      end: 15,
    };
    expect(slashTrigger("/caveman-commit", 15, [pill])).toBeNull();
    expect(slashTrigger("/caveman-commit /x", 18, [pill])).toEqual({
      start: 16,
      query: "x",
      commands: false,
    });
  });

  test("a message that opens with a command runs it; one no command owns goes as typed", () => {
    expect(leadingCommand("/rename Auth fix")).toMatchObject({
      command: { id: "rename" },
      args: "Auth fix",
      start: 0,
      end: 7,
    });
    expect(leadingCommand("/clear")).toMatchObject({ command: { id: "new" }, args: "" });
    expect(leadingCommand(" /MODEL opus")).toMatchObject({
      command: { id: "model" },
      args: "opus",
      start: 1,
    });
    expect(leadingCommand("/security-review")).toBeNull(); // Claude Agent's own: sent
    expect(leadingCommand("please /review")).toBeNull();
    expect(leadingCommand("/reviewing")).toBeNull();
    const pill = { id: 1, workspace_id: "", skill: "review", title: "review", start: 0, end: 7 };
    expect(leadingCommand("/review the auth", [pill])).toBeNull(); // a skill pill, not the command
  });

  const skill = (
    over: Partial<Parameters<typeof skillsFor>[0][number]>,
  ): Parameters<typeof skillsFor>[0][number] => ({
    name: "caveman-commit",
    description: "Write a Conventional Commit",
    scope: "me",
    path: "/Users/ada/.claude/skills/caveman-commit/SKILL.md",
    engines: ["claude-agent"],
    enabled: true,
    idle_tokens_estimate: 12,
    ...over,
  });

  test("a skill goes by the name its engine runs it under, in characters a mention holds", () => {
    // Claude Agent runs home and repository skills by folder; Codex by declared name.
    const declared = skill({
      name: "Commit Helper",
      path: "/r/.claude/skills/commit/SKILL.md",
      scope: "project",
    });
    expect(skillToken(declared, "claude-agent")).toBe("commit");
    expect(skillToken(declared, "codex")).toBe("Commit-Helper");
    expect(skillToken(skill({ name: "--odd name!" }), "codex")).toBe("odd-name-");
    expect(tildePath("/Users/ada/.claude/skills/x/SKILL.md")).toBe("~/.claude/skills/x/SKILL.md");
  });

  test("a chat offers the skills its engine loads: on, its own repository's, one per name", () => {
    const all = [
      skill({}),
      skill({
        name: "codex-only",
        path: "/h/.agents/skills/codex-only/SKILL.md",
        engines: ["codex"],
      }),
      skill({ name: "off", path: "/h/.claude/skills/off/SKILL.md", enabled: false }),
      skill({
        name: "here",
        path: "/a/.claude/skills/here/SKILL.md",
        scope: "project",
        project_id: "p1",
      }),
      skill({
        name: "there",
        path: "/b/.claude/skills/there/SKILL.md",
        scope: "project",
        project_id: "p2",
      }),
      skill({
        path: "/x/.claude/skills/caveman-commit/SKILL.md",
        scope: "project",
        project_id: "p1",
      }),
    ];
    expect(skillsFor(all, "claude-agent", "p1").map((s) => s.token)).toEqual([
      "caveman-commit",
      "here",
    ]);
    expect(skillsFor(all, "codex", "p1").map((s) => s.token)).toEqual(["codex-only"]);
    expect(skillsFor(all, undefined, "p1")).toEqual([]);
  });

  test("sent `$name` reads back as a skill only when it names one", () => {
    const text = "$caveman-commit then echo $HOME and $caveman-commit.";
    expect(skillMentions(text, new Set(["caveman-commit"]))).toEqual([
      { start: 0, end: 15, token: "caveman-commit" },
    ]);
    expect(skillMentions("pay $20", new Set(["20"]))).toEqual([]); // starts with a digit: "20" never names a skill here
  });

  test("a picked skill is a pill reading /name that sends $name", () => {
    let d = changeDraft(EMPTY_DRAFT, "fix it /cav", 11);
    const e = refEdit(d.text, 7, 11, {
      workspace_id: "",
      title: "caveman-commit",
      skill: "caveman-commit",
    });
    d = changeDraft(d, d.text.slice(0, 7) + e.insert, 7 + e.insert.length, e.ref);
    expect(d.text).toBe("fix it /caveman-commit ");
    expect(d.refs[0]).toMatchObject({ start: 7, end: 22, skill: "caveman-commit" });
    expect(serializeDraft(d)).toBe("fix it $caveman-commit ");
  });

  test("an engine's own commands: not ones ours answer to, not its skills, one per name, no leading slash", () => {
    const listed = engineCommandsFor(
      [
        { name: "compact" },
        { name: "/security-review", description: "Review the branch" },
        { name: "caveman-commit" },
        { name: "security-review" },
        { name: "Init" },
        { name: "pr-comments", hint: "[pr]" },
      ],
      new Set(["caveman-commit"]),
    );
    expect(listed).toEqual([
      { name: "security-review", description: "Review the branch" },
      { name: "pr-comments", hint: "[pr]" },
    ]);
  });

  test("the /word a message opens with: ours, an engine's, a plugin's", () => {
    expect(leadingSlash("/plugin:deploy now")).toEqual({
      name: "plugin:deploy",
      start: 0,
      end: 14,
      args: "now",
    });
    expect(leadingSlash("  /security-review")).toEqual({
      name: "security-review",
      start: 2,
      end: 18,
      args: "",
    });
    expect(leadingSlash("see /x")).toBeNull();
    expect(leadingCommand("/undo")).toMatchObject({ command: { id: "undo" } });
    expect(leadingCommand("/signout")).toMatchObject({ command: { id: "logout" } });
    expect(leadingCommand("/export")).toMatchObject({ command: { id: "export" } });
  });
});

describe("components/find/chat-find", () => {
  test("counts matches case-insensitively, without overlaps", () => {
    expect(occurrences("Retry retry RETRY", "retry")).toEqual([0, 6, 12]);
    expect(occurrences("aaaa", "aa")).toEqual([0, 2]);
    expect(occurrences("anything", "")).toEqual([]);
  });

  test("an answer is searched as the page shows it, not as its markdown", () => {
    const md =
      "## Fix\n\n- **Jitter** the [retry window](docs/retry.md#L2) by `30 s`\n\n```go\nwait := jitter(base)\n```";
    const shown = shownText(md);
    expect(shown).toContain("Fix");
    expect(shown).toContain("Jitter the retry window by 30 s");
    expect(shown).toContain("wait := jitter(base)");
    expect(shown).not.toContain("docs/retry.md");
    expect(shown).not.toContain("**");
    expect(shown).not.toContain("```");
  });

  test("hits run in transcript order, each message's in reading order; the count wraps both ways", () => {
    const hits = findHits(
      [
        { id: "u1", text: "the retry fires at once" },
        { id: "a1", text: "No retry jitter. Retry storms follow." },
        { id: "u2", text: "ship it" },
      ],
      "retry",
    );
    expect(hits).toEqual([
      { id: "u1", occurrence: 0 },
      { id: "a1", occurrence: 0 },
      { id: "a1", occurrence: 1 },
    ]);
    expect(findHits([{ id: "u1", text: "x" }], "  ")).toEqual([]);
    expect(stepHit(2, 3, 1)).toBe(0);
    expect(stepHit(0, 3, -1)).toBe(2);
    expect(stepHit(0, 0, 1)).toBe(0);
    expect(hitCount(1, 3)).toBe("2/3");
    expect(hitCount(0, 0)).toBe("0/0");
  });

  test("find reads the person's messages, every answer and what each tool worked on, folded ones too", () => {
    const at = "2026-10-17T10:00:00.000Z";
    const items = [
      { kind: "user", id: "u1", text: "fix the **retry**", at, delivery: "message" },
      { kind: "assistant", id: "a1", text: "Looking at retry.go first.", streaming: false, at },
      {
        kind: "tool",
        id: "t1",
        name: "read",
        verb: "Read",
        subject: "retry.go",
        icon: "read",
        toolKind: "read",
        status: "done",
        output: "",
        at,
        added: 0,
        removed: 0,
        input: {},
        result: null,
      },
      { kind: "compaction", id: "c1", status: "done", before: 100, after: 10, at },
      {
        kind: "assistant",
        id: "a2",
        text: "Fixed: the **retry** now jitters.",
        streaming: false,
        at,
      },
      { kind: "turn_end", id: "e1", outcome: "completed", at, cursor: 9 },
    ] as unknown as Parameters<typeof findable>[0];
    // The person's words as typed; answers as the page shows them; the tool's subject. t1 folds into Worked for; a1 stays in view.
    expect(findable(items)).toEqual([
      { id: "u1", text: "fix the **retry**" },
      { id: "a1", text: "Looking at retry.go first." },
      { id: "t1", text: "retry.go" },
      { id: "a2", text: "Fixed: the retry now jitters." },
    ]);
    // Stepping to the tool call mounts the fold that holds it.
    const fold = rows(items).find((r) => r.kind === "fold")!;
    expect(rowHolds(fold, "t1")).toBe(true);
    expect(rowHolds(fold, "a2")).toBe(false);
  });
});

describe("components/find/jump", () => {
  // The node environment has no window: an EventTarget stands in for it.
  beforeEach(() => vi.stubGlobal("window", new EventTarget()));
  afterEach(() => vi.unstubAllGlobals());

  test("a jump waits until the chat holds its item, then is taken once", () => {
    const heard: string[] = [];
    const stop = onJump("s1", () => heard.push("s1"));
    jumpTo("s1", { item: "msg-7", query: "Stripe" });
    expect(heard).toEqual(["s1"]);
    // Still loading: the item is not there yet, so the jump waits.
    expect(takeJump("s1", () => false)).toBeUndefined();
    expect(takeJump("s1", (item) => item === "msg-7")).toEqual({
      item: "msg-7",
      query: "Stripe",
      at: expect.any(Number),
    });
    expect(takeJump("s1", () => true)).toBeUndefined();
    // Another chat's jump is not this one's.
    jumpTo("s2", { item: "x", query: "" });
    expect(heard).toEqual(["s1"]);
    stop();
  });

  test("a jump never taken goes stale", () => {
    vi.useFakeTimers();
    jumpTo("s3", { item: "gone", query: "" });
    vi.advanceTimersByTime(16_000);
    expect(takeJump("s3", () => true)).toBeUndefined();
    vi.useRealTimers();
  });
});

describe("components/message-rail/jump", () => {
  // Model changing layout and input independently of browser scroll animation. Production-browser
  // regression evidence covers the real Transcript, IntersectionObserver and content-visibility.
  function layout() {
    let now = 0;
    let nextFrame = 0;
    const frames = new Map<number, FrameRequestCallback>();
    vi.spyOn(performance, "now").mockImplementation(() => now);
    vi.stubGlobal("requestAnimationFrame", (run: FrameRequestCallback) => {
      frames.set(++nextFrame, run);
      return nextFrame;
    });
    vi.stubGlobal("cancelAnimationFrame", (id: number) => frames.delete(id));
    class Events extends EventTarget {
      listeners = new Set<string>();
      override addEventListener(
        type: string,
        callback: EventListenerOrEventListenerObject | null,
        options?: AddEventListenerOptions | boolean,
      ) {
        this.listeners.add(type);
        super.addEventListener(type, callback, options);
      }
      override removeEventListener(
        type: string,
        callback: EventListenerOrEventListenerObject | null,
        options?: EventListenerOptions | boolean,
      ) {
        this.listeners.delete(type);
        super.removeEventListener(type, callback, options);
      }
    }
    const scroller = Object.assign(new Events(), { scrollTop: 0 });
    const doc = new Events();
    const root = {
      parentElement: { closest: () => scroller },
      ownerDocument: doc,
    } as unknown as HTMLElement;
    const position = { top: 900, mounted: true };
    const target = {
      scrollIntoView: vi.fn(() => {
        scroller.scrollTop = position.top;
      }),
    } as unknown as HTMLElement;
    return {
      position,
      scroller,
      doc,
      target,
      jump: (smooth = false) =>
        settleMessageJump(root, () => (position.mounted ? target : null), smooth),
      frame: () => {
        now += 16;
        const work = [...frames.values()];
        frames.clear();
        for (const run of work) run(now);
      },
      expectReleased: () => {
        expect(frames.size).toBe(0);
        expect(scroller.listeners.size).toBe(0);
        expect(doc.listeners.size).toBe(0);
      },
    };
  }
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  test("a revealed message stays aligned as estimated rows acquire their measured heights, then releases", () => {
    const l = layout();
    l.position.mounted = false;
    l.jump();
    l.frame();
    l.frame();
    expect(l.target.scrollIntoView).not.toHaveBeenCalled();
    l.position.mounted = true;
    l.frame();
    l.frame();
    expect(l.scroller.scrollTop).toBe(900);
    l.position.top = 1400;
    l.frame();
    l.frame();
    l.frame();
    expect(l.scroller.scrollTop).toBe(1400);
    l.expectReleased();
    l.position.top = 1600;
    l.frame();
    expect(l.scroller.scrollTop).toBe(1400);
  });

  test.each(["wheel", "touchmove", "pointerdown", "keydown"])(
    "%s cancels alignment before it can fight manual navigation",
    (type) => {
      const l = layout();
      l.jump();
      l.frame();
      (type === "keydown" ? l.doc : l.scroller).dispatchEvent(new Event(type));
      l.scroller.scrollTop = 500;
      l.frame();
      expect(l.scroller.scrollTop).toBe(500);
      l.expectReleased();
    },
  );

  test("replacement or unmount cancels a pending reveal and can clean up more than once", () => {
    const l = layout();
    l.position.mounted = false;
    const cancel = l.jump();
    cancel();
    cancel();
    l.position.mounted = true;
    l.frame();
    expect(l.target.scrollIntoView).not.toHaveBeenCalled();
    l.expectReleased();
  });

  test.each([true, false])(
    "alignment has a deadline even when the target keeps moving or never mounts (%s)",
    (mounted) => {
      const l = layout();
      l.position.mounted = mounted;
      l.jump();
      for (let i = 0; i < 40; i++) {
        l.position.top += 100;
        l.frame();
      }
      l.expectReleased();
      expect(vi.mocked(l.target.scrollIntoView).mock.calls.length).toBeLessThanOrEqual(32);
    },
  );

  test("a smooth jump keeps native motion, then aligns the measured target after scrollend", () => {
    const l = layout();
    l.jump(true);
    expect(l.target.scrollIntoView).toHaveBeenLastCalledWith({
      block: "start",
      behavior: "smooth",
    });
    l.position.top = 1400;
    l.frame();
    expect(l.scroller.scrollTop).toBe(900);
    l.scroller.dispatchEvent(new Event("scrollend"));
    l.frame();
    l.frame();
    l.frame();
    expect(l.scroller.scrollTop).toBe(1400);
    l.expectReleased();
  });

  test.each([true, false])(
    "smooth completion fallback is bounded and manual input cancels it (%s)",
    (cancelled) => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      const l = layout();
      l.jump(true);
      if (cancelled) l.scroller.dispatchEvent(new Event("wheel"));
      l.position.top = 1400;
      vi.advanceTimersByTime(1500);
      l.frame();
      l.frame();
      l.frame();
      expect(l.scroller.scrollTop).toBe(cancelled ? 900 : 1400);
      l.expectReleased();
      expect(vi.getTimerCount()).toBe(0);
    },
  );
});

describe("components/message-rail/rail", () => {
  describe("message rail amplitude", () => {
    it("spreads a nudge, a paragraph and a brief far apart (4 to 28 px)", () => {
      const nudge = markWidth(amplitude("ok"));
      const para = markWidth(amplitude("x".repeat(400)));
      const brief = markWidth(amplitude("x".repeat(5000)));
      expect(nudge).toBeLessThanOrEqual(6);
      expect(para).toBeGreaterThanOrEqual(13);
      expect(brief).toBe(28);
    });

    it("swells the hovered mark most, then its neighbours, and leaves far marks to their amplitude", () => {
      expect(swell(0, 0)).toBe(2.6);
      expect(swell(0, 1)).toBe(1.8);
      expect(swell(0, 3)).toBe(1.1);
      expect(swell(0, 9)).toBe(1);
      expect(swell(1, 9)).toBe(1.5);
      expect(swell(0, -1)).toBe(1);
    });
  });
});

describe("components/offers-model", () => {
  const free = { signed_in: true, role: "owner", offer, credits: {} } as unknown as AccountSummary;
  const pro = (gifts: number) =>
    ({
      signed_in: true,
      role: "owner",
      offer,
      credits: {
        subscription: {
          plan: "pro",
          seats: 1,
          status: "active",
          cancel_at_period_end: false,
          pending_update: false,
        },
        gifts: { open: gifts, total: 1 },
      },
    }) as unknown as AccountSummary;
  const claude = (used: number, resets_at?: string) =>
    ({
      id: "claude-agent",
      label: "Claude Agent",
      auth: { state: "signed_in", accounts: [] },
      usage_limits: [
        {
          id: "5h",
          label: "5 hours",
          kind: "session",
          used_percent: used,
          ...(resets_at ? { resets_at } : {}),
        },
      ],
    }) as unknown as EngineDescriptor;
  const loud = () => false;

  describe("the later offers", () => {
    test("a used-up Claude or ChatGPT window, never one with room left, past its reset, or on credits", () => {
      const now = new Date("2026-10-26T12:00:00Z");
      expect(fullWindow([claude(100, "2026-10-26T15:40:00Z")], now)).toEqual({
        who: "Claude",
        resetsAt: "2026-10-26T15:40:00Z",
      });
      expect(fullWindow([claude(99)], now)).toBeNull();
      expect(fullWindow([claude(100, "2026-10-26T11:00:00Z")], now)).toBeNull();
      expect(
        fullWindow([{ ...claude(100), usage_on_credits: true } as EngineDescriptor], now),
      ).toBeNull();
    });

    test("the window offer names the plan's price and usage from the offer", () => {
      const o = pickOffer({
        account: free,
        engines: [claude(100)],
        lidPaused: 0,
        merged: false,
        giftsToGive: 0,
        quiet: loud,
      });
      expect(o).toMatchObject({
        id: "window",
        title: "Your Claude limit is used up",
        action: "unlock",
      });
      expect(o?.body).toContain("$20 a month comes with up to $60 of usage");
    });

    test("the lid comes first, and Not now quiets only the offer it was said to", () => {
      expect(
        pickOffer({
          account: free,
          engines: [claude(100)],
          lidPaused: 2,
          merged: false,
          giftsToGive: 0,
          quiet: loud,
        })?.title,
      ).toBe("2 chats paused while your Mac slept");
      expect(
        pickOffer({
          account: free,
          engines: [claude(100)],
          lidPaused: 2,
          merged: false,
          giftsToGive: 0,
          quiet: (id) => id === "lid",
        })?.id,
      ).toBe("window");
    });

    test("someone who holds a plan is never sold one, but a merged pull request offers a gift to give", () => {
      expect(
        pickOffer({
          account: pro(1),
          engines: [claude(100)],
          lidPaused: 3,
          merged: false,
          giftsToGive: 1,
          quiet: loud,
        }),
      ).toBeNull();
      expect(
        pickOffer({
          account: pro(1),
          engines: [],
          lidPaused: 0,
          merged: true,
          giftsToGive: 1,
          quiet: loud,
        }),
      ).toMatchObject({ id: "gift", action: "gift" });
      expect(
        pickOffer({
          account: pro(1),
          engines: [],
          lidPaused: 0,
          merged: true,
          giftsToGive: 0,
          quiet: loud,
        }),
      ).toBeNull();
    });

    test("nothing without an account that may buy (a member, a Cloud that takes no payments)", () => {
      const member = { ...free, role: "member" } as AccountSummary;
      const unpaid = {
        ...free,
        offer: { ...(offer as unknown as CodeOffer), purchasable: false },
      } as AccountSummary;
      expect(
        pickOffer({
          account: member,
          engines: [claude(100)],
          lidPaused: 1,
          merged: false,
          giftsToGive: 0,
          quiet: loud,
        }),
      ).toBeNull();
      expect(
        pickOffer({
          account: unpaid,
          engines: [claude(100)],
          lidPaused: 1,
          merged: false,
          giftsToGive: 0,
          quiet: loud,
        }),
      ).toBeNull();
      expect(
        pickOffer({
          account: null,
          engines: [claude(100)],
          lidPaused: 1,
          merged: false,
          giftsToGive: 0,
          quiet: loud,
        }),
      ).toBeNull();
    });
  });
});

describe("components/project-candidates", () => {
  const repo = (full_name: string) => ({
    host: "github.com",
    full_name,
    web_url: `https://github.com/${full_name}`,
    clone_url: `https://github.com/${full_name}.git`,
  });
  const local = (
    name: string,
    path: string,
    extra: Partial<ProjectCandidate> = {},
  ): ProjectCandidate => ({ name, path, sources: ["claude"], sessions: 3, ...extra });

  describe("parseAddQuery", () => {
    test("paths, URLs and owner/name", () => {
      expect(parseAddQuery("~/code/app")).toEqual({ kind: "path", path: "~/code/app" });
      expect(parseAddQuery("/Users/me/app")).toEqual({ kind: "path", path: "/Users/me/app" });
      expect(parseAddQuery("https://github.com/acme/widget/tree/main/src")).toEqual({
        kind: "url",
        url: "https://github.com/acme/widget/tree/main/src",
        fullName: "acme/widget",
      });
      expect(parseAddQuery("git@github.com:acme/widget.git")).toMatchObject({
        fullName: "acme/widget",
      });
      expect(parseAddQuery("https://gitlab.com/acme/widget.git")).toMatchObject({
        kind: "url",
        fullName: null,
      });
      expect(parseAddQuery("acme/widget")).toEqual({
        kind: "url",
        url: "acme/widget",
        fullName: "acme/widget",
      });
      expect(parseAddQuery("github.com/acme/widget")).toMatchObject({
        url: "https://github.com/acme/widget",
        fullName: "acme/widget",
      });
      // Windows: a drive or a network share, either separator.
      expect(parseAddQuery("C:\\Users\\me\\app")).toEqual({
        kind: "path",
        path: "C:\\Users\\me\\app",
      });
      expect(parseAddQuery("d:/src/app")).toEqual({ kind: "path", path: "d:/src/app" });
      expect(parseAddQuery("\\\\server\\share\\app")).toEqual({
        kind: "path",
        path: "\\\\server\\share\\app",
      });
      expect(parseAddQuery("widget")).toBeNull();
      expect(parseAddQuery("acme widget")).toBeNull();
    });
  });

  describe("answers", () => {
    const item = { name: "widget", full_name: "acme/widget", path: "/Users/me/code/widget" };
    test("word search over name, owner/name and path", () => {
      expect(answers("", item)).toBe(true);
      expect(answers("acme wid", item)).toBe(true);
      expect(answers("gadget", item)).toBe(false);
    });
    test("a URL finds its repository only", () => {
      expect(answers("https://github.com/ACME/widget", item)).toBe(true);
      expect(answers("acme/gadget", item)).toBe(false);
    });
    test("a path finds checkouts under it, ~ or not", () => {
      expect(answers("~/code/wi", item)).toBe(true);
      expect(answers("/Users/me/code", item)).toBe(true);
      expect(answers("~/src", item)).toBe(false);
    });
    test("a Windows path finds checkouts under it, in either separator and any case, ~ or not", () => {
      const windows = {
        name: "widget",
        full_name: "acme/widget",
        path: "C:\\Users\\Me\\code\\widget",
      };
      expect(answers("C:\\Users\\Me\\code", windows)).toBe(true);
      expect(answers("c:/users/me/code/wid", windows)).toBe(true);
      expect(answers("~\\code\\wi", windows)).toBe(true);
      expect(answers("D:\\code", windows)).toBe(false);
    });
  });

  describe("candidateSections", () => {
    const candidates: ProjectCandidate[] = [
      { name: "api", sources: ["github"], sessions: 0, repository: repo("acme/api") },
      local("widget", "/Users/me/code/widget", { repository: repo("acme/widget") }),
      local("added", "/Users/me/code/added", { project_id: "p1" }),
      local("notes", "/Users/me/notes", { sources: ["folder"], sessions: 0 }),
    ];
    test("checkouts first, GitHub-only after, projects left out", () => {
      expect(
        candidateSections(candidates, "").map((r) => `${r.section}:${r.candidate.name}`),
      ).toEqual(["Suggested:widget", "Suggested:notes", "On GitHub:api"]);
    });
    test("a pasted URL narrows to that repository", () => {
      expect(
        candidateSections(candidates, "https://github.com/acme/api").map((r) => r.candidate.name),
      ).toEqual(["api"]);
      expect(
        candidateSections(candidates, "github.com/acme/widget").map((r) => r.candidate.name),
      ).toEqual(["widget"]);
      expect(candidateSections(candidates, "acme/nothing")).toEqual([]);
    });
  });

  describe("readAddField", () => {
    test("This Mac takes a path, searches anything else, and hands a link to GitHub", () => {
      expect(readAddField("folder", " ~/code/app ")).toEqual({ kind: "path", path: "~/code/app" });
      expect(readAddField("folder", "widget")).toEqual({ kind: "search" });
      // A bare owner/name is a search here: it names the checkout of that repository.
      expect(readAddField("folder", "acme/widget")).toEqual({ kind: "search" });
      expect(readAddField("folder", "https://github.com/acme/widget")).toEqual({
        kind: "elsewhere",
        to: "github",
      });
      expect(readAddField("folder", "github.com/acme/widget")).toEqual({
        kind: "elsewhere",
        to: "github",
      });
      expect(readAddField("folder", "git@github.com:acme/widget.git")).toEqual({
        kind: "elsewhere",
        to: "github",
      });
    });
    test("GitHub takes a link or owner/name, searches words, and hands a path to This Mac", () => {
      expect(readAddField("github", "acme/widget")).toEqual({
        kind: "url",
        url: "acme/widget",
        fullName: "acme/widget",
      });
      expect(readAddField("github", "https://github.com/acme/widget/pull/7")).toMatchObject({
        kind: "url",
        fullName: "acme/widget",
      });
      expect(readAddField("github", "widget")).toEqual({ kind: "search" });
      expect(readAddField("github", "")).toEqual({ kind: "search" });
      expect(readAddField("github", "/Users/me/code/widget")).toEqual({
        kind: "elsewhere",
        to: "folder",
      });
      expect(readAddField("github", "C:\\code\\widget")).toEqual({
        kind: "elsewhere",
        to: "folder",
      });
    });
  });

  describe("candidatesFor", () => {
    const candidates: ProjectCandidate[] = [
      { name: "api", sources: ["github"], sessions: 0, repository: repo("acme/api") },
      local("widget", "/Users/me/code/widget", {
        repository: repo("acme/widget"),
        sources: ["claude", "github"],
      }),
      local("added", "/Users/me/code/added", { project_id: "p1", repository: repo("acme/added") }),
      local("notes", "/Users/me/notes", { sources: ["folder"], sessions: 0 }),
      local("lab", "/Users/me/code/lab", {
        repository: {
          host: "gitlab.com",
          full_name: "acme/lab",
          web_url: "https://gitlab.com/acme/lab",
          clone_url: "https://gitlab.com/acme/lab.git",
        },
      }),
    ];
    const names = (from: "folder" | "github", q = "") =>
      candidatesFor(from, candidates, q).map((c) => c.name);
    test("This Mac lists every checkout here; GitHub every GitHub repository, cloned or not; neither a project", () => {
      expect(names("folder")).toEqual(["widget", "notes", "lab"]);
      expect(names("github")).toEqual(["api", "widget"]);
    });
    test("the field narrows each list", () => {
      expect(names("folder", "~/code")).toEqual(["widget", "lab"]);
      expect(names("folder", "note")).toEqual(["notes"]);
      expect(names("github", "acme/api")).toEqual(["api"]);
      expect(names("github", "wid")).toEqual(["widget"]);
    });
  });

  test("ago and parentLabel", () => {
    const now = Date.parse("2026-10-15T12:00:00Z");
    expect(ago("2026-10-15T11:59:40Z", now)).toBe("now");
    expect(ago("2026-10-15T11:15:00Z", now)).toBe("45m");
    expect(ago("2026-10-15T02:00:00Z", now)).toBe("10h");
    expect(ago("2026-10-10T12:00:00Z", now)).toBe("5d");
    expect(ago("2026-09-10T12:00:00Z", now)).toBe("5w");
    expect(parentLabel("/Users/me/Desktop/GitHub/app")).toBe("~/Desktop/GitHub");
    expect(parentLabel("/home/me/app")).toBe("~");
    expect(parentLabel("/srv/app")).toBe("/srv");
    expect(parentLabel("C:\\Users\\me\\code\\app")).toBe("~\\code");
    expect(parentLabel("D:\\app")).toBe("D:\\");
  });
});

describe("components/prompt-history", () => {
  const at = "2026-10-17T10:00:00.000Z";
  const user = (
    id: string,
    text: string,
    extra: Partial<Extract<TranscriptItem, { kind: "user" }>> = {},
  ): TranscriptItem => ({ kind: "user", id, text, at, delivery: "message", ...extra });

  test("the history is the person's own messages, a repeat once, another agent's left out", () => {
    const link = formatThreadReference("w2", "Auth fix");
    const entries = promptEntries([
      user("u1", "fix the retry"),
      { kind: "assistant", id: "a1", text: "Done.", streaming: false, at },
      user("u2", "fix the retry"),
      user("m1", "the lead says hi", { from: { title: "Lead" } }),
      user("u3", `and see ${link}`),
    ]);
    expect(entries.map((e) => [e.id, e.shown])).toEqual([
      ["u2", "fix the retry"],
      ["u3", "and see @Auth fix"],
    ]);
  });

  test("↑ walks back from an empty box, ↓ forward and out to an empty box; typed text is never replaced", () => {
    const entries = promptEntries([user("u1", "one"), user("u2", "two")]);
    const back1 = stepPrompt("back", entries, null, "")!;
    expect(back1.entry?.shown).toBe("two");
    const back2 = stepPrompt("back", entries, back1.position, "two")!;
    expect(back2.entry?.shown).toBe("one");
    expect(stepPrompt("back", entries, back2.position, "one")).toBeNull();
    const fwd = stepPrompt("forward", entries, back2.position, "one")!;
    expect(fwd.entry?.shown).toBe("two");
    expect(stepPrompt("forward", entries, fwd.position, "two")).toEqual({
      position: null,
      entry: null,
    });
    // Typed by hand (or edited after a recall): arrows move the caret instead.
    expect(stepPrompt("back", entries, null, "draft")).toBeNull();
    expect(stepPrompt("back", entries, back1.position, "two, edited")).toBeNull();
    expect(stepPrompt("forward", entries, null, "")).toBeNull();
    expect(stepPrompt("back", [], null, "")).toBeNull();
  });

  test("only a bare ↑ on the first line or ↓ on the last walks the history", () => {
    const bare = { shiftKey: false, altKey: false, metaKey: false, ctrlKey: false };
    expect(historyKey({ ...bare, key: "ArrowUp" }, "", 0, 0)).toBe("back");
    expect(historyKey({ ...bare, key: "ArrowDown" }, "", 0, 0)).toBe("forward");
    expect(historyKey({ ...bare, key: "ArrowUp" }, "one\ntwo", 2, 2)).toBe("back");
    expect(historyKey({ ...bare, key: "ArrowUp" }, "one\ntwo", 5, 5)).toBeNull();
    expect(historyKey({ ...bare, key: "ArrowDown" }, "one\ntwo", 2, 2)).toBeNull();
    expect(historyKey({ ...bare, key: "ArrowDown" }, "one\ntwo", 5, 5)).toBe("forward");
    expect(historyKey({ ...bare, key: "ArrowUp", shiftKey: true }, "", 0, 0)).toBeNull();
    expect(historyKey({ ...bare, key: "ArrowUp", metaKey: true }, "", 0, 0)).toBeNull();
    expect(historyKey({ ...bare, key: "ArrowUp" }, "abc", 0, 3)).toBeNull();
    expect(historyKey({ ...bare, key: "ArrowLeft" }, "", 0, 0)).toBeNull();
  });
});

describe("components/rename-field", () => {
  const field = (value: string) => ({ value, dataset: {} as DOMStringMap });

  test("an untouched rename saves nothing, so a title that landed meanwhile stays (T3's #23171)", () => {
    // Opened on "New chat"; the chat's own title arrived as "Fix the retry jitter" while the field was open.
    expect(renamedTo(field("New chat"), "Fix the retry jitter")).toBeNull();
  });

  test("a typed name saves, trimmed; an empty or unchanged one does not", () => {
    const typed = field("  Retry jitter  ");
    markTyped({ currentTarget: typed });
    expect(renamedTo(typed, "New chat")).toBe("Retry jitter");
    const cleared = field("   ");
    markTyped({ currentTarget: cleared });
    expect(renamedTo(cleared, "New chat")).toBeNull();
    const same = field("New chat");
    markTyped({ currentTarget: same });
    expect(renamedTo(same, "New chat")).toBeNull();
  });
});

describe("components/secrets/secrets", () => {
  const A = ["sk_", "live_51Hx9QaZ8bYc7dWe6fVg5hUi4jTk3"].join("");
  const B = ["sk_", "live_99Hx9QaZ8bYc7dWe6fVg5hUi4jTk"].join("");

  describe("settle", () => {
    const x = extractKnownSecrets(`use ${A} and ${B}`);

    test("saved as named: the $NAMEs stay", () => {
      expect(settle(x.text, x.entries, x.entries)).toBe(
        "use $STRIPE_SECRET_KEY and $STRIPE_SECRET_KEY_2",
      );
    });

    test("a rename follows, without touching the longer name", () => {
      const saved = [{ name: "STRIPE_LIVE", value: A }, x.entries[1]!];
      expect(settle(x.text, x.entries, saved)).toBe("use $STRIPE_LIVE and $STRIPE_SECRET_KEY_2");
    });

    test("an entry left out gets its text back", () => {
      expect(settle(x.text, x.entries, [x.entries[1]!])).toBe(`use ${A} and $STRIPE_SECRET_KEY_2`);
    });
  });

  test("mask shows at most the last 4 characters", () => {
    expect(mask(A)).toBe("••••••••jTk3");
    expect(mask("short")).toBe("••••••••");
  });
});

describe("components/sync-prompt", () => {
  // Sync is a setting: its prompt never opens by itself, only from Getting started's step (components/SyncPrompt.tsx,
  // state/getting-started.ts cardSteps).

  const status = (sync: CloudStatus["sync"], moves?: CloudStatus["moves"]) =>
    ({ state: "connected", ...(sync ? { sync } : {}), ...(moves ? { moves } : {}) }) as CloudStatus;
  const ASK = status({ available: true, on: false, ask: true });

  test("the prompt never shows by itself: only when something opened it, while sync is offered", () => {
    // Offered and unanswered, but nobody asked: nothing on screen, in any session.
    expect(showsSyncPrompt(ASK, false, false)).toBe(false);
    // Getting started's step opened it.
    expect(showsSyncPrompt(ASK, true, false)).toBe(true);
    // Answered in Settings, not offered by this Cloud, or not signed in at all: nothing to ask, opened or not.
    expect(showsSyncPrompt(status({ available: true, on: true }), true, false)).toBe(false);
    expect(showsSyncPrompt(status({ available: false, on: false }), true, false)).toBe(false);
    expect(showsSyncPrompt(status(undefined), true, false)).toBe(false);
    expect(showsSyncPrompt(null, true, false)).toBe(false);
    // Never in a browser window: sync is this Mac's to turn on.
    expect(showsSyncPrompt(ASK, true, true)).toBe(false);
  });

  test("turning sync on turns remote control on with it, and answers a lid move still asking", () => {
    expect(syncAnswer(true, ASK)).toEqual({ sync_chats: true, remote_control: true });
    expect(syncAnswer(false, ASK)).toEqual({ sync_chats: false, remote_control: false });
    expect(syncAnswer(true, status({ available: true, on: false, ask: true }, "ask"))).toEqual({
      sync_chats: true,
      remote_control: true,
      move_to_cloud: true,
    });
  });
});

describe("components/thread-refs", () => {
  /** The textarea's own edit: [start, end) becomes `insert`, the caret lands after it. */
  const type = (
    d: Draft,
    start: number,
    end: number,
    insert: string,
    added?: Parameters<typeof changeDraft>[3],
  ) =>
    changeDraft(
      d,
      d.text.slice(0, start) + insert + d.text.slice(end),
      start + insert.length,
      added,
    );
  /** Pick a chat over [start, end), the way the composer does. */
  const pick = (d: Draft, start: number, end: number, workspace_id: string, title: string) => {
    const e = refEdit(d.text, start, end, { workspace_id, title });
    return type(d, start, end, e.insert, e.ref);
  };
  const spans = (d: Draft) => d.refs.map((r) => [r.workspace_id, d.text.slice(r.start, r.end)]);

  test("picking a chat types @Title and a space, and sends it as the wire link", () => {
    let d = type(EMPTY_DRAFT, 0, 0, "ask @log");
    d = pick(d, 4, 8, "ws_a", "Fix [login]\nbug");
    expect(d.text).toBe("ask @Fix login bug ");
    expect(spans(d)).toEqual([["ws_a", "@Fix login bug"]]);
    expect(serializeDraft(d)).toBe("ask [Fix login bug](t3-context://v1/thread/ws_a) ");
    // Dropped onto a word, it gets a space before it too.
    expect(refEdit("see", 3, 3, { workspace_id: "ws_b", title: "Docs" }).insert).toBe(" @Docs ");
  });

  test("edits before a pill shift it, edits after it leave it, typing at its edges keeps it whole", () => {
    let d = pick(EMPTY_DRAFT, 0, 0, "ws_a", "Ab");
    d = type(d, 4, 4, "then"); // right after the space
    d = type(d, 0, 0, "@"); // an "@" against the pill's own "@"
    expect(spans(d)).toEqual([["ws_a", "@Ab"]]);
    expect(d.text).toBe("@@Ab then");
    d = type(d, 4, 4, "b"); // glued to its end: "b" against the title's "b"
    expect(d.text).toBe("@@Abb then");
    expect(spans(d)).toEqual([["ws_a", "@Ab"]]);
  });

  test("an edit inside a pill dissolves it into plain text", () => {
    let d = pick(EMPTY_DRAFT, 0, 0, "ws_a", "Login");
    d = type(d, 3, 3, "X");
    expect(d.text).toBe("@LoXgin ");
    expect(d.refs).toEqual([]);
    expect(serializeDraft(d)).toBe("@LoXgin ");
  });

  test("Backspace at a pill's end removes all of it; undo brings the pill back, a paste of the same text does not", () => {
    let d = type(EMPTY_DRAFT, 0, 0, "x ");
    d = pick(d, 2, 2, "ws_a", "Login"); // "x @Login "
    const pill = d.refs[0]!;
    expect(pillDeletion(d.refs, d.text, 8, "Backspace", false)).toEqual([2, 8]);
    expect(pillDeletion(d.refs, d.text, 2, "Delete", false)).toEqual([2, 8]);
    expect(pillDeletion(d.refs, d.text, 5, "Backspace", false)).toBeUndefined();
    const removed = type(d, 2, 8, "");
    expect(removed.text).toBe("x  ");
    expect(removed.refs).toEqual([]);
    const undone = changeDraft(removed, d.text, 8, undefined, true); // the browser's undo puts the text back
    expect(spans(undone)).toEqual([["ws_a", "@Login"]]);
    expect(undone.refs[0]!.id).toBe(pill.id);
    expect(changeDraft(removed, d.text, 8).refs).toEqual([]); // the same text pasted: plain words, the thread stays removed
  });

  test("a word delete reaches a pill across spaces; a plain Backspace stops at the space", () => {
    const d = pick(type(EMPTY_DRAFT, 0, 0, "see "), 4, 4, "ws_a", "Fix login"); // "see @Fix login "
    expect(pillDeletion(d.refs, d.text, 15, "Backspace", true)).toEqual([4, 15]);
    expect(pillDeletion(d.refs, d.text, 15, "Backspace", false)).toBeUndefined();
    expect(pillDeletion(d.refs, d.text, 3, "Delete", true)).toEqual([3, 14]);
    expect(pillDeletion(d.refs, d.text + "x", 16, "Backspace", true)).toBeUndefined(); // a word between: native
  });

  test("a line or word delete that cuts into a pill marks the rest to go too; two undos bring it back", () => {
    const d = pick(type(EMPTY_DRAFT, 0, 0, "see "), 4, 4, "ws_a", "Fix login"); // pill [4, 14)
    const native = type(d, 9, 15, ""); // a word delete took "login " and left "@Fix "
    expect(native.text).toBe("see @Fix ");
    expect(native.refs).toEqual([]);
    expect(native.cut).toEqual([4, 9]);
    const cut = type(native, 4, 9, "");
    expect(cut.text).toBe("see ");
    expect(cut.cut).toBeUndefined();
    const undo1 = changeDraft(cut, native.text, 9, undefined, true);
    const undo2 = changeDraft(undo1, d.text, 15, undefined, true);
    expect(spans(undo2)).toEqual([["ws_a", "@Fix login"]]);
    // A delete that takes a whole pill leaves nothing to cut.
    expect(type(d, 0, 15, "").cut).toBeUndefined();
  });

  test("duplicate titles stay apart: tracked by position, sent in order", () => {
    let d = pick(EMPTY_DRAFT, 0, 0, "ws_a", "Tests");
    d = pick(d, d.text.length, d.text.length, "ws_b", "Tests");
    expect(spans(d)).toEqual([
      ["ws_a", "@Tests"],
      ["ws_b", "@Tests"],
    ]);
    d = type(d, d.refs[0]!.start, d.refs[0]!.end, ""); // remove the first
    expect(spans(d)).toEqual([["ws_b", "@Tests"]]);
    expect(serializeDraft(d)).toBe(" [Tests](t3-context://v1/thread/ws_b) ");
  });

  test("titles are cut at 200 without splitting an emoji, and edited @Title text gets its links back", () => {
    const e = refEdit("", 0, 0, { workspace_id: "ws_a", title: `${"a".repeat(199)}😀 tail` });
    expect(e.ref.title).toBe("a".repeat(199));
    const refs = [
      { workspace_id: "ws_a", title: "Auth" },
      { workspace_id: "ws_b", title: "Auth" },
      { workspace_id: "ws_c", title: "Gone" },
    ];
    expect(relink("now @Auth, then @Auth", refs)).toBe(
      "now [Auth](t3-context://v1/thread/ws_a), then [Auth](t3-context://v1/thread/ws_b)",
    );
  });

  test("the caret never rests inside a pill", () => {
    const d = pick(EMPTY_DRAFT, 0, 0, "ws_a", "Longer title"); // [0, 13)
    expect(snapCaret(d.refs, 1, 0)).toBe(13); // arrow right into it: past it
    expect(snapCaret(d.refs, 12, 13)).toBe(0); // arrow left into it: before it
    expect(snapCaret(d.refs, 3, null)).toBe(0); // a click: the nearer edge
    expect(snapCaret(d.refs, 10, null)).toBe(13);
    expect(snapCaret(d.refs, 13, 1)).toBe(13); // at an edge: stays
  });

  test("sent text reads back into the same references", () => {
    let d = type(EMPTY_DRAFT, 0, 0, "compare ");
    d = pick(d, 8, 8, "ws_a", "Auth");
    d = type(d, d.text.length, d.text.length, "and ");
    d = pick(d, d.text.length, d.text.length, "ws_b", "Auth");
    const back = draftFromWire(serializeDraft(d));
    expect(back.text).toBe(d.text);
    expect(spans(back)).toEqual(spans(d));
    expect(
      pieces(back.text, back.refs).map((p) => (typeof p === "string" ? p : p.workspace_id)),
    ).toEqual(["compare ", "ws_a", " and ", "ws_b", " "]);
  });

  test("Chats: titles holding the query, this project first, then most recent; never this thread or archived ones", () => {
    const w = (
      id: string,
      title: string,
      projectId: string | null,
      updatedAt: string,
      state: WorkspaceView["state"] = "completed",
    ) => ({ id, title, projectId, updatedAt, state }) as WorkspaceView;
    const all = [
      w("a", "Fix auth", "p2", "2026-10-15T09:00:00Z"),
      w("b", "Auth tests", "p1", "2026-10-14T09:00:00Z"),
      w("c", "Old auth", "p1", "2026-10-15T08:00:00Z", "archived"),
      w("d", "auth here", "p1", "2026-10-15T10:00:00Z"),
      w("e", "Docs", "p1", "2026-10-15T11:00:00Z"),
    ];
    expect(matchChats(all, "AUTH", "d", "p1").map((x) => x.id)).toEqual(["b", "a"]);
    expect(matchChats(all, "", undefined, null).map((x) => x.id)).toEqual(["e", "d", "a", "b"]);
  });

  test("a picked plugin is a pill that sends a plugin:// link, beside chat links", () => {
    let d = type(EMPTY_DRAFT, 0, 0, "@sl");
    const e = refEdit(d.text, 0, 3, { workspace_id: "", title: "Slack", plugin: "slack@caveman" });
    d = type(d, 0, 3, e.insert, e.ref);
    d = type(d, d.text.length, d.text.length, "summarize ");
    d = pick(d, d.text.length, d.text.length, "w1", "Plan");
    expect(d.text).toBe("@Slack summarize @Plan ");
    expect(serializeDraft(d)).toBe(
      "[@Slack](plugin://slack@caveman) summarize [Plan](t3-context://v1/thread/w1) ",
    );
    expect(
      relink("@Slack again", [{ workspace_id: "", title: "Slack", plugin: "slack@caveman" }]),
    ).toBe("[@Slack](plugin://slack@caveman) again");
  });

  test("a plugin mention's label cannot break its markdown", () => {
    expect(pluginMention("x@c", "a]b[c\\")).toBe("[@abc](plugin://x@c)");
  });
});

describe("components/type-to-focus", () => {
  const key = (
    k: string,
    mods: Partial<Record<"metaKey" | "ctrlKey" | "altKey" | "isComposing", boolean>> = {},
  ) => ({ key: k, metaKey: false, ctrlKey: false, altKey: false, isComposing: false, ...mods });

  test("a printable key types into the box; chords, named keys, space and IME composition don't", () => {
    expect(typesCharacter(key("h"))).toBe(true);
    expect(typesCharacter(key("H"))).toBe(true);
    expect(typesCharacter(key("/"))).toBe(true);
    expect(typesCharacter(key("k", { metaKey: true }))).toBe(false);
    expect(typesCharacter(key("c", { ctrlKey: true }))).toBe(false);
    expect(typesCharacter(key("∂", { altKey: true }))).toBe(false);
    expect(typesCharacter(key("Enter"))).toBe(false);
    expect(typesCharacter(key("ArrowUp"))).toBe(false);
    // Space scrolls the transcript.
    expect(typesCharacter(key(" "))).toBe(false);
    expect(typesCharacter(key("a", { isComposing: true }))).toBe(false);
  });
});

describe("components/unlock-model", () => {
  describe("the plans", () => {
    const columns = planColumns(offer as unknown as CodeOffer);

    test("every plan a person can buy alone, cheapest first; Team is not a column", () => {
      expect(columns.map((c) => [c.label, c.usdMonth, c.upTo, c.more, c.kept, c.cpus])).toEqual([
        ["Pro", 20, 60, null, 10, 4],
        ["Pro $60", 60, 180, "3 times as much as Pro", 20, 8],
        ["Max $100", 100, 315, "5 times as much as Pro", 30, 16],
        ["Max $200", 200, 660, "11 times as much as Pro", 40, 16],
      ]);
      expect(columns.map((c) => c.family)).toEqual(["Pro", "Pro", "Max", "Max"]);
    });

    test("a column says its headline and how it compares in plain words: no included dollars, no rate, no computer hours", () => {
      const said = (i: number) =>
        COLUMN_STATS.map((s) => [s.label(columns[i]!), s.sub?.(columns[i]!)]);
      expect(said(0)).toEqual([
        ["Up to $60 of usage", "Goes furthest on open models"],
        ["4 CPUs, 16 GB computers", "From the same usage"],
        ["10 computers kept", undefined],
      ]);
      expect(said(2)).toEqual([
        ["Up to $315 of usage", "5 times as much as Pro"],
        ["16 CPUs, 64 GB computers", "From the same usage"],
        ["30 computers kept", undefined],
      ]);
      expect(usageSlot(columns[2]!)).toEqual({
        title: "Up to $315 of usage",
        desc: "Every month. Goes furthest on open models.",
      });
      expect(unlockedLine(columns[2]!)).toBe(
        "Up to $315 of usage is ready, and Cloud computers are on.",
      );
      // Everything a column and its unlocked slots say: the headline is the only dollar figure.
      for (const c of columns) {
        const all = [
          ...COLUMN_STATS.flatMap((s) => [s.label(c), s.sub?.(c)]),
          usageSlot(c).title,
          usageSlot(c).desc,
          unlockedLine(c),
        ]
          .filter(Boolean)
          .join(". ");
        expect(planDollars(all), c.label).toEqual([]);
        expect(all, c.label).not.toMatch(PRIVATE_WORDS);
      }
      // A plan with no computers says nothing of them.
      const bare = { ...columns[0]!, cpus: null, gib: null, kept: null };
      expect(COLUMN_STATS.map((s) => s.label(bare))).toEqual(["Up to $60 of usage", null, null]);
    });

    test("raises the first plan whose headline gives more for its price than the cheapest plan's", () => {
      // Pro and Pro $60 give $3 of headline for each dollar; Max $100 gives $3.15.
      expect(recommended(columns)).toBe(2);
      // None does better than the cheapest: the middle one.
      expect(recommended(columns.slice(0, 2))).toBe(0);
      expect(recommended([])).toBe(-1);
    });

    test("a stat is white only where it beats the column to its left", () => {
      expect(grew(columns, 0, (c) => c.cpus)).toBe(true);
      expect(grew(columns, 2, (c) => c.cpus)).toBe(true);
      expect(grew(columns, 3, (c) => c.cpus)).toBe(false);
    });
  });

  describe("who is offered a plan", () => {
    const sub = (status: string) => ({
      plan: "pro",
      seats: 1,
      status,
      cancel_at_period_end: false,
      pending_update: false,
    });
    const account = (status: string | null, extra: Partial<AccountSummary> = {}) =>
      ({
        signed_in: true,
        role: "owner",
        offer,
        credits: status ? { subscription: sub(status) } : {},
        ...extra,
      }) as unknown as AccountSummary;

    test("a plan past due still holds; canceled and never paid do not", () => {
      expect(paidPlan(account("active"))?.plan).toBe("pro");
      expect(paidPlan(account("trialing"))?.plan).toBe("pro");
      expect(paidPlan(account("past_due"))?.plan).toBe("pro");
      expect(paidPlan(account("canceled"))).toBeNull();
      expect(paidPlan(account("none"))).toBeNull();
      expect(paidPlan(account(null))).toBeNull();
    });

    test("only a signed-in Free account, on a Cloud that sells plans, sees Unlock", () => {
      expect(offersUnlock(account(null))).toBe(true);
      expect(offersUnlock(account("past_due"))).toBe(false);
      expect(offersUnlock(account(null, { signed_in: false }))).toBe(false);
      expect(
        offersUnlock(
          account(null, { offer: { ...(offer as unknown as CodeOffer), purchasable: false } }),
        ),
      ).toBe(false);
      expect(offersUnlock(account(null, { offer: null }))).toBe(false);
      expect(offersUnlock(account(null, { role: "member" }))).toBe(false);
      // A plan Caveman set with no Stripe subscription still holds; credits to spend only need turning on.
      expect(
        offersUnlock({ ...account(null), credits: { plan: "pro" } } as unknown as AccountSummary),
      ).toBe(false);
      expect(
        offersUnlock({
          ...account(null),
          credits: { plan: "free", balance_micros: 5_000_000 },
        } as unknown as AccountSummary),
      ).toBe(false);
    });
  });
});
