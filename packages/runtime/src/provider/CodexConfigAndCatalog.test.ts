// Consolidated test suite: codexLaunchArgs.test, codexModelCatalog.test, CodexProvider.catalog.test
import { assert, it } from "@effect/vitest";
import { describe } from "vitest";
import { checkCodexProviderStatus } from "./CodexProvider.ts";
import {
  codexAppServerArgs,
  codexExecLaunchArgs,
  resolveCodexLaunchArgs,
} from "./codexLaunchArgs.ts";
import { applyCodexModelCatalog } from "./codexModelCatalog.ts";
import * as ModelCatalog from "@caveman-app/engine-core/server/ModelCatalog";
import { writeFakeCli } from "@caveman-app/engine-testing/fakeCli";
import { CodexSettings, type ServerProviderModel } from "@caveman-app/protocol";
import { getProviderOptionCurrentLabel } from "@caveman-app/shared/model";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as NodeAssert from "node:assert/strict";

describe("codexLaunchArgs", () => {
  describe("resolveCodexLaunchArgs", () => {
    it("uses CAVEMAN_CODE_CODEX_LAUNCH_ARGS before configured settings", () => {
      NodeAssert.equal(
        resolveCodexLaunchArgs(" --strict-config ", {
          CAVEMAN_CODE_CODEX_LAUNCH_ARGS: "--enable foo",
        }),
        "--enable foo",
      );
    });

    it("uses configured settings when CAVEMAN_CODE_CODEX_LAUNCH_ARGS is empty", () => {
      NodeAssert.equal(
        resolveCodexLaunchArgs(" --strict-config ", { CAVEMAN_CODE_CODEX_LAUNCH_ARGS: "   " }),
        "--strict-config",
      );
    });

    it("ignores whitespace-only environment values", () => {
      NodeAssert.equal(resolveCodexLaunchArgs("", { CAVEMAN_CODE_CODEX_LAUNCH_ARGS: "   " }), "");
    });
  });

  describe("codexAppServerArgs", () => {
    it("preserves escaped TOML quotes in config values", () => {
      NodeAssert.deepStrictEqual(
        codexAppServerArgs(String.raw`--config model=\"gpt-6.1-sol\" --strict-config`),
        ["app-server", "--config", 'model="gpt-6.1-sol"', "--strict-config"],
      );
    });

    it("returns the app-server command for empty launch args", () => {
      NodeAssert.deepStrictEqual(codexAppServerArgs(""), ["app-server"]);
    });

    it("appends parsed launch args after app-server", () => {
      NodeAssert.deepStrictEqual(codexAppServerArgs("--strict-config --enable foo"), [
        "app-server",
        "--strict-config",
        "--enable",
        "foo",
      ]);
    });
  });

  describe("codexExecLaunchArgs", () => {
    it("preserves escaped TOML quotes in config values", () => {
      NodeAssert.deepStrictEqual(
        codexExecLaunchArgs(String.raw`--config model=\"gpt-6.1-sol\" --strict-config`),
        ["--config", 'model="gpt-6.1-sol"', "--strict-config"],
      );
    });

    it("keeps shared codex flags and omits app-server-only flags", () => {
      NodeAssert.deepStrictEqual(
        codexExecLaunchArgs('--strict-config --enable foo --listen off --config model="gpt 5"'),
        ["--strict-config", "--enable", "foo", "--config", "model=gpt 5"],
      );
    });

    it("does not pair value-taking flags with adjacent flags", () => {
      NodeAssert.deepStrictEqual(
        codexExecLaunchArgs("--config --strict-config --enable --disable"),
        ["--strict-config"],
      );
    });
  });
});

describe("codexModelCatalog", () => {
  const model = (overrides: Partial<ServerProviderModel>): ServerProviderModel => ({
    slug: "gpt-test",
    name: "GPT Test",
    isCustom: false,
    capabilities: null,
    ...overrides,
  });

  const entry = (
    overrides: Partial<ModelCatalog.ProviderCatalogModel> & { readonly slug: string },
  ): ModelCatalog.ProviderCatalogModel => ({
    name: overrides.slug,
    status: "current",
    capabilities: null,
    adapter: undefined,
    profileAdapter: undefined,
    ...overrides,
  });

  const catalog: ModelCatalog.ProviderCatalog = {
    defaultChatModel: undefined,
    models: [
      entry({
        slug: "gpt-next",
        name: "GPT Next",
        badge: "new",
        adapter: { codex: { minVersion: "1.2.0" } },
      }),
      entry({ slug: "gpt-unversioned" }),
      entry({ slug: "gpt-retired", status: "legacy", adapter: { codex: { minVersion: "1.2.0" } } }),
    ],
  };

  const draft = (version: string | null, models: ReadonlyArray<ServerProviderModel> = []) => ({
    enabled: true,
    installed: true,
    version,
    status: "ready" as const,
    auth: { status: "authenticated" as const },
    checkedAt: "2026-01-01T00:00:00.000Z",
    models,
    slashCommands: [],
    skills: [],
  });

  describe("applyCodexModelCatalog", () => {
    it("names current models that need a newer Codex and are missing from discovery", () => {
      assert.deepStrictEqual(applyCodexModelCatalog(draft("1.1.9"), catalog).updateRequiredModels, [
        { slug: "gpt-next", name: "GPT Next", badge: "new", minVersion: "1.2.0" },
      ]);
      for (const result of [
        // The CLI is new enough.
        applyCodexModelCatalog(draft("1.2.0"), catalog),
        // The CLI already lists the model, even under a qualified slug.
        applyCodexModelCatalog(draft("1.1.9", [model({ slug: "openai.gpt-next" })]), catalog),
        // An unknown version cannot be compared.
        applyCodexModelCatalog(draft(null), catalog),
        // A qualified catalog slug still matches the discovered family.
        applyCodexModelCatalog(draft("1.1.9", [model({ slug: "gpt-next" })]), {
          ...catalog,
          models: [{ ...catalog.models[0]!, slug: "openai.gpt-next" }],
        }),
      ]) {
        assert.isUndefined(result.updateRequiredModels);
      }
    });

    it("classifies qualified Codex families without changing their wire ids", () => {
      const classified = applyCodexModelCatalog(
        draft("1.2.0", [
          model({ slug: "openai.gpt-test", isLegacy: true }),
          model({ slug: "openai.gpt-retired" }),
        ]),
        catalog,
      );
      assert.deepStrictEqual(
        classified.models.map((entry) => [entry.slug, entry.isLegacy ?? false]),
        [
          ["openai.gpt-test", false],
          ["openai.gpt-retired", true],
        ],
      );
    });
  });
});

describe("CodexProvider.catalog", () => {
  const FAKE_CODEX_APP_SERVER = String.raw`
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
const cachePath = path.join(process.env.CODEX_HOME, "models_cache.json");
const originator = process.env.CODEX_INTERNAL_ORIGINATOR_OVERRIDE ?? "codex_cli_rs";
const ultrafast = process.env.FAKE_ULTRAFAST_ENTITLED === "1" && originator !== "codex_cli_rs";
const model = (tiers) => ({
  id: "gpt-6.1-sol", model: "gpt-6.1-sol", displayName: "GPT-6.1 Sol", description: "",
  hidden: false, isDefault: true, defaultReasoningEffort: "high",
  supportedReasoningEfforts: [{ reasoningEffort: "high", description: "" }],
  serviceTiers: tiers.map((id) => ({ id, name: id === "priority" ? "Fast" : id, description: "" })),
});
setTimeout(() => {
  const tiers = ultrafast ? ["priority", "ultrafast"] : ["priority"];
  fs.writeFileSync(cachePath, JSON.stringify({ fetched_at: new Date().toISOString(), models: [model(tiers), { ...model(tiers), id: "gpt-6-luna", model: "gpt-6-luna", isDefault: false }] }));
}, 300);
const write = (message) => process.stdout.write(JSON.stringify(message) + "\n");
readline.createInterface({ input: process.stdin }).on("line", (line) => {
  const { id, method, params } = JSON.parse(line);
  if (id === undefined) return;
  if (method === "initialize") {
    write({ id, result: { userAgent: "codex/0.162.0", codexHome: process.env.CODEX_HOME, platformFamily: "unix", platformOs: "macos" } });
  } else if (method === "account/read") {
    write({ id, result: { account: { type: "chatgpt", email: "test@example.com", planType: "promax" }, requiresOpenaiAuth: false } });
  } else if (method === "skills/list") {
    write({ id, result: { data: [] } });
  } else if (method === "config/read") {
    fs.writeFileSync(path.join(process.env.CODEX_HOME, "config-request.json"), JSON.stringify(params));
    const tier = process.env.FAKE_SERVICE_TIER;
    if (tier === "hang") return;
    if (tier === "error") write({ id, error: { code: -32601, message: "unsupported" } });
    else write({ id, result: { config: tier === "missing" ? {} : { service_tier: tier }, origins: {}, layers: null } });
  } else if (method === "model/list") {
    write({ id, result: { data: JSON.parse(fs.readFileSync(cachePath, "utf8")).models, nextCursor: null } });
  } else {
    write({ id, error: { code: -32601, message: "unsupported" } });
  }
});
`;

  const decodeCodexSettings = Schema.decodeSync(CodexSettings);

  const probeCatalog = Effect.fn("probeCatalog")(function* (
    ultrafastEntitled: boolean,
    serviceTier = "error",
  ) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const dir = yield* fs.makeTempDirectoryScoped({ prefix: "t3-codex-catalog-" });
    // A `.cmd` shim on Windows, where a shebang file does not run.
    const binaryPath = writeFakeCli({
      directory: path.join(dir, "bin"),
      name: "codex",
      source: FAKE_CODEX_APP_SERVER,
    });
    // A fresh cache written by another client: the plain CLI's (no Ultrafast)
    // when entitled, or a stale entitled catalog when the entitlement is gone.
    yield* fs.writeFileString(
      path.join(dir, "models_cache.json"),
      JSON.stringify({
        fetched_at: DateTime.formatIso(DateTime.subtract(yield* DateTime.now, { minutes: 1 })),
        models: [
          {
            id: "gpt-6.1-sol",
            model: "gpt-6.1-sol",
            displayName: "GPT-6.1 Sol",
            description: "",
            hidden: false,
            isDefault: true,
            defaultReasoningEffort: "high",
            supportedReasoningEfforts: [{ reasoningEffort: "high", description: "" }],
            serviceTiers: (ultrafastEntitled ? ["priority"] : ["priority", "ultrafast"]).map(
              (id) => ({ id, name: id === "priority" ? "Fast" : id, description: "" }),
            ),
          },
        ],
      }),
    );

    const { CODEX_INTERNAL_ORIGINATOR_OVERRIDE: _ambient, ...environment } = process.env;
    const provider = yield* checkCodexProviderStatus(
      decodeCodexSettings({ binaryPath, homePath: dir }),
      undefined,
      {
        ...environment,
        FAKE_ULTRAFAST_ENTITLED: ultrafastEntitled ? "1" : "0",
        FAKE_SERVICE_TIER: serviceTier,
      },
    );
    const configRequest = yield* fs.readFileString(path.join(dir, "config-request.json"));
    assert.deepStrictEqual(JSON.parse(configRequest), { includeLayers: false });
    assert.equal(provider.status, "ready");
    return provider;
  });

  const solServiceTiers = Effect.fn("solServiceTiers")(function* (ultrafastEntitled: boolean) {
    const provider = yield* probeCatalog(ultrafastEntitled);
    const serviceTier = provider.models
      .find((model) => model.slug === "gpt-6.1-sol")
      ?.capabilities?.optionDescriptors?.find((descriptor) => descriptor.id === "serviceTier");
    return serviceTier?.type === "select" ? serviceTier.options.map((option) => option.id) : [];
  });

  it.layer(NodeServices.layer, { excludeTestServices: true })("Codex catalog discovery", (it) => {
    it.effect("keeps Ultrafast when another Codex client wrote the shared catalog cache", () =>
      Effect.gen(function* () {
        assert.deepStrictEqual(yield* solServiceTiers(true), ["default", "priority", "ultrafast"]);
      }).pipe(Effect.scoped),
    );

    it.effect("drops Ultrafast once the account is no longer entitled to it", () =>
      Effect.gen(function* () {
        assert.deepStrictEqual(yield* solServiceTiers(false), ["default", "priority"]);
      }).pipe(Effect.scoped),
    );

    it.effect("displays the inherited global Fast tier on every discovered model", () =>
      Effect.gen(function* () {
        for (const tier of ["fast", "priority"]) {
          const provider = yield* probeCatalog(false, tier);
          assert.deepStrictEqual(
            provider.models.map((model) => model.slug),
            ["gpt-6.1-sol", "gpt-6-luna"],
          );
          for (const model of provider.models) {
            const descriptors = model.capabilities?.optionDescriptors ?? [];
            const serviceTier = descriptors.find((descriptor) => descriptor.id === "serviceTier");
            assert.equal(serviceTier?.type, "select");
            if (serviceTier?.type !== "select") return;
            assert.equal(getProviderOptionCurrentLabel(serviceTier), "Fast");
            assert.deepStrictEqual(
              serviceTier.options.filter((option) => option.isDefault).map((option) => option.id),
              ["priority"],
            );
            assert.equal(
              descriptors.find((descriptor) => descriptor.id === "reasoningEffort")?.currentValue,
              "high",
            );
          }
          assert.equal(provider.models.find((model) => model.isDefault)?.slug, "gpt-6.1-sol");
        }
      }).pipe(Effect.scoped),
    );

    it.effect(
      "preserves the catalog when global tier config is missing, unknown, failing, or stalled",
      () =>
        Effect.gen(function* () {
          const baseline = yield* probeCatalog(false, "missing");
          const serviceTier = baseline.models[0]?.capabilities?.optionDescriptors?.find(
            (descriptor) => descriptor.id === "serviceTier",
          );
          assert.equal(getProviderOptionCurrentLabel(serviceTier), "Standard");
          for (const config of ["unsupported", "error", "hang"]) {
            const provider = yield* probeCatalog(false, config);
            assert.deepStrictEqual(provider.models, baseline.models, config);
          }
        }).pipe(Effect.scoped, Effect.timeout("8 seconds")),
    );
  });
});
