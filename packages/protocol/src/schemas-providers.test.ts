import * as Schema from "effect/Schema";
import { ThreadId } from "./baseSchemas.ts";
import { ExecutionEnvironmentDescriptor } from "./environment.ts";
import {
  ProviderEvent,
  ProviderSendTurnInput,
  ProviderSession,
  ProviderSessionStartInput,
  ProviderUploadFeedbackError,
  ProviderUploadFeedbackInput,
  ProviderUploadFeedbackResult,
} from "./provider.ts";
import {
  ProviderDriverKind,
  ProviderInstanceConfig,
  ProviderInstanceConfigMap,
  ProviderInstanceId,
  ProviderInstanceRef,
} from "./providerInstance.ts";
import { ProviderRuntimeEvent } from "./providerRuntime.ts";
import { ProviderAuthResponse, ProviderAuthState } from "./providerSetup.ts";
import {
  OtlpEndpointCheckInput,
  ServerConfig,
  ServerObservability,
  ServerProvider,
  ServerProviders,
  ServerUpsertKeybindingResult,
  resolveEnvironmentMachineKind,
} from "./server.ts";
import { ServerSettings } from "./settings.ts";
import { describe, expect, it } from "vitest";

describe("provider", () => {
  // Ported from T3 Code (MIT), packages/contracts/src/provider.test.ts @ ab3a3cd1.

  const decodeProviderSessionStartInput = Schema.decodeUnknownSync(ProviderSessionStartInput);
  const decodeProviderSendTurnInput = Schema.decodeUnknownSync(ProviderSendTurnInput);
  const decodeProviderSession = Schema.decodeUnknownSync(ProviderSession);
  const decodeProviderEvent = Schema.decodeUnknownSync(ProviderEvent);
  const decodeProviderUploadFeedbackInput = Schema.decodeUnknownSync(ProviderUploadFeedbackInput);
  const decodeProviderUploadFeedbackResult = Schema.decodeUnknownSync(ProviderUploadFeedbackResult);

  function getOptionValue(
    options: ReadonlyArray<{ id: string; value: unknown }> | undefined,
    id: string,
  ): unknown {
    return options?.find((option) => option.id === id)?.value;
  }

  describe("ProviderSessionStartInput", () => {
    it("accepts codex-compatible payloads", () => {
      const parsed = decodeProviderSessionStartInput({
        threadId: "thread-1",
        provider: "codex",
        cwd: "/tmp/workspace",
        modelSelection: {
          provider: "codex",
          model: "gpt-5.3-codex",
          options: [
            { id: "reasoningEffort", value: "high" },
            { id: "fastMode", value: true },
          ],
        },
        runtimeMode: "full-access",
      });
      expect(parsed.runtimeMode).toBe("full-access");
      expect(parsed.modelSelection?.instanceId).toBe("codex");
      expect(parsed.modelSelection?.model).toBe("gpt-5.3-codex");
      expect(getOptionValue(parsed.modelSelection?.options, "reasoningEffort")).toBe("high");
      expect(getOptionValue(parsed.modelSelection?.options, "fastMode")).toBe(true);
    });

    it("rejects payloads without runtime mode", () => {
      expect(() =>
        decodeProviderSessionStartInput({
          threadId: "thread-1",
          provider: "codex",
        }),
      ).toThrow();
    });

    it("accepts claude runtime knobs", () => {
      const parsed = decodeProviderSessionStartInput({
        threadId: "thread-1",
        provider: "claudeAgent",
        cwd: "/tmp/workspace",
        modelSelection: {
          provider: "claudeAgent",
          model: "claude-sonnet-4-6",
          options: [
            { id: "thinking", value: true },
            { id: "effort", value: "max" },
            { id: "fastMode", value: true },
          ],
        },
        runtimeMode: "full-access",
      });
      expect(parsed.provider).toBe("claudeAgent");
      expect(parsed.modelSelection?.instanceId).toBe("claudeAgent");
      expect(parsed.modelSelection?.model).toBe("claude-sonnet-4-6");
      expect(getOptionValue(parsed.modelSelection?.options, "thinking")).toBe(true);
      expect(getOptionValue(parsed.modelSelection?.options, "effort")).toBe("max");
      expect(getOptionValue(parsed.modelSelection?.options, "fastMode")).toBe(true);
      expect(parsed.runtimeMode).toBe("full-access");
    });

    it("accepts cursor provider", () => {
      const parsed = decodeProviderSessionStartInput({
        threadId: "thread-1",
        provider: "cursor",
        cwd: "/tmp/workspace",
        runtimeMode: "full-access",
        modelSelection: {
          provider: "cursor",
          model: "composer-2",
          options: [{ id: "fastMode", value: true }],
        },
      });
      expect(parsed.provider).toBe("cursor");
      expect(parsed.modelSelection?.instanceId).toBe("cursor");
      expect(parsed.modelSelection?.model).toBe("composer-2");
      expect(getOptionValue(parsed.modelSelection?.options, "fastMode")).toBe(true);
    });

    it("accepts fork-provided driver kinds as branded slugs", () => {
      const parsed = decodeProviderSessionStartInput({
        threadId: "thread-1",
        provider: "ollama",
        providerInstanceId: "ollama_local",
        cwd: "/tmp/workspace",
        runtimeMode: "full-access",
        modelSelection: {
          instanceId: "ollama_local",
          model: "llama3.3",
        },
      });

      expect(parsed.provider).toBe("ollama");
      expect(parsed.providerInstanceId).toBe("ollama_local");
      expect(parsed.modelSelection?.instanceId).toBe("ollama_local");
    });
  });

  describe("ProviderSendTurnInput", () => {
    it("accepts 100 attachments and rejects 101", () => {
      const attachments = Array.from({ length: 100 }, (_, index) => ({
        type: "image",
        id: `image-${index}`,
        name: "image.png",
        mimeType: "image/png",
        sizeBytes: 1,
      }));
      expect(
        decodeProviderSendTurnInput({ threadId: "thread-1", attachments }).attachments,
      ).toHaveLength(100);
      expect(() =>
        decodeProviderSendTurnInput({
          threadId: "thread-1",
          attachments: [...attachments, attachments[0]],
        }),
      ).toThrow();
    });

    it.each(["image", "file"])(
      "caps total image bytes for %s attachments without charging videos",
      (type) => {
        const image = {
          type,
          id: "image",
          name: "image.png",
          mimeType: "image/png",
          sizeBytes: 10 * 1024 * 1024,
        };
        const video = {
          type: "file",
          id: "video",
          name: "video.mp4",
          mimeType: "video/mp4",
          sizeBytes: 50 * 1024 * 1024,
        };
        expect(
          decodeProviderSendTurnInput({
            threadId: "thread-1",
            attachments: [...Array.from({ length: 8 }, () => image), video],
          }).attachments,
        ).toHaveLength(9);
        expect(() =>
          decodeProviderSendTurnInput({
            threadId: "thread-1",
            attachments: [...Array.from({ length: 8 }, () => image), { ...image, sizeBytes: 1 }],
          }),
        ).toThrow(/80 MiB/);
      },
    );

    it("accepts codex modelSelection", () => {
      const parsed = decodeProviderSendTurnInput({
        threadId: "thread-1",
        modelSelection: {
          provider: "codex",
          model: "gpt-5.3-codex",
          options: [
            { id: "reasoningEffort", value: "xhigh" },
            { id: "fastMode", value: true },
          ],
        },
      });

      expect(parsed.modelSelection?.instanceId).toBe("codex");
      expect(parsed.modelSelection?.model).toBe("gpt-5.3-codex");
      expect(getOptionValue(parsed.modelSelection?.options, "reasoningEffort")).toBe("xhigh");
      expect(getOptionValue(parsed.modelSelection?.options, "fastMode")).toBe(true);
    });

    it("accepts claude modelSelection including ultrathink", () => {
      const parsed = decodeProviderSendTurnInput({
        threadId: "thread-1",
        modelSelection: {
          provider: "claudeAgent",
          model: "claude-sonnet-4-6",
          options: [
            { id: "effort", value: "ultrathink" },
            { id: "fastMode", value: true },
          ],
        },
      });

      expect(parsed.modelSelection?.instanceId).toBe("claudeAgent");
      expect(getOptionValue(parsed.modelSelection?.options, "effort")).toBe("ultrathink");
      expect(getOptionValue(parsed.modelSelection?.options, "fastMode")).toBe(true);
    });
  });

  describe("provider feedback", () => {
    it("accepts a thread and an optional feedback reason", () => {
      expect(
        decodeProviderUploadFeedbackInput({
          threadId: "thread-1",
          reason: "The agent stopped early.",
        }),
      ).toEqual({ threadId: "thread-1", reason: "The agent stopped early." });
      expect(decodeProviderUploadFeedbackInput({ threadId: "thread-1" })).toEqual({
        threadId: "thread-1",
      });
    });

    it("returns the shareable Codex feedback identifier", () => {
      expect(decodeProviderUploadFeedbackResult({ feedbackId: "provider-thread-1" })).toEqual({
        feedbackId: "provider-thread-1",
      });
    });

    it("keeps the failed thread and original cause without exposing upstream text", () => {
      const cause = new Error("provider request secret");
      const error = new ProviderUploadFeedbackError({
        threadId: ThreadId.make("thread-1"),
        cause,
      });

      expect(error.threadId).toBe("thread-1");
      expect(error.cause).toBe(cause);
      expect(error.message).toBe("Failed to upload feedback for thread thread-1.");
      expect(error.message).not.toContain("provider request secret");
    });
  });

  describe("providerInstanceId routing key (slice-2 invariant)", () => {
    it("decodes a ProviderSessionStartInput without providerInstanceId (legacy producer)", () => {
      const parsed = decodeProviderSessionStartInput({
        threadId: "thread-1",
        provider: "codex",
        runtimeMode: "full-access",
      });
      expect(parsed.providerInstanceId).toBeUndefined();
    });

    it("decodes a ProviderSessionStartInput with providerInstanceId (post-migration producer)", () => {
      const parsed = decodeProviderSessionStartInput({
        threadId: "thread-1",
        provider: "codex",
        providerInstanceId: "codex_personal",
        runtimeMode: "full-access",
      });
      expect(parsed.providerInstanceId).toBe("codex_personal");
    });

    it("propagates providerInstanceId through ProviderSession decode", () => {
      const session = decodeProviderSession({
        provider: "codex",
        providerInstanceId: "codex_work",
        status: "ready",
        runtimeMode: "full-access",
        threadId: "thread-1",
        createdAt: "2024-01-01T00:00:00Z",
        updatedAt: "2024-01-01T00:00:00Z",
      });
      expect(session.providerInstanceId).toBe("codex_work");
    });

    it("decodes ProviderSession for fork-provided driver kinds", () => {
      const session = decodeProviderSession({
        provider: "ollama",
        providerInstanceId: "ollama_local",
        status: "ready",
        runtimeMode: "full-access",
        threadId: "thread-1",
        createdAt: "2024-01-01T00:00:00Z",
        updatedAt: "2024-01-01T00:00:00Z",
      });

      expect(session.provider).toBe("ollama");
      expect(session.providerInstanceId).toBe("ollama_local");
    });

    it("decodes a ProviderEvent carrying both legacy provider and new instance routing", () => {
      const event = decodeProviderEvent({
        id: "event-1",
        kind: "notification",
        provider: "codex",
        providerInstanceId: "codex_personal",
        threadId: "thread-1",
        createdAt: "2024-01-01T00:00:00Z",
        method: "session.created",
      });
      expect(event.provider).toBe("codex");
      expect(event.providerInstanceId).toBe("codex_personal");
    });

    it("rejects providerInstanceId values that fail the slug pattern (defense in depth)", () => {
      expect(() =>
        decodeProviderSessionStartInput({
          threadId: "thread-1",
          provider: "codex",
          providerInstanceId: "1bad",
          runtimeMode: "full-access",
        }),
      ).toThrow();
    });
  });
});

describe("providerInstance", () => {
  // Ported from T3 Code (MIT), packages/contracts/src/providerInstance.test.ts @ ab3a3cd1.

  const decodeProviderDriverKind = Schema.decodeUnknownSync(ProviderDriverKind);
  const decodeProviderInstanceId = Schema.decodeUnknownSync(ProviderInstanceId);
  const decodeProviderInstanceRef = Schema.decodeUnknownSync(ProviderInstanceRef);
  const decodeProviderInstanceConfig = Schema.decodeUnknownSync(ProviderInstanceConfig);
  const decodeProviderInstanceConfigMap = Schema.decodeUnknownSync(ProviderInstanceConfigMap);

  describe("provider slug validation (shared by driver + instance ids)", () => {
    const cases = [
      { schemaName: "ProviderInstanceId", decode: decodeProviderInstanceId },
      { schemaName: "ProviderDriverKind", decode: decodeProviderDriverKind },
    ] as const;

    describe.each(cases)("$schemaName", ({ decode }) => {
      it.each(["codex", "codex_personal", "codex-work", "claudeAgent", "x", "abc123", "ollama"])(
        "accepts %s",
        (id) => {
          expect(decode(id)).toBe(id);
        },
      );

      it.each([
        ["empty string", ""],
        ["leading digit", "1codex"],
        ["leading dash", "-codex"],
        ["leading underscore", "_codex"],
        ["whitespace inside", "codex personal"],
        ["dot inside", "codex.personal"],
        ["slash inside", "codex/personal"],
      ])("rejects %s", (_label, value) => {
        expect(() => decode(value)).toThrow();
      });

      it("trims surrounding whitespace before validating", () => {
        expect(decode("  codex_work  ")).toBe("codex_work");
      });

      it("rejects ids longer than 64 characters", () => {
        const tooLong = "a".repeat(65);
        expect(() => decode(tooLong)).toThrow();
        const justRight = "a".repeat(64);
        expect(decode(justRight)).toBe(justRight);
      });
    });
  });

  describe("ProviderInstanceRef", () => {
    it("decodes a driver ref", () => {
      const ref = decodeProviderInstanceRef({
        instanceId: "codex_work",
        driver: "codex",
      });
      expect(ref.instanceId).toBe("codex_work");
      expect(ref.driver).toBe("codex");
    });

    it("decodes a fork-defined driver ref without complaint", () => {
      const ref = decodeProviderInstanceRef({
        instanceId: "ollama_local",
        driver: "ollama",
      });
      expect(ref.instanceId).toBe("ollama_local");
      expect(ref.driver).toBe("ollama");
    });

    it("rejects refs whose driver field is not a valid slug", () => {
      expect(() =>
        decodeProviderInstanceRef({
          instanceId: "codex",
          driver: "1nope",
        }),
      ).toThrow();
    });
  });

  describe("ProviderInstanceConfig", () => {
    it("accepts a minimal config envelope for a driver", () => {
      const decoded = decodeProviderInstanceConfig({ driver: "codex" });
      expect(decoded.driver).toBe("codex");
      expect(decoded.displayName).toBeUndefined();
      expect(decoded.enabled).toBeUndefined();
      expect(decoded.config).toBeUndefined();
    });

    it("preserves driver-opaque config payloads verbatim", () => {
      const opaqueConfig = { homePath: "~/.codex_personal", binaryPath: "codex" };
      const decoded = decodeProviderInstanceConfig({
        driver: "codex",
        displayName: "Codex (personal)",
        accentColor: "#dc2626",
        enabled: true,
        config: opaqueConfig,
      });
      expect(decoded.displayName).toBe("Codex (personal)");
      expect(decoded.accentColor).toBe("#dc2626");
      expect(decoded.enabled).toBe(true);
      expect(decoded.config).toEqual(opaqueConfig);
    });

    it("trims provider instance envelope fields", () => {
      const decoded = decodeProviderInstanceConfig({
        driver: "  codex  ",
        displayName: "  Codex Personal  ",
        accentColor: "  #dc2626  ",
        environment: [{ name: "  OPENROUTER_API_KEY  ", value: "  sk-or-test  " }],
      });

      expect(decoded).toMatchObject({
        driver: "codex",
        displayName: "Codex Personal",
        accentColor: "#dc2626",
        environment: [{ name: "OPENROUTER_API_KEY", value: "  sk-or-test  " }],
      });
    });

    it("decodes generic environment variables on the instance envelope", () => {
      const decoded = decodeProviderInstanceConfig({
        driver: "claudeAgent",
        environment: [
          { name: "ANTHROPIC_BASE_URL", value: "https://openrouter.ai/api", sensitive: false },
          { name: "OPENROUTER_API_KEY", value: "sk-or-test", sensitive: true },
          { name: "ANTHROPIC_API_KEY", value: "", sensitive: false },
        ],
      });

      expect(decoded.environment).toEqual([
        { name: "ANTHROPIC_BASE_URL", value: "https://openrouter.ai/api", sensitive: false },
        { name: "OPENROUTER_API_KEY", value: "sk-or-test", sensitive: true },
        { name: "ANTHROPIC_API_KEY", value: "", sensitive: false },
      ]);
    });

    it("rejects invalid environment variable names", () => {
      expect(() =>
        decodeProviderInstanceConfig({
          driver: "codex",
          environment: [{ name: "HAS-DASH", value: "x", sensitive: false }],
        }),
      ).toThrow();
    });

    it("decodes envelopes that name an unknown driver and preserves their config opaquely", () => {
      const opaqueConfig = { someUnknownKnob: 42, model: "llama3" };
      const decoded = decodeProviderInstanceConfig({
        driver: "ollama",
        displayName: "Ollama",
        enabled: true,
        config: opaqueConfig,
      });
      expect(decoded.driver).toBe("ollama");
      expect(decoded.config).toEqual(opaqueConfig);
    });

    it("rejects a blank displayName (must be trimmed non-empty)", () => {
      expect(() => decodeProviderInstanceConfig({ driver: "codex", displayName: "   " })).toThrow();
    });

    it("rejects driver values that do not satisfy the slug pattern", () => {
      expect(() => decodeProviderInstanceConfig({ driver: "" })).toThrow();
      expect(() => decodeProviderInstanceConfig({ driver: "has spaces" })).toThrow();
    });
  });

  describe("ProviderInstanceConfigMap", () => {
    it("decodes a multi-instance map mixing first-party and fork drivers", () => {
      const decoded = decodeProviderInstanceConfigMap({
        codex_personal: {
          driver: "codex",
          displayName: "Codex (personal)",
          config: { homePath: "~/.codex_personal" },
        },
        codex_work: {
          driver: "codex",
          config: { homePath: "~/.codex_work" },
        },
        claudeAgent: { driver: "claudeAgent" },
        ollama_local: { driver: "ollama", config: { endpoint: "http://localhost:11434" } },
      });
      expect(new Set(Object.keys(decoded))).toEqual(
        new Set(["claudeAgent", "codex_personal", "codex_work", "ollama_local"]),
      );
      expect(decoded[ProviderInstanceId.make("codex_personal")]?.driver).toBe("codex");
      expect(decoded[ProviderInstanceId.make("codex_work")]?.config).toEqual({
        homePath: "~/.codex_work",
      });
      expect(decoded[ProviderInstanceId.make("ollama_local")]?.driver).toBe("ollama");
    });

    it("rejects keys that fail the instance-id pattern", () => {
      expect(() =>
        decodeProviderInstanceConfigMap({
          "1codex": { driver: "codex" },
        }),
      ).toThrow();
    });
  });
});

describe("providerRuntime", () => {
  // Ported from T3 Code (MIT), packages/contracts/src/providerRuntime.test.ts @ ab3a3cd1.

  const decodeRuntimeEvent = Schema.decodeUnknownSync(ProviderRuntimeEvent);

  describe("ProviderRuntimeEvent", () => {
    it("requires input and output totals for complete turn usage", () => {
      const completeEvent = {
        type: "turn.completed",
        eventId: "event-complete-usage",
        provider: "codex",
        createdAt: "2026-02-28T00:00:00.000Z",
        threadId: "thread-1",
        turnId: "turn-1",
        payload: {
          state: "completed",
          tokenUsage: {
            usageStatus: "complete",
            usageScope: "main_agent",
            hasSubagents: false,
          },
        },
      };

      expect(() => decodeRuntimeEvent(completeEvent)).toThrow();
      expect(
        decodeRuntimeEvent({
          ...completeEvent,
          payload: {
            ...completeEvent.payload,
            tokenUsage: {
              ...completeEvent.payload.tokenUsage,
              inputTokens: 10,
              outputTokens: 2,
            },
          },
        }).type,
      ).toBe("turn.completed");
      expect(
        decodeRuntimeEvent({
          ...completeEvent,
          payload: {
            ...completeEvent.payload,
            tokenUsage: {
              ...completeEvent.payload.tokenUsage,
              usageStatus: "partial",
            },
          },
        }).type,
      ).toBe("turn.completed");
    });

    it("accepts fork-provided driver kinds as branded slugs", () => {
      const parsed = decodeRuntimeEvent({
        type: "session.started",
        eventId: "event-ollama-session",
        provider: "ollama",
        providerInstanceId: "ollama_local",
        createdAt: "2026-02-28T00:00:00.000Z",
        threadId: "thread-1",
        payload: {
          message: "started",
        },
      });

      expect(parsed.provider).toBe("ollama");
      expect(parsed.providerInstanceId).toBe("ollama_local");
    });

    it("decodes turn.plan.updated for plan rendering", () => {
      const parsed = decodeRuntimeEvent({
        type: "turn.plan.updated",
        eventId: "event-1",
        provider: "claudeAgent",
        sessionId: "runtime-session-1",
        createdAt: "2026-02-28T00:00:00.000Z",
        threadId: "thread-1",
        turnId: "turn-1",
        payload: {
          explanation: "Implement schema updates",
          plan: [
            { step: "Define event union", status: "completed" },
            { step: "Wire adapter mapping", status: "inProgress" },
          ],
        },
      });

      expect(parsed.type).toBe("turn.plan.updated");
      if (parsed.type !== "turn.plan.updated") {
        throw new Error("expected turn.plan.updated");
      }
      expect(parsed.payload.plan).toHaveLength(2);
      expect(parsed.payload.plan[1]?.status).toBe("inProgress");
    });

    it("decodes proposed-plan completion events", () => {
      const parsed = decodeRuntimeEvent({
        type: "turn.proposed.completed",
        eventId: "event-proposed-plan-1",
        provider: "codex",
        createdAt: "2026-02-28T00:00:00.000Z",
        threadId: "thread-1",
        turnId: "turn-1",
        payload: {
          planMarkdown: "# Ship it",
        },
      });

      expect(parsed.type).toBe("turn.proposed.completed");
      if (parsed.type !== "turn.proposed.completed") {
        throw new Error("expected turn.proposed.completed");
      }
      expect(parsed.payload.planMarkdown).toBe("# Ship it");
    });

    it("decodes user-input.requested with structured questions", () => {
      const parsed = decodeRuntimeEvent({
        type: "user-input.requested",
        eventId: "event-2",
        provider: "claudeAgent",
        sessionId: "runtime-session-2",
        createdAt: "2026-02-28T00:00:01.000Z",
        threadId: "thread-2",
        requestId: "request-1",
        payload: {
          questions: [
            {
              id: "sandbox_mode",
              header: "Sandbox",
              question: "Which mode should be used?",
              options: [
                {
                  label: "workspace-write",
                  description: "Allow edits in workspace only",
                },
                {
                  label: "danger-full-access",
                  description: "Allow unrestricted access",
                },
              ],
            },
          ],
        },
      });

      expect(parsed.type).toBe("user-input.requested");
      if (parsed.type !== "user-input.requested") {
        throw new Error("expected user-input.requested");
      }
      expect(parsed.payload.questions[0]?.id).toBe("sandbox_mode");
      expect(parsed.payload.questions[0]?.options).toHaveLength(2);
    });

    it("decodes user-input.resolved with answer map", () => {
      const parsed = decodeRuntimeEvent({
        type: "user-input.resolved",
        eventId: "event-3",
        provider: "claudeAgent",
        sessionId: "runtime-session-2",
        createdAt: "2026-02-28T00:00:02.000Z",
        threadId: "thread-2",
        requestId: "request-1",
        payload: {
          answers: {
            sandbox_mode: "workspace-write",
          },
        },
      });

      expect(parsed.type).toBe("user-input.resolved");
      if (parsed.type !== "user-input.resolved") {
        throw new Error("expected user-input.resolved");
      }
      expect(parsed.payload.answers.sandbox_mode).toBe("workspace-write");
    });

    it("rejects legacy message.delta type", () => {
      expect(() =>
        decodeRuntimeEvent({
          type: "message.delta",
          eventId: "event-4",
          provider: "codex",
          sessionId: "runtime-session-3",
          createdAt: "2026-02-28T00:00:03.000Z",
          payload: { delta: "legacy" },
        }),
      ).toThrow();
    });

    it("rejects empty branded canonical ids", () => {
      expect(() =>
        decodeRuntimeEvent({
          type: "runtime.error",
          eventId: "event-5",
          provider: "codex",
          sessionId: "runtime-session-3",
          createdAt: "2026-02-28T00:00:03.000Z",
          threadId: "   ",
          payload: { message: "boom" },
        }),
      ).toThrow();
    });

    it("decodes normalized thread token usage snapshots", () => {
      const parsed = decodeRuntimeEvent({
        type: "thread.token-usage.updated",
        eventId: "event-token-usage-1",
        provider: "claudeAgent",
        createdAt: "2026-02-28T00:00:04.000Z",
        threadId: "thread-1",
        payload: {
          usage: {
            usedTokens: 31251,
            maxTokens: 200000,
            toolUses: 25,
            durationMs: 43567,
          },
        },
      });

      expect(parsed.type).toBe("thread.token-usage.updated");
      if (parsed.type !== "thread.token-usage.updated") {
        throw new Error("expected thread.token-usage.updated");
      }
      expect(parsed.payload.usage.maxTokens).toBe(200000);
      expect(parsed.payload.usage.usedTokens).toBe(31251);
    });
  });
});

describe("providerSetup", () => {
  // Ported from T3 Code (MIT), packages/contracts/src/providerSetup.test.ts @ ab3a3cd1.

  const decodeResponse = Schema.decodeUnknownSync(ProviderAuthResponse);
  const decodeState = Schema.decodeUnknownSync(ProviderAuthState);

  describe("provider credential responses", () => {
    it("accepts the advertised field limit and rejects oversized or invalid fields", () => {
      const values = Object.fromEntries(
        Array.from({ length: 16 }, (_, i) => [`field_${i}`, "value"]),
      );
      expect(decodeResponse({ type: "credentials", values })).toEqual({
        type: "credentials",
        values,
      });
      expect(() =>
        decodeResponse({ type: "credentials", values: { ...values, extra: "value" } }),
      ).toThrow();
      expect(() => decodeResponse({ type: "credentials", values: { "": "value" } })).toThrow();
      expect(() =>
        decodeResponse({ type: "credentials", values: { token: "x".repeat(16_385) } }),
      ).toThrow();
    });
  });

  describe("provider auth state", () => {
    it("drops auth variants from newer servers instead of rejecting the state", () => {
      const method = { id: "browser", name: "Browser", description: null, type: "agent" };
      expect(
        decodeState({
          instanceId: "cursor",
          phase: "waiting",
          flowId: null,
          authorizationUrl: null,
          expiresAt: null,
          message: null,
          methods: [method, { ...method, id: "passkey", type: "passkey" }],
          interaction: { type: "passkey", id: "passkey" },
          credentialOwner: "keychain",
        }),
      ).toEqual({
        instanceId: "cursor",
        phase: "waiting",
        flowId: null,
        authorizationUrl: null,
        expiresAt: null,
        message: null,
        methods: [method],
      });
    });
  });
});

describe("server", () => {
  // Ported from T3 Code (MIT), packages/contracts/src/server.test.ts @ ab3a3cd1.

  const decodeServerProvider = Schema.decodeUnknownSync(ServerProvider);
  const decodeServerProviders = Schema.decodeUnknownSync(ServerProviders);
  const decodeServerObservability = Schema.decodeUnknownSync(ServerObservability);
  const decodeUpsertKeybindingResult = Schema.decodeUnknownSync(ServerUpsertKeybindingResult);
  const decodeAvailableEditors = Schema.decodeUnknownSync(ServerConfig.fields.availableEditors);

  const baseProviderSnapshot = {
    instanceId: "codex",
    driver: "codex",
    enabled: true,
    installed: true,
    version: "1.0.0",
    status: "ready",
    auth: { status: "authenticated" },
    checkedAt: "2026-04-10T00:00:00.000Z",
    models: [],
  };

  describe("ServerProvider", () => {
    it("preserves installed-version presence through the provider wire codec", () => {
      const encode = Schema.encodeSync(ServerProvider);
      for (const installation of [{}, { installedVersion: null }, { installedVersion: "1.2.3" }]) {
        const decoded = decodeServerProvider({ ...baseProviderSnapshot, ...installation });
        const wire = JSON.parse(JSON.stringify(encode(decoded)));
        expect(wire).toMatchObject({ version: "1.0.0", ...installation });
        expect(Object.hasOwn(wire, "installedVersion")).toBe(
          Object.hasOwn(installation, "installedVersion"),
        );
        expect(decodeServerProvider(wire)).toEqual(decoded);
      }
    });

    it.each([undefined, true, false])(
      "decodes workspace command discovery pending=%s",
      (pending) => {
        const workspace = {
          cwd: "/workspace/project",
          checkedAt: baseProviderSnapshot.checkedAt,
          slashCommands: [{ name: "compact" }],
          ...(pending === undefined ? {} : { slashCommandsPending: pending }),
          skills: [{ name: "project", path: "/workspace/project/SKILL.md", enabled: true }],
        };
        const parsed = decodeServerProvider({
          ...baseProviderSnapshot,
          workspaceSnapshots: [workspace],
        });
        expect(parsed.workspaceSnapshots).toEqual([workspace]);
      },
    );

    it("defaults capability arrays when decoding provider snapshots", () => {
      const parsed = decodeServerProvider({
        instanceId: "codex",
        driver: "codex",
        enabled: true,
        installed: true,
        version: "1.0.0",
        status: "ready",
        auth: {
          status: "authenticated",
        },
        checkedAt: "2026-04-10T00:00:00.000Z",
        supportedRuntimeModes: ["approval-required", "future-mode", "full-access"],
        models: [],
      });

      expect(parsed.slashCommands).toEqual([]);
      expect(parsed.skills).toEqual([]);
      expect(parsed.supportedRuntimeModes).toEqual(["approval-required", "full-access"]);
      expect(parsed.versionAdvisory).toBeUndefined();
      expect(parsed.updateState).toBeUndefined();
    });

    it("defaults one-click update support when decoding older advisory snapshots", () => {
      const parsed = decodeServerProvider({
        instanceId: "codex",
        driver: "codex",
        enabled: true,
        installed: true,
        version: "1.0.0",
        status: "ready",
        auth: {
          status: "authenticated",
        },
        checkedAt: "2026-04-10T00:00:00.000Z",
        models: [],
        versionAdvisory: {
          status: "behind_latest",
          currentVersion: "1.0.0",
          latestVersion: "1.0.1",
          updateCommand: "npm install -g @openai/codex@latest",
          checkedAt: "2026-04-10T00:00:00.000Z",
          message: "Update available.",
        },
      });

      expect(parsed.versionAdvisory?.canUpdate).toBe(false);
    });

    it("decodes continuation group metadata", () => {
      const parsed = decodeServerProvider({
        instanceId: "codex_personal",
        driver: "codex",
        continuation: { groupKey: "codex:home:/Users/dev/.codex" },
        enabled: true,
        installed: true,
        version: "1.0.0",
        status: "ready",
        auth: {
          status: "authenticated",
        },
        checkedAt: "2026-04-10T00:00:00.000Z",
        models: [],
      });

      expect(parsed.continuation?.groupKey).toBe("codex:home:/Users/dev/.codex");
    });

    it("decodes optional legacy model metadata", () => {
      const parsed = decodeServerProvider({
        instanceId: "codex",
        driver: "codex",
        enabled: true,
        installed: true,
        version: "1.0.0",
        status: "ready",
        auth: { status: "authenticated" },
        checkedAt: "2026-04-10T00:00:00.000Z",
        models: [
          {
            slug: "gpt-5.4",
            name: "GPT-5.4",
            isCustom: false,
            isLegacy: true,
            capabilities: null,
          },
        ],
      });

      expect(parsed.models[0]?.isLegacy).toBe(true);
    });
  });

  describe("server config forward compatibility", () => {
    it("drops config issues with kinds this build does not know", () => {
      const parsed = decodeUpsertKeybindingResult({
        keybindings: [],
        issues: [
          { kind: "keybindings.invalid-entry", message: "Bad entry", index: 2 },
          { kind: "keybindings.future-issue", message: "From a newer server" },
        ],
      });

      expect(parsed.issues).toEqual([
        { kind: "keybindings.invalid-entry", message: "Bad entry", index: 2 },
      ]);
    });

    it("drops editor ids this build does not know", () => {
      const parsed = decodeAvailableEditors(["zed", "some-future-editor", "vscode"]);

      expect(parsed).toEqual(["zed", "vscode"]);
    });

    // A provider status this build has never seen (a new ServerProviderState,
    // ServerProviderAuthStatus, etc. member) previously failed the whole
    // `providers` array, taking every other provider down with it and, since
    // `providers` sits inside `ServerConfig`, failing the whole config decode —
    // an older client would drop its connection over one provider it can't
    // render. Dropping just that element keeps every other provider working.
    it("drops providers this build cannot decode instead of failing the whole array", () => {
      const decodedBase = decodeServerProvider(baseProviderSnapshot);

      const parsed = decodeServerProviders([
        baseProviderSnapshot,
        { ...baseProviderSnapshot, instanceId: "future", status: "some-future-status" },
      ]);

      expect(parsed).toEqual([decodedBase]);
    });

    it("drops usage windows this build cannot decode instead of failing the provider", () => {
      const parsed = decodeServerProvider({
        ...baseProviderSnapshot,
        usageLimits: {
          checkedAt: "2026-04-10T00:00:00.000Z",
          windows: [
            { id: "primary", kind: "session", label: "Session", usedPercent: 12 },
            { id: "future", kind: "some-future-kind", label: "Future", usedPercent: 1 },
            { id: "bad", kind: "weekly", label: "Weekly", usedPercent: 120 },
          ],
        },
      });

      expect(parsed.usageLimits?.windows).toEqual([
        { id: "primary", kind: "session", label: "Session", usedPercent: 12 },
      ]);
    });
  });

  describe("ServerObservability", () => {
    it("reads a server from before the log signal as exporting no logs", () => {
      const parsed = decodeServerObservability({
        logsDirectoryPath: "/tmp/t3/logs",
        localTracingEnabled: true,
        otlpTracesUrl: "https://collector.example.com/v1/traces",
        otlpTracesEnabled: true,
        otlpMetricsEnabled: false,
      });

      expect(parsed.otlpLogsEnabled).toBe(false);
      expect(parsed.otlpLogsUrl).toBeUndefined();
    });
  });

  describe("resolveEnvironmentMachineKind", () => {
    const decodeDescriptor = Schema.decodeUnknownSync(ExecutionEnvironmentDescriptor);
    const decodeSettings = Schema.decodeUnknownSync(ServerSettings);
    const descriptor = (platform: Record<string, unknown>) =>
      decodeDescriptor({
        environmentId: "env-1",
        label: "Box",
        platform: { os: "linux", arch: "x64", ...platform },
        serverVersion: "1.0.0",
        capabilities: {},
      });

    it("prefers the user's pick over what the server detected", () => {
      expect(
        resolveEnvironmentMachineKind({
          environment: descriptor({ machine: "mac-mini" }),
          settings: decodeSettings({ environmentIcon: "laptop" }),
        }),
      ).toBe("laptop");
    });

    it("uses detection when nothing is picked", () => {
      expect(
        resolveEnvironmentMachineKind({
          environment: descriptor({ machine: "mac-mini" }),
          settings: decodeSettings({}),
        }),
      ).toBe("mac-mini");
    });

    it("uses detection from a bare descriptor before connecting", () => {
      expect(
        resolveEnvironmentMachineKind({ environment: descriptor({ machine: "laptop" }) }),
      ).toBe("laptop");
    });

    it("falls back to a server for older servers and before connect", () => {
      expect(
        resolveEnvironmentMachineKind({
          environment: descriptor({}),
          settings: decodeSettings({}),
        }),
      ).toBe("server");
      expect(resolveEnvironmentMachineKind(null)).toBe("server");
    });

    it("drops a machine kind this build does not know instead of failing the descriptor", () => {
      const parsed = descriptor({ machine: "toaster" });

      expect(parsed.platform.machine).toBeUndefined();
      expect(
        resolveEnvironmentMachineKind({ environment: parsed, settings: decodeSettings({}) }),
      ).toBe("server");
    });
  });

  describe("OtlpEndpointCheckInput", () => {
    const decode = Schema.decodeUnknownSync(OtlpEndpointCheckInput);

    it("accepts HTTP receivers only", () => {
      expect(decode({ signal: "traces", url: "https://collector.example.com/v1/traces" }).url).toBe(
        "https://collector.example.com/v1/traces",
      );
      for (const url of ["data:text/plain,ok", "file:///etc/hosts", "collector:4318/v1/traces"]) {
        expect(() => decode({ signal: "traces", url })).toThrow();
      }
    });
  });
});
