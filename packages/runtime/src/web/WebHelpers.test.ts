// Consolidated test suite: credits.test, WebKeys.test, pageProcess.test
import { expect, it } from "@effect/vitest";
import { afterEach, describe } from "vitest";
import {
  type WebKeyCheck,
  WebKeyChecker,
  clearWebKey,
  noteWebKeyRefused,
  readWebKeys,
  setWebKey,
  webKeyStatus,
} from "./WebKeys.ts";
import { CREDITS_SEARCH_PATH, CREDITS_TIMEOUT_MS, runCreditsSearch } from "./credits.ts";
import { pdfBomb } from "./fixtures/pdf.ts";
import { MAX_RSS_BYTES, type PageParser, makePageParser } from "./pageProcess.ts";
import { WebProviderError } from "./providers.ts";
import * as TestProviderHost from "@caveman-app/engine-testing/TestProviderHost";
import { NodeServices } from "@effect/platform-node";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

describe("credits", () => {
  const gatewayUrl = "https://gateway.test/";

  describe("runCreditsSearch", () => {
    it("asks the gateway with the credits key and client header, and reads results, provider and cost", async () => {
      const calls: Array<{ url: string; init: RequestInit }> = [];
      const fetchImpl = (async (url: string, init: RequestInit) => {
        calls.push({ url, init });
        return Response.json({
          results: [
            {
              url: "https://nodejs.org/api/fs.html",
              title: "fs",
              date: "2026-09-08T00:00:00Z",
              excerpts: ["readFile reads a file."],
            },
            { url: "", title: "dropped", excerpts: [] },
          ],
          provider: "brave",
          cost_usd: 0.005,
        });
      }) as unknown as typeof fetch;
      const out = await runCreditsSearch(
        "cave_live_credits_0123456789",
        {
          query: "node read file",
          count: 3,
          freshness: "month",
          domains: ["https://nodejs.org/api"],
        },
        { gatewayUrl, session: "thread-1", fetchImpl },
      );
      expect(calls[0]!.url).toBe(`https://gateway.test${CREDITS_SEARCH_PATH}`);
      const headers = new Headers(calls[0]!.init.headers);
      expect(headers.get("authorization")).toBe("Bearer cave_live_credits_0123456789");
      expect(headers.get("x-caveman-client")).toMatch(/^caveman-code\//);
      expect(headers.get("x-caveman-session")).toBe("thread-1");
      expect(JSON.parse(String(calls[0]!.init.body))).toEqual({
        query: "node read file",
        count: 3,
        freshness: "month",
        domains: ["nodejs.org"],
      });
      expect(out).toEqual({
        results: [
          {
            url: "https://nodejs.org/api/fs.html",
            title: "fs",
            date: "2026-09-08",
            excerpts: ["readFile reads a file."],
          },
        ],
        tokensApprox: expect.any(Number),
        provider: "brave",
        costUsd: 0.005,
      });
    });

    it.each([
      [401, "auth"],
      [402, "limit"],
      [429, "limit"],
      [502, "unavailable"],
    ] as const)("names a %i as %s, in the gateway's words", async (status, kind) => {
      const fetchImpl = (async () =>
        Response.json(
          { error: { code: "cave_credits_exhausted", message: "Not enough credits" } },
          { status },
        )) as unknown as typeof fetch;
      const error = (await runCreditsSearch("k", { query: "q" }, { gatewayUrl, fetchImpl }).catch(
        (e: unknown) => e,
      )) as WebProviderError;
      expect(error).toBeInstanceOf(WebProviderError);
      expect([error.provider, error.kind, error.message]).toEqual([
        "credits",
        kind,
        `${status}: Not enough credits`,
      ]);
    });

    it.each([
      [
        402,
        {
          code: "cave_code_credits_exhausted",
          message: "Credits exhausted",
          details: { resets_at: "2026-11-01T00:00:00Z" },
        },
        "limit",
        "they come back on 1 November",
      ],
      [
        402,
        { code: "cave_code_credits_exhausted", message: "Credits exhausted" },
        "limit",
        "none left",
      ],
      [
        503,
        { code: "cave_code_search_unavailable", message: "No provider answered" },
        "unavailable",
        "search on credits is down for now; nothing was charged",
      ],
    ] as const)("says Cloud's %i %o in plain words", async (status, error, kind, message) => {
      const fetchImpl = (async () =>
        Response.json({ error }, { status })) as unknown as typeof fetch;
      const out = (await runCreditsSearch("k", { query: "q" }, { gatewayUrl, fetchImpl }).catch(
        (e: unknown) => e,
      )) as WebProviderError;
      expect([out.kind, out.message, out.status]).toEqual([kind, message, status]);
    });

    it("waits at least 40 s: Cloud tries its providers in turn before it answers", () => {
      expect(CREDITS_TIMEOUT_MS).toBeGreaterThanOrEqual(40_000);
    });
  });
});

describe("WebKeys", () => {
  const layer = TestProviderHost.layer().pipe(Layer.provide(NodeServices.layer));
  const checking = (answers: Record<string, WebKeyCheck>) => {
    const seen: Array<[string, string]> = [];
    return {
      seen,
      check: async (provider: string, key: string) => (
        seen.push([provider, key]),
        answers[key] ?? { ok: true as const }
      ),
    };
  };

  describe("web keys", () => {
    it.effect(
      "keep a key the provider accepts, sealed in the host's store, and show only its tail",
      () =>
        Effect.gen(function* () {
          const checker = checking({});
          const set = yield* setWebKey("brave", "  BSA-brave-key-0123456789abcd  ").pipe(
            Effect.provideService(WebKeyChecker, checker.check),
          );
          expect(set).toEqual({ checked: true });
          expect(checker.seen).toEqual([["brave", "BSA-brave-key-0123456789abcd"]]);
          expect(yield* readWebKeys()).toEqual({ brave: "BSA-brave-key-0123456789abcd" });
          expect(yield* webKeyStatus()).toEqual([
            { id: "brave", configured: true, hint: "...abcd" },
            { id: "perplexity", configured: false },
            { id: "exa", configured: false },
            { id: "keenable", configured: false },
            { id: "firecrawl", configured: false },
          ]);
          yield* clearWebKey("brave");
          expect(yield* readWebKeys()).toEqual({});
        }).pipe(Effect.provide(layer)),
    );

    it.effect("never store a key the provider refuses", () =>
      Effect.gen(function* () {
        const checker = checking({
          "pplx-revoked-key-000000": { ok: false, kind: "auth", message: "401: invalid api key" },
        });
        const refused = yield* Effect.flip(
          setWebKey("perplexity", "pplx-revoked-key-000000").pipe(
            Effect.provideService(WebKeyChecker, checker.check),
          ),
        );
        expect(refused._tag).toBe("WebKeyRefused");
        expect(refused.message).toBe(
          "Perplexity refused the key (401: invalid api key). It was not saved.",
        );
        expect(yield* readWebKeys()).toEqual({});
        const blank = yield* Effect.flip(
          setWebKey("exa", "   ").pipe(Effect.provideService(WebKeyChecker, checker.check)),
        );
        expect(blank.message).toBe("That is not an Exa API key.");
      }).pipe(Effect.provide(layer)),
    );

    it.effect("keep a Firecrawl key beside the search keys, checked and refused like them", () =>
      Effect.gen(function* () {
        const checker = checking({
          "fc-revoked-key-0000000000": {
            ok: false,
            kind: "auth",
            message: "401: Unauthorized: Invalid token",
          },
        });
        const refused = yield* Effect.flip(
          setWebKey("firecrawl", "fc-revoked-key-0000000000").pipe(
            Effect.provideService(WebKeyChecker, checker.check),
          ),
        );
        expect(refused.message).toBe(
          "Firecrawl refused the key (401: Unauthorized: Invalid token). It was not saved.",
        );
        yield* setWebKey("firecrawl", "fc-0123456789abcdef0123").pipe(
          Effect.provideService(WebKeyChecker, checker.check),
        );
        expect(checker.seen.map(([provider]) => provider)).toEqual(["firecrawl", "firecrawl"]);
        expect(yield* readWebKeys()).toEqual({ firecrawl: "fc-0123456789abcdef0123" });
        yield* noteWebKeyRefused("firecrawl", "fc-0123456789abcdef0123", true);
        expect((yield* webKeyStatus()).find((p) => p.id === "firecrawl")).toEqual({
          id: "firecrawl",
          configured: true,
          hint: "...0123",
          refused: true,
        });
      }).pipe(Effect.provide(layer)),
    );

    it.effect("keep a key whose provider is limited or unreachable, saying so", () =>
      Effect.gen(function* () {
        const checker = checking({
          "exa-limited-key-0000000": { ok: false, kind: "limit", message: "429: slow down" },
        });
        const set = yield* setWebKey("exa", "exa-limited-key-0000000").pipe(
          Effect.provideService(WebKeyChecker, checker.check),
        );
        expect(set).toEqual({
          checked: false,
          note: "Saved. Exa is rate limiting it right now: 429: slow down",
        });
        expect(yield* readWebKeys()).toEqual({ exa: "exa-limited-key-0000000" });
      }).pipe(Effect.provide(layer)),
    );

    it.effect(
      "mark a kept key its provider refuses at search time, until it answers again or is replaced",
      () =>
        Effect.gen(function* () {
          const checker = checking({});
          const key = "BSA-brave-key-0123456789abcd";
          yield* setWebKey("brave", key).pipe(Effect.provideService(WebKeyChecker, checker.check));
          const brave = Effect.map(webKeyStatus(), (providers) =>
            providers.find((p) => p.id === "brave"),
          );
          yield* noteWebKeyRefused("brave", key, true);
          expect(yield* brave).toEqual({
            id: "brave",
            configured: true,
            hint: "...abcd",
            refused: true,
          });
          // The key itself still works for search: only marked.
          expect(yield* readWebKeys()).toEqual({ brave: key });
          yield* noteWebKeyRefused("brave", key, false);
          expect(yield* brave).toEqual({ id: "brave", configured: true, hint: "...abcd" });
          // A search that started with a key since replaced marks nothing.
          yield* noteWebKeyRefused("brave", key, true);
          yield* setWebKey("brave", "BSA-brave-new-key-9876543210wxyz").pipe(
            Effect.provideService(WebKeyChecker, checker.check),
          );
          expect(yield* brave).toEqual({ id: "brave", configured: true, hint: "...wxyz" });
          yield* noteWebKeyRefused("brave", key, true);
          expect(yield* brave).toEqual({ id: "brave", configured: true, hint: "...wxyz" });
        }).pipe(Effect.provide(layer)),
    );
  });
});

describe("pageProcess", () => {
  const parsers: Array<PageParser> = [];
  const track = (parser: PageParser) => (parsers.push(parser), parser);
  afterEach(() => {
    for (const parser of parsers.splice(0)) parser.close();
  });

  const input = (url: string, body = new Uint8Array()) => ({
    url,
    bodyKind: "html" as const,
    charset: undefined,
    body,
  });
  const html = (heading: string) =>
    new TextEncoder().encode(
      `<html><head><title>T</title></head><body><main><h1>File system</h1><h2>${heading}</h2><p>Words about the file system here.</p></main></body></html>`,
    );
  const settled = <A>(promise: Promise<A>) =>
    promise.then(
      (page) => ({ page }),
      (error: Error) => ({ error: error.message }),
    );

  describe("a real reader", () => {
    it("reads a page in a child process", async () => {
      const parser = track(makePageParser());
      const page = await parser.parse(
        input("https://nodejs.org/api/fs.html", html("Callback example")),
      );
      expect(page.markdown).toMatch(/## Callback example/);
    });

    it(`is killed above ${MAX_RSS_BYTES / 1024 / 1024} MB, the runtime's memory untouched, and the next page gets a fresh one`, async () => {
      const body = await pdfBomb(1_200);
      expect(body.length).toBeLessThan(1.5 * 1024 * 1024);
      const parser = track(makePageParser());
      const before = process.memoryUsage.rss();
      let peak = before;
      const watch = setInterval(() => (peak = Math.max(peak, process.memoryUsage.rss())), 20);
      const out = await settled(
        parser.parse({
          url: "https://example.com/bomb.pdf",
          bodyKind: "pdf",
          charset: undefined,
          body,
        }),
      );
      clearInterval(watch);
      expect(out).toEqual({ error: "it needed more than 512 MB of memory to read" });
      expect(peak - before).toBeLessThan(150 * 1024 * 1024);
      const page = await parser.parse(
        input("https://example.com/after", html("Still reading pages")),
      );
      expect(page.markdown).toMatch(/## Still reading pages/);
    }, 30_000);
  });

  // A reader that speaks the protocol: "slow:<ms>" answers after ms, "mute" stops reporting and never answers,
  // "hang" keeps reporting and never answers.
  const scripted = (() => {
    const dir = mkdtempSync(path.join(tmpdir(), "page-reader-"));
    const file = path.join(dir, "reader.mjs");
    writeFileSync(
      file,
      `import { writeSync } from "node:fs";
    let reporting = setInterval(() => { try { writeSync(4, process.memoryUsage.rss() + "\\n"); } catch {} }, 50);
    process.on("message", async ({ input }) => {
      const [kind, ms] = input.url.split(":");
      if (kind === "mute") return clearInterval(reporting);
      if (kind === "hang") return;
      await new Promise((resolve) => setTimeout(resolve, Number(ms)));
      process.send({ page: { url: input.url, title: input.url, markdown: "read " + input.url } });
    });
    process.on("disconnect", () => process.exit(0));`,
    );
    return file;
  })();

  describe("the readers' timers", () => {
    it("starts a page's time when its reading starts, not while it waits for a reader", async () => {
      const parser = track(makePageParser({ entry: scripted, size: 1, timeoutMs: 1_000 }));
      const [first, second] = await Promise.all([
        settled(parser.parse(input("slow:700"))),
        settled(parser.parse(input("slow:700"))),
      ]);
      expect(first).toMatchObject({ page: { markdown: "read slow:700" } });
      expect(second).toMatchObject({ page: { markdown: "read slow:700" } });
    });

    it("reads two pages at once", async () => {
      const parser = track(makePageParser({ entry: scripted }));
      const started = Date.now();
      await Promise.all([parser.parse(input("slow:600")), parser.parse(input("slow:600"))]);
      expect(Date.now() - started).toBeLessThan(1_150);
    });

    it("kills a reader that stops reporting", async () => {
      const parser = track(makePageParser({ entry: scripted, missedMs: 600 }));
      expect(await settled(parser.parse(input("mute")))).toEqual({
        error: "the page reader stopped responding",
      });
    });

    it("kills only the reader whose page ran out of time", async () => {
      const parser = track(makePageParser({ entry: scripted, timeoutMs: 800 }));
      const hung = settled(parser.parse(input("hang")));
      await new Promise((resolve) => setTimeout(resolve, 500));
      const other = settled(parser.parse(input("slow:600")));
      expect(await hung).toEqual({ error: "the page took longer than 0.8 s to read" });
      expect(await other).toMatchObject({ page: { markdown: "read slow:600" } });
    });

    it("refuses waiting and in-flight pages when closed", async () => {
      const parser = makePageParser({ entry: scripted, size: 1 });
      const reading = settled(parser.parse(input("slow:5000")));
      const waiting = settled(parser.parse(input("slow:10")));
      await new Promise((resolve) => setTimeout(resolve, 100));
      const started = Date.now();
      parser.close();
      expect(await reading).toEqual({ error: "web_fetch is shutting down" });
      expect(await waiting).toEqual({ error: "web_fetch is shutting down" });
      expect(Date.now() - started).toBeLessThan(500);
      expect(await settled(parser.parse(input("slow:10")))).toEqual({
        error: "web_fetch is shutting down",
      });
    });
  });
});
