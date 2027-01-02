import { parseAutomation } from "../../../../../packages/automations/src/index.ts";
import { PublishOfferView } from "../../components/pane/PublishOffer.tsx";
import { THIS_COMPUTER, thisComputer } from "../../lib/platform.ts";
import { RuntimeContext, RuntimeFixture, type RuntimeContextValue } from "../../state/runtime.tsx";
import { CONSOLE_PAGES, CloudConsoleView } from "../settings/CloudConsole.tsx";
import {
  AgentCardView,
  AgentsView,
  PublishView,
  type AgentsViewProps,
  type CloudReach,
} from "./Agents.tsx";
import {
  ApprovalRow,
  Approvals,
  CloudGates,
  CloudPanelView,
  GateCard,
  HookSecretsView,
  hookTitle,
} from "./CloudParts.tsx";
import { savedBuffers } from "./FileTab.tsx";
import { Notices, useActions } from "./actions.tsx";
import { deployView, readCloudRun, unlistedView, unreadView } from "./cloud.ts";
import { LIST, patch, refresh, remember, type AgentFile } from "./data.ts";
import {
  BLANK_DRAFT,
  blankText,
  daysWord,
  draftText,
  endsWord,
  everyWord,
  githubWord,
  modelWord,
  nextAt,
  presetOf,
  presetSchedule,
  readForm,
  scheduleAs,
  scheduleKindOf,
  scheduleWord,
  setBudget,
  setDescription,
  setGitHub,
  setHost,
  setPrompt,
  setSchedule,
  setStepKey,
  setWebhook,
  type Form,
  type NewDraft,
  type Schedule,
  whenWord,
} from "./draft.ts";
import {
  LOCAL_ZONE,
  NO_FILTER,
  SCHEMA_LINE,
  agentRunWord,
  agentsUsed,
  ago,
  attemptModel,
  attemptsNote,
  awaitingAllow,
  budgetUsd,
  canRun,
  conditionParts,
  countsWord,
  deleteWords,
  deliveryView,
  duration,
  fileRef,
  filterAutomations,
  filterTemplates,
  headerFacts,
  inputsWord,
  lastRunView,
  legacyCanBeFile,
  legacyToYaml,
  leverView,
  leversOf,
  liveAttempt,
  modelView,
  money,
  needsForm,
  nextRunWord,
  offsetOf,
  onCloudSchedule,
  problemsOf,
  problemsWord,
  renamedWords,
  runHeading,
  runWho,
  scheduleZoneOf,
  slug,
  spendWord,
  startedBy,
  stepCards,
  stripCells,
  stripLabel,
  subjectFrom,
  subjectLine,
  subjectView,
  subline,
  templateTabs,
  threadOf,
  triggerMark,
  triggerSummary,
  triggerText,
  triggerWord,
  triggersOff,
  type Automation,
  type RunRecord,
  type RunSummary,
  withSchemaLine,
  zoneWord,
} from "./model.ts";
import {
  dedupeChanged,
  dedupeDraft,
  dedupeWords,
  emptyFilter,
  filterDrafts,
  filterWords,
  filtersChanged,
  parseDedupe,
  parseFilters,
  type Filter,
  windowWords,
} from "./webhook-rules.ts";
import {
  type AutomationExplanation,
  type AutomationTemplateSummary,
} from "@caveman-app/session-protocol";
import { CallTimeout, DEFAULT_TIMEOUT_MS, type Client } from "@caveman-app/session-protocol/client";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, test, vi } from "vitest";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("routes/automations/FileTab", () => {
  // The File tab's open files after ⌘S's write answers. The editor stays editable during the write.
  describe("the File tab after a save", () => {
    const path = ".caveman/automations/nightly.yaml";
    const onDisk = `${SCHEMA_LINE}\nname: nightly\n`;
    const sent = `${onDisk}schedule: daily\n`;

    it("keeps what was typed while the write was in flight, still unsaved", () => {
      const typed = `${sent}timezone: Europe/Amsterdam\n`;
      const after = savedBuffers({ [path]: { saved: onDisk, text: typed } }, path, sent, sent);
      expect(after[path]).toEqual({ saved: sent, text: typed });
    });

    it("is clean when nothing was typed meanwhile, and shows the file as written, its schema line too", () => {
      const bare = "name: nightly\n";
      const after = savedBuffers(
        { [path]: { saved: "", text: bare } },
        path,
        bare,
        `${SCHEMA_LINE}\n${bare}`,
      );
      expect(after[path]).toEqual({
        saved: `${SCHEMA_LINE}\n${bare}`,
        text: `${SCHEMA_LINE}\n${bare}`,
      });
    });

    it("leaves the other open files as they are", () => {
      const agent = { saved: "a\n", text: "a\nb\n" };
      expect(
        savedBuffers(
          { [path]: { saved: onDisk, text: sent }, "agents/x.md": agent },
          path,
          sent,
          sent,
        )["agents/x.md"],
      ).toBe(agent);
    });
  });
});

describe("routes/automations/actions", () => {
  // What a row's menu and an automation's page do, through the real useActions() over a scripted runtime.

  type Call = { method: string; params: Record<string, unknown> };
  type Answer = (method: string, params: Record<string, unknown>) => unknown;

  /** `deadlines`: each call is held to its deadline as the real client holds it (DEFAULT_TIMEOUT_MS unless it names one). */
  function runtimeWith(
    answer: Answer | null,
    world: { projects?: ReadonlyArray<{ id: string; path: string }>; deadlines?: boolean } = {},
  ) {
    const calls: Call[] = [];
    const client =
      answer &&
      ({
        call: async (
          method: string,
          params: Record<string, unknown>,
          options?: { timeoutMs?: number },
        ) => {
          calls.push({ method, params });
          if (!world.deadlines) return answer(method, params);
          const timeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
          return new Promise((resolve, reject) => {
            const timer = setTimeout(
              () => reject(new CallTimeout(method as never, timeoutMs)),
              timeoutMs,
            );
            Promise.resolve()
              .then(() => answer(method, params))
              .then(resolve, reject)
              .finally(() => clearTimeout(timer));
          });
        },
        on: () => () => undefined,
      } as unknown as RuntimeContextValue["client"]);
    let actions: ReturnType<typeof useActions> | undefined;
    const Probe = () => {
      actions = useActions();
      return null;
    };
    const value = {
      status: "connected",
      client,
      projects: world.projects ?? [],
      engines: [],
      settings: null,
      workspaces: [],
      adopt: () => undefined,
    } as unknown as RuntimeContextValue;
    renderToStaticMarkup(
      createElement(
        MemoryRouter,
        null,
        createElement(RuntimeFixture, { value, children: createElement(Probe) }),
      ),
    );
    return { actions: actions!, calls, client };
  }

  const notice = () => renderToStaticMarkup(createElement(Notices));
  /** What the list shows now. */
  const listed = (): ReadonlyArray<string> => {
    let seen: ReadonlyArray<Automation> = [];
    patch<ReadonlyArray<Automation>>(LIST, (v) => ((seen = v), v));
    return seen.map((a) => a.id);
  };
  const NAME = /^(?!.*__)[a-z][a-z0-9_-]{0,39}$/;

  describe("Duplicate", () => {
    const file = (name: string) =>
      ({
        id: `file:p1:project:${name}`,
        path: `.caveman/automations/${name}.yaml`,
        project_id: "p1",
        source: "file",
        scope: "project",
        title: name,
        enabled: true,
      }) as unknown as Automation;
    const answer: Answer = (method, params) => {
      if (method === "automation.file_read")
        return { text: "version: 1\nsteps:\n  run:\n    prompt: hi\n" };
      if (method === "automation.create") {
        const { name } = params.from as { name: string };
        return { automation: file(name), written: [`.caveman/automations/${name}.yaml`] };
      }
      if (method === "automation.list") return { automations: [] };
      return {};
    };
    const createdName = (calls: ReadonlyArray<Call>) =>
      (
        calls.find((c) => c.method === "automation.create")?.params.from as
          | { name?: string }
          | undefined
      )?.name;

    // The free-name search is synchronous: had it no end, the test worker would hang instead of failing, as the window did.
    const realHas = Set.prototype.has;
    let lookups = 0;
    beforeEach(() => {
      lookups = 0;
      // oxlint-disable-next-line no-extend-native -- counts the free-name lookups; afterEach puts the real one back.
      Set.prototype.has = function (this: Set<unknown>, v: unknown) {
        if (typeof v === "string" && /^(review|label)-/.test(v) && ++lookups > 10_000)
          throw new Error(`no free name after ${lookups} tries (last: ${v})`);
        return realHas.call(this, v);
      };
    });
    afterEach(() => {
      // oxlint-disable-next-line no-extend-native -- puts the real one back.
      Set.prototype.has = realHas;
    });

    it("a 40-character name (New automation's slug of a long title) gets a copy under a free name", async () => {
      const a = file("review-every-new-pull-request-for-securi");
      const { actions, calls } = runtimeWith(answer);
      await actions.duplicate(a, [a]);
      expect(notice()).not.toContain("Couldn&#x27;t duplicate");
      const name = createdName(calls);
      expect(name).toBe("review-every-new-pull-request-for-s-copy");
      expect(name).toMatch(NAME);
    });

    it("a 37-character name duplicates twice into two different copies", async () => {
      const a = file("label-new-issues-by-area-and-priority");
      const first = runtimeWith(answer);
      await first.actions.duplicate(a, [a]);
      const one = createdName(first.calls)!;
      const second = runtimeWith(answer);
      await second.actions.duplicate(a, [a, file(one)]);
      expect(notice()).not.toContain("Couldn&#x27;t duplicate");
      const two = createdName(second.calls)!;
      expect([one, two]).toEqual([
        "label-new-issues-by-area-and-priori-copy",
        "label-new-issues-by-area-and-prio-copy-2",
      ]);
      for (const n of [one, two]) expect(n).toMatch(NAME);
    });

    it("a short name keeps its whole name before -copy", async () => {
      const a = file("triage");
      const { actions, calls } = runtimeWith(answer);
      await actions.duplicate(a, [a, file("triage-copy")]);
      expect(createdName(calls)).toBe("triage-copy-2");
    });
  });

  describe("Delete", () => {
    const digest = {
      id: "task-digest",
      title: "Daily digest",
      enabled: true,
      project_id: "p1",
    } as unknown as Automation;
    const other = {
      id: "task-other",
      title: "Other",
      enabled: true,
      project_id: "p1",
    } as unknown as Automation;
    beforeEach(() => remember<ReadonlyArray<Automation>>(LIST, [digest, other]));

    it("the runtime refuses: the automation stays in the list, and the page is told it is still there", async () => {
      const { actions } = runtimeWith((method) => {
        if (method === "automation.delete")
          throw {
            error: {
              code: "invalid_state",
              message: ".caveman/automations/digest.yaml could not be deleted: EACCES.",
            },
          };
        if (method === "automation.list") return new Promise(() => undefined);
        return {};
      });
      const deleted = await actions.remove(digest);
      expect(notice()).toContain("Couldn&#x27;t delete Daily digest");
      expect(listed()).toEqual(["task-digest", "task-other"]);
      expect(deleted).toBe(false);
    });

    it("no runtime to ask: the automation stays in the list", async () => {
      const { actions } = runtimeWith(null);
      const deleted = await actions.remove(digest);
      expect(notice()).toContain("Not connected to a runtime.");
      expect(listed()).toEqual(["task-digest", "task-other"]);
      expect(deleted).toBe(false);
    });

    it("the runtime deletes it: it leaves the list", async () => {
      const { actions, calls } = runtimeWith((method) =>
        method === "automation.list" ? new Promise(() => undefined) : {},
      );
      const deleted = await actions.remove(digest);
      expect(calls.map((c) => c.method)).toEqual(["automation.delete", "automation.list"]);
      expect(listed()).toEqual(["task-other"]);
      expect(deleted).toBe(true);
    });
  });

  describe("The on switch", () => {
    const digest = {
      id: "task-digest",
      title: "Daily digest",
      enabled: true,
      project_id: "p1",
    } as unknown as Automation;

    it("a list read that starts while the switch's write is out never flips it back", async () => {
      remember<ReadonlyArray<Automation>>(LIST, [digest]);
      let held = [digest];
      let applied!: () => void;
      const reads: Array<() => void> = [];
      const { actions, client } = runtimeWith((method) => {
        if (method === "automation.set_enabled")
          return new Promise(
            (resolve) => (applied = () => ((held = [{ ...digest, enabled: false }]), resolve({}))),
          );
        if (method !== "automation.list") return {};
        const automations = held;
        return new Promise((resolve) => reads.push(() => resolve({ automations })));
      });
      const toggling = actions.setEnabled(digest, false);
      // A list read (a poll, another page mounting) reaches the runtime before the write does.
      refresh(client, LIST);
      applied();
      await toggling;
      for (const answer of reads) answer();
      await new Promise((resolve) => setTimeout(resolve, 0));
      let shown: ReadonlyArray<Automation> = [];
      patch<ReadonlyArray<Automation>>(LIST, (v) => ((shown = v), v));
      expect(shown.map((a) => [a.id, a.enabled])).toEqual([["task-digest", false]]);
    });
  });

  describe("Save as file", () => {
    const app = {
      id: "task-standup",
      source: "app",
      title: "Standup summary",
      prompt: "Summarise the notes.",
      enabled: true,
      trigger: { type: "daily", time: "09:00" },
      project_id: "p1",
    } as unknown as Automation;
    const saving = (errors: number) =>
      runtimeWith((method, params) => {
        if (method === "automation.create") {
          const { name } = params.from as { name: string };
          const path = `.caveman/local/automations/${name}.yaml`;
          return {
            automation: {
              id: `file:p1:me:${name}`,
              source: "file",
              scope: "me",
              path,
              title: name,
              diagnostics: errors,
              errors,
            },
            written: [path],
          };
        }
        if (method === "automation.list") return new Promise(() => undefined);
        return {};
      });

    it("the new file loads: the app's copy turns off, so nothing runs twice", async () => {
      const { actions, calls } = saving(0);
      await actions.saveAsFile(app);
      expect(calls.find((c) => c.method === "automation.set_enabled")?.params).toMatchObject({
        id: "task-standup",
        enabled: false,
      });
    });

    it("the new file has errors: the app's copy stays on, so the schedule keeps running", async () => {
      const { actions, calls } = saving(1);
      await actions.saveAsFile(app);
      expect(calls.map((c) => c.method)).not.toContain("automation.set_enabled");
      expect(notice()).toContain("the app&#x27;s copy stays on");
    });
  });

  describe("Commit and open PR", () => {
    // A repository whose commit hooks (husky, lint-staged, tsc) take six minutes: the runtime gives a commit ten.
    const HOOKS_MS = 6 * 60_000;
    const nightly = {
      id: "file:p1:project:nightly",
      path: ".caveman/automations/nightly.yaml",
      project_id: "p1",
      source: "file",
      scope: "project",
      title: "Nightly",
      enabled: true,
    } as unknown as Automation;
    const answer: Answer = (method) => {
      if (method === "automation.explain") return { explanation: null };
      if (method === "agent.types") return { types: [] };
      if (method === "automation.file_read")
        return { text: "version: 1\nsteps:\n  run:\n    prompt: hi\n" };
      if (method === "workspace.create") return { id: "w1", branch: "caveman/automation-nightly" };
      if (method === "git.commit")
        return new Promise((resolve) =>
          setTimeout(() => resolve({ sha: "0123456789abcdef" }), HOOKS_MS),
        );
      if (method === "git.push")
        return { branch: "caveman/automation-nightly", sha: "0123456789abcdef" };
      if (method === "git.pr")
        return { number: 7, url: "https://github.com/acme/app/pull/7", state: "open" };
      return {};
    };
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it("a commit whose hooks take six minutes still pushes and opens the pull request", async () => {
      const { actions, calls } = runtimeWith(answer, {
        projects: [{ id: "p1", path: "/repo" }],
        deadlines: true,
      });
      const opening = actions.openPr(nightly);
      await vi.advanceTimersByTimeAsync(DEFAULT_TIMEOUT_MS);
      expect(notice()).not.toContain("Couldn&#x27;t open a pull request");
      await vi.advanceTimersByTimeAsync(HOOKS_MS - DEFAULT_TIMEOUT_MS);
      expect(await opening).toBe("https://github.com/acme/app/pull/7");
      expect(notice()).toContain("Opened pull request #7.");
      expect(calls.map((c) => c.method).slice(-3)).toEqual(["git.commit", "git.push", "git.pr"]);
    });
  });
});

describe("routes/automations/cloud-parts", () => {
  // Every new Cloud state on the Automations pages, the Inbox, a chat's box and Settings, rendered as the person sees it.
  const NOW = Date.parse("2026-10-21T12:00:00Z");
  const runtime = {
    client: null,
    settings: null,
    engines: [],
    workspaces: [],
    projects: [],
    refresh: async () => undefined,
  } as unknown as RuntimeContextValue;
  const html = (el: ReactElement) =>
    renderToStaticMarkup(
      createElement(
        MemoryRouter,
        null,
        createElement(RuntimeContext.Provider, { value: runtime }, el),
      ),
    );
  const noop = () => undefined;

  describe("the Deploy panel", () => {
    const panel = (props: Partial<Parameters<typeof CloudPanelView>[0]>) =>
      html(
        createElement(CloudPanelView, {
          view: deployView(undefined, NOW),
          unavailable: false,
          error: null,
          consoleHref: null,
          ...props,
        }),
      );

    it("loading: a placeholder while Cloud's copy is read", () => {
      const out = panel({ view: null });
      expect(out).toContain('aria-label="Reading Cloud&#x27;s copy"');
      expect(out).not.toContain("Not on Cloud yet");
    });

    it("empty: not deployed yet, with what Deploy does", () => {
      const out = panel({});
      expect(out).toContain("Not on Cloud yet");
      expect(out).toContain("Deploy sends this file and the agents it names.");
      expect(out).not.toContain("Open in Platform");
    });

    it("deployed: its revision and the way to its console page", () => {
      const out = panel({
        view: deployView(
          {
            id: "auto_1",
            name: "x",
            repo: "a/b",
            revision_id: "sha256:4be1c09d7a33",
            state: "active",
            applied_at: "2026-10-21T11:00:00Z",
            from_here: true,
          },
          NOW,
        ),
        consoleHref: "https://app.caveman.so/code-automations/auto_1",
      });
      expect(out).toContain("On Cloud");
      expect(out).toContain("Revision 4be1c09, deployed from here 1h ago.");
      expect(out).toContain('href="https://app.caveman.so/code-automations/auto_1"');
      expect(out).toContain("Open in Platform");
    });

    it("pending approval: says so, and lists what it may now do, wider rows marked", () => {
      const view = deployView(
        {
          id: "auto_1",
          name: "x",
          revision_id: "rev_2",
          state: "pending_approval",
          authority_diff: {
            widens: true,
            changes: [
              {
                key: "on.slack",
                change: "added",
                before: null,
                after: "mention in #eng",
                widens: true,
              },
              { key: "budget", change: "changed", before: "$6", after: "$4", widens: false },
            ],
          },
        },
        NOW,
      );
      const out = panel({ view, consoleHref: "https://app.caveman.so/code-automations/auto_1" });
      expect(out).toContain("Waiting for approval");
      expect(out).toContain("What changed in what it may do, against the version Cloud runs now");
      expect(out).toContain("Trigger: slack");
      expect(out).toContain("mention in #eng");
      expect(out.match(/>Wider</g)).toHaveLength(1);
      expect(out.indexOf("Trigger: slack")).toBeLessThan(out.indexOf("Budget"));
    });

    it("error: Cloud's copy could not be read, so it says so instead of 'not deployed'", () => {
      const out = panel({ view: unreadView("Caveman needs you to sign in again.") });
      expect(out).toContain("Can&#x27;t see Cloud&#x27;s copy");
      expect(out).toContain(
        "Caveman needs you to sign in again. Deploy still works once Cloud answers.",
      );
      expect(out).not.toContain("Not on Cloud yet");
      expect(panel({ error: "Couldn't read it." })).toContain('role="alert"');
    });

    it("a runtime that can't list Cloud's automations: says a merge applies it and Deploy sends it now", () => {
      const out = panel({ view: unlistedView("main") });
      expect(out).toContain("Runs on Cloud");
      expect(out).toContain(
        "Cloud takes it in when it reaches main. Deploy sends it now and shows what Cloud did with it.",
      );
      expect(out).not.toContain("Not on Cloud yet");
    });

    it("an older runtime: says to update, offers nothing", () => {
      const out = panel({ unavailable: true });
      expect(out).toContain("can&#x27;t deploy to Cloud yet");
      expect(out).not.toContain("Not on Cloud yet");
    });
  });

  describe("a new webhook's one-time URL and secret", () => {
    const hook = {
      automation: "intake",
      url: "https://app.caveman.so/api/v1/code/hooks/hk_01jabcdefghijklmnopqrstuvw",
      secret: "one-time-secret",
    };

    it("shows the URL and the secret in full, each with its own Copy, and how a sender signs", () => {
      const out = html(createElement(HookSecretsView, { hooks: [hook] }));
      expect(out).toContain(hook.url);
      expect(out).toContain(hook.secret);
      expect(out).toContain('aria-label="Copy the url"');
      expect(out).toContain('aria-label="Copy the secret"');
      expect(out.match(/>Copy</g)).toHaveLength(2);
      expect(out).toContain("X-Caveman-Signature: sha256=");
      expect(out).toContain("X-Caveman-Delivery");
      // One webhook: the dialog's title names it, so the rows don't repeat the name.
      expect(hookTitle([hook])).toBe("intake's webhook");
      expect(out).not.toContain(">intake<");
    });

    it("several at once: each under its automation's name", () => {
      const two = [
        hook,
        {
          automation: "billing-hook",
          url: "https://app.caveman.so/api/v1/code/hooks/hk_2",
          secret: "second-secret",
        },
      ];
      const out = html(createElement(HookSecretsView, { hooks: two }));
      expect(out).toContain(">intake<");
      expect(out).toContain(">billing-hook<");
      expect(out).toContain("second-secret");
      expect(out.match(/>Copy</g)).toHaveLength(4);
      expect(hookTitle(two)).toBe("2 new webhooks");
    });
  });

  describe("Cloud's gates from Cloud's real run rows (status waiting, requires_action)", () => {
    // A run row as automation.cloud_runs answers it once the run's session waits at an approve: step.
    const waiting = readCloudRun({
      id: "0193a1b2-7c3d-7e4f-8a9b-0c1d2e3f4a5b",
      automation_id: "aut_1",
      revision_id: "rev_1",
      trigger: "github.issues.labeled",
      status: "waiting",
      outcome: null,
      session_id: "ses_1",
      cost_usd: 0.12,
      started_at: "2026-10-21T11:30:00Z",
      finished_at: null,
      name: "issue-to-pr",
      repo: "acme/api",
      requires_action: {
        ask_id: "automation:0193a1b2-7c3d-7e4f-8a9b-0c1d2e3f4a5b:implement",
        kind: "approval",
        step: "implement",
        by: "owner",
      },
    });
    const running = readCloudRun({
      ...{
        id: "r2",
        automation_id: "aut_1",
        revision_id: "rev_1",
        trigger: "schedule",
        status: "running",
        outcome: null,
        session_id: "ses_2",
        cost_usd: 0,
        started_at: "2026-10-21T11:00:00Z",
        finished_at: null,
      },
      name: "issue-to-pr",
    });

    it("the Runs tab: a gate card for the waiting run only, answerable here, its session a click away", () => {
      const out = html(
        createElement(CloudGates, { runs: [running, waiting], name: "issue-to-pr" }),
      );
      expect(out).toContain("implement waits for the owner&#x27;s approval");
      expect(out).toContain("GitHub issue labelled");
      expect(out).toContain(">Approve<");
      expect(out).toContain(">Reject<");
      expect(out).toContain('href="https://app.caveman.so/code-sessions/ses_1"');
      expect(out.match(/>Approve</g)).toHaveLength(1);
      expect(html(createElement(CloudGates, { runs: [running], name: "issue-to-pr" }))).toBe("");
    });

    it("the Inbox: its Approve group lists the waiting Cloud run under its automation's name", () => {
      remember("gates", []);
      remember("cloud-runs", [running, waiting]);
      const out = html(createElement(Approvals));
      expect(out).toContain('aria-label="Automation runs waiting on you"');
      expect(out).toContain("issue-to-pr");
      expect(out).toContain(
        "implement waits for the owner&#x27;s approval · GitHub issue labelled",
      );
      expect(out).toContain('aria-label="Runs on Cloud"');
      expect(out.match(/role="listitem"/g)).toHaveLength(1);
      remember("cloud-runs", [running]);
      expect(html(createElement(Approvals))).not.toContain("Automation runs waiting on you");
    });
  });

  describe("approval gates", () => {
    it("a run's gate: what waits, Approve and Reject, busy while the answer goes out", () => {
      const out = html(
        createElement(GateCard, {
          title: "implement waits for the owner's approval",
          where: "this_mac",
          busy: null,
          onAnswer: noop,
        }),
      );
      expect(out).toContain("implement waits for the owner&#x27;s approval");
      expect(out).toContain(`The run waits on ${thisComputer} until you answer.`);
      expect(out).toContain(">Approve<");
      expect(out).toContain(">Reject<");
      const busy = html(
        createElement(GateCard, { title: "t", where: "cloud", busy: "allow", onAnswer: noop }),
      );
      expect(busy).toContain("Approving…");
      expect(busy).toContain("The run waits on Cloud until someone answers.");
    });

    it("an Inbox row: where, the automation, what waits on what, and both answers", () => {
      const row = (where: "this_mac" | "cloud") =>
        html(
          createElement(ApprovalRow, {
            where,
            name: "release-train",
            line: "ship waits for the owner's approval · #12 · Cut 4.2",
            since: "2026-10-21T11:40:00Z",
            now: NOW,
            busy: null,
            runHref: where === "this_mac" ? "/automations/x/runs/r1" : null,
            consoleHref: where === "cloud" ? "https://app.caveman.so/code-sessions/s1" : null,
            onAnswer: noop,
          }),
        );
      const cloud = row("cloud");
      expect(cloud).toContain("release-train");
      expect(cloud).toContain("ship waits for the owner&#x27;s approval · #12 · Cut 4.2");
      expect(cloud).toContain("20m");
      expect(cloud).toContain('aria-label="Runs on Cloud"');
      expect(cloud).toContain('href="https://app.caveman.so/code-sessions/s1"');
      const mac = row("this_mac");
      expect(mac).toContain(`aria-label="Runs on ${THIS_COMPUTER}"`);
      expect(mac).toContain('href="/automations/x/runs/r1"');
      expect(mac).toContain(">Approve<");
    });

    it(`the Inbox lists a ${THIS_COMPUTER} run waiting at its gate however many runs started after it`, async () => {
      const at = (min: number) =>
        new Date(Date.parse("2026-11-06T00:00:00Z") + min * 60_000).toISOString();
      const summary = (
        run_id: string,
        automation: string,
        status: "waiting" | "succeeded",
        min: number,
      ) => ({
        run_id,
        automation_id: `file:p1:project:${automation}`,
        automation,
        project_id: "p1",
        status,
        reason: null,
        trigger: {
          kind: status === "waiting" ? "github" : "schedule",
          subject: status === "waiting" ? "github:acme/api#12" : `schedule:${min}`,
        },
        started_at: at(min),
        ended_at: status === "waiting" ? null : at(min + 1),
        spent_usd: 0,
        steps: [{ name: "implement", status }],
      });
      // The gate, then a 5-minute schedule's 200 finished runs after it (about 17 hours of a gate's 72).
      const runs = [
        summary("run_gate", "issue-to-pr", "waiting", 0),
        ...Array.from({ length: 200 }, (_, i) =>
          summary(`run_s${i}`, "nightly-check", "succeeded", 5 * (i + 1)),
        ),
      ];
      // automation.runs as the runtime answers it: its status filter, newest first, at most `limit`.
      const client = {
        call: async (method: string, p: { status?: string; limit?: number; run_id?: string }) => {
          if (method === "automation.runs") {
            const newest = runs
              .filter((r) => p.status === undefined || r.status === p.status)
              .sort((a, b) => b.started_at.localeCompare(a.started_at));
            return { runs: newest.slice(0, p.limit ?? 50) };
          }
          if (method === "automation.run_get") {
            const s = runs.find((r) => r.run_id === p.run_id)!;
            return {
              run: {
                ...s,
                steps: [
                  {
                    ...s.steps[0]!,
                    ...(s.status === "waiting"
                      ? { approval: { by: "owner", expires_at: at(72 * 60) } }
                      : {}),
                  },
                ],
              },
            };
          }
          throw new Error(`unexpected ${method}`);
        },
      } as unknown as Client;
      remember("gates", []);
      remember("cloud-runs", []);
      refresh(client, "gates");
      await new Promise((resolve) => setTimeout(resolve, 0));
      const out = html(createElement(Approvals));
      expect(out).toContain('aria-label="Automation runs waiting on you"');
      expect(out).toContain("issue-to-pr");
      expect(out.match(/role="listitem"/g)).toHaveLength(1);
    });
  });

  describe("the Agents page", () => {
    const file = (o: Partial<AgentFile> = {}): AgentFile => ({
      name: "triager",
      description: "Sorts new issues",
      source: "project",
      path: ".caveman/agents/triager.md",
      project_id: "p1",
      engine: "caveman",
      model: "fast",
      ...o,
    });
    const column = (props: Partial<AgentsViewProps>) =>
      html(
        createElement(AgentsView, {
          files: [file()],
          error: null,
          cloud: { kind: "ok", agents: [] },
          byName: new Map(),
          card: (f) => createElement("div", { key: f.name }, f.name),
          ...props,
        }),
      );

    it("loading: placeholder cards, never the empty state", () => {
      const out = column({ files: undefined });
      expect(out).toContain('aria-hidden="true"');
      expect(out).not.toContain("No agents yet");
    });

    it("empty: what an agent is, and where to make one", () => {
      const out = column({ files: [] });
      expect(out).toContain("No agents yet");
      expect(out).toContain("An agent is one Markdown file in .caveman/agents");
    });

    it("error: why the files could not be read", () => {
      const out = column({ files: undefined, error: "runtime gone" });
      expect(out).toContain("Couldn&#x27;t read the agent files");
      expect(out).toContain("runtime gone");
    });

    it("Cloud not served or refused: one quiet line, the files still listed", () => {
      expect(column({ cloud: { kind: "unavailable" } })).toContain(
        "can&#x27;t publish to Cloud yet",
      );
      const refused = column({
        cloud: { kind: "error", message: "Caveman needs you to sign in again." },
      });
      expect(refused).toContain("Cloud didn&#x27;t answer:");
      expect(refused).toContain('href="/settings/account"');
      expect(refused).toContain("triager");
    });

    const card = (
      view: Parameters<typeof AgentCardView>[0]["view"],
      cloud: CloudReach = { kind: "ok", agents: [] },
    ) =>
      html(
        createElement(AgentCardView, {
          file: file(),
          projectName: "api",
          view,
          cloud,
          selected: false,
        }),
      );

    it("a card: its name, project, and the version Cloud runs", () => {
      const changed = card({ label: "v3, changed here", tone: "changed", action: "Publish v4" });
      expect(changed).toContain("triager");
      expect(changed).toContain("api");
      expect(changed).toContain("v3, changed here");
      expect(changed).toContain('href="/automations/agents/p1/triager"');
      expect(card({ label: "Not published", tone: "none", action: "Publish" })).toContain(
        "Not published",
      );
      expect(card(null, { kind: "unavailable" })).not.toContain("Publish");
    });

    const publish = (
      view: Parameters<typeof PublishView>[0]["view"],
      cloud: CloudReach = { kind: "ok", agents: [] },
      busy = false,
    ) => html(createElement(PublishView, { view, cloud, busy, onPublish: noop }));

    it("Publish: unpublished, changed since its version, up to date, publishing", () => {
      expect(publish({ label: "Not published", tone: "none", action: "Publish" })).toContain(
        ">Publish<",
      );
      expect(
        publish({ label: "v3, changed here", tone: "changed", action: "Publish v4" }),
      ).toContain(">Publish v4<");
      expect(publish({ label: "v3", tone: "published", action: null })).toContain("Up to date");
      expect(
        publish({ label: "Not published", tone: "none", action: "Publish" }, undefined, true),
      ).toContain("Publishing…");
      expect(publish(null, { kind: "unavailable" })).toBe("");
    });
  });

  describe("a chat's offer to publish the agent it wrote", () => {
    const strip = (state: Parameters<typeof PublishOfferView>[0]["state"]) =>
      html(
        createElement(PublishOfferView, {
          path: ".caveman/agents/triager.md",
          state,
          onPublish: noop,
          onDismiss: noop,
        }),
      );

    it("offers, publishes, says the version, or why not", () => {
      expect(strip({ kind: "offer" })).toContain(
        "is written. Publish it so Cloud can run it on its own.",
      );
      expect(strip({ kind: "offer" })).toContain("Publish to Cloud");
      expect(strip({ kind: "busy" })).toContain("Publishing…");
      const done = strip({
        kind: "done",
        version: 1,
        href: "https://app.caveman.so/code-agents/agt_1",
      });
      expect(done).toContain("as v1.");
      expect(done).toContain("Open in Platform");
      expect(strip({ kind: "failed", message: "Caveman needs you to sign in again." })).toContain(
        "Try again",
      );
    });
  });

  describe("Settings > Account > Caveman Platform", () => {
    it("links each console page on the Cloud this runtime signs in to", () => {
      const out = html(createElement(CloudConsoleView, { base: "https://cloud.acme.internal" }));
      for (const p of CONSOLE_PAGES)
        expect(out).toContain(`href="https://cloud.acme.internal${p.path.replace(/&/g, "&amp;")}"`);
      expect(out).toContain("Service accounts and keys");
      expect(out).toContain("Code policy");
      expect(out).toContain("Automations board");
      expect(out).toContain("Caveman Platform");
    });
  });
});

describe("routes/automations/data", () => {
  // The Automations page's one cache, around a write: what the page shows once reads from before the write answer.

  const digest = {
    id: "task-digest",
    title: "Daily digest",
    enabled: true,
    project_id: "p1",
  } as unknown as Automation;
  const other = {
    id: "task-other",
    title: "Other",
    enabled: true,
    project_id: "p1",
  } as unknown as Automation;

  /** A runtime whose list reads answer when the test says, each with what the runtime held when it read. */
  function slowList(held: () => ReadonlyArray<Automation>) {
    const reads: Array<() => void> = [];
    const client = {
      call: (method: string) => {
        if (method !== "automation.list") return Promise.resolve({});
        const automations = held();
        return new Promise((resolve) => reads.push(() => resolve({ automations })));
      },
    } as unknown as Client;
    return { client, reads };
  }
  const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
  const shown = (): ReadonlyArray<Automation> => {
    let seen: ReadonlyArray<Automation> = [];
    patch<ReadonlyArray<Automation>>(LIST, (v) => ((seen = v), v));
    return seen;
  };

  describe("a read from before a write", () => {
    it("a switch flipped while the list is being read stays flipped when that read answers", async () => {
      remember<ReadonlyArray<Automation>>(LIST, [digest]);
      const { client, reads } = slowList(() => [digest]);
      // Opening the page reads the list; the person turns the automation off before it answers (as setEnabled does).
      refresh(client, LIST);
      patch<ReadonlyArray<Automation>>(LIST, (list) => list.map((x) => ({ ...x, enabled: false })));
      for (const answer of reads) answer();
      await flush();
      expect(shown().map((a) => [a.id, a.enabled])).toEqual([["task-digest", false]]);
    });

    it("a deleted automation stays out of the list when a read from before the delete answers", async () => {
      remember<ReadonlyArray<Automation>>(LIST, [digest, other]);
      let held = [digest, other];
      const { client, reads } = slowList(() => held);
      refresh(client, LIST);
      // The runtime deletes it; the page takes it out and reads again (as remove does).
      held = [other];
      patch<ReadonlyArray<Automation>>(LIST, (list) => list.filter((x) => x.id !== digest.id));
      refresh(client, LIST);
      for (const answer of reads) answer();
      await flush();
      expect(shown().map((a) => a.id)).toEqual(["task-other"]);
    });

    it("a save reads the list again though a read from before it is still out, and the older answer never lands over it", async () => {
      remember<ReadonlyArray<Automation>>(LIST, [digest]);
      let held = [digest];
      const { client, reads } = slowList(() => held);
      refresh(client, LIST);
      // The file is saved with a new description; the page reads the list again (as the File tab's save does).
      held = [{ ...digest, title: "Morning digest" }];
      refresh(client, LIST);
      expect(reads).toHaveLength(2);
      reads[1]!();
      await flush();
      reads[0]!();
      await flush();
      expect(shown().map((a) => a.title)).toEqual(["Morning digest"]);
    });
  });

  describe("the list's Agent runs", () => {
    const run = (runId: string, automation: string, at: string): RunSummary =>
      ({
        run_id: runId,
        automation_id: automation.startsWith("agent-")
          ? `agent:p1:${automation.slice(6)}`
          : `file:p1:project:${automation}`,
        automation,
        project_id: "p1",
        status: "succeeded",
        trigger: { kind: automation.startsWith("agent-") ? "manual" : "schedule", subject: "s" },
        started_at: at,
        ended_at: at,
        spent_usd: 0,
        steps: [],
      }) as unknown as RunSummary;
    /** automation.runs as the runtime's journal answers it: newest first, `limit` of them, `agent_runs` only agent.run's. */
    const journal = (runs: ReadonlyArray<RunSummary>) =>
      ({
        call: async (method: string, p: { agent_runs?: true; limit?: number }) => {
          if (method !== "automation.runs") return {};
          const asked = runs.filter((r) => !p.agent_runs || r.automation_id.startsWith("agent:"));
          return {
            runs: [...asked]
              .sort((a, b) => b.started_at.localeCompare(a.started_at))
              .slice(0, p.limit ?? 50),
          };
        },
      }) as unknown as Client;

    it("an agent run stays listed after a 5-minute schedule makes 100 newer runs", async () => {
      const start = Date.parse("2026-11-06T09:00:00.000Z");
      const busy = Array.from({ length: 100 }, (_, i) =>
        run(`r_lint_${i}`, "lint", new Date(start + (i + 1) * 300_000).toISOString()),
      );
      const client = journal([
        run("r_agent", "agent-reviewer", new Date(start).toISOString()),
        ...busy,
      ]);
      remember<ReadonlyArray<RunSummary>>("agent-runs", []);
      refresh(client, "agent-runs");
      await flush();
      let seen: ReadonlyArray<RunSummary> = [];
      patch<ReadonlyArray<RunSummary>>("agent-runs", (v) => ((seen = v), v));
      expect(seen.map((r) => r.run_id)).toEqual(["r_agent"]);
    });
  });
});

describe("routes/automations/draft", () => {
  const DIGEST = `# yaml-language-server: $schema=https://caveman.so/schemas/automation-v1.json
version: 1
description: Weekday mornings, a short digest of what changed in this repo since the last working day

on:
  schedule: { at: "09:00", timezone: Europe/Amsterdam, weekdays: [mon, tue, wed, thu, fri] }   # your time zone

budget: $0.50

steps:
  digest:
    prompt: >-
      Summarise what changed in this repository since the start of the last working day.
      Lead with anything that needs me today.
    model: fast
`;

  const PIPELINE = `version: 1
description: Issues labelled caveman become draft pull requests
on:
  github:
    event: issues.labeled
    label: caveman
steps:
  triage:
    agent: issue-triage
    model: fast
  implement:
    if: { triage: implement }
    agent: builder
    computer: full
    checks: [pnpm test, { agent: reviewer }]
    retries: 2
outputs:
  github.pull_request: { from: implement, draft: true }
`;

  const form = (text: string): Form => {
    const r = readForm(text);
    if ("error" in r) throw new Error(r.error);
    return r.form;
  };

  describe("reading a file as the form", () => {
    it("a one-step file: its schedule, budget, prompt and model", () => {
      const f = form(DIGEST);
      expect(f.description).toMatch(/^Weekday mornings/);
      expect(f.budget).toBe("$0.50");
      expect(f.triggers).toEqual([
        {
          kind: "schedule",
          schedule: {
            at: "09:00",
            timezone: "Europe/Amsterdam",
            weekdays: ["mon", "tue", "wed", "thu", "fri"],
          },
        },
      ]);
      expect(f.steps).toHaveLength(1);
      expect(f.steps[0]).toMatchObject({ name: "digest", kind: "prompt", model: "fast" });
      expect(f.steps[0]!.prompt).toMatch(/^Summarise .* working day\. Lead with/);
    });

    it("a pipeline: agent steps, their condition, checks and outputs", () => {
      const f = form(PIPELINE);
      expect(f.triggers).toEqual([
        {
          kind: "github",
          github: { events: ["issues.labeled"], labels: ["caveman"], mention: false },
        },
      ]);
      expect(f.steps.map((s) => s.kind)).toEqual(["agent", "agent"]);
      expect(f.steps[1]).toMatchObject({
        agent: "builder",
        computer: "full",
        retries: 2,
        when: "triage decided implement",
        checks: ["pnpm test", "agent:reviewer"],
      });
      expect(f.outputs).toEqual(["github.pull_request"]);
    });

    it("text that does not parse says why", () => {
      expect(readForm("steps:\n  a: [\n")).toHaveProperty("error");
    });

    // yaml reports no error for these, then throws building the values: the Settings form and the page read them as they draw.
    it("an unquoted glob (an alias with no anchor) says why instead of throwing", () => {
      expect(
        readForm("steps:\n  lint:\n    prompt: Lint the changed files.\n    paths: *.ts\n"),
      ).toEqual({ error: expect.stringContaining(".ts") });
      expect(
        readForm("steps:\n  docs:\n    prompt: Check the docs.\n    paths:\n      - *.md\n"),
      ).toEqual({ error: expect.stringContaining(".md") });
    });

    it("aliases that repeat a value past yaml's cap say why instead of throwing", () => {
      const rows = [
        "a: &a [x, x, x, x, x, x, x, x, x, x]",
        "b: &b [*a, *a, *a, *a, *a, *a, *a, *a, *a, *a]",
        "c: &c [*b, *b, *b, *b, *b, *b, *b, *b, *b, *b]",
        "d: [*c, *c, *c, *c, *c, *c, *c, *c, *c, *c]",
      ];
      expect(readForm(`${rows.join("\n")}\nsteps:\n  a:\n    prompt: hi\n`)).toHaveProperty(
        "error",
      );
    });
  });

  describe("editing keeps what the form does not show", () => {
    it("a new time keeps the comment, the quotes and the rest of the line", () => {
      const out = setSchedule(DIGEST, {
        at: "10:30",
        timezone: "Europe/Amsterdam",
        weekdays: ["mon", "tue", "wed", "thu", "fri"],
      });
      expect(out).toContain(
        'schedule: { at: "10:30", timezone: Europe/Amsterdam, weekdays: [mon, tue, wed, thu, fri] }   # your time zone',
      );
      expect(out).toContain("# your time zone");
      expect(out).toContain("budget: $0.50");
      expect(form(out).steps[0]!.prompt).toBe(form(DIGEST).steps[0]!.prompt);
    });

    it("everything the edit does not touch stays byte for byte", () => {
      expect(setBudget(DIGEST, "1")).toBe(DIGEST.replace("budget: $0.50", "budget: $1"));
      expect(setStepKey(DIGEST, "digest", "model", "base")).toBe(
        DIGEST.replace("model: fast", "model: base"),
      );
      expect(setStepKey(DIGEST, "digest", "effort", "high")).toBe(
        DIGEST.replace("    model: fast\n", "    model: fast\n    effort: high\n"),
      );
      expect(setBudget(DIGEST, "")).toBe(DIGEST.replace("budget: $0.50\n\n", ""));
    });

    it("a folded prompt edited in one paragraph stays folded", () => {
      const out = setPrompt(DIGEST, "digest", "Summarise what changed since Friday.");
      expect(out).toContain(
        "    prompt: >-\n      Summarise what changed since Friday.\n    model: fast",
      );
    });

    it("every day drops weekdays; an interval drops at and the zone", () => {
      expect(
        setSchedule(DIGEST, { at: "09:00", timezone: "Europe/Amsterdam", weekdays: [] }),
      ).not.toContain("weekdays");
      const every = form(setSchedule(DIGEST, { every: "2h" })).triggers[0];
      expect(every).toEqual({ kind: "schedule", schedule: { every: "2h" } });
    });

    it("removing the last trigger removes on:", () => {
      const out = setSchedule(DIGEST, null);
      expect(out).not.toMatch(/^on:/m);
      expect(form(out).triggers).toEqual([]);
    });

    it("a trigger added to a file with none lands above steps:", () => {
      const bare = "version: 1\nsteps:\n  work:\n    prompt: hi\n";
      const out = setWebhook(bare, true);
      expect(out.indexOf("on:")).toBeLessThan(out.indexOf("steps:"));
      expect(form(out).triggers).toEqual([{ kind: "webhook" }]);
      expect(form(setWebhook(out, false)).triggers).toEqual([]);
    });

    it("GitHub: one event bare, more as a list; a label; a mention only on comments", () => {
      const one = setGitHub(PIPELINE, {
        events: ["issues.labeled"],
        labels: ["bug", "caveman"],
        mention: true,
      });
      expect(form(one).triggers[0]).toEqual({
        kind: "github",
        github: { events: ["issues.labeled"], labels: ["bug", "caveman"], mention: false },
      });
      const two = setGitHub(PIPELINE, {
        events: ["issue_comment.created", "issues.opened"],
        labels: [],
        mention: true,
      });
      expect(form(two).triggers[0]).toEqual({
        kind: "github",
        github: { events: ["issue_comment.created", "issues.opened"], labels: [], mention: true },
      });
      expect(two).not.toContain("label:");
    });

    it("a prompt with line breaks becomes a literal block and reads back exactly", () => {
      const text = "Review recent commits.\n\nFocus on:\n- data loss\n- silent failures";
      const out = setPrompt(DIGEST, "digest", text);
      expect(out).toContain("prompt: |-");
      expect(form(out).steps[0]!.prompt).toBe(text);
      expect(form(setPrompt(out, "digest", "One line.")).steps[0]!.prompt).toBe("One line.");
    });

    it("model, effort, computer and retries set and clear", () => {
      let out = setStepKey(DIGEST, "digest", "model", "frontier");
      out = setStepKey(out, "digest", "effort", "high");
      out = setStepKey(out, "digest", "computer", "full");
      expect(form(out).steps[0]).toMatchObject({
        model: "frontier",
        effort: "high",
        computer: "full",
      });
      expect(form(setStepKey(out, "digest", "effort", undefined)).steps[0]!.effort).toBeUndefined();
    });

    it("budget, description and host", () => {
      expect(form(setBudget(DIGEST, "6")).budget).toBe("$6");
      expect(form(setBudget(DIGEST, "")).budget).toBeUndefined();
      expect(form(setDescription(DIGEST, "Mornings\nonly")).description).toBe("Mornings only");
      const cloud = setHost(DIGEST, "cloud");
      expect(form(cloud).host).toBe("cloud");
      expect(cloud.indexOf("host:")).toBeLessThan(cloud.indexOf("description:"));
      expect(form(setHost(cloud, "this-mac")).host).toBe("this-mac");
    });

    it("text that does not parse is never rewritten", () => {
      const broken = "steps:\n  a: [\n";
      expect(setBudget(broken, "5")).toBe(broken);
    });
  });

  describe("hand-written shapes the templates don't use", () => {
    const BLOCKY = `on:
  schedule:
    at: "09:00"
    timezone: Europe/Amsterdam
  github:
    event: issues.labeled
    label:
      - bug
      - caveman
    mention: false
budget: { usd: 6, turns: 40 }
steps:
  work:
    model: fast
  review: { prompt: Review it, checks: [pnpm test, { agent: reviewer }], escalate: [{ model: frontier }] }
`;

    it("a block-style schedule changes key by key and the file still reads", () => {
      const out = setSchedule(BLOCKY, { at: "10:30", timezone: "Europe/Amsterdam" });
      expect(form(out).triggers[0]).toEqual({
        kind: "schedule",
        schedule: { at: "10:30", timezone: "Europe/Amsterdam" },
      });
      expect(out).toContain('    at: "10:30"\n    timezone: Europe/Amsterdam\n  github:');
    });

    it("a block list of labels is replaced on its key's line, the next key untouched", () => {
      const out = setGitHub(BLOCKY, {
        events: ["issues.labeled"],
        labels: ["bug"],
        mention: false,
      });
      expect(out).toContain("    label: bug\n    mention: false\n");
      expect(form(out).triggers[1]).toEqual({
        kind: "github",
        github: { events: ["issues.labeled"], labels: ["bug"], mention: false },
      });
      expect(
        form(
          setGitHub(BLOCKY, {
            events: ["issues.labeled", "issues.opened"],
            labels: ["a", "b"],
            mention: false,
          }),
        ).triggers[1],
      ).toEqual({
        kind: "github",
        github: { events: ["issues.labeled", "issues.opened"], labels: ["a", "b"], mention: false },
      });
    });

    it("a key left empty takes a value under it, not beside it", () => {
      const emptied = setStepKey(BLOCKY, "work", "model", undefined);
      expect(emptied).toContain("  work:\n  review:");
      const out = setPrompt(emptied, "work", "R");
      expect(form(out).steps[0]).toMatchObject({ name: "work", prompt: "R" });
      const on = setSchedule(setGitHub(setSchedule(BLOCKY, null), null), null);
      expect(
        form(setSchedule("on:\nsteps:\n  a: { prompt: x }\n", { every: "2h" })).triggers,
      ).toEqual([{ kind: "schedule", schedule: { every: "2h" } }]);
      expect(form(on).triggers).toEqual([]);
    });

    it("a flow step keeps its agent check and escalation when its model changes", () => {
      const out = setStepKey(BLOCKY, "review", "model", "base");
      expect(form(out).steps[1]).toMatchObject({
        model: "base",
        checks: ["pnpm test", "agent:reviewer"],
      });
      expect(out).toContain("escalate: [{ model: frontier }]");
    });

    it("a budget map keeps its other limits", () => {
      expect(setBudget(BLOCKY, "7")).toContain("budget: { usd: 7, turns: 40 }");
      expect(setBudget(BLOCKY, "")).toContain("budget: { turns: 40 }");
    });

    it("a file with no map at the top: an error, and edits leave it alone", () => {
      for (const t of ["", "# only a comment\n", "hello\n", "- a\n"]) {
        expect(readForm(t)).toHaveProperty("error");
        expect(setBudget(t, "5")).toBe(t);
        expect(setWebhook(t, true)).toBe(t);
      }
    });

    it("CRLF stays CRLF", () => {
      const crlf = DIGEST.replace(/\n/g, "\r\n");
      const out = setBudget(crlf, "");
      expect(out).not.toMatch(/[^\r]\n/);
      expect(out).not.toContain("\r\n\r\n\r\n");
      expect(form(out).budget).toBeUndefined();
    });
  });

  describe("prompts read back exactly as typed", () => {
    const STEP = "steps:\n  work:\n    prompt: |\n      Look at it.\n    model: fast\n";
    const typed = (text: string, value: string) =>
      form(setPrompt(text, "work", value)).steps[0]!.prompt;

    it("a newline typed at the end stays, and Enter never piles up blank lines", () => {
      let text = STEP;
      for (const v of ["Review", "Review\n", "Review\n\n", "Review\n\nNext"]) {
        text = setPrompt(text, "work", v);
        expect(form(text).steps[0]!.prompt).toBe(v);
      }
      expect(text).toContain("    prompt: |-\n      Review\n\n      Next\n    model: fast\n");
    });

    it("a | prompt edited in place keeps its last newline", () => {
      expect(typed(STEP, "Look at it again.\n")).toBe("Look at it again.\n");
    });

    it("text starting with spaces, a blank first line, #, quotes and colons", () => {
      for (const v of [
        "  indented\nnext",
        "\n  x",
        "# not a comment\nok",
        'say "hi": now',
        "   ",
        "a\n\n\n",
      ])
        expect(typed(STEP, v)).toBe(v);
    });

    it("a folded prompt keeps long words and double spaces", () => {
      const url = `See https://example.com/${"a".repeat(100)} then  check it`;
      expect(form(setPrompt(DIGEST, "digest", url)).steps[0]!.prompt).toBe(url);
    });
  });

  describe("a new file", () => {
    it("starts as a weekday schedule in this zone and one auto prompt step", () => {
      const f = form(blankText("Europe/Amsterdam"));
      expect(f.triggers).toEqual([
        {
          kind: "schedule",
          schedule: {
            at: "09:00",
            timezone: "Europe/Amsterdam",
            weekdays: ["mon", "tue", "wed", "thu", "fri"],
          },
        },
      ]);
      expect(f.steps).toEqual([
        { name: "work", kind: "prompt", prompt: "", model: "auto", checks: [] },
      ]);
    });
  });

  describe("words", () => {
    it("days, intervals, GitHub and models", () => {
      expect(daysWord(["mon", "tue", "wed", "thu", "fri"])).toBe("Every weekday");
      expect(daysWord(undefined)).toBe("Every day");
      expect(daysWord(["sun", "sat"])).toBe("Weekends");
      expect(daysWord(["wed", "mon"])).toBe("Mon, Wed");
      expect(daysWord(["mon"])).toBe("Mondays");
      expect(everyWord("30m")).toBe("Every 30 minutes");
      expect(everyWord("1h")).toBe("Every hour");
      expect(githubWord({ events: ["issues.labeled"], labels: ["caveman"], mention: false })).toBe(
        "An issue is labelled caveman",
      );
      expect(
        githubWord({ events: ["issue_comment.created", "push"], labels: [], mention: true }),
      ).toBe("Someone comments mentioning @caveman (+1)");
      expect(modelWord("anthropic/claude-sonnet-5-5")).toBe("claude-sonnet-5-5");
      expect(modelWord(undefined)).toBe("Default");
    });

    it("the next run, in this zone only", () => {
      // Friday 2026-10-23 10:00 local: the next weekday 09:00 is Monday.
      const fri = new Date(2026, 9, 23, 10, 0);
      const next = nextAt(
        { at: "09:00", weekdays: ["mon", "tue", "wed", "thu", "fri"] },
        fri,
        "Europe/Amsterdam",
      );
      expect(next?.getDay()).toBe(1);
      expect(next?.getHours()).toBe(9);
      expect(
        nextAt({ at: "09:00", timezone: "America/Los_Angeles" }, fri, "Europe/Amsterdam"),
      ).toBeNull();
    });
  });

  describe("schedules beyond days and hours", () => {
    const schedule = (text: string): Schedule => {
      const t = form(text).triggers[0];
      if (t?.kind !== "schedule") throw new Error("no schedule");
      return t.schedule;
    };
    const round = (s: Schedule) => schedule(setSchedule(DIGEST, s));

    it("writes each kind as the file format has it, and reads it back", () => {
      const once = setSchedule(DIGEST, { once: "2026-11-09 09:00", timezone: "Europe/Amsterdam" });
      expect(once).toContain('schedule: { timezone: Europe/Amsterdam, once: "2026-11-09 09:00" }');
      expect(schedule(once)).toEqual({ once: "2026-11-09 09:00", timezone: "Europe/Amsterdam" });
      expect(round({ at: "18:00", timezone: "UTC", monthdays: ["last", 1] })).toEqual({
        at: "18:00",
        timezone: "UTC",
        monthdays: [1, "last"],
      });
      expect(round({ cron: "0 9 * * 1-5", timezone: "UTC" })).toEqual({
        cron: "0 9 * * 1-5",
        timezone: "UTC",
      });
      expect(
        round({
          at: "10:00",
          timezone: "UTC",
          weekdays: ["thu", "mon"],
          every: "2w",
          start: "2026-11-09",
        }),
      ).toEqual({
        at: "10:00",
        timezone: "UTC",
        weekdays: ["mon", "thu"],
        every: "2w",
        start: "2026-11-09",
      });
      expect(
        round({
          at: "07:00",
          timezone: "UTC",
          every: "3d",
          weekdays: ["mon"],
          start: "2026-11-09",
        }),
      ).toEqual({ at: "07:00", timezone: "UTC", every: "3d", start: "2026-11-09" });
      expect(round({ every: "6h", until: "2026-12-31", count: 5, timezone: "UTC" })).toEqual({
        every: "6h",
        timezone: "UTC",
        until: "2026-12-31",
        count: 5,
      });
      // An interval with no days to bound names no zone; a once takes no bounds.
      expect(round({ every: "6h", timezone: "UTC" })).toEqual({ every: "6h" });
      expect(
        round({ once: "2026-11-09 09:00", timezone: "UTC", count: 3, until: "2026-12-01" }),
      ).toEqual({ once: "2026-11-09 09:00", timezone: "UTC" });
    });

    it("switches kind keeping the time and zone, and starts a once tomorrow", () => {
      const now = new Date(2026, 10, 5, 12, 0);
      const days = { at: "08:30", timezone: "Europe/Amsterdam", weekdays: ["mon"] } as const;
      expect(scheduleAs("once", days, now)).toEqual({
        once: "2026-11-06 08:30",
        timezone: "Europe/Amsterdam",
      });
      expect(scheduleAs("monthly", days, now)).toEqual({
        at: "08:30",
        timezone: "Europe/Amsterdam",
        monthdays: [1],
      });
      expect(scheduleAs("cron", days, now)).toEqual({
        cron: "30 8 * * 1-5",
        timezone: "Europe/Amsterdam",
      });
      expect(scheduleKindOf(scheduleAs("interval", days, now))).toBe("interval");
      expect(presetSchedule("once", "09:00", now)).toMatchObject({ once: "2026-11-06 09:00" });
      expect(presetOf(presetSchedule("monthly", "09:00", now))).toBe("monthly");
    });

    it("says each kind in words, and how a repeat ends", () => {
      const clock = (h: number, m: number) =>
        new Date(2000, 0, 1, h, m).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
      expect(scheduleWord({ at: "18:00", monthdays: [1, "last"] })).toBe(
        `Monthly on the 1st and last day at ${clock(18, 0)}`,
      );
      expect(scheduleWord({ at: "10:00", weekdays: ["mon"], every: "2w" })).toBe(
        `Every 2 weeks, Mondays at ${clock(10, 0)}`,
      );
      expect(scheduleWord({ at: "07:00", every: "3d" })).toBe(`Every 3 days at ${clock(7, 0)}`);
      expect(scheduleWord({ once: "2026-11-09 09:00" })).toMatch(/^Once, \w+ Nov 9/);
      expect(endsWord({ every: "1h" })).toBe("No end");
      expect(endsWord({ every: "1h", count: 3 })).toBe("After 3 runs");
      expect(endsWord({ every: "1h", until: "2026-12-31" })).toMatch(/^Until \w+ Dec 31/);
    });

    it("works out a once's and a month day's next run in this zone", () => {
      const now = new Date(2027, 0, 31, 10, 0);
      expect(nextAt({ once: "2027-02-03 09:00" }, now, "Europe/Amsterdam")?.getDate()).toBe(3);
      expect(nextAt({ once: "2027-01-03 09:00" }, now, "Europe/Amsterdam")).toBeNull();
      // The 31st skips February; the last day does not.
      expect(nextAt({ at: "09:00", monthdays: [31] }, now, "Europe/Amsterdam")?.getMonth()).toBe(2);
      expect(nextAt({ at: "09:00", monthdays: ["last"] }, now, "Europe/Amsterdam")?.getDate()).toBe(
        28,
      );
      // A cron, or a repeat with a start, comes from the runtime.
      expect(nextAt({ cron: "0 9 * * *" }, now, "Europe/Amsterdam")).toBeNull();
      expect(
        nextAt(
          { at: "09:00", every: "2w", weekdays: ["mon"], start: "2027-01-04" },
          now,
          "Europe/Amsterdam",
        ),
      ).toBeNull();
    });
  });

  describe("New automation's box", () => {
    const draft = (over: Partial<NewDraft> = {}): NewDraft => ({
      ...BLANK_DRAFT,
      title: "Readme check",
      prompt: "Read the README.\nSay if it is stale.",
      ...over,
    });

    it("writes the file its choices make, and the file reads back as the form", () => {
      const text = draftText(
        draft({
          model: "fast",
          when: {
            kind: "schedule",
            schedule: {
              at: "09:00",
              timezone: "Europe/Amsterdam",
              weekdays: ["mon", "tue", "wed", "thu", "fri"],
            },
          },
        }),
      );
      const read = readForm(text);
      if (!("form" in read)) throw new Error(read.error);
      expect(read.form.description).toBe("Readme check");
      expect(read.form.steps).toMatchObject([
        {
          name: "work",
          kind: "prompt",
          prompt: "Read the README.\nSay if it is stale.",
          model: "fast",
        },
      ]);
      expect(read.form.steps[0]?.computer).toBeUndefined();
      expect(read.form.triggers).toEqual([
        {
          kind: "schedule",
          schedule: {
            at: "09:00",
            timezone: "Europe/Amsterdam",
            weekdays: ["mon", "tue", "wed", "thu", "fri"],
          },
        },
      ]);
    });

    it("an hourly schedule, a GitHub event, or no trigger at all", () => {
      const hourly = readForm(
        draftText(draft({ when: { kind: "schedule", schedule: { every: "1h" } } })),
      );
      expect("form" in hourly && hourly.form.triggers).toEqual([
        { kind: "schedule", schedule: { every: "1h" } },
      ]);
      const mention = readForm(
        draftText(draft({ when: { kind: "github", event: "mention" }, computer: "full" })),
      );
      expect("form" in mention && mention.form.triggers).toEqual([
        {
          kind: "github",
          github: { events: ["issue_comment.created"], labels: [], mention: true },
        },
      ]);
      expect("form" in mention && mention.form.steps[0]?.computer).toBe("full");
      const manual = draftText(draft({ when: { kind: "manual" } }));
      expect(manual).not.toMatch(/^on:/m);
      expect(
        "form" in readForm(manual) && (readForm(manual) as { form: Form }).form.triggers,
      ).toEqual([]);
    });

    it("says when it runs as the chip does", () => {
      const clock = (h: number, m: number) =>
        new Date(2000, 0, 1, h, m).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
      expect(whenWord(BLANK_DRAFT.when)).toBe(`Weekdays at ${clock(9, 0)}`);
      expect(whenWord({ kind: "schedule", schedule: { at: "18:30", weekdays: [] } })).toBe(
        `Daily at ${clock(18, 30)}`,
      );
      expect(whenWord({ kind: "schedule", schedule: { at: "09:00", weekdays: ["wed"] } })).toBe(
        `Wednesdays at ${clock(9, 0)}`,
      );
      expect(whenWord({ kind: "schedule", schedule: { every: "1h" } })).toBe("Every hour");
      expect(whenWord({ kind: "github", event: "pull_request" })).toBe("On new pull requests");
      expect(whenWord({ kind: "manual" })).toBe("By hand only");
      expect(presetOf({ at: "09:00", weekdays: ["mon"] })).toBe("weekly");
    });
  });
});

describe("routes/automations/model", () => {
  /** A time of day as this computer's locale says it, the way the page does. */
  const clock = (h: number, m: number) =>
    new Date(2000, 0, 1, h, m).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

  const file = (over: Partial<Automation> = {}): Automation => ({
    id: "file:p1:project:issue-to-pr",
    title: "Issue to PR",
    prompt: "",
    enabled: true,
    trigger: {
      type: "file",
      kinds: ["manual", "github"],
      words: ["Issue labelled caveman", "By hand"],
    },
    project_id: "p1",
    engine: "caveman",
    model: "auto",
    next_run_at: null,
    last_run_at: null,
    last_status: "never",
    last_error: null,
    run_count: 0,
    source: "file",
    scope: "project",
    on_default_branch: true,
    ...over,
  });

  describe("triggers", () => {
    it("says what starts an automation, a file's By hand only when nothing else does", () => {
      expect(triggerText({ type: "interval", every_minutes: 30 })).toBe("Every 30 minutes");
      expect(triggerText({ type: "interval", every_minutes: 60 })).toBe("Every hour");
      expect(triggerText({ type: "interval", every_minutes: 180 })).toBe("Every 3 hours");
      expect(triggerText({ type: "daily", time: "09:00", weekdays: [5, 1, 2, 3, 4] })).toBe(
        `Weekdays at ${clock(9, 0)}`,
      );
      expect(triggerText({ type: "daily", time: "18:30" })).toBe(`Daily at ${clock(18, 30)}`);
      expect(triggerText({ type: "daily", time: "07:00", weekdays: [1, 3] })).toBe(
        `Mon, Wed at ${clock(7, 0)}`,
      );
      expect(triggerText({ type: "daily", time: "07:00", weekdays: [1] })).toBe(
        `Monday at ${clock(7, 0)}`,
      );
      expect(triggerText({ type: "daily", time: "10:00", weekdays: [6, 0] })).toBe(
        `Weekends at ${clock(10, 0)}`,
      );
      expect(triggerText({ type: "webhook", path: "/hooks/x", url: null, signed: true })).toBe(
        "Webhook, signed",
      );
      expect(triggerText({ type: "github_mention", repo: "acme/api" })).toBe(
        "@caveman in acme/api",
      );
      expect(triggerText({ type: "monthly", time: "09:00", days: [15, -1] })).toBe(
        `Monthly on the 15th and last day at ${clock(9, 0)}`,
      );
      expect(
        triggerText({ type: "cron", expression: "0 9 * * 1", timezone: LOCAL_ZONE, max_runs: 4 }),
      ).toBe("Cron 0 9 * * 1, 4 runs");
      expect(triggerText({ type: "daily", time: "07:00", every_days: 3 })).toBe(
        `Every 3 days at ${clock(7, 0)}`,
      );
      expect(triggerText({ type: "once", run_at: "2026-11-09T08:00:00.000Z" })).toMatch(
        /^Once, \w+ Nov 9(?: 2026)? at /,
      );
      expect(triggerMark({ type: "once", run_at: "2026-11-09T08:00:00.000Z" })).toBe("schedule");
      expect(
        triggerText({
          type: "file",
          kinds: ["manual", "github"],
          words: ["Issue labelled caveman", "By hand"],
        }),
      ).toBe("Issue labelled caveman");
      expect(triggerText({ type: "file", kinds: ["manual"], words: ["By hand"] })).toBe("By hand");
    });

    it("says a file's schedule once, the way people do, with another zone only when it isn't this computer's", () => {
      const here = "Europe/Amsterdam";
      expect(triggerWord("Weekdays at 09:00 (Europe/Amsterdam)", here)).toBe(
        `Weekdays at ${clock(9, 0)}`,
      );
      expect(triggerWord("Weekdays at 09:00 (Europe/Amsterdam)", "America/Los_Angeles")).toBe(
        `Weekdays at ${clock(9, 0)} (Amsterdam)`,
      );
      expect(triggerWord("Every day at 22:00 (America/Los_Angeles)", here)).toBe(
        `Daily at ${clock(22, 0)} (Los Angeles)`,
      );
      expect(triggerWord("Mon at 07:00", here)).toBe(`Monday at ${clock(7, 0)}`);
      expect(triggerWord("Mon, Thu at 16:00 (UTC)", here)).toBe(
        `Mon, Thu at ${clock(16, 0)} (UTC)`,
      );
      expect(triggerWord("Sat, Sun at 10:00", here)).toBe(`Weekends at ${clock(10, 0)}`);
      expect(triggerWord("Every 1h", here)).toBe("Every hour");
      expect(triggerWord("Every 15m", here)).toBe("Every 15 minutes");
      expect(triggerWord("Pull request opened or updated", here)).toBe(
        "Pull request opened or updated",
      );
      expect(zoneWord("America/Argentina/Buenos_Aires")).toBe("Buenos Aires");
      expect(triggerWord("Once on 2026-11-09 at 09:00 (Europe/Amsterdam)", here)).toMatch(
        new RegExp(`^Once, \\w+ Nov 9(?: 2026)? at ${clock(9, 0)}$`),
      );
      expect(triggerWord("Monthly on the 1st and last day at 18:00 (UTC)", here)).toBe(
        `Monthly on the 1st and last day at ${clock(18, 0)} (UTC)`,
      );
      expect(
        triggerWord("Every 2 weeks on Mon at 10:00 (Europe/Amsterdam), from 2026-11-09", here),
      ).toMatch(new RegExp(`^Every 2 weeks on Mon at ${clock(10, 0)}, from \\w+ Nov 9(?: 2026)?$`));
      expect(triggerWord("Cron 0 9 * * 1-5 (Europe/Amsterdam), 10 runs", here)).toBe(
        "Cron 0 9 * * 1-5, 10 runs",
      );
      expect(triggerWord("Weekdays at 09:00 (Europe/Amsterdam), until 2026-12-31", here)).toMatch(
        new RegExp(`^Weekdays at ${clock(9, 0)}, until \\w+ Dec 31(?: 2026)?$`),
      );
    });

    it("gives a row one trigger and a count of the rest", () => {
      const words = [
        "Pull request opened or updated",
        "Weekdays at 09:00 (Europe/Amsterdam)",
        "By hand",
      ];
      expect(
        triggerSummary(
          { type: "file", kinds: ["manual", "github", "schedule"], words },
          "Europe/Amsterdam",
        ),
      ).toBe("Pull request opened or updated +1");
      expect(
        triggerText(
          { type: "file", kinds: ["manual", "github", "schedule"], words },
          "Europe/Amsterdam",
        ),
      ).toBe(`Pull request opened or updated · Weekdays at ${clock(9, 0)}`);
      expect(
        triggerSummary(
          {
            type: "file",
            kinds: ["manual", "schedule"],
            words: ["Weekdays at 09:00 (Europe/Amsterdam)", "By hand"],
          },
          "Europe/Amsterdam",
        ),
      ).toBe(`Weekdays at ${clock(9, 0)}`);
      expect(triggerSummary({ type: "file", kinds: ["manual"], words: [] })).toBe("By hand");
    });

    it("wears the mark of the trigger that says most", () => {
      expect(
        triggerMark({ type: "file", kinds: ["manual", "schedule", "github"], words: [] }),
      ).toBe("github");
      expect(triggerMark({ type: "file", kinds: ["manual", "schedule"], words: [] })).toBe(
        "schedule",
      );
      expect(triggerMark({ type: "file", kinds: ["manual", "webhook"], words: [] })).toBe(
        "webhook",
      );
      expect(triggerMark({ type: "file", kinds: ["manual"], words: [] })).toBe("manual");
      expect(triggerMark({ type: "daily", time: "02:00" })).toBe("schedule");
      expect(triggerMark({ type: "github_mention", repo: "a/b" })).toBe("github");
    });

    it("reads a file id, and nothing else", () => {
      expect(fileRef("file:p-1:me:morning-digest")).toEqual({
        project_id: "p-1",
        scope: "me",
        name: "morning-digest",
      });
      // A project added by path has an id with a colon in it.
      expect(fileRef("file:caveman-repo:116a69dfc5562dff:project:fix-bug")).toEqual({
        project_id: "caveman-repo:116a69dfc5562dff",
        scope: "project",
        name: "fix-bug",
      });
      expect(fileRef("sched-7f3a")).toBeNull();
      expect(fileRef("file:p:team:x")).toBeNull();
    });

    it("reads the id of every file the runtime lists, underscores in its name too", () => {
      // .caveman/automations/nightly_report.yaml loads (NAME_RULE: lowercase letters, digits, - and _).
      expect(fileRef("file:p-1:project:nightly_report")).toEqual({
        project_id: "p-1",
        scope: "project",
        name: "nightly_report",
      });
      expect(fileRef("file:p-1:me:a_b-c")).toEqual({
        project_id: "p-1",
        scope: "me",
        name: "a_b-c",
      });
      expect(fileRef("file:p-1:project:_x")).toBeNull();
    });

    it("puts project, whose and trigger under the name", () => {
      expect(subline(file(), "caveman-cloud")).toBe(
        "caveman-cloud · Project · Issue labelled caveman",
      );
      expect(subline(file({ scope: "me" }), undefined)).toBe(
        "Missing project · Me · Issue labelled caveman",
      );
      expect(
        subline(file({ source: "app", trigger: { type: "daily", time: "02:00" } }), "api"),
      ).toBe(`api · Saved in the app · Daily at ${clock(2, 0)}`);
    });
  });

  describe("numbers", () => {
    it("always draws 30 days, oldest first", () => {
      expect(stripCells(undefined)).toHaveLength(30);
      expect(stripCells(["worked", "failed"]).slice(-3)).toEqual(["none", "worked", "failed"]);
      expect(stripCells(Array(40).fill("worked"))).toHaveLength(30);
      expect(stripLabel(stripCells(["worked", "worked", "failed"]))).toBe(
        "Last 30 days: 2 days worked, 1 failed",
      );
      expect(stripLabel(stripCells([]))).toBe("No runs in the last 30 days");
    });

    it("shows measured money, a dash for none", () => {
      expect(money(undefined)).toBe("—");
      expect(money(null)).toBe("—");
      expect(money(0)).toBe("$0");
      expect(money(0.004)).toBe("<$0.01");
      expect(money(14.2)).toBe("$14.20");
      expect(money(1204.5)).toBe("$1,205");
      expect(spendWord(0)).toBe("—");
      expect(spendWord(3.1)).toBe("$3.10");
    });

    it("reads durations at a glance", () => {
      expect(duration(400)).toBe("0s");
      expect(duration(41_000)).toBe("41s");
      expect(duration(125_000)).toBe("2m 05s");
      expect(duration(12 * 60_000 + 3000)).toBe("12m");
      expect(duration(64 * 60_000)).toBe("1h 04m");
    });

    it("says how long ago", () => {
      const now = Date.parse("2026-10-20T12:00:00Z");
      expect(ago(null, now)).toBe("—");
      expect(ago("2026-10-20T11:59:40Z", now)).toBe("just now");
      expect(ago("2026-10-20T10:00:00Z", now)).toBe("2h ago");
    });
  });

  describe("runs", () => {
    it("links a GitHub subject and names the rest", () => {
      expect(subjectView("github:acme/api#812")).toEqual({
        label: "#812",
        repo: "acme/api",
        url: "https://github.com/acme/api/issues/812",
      });
      expect(subjectView("github:acme/api@9e04c1a2b3")).toMatchObject({
        label: "9e04c1a",
        url: "https://github.com/acme/api/commit/9e04c1a2b3",
      });
      expect(subjectView("manual")).toEqual({ label: "By hand" });
      expect(subjectView("schedule:2026-10-20T09:00")).toEqual({ label: "On schedule" });
    });

    const run = (steps: RunRecord["steps"]): RunRecord =>
      ({
        run: "r",
        automation: "a",
        revision: "",
        trigger: { kind: "manual", subject: "manual", received_at: "" },
        concurrency_key: "",
        status: "running",
        reason: null,
        started_at: "",
        ended_at: null,
        environment: "",
        population: "agent",
        registry: "",
        budget: { limit_usd: 6, spent_usd: 1, label: "measured" },
        workspace: { computer: "this_mac", branch: "b", head: null },
        steps,
        outputs: [],
      }) as RunRecord;
    const attempt = (n: number, over: object = {}) => ({
      n,
      id: `r.s.${n}`,
      status: "succeeded" as const,
      reason: null,
      model: { asked: "base", resolved: "anthropic/claude-sonnet-5-5" },
      started_at: "",
      ended_at: null,
      checks: [],
      sha: null,
      ...over,
    });

    it("says what started a run", () => {
      expect(
        startedBy({ kind: "github", event: "issues.labeled", subject: "", received_at: "" }),
      ).toBe("issue labelled");
      expect(startedBy({ kind: "manual", subject: "manual", received_at: "" })).toBe(
        "started by hand",
      );
      expect(
        startedBy({ kind: "github", event: "check_suite.done", subject: "", received_at: "" }),
      ).toBe("check suite done");
    });

    it("names an attempt's model, its class and whether it escalated", () => {
      expect(
        attemptModel(
          attempt(2, {
            model: { asked: "frontier", resolved: "anthropic/claude-opus-5-5", via: "escalate" },
          }),
        ),
      ).toEqual({ cls: "frontier", model: "Opus 5.5", escalated: true });
      expect(
        attemptModel(
          attempt(1, { model: { asked: "openai/gpt-6-luna", resolved: "openai/gpt-6-luna" } }),
        ),
      ).toEqual({ model: "GPT-6 Luna", escalated: false });
    });

    it("says what the attempts were: first tries, retries, a bigger model", () => {
      expect(
        attemptsNote(
          run([
            { name: "a", status: "succeeded", reason: null, attempts: [attempt(1)] },
            { name: "b", status: "succeeded", reason: null, attempts: [attempt(1)] },
          ]),
        ),
      ).toBe("each step on its first try");
      expect(
        attemptsNote(
          run([
            {
              name: "a",
              status: "succeeded",
              reason: null,
              attempts: [
                attempt(1),
                attempt(2, { model: { asked: "frontier", resolved: "x", via: "escalate" } }),
              ],
            },
          ]),
        ),
      ).toBe("1 retry, 1 moved up a class");
      expect(
        attemptsNote(run([{ name: "a", status: "pending", reason: null, attempts: [] }])),
      ).toBe("none yet");
    });

    it("takes over the newest attempt of the step that runs now", () => {
      const r = run([
        { name: "triage", status: "succeeded", reason: null, attempts: [attempt(1)] },
        {
          name: "implement",
          status: "running",
          reason: null,
          attempts: [
            attempt(1, { status: "failed" }),
            attempt(2, { status: "running", workspace_id: "w-2" }),
          ],
        },
      ]);
      expect(liveAttempt(r)).toMatchObject({
        step: "implement",
        attempt: { n: 2, workspace_id: "w-2" },
      });
      expect(
        liveAttempt(
          run([{ name: "a", status: "succeeded", reason: null, attempts: [attempt(1)] }]),
        ),
      ).toBeNull();
    });
  });

  describe("the list", () => {
    const list = [
      file(),
      file({
        id: "file:p2:me:digest",
        title: "Morning digest",
        scope: "me",
        project_id: "p2",
        trigger: {
          type: "file",
          kinds: ["manual", "schedule"],
          words: ["Weekdays at 09:00", "By hand"],
        },
      }),
      file({
        id: "file:p2:project:flaky",
        title: "Fix flaky tests",
        project_id: "p2",
        on_default_branch: false,
        enabled: false,
      }),
      file({
        id: "file:p2:project:log",
        title: "Weekly changelog",
        project_id: "p2",
        diagnostics: 2,
        last_status: "failed",
      }),
      (({ scope: _scope, ...app }) => app)(
        file({
          id: "sched-1",
          title: "Nightly audit",
          source: "app",
          trigger: { type: "daily", time: "02:00" },
        }),
      ),
    ];
    const name = (id: string) => ({ p1: "caveman-cloud", p2: "caveman-code" })[id];
    const titles = (f: Partial<typeof NO_FILTER>) =>
      filterAutomations(list, { ...NO_FILTER, ...f }, name).map((a) => a.title);

    it("Mine is Me files and the app's own; All is everything", () => {
      expect(titles({ who: "mine" })).toEqual(["Morning digest", "Nightly audit"]);
      expect(titles({})).toHaveLength(5);
    });

    it("filters by project, trigger, state and words together", () => {
      expect(titles({ projects: ["p2"] })).toEqual([
        "Morning digest",
        "Fix flaky tests",
        "Weekly changelog",
      ]);
      expect(titles({ triggers: ["schedule"] })).toEqual(["Morning digest", "Nightly audit"]);
      expect(titles({ states: ["off_main"] })).toEqual(["Fix flaky tests"]);
      expect(titles({ states: ["errors", "off"] })).toEqual([
        "Fix flaky tests",
        "Weekly changelog",
      ]);
      expect(titles({ query: "cloud" })).toEqual(["Issue to PR", "Nightly audit"]);
      expect(titles({ query: "labelled", projects: ["p2"] })).toEqual([
        "Fix flaky tests",
        "Weekly changelog",
      ]);
    });
  });

  const explanation: AutomationExplanation = {
    automation: "issue-to-pr",
    scope: "project",
    path: ".caveman/automations/issue-to-pr.yaml",
    header: [
      {
        key: "description",
        value: "Turn issues labelled caveman into reviewed draft pull requests",
      },
      { key: "triggers", value: "Issue labelled caveman · By hand" },
      {
        key: "runs on",
        value: "This Mac",
        detail:
          "Triggers fire in Caveman Code, which polls GitHub, from the default branch's copy of this file.",
      },
      { key: "budget", value: "$6.00 per run, all attempts", source: "line 8" },
      {
        key: "worst case",
        value: "$6.00 or 1h 50m, whichever comes first",
        detail: "At most 5 attempts across 3 steps.",
      },
      {
        key: "levers",
        value: "Caveman harness: on",
        source: "every lever on vs off: 17.5% less cost per attempt (measured)",
      },
      { key: "lever", value: "Cache-stable prefix: on", source: "lossless (n=212)" },
      { key: "lever", value: "Engine compression: off", source: "evidence negative (n=9)" },
    ],
    steps: [
      {
        name: "triage",
        source: "automations/issue-to-pr.yaml:11",
        rows: [
          { key: "agent", value: "issue-triage", source: "agents/issue-triage.md" },
          { key: "engine", value: "caveman", source: "the new-chat default" },
          {
            key: "model",
            value: "fast · deepseek/deepseek-v4.1-flash",
            source: "class map: Settings > Models",
          },
          { key: "effort", value: "engine default" },
          {
            key: "computer",
            value: "readonly: a copy at the run's commit; changes are discarded",
            source: "default",
          },
          { key: "attempts", value: "1, at most 10m each", source: "default" },
        ],
      },
      {
        name: "implement",
        source: "automations/issue-to-pr.yaml:14",
        rows: [
          { key: "agent", value: "builder", source: "built-in" },
          { key: "engine", value: "caveman" },
          { key: "model", value: "base · anthropic/claude-sonnet-5-5" },
          {
            key: "escalate",
            value: "frontier · anthropic/claude-opus-5-5",
            detail: "Attempts 2-3.",
          },
          { key: "effort", value: "high", source: "line 19" },
          { key: "computer", value: "full: a worktree on branch caveman/issue-to-pr/<subject>" },
          { key: "attempts", value: "3, at most 30m each" },
          { key: "checks", value: "pnpm lint, pnpm test, agent:reviewer" },
          {
            key: "checker",
            value: "reviewer: base · anthropic/claude-sonnet-5-5",
            source: "the step's model",
          },
          { key: "runs if", value: "triage decided implement" },
          { key: "outputs", value: "github.pull_request, draft" },
        ],
      },
      {
        name: "ask",
        source: "automations/issue-to-pr.yaml:27",
        rows: [
          { key: "agent", value: "inline prompt", detail: '"Ask the author what is missing."' },
          { key: "model", value: "auto" },
          { key: "decides", value: "asked or skipped", source: "line 29" },
          { key: "computer", value: "none: no checkout" },
          { key: "attempts", value: "1, at most 10m each" },
          { key: "runs if", value: "triage decided needs_info" },
        ],
      },
    ],
  };

  describe("explain", () => {
    it("turns each step into a card", () => {
      const [triage, implement, ask] = stepCards(explanation);
      expect(triage).toMatchObject({
        name: "triage",
        agent: { name: "issue-triage", from: "agents/issue-triage.md" },
        model: { cls: "fast", model: "Deepseek V4.1 Flash" },
        computer: { kind: "readonly" },
        checks: [],
      });
      expect(triage!.effort).toBeUndefined();
      expect(triage!.attempts).toBe("Once, up to 10m");
      expect(triage!.runsIf).toBeUndefined();
      expect(implement).toMatchObject({
        model: { cls: "base", model: "Sonnet 5.5" },
        escalate: { cls: "frontier", model: "Opus 5.5", when: "Attempts 2-3" },
        effort: "high",
        computer: { kind: "full", words: "Edits its branch" },
        checks: ["pnpm lint", "pnpm test", "reviewer"],
        attempts: "Up to 3, 30m each",
        runsIf: "if triage decided implement",
        outputs: ["github.pull_request, draft"],
      });
      expect(ask).toMatchObject({
        agent: { name: "Inline prompt", prompt: "Ask the author what is missing." },
        model: { cls: "auto", model: "Caveman Auto" },
        computer: { kind: "none" },
        decides: "asked or skipped",
      });
      expect(implement!.checkers).toEqual({ reviewer: "the step's model" });
      const own = {
        ...explanation,
        steps: [
          {
            ...explanation.steps[1]!,
            rows: [
              {
                key: "checker",
                value: "reviewer: frontier · anthropic/claude-opus-5-5",
                source: "agents/reviewer.md",
              },
            ],
          },
        ],
      };
      expect(stepCards(own)[0]!.checkers).toEqual({ reviewer: "frontier · Opus 5.5" });
      expect(triage!.checkers).toEqual({});
    });

    it("states the header once, levers with their evidence verbatim", () => {
      const h = headerFacts(explanation);
      expect(h).toMatchObject({
        triggers: "Issue labelled caveman · By hand",
        runsOn: "This Mac",
        budget: "$6.00 per run, all attempts",
        worstCase: "$6.00 or 1h 50m, whichever comes first",
      });
      expect(leversOf(explanation)).toEqual([
        {
          label: "Caveman harness",
          on: true,
          evidence: "every lever on vs off: 17.5% less cost per attempt (measured)",
        },
        { label: "Cache-stable prefix", on: true, evidence: "lossless (n=212)", detail: true },
        {
          label: "Engine compression",
          on: false,
          evidence: "evidence negative (n=9)",
          detail: true,
        },
      ]);
    });

    it("shows the one harness row, its levers as detail, and never claims every step when engines differ", () => {
      const harness = {
        label: "Caveman harness",
        on: true,
        evidence: "every lever on vs off: 17.5% less cost per attempt (measured)",
      };
      expect(leverView(explanation)).toEqual({
        main: [harness],
        detail: [
          { label: "Cache-stable prefix", on: true, evidence: "lossless (n=212)", detail: true },
          {
            label: "Engine compression",
            on: false,
            evidence: "evidence negative (n=9)",
            detail: true,
          },
        ],
        steps: null,
      });
      // An older explain marks nothing: its harness row is found by name, and with none, every lever shows.
      const old = (rows: AutomationExplanation["header"]) => ({
        ...explanation,
        header: [...explanation.header.filter((r) => !r.key.startsWith("lever")), ...rows],
      });
      expect(
        leverView(
          old([
            { key: "levers", value: "Caveman harness: on" },
            { key: "levers", value: "Tool-output caps: on" },
          ]),
        ),
      ).toMatchObject({
        main: [{ label: "Caveman harness" }],
        detail: [{ label: "Tool-output caps" }],
      });
      expect(
        leverView(
          old([
            { key: "levers", value: "Tool-output caps: on" },
            { key: "levers", value: "Terse turns: off" },
          ]),
        ),
      ).toMatchObject({
        main: [{ label: "Tool-output caps" }, { label: "Terse turns" }],
        detail: [],
      });
      // Steps on different engines: levers live on the steps that have them.
      const row = { key: "levers", value: "Caveman harness: on", source: harness.evidence };
      const perStep: AutomationExplanation = {
        ...explanation,
        header: explanation.header.filter((r) => !r.key.startsWith("lever")),
        steps: explanation.steps.map((st, i) => ({
          ...st,
          rows: [...st.rows, i === 1 ? { key: "levers", value: "none reported for codex" } : row],
        })),
      };
      expect(leverView(perStep)).toMatchObject({
        main: [{ label: "Caveman harness" }],
        steps: ["triage", "ask"],
      });
    });

    it("reads a model row class first, and the older form", () => {
      expect(modelView({ value: "base · anthropic/claude-sonnet-5-5" })).toEqual({
        cls: "base",
        model: "Sonnet 5.5",
      });
      expect(modelView({ value: "anthropic/claude-sonnet-5-5 (base)" })).toEqual({
        cls: "base",
        model: "Sonnet 5.5",
      });
      expect(modelView({ value: "fast", detail: "No fast model is set for codex here." })).toEqual({
        cls: "fast",
        model: "not set here",
        detail: "No fast model is set for codex here.",
      });
      expect(modelView({ value: "fast (resolves when Caveman Code runs)" })).toMatchObject({
        cls: "fast",
        model: "set when it runs",
      });
      expect(modelView({ value: "auto" })).toEqual({ cls: "auto", model: "Caveman Auto" });
      expect(modelView({ value: "openai/gpt-6-luna" })).toEqual({ model: "GPT-6 Luna" });
    });

    it("reads the budget and the conditions", () => {
      expect(budgetUsd(explanation)).toBe(6);
      expect(budgetUsd(undefined)).toBeUndefined();
      expect(conditionParts("if triage decided implement and lint failed")).toEqual([
        { step: "triage", value: "implement" },
        { step: "lint", value: "failed" },
      ]);
    });

    it("lists the agents a file uses, agent checks included, once each", () => {
      expect(agentsUsed(explanation)).toEqual([
        { name: "issue-triage", from: "agents/issue-triage.md" },
        { name: "builder", from: "built-in" },
        { name: "reviewer" },
      ]);
    });
  });

  describe("files", () => {
    it("keeps the schema line on automation files only", () => {
      expect(withSchemaLine("a.yaml", "version: 1\n")).toBe(`${SCHEMA_LINE}\nversion: 1\n`);
      expect(withSchemaLine("a.yaml", `${SCHEMA_LINE}\nversion: 1\n`)).toBe(
        `${SCHEMA_LINE}\nversion: 1\n`,
      );
      expect(withSchemaLine(".caveman/agents/x.md", "---\n")).toBe("---\n");
    });

    it("names a file from words", () => {
      expect(slug("Fix flaky tests!")).toBe("fix-flaky-tests");
      expect(slug("2024 changelog")).toBe("changelog");
      expect(slug("   ")).toBe("automation");
      expect(slug("a".repeat(60))).toHaveLength(40);
    });

    it("jumps to a line and column", () => {
      const text = "ab\ncdef\ng";
      expect(offsetOf(text, 1, 1)).toBe(0);
      expect(offsetOf(text, 2, 3)).toBe(5);
      expect(offsetOf(text, 2, 99)).toBe(7);
      expect(offsetOf(text, 9, 1)).toBe(text.length);
    });

    it("counts problems in words", () => {
      const d = (severity: "error" | "warning") => ({
        path: "a",
        line: 1,
        column: 1,
        severity,
        code: "x",
        message: "",
      });
      expect(problemsWord([])).toBe("No problems");
      expect(problemsWord([d("error"), d("error"), d("warning")])).toBe("2 errors, 1 warning");
    });

    it("writes an app-saved automation as a one-step file", () => {
      const yaml = legacyToYaml(
        file({
          source: "app",
          title: "Nightly audit: deps",
          prompt: "Run pnpm audit.\nOpen one issue.",
          trigger: { type: "daily", time: "02:00", weekdays: [5, 1] },
        }),
        "Europe/Amsterdam",
      );
      expect(yaml).toContain(
        'schedule: { at: "02:00", timezone: Europe/Amsterdam, weekdays: [mon, fri] }',
      );
      expect(yaml).toContain('description: "Nightly audit: deps"');
      expect(yaml).toContain("    prompt: |\n      Run pnpm audit.\n      Open one issue.\n");
      expect(
        legacyToYaml(
          file({ source: "app", trigger: { type: "interval", every_minutes: 120 } }),
          "UTC",
        ),
      ).toContain("schedule: { every: 2h }");
      expect(
        legacyToYaml(
          file({ source: "app", trigger: { type: "github_mention", repo: "a/b" } }),
          "UTC",
        ),
      ).toContain("github: { event: issue_comment.created, mention: true }");
      expect(
        legacyToYaml(
          file({ source: "app", trigger: { type: "once", run_at: "2026-11-09T08:00:00.000Z" } }),
          "Europe/Amsterdam",
        ),
      ).toContain('schedule: { once: "2026-11-09 09:00", timezone: Europe/Amsterdam }');
      expect(
        legacyToYaml(
          file({
            source: "app",
            trigger: { type: "monthly", time: "18:00", days: [1, -1], max_runs: 6 },
          }),
          "UTC",
        ),
      ).toContain('schedule: { at: "18:00", timezone: UTC, monthdays: [1, last], count: 6 }');
      expect(
        legacyToYaml(
          file({
            source: "app",
            trigger: {
              type: "cron",
              expression: "0 9 * * 1-5",
              timezone: "America/New_York",
              until: "2027-07-01T03:59:59.999Z",
            },
          }),
          "UTC",
        ),
      ).toContain(
        'schedule: { cron: "0 9 * * 1-5", timezone: America/New_York, until: "2027-06-30" }',
      );
      expect(
        legacyToYaml(
          file({
            source: "app",
            trigger: {
              type: "daily",
              time: "10:00",
              weekdays: [1],
              every_weeks: 2,
              start_at: "2026-11-09T00:00:00.000Z",
            },
          }),
          "UTC",
        ),
      ).toContain(
        'schedule: { at: "10:00", timezone: UTC, weekdays: [mon], every: 2w, start: "2026-11-09" }',
      );
      expect(
        legacyCanBeFile(file({ source: "app", trigger: { type: "daily", time: "02:00" } })),
      ).toBe(true);
      expect(
        legacyCanBeFile(
          file({
            source: "app",
            trigger: { type: "webhook", path: "/h/x", url: null, signed: false },
          }),
        ),
      ).toBe(false);
      expect(legacyCanBeFile(file())).toBe(false);
    });

    it("writes a file that loads, with the title as its description, whatever the title holds", () => {
      const titles = [
        "Daily standup summary",
        "Nightly audit: deps",
        "[Daily] standup summary",
        "@team digest",
        '"Weekly" report',
        "*nightly* audit",
        "> release notes",
        "{ops} cleanup",
        "`deps` audit",
        "- todo # later",
        "yes",
      ];
      const loaded = titles.map((title) => {
        const text = legacyToYaml(
          file({
            source: "app",
            title,
            prompt: "Summarise yesterday's notes.",
            trigger: { type: "daily", time: "09:00" },
          }),
          "Europe/Amsterdam",
        );
        const { file: f, diagnostics } = parseAutomation({
          path: ".caveman/local/automations/x.yaml",
          text,
        });
        return {
          description: f?.description,
          errors: diagnostics
            .filter((d) => d.severity === "error")
            .map((d) => `${d.code}: ${d.message}`),
        };
      });
      expect(loaded).toEqual(titles.map((title) => ({ description: title, errors: [] })));
    });

    it("an agent's schedule on Cloud waits for the person, keeps UTC, and never becomes a file of this Mac's", () => {
      const onCloud = file({
        source: "app",
        host: "cloud",
        awaiting_approval: true,
        trigger: { type: "daily", time: "02:00", timezone: "UTC" },
      });
      expect(awaitingAllow(onCloud)).toBe(true);
      expect(awaitingAllow(file({ source: "app" }))).toBe(false);
      expect(onCloudSchedule(onCloud)).toBe(true);
      // A Cloud file is not one: it is deployed, not allowed.
      expect(onCloudSchedule(file({ host: "cloud" }))).toBe(false);
      expect(legacyCanBeFile(onCloud)).toBe(false);
      expect(triggerText(onCloud.trigger, "Europe/Amsterdam")).toBe("Daily at 2:00 AM (UTC)");
      expect(triggerText(onCloud.trigger, "UTC")).toBe("Daily at 2:00 AM");
      expect(deleteWords(onCloud).confirm).toMatch(/stops on its Cloud computer/);
    });
  });

  describe("deliveries", () => {
    const d = (over: Partial<Parameters<typeof deliveryView>[0]> = {}) => ({
      outcome: "",
      error: null,
      ...over,
    });

    it("links a started event's run, with what it was about", () => {
      expect(
        deliveryView(
          d({
            status: "started",
            outcome: "Started r_4f1a.",
            run_id: "r_4f1a",
            event: "issues.labeled",
            subject: "github:acme/api#812",
            subject_title: "Export ignores currency",
          }),
        ),
      ).toEqual({
        tone: "admitted",
        words: "Started a run",
        runId: "r_4f1a",
        event: "issue labelled",
        subject: {
          label: "#812",
          title: "Export ignores currency",
          repo: "acme/api",
          url: "https://github.com/acme/api/issues/812",
        },
      });
    });

    it("says a refusal's reason in words, the runtime's sentence beneath, red", () => {
      const why = "Opened by an outside contributor; outsiders never start runs on This Mac.";
      expect(
        deliveryView(d({ status: "refused", reason: "policy_denied", outcome: why, error: why })),
      ).toMatchObject({ tone: "refused", words: "Refused by a safety rule", detail: why });
      expect(
        deliveryView(d({ status: "refused", reason: "needs_isolation", outcome: "x" })),
      ).toMatchObject({ tone: "refused", words: "Refused: it needs an isolated computer" });
      // A run reason with no delivery words of its own reads as the run reason.
      expect(
        deliveryView(d({ status: "refused", reason: "deadline", outcome: "x" })),
      ).toMatchObject({ tone: "refused", words: "Refused: hit the 2 hour run limit" });
      // A reason this page has never heard of: the runtime's sentence.
      expect(
        deliveryView(
          d({
            status: "refused",
            reason: "fork_head",
            outcome: "Fork pull requests never start automations.",
          }),
        ),
      ).toMatchObject({ tone: "refused", words: "Fork pull requests never start automations." });
    });

    it("keeps a skipped event grey", () => {
      expect(
        deliveryView(
          d({ status: "skipped", reason: "skipped_overlap", outcome: "x", event: "schedule" }),
        ),
      ).toMatchObject({
        tone: "ignored",
        words: "Skipped: its last run was still going",
        event: "schedule",
      });
      expect(
        deliveryView(d({ status: "skipped", outcome: "Label bug, not caveman." })),
      ).toMatchObject({ tone: "ignored", words: "Skipped" });
    });

    it("reads the older started/refused outcomes and an app-saved webhook's codes", () => {
      expect(deliveryView(d({ outcome: "started r_91" }))).toMatchObject({
        tone: "admitted",
        runId: "r_91",
      });
      expect(
        deliveryView(d({ outcome: "refused: policy_denied", error: "From a fork." })),
      ).toMatchObject({
        tone: "refused",
        words: "Refused by a safety rule",
        detail: "From a fork.",
      });
      expect(deliveryView(d({ outcome: "refused: mystery" }))).toMatchObject({
        tone: "refused",
        words: "Refused",
      });
      expect(deliveryView(d({ outcome: "accepted" }))).toMatchObject({
        tone: "admitted",
        words: "Started a run",
      });
      expect(deliveryView(d({ outcome: "rejected_signature" }))).toMatchObject({
        tone: "refused",
        words: "Refused: the signature didn't match",
      });
      expect(
        deliveryView(d({ outcome: "filtered", error: "Filter 1 (body.action) did not match." })),
      ).toMatchObject({
        tone: "ignored",
        words: "Skipped by its filters",
        detail: "Filter 1 (body.action) did not match.",
      });
      expect(deliveryView(d({ outcome: "coalesced" }))).toMatchObject({
        tone: "ignored",
        words: "Folded into a waiting run",
      });
      expect(deliveryView(d({ outcome: "ignored_label" }))).toMatchObject({
        tone: "ignored",
        words: "Ignored",
      });
      expect(deliveryView(d({ outcome: "something_new" }))).toMatchObject({
        tone: "ignored",
        words: "Something new",
      });
    });
  });

  describe("subjects", () => {
    it("names issues, comments, CI, pushes and the rest", () => {
      expect(subjectView("github:acme/api#12/comment/991")).toEqual({
        label: "#12 · comment",
        repo: "acme/api",
        url: "https://github.com/acme/api/issues/12#issuecomment-991",
      });
      expect(subjectView("github:acme/api/actions/ci.yml@main", "CI")).toMatchObject({
        label: "ci @ main",
        title: "CI",
        url: "https://github.com/acme/api/actions",
      });
      expect(subjectView("github:acme/api/actions/18334")).toMatchObject({
        label: "CI run 18334",
        url: "https://github.com/acme/api/actions/runs/18334",
      });
      expect(subjectView("github:acme/api@9e04c1a2b3d4", "Fix the export")).toMatchObject({
        label: "9e04c1a",
        title: "Fix the export",
      });
      expect(subjectView("manual:01jbx")).toEqual({ label: "By hand" });
      expect(
        subjectView("github:acme/api#12", undefined, "https://github.com/acme/api/pull/12"),
      ).toMatchObject({ url: "https://github.com/acme/api/pull/12" });
    });

    it("leads a run's page with its subject and title, never its id", () => {
      const trigger = {
        kind: "github" as const,
        event: "issues.labeled",
        subject: "github:acme/api#1841",
        subject_title: "Fix the off-by-one",
        received_at: "",
      };
      expect(subjectLine(subjectView(trigger.subject, trigger.subject_title))).toBe(
        "#1841 · Fix the off-by-one",
      );
      expect(runHeading({ automation: "issue-to-pr", trigger })).toBe("#1841 · Fix the off-by-one");
      expect(
        runHeading({
          automation: "issue-to-pr",
          trigger: { kind: "manual", subject: "manual:01j", received_at: "" },
        }),
      ).toBe("A run by hand");
      expect(
        runHeading({
          automation: "digest",
          trigger: { kind: "schedule", subject: "schedule:2026-10-20T09:00", received_at: "" },
        }),
      ).toBe("A scheduled run");
      expect(
        runHeading({
          automation: "agent-builder",
          trigger: {
            kind: "manual",
            event: "agent.run",
            subject: "manual:01j",
            subject_title: "Add a --json flag",
            received_at: "",
          },
        }),
      ).toBe("Add a --json flag");
      expect(
        runHeading({
          automation: "agent-builder",
          trigger: { kind: "manual", event: "agent.run", subject: "manual:01j", received_at: "" },
        }),
      ).toBe("builder, run by hand");
    });

    it("reads what the person typed as the run's subject", () => {
      expect(subjectFrom("", "acme/api")).toBeNull();
      expect(subjectFrom(" #12 ", "acme/api")).toEqual({
        subject: "github:acme/api#12",
        number: "12",
      });
      expect(subjectFrom("12", undefined)).toMatchObject({
        error: expect.stringContaining("owner/repo#12"),
      });
      expect(subjectFrom("other/repo#7", "acme/api")).toEqual({
        subject: "github:other/repo#7",
        number: "7",
      });
      expect(subjectFrom("https://github.com/acme/api/pull/31", undefined)).toEqual({
        subject: "github:acme/api#31",
        number: "31",
      });
      expect(subjectFrom("twelve", "acme/api")).toMatchObject({ error: expect.any(String) });
    });

    it("shows a manual run's inputs when the runtime sends them", () => {
      expect(
        inputsWord({ kind: "manual", subject: "manual:x", inputs: { issue: "1850", tone: "" } }),
      ).toBe("issue=1850");
      expect(inputsWord({ kind: "manual", subject: "manual:x" })).toBeNull();
    });
  });

  describe("warnings vs errors", () => {
    it("only errors block a run; warnings are counted apart", () => {
      expect(problemsOf(file({ diagnostics: 3, errors: 1 }))).toEqual({ errors: 1, warnings: 2 });
      expect(canRun(file({ diagnostics: 2, errors: 0 }))).toBe(true);
      expect(canRun(file({ diagnostics: 2, errors: 1 }))).toBe(false);
      // A runtime that predates `errors` counts every problem as one, as it refuses them.
      expect(problemsOf(file({ diagnostics: 2 }))).toEqual({ errors: 2, warnings: 0 });
      expect(countsWord({ errors: 0, warnings: 2 })).toBe("2 warnings");
      expect(countsWord({ errors: 1, warnings: 1 })).toBe("1 error, 1 warning");
    });

    it("filters Has errors by errors only", () => {
      const list = [
        file({ id: "file:p:project:a", title: "a", diagnostics: 2, errors: 0 }),
        file({ id: "file:p:project:b", title: "b", diagnostics: 1, errors: 1 }),
      ];
      expect(
        filterAutomations(list, { ...NO_FILTER, states: ["errors"] }, () => undefined).map(
          (a) => a.title,
        ),
      ).toEqual(["b"]);
    });

    it("asks first when it takes inputs or a subject", () => {
      expect(needsForm(file())).toBe(false);
      expect(needsForm(file({ inputs: [{ name: "issue", required: true }] }))).toBe(true);
      expect(needsForm(file({ takes_subject: "issue" }))).toBe(true);
    });
  });

  describe("triggers off", () => {
    const now = new Date(2026, 9, 20, 12, 0).getTime();

    it("says why an on automation's triggers don't fire, instead of looking on", () => {
      const why = "Sign in to GitHub in Settings > Accounts.";
      expect(triggersOff(file({ triggers_off_reason: why }))).toEqual({
        label: "Triggers off",
        reason: why,
      });
      expect(
        lastRunView(
          file({ triggers_off_reason: why, last_run_at: new Date(now - 3_600_000).toISOString() }),
          now,
        ),
      ).toEqual({ kind: "off", text: "Triggers off", title: why });
      // Off is off: the switch says so.
      expect(triggersOff(file({ enabled: false, triggers_off_reason: why }))).toBeNull();
      expect(
        filterAutomations(
          [file({ triggers_off_reason: why })],
          { ...NO_FILTER, states: ["triggers_off"] },
          () => undefined,
        ),
      ).toHaveLength(1);
    });

    it("names the default branch a Project file is not on yet", () => {
      expect(triggersOff(file({ on_default_branch: false, default_branch: "trunk" }))).toEqual({
        label: "Not on trunk",
        reason: expect.stringContaining("from trunk only"),
      });
      // Its own sentence, whatever the runtime's says (that one would only say "not on main" again).
      expect(
        triggersOff(file({ on_default_branch: false, triggers_off_reason: "Not on main yet." })),
      ).toEqual({
        label: "Not on main",
        reason: "Project files trigger from main only. Merge this one to turn its triggers on.",
      });
    });

    it("never says triggers off for one that only runs by hand", () => {
      const manual = file({
        trigger: { type: "file", kinds: ["manual"], words: ["By hand"] },
        on_default_branch: false,
        triggers_off_reason: "x",
        last_run_at: new Date(now - 600_000).toISOString(),
      });
      expect(triggersOff(manual)).toBeNull();
      expect(lastRunView(manual, now)).toEqual({ kind: "ago", text: "10m ago" });
    });

    it("says when a schedule runs next on its own, naming this computer's zone only beside another zone's schedule", () => {
      const at = new Date(2026, 9, 26, 9, 0);
      const day = at
        .toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" })
        .replace(/,/g, "");
      expect(nextRunWord(at, undefined, "Europe/Amsterdam")).toBe(
        `Next run ${day}, ${clock(9, 0)}`,
      );
      expect(nextRunWord(at, "Europe/Amsterdam", "Europe/Amsterdam")).toBe(
        `Next run ${day}, ${clock(9, 0)}`,
      );
      expect(nextRunWord(at, "Asia/Tokyo", "Europe/Amsterdam")).toMatch(
        new RegExp(`^Next run ${day}, ${clock(9, 0)} \\S+$`),
      );
      // The list says when it starts, not when next: that is the trigger's own line on its page.
      expect(lastRunView(file({ next_run_at: at.toISOString() }), now)).toEqual({
        kind: "ago",
        text: "—",
      });
      expect(lastRunView(file({ runs_running: 1 }), now)).toEqual({
        kind: "running",
        text: "Running",
      });
    });
  });

  describe("notices", () => {
    it("says which file took a new name", () => {
      expect(renamedWords(undefined)).toBeNull();
      expect(
        renamedWords([
          {
            from: ".caveman/automations/pr-review.yaml",
            to: ".caveman/automations/pr-review-2.yaml",
          },
        ]),
      ).toBe("pr-review.yaml was taken, so this one is pr-review-2.yaml.");
      expect(
        renamedWords([
          { from: "a/x.yaml", to: "a/x-2.yaml" },
          { from: "b/r.md", to: "b/r-2.md" },
        ]),
      ).toBe("Some names were taken, so these got new ones: x-2.yaml, r-2.md.");
    });

    it("says what deleting a Project file does to main's copy", () => {
      expect(deleteWords(file({ path: ".caveman/automations/issue-to-pr.yaml" })).done).toBe(
        "Deleted here. main's copy stays until you merge the deletion.",
      );
      expect(
        deleteWords(file({ path: ".caveman/automations/x.yaml", on_default_branch: false })).done,
      ).toBe("Deleted .caveman/automations/x.yaml.");
      expect(
        deleteWords(file({ path: ".caveman/local/automations/x.yaml", scope: "me" })).confirm,
      ).toBe("This deletes .caveman/local/automations/x.yaml. Its runs stay in the record.");
    });
  });

  describe("templates", () => {
    const t = (
      id: string,
      category: AutomationTemplateSummary["category"],
      chips: string[] = ["GitHub"],
    ): AutomationTemplateSummary => ({
      id,
      title: id,
      category,
      summary: `${id} summary`,
      chips,
      scope: "project",
      host: "this-mac",
      paths: [],
      steps: [],
    });
    const list = [
      t("changelog", "Chores and reports", ["Schedule"]),
      t("pr-review", "Review"),
      t("issue-to-pr", "Issues and PRs"),
      t("security", "Review"),
    ];

    it("offers only categories that have templates, with counts", () => {
      expect(templateTabs(list)).toEqual([
        { value: "all", label: "All", count: 4 },
        { value: "Review", label: "Review", count: 2 },
        { value: "Issues and PRs", label: "Issues and PRs", count: 1 },
        { value: "Chores and reports", label: "Chores and reports", count: 1 },
      ]);
    });

    it("orders by category and searches titles, summaries and chips", () => {
      expect(filterTemplates(list, "all", "").map((x) => x.id)).toEqual([
        "pr-review",
        "security",
        "issue-to-pr",
        "changelog",
      ]);
      expect(filterTemplates(list, "all", "schedule").map((x) => x.id)).toEqual(["changelog"]);
      expect(filterTemplates(list, "Review", "sec").map((x) => x.id)).toEqual(["security"]);
    });
  });

  describe("agent run rows", () => {
    it("a review that asked for changes says so instead of Worked", () => {
      expect(agentRunWord({ status: "succeeded", steps: [{ decision: "request_changes" }] })).toBe(
        "Asked for changes",
      );
      expect(agentRunWord({ status: "succeeded", steps: [{ decision: "approve" }] })).toBe(
        "Approved",
      );
      expect(agentRunWord({ status: "succeeded", steps: [{}] })).toBe("Worked");
      expect(agentRunWord({ status: "failed", steps: [{ decision: "approve" }] })).toBe("Failed");
    });
  });

  describe("a run as its thread", () => {
    it("shows the newest attempt that has a chat; a command step has none", () => {
      const tried: ReadonlyArray<{ n: number; workspace_id?: string }> = [
        { n: 1, workspace_id: "w1" },
        { n: 2, workspace_id: "w2" },
        { n: 3 },
      ];
      expect(threadOf({ attempts: tried })).toEqual({ n: 2, workspace_id: "w2" });
      expect(threadOf({ attempts: tried.slice(2) })).toBeNull();
      expect(threadOf({ attempts: [] })).toBeNull();
    });

    it("says what started it in a few words", () => {
      const at = { received_at: "2026-10-27T09:00:00Z" };
      expect(
        runWho({
          automation: "readme-check",
          trigger: { kind: "manual", subject: "manual", ...at },
        }),
      ).toBe("By hand");
      expect(
        runWho({
          automation: "agent-reviewer",
          trigger: { kind: "manual", subject: "manual", ...at },
        }),
      ).toBe("Agent run");
      expect(
        runWho({
          automation: "digest",
          trigger: { kind: "schedule", subject: "schedule:2026-10-27T09:00", ...at },
        }),
      ).toBe("On schedule");
      expect(
        runWho({
          automation: "pr-review",
          trigger: {
            kind: "github",
            event: "pull_request.opened",
            subject: "github:acme/api#12",
            subject_title: "Fix the retry",
            ...at,
          },
        }),
      ).toBe("#12 · Fix the retry");
    });

    it("reads a schedule's own zone from the runtime's words", () => {
      expect(
        scheduleZoneOf({
          type: "file",
          kinds: ["manual", "schedule"],
          words: ["Weekdays at 09:00 (Europe/Amsterdam)", "By hand"],
        }),
      ).toBe("Europe/Amsterdam");
      expect(
        scheduleZoneOf({ type: "file", kinds: ["manual", "schedule"], words: ["Every 1h"] }),
      ).toBeUndefined();
      expect(scheduleZoneOf({ type: "daily", time: "09:00" })).toBeUndefined();
    });
  });
});

describe("routes/automations/webhook-rules", () => {
  // A webhook automation's filters and dedupe: as words, and as the rows its editor saves (T3's #22194, #22234, #23282).

  const stored: Filter[] = [
    { path: "headers.x-github-event", op: "equals", value: "issues" },
    { path: "body.action", op: "in", value: ["opened", "reopened"] },
    { path: "body.issue.labels[].name", op: "not_equals", value: "wontfix" },
    { path: "query.source", op: "starts_with", value: "gh" },
    { path: "body.sender", op: "exists" },
  ];

  describe("webhook rules as words", () => {
    test("each filter as one line, each dedupe rule as a sentence", () => {
      expect(stored.map(filterWords)).toEqual([
        "headers.x-github-event equals issues",
        "body.action is one of opened, reopened",
        "body.issue.labels[].name does not equal wontfix",
        "query.source starts with gh",
        "body.sender exists",
      ]);
      expect(dedupeWords(undefined)).toEqual([]);
      expect(
        dedupeWords({
          replay_key: "{{headers.x-github-delivery}}",
          coalesce_key: "{{body.issue.number}}",
        }),
      ).toEqual([
        "Skips a request whose {{headers.x-github-delivery}} it saw in the last 7 days",
        "Runs once for requests with the same {{body.issue.number}} within 2 minutes, on the latest",
      ]);
      expect([10, 60, 90, 300, 3600, 7200].map(windowWords)).toEqual([
        "10 seconds",
        "1 minute",
        "90 seconds",
        "5 minutes",
        "1 hour",
        "2 hours",
      ]);
    });
  });

  describe("the editor's rows", () => {
    test("stored filters round-trip through the rows unchanged", () => {
      const rows = filterDrafts(stored);
      expect(rows.map((r) => r.value)).toEqual(["issues", "opened, reopened", "wontfix", "gh", ""]);
      const parsed = parseFilters(rows);
      expect(parsed).toEqual({ filters: stored });
      expect(filtersChanged(rows, rows)).toBe(false);
    });

    test("a row that would not save says which and why", () => {
      const row = (path: string, op: Filter["op"], value = "") => ({
        ...emptyFilter(),
        path,
        op,
        value,
      });
      expect(
        parseFilters([row("body.action", "equals", "opened"), row("env.HOME", "exists")]),
      ).toEqual({
        error: expect.stringMatching(/^Filter 2 needs a path under body, headers or query/),
      });
      expect(parseFilters([row("body.action", "in", " , ")])).toEqual({
        error: expect.stringMatching(/at least one value/),
      });
      expect(parseFilters([row("body.action", "equals")])).toEqual({
        error: expect.stringMatching(/and a value/),
      });
      expect(parseFilters(Array.from({ length: 17 }, () => row("body", "exists")))).toEqual({
        error: "Use at most 16 filters.",
      });
      // An `in` list is trimmed, and its empty entries dropped.
      expect(parseFilters([row(" body.action ", "in", "opened,  reopened ,")])).toEqual({
        filters: [{ path: "body.action", op: "in", value: ["opened", "reopened"] }],
      });
    });

    test("a change to the rows is one: an edit, a test switched, a row added or removed", () => {
      const rows = filterDrafts(stored);
      expect(
        filtersChanged(
          rows,
          rows.map((r, i) => (i === 0 ? { ...r, value: "push" } : r)),
        ),
      ).toBe(true);
      expect(
        filtersChanged(
          rows,
          rows.map((r, i) => (i === 0 ? { ...r, op: "starts_with" as const } : r)),
        ),
      ).toBe(true);
      expect(filtersChanged(rows, rows.slice(1))).toBe(true);
      // An `exists` row's value field is not shown, so what it holds is no change.
      expect(
        filtersChanged(
          rows,
          rows.map((r, i) => (i === 4 ? { ...r, value: "x" } : r)),
        ),
      ).toBe(false);
    });

    test("dedupe fields: empty keys turn it off, a key must read the request, the window is whole seconds 10 to 3600", () => {
      const saved = dedupeDraft({
        replay_key: "{{headers.x-github-delivery}}",
        coalesce_key: "{{body.id}}",
        coalesce_window_seconds: 300,
      });
      expect(saved).toEqual({
        replay: "{{headers.x-github-delivery}}",
        coalesce: "{{body.id}}",
        window: "300",
      });
      expect(parseDedupe(saved)).toEqual({
        dedupe: {
          replay_key: "{{headers.x-github-delivery}}",
          coalesce_key: "{{body.id}}",
          coalesce_window_seconds: 300,
        },
      });
      expect(parseDedupe({ replay: "", coalesce: "", window: "" })).toEqual({ dedupe: {} });
      // A window without a key to fold by is dropped.
      expect(parseDedupe({ replay: "", coalesce: "", window: "60" })).toEqual({ dedupe: {} });
      expect(parseDedupe({ replay: "always", coalesce: "", window: "" })).toEqual({
        error: expect.stringMatching(/request placeholder/),
      });
      expect(parseDedupe({ replay: "", coalesce: "{{env.HOME}}", window: "" })).toEqual({
        error: expect.stringMatching(/request placeholder/),
      });
      expect(parseDedupe({ replay: "", coalesce: "{{body.id}}", window: "5" })).toEqual({
        error: "The window is whole seconds from 10 to 3600.",
      });
      expect(parseDedupe({ replay: "", coalesce: "{{body.id}}", window: "12.5" })).toEqual({
        error: "The window is whole seconds from 10 to 3600.",
      });
      expect(dedupeChanged(saved, saved)).toBe(false);
      expect(dedupeChanged(saved, { ...saved, replay: " {{headers.x-github-delivery}} " })).toBe(
        false,
      );
      expect(dedupeChanged(saved, { ...saved, replay: "" })).toBe(true);
    });
  });
});
