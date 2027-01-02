import * as Cause from "effect/Cause";
import * as Exit from "effect/Exit";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { AgentSessionScanResult } from "./agentSessions.ts";
import { AttachmentCreateUploadUrlInput } from "./assets.ts";
import {
  AuthAdministrativeScopes,
  AuthEnvironmentScope,
  AuthEnvironmentScopes,
  AuthGrantScopes,
  AuthSessionState,
  AuthStandardClientScopes,
  authScopeRequiredResponse,
  authScopeResponse,
  sessionGrantsScope,
  sessionHasLegacyPermissions,
} from "./auth.ts";
import { ClientActivityClientId } from "./background.ts";
import {
  PROVIDER_SEND_TURN_MAX_FILE_BYTES,
  PROVIDER_SEND_TURN_MAX_IMAGE_BYTES,
} from "./chatAttachment.ts";
import {
  COMPOSER_CONTEXT_KINDS,
  ComposerContextRecord,
  OrchestrationMessageContext,
} from "./composerContext.ts";
import { ExecutionEnvironmentDescriptor } from "./environment.ts";
import {
  EnvironmentAuthInvalidError,
  EnvironmentInternalError,
  EnvironmentOperationForbiddenError,
  EnvironmentRequestInvalidError,
  EnvironmentResourceNotFoundError,
  EnvironmentScopeRequiredError,
} from "./environmentHttp.ts";
import { FilesystemBrowseError, FilesystemGetMetadataInput } from "./filesystem.ts";
import { DesktopEnvironmentBootstrapSchema } from "./ipc.ts";
import {
  ORCHESTRATION_V2_WS_METHODS,
  OrchestrationV2Command,
  OrchestrationV2ConversationMessageJson,
  OrchestrationV2UserInputQuestion,
} from "./orchestrationV2.ts";
import { UserInputQuestion } from "./providerRuntime.ts";
import { WS_METHODS, WsRpcGroup, WsSubscribeServerConfigRpc } from "./rpc.ts";
import { T3ProjectFile, type T3ProjectFile as T3ProjectFileType } from "./t3ProjectFile.ts";
import { describe, expect, it } from "vitest";

describe("agentSessions", () => {
  // Ported from T3 Code (MIT), packages/contracts/src/agentSessions.test.ts @ ab3a3cd1.

  const decodeScanResult = Schema.decodeUnknownSync(AgentSessionScanResult);

  const candidate = {
    path: "/projects/repo",
    title: "repo",
    sources: ["codex"],
    threadCount: 3,
    lastActiveAt: "2026-08-20T12:00:00.000Z",
    alreadyImported: false,
  } as const;

  describe("AgentSessionScanResult", () => {
    it("decodes candidates from servers that predate the git scan", () => {
      const result = decodeScanResult({
        candidates: [candidate],
        scannedAt: "2026-08-22T12:00:00.000Z",
      });

      expect(result.candidates[0]?.git).toBeUndefined();
    });

    it("preserves reported git identity", () => {
      const git = { remoteKey: "github.com/acme/example-app", repository: "acme/example-app" };
      const result = decodeScanResult({
        candidates: [{ ...candidate, git }],
        scannedAt: "2026-08-22T12:00:00.000Z",
      });

      expect(result.candidates[0]?.git).toEqual(git);
    });
  });
});

describe("assets", () => {
  // Ported from T3 Code (MIT), packages/contracts/src/assets.test.ts @ ab3a3cd1.

  const isUploadInput = Schema.is(AttachmentCreateUploadUrlInput);

  const uploadInput = {
    name: "screenshot.png",
    mimeType: "image/png",
    sizeBytes: 3,
  } as const;

  describe("AttachmentCreateUploadUrlInput", () => {
    it("accepts supported image attachments", () => {
      expect(isUploadInput(uploadInput)).toBe(true);
    });

    it("rejects image types that providers do not support", () => {
      expect(isUploadInput({ ...uploadInput, mimeType: "image/svg+xml" })).toBe(false);
    });

    it("accepts generic files without treating them as provider images", () => {
      expect(
        isUploadInput({
          type: "file",
          name: "report.pdf",
          mimeType: "application/pdf",
          sizeBytes: PROVIDER_SEND_TURN_MAX_IMAGE_BYTES + 1,
        }),
      ).toBe(true);
      expect(
        isUploadInput({
          type: "file",
          name: "diagram.svg",
          mimeType: "image/svg+xml",
          sizeBytes: 3,
        }),
      ).toBe(true);
    });

    it("rejects empty and oversized uploads", () => {
      expect(isUploadInput({ ...uploadInput, sizeBytes: 0 })).toBe(false);
      expect(
        isUploadInput({ ...uploadInput, sizeBytes: PROVIDER_SEND_TURN_MAX_IMAGE_BYTES + 1 }),
      ).toBe(false);
      expect(
        isUploadInput({
          type: "file",
          name: "archive.zip",
          mimeType: "application/zip",
          sizeBytes: PROVIDER_SEND_TURN_MAX_FILE_BYTES + 1,
        }),
      ).toBe(false);
    });
  });
});

describe("auth", () => {
  // Ported from T3 Code (MIT), packages/contracts/src/auth.test.ts @ ab3a3cd1.

  describe("authorization grants", () => {
    it("decodes legacy review credentials without offering them in new grants", () => {
      expect(Schema.decodeUnknownSync(AuthEnvironmentScopes)(["review:write"])).toEqual([
        "review:write",
      ]);
      expect(() => Schema.decodeUnknownSync(AuthGrantScopes)(["review:write"])).toThrow();
      expect(AuthStandardClientScopes).not.toContain("review:write");
    });

    it("decodes T3 relay credentials without granting or offering relay scopes", () => {
      const relay = ["relay:read", "relay:write"];
      expect(Schema.decodeUnknownSync(AuthEnvironmentScopes)(relay)).toEqual(relay);
      for (const scope of relay) {
        expect(() => Schema.decodeUnknownSync(AuthGrantScopes)([scope])).toThrow();
        expect(AuthAdministrativeScopes).not.toContain(scope);
      }
    });

    // Frozen vocabulary from the client before granular scopes shipped. Do not
    // derive it from the current enum: that would hide compatibility regressions.
    const oldScopes = Schema.Array(
      Schema.Literals([
        "orchestration:read",
        "orchestration:operate",
        "terminal:operate",
        "review:write",
        "access:read",
        "access:write",
        "relay:read",
        "relay:write",
      ]),
    );

    const decodeOldScopes = Schema.decodeUnknownSync(oldScopes);

    it.each(AuthEnvironmentScope.literals)(
      "keeps %s permission errors decodable by old clients",
      (scope) => {
        const response = authScopeRequiredResponse(scope);
        expect(decodeOldScopes([response.requiredScope])).toEqual([response.requiredScope]);
        expect(response.requiredPermission).toBe(scope);
      },
    );

    it("keeps old clients able to decode grants with new permissions", () => {
      const response = authScopeResponse(AuthStandardClientScopes);
      expect(decodeOldScopes(response.scopes)).toEqual(response.scopes);
      expect(response.permissions).toEqual(AuthStandardClientScopes);
      expect(response.scopes).not.toContain("filesystem:read");
    });

    it("ignores unknown response permissions without falling back to broader scopes", () => {
      const session = Schema.decodeUnknownSync(AuthSessionState)({
        authenticated: true,
        auth: {
          policy: "loopback-browser",
          bootstrapMethods: [],
          sessionMethods: [],
          sessionCookieName: "session",
        },
        scopes: ["orchestration:operate"],
        permissions: ["future:permission"],
      });
      expect(session.permissions).toEqual([]);
      expect(sessionGrantsScope(session, "orchestration:operate")).toBe(false);
      expect(sessionGrantsScope(session, "settings:write")).toBe(false);
    });

    it.each([
      {
        label: "exact permissions over the legacy presentation",
        session: {
          authenticated: true,
          scopes: ["orchestration:operate"],
          permissions: ["filesystem:read"],
        },
        scope: "settings:write",
        expected: false,
      },
      {
        label: "a permission absent from the legacy presentation",
        session: { authenticated: true, scopes: [], permissions: ["filesystem:read"] },
        scope: "filesystem:read",
        expected: true,
      },

      {
        label: "the parent on a server that predates the split",
        session: { authenticated: true, scopes: ["orchestration:operate"], auth: {} },
        scope: "settings:write",
        expected: true,
      },
      {
        label: "only the exact scope on a server that knows the split",
        session: {
          authenticated: true,
          scopes: ["orchestration:operate"],
          auth: { serverUpdateScope: "environment:maintain" },
        },
        scope: "settings:write",
        expected: false,
      },
      {
        label: "the exact scope regardless of server version",
        session: { authenticated: true, scopes: ["settings:write"], auth: {} },
        scope: "settings:write",
        expected: true,
      },
      {
        label: "nothing for an unauthenticated session",
        session: { authenticated: false, scopes: ["orchestration:operate"], auth: {} },
        scope: "settings:write",
        expected: false,
      },
      {
        label: "no parent for scopes that were never split",
        session: { authenticated: true, scopes: ["orchestration:operate"], auth: {} },
        scope: "access:write",
        expected: false,
      },
    ] as const)("sessionGrantsScope accepts $label", ({ session, scope, expected }) => {
      expect(sessionGrantsScope(session, scope)).toBe(expected);
    });
  });

  describe("legacy permission notice", () => {
    it.each(["orchestration:read", "orchestration:operate", "terminal:operate"] as const)(
      "recognizes an old %s grant on an upgraded server",
      (scope) =>
        expect(sessionHasLegacyPermissions({ authenticated: true, permissions: [scope] })).toBe(
          true,
        ),
    );
    it("waits for a new server and an authenticated session", () => {
      expect(
        sessionHasLegacyPermissions({ authenticated: true, scopes: ["orchestration:operate"] }),
      ).toBe(false);
      expect(
        sessionHasLegacyPermissions({
          authenticated: false,
          permissions: ["orchestration:operate"],
        }),
      ).toBe(false);
    });
    it("skips new grants and old grants that lost no implied permissions", () => {
      for (const permissions of [
        AuthStandardClientScopes,
        ["orchestration:read", "filesystem:read"] as const,
        ["access:read"] as const,
        [],
      ]) {
        expect(sessionHasLegacyPermissions({ authenticated: true, permissions })).toBe(false);
      }
    });
  });
});

describe("background", () => {
  // Ported from T3 Code (MIT), packages/contracts/src/background.test.ts @ ab3a3cd1.

  const decodeClientActivityClientId = Schema.decodeUnknownSync(ClientActivityClientId);

  describe("ClientActivityClientId", () => {
    it("trims and accepts bounded client identifiers", () => {
      expect(decodeClientActivityClientId("  client-1  ")).toBe("client-1");
      expect(decodeClientActivityClientId("x".repeat(128))).toBe("x".repeat(128));
    });

    it("rejects empty and oversized client identifiers", () => {
      expect(() => decodeClientActivityClientId("   ")).toThrow();
      expect(() => decodeClientActivityClientId("x".repeat(129))).toThrow();
    });
  });
});

describe("composerContext", () => {
  // Ported from T3 Code (MIT), packages/contracts/src/composerContext.test.ts @ ab3a3cd1.

  const decodeRecord = Schema.decodeUnknownOption(ComposerContextRecord);
  const decodeContext = Schema.decodeUnknownSync(OrchestrationMessageContext);
  const decodeMessage = Schema.decodeUnknownSync(OrchestrationV2ConversationMessageJson);
  const decodeCommand = Schema.decodeUnknownSync(OrchestrationV2Command);

  const base = { version: 1, contextId: "ctx_1" } as const;

  const knownRecords: Record<(typeof COMPOSER_CONTEXT_KINDS)[number], Record<string, unknown>> = {
    image: {
      ...base,
      kind: "image",
      label: "checkout-error.png",
      attachmentId: "att_1",
      name: "checkout-error.png",
      mimeType: "image/png",
      sizeBytes: 1234,
    },
    file: {
      ...base,
      kind: "file",
      label: "notes.txt",
      attachmentId: "att_2",
      name: "notes.txt",
      mimeType: "text/plain",
      sizeBytes: 12,
    },
    terminal: {
      ...base,
      kind: "terminal",
      label: "Terminal 1 lines 509-514",
      terminalId: "term-1",
      terminalLabel: "Terminal 1",
      lineStart: 509,
      lineEnd: 514,
      text: "error: boom\n  at main.ts:1",
    },
    element: {
      ...base,
      kind: "element",
      label: "<Button>",
      pageUrl: "http://localhost:3000/checkout",
      pageTitle: "Checkout",
      tagName: "button",
      selector: "#pay",
      htmlPreview: '<button id="pay">Pay</button>',
      componentName: "Button",
      source: { functionName: "Button", fileName: "Button.tsx", lineNumber: 12, columnNumber: 3 },
      styles: "color: red;",
    },
    "preview-annotation": {
      ...base,
      kind: "preview-annotation",
      label: "Checkout",
      annotationId: "ann_1",
      pageUrl: "http://localhost:3000/checkout",
      pageTitle: "Checkout",
      comment: "Make this bigger",
      targetSummary: "1 selected element",
      styleChanges: ["font-size: 20px"],
      elements: [
        {
          pageUrl: "http://localhost:3000/checkout",
          pageTitle: "Checkout",
          tagName: "button",
          selector: "#pay",
          htmlPreview: "<button>Pay</button>",
          componentName: "Button",
          source: null,
          styles: "",
        },
      ],
      screenshotContextId: "ctx_2",
    },
    "review-comment": {
      ...base,
      kind: "review-comment",
      label: "ChatComposer.tsx L4118",
      sectionId: "diff-1",
      sectionTitle: "Changes",
      filePath: "apps/web/src/ChatComposer.tsx",
      startIndex: 4118,
      endIndex: 4118,
      rangeLabel: "L4118",
      text: "Why is this here?",
      diff: "+ const x = 1;",
      fenceLanguage: "diff",
      pullRequest: {
        number: 42,
        title: "Improve context chips",
        url: "https://github.com/acme/example-app/pull/42",
        headBranch: "feat/context-chips",
        baseBranch: "main",
        state: "open",
        isDraft: false,
      },
    },
    mention: { ...base, kind: "mention", label: "@src/index.ts", path: "src/index.ts" },
    skill: { ...base, kind: "skill", label: "$pinchtab", name: "pinchtab" },
    thread: {
      ...base,
      kind: "thread",
      label: "Fix login flow",
      environmentId: "environment-1",
      threadId: "thread-1",
      title: "Fix login flow",
    },
  };

  describe("ComposerContextRecord", () => {
    it.each(COMPOSER_CONTEXT_KINDS)("round-trips a %s record", (kind) => {
      const decoded = decodeRecord(knownRecords[kind]);
      expect(Option.isSome(decoded)).toBe(true);
      expect(Option.getOrThrow(decoded)).toEqual(knownRecords[kind]);
    });

    it("keeps unknown kinds with their payload", () => {
      const decoded = decodeRecord({
        ...base,
        kind: "future-thing",
        label: "Future",
        payload: { anything: [1, 2, 3] },
      });
      expect(Option.getOrThrow(decoded)).toEqual({
        version: 1,
        contextId: "ctx_1",
        kind: "future-thing",
        label: "Future",
        payload: { anything: [1, 2, 3] },
      });
    });

    it("does not let a malformed known kind slide through as unknown", () => {
      expect(Option.isNone(decodeRecord({ ...base, kind: "image", label: "x" }))).toBe(true);
    });

    it("bounds the serialized payload of future context kinds", () => {
      const unknown = { ...base, kind: "future-thing", label: "Future" };
      expect(Option.isSome(decodeRecord({ ...unknown, payload: "x".repeat(63_998) }))).toBe(true);
      expect(Option.isNone(decodeRecord({ ...unknown, payload: "x".repeat(63_999) }))).toBe(true);
      expect(Option.isNone(decodeRecord({ ...unknown, payload: '"'.repeat(32_000) }))).toBe(true);
      expect(
        decodeContext({
          version: 1,
          records: [
            { ...unknown, payload: "x".repeat(64_000) },
            { ...knownRecords.skill, contextId: "ctx_skill" },
          ],
        }).records,
      ).toEqual([{ ...knownRecords.skill, contextId: "ctx_skill" }]);
    });

    it("rejects bad ids and versions", () => {
      expect(Option.isNone(decodeRecord({ ...knownRecords.skill, contextId: "has space" }))).toBe(
        true,
      );
      expect(Option.isNone(decodeRecord({ ...knownRecords.skill, version: 2 }))).toBe(true);
      expect(Option.isNone(decodeRecord({ ...knownRecords.skill, kind: "Bad Kind" }))).toBe(true);
    });

    it("bounds a thread record's digest; a record without one still decodes", () => {
      const digest = {
        status: "completed",
        goal: "g".repeat(600),
        latest: "l".repeat(2_400),
        messages: 4,
      };
      const withDigest = { ...knownRecords.thread, digest };
      expect(Option.getOrThrow(decodeRecord(withDigest))).toEqual(withDigest);
      expect(
        Option.isSome(
          decodeRecord({ ...knownRecords.thread, digest: { status: "idle", messages: 0 } }),
        ),
      ).toBe(true);
      expect(
        Option.isNone(
          decodeRecord({ ...withDigest, digest: { ...digest, goal: "g".repeat(601) } }),
        ),
      ).toBe(true);
      expect(
        Option.isNone(
          decodeRecord({ ...withDigest, digest: { ...digest, latest: "l".repeat(2_401) } }),
        ),
      ).toBe(true);
      expect(
        Option.isNone(decodeRecord({ ...withDigest, digest: { ...digest, messages: -1 } })),
      ).toBe(true);
    });
  });

  describe("OrchestrationMessageContext", () => {
    it("rejects aggregate context size even when each record is valid", () => {
      const record = {
        ...knownRecords["preview-annotation"],
        styleChangeDetails: Array.from({ length: 200 }, () => ({
          targetId: "target",
          selector: null,
          property: "content",
          previousValue: "x".repeat(8_000),
          value: "y".repeat(8_000),
        })),
      };
      expect(Option.isSome(decodeRecord(record))).toBe(true);
      expect(() => decodeContext({ version: 1, records: [record] })).not.toThrow();
      expect(() =>
        decodeContext({
          version: 1,
          records: Array.from({ length: 6 }, (_, index) => ({
            ...record,
            contextId: `ctx_${index}`,
          })),
        }),
      ).toThrow();
    });

    it("sends a message without a record it cannot encode", () => {
      const wire = Schema.encodeUnknownSync(Schema.toCodecJson(OrchestrationMessageContext))({
        version: 1,
        records: [
          decodeContext({ version: 1, records: [knownRecords.terminal] }).records[0],
          { ...knownRecords.terminal, contextId: "ctx_2", terminalLabel: "   " },
        ],
      });
      expect(decodeContext(wire).records.map((record) => record.contextId)).toEqual(["ctx_1"]);
    });

    it("sends a message without the records the wire cannot carry", () => {
      const wire = Schema.encodeUnknownSync(Schema.toCodecJson(OrchestrationMessageContext))({
        version: 1,
        records: [
          decodeContext({ version: 1, records: [knownRecords.terminal] }).records[0],
          {
            ...base,
            contextId: "ctx_2",
            kind: "future-kind",
            label: "x",
            payload: { count: Number.NaN },
          },
          { ...knownRecords["review-comment"], contextId: "ctx_3", fenceLanguage: undefined },
          // JSON.stringify throws on a bigint on every engine.
          { ...base, contextId: "ctx_4", kind: "future-kind", label: "y", payload: { n: 1n } },
        ],
      });
      expect(decodeContext(wire).records.map((record) => record.contextId)).toEqual(["ctx_1"]);
    });

    it("reports a hole as a schema issue, even when collecting every issue", () => {
      const result = Schema.decodeUnknownExit(Schema.toType(OrchestrationMessageContext))(
        { version: 1, records: [undefined] },
        { errors: "all" },
      );
      expect(Exit.isFailure(result) && Cause.hasFails(result.cause)).toBe(true);
    });

    it("normalizes decoded record identifiers", () => {
      const context = decodeContext({
        version: 1,
        records: [{ ...knownRecords.skill, contextId: "  ctx_1  ", name: "  review  " }],
      });
      expect(context.records[0]).toMatchObject({ contextId: "ctx_1", name: "review" });
    });

    it("rejects oversized arrays before dropping malformed records", () => {
      expect(() =>
        decodeContext({ version: 1, records: Array.from({ length: 201 }, () => ({})) }),
      ).toThrow();
    });

    it("drops undecodable records and keeps valid siblings", () => {
      const context = decodeContext({
        version: 1,
        records: [
          knownRecords.skill,
          { version: 1, kind: "image" },
          { ...knownRecords.terminal, contextId: "ctx_2" },
        ],
      });
      expect(context.records.map((record) => record.kind)).toEqual(["skill", "terminal"]);
    });

    it("rejects duplicate normalized context identities", () => {
      expect(() =>
        decodeContext({
          version: 1,
          records: [knownRecords.skill, { ...knownRecords.terminal, contextId: " ctx_1 " }],
        }),
      ).toThrow();
    });

    it("is optional on messages and message dispatch commands", () => {
      const message = {
        createdBy: "user",
        creationSource: "web",
        id: "m1",
        threadId: "t1",
        runId: null,
        nodeId: null,
        role: "user",
        text: "hi",
        attachments: [],
        streaming: false,
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
      };
      expect(decodeMessage(message).context).toBeUndefined();
      const withContext = decodeMessage({
        ...message,
        context: { version: 1, records: [knownRecords.mention] },
      });
      expect(withContext.context?.records).toHaveLength(1);

      const command = decodeCommand({
        type: "message.dispatch",
        createdBy: "user",
        creationSource: "web",
        commandId: "c1",
        threadId: "t1",
        messageId: "m1",
        text: "hi",
        attachments: [],
        context: { version: 1, records: [knownRecords.image] },
        dispatchMode: { type: "start_immediately" },
      });
      expect(command.type === "message.dispatch" && command.context?.records[0]?.kind).toBe(
        "image",
      );
    });
  });
});

describe("environment", () => {
  // Ported from T3 Code (MIT), packages/contracts/src/environment.test.ts @ ab3a3cd1.

  const decodeDescriptor = Schema.decodeUnknownSync(ExecutionEnvironmentDescriptor);

  const descriptor = {
    environmentId: "environment-1",
    label: "Local",
    platform: { os: "darwin", arch: "arm64" },
    serverVersion: "0.0.32",
    capabilities: { repositoryIdentity: true },
  } as const;

  describe("ExecutionEnvironmentDescriptor", () => {
    it("keeps settled cleanup optional alongside current worktree capabilities", () => {
      expect(decodeDescriptor(descriptor).capabilities.settledWorktreeCleanup).toBeUndefined();
      const capabilities = {
        settledWorktreeCleanup: true,
        storageCleanupRun: true,
        projectWorktreeCleanup: true,
        worktreesDirectory: true,
        threadAutoSettlementScope: true,
      };
      expect(decodeDescriptor({ ...descriptor, capabilities }).capabilities).toMatchObject(
        capabilities,
      );
    });

    it("decodes old, recognized and future manual installation descriptors", () => {
      expect(decodeDescriptor(descriptor).capabilities.serverInstallation).toBeUndefined();
      for (const installation of [{ kind: "npx" }, { kind: "npm-global", prefix: "/opt/node" }]) {
        expect(
          decodeDescriptor({
            ...descriptor,
            capabilities: { ...descriptor.capabilities, serverInstallation: installation },
          }).capabilities.serverInstallation,
        ).toEqual(installation);
      }
      for (const installation of [{ kind: "future-manager" }, { kind: "npm-global" }]) {
        expect(
          decodeDescriptor({
            ...descriptor,
            capabilities: { ...descriptor.capabilities, serverInstallation: installation },
          }).capabilities.serverInstallation,
        ).toBeUndefined();
      }
    });
    it("requires an advertised required-worktree bootstrap capability", () => {
      expect(decodeDescriptor(descriptor).capabilities.requiredWorktreeBootstrap).toBeUndefined();
      expect(
        decodeDescriptor({
          ...descriptor,
          capabilities: { ...descriptor.capabilities, requiredWorktreeBootstrap: true },
        }).capabilities.requiredWorktreeBootstrap,
      ).toBe(true);
    });

    it("treats a missing pull-request capability as unsupported under version skew", () => {
      expect(decodeDescriptor(descriptor).capabilities.pullRequests).toBeUndefined();
    });

    it("preserves an advertised pull-request capability", () => {
      expect(
        decodeDescriptor({
          ...descriptor,
          capabilities: { ...descriptor.capabilities, pullRequests: true },
        }).capabilities.pullRequests,
      ).toBe(true);
    });

    it("treats a missing attachment upload capability as unsupported", () => {
      expect(decodeDescriptor(descriptor).capabilities.attachmentUploads).toBeUndefined();
    });

    it("preserves an advertised attachment upload capability", () => {
      expect(
        decodeDescriptor({
          ...descriptor,
          capabilities: { ...descriptor.capabilities, attachmentUploads: true },
        }).capabilities.attachmentUploads,
      ).toBe(true);
    });

    it("preserves the server's generic attachment upload limit", () => {
      expect(
        decodeDescriptor({
          ...descriptor,
          capabilities: {
            ...descriptor.capabilities,
            fileAttachments: { maxUploadBytes: 50 * 1024 * 1024 },
          },
        }).capabilities.fileAttachments,
      ).toEqual({ maxUploadBytes: 50 * 1024 * 1024 });
    });

    it("treats missing server-resolved command context as unsupported", () => {
      expect(
        decodeDescriptor(descriptor).capabilities.serverResolvedCommandContext,
      ).toBeUndefined();
    });

    it("preserves advertised server-resolved command context", () => {
      expect(
        decodeDescriptor({
          ...descriptor,
          capabilities: {
            ...descriptor.capabilities,
            serverResolvedCommandContext: true,
          },
        }).capabilities.serverResolvedCommandContext,
      ).toBe(true);
    });
  });
});

describe("environmentHttp", () => {
  // Ported from T3 Code (MIT), packages/contracts/src/environmentHttp.test.ts @ ab3a3cd1.

  const traceId = "trace-1";

  describe("environment HTTP errors", () => {
    // A client squashes the cause and shows `message`; an empty one becomes a generic
    // "The environment request failed." that names nothing the reader can act on.
    it("each carries a message that names its reason", () => {
      const errors = [
        new EnvironmentRequestInvalidError({
          code: "invalid_request",
          reason: "invalid_command",
          traceId,
        }),
        new EnvironmentAuthInvalidError({
          code: "auth_invalid",
          reason: "missing_credential",
          traceId,
        }),
        new EnvironmentScopeRequiredError({
          code: "insufficient_scope",
          requiredScope: "orchestration:read",
          traceId,
        }),
        new EnvironmentOperationForbiddenError({
          code: "operation_forbidden",
          reason: "current_session_revoke_not_allowed",
          traceId,
        }),
        new EnvironmentResourceNotFoundError({
          code: "not_found",
          reason: "thread_not_found",
          traceId,
        }),
        new EnvironmentInternalError({
          code: "internal_error",
          reason: "orchestration_snapshot_failed",
          traceId,
        }),
      ] as const;
      const details = [
        "invalid_command",
        "missing_credential",
        "orchestration:read",
        "current_session_revoke_not_allowed",
        "thread_not_found",
        "orchestration_snapshot_failed",
      ];
      errors.forEach((error, index) => {
        expect(error.message).toContain(details[index]);
      });
    });
  });
});

describe("filesystem", () => {
  // Ported from T3 Code (MIT), packages/contracts/src/filesystem.test.ts @ ab3a3cd1.

  describe("FilesystemGetMetadataInput", () => {
    const decode = Schema.decodeUnknownSync(FilesystemGetMetadataInput);
    it("bounds request size and path lengths", () => {
      expect(() => decode({ paths: [] })).toThrow();
      expect(() => decode({ paths: Array.from({ length: 65 }, () => "/file") })).toThrow();
      expect(() => decode({ paths: ["/" + "x".repeat(512)] })).toThrow();
      expect(decode({ paths: Array.from({ length: 64 }, () => "/file") }).paths).toHaveLength(64);
    });
  });

  describe("FilesystemBrowseError", () => {
    it("derives a stable message from browse context while retaining the cause", () => {
      const cause = new Error("sensitive filesystem detail");
      const error = new FilesystemBrowseError({
        cwd: "/workspace",
        partialPath: "./src/mai",
        failure: "read_directory_failed",
        parentPath: "/workspace/src",
        cause,
      });

      expect(error.message).toBe("Failed to browse filesystem path './src/mai' from '/workspace'.");
      expect(error.message).not.toContain(cause.message);
      expect(error.cause).toBe(cause);
    });

    it("decodes legacy message-only errors during rolling upgrades", () => {
      const decodeError = Schema.decodeUnknownSync(FilesystemBrowseError);
      const error = decodeError({
        _tag: "FilesystemBrowseError",
        message: "Legacy filesystem browse failure.",
      });

      expect(error.message).toBe("Legacy filesystem browse failure.");
      expect(error.partialPath).toBeUndefined();
      expect(error.failure).toBeUndefined();
    });
  });
});

describe("ipc", () => {
  // Ported from T3 Code (MIT), packages/contracts/src/ipc.test.ts @ ab3a3cd1.

  describe("DesktopEnvironmentBootstrapSchema", () => {
    const decode = Schema.decodeUnknownSync(DesktopEnvironmentBootstrapSchema);

    it("preserves the concrete running distro separately from the backend id", () => {
      expect(
        decode({
          id: "wsl:default",
          label: "WSL (Ubuntu)",
          runningDistro: "Ubuntu",
          httpBaseUrl: "http://127.0.0.1:3774/",
          wsBaseUrl: "ws://127.0.0.1:3774/",
        }),
      ).toEqual({
        id: "wsl:default",
        label: "WSL (Ubuntu)",
        runningDistro: "Ubuntu",
        httpBaseUrl: "http://127.0.0.1:3774/",
        wsBaseUrl: "ws://127.0.0.1:3774/",
      });
    });

    it("allows non-running and non-WSL bootstraps to report no running distro", () => {
      expect(
        decode({
          id: "primary",
          label: "Windows",
          runningDistro: null,
          httpBaseUrl: null,
          wsBaseUrl: null,
        }).runningDistro,
      ).toBeNull();
    });
  });
});

describe("rpc", () => {
  // Ported from T3 Code (MIT), packages/contracts/src/rpc.test.ts @ ab3a3cd1.

  /**
   * The client always sends `environmentThemes`, including to servers built
   * before the field existed, whose payload schema was an empty struct. What
   * makes that safe is that such a schema accepts the request rather than
   * rejecting it -- an error here would take down the config subscription.
   */
  describe("subscribeServerConfig payload compatibility", () => {
    it("is accepted by a server whose schema predates the field", () => {
      const oldServerPayload = Schema.Struct({});
      const decoded = Schema.decodeExit(oldServerPayload)({ environmentThemes: true });
      expect(Exit.isSuccess(decoded)).toBe(true);
    });

    it("is carried by a server that declares it", () => {
      const decoded = Schema.decodeSync(WsSubscribeServerConfigRpc.payloadSchema)({
        environmentThemes: true,
      });
      expect(decoded).toEqual({ environmentThemes: true });
    });

    it("stays optional, so a client that never sends it still subscribes", () => {
      const decoded = Schema.decodeSync(WsSubscribeServerConfigRpc.payloadSchema)({});
      expect(decoded).toEqual({});
    });
  });

  describe("WebSocket RPC contracts", () => {
    it("exposes only the V2 orchestration transport surface", () => {
      const methods = [...WsRpcGroup.requests.keys()];

      expect(methods).toEqual(expect.arrayContaining(Object.values(ORCHESTRATION_V2_WS_METHODS)));
      expect(methods.filter((method) => method.startsWith("orchestrationV1."))).toEqual([]);
    });

    it("rejects server-internal commands sent to dispatchCommand", () => {
      const dispatchCommand = WsRpcGroup.requests.get(ORCHESTRATION_V2_WS_METHODS.dispatchCommand);
      if (dispatchCommand === undefined) throw new Error("dispatchCommand is not registered");
      const decode = Schema.decodeUnknownExit(dispatchCommand.payloadSchema);

      expect(
        Exit.isFailure(
          decode({
            type: "checkpoint.rollback.fail",
            commandId: "forged-rollback-failure",
            threadId: "thread-1",
            requestId: "rollback-1",
            message: "Forged failure.",
          }),
        ),
      ).toBe(true);
      expect(
        Exit.isSuccess(
          decode({
            type: "checkpoint.rollback",
            commandId: "rollback-1",
            threadId: "thread-1",
            scopeId: "scope-1",
            checkpointId: "checkpoint-1",
          }),
        ),
      ).toBe(true);
    });

    it("lets the server pick a new worktree's folder", () => {
      const createWorktree = WsRpcGroup.requests.get(WS_METHODS.vcsCreateWorktree);
      if (createWorktree === undefined) throw new Error("vcs.createWorktree is not registered");
      const decode = Schema.decodeUnknownExit(createWorktree.payloadSchema);
      const request = { cwd: "/repo", refName: "main", newRefName: "feature/x" };

      expect(Exit.isSuccess(decode({ ...request, path: null }))).toBe(true);
      expect(Exit.isFailure(decode({ ...request, path: "/repo/.git/hooks" }))).toBe(true);
    });
  });
});

describe("t3ProjectFile", () => {
  // Ported from T3 Code (MIT), packages/contracts/src/t3ProjectFile.test.ts @ ab3a3cd1.

  const decode = Schema.decodeUnknownSync(T3ProjectFile as never) as (
    input: unknown,
  ) => T3ProjectFileType;

  describe("T3ProjectFile", () => {
    it("decodes a full project file", () => {
      const decoded = decode({
        $schema: "https://caveman.so/schema/t3.json",
        iconPath: "assets/logo.svg",
        scripts: [
          {
            name: "Dev",
            command: "pnpm dev",
            icon: "play",
            runOnWorktreeCreate: false,
            previewUrl: "http://localhost:3000",
            autoOpenPreview: true,
          },
          { name: "Test", command: "pnpm test" },
          { name: "Setup", command: "pnpm i", runOnWorktreeCreate: true, async: false },
        ],
      });

      expect(decoded.iconPath).toBe("assets/logo.svg");
      expect(decoded.scripts).toHaveLength(3);
      expect(decoded.scripts?.[1]).toEqual({ name: "Test", command: "pnpm test" });
      expect(decoded.scripts?.[2]?.async).toBe(false);
    });

    it("decodes an empty object and ignores unknown fields", () => {
      expect(decode({})).toEqual({});
      expect(decode({ futureField: true })).toEqual({});
    });

    it("trims icon paths and script fields", () => {
      const decoded = decode({
        iconPath: " assets/logo.svg ",
        scripts: [{ name: " Dev ", command: " pnpm dev " }],
      });

      expect(decoded.iconPath).toBe("assets/logo.svg");
      expect(decoded.scripts?.[0]).toEqual({ name: "Dev", command: "pnpm dev" });
    });

    it("rejects scripts without a command", () => {
      expect(() => decode({ scripts: [{ name: "Dev" }] })).toThrow();
    });

    it("rejects unknown script icons", () => {
      expect(() =>
        decode({ scripts: [{ name: "Dev", command: "pnpm dev", icon: "rocket" }] }),
      ).toThrow();
    });

    it("decodes defaultThreadEnvMode and rejects unknown modes", () => {
      expect(decode({ defaultThreadEnvMode: "worktree" }).defaultThreadEnvMode).toBe("worktree");
      expect(decode({ defaultThreadEnvMode: "local" }).defaultThreadEnvMode).toBe("local");
      expect(() => decode({ defaultThreadEnvMode: "remote" })).toThrow();
    });

    it("decodes worktreeSubmodules and rejects unknown modes", () => {
      expect(decode({ worktreeSubmodules: "none" }).worktreeSubmodules).toBe("none");
      expect(decode({ worktreeSubmodules: "top-level" }).worktreeSubmodules).toBe("top-level");
      expect(() => decode({ worktreeSubmodules: "shallow" })).toThrow();
    });
  });
});

describe("userInputQuestion", () => {
  // Ported from T3 Code (MIT), packages/contracts/src/userInputQuestion.test.ts @ ab3a3cd1.

  const question = { id: "editor", header: "Message", question: "Edit message", options: [] };

  describe("initial user input answers", () => {
    it("keeps existing question payloads compatible and preserves exact initial text", () => {
      for (const schema of [UserInputQuestion, OrchestrationV2UserInputQuestion]) {
        const decode = Schema.decodeUnknownSync(schema);
        expect(decode(question).initialAnswer).toBeUndefined();
        for (const initialAnswer of [
          "",
          "  fix(server): keep whitespace\n\n",
          "detail\n".repeat(500),
        ]) {
          expect(decode({ ...question, initialAnswer }).initialAnswer).toBe(initialAnswer);
        }
      }
    });
  });
});
