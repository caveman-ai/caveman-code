// Consolidated test suite: tools.test, handlers.test
import { expect, it } from "@effect/vitest";
import { describe } from "vitest";
import {
  createPendingAttachmentId,
  parseThreadSegmentFromAttachmentId,
} from "../../../attachmentStore.ts";
import * as ServerConfig from "../../../config.ts";
import { claimPreviewRecording, normalizePreviewOpenInput } from "./handlers.ts";
import { PreviewToolkit } from "./tools.ts";
import { ThreadId } from "@caveman-app/protocol";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import { Tool } from "effect/ai";

describe("tools", () => {
  const schemaHasMultipleAllOfDescriptions = (schema: unknown): boolean => {
    if (!schema || typeof schema !== "object") return false;
    const record = schema as Record<string, unknown>;
    const allOf = Array.isArray(record.allOf) ? record.allOf : [];
    const descriptionCount = allOf.filter(
      (member) =>
        member !== null &&
        typeof member === "object" &&
        typeof (member as Record<string, unknown>).description === "string",
    ).length;
    return descriptionCount > 1 || Object.values(record).some(schemaHasMultipleAllOfDescriptions);
  };

  it("exports provider-compatible object schemas", () => {
    for (const tool of Object.values(PreviewToolkit.tools)) {
      const schema = Tool.getJsonSchema(tool) as {
        readonly type?: unknown;
        readonly properties?: Readonly<Record<string, unknown>>;
        readonly anyOf?: unknown;
        readonly oneOf?: unknown;
      };
      expect(schema.type, `${tool.name} must export a top-level object schema`).toBe("object");
      expect(schema.anyOf, `${tool.name} must not export a root anyOf`).toBeUndefined();
      expect(schema.oneOf, `${tool.name} must not export a root oneOf`).toBeUndefined();
      if (tool.name === "preview_navigate") {
        expect(schemaHasMultipleAllOfDescriptions(schema)).toBe(false);
      }
      expect(
        schema.properties?.tabId,
        `${tool.name} must allow an explicit collaborative browser tab target`,
      ).toBeDefined();
    }
  });

  it("exports exact object result schemas for preview actions", () => {
    // preview_act answers a select with its chosen values, every other action like preview_wait_for.
    const actionNames = ["preview_wait_for"] as const;
    for (const name of actionNames) {
      // Effect's tool schemas follow the decoder default since rc.113 and leave
      // unmodeled result keys open.
      expect(Tool.getJsonSchemaFromSchema(PreviewToolkit.tools[name].successSchema)).toEqual({
        type: "object",
        properties: { toolIcon: expect.any(Object) },
        additionalProperties: true,
      });
    }
  });
});

describe("handlers", () => {
  describe("normalizePreviewOpenInput", () => {
    it("leaves an unstated visibility for the client preference to decide", () => {
      // Filling `open` in here would outrank `browserAutoShowFloatingPreview`,
      // which is desktop-local and cannot be read from the server.
      expect(normalizePreviewOpenInput({})).toEqual({ reuseExistingTab: true });
    });

    it("preserves an explicit background-only opt-out", () => {
      expect(normalizePreviewOpenInput({ open: false })).toEqual({
        open: false,
        reuseExistingTab: true,
        show: false,
      });
    });

    it("supports show as a legacy alias while preferring open", () => {
      expect(normalizePreviewOpenInput({ show: false })).toEqual({
        open: false,
        reuseExistingTab: true,
        show: false,
      });
      expect(normalizePreviewOpenInput({ open: true, show: false })).toEqual({
        open: true,
        reuseExistingTab: true,
        show: true,
      });
    });
  });

  describe("claimPreviewRecording", () => {
    it.effect("overlapping and repeated claims return the same retained recording", () =>
      Effect.gen(function* () {
        const config = yield* ServerConfig.ServerConfig;
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const uploadedAttachmentId = createPendingAttachmentId(".webm");
        const pendingPath = path.join(config.attachmentsDir, `${uploadedAttachmentId}.webm`);
        yield* fileSystem.makeDirectory(config.attachmentsDir, { recursive: true });
        yield* fileSystem.writeFileString(pendingPath, "video!");
        const response = {
          id: "desktop-recording",
          tabId: "tab-1",
          path: "/desktop/recording.webm",
          mimeType: "video/webm",
          sizeBytes: 6,
          createdAt: "2026-09-07T00:00:00.000Z",
          uploadedAttachmentId,
        };
        const claim = claimPreviewRecording(ThreadId.make("thread-1"), response);
        const [first, second] = yield* Effect.all([claim, claim], { concurrency: "unbounded" });
        expect(first).toEqual(second);
        expect(yield* claim).toEqual(first);
        expect(yield* fileSystem.readFileString(first.path)).toBe("video!");
        expect(yield* fileSystem.exists(pendingPath)).toBe(false);
        const wrongThread = yield* claimPreviewRecording(ThreadId.make("thread-2"), response).pipe(
          Effect.result,
        );
        expect(wrongThread._tag).toBe("Failure");
        const wrongPath = yield* claimPreviewRecording(ThreadId.make("thread-1"), {
          ...response,
          uploadedAttachmentId: `../${uploadedAttachmentId}`,
        }).pipe(Effect.result);
        expect(wrongPath._tag).toBe("Failure");
      }).pipe(
        Effect.provide(
          ServerConfig.layerTest(process.cwd(), { prefix: "t3-preview-recording-" }).pipe(
            Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),
          ),
        ),
      ),
    );

    it.effect.each([6, 5])(
      "claims only a complete uploaded recording (reported bytes: %s)",
      (sizeBytes) =>
        Effect.gen(function* () {
          const config = yield* ServerConfig.ServerConfig;
          const fileSystem = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const uploadedAttachmentId = createPendingAttachmentId(".webm");
          const pendingPath = path.join(config.attachmentsDir, `${uploadedAttachmentId}.webm`);
          yield* fileSystem.makeDirectory(config.attachmentsDir, { recursive: true });
          yield* fileSystem.writeFileString(pendingPath, "video!");
          const response = {
            id: "desktop-recording",
            tabId: "tab-1",
            path: "/desktop/recording.webm",
            mimeType: "video/webm",
            sizeBytes,
            createdAt: "2026-09-07T00:00:00.000Z",
            uploadedAttachmentId,
          };
          const result = yield* claimPreviewRecording(ThreadId.make("thread-1"), response).pipe(
            Effect.result,
          );
          if (sizeBytes === 6) {
            expect(result._tag).toBe("Success");
            if (result._tag !== "Success") return;
            expect(result.success.path).not.toBe(response.path);
            expect(parseThreadSegmentFromAttachmentId(result.success.id)).toBe("thread-1");
            expect(yield* fileSystem.readFileString(result.success.path)).toBe("video!");
            expect(yield* fileSystem.exists(pendingPath)).toBe(false);
          } else {
            expect(result._tag).toBe("Failure");
            if (result._tag !== "Failure") return;
            expect(result.failure._tag).toBe("PreviewAutomationRecordingTransferError");
            expect(yield* fileSystem.exists(pendingPath)).toBe(true);
          }
        }).pipe(
          Effect.provide(
            ServerConfig.layerTest(process.cwd(), { prefix: "t3-preview-recording-" }).pipe(
              Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),
            ),
          ),
        ),
    );

    it.effect("reports an older desktop without returning its inaccessible path", () =>
      Effect.gen(function* () {
        const result = yield* claimPreviewRecording(ThreadId.make("thread-1"), {
          id: "desktop-recording",
          tabId: "tab-1",
          path: "/desktop/recording.webm",
          mimeType: "video/webm",
          sizeBytes: 6,
          createdAt: "2026-09-07T00:00:00.000Z",
        }).pipe(Effect.result);
        expect(result._tag).toBe("Failure");
        if (result._tag !== "Failure") return;
        expect(result.failure._tag).toBe("PreviewAutomationRecordingDesktopUpdateRequiredError");
        expect(result.failure.message).toContain("Update the desktop app");
      }).pipe(
        Effect.provide(
          ServerConfig.layerTest(process.cwd(), { prefix: "t3-preview-recording-" }).pipe(
            Layer.provideMerge(NodeServices.layer),
          ),
        ),
      ),
    );
  });
});
