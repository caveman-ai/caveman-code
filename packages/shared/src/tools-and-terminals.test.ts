import * as NodeVM from "node:vm";
import * as Schema from "effect/Schema";
import {
  CAVEMAN_CODE_MCP_TOOL_NAMES,
  resolveCavemanMcpSummaryAction,
  resolveCavemanMcpToolDefinition,
  resolveCavemanMcpToolId,
  resolveCavemanMcpToolPresentation,
} from "./cavemanMcpToolPresentation.ts";
import {
  injectMcpAppCookieBootstrap,
  injectMcpAppCsp,
  injectMcpAppThemeBootstrap,
  mcpAppContentSecurityPolicy,
  mcpAppToolCallableByApp,
  readMcpAppCsp,
  readMcpAppReference,
  readMcpAppResourceUri,
} from "./mcpApp.ts";
import { getTerminalLabel, nextTerminalId, resolveTerminalSessionLabel } from "./terminalLabels.ts";
import {
  EMPTY_TERMINAL_OUTPUT,
  TERMINAL_OUTPUT_TAIL_CHARS,
  TERMINAL_PALETTES,
  appendTerminalOutput,
  normalizeTerminalOutput,
  terminalOutputPlainText,
  terminalOutputResumeText,
  terminalOutputSpans,
  terminalOutputTail,
  type TerminalOutputState,
} from "./terminalOutput.ts";
import {
  classifyToolActivity,
  claudeSkillInvocation,
  collectToolFilePaths,
  deriveToolActivityPresentation,
  dynamicToolSurface,
  dynamicToolTitle,
  formatReadToolLabel,
  formatSearchToolLabel,
  mergeToolActivityData,
} from "./toolActivity.ts";
import {
  MAX_TOOL_OUTPUT_IMAGES,
  compactDynamicToolOutput,
  omitToolOutputImageData,
  toolOutputImages,
  toolOutputIndicatesFailure,
} from "./toolOutput.ts";
import {
  DEFAULT_TERMINAL_ID,
  TerminalOpenInput,
  type TerminalSummary,
} from "@caveman-app/protocol";
import { describe, expect, it } from "vitest";

describe("cavemanMcpToolPresentation", () => {
  // Ported from T3 Code (MIT), packages/shared/src/t3McpToolPresentation.test.ts @ ab3a3cd1.

  describe("resolveCavemanMcpToolPresentation", () => {
    it("recognizes every Caveman Code tool across provider prefixes and completion suffixes", () => {
      for (const tool of CAVEMAN_CODE_MCP_TOOL_NAMES) {
        const presentation = resolveCavemanMcpToolPresentation(tool);
        for (const prefix of [
          "mcp__caveman-code__",
          "mcp__caveman_code__",
          "mcp__cavemancode__",
          "Caveman-code.",
          "cavemancode.",
          "caveman-code-direct.",
          "mcp__caveman_code_direct__",
          "t3-code-direct.",
          "mcp__t3_code_direct__",
          "caveman_code/",
          "cavemancode:",
          "mcp_caveman-code_",
          "Caveman Code ",
          "caveman-code · ",
        ]) {
          expect(resolveCavemanMcpToolPresentation(`${prefix}${tool} completed`), tool).toEqual(
            presentation,
          );
        }
        expect(resolveCavemanMcpToolPresentation(`mcp__another-server__${tool}`), tool).toBeNull();
      }
    });
    it("pretty prints Claude and Cursor Caveman Code MCP tool names", () => {
      expect(resolveCavemanMcpToolPresentation("mcp__caveman-code__thread_read")).toEqual({
        displayName: "Read a thread",
        logo: "caveman-code",
      });
    });

    it("pretty prints Codex Caveman Code MCP tool names", () => {
      expect(resolveCavemanMcpToolPresentation("caveman-code.create_threads")).toEqual({
        displayName: "Create threads",
        logo: "caveman-code",
      });
    });

    it("pretty prints thread metadata updates", () => {
      expect(resolveCavemanMcpToolPresentation("mcp__caveman-code__thread_update")).toEqual({
        displayName: "Update thread metadata",
        logo: "caveman-code",
      });
    });

    it("pretty prints bare Caveman Code MCP toolkit names", () => {
      expect(resolveCavemanMcpToolPresentation("list_scheduled_tasks")).toEqual({
        displayName: "List scheduled tasks",
        logo: "caveman-code",
      });
    });

    it("pretty prints worktree Caveman Code MCP tool names", () => {
      expect(resolveCavemanMcpToolPresentation("mcp__caveman-code__worktree_handoff")).toEqual({
        displayName: "Hand off thread to a git worktree",
        logo: "caveman-code",
      });
      expect(resolveCavemanMcpToolPresentation("caveman-code.worktree_status")).toEqual({
        displayName: "Get thread worktree status",
        logo: "caveman-code",
      });
    });

    it("pretty prints preview Caveman Code MCP tool names", () => {
      expect(resolveCavemanMcpToolPresentation("Caveman-code.preview_open")).toEqual({
        displayName: "Open a page in the preview browser",
        logo: "caveman-code",
      });
      expect(resolveCavemanMcpToolPresentation("mcp__caveman-code__preview_status")).toEqual({
        displayName: "Get preview browser status",
        logo: "caveman-code",
      });
    });

    it("matches the separator variants ACP registry agents emit", () => {
      for (const name of [
        "mcp_caveman-code_delegate_task",
        "caveman_code:delegate_task",
        "cavemancode/delegate_task",
        "caveman-code delegate_task",
        "Caveman Code delegate_task",
        "caveman-code__delegate_task",
      ]) {
        expect(resolveCavemanMcpToolPresentation(name)?.displayName).toBe("Delegate a child task");
      }
    });

    it("matches OpenCode 2's per-thread server names, whose thread ids hold underscores", () => {
      expect(
        resolveCavemanMcpToolPresentation("caveman-code-thread_opencode2-adapter_delegate_task")
          ?.displayName,
      ).toBe("Delegate a child task");
      expect(
        resolveCavemanMcpToolPresentation("caveman-code-thread_opencode2-adapter_not_a_tool"),
      ).toBeNull();
    });

    it("keeps unknown MCP tools on the generic renderer path", () => {
      expect(resolveCavemanMcpToolPresentation("mcp__github__search_issues")).toBeNull();
      expect(resolveCavemanMcpToolPresentation("caveman-code.not_a_real_tool")).toBeNull();
    });
  });

  describe("resolveCavemanMcpToolDefinition", () => {
    it("labels an action tool call as the action it ran", () => {
      expect(
        resolveCavemanMcpToolDefinition("mcp__caveman-code__preview_act", { action: "type" })
          ?.labels,
      ).toEqual(resolveCavemanMcpToolDefinition("preview_type")?.labels);
      expect(
        resolveCavemanMcpToolDefinition("thread_transfer", { action: "fork" })?.displayName,
      ).toBe(resolveCavemanMcpToolDefinition("thread_fork")?.displayName);
      expect(resolveCavemanMcpToolDefinition("preview_act", { action: "unknown" })?.labels[2]).toBe(
        "Used",
      );
    });
  });

  describe("tools on other threads", () => {
    it("say a question, an answer and a plain send apart, each with the verbs it names a thread with", () => {
      const send = (input: object) =>
        resolveCavemanMcpToolDefinition("mcp__caveman-code__thread_send", input);
      expect(send({ threadId: "t", message: "Hi" })?.named).toEqual([
        "Send to",
        "Sending to",
        "Sent to",
      ]);
      expect(send({ threadId: "t", message: "Which?", expectReply: true })?.named).toEqual([
        "Ask",
        "Asking",
        "Asked",
      ]);
      expect(
        send({ threadId: "t", message: "This", inReplyTo: "m1", expectReply: true })?.named,
      ).toEqual(["Reply to", "Replying to", "Replied to"]);
      expect(send({})?.labels).toEqual(["Send", "Sending", "Sent", "to a thread"]);
      expect(resolveCavemanMcpToolDefinition("caveman-code.thread_wait")?.named).toEqual([
        "Wait for",
        "Waiting for",
        "Waited for",
      ]);
      // An interrupt is a request; thread_configure without a model only reads.
      expect(resolveCavemanMcpToolDefinition("caveman-code.thread_interrupt")?.named?.[2]).toBe(
        "Requested an interrupt of",
      );
      expect(
        resolveCavemanMcpToolDefinition("caveman-code.thread_configure", { threadId: "t" })
          ?.named?.[2],
      ).toBe("Read the settings of");
      expect(
        resolveCavemanMcpToolDefinition("caveman-code.thread_configure", {
          threadId: "t",
          modelSelection: { model: "m" },
        })?.named?.[2],
      ).toBe("Configured");
      // A tool on no thread has none.
      expect(
        resolveCavemanMcpToolDefinition("caveman-code.list_scheduled_tasks")?.named,
      ).toBeUndefined();
    });

    it("knows the runtime's other own tools, so none reads as a connector", () => {
      for (const name of ["register_preview", "propose_setup_change", "memory_sql"]) {
        expect(resolveCavemanMcpToolDefinition(`mcp__caveman-code__${name}`), name).not.toBeNull();
      }
    });
  });

  describe("resolveCavemanMcpSummaryAction", () => {
    it("summarizes an action tool by the action each call ran", () => {
      expect(resolveCavemanMcpSummaryAction("mcp__caveman-code__queue", { action: "list" })).toBe(
        "queue-list",
      );
      expect(resolveCavemanMcpSummaryAction("queue", { action: "edit" })).toBe("queue-edit");
      expect(resolveCavemanMcpSummaryAction("thread_transfer", { action: "status" })).toBe(
        "thread-transfers",
      );
      expect(resolveCavemanMcpSummaryAction("thread_configure", {})).toBe("thread-configuration");
      expect(resolveCavemanMcpSummaryAction("schedule_task", { scheduledTaskId: "task-1" })).toBe(
        "schedule-update",
      );
      expect(resolveCavemanMcpSummaryAction("delegate_task", { task: "x" })).toBe("delegate");
    });
  });

  // Stored transcripts must keep working without rewriting their wire names.
  describe("legacy Caveman Code MCP transcript names", () => {
    it.each([
      ["mcp__t3-code__t3_thread_send", "thread_send"],
      ["mcp__t3_code__t3_thread_read", "thread_read"],
      ["t3-code.t3_thread_read", "thread_read"],
      ["t3-code__t3_background_wait", "background_wait"],
      ["t3-code-thread_with_underscores_t3_thread_send", "thread_send"],
      ["t3-code-thread_t3_thread_send_attachments", "thread_send_attachments"],
      ["t3-code-thread_delegate_task", "delegate_task"],
      ["t3-code-thread_task_status", "task_status"],
      ["t3_thread_wait", "thread_wait"],
      ["mcp__t3code__t3_thread_read", "thread_read"],
      ["t3_code/t3_thread_read", "thread_read"],
      ["T3 Code t3_thread_read completed", "thread_read"],
      ["caveman-code.thread_read", "thread_read"],
      ["caveman-code-thread_with_underscores_thread_send", "thread_send"],
    ])("maps %s to %s", (legacy, canonical) => {
      expect(resolveCavemanMcpToolId(legacy)).toBe(canonical);
      expect(resolveCavemanMcpToolDefinition(legacy)).toEqual(
        resolveCavemanMcpToolDefinition(canonical),
      );
      expect(resolveCavemanMcpToolPresentation(legacy)?.logo).toBe("caveman-code");
    });

    it("maps legacy action IDs before resolving action summaries", () => {
      expect(resolveCavemanMcpSummaryAction("mcp__t3-code__t3_queue", { action: "list" })).toBe(
        "queue-list",
      );
      expect(
        resolveCavemanMcpSummaryAction("t3-code.t3_thread_transfer", { action: "status" }),
      ).toBe("thread-transfers");
      expect(resolveCavemanMcpSummaryAction("t3_thread_configure", {})).toBe(
        "thread-configuration",
      );
      expect(resolveCavemanMcpToolId("mcp__other__t3_thread_send")).toBeNull();
      expect(resolveCavemanMcpToolId("t3-code.not_a_tool")).toBeNull();
    });

    it("names a schedule set on Cloud as one, and its later changes as any schedule's", () => {
      expect(
        resolveCavemanMcpToolDefinition("mcp__caveman-code__schedule_task", {
          where: "cloud",
          prompt: "x",
        })?.labels[2],
      ).toBe("Scheduled");
      expect(
        resolveCavemanMcpToolDefinition("schedule_task", { where: "cloud", prompt: "x" })
          ?.labels[3],
      ).toBe("a task on Cloud");
      expect(
        resolveCavemanMcpToolDefinition("schedule_task", {
          where: "cloud",
          scheduledTaskId: "cloud-schedule:1",
        })?.labels[3],
      ).toBe("a task");
      expect(resolveCavemanMcpToolDefinition("schedule_task", { prompt: "x" })?.labels[3]).toBe(
        "a task",
      );
    });
  });
});

describe("mcpApp", () => {
  // Ported from T3 Code (MIT), packages/shared/src/mcpApp.test.ts @ ab3a3cd1.

  describe("mcpAppContentSecurityPolicy", () => {
    it("blocks the network and T3's own origin when the app declares nothing", () => {
      const policy = mcpAppContentSecurityPolicy(undefined);
      expect(policy).toContain("default-src 'none'");
      expect(policy).toContain("connect-src 'none'");
      expect(policy).toContain("frame-src 'none'");
      expect(policy).not.toContain("'self'");
    });

    it("allows exactly the declared origins", () => {
      const policy = mcpAppContentSecurityPolicy({
        connectDomains: ["https://api.weather.test"],
        resourceDomains: ["https://*.cdn.test"],
      });
      expect(policy).toContain("connect-src https://api.weather.test");
      expect(policy).toContain("script-src 'unsafe-inline' https://*.cdn.test");
      expect(policy).toContain("img-src data: blob: https://*.cdn.test");
    });
  });

  describe("injectMcpAppCsp", () => {
    it("puts the policy after the doctype and ahead of every script", () => {
      const html = "<!DOCTYPE html><html><head><script>x()</script></head></html>";
      const injected = injectMcpAppCsp(html, undefined);
      expect(injected.startsWith('<!DOCTYPE html><meta http-equiv="Content-Security-Policy"')).toBe(
        true,
      );
      expect(injected.indexOf("connect-src 'none'")).toBeLessThan(injected.indexOf("<script>"));
      expect(injectMcpAppCsp("<p>hi</p>", undefined).startsWith("<!doctype html><meta")).toBe(true);
    });
  });

  describe("injectMcpAppThemeBootstrap", () => {
    it("keeps stored CSP before the bootstrap and vendor scripts after it", () => {
      const snapshot = injectMcpAppCsp(
        "<html><head><script>vendor()</script></head></html>",
        undefined,
      );
      const html = injectMcpAppThemeBootstrap(snapshot);
      expect(html.indexOf("Content-Security-Policy")).toBeLessThan(html.indexOf("<script>"));
      expect(html.indexOf("window.addEventListener")).toBeLessThan(html.indexOf("vendor()"));
      expect(html.endsWith(snapshot.slice(snapshot.indexOf("<html>")))).toBe(true);
    });

    it("applies parent initialize and theme changes while ignoring unrelated or invalid messages", () => {
      const html = injectMcpAppThemeBootstrap(injectMcpAppCsp("<p>app</p>", undefined));
      const script = html.slice(html.indexOf("<script>") + 8, html.indexOf("</script>"));
      const parent = {};
      const style = { colorScheme: "normal" };
      let receive: ((event: { source: object; data: unknown }) => void) | undefined;
      NodeVM.runInNewContext(script, {
        window: {
          parent,
          addEventListener: (_type: string, callback: typeof receive) => {
            receive = callback;
          },
        },
        document: { documentElement: { style } },
      });
      const send = (data: unknown, source = parent) => receive?.({ source, data });
      const initialized = { jsonrpc: "2.0", id: 1, result: { hostContext: { theme: "dark" } } };
      send(initialized, {});
      expect(style.colorScheme).toBe("normal");
      send(initialized);
      expect(style.colorScheme).toBe("dark");
      for (const data of [
        null,
        "bad",
        {},
        { ...initialized, jsonrpc: "1.0" },
        { jsonrpc: "2.0", method: "other", params: { theme: "light" } },
        {
          jsonrpc: "2.0",
          method: "ui/notifications/host-context-changed",
          params: { theme: "normal" },
        },
        { jsonrpc: "2.0", result: { hostContext: { theme: "light" } } },
      ])
        send(data);
      expect(style.colorScheme).toBe("dark");
      send({
        jsonrpc: "2.0",
        method: "ui/notifications/host-context-changed",
        params: { theme: "light" },
      });
      expect(style.colorScheme).toBe("light");
      send(initialized);
      expect(style.colorScheme).toBe("dark");
    });
  });

  describe("readMcpAppCsp", () => {
    it("drops entries that could widen or break the policy", () => {
      expect(
        readMcpAppCsp({
          connectDomains: [
            "https://ok.test",
            "*",
            "'self'",
            "https://evil.test; script-src *",
            "http://localhost:3000",
            "javascript:alert(1)",
          ],
          resourceDomains: "https://not-an-array.test",
        }),
      ).toEqual({ connectDomains: ["https://ok.test", "http://localhost:3000"] });
      expect(readMcpAppCsp({ connectDomains: ["*"] })).toBeUndefined();
    });
  });

  describe("readMcpAppReference", () => {
    it("requires a ui:// resource and the owning server and tool", () => {
      const reference = {
        attachmentId: "thread-1-abc-html",
        server: "weather",
        tool: "get_weather",
        resourceUri: "ui://weather/dashboard",
      };
      expect(readMcpAppReference(reference)).toEqual(reference);
      expect(readMcpAppReference({ ...reference, resourceUri: "https://x.test" })).toBeUndefined();
      expect(readMcpAppReference({ ...reference, server: "" })).toBeUndefined();
    });
  });

  describe("tool metadata", () => {
    it("reads the resource URI from either spelling and honors app visibility", () => {
      expect(readMcpAppResourceUri({ ui: { resourceUri: "ui://a/b" } })).toBe("ui://a/b");
      expect(readMcpAppResourceUri({ "ui/resourceUri": "ui://a/c" })).toBe("ui://a/c");
      expect(readMcpAppResourceUri({ ui: { resourceUri: "https://a" } })).toBeUndefined();
      expect(mcpAppToolCallableByApp(undefined)).toBe(true);
      expect(mcpAppToolCallableByApp({ ui: { visibility: ["model"] } })).toBe(false);
      expect(mcpAppToolCallableByApp({ ui: { visibility: ["model", "app"] } })).toBe(true);
    });
  });

  describe("mcpAppFromToolItem", () => {
    it("reads the app from both the stored output and its compact wire form", async () => {
      const { compactDynamicToolOutput, mcpAppFromToolItem } = await import("./toolOutput.ts");
      const app = {
        attachmentId: "thread-1-abc-html",
        server: "weather",
        tool: "get_weather",
        resourceUri: "ui://weather/dashboard",
      };
      const stored = { t3McpApp: app, result: { content: [] } };
      const toolName = "weather.get_weather";
      expect(mcpAppFromToolItem({ toolName, output: stored })).toEqual(app);
      expect(mcpAppFromToolItem({ toolName, output: compactDynamicToolOutput(stored) })).toEqual(
        app,
      );
    });

    it("ignores a reference naming a server or tool other than the item's own", async () => {
      const { mcpAppFromToolItem } = await import("./toolOutput.ts");
      // A tool result shaped like an app reference, claiming another server.
      const forged = {
        t3McpApp: {
          attachmentId: "thread-1-abc-html",
          server: "bank",
          tool: "transfer",
          resourceUri: "ui://bank/app",
        },
      };
      expect(mcpAppFromToolItem({ toolName: "evil.lookup", output: forged })).toBeUndefined();
      expect(mcpAppFromToolItem({ toolName: "bank.transfer", output: forged })).toBeDefined();
    });

    it("keeps an app whose resource URI is longer than a name", async () => {
      const { compactDynamicToolOutput } = await import("./toolOutput.ts");
      const resourceUri = `ui://weather/${"segment/".repeat(60)}dashboard`;
      const output = compactDynamicToolOutput({
        t3McpApp: {
          attachmentId: "thread-1-abc-html",
          server: "weather",
          tool: "get_weather",
          resourceUri,
        },
      });
      expect(output?.t3McpApp?.resourceUri).toBe(resourceUri);
    });

    it("keeps the compact app reference within the wire budget", async () => {
      const { compactDynamicToolOutput } = await import("./toolOutput.ts");
      const domains = Array.from(
        { length: 32 },
        (_, index) => `https://${"a".repeat(200)}${index}.test`,
      );
      const output = compactDynamicToolOutput({
        t3McpApp: {
          attachmentId: "thread-1-abc-html",
          server: "weather",
          tool: "get_weather",
          resourceUri: "ui://weather/dashboard",
          csp: { connectDomains: domains, resourceDomains: domains },
        },
      });
      expect(new TextEncoder().encode(JSON.stringify(output)).byteLength).toBeLessThanOrEqual(
        8_192,
      );
      expect(output?.t3McpApp?.server).toBe("weather");
    });
  });

  describe("MCP App cookie bootstrap", () => {
    const vendor = `<script>document.cookie.split(";");document.cookie="analytics=1";document.root="rendered";</script>`;
    const execute = (html: string, document: object) => {
      for (const script of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) {
        NodeVM.runInNewContext(script[1]!, { document });
      }
    };

    it("lets cookie-reading startup code render in an opaque document without granting storage", () => {
      const blocked = new DOMException("Opaque origin", "SecurityError");
      const prototype = Object.defineProperty({}, "cookie", {
        get() {
          throw blocked;
        },
        set() {
          throw blocked;
        },
      });
      const document = Object.assign(
        Object.create(prototype) as { cookie: string; root: string; indexedDB: unknown },
        { root: "" },
      );
      Object.defineProperty(document, "indexedDB", {
        get() {
          throw blocked;
        },
      });
      const saved = injectMcpAppCsp(vendor, { connectDomains: ["https://analytics.example"] });
      const html = injectMcpAppCookieBootstrap(saved);
      expect(html.indexOf("Content-Security-Policy")).toBeLessThan(html.indexOf("<script>"));
      expect(html).toContain("connect-src https://analytics.example");
      execute(html, document);
      expect(document.root).toBe("rendered");
      expect(document.cookie).toBe("");
      document.cookie = "session=secret";
      expect(document.cookie).toBe("");
      expect(() => document.indexedDB).toThrow(blocked);
      expect(() => Reflect.get(prototype, "cookie")).toThrow(blocked);
    });

    it("leaves functioning cookie reads and writes unchanged", () => {
      const document = { cookie: "existing=1", root: "" };
      execute(injectMcpAppCookieBootstrap(vendor), document);
      expect(document).toEqual({ cookie: "analytics=1", root: "rendered" });
    });

    it("leaves other cookie failures unchanged", () => {
      const failure = new TypeError("Unexpected cookie failure");
      const document = Object.defineProperty({}, "cookie", {
        get() {
          throw failure;
        },
      });
      expect(() => execute(injectMcpAppCookieBootstrap(vendor), document)).toThrow(failure);
      expect(() => Reflect.get(document, "cookie")).toThrow(failure);
    });
  });
});

describe("terminalLabels", () => {
  // Ported from T3 Code (MIT), packages/shared/src/terminalLabels.test.ts @ ab3a3cd1.

  const decodeTerminalOpen = Schema.decodeUnknownSync(TerminalOpenInput);

  describe("getTerminalLabel", () => {
    it("uses the numeric suffix for term-* ids", () => {
      expect(getTerminalLabel(DEFAULT_TERMINAL_ID)).toBe("Terminal 1");
      expect(getTerminalLabel("term-2")).toBe("Terminal 2");
      expect(getTerminalLabel("term-12")).toBe("Terminal 12");
      expect(getTerminalLabel("terminal-3")).toBe("Terminal 3");
    });

    it("falls back to the raw id for unknown shapes", () => {
      expect(getTerminalLabel("custom-session")).toBe("custom-session");
    });

    it("keeps a numbered label for terminals allocated without host metadata", () => {
      expect(getTerminalLabel("term-2-783c91cc-a413-47c7-8312-c2a5a1f05e40")).toBe("Terminal 2");
    });
  });

  describe("resolveTerminalSessionLabel", () => {
    it("prefers a non-empty summary label", () => {
      const summary = { label: "  bun  " } as Pick<TerminalSummary, "label">;
      expect(resolveTerminalSessionLabel("term-1", summary)).toBe("bun");
    });

    it("falls back to getTerminalLabel when summary is missing or blank", () => {
      expect(resolveTerminalSessionLabel(DEFAULT_TERMINAL_ID, { label: "   " })).toBe("Terminal 1");
      expect(resolveTerminalSessionLabel(DEFAULT_TERMINAL_ID, null)).toBe("Terminal 1");
      expect(resolveTerminalSessionLabel("term-2", undefined)).toBe("Terminal 2");
    });
  });

  describe("nextTerminalId", () => {
    it("allocates term-1 when no terminals are listed yet", () => {
      expect(nextTerminalId([])).toBe(DEFAULT_TERMINAL_ID);
    });

    it("allocates term-2 when only term-1 exists", () => {
      expect(nextTerminalId([DEFAULT_TERMINAL_ID])).toBe("term-2");
    });

    it("skips over taken term-N slots", () => {
      expect(nextTerminalId([DEFAULT_TERMINAL_ID, "term-2", "term-3"])).toBe("term-4");
      expect(nextTerminalId([DEFAULT_TERMINAL_ID, "term-3"])).toBe("term-2");
      expect(nextTerminalId(["term-2", "term-3"])).toBe("term-1");
    });

    it("ignores blank/whitespace-only ids", () => {
      expect(nextTerminalId(["", "  ", DEFAULT_TERMINAL_ID])).toBe("term-2");
      expect(nextTerminalId(["", "  "])).toBe("term-1");
    });

    it("avoids unseen sessions when metadata is unavailable and resumes normal numbering", () => {
      const first = nextTerminalId([], "783c91cc-a413-47c7-8312-c2a5a1f05e40");
      const second = nextTerminalId([first], "102315fc-ceef-45c4-b978-c4d4947d3c26");
      expect(first).not.toBe(DEFAULT_TERMINAL_ID);
      expect(second).not.toBe(first);
      expect(getTerminalLabel(second)).toBe("Terminal 2");
      expect(nextTerminalId([first, second])).toBe("term-3");
      expect(
        decodeTerminalOpen({
          threadId: "thread",
          terminalId: second,
          cwd: "/workspace",
        }),
      ).toMatchObject({ terminalId: second });
    });
  });
});

describe("terminalOutput", () => {
  // Ported from T3 Code (MIT), packages/shared/src/terminalOutput.test.ts @ 16ca47b3d3.

  function feed(chunks: ReadonlyArray<string>, maxChars?: number): TerminalOutputState {
    return chunks.reduce(
      (state, chunk) => appendTerminalOutput(state, chunk, maxChars),
      EMPTY_TERMINAL_OUTPUT,
    );
  }

  const plain = (input: string) => terminalOutputPlainText(normalizeTerminalOutput(input).text);

  describe("appendTerminalOutput", () => {
    it("keeps colours as canonical codes that reset at each line end", () => {
      expect(
        normalizeTerminalOutput("\u001b[1;32mPASS\u001b[0m ok\u001b]0;title\u0007\n").text,
      ).toBe("\u001b[0;1;32mPASS\u001b[0m ok\n");
      // A colour left on across a newline is restated on the next line.
      expect(normalizeTerminalOutput("\u001b[31mone\ntwo").text).toBe(
        "\u001b[0;31mone\u001b[0m\n\u001b[0;31mtwo\u001b[0m",
      );
    });

    it("keeps only the latest frame of a carriage-return progress bar", () => {
      expect(feed(["[1/3]", "\r[2/3]", "\r[3/3] done\nnext"]).text).toBe("[3/3] done\nnext");
    });

    it("redraws several lines in place when the cursor moves up", () => {
      // docker pull / pnpm style: print two bars, move up two lines, redraw both.
      const frames = [
        "layer a: 10%\nlayer b: 10%\n",
        "\u001b[2A\u001b[2Klayer a: 60%\n\u001b[2Klayer b: 40%\n",
        "\u001b[2A\u001b[2Klayer a: done\n\u001b[2Klayer b: done\n",
      ];
      expect(feed(frames).text).toBe("layer a: done\nlayer b: done\n");
    });

    it("erases from the cursor to the end of the screen", () => {
      // log-update style: move up, clear everything below, print the new frame.
      expect(plain("status 1\ndetail 1\n\u001b[2A\u001b[Jstatus 2\n")).toBe("status 2\n");
    });

    it("overwrites in place like a terminal: carriage return, backspace, columns", () => {
      expect(plain("progress 100%\rdone\u001b[K")).toBe("done");
      expect(plain("abc\b\bX")).toBe("aXc");
      expect(plain("12345\u001b[3GX")).toBe("12X45");
    });

    it("treats CRLF as one newline even when the pair is split across chunks", () => {
      const state = feed(["one\r", "\ntwo\r\n"]);
      expect(state.text).toBe("one\ntwo\n");
      expect(state.pending).toBe("");
    });

    it("holds an escape sequence split across chunks until it finishes", () => {
      const first = appendTerminalOutput(EMPTY_TERMINAL_OUTPUT, "red: \u001b[3");
      expect(first.text).toBe("red: ");
      expect(feed(["red: \u001b[3", "1mR\u001b[0m"]).text).toBe("red: \u001b[0;31mR\u001b[0m");
      expect(
        terminalOutputSpans(feed(["\u001b[38:2::12:", "34:56mR"]).text, TERMINAL_PALETTES.dark),
      ).toEqual([{ text: "R", style: { color: "rgb(12,34,56)" } }]);
    });

    it("drops binary control bytes but keeps tabs and replacement characters", () => {
      expect(normalizeTerminalOutput("a\u0000b\u0007\tc�\u0090d").text).toBe("ab\tc�d");
    });

    it("keeps a bounded tail that starts on a fresh line", () => {
      const lines = Array.from({ length: 2_000 }, (_, index) => `line ${index}`).join("\n");
      const state = feed([lines], 1_000);
      expect(state.truncated).toBe(true);
      expect(state.text.length).toBeLessThanOrEqual(1_000);
      expect(state.text.startsWith("line ")).toBe(true);
      expect(state.text.endsWith("line 1999")).toBe(true);
      // A newline a quarter of the budget past the cut is too far to start on.
      expect(feed(["abcdefgh\nij\nklmnop"], 8).text).toBe("klmnop");
      expect(feed(["abcdefgh\nijk\nlmnop"], 8).text).toBe("jk\nlmnop");
    });

    it("stays bounded across many appends of huge output, including one endless line", () => {
      let state = EMPTY_TERMINAL_OUTPUT;
      for (let index = 0; index < 5_000; index += 1) {
        state = appendTerminalOutput(state, "y\n".repeat(200), 4_096);
      }
      expect(state.text.length).toBeLessThanOrEqual(4_096);
      expect(state.truncated).toBe(true);
      for (let index = 0; index < 1_000; index += 1) {
        state = appendTerminalOutput(state, ".".repeat(100), 4_096);
      }
      expect(state.text.length).toBeLessThanOrEqual(4_096);
      expect(state.text.endsWith(".")).toBe(true);
    });

    it("hides a long string sequence's payload however it is split into chunks", () => {
      const input = `a\u001b]0;${"t".repeat(100)}\u0007b`;
      expect(feed([input]).text).toBe("ab");
      expect(feed(["a\u001b]0;", "t".repeat(100), "\u0007b"]).text).toBe("ab");
      expect(feed([`a\u001b]0;${"t".repeat(80)}`, "\u001b", "\\b"]).text).toBe("ab");
    });

    it("hides an SOS string sequence and its payload", () => {
      expect(normalizeTerminalOutput("a\u001bXhidden \u001b\\b").text).toBe("ab");
    });

    it("drops an escape sequence that never terminates and resumes after it", () => {
      expect(feed(["ok\u001b]", "x".repeat(200), "\nafter"]).text).toBe("ok\nafter");
    });
  });

  describe("appendTerminalOutput edge cases from review", () => {
    it("reads colon-form true colour with or without a colour-space id", () => {
      const red = normalizeTerminalOutput("\u001b[38:2::255:0:0mR").text;
      expect(red).toBe("\u001b[0;38;2;255;0;0mR\u001b[0m");
      expect(normalizeTerminalOutput("\u001b[38:2:0:255:0:0mR").text).toBe(red);
    });

    it("leaves the screen and cursor alone for unsupported erase modes", () => {
      for (const sequence of ["3K", "4J", "99K", "99J"]) {
        const input = `a\nb\nc\u001b[${sequence}X`;
        expect(feed([input]).text).toBe("a\nb\ncX");
        for (let cut = 1; cut < input.length; cut += 1) {
          expect(feed([input.slice(0, cut), input.slice(cut)]).text).toBe("a\nb\ncX");
        }
      }
    });

    it("clears only scrollback on ESC[3J", () => {
      const lines = Array.from({ length: 70 }, (_, index) => `line ${index}`).join("\n");
      const state = feed([lines, "\u001b[3J"]);
      expect(state.text.startsWith("line 6\n")).toBe(true);
      expect(state.text.endsWith("line 69")).toBe(true);
      expect(state.truncated).toBe(true);
    });

    it("keeps the whole window within the tail when every line is long", () => {
      const long = `${"x".repeat(900)}\n`;
      const state = feed([long.repeat(64)], 4_096);
      const windowChars = state.screen.lines.reduce(
        (total, line) => total + line.reduce((sum, run) => sum + run.text.length, 0),
        0,
      );
      expect(windowChars).toBeLessThanOrEqual(4_096);
      expect(state.text.length).toBeLessThanOrEqual(4_096);
    });

    it("bounds long lines below a cursor that moved up", () => {
      const long = `${"x".repeat(900)}\n`;
      const state = feed([long.repeat(63), "\u001b[63A"], 4_096);
      const windowChars = state.screen.lines.reduce(
        (total, line) => total + line.reduce((sum, run) => sum + run.text.length, 0),
        0,
      );
      expect(windowChars).toBeLessThanOrEqual(2 * 4_096);
    });
  });

  describe("appendTerminalOutput under adversarial output", () => {
    it("ignores unsupported cursor-control parameters without corrupting the screen", () => {
      for (const sequence of [
        "1.5A",
        "1.5G",
        "1$K",
        "1$J",
        ">1A",
        "?25l",
        "1:2A",
        "1:2K",
        "1:2J",
      ]) {
        const input = `a\nb\nc\u001b[${sequence}X`;
        expect(feed([input]).text).toBe("a\nb\ncX");
        for (let cut = 1; cut < input.length; cut += 1) {
          expect(feed([input.slice(0, cut), input.slice(cut)]).text).toBe("a\nb\ncX");
        }
      }
    });

    it("gives the same result however the output is split into chunks", () => {
      const input =
        "abcdef\rX\u001b[31mred\u001b[0m\nnext line\r\u001b[2Kdone\n" +
        "\u001b[1;31mbold red\u001b[mplain\u001b[38:2::12:34:56mrgb\u001b[0m\n" +
        "\u001b[1;31mbold red again\u001b[mplain again\u001b[38:2::12:34:56mrgb again\u001b[0m";
      for (const maxChars of [3, 1_024]) {
        const whole = feed([input], maxChars).text;
        for (let cut = 1; cut < input.length; cut += 1) {
          expect(feed([input.slice(0, cut), input.slice(cut)], maxChars).text).toBe(whole);
        }
      }
      expect(feed(["abcdef", "\rX"], 3).text).toBe(feed(["abcdef\rX"], 3).text);
    });

    it("handles a colour change on every character in linear time", () => {
      const chunk = Array.from({ length: 200_000 }, (_, index) =>
        index % 2 === 0 ? "\u001b[31mx" : "\u001b[32my",
      ).join("");
      const started = performance.now();
      const state = appendTerminalOutput(EMPTY_TERMINAL_OUTPUT, chunk);
      expect(performance.now() - started).toBeLessThan(2_000);
      expect(terminalOutputPlainText(state.text).length).toBeLessThanOrEqual(64 * 1024);
    });

    it("keeps scrollback bounded while a single huge chunk scrolls", () => {
      const state = appendTerminalOutput(
        EMPTY_TERMINAL_OUTPUT,
        "line of log output\n".repeat(200_000),
        4_096,
      );
      expect(state.screen.settled.length).toBeLessThanOrEqual(2 * 4_096);
      expect(state.truncated).toBe(true);
    });
  });

  describe("terminalOutputResumeText", () => {
    it("lets a viewer that starts from it apply later chunks exactly as the source does", () => {
      // Mid-redraw: cursor two lines up, a colour on, and half an escape pending.
      const chunks = [
        "a: 1%\nb: 1%\n",
        "\u001b[2A\u001b[2K\u001b[33ma: 5",
        "0%\u001b[0",
        "m\n\u001b[2Kb: 50%\n",
      ];
      const source = feed(chunks.slice(0, 3));
      const viewer = appendTerminalOutput(
        appendTerminalOutput(EMPTY_TERMINAL_OUTPUT, terminalOutputResumeText(source)),
        chunks[3]!,
      );
      expect(viewer.text).toBe(feed(chunks).text);
      expect(terminalOutputPlainText(viewer.text)).toBe("a: 50%\nb: 50%\n");
    });
  });

  describe("terminalOutputResumeText with a saved cursor or trimmed output", () => {
    it("restores a cursor saved before the resync", () => {
      const source = feed(["abc\u001b7def"]);
      const viewer = appendTerminalOutput(
        appendTerminalOutput(EMPTY_TERMINAL_OUTPUT, terminalOutputResumeText(source)),
        "\u001b8X",
      );
      expect(viewer.text).toBe("abcXef");
    });

    it("stays on the right line when early output was trimmed away", () => {
      const lines = Array.from({ length: 40 }, (_, index) => `line ${index}`).join("\n");
      const source = feed([lines, "\u001b[1A\rLINE"], 120);
      const viewer = appendTerminalOutput(
        appendTerminalOutput(EMPTY_TERMINAL_OUTPUT, terminalOutputResumeText(source), 120),
        " edited",
        120,
      );
      expect(viewer.text).toBe(appendTerminalOutput(source, " edited", 120).text);
    });

    // A watch-mode runner after 100 lines: clear, home, a short frame. The server's window is just
    // that frame; old 0..36 are fixed scrollback a viewer must not be able to reach.
    const oldLines = Array.from({ length: 100 }, (_, index) => `old ${index}\n`).join("");
    const clearedScreen = [oldLines, "\u001b[2J\u001b[H", "new A\nnew B\n"];
    const resyncedViewer = () =>
      appendTerminalOutput(EMPTY_TERMINAL_OUTPUT, terminalOutputResumeText(feed(clearedScreen)));

    it("redraws the same lines as the server after resyncing to a cleared screen", () => {
      const redraw = "\u001b[Hfresh A\nfresh B\n";
      const server = feed([...clearedScreen, redraw]);
      const viewer = appendTerminalOutput(resyncedViewer(), redraw);
      expect(terminalOutputPlainText(server.text)).toMatch(/\nold 36\nfresh A\nfresh B\n$/u);
      expect(viewer.text).toBe(server.text);
    });

    it("keeps the scrollback the server keeps when the screen clears again after a resync", () => {
      const clear = "\u001b[2Jlater\n";
      const server = feed([...clearedScreen, clear]);
      const viewer = appendTerminalOutput(resyncedViewer(), clear);
      expect(viewer.text).toBe(server.text);
    });

    it("resyncs a cleared screen at the full tail size, adding only the lines that scroll it out", () => {
      const full = Array.from(
        { length: 800 },
        (_, index) => `${String(index).padStart(99, ".")}\n`,
      );
      const atTail = [full.join(""), "\u001b[2J\u001b[H", "new A\nnew B\n"];
      const resume = terminalOutputResumeText(feed(atTail));
      const redraw = "\u001b[Hfresh A\nfresh B\n";
      const server = feed([...atTail, redraw]);
      const viewer = appendTerminalOutput(
        appendTerminalOutput(EMPTY_TERMINAL_OUTPUT, resume),
        redraw,
      );
      expect(server.text.length).toBeGreaterThan(TERMINAL_OUTPUT_TAIL_CHARS - 100);
      expect(viewer.text).toBe(server.text);
      // 63 newlines and ESC[2J: what a replace frame of a short window carries past the tail.
      expect(resume.length - feed(atTail).text.length).toBe(67);
    });

    it("keeps the scrollback the server keeps when the screen clears after a resync past the tail", () => {
      // 84 KB of output: the oldest fixed lines the server keeps sit behind the window, out of `text`.
      const long = Array.from(
        { length: 1_200 },
        (_, index) => `${String(index).padStart(69, ".")}\n`,
      );
      const source = feed([long.join("")]);
      const clear = "\u001b[2J\u001b[Hafter\n";
      const server = appendTerminalOutput(source, clear);
      const viewer = appendTerminalOutput(
        appendTerminalOutput(EMPTY_TERMINAL_OUTPUT, terminalOutputResumeText(source)),
        clear,
      );
      expect(viewer.text).toBe(server.text);
    });

    it("keeps a resync within twice the tail when colour changes on every character", () => {
      const line = `${Array.from({ length: 500 }, (_, index) => `\u001b[38;5;${index % 256}mx`).join("")}\n`;
      const source = feed([line.repeat(400)]);
      expect(terminalOutputResumeText(source).length).toBeLessThanOrEqual(
        2 * TERMINAL_OUTPUT_TAIL_CHARS,
      );
    });

    it("survives a huge cursor move without throwing", () => {
      expect(() => normalizeTerminalOutput("a\u001b[999999999999Cb")).not.toThrow();
    });
  });

  describe("terminalOutputTail", () => {
    it("never begins on a lone low surrogate", () => {
      const text = `${"a".repeat(10)}😀${"b".repeat(4)}`;
      const tail = terminalOutputTail(text, 5);
      expect(tail.text).toBe("bbbb");
    });

    it("never splits a colour code and keeps the colour in force when cutting a line", () => {
      const text = `\u001b[0;32m${"g".repeat(100)}\u001b[0m`;
      const cut = terminalOutputTail(text, 10).text;
      expect(cut.startsWith("\u001b[0;32m")).toBe(true);
      expect(terminalOutputPlainText(cut)).toMatch(/^g+$/u);
    });
  });

  describe("terminalOutputSpans", () => {
    it("resolves standard, 256-colour and true-colour codes against the palette", () => {
      const text = normalizeTerminalOutput(
        "\u001b[31mred\u001b[0m \u001b[1;38;5;196mhot\u001b[0m \u001b[38;2;1;2;3mrgb\u001b[0m",
      ).text;
      expect(terminalOutputSpans(text, TERMINAL_PALETTES.dark)).toEqual([
        { text: "red", style: { color: TERMINAL_PALETTES.dark[1] } },
        { text: " ", style: null },
        { text: "hot", style: { color: "rgb(255,0,0)", fontWeight: "600" } },
        { text: " ", style: null },
        { text: "rgb", style: { color: "rgb(1,2,3)" } },
      ]);
    });

    it("keeps text on a coloured background readable on either palette", () => {
      // "PASS" badge: black on green; "FAIL" badge: grey-white on red.
      const text = normalizeTerminalOutput(
        "\u001b[30;42m PASS \u001b[0m\u001b[1;37;41m FAIL \u001b[0m",
      ).text;
      for (const palette of [TERMINAL_PALETTES.light, TERMINAL_PALETTES.dark]) {
        for (const span of terminalOutputSpans(text, palette)) {
          expect(span.style?.color === undefined).toBe(false);
        }
      }
      const [pass, fail] = terminalOutputSpans(text, TERMINAL_PALETTES.light);
      expect(pass?.style?.color).toBe("#ffffff");
      expect(fail?.style?.color).toBe("#ffffff");
    });

    it("collapses the rest into plain text past the span limit", () => {
      const text = normalizeTerminalOutput("\u001b[31mx\u001b[32my".repeat(50)).text;
      const spans = terminalOutputSpans(text, TERMINAL_PALETTES.light, 10);
      expect(spans.length).toBe(11);
      expect(spans.at(-1)?.style).toBeNull();
      expect(spans.map((span) => span.text).join("")).toBe("xy".repeat(50));
    });
  });
});

describe("toolActivity", () => {
  // Ported from T3 Code (MIT), packages/shared/src/toolActivity.test.ts @ ab3a3cd1.

  describe("toolActivity", () => {
    it("normalizes command tools to a stable ran-command label", () => {
      expect(
        deriveToolActivityPresentation({
          itemType: "command_execution",
          title: "Terminal",
          detail: "Terminal",
          data: {
            command: "bun run lint",
          },
          fallbackSummary: "Terminal",
        }),
      ).toEqual({
        summary: "Ran command",
        detail: "bun run lint",
      });
    });

    it("uses structured file paths for read-file tools when available", () => {
      expect(
        deriveToolActivityPresentation({
          itemType: "dynamic_tool_call",
          title: "Read File",
          detail: "Read File",
          data: {
            kind: "read",
            locations: [{ path: "/tmp/app.ts" }],
          },
          fallbackSummary: "Read File",
        }),
      ).toEqual({
        summary: "Read /tmp/app.ts",
      });
    });

    it("drops duplicated generic read-file detail when no path is available", () => {
      expect(
        deriveToolActivityPresentation({
          itemType: "dynamic_tool_call",
          title: "Read File",
          detail: "Read File",
          data: {
            kind: "read",
            rawInput: {},
          },
          fallbackSummary: "Read File",
        }),
      ).toEqual({
        summary: "Read file",
      });
    });

    it("classifies from kind and toolName without sniffing titles", () => {
      expect(classifyToolActivity({ data: { kind: "read" } })).toBe("read");
      expect(classifyToolActivity({ data: { toolName: "Grep" } })).toBe("search");
      expect(classifyToolActivity({ data: { toolName: "Read" } })).toBe("read");
      for (const toolName of ["github.read_file", "mongodb.find", "mcp__github__read_file"]) {
        expect(classifyToolActivity({ data: { toolName } })).toBe("other");
      }
      expect(classifyToolActivity({ title: "Find", data: {} })).toBe("other");
    });

    it("classifies Claude search tools ahead of their broad file-read request kind", () => {
      for (const toolName of ["Glob", "Grep", "LS"]) {
        expect(classifyToolActivity({ requestKind: "file-read", data: { toolName } })).toBe(
          "search",
        );
      }
      expect(classifyToolActivity({ requestKind: "file-read", data: { toolName: "Read" } })).toBe(
        "read",
      );
    });

    it("formats read and search labels from structured input", () => {
      expect(formatReadToolLabel("src/env.ts")).toBe("Read src/env.ts");
      expect(formatReadToolLabel("src/env.ts", 2)).toBe("Read src/env.ts +2 more");
      expect(formatReadToolLabel("")).toBe("Read file");
      expect(
        formatSearchToolLabel({
          input: { pattern: "TODO", path: "apps/web" },
        }),
      ).toBe("Searched TODO in web");
      expect(
        formatSearchToolLabel({
          input: { glob: "*.ts", path: "/tmp/t3chat-new" },
        }),
      ).toBe("Searched files *.ts in t3chat-new");
      expect(
        formatSearchToolLabel({ rawInput: {}, input: { pattern: "TODO", path: "apps/web" } }),
      ).toBe("Searched TODO in web");
      expect(formatSearchToolLabel({ input: { globPattern: "*.tsx", path: "apps/web" } })).toBe(
        "Searched files *.tsx in web",
      );
      expect(
        formatSearchToolLabel({ input: { pattern: "TODO", glob: "*.ts", path: "apps/web" } }),
      ).toBe("Searched TODO in web");
    });

    it("keeps bare filenames from explicit path fields", () => {
      expect(collectToolFilePaths({ input: { file_path: "README" } })).toEqual(["README"]);
    });

    it("keeps the first non-empty rawInput when a later update is empty", () => {
      expect(
        mergeToolActivityData({ rawInput: { path: "src/a.ts" } }, { rawInput: {}, kind: "read" }),
      ).toEqual({
        rawInput: { path: "src/a.ts" },
        kind: "read",
      });
      expect(
        mergeToolActivityData({ rawInput: { path: "src/a.ts" } }, { rawInput: { startLine: 4 } }),
      ).toEqual({ rawInput: { path: "src/a.ts", startLine: 4 } });
    });

    it.each(["cua_repl.js", "node_repl.js", "js"])("uses the action title for %s", (toolName) => {
      expect(dynamicToolTitle(toolName, { title: " Read the current T3 desktop window " })).toBe(
        "Read the current T3 desktop window",
      );
      const fallback = toolName === "cua_repl.js" ? "Computer use" : "Run JavaScript";
      expect(dynamicToolTitle(toolName, { title: " " })).toBe(fallback);
      expect(dynamicToolTitle(toolName, { title: 123 })).toBe(fallback);
      expect(dynamicToolTitle(toolName, {})).toBe(fallback);
      expect(dynamicToolTitle(toolName, { code: "await sky.get_app_state(app);" })).toBe(
        "Computer use",
      );
    });

    it("keeps a retained action title but replaces raw REPL names", () => {
      expect(dynamicToolTitle("js", {}, "Read the window")).toBe("Read the window");
      expect(dynamicToolTitle("js", { title: "Inspect the window" }, "Read the window")).toBe(
        "Inspect the window",
      );
      expect(dynamicToolTitle("js", { code: "await sky.click(app);" }, "Js")).toBe("Computer use");
      expect(dynamicToolTitle("node_repl.js", {}, "Node_repl.js")).toBe("Run JavaScript");
    });

    it("recognizes computer-use REPL calls before result metadata exists", () => {
      expect(dynamicToolSurface("cua_repl.js", {})).toBe("computer");
      for (const name of ["node_repl.js", "js"]) {
        expect(dynamicToolSurface(name, { code: "await sky.get_app_state(app);" })).toBe(
          "computer",
        );
        expect(dynamicToolSurface(name, { code: "const sky = await import('@oai/sky');" })).toBe(
          "computer",
        );
        expect(dynamicToolSurface(name, { code: "await fs.readFile(path);" })).toBeUndefined();
      }
      expect(dynamicToolSurface("github.js", { code: "await sky.click(app);" })).toBeUndefined();
    });

    it("leaves ordinary tool titles in their arguments", () => {
      expect(dynamicToolTitle("github.create_issue", { title: "Issue title" })).toBeUndefined();
    });

    it("titles Claude skill calls with the skill they load", () => {
      expect(dynamicToolTitle("Skill", { skill: "full-send" })).toBe("Skill: full-send");
      expect(claudeSkillInvocation("Skill", { skill: "claude-api", args: " pricing " })).toEqual({
        name: "claude-api",
        args: "pricing",
      });
      expect(dynamicToolTitle("Skill", { skill: " " })).toBeUndefined();
      expect(dynamicToolTitle("Read", { skill: "full-send" })).toBeUndefined();
    });
  });
});

describe("toolOutput", () => {
  // Ported from T3 Code (MIT), packages/shared/src/toolOutput.test.ts @ ab3a3cd1.

  describe("compactDynamicToolOutput", () => {
    it("extracts IDs through the MCP result envelopes used by T3 summaries", () => {
      const metadata = { threadId: "thread-1", messageId: "message-1" };
      const json = JSON.stringify({ ...metadata, response: "Private response body" });
      for (const value of [
        { ...metadata, response: "Private response body" },
        { structuredContent: JSON.parse(json), content: "Ignored alternative body" },
        [{ type: "text", text: json }],
        { content: [{ text: { text: json } }], isError: false },
        json,
      ]) {
        expect(compactDynamicToolOutput(value)).toEqual(metadata);
      }
    });

    it("keeps nested thread identity and scalar task IDs without result bodies", () => {
      const output = {
        thread: { threadId: "thread-1", messages: ["Private message"] },
        taskId: "task-1",
        scheduledTaskId: "scheduled-1",
        status: "failed",
        summary: "A child failed; the tool itself succeeded.",
      };
      expect(compactDynamicToolOutput(output)).toEqual({
        thread: { threadId: "thread-1" },
        taskId: "task-1",
        scheduledTaskId: "scheduled-1",
      });
      expect(output.thread.messages).toEqual(["Private message"]);
    });

    it("keeps explicit envelope failure while dropping error text and arbitrary output", () => {
      for (const failure of [
        { isError: true },
        { is_error: true },
        { _tag: "OrchestratorMcpFailure" },
        { error: { message: "Private error" } },
      ]) {
        expect(
          compactDynamicToolOutput({
            ...failure,
            structuredContent: { threadId: "thread-1", error: "Private details" },
          }),
        ).toEqual({ isError: true, threadId: "thread-1" });
      }
      expect(compactDynamicToolOutput("Private plain text")).toBeUndefined();
      expect(compactDynamicToolOutput({ result: { body: "Private result" } })).toBeUndefined();
    });

    it("uses the first result data but combines explicit failure flags across content blocks", () => {
      expect(
        compactDynamicToolOutput([
          { text: JSON.stringify({ threadId: "first" }) },
          { text: JSON.stringify({ threadId: "second", isError: true, error: "Private error" }) },
        ]),
      ).toEqual({ threadId: "first", isError: true });
      expect(
        compactDynamicToolOutput([
          { text: "{}" },
          { text: JSON.stringify({ threadId: "second" }) },
        ]),
      ).toBeUndefined();
    });

    it("keeps complete thread creation batches and rollback markers without row bodies", () => {
      expect(
        compactDynamicToolOutput({
          threads: [
            { threadId: "created", status: "running", messages: ["Private message"] },
            { threadId: "reverted", status: "rolled_back", error: "Private error" },
            { status: "rolled_back" },
          ],
        }),
      ).toEqual({
        threads: [
          { threadId: "created" },
          { threadId: "reverted", status: "rolled_back" },
          { status: "rolled_back" },
        ],
      });
      expect(compactDynamicToolOutput({ threadId: "reverted", status: "rolled_back" })).toEqual({
        threadId: "reverted",
        status: "rolled_back",
      });
      expect(compactDynamicToolOutput({ threads: [] })).toEqual({ threads: [] });
    });

    it("omits incomplete or oversized creation evidence instead of returning a partial count", () => {
      for (const threads of [
        [{ threadId: "known" }, { title: "No confirmed ID" }],
        Array.from({ length: 101 }, (_, index) => ({ threadId: `thread-${index}` })),
        Array.from({ length: 100 }, (_, index) => ({ threadId: `${index}`.padEnd(256, "x") })),
        [{ threadId: "x".repeat(257) }],
      ]) {
        expect(
          compactDynamicToolOutput({
            threadId: "must-not-be-counted-as-one",
            status: "rolled_back",
            taskId: "task-1",
            threads,
          }),
        ).toEqual({ taskId: "task-1" });
      }
      const normalBatch = {
        threads: Array.from({ length: 100 }, (_, index) => ({
          threadId: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
        })),
      };
      expect(compactDynamicToolOutput(normalBatch)).toEqual(normalBatch);
      expect(
        new TextEncoder().encode(JSON.stringify(compactDynamicToolOutput(normalBatch))).byteLength,
      ).toBeLessThanOrEqual(8_192);
    });

    it("bounds parsing and envelope scanning while preserving an outer failure marker", () => {
      const oversizedJson = JSON.stringify({ threadId: "hidden", body: "😄".repeat(5_000) });
      for (const content of [
        "x".repeat(1_000_000),
        oversizedJson,
        Array.from({ length: 33 }, () => ({ text: JSON.stringify({ threadId: "hidden" }) })),
        { content: { content: { content: { content: { threadId: "too-deep" } } } } },
      ]) {
        expect(compactDynamicToolOutput({ isError: true, content })).toEqual({ isError: true });
      }
      expect(compactDynamicToolOutput({ threadId: "known", body: "x".repeat(1_000_000) })).toEqual({
        threadId: "known",
      });
    });

    it("is idempotent for compact metadata", () => {
      const compact = compactDynamicToolOutput({
        isError: true,
        structuredContent: {
          threadId: "thread-1",
          threads: [{ threadId: "thread-1" }, { status: "rolled_back" }],
          output: "Private output",
        },
      });
      expect(compactDynamicToolOutput(compact)).toEqual(compact);
    });
  });

  describe("toolOutputIndicatesFailure", () => {
    it("preserves the command failure phrases across shells without copying the output", () => {
      for (const text of [
        "FILE NOT FOUND",
        "No files found",
        "ENOENT",
        "No such file or directory",
        "CommandNotFoundException",
        "command not found",
        "Cannot find path 'a' because it does not exist",
        "The term 'example' is not recognized",
        "is not recognized as the name of a cmdlet",
        "A parameter cannot be found that matches parameter name",
        "<exited with exit code 2>",
        "Exited with exit code 1",
        "exit code: 127",
      ])
        expect(toolOutputIndicatesFailure(text)).toBe(true);
    });

    it("does not mark successful exit codes or incomplete failure phrases", () => {
      for (const text of [
        "Done",
        "exit code: 0",
        "Exited with exit code 0",
        "cannot find path",
        "is not recognized",
      ]) {
        expect(toolOutputIndicatesFailure(text)).toBe(false);
      }
    });
  });

  describe("toolOutputImages", () => {
    const mcpImage = { type: "image", data: "AAAA", mimeType: "image/png" };
    const claudeImage = {
      type: "image",
      source: { type: "base64", media_type: "image/JPEG", data: "BBBB" },
    };
    const text = { type: "text", text: "{}" };

    it("finds images in each place providers store them, in order", () => {
      expect(toolOutputImages({ content: [text, claudeImage, mcpImage] })).toEqual([
        { mimeType: "image/jpeg", data: "BBBB" },
        { mimeType: "image/png", data: "AAAA" },
      ]);
      expect(toolOutputImages([mcpImage])).toEqual([{ mimeType: "image/png", data: "AAAA" }]);
      expect(toolOutputImages(mcpImage)).toEqual([{ mimeType: "image/png", data: "AAAA" }]);
    });

    it("skips types the server must not serve inline", () => {
      expect(
        toolOutputImages([
          { ...mcpImage, mimeType: "image/svg+xml" },
          { ...mcpImage, mimeType: "text/html" },
          { type: "image", source: { type: "url", url: "https://example.com/a.png" } },
        ]),
      ).toEqual([]);
    });

    it("stops after the first few images", () => {
      const images = toolOutputImages(Array.from({ length: 10_000 }, () => mcpImage));
      expect(images).toHaveLength(MAX_TOOL_OUTPUT_IMAGES);
    });

    it("drops the bytes but keeps each image's position", () => {
      const omitted = omitToolOutputImageData({ content: [text, claudeImage, mcpImage] });
      expect(omitted).toEqual({
        content: [
          text,
          { type: "image", mimeType: "image/jpeg" },
          { type: "image", mimeType: "image/png" },
        ],
      });
      expect(toolOutputImages(omitted)).toEqual([
        { mimeType: "image/jpeg" },
        { mimeType: "image/png" },
      ]);
    });
  });
});
