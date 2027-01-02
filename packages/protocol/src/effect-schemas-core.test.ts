import * as Arbitrary from "effect/Arbitrary";
import * as BaseSchemas from "./baseSchemas.ts";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Schema from "effect/Schema";
import {
  AcpRegistryImportSessionInput,
  AcpRegistryManagedBinaryUninstallInput,
  AcpRegistryManagedBinaryUninstallResult,
  AcpRegistryOperationError,
  AcpRegistryPrepareResult,
  AcpRegistryProbeResult,
  AcpRegistrySearchAgent,
  AcpRegistrySearchInput,
  officialAcpRegistryIconUrlForAgentId,
  resolveOfficialAcpRegistryIconUrl,
} from "./acpRegistry.ts";
import { ApplicationProjectEvent } from "./applicationEvent.ts";
import {
  ForwardCompatibleArray,
  ForwardCompatibleUnion,
  ForwardCompatibleUnionArray,
  TrimmedNonEmptyString,
  UnknownUnionMember,
  isUnknownUnionMember,
} from "./baseSchemas.ts";
import {
  BUILT_IN_BROWSER_PROFILES,
  BrowserProfileId,
  DEFAULT_BROWSER_PROFILE_ID,
  INCOGNITO_BROWSER_PROFILE_ID,
  findBrowserProfile,
  isBuiltInBrowserProfileId,
  resolveBrowserProfiles,
  type BrowserProfile,
} from "./browserProfile.ts";
import {
  ChatAttachment,
  PROVIDER_SEND_TURN_MAX_FILE_BYTES,
  SnapShotAccessibility,
  isProviderSendTurnSupportedImageMimeType,
} from "./chatAttachment.ts";
import {
  OrchestrationGetFullThreadDiffInput,
  OrchestrationGetTurnDiffInput,
  ThreadTurnDiff,
} from "./checkpointDiff.ts";
import {
  KeybindingRule,
  KeybindingsConfig,
  ResolvedKeybindingRule,
  ResolvedKeybindingsConfig,
} from "./keybindings.ts";
import { ModelSelection } from "./modelSelection.ts";
import { ProviderInstanceEnvironmentVariable, ProviderInstanceId } from "./providerInstance.ts";
import { SecretProviderId, isSecretReference } from "./secretReference.ts";
import {
  OnePasswordSecretProviderConfig,
  ServerSettings,
  ServerSettingsPatch,
} from "./settings.ts";
import {
  SettingsSecretValue,
  secretReferencesInSettings,
  settingsSecretLiteral,
  withSettingsSecrets,
} from "./settingsSecretValue.ts";
import { assert, describe, expect, it } from "@effect/vitest";

describe("acpRegistry", () => {
  // Ported from T3 Code (MIT), packages/contracts/src/acpRegistry.test.ts @ ab3a3cd1.

  const decodeSearchInput = Schema.decodeUnknownSync(AcpRegistrySearchInput);
  const decodeImportSessionInput = Schema.decodeUnknownSync(AcpRegistryImportSessionInput);
  const decodePrepareResult = Schema.decodeUnknownSync(AcpRegistryPrepareResult);
  const decodeSearchAgent = Schema.decodeUnknownSync(AcpRegistrySearchAgent);
  const decodeUninstallInput = Schema.decodeUnknownSync(AcpRegistryManagedBinaryUninstallInput);
  const decodeUninstallResult = Schema.decodeUnknownSync(AcpRegistryManagedBinaryUninstallResult);
  const decodeProbeResult = Schema.decodeUnknownSync(AcpRegistryProbeResult);
  const decodeOperationError = Schema.decodeUnknownSync(AcpRegistryOperationError);

  describe("ACP Registry contracts", () => {
    it("accepts only official Registry icon URLs and safe agent IDs", () => {
      expect(officialAcpRegistryIconUrlForAgentId("antigravity-acp")).toBe(
        "https://cdn.agentclientprotocol.com/registry/v1/latest/antigravity-acp.svg",
      );
      expect(officialAcpRegistryIconUrlForAgentId("../antigravity-acp")).toBeNull();
      expect(
        resolveOfficialAcpRegistryIconUrl(
          "https://cdn.agentclientprotocol.com/registry/v1/latest/pi-acp.svg",
        ),
      ).toBe("https://cdn.agentclientprotocol.com/registry/v1/latest/pi-acp.svg");
      expect(
        resolveOfficialAcpRegistryIconUrl(
          "https://cdn.agentclientprotocol.com.evil/registry/v1/latest/pi-acp.svg",
        ),
      ).toBeNull();
      expect(
        resolveOfficialAcpRegistryIconUrl(
          "https://user@cdn.agentclientprotocol.com/registry/v1/latest/pi-acp.svg",
        ),
      ).toBeNull();
    });

    it("decodes bounded search and prepare payloads", () => {
      expect(decodeSearchInput({ query: "  codex  " })).toEqual({
        query: "codex",
      });
      expect(decodeSearchInput({ query: "", limit: 512 })).toEqual({ query: "", limit: 512 });
      expect(
        decodePrepareResult({
          agentId: "codex-acp",
          version: "1.2.0",
          distribution: "npx",
          prepared: true,
        }),
      ).toMatchObject({ agentId: "codex-acp", distribution: "npx", prepared: true });
    });

    it("rejects oversized queries and result metadata", () => {
      expect(() => decodeSearchInput({ query: "x".repeat(121) })).toThrow();
      expect(() => decodeSearchInput({ query: "", limit: 0 })).toThrow();
      expect(() => decodeSearchInput({ query: "", limit: 513 })).toThrow();
      expect(() =>
        decodeSearchAgent({
          id: "agent",
          name: "Agent",
          version: "1.0.0",
          description: "x".repeat(1_025),
          authors: [],
          license: null,
          website: null,
          repository: null,
          icon: null,
          distribution: "binary",
          integrity: "sha256",
        }),
      ).toThrow();
    });

    it("decodes managed binary uninstall payloads and rejects unsafe agent IDs", () => {
      expect(decodeUninstallInput({ agentId: "  example-agent  " })).toEqual({
        agentId: "example-agent",
      });
      expect(decodeUninstallResult({ agentId: "example-agent", removed: false })).toEqual({
        agentId: "example-agent",
        removed: false,
      });
      expect(() => decodeUninstallInput({ agentId: "../example-agent" })).toThrow();
    });

    it("decodes bounded native session import metadata", () => {
      expect(
        decodeImportSessionInput({
          instanceId: "acpRegistry_example",
          projectId: "project-1",
          sessionId: "native-session-1",
          title: " Native session ",
          updatedAt: " 2026-08-23T00:00:00Z ",
        }),
      ).toEqual({
        instanceId: "acpRegistry_example",
        projectId: "project-1",
        sessionId: "native-session-1",
        title: "Native session",
        updatedAt: "2026-08-23T00:00:00Z",
      });
      expect(() =>
        decodeImportSessionInput({
          instanceId: "acpRegistry_example",
          projectId: "project-1",
          sessionId: "native-session-1",
          title: "x".repeat(1_025),
        }),
      ).toThrow();
    });

    it("decodes valid probe metadata and rejects oversized or invalid payloads", () => {
      const authMethod = {
        id: "oauth",
        name: "Browser login",
        description: null,
        type: "agent",
      };
      expect(
        decodeProbeResult({
          instanceId: "acpRegistry_example",
          ready: true,
          icon: null,
          authMethods: [authMethod],
          models: [{ id: "default", name: "Default", description: "Agent-selected model" }],
          currentModelId: "default",
          configOptions: [],
        }),
      ).toMatchObject({ ready: true, currentModelId: "default" });
      expect(() =>
        decodeProbeResult({
          instanceId: "acpRegistry_example",
          ready: true,
          icon: null,
          authMethods: Array.from({ length: 33 }, () => authMethod),
          models: [],
          currentModelId: null,
        }),
      ).toThrow();
      expect(() =>
        decodeProbeResult({
          instanceId: "acpRegistry_example",
          ready: true,
          icon: null,
          authMethods: [{ ...authMethod, type: "passive" }],
          models: [],
          currentModelId: null,
        }),
      ).toThrow();
      expect(() =>
        decodeProbeResult({
          instanceId: "acpRegistry_example",
          ready: true,
          icon: null,
          authMethods: [],
          models: Array.from({ length: 257 }, () => ({
            id: "default",
            name: "Default",
            description: null,
          })),
          currentModelId: null,
        }),
      ).toThrow();
      expect(() =>
        decodeOperationError({
          _tag: "AcpRegistryOperationError",
          reason: "authentication_failed",
          message: "Authentication required.",
          authMethods: Array.from({ length: 33 }, () => authMethod),
        }),
      ).toThrow();
    });
  });
});

describe("applicationEvent", () => {
  // Ported from T3 Code (MIT), packages/contracts/src/applicationEvent.test.ts @ ab3a3cd1.

  const decodeApplicationProjectEvent = Schema.decodeUnknownEffect(ApplicationProjectEvent);

  describe("application project events", () => {
    it.effect("decodes project events without the legacy thread event contract", () =>
      Effect.gen(function* () {
        const event = yield* decodeApplicationProjectEvent({
          sequence: 12,
          eventId: "event-project-12",
          aggregateKind: "project",
          aggregateId: "project-1",
          occurredAt: "2026-06-24T12:00:00.000Z",
          commandId: "command-project-12",
          causationEventId: null,
          correlationId: "command-project-12",
          metadata: {},
          type: "project.created",
          payload: {
            projectId: "project-1",
            title: "Project",
            workspaceRoot: "/tmp/project",
            defaultModelSelection: null,
            scripts: [],
            createdAt: "2026-06-24T12:00:00.000Z",
            updatedAt: "2026-06-24T12:00:00.000Z",
          },
        });

        expect(event.type).toBe("project.created");
        expect(event.payload.projectId).toBe("project-1");
      }),
    );

    it.effect("rejects a project event carrying a thread aggregate", () =>
      Effect.gen(function* () {
        const result = yield* Effect.result(
          decodeApplicationProjectEvent({
            sequence: 12,
            eventId: "event-project-12",
            aggregateKind: "thread",
            aggregateId: "project-1",
            occurredAt: "2026-06-24T12:00:00.000Z",
            commandId: null,
            causationEventId: null,
            correlationId: null,
            metadata: {},
            type: "project.deleted",
            payload: {
              projectId: "project-1",
              deletedAt: "2026-06-24T12:00:00.000Z",
            },
          }),
        );

        expect(result._tag).toBe("Failure");
      }),
    );
  });
});

describe("baseSchemas", () => {
  // Ported from T3 Code (MIT), packages/contracts/src/baseSchemas.test.ts @ ab3a3cd1.

  const at = "2026-10-05T00:00:00.000Z";
  const Shape = Schema.Union([
    Schema.Struct({
      kind: Schema.Literal("circle"),
      radius: Schema.Number,
      at: Schema.DateTimeUtc,
    }),
    Schema.Struct({ kind: Schema.Literal("square"), side: Schema.Number }),
  ]);
  const members = Shape.members;
  /** How clients decode: the JSON wire codec over the runtime schema. */
  const fromWire = <S extends Schema.Top>(schema: S) =>
    Schema.decodeUnknownSync(Schema.toCodecJson(schema) as never) as (value: unknown) => S["Type"];

  describe("ForwardCompatibleArray", () => {
    it("decodes elements through their own codec and drops ones it cannot read", () => {
      const decoded = fromWire(ForwardCompatibleArray(Shape))([
        { kind: "circle", radius: 1, at },
        { kind: "triangle" },
        { kind: "square", side: "wide" },
      ]);
      expect(decoded).toHaveLength(1);
      expect(DateTime.isDateTime((decoded[0] as { at: unknown }).at)).toBe(true);
    });

    it("applies decoding defaults instead of failing", () => {
      const WithDefault = Schema.Struct({
        name: Schema.String,
        count: Schema.optionalKey(Schema.Number).pipe(
          Schema.withDecodingDefaultKey(Effect.succeed(7)),
        ),
      });
      expect(
        Schema.decodeUnknownSync(ForwardCompatibleArray(WithDefault))([{ name: "a" }]),
      ).toEqual([{ name: "a", count: 7 }]);
    });

    const Named = ForwardCompatibleArray(Schema.Struct({ name: TrimmedNonEmptyString }));

    it("drops an element it cannot encode instead of failing the array", () => {
      const wire = JSON.parse(
        JSON.stringify(
          Schema.encodeUnknownSync(Schema.toCodecJson(Named))([
            { name: "a" },
            { name: " " },
            { name: "b" },
          ]),
        ),
      );
      expect(wire).toEqual([{ name: "a" }, { name: "b" }]);
      expect(fromWire(Named)(wire)).toEqual([{ name: "a" }, { name: "b" }]);
    });

    it("drops it too when a wrapper reads the encoded array as JSON values", () => {
      // How context records are bounded before forward-compatible decoding.
      const Wrapped = Schema.Array(Schema.Unknown).pipe(Schema.decodeTo(Named));
      expect(
        Schema.encodeUnknownSync(Schema.toCodecJson(Wrapped))([{ name: "a" }, { name: " " }]),
      ).toEqual([{ name: "a" }]);
    });

    it("still drops the null holes a server on an earlier build sends", () => {
      expect(fromWire(Named)([{ name: "a" }, null, { name: "b" }])).toEqual([
        { name: "a" },
        { name: "b" },
      ]);
    });

    it("does not accept holes as a decoded value", () => {
      expect(Schema.is(Named)([undefined])).toBe(false);
      // A sparse array's missing index is a hole too.
      const sparse: Array<{ name: string }> = [{ name: "a" }];
      sparse.length = 2;
      expect(Schema.is(Named)(sparse)).toBe(false);
      expect(() => Named.make(sparse)).toThrow();
      expect(Schema.is(Named)([{ name: "a" }])).toBe(true);
    });
  });

  describe("ForwardCompatibleUnion", () => {
    const decode = fromWire(ForwardCompatibleUnion(members, "kind"));

    it("decodes a member from a newer server as unknown", () => {
      const decoded = decode({ kind: "triangle", corners: 3 });
      expect(isUnknownUnionMember(decoded)).toBe(true);
      expect(decoded).toEqual(new UnknownUnionMember("kind", "triangle"));
    });

    it("decodes known members in full, transformations included", () => {
      const decoded = decode({ kind: "circle", radius: 1, at });
      expect(isUnknownUnionMember(decoded)).toBe(false);
      expect(DateTime.isDateTime((decoded as { at: unknown }).at)).toBe(true);
    });

    it("still fails a known member whose payload is broken", () => {
      expect(() => decode({ kind: "square", side: "wide" })).toThrow();
    });

    it("refuses to encode an unknown member", () => {
      const encode = Schema.encodeSync(ForwardCompatibleUnion(members, "kind") as never);
      expect(() => encode(new UnknownUnionMember("kind", "triangle") as never)).toThrow();
    });
  });

  describe("ForwardCompatibleUnionArray", () => {
    it("keeps a known member however its fields are named", () => {
      const Flagged = Schema.Struct({
        kind: Schema.Literal("flag"),
        _unknown: Schema.Literal(true),
        tag: Schema.String,
        value: Schema.String,
      });
      const flag = { kind: "flag", _unknown: true, tag: "kind", value: "x" };
      expect(fromWire(ForwardCompatibleUnionArray([Flagged], "kind"))([flag])).toEqual([flag]);
    });

    const decode = fromWire(ForwardCompatibleUnionArray(members, "kind"));

    it("drops members a newer server added and keeps the rest", () => {
      const decoded = decode([
        { kind: "triangle" },
        { kind: "circle", radius: 1, at },
        { kind: "square", side: 2 },
      ]);
      expect(decoded.map((shape) => shape.kind)).toEqual(["circle", "square"]);
    });

    it("fails when a known member is broken, so real bugs stay visible", () => {
      expect(() => decode([{ kind: "square", side: "wide" }])).toThrow();
    });

    it("encodes as a plain array", () => {
      const encode = Schema.encodeSync(
        Schema.toCodecJson(ForwardCompatibleUnionArray(members, "kind")),
      );
      const square = { kind: "square" as const, side: 2 };
      expect(encode([square])).toEqual([square]);
    });
  });

  describe("trimmed non-empty strings", () => {
    const entityIds = [
      "ThreadId",
      "ProjectId",
      "EnvironmentId",
      "CommandId",
      "EventId",
      "MessageId",
      "TurnId",
      "RunId",
      "RunAttemptId",
      "NodeId",
      "AuthSessionId",
      "ProviderItemId",
      "ProviderSessionId",
      "ProviderThreadId",
      "ProviderTurnId",
      "RuntimeSessionId",
      "RuntimeItemId",
      "TurnItemId",
      "RuntimeRequestId",
      "RuntimeTaskId",
      "ScheduledTaskId",
      "ApprovalRequestId",
      "CheckpointRef",
      "CheckpointId",
      "CheckpointScopeId",
      "ContextHandoffId",
      "ContextTransferId",
      "RawEventId",
      "PlanId",
    ] as const;
    const schemas = [
      ["TrimmedNonEmptyString", TrimmedNonEmptyString],
      ...entityIds.map((name) => [name, BaseSchemas[name]] as const),
    ] as const;

    // Schema-derived strings are rarely padded, so pad them with every kind of
    // whitespace `trim()` removes, and include whitespace-only values.
    const whitespace = Arbitrary.schema(
      Schema.Literals([
        " ",
        "\t",
        "\n",
        "\r\n",
        "\v",
        "\f",
        "\u00a0",
        "\u2028",
        "\u3000",
        "\ufeff",
      ]),
    );
    const padding = Arbitrary.array(whitespace, { maxLength: 4 }).pipe(
      Arbitrary.map((parts) => parts.join("")),
    );
    const paddedString = Arbitrary.all([padding, Arbitrary.schema(Schema.String), padding]).pipe(
      Arbitrary.map(([before, value, after]) => before + value + after),
    );
    const options = { arbitrary: { runs: 500 } };

    for (const [name, schema] of schemas) {
      const make = schema.makeOption;
      const encode = Schema.encodeUnknownExit(schema);
      const decode = Schema.decodeExit(schema);

      it.prop(
        `${name}: whatever make accepts encodes to something that decodes back`,
        [paddedString],
        ([input]) => {
          const made = make(input);
          if (made._tag === "None") {
            expect(input.trim()).toBe("");
            return;
          }
          const encoded = encode(made.value);
          expect(encoded).toStrictEqual(Exit.succeed(input.trim()));
          expect(decode(input.trim())).toStrictEqual(Exit.succeed(input.trim()));
        },
        options,
      );

      it.prop(
        `${name}: decoding then encoding is stable`,
        [paddedString],
        ([input]) => {
          const decoded = decode(input);
          if (Exit.isFailure(decoded)) {
            expect(input.trim()).toBe("");
            expect(Exit.isFailure(encode(input))).toBe(true);
            return;
          }
          expect(decoded.value).toBe(input.trim());
          expect(encode(decoded.value)).toStrictEqual(Exit.succeed(decoded.value));
        },
        options,
      );

      it.prop(
        `${name}: generated values round-trip`,
        [schema],
        ([value]) => {
          const encoded = encode(value);
          expect(Exit.isSuccess(encoded)).toBe(true);
          if (Exit.isSuccess(encoded))
            expect(decode(encoded.value)).toStrictEqual(Exit.succeed(value.trim()));
        },
        options,
      );
    }

    const isThreadId = Schema.is(BaseSchemas.ThreadId);
    const encodeThreadId = Schema.encodeUnknownExit(BaseSchemas.ThreadId);
    const decodeThreadId = Schema.decodeExit(BaseSchemas.ThreadId);

    it("rejects whitespace-only values everywhere", () => {
      for (const value of [" ", "\t\n", "\u00a0\u3000"]) {
        expect(() => BaseSchemas.ThreadId.make(value)).toThrow();
        expect(isThreadId(value)).toBe(false);
        expect(Exit.isFailure(encodeThreadId(value))).toBe(true);
        expect(Exit.isFailure(decodeThreadId(value))).toBe(true);
      }
    });

    it("keeps the encoded form and JSON Schema of valid values", () => {
      expect(encodeThreadId(BaseSchemas.ThreadId.make("thread-1"))).toStrictEqual(
        Exit.succeed("thread-1"),
      );
      expect(encodeThreadId("  a b  ")).toStrictEqual(Exit.succeed("a b"));
      expect(Schema.toJsonSchemaDocument(Schema.toType(BaseSchemas.ThreadId)).schema).toEqual({
        type: "string",
        minLength: 1,
      });
    });
  });
});

describe("browserProfile", () => {
  // Ported from T3 Code (MIT), packages/contracts/src/browserProfile.test.ts @ ab3a3cd1.

  const work: BrowserProfile = { id: "profile-work", name: "Work", kind: "persistent" };

  describe("resolveBrowserProfiles", () => {
    it("lists built-ins ahead of the user's own profiles", () => {
      const resolved = resolveBrowserProfiles([work]);

      expect(resolved.map((profile) => profile.id)).toEqual([
        DEFAULT_BROWSER_PROFILE_ID,
        INCOGNITO_BROWSER_PROFILE_ID,
        work.id,
      ]);
    });

    it("drops stored entries that collide with a built-in id", () => {
      // Built-ins are synthesized rather than stored, so a hand-edited settings
      // file must not be able to shadow Default with a persistent partition of
      // its own — every tab already opened under Default would follow it.
      const resolved = resolveBrowserProfiles([
        { id: DEFAULT_BROWSER_PROFILE_ID, name: "Hijacked", kind: "persistent" },
        { id: INCOGNITO_BROWSER_PROFILE_ID, name: "Not incognito", kind: "persistent" },
        work,
      ]);

      expect(resolved).toEqual([...BUILT_IN_BROWSER_PROFILES, work]);
    });

    it("keeps incognito ephemeral", () => {
      const incognito = findBrowserProfile(
        resolveBrowserProfiles([]),
        INCOGNITO_BROWSER_PROFILE_ID,
      );

      expect(incognito?.kind).toBe("incognito");
    });
  });

  describe("findBrowserProfile", () => {
    it("returns nothing for an id that no longer exists", () => {
      // The settings UI relies on this to fall back rather than opening tabs
      // into a partition with no profile behind it.
      expect(findBrowserProfile(resolveBrowserProfiles([]), work.id)).toBeUndefined();
      expect(findBrowserProfile(resolveBrowserProfiles([work]), undefined)).toBeUndefined();
    });
  });

  describe("isBuiltInBrowserProfileId", () => {
    it("separates built-ins from user profiles", () => {
      expect(isBuiltInBrowserProfileId(DEFAULT_BROWSER_PROFILE_ID)).toBe(true);
      expect(isBuiltInBrowserProfileId(INCOGNITO_BROWSER_PROFILE_ID)).toBe(true);
      expect(isBuiltInBrowserProfileId(work.id)).toBe(false);
    });
  });

  describe("resolveBrowserProfiles normalization", () => {
    it("keeps only the first entry for a repeated id", () => {
      // Both map to the same Electron partition, so presenting two would offer
      // isolated identities that in fact share every cookie.
      const resolved = resolveBrowserProfiles([
        { id: "work", name: "Work", kind: "persistent" },
        { id: "work", name: "Work (old)", kind: "persistent" },
      ]);

      expect(resolved.filter((profile) => profile.id === "work")).toEqual([
        { id: "work", name: "Work", kind: "persistent" },
      ]);
    });

    it("reports a custom incognito profile as persistent", () => {
      // Partition persistence is keyed off the built-in incognito id alone, so
      // a custom profile claiming that kind keeps its cookies across restarts.
      // Labelling it ephemeral would be a promise the partition layer breaks.
      const resolved = resolveBrowserProfiles([
        { id: "throwaway", name: "Throwaway", kind: "incognito" },
      ]);

      expect(resolved.find((profile) => profile.id === "throwaway")).toEqual({
        id: "throwaway",
        name: "Throwaway",
        kind: "persistent",
      });
    });

    it("still lets the built-in incognito profile stay ephemeral", () => {
      const incognito = resolveBrowserProfiles([]).find(
        (profile) => profile.id === INCOGNITO_BROWSER_PROFILE_ID,
      );

      expect(incognito?.kind).toBe("incognito");
    });
  });

  describe("BrowserProfileId", () => {
    it("rejects control characters", () => {
      // Ids are folded into delimiter-joined cache keys on the client, so one
      // carrying the delimiter would resolve to another profile's partition.
      expect(Schema.is(BrowserProfileId)("profile-a\u0000b")).toBe(false);
      expect(Schema.is(BrowserProfileId)("profile-a")).toBe(true);
    });
  });
});

describe("chatAttachment", () => {
  // Ported from T3 Code (MIT), packages/contracts/src/chatAttachment.test.ts @ ab3a3cd1.

  const decodeAttachment = Schema.decodeUnknownEffect(ChatAttachment);
  const decodeSnapShotAccessibility = Schema.decodeUnknownEffect(SnapShotAccessibility);

  // Attachments ride on persisted events and thread streams with no client
  // version negotiation. A type this build does not know must decode instead of
  // failing the whole message.
  it.effect("tolerates attachment types from newer builds", () =>
    Effect.gen(function* () {
      const attachment = yield* decodeAttachment({
        type: "somethingnew",
        id: "thread-1-00000000-0000-4000-8000-000000000003-glb",
        name: "scene.glb",
        mimeType: "model/gltf-binary",
        sizeBytes: 12,
      });
      assert.strictEqual(attachment.type, "somethingnew");
    }),
  );

  // The tolerant member must not catch malformed known attachments: a file over
  // the size cap or an image with a bad mime has to fail its own schema, not
  // slide through the open one with those constraints unchecked.
  it.effect("rejects malformed known attachment types instead of tolerating them", () =>
    Effect.gen(function* () {
      const base = {
        id: "thread-1-00000000-0000-4000-8000-000000000003-pdf",
        name: "report.pdf",
        mimeType: "application/pdf",
      };
      const oversizedFile = yield* Effect.exit(
        decodeAttachment({
          ...base,
          type: "file",
          sizeBytes: PROVIDER_SEND_TURN_MAX_FILE_BYTES + 1,
        }),
      );
      assert.strictEqual(Exit.isFailure(oversizedFile), true);
      const badMimeImage = yield* Effect.exit(
        decodeAttachment({ ...base, type: "image", mimeType: "application/pdf", sizeBytes: 12 }),
      );
      assert.strictEqual(Exit.isFailure(badMimeImage), true);
    }),
  );

  it.effect("rejects accessibility trees above the serialized payload limit", () =>
    Effect.gen(function* () {
      const result = yield* Effect.exit(
        decodeSnapShotAccessibility({
          format: "element-tree",
          coordinateSpace: "captured-image",
          imageSize: { width: 800, height: 600 },
          truncated: false,
          root: {
            role: "window",
            bounds: { x: 0, y: 0, width: 800, height: 600 },
            children: Array.from({ length: 10 }, () => ({
              role: "text",
              value: "x".repeat(8_000),
              bounds: null,
              children: [],
            })),
          },
        }),
      );

      assert.strictEqual(Exit.isFailure(result), true);
    }),
  );

  it("isProviderSendTurnSupportedImageMimeType accepts raster formats and rejects svg", () => {
    assert.strictEqual(isProviderSendTurnSupportedImageMimeType("image/png"), true);
    assert.strictEqual(isProviderSendTurnSupportedImageMimeType("IMAGE/JPEG"), true);
    assert.strictEqual(isProviderSendTurnSupportedImageMimeType("image/svg+xml"), false);
  });
});

describe("checkpointDiff", () => {
  // Ported from T3 Code (MIT), packages/contracts/src/checkpointDiff.test.ts @ ab3a3cd1.

  const decodeTurnDiffInput = Schema.decodeUnknownEffect(OrchestrationGetTurnDiffInput);
  const decodeFullThreadDiffInput = Schema.decodeUnknownEffect(OrchestrationGetFullThreadDiffInput);
  const decodeThreadTurnDiff = Schema.decodeUnknownEffect(ThreadTurnDiff);

  it.effect("parses turn diff input when fromTurnCount <= toTurnCount", () =>
    Effect.gen(function* () {
      const parsed = yield* decodeTurnDiffInput({
        threadId: "thread-1",
        fromTurnCount: 1,
        toTurnCount: 2,
      });
      assert.strictEqual(parsed.fromTurnCount, 1);
      assert.strictEqual(parsed.toTurnCount, 2);
    }),
  );

  it.effect("parses turn diff input with whitespace ignoring enabled", () =>
    Effect.gen(function* () {
      const parsed = yield* decodeTurnDiffInput({
        threadId: "thread-1",
        fromTurnCount: 1,
        toTurnCount: 2,
        ignoreWhitespace: true,
      });
      assert.strictEqual(parsed.ignoreWhitespace, true);
    }),
  );

  it.effect("parses full thread diff input with whitespace ignoring enabled", () =>
    Effect.gen(function* () {
      const parsed = yield* decodeFullThreadDiffInput({
        threadId: "thread-1",
        toTurnCount: 2,
        ignoreWhitespace: true,
      });
      assert.strictEqual(parsed.ignoreWhitespace, true);
    }),
  );

  it.effect("rejects turn diff input when fromTurnCount > toTurnCount", () =>
    Effect.gen(function* () {
      const result = yield* Effect.exit(
        decodeTurnDiffInput({
          threadId: "thread-1",
          fromTurnCount: 3,
          toTurnCount: 2,
        }),
      );
      assert.strictEqual(result._tag, "Failure");
    }),
  );

  it.effect("rejects thread turn diff when fromTurnCount > toTurnCount", () =>
    Effect.gen(function* () {
      const result = yield* Effect.exit(
        decodeThreadTurnDiff({
          threadId: "thread-1",
          fromTurnCount: 3,
          toTurnCount: 2,
          diff: "patch",
        }),
      );
      assert.strictEqual(result._tag, "Failure");
    }),
  );
});

describe("keybindings", () => {
  // Ported from T3 Code (MIT), packages/contracts/src/keybindings.test.ts @ ab3a3cd1.

  const decode = <S extends Schema.Top>(
    schema: S,
    input: unknown,
  ): Effect.Effect<Schema.Schema.Type<S>, Schema.SchemaError, never> =>
    Schema.decodeUnknownEffect(schema as never)(input) as Effect.Effect<
      Schema.Schema.Type<S>,
      Schema.SchemaError,
      never
    >;

  const decodeResolvedRule = Schema.decodeUnknownEffect(ResolvedKeybindingRule as never);
  const encodeResolvedKeybindings = Schema.encodeEffect(ResolvedKeybindingsConfig);

  it.effect("parses keybinding rules", () =>
    Effect.gen(function* () {
      const parsed = yield* decode(KeybindingRule, {
        key: "mod+j",
        command: "terminal.toggle",
      });
      assert.strictEqual(parsed.command, "terminal.toggle");

      const parsedSidebarToggle = yield* decode(KeybindingRule, {
        key: "mod+b",
        command: "sidebar.toggle",
      });
      assert.strictEqual(parsedSidebarToggle.command, "sidebar.toggle");

      const parsedRightPanelToggle = yield* decode(KeybindingRule, {
        key: "mod+alt+b",
        command: "rightPanel.toggle",
      });
      assert.strictEqual(parsedRightPanelToggle.command, "rightPanel.toggle");

      const parsedThreadPanelToggle = yield* decode(KeybindingRule, {
        key: "mod+shift+b",
        command: "threadPanel.toggle",
      });
      assert.strictEqual(parsedThreadPanelToggle.command, "threadPanel.toggle");
      const parsedRightPanelToggleMaximized = yield* decode(KeybindingRule, {
        key: "mod+shift+m",
        command: "rightPanel.toggleMaximized",
      });
      assert.strictEqual(parsedRightPanelToggleMaximized.command, "rightPanel.toggleMaximized");

      const parsedClose = yield* decode(KeybindingRule, {
        key: "mod+w",
        command: "terminal.close",
      });
      assert.strictEqual(parsedClose.command, "terminal.close");

      const parsedDiffToggle = yield* decode(KeybindingRule, {
        key: "mod+d",
        command: "diff.toggle",
      });
      assert.strictEqual(parsedDiffToggle.command, "diff.toggle");

      const parsedCommandPalette = yield* decode(KeybindingRule, {
        key: "mod+k",
        command: "commandPalette.toggle",
      });
      assert.strictEqual(parsedCommandPalette.command, "commandPalette.toggle");

      const parsedFilePicker = yield* decode(KeybindingRule, {
        key: "mod+p",
        command: "filePicker.toggle",
      });
      assert.strictEqual(parsedFilePicker.command, "filePicker.toggle");

      const parsedProjectSearch = yield* decode(KeybindingRule, {
        key: "mod+shift+f",
        command: "projectSearch.toggle",
      });
      assert.strictEqual(parsedProjectSearch.command, "projectSearch.toggle");

      const parsedUsageOpen = yield* decode(KeybindingRule, {
        key: "mod+u",
        command: "usage.open",
      });
      assert.strictEqual(parsedUsageOpen.command, "usage.open");

      const parsedThemeEditor = yield* decode(KeybindingRule, {
        key: "mod+alt+shift+t",
        command: "themeEditor.toggle",
      });
      assert.strictEqual(parsedThemeEditor.command, "themeEditor.toggle");

      const parsedLocal = yield* decode(KeybindingRule, {
        key: "mod+shift+n",
        command: "chat.newLocal",
      });
      assert.strictEqual(parsedLocal.command, "chat.newLocal");

      const parsedFind = yield* decode(KeybindingRule, {
        key: "mod+f",
        command: "chat.find",
      });
      assert.strictEqual(parsedFind.command, "chat.find");

      const parsedModelPickerToggle = yield* decode(KeybindingRule, {
        key: "mod+shift+m",
        command: "modelPicker.toggle",
      });
      assert.strictEqual(parsedModelPickerToggle.command, "modelPicker.toggle");

      const parsedModelPickerJump = yield* decode(KeybindingRule, {
        key: "mod+1",
        command: "modelPicker.jump.1",
      });
      assert.strictEqual(parsedModelPickerJump.command, "modelPicker.jump.1");

      const parsedThreadPrevious = yield* decode(KeybindingRule, {
        key: "mod+shift+[",
        command: "thread.previous",
      });
      assert.strictEqual(parsedThreadPrevious.command, "thread.previous");

      const parsedThreadSettle = yield* decode(KeybindingRule, {
        key: "mod+shift+s",
        command: "thread.settle",
        when: "!terminalFocus",
      });
      assert.strictEqual(parsedThreadSettle.command, "thread.settle");

      const parsedThreadCopyReference = yield* decode(KeybindingRule, {
        key: "mod+shift+c",
        command: "thread.copyReference",
        when: "!terminalFocus",
      });
      assert.strictEqual(parsedThreadCopyReference.command, "thread.copyReference");

      const parsedPullRequestCopyNumber = yield* decode(KeybindingRule, {
        key: "mod+shift+k",
        command: "pullRequest.copyNumber",
        when: "!terminalFocus",
      });
      assert.strictEqual(parsedPullRequestCopyNumber.command, "pullRequest.copyNumber");

      const parsedThreadStop = yield* decode(KeybindingRule, {
        key: "mod+escape",
        command: "thread.stop",
      });
      assert.strictEqual(parsedThreadStop.command, "thread.stop");
    }),
  );

  it.effect("rejects invalid command values", () =>
    Effect.gen(function* () {
      const result = yield* Effect.exit(
        decode(KeybindingRule, {
          key: "mod+j",
          command: "script.Test.run",
        }),
      );
      assert.strictEqual(result._tag, "Failure");
    }),
  );

  it.effect("accepts dynamic script run commands", () =>
    Effect.gen(function* () {
      const parsed = yield* decode(KeybindingRule, {
        key: "mod+r",
        command: "script.setup.run",
      });
      assert.strictEqual(parsed.command, "script.setup.run");
    }),
  );

  it.effect("parses keybindings array payload", () =>
    Effect.gen(function* () {
      const parsed = yield* decode(KeybindingsConfig, [
        { key: "mod+j", command: "terminal.toggle" },
        { key: "mod+d", command: "terminal.split", when: "terminalFocus" },
        { key: "mod+shift+d", command: "terminal.splitVertical", when: "terminalFocus" },
      ]);
      assert.lengthOf(parsed, 3);
    }),
  );

  it.effect("parses resolved keybinding rules", () =>
    Effect.gen(function* () {
      const parsed = yield* decode(ResolvedKeybindingRule, {
        command: "terminal.split",
        shortcut: {
          key: "d",
          metaKey: false,
          ctrlKey: false,
          shiftKey: false,
          altKey: false,
          modKey: true,
        },
        whenAst: {
          type: "and",
          left: { type: "identifier", name: "terminalOpen" },
          right: {
            type: "not",
            node: { type: "identifier", name: "terminalFocus" },
          },
        },
      });
      assert.strictEqual(parsed.shortcut.key, "d");
    }),
  );

  it.effect("parses resolved keybindings arrays", () =>
    Effect.gen(function* () {
      const parsed = yield* decode(ResolvedKeybindingsConfig, [
        {
          command: "terminal.toggle",
          shortcut: {
            key: "j",
            metaKey: false,
            ctrlKey: false,
            shiftKey: false,
            altKey: false,
            modKey: true,
          },
        },
        {
          command: "thread.jump.3",
          shortcut: {
            key: "3",
            metaKey: false,
            ctrlKey: false,
            shiftKey: false,
            altKey: false,
            modKey: true,
          },
        },
      ]);
      assert.lengthOf(parsed, 2);
    }),
  );

  const shortcut = {
    key: "p",
    metaKey: false,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    modKey: true,
  };

  it.effect("drops resolved rules with commands this build does not know", () =>
    Effect.gen(function* () {
      const parsed = yield* decode(ResolvedKeybindingsConfig, [
        { command: "terminal.toggle", shortcut },
        { command: "someFuture.toggle", shortcut },
        { command: "filePicker.toggle", shortcut },
      ]);
      assert.deepEqual(
        parsed.map((rule) => rule.command),
        ["terminal.toggle", "filePicker.toggle"],
      );
    }),
  );

  it.effect("drops resolved rules with unknown when-node types", () =>
    Effect.gen(function* () {
      const parsed = yield* decode(ResolvedKeybindingsConfig, [
        {
          command: "terminal.toggle",
          shortcut,
          whenAst: { type: "xor", left: 1, right: 2 },
        },
        { command: "terminal.split", shortcut },
      ]);
      assert.deepEqual(
        parsed.map((rule) => rule.command),
        ["terminal.split"],
      );
    }),
  );

  it.effect("drops malformed resolved rule entries", () =>
    Effect.gen(function* () {
      const parsed = yield* decode(ResolvedKeybindingsConfig, [
        "garbage",
        { command: "terminal.toggle", shortcut },
        null,
      ]);
      assert.deepEqual(
        parsed.map((rule) => rule.command),
        ["terminal.toggle"],
      );
    }),
  );

  it.effect("encodes resolved keybindings to the plain wire shape", () =>
    Effect.gen(function* () {
      const rules = [{ command: "terminal.toggle" as const, shortcut }];
      const encoded = yield* encodeResolvedKeybindings(rules);
      assert.deepEqual(encoded, rules);
      const roundTripped = yield* decode(ResolvedKeybindingsConfig, encoded);
      assert.deepEqual(roundTripped, rules);
    }),
  );

  it.effect("drops unknown fields in resolved keybinding rules", () =>
    decodeResolvedRule({
      command: "terminal.toggle",
      shortcut: {
        key: "j",
        metaKey: false,
        ctrlKey: false,
        shiftKey: false,
        altKey: false,
        modKey: true,
      },
      key: "mod+j",
    }).pipe(
      Effect.map((parsed) => {
        const view = parsed as Record<string, unknown>;
        assert.strictEqual("key" in view, false);
        assert.strictEqual(view.command, "terminal.toggle");
      }),
    ),
  );
});

describe("modelSelection", () => {
  // Ported from T3 Code (MIT), packages/contracts/src/modelSelection.test.ts @ ab3a3cd1.

  // ── ModelSelection: instance-keyed wire shape + legacy decoder ────────
  //
  // `ModelSelection` is routing-keyed on `instanceId` — never a driver kind.
  // Persisted and in-flight payloads from pre-instance builds carry a
  // `provider` field whose value was a driver kind; those payloads are migrated
  // at the wire boundary by
  // promoting `provider` to the default instance id for that driver
  // (built-in drivers use the driver kind slug as their default instance id, so
  // the migration is a 1:1 rename).
  //
  // These tests pin the rollback/fork tolerance invariant: legacy payloads
  // decode cleanly for fork-provided drivers, and the decoded form uses
  // `instanceId` uniformly regardless of origin.

  const decodeModelSelection = Schema.decodeUnknownEffect(ModelSelection);
  const encodeModelSelection = Schema.encodeUnknownEffect(ModelSelection);

  it.effect("ModelSelection migrates legacy `provider` field to `instanceId`", () =>
    Effect.gen(function* () {
      const parsed = yield* decodeModelSelection({
        provider: "codex",
        model: "gpt-5-codex",
        options: [{ id: "reasoningEffort", value: "high" }],
      });
      assert.strictEqual(parsed.instanceId, ProviderInstanceId.make("codex"));
      assert.strictEqual(parsed.model, "gpt-5-codex");
      assert.deepStrictEqual(parsed.options, [{ id: "reasoningEffort", value: "high" }]);
    }),
  );

  it.effect("ModelSelection accepts an explicit instanceId routing key", () =>
    Effect.gen(function* () {
      const parsed = yield* decodeModelSelection({
        instanceId: "codex_personal",
        model: "gpt-5-codex",
      });
      assert.strictEqual(parsed.instanceId, ProviderInstanceId.make("codex_personal"));
    }),
  );

  it.effect("ModelSelection prefers explicit instanceId over legacy provider", () =>
    Effect.gen(function* () {
      const parsed = yield* decodeModelSelection({
        provider: "codex",
        instanceId: "codex_personal",
        model: "gpt-5-codex",
      });
      assert.strictEqual(parsed.instanceId, ProviderInstanceId.make("codex_personal"));
    }),
  );

  it.effect(
    "ModelSelection decodes unknown driver kinds via legacy provider (rollback / fork invariant)",
    () =>
      Effect.gen(function* () {
        const parsed = yield* decodeModelSelection({
          provider: "ollama",
          model: "llama3:70b",
          options: [{ id: "temperature", value: "0.4" }],
        });
        assert.strictEqual(parsed.instanceId, ProviderInstanceId.make("ollama"));
        assert.strictEqual(parsed.model, "llama3:70b");
      }),
  );

  it.effect("ModelSelection encodes to the canonical instanceId wire form", () =>
    Effect.gen(function* () {
      const decoded = yield* decodeModelSelection({
        provider: "ollama",
        model: "llama3:70b",
        options: [{ id: "temperature", value: "0.4" }],
      });
      const encoded = yield* encodeModelSelection(decoded);
      assert.deepStrictEqual(encoded, {
        instanceId: "ollama",
        model: "llama3:70b",
        options: [{ id: "temperature", value: "0.4" }],
      });
    }),
  );

  it.effect("ModelSelection rejects malformed instance ids", () =>
    Effect.gen(function* () {
      const result = yield* Effect.exit(
        decodeModelSelection({
          instanceId: "1invalid", // must start with a letter
          model: "x",
        }),
      );
      assert.strictEqual(result._tag, "Failure");
    }),
  );

  it.effect(
    "normalizes legacy object-shaped options on decode and re-encodes as a canonical array",
    () =>
      Effect.gen(function* () {
        const decoded = yield* decodeModelSelection({
          provider: "claudeAgent",
          model: "claude-opus-4-6",
          options: {
            effort: "max",
            fastMode: true,
            // Falsy/garbage entries are dropped, matching migration 026.
            emptyStr: "   ",
            nullish: null,
            nested: { foo: 1 },
          },
        });
        assert.deepStrictEqual(decoded.options, [
          { id: "effort", value: "max" },
          { id: "fastMode", value: true },
        ]);
        const encoded = yield* encodeModelSelection(decoded);
        assert.deepStrictEqual(encoded.options, decoded.options);
      }),
  );
});

describe("secretReference", () => {
  // Secret provider settings and references (T3 Code #25709, #27044, #27115, #27746, #27756): references round-trip
  // through the stored shape older builds read, writes take only kinds and configs this build checks, and credential
  // fields declare which slots hold one.

  const ref = { provider: "work", reference: "op://Dev/Cursor/credential" };

  describe("secret references", () => {
    it("an environment variable's reference is stored beside an empty value, so older builds still decode it", () => {
      const decoded = Schema.decodeUnknownSync(ProviderInstanceEnvironmentVariable)({
        name: "CURSOR_API_KEY",
        value: "",
        sensitive: true,
        secret: ref,
      });
      expect(decoded.value).toEqual(ref);
      expect(Schema.encodeSync(ProviderInstanceEnvironmentVariable)(decoded)).toEqual({
        name: "CURSOR_API_KEY",
        value: "",
        sensitive: true,
        secret: ref,
      });
      const plain = Schema.decodeUnknownSync(ProviderInstanceEnvironmentVariable)({
        name: "A",
        value: "x",
      });
      expect(plain.value).toBe("x");
    });

    it("a reference never holds a line break, and is not a string", () => {
      expect(isSecretReference(ref)).toBe(true);
      expect(isSecretReference({ provider: "work", reference: "op://a\n/b/c" })).toBe(false);
      expect(isSecretReference("op://Dev/Cursor/credential")).toBe(false);
    });

    it("settings keep providers; a write takes only a kind and config this build can check", () => {
      const settings = Schema.decodeUnknownSync(ServerSettings)({
        secretProviders: {
          work: { kind: "one_password", label: "Work", config: { account: "my.1password.com" } },
        },
      });
      expect(Object.keys(settings.secretProviders)).toEqual(["work"]);
      const decodePatch = Schema.decodeUnknownExit(ServerSettingsPatch);
      expect(
        decodePatch({
          secretProviders: {
            work: { kind: "one_password", label: "Work", config: { account: "my.1password.com" } },
          },
        })._tag,
      ).toBe("Success");
      expect(
        decodePatch({
          secretProviders: {
            ci: { kind: "one_password", label: "CI", config: { serviceAccount: true } },
          },
        })._tag,
      ).toBe("Success");
      expect(decodePatch({ secretProviders: { work: null } })._tag).toBe("Success");
      // Unknown kind, a flag for an account, both ways of signing in at once.
      expect(
        decodePatch({ secretProviders: { x: { kind: "vault", label: "X", config: {} } } })._tag,
      ).toBe("Failure");
      expect(
        decodePatch({
          secretProviders: {
            x: { kind: "one_password", label: "X", config: { account: "--help" } },
          },
        })._tag,
      ).toBe("Failure");
      expect(
        Schema.is(OnePasswordSecretProviderConfig)({ account: "a", serviceAccount: true }),
      ).toBe(false);
      expect(Schema.is(OnePasswordSecretProviderConfig)({})).toBe(false);
    });

    it("credential fields say which slots hold a reference, and resolve in place", () => {
      const Host = Schema.Struct({
        accessToken: SettingsSecretValue,
        email: Schema.String,
        tokens: Schema.Record(Schema.String, SettingsSecretValue),
      });
      const host = {
        accessToken: ref,
        email: "a@b.c",
        tokens: { "github.com": ref, "ghe.test": "ghp_literal" },
      };
      const slots = secretReferencesInSettings(Host, host);
      expect(slots.map((s) => [s.field, s.key])).toEqual([
        ["accessToken", undefined],
        ["tokens", "github.com"],
      ]);
      const resolved = withSettingsSecrets(
        host,
        slots.map((s) => ({ ...s, value: "resolved" })),
      );
      expect(resolved).toEqual({
        accessToken: "resolved",
        email: "a@b.c",
        tokens: { "github.com": "resolved", "ghe.test": "ghp_literal" },
      });
      expect(settingsSecretLiteral({ ...ref, provider: SecretProviderId.make("work") })).toBe("");
      expect(settingsSecretLiteral("ghp_literal")).toBe("ghp_literal");
    });
  });
});
