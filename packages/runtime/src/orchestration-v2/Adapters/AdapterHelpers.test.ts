// Consolidated test suite: CodexImageView.test, claudeChief.test, codexChief.test
import { describe, expect, test } from "vitest";
import { makeClaudeQueryOptions } from "./ClaudeAdapterV2.ts";
import { codexThreadRuntimeParams } from "./CodexAdapterV2.ts";
import { codexImageViewToolItem } from "./CodexImageView.ts";
import { chiefMcpServer, chiefQueryOptions } from "./claudeChief.ts";
import {
  CODEX_CHIEF_CONFIG,
  codexChiefThreadParams,
  codexChiefToolCall,
  codexConfigMcpServers,
} from "./codexChief.ts";
import { type ChiefProfile } from "@caveman-app/engine-core/server/ChiefSessions";
import { ProviderInstanceId, ThreadId } from "@caveman-app/protocol";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

describe("CodexImageView", () => {
  test.each(["/tmp/image.png", "output/image.webp", "C:\\art\\moon.jpg"])(
    "native image reads retain their bounded path: %s",
    (path) => {
      for (const completed of [false, true]) {
        expect(codexImageViewToolItem({ type: "imageView", id: "image", path }, completed)).toEqual(
          {
            id: "image",
            type: "dynamicToolCall",
            tool: "view_image",
            arguments: { path },
            status: completed ? "completed" : "inProgress",
          },
        );
      }
    },
  );

  test.each([
    "",
    "  ",
    "//server/secret.png",
    "\\\\server\\secret.png",
    "/tmp/a\0.png",
    "a".repeat(4097),
    "😀".repeat(1500),
  ])("invalid image view paths never enter tool input", (path) => {
    const tool = codexImageViewToolItem({ type: "imageView", id: "view", path }, true);
    expect(tool).toMatchObject({
      status: "failed",
      arguments: {},
      success: false,
      contentItems: [{ type: "inputText", text: "Image view has an invalid path." }],
    });
  });
});

describe("claudeChief", () => {
  const calls: Array<{ thread: string; input: unknown; runId: string }> = [];
  const profile: ChiefProfile = {
    instructions: "You are the Chief.",
    sections: [{ id: "rules", title: "Your rules", text: "Ship small." } as never],
    tools: [
      {
        name: "queue_add",
        description: "Add an item.",
        input: { type: "object", properties: { text: { type: "string" } }, required: ["text"] },
        run: async (thread, input, call) => (
          calls.push({ thread, input, runId: call.runId }),
          { id: "ci-1" }
        ),
      },
      {
        name: "chat_stop",
        description: "Stop a chat.",
        input: { type: "object", properties: {} },
        run: async () => Promise.reject(new Error("No chat w-9")),
      },
    ],
  };

  test("Claude Code runs the Chief with its prompt alone, no built-in tools and no settings files", () => {
    const chief = chiefQueryOptions(profile);
    const options = makeClaudeQueryOptions({
      modelSelection: {
        instanceId: ProviderInstanceId.make("claudeAgent"),
        model: "claude-sonnet-5-5",
      },
      nativeThreadId: "chief-thread",
      resume: false,
      cwd: "/state/chief",
      tools: chief.tools,
      systemPrompt: chief.systemPrompt,
      allowedTools: chief.allowedTools,
      settingSources: chief.settingSources,
    });
    expect(options.systemPrompt).toBe("You are the Chief.\n\n# Your rules\n\nShip small.");
    expect(options.tools).toEqual([]);
    expect(options.settingSources).toEqual([]);
    expect(options.allowedTools).toEqual(["mcp__chief__queue_add", "mcp__chief__chat_stop"]);
    expect(options.model).toBe("claude-sonnet-5-5");
  });

  test("the Chief's tools answer over MCP as the Chief's thread, inside its current run", async () => {
    const thread = ThreadId.make("caveman:chief-1");
    let run = "run-1";
    const server = chiefMcpServer(profile, thread, () => run);
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    await server.instance.connect(serverSide);
    const client = new Client({ name: "test", version: "1" });
    await client.connect(clientSide);
    const listed = await client.listTools();
    expect(listed.tools.map((t) => [t.name, t.inputSchema.required])).toEqual([
      ["queue_add", ["text"]],
      ["chat_stop", undefined],
    ]);
    run = "run-2";
    const added = await client.callTool({ name: "queue_add", arguments: { text: "ship it" } });
    expect(added.content).toEqual([{ type: "text", text: '{"id":"ci-1"}' }]);
    expect(calls).toEqual([{ thread, input: { text: "ship it" }, runId: "run-2" }]);
    // A refused call is the tool's error text, never a crash of the server.
    const refused = await client.callTool({ name: "chat_stop", arguments: {} });
    expect([refused.isError, refused.content]).toEqual([
      true,
      [{ type: "text", text: "No chat w-9" }],
    ]);
    await client.close();
  });
});

describe("codexChief", () => {
  const calls: Array<{ thread: string; input: unknown; runId: string; callId: string }> = [];
  const profile: ChiefProfile = {
    instructions: "You are the Chief.",
    sections: [{ id: "rules", title: "Your rules", text: "Ship small." } as never],
    tools: [
      {
        name: "queue_add",
        description: "Add an item.",
        input: { type: "object", properties: { text: { type: "string" } }, required: ["text"] },
        run: async (thread, input, call) => (
          calls.push({ thread, input, runId: call.runId, callId: call.callId }),
          { id: "ci-1" }
        ),
      },
      {
        name: "chat_stop",
        description: "Stop a chat.",
        input: { type: "object", properties: {} },
        run: async () => Promise.reject(new Error("No chat w-9")),
      },
    ],
  };

  test("a Chief thread is the Chief's prompt and tools alone, every MCP server of the person's turned off", () => {
    const chief = codexChiefThreadParams(profile, ["github", "node_repl", "acme.tools"]);
    expect(chief.baseInstructions).toBe("You are the Chief.\n\n# Your rules\n\nShip small.");
    expect(chief.dynamicTools).toEqual([
      {
        type: "function",
        name: "queue_add",
        description: "Add an item.",
        inputSchema: profile.tools[0]!.input,
      },
      {
        type: "function",
        name: "chat_stop",
        description: "Stop a chat.",
        inputSchema: { type: "object", properties: {} },
      },
    ]);
    expect([chief.sandbox, chief.approvalPolicy]).toEqual(["read-only", "never"]);
    expect(Object.keys(chief.config).some((key) => key.startsWith("mcp_servers."))).toBe(false);
    expect(codexChiefThreadParams(profile, []).config).not.toHaveProperty("mcp_servers");
    expect(chief.config).toEqual({
      ...CODEX_CHIEF_CONFIG,
      // One table, merged into the person's: a dotted key per server would split `acme.tools` at its dot.
      mcp_servers: {
        github: { enabled: false },
        node_repl: { enabled: false },
        "acme.tools": { enabled: false },
      },
    });
    expect(codexConfigMcpServers({ mcp_servers: { github: {}, node_repl: {} } } as never)).toEqual([
      "github",
      "node_repl",
    ]);
    expect(codexConfigMcpServers({} as never)).toEqual([]);
  });

  test("a Chief thread takes none of a chat's servers, plugins, instructions or settings, and keeps Auto's route", () => {
    const params = codexThreadRuntimeParams({
      threadId: "thread-chief",
      mcpSession: {
        endpoint: "http://127.0.0.1:43123/mcp",
        authorizationHeader: "Bearer secret",
      } as never,
      plugins: {
        config: { mcp_servers: { slack: { url: "https://slack.example/mcp" } } },
        developerInstructions: "Use the space.",
        toolEnv: { TOKEN: "x" },
      } as never,
      modelSelection: { model: "caveman-auto" },
      runtimePolicy: {
        runtimeMode: "full-access",
        interactionMode: "default",
        cwd: "/state/chief",
      },
      router: { proxy: "http://127.0.0.1:9", session: "thread-chief", chatgpt: true },
      chief: codexChiefThreadParams(profile, []),
    });
    expect(params.developerInstructions).toBeUndefined();
    expect(params.cwd).toBe("/state/chief");
    expect(params.modelProvider).toBe("caveman");
    expect(params.baseInstructions).toContain("You are the Chief.");
    expect(params.dynamicTools?.map((t) => t.name)).toEqual(["queue_add", "chat_stop"]);
    const keys = Object.keys(params.config);
    expect(
      keys.filter((k) => k.startsWith("mcp_servers.") || k.startsWith("shell_environment_policy.")),
    ).toEqual([]);
    expect(keys.filter((k) => k.startsWith("model_providers."))).toEqual([
      "model_providers.caveman",
    ]);
    expect(params.config.web_search).toBe("disabled");
  });

  test("a tool call runs as the Chief's thread in its app run; a failure or an unknown tool is the tool's error text", async () => {
    const thread = ThreadId.make("thread-chief");
    expect(
      await codexChiefToolCall(
        profile,
        thread,
        { tool: "queue_add", arguments: { text: "ship it" }, callId: "call-1" },
        "run-7",
      ),
    ).toEqual({
      success: true,
      contentItems: [{ type: "inputText", text: '{"id":"ci-1"}' }],
    });
    expect(calls).toEqual([
      { thread: "thread-chief", input: { text: "ship it" }, runId: "run-7", callId: "call-1" },
    ]);
    expect(
      await codexChiefToolCall(
        profile,
        thread,
        { tool: "chat_stop", arguments: {}, callId: "call-2" },
        "run-7",
      ),
    ).toEqual({
      success: false,
      contentItems: [{ type: "inputText", text: "No chat w-9" }],
    });
    expect(
      await codexChiefToolCall(
        profile,
        thread,
        { tool: "exec_command", arguments: { cmd: "ls" }, callId: "call-3" },
        "run-7",
      ),
    ).toEqual({
      success: false,
      contentItems: [{ type: "inputText", text: "No Chief tool exec_command." }],
    });
  });
});
