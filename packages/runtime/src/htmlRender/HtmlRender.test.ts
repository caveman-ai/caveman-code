// Ported from T3 Code (MIT), apps/server/src/htmlRender/HtmlRender.test.ts @ ab3a3cd1.
// @effect-diagnostics nodeBuiltinImport:off - plain local servers stand in for LAN services.
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, expect, it } from "@effect/vitest";
import { EnvironmentId, ProviderInstanceId, ThreadId } from "@caveman-app/protocol";
import * as McpProviderSessions from "@caveman-app/engine-core/server/McpProviderSessions";
import * as HostProcess from "@caveman-app/shared/HostProcess";
import {
  HTML_RENDER_MEASURE_FONTS,
  HTML_RENDER_MEASURE_WIDTHS,
  HTML_RENDER_DECK_TOKENS,
  htmlRenderTheme,
} from "@caveman-app/shared/htmlRender";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Base64 from "effect/encoding/Base64";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as NodeDgram from "node:dgram";
import * as NodeHttp from "node:http";
import * as NodeURL from "node:url";

import { resolveAttachmentPathById } from "../attachmentStore.ts";
import * as ServerConfig from "../config.ts";
import * as HtmlRender from "./HtmlRender.ts";
import { HtmlRenderBrowserError } from "./headlessChrome.ts";
import * as PreviewBrowser from "../preview/PreviewBrowser.ts";
import * as PreviewBrowserHost from "../preview/PreviewBrowserHost.ts";

// Real-browser tests run only when this names a chrome-headless-shell, for
// example one T3 installed under <T3 home>/tools/chrome-headless-shell.
const TEST_BROWSER_ENV = "CAVEMAN_CODE_TEST_HEADLESS_SHELL";

const layerHtmlRender = (
  executable?: string,
  installed: Effect.Effect<Option.Option<string>> = Effect.succeed(
    Option.fromUndefinedOr(executable),
  ),
) =>
  HtmlRender.layer.pipe(
    Layer.provide(
      Layer.succeed(
        PreviewBrowser.PreviewBrowser,
        PreviewBrowser.PreviewBrowser.of({
          executable:
            executable === undefined
              ? Effect.die("This test has no preview browser.")
              : Effect.succeed(executable),
          installed,
        }),
      ),
    ),
    Layer.provideMerge(McpProviderSessions.layer),
    Layer.provideMerge(ServerConfig.layerTest(process.cwd(), { prefix: "t3-html-render-" })),
    Layer.provideMerge(NodeServices.layer),
  );
const layerTest = layerHtmlRender();

const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/**
 * A stand-in browser that reads the renderer's first command off its debugging pipe,
 * then runs `exit`. Reading it first keeps the pipe from resetting.
 */
const exitingBrowser = (exit: string) =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const directory = yield* fileSystem.makeTempDirectoryScoped({ prefix: "t3-exiting-browser-" });
    const executable = path.join(directory, "chrome-headless-shell");
    yield* fileSystem.writeFileString(
      executable,
      [
        `#!${process.execPath}`,
        `new (process.getBuiltinModule("node:net").Socket)({ fd: 3 }).on("data", (chunk) => { if (chunk.includes(0)) { ${exit} } });`,
      ].join("\n"),
    );
    yield* fileSystem.chmod(executable, 0o755);
    return executable;
  });

const previewError = (executable: string) =>
  Effect.gen(function* () {
    const htmlRender = yield* HtmlRender.HtmlRender;
    return yield* htmlRender.preview({ html: "<p>x</p>" }).pipe(Effect.flip);
  }).pipe(Effect.provide(layerHtmlRender(executable)));

describe("HtmlRender", () => {
  it.effect("inlines local images by absolute path and leaves URLs and relative paths alone", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const htmlRender = yield* HtmlRender.HtmlRender;
      const directory = yield* fileSystem.makeTempDirectoryScoped({ prefix: "t3-html-images-" });
      const png = path.join(directory, "shot.png");
      const svg = path.join(directory, "logo.svg");
      yield* fileSystem.writeFile(png, PNG_BYTES);
      yield* fileSystem.writeFileString(svg, "<svg/>");
      const kept = [
        "https://example.com/a.png",
        "//cdn.example.com/b.png",
        "./c.png",
        "data:image/png;base64,AAAA",
      ];

      const prepared = yield* htmlRender.prepare(
        [
          "<!doctype html><html><head><title>Shots</title></head><body>",
          `<img src="${png}"><div style="background:url(${svg})"></div>`,
          `<script>const shots = ['${png}', \`${svg}\`];</script>`,
          ...kept.map((src) => `<img src="${src}">`),
          "</body></html>",
        ].join(""),
      );

      const pngUri = `data:image/png;base64,${Base64.encode(PNG_BYTES)}`;
      const svgUri = `data:image/svg+xml;base64,${Base64.encode("<svg/>")}`;
      expect(prepared).toContain(`<img src="${pngUri}">`);
      expect(prepared).toContain(`url(${svgUri})`);
      expect(prepared).toContain(`['${pngUri}', \`${svgUri}\`]`);
      expect(prepared).not.toContain(directory);
      for (const src of kept) expect(prepared).toContain(`<img src="${src}">`);
      // The theme bootstrap opens the head, ahead of the page's own markup.
      expect(prepared.indexOf("<head>")).toBeLessThan(prepared.indexOf('<style id="t3-theme">'));
      expect(prepared.indexOf('<style id="t3-theme">')).toBeLessThan(prepared.indexOf("<title>"));
    }).pipe(Effect.provide(layerTest)),
  );

  it.effect("inlines an SVG behind processing instructions and a doctype subset", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const htmlRender = yield* HtmlRender.HtmlRender;
      const directory = yield* fileSystem.makeTempDirectoryScoped({ prefix: "t3-html-images-" });
      const svg = path.join(directory, "styled.svg");
      const source = [
        '<?xml version="1.0"?>',
        '<?xml-stylesheet href="theme.css"?>',
        '<!DOCTYPE svg [ <!ENTITY fill "red"> ]>',
        '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"/>',
      ].join("\n");
      yield* fileSystem.writeFileString(svg, source);

      const prepared = yield* htmlRender.prepare(`<img src="${svg}">`);

      expect(prepared).toContain(`data:image/svg+xml;base64,${Base64.encode(source)}`);
    }).pipe(Effect.provide(layerTest)),
  );

  it.effect("lists every local image it cannot read", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const htmlRender = yield* HtmlRender.HtmlRender;
      const directory = yield* fileSystem.makeTempDirectoryScoped({ prefix: "t3-html-images-" });
      const folder = path.join(directory, "folder.png");
      yield* fileSystem.makeDirectory(folder);
      const missing = path.join(directory, "missing.jpg");
      // Named like an image, but a symlink or renamed file must not carry other data.
      const secret = path.join(directory, "secret.png");
      yield* fileSystem.writeFileString(secret, "API_KEY=abc123");
      const report = path.join(directory, "report.svg");
      yield* fileSystem.writeFileString(report, "<!doctype html><body><svg></svg>API_KEY=abc123");
      // An <svg> inside a quoted entity, and a prolog shaped to stall a backtracking matcher.
      const config = path.join(directory, "config.svg");
      yield* fileSystem.writeFileString(
        config,
        '<!DOCTYPE config [<!ENTITY a "a"><!ENTITY b "]><svg/>">]><config>API_KEY=abc123</config>',
      );
      const stalling = path.join(directory, "stalling.svg");
      yield* fileSystem.writeFileString(stalling, `${"<?p?>".repeat(40)}<config><svg/></config>`);
      const unclosed = path.join(directory, "unclosed.svg");
      yield* fileSystem.writeFileString(unclosed, '<!DOCTYPE svg [<!ENTITY a "x><svg/>');
      // Roots named SVG or svgé are other elements.
      const upper = path.join(directory, "upper.svg");
      yield* fileSystem.writeFileString(upper, "<SVG/>API_KEY=abc123");
      const longer = path.join(directory, "longer.svg");
      yield* fileSystem.writeFileString(longer, "<svg\u00e9/>API_KEY=abc123");

      const error = yield* htmlRender
        .prepare(
          `<img src="${missing}"><img src='${folder}'><img src="C:\\nope\\shot.webp"><img src="${secret}"><img src="${report}"><img src="${config}"><img src="${stalling}"><img src="${unclosed}"><img src="${upper}"><img src="${longer}">`,
        )
        .pipe(Effect.flip);

      expect(error).toBeInstanceOf(HtmlRender.HtmlRenderImagesNotFoundError);
      expect(error._tag === "HtmlRenderImagesNotFoundError" && error.paths).toEqual([
        missing,
        folder,
        "C:\\nope\\shot.webp",
        secret,
        report,
        config,
        stalling,
        unclosed,
        upper,
        longer,
      ]);
    }).pipe(Effect.provide(layerTest)),
  );

  it.effect("publishes the prepared page as an html thread attachment", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const config = yield* ServerConfig.ServerConfig;
      const htmlRender = yield* HtmlRender.HtmlRender;
      const mcpSessions = yield* McpProviderSessions.McpProviderSessions;
      const threadId = ThreadId.make("thread-html-render");
      const session = {
        environmentId: EnvironmentId.make("html-render-environment"),
        threadId,
        providerSessionId: "first-credential",
        providerInstanceId: ProviderInstanceId.make("claude"),
        endpoint: "http://localhost:8311/mcp",
        authorizationHeader: "Bearer first-token",
        browserToolsAvailable: false,
      };
      yield* mcpSessions.set(session);

      const reference = yield* htmlRender.publish({
        threadId,
        html: `<p>Quarterly revenue</p>${" ".repeat(8_000)}`,
        title: "  Revenue  ",
        height: 9_000,
      });

      // Without an installed preview browser the page publishes unmeasured.
      expect(reference).toEqual({
        attachmentId: expect.any(String),
        title: "Revenue",
        height: 2_000,
      });
      const stored = resolveAttachmentPathById({
        attachmentsDir: config.attachmentsDir,
        attachmentId: reference.attachmentId,
      });
      expect(stored?.endsWith(".html")).toBe(true);
      const html = yield* fileSystem.readFileString(stored ?? "");
      expect(html).toContain('<style id="t3-theme">');
      expect(html).toContain("<p>Quarterly revenue</p>");
      // Antigravity reports the call without its result, so the thread's
      // provider session keeps the page for one call with these arguments.
      const page = {
        html: `<p>Quarterly revenue</p>${" ".repeat(8_000)}`,
        title: "  Revenue  ",
        height: 9_000,
      };
      expect(
        yield* mcpSessions.takeHtmlRender(threadId, {
          ...page,
          html: page.html.replace("revenue", "expense"),
        }),
      ).toBe(undefined);
      expect(yield* mcpSessions.takeHtmlRender(threadId, page)).toEqual(reference);
      expect(yield* mcpSessions.takeHtmlRender(threadId, page)).toBe(undefined);
      const reused = yield* htmlRender.publish({ threadId, ...page });
      yield* mcpSessions.set({ ...session, browserToolsAvailable: true });
      expect(yield* mcpSessions.takeHtmlRender(threadId, page)).toEqual(reused);

      yield* htmlRender.publish({ threadId, ...page });
      yield* mcpSessions.set({
        ...session,
        providerSessionId: "replacement-credential",
        providerInstanceId: ProviderInstanceId.make("antigravity"),
        authorizationHeader: "Bearer replacement-token",
      });
      const replacement = yield* htmlRender.publish({ threadId, ...page });
      expect(yield* mcpSessions.takeHtmlRender(threadId, page)).toEqual(replacement);
      expect(yield* mcpSessions.takeHtmlRender(threadId, page)).toBe(undefined);
      // Clearing the thread's MCP session drops the pages it kept.
      yield* htmlRender.publish({ threadId, ...page });
      yield* mcpSessions.clear(threadId);
      expect(yield* mcpSessions.takeHtmlRender(threadId, page)).toBe(undefined);
    }).pipe(Effect.provide(layerTest)),
  );

  it.effect("removes the page when publishing is interrupted", () =>
    Effect.gen(function* () {
      const threadId = ThreadId.make("thread-html-cancel");
      const page = { html: "<p>x</p>", title: "X", height: 200 };
      const measuring = yield* Deferred.make<void>();
      yield* Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const config = yield* ServerConfig.ServerConfig;
        const htmlRender = yield* HtmlRender.HtmlRender;
        const mcpSessions = yield* McpProviderSessions.McpProviderSessions;
        const storedPages = fileSystem
          .readDirectory(config.attachmentsDir, { recursive: true })
          .pipe(Effect.map((names) => names.filter((name) => name.endsWith(".html"))));

        const publishing = yield* htmlRender.publish({ threadId, ...page }).pipe(Effect.forkChild);
        yield* Deferred.await(measuring);
        expect(yield* storedPages).toHaveLength(1);
        yield* Fiber.interrupt(publishing);
        expect(yield* storedPages).toEqual([]);
        expect(yield* mcpSessions.takeHtmlRender(threadId, page)).toBe(undefined);
      }).pipe(
        Effect.provide(
          layerHtmlRender(
            undefined,
            Deferred.succeed(measuring, undefined).pipe(Effect.andThen(Effect.never)),
          ),
        ),
      );
    }),
  );

  describe.skipIf(HostProcess.Platform.defaultValue() === "win32")(
    "when the browser exits before rendering",
    () => {
      it.live("reports its exit code and keeps what it printed out of the message", () =>
        Effect.gen(function* () {
          const executable = yield* exitingBrowser(
            `process.stderr.write("[WARNING:bus.cc] Failed to connect to the bus\\n[FATAL:shared_memory.cc] Check failed: /dev/shm is not writable\\n"); process.exit(3);`,
          );

          const error = yield* previewError(executable);

          expect(error.message).toBe(
            "Headless Chrome could not render the page: the browser exited unexpectedly (exit code 3).",
          );
        }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
      );

      it.live("reports the signal that ended it", () =>
        Effect.gen(function* () {
          const executable = yield* exitingBrowser(`process.kill(process.pid, "SIGKILL");`);

          const error = yield* previewError(executable);

          expect(error.message).toBe(
            "Headless Chrome could not render the page: the browser exited unexpectedly (signal SIGKILL).",
          );
        }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
      );
    },
  );

  // Windows reports ENOENT asynchronously for this path instead of throwing ENOTDIR.
  describe.skipIf(HostProcess.Platform.defaultValue() === "win32")(
    "when the browser spawn throws synchronously",
    () => {
      it.live("reports a typed preview error", () =>
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const file = yield* fileSystem.makeTempFileScoped({ prefix: "t3-browser-spawn-" });
          const outcome = yield* HtmlRender.HtmlRender.use((htmlRender) =>
            htmlRender.preview({ html: "<p>x</p>" }).pipe(Effect.flip),
          ).pipe(
            Effect.provide(layerHtmlRender(path.join(file, "chrome-headless-shell"))),
            Effect.exit,
          );
          assert(Exit.isSuccess(outcome), "Expected a typed preview error.");
          const error = outcome.value;
          expect(error).toBeInstanceOf(HtmlRenderBrowserError);
          expect(error.message).toBe(
            "Headless Chrome could not render the page: the browser could not be started.",
          );
          expect(error).toMatchObject({ cause: { code: "ENOTDIR" } });
        }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
      );
    },
  );

  // The fake browser is a shebang script, which Windows cannot execute.
  describe.skipIf(HostProcess.Platform.defaultValue() === "win32")(
    "when the browser cannot be signalled",
    () => {
      // A browser the runtime cannot signal, as under AppArmor in an LXC container, must still exit.
      it.live("asks the browser to close when the preview finishes instead of signalling it", () =>
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const directory = yield* fileSystem.makeTempDirectoryScoped({
            prefix: "caveman-fake-browser-",
          });
          const executable = path.join(directory, "chrome-headless-shell");
          const exitRecord = path.join(directory, "exited");
          yield* fileSystem.writeFileString(
            executable,
            `#!${process.execPath}
const fs = require("node:fs");
process.on("SIGTERM", () => {});
const quit = () => { fs.writeFileSync(${JSON.stringify(exitRecord)}, "asked to close"); process.exit(0); };
const reply = (message) => fs.writeSync(4, JSON.stringify(message) + "\\0");
const results = {
  "Target.createTarget": { targetId: "page" },
  "Target.attachToTarget": { sessionId: "session" },
  "Runtime.evaluate": { result: { value: 100 } },
  "Page.captureScreenshot": { data: "iVBORw0KGgo=" },
};
let buffered = "";
fs.createReadStream(null, { fd: 3 }).on("end", quit).on("data", (chunk) => {
  const messages = (buffered + chunk).split("\\0");
  buffered = messages.pop();
  for (const { id, method, sessionId } of messages.map((raw) => JSON.parse(raw))) {
    if (method === "Browser.close") quit();
    reply({ id, sessionId, result: results[method] ?? {} });
    if (method === "Page.navigate") {
      const value = "x" + "\u{1F600}".repeat(300);
      const params = { type: "log", args: [{ type: "string", value }] };
      reply({ sessionId, method: "Runtime.consoleAPICalled", params });
      reply({ sessionId, method: "Page.loadEventFired", params: {} });
    }
  }
});
`,
            { mode: 0o755 },
          );

          const preview = yield* HtmlRender.HtmlRender.use((htmlRender) =>
            htmlRender.preview({ html: "<p>x</p>" }),
          ).pipe(Effect.provide(layerHtmlRender(executable)));
          const logged = preview.consoleMessages[0]?.text ?? "";
          expect(logged.isWellFormed()).toBe(true);
          expect(logged).toHaveLength(500);

          const exitedBy = yield* fileSystem.readFileString(exitRecord).pipe(Effect.option);
          expect(Option.getOrElse(exitedBy, () => "killed by a signal")).toBe("asked to close");
        }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
      );

      it.live("names this runtime's home in the browser setup command", () =>
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const directory = yield* fileSystem.makeTempDirectoryScoped({
            prefix: "caveman-fake-browser-",
          });
          const executable = path.join(directory, "chrome-headless-shell");
          yield* fileSystem.writeFileString(
            executable,
            `#!${process.execPath}\nprocess.stderr.write(${JSON.stringify(PreviewBrowserHost.NO_SANDBOX_SIGNATURE)});\nprocess.exit(1);\n`,
            { mode: 0o755 },
          );

          const { error, baseDir } = yield* Effect.gen(function* () {
            const { baseDir } = yield* ServerConfig.ServerConfig;
            const htmlRender = yield* HtmlRender.HtmlRender;
            const error = yield* htmlRender.preview({ html: "<p>x</p>" }).pipe(Effect.flip);
            return { error, baseDir };
          }).pipe(
            Effect.provide(layerHtmlRender(executable)),
            Effect.provideService(HostProcess.UserId, 1000),
          );
          expect(error).toBeInstanceOf(PreviewBrowserHost.PreviewBrowserSandboxError);
          expect(error.message).toContain(`browser setup --base-dir ${baseDir}`);
        }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
      );
    },
  );

  it.live("matches preview media queries and text colors to the requested appearance", (ctx) =>
    Effect.gen(function* () {
      const executable = (yield* HostProcess.Environment)[TEST_BROWSER_ENV];
      if (!executable) return ctx.skip(`Set ${TEST_BROWSER_ENV} to run this test.`);
      yield* Effect.gen(function* () {
        const htmlRender = yield* HtmlRender.HtmlRender;
        for (const appearance of [undefined, "dark", "light"] as const) {
          const preview = yield* htmlRender.preview({
            appearance,
            html: [
              "<style>h1{color:#18181b}@media(prefers-color-scheme:dark){h1{color:#fafafa}}</style>",
              "<h1>The moon garden opens at dusk</h1>",
              '<script>console.log(matchMedia("(prefers-color-scheme:dark)").matches,',
              'getComputedStyle(document.querySelector("h1")).color);</script>',
            ].join(""),
          });
          expect(preview.consoleMessages).toContainEqual({
            level: "log",
            text: appearance === "light" ? "false rgb(24, 24, 27)" : "true rgb(250, 250, 250)",
          });
        }
      }).pipe(Effect.provide(layerHtmlRender(executable)));
    }),
  );

  it.live(
    "screenshots the page in headless Chrome with the requested theme and every console level",
    (ctx) =>
      Effect.gen(function* () {
        const executable = (yield* HostProcess.Environment)[TEST_BROWSER_ENV];
        if (!executable) return ctx.skip(`Set ${TEST_BROWSER_ENV} to run this test.`);
        yield* Effect.gen(function* () {
          const htmlRender = yield* HtmlRender.HtmlRender;
          const preview = yield* htmlRender.preview({
            html: [
              '<!doctype html><html><head></head><body><div id="page" tabindex="0" style="height:300px;background:var(--accent)"></div>',
              '<img src="/nonexistent/t3-missing.png" hidden>',
              "<script>",
              "const root = getComputedStyle(document.documentElement);",
              'const page = document.getElementById("page"); page.focus();',
              'const focus = getComputedStyle(page); console.log("focus", focus.outlineWidth, focus.outlineOffset, page.getBoundingClientRect().width, document.documentElement.scrollWidth);',
              'console.log("ready", 3); console.info(root.getPropertyValue("--font-sans"));',
              'console.warn(root.getPropertyValue("--background")); console.error("boom");',
              "</script>",
              '<script>throw new Error("broken chart");</script>',
              "</body></html>",
            ].join(""),
            width: 400,
            appearance: "dark",
          });

          const png = Buffer.from(preview.png, "base64");
          expect(png.readUInt32BE(0)).toBe(0x89504e47);
          expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([400, 300]);
          expect(preview).toMatchObject({
            width: 400,
            contentHeight: 300,
            capturedHeight: 300,
            missingImages: ["/nonexistent/t3-missing.png"],
          });
          // Only the theme fragment sets --background, so the dark value proves it applied.
          expect(preview.consoleMessages).toEqual(
            expect.arrayContaining([
              { level: "log", text: "ready 3" },
              { level: "log", text: "focus 2px -2px 400 400" },
              { level: "info", text: HTML_RENDER_MEASURE_FONTS.sans },
              {
                level: "warning",
                text: htmlRenderTheme(HTML_RENDER_DECK_TOKENS.dark, "dark").variables[
                  "--background"
                ],
              },
              { level: "error", text: "boom" },
              {
                level: "error",
                text: expect.stringMatching(/^Error: broken chart\n\s+at page\.html:1:\d+$/),
              },
            ]),
          );
        }).pipe(Effect.provide(layerHtmlRender(executable)));
      }),
    30_000,
  );

  it.live(
    "keeps every local file but the page itself out of the browser",
    (ctx) =>
      Effect.gen(function* () {
        const executable = (yield* HostProcess.Environment)[TEST_BROWSER_ENV];
        if (!executable) return ctx.skip(`Set ${TEST_BROWSER_ENV} to run this test.`);
        yield* Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const htmlRender = yield* HtmlRender.HtmlRender;
          const directory = yield* fileSystem.makeTempDirectoryScoped({ prefix: "t3-html-files-" });
          const secret = path.join(directory, "secret.js");
          yield* fileSystem.writeFileString(secret, 'window.secret = "abc123";');
          const secretUrl = NodeURL.pathToFileURL(secret).href;

          const preview = yield* htmlRender.preview({
            html: [
              `<script src="${secretUrl}"></script>`,
              `<iframe src="${secretUrl}" onload="console.log('frame loaded')"></iframe>`,
              '<script>addEventListener("load", () => console.log("secret:", window.secret ?? "none"));</script>',
            ].join(""),
          });

          const texts = preview.consoleMessages.map((message) => message.text);
          expect(texts).toContain("secret: none");
          expect(texts.join(" ")).not.toContain("abc123");
        }).pipe(Effect.scoped, Effect.provide(layerHtmlRender(executable)));
      }),
    30_000,
  );

  it.live(
    "keeps the page off this machine's local network",
    (ctx) =>
      Effect.gen(function* () {
        const executable = (yield* HostProcess.Environment)[TEST_BROWSER_ENV];
        if (!executable) return ctx.skip(`Set ${TEST_BROWSER_ENV} to run this test.`);
        // The page's connections go through a proxy that only reaches public
        // addresses, and WebRTC is gone. Each line below is a way out that
        // Chrome's own Local Network Access does not stop on its own.
        const requests: Array<string> = [];
        const server = yield* Effect.acquireRelease(
          Effect.callback<NodeHttp.Server>((resume) => {
            const listening = NodeHttp.createServer((request, response) => {
              requests.push(`${request.url} ${request.headers["sec-purpose"] ?? ""}`);
              response.end("<p>LOCAL</p>");
            });
            listening.listen(0, "127.0.0.1", () => resume(Effect.succeed(listening)));
          }),
          (listening) =>
            Effect.callback<void>((resume) => {
              listening.close(() => resume(Effect.void));
            }),
        );
        const datagrams: Array<string> = [];
        const udp = yield* Effect.acquireRelease(
          Effect.callback<NodeDgram.Socket>((resume) => {
            const socket = NodeDgram.createSocket("udp4");
            socket.on("message", (message) => datagrams.push(message.toString("hex")));
            socket.bind(0, "127.0.0.1", () => resume(Effect.succeed(socket)));
          }),
          (socket) =>
            Effect.callback<void>((resume) => {
              socket.close(() => resume(Effect.void));
            }),
        );
        const address = server.address();
        const origin = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;
        const stun = `stun:127.0.0.1:${udp.address().port}`;
        yield* Effect.gen(function* () {
          const htmlRender = yield* HtmlRender.HtmlRender;
          yield* htmlRender.preview({
            html: [
              `<img src="${origin}/x.png"><iframe src="${origin}/"></iframe>`,
              `<script type="speculationrules">{"prefetch":[{"source":"list","urls":["${origin}/prefetch"]}]}</script>`,
              `<script>fetch("${origin}/").catch(() => {}); new WebSocket("ws${origin.slice(4)}/socket");`,
              `try { const peer = new RTCPeerConnection({ iceServers: [{ urls: "${stun}" }] });`,
              `peer.createDataChannel("x"); peer.createOffer().then((offer) => peer.setLocalDescription(offer));`,
              `} catch {}`,
              `window.open("${origin}/popup"); location.href = "${origin}/navigate";</script>`,
            ].join(""),
          });
        }).pipe(Effect.provide(layerHtmlRender(executable)));
        expect(requests).toEqual([]);
        expect(datagrams).toEqual([]);
      }).pipe(Effect.scoped),
    30_000,
  );

  it.live(
    "measures a published page at every client width with a fresh load each",
    (ctx) =>
      Effect.gen(function* () {
        const executable = (yield* HostProcess.Environment)[TEST_BROWSER_ENV];
        if (!executable) return ctx.skip(`Set ${TEST_BROWSER_ENV} to run this test.`);
        yield* Effect.gen(function* () {
          const htmlRender = yield* HtmlRender.HtmlRender;
          // Like a D3 chart, the page sizes itself from the width once, at load.
          const reference = yield* htmlRender.publish({
            threadId: ThreadId.make("thread-html-measure"),
            html: '<div id="chart"></div><script>document.getElementById("chart").style.height = innerWidth / 2 + "px";</script>',
            title: "Chart",
            height: 600,
          });

          expect(reference.heights).toEqual(
            HTML_RENDER_MEASURE_WIDTHS.map((width) => [width, Math.ceil(width / 2)]),
          );
        }).pipe(Effect.provide(layerHtmlRender(executable)));
      }),
    30_000,
  );
});
