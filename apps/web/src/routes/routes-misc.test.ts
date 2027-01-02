import {
  NO_ENGINE,
  chatEngine,
  cliMissing,
  engineStatusLabel,
  needsEngine,
  setupHereMessage,
  type ScanFound,
} from "../state/engines.ts";
import { awaitsYou, type WorkspaceView } from "../state/model.ts";
import { CloudError } from "../state/sync/cloud-api.ts";
import { type TranscriptItem } from "../state/transcript-model.ts";
import {
  AGENT_DEFAULT,
  AUTO_MODEL,
  cloudPickerEngines,
  modelName,
  planModels,
  shownModel,
  startModel,
} from "./cloud-models.ts";
import { CLOUD_ENGINES, cloudStartNeed } from "./cloud-need.ts";
import { claudeInstall, codexInstall } from "./engines/install-commands.ts";
import { waysIn } from "./engines/ways-in.ts";
import {
  doneToday,
  holdFor,
  linesOf,
  pulseOf,
  rowLine,
  spendText,
  stacksForInbox,
  type SpendRow,
} from "./inbox-model.ts";
import { canConnectThroughCaveman, ghFirst } from "./onboarding/github-way.ts";
import {
  andList,
  bringingLine,
  cloudToo,
  firstRunPath,
  foundLogins,
  importRefs,
  importSummary,
  notFound,
  planName,
  readDraft,
  resumeStep,
  showsFirstRun,
  tomlArray,
  type ImportSource,
} from "./onboarding/model.ts";
import { registrationProblem, signedInAccount } from "./onboarding/signin-model.ts";
import { skillMarkdown } from "./plugins/Create.tsx";
import { type MarketplaceInfo, type PluginSummary } from "./plugins/api.ts";
import {
  CAVEMAN,
  TEAM,
  browseSources,
  sourceOf,
  sourcePath,
  sourcePlugins,
} from "./plugins/browse-model.ts";
import { RAMP, ditherField } from "./plugins/dither.ts";
import { lookOf } from "./plugins/logo-look.ts";
import {
  browseSections,
  containmentText,
  hookEngines,
  includesLine,
  installParams,
  nameList,
  notConnected,
  oldTabTarget,
  pluginBrings,
  pluginEngines,
  pluginScope,
  policyChoices,
  recommended,
  rowState,
  runsOutside,
  serverEngines,
  sharedByLine,
  sharedLine,
  signInTag,
  skillEngines,
  splitCommand,
  suggestServerName,
  teamReach,
  tokenLabel,
  type PluginInfo,
} from "./plugins/model.ts";
import { PLANS, connectLabel } from "./settings/connections-model.ts";
import { SETTINGS_SECTIONS } from "./settings/sections.ts";
import { COULD_NOT_START, startFailure } from "./start-failure.ts";
import {
  type CloudStatus,
  type EngineDescriptor,
  type EngineProvider,
} from "@caveman-app/session-protocol";
import { SessionProtocolError } from "@caveman-app/session-protocol/client";
import { afterEach, describe, expect, it, test, vi } from "vitest";
import { parse as parseYaml } from "yaml";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("routes/cloud-models", () => {
  // The model picker of a chat started in Cloud from a browser window (cloud-models.ts): the plan's models as Cloud
  // lists them, under the ids the Caveman engine runs them by, and what cannot be picked yet listed over the way to it.

  /** Plan catalog v14's nine models, as GET /api/v1/code/credits/models answers them (provider-caveman credits.ts BUNDLED_CREDITS_MODELS). */
  const SOLD = [
    "anthropic/claude-opus-5-5",
    "anthropic/claude-sonnet-5-5",
    "anthropic/claude-haiku-5-5",
    "openai/gpt-6.1-sol",
    "openai/gpt-6-luna",
    "moonshot/kimi-k3",
    "z-ai/glm-5.3",
    "z-ai/glm-5.3-flash",
    "deepseek/deepseek-flash",
  ];
  const answer = {
    basis: "list_price",
    models: SOLD.map((model) => ({ model, included: true, list_price: {} })),
  };

  test("the plan's models carry the ids the Caveman engine runs them by, in Cloud's order", () => {
    expect(planModels(answer).map((m) => m.id)).toEqual([
      "caveman/anthropic/claude-opus-5-5",
      "caveman/anthropic/claude-sonnet-5-5",
      "caveman/anthropic/claude-haiku-5-5",
      "caveman/openai/gpt-6.1-sol",
      "caveman/openai/gpt-6-luna",
      // The engine's own names for these two providers, not Cloud's catalog ids.
      "caveman/moonshotai/kimi-k3",
      "caveman/zai/glm-5.3",
      "caveman/zai/glm-5.3-flash",
      "caveman/deepseek/deepseek-flash",
    ]);
  });

  test("each is named from its id, as the engine's own list names it", () => {
    expect(planModels(answer).map((m) => m.label)).toEqual([
      "Claude Opus 5.5",
      "Claude Sonnet 5.5",
      "Claude Haiku 5.5",
      "GPT-6.1 Sol",
      "GPT-6 Luna",
      "Kimi K3",
      "GLM 5.3",
      "GLM 5.3 Flash",
      "DeepSeek Flash",
    ]);
    // A dated id keeps its date apart from the version.
    expect(modelName("claude-opus-5-5-20261001")).toBe("Claude Opus 5.5 20261001");
  });

  test("anything that is not a sold model is dropped: another shape, a provider the engine has no route for, a repeat", () => {
    expect(planModels(null)).toEqual([]);
    expect(planModels({ models: "no" })).toEqual([]);
    expect(
      planModels({
        models: [
          { model: "newlab/model-1" },
          { model: "../etc" },
          { nope: 1 },
          { model: "openai/gpt-6-luna" },
          { model: "openai/gpt-6-luna" },
        ],
      }).map((m) => m.id),
    ).toEqual(["caveman/openai/gpt-6-luna"]);
  });

  test("with no computer to ask: Caveman's Auto over the plan's models, and each other agent's own model", () => {
    const engines = cloudPickerEngines({ live: [], plan: planModels(answer), locks: {} });
    expect(engines.map((e) => [e.id, e.label, e.models.length, e.locked])).toEqual([
      ["caveman", "Caveman", 10, undefined],
      ["claude-agent", "Claude Agent", 1, undefined],
      ["codex", "Codex", 1, undefined],
    ]);
    expect(shownModel(engines, "caveman")).toBe(AUTO_MODEL);
    expect(shownModel(engines, "codex")).toBe(AGENT_DEFAULT);
    // Before Cloud answers, Auto is there to start on.
    expect(
      cloudPickerEngines({ live: [], plan: null, locks: {} })[0]!.models.map((m) => m.id),
    ).toEqual([AUTO_MODEL]);
  });

  test("a Cloud computer's own list of an agent's models takes the place of what the window worked out", () => {
    const live = [
      {
        id: "claude-agent",
        label: "Claude Agent",
        models: [
          {
            id: "claude-fable-5-2",
            label: "Claude Fable 5.2",
            efforts: ["low", "high"],
            default_effort: "high",
          },
        ],
      },
      {
        id: "cursor",
        label: "Cursor",
        models: [{ id: "composer-2", label: "Composer 2", efforts: [] }],
      },
    ];
    const engines = cloudPickerEngines({ live, plan: [], locks: {} });
    // Only the agents Cloud runs, and only where that computer listed something.
    expect(engines.map((e) => e.id)).toEqual(["caveman", "claude-agent", "codex"]);
    expect(engines[1]!.models).toEqual(live[0]!.models);
    expect(engines[2]!.models.map((m) => m.id)).toEqual([AGENT_DEFAULT]);
  });

  test("what cannot be picked yet is still listed, with why and the way to it", () => {
    const lock = {
      title: "Connect your Claude plan to use Claude Agent in Cloud.",
      action: { label: "Connect Claude", run: () => undefined },
    };
    const engines = cloudPickerEngines({
      live: [],
      plan: planModels(answer),
      locks: { "claude-agent": lock },
    });
    expect(engines.find((e) => e.id === "claude-agent")).toMatchObject({
      locked: lock,
      models: [{ id: AGENT_DEFAULT }],
    });
    expect(engines.find((e) => e.id === "caveman")?.locked).toBeUndefined();
  });

  test("a start names a model only when the person picked one: the agent's own pick is the computer's to make", () => {
    expect(startModel(null)).toBeUndefined();
    expect(startModel(AUTO_MODEL)).toBeUndefined();
    expect(startModel(AGENT_DEFAULT)).toBeUndefined();
    expect(startModel("caveman/moonshotai/kimi-k3")).toBe("caveman/moonshotai/kimi-k3");
  });

  test("with nothing picked the box shows what the chat will start on: a Cloud computer's own default, else the first listed", () => {
    const live = [
      {
        id: "claude-agent",
        label: "Claude Agent",
        default_model: "sonnet",
        models: [
          { id: "opus", label: "Opus", efforts: [] },
          { id: "sonnet", label: "Sonnet", efforts: [] },
        ],
      },
    ];
    const engines = cloudPickerEngines({ live, plan: [], locks: {} });
    // Its default, not the first it lists.
    expect(shownModel(engines, "claude-agent", live)).toBe("sonnet");
    // A default the list does not have, or no word on one: the first listed.
    expect(shownModel(engines, "claude-agent", [{ ...live[0]!, default_model: "gone" }])).toBe(
      "opus",
    );
    expect(shownModel(engines, "claude-agent")).toBe("opus");
    expect(shownModel(engines, "nobody")).toBeNull();
  });
});

describe("routes/cloud-need", () => {
  // What a chat started in Cloud would be missing, said under New chat's box before Send: the agent does not run there,
  // or it has no plan or key that works there. Read from this computer's own list of the agent's plans and keys.

  const NOW = Date.parse("2026-11-10T12:00:00Z");
  type Auth = Partial<EngineDescriptor["auth"]>;
  const agent = (id: string, label: string, auth: Auth = {}) =>
    ({
      id,
      label,
      auth: { state: "signed_in", accounts: [], ...auth },
    }) as unknown as EngineDescriptor;
  const own = {
    id: "claudeAgent:default",
    label: "ada@acme.dev",
    kind: "login",
    active: true,
    where: "this_mac",
  };
  const plan = (connection: Record<string, unknown>) => ({
    id: "connection:c1",
    label: "Claude plan",
    kind: "login",
    active: true,
    where: "everywhere",
    connection: { kind: "claude_plan", status: "ready", ...connection },
  });
  const key = {
    id: "connection:k1",
    label: "Anthropic key",
    kind: "api_key",
    active: false,
    where: "everywhere",
    connection: { kind: "anthropic_key", status: "ready" },
  };
  const accounts = (...list: unknown[]) => list as unknown as EngineDescriptor["auth"]["accounts"];

  test("Cloud runs the Caveman engine, Claude Agent and Codex, never an ACP agent", () => {
    expect([...CLOUD_ENGINES]).toEqual(["caveman", "claude-agent", "codex"]);
    expect(cloudStartNeed(agent("cursor", "Cursor"), NOW)).toEqual({
      kind: "unsupported",
      line: "Cursor doesn't run in Cloud. Pick Claude Agent, Codex or Caveman.",
    });
    expect(cloudStartNeed(agent("acp:gemini", "Gemini"), NOW)?.kind).toBe("unsupported");
  });

  test("a plan connected only on this Mac is not connected for Cloud: one line, and its button", () => {
    const need = cloudStartNeed(
      agent("claude-agent", "Claude Agent", { everywhere: "available", accounts: accounts(own) }),
      NOW,
    );
    expect(need).toEqual({ kind: "connect", line: "Claude isn't connected for Cloud." });
    expect(connectLabel("claude-agent")).toBe("Connect Claude");
    expect(cloudStartNeed(agent("codex", "Codex", { everywhere: "available" }), NOW)).toEqual({
      kind: "connect",
      line: "ChatGPT isn't connected for Cloud.",
    });
    expect(connectLabel("codex")).toBe("Connect ChatGPT");
  });

  test("a plan or a key that works everywhere needs nothing, and neither does a plan used up until its reset", () => {
    const withPlan = agent("claude-agent", "Claude Agent", {
      everywhere: "available",
      accounts: accounts(plan({}), own),
    });
    expect(cloudStartNeed(withPlan, NOW)).toBeNull();
    expect(
      cloudStartNeed(
        agent("claude-agent", "Claude Agent", {
          everywhere: "available",
          accounts: accounts(key, own),
        }),
        NOW,
      ),
    ).toBeNull();
    // Used up: the chat carries on by itself at the reset, so there is nothing to connect.
    expect(
      cloudStartNeed(
        agent("claude-agent", "Claude Agent", {
          everywhere: "available",
          accounts: accounts(plan({ status: "used_up", used_up_until: "2026-11-10T23:08:00Z" })),
        }),
        NOW,
      ),
    ).toBeNull();
    // Ending within the month still works today.
    expect(
      cloudStartNeed(
        agent("claude-agent", "Claude Agent", {
          everywhere: "available",
          accounts: accounts(plan({ expires_at: "2026-11-20T00:00:00Z" })),
        }),
        NOW,
      ),
    ).toBeNull();
  });

  test("a sign-in that ended asks to reconnect; plans the admin turned off, with no key, say so", () => {
    const ended = agent("claude-agent", "Claude Agent", {
      everywhere: "available",
      accounts: accounts(plan({ status: "expired" }), own),
    });
    // Reconnect replaces the plan that ended.
    expect(cloudStartNeed(ended, NOW)).toMatchObject({
      kind: "reconnect",
      line: "Your Claude sign-in expired.",
      account: { connection: { status: "expired" } },
    });
    const off = agent("claude-agent", "Claude Agent", {
      everywhere: "off",
      accounts: accounts(own),
    });
    expect(cloudStartNeed(off, NOW)).toEqual({
      kind: "admin_off",
      line: "Your admin turned Claude plans off. Add an Anthropic key, or run this chat on your Mac.",
    });
    // With a key that works everywhere, the admin's switch needs nothing of the person.
    expect(
      cloudStartNeed(
        agent("claude-agent", "Claude Agent", {
          everywhere: "off",
          accounts: accounts(plan({ off: true }), key),
        }),
        NOW,
      ),
    ).toBeNull();
  });

  test("nothing is asked where the client cannot know: the Caveman engine, and a Cloud from before plans connected once", () => {
    expect(cloudStartNeed(agent("caveman", "Caveman", { state: "api_key" }), NOW)).toBeNull();
    // auth.everywhere absent: not signed in to Caveman, or a Cloud that signs each chat in where it runs.
    expect(
      cloudStartNeed(agent("claude-agent", "Claude Agent", { accounts: accounts(own) }), NOW),
    ).toBeNull();
    expect(cloudStartNeed(undefined, NOW)).toBeNull();
  });

  test("no line says engine, connection, login or Claude Code", () => {
    const lines = [
      cloudStartNeed(agent("cursor", "Cursor"), NOW),
      cloudStartNeed(agent("claude-agent", "Claude Agent", { everywhere: "available" }), NOW),
      cloudStartNeed(agent("claude-agent", "Claude Agent", { everywhere: "off" }), NOW),
      cloudStartNeed(
        agent("codex", "Codex", {
          everywhere: "available",
          accounts: accounts({
            ...plan({ status: "expired" }),
            connection: { kind: "chatgpt_plan", status: "expired" },
          }),
        }),
        NOW,
      ),
    ];
    for (const need of lines)
      expect(need?.line).not.toMatch(/engine|connection|login|Claude Code|Cloud computer/i);
  });
});

describe("routes/engine-status", () => {
  const engine = (state: EngineDescriptor["auth"]["state"]) =>
    ({
      id: "claude-agent",
      label: "Claude Agent",
      auth: { state, accounts: [] },
    }) as unknown as EngineDescriptor;

  test("an engine whose first probe is running says Checking…, not its fallback", () => {
    expect(engineStatusLabel(engine("checking"), "Not found")).toBe("Checking…");
    expect(engineStatusLabel(engine("signed_in"), "Not found")).toBe("Ready");
    expect(engineStatusLabel(engine("api_key"), "Not found")).toBe("Ready");
    expect(engineStatusLabel(engine("unavailable"), "Not found")).toBe("Not found");
  });
});

describe("routes/engines/ways-in", () => {
  const engine = (
    id: string,
    label: string,
    state: EngineDescriptor["auth"]["state"] = "signed_out",
    message?: string,
  ) =>
    ({
      id,
      label,
      version: "1.0",
      auth: { state, accounts: [], ...(message ? { message } : {}) },
    }) as unknown as EngineDescriptor;

  const providers: ReadonlyArray<EngineProvider> = [
    { id: "anthropic", label: "Anthropic", group: "featured", section: "keys", auth: "key" },
    {
      id: "github-copilot",
      label: "GitHub Copilot",
      group: "featured",
      auth: "key",
      sign_in: true,
      sign_in_only: true,
      sign_in_plan: "GitHub Copilot",
    },
    {
      id: "openai",
      label: "OpenAI",
      group: "featured",
      section: "keys",
      auth: "key",
      sign_in: true,
      sign_in_plan: "ChatGPT",
    },
    {
      id: "xai",
      label: "xAI",
      group: "featured",
      section: "keys",
      auth: "key",
      sign_in: true,
      sign_in_plan: "SuperGrok",
    },
    {
      id: "openrouter",
      label: "OpenRouter",
      group: "featured",
      section: "gateways",
      auth: "key",
      sign_in: true,
    },
  ];
  const found = (entries: Array<[string, ScanFound]>) => new Map(entries);
  const labels = (
    engines: ReadonlyArray<EngineDescriptor>,
    scan: ReadonlyMap<string, ScanFound> | null,
    p = providers,
  ) => waysIn(engines, scan, p).map((w) => w.label);

  const base = [
    engine("caveman", "Caveman"),
    engine("claude-agent", "Claude Agent"),
    engine("codex", "Codex"),
    engine("cursor", "Cursor"),
  ];

  test("before a scan: Claude, ChatGPT through Codex, the Caveman sign-ins, and the key picker, no harness", () => {
    expect(labels(base, null, [])).toEqual([
      "Claude Pro or Max",
      "ChatGPT Plus or Pro",
      "An API key",
    ]);
    expect(waysIn(base, null, []).find((w) => w.label === "ChatGPT Plus or Pro")).toMatchObject({
      kind: "agent",
      engine: "codex",
      desc: "Runs Codex on your ChatGPT sign-in",
    });
    expect(labels(base, null)).toEqual([
      "Claude Pro or Max",
      "ChatGPT Plus or Pro",
      "GitHub Copilot",
      "SuperGrok",
      "OpenRouter",
      "An API key",
    ]);
  });

  test("a harness the scan found, not yet signed in, gets a row that opens its connect form; one it did not find gets none", () => {
    const rows = waysIn(base, found([["cursor", "signed_out"]]), providers);
    expect(rows.find((w) => w.label === "Cursor")).toMatchObject({
      kind: "agent",
      engine: "cursor",
      desc: "Found on this computer",
    });
    expect(labels(base, found([["cursor", "not_found"]]))).not.toContain("Cursor");
    // Turned on already: it is among the logins found, not a way in.
    expect(
      labels(
        [...base.slice(0, 3), engine("cursor", "Cursor", "signed_in")],
        found([["cursor", "ready"]]),
      ),
    ).not.toContain("Cursor");
  });

  test("with no codex, ChatGPT leads with the Caveman engine's own sign-in and the codex install line goes under it", () => {
    const rows = waysIn(
      base,
      found([
        ["codex", "not_found"],
        ["claude-agent", "signed_out"],
      ]),
      providers,
    );
    expect(rows.find((w) => w.label === "ChatGPT Plus or Pro")).toMatchObject({
      kind: "sign_in",
      provider: "openai",
      desc: "Runs the Caveman engine on your plan",
      installCodex: true,
    });
    // The runtime's own line says so too, before any scan.
    const missing = [
      engine("caveman", "Caveman"),
      engine(
        "codex",
        "Codex",
        "signed_out",
        "Codex CLI (`codex`) was not found. Install it with: npm install -g @openai/codex",
      ),
    ];
    expect(
      waysIn(missing, null, providers).find((w) => w.label === "ChatGPT Plus or Pro"),
    ).toMatchObject({ kind: "sign_in", installCodex: true });
  });

  test("a sign-in the Caveman engine does not offer is not a row", () => {
    expect(
      labels(
        base,
        null,
        providers.filter((p) => p.id !== "xai"),
      ),
    ).not.toContain("SuperGrok");
    // Without the Caveman engine there is nothing to sign in to or add a key to.
    expect(labels([engine("claude-agent", "Claude Agent")], null)).toEqual(["Claude Pro or Max"]);
  });

  test("a missing claude says to install it first", () => {
    expect(waysIn(base, found([["claude-agent", "not_found"]]), providers)[0]).toMatchObject({
      label: "Claude Pro or Max",
      desc: "Install claude, then sign in",
    });
  });

  test("cliMissing: the scan decides, else the runtime's line; only Claude Agent and Codex, only while not ready", () => {
    const claude = engine(
      "claude-agent",
      "Claude Agent",
      "signed_out",
      "Claude Agent CLI (`claude`) was not found on PATH.",
    );
    expect(cliMissing(claude)).toBe(true);
    expect(cliMissing(claude, "signed_out")).toBe(false);
    expect(cliMissing(engine("claude-agent", "Claude Agent", "signed_out"), "not_found")).toBe(
      true,
    );
    expect(cliMissing(engine("claude-agent", "Claude Agent", "signed_in", "was not found"))).toBe(
      false,
    );
    expect(cliMissing(engine("cursor", "Cursor", "signed_out", "was not found"), "not_found")).toBe(
      false,
    );
    expect(cliMissing(undefined)).toBe(false);
  });

  test("a status line keeps its pointer to Settings where the page has no way to act on it", () => {
    const line = "Add a key or a sign-in in Settings > Models & keys to use the Caveman engine.";
    expect(setupHereMessage(line)).toBe("Add a key or a sign-in to use the Caveman engine.");
    expect(setupHereMessage(line, false)).toBe(line);
  });

  test("each computer gets one install command per engine, and npm's says it needs Node.js", () => {
    expect(claudeInstall("mac").command).toMatch(/^curl .*install\.sh \| bash$/);
    expect(claudeInstall("mac").command).toBe("curl -fsSL https://claude.ai/install.sh | bash");
    expect(claudeInstall("linux").command).toBe("curl -fsSL https://claude.ai/install.sh | bash");
    expect(claudeInstall("windows")).toMatchObject({
      command: "irm https://claude.ai/install.ps1 | iex",
      needs: "Run it in PowerShell.",
    });
    expect(claudeInstall("other")).toMatchObject({
      command: "npm install -g @anthropic-ai/claude-code@latest",
      needs: "Needs Node.js.",
    });
    expect(codexInstall("mac").command).toBe("npm install -g @openai/codex");
  });

  test("with codex missing, ChatGPT waits for the Caveman engine's answer, then shows once as its sign-in", () => {
    const missing = [
      engine("caveman", "Caveman"),
      engine(
        "codex",
        "Codex",
        "signed_out",
        "Codex CLI (`codex`) was not found. Install it with: npm install -g @openai/codex",
      ),
    ];
    // Still asking: no Codex row that would turn into a sign-in.
    expect(
      waysIn(missing, null, null).find((w) => w.label === "ChatGPT Plus or Pro"),
    ).toBeUndefined();
    expect(
      waysIn(missing, null, providers).find((w) => w.label === "ChatGPT Plus or Pro"),
    ).toMatchObject({
      kind: "sign_in",
      key: "openai",
    });
    // With codex here, Codex's row shows at once.
    expect(waysIn(base, null, null).find((w) => w.label === "ChatGPT Plus or Pro")).toMatchObject({
      kind: "agent",
      key: "codex",
    });
  });
});

describe("routes/inbox-model", () => {
  const w = (id: string, over: Partial<WorkspaceView>): WorkspaceView => ({
    id,
    title: id,
    repo: "api",
    repoRef: { path: "/repos/api" },
    branch: null,
    state: "working",
    asleep: false,
    detail: null,
    engine: { id: "caveman", label: "Caveman" },
    computer: { kind: "this_mac", label: "This Mac" },
    parentId: null,
    sessionId: `s-${id}`,
    projectId: null,
    createdAt: "2026-10-15T10:00:00Z",
    updatedAt: "2026-10-15T10:00:00Z",
    unread: false,
    ...over,
  });

  const ids = (stacks: ReturnType<typeof stacksForInbox>) =>
    stacks.map((s) => [s.id, s.rows.map((r) => r.workspace.id)]);

  describe("inbox stacks", () => {
    const all = [
      w("late-ask", { state: "needs_input", updatedAt: "2026-10-15T10:09:00Z" }),
      w("early-ask", { state: "needs_input", updatedAt: "2026-10-15T10:01:00Z" }),
      w("failed", { state: "failed", unread: true }),
      w("read", { state: "completed", unread: false }),
      w("gone", { state: "archived" }),
      w("queued", { state: "queued" }),
      w("young", { createdAt: "2026-10-15T10:05:00Z", updatedAt: "2026-10-15T10:00:01Z" }),
      w("old", { createdAt: "2026-10-15T09:00:00Z", updatedAt: "2026-10-15T10:09:59Z" }),
    ];

    it("orders stacks by urgency and rows by who waited longest", () => {
      expect(ids(stacksForInbox(all, null))).toEqual([
        ["needs", ["early-ask", "late-ask"]],
        ["review", ["failed"]],
        ["working", ["old", "young"]],
        ["waiting", ["queued"]],
      ]);
    });

    it("stacks by status: a lead waiting on its agents is at work, a plan to build is yours to review", () => {
      const quiet = {
        ask: null,
        turnStartedAt: null,
        lastOutcome: null,
        turnEndedAt: null,
        todos: null,
        readyToBuild: false,
      };
      const stacks = stacksForInbox(
        [
          w("lead", { state: "completed", unread: true }),
          w("builder", { parentId: "lead", state: "working" }),
          w("plan", {
            state: "completed",
            unread: false,
            activity: { ...quiet, readyToBuild: true },
          }),
          w("approve", {
            state: "needs_input",
            activity: { ...quiet, ask: { kind: "approval", prompt: "Push to main?" } },
          }),
        ],
        null,
      );
      expect(ids(stacks)).toEqual([
        ["needs", ["approve"]],
        ["review", ["plan"]],
        ["working", ["builder", "lead"]],
      ]);
      expect(stacks[0]!.rows[0]!.status).toMatchObject({ id: "approve", label: "Approve" });
    });

    it("counts in the sidebar exactly what its decision stacks hold", () => {
      const decisions = stacksForInbox(all, null)
        .filter((s) => s.decision)
        .flatMap((s) => s.rows.map((r) => r.workspace.id));
      expect(
        all
          .filter(awaitsYou)
          .map((x) => x.id)
          .sort(),
      ).toEqual(decisions.sort());
    });

    it("keeps the open row in its stack and place after it is read or answered", () => {
      const before = [
        w("a", { state: "completed", unread: true, updatedAt: "2026-10-15T10:01:00Z" }),
        w("b", { state: "completed", unread: true, updatedAt: "2026-10-15T10:02:00Z" }),
      ];
      const hold = holdFor(stacksForInbox(before, null), "a");
      expect(hold).toEqual({ id: "a", stack: "review", since: "2026-10-15T10:01:00Z" });
      // Opened: seen, and a new turn bumped its time. Still first in review.
      const after = [
        w("a", { state: "working", unread: false, updatedAt: "2026-10-15T10:05:00Z" }),
        before[1]!,
      ];
      expect(ids(stacksForInbox(after, hold))).toEqual([["review", ["a", "b"]]]);
      // Let go: it files where it now belongs.
      expect(ids(stacksForInbox(after, null))).toEqual([
        ["review", ["b"]],
        ["working", ["a"]],
      ]);
    });
  });

  describe("done today", () => {
    const now = new Date("2026-10-15T18:00:00");
    const at = (h: number) => new Date(2026, 9, 15, h).toISOString();

    it("closes the board with today's finished work you have read, newest first", () => {
      const all = [
        w("read-early", { state: "completed", unread: false, updatedAt: at(9) }),
        w("read-late", { state: "failed", unread: false, updatedAt: at(15) }),
        w("unread", { state: "completed", unread: true, updatedAt: at(16) }),
        w("yesterday", {
          state: "completed",
          unread: false,
          updatedAt: new Date(2026, 9, 14, 23).toISOString(),
        }),
        w("working", { updatedAt: at(17) }),
      ];
      const stacks = stacksForInbox(all, null);
      const done = doneToday(all, stacks, now);
      expect(done?.id).toBe("done");
      expect(done?.decision).toBe(false);
      // Unread work is in Ready for review, never twice; yesterday's is gone.
      expect(done?.rows.map((r) => r.workspace.id)).toEqual(["read-late", "read-early"]);
    });

    it("is absent when nothing finished today", () => {
      const all = [w("a", { state: "working" })];
      expect(doneToday(all, stacksForInbox(all, null), now)).toBeNull();
    });
  });

  describe("row lines", () => {
    const item = (x: Partial<TranscriptItem> & { kind: TranscriptItem["kind"] }) =>
      x as TranscriptItem;
    const view = (
      items: TranscriptItem[],
      over: { changedFiles?: number; pendingAsk?: Extract<TranscriptItem, { kind: "ask" }> } = {},
    ) => ({
      items,
      pendingAsk: over.pendingAsk ?? null,
      changedFiles: over.changedFiles ?? 0,
    });

    it("shows the question an agent waits on", () => {
      const ask = item({
        kind: "ask",
        id: "k",
        askKind: "question",
        prompt: "Postgres or Redis?",
        options: [],
        resolution: null,
      }) as Extract<TranscriptItem, { kind: "ask" }>;
      expect(rowLine(w("a", { state: "needs_input" }), view([ask], { pendingAsk: ask })).text).toBe(
        "Postgres or Redis?",
      );
    });

    it("shows what a working agent does this second, and only that since the last message", () => {
      const said = item({ kind: "assistant", text: "Old plan", streaming: false });
      const tool = item({
        kind: "tool",
        verb: "Running",
        subject: "go test ./...",
        status: "running",
      });
      expect(rowLine(w("a", {}), view([said, item({ kind: "user" }), tool]))).toEqual({
        text: "Running go test ./...",
        live: true,
      });
      expect(rowLine(w("a", { branch: "fix" }), view([said, item({ kind: "user" })]))).toEqual({
        text: "api · fix",
        live: false,
      });
    });

    it("sums up finished work by its files and its last words", () => {
      const done = item({
        kind: "assistant",
        text: "\n## 3 retries now spread out\n\nDetails",
        streaming: false,
      });
      expect(rowLine(w("a", { state: "completed" }), view([done], { changedFiles: 2 })).text).toBe(
        "2 files · 3 retries now spread out",
      );
      expect(rowLine(w("a", { state: "failed" }), view([done])).text).toBe(
        "Failed · 3 retries now spread out",
      );
      const named = item({
        kind: "assistant",
        text: "Stopped at **batch 41**: `events_2024_q3` has rows with _no_ org",
        streaming: false,
      });
      expect(rowLine(w("a", { state: "completed" }), view([named])).text).toBe(
        "Stopped at batch 41: events_2024_q3 has rows with no org",
      );
    });
  });

  describe("session vitals", () => {
    const now = Date.parse("2026-10-15T10:15:00Z");
    const tool = (at: string, added: number | null = null, removed: number | null = null) =>
      ({ kind: "tool", startedAt: at, added, removed }) as unknown as TranscriptItem;

    it("counts tool calls per minute, builders included, oldest minute first", () => {
      const builder = {
        kind: "subagent",
        items: [tool("2026-10-15T10:14:30Z")],
      } as unknown as TranscriptItem;
      const pulse = pulseOf(
        [
          tool("2026-10-15T09:00:00Z"),
          tool("2026-10-15T10:01:10Z"),
          tool("2026-10-15T10:14:05Z"),
          builder,
        ],
        now,
      );
      expect(pulse).toHaveLength(15);
      expect(pulse[0]).toBe(0); // 10:00 to 10:01: nothing; the 09:00 call is out of the window
      expect(pulse[1]).toBe(1);
      expect(pulse[14]).toBe(2);
    });

    it("adds up the lines the agent's edits wrote", () => {
      const builder = {
        kind: "subagent",
        items: [tool("2026-10-15T10:00:00Z", 5, 1)],
      } as unknown as TranscriptItem;
      expect(
        linesOf([tool("2026-10-15T10:00:00Z", 38, 12), tool("2026-10-15T10:00:00Z"), builder]),
      ).toEqual({ added: 43, removed: 13 });
    });

    it("shows measured spend, and a plan session as its tokens and the plan's most-used window, never a price", () => {
      const row = (over: Partial<SpendRow>): SpendRow => ({
        key: "w",
        label: "w",
        input_tokens: 1200,
        output_tokens: 300,
        cache_read_tokens: 0,
        cache_write_tokens: 0,
        measured_usd: 0.4213,
        saved_usd: null,
        saved_usd_partial: false,
        saved_tokens: 0,
        basis: "billed",
        ...over,
      });
      expect(spendText(row({}))).toEqual({ text: "$0.42", title: "1.5K tokens, billed" });
      expect(spendText(row({ web_searches: 3 }))?.title).toBe(
        "1.5K tokens, billed; includes 3 web searches",
      );
      const windows = [
        { label: "Session", used_percent: 12 },
        { label: "Weekly", used_percent: 37.4 },
      ];
      expect(spendText(row({ measured_usd: null, basis: "plan" }), windows)).toEqual({
        text: "1.5K · Weekly 37%",
        title:
          "1.5K tokens on a subscription plan: no per-call price. Plan used: Weekly 37% · Session 12%",
      });
      expect(spendText(row({ measured_usd: null, basis: "plan" }))?.text).toBe("1.5K tokens");
      // A per-token key is never labelled a plan: no public price reads Unpriced, an older row that does not say reads Tokens.
      expect(spendText(row({ measured_usd: null, basis: "unpriced" }))?.text).toBe("Unpriced");
      expect(spendText(row({ measured_usd: null, basis: "none" }))?.text).toBe("Tokens");
      expect(spendText(undefined)).toBeNull();
    });
  });
});

describe("routes/new-chat", () => {
  const engine = (id: string, state: EngineDescriptor["auth"]["state"]) =>
    ({ id, label: id, auth: { state, accounts: [] } }) as unknown as EngineDescriptor;

  test("New chat says an engine is missing only once every engine has answered and none is ready", () => {
    // A fresh install that skipped setup: everything signed out.
    expect(
      needsEngine([
        engine("caveman", "signed_out"),
        engine("claude-agent", "signed_out"),
        engine("cursor", "signed_out"),
      ]),
    ).toBe(true);
    expect(
      needsEngine([engine("caveman", "signed_out"), engine("claude-agent", "signed_in")]),
    ).toBe(false);
    expect(needsEngine([engine("caveman", "api_key")])).toBe(false);
    // Still checking, or not answered yet: no claim either way.
    expect(needsEngine([engine("caveman", "signed_out"), engine("claude-agent", "checking")])).toBe(
      false,
    );
    expect(needsEngine([])).toBe(false);
  });

  test("the missing-engine message names the Settings section that exists", () => {
    const label = SETTINGS_SECTIONS.flatMap(
      (g) => g.sections as ReadonlyArray<{ id: string; label: string }>,
    ).find((s) => s.id === "models")?.label;
    expect(label).toBe("Models & keys");
    expect(NO_ENGINE).toContain(`Settings > ${label}`);
  });

  test("on the page that sets an engine up, its status line drops the pointer to that same page", () => {
    // The runtime's own lines (handlers.ts, provider-caveman driver.ts), as Models & keys and first run showed them.
    expect(setupHereMessage("Connect Cursor in Settings > Models & keys.")).toBe("Connect Cursor.");
    expect(
      setupHereMessage("Add a provider key in Settings > Models & keys to use the Caveman engine."),
    ).toBe("Add a provider key to use the Caveman engine.");
    expect(
      setupHereMessage("Claude Agent is not authenticated. Run `claude auth login` and try again."),
    ).toBe("Claude Agent is not authenticated. Run `claude auth login` and try again.");
  });

  test("a chat sent while the runtime still checks its engines starts on the picked or default one", () => {
    const checking = [engine("caveman", "checking"), engine("claude-agent", "checking")];
    expect(chatEngine(checking, null, "claude-agent")?.id).toBe("claude-agent");
    expect(chatEngine(checking, "caveman", "claude-agent")?.id).toBe("caveman");
    // Nothing picked and no default: no guess among engines still checking.
    expect(chatEngine(checking, null, undefined)).toBeUndefined();
    // Once answered, a ready engine wins over the default that turned out signed out.
    expect(
      chatEngine(
        [engine("caveman", "api_key"), engine("claude-agent", "signed_out")],
        null,
        "claude-agent",
      )?.id,
    ).toBe("caveman");
    expect(
      chatEngine(
        [engine("caveman", "signed_out"), engine("claude-agent", "signed_out")],
        null,
        "claude-agent",
      ),
    ).toBeUndefined();
  });
});

describe("routes/onboarding/github-way", () => {
  // Which way to GitHub comes first (github-way.ts): Caveman's GitHub App needs an owner or admin.

  test("an owner or an admin who is signed in connects through Caveman; the gh way is not first for them", () => {
    for (const role of ["owner", "admin", "Owner", "ADMIN"]) {
      expect(canConnectThroughCaveman({ signed_in: true, role })).toBe(true);
      expect(ghFirst({ signed_in: true, role })).toBe(false);
    }
  });

  test("a member below admin gets the gh way first", () => {
    for (const role of ["member", "engineer", "billing", "viewer", ""])
      expect(ghFirst({ signed_in: true, role })).toBe(true);
    expect(ghFirst({ signed_in: true })).toBe(true);
  });

  test("a signed-out person, and an account that could not be read, get the gh way first", () => {
    expect(ghFirst({ signed_in: false, role: "owner" })).toBe(true);
    expect(ghFirst({ signed_in: false })).toBe(true);
    expect(ghFirst(null)).toBe(true);
    expect(ghFirst(undefined)).toBe(true);
  });
});

describe("routes/onboarding/model", () => {
  const engine = (
    id: string,
    label: string,
    state: EngineDescriptor["auth"]["state"],
    accounts: Array<{ label: string; kind: "login" | "api_key" }> = [],
  ) =>
    ({
      id,
      label,
      auth: {
        state,
        accounts: accounts.map((a, i) => ({ id: `${id}:${i}`, active: i === 0, ...a })),
      },
    }) as unknown as EngineDescriptor;

  describe("your setup", () => {
    test("a plan name loses its Subscription suffix, a bare label stays", () => {
      expect(planName("Claude Max 20x Subscription")).toBe("Claude Max 20x");
      expect(planName("Claude subscription")).toBe("Claude subscription");
      expect(planName("OpenAI API key …4f2a")).toBe("OpenAI API key …4f2a");
    });

    test("offers Cloud too for each agent on this Mac's own plan login that one approval would carry there", () => {
      const own = (id: string, label: string, everywhere?: "available" | "manage") =>
        ({
          id,
          label,
          auth: {
            state: "signed_in",
            ...(everywhere ? { everywhere } : {}),
            accounts: [
              {
                id: PLANS[id as keyof typeof PLANS].own,
                active: true,
                label: "Plan",
                kind: "login",
              },
            ],
          },
        }) as unknown as EngineDescriptor;
      expect(
        cloudToo(
          [
            own("claude-agent", "Claude Agent", "available"),
            own("codex", "Codex", "available"),
            engine("caveman", "Caveman", "signed_out"),
          ],
          0,
        ),
      ).toEqual([
        { engine: "claude-agent", approve: "Claude" },
        { engine: "codex", approve: "ChatGPT" },
      ]);
      // Not signed in to Caveman (nothing says the plan can go further), or a page that cannot connect one: no row.
      expect(
        cloudToo([own("claude-agent", "Claude Agent"), own("codex", "Codex", "manage")], 0),
      ).toEqual([]);
      // Already everywhere: nothing to approve.
      const everywhere = {
        ...own("claude-agent", "Claude Agent", "available"),
      } as EngineDescriptor;
      const connected = {
        ...everywhere,
        auth: {
          ...everywhere.auth,
          accounts: [
            {
              id: "connection:1",
              active: true,
              label: "Claude plan",
              kind: "login",
              where: "everywhere",
              connection: { kind: "claude_plan", state: "ready" },
            },
          ],
        },
      } as unknown as EngineDescriptor;
      expect(cloudToo([connected], 0)).toEqual([]);
    });

    test("lists each login and key of every ready engine, and names the rest as not found", () => {
      const engines = [
        engine("caveman", "Caveman", "signed_out"),
        engine("claude-agent", "Claude Agent", "signed_in", [
          { label: "Claude Max 20x Subscription", kind: "login" },
        ]),
        engine("codex", "Codex", "api_key", [{ label: "OpenAI API key …4f2a", kind: "api_key" }]),
        engine("cursor", "Cursor", "checking"),
        engine("grok", "Grok", "signed_out"),
      ];
      expect(foundLogins(engines)).toEqual([
        { engine: "claude-agent", label: "Claude Max 20x", detail: "Runs Claude Agent" },
        { engine: "codex", label: "OpenAI API key …4f2a", detail: "Runs Codex" },
      ]);
      // Cursor is still checking: neither found nor missing yet.
      expect(notFound(engines)).toEqual(["Caveman", "Grok"]);
    });

    test("counts what importing brings, leaving out what is read in place or can't come", () => {
      const item = (from: "claude" | "codex", kind: string, name: string, action: string) => ({
        from,
        kind,
        name,
        action,
        detail: "",
      });
      const sources = [
        {
          from: "claude",
          found: true,
          items: [
            item("claude", "skill", "a", "import"),
            item("claude", "skill", "b", "import"),
            item("claude", "mcp_server", "linear", "import"),
            item("claude", "instructions", "CLAUDE.md", "available"),
          ],
        },
        { from: "codex", found: true, items: [item("codex", "mcp_server", "x", "skip")] },
        { from: "cursor", found: false, items: [] },
      ] as unknown as ImportSource[];
      expect(importSummary(sources)).toEqual({
        count: 3,
        parts: ["2 skills", "1 MCP server"],
        from: ["Claude Code"],
      });
      expect(andList(["Claude Code", "Codex", "Cursor"])).toBe("Claude Code, Codex and Cursor");
      expect(andList(["Codex"])).toBe("Codex");
    });
  });

  describe("setting a project up", () => {
    // environment.draft for caveman-code on a real runtime, 2026-10-25.
    const draft = {
      config:
        '# Drafted by Caveman; edit freely.\n[setup]\nrun = [\n  "mise use -g node@24",\n  "mise use -g pnpm@10.14.0",\n  "pnpm install --frozen-lockfile",\n]\ncheck = ["pnpm typecheck", "pnpm test"]\ninputs = ["package.json", "pnpm-lock.yaml"]\n',
      evidence: [
        { note: "Node 24 from ci.yml" },
        { note: "pnpm 10.14.0 from package.json packageManager" },
        { note: "pnpm-lock.yaml: pnpm install --frozen-lockfile" },
        { note: "The code reads 9 more secret-looking names no .env file sets" },
        { note: "Checks from package.json: pnpm typecheck · pnpm test" },
      ],
      secret_names: ["OPENAI_API_KEY"],
    };

    test("reads the install, the checks, the tool versions and the secrets", () => {
      expect(readDraft(draft)).toEqual({
        stack: ["Node 24", "pnpm 10.14.0"],
        install: "pnpm install --frozen-lockfile",
        checks: ["pnpm typecheck", "pnpm test"],
        secrets: ["OPENAI_API_KEY"],
        moreSecrets: 9,
      });
    });

    test("a TOML array on one line or several, and a missing key", () => {
      expect(tomlArray('check = ["a b", "c"]', "check")).toEqual(["a b", "c"]);
      expect(tomlArray('run = [\n  "x",\n]', "run")).toEqual(["x"]);
      expect(tomlArray("[setup]", "run")).toEqual([]);
    });
  });

  describe("whether the first run shows", () => {
    const at = (over: Partial<Parameters<typeof showsFirstRun>[0]>) =>
      showsFirstRun({
        status: "connecting",
        desktop: true,
        chats: 0,
        begun: false,
        done: false,
        ...over,
      });

    test("a fresh desktop install opens on it from the first paint, while its runtime starts or fails to", () => {
      // The Windows report: the empty shell showed until a slow runtime answered.
      expect(at({ status: "connecting" })).toBe(true);
      expect(at({ status: "error" })).toBe(true);
      expect(at({ status: "connected" })).toBe(true);
    });

    test("a desktop that kept chats from its last launch paints the shell, and the runtime's answer decides after", () => {
      expect(at({ status: "connecting", chats: 3 })).toBe(false);
      expect(at({ status: "connected", chats: 3 })).toBe(false);
    });

    test("a browser waits for its runtime, and a link-less page never shows it", () => {
      expect(at({ desktop: false, status: "connecting" })).toBe(false);
      expect(at({ desktop: false, status: "connected" })).toBe(true);
      expect(at({ status: "unconfigured" })).toBe(false);
    });

    test("once begun it runs to its end, whatever the link does; once done, never again", () => {
      expect(at({ begun: true, status: "error", chats: 1 })).toBe(true);
      expect(at({ done: true, status: "connected" })).toBe(false);
      expect(at({ done: true, begun: true })).toBe(false);
    });
  });

  describe("bringing the setup over in the background", () => {
    it("takes back only what Bring your setup counts", () => {
      const sources = [
        {
          from: "claude",
          items: [
            { from: "claude", kind: "plugin", name: "a", action: "install" },
            { from: "claude", kind: "skill", name: "b", action: "available" },
            { from: "claude", kind: "mcp_server", name: "c", action: "skip" },
          ],
        },
      ] as unknown as ImportSource[];
      expect(importRefs(sources)).toEqual([{ from: "claude", kind: "plugin", name: "a" }]);
    });

    it("says what is coming, then what came and what didn't", () => {
      const parts = ["20 MCP servers", "43 plugins"];
      expect(bringingLine({ state: "running", parts })).toBe(
        "Bringing over 20 MCP servers and 43 plugins…",
      );
      expect(bringingLine({ state: "done", parts, imported: 63, failed: [] })).toBe(
        "Brought over 20 MCP servers and 43 plugins",
      );
      expect(
        bringingLine({ state: "done", parts, imported: 60, failed: ["figma", "linear", "notion"] }),
      ).toBe("Brought over 60; figma, linear and 1 more couldn't come. Try again from Plugins.");
      expect(bringingLine({ state: "failed", error: "timed out" })).toBe(
        "Your setup didn't come over (timed out). Bring it from Plugins any time.",
      );
    });
  });

  describe("resumeStep", () => {
    it("goes back to the step a reload left, else the first", () => {
      const steps = ["signin", "setup", "project"] as const;
      expect(resumeStep("project", steps)).toBe("project");
      expect(resumeStep(null, steps)).toBe("signin");
      // A web client served by Cloud has no sign-in step: a saved one starts at its first.
      expect(resumeStep("signin", ["setup", "project"] as const)).toBe("setup");
    });
  });

  test("a first run opens on its chat, else its project's Chief, else New chat when no project was added", () => {
    expect(firstRunPath({ chat: "ws-1" })).toBe("/w/ws-1");
    expect(firstRunPath({ project: "p-app" }, "/chief/c-1")).toBe("/chief/c-1");
    // The runtime gave no Chief (too old, or it failed): the Chief page finds one itself.
    expect(firstRunPath({ project: "p-app" })).toBe("/chief");
    // Skip for now: no project, so no Chief to open.
    expect(firstRunPath(null)).toBe("/new");
  });
});

describe("routes/onboarding/signin-model", () => {
  const account = { email: "ada@example.com", organization_name: "Analytical Engines" };
  const signin = {
    user_code: "ABCD-WXYZ",
    verification_uri: "https://app.caveman.so/activate",
    verification_uri_complete: "https://app.caveman.so/activate?user_code=ABCD-WXYZ",
    expires_at: "2026-11-21T10:10:00.000Z",
  };
  const status = (value: Partial<CloudStatus>) => ({ state: "off", ...value }) as CloudStatus;

  test("an account with a live enrollment is signed in, and its computer has nothing to report", () => {
    const live = status({ account, runtime_id: "r1" });
    expect(signedInAccount(live)).toEqual(account);
    expect(registrationProblem(live)).toBeNull();
  });

  test("an account Caveman kept without registering this computer is signed in, with the reason beside it", () => {
    const refused = status({
      account,
      signin_error:
        "Your role in your Caveman organization cannot turn on remote control (Engineer, Admin or Owner can).",
    });
    expect(signedInAccount(refused)).toEqual(account);
    expect(registrationProblem(refused)).toBe(
      "Your role in your Caveman organization cannot turn on remote control (Engineer, Admin or Owner can).",
    );
    // After a restart the reason is gone but the account is kept: the line still says Remote control is off.
    expect(registrationProblem(status({ account }))).toBe(
      "Remote control is off because Caveman did not register this computer.",
    );
  });

  test("nobody is signed in without an account, while a sign-in waits for approval, or when Caveman refused this computer", () => {
    expect(signedInAccount(null)).toBeNull();
    expect(signedInAccount(status({}))).toBeNull();
    expect(signedInAccount(status({ state: "not_enrolled", signin }))).toBeNull();
    // Trying again from the signed-in page: the waiting page, not the welcome.
    expect(signedInAccount(status({ account, signin }))).toBeNull();
    expect(registrationProblem(status({ account, signin }))).toBeNull();
    expect(
      signedInAccount(status({ account, runtime_id: "r1", state: "unauthorized" })),
    ).toBeNull();
  });
});

describe("routes/plugins/dither", () => {
  describe("ditherField", () => {
    it("is rows of cols characters from the ramp, the same for the same name", () => {
      const field = ditherField("github", 40, 12);
      const lines = field.split("\n");
      expect(lines).toHaveLength(12);
      expect(lines.every((l) => l.length === 40 && [...l].every((c) => RAMP.includes(c)))).toBe(
        true,
      );
      expect(ditherField("github", 40, 12)).toBe(field);
      expect(ditherField("linear", 40, 12)).not.toBe(field);
    });

    it("leaves the middle blank for the logo and lights the ring around it", () => {
      const lines = ditherField("slack", 96, 24, 6).split("\n");
      // The centre cell, well inside the hole.
      expect(lines[12]![48]).toBe(" ");
      // Something is drawn around it.
      expect(lines.join("").replace(/ /g, "").length).toBeGreaterThan(200);
    });
  });
});

describe("routes/plugins/logo-look", () => {
  const N = 32;
  /** A transparent square with `ink` painted where `inside(x, y)`. */
  function draw(
    ink: readonly [number, number, number],
    inside: (x: number, y: number) => boolean,
    ground?: readonly [number, number, number],
  ) {
    const px = new Uint8ClampedArray(N * N * 4);
    for (let y = 0; y < N; y++)
      for (let x = 0; x < N; x++) {
        const c = inside(x, y) ? ink : ground;
        if (c) px.set([...c, 255], (y * N + x) * 4);
      }
    return px;
  }
  const mark = (x: number, y: number) => x > 8 && x < 24 && y > 8 && y < 24;

  describe("lookOf", () => {
    it("finds black ink lost on the dark tile (GitHub's mark with no dark variant)", () => {
      expect(lookOf(draw([0x18, 0x17, 0x17], mark), N)).toEqual({
        tile: false,
        darkInk: true,
        lightInk: false,
        mono: true,
      });
    });

    it("leaves a coloured mark alone in both themes (Linear's violet)", () => {
      expect(lookOf(draw([0x5e, 0x6a, 0xd2], mark), N)).toMatchObject({
        tile: false,
        darkInk: false,
        lightInk: false,
      });
    });

    it("finds white ink lost on a white tile, but not a yellow or mint mark drawn for white", () => {
      expect(lookOf(draw([255, 255, 255], mark), N)).toMatchObject({
        lightInk: true,
        darkInk: false,
      });
      expect(lookOf(draw([0xff, 0xd2, 0x1e], mark), N).lightInk).toBe(false);
      expect(lookOf(draw([0x3f, 0xcf, 0x8e], mark), N).lightInk).toBe(false);
    });

    it("tells a one-colour mark from a many-coloured one", () => {
      expect(lookOf(draw([0x18, 0x17, 0x17], mark), N).mono).toBe(true);
      const twoTone = draw([0x2d, 0x45, 0x52], (x, y) => mark(x, y) && x < 16);
      twoTone.set(
        draw([0xe2, 0x57, 0x4c], (x, y) => mark(x, y) && x >= 16).map((v, i) => twoTone[i]! || v),
      );
      expect(lookOf(twoTone, N)).toMatchObject({ mono: false });
    });

    it("calls an icon opaque to its edges a tile, rounded corners and all (Slack's aubergine square)", () => {
      const r = 6;
      const rounded = (x: number, y: number) => {
        const cx = Math.min(Math.max(x, r), N - 1 - r);
        const cy = Math.min(Math.max(y, r), N - 1 - r);
        return Math.hypot(x - cx, y - cy) <= r;
      };
      expect(lookOf(draw([0x4a, 0x15, 0x4b], rounded), N).tile).toBe(true);
    });

    it("never calls an outline mark a tile, however thick its edge (Neon's)", () => {
      const outline = (x: number, y: number) => x < 6 || y < 6 || x > 25 || y > 25;
      expect(lookOf(draw([0x34, 0xd5, 0x9a], outline), N).tile).toBe(false);
    });

    it("never calls a wide wordmark letterboxed in the square a tile", () => {
      expect(
        lookOf(
          draw([0x63, 0x5b, 0xff], (_x, y) => y > 11 && y < 20),
          N,
        ).tile,
      ).toBe(false);
    });

    it("says nothing about a blank image", () => {
      expect(lookOf(new Uint8ClampedArray(N * N * 4), N)).toEqual({
        tile: false,
        darkInk: false,
        lightInk: false,
        mono: false,
      });
    });
  });
});

describe("routes/plugins/model", () => {
  const plugin = (over: Partial<PluginInfo>): PluginInfo => ({
    id: "ops@kit-1",
    name: "ops",
    enabled: true,
    skills: [],
    commands: [],
    agents: [],
    hooks: [],
    mcp_servers: [],
    panels: [],
    tools: [],
    connectors: [],
    marketplace: "kit-1",
    installed: true,
    required: false,
    interface: {},
    includes: {
      skills: 0,
      mcp_servers: 0,
      connections: 0,
      hooks: 0,
      commands: 0,
      agents: 0,
      rules: 0,
    },
    needs_connect: false,
    ...over,
  });

  describe("Manage model", () => {
    it("names what a plugin brings, leaving out kinds it has none of", () => {
      const brings = pluginBrings(
        plugin({
          tools: [{ name: "query_logs", title: "Query logs", server: "dd" }],
          connectors: [{ id: "dd", title: "Datadog", credentials: ["DD_API_KEY"] }],
          mcp_servers: ["dd"],
          skills: ["triage", "postmortem"],
          hooks: ["SessionStart"],
          lsp_servers: ["yaml"],
        }),
      );
      expect(brings.map((b) => [b.kind, b.label, b.names])).toEqual([
        ["tools", "1 tool", ["Query logs"]],
        ["connectors", "1 connector", ["Datadog"]],
        ["mcp_servers", "1 MCP server", ["dd"]],
        ["skills", "2 skills", ["triage", "postmortem"]],
        ["hooks", "1 hook", ["SessionStart"]],
        ["lsp_servers", "1 language server", ["yaml"]],
      ]);
    });

    it("says plainly when only the environment filter applies", () => {
      expect(containmentText("macos_sandbox").strong).toBe(true);
      expect(containmentText("bubblewrap").strong).toBe(true);
      // What the sandbox enforces, and that reads stay open (no overclaim).
      for (const kind of ["macos_sandbox", "bubblewrap"] as const) {
        expect(containmentText(kind).label).toMatch(
          /writes only to the workspace, the shared plugin cache and Claude's plugin data and session-env folders/,
        );
        expect(containmentText(kind).label).toMatch(
          /your other files, except common credential files/,
        );
        expect(containmentText(kind).label).not.toMatch(/the listed/);
      }
      expect(containmentText("macos_sandbox").label).toMatch(
        /can read other programs' environment/,
      );
      expect(containmentText("env_filter")).toEqual({
        label: expect.stringMatching(/^Environment filter only/),
        strong: false,
      });
    });

    it("a plugin is Me unless plugin.list says Project or Team", () => {
      expect(
        [undefined, {}, { scope: "project" }, { scope: "team" }, { scope: "space" }].map(
          pluginScope,
        ),
      ).toEqual(["me", "me", "project", "team", "me"]);
    });

    it("names the engines each part reaches, hooks only once trusted", () => {
      expect(pluginEngines(plugin({ mcp_servers: ["dd"] }))).toEqual([
        "caveman",
        "claude-agent",
        "codex",
        "acp",
      ]);
      // Codex and the Caveman engine have no SSE client.
      expect(pluginEngines(plugin({ mcp_servers: ["dd"], sse_servers: ["dd"] }))).toEqual([
        "claude-agent",
        "acp",
      ]);
      expect(pluginEngines(plugin({ mcp_servers: ["dd", "logs"], sse_servers: ["dd"] }))).toEqual([
        "caveman",
        "claude-agent",
        "codex",
        "acp",
      ]);
      expect(
        serverEngines(plugin({ mcp_servers: ["dd", "logs"], sse_servers: ["dd"] }), "logs"),
      ).toEqual(["caveman", "claude-agent", "codex", "acp"]);
      expect(pluginEngines(plugin({ skills: ["triage"] }))).toEqual([
        "caveman",
        "claude-agent",
        "codex",
      ]);
      expect(pluginEngines(plugin({ commands: ["ship"] }))).toEqual([
        "caveman",
        "claude-agent",
        "codex",
      ]);
      expect(pluginEngines(plugin({ agents: ["planner"] }))).toEqual(["claude-agent"]);
      expect(pluginEngines(plugin({ hooks: ["PreToolUse"] }))).toEqual([]);
      expect(pluginEngines(plugin({ hooks: ["PreToolUse"], trusted: true }))).toEqual([
        "caveman",
        "claude-agent",
        "codex",
      ]);
      expect(skillEngines(["codex", "claude-agent", "acp:gemini"])).toEqual([
        "claude-agent",
        "codex",
        "acp",
      ]);
    });

    it("labels estimates, and says nothing before anything is measured", () => {
      expect(tokenLabel(undefined)).toBeUndefined();
      expect(tokenLabel(45)).toBe("~45 tokens");
      expect(tokenLabel(1000)).toBe("~1k tokens");
      expect(tokenLabel(21549)).toBe("~21.5k tokens");
    });

    it("reads names typed as a list", () => {
      expect(nameList("SENTRY_TOKEN, Authorization  X-Org")).toEqual([
        "SENTRY_TOKEN",
        "Authorization",
        "X-Org",
      ]);
    });
  });

  const none = {
    skills: 0,
    mcp_servers: 0,
    connections: 0,
    hooks: 0,
    commands: 0,
    agents: 0,
    rules: 0,
  };
  const listed = (id: string, over: Partial<PluginSummary> = {}): PluginSummary =>
    plugin({
      id,
      name: id.split("@")[0]!,
      marketplace: id.split("@")[1]!,
      installed: false,
      enabled: false,
      ...over,
    });
  const market = (name: string, kind: MarketplaceInfo["kind"]): MarketplaceInfo => ({
    name,
    display_name: name,
    kind,
    source: name,
    plugin_count: 0,
    problems: [],
  });

  describe("marketplace browse", () => {
    const markets = [
      market("caveman-curated", "caveman"),
      market("acme", "team"),
      market("personal", "personal"),
      market("anthropic", "added"),
      market("caveman", "added"),
    ];
    const all = [
      listed("slack@caveman-curated"),
      listed("deploy@acme"),
      listed("mine@personal", { installed: true }),
      listed("review@anthropic"),
      listed("linear@caveman-curated", { installed: true, scope: "team" }),
      listed("cave@caveman"),
    ];

    it("Browse lists Caveman, the team (signed in), then each other marketplace with plugins; each shows its own", () => {
      expect(browseSources(all, markets, true).map((r) => [r.source, r.title, r.line])).toEqual([
        [CAVEMAN, "Caveman", "2 plugins"],
        [TEAM, "Your team", "1 plugin"],
        ["anthropic", "anthropic", "1 plugin"],
        ["caveman", "caveman", "1 plugin"],
        ["personal", "Made by you", "1 plugin"],
      ]);
      expect(browseSources(all, markets, false).map((r) => r.source)).not.toContain(TEAM);
      expect(sourcePlugins(CAVEMAN, all, markets).map((p) => p.id)).toEqual([
        "slack@caveman-curated",
        "linear@caveman-curated",
      ]);
      expect(sourcePlugins(TEAM, all, markets).map((p) => p.id)).toEqual(["deploy@acme"]);
      expect(sourcePlugins("anthropic", all, markets).map((p) => p.id)).toEqual([
        "review@anthropic",
      ]);
      expect(sourceOf("acme", markets)).toBe(TEAM);
    });

    it("a marketplace you added named like Caveman's catalog is its own source, never Caveman's", () => {
      expect(sourcePlugins("caveman", all, markets).map((p) => p.id)).toEqual(["cave@caveman"]);
      expect([sourcePath(CAVEMAN), sourcePath(TEAM), sourcePath("caveman")]).toEqual([
        "/plugins/browse/%40caveman",
        "/plugins/browse/%40team",
        "/plugins/browse/caveman",
      ]);
      // An old link naming a marketplace of the catalog opens the catalog.
      expect(sourceOf("caveman-curated", markets)).toBe(CAVEMAN);
    });

    // `n` plugins of one category: "<prefix>1@c" and on.
    const some = (prefix: string, n: number, category?: string) =>
      Array.from({ length: n }, (_, i) =>
        listed(`${prefix}${i + 1}@c`, category ? { interface: { category } } : {}),
      );

    it("sections: categories in the catalog's order, unknown ones after, More last", () => {
      const ps = [
        ...some("a", 3, "Design"),
        ...some("b", 4, "Developer tools"),
        listed("c@c", { interface: { category: "Developer tools" } }),
        ...some("s", 5, "Science"),
        listed("e@c"),
        // Claude Code's official marketplace writes them in lower case.
        ...some("f", 2, "security"),
        ...some("g", 2, "Security"),
        listed("h@c", { interface: { category: "design" } }),
      ];
      const sections = browseSections(ps, ["Developer tools", "Design"]);
      expect(sections.map((s) => [s.title, s.plugins.map((p) => p.id)])).toEqual([
        ["Developer tools", ["b1@c", "b2@c", "b3@c", "b4@c", "c@c"]],
        ["Design", ["a1@c", "a2@c", "a3@c", "h@c"]],
        ["Science", ["s1@c", "s2@c", "s3@c", "s4@c", "s5@c"]],
        ["Security", ["f1@c", "f2@c", "g1@c", "g2@c"]],
        ["More", ["e@c"]],
      ]);
    });

    it("a category under four plugins closes the page under More, in the catalog's order, before the uncategorized", () => {
      const ps = [
        ...some("d", 6, "Development"),
        ...some("l", 3, "learning"),
        listed("e@c"),
        ...some("m", 2, "math"),
        ...some("a", 3, "automation"),
      ];
      const sections = browseSections(ps, ["Automation"]);
      expect(sections.map((s) => [s.title, s.plugins.map((p) => p.id)])).toEqual([
        ["Development", ["d1@c", "d2@c", "d3@c", "d4@c", "d5@c", "d6@c"]],
        ["More", ["a1@c", "a2@c", "a3@c", "l1@c", "l2@c", "l3@c", "m1@c", "m2@c", "e@c"]],
      ]);
    });

    it("a marketplace too small for any section is one: All plugins", () => {
      const sections = browseSections([...some("p", 2, "productivity"), listed("e@c")], []);
      expect(sections.map((s) => [s.title, s.plugins.length])).toEqual([["All plugins", 3]]);
    });

    it("Recommended: the featured ids in their order, up to n, skipping ones not listed", () => {
      const ps = some("p", 5);
      expect(recommended(ps, ["p3@c", "missing@c", "p1@c", "p5@c"], 2).map((p) => p.id)).toEqual([
        "p3@c",
        "p1@c",
      ]);
    });

    it("a row says Required over installed, installed over available", () => {
      expect(
        [
          listed("a@c", { required: true, installed: true }),
          listed("b@c", { installed: true }),
          listed("c@c"),
        ].map(rowState),
      ).toEqual(["required", "installed", "available"]);
    });

    it("the includes line names a lone MCP server and counts the rest", () => {
      const line = (inc: Partial<typeof none>, servers?: Array<{ name: string }>) =>
        includesLine({ ...none, ...inc }, servers)
          .map((p) => p.label)
          .join(" · ");
      expect(line({ skills: 4, mcp_servers: 1, hooks: 1 }, [{ name: "slack" }])).toBe(
        "4 skills · Slack MCP server · 1 hook",
      );
      expect(line({ skills: 1, mcp_servers: 2 }, [{ name: "a" }, { name: "b" }])).toBe(
        "1 skill · 2 MCP servers",
      );
      expect(line({ mcp_servers: 1 })).toBe("1 MCP server");
      expect(line({})).toBe("");
    });
  });

  describe("old links", () => {
    it("the tabs this page had, Customize and Spaces land on their place in Installed or Browse", () => {
      expect(
        [
          undefined,
          "connectors",
          "skills",
          "mcp",
          "hooks",
          "rules",
          "installed",
          "plugins",
          "caveman",
          "team",
          "yours",
          "sources",
          "marketplace",
          "memory",
          "automations",
        ].map(oldTabTarget),
      ).toEqual([
        "/plugins",
        "/plugins",
        "/plugins",
        "/plugins",
        "/plugins",
        "/plugins",
        "/plugins",
        "/plugins",
        "/plugins/browse",
        "/plugins/browse/%40team",
        "/plugins/browse",
        "/plugins/browse",
        "/plugins/browse",
        "/settings/memory",
        "/automations",
      ]);
    });
  });

  describe("adding a server", () => {
    it("splits a command line as a shell does", () => {
      expect(splitCommand(`"/Applications/My App/bin/tool" --stdio a\\ b 'c d' --x="1 2"`)).toEqual(
        ["/Applications/My App/bin/tool", "--stdio", "a b", "c d", "--x=1 2"],
      );
      expect(splitCommand("  npx   -y  @acme/mcp  ")).toEqual(["npx", "-y", "@acme/mcp"]);
      expect(splitCommand(`""`)).toEqual([""]);
    });

    it("names a server from what was pasted, as people would", () => {
      const cases: Array<[string, string]> = [
        ["https://mcp.context7.com/mcp", "context7"],
        ["https://mcp.linear.app/mcp", "linear"],
        ["https://api.mobbin.com/mcp", "mobbin"],
        [
          "docker run -i --rm -e GITHUB_PERSONAL_ACCESS_TOKEN ghcr.io/github/github-mcp-server",
          "github",
        ],
        ["npx @playwright/mcp@latest", "playwright"],
        ["/Users/me/.paper/bin/paper mcp", "paper"],
        ["/opt/homebrew/bin/agent-browser mcp", "agent-browser"],
        ["node /Users/me/caveman-delegate-mcp.mjs", "caveman-delegate"],
        ["npx -y @modelcontextprotocol/server-github", "github"],
        ["uvx mcp-server-fetch", "fetch"],
        ["", ""],
      ];
      for (const [input, name] of cases)
        expect([input, suggestServerName(input)]).toEqual([input, name]);
    });
  });

  describe("install", () => {
    it("a project or team install reaches teammates only from a marketplace they can resolve", () => {
      expect(teamReach({ shareable: "yes" }, false)).toEqual({ ok: true, addToTeam: false });
      expect(teamReach(undefined, false)).toEqual({ ok: true, addToTeam: false });
      expect(teamReach({ shareable: "add_to_team" }, true)).toEqual({ ok: true, addToTeam: true });
      expect(teamReach({ shareable: "add_to_team" }, false)).toEqual({
        ok: false,
        line: "Ask an admin to add this marketplace to the team",
      });
      // A folder never reaches anyone else, admin or not.
      expect(teamReach({ shareable: "no" }, true)).toMatchObject({ ok: false });
    });

    it("offers On by default and Required only to admins", () => {
      expect(policyChoices(true).map((c) => c.value)).toEqual(["available", "default", "required"]);
      expect(policyChoices(false).map((c) => c.value)).toEqual(["available"]);
    });

    it("sends policy, sign-in and add_to_team only beyond Me, and the project's path as cwd", () => {
      const base = {
        id: "linear@caveman-curated",
        projectId: "p1",
        policy: "required" as const,
        shared: true,
        signsIn: true,
        addToTeam: true,
        cwd: "/src/api",
      };
      expect(installParams({ ...base, scope: "me" })).toEqual({
        id: base.id,
        scope: "me",
        cwd: "/src/api",
      });
      expect(installParams({ ...base, scope: "project" })).toEqual({
        id: base.id,
        scope: "project",
        cwd: "/src/api",
        project_id: "p1",
        policy: "required",
        connection: "shared",
        add_to_team: true,
      });
      expect(
        installParams({
          ...base,
          scope: "team",
          policy: "available",
          shared: false,
          signsIn: false,
          addToTeam: false,
          cwd: undefined,
        }),
      ).toEqual({ id: base.id, scope: "team", policy: "available" });
      expect(installParams({ ...base, scope: "team", shared: false })).toMatchObject({
        connection: "personal",
      });
    });

    it("tells a hook that runs a file outside its plugin", () => {
      const outside = [
        "${CLAUDE_PLUGIN_ROOT}/../../scripts/run.sh",
        "~/bin/check.sh",
        "$HOME/check.sh",
        "sh /Users/me/check.sh",
        "bash -c '/opt/tools/x'",
      ];
      const inside = [
        "${CLAUDE_PLUGIN_ROOT}/run.sh",
        "/usr/bin/env node ${CLAUDE_PLUGIN_ROOT}/x.js",
        "/bin/sh -c 'echo hi > /dev/null'",
        "npx prettier --check .",
      ];
      expect(outside.filter((command) => !runsOutside({ command }))).toEqual([]);
      expect(inside.filter((command) => runsOutside({ command }))).toEqual([]);
      expect(runsOutside({ command: "node", args: ["/srv/hook.js"] })).toBe(true);
    });

    it("says plainly whose account a shared install uses", () => {
      expect(sharedLine("api-gateway", "Linear")).toBe(
        "Everyone on api-gateway will use your Linear account; their computers receive a short-lived token.",
      );
      expect(sharedByLine("Dana")).toBe("Uses Dana's account");
      expect(sharedByLine(undefined)).toBe("Uses the team's account");
    });
  });

  describe("notConnected", () => {
    it("flags an installed or required plugin that is on and needs a sign-in, nothing else", () => {
      expect(notConnected(plugin({ installed: true, enabled: true, needs_connect: true }))).toBe(
        true,
      );
      expect(
        notConnected(
          plugin({ required: true, installed: true, enabled: true, needs_connect: true }),
        ),
      ).toBe(true);
      expect(notConnected(plugin({ installed: true, enabled: false, needs_connect: true }))).toBe(
        false,
      );
      expect(notConnected(plugin({ installed: false, enabled: false, needs_connect: true }))).toBe(
        false,
      );
      expect(notConnected(plugin({ installed: true, enabled: true, needs_connect: false }))).toBe(
        false,
      );
    });
  });

  describe("hookEngines", () => {
    it("says the Caveman engine runs the runtime's six events, Codex SessionStart only, Claude Agent all", () => {
      expect(hookEngines("UserPromptSubmit")).toEqual(["caveman", "claude-agent"]);
      expect(hookEngines("PostToolUseFailure")).toEqual(["caveman", "claude-agent"]);
      expect(hookEngines("SessionStart")).toEqual(["caveman", "claude-agent", "codex"]);
      expect(hookEngines("PreCompact")).toEqual(["claude-agent"]);
    });
  });

  describe("signInTag", () => {
    it("says Sign-in expired for a sign-in that stopped working, Needs sign-in for one never made", () => {
      expect(
        signInTag({
          status: "needs_sign_in",
          problem: "Its sign-in stopped working: connect it again.",
        }),
      ).toEqual({ label: "Sign-in expired", tone: "yellow" });
      expect(signInTag({ status: "needs_sign_in" })).toEqual({
        label: "Needs sign-in",
        tone: "neutral",
      });
      expect(signInTag({ status: "connected" })).toEqual({ label: "Signed in", tone: "green" });
      expect(signInTag({ status: "error", problem: "boom" })).toEqual({
        label: "Sign-in failed",
        tone: "red",
      });
    });
  });
});

describe("routes/plugins/new-skill", () => {
  // Engines read a SKILL.md's front matter as YAML (the runtime's parseFrontmatter, Claude Agent), so what the person
  // typed in "When to use it" has to come back from a YAML read exactly as typed.
  const frontMatter = (markdown: string): unknown =>
    parseYaml(/^---\n([\s\S]*?)\n---\n/.exec(markdown)![1]!);

  test.each([
    "Write the weekly release notes",
    "Use when: writing release notes",
    '"Release" notes for the week',
    "'Release' notes for the week",
    "[draft] release notes",
    "{draft} release notes",
    "- release notes",
    "@team release notes",
    "*bold* release notes",
    "> quoted release notes",
    "| piped release notes",
    "%TAG release notes",
    "Release notes # weekly",
    "true",
    "42",
    "null",
    "Notes \\ for the week, in naïve “quotes”",
  ])("a new skill's front matter keeps the description %j as typed", (description) => {
    expect(frontMatter(skillMarkdown("release-notes", description, "Write the notes."))).toEqual({
      name: "release-notes",
      description,
    });
  });

  test("a new skill's description is one line, its spacing folded", () => {
    const markdown = skillMarkdown(
      "release-notes",
      "  Use when:\n  writing\trelease notes  ",
      "\nWrite the notes.\n\n",
    );
    expect(frontMatter(markdown)).toEqual({
      name: "release-notes",
      description: "Use when: writing release notes",
    });
    expect(markdown.endsWith("---\n\nWrite the notes.\n")).toBe(true);
  });
});

describe("routes/start-failure", () => {
  // A chat that did not start in Cloud: one sentence of ours, and what failed underneath only behind Details.

  test("one of our own sentences is said as it is, with nothing behind it", () => {
    expect(startFailure(new Error("Cloud is busy. Trying again."))).toEqual({
      line: "The chat didn't start: Cloud is busy. Trying again.",
    });
    expect(startFailure("The clone was refused.")).toEqual({
      line: "The chat didn't start: The clone was refused.",
    });
    // A sentence with no full stop gets one.
    expect(startFailure(new Error("Sign in to Caveman first")).line).toBe(
      "The chat didn't start: Sign in to Caveman first.",
    );
  });

  test("a driver's words, a stack, a status code or a path are never the sentence: they wait behind Details", () => {
    const raw =
      "create failed: boat-eu-2: ENOSPC: no space left on device (vm 4f2a, rootfs)\n    at provision (/srv/boat/driver.js:412:19)";
    expect(startFailure(new Error(raw))).toEqual({
      line: `The chat didn't start: ${COULD_NOT_START}`,
      detail: raw,
    });
    for (const text of [
      "Caveman answered 502",
      "Error: socket hang up",
      'pod {"phase":"Pending"} unschedulable',
      "fatal: could not read /home/caveman/repo/.git/HEAD",
      "see https://status.example/incident",
      "lowercase reason from a driver",
    ]) {
      const said = startFailure(new Error(text));
      expect(said.line, text).toBe("The chat didn't start: Cloud couldn't start it.");
      expect(said.detail).toBe(text);
    }
  });

  test("Cloud's own refusal at a limit or a plan with nothing left is written for the person, and said", () => {
    const limit = new CloudError(
      409,
      "cave_code_computer_limit_plan_kept",
      "Your plan keeps no more chats in Cloud. Archive one first.",
    );
    expect(startFailure(limit).line).toBe(
      "The chat didn't start: Your plan keeps no more chats in Cloud. Archive one first.",
    );
    expect(startFailure(limit).detail).toBeUndefined();
    // The same through this Mac's runtime: Cloud's code rides on the protocol error.
    const through = new SessionProtocolError({
      code: -32000,
      message: "Your plan keeps no more chats in Cloud. Archive one first.",
      data: { reason: "invalid_state", cloud_code: "cave_code_computer_limit_plan_kept" },
    });
    expect(startFailure(through).line).toBe(
      "The chat didn't start: Your plan keeps no more chats in Cloud. Archive one first.",
    );
  });

  test("seen from elsewhere, it names the project's repository and never a machine", () => {
    expect(startFailure("Cloud is busy. Trying again.", "The chat on acme/api").line).toBe(
      "The chat on acme/api didn't start: Cloud is busy. Trying again.",
    );
    expect(startFailure("", "The chat on acme/api")).toEqual({
      line: "The chat on acme/api didn't start: Cloud couldn't start it.",
    });
  });
});
