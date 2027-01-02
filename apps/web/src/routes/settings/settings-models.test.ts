import * as React from "react";
import { THIS_COMPUTER, thisComputer } from "../../lib/platform.ts";
import {
  RuntimeContext,
  RuntimeFixture,
  type RuntimeContextValue,
  useRuntimeSelector,
} from "../../state/runtime.tsx";
import { SettingsSaves, type SettingsPatch } from "../../state/settings-saves.ts";
import { moves } from "./Connections.tsx";
import { OnCloudSettings, accessLine, holdingWhat } from "./OnCloud.tsx";
import { MANAGER_ELSEWHERE, SecretProvidersSettings } from "./SecretProviders.tsx";
import { basisOf, usageRowLabel } from "./Usage.tsx";
import {
  WEB_KEYS_ELSEWHERE,
  WEB_PROVIDERS,
  WebKeyRow,
  WebSearchCard,
  firecrawlLine,
} from "./WebSearchKeys.tsx";
import { archivedGroups, archivedWhen } from "./archived-model.ts";
import { button, click, deferred, mount, rendered, settle, type } from "./browser.fixture.ts";
import {
  accountsOf,
  connectedSources,
  keyChoiceCount,
  keyChoices,
  providerBrand,
  providerFor,
  sourceName,
  subscriptions,
  worstAccount,
} from "./caveman-sources.ts";
import {
  MANAGE,
  RECONNECT_BEFORE_MS,
  SIGN_IN_PAGE,
  accountsFromCloud,
  agentStatus,
  agentsFromCloud,
  asksClaudeToken,
  canUseFirst,
  cloudIdOf,
  connectLabel,
  connectingLine,
  connectionState,
  connectionsOf,
  enterCode,
  planConnected,
  planOf,
  planOffer,
  removeEverywhere,
  untilText,
  whereLabel,
} from "./connections-model.ts";
import { holdPlaces, localAgents, modelsLine, placesOf } from "./local-agents.ts";
import { groupNotes, repoLabel } from "./memory-model.ts";
import {
  RULER_STOPS,
  advancedSummary,
  rulerAt,
  rulerLanes,
  stepStop,
  stopAt,
} from "./review-model.ts";
import { InstructionsCard, useSaveSettings } from "./rows.tsx";
import {
  groupSlots,
  providerLine,
  referenceProblem,
  slotKey,
  slotLine,
} from "./secret-providers-model.ts";
import {
  SETTINGS_SECTIONS,
  findSettings,
  holdsHere,
  settingsGroups,
  settingsHome,
  settingsRedirect,
} from "./sections.ts";
import {
  type AccountConnection,
  type EngineAccount,
  type EngineDescriptor,
  type EngineProvider,
  type MemoryNote,
  type Project,
  type Result,
  type SecretProviderInfo,
  type SecretSlot,
  type Settings,
  type Workspace,
} from "@caveman-app/session-protocol";
import { SessionProtocolError } from "@caveman-app/session-protocol/client";
import { createElement, useMemo, useRef, useState } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, test, vi } from "vitest";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("routes/settings/OnCloud", () => {
  describe("access log in plain words", () => {
    it("names who read what", () => {
      expect(
        accessLine({
          at: "",
          action: "code.secret.resolve",
          names: ["DATABASE_URL"],
          workspace_title: "Fix login",
        }),
      ).toBe("Fix login in Cloud read DATABASE_URL");
      expect(
        accessLine({
          at: "",
          action: "code.connection.lease",
          names: ["linear"],
          computer_id: "0190f5c4-8a3e",
        }),
      ).toBe("Cloud used the sign-in for linear");
      expect(accessLine({ at: "", action: "code.profile.get", names: [], computer_id: "c1" })).toBe(
        "Cloud loaded your settings",
      );
      expect(
        accessLine({ at: "", action: "code.connection.reconnect_needed", names: ["notion"] }),
      ).toBe("The sign-in for notion stopped working");
      expect(
        accessLine({ at: "", action: "code.connection.delete", names: [], actor_type: "user" }),
      ).toBe("You deleted");
    });
  });

  describe("what Cloud holds, in a line", () => {
    it("tells Cloud's GitHub login from a sign-in made here, and repository secrets from wherever they were set", () => {
      expect(holdingWhat({ kind: "connection", id: "github" })).toBe(
        "Your GitHub login, connected through Caveman. Removing it deletes the GitHub login Caveman keeps for you.",
      );
      expect(holdingWhat({ kind: "connection", id: "0190f5c4" })).toBe(
        "Tokens from a sign-in you made with Caveman.",
      );
      expect(holdingWhat({ kind: "repository_secrets", id: "github.com/acme/widgets" })).toBe(
        `Encrypted values for this repository, set from ${thisComputer}, another computer or Caveman Platform.`,
      );
    });
  });
});

describe("routes/settings/archived-model", () => {
  const ws = (id: string, over: Partial<Workspace>): Workspace =>
    ({
      id,
      title: id,
      repo: { path: "/Users/me/src/app" },
      branch: `caveman/${id}`,
      status: "archived",
      updated_at: "2026-10-17T10:00:00Z",
      ...over,
    }) as unknown as Workspace;
  const project = (id: string, name: string) =>
    ({ id, name, path: `/Users/me/src/${name}` }) as unknown as Project;

  test("archived chats sit under their project, newest first, the project with the newest archive on top", () => {
    const groups = archivedGroups(
      [
        ws("a", { project_id: "p1", updated_at: "2026-10-15T10:00:00Z" }),
        ws("b", { project_id: "p2", updated_at: "2026-10-16T10:00:00Z" }),
        ws("c", { project_id: "p1", updated_at: "2026-10-17T10:00:00Z" }),
      ],
      [project("p1", "web"), project("p2", "api")],
    );
    expect(groups.map((g) => [g.label, g.chats.map((c) => c.id)])).toEqual([
      ["web", ["c", "a"]],
      ["api", ["b"]],
    ]);
  });

  test("live chats and the Chief are not archived chats", () => {
    expect(
      archivedGroups([ws("live", { status: "idle" }), ws("chief", { kind: "chief" })], []),
    ).toEqual([]);
  });

  test("a removed project's chats still show, under the repository's name, marked removed", () => {
    const [group] = archivedGroups(
      [ws("a", { project_id: "gone", repo: { path: "/Users/me/src/old-repo" } as never })],
      [project("p1", "web")],
    );
    expect(group).toMatchObject({ label: "old-repo", removed: true });
    expect(
      archivedGroups([ws("a", { project_id: "p1" })], [project("p1", "web")])[0]!.removed,
    ).toBe(false);
  });

  test("the filter keeps chats whose title, project or branch holds every word", () => {
    const list = [ws("fix login", { project_id: "p1" }), ws("add billing", { project_id: "p1" })];
    expect(
      archivedGroups(list, [project("p1", "web")], "login").flatMap((g) =>
        g.chats.map((c) => c.id),
      ),
    ).toEqual(["fix login"]);
    expect(
      archivedGroups(list, [project("p1", "web")], "web billing").flatMap((g) =>
        g.chats.map((c) => c.id),
      ),
    ).toEqual(["add billing"]);
    expect(archivedGroups(list, [project("p1", "web")], "nothing")).toEqual([]);
  });

  test("when it was archived reads as words", () => {
    const now = Date.parse("2026-10-17T12:00:00Z");
    expect(archivedWhen("2026-10-17T11:59:40Z", now)).toBe("archived just now");
    expect(archivedWhen("2026-10-17T09:00:00Z", now)).toBe("archived 3h ago");
    expect(archivedWhen("2026-05-01T09:00:00Z", now)).toMatch(/^archived May 2026$/);
  });
});

describe("routes/settings/caveman-sources", () => {
  const providers: ReadonlyArray<EngineProvider> = [
    {
      id: "github-copilot",
      label: "GitHub Copilot",
      group: "featured",
      auth: "key",
      sign_in: true,
      sign_in_label: "Sign in with GitHub",
      sign_in_plan: "GitHub Copilot",
      sign_in_only: true,
    },
    {
      id: "openai",
      label: "OpenAI",
      group: "featured",
      section: "keys",
      auth: "key",
      sign_in: true,
      sign_in_label: "Sign in with ChatGPT",
      sign_in_plan: "ChatGPT",
    },
    { id: "anthropic", label: "Anthropic", group: "featured", section: "keys", auth: "key" },
    {
      id: "zai",
      label: "GLM Coding Plan",
      group: "featured",
      section: "plans",
      auth: "key",
      plan: true,
    },
    {
      id: "openrouter",
      label: "OpenRouter",
      group: "featured",
      section: "gateways",
      auth: "key",
      sign_in: true,
      sign_in_label: "Sign in with OpenRouter",
    },
    {
      id: "ollama",
      label: "Ollama",
      group: "local",
      auth: "optional_key",
      base_url: "http://localhost:11434/v1",
    },
    { id: "cohere", label: "Cohere", group: "more", auth: "key" },
    { id: "caveman", label: "Caveman credits", group: "credits", auth: "account" },
  ];

  const account = (id: string, extra: Partial<EngineAccount> = {}): EngineAccount => ({
    id: `caveman:${id}`,
    label: id,
    kind: "api_key",
    active: true,
    provider: id.split("~")[0]!,
    ...extra,
  });

  describe("connectedSources", () => {
    it("keeps a subscription apart from its provider's keys, and a provider's further keys together", () => {
      const sources = connectedSources(
        [
          account("openai", { kind: "login", label: "ChatGPT plan" }),
          account("openai~2", { label: "OpenAI API key …4f2a" }),
          account("openai~3", { label: "OpenAI API key …9c1d" }),
          account("anthropic"),
        ],
        providers,
      );
      expect(sources.map((s) => [s.key, s.accounts.length])).toEqual([
        ["plan:openai", 1],
        ["openai", 2],
        ["anthropic", 1],
      ]);
      expect(sources.map(sourceName)).toEqual(["ChatGPT", "OpenAI", "Anthropic"]);
    });

    it("leaves Caveman credits to their own row", () => {
      expect(
        connectedSources([account("caveman", { label: "Caveman credits" })], providers),
      ).toEqual([]);
    });

    it("names an endpoint of your own as you did, and takes no key for a plan linked through Cloud", () => {
      const [endpoint, plan] = connectedSources(
        [
          account("custom-work-vllm", { label: "Work vLLM at gpu.lan:8000" }),
          account("chatgpt", { label: "ChatGPT plan" }),
        ],
        providers,
      );
      expect(endpoint!.provider).toMatchObject({
        id: "custom-work-vllm",
        label: "Work vLLM",
        auth: "optional_key",
      });
      expect(plan!.provider).toMatchObject({
        id: "chatgpt",
        label: "ChatGPT plan",
        auth: "account",
      });
    });

    it("reads the provider from an older account's id", () => {
      const { provider: _, ...old } = account("anthropic");
      expect(connectedSources([old], providers)[0]!.key).toBe("anthropic");
    });
  });

  it("accountsOf splits a provider's sign-ins from its keys", () => {
    const accounts = [account("openai", { kind: "login" }), account("openai~2")];
    expect(accountsOf(accounts, "plan:openai").map((a) => a.id)).toEqual(["caveman:openai"]);
    expect(accountsOf(accounts, "openai").map((a) => a.id)).toEqual(["caveman:openai~2"]);
  });

  it("subscriptions lists sign-ins, then coding plans", () => {
    expect(subscriptions(providers).map((s) => [s.key, s.name, s.how])).toEqual([
      ["plan:github-copilot", "GitHub Copilot", "sign_in"],
      ["plan:openai", "ChatGPT", "sign_in"],
      ["zai", "GLM Coding Plan", "key"],
    ]);
  });

  describe("keyChoices", () => {
    it("shows the featured sections and your own server, without sign-in-only providers, plans or credits", () => {
      expect(keyChoices(providers, "").map((g) => [g.label, g.items.map((p) => p.id)])).toEqual([
        ["API keys", ["openai", "anthropic"]],
        ["Gateways", ["openrouter"]],
        ["Your own server", ["ollama", "custom"]],
      ]);
    });

    it("searches every provider, the rest of the catalog too", () => {
      expect(keyChoices(providers, "coh").flatMap((g) => g.items.map((p) => p.id))).toEqual([
        "cohere",
      ]);
      expect(keyChoices(providers, "nothing like it")).toEqual([]);
    });

    it("counts what the search covers", () => {
      expect(keyChoiceCount(providers)).toBe(6);
    });
  });

  it("worstAccount shows a source by its worst key", () => {
    const ok = account("openai", { health: { state: "ok", checked_at: "2026-10-22T00:00:00Z" } });
    const failing = account("openai~2", {
      health: { state: "failing", checked_at: "2026-10-22T00:00:00Z" },
    });
    expect(worstAccount([ok, failing])).toBe(failing);
  });

  it("providerBrand marks the vendors the kit has, slots included", () => {
    expect([
      providerBrand("openai~2"),
      providerBrand("chatgpt"),
      providerBrand("github-copilot"),
      providerBrand("xai"),
      providerBrand("mistral"),
    ]).toEqual(["openai", "openai", "github", "grok", undefined]);
    expect(providerFor("custom", providers).label).toBe("OpenAI-compatible endpoint");
  });
});

describe("routes/settings/connections-model", () => {
  // Settings > Models & keys, "sign in once": the account model the page reads (order, where each account works, every
  // state a connection can be in and when it asks to be reconnected) and every sentence the page says about them.

  // Noon in Los Angeles on the day the feature shipped.
  const NOW = Date.parse("2026-11-09T20:00:00Z");
  const LA = "America/Los_Angeles";
  const DAY = 24 * 3_600_000;
  const at = (ms: number) => new Date(ms).toISOString();

  const connection = (
    id: string,
    c: Partial<AccountConnection> = {},
    a: Partial<EngineAccount> = {},
  ): EngineAccount => ({
    id: `connection:${id}`,
    label: "Claude plan",
    kind: "login",
    active: false,
    where: "everywhere",
    connection: { kind: "claude_plan", status: "ready", ...c },
    ...a,
  });
  const own = (id: string, a: Partial<EngineAccount> = {}): EngineAccount => ({
    id,
    label: "julius@example.com",
    kind: "login",
    active: true,
    where: "this_mac",
    ...a,
  });
  const engine = (
    id: string,
    accounts: ReadonlyArray<EngineAccount>,
    everywhere?: "available" | "off" | "manage",
  ): Pick<EngineDescriptor, "id" | "auth"> =>
    ({ id, auth: { state: "signed_in", accounts, ...(everywhere ? { everywhere } : {}) } }) as Pick<
      EngineDescriptor,
      "id" | "auth"
    >;

  test("a row says where its plan or key works: everywhere, in Cloud alone, or on this computer alone", () => {
    expect(whereLabel("everywhere")).toBe("Everywhere");
    expect(whereLabel("cloud")).toBe("Cloud");
    expect(whereLabel("this_mac", "This Mac")).toBe("This Mac only");
    expect(whereLabel("this_mac")).toBe(`${THIS_COMPUTER} only`);
    // A runtime that is not signed in to Caveman says nothing about where: the row says nothing either.
    expect(whereLabel(undefined)).toBeUndefined();
  });

  test("connections are listed in the order they are tried, ahead of this computer's own accounts", () => {
    const accounts = [
      connection("b", {}, { active: true }),
      connection("a"),
      own("claudeAgent:default", { active: false }),
    ];
    expect(connectionsOf(accounts).map((a) => a.id)).toEqual(["connection:b", "connection:a"]);
    // Any but the first can be moved to the top, never this computer's own account.
    expect(accounts.map((a) => canUseFirst(accounts, a))).toEqual([false, true, false]);
    // A kind the admin turned off cannot be moved first.
    const off = connection("c", { off: true });
    expect(canUseFirst([...accounts, off], off)).toBe(false);
  });

  test("a plan's or key's state, one word or short line: used up until a time, expiring, expired, turned off; nothing to say of one that is fine", () => {
    // "Ready" is never said: one that is fine says only where it works.
    expect(connectionState({ kind: "claude_plan", status: "ready" }, NOW, LA)).toEqual({
      is: "ready",
      text: "",
      tone: "ok",
      reconnect: false,
    });
    expect(
      connectionState(
        { kind: "claude_plan", status: "used_up", used_up_until: "2026-11-10T07:08:00Z" },
        NOW,
        LA,
      ),
    ).toEqual({ is: "used_up", text: "Used up until 11:08 PM", tone: "warn", reconnect: false });
    // Not today: the day is said too. No time, or one already past: only that it is used up.
    expect(
      connectionState(
        { kind: "claude_plan", status: "used_up", used_up_until: "2026-11-11T07:08:00Z" },
        NOW,
        LA,
      ).text,
    ).toBe("Used up until Nov 10, 11:08 PM");
    expect(connectionState({ kind: "claude_plan", status: "used_up" }, NOW, LA).text).toBe(
      "Used up",
    );
    expect(
      connectionState(
        { kind: "claude_plan", status: "used_up", used_up_until: at(NOW - 1) },
        NOW,
        LA,
      ).text,
    ).toBe("Used up");
    expect(connectionState({ kind: "claude_plan", status: "expired" }, NOW, LA)).toEqual({
      is: "expired",
      text: "Expired",
      tone: "bad",
      reconnect: true,
    });
    // One the provider no longer accepts is expired to a person: the same word, the same Reconnect.
    expect(connectionState({ kind: "chatgpt_plan", status: "revoked" }, NOW, LA)).toEqual({
      is: "expired",
      text: "Expired",
      tone: "bad",
      reconnect: true,
    });
    // Turned off wins over whatever state it is in, and asks nothing of the person.
    expect(connectionState({ kind: "claude_plan", status: "expired", off: true }, NOW, LA)).toEqual(
      {
        is: "off",
        text: "Turned off by your admin",
        tone: "quiet",
        reconnect: false,
      },
    );
    // A key that ended is replaced where keys are added: its row offers no Reconnect.
    expect(connectionState({ kind: "api_key", status: "revoked" }, NOW, LA).reconnect).toBe(false);
  });

  test("a Claude plan asks to be reconnected from a week before its sign-in ends, no sooner, and at once when it has ended", () => {
    const state = (expires: number, status: AccountConnection["status"] = "ready") =>
      connectionState({ kind: "claude_plan", status, expires_at: at(expires) }, NOW, LA);
    expect(RECONNECT_BEFORE_MS).toBe(7 * DAY);
    // More than a week away: nothing to say, nothing to do. Never an amber line for a month.
    expect(state(NOW + 7 * DAY + 1)).toMatchObject({ is: "ready", text: "", reconnect: false });
    expect(state(NOW + 12 * DAY)).toMatchObject({ is: "ready", reconnect: false });
    expect(state(NOW + 364 * DAY)).toMatchObject({ is: "ready", reconnect: false });
    // From a week before.
    expect(state(NOW + 7 * DAY)).toMatchObject({
      is: "expiring",
      text: "Expires in 7 days",
      tone: "warn",
      reconnect: true,
    });
    expect(state(NOW + 4 * DAY + 3_600_000)).toMatchObject({
      text: "Expires in 5 days",
      reconnect: true,
    });
    expect(state(NOW + DAY + 1)).toMatchObject({ text: "Expires in 2 days" });
    expect(state(NOW + DAY)).toMatchObject({ text: "Expires in 1 day" });
    expect(state(NOW + 60_000)).toMatchObject({ text: "Expires in 1 day", reconnect: true });
    // Its time has passed, whether or not Cloud has said so yet.
    expect(state(NOW)).toMatchObject({
      is: "expired",
      text: "Expired",
      tone: "bad",
      reconnect: true,
    });
    expect(state(NOW - DAY)).toMatchObject({ text: "Expired", reconnect: true });
    // Used up and ending within the week: both are true, and Reconnect is offered.
    expect(
      connectionState(
        {
          kind: "claude_plan",
          status: "used_up",
          used_up_until: "2026-11-10T07:08:00Z",
          expires_at: at(NOW + 3 * DAY),
        },
        NOW,
        LA,
      ),
    ).toMatchObject({ text: "Used up until 11:08 PM", reconnect: true });
  });

  test("when a used-up connection serves again reads as a time today, and with its day otherwise", () => {
    expect(untilText("2026-11-10T07:08:00Z", NOW, LA)).toBe("11:08 PM");
    expect(untilText("2026-11-10T08:00:00Z", NOW, LA)).toBe("Nov 10, 12:00 AM");
    expect(untilText(undefined, NOW, LA)).toBeUndefined();
    expect(untilText("not a time", NOW, LA)).toBeUndefined();
  });

  test("what the page offers for an engine's plan follows where the runtime stands", () => {
    // Not signed in to Caveman: nothing is offered, and the page is as it was before connections.
    expect(
      planOffer(
        engine("claude-agent", [
          { id: "claudeAgent:default", label: "julius@example.com", kind: "login", active: true },
        ]),
      ),
    ).toBeUndefined();
    // This computer has the plan's own login: that row offers "Use everywhere".
    expect(planOffer(engine("claude-agent", [own("claudeAgent:default")], "available"))).toBe(
      "use_everywhere",
    );
    expect(planOffer(engine("codex", [own("codex-account-chatgpt")], "available"))).toBe(
      "use_everywhere",
    );
    // No login of its own here (an API key only, or nothing): a row of its own offers "Connect".
    expect(
      planOffer(engine("codex", [own("codex-account-1", { kind: "api_key" })], "available")),
    ).toBe("connect");
    expect(planOffer(engine("claude-agent", [], "available"))).toBe("connect");
    // Connected already, in whatever state: its own row carries what there is to do.
    expect(
      planOffer(
        engine(
          "claude-agent",
          [connection("a", { status: "expired" }), own("claudeAgent:default")],
          "available",
        ),
      ),
    ).toBeUndefined();
    expect(planConnected(engine("claude-agent", [connection("a")], "available"))).toBe(true);
    // Another kind of connection (a key) is not the plan.
    expect(
      planConnected(engine("claude-agent", [connection("k", { kind: "api_key" })], "available")),
    ).toBe(false);
    expect(planOffer(engine("claude-agent", [own("claudeAgent:default")], "off"))).toBe("off");
    expect(planOffer(engine("codex", [], "manage"))).toBe("manage");
    // Only Claude Agent and Codex have a plan that connects once.
    expect(planOffer(engine("cursor", [], "available"))).toBeUndefined();
    expect(planOf("caveman")).toBeUndefined();
    expect(planOf("codex")).toMatchObject({
      kind: "chatgpt_plan",
      name: "ChatGPT plan",
      own: "codex-account-chatgpt",
    });
  });

  const HERE = { here: "this Mac", timeZone: LA };
  const status = (e: Pick<EngineDescriptor, "id" | "auth">) => agentStatus(e, NOW, HERE);
  const signedOut = (id: string, auth: Partial<EngineDescriptor["auth"]> = {}) =>
    ({ id, auth: { state: "signed_out", accounts: [], ...auth } }) as Pick<
      EngineDescriptor,
      "id" | "auth"
    >;

  test("an agent's row says one thing, in one colour, with one button: where what it runs on works", () => {
    // Connected once: it works everywhere, and there is nothing to press.
    expect(
      status(
        engine(
          "claude-agent",
          [connection("r", {}, { active: true }), own("claudeAgent:default", { active: false })],
          "available",
        ),
      ),
    ).toEqual({ text: "Everywhere", tone: "ok" });
    // Only this Mac's own login: it says so, and its one button makes it work everywhere.
    expect(status(engine("claude-agent", [own("claudeAgent:default")], "available"))).toEqual({
      text: "This Mac only",
      tone: "ok",
      action: "use_everywhere",
    });
    // Not signed in to Caveman, or an agent with no plan to connect: it works here, and no button that would be refused.
    expect(status(engine("claude-agent", [own("claudeAgent:default")]))).toEqual({
      text: "This Mac only",
      tone: "ok",
    });
    expect(status(engine("cursor", [own("cursor:default")]))).toEqual({
      text: "This Mac only",
      tone: "ok",
    });
    // A plan that serves Cloud while this Mac runs on its own login: the agent works everywhere.
    expect(
      status(
        engine(
          "claude-agent",
          [connection("r", {}, { where: "cloud" }), own("claudeAgent:default")],
          "available",
        ),
      ),
    ).toEqual({ text: "Everywhere", tone: "ok" });
    // Nothing to run on: one sign-in, in the browser, where this Mac can start it; its own sign-in anywhere else.
    expect(status(signedOut("claude-agent", { everywhere: "available" }))).toEqual({
      text: "Not signed in",
      tone: "idle",
      action: "connect",
    });
    expect(status(signedOut("cursor"))).toEqual({
      text: "Not signed in",
      tone: "idle",
      action: "sign_in",
    });
    expect(status(signedOut("opencode", { state: "unavailable" }))).toEqual({
      text: "Not installed",
      tone: "idle",
      action: "set_up",
    });
    expect(status(signedOut("codex", { state: "checking" }))).toEqual({
      text: "Checking…",
      tone: "busy",
    });
    // No status ever starts with "Ready", counts accounts ("and 1 more") or names two things.
    const all = [
      engine(
        "claude-agent",
        [
          connection("r", {}, { active: true }),
          connection("k", { kind: "api_key" }, { label: "Anthropic key" }),
          own("claudeAgent:default", { active: false }),
        ],
        "available",
      ),
    ].map((e) => status(e).text);
    expect(all).toEqual(["Everywhere"]);
  });

  test("the one state that needs the person takes the row: expired, then expiring, then used up, with what runs now", () => {
    const key = connection(
      "k",
      { kind: "api_key" },
      { label: "Anthropic key", kind: "api_key", active: true },
    );
    const usedUp = connection("u", { status: "used_up", used_up_until: "2026-11-10T07:08:00Z" });
    // Used up with a key behind it: what runs now is said, in the person's words.
    expect(status(engine("claude-agent", [usedUp, key], "available"))).toEqual({
      text: "Used up until 11:08 PM · now on your Anthropic key",
      tone: "warn",
    });
    // With this Mac's own login behind it.
    expect(
      status(engine("claude-agent", [usedUp, own("claudeAgent:default")], "available")).text,
    ).toBe("Used up until 11:08 PM · now on this Mac's login");
    // With nothing behind it.
    expect(
      status({
        id: "claude-agent",
        auth: { state: "signed_out", accounts: [usedUp], everywhere: "available" },
      } as never).text,
    ).toBe("Used up until 11:08 PM");
    const ending = connection("e", { expires_at: at(NOW + 5 * DAY - 60_000) }, { active: true });
    expect(status(engine("claude-agent", [usedUp, ending], "available"))).toMatchObject({
      text: "Expires in 5 days",
      tone: "warn",
      action: "reconnect",
      account: ending,
    });
    // Twelve days out is nobody's news: the row says where it works.
    expect(
      status(
        engine(
          "claude-agent",
          [connection("f", { expires_at: at(NOW + 12 * DAY) }, { active: true })],
          "available",
        ),
      ),
    ).toEqual({ text: "Everywhere", tone: "ok" });
    const ended = connection("x", { status: "expired" });
    expect(status(engine("claude-agent", [usedUp, ending, ended], "available"))).toMatchObject({
      text: "Expired · now on your Claude plan",
      tone: "bad",
      action: "reconnect",
      account: ended,
    });
    expect(
      status({
        id: "codex",
        auth: {
          state: "signed_out",
          accounts: [
            connection("v", { kind: "chatgpt_plan", status: "revoked" }, { label: "ChatGPT plan" }),
          ],
          everywhere: "available",
        },
      } as never),
    ).toMatchObject({ text: "Expired", tone: "bad", action: "reconnect" });
    // Where this window cannot start a sign-in (a page with no Mac app behind it), no Reconnect is offered: the status
    // says where it is done, unless something else carries the agent meanwhile.
    expect(
      status({
        id: "claude-agent",
        auth: {
          state: "signed_out",
          accounts: [ended],
          everywhere: "manage",
          no_sign_in_here: true,
        },
      } as never),
    ).toEqual({ text: "Expired · reconnect from the desktop app", tone: "bad" });
    expect(
      status({
        id: "claude-agent",
        auth: {
          state: "api_key",
          accounts: [
            ended,
            connection(
              "k",
              { kind: "api_key" },
              { kind: "api_key", active: true, label: "Anthropic key" },
            ),
          ],
          everywhere: "manage",
          no_sign_in_here: true,
        },
      } as never),
    ).toEqual({ text: "Expired · now on your Anthropic key", tone: "bad" });
    expect(
      status({
        id: "claude-agent",
        auth: {
          state: "signed_in",
          accounts: [{ ...ending, active: true }],
          everywhere: "manage",
          no_sign_in_here: true,
        },
      } as never),
    ).toEqual({ text: "Expires in 5 days · reconnect from the desktop app", tone: "warn" });
  });

  test("turned off by the admin, nothing to press; a page with no Mac app says where a plan is connected", () => {
    expect(
      status(
        engine("claude-agent", [connection("o", { off: true }), own("claudeAgent:default")], "off"),
      ),
    ).toEqual({ text: "Turned off by your admin · runs on this Mac's login", tone: "idle" });
    // Another plan or key still serves: the agent works, and that is what the row says.
    expect(
      status(
        engine(
          "claude-agent",
          [
            connection("o", { off: true }),
            connection("k", { kind: "api_key" }, { kind: "api_key", active: true }),
          ],
          "available",
        ),
      ).text,
    ).toBe("Everywhere");
    // On a Cloud computer nothing is signed in: no "Set up" that opens onto a sentence, the sentence is the status.
    expect(status(signedOut("codex", { everywhere: "manage", no_sign_in_here: true }))).toEqual({
      text: "Not signed in · connect from the desktop app",
      tone: "idle",
    });
    expect(MANAGE).toEqual({
      fromMac: "Connect from the desktop app",
      againFromMac: "Reconnect from the desktop app",
      noMac: "No Mac?",
      claudeToken: "Run `claude setup-token` on any computer and paste the token here.",
    });
  });

  test("a sign-in in progress is the row's status on every window, by the Mac it is approved on", () => {
    const connecting = { request_id: "r1", since: at(NOW - 8_000) };
    expect(
      status({
        id: "claude-agent",
        auth: {
          state: "signed_in",
          accounts: [own("claudeAgent:default")],
          everywhere: "available",
          connecting,
        },
      } as never),
    ).toEqual({ text: "Connecting… approve in the browser on this Mac", tone: "busy" });
    expect(connectingLine("Studio")).toBe("Connecting… approve in the browser on Studio");
    expect(connectLabel("claude-agent")).toBe("Connect Claude");
    expect(connectLabel("codex")).toBe("Connect ChatGPT");
    expect(enterCode("ABCD-1234")).toBe("Enter ABCD-1234 on the sign-in page.");
    expect(SIGN_IN_PAGE).toBe("Open the sign-in page");
  });

  test("removing a plan everywhere is the one question the page asks; no sentence says Claude Code or a Cloud computer", () => {
    expect(removeEverywhere("Claude plan", "this Mac")).toEqual({
      title: "Remove Claude plan everywhere?",
      description: "It stops running chats on this Mac and in Cloud.",
      confirm: "Remove everywhere",
    });
    const said = JSON.stringify([
      removeEverywhere("Claude plan"),
      MANAGE,
      connectingLine(),
      connectLabel("claude-agent"),
    ]);
    expect(said).not.toContain("Claude Code");
    expect(said).not.toMatch(/Cloud computer|Caveman Cloud|token sealed|connection/i);
  });

  test("a drag's new order becomes the fewest moves to the top: one for a plan dragged first, else the changed part replayed", () => {
    expect(moves(["a", "b", "c"], ["a", "b", "c"])).toEqual([]);
    expect(moves(["a", "b"], ["b", "a"])).toEqual(["b"]);
    expect(moves(["a", "b", "c"], ["c", "a", "b"])).toEqual(["c"]);
    // a, c, b: c goes to the top, then a.
    const replay = moves(["a", "b", "c"], ["a", "c", "b"]);
    expect(replay).toEqual(["b", "c", "a"]);
    const apply = (from: string[], tops: ReadonlyArray<string>) =>
      tops.reduce((order, id) => [id, ...order.filter((x) => x !== id)], from);
    expect(apply(["a", "b", "c"], replay)).toEqual(["a", "c", "b"]);
    expect(apply(["a", "b", "c", "d"], moves(["a", "b", "c", "d"], ["b", "d", "a", "c"]))).toEqual([
      "b",
      "d",
      "a",
      "c",
    ]);
  });

  test("a Cloud computer's page asks for a Claude plan's token when none is connected, or the one there ends", () => {
    expect(asksClaudeToken([], NOW)).toBe(true);
    expect(asksClaudeToken([connection("a")], NOW)).toBe(false);
    expect(asksClaudeToken([connection("a", { status: "expired" })], NOW)).toBe(true);
    expect(asksClaudeToken([connection("a", { expires_at: at(NOW + 5 * DAY) })], NOW)).toBe(true);
    // A used-up plan serves again by itself.
    expect(asksClaudeToken([connection("a", { status: "used_up" })], NOW)).toBe(false);
    // A key is not a plan.
    expect(asksClaudeToken([connection("k", { kind: "api_key" })], NOW)).toBe(true);
  });

  test("Cloud's answer to a page's own write reads as the engine's accounts, in Cloud's order", () => {
    const list = {
      connections: [
        {
          id: "k1",
          kind: "api_key" as const,
          provider: "anthropic",
          label: "",
          position: 2,
          status: "ready" as const,
          serves: ["claude-agent", "caveman"],
        },
        {
          id: "c1",
          kind: "claude_plan" as const,
          provider: "anthropic",
          label: "",
          position: 0,
          status: "used_up" as const,
          used_up_until: "2026-11-10T07:08:00Z",
          expires_at: null,
          serves: ["claude-agent"],
        },
        {
          id: "g1",
          kind: "chatgpt_plan" as const,
          provider: "openai",
          label: "",
          position: 1,
          status: "ready" as const,
          serves: ["codex"],
        },
      ],
      kinds: {},
    };
    const known = [
      connection("k1", { kind: "api_key" }, { label: "Anthropic key", kind: "api_key" }),
    ];
    const claude = accountsFromCloud(list, "claude-agent", known);
    expect(claude).toEqual([
      // Just added, so the runtime has not named it yet: its plan's name. Used up, so the next one is the one chats run on.
      {
        id: "connection:c1",
        label: "Claude plan",
        kind: "login",
        active: false,
        where: "everywhere",
        connection: {
          kind: "claude_plan",
          status: "used_up",
          used_up_until: "2026-11-10T07:08:00Z",
        },
      },
      // Known to the runtime: its name stays.
      {
        id: "connection:k1",
        label: "Anthropic key",
        kind: "api_key",
        active: true,
        where: "everywhere",
        connection: { kind: "api_key", status: "ready" },
      },
    ]);
    expect(accountsFromCloud(list, "codex").map((a) => a.label)).toEqual(["ChatGPT plan"]);
    // Cloud's own label wins over the kind's name; a key the runtime never named falls back to its provider.
    expect(
      accountsFromCloud(
        { connections: [{ ...list.connections[1]!, label: "Work" }] },
        "claude-agent",
      )[0]!.label,
    ).toBe("Work");
    expect(accountsFromCloud(list, "caveman")[0]!.label).toBe("anthropic");
    // A kind turned off: listed, marked off, and never the one chats run on.
    const off = accountsFromCloud({ ...list, kinds: { api_key: { on: false } } }, "caveman");
    expect(off[0]).toMatchObject({
      active: false,
      connection: { kind: "api_key", status: "ready", off: true },
    });
    expect(cloudIdOf("connection:c1")).toBe("c1");
  });

  test("a browser window with no computer behind it lists the two agents a plan connects for, from Cloud's list alone", () => {
    const list = {
      connections: [
        {
          id: "c1",
          kind: "claude_plan" as const,
          provider: "anthropic",
          label: "",
          position: 0,
          status: "ready" as const,
          serves: ["claude-agent"],
        },
        {
          id: "k1",
          kind: "api_key" as const,
          provider: "anthropic",
          label: "",
          position: 1,
          status: "ready" as const,
          serves: ["claude-agent", "caveman"],
        },
      ],
      kinds: {},
    };
    const [claude, codex] = agentsFromCloud(list);
    expect([claude!.id, claude!.label, codex!.id, codex!.label]).toEqual([
      "claude-agent",
      "Claude Agent",
      "codex",
      "Codex",
    ]);
    // Claude Agent runs on the plan everywhere; Codex has nothing, and nothing is signed in from this page.
    expect(claude!.auth).toMatchObject({
      state: "signed_in",
      no_sign_in_here: true,
      everywhere: "manage",
    });
    expect(claude!.auth.accounts.map((a) => a.id)).toEqual(["connection:c1", "connection:k1"]);
    expect(status(claude!)).toMatchObject({ text: "Everywhere" });
    expect(status(claude!).action).toBeUndefined();
    expect(codex!.auth).toMatchObject({ state: "signed_out", accounts: [] });
    expect(status(codex!).text).toBe("Not signed in · connect from the desktop app");
    expect(status(codex!).action).toBeUndefined();
    // Nothing connected at all: both say where a plan is connected, with nothing to press that would be refused.
    expect(agentsFromCloud({ connections: [] }).map((e) => status(e).text)).toEqual([
      "Not signed in · connect from the desktop app",
      "Not signed in · connect from the desktop app",
    ]);
  });
});

describe("routes/settings/instructions-card", () => {
  // InstructionsCard (General > Chat titles, Review > Your taste) on the optimistic settings view: Save shows the new
  // text at once and takes it back when settings.set is refused, and what the person typed must survive that.

  let page: Awaited<ReturnType<typeof mount>> | undefined;
  afterEach(async () => {
    await page?.unmount();
    page = undefined;
  });

  /** The runtime provider's saveSettings (state/runtime.tsx) on the real SettingsSaves, over a settings.set the test answers. */
  function Runtime({
    call,
    initial,
    poll,
    children,
  }: {
    call: (patch: SettingsPatch) => Promise<Settings>;
    initial: Settings | null;
    poll: { push: (s: Settings) => void };
    children: React.ReactNode;
  }) {
    const saves = useRef<SettingsSaves | null>(null);
    if (!saves.current) {
      saves.current = new SettingsSaves();
      if (initial) saves.current.polled(initial, saves.current.asking());
    }
    const [settings, setSettings] = useState(() => saves.current!.view());
    // A poll's answer, as the provider takes one.
    poll.push = (next) =>
      saves.current!.polled(next, saves.current!.asking()) && setSettings(saves.current!.view());
    const saveSettings = async (patch: SettingsPatch) => {
      const s = saves.current!;
      const id = s.begin(patch);
      setSettings(s.view());
      try {
        s.succeed(id, await call(patch));
      } catch (e) {
        s.fail(id);
        throw e;
      } finally {
        setSettings(s.view());
      }
    };
    const value = useMemo(
      () => ({
        client: { call },
        settings,
        engines: [],
        workspaces: [],
        refresh: async () => undefined,
        saveSettings,
        setSettingsSaveError: () => undefined,
      }),
      [settings],
    );
    return createElement(
      RuntimeContext.Provider,
      { value: value as unknown as RuntimeContextValue },
      children,
    );
  }

  /** General > Chat titles, wired as General.tsx wires it. */
  function ChatTitles() {
    const settings = useRuntimeSelector((v) => v.settings);
    const saveTitles = useSaveSettings({ throws: true });
    return createElement(InstructionsCard, {
      title: "Chat titles",
      description: "How chats are named.",
      label: "How chats are named",
      placeholder: "",
      maxLength: 2000,
      value: settings?.thread_title_instructions ?? "",
      disabled: !settings,
      onSave: (thread_title_instructions: string) => saveTitles({ thread_title_instructions }),
    });
  }

  const OLD = { thread_title_instructions: "Old rule." } as Settings;
  const TYPED = "Two to four words, no articles. Lead with the area: Billing: invoice rounding.";

  async function chatTitles(initial: Settings | null) {
    const answer = deferred<Settings>();
    const call = (_patch: SettingsPatch) => answer.promise;
    const poll = { push: (_: Settings) => undefined as unknown };
    page = await mount(
      createElement(Runtime, { call, initial, poll, children: createElement(ChatTitles) }),
    );
    const field = () => page!.container.querySelector("textarea")!;
    const save = () => button(page!.container, "Save");
    const polled = (next: Settings) => React.act(async () => void poll.push(next));
    return { container: page.container, answer, field, save, polled };
  }

  test("a refused Save keeps the instructions the person typed, with Save there to retry", async () => {
    const c = await chatTitles(OLD);
    expect(rendered(c.field()).value).toBe("Old rule.");
    await type(c.field(), TYPED);
    await click(c.save());
    expect(rendered(c.field()).value).toBe(TYPED);
    c.answer.reject(new Error("thread_title_instructions is not supported"));
    await settle();
    expect(c.container.textContent).toContain("thread_title_instructions is not supported");
    expect({ field: rendered(c.field()).value, saveDisabled: rendered(c.save()).disabled }).toEqual(
      {
        field: TYPED,
        saveDisabled: false,
      },
    );
  });

  test("a Save the runtime takes leaves the saved text in the field and says Saved", async () => {
    const c = await chatTitles(OLD);
    await type(c.field(), `  ${TYPED}  `);
    await click(c.save());
    c.answer.resolve({ thread_title_instructions: TYPED } as Settings);
    await settle();
    expect({ field: rendered(c.field()).value, saveDisabled: rendered(c.save()).disabled }).toEqual(
      {
        field: TYPED,
        saveDisabled: true,
      },
    );
    expect(c.container.textContent).toContain("Saved");
  });

  test("instructions that arrive once Settings load fill the field", async () => {
    const c = await chatTitles(null);
    expect(rendered(c.field()).value).toBe("");
    await c.polled(OLD);
    expect({ field: rendered(c.field()).value, saveDisabled: rendered(c.save()).disabled }).toEqual(
      {
        field: "Old rule.",
        saveDisabled: true,
      },
    );
  });
});

describe("routes/settings/local-agents", () => {
  const engine = (id: string, state: EngineDescriptor["auth"]["state"], accounts = 0) =>
    ({
      id,
      label: id,
      auth: {
        state,
        accounts: Array.from({ length: accounts }, (_, i) => ({
          id: `${id}:${i}`,
          label: id,
          kind: "login",
          active: i === 0,
        })),
      },
    }) as unknown as EngineDescriptor;
  const ids = (list: ReadonlyArray<EngineDescriptor>) => list.map((e) => e.id);

  describe("the agents on this computer", () => {
    const engines = [
      engine("cursor", "signed_out"),
      engine("claude-agent", "signed_out"),
      engine("codex", "signed_in", 1),
      engine("opencode", "signed_in", 1),
      engine("pi", "signed_out"),
      engine("muse", "signed_out"),
      engine("grok", "unavailable"),
    ];

    test("before a scan: the ready ones first, Claude Agent signed out after them, unconnected harnesses to set up", () => {
      const { here, rest } = localAgents(engines, null);
      expect(ids(here)).toEqual(["codex", "opencode", "claude-agent"]);
      expect(ids(rest)).toEqual(["cursor", "pi", "muse", "grok"]);
    });

    test("after a scan: a harness found signed out joins, one not found stays folded away", () => {
      const found = new Map([
        ["cursor", "signed_out"],
        ["pi", "not_found"],
        ["muse", "not_found"],
      ] as const);
      const { here, rest } = localAgents(engines, found);
      expect(ids(here)).toEqual(["codex", "opencode", "cursor", "claude-agent"]);
      expect(ids(rest)).toEqual(["pi", "muse", "grok"]);
    });

    test("an uninstalled Claude Agent or Codex is not here", () => {
      const { here } = localAgents(
        [engine("claude-agent", "unavailable"), engine("codex", "unavailable")],
        null,
      );
      expect(here).toEqual([]);
    });
  });

  describe("agents keep their place while the page is open", () => {
    test("connecting one from More agents keeps it there, its row in front of the person", () => {
      const before = [
        engine("codex", "signed_in", 1),
        engine("antigravity", "signed_out"),
        engine("pi", "signed_out"),
      ];
      const places = placesOf(localAgents(before, null));
      expect(places).toEqual({ here: ["codex"], rest: ["antigravity", "pi"] });
      const after = [
        engine("codex", "signed_in", 1),
        engine("antigravity", "signed_out", 1),
        engine("pi", "signed_out"),
      ];
      const held = holdPlaces(localAgents(after, null), places);
      expect(ids(held.here)).toEqual(["codex"]);
      expect(ids(held.rest)).toEqual(["antigravity", "pi"]);
    });

    test("signing one in does not move it above the others", () => {
      const before = [engine("codex", "signed_in", 1), engine("claude-agent", "signed_out")];
      const places = placesOf(localAgents(before, null));
      const after = [engine("codex", "signed_in", 1), engine("claude-agent", "signed_in", 1)];
      expect(ids(holdPlaces(localAgents(after, null), places).here)).toEqual([
        "codex",
        "claude-agent",
      ]);
    });

    test("an agent the page never placed goes where it sorts, after the held ones", () => {
      const places = { here: ["codex"], rest: ["pi"] };
      const now = [
        engine("codex", "signed_in", 1),
        engine("pi", "signed_out"),
        engine("opencode", "signed_in", 1),
        engine("muse", "signed_out"),
      ];
      const held = holdPlaces(localAgents(now, null), places);
      expect(ids(held.here)).toEqual(["codex", "opencode"]);
      expect(ids(held.rest)).toEqual(["pi", "muse"]);
    });
  });

  describe("the Models row", () => {
    const model = (label: string, legacy = false) => ({
      id: label,
      label,
      efforts: [],
      ...(legacy ? { legacy: true } : {}),
    });

    test("a short list is spelled out", () => {
      expect(modelsLine([model("GPT-5.5"), model("GPT-6 Sol")])).toBe("GPT-5.5, GPT-6 Sol");
    });

    test("hundreds of models (Pi) read as a few names and a count", () => {
      const many = Array.from({ length: 400 }, (_, i) => model(`Model ${i}`));
      expect(modelsLine(many)).toBe(
        "Model 0, Model 1, Model 2, Model 3, Model 4, Model 5 and 394 more in the picker",
      );
    });

    test("older models count toward the rest, never named", () => {
      expect(modelsLine([model("Opus 5.5"), model("Opus 4", true)])).toBe(
        "Opus 5.5 and 1 more in the picker",
      );
      expect(modelsLine([model("Opus 4", true)])).toBe("1 in the picker");
    });
  });
});

describe("routes/settings/memory-model", () => {
  const note = (
    id: string,
    scope: "me" | "project",
    repo: string | null,
    at: string,
  ): MemoryNote => ({
    id,
    scope,
    repo,
    path: "x.md",
    name: id,
    text: id,
    authority: "told",
    tainted: false,
    pinned: false,
    suspect: null,
    added: at.slice(0, 10),
    updated_at: at,
    by: "user",
    thread: null,
    vid: id,
  });

  test("groups notes for you first, then each repository, newest first", () => {
    const notes = [
      note("b", "project", "github.com/acme/web", "2026-10-02"),
      note("a", "me", null, "2026-10-01"),
      note("c", "me", null, "2026-10-03"),
      note("d", "project", "github.com/acme/api", "2026-10-04"),
    ];
    expect(groupNotes(notes, "all").map((g) => [g.title, g.notes.map((n) => n.id)])).toEqual([
      ["Me, in every repository", ["c", "a"]],
      ["github.com/acme/api", ["d"]],
      ["github.com/acme/web", ["b"]],
    ]);
    expect(groupNotes(notes, "me").map((g) => g.key)).toEqual(["me"]);
    expect(groupNotes(notes, "project").map((g) => g.key)).toEqual([
      "repo:github.com/acme/api",
      "repo:github.com/acme/web",
    ]);
  });

  test("names a local repository by its first commit", () => {
    expect(repoLabel("local/31312f644f28546b25aca920986056c3abaf0e50")).toBe(
      "Local repository 31312f6",
    );
    expect(repoLabel("github.com/acme/web")).toBe("github.com/acme/web");
  });
});

describe("routes/settings/on-cloud-refusals", () => {
  // Settings > Held by Caveman: a removal or a sync the runtime refuses keeps saying why after the page reads the list
  // again, as that read usually succeeds and the row is still there.

  const holding = {
    kind: "repository_secrets",
    id: "github.com/acme/widgets",
    label: "acme/widgets",
    names: ["DATABASE_URL"],
  } as const;

  let page: Awaited<ReturnType<typeof mount>> | undefined;
  afterEach(async () => {
    await page?.unmount();
    page = undefined;
  });

  /** The page on a runtime that refuses `refused` with `why`; the list read after the click waits for `reread`. */
  async function heldByCaveman(state: "ok" | "paused", refused: string, why: string) {
    const reread = deferred<void>();
    let reads = 0;
    const client = {
      on: () => () => undefined,
      call: async (method: string) => {
        if (method === refused)
          throw new SessionProtocolError({ code: -32000, message: why } as never);
        if (method === "cloud.profile.status") return { state, items: [] };
        if (method === "cloud.holdings") {
          if (++reads > 1) await reread.promise;
          return { items: [holding] };
        }
        if (method === "cloud.access_log") return { entries: [] };
        throw new Error(`unexpected ${method}`);
      },
    };
    page = await mount(
      createElement(
        RuntimeContext.Provider,
        { value: { status: "connected", client, connection: 1 } as unknown as RuntimeContextValue },
        createElement(OnCloudSettings),
      ),
    );
    return { container: page.container, reread };
  }

  const alert = (el: Element) => el.querySelector('[role="alert"]')?.textContent ?? null;

  test("Remove from Cloud that Cloud refuses still says why once the list is read again", async () => {
    const why = "Removed 0 from Caveman; still there: acme/widgets (Cloud answered 503)";
    const p = await heldByCaveman("ok", "cloud.holdings.remove", why);
    expect(alert(p.container)).toBeNull();
    await click(button(p.container, "Remove from Cloud"));
    p.reread.resolve();
    await settle();
    expect(p.container.textContent).toContain("acme/widgets");
    expect(alert(p.container)).toBe(why);
  });

  test("Sync again that the runtime refuses still says why once the list is read again", async () => {
    const why = "Only the person this computer belongs to can sync it";
    const p = await heldByCaveman("paused", "cloud.profile.sync", why);
    await click(button(p.container, "Sync again"));
    p.reread.resolve();
    await settle();
    expect(alert(p.container)).toBe(why);
  });
});

describe("routes/settings/review-model", () => {
  describe("rulerAt", () => {
    it("spaces each tenfold evenly and clamps at both ends", () => {
      expect(rulerAt(1)).toBe(0);
      expect(rulerAt(10)).toBeCloseTo(1 / 3);
      expect(rulerAt(100)).toBeCloseTo(2 / 3);
      expect(rulerAt(1000)).toBe(1);
      expect(rulerAt(0)).toBe(0);
      expect(rulerAt(50_000)).toBe(1);
    });
  });

  describe("stopAt", () => {
    it("lands on the nearest stop, so a drag clicks through round numbers", () => {
      expect(stopAt(rulerAt(30))).toBe(30);
      expect(stopAt(rulerAt(33))).toBe(30);
      expect(stopAt(0)).toBe(1);
      expect(stopAt(1)).toBe(1000);
    });
    it("reaches every stop", () => {
      for (const stop of RULER_STOPS) expect(stopAt(rulerAt(stop))).toBe(stop);
    });
  });

  describe("stepStop", () => {
    it("moves one stop either way and holds at the ends", () => {
      expect(stepStop(30, 1)).toBe(40);
      expect(stepStop(30, -1)).toBe(25);
      expect(stepStop(35, 1)).toBe(40);
      expect(stepStop(35, -1)).toBe(30);
      expect(stepStop(1000, 1)).toBe(1000);
      expect(stepStop(1, -1)).toBe(1);
    });
  });

  describe("rulerLanes", () => {
    it("stacks marks that would touch and keeps far ones on the bottom lane", () => {
      expect(rulerLanes([0.1, 0.5, 0.9], 0.02)).toEqual([0, 0, 0]);
      expect(rulerLanes([0.5, 0.505, 0.51], 0.02)).toEqual([0, 1, 2]);
    });
    it("shares the bottom lane past the most lanes", () => {
      expect(rulerLanes([0.5, 0.5, 0.5, 0.5], 0.02, 3)).toEqual([0, 1, 2, 0]);
    });
  });

  describe("advancedSummary", () => {
    it("says every value in words and flags only the ones off their default", () => {
      expect(advancedSummary({})).toEqual([
        { text: "steps up once", changed: false },
        { text: "48 KB in one call", changed: false },
        { text: "20 ahead a day", changed: false },
        { text: "under 70% of a plan", changed: false },
        { text: "after 2 min quiet", changed: false },
      ]);
      const changed = advancedSummary({
        review_step_up: false,
        review_prewarm_daily: 5,
        review_single_pass_kb: 48,
      });
      expect(changed.map((p) => p.changed)).toEqual([true, false, true, false, false]);
      expect(changed[0]!.text).toBe("never steps up");
    });
  });
});

describe("routes/settings/secret-providers-model", () => {
  const app: SecretProviderInfo = {
    id: "work",
    kind: "one_password",
    label: "Work 1Password",
    supported: true,
    account: "my.1password.com",
  };
  const service: SecretProviderInfo = {
    id: "ci",
    kind: "one_password",
    label: "CI",
    supported: true,
    service_account: true,
    has_token: true,
  };

  test("a provider says how it signs in, never a token", () => {
    expect(providerLine(app)).toBe(
      "Through the 1Password app on this computer, account my.1password.com.",
    );
    expect(providerLine(service)).toContain("token is stored encrypted");
    expect(providerLine({ ...service, has_token: false })).toBe(
      "1Password service account. Add its token.",
    );
    expect(providerLine({ ...app, supported: false })).toContain("can't read");
  });

  test("a key or token row says where it reads from", () => {
    const cursor: SecretSlot = {
      target: { kind: "engine_env", instance_id: "cursor", name: "CURSOR_API_KEY" },
      label: "Cursor · CURSOR_API_KEY",
      group: "engine",
      has_value: false,
    };
    expect(slotLine(cursor, [app])).toBe("Not set.");
    expect(slotLine({ ...cursor, has_value: true }, [app])).toBe(
      "A pasted value is stored on this computer.",
    );
    expect(
      slotLine({ ...cursor, ref: { provider: "work", reference: "op://Dev/Cursor/key" } }, [app]),
    ).toBe("Read from Work 1Password when it is used.");
    expect(
      slotLine({ ...cursor, ref: { provider: "gone", reference: "op://Dev/Cursor/key" } }, [app]),
    ).toContain("was removed");
  });

  test("only 1Password reference syntax is offered to the runtime", () => {
    expect(referenceProblem("")).toBeNull();
    expect(referenceProblem("op://Dev/Cursor/credential")).toBeNull();
    expect(referenceProblem("op://Dev/Cursor/Section/credential")).toBeNull();
    expect(referenceProblem("sk-live-123")).toContain("op://vault/item/field");
    expect(referenceProblem("op://Dev/{{x}}/f")).not.toBeNull();
    expect(referenceProblem("op://Dev\n/Cursor/f")).not.toBeNull();
  });

  test("rows group engines before source control, each by label", () => {
    const slot = (label: string, group: SecretSlot["group"]): SecretSlot => ({
      target:
        group === "engine"
          ? { kind: "engine_env", instance_id: label, name: "K" }
          : { kind: "source_control", host: "github", field: "tokens", server_host: label },
      label,
      group,
      has_value: false,
    });
    const groups = groupSlots([
      slot("b", "source_control"),
      slot("z", "engine"),
      slot("a", "engine"),
    ]);
    expect(groups.map((g) => [g.title, g.slots.map((s) => s.label)])).toEqual([
      ["Engine keys", ["a", "z"]],
      ["Source control tokens", ["b"]],
    ]);
    expect(slotKey(groups[1]!.slots[0]!.target)).toBe("host:github:tokens:b");
  });
});

describe("routes/settings/secret-providers-outside", () => {
  // Settings > Secret providers in a window on a Cloud computer that keeps nothing of its person's (every engine there
  // says no_sign_in_here): the runtime refuses secret_provider.save and a secret_slot.set that points a setting at a
  // secret manager there, so the page offers neither. It says where 1Password is connected, and what an earlier
  // version connected there can still be checked, taken off a setting and removed. On a Mac every control is as it was.

  type View = Result<"secret_provider.list">;
  const OUTSIDE = [
    {
      id: "claude-agent",
      label: "Claude Agent",
      auth: { state: "signed_in", accounts: [], no_sign_in_here: true },
    },
  ] as unknown as EngineDescriptor[];
  const MAC = [
    { id: "claude-agent", label: "Claude Agent", auth: { state: "signed_in", accounts: [] } },
  ] as unknown as EngineDescriptor[];

  const github = {
    target: { kind: "source_control", host: "github", field: "tokens", server_host: "github.com" },
    label: "GitHub token · github.com",
    group: "source_control",
    has_value: false,
  } as const;
  const cursor = {
    target: { kind: "engine_env", instance_id: "cursor", name: "CURSOR_API_KEY" },
    label: "Cursor · CURSOR_API_KEY",
    group: "engine",
    has_value: true,
  } as const;
  const NONE: View = { providers: [], slots: [github, cursor] };
  /** As an earlier version left it: 1Password connected, and the GitHub token read from it. */
  const BEFORE: View = {
    providers: [
      {
        id: "work",
        kind: "one_password",
        label: "Work 1Password",
        supported: true,
        account: "my.1password.com",
      },
    ],
    slots: [{ ...github, ref: { provider: "work", reference: "op://Dev/GitHub/token" } }, cursor],
  };

  let page: Awaited<ReturnType<typeof mount>> | undefined;
  afterEach(async () => {
    await page?.unmount();
    page = undefined;
  });

  async function providersPage(engines: EngineDescriptor[], view: View) {
    const client = {
      on: () => () => undefined,
      call: async (method: string) => {
        if (method === "secret_provider.list") return view;
        throw new Error(`unexpected ${method}`);
      },
    };
    const value = {
      client,
      workspaces: [],
      projects: [],
      engines,
      settings: null,
      status: "connected",
      connection: 1,
    } as unknown as RuntimeContextValue;
    page = await mount(
      createElement(RuntimeFixture, { value, children: createElement(SecretProvidersSettings) }),
    );
    await settle();
    return page.container;
  }

  const labels = (el: HTMLElement) =>
    [...el.querySelectorAll("button")].map(
      (b) => b.getAttribute("aria-label") ?? b.textContent?.trim(),
    );

  test("on a Cloud computer that keeps nothing, Secret providers offers no way to connect 1Password or point a setting at it", async () => {
    expect(MANAGER_ELSEWHERE).toBe("Connect 1Password on your Mac (Settings > Secret providers).");
    const there = await providersPage(OUTSIDE, NONE);
    expect(there.textContent).toBe(`Secret managers${MANAGER_ELSEWHERE}`);
    expect(labels(there)).toEqual([]);
    expect(there.querySelectorAll("input, form")).toHaveLength(0);
  });

  test("what an earlier version connected there is still checked, taken off a setting and removed, and nothing new is pointed at it", async () => {
    const there = await providersPage(OUTSIDE, BEFORE);
    const text = there.textContent ?? "";
    expect(text).toContain(MANAGER_ELSEWHERE);
    expect(text).toContain("Work 1Password");
    expect(text).toContain("op://Dev/GitHub/token");
    // The engine key that reads from no secret manager has no row: nothing can be done with it here.
    expect(text).not.toContain("Cursor · CURSOR_API_KEY");
    // The sentence says where it is connected; no button here connects it (the labels below).
    expect(labels(there)).toEqual([
      "Read again",
      "Check",
      "Remove Work 1Password",
      "Stop reading GitHub token · github.com from 1Password",
    ]);
    expect(there.querySelectorAll("input, form")).toHaveLength(0);
  });

  test("a Mac keeps every control", async () => {
    const mac = await providersPage(MAC, BEFORE);
    const text = mac.textContent ?? "";
    expect(text).not.toContain(MANAGER_ELSEWHERE);
    expect(text).toContain("Keep keys and tokens in 1Password instead of pasting them here.");
    expect(text).toContain("Cursor · CURSOR_API_KEY");
    expect(labels(mac)).toEqual([
      "Read again",
      "Check",
      "Remove Work 1Password",
      "1Password app",
      "Service account",
      "Connect",
      "Use",
      "Stop reading GitHub token · github.com from 1Password",
    ]);
    expect(mac.querySelectorAll("form")).toHaveLength(2);
  });
});

describe("routes/settings/sections", () => {
  const ids = (query: string) => findSettings(query).map((s) => s.id);

  test("⌘K finds a Settings section by its name, its line or its keywords", () => {
    expect(ids("appearance")).toEqual(["appearance"]);
    // Words people type for a page whose name is different.
    expect(ids("theme")).toEqual(["appearance"]);
    expect(ids("api key")).toEqual(["models"]);
    expect(ids("shortcuts")).toEqual(["keyboard"]);
    expect(ids("spend")).toEqual(["usage"]);
    // The one way back to an archived chat besides its address.
    expect(ids("archived")).toEqual(["archived"]);
    // Where keys and tokens point at 1Password.
    expect(ids("1password")).toEqual(["secret-providers"]);
    expect(ids("restore chat")).toEqual(["archived"]);
    // Where a team's unattended agents are set up: the Platform's pages, linked from Account.
    expect(ids("service account")).toEqual(["account"]);
    expect(ids("code policy")).toEqual(["account"]);
    // Each repo's Cloud setup, the way Codex names it.
    expect(ids("cloud environment")).toEqual(["environments"]);
    expect(ids("snapshot")).toEqual(["environments"]);
    // The pull request guide's depth and writer.
    expect(ids("tldr")).toEqual(["review"]);
    // Agents Caveman Code did not launch, which operate it over MCP: by the page's name, its old one, the verb, or the agent.
    expect(ids("caveman mcp")).toEqual(["caveman-mcp"]);
    expect(ids("outside agents")).toEqual(["caveman-mcp"]);
    expect(ids("connect grok")).toEqual(["caveman-mcp"]);
    expect(ids("mcp server")).toEqual(["caveman-mcp"]);
    expect(ids("claude code operate")).toEqual(["caveman-mcp"]);
    expect(ids("install vs code")).toEqual(["caveman-mcp"]);
    // Agents using this Mac's apps: by the page's name and the macOS permissions it takes.
    expect(ids("computer use")).toEqual(["computer-use"]);
    expect(ids("accessibility")).toEqual(["computer-use"]);
    expect(ids("screen recording")).toEqual(["computer-use"]);
    // What the runtime's messages send people to: "(Settings, Devices)" and "(Settings, Remote control)".
    expect(ids("devices")).toEqual(["devices"]);
    expect(ids("remote control")).toEqual(["devices"]);
    // Nothing typed: no Settings rows, so the empty list stays short.
    expect(ids("")).toEqual([]);
    expect(ids("   ")).toEqual([]);
  });

  test("section ids are unique, and every one is a page Settings draws", async () => {
    const all = SETTINGS_SECTIONS.flatMap((g) => g.sections.map((s) => s.id));
    expect(new Set(all).size).toBe(all.length);
    expect(all).toHaveLength(21);
  });

  test("the nav opens on the app's own basics with no heading, then one heading per group", () => {
    expect(SETTINGS_SECTIONS.map((g) => g.label)).toEqual(["", "You", "Agents", "Code", "Cloud"]);
    expect(SETTINGS_SECTIONS[0].sections.map((s) => s.id)).toEqual([
      "general",
      "appearance",
      "keyboard",
      "computer-use",
      "reports",
    ]);
    // No group is a dump: the old Work held twelve.
    for (const g of SETTINGS_SECTIONS) expect(g.sections.length).toBeLessThanOrEqual(7);
  });

  test("an old section id lands where it moved, an unknown one on General, a real one stays", () => {
    expect(settingsRedirect("engines")).toBe("/settings/models");
    expect(settingsRedirect("spaces")).toBe("/plugins/yours");
    expect(settingsRedirect("outside-agents")).toBe("/settings/caveman-mcp");
    // What Caveman holds is under Account now, opened.
    expect(settingsRedirect("cloud")).toBe("/settings/account#held");
    expect(ids("held by caveman")).toEqual(["account"]);
    expect(ids("who read")).toEqual(["account"]);
    expect(settingsRedirect("cloud-console")).toBe("/settings/account");
    expect(settingsRedirect("remote")).toBe("/settings/devices");
    // It used to draw General under /settings/nonexistent, with no section lit in the nav.
    expect(settingsRedirect("nonexistent")).toBe("/settings/general");
    expect(settingsRedirect("constructor")).toBe("/settings/general");
    expect(settingsRedirect("appearance")).toBeNull();
    expect(settingsRedirect("general")).toBeNull();
  });

  test("in Cloud where nothing of its person's is kept, the sections with their own settings say a change stays there", () => {
    const note =
      "Changes here stay in Cloud. Change a setting on your Mac to change it everywhere.";
    const all = SETTINGS_SECTIONS.flatMap((g) => g.sections.map((s) => s.id as string));
    // The person's settings, which a Mac sends to every computer of theirs: the look, new chats, the Chiefs' limits, agents, reviews, memory.
    expect(all.filter((id) => holdsHere(id, true) !== null)).toEqual([
      "general",
      "appearance",
      "keyboard",
      "chief",
      "agents",
      "memory",
      "review",
    ]);
    for (const id of ["general", "appearance", "keyboard", "chief", "agents", "review", "memory"])
      expect(holdsHere(id, true)).toBe(note);
    // A Mac, or Cloud that syncs: nothing to say.
    expect(all.filter((id) => holdsHere(id, false) !== null)).toEqual([]);
  });

  test("a browser window lists Cloud's own pages, and a computer's pages only while it uses one, under whose they are", () => {
    const ids = (
      home?: Parameters<typeof settingsGroups>[0],
    ): ReadonlyArray<readonly [string, ReadonlyArray<string>]> =>
      settingsGroups(home).map((g) => [g.label, g.sections.map((s) => s.id)] as const);
    // The app: every page, as grouped.
    expect(ids().map(([label]) => label)).toEqual(["", "You", "Agents", "Code", "Cloud"]);
    expect(settingsHome()).toBe("/settings/general");
    // No computer behind the window: only what Cloud alone answers, and Settings opens on one of them.
    expect(ids(null)).toEqual([["You", ["account", "plan", "models", "computers"]]]);
    expect(settingsHome(null)).toBe("/settings/computers");
    expect(settingsRedirect("general", null)).toBe("/settings/computers");
    expect(settingsRedirect("models", null)).toBeNull();
    expect(settingsRedirect("nonexistent", null)).toBe("/settings/computers");
    expect(settingsRedirect("cloud", null)).toBe("/settings/account#held");
    // A Mac of theirs behind it: its pages are there, under its name; Cloud says "In Cloud".
    const studio = ids({ kind: "mac", name: "Studio" });
    expect(studio.map(([label]) => label)).toEqual(["You", "On Studio"]);
    expect(studio[1]![1]).toContain("general");
    expect(studio[1]![1]).not.toContain("computers");
    expect(new Set(studio.flatMap(([, list]) => list)).size).toBe(
      SETTINGS_SECTIONS.reduce((n, g) => n + g.sections.length, 0),
    );
    expect(ids({ kind: "cloud", name: "Cloud" })[1]![0]).toBe("In Cloud");
    expect(settingsRedirect("general", { kind: "mac", name: "Studio" })).toBeNull();
    expect(settingsHome({ kind: "mac", name: "Studio" })).toBe("/settings/computers");
  });
});

describe("routes/settings/usage", () => {
  const engines = [
    { id: "claude-agent", label: "Claude Agent" },
    { id: "codex", label: "Codex" },
  ];

  test("Usage names an engine row by the engine's label, not its id", () => {
    // As spend.summary answers by engine after a Codex turn on a compact plan: key and label are both "codex".
    expect(usageRowLabel({ key: "codex", label: "codex" }, "engine", engines)).toBe("Codex");
    expect(usageRowLabel({ key: "claude-agent", label: "claude-agent" }, "engine", engines)).toBe(
      "Claude Agent",
    );
    // Buckets the runtime already names, and engines this client does not know, stay as reported.
    expect(usageRowLabel({ key: "chief", label: "Chief" }, "engine", engines)).toBe("Chief");
    expect(usageRowLabel({ key: "acp:gemini", label: "acp:gemini" }, "engine", engines)).toBe(
      "acp:gemini",
    );
    // Other groupings are the runtime's own words (workspace titles, model ids, days).
    expect(usageRowLabel({ key: "codex", label: "codex" }, "model", engines)).toBe("codex");
  });

  test("Usage labels web searches: counted once (in their column), estimated on an own key, billed on credits", () => {
    // The count is the Web searches column's, not said again in the name.
    const web = { key: "web", label: "Web search", web_searches: 12 };
    const workspace = { key: "ws-1", label: "Fix the parser", web_searches: 1 };
    expect(usageRowLabel(web, "engine", engines)).toBe("Web search");
    expect(usageRowLabel(workspace, "workspace", engines)).toBe("Fix the parser");
    expect(basisOf({ basis: "list_price", bucket: "web" }).label).toBe("Estimated");
    expect(basisOf({ basis: "billed", bucket: "web" }).label).toBe("Billed");
    expect(basisOf({ basis: "list_price" }).label).toBe("List price");
  });
});

describe("routes/settings/web-search-keys", () => {
  // Settings > Models & keys > Web search, rendered as the person sees it.
  const runtime = {
    client: null,
    settings: null,
    engines: [],
    workspaces: [],
    refresh: async () => undefined,
  } as unknown as RuntimeContextValue;
  const row = (status: Parameters<typeof WebKeyRow>[0]["status"], provider = WEB_PROVIDERS[0]!) =>
    renderToStaticMarkup(
      createElement(
        RuntimeContext.Provider,
        { value: runtime },
        createElement(WebKeyRow, {
          provider,
          status,
          onChange: () => undefined,
          onError: () => undefined,
        }),
      ),
    );

  test("a kept key its provider refused at search or read time says so", () => {
    expect(row({ id: "brave", configured: true, hint: "...abcd", refused: true })).toContain(
      "Brave Search refused this key at its last search. Remove it and add a new one.",
    );
    expect(row({ id: "brave", configured: true, hint: "...abcd" })).not.toContain(
      "refused this key",
    );
    const firecrawl = WEB_PROVIDERS.find((p) => p.id === "firecrawl")!;
    expect(
      row({ id: "firecrawl", configured: true, hint: "...abcd", refused: true }, firecrawl),
    ).toContain("Firecrawl refused this key at its last read. Remove it and add a new one.");
  });

  const card = (props: Partial<Parameters<typeof WebSearchCard>[0]>) =>
    renderToStaticMarkup(
      createElement(
        MemoryRouter,
        null,
        createElement(
          RuntimeContext.Provider,
          { value: runtime },
          createElement(WebSearchCard, {
            keys: null,
            loadError: null,
            error: null,
            onChange: () => undefined,
            onError: () => undefined,
            ...props,
          }),
        ),
      ),
    );
  const none = {
    providers: WEB_PROVIDERS.map((p) => ({ id: p.id, configured: false })),
    credits: true,
  };

  test("each Get a key link names its provider, and a note is announced when it appears", () => {
    const html = card({ keys: none });
    for (const p of WEB_PROVIDERS)
      expect(html).toContain(`aria-label="Get a ${p.label} key (opens in a new tab)"`);
    expect(html.match(/role="status" aria-live="polite"/g)).toHaveLength(WEB_PROVIDERS.length);
  });

  test("says so when the runtime could not answer, instead of showing nothing", () => {
    expect(card({ loadError: "The runtime is not answering." })).toContain(
      "Could not read the web search settings: The runtime is not answering.",
    );
    expect(card({})).toBe("");
  });

  test("on a Cloud computer that keeps nothing of its person's the card has no key field: it says where a key is added, and a key kept from before can only be removed", () => {
    expect(WEB_KEYS_ELSEWHERE).toBe(
      "Web search in Cloud runs on Caveman credits. Add your own key on your Mac (Settings > Models & keys).",
    );
    const there = card({ keys: none, outside: true });
    expect(there.replaceAll("&gt;", ">").replaceAll("&amp;", "&")).toContain(WEB_KEYS_ELSEWHERE);
    expect(there).toContain("Caveman credits");
    expect(there).not.toContain("stored encrypted on this computer");
    // The runtime refuses web.keys.set there: no field, no Add, no link to get a key.
    expect(there).not.toContain("<input");
    expect(there).not.toContain("<form");
    expect(there).not.toContain("Get a key");
    for (const p of WEB_PROVIDERS) expect(there).not.toContain(p.label);

    const kept = card({
      keys: {
        ...none,
        providers: [{ id: "brave", configured: true, hint: "...abcd" }, ...none.providers.slice(1)],
      },
      outside: true,
    });
    expect(kept).toContain("...abcd");
    expect(kept).toContain('aria-label="Remove the Brave Search key"');
    expect(kept).not.toContain("<input");
    expect(kept).not.toContain("Perplexity");

    // A Mac keeps every field.
    const mac = card({ keys: none });
    expect(mac).not.toContain(WEB_KEYS_ELSEWHERE);
    expect(mac.match(/<input/g)).toHaveLength(WEB_PROVIDERS.length);
  });

  test("a company's own Cloud that sells no credits shows no credits row and says searches run on your own key", () => {
    const offered = card({ keys: none });
    expect(offered).toContain("Caveman credits");
    expect(offered).toContain("Search runs on Caveman credits, at cost");
    const own = card({ keys: { ...none, credits: false }, credits: false });
    expect(own).not.toContain("Caveman credits");
    expect(own).toContain("on a key of your own");
  });

  test("a Firecrawl key alone leaves search on credits: it reads pages, it never searches", () => {
    const firecrawlOnly = {
      ...none,
      providers: none.providers.map((p) =>
        p.id === "firecrawl" ? { ...p, configured: true, hint: "...abcd" } : p,
      ),
    };
    expect(card({ keys: firecrawlOnly })).toContain("Searches run on your credits, at cost.");
    const braveToo = {
      ...none,
      providers: firecrawlOnly.providers.map((p) =>
        p.id === "brave" ? { ...p, configured: true, hint: "...wxyz" } : p,
      ),
    };
    expect(card({ keys: braveToo })).toContain("Used when none of your keys answers.");
  });

  test("the Firecrawl row says whether Firecrawl Local reads pages here, and how to install it when it doesn't", () => {
    const html = (firecrawl_local: boolean | undefined) =>
      card({
        keys: { ...none, ...(firecrawl_local === undefined ? {} : { firecrawl_local }) },
      }).replaceAll("&#x27;", "'");
    expect(html(true)).toContain(firecrawlLine(true));
    expect(firecrawlLine(true)).toContain("Firecrawl Local reads pages on this computer");
    expect(html(false)).toContain("cargo install firecrawl-local");
    // An older runtime that does not say: the line about the key.
    expect(html(undefined)).toContain(WEB_PROVIDERS.find((p) => p.id === "firecrawl")!.line);
  });
});
