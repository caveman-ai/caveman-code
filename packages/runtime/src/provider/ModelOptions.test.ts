// Consolidated test suite: codexModelOptions.test, claudeModelOptions.test, effortOption.test, speedOption.test
import { assert, expect, it } from "@effect/vitest";
import { describe, test } from "vitest";
import { compileClaudeModelSelection } from "../claudeModelOptions.ts";
import { getCodexServiceTierOptionValue } from "../codexModelOptions.ts";
import { mapCodexModelCapabilities } from "./CodexProvider.ts";
import { effortDescriptorOf, effortValueOf } from "./effortOption.ts";
import { speedOptionFor, speedValueOf, speedsOf } from "./speedOption.ts";
import { type ModelSelection, ProviderInstanceId } from "@caveman-app/protocol";
import { createModelSelection } from "@caveman-app/shared/model";

describe("codexModelOptions", () => {
  it("returns the selected Codex service tier id", () => {
    const selection = createModelSelection(ProviderInstanceId.make("codex"), "gpt-5.5", [
      { id: "serviceTier", value: "flex" },
    ]);

    assert.equal(getCodexServiceTierOptionValue(selection), "flex");
  });

  it("keeps legacy persisted fast mode selections working", () => {
    const selection = createModelSelection(ProviderInstanceId.make("codex"), "gpt-5.4", [
      { id: "fastMode", value: true },
    ]);

    assert.equal(getCodexServiceTierOptionValue(selection), "fast");
  });
});

describe("claudeModelOptions", () => {
  const selection = (
    model: string,
    options: NonNullable<ModelSelection["options"]>,
  ): ModelSelection => ({
    instanceId: ProviderInstanceId.make("claude_test"),
    model,
    options,
  });

  describe("compileClaudeModelSelection", () => {
    it("compiles context, effort, and settings together", () => {
      expect(
        compileClaudeModelSelection(
          selection("claude-opus-4-6", [
            { id: "contextWindow", value: "1m" },
            { id: "effort", value: "max" },
            { id: "fastMode", value: true },
          ]),
        ),
      ).toMatchObject({
        apiModelId: "claude-opus-4-6[1m]",
        effort: "max",
        settings: { fastMode: true },
      });
    });

    it("compiles fast mode only for models that expose it", () => {
      expect(
        compileClaudeModelSelection(selection("claude-opus-4-6", [{ id: "fastMode", value: true }]))
          .settings,
      ).toEqual({ fastMode: true });
      expect(
        compileClaudeModelSelection(
          selection("claude-opus-4-6", [{ id: "fastMode", value: false }]),
        ).settings,
      ).toEqual({ fastMode: false });
    });

    it("sends a stale ultrathink pick (no longer offered) at the model's default effort", () => {
      expect(
        compileClaudeModelSelection(
          selection("claude-sonnet-4-6", [{ id: "effort", value: "ultrathink" }]),
        ).effort,
      ).toBe("high");
    });

    it("keeps explicit effort for models missing from the local catalog", () => {
      expect(
        compileClaudeModelSelection(
          selection("claude-pool-model-not-in-catalog", [{ id: "effort", value: "max" }]),
        ).effort,
      ).toBe("max");
      expect(
        compileClaudeModelSelection(selection("claude-pool-model-not-in-catalog", [])).effort,
      ).toBeUndefined();
    });

    it("omits unsupported effort for models missing from the local catalog", () => {
      expect(
        compileClaudeModelSelection(
          selection("claude-pool-model-not-in-catalog", [{ id: "effort", value: "brutal" }]),
        ).effort,
      ).toBeUndefined();
    });

    it("compiles the thinking toggle for models that expose it", () => {
      expect(
        compileClaudeModelSelection(
          selection("claude-haiku-4-5", [{ id: "thinking", value: false }]),
        ).settings,
      ).toEqual({ alwaysThinkingEnabled: false });
    });
  });
});

describe("effortOption", () => {
  const select = (id: string, options: Array<string> = ["low", "high"]) => ({
    id,
    label: id,
    type: "select" as const,
    options: options.map((o) => ({ id: o, label: o })),
  });

  describe("effort option", () => {
    test("every engine's effort list is found: Claude, Codex, Cursor, Pi, OpenCode", () => {
      for (const id of ["effort", "reasoningEffort", "reasoning", "thinking", "variant"])
        expect(effortDescriptorOf([select(id)])?.id).toBe(id);
      // A boolean or another select is not an effort.
      expect(
        effortDescriptorOf([
          { id: "fastMode", label: "Fast", type: "boolean" },
          select("contextWindow"),
        ]),
      ).toBeUndefined();
      expect(
        effortDescriptorOf([{ id: "thinking", label: "Thinking", type: "boolean" }]),
      ).toBeUndefined();
      expect(effortDescriptorOf(undefined)).toBeUndefined();
      // The earlier name wins when a model offers two.
      expect(effortDescriptorOf([select("variant"), select("effort")])?.id).toBe("effort");
    });

    test("an ACP agent's reasoning select is the effort list under the agent's own id", () => {
      const thought = {
        ...select("thought_level_v2", ["minimal", "high"]),
        role: "reasoning" as const,
      };
      expect(effortDescriptorOf([select("mode"), thought])?.id).toBe("thought_level_v2");
      // A named effort list still wins, and an unmarked select is not an effort.
      expect(effortDescriptorOf([thought, select("reasoningEffort")])?.id).toBe("reasoningEffort");
      expect(effortDescriptorOf([select("thought_level_v2")])).toBeUndefined();
    });

    test("a selection's effort is read back under the same names", () => {
      expect(effortValueOf([{ id: "thinking", value: "high" }])).toBe("high");
      expect(
        effortValueOf([
          { id: "variant", value: "xhigh" },
          { id: "agent", value: "build" },
        ]),
      ).toBe("xhigh");
      expect(effortValueOf([{ id: "fastMode", value: true }])).toBeUndefined();
      expect(effortValueOf([{ id: "effort", value: "" }])).toBeUndefined();
      expect(effortValueOf(undefined)).toBeUndefined();
    });
  });
});

describe("speedOption", () => {
  const claudeOpus = [
    { id: "effort", type: "select", options: [{ id: "high", isDefault: true }] },
    { id: "fastMode", type: "boolean" },
  ];
  const codexSol = [
    { id: "reasoningEffort", type: "select", options: [{ id: "medium", isDefault: true }] },
    {
      id: "serviceTier",
      type: "select",
      options: [
        { id: "default", isDefault: true },
        { id: "priority" },
        { id: "ultrafast" },
        { id: "flex" },
      ],
    },
  ];
  const sonnet = [{ id: "effort", type: "select", options: [{ id: "high", isDefault: true }] }];

  describe("speedsOf", () => {
    it("lists Claude's fast mode and Codex's faster tiers, never flex or standard", () => {
      expect(speedsOf(claudeOpus)).toEqual({ speeds: ["fast"] });
      expect(speedsOf(codexSol)).toEqual({ speeds: ["fast", "ultrafast"] });
      expect(speedsOf(sonnet)).toEqual({ speeds: [] });
    });

    it("reads Codex's catalog as it lists it: Fast is its priority tier, some models start on it", () => {
      // ~/.codex/models_cache.json, 2026-10-31: every model's tier is "priority" ("fast" in the deprecated field), and
      // gpt-6.1-terra starts on it; Ultrafast reaches this app's originator only.
      const model = (id: string, defaultServiceTier: string | null) =>
        mapCodexModelCapabilities({
          additionalSpeedTiers: ["fast"],
          defaultReasoningEffort: "medium",
          description: "",
          displayName: id,
          hidden: false,
          id,
          isDefault: false,
          model: id,
          defaultServiceTier,
          serviceTiers: [
            { id: "priority", name: "Fast", description: "" },
            { id: "ultrafast", name: "Ultrafast", description: "" },
          ],
          supportedReasoningEfforts: [{ reasoningEffort: "medium", description: "" }],
        }).optionDescriptors;
      expect(speedsOf(model("gpt-6.1-sol", null))).toEqual({ speeds: ["fast", "ultrafast"] });
      expect(speedsOf(model("gpt-6.1-terra", "priority"))).toEqual({
        speeds: ["fast", "ultrafast"],
        defaultSpeed: "fast",
      });
      expect(speedOptionFor(model("gpt-6.1-sol", null), "fast")).toEqual({
        option: { id: "serviceTier", value: "priority" },
      });
    });

    it("names a faster catalog default, and nothing for standard or flex", () => {
      const fastByDefault = [
        {
          id: "serviceTier",
          type: "select",
          options: [{ id: "default" }, { id: "fast", isDefault: true }],
        },
      ];
      const flexByDefault = [
        {
          id: "serviceTier",
          type: "select",
          options: [{ id: "default" }, { id: "flex", isDefault: true }],
        },
      ];
      expect(speedsOf(fastByDefault)).toEqual({ speeds: ["fast"], defaultSpeed: "fast" });
      expect(speedsOf(flexByDefault)).toEqual({ speeds: [] });
    });
  });

  describe("speedOptionFor", () => {
    it("says standard out loud on both engines", () => {
      expect(speedOptionFor(claudeOpus, "standard")).toEqual({
        option: { id: "fastMode", value: false },
      });
      expect(speedOptionFor(codexSol, "standard")).toEqual({
        option: { id: "serviceTier", value: "default" },
      });
    });

    it("maps a faster speed to the engine's own option", () => {
      expect(speedOptionFor(claudeOpus, "fast")).toEqual({
        option: { id: "fastMode", value: true },
      });
      expect(speedOptionFor(codexSol, "fast")).toEqual({
        option: { id: "serviceTier", value: "priority" },
      });
      expect(speedOptionFor(codexSol, "ultrafast")).toEqual({
        option: { id: "serviceTier", value: "ultrafast" },
      });
    });

    it("refuses a speed the model does not offer, and sets nothing for standard on a model without speeds", () => {
      expect(speedOptionFor(claudeOpus, "ultrafast").error).toBe('has no speed "ultrafast"');
      expect(speedOptionFor(codexSol, "flex").error).toBe('has no speed "flex"');
      expect(speedOptionFor(sonnet, "fast").error).toBe('has no speed "fast"');
      expect(speedOptionFor(sonnet, "standard")).toEqual({});
    });
  });

  describe("speedValueOf", () => {
    it("reads either engine's option back as a speed", () => {
      expect(
        speedValueOf([
          { id: "effort", value: "high" },
          { id: "fastMode", value: true },
        ]),
      ).toBe("fast");
      expect(speedValueOf([{ id: "fastMode", value: false }])).toBe("standard");
      expect(speedValueOf([{ id: "serviceTier", value: "default" }])).toBe("standard");
      expect(speedValueOf([{ id: "serviceTier", value: "ultrafast" }])).toBe("ultrafast");
      expect(speedValueOf([{ id: "serviceTier", value: "priority" }])).toBe("fast");
      expect(speedValueOf([{ id: "serviceTier", value: "flex" }])).toBeUndefined();
      expect(speedValueOf([{ id: "effort", value: "high" }])).toBeUndefined();
      expect(speedValueOf(undefined)).toBeUndefined();
    });
  });
});
