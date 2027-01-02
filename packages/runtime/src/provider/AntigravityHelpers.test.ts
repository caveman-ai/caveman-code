// Consolidated test suite: antigravityCallback.test, AntigravitySessionFiles.test
import { assert, expect, it } from "@effect/vitest";
import { describe } from "vitest";
import { retireAntigravityRuntimeTempDirs } from "./acp/AntigravitySessionFiles.ts";
import { validateAntigravityCallbackUrl } from "./antigravityCallback.ts";
import { ProviderInstanceId } from "@caveman-app/protocol";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as PlatformError from "effect/PlatformError";

describe("antigravityCallback", () => {
  const instanceId = ProviderInstanceId.make("antigravity-callback-test");
  const pending = { redirectUri: "http://127.0.0.1:51234/", state: "owned-state" };

  it.effect("accepts the exact owned Google callback and an explicit Google denial", () =>
    Effect.gen(function* () {
      for (const response of ["code=example-code", "error=access_denied"]) {
        const callback = `http://127.0.0.1:51234/?state=owned-state&${response}&iss=https%3A%2F%2Faccounts.google.com`;
        const parsed = yield* validateAntigravityCallbackUrl(instanceId, pending, callback);
        assert.equal(parsed.toString(), callback);
      }
    }),
  );

  it.effect("rejects different targets, credentials, fragments, and duplicate OAuth fields", () =>
    Effect.gen(function* () {
      const callbacks = [
        "https://127.0.0.1:51234/?state=owned-state&code=x",
        "http://localhost:51234/?state=owned-state&code=x",
        "http://127.0.0.2:51234/?state=owned-state&code=x",
        "http://127.0.0.1:51235/?state=owned-state&code=x",
        "http://127.0.0.1:51234/other?state=owned-state&code=x",
        "http://user:password@127.0.0.1:51234/?state=owned-state&code=x",
        "http://127.0.0.1:51234/?state=owned-state&code=x#fragment",
        "http://127.0.0.1:51234/?state=wrong-state&code=x",
        "http://127.0.0.1:51234/?state=owned-state&state=owned-state&code=x",
        "http://127.0.0.1:51234/?state=owned-state&code=x&code=y",
        "http://127.0.0.1:51234/?state=owned-state&code=x&error=access_denied",
        "http://127.0.0.1:51234/?state=owned-state&error=access_denied&error=other",
        "http://127.0.0.1:51234/?state=owned-state&code=",
        "http://127.0.0.1:51234/?state=owned-state&iss=https%3A%2F%2Faccounts.google.com",
        "http://127.0.0.1:51234/?state=owned-state&code=x&iss=https%3A%2F%2Fexample.com",
        "http://127.0.0.1:51234/?state=owned-state&code=x&iss=https%3A%2F%2Faccounts.google.com&iss=https%3A%2F%2Faccounts.google.com",
      ];
      for (const callback of callbacks) {
        const result = yield* validateAntigravityCallbackUrl(instanceId, pending, callback).pipe(
          Effect.exit,
        );
        assert.isTrue(Exit.isFailure(result), callback);
      }
    }),
  );
});

describe("AntigravitySessionFiles", () => {
  it.layer(NodeServices.layer)("retireAntigravityRuntimeTempDirs", (it) => {
    it.effect("moves leftovers aside at once and deletes them, plus older retirees, later", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const parent = yield* fs.makeTempDirectoryScoped();
        const runtimeTemp = path.join(parent, "abc123");
        const orphan = path.join(runtimeTemp, "run-orphan", "_MEI123");
        yield* fs.makeDirectory(orphan, { recursive: true });
        yield* fs.writeFileString(path.join(orphan, "payload.bin"), "stale");
        yield* fs.makeDirectory(path.join(parent, "abc123.old-unfinished", "runtime"), {
          recursive: true,
        });
        yield* fs.makeDirectory(path.join(parent, "other-instance"));

        const removeRetired = yield* retireAntigravityRuntimeTempDirs(runtimeTemp);
        expect(yield* fs.exists(runtimeTemp)).toBe(false);
        const retired = (yield* fs.readDirectory(parent)).filter((entry) =>
          entry.startsWith("abc123.old-"),
        );
        expect(retired).toHaveLength(2);

        yield* removeRetired;
        expect((yield* fs.readDirectory(parent)).toSorted()).toEqual(["other-instance"]);
      }).pipe(Effect.scoped),
    );

    it.effect(
      "deletes leftovers inline when they cannot be moved aside, such as on a full disk",
      () =>
        Effect.gen(function* () {
          const removed: Array<string> = [];
          const fs = FileSystem.makeNoop({
            exists: () => Effect.succeed(true),
            makeTempDirectory: () =>
              Effect.fail(
                PlatformError.systemError({
                  _tag: "Unknown",
                  module: "FileSystem",
                  method: "makeTempDirectory",
                  description: "ENOSPC",
                }),
              ),
            remove: (path) => Effect.sync(() => void removed.push(path)),
            readDirectory: () => Effect.succeed([]),
          });

          const removeRetired = yield* retireAntigravityRuntimeTempDirs(
            "/state/antigravity-tmp/abc123",
          ).pipe(Effect.provideService(FileSystem.FileSystem, fs));
          yield* removeRetired;
          expect(removed).toEqual(["/state/antigravity-tmp/abc123"]);
        }),
    );
  });
});
