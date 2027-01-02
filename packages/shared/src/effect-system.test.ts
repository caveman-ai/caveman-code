import * as Effect from "effect/Effect";
import * as HostProcess from "./HostProcess.ts";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import * as HttpObservability from "./httpObservability.ts";
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Stream from "effect/Stream";
import * as Tracer from "effect/Tracer";
import { AGENT_OOM_SCORE_ADJ, agentScopeCommand } from "./AgentScope.ts";
import { compareDateTimeStrings } from "./dateTime.ts";
import { resolveGitWorktreePath, resolveWorktreeT3Home } from "./devHome.ts";
import { faviconUrlForOrigin, toolActivityFaviconUrl } from "./favicon.ts";
import { responsePayloads } from "./mcpResponsePayloads.ts";
import { assert, describe, expect, it } from "@effect/vitest";

describe("AgentScope", () => {
  // Ported from T3 Code (MIT), packages/shared/src/AgentScope.test.ts @ ab3a3cd1.
  // @effect-diagnostics nodeBuiltinImport:off

  describe.skipIf(HostProcess.Platform.defaultValue() !== "linux")("agentScopeCommand", () => {
    it("raises the OOM score and execs the command with its arguments in the same process", () => {
      const launch = agentScopeCommand({
        command: "/bin/sh",
        args: [
          "-c",
          'printf "%s\\n" "$$" "$(cat /proc/self/oom_score_adj)" "$@"',
          "agent",
          "a b",
          "$HOME",
        ],
      });
      const child = NodeChildProcess.spawnSync(launch.command, [...launch.args], {
        encoding: "utf8",
      });
      const [pid, score, ...args] = child.stdout.trimEnd().split("\n");
      // The command runs as the spawned process, so signals and PIDs still reach it.
      expect(Number(pid)).toBe(child.pid);
      expect(Number(score)).toBe(AGENT_OOM_SCORE_ADJ);
      expect(args).toEqual(["a b", "$HOME"]);
    });
  });
});

describe("dateTime", () => {
  // Ported from T3 Code (MIT), packages/shared/src/dateTime.test.ts @ ab3a3cd1.

  describe("compareDateTimeStrings", () => {
    it("compares valid date-time strings by absolute time", () => {
      expect(
        compareDateTimeStrings("2026-09-01T12:00:00.000Z", "2026-09-01T05:00:00.000-07:00"),
      ).toBe(0);
      expect(
        compareDateTimeStrings("2026-09-01T12:00:01.000Z", "2026-09-01T12:00:00.000Z"),
      ).toBeGreaterThan(0);
    });

    it.each([
      ["2024-02-29T12:00:00Z", "2024-02-29T17:30:00+05:30"],
      ["2000-02-29T00:00:00.100Z", "2000-02-28T20:30:00.1-03:30"],
      ["0000-01-01T00:00:00.000Z", "+000000-01-01T00:00:00.000+00:00"],
      ["+010000-01-01T00:00:00.000Z", "9999-12-31T23:00:00.000-01:00"],
      ["2026-09-01T24:00:00Z", "2026-09-02T00:00:00Z"],
      ["2026-09-01T24:00:00.0000Z", "2026-09-02T00:00:00.000Z"],
      ["2024-02-29T24:00:00+05:30", "2024-03-01T00:00:00+05:30"],
      ["2026-12-31T24:00:00-07:00", "2027-01-01T07:00:00Z"],
      ["2026-09-01T12:00Z", "2026-09-01T12:00:00.000Z"],
      ["2026-09-01T05:00-07:00", "2026-09-01T12:00:00Z"],
      ["2026-09-01T24:00Z", "2026-09-02T00:00:00Z"],
      ["2026-09-01T24:00+05:30", "2026-09-02T00:00:00+05:30"],
    ])("preserves equal ISO instants %s and %s", (left, right) => {
      expect(compareDateTimeStrings(left, right)).toBe(0);
    });

    it("sorts malformed values before valid values", () => {
      expect(compareDateTimeStrings("invalid", "2026-09-01T12:00:00.000Z")).toBeLessThan(0);
      expect(compareDateTimeStrings("2026-09-01T12:00:00.000Z", "invalid")).toBeGreaterThan(0);
    });

    it.each([
      "2014-02-30",
      "2014-03-02",
      "2014-03-02T00:00:00",
      "2014-03-02T00:00:00.000",
      "03/02/2014",
      "March 2, 2014",
      "Sun, 02 Mar 2014 00:00:00 GMT",
      "2014-03-02T00:00:00.000Z\n",
      "2014-02-30T00:00:00.000Z",
      "1900-02-29T00:00:00.000-07:00",
      "2024-04-31T00:00:00.000+05:30",
      "2024-03-02T12:00:00.000+24:00",
      "2026-09-01T24:01:00Z",
      "2026-09-01T24:00:01Z",
      "2026-09-01T24:00:00.0001Z",
      "2026-09-01T24:01Z",
      "2026-09-01T25:00Z",
    ])("treats %s as malformed without native date guessing", (malformed) => {
      const valid = "1970-01-01T00:00:00.000Z";
      expect(compareDateTimeStrings(malformed, valid)).toBeLessThan(0);
      expect(compareDateTimeStrings(valid, malformed)).toBeGreaterThan(0);
      expect(compareDateTimeStrings(malformed, "invalid")).toBeLessThan(0);
      expect(compareDateTimeStrings("invalid", malformed)).toBeGreaterThan(0);
      expect(compareDateTimeStrings(malformed, malformed)).toBe(0);
    });

    it("uses code-unit order for malformed date-time strings", () => {
      expect(compareDateTimeStrings("invalid-a", "invalid-B")).toBeGreaterThan(0);
      expect(compareDateTimeStrings("invalid-B", "invalid-a")).toBeLessThan(0);
    });

    it("returns zero for equal malformed date-time strings", () => {
      expect(compareDateTimeStrings("invalid", "invalid")).toBe(0);
    });

    it("gives every permutation of mixed values the same order", () => {
      const early = "2026-09-01T12:00:00.000+14:00";
      const late = "2026-09-01T00:00:00.000-12:00";
      const malformed = "2026-09-01T06:invalid";
      const expected = [malformed, early, late];

      const permutations = [
        [early, late, malformed],
        [early, malformed, late],
        [late, early, malformed],
        [late, malformed, early],
        [malformed, early, late],
        [malformed, late, early],
      ];

      for (const values of permutations) {
        expect(values.toSorted(compareDateTimeStrings)).toEqual(expected);
      }
    });
  });
});

describe("devHome", () => {
  // Ported from T3 Code (MIT), packages/shared/src/devHome.test.ts @ ab3a3cd1.
  // @effect-diagnostics nodeBuiltinImport:off - builds real worktree layouts on disk.

  const makeRepo = (
    kind:
      | "worktree"
      | "checkout"
      | "bare"
      | "submodule"
      | "unreadable-git-file"
      | "bare-repo-worktree"
      | "custom-common-dir-worktree",
  ) =>
    Effect.acquireRelease(
      Effect.sync(() => {
        const root = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "t3-devhome-"));
        if (kind === "worktree") {
          NodeFS.writeFileSync(
            NodePath.join(root, ".git"),
            "gitdir: /elsewhere/.git/worktrees/x\n",
          );
        } else if (kind === "bare-repo-worktree") {
          // `git worktree add` from a bare repo: the common dir is `<name>.git`.
          NodeFS.writeFileSync(
            NodePath.join(root, ".git"),
            "gitdir: /srv/myrepo.git/worktrees/x\n",
          );
        } else if (kind === "custom-common-dir-worktree") {
          // $GIT_COMMON_DIR need not be named `.git` at all.
          NodeFS.writeFileSync(NodePath.join(root, ".git"), "gitdir: /srv/store/worktrees/x\n");
        } else if (kind === "submodule") {
          NodeFS.writeFileSync(NodePath.join(root, ".git"), "gitdir: ../.git/modules/sub\n");
        } else if (kind === "unreadable-git-file") {
          NodeFS.writeFileSync(NodePath.join(root, ".git"), "not a gitdir pointer\n");
        } else if (kind === "checkout") {
          NodeFS.mkdirSync(NodePath.join(root, ".git"));
        }
        const nested = NodePath.join(root, "apps", "web", "src");
        NodeFS.mkdirSync(nested, { recursive: true });
        return { root, nested };
      }),
      ({ root }) => Effect.sync(() => NodeFS.rmSync(root, { recursive: true, force: true })),
    );

  describe("resolveGitWorktreePath", () => {
    it.effect("finds a worktree root from a nested directory", () =>
      Effect.gen(function* () {
        const { root, nested } = yield* makeRepo("worktree");
        assert.equal(yield* resolveGitWorktreePath(nested), NodePath.resolve(root));
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
    );

    it.effect("reports a main checkout as not a linked worktree", () =>
      Effect.gen(function* () {
        const { nested } = yield* makeRepo("checkout");
        assert.equal(yield* resolveGitWorktreePath(nested), undefined);
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
    );

    it.effect("reports a directory outside a repository", () =>
      Effect.gen(function* () {
        const { nested } = yield* makeRepo("bare");
        assert.equal(yield* resolveGitWorktreePath(nested), undefined);
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
    );

    it.effect("reports a submodule as not a linked worktree", () =>
      Effect.gen(function* () {
        const { nested } = yield* makeRepo("submodule");
        assert.equal(yield* resolveGitWorktreePath(nested), undefined);
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
    );

    it.effect("reports a .git file without a usable gitdir pointer", () =>
      Effect.gen(function* () {
        const { nested } = yield* makeRepo("unreadable-git-file");
        assert.equal(yield* resolveGitWorktreePath(nested), undefined);
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
    );

    it.effect("finds a worktree of a bare repository", () =>
      Effect.gen(function* () {
        const { root, nested } = yield* makeRepo("bare-repo-worktree");
        assert.equal(yield* resolveGitWorktreePath(nested), NodePath.resolve(root));
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
    );

    it.effect("finds a worktree whose common dir is not named .git", () =>
      Effect.gen(function* () {
        const { root, nested } = yield* makeRepo("custom-common-dir-worktree");
        assert.equal(yield* resolveGitWorktreePath(nested), NodePath.resolve(root));
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
    );
  });

  describe("resolveWorktreeT3Home", () => {
    it.effect("answers with .t3 before the dev runner creates it", () =>
      Effect.gen(function* () {
        const { root, nested } = yield* makeRepo("worktree");
        const home = yield* resolveWorktreeT3Home(nested);
        assert.equal(home, NodePath.join(NodePath.resolve(root), ".caveman-code"));
        assert.isFalse(NodeFS.existsSync(home ?? ""));
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
    );
  });
});

describe("favicon", () => {
  // Ported from T3 Code (MIT), packages/shared/src/favicon.test.ts @ ab3a3cd1.

  describe("faviconUrlForOrigin", () => {
    it.each([
      "http://192.168.1.10:8080",
      "http://localhost:3000",
      "http://home.arpa",
      "https://printer.local.",
      "https://api.internal",
      "https://box.tailnet.ts.net",
      "http://127.1",
      "http://0x7f000001",
      "http://[::]",
      "http://[::1]",
      "http://[::ffff:192.168.1.10]",
      "http://[fd00::1]",
      "http://[fe80::1]",
      "http://100.64.0.1",
      "http://198.51.100.1",
      "http://[2001:db8::1]",
      "http://service.test",
      "http://private.onion",
      "http://127.1..",
      "https://grafana.corp",
      "https://build.lan",
      "https://wiki.intranet",
      "https://grafana.internal.acme-corp.com",
      "https://jira.corp.acme-corp.com:8443",
    ])("does not disclose %s to the favicon provider", (origin) => {
      expect(faviconUrlForOrigin(origin)).toBeNull();
    });

    it("sends only the public hostname and requested size, never the port", () => {
      expect(
        faviconUrlForOrigin("https://github.com:8443/acme/example-app?private=query", 64),
      ).toBe("https://www.google.com/s2/favicons?domain=github.com&sz=64");
    });

    it.each([null, undefined, "", "invalid URL", "file:///tmp/private", "data:text/plain,private"])(
      "rejects an invalid or unsupported origin %s",
      (origin) => {
        expect(faviconUrlForOrigin(origin)).toBeNull();
      },
    );
  });

  describe("toolActivityFaviconUrl", () => {
    it("uses the page origin instead of a third-party favicon service", () => {
      expect(
        toolActivityFaviconUrl({ pageUrl: "https://example.com/docs/page?q=1" }, "light"),
      ).toBe("https://example.com/favicon.ico");
      expect(toolActivityFaviconUrl({ pageUrl: "http://localhost:5173/app" }, "light")).toBe(
        "http://localhost:5173/favicon.ico",
      );
    });

    it("selects site-owned light and dark variants without filtering full-color icons", () => {
      expect(toolActivityFaviconUrl({ pageUrl: "https://github.com/openai/codex" }, "light")).toBe(
        "https://github.githubassets.com/favicons/favicon.svg",
      );
      expect(toolActivityFaviconUrl({ pageUrl: "https://github.com/openai/codex" }, "dark")).toBe(
        "https://github.githubassets.com/favicons/favicon-dark.svg",
      );

      const fullColorIcon = {
        pageUrl: "https://example.com/docs",
        faviconUrl: "https://cdn.example.com/full-color.png",
      };
      expect(toolActivityFaviconUrl(fullColorIcon, "light")).toBe(fullColorIcon.faviconUrl);
      expect(toolActivityFaviconUrl(fullColorIcon, "dark")).toBe(fullColorIcon.faviconUrl);
    });

    it("prefers a provider-supplied dark favicon", () => {
      expect(
        toolActivityFaviconUrl(
          {
            pageUrl: "https://example.com/docs",
            faviconUrl: "https://example.com/light.svg",
            faviconUrlDark: "https://example.com/dark.svg",
          },
          "dark",
        ),
      ).toBe("https://example.com/dark.svg");
    });

    it("accepts provider-supplied image URLs but rejects extension URLs", () => {
      expect(
        toolActivityFaviconUrl(
          { pageUrl: "https://example.com/docs", faviconUrl: "https://example.com/icon.png" },
          "light",
        ),
      ).toBe("https://example.com/icon.png");
      expect(
        toolActivityFaviconUrl(
          {
            pageUrl: "https://example.com/docs",
            faviconUrl: "chrome-extension://example/_favicon/",
          },
          "light",
        ),
      ).toBe("https://example.com/favicon.ico");
    });
  });
});

describe("httpObservability", () => {
  // Ported from T3 Code (MIT), packages/shared/src/httpObservability.test.ts @ 6d46336476.

  describe("HttpObservability.layer", () => {
    it.effect("redacts credential query parameters on HTTP client spans", () => {
      const spans: Array<Tracer.NativeSpan> = [];
      const tracer = Tracer.make({
        span: (options) => {
          const span = new Tracer.NativeSpan(options);
          spans.push(span);
          return span;
        },
      });
      const client = HttpClient.make((request) =>
        Effect.succeed(HttpClientResponse.fromWeb(request, new Response("ok"))),
      );
      return Effect.gen(function* () {
        yield* client.get("https://example.com/ws?wsTicket=secret&clientOs=linux&dpop=proof");
        const span = spans.find((candidate) => candidate.kind === "client")!;
        expect(span.attributes.get("url.full")).toBe(
          "https://example.com/ws?wsTicket=REDACTED&clientOs=linux&dpop=REDACTED",
        );
        expect(span.attributes.get("url.query")).toBe(
          "wsTicket=REDACTED&clientOs=linux&dpop=REDACTED",
        );
      }).pipe(Effect.provide(HttpObservability.layer), Effect.withTracer(tracer));
    });
  });
});

describe("mcpResponsePayloads", () => {
  // Ported from T3 Code (MIT), packages/shared/src/mcpResponsePayloads.test.ts @ 76f29667c6.

  it.effect("reads SSE line endings across byte-chunk boundaries without splitting CRLF", () =>
    Effect.gen(function* () {
      for (const separator of [
        "\n\n",
        "\r\r",
        "\r\n\r\n",
        "\r\n\n",
        "\n\r",
        "\n\r\n",
        "\r\r\n",
        "\r\n\r",
      ]) {
        for (const dataLineSeparator of ["\n", "\r", "\r\n"]) {
          const bytes = new TextEncoder().encode(
            `: keep-alive${separator}data: {"id":1,${dataLineSeparator}data: "result":{"text":"café😀"}}${separator}` +
              'data: {"id":2,"result":{}}\n\ndata: {"id":3}',
          );
          for (let cut = 0; cut <= bytes.length; cut += 1) {
            const response = new Response(
              new ReadableStream<Uint8Array>({
                start(controller) {
                  controller.enqueue(bytes.subarray(0, cut));
                  controller.enqueue(bytes.subarray(cut));
                  controller.close();
                },
              }),
              { headers: { "content-type": "text/event-stream" } },
            );
            const payloads = yield* Stream.runCollect(
              responsePayloads(response, (cause) => ({
                _tag: "ResponsePayloadError" as const,
                cause,
                separator,
                dataLineSeparator,
                cut,
              })),
            );
            expect(
              Array.from(payloads),
              JSON.stringify({ separator, dataLineSeparator, cut }),
            ).toEqual([
              { id: 1, result: { text: "café😀" } },
              { id: 2, result: {} },
            ]);
          }
        }
        const response = new Response(
          new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(new TextEncoder().encode(`data: {"id":4}${separator}`));
            },
          }),
          { headers: { "content-type": "text/event-stream" } },
        );
        const payloads = yield* Stream.runCollect(
          responsePayloads(response, (cause) => ({
            _tag: "ResponsePayloadError" as const,
            cause,
            separator,
          })).pipe(Stream.take(1)),
        );
        expect(Array.from(payloads)).toEqual([{ id: 4 }]);
      }
    }),
  );
});
