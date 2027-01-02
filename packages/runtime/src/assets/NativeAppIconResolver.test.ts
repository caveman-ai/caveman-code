// Consolidated test suite: icns.test, NativeAppIconResolver.test
import { expect, it } from "@effect/vitest";
import { describe } from "vitest";
import * as ServerConfig from "../config.ts";
import * as NativeAppIconResolver from "./NativeAppIconResolver.ts";
import { extractIcnsPng } from "./icns.ts";
import * as HostProcess from "@caveman-app/shared/HostProcess";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Sink from "effect/Sink";
import * as Stream from "effect/Stream";
import { ChildProcessSpawner } from "effect/process";

describe("icns", () => {
  function pngHeader(size: number): Uint8Array {
    const png = new Uint8Array(24);
    png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
    new DataView(png.buffer).setUint32(16, size);
    new DataView(png.buffer).setUint32(20, size);
    return png;
  }

  function icns(...entries: ReadonlyArray<readonly [type: string, data: Uint8Array]>): Uint8Array {
    const length = 8 + entries.reduce((total, [, data]) => total + 8 + data.length, 0);
    const bytes = new Uint8Array(length);
    const view = new DataView(bytes.buffer);
    bytes.set(new TextEncoder().encode("icns"));
    view.setUint32(4, length);
    let offset = 8;
    for (const [type, data] of entries) {
      bytes.set(new TextEncoder().encode(type), offset);
      view.setUint32(offset + 4, 8 + data.length);
      bytes.set(data, offset + 8);
      offset += 8 + data.length;
    }
    return bytes;
  }

  const widthOf = (png: Uint8Array | null) =>
    png ? new DataView(png.buffer, png.byteOffset).getUint32(16) : null;

  describe("extractIcnsPng", () => {
    it("picks the smallest PNG that covers the requested size", () => {
      const file = icns(
        ["TOC ", new Uint8Array(16)],
        ["ic09", pngHeader(512)],
        ["icp5", pngHeader(32)],
        ["ic07", pngHeader(128)],
        ["ic08", pngHeader(256)],
      );

      expect(widthOf(extractIcnsPng(file, 96))).toBe(128);
    });

    it("falls back to the largest PNG when none covers the requested size", () => {
      const file = icns(["icp4", pngHeader(16)], ["icp5", pngHeader(32)]);

      expect(widthOf(extractIcnsPng(file, 96))).toBe(32);
    });

    it("returns null for files without a PNG entry or with a foreign header", () => {
      expect(extractIcnsPng(icns(["it32", new Uint8Array(64)]), 96)).toBeNull();
      expect(extractIcnsPng(pngHeader(128), 96)).toBeNull();
    });

    it("stops at an entry whose length runs past the file", () => {
      const file = icns(["ic07", pngHeader(128)], ["ic08", pngHeader(256)]);
      new DataView(file.buffer).setUint32(8 + 8 + 24 + 4, 4096);

      expect(widthOf(extractIcnsPng(file, 200))).toBe(128);
    });
  });
});

describe("NativeAppIconResolver", () => {
  function emptyProcessHandle() {
    return ChildProcessSpawner.makeHandle({
      pid: ChildProcessSpawner.ProcessId(1),
      exitCode: Effect.succeed(ChildProcessSpawner.ExitCode(0)),
      isRunning: Effect.succeed(false),
      kill: () => Effect.void,
      unref: Effect.succeed(Effect.void),
      stdin: Sink.drain,
      stdout: Stream.empty,
      stderr: Stream.empty,
      all: Stream.empty,
      getInputFd: () => Sink.drain,
      getOutputFd: () => Stream.empty,
    });
  }

  describe("resolveNativeAppIcon", () => {
    it.effect("escapes Spotlight wildcards and caches misses", () => {
      const commands: Array<{ readonly command: string; readonly args: ReadonlyArray<string> }> =
        [];
      const spawner = ChildProcessSpawner.make((command) =>
        Effect.sync(() => {
          const input = command as unknown as {
            readonly command: string;
            readonly args: ReadonlyArray<string>;
          };
          commands.push(input);
          return emptyProcessHandle();
        }),
      );
      const layerConfig = ServerConfig.ServerConfig.layerTest(process.cwd(), {
        prefix: "t3-native-app-icon-test-",
      });
      const layerDependencies = Layer.mergeAll(
        layerConfig,
        Layer.succeed(HostProcess.Platform, "darwin"),
        Layer.succeed(ChildProcessSpawner.ChildProcessSpawner, spawner),
      ).pipe(Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)));
      const layerTest = NativeAppIconResolver.layer.pipe(Layer.provide(layerDependencies));
      const app = { _tag: "display-name", displayName: "Review * App" } as const;

      return Effect.gen(function* () {
        const resolver = yield* NativeAppIconResolver.NativeAppIconResolver;
        expect(yield* resolver.resolve(app)).toBeNull();
        expect(yield* resolver.resolve(app)).toBeNull();

        expect(commands).toHaveLength(1);
        expect(commands[0]).toMatchObject({ command: "/usr/bin/mdfind" });
        expect(commands[0]?.args[0]).toContain("Review \\* App");

        for (let index = 0; index < 256; index += 1) {
          expect(
            yield* resolver.resolve({
              _tag: "display-name",
              displayName: `Missing Review App ${index}`,
            }),
          ).toBeNull();
        }
        expect(commands).toHaveLength(257);
        expect(yield* resolver.resolve(app)).toBeNull();
        expect(commands).toHaveLength(258);
      }).pipe(Effect.provide(layerTest));
    });
  });
});
