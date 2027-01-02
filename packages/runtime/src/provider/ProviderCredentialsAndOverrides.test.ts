// Consolidated test suite: ProviderCredentialStore.test, ProviderKeySeal.test, ProjectSettingsOverrideSweep.test
import { assert, it } from "@effect/vitest";
import { describe, expect } from "vitest";
import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import { findOrphanedProjectIds } from "./ProjectSettingsOverrideSweep.ts";
import * as ProviderCredentialStore from "./ProviderCredentialStore.ts";
import * as ProviderKeySeal from "./ProviderKeySeal.ts";
import { DEFAULT_SERVER_SETTINGS, ProjectId, type ServerSettings } from "@caveman-app/protocol";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import { createCipheriv, randomBytes } from "node:crypto";

describe("ProviderCredentialStore", () => {
  it.effect("isolates provider bindings and preserves opaque credentials", () =>
    Effect.gen(function* () {
      const data = new Map<string, Uint8Array>();
      const secretStore = ServerSecretStore.ServerSecretStore.of({
        get: (name) => Effect.sync(() => Option.fromUndefinedOr(data.get(name))),
        set: (name, value) =>
          Effect.sync(() => {
            data.set(name, value);
          }),
        remove: (name) =>
          Effect.sync(() => {
            data.delete(name);
          }),
        create: () => Effect.die("unused"),
        getOrCreateRandom: () => Effect.die("unused"),
      });
      const a = yield* ProviderCredentialStore.make("cursor", "../../personal").pipe(
        Effect.provideService(ServerSecretStore.ServerSecretStore, secretStore),
      );
      const b = yield* ProviderCredentialStore.make("cursor", "work").pipe(
        Effect.provideService(ServerSecretStore.ServerSecretStore, secretStore),
      );
      const c = yield* ProviderCredentialStore.make("other", "../../personal").pipe(
        Effect.provideService(ServerSecretStore.ServerSecretStore, secretStore),
      );
      const bytes = Uint8Array.from([0, 255, 128, 1]);
      yield* a.set(bytes);
      assert.deepStrictEqual(Option.getOrThrow(yield* a.get), bytes);
      assert.isTrue(Option.isNone(yield* b.get));
      assert.isTrue(Option.isNone(yield* c.get));
      assert.isFalse(a.binding.key.includes("/"));
      // Stored credentials are found by this name, so it must not change between releases.
      assert.strictEqual(
        a.binding.key,
        "provider-auth-db3cc9436c8272847fe0c152ba8b0d4695af90acd916f555649e17ba6efe6094",
      );
      const long = yield* ProviderCredentialStore.make("a".repeat(64), "b".repeat(64)).pipe(
        Effect.provideService(ServerSecretStore.ServerSecretStore, secretStore),
      );
      assert.isBelow(long.binding.key.length, 255);
      const delimiter = yield* ProviderCredentialStore.make("cur", "sor../../personal").pipe(
        Effect.provideService(ServerSecretStore.ServerSecretStore, secretStore),
      );
      assert.notStrictEqual(delimiter.binding.key, a.binding.key);
      yield* a.remove;
      assert.isTrue(Option.isNone(yield* a.get));
    }).pipe(Effect.provide(NodeCrypto.layer)),
  );
});

describe("ProviderKeySeal", () => {
  const memoryStore = () => {
    const data = new Map<string, Uint8Array>();
    return ServerSecretStore.ServerSecretStore.of({
      get: (name) => Effect.sync(() => Option.fromUndefinedOr(data.get(name))),
      set: (name, value) => Effect.sync(() => void data.set(name, value)),
      remove: (name) => Effect.sync(() => void data.delete(name)),
      create: (name, value) => Effect.sync(() => void data.set(name, value)),
      getOrCreateRandom: (name, bytes) =>
        Effect.sync(() => {
          if (!data.has(name)) data.set(name, crypto.getRandomValues(new Uint8Array(bytes)));
          return data.get(name)!;
        }),
    });
  };

  const KEY = "sk-provider-seal-test-0123456789abcdef";
  const blob = new TextEncoder().encode(
    JSON.stringify({ version: 2, providers: { openai: { key: KEY } } }),
  );

  /** A blob as an older runtime sealed it, under a key it kept in the OS keychain (flag 1). */
  const sealedByOlderRuntime = (key: Uint8Array, plain: Uint8Array, aad: string) => {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, iv).setAAD(Buffer.from(aad));
    const body = Buffer.concat([cipher.update(plain), cipher.final()]);
    return new Uint8Array(
      Buffer.concat([Buffer.from("CVK1"), Buffer.from([1]), iv, cipher.getAuthTag(), body]),
    );
  };

  it.effect("seals under the store's key, opens, and refuses a blob moved to another binding", () =>
    Effect.gen(function* () {
      const seal = yield* ProviderKeySeal.make;
      const sealed = yield* seal.seal(blob, "provider-auth-a");
      assert.ok(!Buffer.from(sealed).includes(KEY), "the file holds no key");
      assert.deepEqual(
        yield* seal.open(sealed, "provider-auth-a"),
        Option.some({ plain: blob, legacy: false }),
      );
      assert.ok((yield* Effect.exit(seal.open(sealed, "provider-auth-b")))._tag === "Failure");
      assert.ok(ProviderKeySeal.providerKeyValues.has(KEY));
    }).pipe(Effect.provideService(ServerSecretStore.ServerSecretStore, memoryStore())),
  );

  it.effect("a blob an older runtime sealed under a key in the OS keychain opens as nothing", () =>
    Effect.gen(function* () {
      const seal = yield* ProviderKeySeal.make;
      assert.deepEqual(
        yield* seal.open(
          sealedByOlderRuntime(randomBytes(32), blob, "provider-auth-a"),
          "provider-auth-a",
        ),
        Option.none(),
      );
    }).pipe(Effect.provideService(ServerSecretStore.ServerSecretStore, memoryStore())),
  );

  it.effect("reads a blob from before sealing as it is, and says to seal it", () =>
    Effect.gen(function* () {
      const seal = yield* ProviderKeySeal.make;
      assert.deepEqual(
        yield* seal.open(blob, "provider-auth-a"),
        Option.some({ plain: blob, legacy: true }),
      );
      assert.deepEqual(
        ProviderKeySeal.keyValuesOf(
          new TextEncoder().encode('{"keys":{"a":"short"},"x":{"key":"' + KEY + '"}}'),
        ),
        [KEY],
      );
    }).pipe(Effect.provideService(ServerSecretStore.ServerSecretStore, memoryStore())),
  );

  it.effect(
    "a v1 blob from before W4 (provider id -> key string) puts its keys in the egress scrub on open",
    () =>
      Effect.gen(function* () {
        const openai = ["sk-", "proj-v1-blob-openai-0123456789abcdefghij"].join("");
        const anthropic = ["sk-", "ant-api03-v1-blob-anthropic-0123456789abcdef"].join("");
        const v1 = new TextEncoder().encode(
          JSON.stringify({ version: 1, keys: { openai, anthropic } }),
        );
        assert.deepEqual(ProviderKeySeal.keyValuesOf(v1), [openai, anthropic]);
        const seal = yield* ProviderKeySeal.make;
        // Plain on disk (pre-sealing), and sealed but still v1 (resealed, not yet rewritten as v2): both feed the scrub.
        const resealed = yield* seal.seal(v1, "provider-auth-v1");
        ProviderKeySeal.providerKeyValues.clear();
        yield* seal.open(v1, "provider-auth-v1");
        assert.ok(
          ProviderKeySeal.providerKeyValues.has(openai) &&
            ProviderKeySeal.providerKeyValues.has(anthropic),
        );
        ProviderKeySeal.providerKeyValues.clear();
        yield* seal.open(resealed, "provider-auth-v1");
        assert.ok(
          ProviderKeySeal.providerKeyValues.has(openai) &&
            ProviderKeySeal.providerKeyValues.has(anthropic),
        );
      }).pipe(Effect.provideService(ServerSecretStore.ServerSecretStore, memoryStore())),
  );
});

describe("ProjectSettingsOverrideSweep", () => {
  const liveProjectId = ProjectId.make("project-live");
  const deletedProjectId = ProjectId.make("project-deleted");

  function settingsWith(overrides: Partial<ServerSettings>): ServerSettings {
    return { ...DEFAULT_SERVER_SETTINGS, ...overrides };
  }

  describe("findOrphanedProjectIds", () => {
    it("reports a project override whose project is no longer live", () => {
      const settings = settingsWith({
        projectSettingsOverrides: {
          [liveProjectId]: { providerInstances: {} },
          [deletedProjectId]: { providerInstances: {} },
        },
      });

      const orphaned = findOrphanedProjectIds(settings, new Set([liveProjectId]));

      expect(orphaned).toEqual([deletedProjectId]);
    });

    it("reports nothing when every override's project is still live", () => {
      const settings = settingsWith({
        projectSettingsOverrides: {
          [liveProjectId]: { providerInstances: {} },
        },
      });

      const orphaned = findOrphanedProjectIds(settings, new Set([liveProjectId]));

      expect(orphaned).toEqual([]);
    });

    it("reports nothing when there are no overrides at all", () => {
      const settings = settingsWith({ projectSettingsOverrides: {} });

      const orphaned = findOrphanedProjectIds(settings, new Set([liveProjectId]));

      expect(orphaned).toEqual([]);
    });
  });
});
