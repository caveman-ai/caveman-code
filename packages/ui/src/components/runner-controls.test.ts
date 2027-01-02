import { describe, expect, it } from "vitest";
import { effortLabel, effortTier, pickEffort, stepLevel } from "./effort";
import { effortPips, engineBrand, pickCopy, runnerAccent, shortModel } from "./runner-badge";
import { nextSpeed, pickSpeed, speedLabel } from "./speed";
import {
  costLevel,
  costPosition,
  modelFacts,
  runAt,
  smartsLevel,
  tokensShort,
  usd,
} from "../lib/model-facts";

const LEVELS = ["none", "minimal", "low", "medium", "high", "xhigh", "max", "ultracode"];

describe("effort", () => {
  it("maps effort levels to tiers and labels", () => {
    expect(LEVELS.map(effortTier)).toEqual([
      "base",
      "base",
      "base",
      "base",
      "base",
      "base",
      "max",
      "ultra",
    ]);
    expect(effortTier(undefined)).toBe("base");
    expect(LEVELS.map(effortLabel)).toEqual([
      "None",
      "Minimal",
      "Low",
      "Medium",
      "High",
      "Extra high",
      "Max",
      "Ultracode",
    ]);
  });

  it("picks and steps effort levels with fallback and bounds", () => {
    expect(pickEffort(["low", "medium", "high"], "high")).toBe("high");
    expect(pickEffort(["low", "medium", "high"], "max", "low")).toBe("low");
    expect(pickEffort(["low", "medium", "high", "max"], "ultracode")).toBe("medium");
    expect(pickEffort([], "high")).toBeUndefined();

    const levels = ["low", "medium", "high"];
    expect(stepLevel(levels, "medium", 1)).toBe("high");
    expect(stepLevel(levels, "high", 1)).toBe("high");
    expect(stepLevel(levels, "low", -1)).toBe("low");
    expect(stepLevel(levels, undefined, 1)).toBe("medium");
  });
});

describe("speed", () => {
  it("formats, picks, and cycles speeds", () => {
    expect(["standard", "fast", "ultrafast", "turbo"].map(speedLabel)).toEqual([
      "Standard",
      "Fast",
      "Ultrafast",
      "Turbo",
    ]);
    expect(pickSpeed(["fast", "ultrafast"], "ultrafast")).toBe("ultrafast");
    expect(pickSpeed(["fast"], "ultrafast", "fast")).toBe("fast");
    expect(pickSpeed(["fast"], "ultrafast")).toBe("standard");
    expect(pickSpeed(["fast"], "standard", "fast")).toBe("standard");
    expect(pickSpeed([], "fast")).toBeUndefined();

    expect(nextSpeed(["fast"], "standard")).toBe("fast");
    expect(nextSpeed(["fast"], "fast")).toBe("standard");
    expect(nextSpeed(["fast", "ultrafast"], "standard")).toBe("fast");
    expect(nextSpeed(["fast", "ultrafast"], "fast")).toBe("ultrafast");
    expect(nextSpeed(["fast", "ultrafast"], "ultrafast")).toBe("standard");
    expect(nextSpeed(["fast", "ultrafast"], undefined)).toBe("fast");
  });
});

describe("runner identity", () => {
  it("shortens model names across providers and versions", () => {
    expect(shortModel(undefined, "claude-opus-5-5")).toBe("Opus 5.5");
    expect(shortModel(undefined, "gpt-6.1-sol")).toBe("GPT-6.1 Sol");
    expect(shortModel(undefined, "anthropic/claude-sonnet-5")).toBe("Sonnet 5");
    expect(shortModel("Claude Opus 5.5", "opus")).toBe("Opus 5.5");
    expect(shortModel("GPT-6", "gpt-6")).toBe("GPT-6");
    expect(shortModel(undefined, "claude-sonnet-4-5-20250929")).toBe("Sonnet 4.5");
    expect(shortModel(undefined, "gpt-5-2025-08-07")).toBe("GPT-5");
    expect(shortModel(undefined, "claude-3-5-sonnet-20241022")).toBe("3.5 Sonnet");
    expect(shortModel(undefined, "anthropic.claude-opus-4-1-20250805-v1:0")).toBe("Opus 4.1");
    expect(shortModel(undefined, "us.anthropic.claude-opus-4-1-20250805-v1:0")).toBe("Opus 4.1");
    expect(shortModel(undefined, "o3")).toBe("o3");
    expect(shortModel(undefined, "openai/o4-mini")).toBe("o4-mini");
    expect(shortModel(undefined, "claude-opus-5-5[1m]")).toBe("Opus 5.5");
    expect(shortModel("Anthropic: Claude Sonnet 5", "x")).toBe("Sonnet 5");
  });

  it("maps engine brands, accents, and effort pips", () => {
    expect(engineBrand("claude-agent")).toBe("claude");
    expect(engineBrand("codex")).toBe("openai");
    for (const e of ["cursor", "opencode", "muse", "grok", "pi", "antigravity"])
      expect(engineBrand(e)).toBe(e);
    expect(engineBrand("caveman")).toBeUndefined();
    expect(engineBrand("acp:gemini")).toBeUndefined();
    expect(runnerAccent("codex")).toBe("hsl(var(--runner-codex))");
    expect(runnerAccent("acp:gemini")).toBe("hsl(var(--runner-acp))");
    expect(["low", "medium", "high", "xhigh"].map(effortPips)).toEqual([1, 2, 3, 4]);
    expect(["max", "ultracode"].map(effortPips)).toEqual([4, 4]);
  });

  it("formats routing pick copy for auto, fallback, and pinned selections", () => {
    const runner = { engine: "codex", engineLabel: "Codex", model: "gpt-6.1-sol", effort: "high" };
    expect(pickCopy({ ...runner, pick: { by: "auto", kind: "review", options: 7 } })).toEqual({
      label: "Auto · picked for review",
      tip: "Caveman picked Codex · GPT-6.1 Sol from 7 connected options.",
    });
    expect(pickCopy({ ...runner, pick: { by: "auto", kind: "review" } })?.tip).toBe(
      "Caveman picked Codex · GPT-6.1 Sol from what you have connected.",
    );
    expect(pickCopy({ ...runner, pick: { by: "default", fallback: "cloud_unlinked" } })).toEqual({
      label: "Auto off · not signed in",
      tip: "Not signed in to Caveman. Using the lead's selection.",
    });
    expect(pickCopy({ ...runner, pick: { by: "default", fallback: "cloud_error" } })?.label).toBe(
      "Auto off · Caveman unreachable",
    );
    expect(pickCopy({ ...runner, pick: { by: "default", fallback: "not_paying" } })?.label).toBe(
      "Auto off · paid plan or credits needed",
    );
    expect(pickCopy({ ...runner, pick: { by: "default", fallback: "quota" } })?.label).toBe(
      "Auto off · routing paused",
    );
    expect(
      pickCopy({ ...runner, pick: { by: "user", kind: "general", task: "frontend_ui" } }),
    ).toEqual({
      label: "Pinned · Frontend & UI",
      tip: "Read as frontend & ui work on this computer: your pin for it, in Settings > Subagents.",
    });
    expect(pickCopy({ ...runner, pick: { by: "lead" } })?.label).toBe("Pinned");
    expect(pickCopy({ ...runner, pick: { by: "user", kind: "review" } })?.tip).toContain(
      "review agents",
    );
    expect(pickCopy({ ...runner, pick: { by: "default" } })).toBeNull();
    expect(pickCopy(runner)).toBeNull();
  });
});

describe("model facts", () => {
  it("resolves model facts across engine id spellings and formats bands", () => {
    const opus = modelFacts("claude-opus-5-5");
    expect(opus?.runs.medium).toEqual([51, 1.34]);
    expect(opus?.price).toEqual([4, 0.2, 20]);
    for (const id of [
      "anthropic/claude-opus-5-5",
      "caveman/anthropic/claude-opus-5-5",
      "claude-opus-5-5[1m]",
      "Claude-Opus-5-5",
    ])
      expect(modelFacts(id)).toBe(opus);
    expect(modelFacts("chatgpt/openai/gpt-6.1-sol")?.runs.high).toEqual([50, 0.32]);
    expect(modelFacts("auto")).toBeUndefined();
    expect(modelFacts("toString")).toBeUndefined();

    expect(runAt(opus!, "ultracode")).toBeUndefined();
    expect(runAt(modelFacts("gemini-4-argon")!, "low")).toBeUndefined();
    const pro = modelFacts("gemini-3.1-pro-preview")!;
    expect(runAt(pro, "low")).toEqual([30, 1.3]);
    expect(runAt(pro, undefined)).toEqual([30, 1.3]);

    expect(costPosition(0.01)).toBe(0);
    expect(costPosition(10)).toBe(1);
    expect(costPosition(0.1)).toBeCloseTo(1 / 3);
    expect(costPosition(0.001)).toBe(0);
    expect(costPosition(100)).toBe(1);

    expect([usd(4), usd(0.2), usd(1.34), usd(0.0045), usd(20)]).toEqual([
      "$4",
      "$0.2",
      "$1.34",
      "$0.0045",
      "$20",
    ]);
    expect([tokensShort(1_000_000), tokensShort(922_000), tokensShort(1_048_576)]).toEqual([
      "1M",
      "922K",
      "1.05M",
    ]);
    expect([34, 41, 49, 51, 58, 6].map(smartsLevel)).toEqual([2, 3, 4, 4, 5, 0]);
    expect([0.05, 0.48, 1.34, 2.98].map(costLevel)).toEqual([1, 2, 3, 4]);
  });
});
