import { builderWords, generatedLine, resultLine } from "./builders";
import { type Computer, type ComputerRow } from "./cloud";
import { UPDATES_ON_WAKE, computerStatus } from "./computers";
import {
  CLOUD_BY_NAME,
  NO_AGENT,
  catalogOf,
  cloudFromMac,
  cloudNeed,
  offerOf,
  settlePick,
  stillChecking,
} from "./engines";
import { type BoardChange, type LiveChat, type StartInput } from "./source";
import {
  ENGINE_ID,
  cannotStart,
  didNotStart,
  isStarting,
  startChat,
  type StartRequest,
  type StartWith,
} from "./start";
import { type BuildersResult, type EngineDescriptor } from "@caveman-app/session-protocol";
import { describe, expect, it } from "vitest";

describe("live/builders", () => {
  // A lead's builders in the desktop's words: what became of each, and the one result once their work came together.

  /** Tuesday Nov 10 2026, 3:00 PM in New York. */
  const NOW = Date.parse("2026-11-10T20:00:00.000Z");
  const ZONE = "America/New_York";

  describe("what became of a builder", () => {
    const said = (builder: Parameters<typeof builderWords>[0]) => {
      const { words, tone } = builderWords(builder, NOW, ZONE);
      return [words, tone];
    };

    it("is one state in words, each with its one colour", () => {
      expect(said({ state: "working" })).toEqual(["Working", "quiet"]);
      expect(said({ state: "done" })).toEqual(["Done", "quiet"]);
      expect(said({ state: "merged" })).toEqual(["Merged", "quiet"]);
      expect(said({ state: "left_out", why: "conflicts in a.ts" })).toEqual([
        "Left out: conflicts in a.ts",
        "warn",
      ]);
      expect(said({ state: "failed", why: "its agent stopped" })).toEqual([
        "Failed: its agent stopped",
        "bad",
      ]);
      // With no reason given, the state alone: never a colon and nothing after it.
      expect(said({ state: "left_out" })).toEqual(["Left out", "warn"]);
      expect(said({ state: "failed", why: "  " })).toEqual(["Failed", "bad"]);
    });

    it("says until when a paused builder waits, in the person's own clock, and only Paused when its plan named no time", () => {
      expect(
        said({ state: "paused", until: "2026-11-11T04:08:00.000Z", plan: "Claude plan" }),
      ).toEqual(["Paused until 11:08 PM", "warn"]);
      expect(said({ state: "paused", until: "2026-11-14T12:44:00.000Z" })).toEqual([
        "Paused until Sat 7:44 AM",
        "warn",
      ]);
      expect(said({ state: "paused" })).toEqual(["Paused", "warn"]);
      // A reset already past says no time: it carries on by itself.
      expect(said({ state: "paused", until: "2026-11-10T19:00:00.000Z" })).toEqual([
        "Paused",
        "warn",
      ]);
      expect(
        builderWords({ state: "paused", until: "2026-11-11T04:08:00.000Z" }, NOW, "UTC").words,
      ).toBe("Paused until Wed 4:08 AM");
    });

    it("only a builder at work lets its row say what it is doing now instead", () => {
      expect(builderWords({ state: "working" }, NOW).working).toBe(true);
      for (const state of ["done", "merged", "left_out", "paused", "failed"] as const)
        expect(builderWords({ state }, NOW).working).toBe(false);
    });
  });

  describe("a lead's builders' one result", () => {
    const result = (patch: Partial<BuildersResult> = {}): BuildersResult => ({
      total: 30,
      merged: 28,
      left_out: [
        { title: "Port the settings page", why: "conflicts in a.ts" },
        { title: "Port the sidebar", why: "its agent stopped" },
      ],
      pull_requests: [{ number: 128, url: "https://github.com/acme/app/pull/128" }],
      ...patch,
    });

    it("is one line: how many merged, how many were left out, and the pull request", () => {
      expect(resultLine(result())).toBe("28 of 30 merged · 2 left out · PR #128");
      expect(resultLine(result({ merged: 30, left_out: [] }))).toBe("30 of 30 merged · PR #128");
      // One pull request per repository the lead works in.
      expect(
        resultLine(
          result({
            pull_requests: [
              { number: 128, url: "u", repo: "acme/app" },
              { number: 57, url: "u", repo: "acme/api" },
            ],
          }),
        ),
      ).toBe("28 of 30 merged · 2 left out · PR #128, #57");
      expect(resultLine(result({ pull_requests: [] }))).toBe(
        "28 of 30 merged · 2 left out · no pull request",
      );
    });

    it("is what the chat shows for the message the runtime wrote, never the instructions the agent was given", () => {
      const text =
        "[Caveman Code] Your builders have finished. Review the merged branch and open a pull request.";
      expect(
        generatedLine({
          text,
          generated: { shown: "Builders finished" },
          builders_result: result(),
        }),
      ).toBe("28 of 30 merged · 2 left out · PR #128");
      // No pull request was opened: why, in the runtime's own sentence for a person.
      expect(
        generatedLine({
          text,
          generated: { shown: "" },
          builders_result: result({
            pull_requests: [],
            problem: "GitHub isn't connected on this Mac.",
          }),
        }),
      ).toBe(
        "28 of 30 merged · 2 left out · no pull request\n\nGitHub isn't connected on this Mac.",
      );
    });
  });

  describe("a message the runtime wrote for the agent", () => {
    it("reads as its one line for a person", () => {
      expect(
        generatedLine({
          text: "Carry on from where you stopped. Do not repeat finished work.",
          generated: { shown: "Carried on after the plan reset" },
        }),
      ).toBe("Carried on after the plan reset");
      expect(
        generatedLine({
          text: "…",
          generated: { shown: "Port the settings page finished" },
          from: { title: "Port the settings page" },
        }),
      ).toBe("Port the settings page finished");
      // The line does not name who wrote it: the builder's title leads.
      expect(
        generatedLine({
          text: "…",
          generated: { shown: "Finished" },
          from: { title: "Port the sidebar" },
        }),
      ).toBe("Port the sidebar: Finished");
      expect(generatedLine({ text: "…", generated: { shown: "  " } })).toBe("Agent finished");
    });

    it("reads history from before the runtime said so, by its bracket lines", () => {
      expect(
        generatedLine({
          text: '[Builder "Port the sidebar" finished its turn (completed)]\nIt changed 4 files.',
        }),
      ).toBe("Port the sidebar finished");
      expect(generatedLine({ text: '[Builder "Port the sidebar" was stopped]' })).toBe(
        "Port the sidebar stopped",
      );
      expect(generatedLine({ text: '[Builder "Port the sidebar" failed: exit 1]' })).toBe(
        "Port the sidebar failed",
      );
      expect(
        generatedLine({
          text: "[Caveman Code] Your builders have finished. 28 of 30 builders merged. Pull request: https://github.com/acme/app/pull/128",
        }),
      ).toBe("28 of 30 merged · 2 left out · PR #128");
      expect(generatedLine({ text: "[Caveman Code] Your builders have finished." })).toBe(
        "Agents finished",
      );
    });

    it("leaves the person's own words, and another chat's, alone", () => {
      expect(generatedLine({ text: "Make the relay test stop flaking" })).toBeNull();
      expect(generatedLine({ text: "Use the new endpoint", from: { title: "Lead" } })).toBeNull();
      expect(generatedLine({ text: "[Builder] is a word I typed" })).toBeNull();
    });
  });
});

describe("live/computers", () => {
  // A computer's row as Caveman lists it, read into one state (computers.ts): a Mac awake, asleep or offline, a Cloud
  // computer in each of its states, and what its row adds. This is the reading the runtime's tests of the phone use; what
  // a person reads of a place is pinned in words.test.ts.

  const NOW = Date.parse("2026-11-09T12:00:00.000Z");
  const ago = (ms: number) => new Date(NOW - ms).toISOString();
  const MIN = 60_000;
  const DAY = 24 * 3_600_000;

  const mac = (patch: Partial<Computer> = {}): Computer => ({
    runtime_id: "rt-mac",
    computer_id: "c-mac",
    kind: "laptop",
    name: "Studio",
    online: true,
    last_seen_at: ago(5_000),
    ...patch,
  });
  const row = (patch: Partial<ComputerRow> = {}): ComputerRow => ({
    desired_state: "running",
    observed_state: "running",
    observed_reason: "",
    ...patch,
  });
  const box = (
    patch: Partial<Computer> = {},
    rowPatch?: Partial<ComputerRow> | null,
  ): Computer => ({
    runtime_id: "rt-box",
    computer_id: "c-box",
    kind: "cloud",
    name: "caveman-code",
    online: true,
    state: "running",
    last_seen_at: ago(5_000),
    ...(rowPatch === null ? {} : { row: row(rowPatch) }),
    ...patch,
  });
  const said = (c: Computer) => {
    const { state, label, tone } = computerStatus(c, NOW, "UTC");
    return [state, label, tone];
  };

  describe("a Mac", () => {
    it("is online while Caveman hears from it", () => {
      expect(said(mac())).toEqual(["online", "Online", "ok"]);
    });

    it("is asleep once it is not on line and was heard from within a day, and offline after that or when never heard", () => {
      expect(said(mac({ online: false, last_seen_at: ago(10 * MIN) }))).toEqual([
        "asleep",
        "Asleep",
        "idle",
      ]);
      expect(said(mac({ online: false, last_seen_at: ago(23 * 3_600_000) }))).toEqual([
        "asleep",
        "Asleep",
        "idle",
      ]);
      expect(said(mac({ online: false, last_seen_at: ago(2 * DAY) }))).toEqual([
        "offline",
        "Offline",
        "idle",
      ]);
      expect(said(mac({ online: false, last_seen_at: "" }))).toEqual([
        "offline",
        "Offline",
        "idle",
      ]);
      expect(said(mac({ online: false, last_seen_at: new Date(0).toISOString() }))).toEqual([
        "offline",
        "Offline",
        "idle",
      ]);
    });
  });

  describe("a Cloud computer, by its row", () => {
    it("runs once its runtime is on line, and is starting while its machine runs and the runtime has not linked", () => {
      expect(said(box())).toEqual(["online", "Running", "ok"]);
      expect(said(box({ online: false, runtime_id: "" }))).toEqual([
        "starting",
        "Starting",
        "idle",
      ]);
    });

    it("is asleep with no runtime, and says so when the plan's usage ran out", () => {
      const asleep = box(
        { online: false, runtime_id: "", state: "suspended" },
        { desired_state: "suspended", observed_state: "suspended" },
      );
      expect(said(asleep)).toEqual(["asleep", "Asleep", "idle"]);
      expect(
        said(
          box(
            { online: false, runtime_id: "", state: "suspended" },
            { desired_state: "suspended", observed_state: "suspended", sleep_reason: "usage" },
          ),
        ),
      ).toEqual(["asleep", "Asleep: plan usage used up", "idle"]);
      expect(
        said(box({ online: true }, { desired_state: "suspended", observed_state: "running" })),
      ).toEqual(["asleep", "Going to sleep", "idle"]);
    });

    it("is waking or starting on its way up, and says what holds it up when something does", () => {
      const up = { online: false, runtime_id: "", state: "starting" } as const;
      expect(said(box(up, { desired_state: "running", observed_state: "suspended" }))).toEqual([
        "starting",
        "Waking",
        "idle",
      ]);
      expect(
        said(
          box(up, {
            desired_state: "running",
            observed_state: "starting",
            observed_reason: "booting",
          }),
        ),
      ).toEqual(["starting", "Starting", "idle"]);
      expect(
        said(
          box(up, {
            desired_state: "running",
            observed_state: "pending",
            observed_reason: "no room on any host in eu-west",
          }),
        ),
      ).toEqual(["starting", "Waiting: no room on any host in eu-west", "idle"]);
      const long = "x".repeat(400);
      expect(
        computerStatus(
          box(up, { desired_state: "running", observed_state: "pending", observed_reason: long }),
          NOW,
        ).label,
      ).toHaveLength("Waiting: ".length + 120);
    });

    it("says it failed, with Cloud's reason, and that it stopped", () => {
      expect(
        said(
          box(
            { online: false },
            { observed_state: "failed", observed_reason: "image pull failed" },
          ),
        ),
      ).toEqual(["offline", "Failed: image pull failed", "bad"]);
      expect(said(box({ online: false }, { observed_state: "failed" }))).toEqual([
        "offline",
        "Failed",
        "bad",
      ]);
      expect(
        said(
          box(
            { online: false, state: "stopped" },
            { desired_state: "stopped", observed_state: "stopped" },
          ),
        ),
      ).toEqual(["offline", "Stopped", "idle"]);
      expect(
        said(box({ online: true }, { desired_state: "stopped", observed_state: "running" })),
      ).toEqual(["offline", "Stopping", "idle"]);
    });

    it("adds that it updates when it next wakes, and for a month that Caveman lost its disk", () => {
      expect(computerStatus(box(), NOW, "UTC").notes).toEqual([]);
      expect(computerStatus(box({}, { runtime_outdated: true }), NOW, "UTC").notes).toEqual([
        UPDATES_ON_WAKE,
      ]);
      const lost = computerStatus(
        box(
          { online: false, runtime_id: "", state: "suspended" },
          {
            desired_state: "suspended",
            observed_state: "suspended",
            disk_lost_at: "2026-11-07T23:30:00.000Z",
            runtime_outdated: true,
          },
        ),
        NOW,
        "UTC",
      );
      expect(lost.label).toBe("Asleep");
      expect(lost.notes).toEqual([
        "Caveman lost this computer's disk on Nov 7. Its chats continued from their last copy.",
        UPDATES_ON_WAKE,
      ]);
      expect(computerStatus(box({}, { disk_lost_at: ago(31 * DAY) }), NOW, "UTC").notes).toEqual(
        [],
      );
      expect(computerStatus(box({}, { disk_lost_at: "not a date" }), NOW, "UTC").notes).toEqual([]);
    });
  });

  describe("a Cloud computer a Cloud names only by its runtime", () => {
    it("reads by what the chat list says of it", () => {
      expect(said(box({}, null))).toEqual(["online", "Running", "ok"]);
      expect(said(box({ online: false, state: "starting" }, null))).toEqual([
        "starting",
        "Starting",
        "idle",
      ]);
      expect(said(box({ online: false, state: "suspended" }, null))).toEqual([
        "asleep",
        "Asleep",
        "idle",
      ]);
      expect(said(box({ online: false, state: "stopped" }, null))).toEqual([
        "offline",
        "Stopped",
        "idle",
      ]);
    });
  });
});

describe("live/engines", () => {
  // What a picker lists for a chat's place, pinned: a Mac's own agents and models and nothing it lacks; Cloud's from a
  // Cloud computer, else read from a Mac's list of the person's plans and keys, else the agents Cloud runs by name; the
  // one line where there is nothing to list; and a new chat's pick settled on its place.

  const NOW = Date.parse("2026-11-10T09:00:00.000Z");
  const CAPS = {
    structured: true,
    fork: true,
    steer: true,
    interrupt: true,
    tool_hooks: true,
    resume_across_machines: true,
    approvals: true,
    plans: true,
    subagents: true,
    images: true,
    mcp: true,
  };
  type Auth = EngineDescriptor["auth"];
  const engine = (
    id: string,
    label: string,
    auth: Auth,
    models: EngineDescriptor["models"] = [],
    more: Partial<EngineDescriptor> = {},
  ): EngineDescriptor =>
    ({ id, label, capabilities: CAPS, models, auth, ...more }) as EngineDescriptor;
  const signedIn = (accounts: Auth["accounts"] = [], everywhere?: Auth["everywhere"]): Auth => ({
    state: "signed_in",
    accounts,
    ...(everywhere ? { everywhere } : {}),
  });
  const plan = (
    kind: "claude_plan" | "chatgpt_plan",
    status: "ready" | "used_up" | "expired" | "revoked" = "ready",
    more: object = {},
  ) =>
    ({
      id: `connection:${kind}`,
      label: "Plan",
      kind: "login",
      active: true,
      where: "everywhere",
      connection: { kind, status, ...more },
    }) as Auth["accounts"][number];
  const own = {
    id: "own",
    label: "ada@example.com",
    kind: "login",
    active: true,
    where: "this_mac",
  } as Auth["accounts"][number];

  const OPUS = {
    id: "claude-opus-5-5",
    label: "Opus 5.5",
    efforts: ["low", "medium", "high", "xhigh", "max"],
    default_effort: "high",
    speeds: ["fast"],
  };
  const SONNET = {
    id: "claude-sonnet-5-5",
    label: "Sonnet 5.5",
    efforts: ["low", "medium", "high"],
    default_effort: "high",
  };
  const OLD = {
    id: "claude-opus-4-1",
    label: "Opus 4.1",
    efforts: ["low", "medium", "high"],
    legacy: true,
  };
  const AUTO = { id: "auto", label: "Auto", efforts: ["low", "medium", "high"] };

  const claude = (auth: Auth = signedIn([own], "available"), models = [AUTO, OPUS, SONNET, OLD]) =>
    engine("claude-agent", "Claude Code", auth, models, { default_model: "claude-opus-5-5" });
  const codex = (auth: Auth = signedIn([own], "available")) =>
    engine("codex", "Codex", auth, [
      AUTO,
      { id: "gpt-5-5", label: "GPT-5.5", efforts: ["low", "medium", "high"] },
    ]);
  const caveman = (auth: Auth = { state: "api_key", accounts: [] }) =>
    engine("caveman", "Caveman", auth, [
      AUTO,
      { id: "anthropic/claude-opus-5-5", label: "Claude Opus 5.5", efforts: ["low", "high"] },
      { id: "caveman/moonshot/kimi-k3", label: "Kimi K3", efforts: [] },
    ]);

  describe("what a computer offers", () => {
    it("lists the agents it can run now, by the app's names, with their models as it names them", () => {
      const mac = [
        claude(),
        codex({ state: "signed_out", accounts: [] }),
        engine("cursor", "Cursor", {
          state: "unavailable",
          accounts: [],
          message: "Cursor is not installed on this computer.",
        }),
      ];
      const offer = catalogOf(mac);
      // Signed out and not installed are not offered: a chat there would be refused.
      expect(offer.map((e) => e.id)).toEqual(["claude-agent"]);
      // Menus say "Claude Agent", whatever the computer calls it.
      expect(offer[0]).toMatchObject({ label: "Claude Agent", defaultModel: "claude-opus-5-5" });
      expect(offer[0]!.models).toEqual([
        { id: "auto", label: "Auto", efforts: ["low", "medium", "high"] },
        {
          id: "claude-opus-5-5",
          label: "Opus 5.5",
          efforts: ["low", "medium", "high", "xhigh", "max"],
          defaultEffort: "high",
          speeds: ["fast"],
        },
        {
          id: "claude-sonnet-5-5",
          label: "Sonnet 5.5",
          efforts: ["low", "medium", "high"],
          defaultEffort: "high",
        },
        {
          id: "claude-opus-4-1",
          label: "Opus 4.1",
          efforts: ["low", "medium", "high"],
          legacy: true,
        },
      ]);
      // The same list reads as the same offer, so a screen that reads it does not draw again.
      expect(catalogOf(mac)).toBe(offer);
    });

    it("gives an agent that names no model one row by its own name, for its computer's default", () => {
      const [only] = catalogOf([claude(signedIn([own]), [])]);
      expect(only!.models).toEqual([{ id: "", label: "Claude Agent", efforts: [] }]);
      expect(only).not.toHaveProperty("defaultModel");
    });

    it("puts a Caveman engine model under whose key it runs on, and leaves out an agent the board cannot hold a chat on", () => {
      const [mine] = catalogOf([caveman(), engine("muse", "Muse", signedIn())]);
      expect(mine!.id).toBe("caveman");
      expect(mine!.models.map((m) => [m.label, m.source])).toEqual([
        ["Auto", undefined],
        ["Claude Opus 5.5", "Anthropic"],
        ["Kimi K3", "Caveman credits"],
      ]);
    });

    it("knows a computer that is still finding out what it is signed in to", () => {
      expect(stillChecking([claude({ state: "checking", accounts: [] })])).toBe(true);
      expect(stillChecking([claude({ state: "checking", accounts: [] }), codex()])).toBe(false);
      expect(stillChecking([claude({ state: "signed_out", accounts: [] })])).toBe(false);
    });
  });

  describe("what a chat in Cloud still needs, read from a Mac's list", () => {
    it("is nothing where a plan or key kept by Caveman works there, or will again by itself", () => {
      expect(cloudNeed(claude(signedIn([plan("claude_plan")], "available")), NOW)).toBeNull();
      expect(
        cloudNeed(
          claude(
            signedIn(
              [plan("claude_plan", "used_up", { used_up_until: "2026-11-11T09:00:00.000Z" })],
              "available",
            ),
          ),
          NOW,
        ),
      ).toBeNull();
      // The Caveman engine runs in Cloud on the Caveman plan; before plans connected once, nothing is asked.
      expect(cloudNeed(caveman(), NOW)).toBeNull();
      expect(cloudNeed(claude(signedIn([own])), NOW)).toBeNull();
      expect(cloudNeed(undefined, NOW)).toBeNull();
    });

    it("says the web's sentences in the same cases", () => {
      // Signed in on this Mac only: nothing of it works in Cloud yet.
      expect(cloudNeed(claude(signedIn([own], "available")), NOW)).toEqual({
        kind: "connect",
        line: "Claude isn't connected for Cloud.",
      });
      expect(cloudNeed(codex(signedIn([own], "available")), NOW)).toEqual({
        kind: "connect",
        line: "ChatGPT isn't connected for Cloud.",
      });
      expect(
        cloudNeed(claude(signedIn([plan("claude_plan", "expired")], "available")), NOW),
      ).toEqual({ kind: "reconnect", line: "Your Claude sign-in expired." });
      expect(
        cloudNeed(
          claude(
            signedIn(
              [plan("claude_plan", "ready", { expires_at: "2026-11-01T00:00:00.000Z" })],
              "available",
            ),
          ),
          NOW,
        ),
      ).toEqual({ kind: "reconnect", line: "Your Claude sign-in expired." });
      expect(cloudNeed(claude(signedIn([own], "off")), NOW)).toEqual({
        kind: "admin_off",
        line: "Your admin turned Claude plans off. Add an Anthropic key, or run this chat on your Mac.",
      });
      expect(
        cloudNeed(
          codex(signedIn([plan("chatgpt_plan", "ready", { off: true })], "available")),
          NOW,
        ),
      ).toEqual({
        kind: "admin_off",
        line: "Your admin turned ChatGPT plans off. Add an OpenAI key, or run this chat on your Mac.",
      });
      expect(cloudNeed(engine("cursor", "Cursor", signedIn()), NOW)).toEqual({
        kind: "unsupported",
        line: "Cursor doesn't run in Cloud. Pick Claude Agent, Codex or Caveman.",
      });
    });
  });

  describe("what Cloud would run, read from a Mac's list", () => {
    it("lists the agents Cloud runs that need nothing more there, without the Mac's own router for Claude Agent and Codex", () => {
      const mac = [
        caveman(),
        claude(signedIn([plan("claude_plan")], "available")),
        codex(signedIn([own], "available")),
        engine("cursor", "Cursor", signedIn()),
      ];
      const read = cloudFromMac(mac, NOW);
      expect(read.engines.map((e) => e.id)).toEqual(["caveman", "claude-agent"]);
      // Auto is the Caveman engine's own in Cloud; a Cloud computer does not run it for Claude Agent.
      expect(read.engines[0]!.models.map((m) => m.id)).toContain("auto");
      expect(read.engines[1]!.models.map((m) => m.id)).toEqual([
        "claude-opus-5-5",
        "claude-sonnet-5-5",
        "claude-opus-4-1",
      ]);
      // Why Codex is not there, and where a phone sends its person for it.
      expect(read.missing).toEqual([
        {
          engine: "codex",
          line: "ChatGPT isn't connected for Cloud. Connect it on your Mac (Settings > Models & keys).",
        },
      ]);
      expect(cloudFromMac(mac, NOW)).toBe(read);
    });

    it("offers the Caveman engine by name where the Mac does not run it: Cloud runs it on the Caveman plan", () => {
      const read = cloudFromMac([claude(signedIn([own], "off"))], NOW);
      expect(read.engines).toEqual([
        { id: "caveman", label: "Caveman", models: [{ id: "", label: "Caveman", efforts: [] }] },
      ]);
      expect(read.missing).toEqual([
        {
          engine: "claude-agent",
          line: "Your admin turned Claude plans off. Add an Anthropic key, or run this chat on your Mac.",
        },
      ]);
    });
  });

  describe("what a picker lists for a place", () => {
    it("lists a Mac's own, and says what it waits for while the Mac has not said", () => {
      const listed = [claude()];
      expect(offerOf({ kind: "mac", name: "Studio", listed, is: "running" }, NOW)).toEqual({
        engines: catalogOf(listed),
        line: null,
        missing: [],
      });
      expect(
        offerOf({ kind: "mac", name: "Studio", listed: undefined, is: "running" }, NOW),
      ).toMatchObject({ engines: [], line: "Loading…" });
      expect(
        offerOf({ kind: "mac", name: "Studio", listed: undefined, is: "asleep" }, NOW),
      ).toMatchObject({ engines: [], line: "Its models show when Studio wakes." });
      expect(
        offerOf({ kind: "mac", name: "Studio", listed: undefined, is: "offline" }, NOW),
      ).toMatchObject({ engines: [], line: "Its models show when Studio is back online." });
      // What it last said stands while it sleeps: its chats' pickers still list it.
      expect(offerOf({ kind: "mac", name: "Studio", listed, is: "asleep" }, NOW).engines).toBe(
        catalogOf(listed),
      );
    });

    it("says what to do on a Mac that has yet to let this phone in, with the code to check", () => {
      expect(
        offerOf(
          {
            kind: "mac",
            name: "Studio",
            listed: undefined,
            is: "running",
            allow: { state: "waiting", code: "4827" },
          },
          NOW,
        ).line,
      ).toBe("On Studio, choose Allow when it shows this code: 4827");
      expect(
        offerOf(
          {
            kind: "mac",
            name: "Studio",
            listed: undefined,
            is: "running",
            allow: { state: "refused", code: "4827" },
          },
          NOW,
        ).line,
      ).toBe("Allow this phone on Studio (Settings > General).");
    });

    it("says where an agent is set up when a place runs none: a phone sets up nothing", () => {
      const none = [claude({ state: "signed_out", accounts: [] })];
      expect(offerOf({ kind: "mac", name: "Studio", listed: none, is: "running" }, NOW)).toEqual({
        engines: [],
        line: "No agent is set up on Studio yet. Set one up there (Settings > Models & keys).",
        missing: [],
        none: true,
      });
      expect(offerOf({ kind: "cloud", listed: none, mac: undefined }, NOW)).toEqual({
        engines: [],
        line: "No agent is connected for Cloud yet. Connect one on your Mac (Settings > Models & keys).",
        missing: [],
        none: true,
      });
      // The chip says the same in two words, in a model's place: never one the place lacks.
      expect(NO_AGENT).toBe("No agent");
      // Still finding out: it says so, never that there is none.
      const checking = offerOf(
        {
          kind: "mac",
          name: "Studio",
          listed: [claude({ state: "checking", accounts: [] })],
          is: "running",
        },
        NOW,
      );
      expect(checking.line).toBe("Loading…");
      expect(checking.none).toBeUndefined();
      // Nothing heard from the place yet (it sleeps, or has not answered): nothing is known, so nothing is said of it.
      expect(
        offerOf({ kind: "mac", name: "Studio", listed: undefined, is: "asleep" }, NOW).none,
      ).toBeUndefined();
      expect(
        offerOf({ kind: "mac", name: "Studio", listed: undefined, is: "running" }, NOW).none,
      ).toBeUndefined();
    });

    it("lists Cloud's own where a Cloud computer has said, else what a Mac says runs there, else the agents Cloud runs by name", () => {
      const box = [claude(signedIn([], "manage"), [OPUS])];
      const mac = [
        claude(signedIn([plan("claude_plan")], "available")),
        codex(signedIn([own], "available")),
      ];
      // A Cloud computer's own word wins; why an agent is missing there is still said, from the Mac's list.
      expect(offerOf({ kind: "cloud", listed: box, mac }, NOW)).toEqual({
        engines: catalogOf(box),
        line: null,
        missing: [
          {
            engine: "codex",
            line: "ChatGPT isn't connected for Cloud. Connect it on your Mac (Settings > Models & keys).",
          },
        ],
      });
      // An agent the Cloud computer does run is never also said to be missing, whatever the Mac's list says of it.
      const both = [claude(signedIn([], "manage"), [OPUS]), codex(signedIn([], "manage"))];
      expect(offerOf({ kind: "cloud", listed: both, mac }, NOW).missing).toEqual([]);
      expect(offerOf({ kind: "cloud", listed: undefined, mac }, NOW)).toEqual({
        engines: cloudFromMac(mac, NOW).engines,
        line: null,
        missing: cloudFromMac(mac, NOW).missing,
      });
      expect(offerOf({ kind: "cloud", listed: undefined, mac: undefined }, NOW)).toEqual({
        engines: CLOUD_BY_NAME,
        line: null,
        missing: [],
      });
      expect(CLOUD_BY_NAME.map((e) => [e.label, e.models.map((m) => m.id)])).toEqual([
        ["Caveman", [""]],
        ["Claude Agent", [""]],
        ["Codex", [""]],
      ]);
    });

    it("says so where no place is picked", () => {
      expect(offerOf(null, NOW, true).line).toBe("Loading…");
      expect(offerOf(null, NOW).line).toBe("No place can take a chat now.");
    });
  });

  describe("a new chat's pick, settled on its place", () => {
    const offer = catalogOf([claude(), codex()]);

    it("keeps the agent and model wanted where the place has them, by the model's id or its name", () => {
      expect(settlePick(offer, { engine: "claude-agent", model: "claude-sonnet-5-5" })).toEqual({
        engine: "claude-agent",
        model: "claude-sonnet-5-5",
      });
      expect(settlePick(offer, { engine: "claude-agent", model: "Sonnet 5.5" })).toEqual({
        engine: "claude-agent",
        model: "claude-sonnet-5-5",
      });
    });

    it("starts the agent on its own default where the place lacks the model", () => {
      expect(settlePick(offer, { engine: "claude-agent", model: "claude-fable-5-1" })).toEqual({
        engine: "claude-agent",
        model: "claude-opus-5-5",
      });
      // No default named: its first current model.
      expect(settlePick(offer, { engine: "codex", model: "gpt-9" })).toEqual({
        engine: "codex",
        model: "auto",
      });
    });

    it("takes the first agent the place does run where it lacks the one wanted: never one it lacks", () => {
      // The phone's own default is the Caveman engine, which this Mac does not run.
      expect(settlePick(offer, { engine: "caveman", model: "auto" })).toEqual({
        engine: "claude-agent",
        model: "claude-opus-5-5",
      });
      expect(
        settlePick(catalogOf([codex(), caveman()]), { engine: "cursor", model: "composer-2" }),
      ).toEqual({ engine: "caveman", model: "auto" });
      expect(settlePick(offer, null)).toEqual({ engine: "claude-agent", model: "claude-opus-5-5" });
      expect(settlePick([], { engine: "caveman", model: "auto" })).toBeNull();
    });
  });
});

describe("live/start", () => {
  // A chat started from the phone: on a Mac through its runtime, in Cloud through Cloud's own route and then the
  // computer Cloud picked; on the board from the tap, saying what it waits for; and what it says when it cannot start.
  // Cloud and the computer are stand-ins that record what they were asked; the real ones are in packages/runtime's
  // phoneLive.integration.test.ts.

  function board() {
    let chats: LiveChat[] = [];
    const lines: string[] = [];
    return {
      chats: () => chats,
      lines,
      dispatch(change: BoardChange) {
        if (change.type === "add") chats = [change.chat, ...chats];
        else if (change.type === "remove") chats = chats.filter((c) => c.id !== change.id);
        else {
          if (change.patch.line) lines.push(change.patch.line);
          chats = chats.map((c) => {
            if (c.id !== change.id) return c;
            const next = { ...c, ...change.patch };
            if (change.type === "update") for (const key of change.clear ?? []) delete next[key];
            return next;
          });
        }
      },
    };
  }

  const settle = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));
  /** Waits up to 2 s for `done`: tries again on a timer, whose tick is 15.6 ms on Windows. */
  const until = async (done: () => boolean) => {
    for (let i = 0; i < 200 && !done(); i++) await settle(10);
  };
  const relay = { name: "relay", github: "acme/relay", path: "/Users/ada/code/relay" };
  const STUDIO = { kind: "mac", computer_id: "c-mac", name: "Studio" } as const;
  const ask = (patch: Partial<StartRequest> = {}): StartRequest => ({
    text: "Fix the relay test",
    title: "Fix the relay test",
    project: relay,
    engine: "claude",
    model: "",
    on: STUDIO,
    ...patch,
  });

  /** What stands in for Cloud, the connection and the screen: each records what it was asked. */
  function world(patch: Partial<StartWith> = {}) {
    const shown = board();
    const cloud: Array<{ title: string; repo: string; engine: string }> = [];
    const reached: string[] = [];
    const started: StartInput[] = [];
    const done: Array<[string, string]> = [];
    const failed: Array<[string, string, string, boolean]> = [];
    const a: StartWith = {
      board: shown,
      device: (computerId) => (computerId ? `live:${computerId}` : "live:cloud"),
      startInCloud: async (input) => {
        cloud.push(input);
        return { computer_id: "c-box" };
      },
      reach: async (computerId, said) => {
        reached.push(computerId);
        // It wakes, then connects, each a later turn rather than a timer, so a test's settle() outlasts it on any OS:
        // timers fire on Windows' ~16 ms tick, where waits of 1 and then 5 ms ran past a 20 ms settle.
        await Promise.resolve();
        said(`Waking ${computerId}`);
        await Promise.resolve();
        said(`Connecting to ${computerId}`);
        return {
          start: async (input) => {
            started.push(input);
            return "w-new";
          },
        };
      },
      onStarted: (placeholder, real) => done.push([placeholder, real]),
      onFailed: (placeholder, text, why, again) => failed.push([placeholder, text, why, again]),
      now: () => 1_000,
      ...patch,
    };
    return { a, shown, cloud, reached, started, done, failed };
  }

  describe("a chat started on a Mac", () => {
    it("is on the board from the tap, and starts in the project's folder there through its runtime", async () => {
      const w = world();
      const id = startChat(ask(), w.a);
      expect(isStarting(id)).toBe(true);
      // At once: your message in it, at work, saying what it waits for.
      expect(w.shown.chats()).toMatchObject([
        {
          id,
          title: "Fix the relay test",
          repo: "relay",
          device: "live:c-mac",
          engine: "claude",
          phase: "working",
          line: "Sending",
          items: [{ kind: "you", text: "Fix the relay test", state: "sending" }],
        },
      ]);
      await settle(20);
      expect(w.cloud).toEqual([]);
      expect(w.reached).toEqual(["c-mac"]);
      expect(w.started).toEqual([
        {
          repo: { path: "/Users/ada/code/relay" },
          engine: "claude-agent",
          text: "Fix the relay test",
          title: "Fix the relay test",
        },
      ]);
      expect(w.done).toEqual([[id, "w-new"]]);
      expect(w.failed).toEqual([]);
      // What the wait said, in order.
      expect(w.shown.lines).toEqual(["Waking c-mac", "Connecting to c-mac"]);
    });

    it("clones a repository the Mac has no checkout of, and hands over the model picked with its effort and speed", async () => {
      const w = world();
      startChat(
        ask({
          project: { name: "site", github: "acme/site" },
          model: "claude-sonnet-5-5",
          effort: "high",
          speed: "fast",
        }),
        w.a,
      );
      await settle(20);
      expect(w.started).toEqual([
        {
          repo: { url: "https://github.com/acme/site" },
          engine: "claude-agent",
          text: "Fix the relay test",
          title: "Fix the relay test",
          model: "claude-sonnet-5-5",
          effort: "high",
          speed: "fast",
        },
      ]);
    });

    it("starts on what its place runs once the place answers, and says so from then on", async () => {
      const asked: unknown[] = [];
      const w = world({
        // The Mac has no Caveman engine: the chat starts on the agent it does run, at that agent's own model.
        settle: async (computerId, pick) => {
          asked.push([computerId, pick]);
          return { engine: "claude", model: "claude-opus-5-5" };
        },
      });
      const id = startChat(ask({ engine: "caveman", model: "auto", effort: "medium" }), w.a);
      expect(w.shown.chats()[0]).toMatchObject({ engine: "caveman", model: "auto" });
      await settle(20);
      // Asked only once the Mac answers, with what was picked and whether the person picked it themselves.
      expect(asked).toEqual([["c-mac", { engine: "caveman", model: "auto", picked: undefined }]]);
      expect(w.started).toMatchObject([
        { engine: "claude-agent", model: "claude-opus-5-5", effort: "medium" },
      ]);
      expect(w.shown.chats()[0]).toMatchObject({ id, engine: "claude", model: "claude-opus-5-5" });
      expect(w.done).toEqual([[id, "w-new"]]);
    });

    it("does not start where its place has nothing to run it on, and says so in the place's words", async () => {
      const w = world({
        settle: async () => {
          throw new Error(
            "No agent is set up on Studio yet. Set one up there (Settings > Models & keys).",
          );
        },
      });
      const id = startChat(ask(), w.a);
      await settle(20);
      expect(w.started).toEqual([]);
      expect(w.failed).toEqual([
        [
          id,
          "Fix the relay test",
          "The chat didn't start: No agent is set up on Studio yet. Set one up there (Settings > Models & keys).",
          true,
        ],
      ]);
    });
  });

  describe("a chat started in Cloud", () => {
    it("asks Cloud for the computer first, then starts on the one Cloud picked, cloned from GitHub", async () => {
      const w = world();
      const id = startChat(ask({ on: { kind: "cloud" }, engine: "codex" }), w.a);
      expect(w.shown.chats()).toMatchObject([{ id, device: "live:cloud", line: "Waking Cloud…" }]);
      await settle(20);
      // Only what Cloud's route takes: no person, no computer. Which computer is Cloud's choice.
      expect(w.cloud).toEqual([
        { title: "Fix the relay test", repo: "acme/relay", engine: "codex" },
      ]);
      expect(w.reached).toEqual(["c-box"]);
      // Never the Mac's folder: a Cloud computer clones it.
      expect(w.started).toEqual([
        {
          repo: { url: "https://github.com/acme/relay" },
          engine: "codex",
          text: "Fix the relay test",
          title: "Fix the relay test",
        },
      ]);
      expect(w.done).toEqual([[id, "w-new"]]);
      // It runs in Cloud, whichever of Cloud's computers Caveman picked: nobody reads which.
      expect(w.shown.chats()[0]!.device).toBe("live:cloud");
    });

    it("names every engine as the protocol does", () => {
      expect(ENGINE_ID).toEqual({
        caveman: "caveman",
        claude: "claude-agent",
        codex: "codex",
        cursor: "cursor",
        opencode: "opencode",
        grok: "grok",
      });
    });
  });

  describe("a chat that cannot start", () => {
    it("keeps your message where it is, marked as not sent, with the one line under it: what did not happen, and why", async () => {
      const why =
        "You have used this month's Cloud computer time. It comes back on Dec 1, or add credits in Caveman.";
      const w = world({
        startInCloud: async () => {
          throw new Error(why);
        },
      });
      const id = startChat(ask({ on: { kind: "cloud" } }), w.a);
      await settle(20);
      expect(w.reached).toEqual([]);
      expect(w.started).toEqual([]);
      // Trying again can work (the plan resets, credits are added): Try again is offered beside Discard.
      expect(w.failed).toEqual([[id, "Fix the relay test", `The chat didn't start: ${why}`, true]]);
      const chat = w.shown.chats()[0]!;
      expect(chat).toMatchObject({ id, phase: "done", line: "Not sent" });
      // What was typed is never dropped: it reads "Not sent", and the web's line says why in Cloud's own sentence.
      expect(chat.items).toMatchObject([
        { kind: "you", text: "Fix the relay test", state: "failed" },
        { kind: "text", text: `The chat didn't start: ${why}` },
      ]);
      // Nothing waits any more.
      expect(chat).not.toHaveProperty("wait");
      expect(didNotStart(chat)).toBe(true);
    });

    it("keeps what was typed under it while it was being started, marked as not sent too", async () => {
      const w = world({
        reach: async () => {
          await settle(10);
          throw new Error("Studio is asleep.");
        },
      });
      const id = startChat(ask(), w.a);
      // A follow-up typed while the chat was still being started.
      w.shown.dispatch({
        type: "update",
        id,
        patch: {
          items: [
            ...w.shown.chats()[0]!.items,
            {
              kind: "you",
              id: `${id}:after:1`,
              text: "And the timeout case?",
              at: 1_000,
              state: "sending",
            },
          ],
        },
      });
      await settle(30);
      expect(w.shown.chats()[0]!.items).toMatchObject([
        { kind: "you", text: "Fix the relay test", state: "failed" },
        { kind: "you", text: "And the timeout case?", state: "failed" },
        { kind: "text", text: "The chat didn't start: Studio is asleep." },
      ]);
    });

    it("says a computer that will not come, in the connection's own words", async () => {
      const w = world({
        reach: async () => {
          throw new Error("Studio is asleep. Start it in Cloud instead.");
        },
      });
      const id = startChat(ask(), w.a);
      await settle(20);
      expect(w.failed).toEqual([
        [
          id,
          "Fix the relay test",
          "The chat didn't start: Studio is asleep. Start it in Cloud instead.",
          true,
        ],
      ]);
      expect(w.started).toEqual([]);
    });

    it("says a failure in the words it is handed, as one sentence, and whether a second try can work", async () => {
      const refusal = new Error(
        "could not clone https://github.com/acme/relay.git: repository not found",
      );
      const heard: unknown[] = [];
      const w = world({
        reach: async () => ({
          start: async () => {
            throw refusal;
          },
        }),
        // What failed underneath is never the sentence (words.ts startWords): the place's name stands for it.
        words: (error, where) => {
          heard.push([error, where]);
          return `${where.name} couldn't start it`;
        },
        retries: () => false,
      });
      const id = startChat(ask({ project: { name: "relay", github: "acme/relay" } }), w.a);
      await settle(20);
      expect(heard).toEqual([[refusal, { name: "Studio", cloud: false }]]);
      expect(w.shown.chats()[0]!.items.at(-1)).toMatchObject({
        kind: "text",
        text: "The chat didn't start: Studio couldn't start it.",
      });
      expect(w.failed).toEqual([
        [id, "Fix the relay test", "The chat didn't start: Studio couldn't start it.", false],
      ]);
    });

    it("asks nobody for what is known not to work: a folder that is on no GitHub, in Cloud", async () => {
      const notes = { name: "notes", path: "/Users/ada/notes" };
      // The web's sentences for the same cases.
      expect(cannotStart({ project: notes, on: { kind: "cloud" } })).toBe(
        "Cloud needs this project on GitHub.",
      );
      expect(cannotStart({ project: notes, on: STUDIO })).toBeNull();
      expect(cannotStart({ project: { name: "ghost" }, on: STUDIO })).toBe(
        "Studio doesn't have ghost. Add it there first.",
      );
      const w = world();
      const id = startChat(ask({ project: notes, on: { kind: "cloud" } }), w.a);
      await settle(20);
      expect(w.cloud).toEqual([]);
      expect(w.reached).toEqual([]);
      // No second try changes what the project is: only Discard is offered.
      expect(w.failed).toEqual([
        [
          id,
          "Fix the relay test",
          "The chat didn't start: Cloud needs this project on GitHub.",
          false,
        ],
      ]);
      expect(didNotStart(w.shown.chats()[0]!)).toBe(true);
    });

    it("starts nothing for a chat its person let go of while it waited", async () => {
      const w = world();
      const id = startChat(ask({ on: { kind: "cloud" } }), w.a);
      w.shown.dispatch({ type: "remove", id });
      await settle(20);
      // No computer is woken for it, and nothing is started.
      expect(w.reached).toEqual([]);
      expect(w.started).toEqual([]);
      expect(w.done).toEqual([]);
      expect(w.failed).toEqual([]);
    });

    it("tries a start again by itself while Caveman cannot be reached, saying so in the one line, before it gives up", async () => {
      let tries = 0;
      const w = world({
        startInCloud: async () => {
          tries++;
          if (tries < 3) throw new TypeError("Network request failed");
          return { computer_id: "c-box" };
        },
      });
      const id = startChat(ask({ on: { kind: "cloud" } }), { ...w.a, again: 5 });
      await settle(5);
      // The person is not asked to do anything: the wait says what happened and that it is tried again.
      expect(w.shown.chats()[0]).toMatchObject({
        id,
        phase: "working",
        wait: { words: "Cloud couldn't start. Trying again." },
      });
      await until(() => w.done.length > 0 || w.failed.length > 0);
      expect(tries).toBe(3);
      expect(w.failed).toEqual([]);
      expect(w.done).toHaveLength(1);
    });

    it("tries a start Cloud has no room for again by itself, saying so, and no more than a few times", async () => {
      // What a Cloud computer's runtime answers a start it has no room for (session-protocol capacity.ts COMPUTER_FULL),
      // and what Cloud itself answers (409 cave_code_computer_full).
      const full = Object.assign(new Error("Cloud is busy. Trying again."), {
        name: "SessionProtocolError",
      });
      const refused = Object.assign(
        new Error("That Cloud computer runs as many chats as it can."),
        {
          name: "CloudError",
          status: 409,
          code: "cave_code_computer_full",
        },
      );
      let tries = 0;
      const once = world({
        reach: async () => ({
          start: async () => {
            tries++;
            if (tries === 1) throw full;
            if (tries === 2) throw refused;
            return "w-new";
          },
        }),
      });
      const id = startChat(ask({ on: { kind: "cloud" } }), { ...once.a, again: 5 });
      await settle(3);
      expect(once.shown.chats()[0]).toMatchObject({
        id,
        phase: "working",
        wait: { words: "Cloud is busy. Trying again." },
      });
      await until(() => once.done.length > 0 || once.failed.length > 0);
      expect(tries).toBe(3);
      expect(once.failed).toEqual([]);
      expect(once.done).toEqual([[id, "w-new"]]);

      // Still no room after six tries: it says so and stops, with Try again and Discard.
      let asked = 0;
      const never = world({
        reach: async () => ({
          start: async () => {
            asked++;
            throw full;
          },
        }),
        words: () => "Cloud is busy.",
      });
      const stuck = startChat(ask({ on: { kind: "cloud" } }), { ...never.a, again: 2 });
      await until(() => never.failed.length > 0);
      expect(asked).toBe(6);
      expect(never.failed).toEqual([
        [stuck, "Fix the relay test", "The chat didn't start: Cloud is busy.", true],
      ]);
    });

    it("says what it waits for in one line from the tap, and never that it works before anything does", async () => {
      const w = world();
      const mac = startChat(ask(), w.a);
      expect(w.shown.chats().find((c) => c.id === mac)).toMatchObject({
        wait: { words: "Sending" },
      });
      const cloud = startChat(ask({ on: { kind: "cloud" } }), w.a);
      expect(w.shown.chats().find((c) => c.id === cloud)).toMatchObject({
        line: "Waking Cloud…",
        wait: { words: "Waking Cloud…" },
      });
      await settle(20);
    });
  });
});
