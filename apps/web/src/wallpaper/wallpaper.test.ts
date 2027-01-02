import { loadWallpaperBlob } from "./image-cache.ts";
import {
  DEFAULT_SOURCE,
  DEFAULT_WALLPAPER,
  EFFECTS,
  INKS,
  RANGE,
  READING_CONTRAST,
  effectUniforms,
  inkFor,
  luminance,
  parseWallpaper,
  readingLimit,
  type EffectId,
} from "./look.ts";
import { PAINTINGS, findPainting } from "./paintings.ts";
import { GLYPHS, TILE, createSwarm, type Pack, type Swarm } from "./swarm.ts";
import { afterEach, beforeEach, describe, expect, it, test, vi } from "vitest";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("wallpaper/image-cache", () => {
  const records = new Map<string, Response>();
  const key = (value: RequestInfo | URL) =>
    typeof value === "string" ? value : value instanceof URL ? value.href : value.url;
  const cache = {
    match: async (request: RequestInfo | URL) => records.get(key(request))?.clone(),
    delete: async (request: RequestInfo | URL) => records.delete(key(request)),
    put: async (request: RequestInfo | URL, response: Response) => {
      records.set(key(request), response.clone());
    },
    keys: async () => [...records.keys()].map((url) => new Request(url)),
  };
  async function asset(id = "one") {
    const blob = new Blob([`wallpaper:${id}`], { type: "image/webp" });
    const hash = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
    return {
      blob,
      image: `https://download.caveman.so/code/wallpapers/v1/${id}.webp`,
      bytes: blob.size,
      sha256: [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join(""),
    };
  }
  const signal = () => new AbortController().signal;
  beforeEach(() => {
    records.clear();
    vi.stubGlobal("caches", { open: async () => cache });
  });
  afterEach(() => vi.unstubAllGlobals());

  test("a selected picture downloads anonymously once and remains available offline", async () => {
    const art = await asset();
    const fetcher = vi.fn().mockResolvedValue(new Response(art.blob));
    vi.stubGlobal("fetch", fetcher);
    expect((await loadWallpaperBlob(art, signal())).size).toBe(art.bytes);
    expect(fetcher).toHaveBeenCalledWith(
      art.image,
      expect.objectContaining({ credentials: "omit", cache: "no-store" }),
    );
    fetcher.mockRejectedValue(new Error("offline"));
    expect((await loadWallpaperBlob(art, signal())).size).toBe(art.bytes);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  test("recently used pictures survive cache eviction while older downloads are removed", async () => {
    const arts = await Promise.all(Array.from({ length: 9 }, (_, i) => asset(String(i))));
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => new Response(arts.find((a) => a.image === url)!.blob)),
    );
    for (const art of arts.slice(0, 8)) await loadWallpaperBlob(art, signal());
    await loadWallpaperBlob(arts[0]!, signal());
    await loadWallpaperBlob(arts[8]!, signal());
    expect(records.size).toBe(8);
    expect(records.has(arts[0]!.image)).toBe(true);
    expect(records.has(arts[1]!.image)).toBe(false);
  });

  test("corrupt cached bytes are replaced and invalid downloads are never saved", async () => {
    const art = await asset();
    records.set(art.image, new Response("wrong bytes"));
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(new Response(art.blob)));
    expect(await (await loadWallpaperBlob(art, signal())).text()).toBe(await art.blob.text());
    records.clear();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("wrong bytes")));
    await expect(loadWallpaperBlob(art, signal())).rejects.toThrow("incomplete");
    expect(records.size).toBe(0);
  });

  test("large downloads respect the byte budget before reaching the file-count limit", async () => {
    const blob = new Blob([new Uint8Array(6 * 1024 * 1024)]);
    const digest = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
    const sha256 = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(blob)),
    );
    for (let i = 0; i < 7; i++)
      await loadWallpaperBlob(
        { image: `https://download.caveman.so/large-${i}.webp`, bytes: blob.size, sha256 },
        signal(),
      );
    expect(records.size).toBe(5);
    expect(
      [...records.values()].reduce(
        (sum, response) => sum + Number(response.headers.get("X-Wallpaper-Bytes")),
        0,
      ),
    ).toBeLessThanOrEqual(32 * 1024 * 1024);
  });

  test("missing or full persistent storage still permits displaying a downloaded picture", async () => {
    const art = await asset();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(art.blob)),
    );
    vi.stubGlobal("caches", undefined);
    expect((await loadWallpaperBlob(art, signal())).size).toBe(art.bytes);
    vi.stubGlobal("caches", {
      open: async () => ({
        ...cache,
        put: async () => {
          throw new Error("quota");
        },
      }),
    });
    expect((await loadWallpaperBlob(art, signal())).size).toBe(art.bytes);
  });

  test("cancelled selections and failed HTTP requests do not fill cache", async () => {
    const art = await asset();
    const fetcher = vi.fn(async () => new Response(null, { status: 503 }));
    vi.stubGlobal("fetch", fetcher);
    const controller = new AbortController();
    controller.abort();
    await expect(loadWallpaperBlob(art, controller.signal)).rejects.toThrow();
    expect(fetcher).not.toHaveBeenCalled();
    await expect(loadWallpaperBlob(art, signal())).rejects.toThrow("could not be downloaded");
    expect(records.size).toBe(0);
  });

  test("HTTP LAN clients verify downloads without SubtleCrypto", async () => {
    const art = await asset();
    vi.stubGlobal("crypto", {});
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(art.blob)),
    );
    expect((await loadWallpaperBlob(art, signal())).size).toBe(art.bytes);
    records.clear();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("corrupt")),
    );
    await expect(loadWallpaperBlob(art, signal())).rejects.toThrow("incomplete");
  });

  test("a quota failure while refreshing a cache hit preserves the verified offline image", async () => {
    const art = await asset();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(art.blob)),
    );
    await loadWallpaperBlob(art, signal());
    vi.stubGlobal("caches", {
      open: async () => ({
        ...cache,
        put: async () => {
          throw new Error("quota");
        },
      }),
    });
    const offline = vi.fn().mockRejectedValue(new Error("offline"));
    vi.stubGlobal("fetch", offline);
    expect((await loadWallpaperBlob(art, signal())).size).toBe(art.bytes);
    expect((await loadWallpaperBlob(art, signal())).size).toBe(art.bytes);
    expect(records.has(art.image)).toBe(true);
    expect(offline).not.toHaveBeenCalled();
  });
});

describe("wallpaper/look", () => {
  const SOURCES = ["none", "mist", "flow", "image"];
  const DARK_PANEL = [0.07, 0.07, 0.075] as const;
  const LIGHT_PANEL = [1, 1, 1] as const;

  describe("parseWallpaper", () => {
    it("is the default when nothing was kept, or what was kept is not a wallpaper", () => {
      for (const raw of [null, "", "{", "null", "[]", '"dusk"', "42"])
        expect(parseWallpaper(raw, SOURCES)).toEqual(DEFAULT_WALLPAPER);
    });

    it("keeps a whole pick as it was", () => {
      const pick = {
        source: "image",
        matchTheme: false,
        effect: "glass",
        amount: 80,
        size: 10,
        brightness: 120,
        blur: 12,
        dim: 40,
        fade: 30,
        box: 55,
        motion: false,
        imageLight: 0.7,
      };
      expect(parseWallpaper(JSON.stringify(pick), SOURCES)).toEqual(pick);
    });

    it("puts back what this build does not know, and keeps the rest", () => {
      // An older build kept a scene and a finish; a newer one might keep an effect this one has not heard of.
      const kept = parseWallpaper(
        JSON.stringify({
          scene: "dusk",
          finish: "bayer",
          source: "campfire",
          effect: "plasma",
          dim: 40,
        }),
        SOURCES,
      );
      expect(kept).toEqual({ ...DEFAULT_WALLPAPER, dim: 40 });
    });

    it("holds every number inside its range", () => {
      const wild = parseWallpaper(
        JSON.stringify({
          amount: 900,
          size: -4,
          brightness: 0,
          blur: 1e9,
          dim: 100,
          fade: -1,
          box: 0,
          imageLight: 7,
        }),
        SOURCES,
      );
      for (const name of Object.keys(RANGE) as (keyof typeof RANGE)[]) {
        expect(wild[name]).toBeGreaterThanOrEqual(RANGE[name].min);
        expect(wild[name]).toBeLessThanOrEqual(RANGE[name].max);
      }
      expect(wild.imageLight).toBe(1);
      expect(
        parseWallpaper(JSON.stringify({ amount: "lots", dim: null, blur: Number.NaN }), SOURCES),
      ).toEqual(DEFAULT_WALLPAPER);
    });

    it("goes back to the default picture when the kept one is gone", () => {
      expect(parseWallpaper(JSON.stringify({ source: "image" }), ["none", "mist"]).source).toBe(
        DEFAULT_WALLPAPER.source,
      );
      expect(parseWallpaper(JSON.stringify({ source: "none" }), SOURCES).source).toBe("none");
    });

    it("keeps independent pictures across reloads and migrates older manual choices without relinking", () => {
      const sources = [...SOURCES, "theme", "super-visuals-mint-drift"];
      for (const source of ["image", "none", "mist", "super-visuals-mint-drift"]) {
        const kept = parseWallpaper(JSON.stringify({ source }), sources);
        expect(kept.matchTheme).toBe(false);
        expect(parseWallpaper(JSON.stringify(kept), sources)).toEqual(kept);
      }
      expect(parseWallpaper(JSON.stringify({ source: "theme" }), sources).matchTheme).toBe(true);
    });
  });

  describe("readingLimit", () => {
    const contrast = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

    it("is the luminance that leaves each ink at the reading contrast exactly", () => {
      for (const ink of ["light", "dark"] as const)
        expect(contrast(luminance(INKS[ink]), readingLimit(ink))).toBeCloseTo(READING_CONTRAST, 6);
    });

    it("is a ceiling under light ink and a floor under dark ink", () => {
      expect(readingLimit("light")).toBeLessThan(luminance(INKS.light));
      expect(readingLimit("dark")).toBeGreaterThan(luminance(INKS.dark));
    });
  });

  describe("inkFor", () => {
    const plain = { brightness: 100, dim: 0 };

    it("gives a dark picture light words in either theme, as a desktop does", () => {
      expect(inkFor(plain, 0.1, DARK_PANEL)).toBe("light");
      expect(inkFor(plain, 0.1, LIGHT_PANEL)).toBe("light");
    });

    it("gives a pale picture dark words in either theme", () => {
      expect(inkFor(plain, 0.9, DARK_PANEL)).toBe("dark");
      expect(inkFor(plain, 0.9, LIGHT_PANEL)).toBe("dark");
    });

    it("follows the picture as it is shown: turned down, or dimmed toward the panel", () => {
      expect(inkFor({ brightness: 40, dim: 0 }, 0.9, DARK_PANEL)).toBe("light");
      expect(inkFor({ brightness: 100, dim: 90 }, 0.9, DARK_PANEL)).toBe("light");
      expect(inkFor({ brightness: 100, dim: 90 }, 0.1, LIGHT_PANEL)).toBe("dark");
    });

    it("gives a painting in the page's own colour the theme's ink", () => {
      expect(inkFor(plain, "panel", DARK_PANEL)).toBe("light");
      expect(inkFor(plain, "panel", LIGHT_PANEL)).toBe("dark");
    });
  });

  describe("effectUniforms", () => {
    const at = (effect: EffectId, amount: number, size: number) =>
      effectUniforms({ effect, amount, size });

    it("gives every effect the shader knows its own number", () => {
      const numbers = (Object.keys(EFFECTS) as EffectId[]).map(
        (effect) => at(effect, 50, 50).effect,
      );
      expect(new Set(numbers).size).toBe(numbers.length);
      expect(at("none", 50, 50).effect).toBe(0);
    });

    it("draws a dither in whole pixels, with fewer tones the more of it there is", () => {
      for (const size of [0, 13, 50, 87, 100])
        expect(Number.isInteger(at("dither", 50, size).grain)).toBe(true);
      expect(at("dither", 50, 0).grain).toBe(1);
      const tones = [0, 25, 50, 75, 100].map((amount) => at("dither", amount, 50).amount);
      expect(tones).toEqual([...tones].sort((a, b) => b - a));
      // Never under two tones: one step from the panel is the least a dither can be.
      expect(tones.at(-1)).toBeGreaterThan(1);
    });

    it("makes every pattern larger as its size goes up", () => {
      for (const effect of ["dither", "grain", "glass", "dots"] as const)
        expect(at(effect, 50, 100).grain).toBeGreaterThan(at(effect, 50, 0).grain);
    });
  });
});

describe("wallpaper/paintings", () => {
  describe("the paintings that ship", () => {
    it("include the one a new install wears, first", () => {
      expect(PAINTINGS[0]?.id).toBe(DEFAULT_SOURCE);
      expect(findPainting(DEFAULT_SOURCE)).toBeDefined();
    });

    it("each have their own id and name, and none takes a name the picker keeps for itself", () => {
      const ids = PAINTINGS.map((p) => p.id);
      expect(new Set(ids).size).toBe(ids.length);
      expect(new Set(PAINTINGS.map((p) => p.name)).size).toBe(ids.length);
      for (const id of ids) {
        expect(id).toMatch(/^[a-z][a-z0-9-]*$/);
        expect(["none", "image"]).not.toContain(id);
      }
    });

    it("each define the one function the shader calls, and say how light they are", () => {
      for (const p of PAINTINGS) {
        expect(p.glsl, p.id).toMatch(/vec3\s+paint\s*\(\s*vec2\s+\w+\s*,\s*float\s+\w+\s*\)/);
        // The shader's own header comes first: a painting that brings one does not compile.
        expect(p.glsl, p.id).not.toMatch(/#version|precision\s+\w+\s+float/);
        if (p.light !== "panel") {
          expect(p.light, p.id).toBeGreaterThanOrEqual(0);
          expect(p.light, p.id).toBeLessThanOrEqual(1);
        }
      }
    });
  });
});

describe("wallpaper/swarm", () => {
  const PACKS = PAINTINGS.flatMap((painting) => (painting.life ? [painting.life] : []));
  const pack = (id: string) => PACKS.find((p) => p.id === id)!;

  /** A second of a page, in the frames it is drawn in. */
  const run = (swarm: Swarm, seconds: number) => {
    for (let i = 0; i < seconds * 30; i++) swarm.step(1 / 30);
  };
  const far = (from: readonly [number, number], body: { x: number; y: number }) =>
    Math.hypot(body.x - from[0], body.y - from[1]);
  const mean = (values: ReadonlyArray<number>) => values.reduce((a, b) => a + b, 0) / values.length;

  /** One square creature that walks right and never meanders: what a click does to it is all that moves it off its line. */
  const WALKERS: Pack = {
    id: "walkers",
    name: "Walkers",
    ground: "#101010",
    glyphs: "#",
    count: 40,
    kinds: [{ speed: 2, wander: 0, home: 0, frames: [["aa", "aa"]], coats: [{ a: "#ffffff" }] }],
  };

  describe("the characters a tile can wear", () => {
    it("are 63, each once: a tile's fourth byte names one in six bits, and keeps two for what kind of tile it is", () => {
      expect(GLYPHS).toHaveLength(63);
      expect(new Set(GLYPHS).size).toBe(63);
    });
  });

  describe("the packs that ship", () => {
    it("are a dozen, each a painting that moves", () => {
      expect(PACKS).toHaveLength(12);
      for (const painting of PAINTINGS.filter((p) => p.life)) {
        expect(painting.moves, painting.id).toBe(true);
        expect(painting.id, painting.id).toBe(painting.life!.id);
      }
    });

    it.each(PACKS.map((p) => [p.id, p] as const))(
      "%s is drawn whole and sits on a dark ground",
      (_id, p) => {
        // Art whose frames differ in size, a letter with no colour, a character no tile can wear: each throws here.
        const swarm = createSwarm(p);
        swarm.resize(1280, 800);
        run(swarm, 2);
        const tiles = swarm.tiles();
        expect(tiles.data).toHaveLength(tiles.width * tiles.height * 4);
        expect(tiles.layers.map((layer) => layer[0])).toEqual([...TILE]);
        expect(tiles.height).toBe(tiles.layers.reduce((rows, layer) => rows + layer[2], 0));
        let worn = 0;
        for (let i = 3; i < tiles.data.length; i += 4) {
          if (tiles.data[i] === 0) continue;
          worn++;
          expect(tiles.data[i]! & 63).toBeGreaterThan(0);
        }
        expect(worn).toBeGreaterThan(0);
        // Light words sit on every one of them (look.ts `inkFor`).
        expect(Math.max(...tiles.ground)).toBeLessThan(0.2);
      },
    );
  });

  describe("a swarm", () => {
    it("is the same page for the same seed, and another for another", () => {
      const [a, b, c] = [
        createSwarm(pack("koi"), 3),
        createSwarm(pack("koi"), 3),
        createSwarm(pack("koi"), 4),
      ];
      for (const swarm of [a, b, c]) {
        swarm.resize(1280, 800);
        run(swarm, 3);
      }
      expect(a.bodies()).toEqual(b.bodies());
      expect(a.bodies()).not.toEqual(c.bodies());
    });

    it("holds as many as its box has room for", () => {
      const swarm = createSwarm(pack("koi"));
      swarm.resize(1280, 800);
      expect(swarm.bodies()).toHaveLength(pack("koi").count);
      swarm.resize(640, 184);
      const small = swarm.bodies().length;
      expect(small).toBeLessThan(pack("koi").count);
      expect(small).toBeGreaterThanOrEqual(3);
      swarm.resize(2560, 1440);
      expect(swarm.bodies().length).toBeGreaterThan(pack("koi").count);
    });

    it(
      "moves, keeps its number, and stays on or beside the page however long it runs",
      { timeout: 15_000 },
      () => {
        for (const p of PACKS.filter((p) => !p.click)) {
          const swarm = createSwarm(p);
          swarm.resize(900, 600);
          const before = swarm.bodies();
          run(swarm, 120);
          const after = swarm.bodies();
          expect(after, p.id).toHaveLength(before.length);
          if (p.kinds.some((kind) => kind.speed > 0)) expect(after, p.id).not.toEqual(before);
          for (const body of after) {
            expect(body.x, p.id).toBeGreaterThan(-400);
            expect(body.x, p.id).toBeLessThan(1300);
            expect(body.y, p.id).toBeGreaterThan(-400);
            expect(body.y, p.id).toBeLessThan(1000);
          }
        }
      },
    );

    it("scatters from a click: the near ones end further from it than they would have", () => {
      const at = [640, 400] as const;
      const [calm, startled] = [createSwarm(WALKERS, 5), createSwarm(WALKERS, 5)];
      for (const swarm of [calm, startled]) swarm.resize(1280, 800);
      const near = calm.bodies().flatMap((body, i) => (far(at, body) < 300 ? [i] : []));
      expect(near.length).toBeGreaterThan(3);
      startled.poke(...at);
      for (const swarm of [calm, startled]) run(swarm, 1);
      const gap = (swarm: Swarm) => mean(near.map((i) => far(at, swarm.bodies()[i]!)));
      expect(gap(startled)).toBeGreaterThan(gap(calm) + 20);
      // One far from the click never heard it.
      const distant = calm.bodies().findIndex((body) => far(at, body) > 600);
      expect(startled.bodies()[distant]).toEqual(calm.bodies()[distant]);
    });

    it("settles again: a while after a click the herd is walking its own way", () => {
      const swarm = createSwarm(WALKERS, 5);
      swarm.resize(1280, 800);
      swarm.poke(640, 400);
      run(swarm, 12);
      const before = swarm.bodies();
      run(swarm, 1);
      // East again, at its own pace: nothing is still running.
      const moved = swarm
        .bodies()
        .map((body, i) => body.x - before[i]!.x)
        .filter((dx) => Math.abs(dx) < 600);
      for (const dx of moved) {
        expect(dx).toBeGreaterThan(0);
        expect(dx).toBeLessThan(2 * 1.25 * TILE[2]);
      }
    });

    it("turns aside from the pointer", () => {
      const [calm, minded] = [createSwarm(WALKERS, 9), createSwarm(WALKERS, 9)];
      for (const swarm of [calm, minded]) swarm.resize(1280, 800);
      const one = calm
        .bodies()
        .reduce((best, body, i, all) => (body.x < all[best]!.x ? i : best), 0);
      const start = calm.bodies()[one]!;
      // The pointer waits just ahead of it and a little to one side.
      minded.hover(start.x + 40, start.y + 6);
      for (const swarm of [calm, minded]) run(swarm, 1.5);
      // It passed above the pointer, where left alone it would have walked straight on.
      expect(minded.bodies()[one]!.y).toBeLessThan(calm.bodies()[one]!.y - 2);
      // Once the pointer has left it comes back to its own heading, and the two walk the same way again.
      minded.hover(null);
      for (const swarm of [calm, minded]) run(swarm, 6);
      const apart = minded.bodies()[one]!.y - calm.bodies()[one]!.y;
      for (const swarm of [calm, minded]) run(swarm, 3);
      expect(minded.bodies()[one]!.y - calm.bodies()[one]!.y).toBeCloseTo(apart, 0);
    });

    it("makes more where a click lands, in the packs that do, and lets them burn out", () => {
      const embers = pack("embers");
      const swarm = createSwarm(embers);
      swarm.resize(1280, 800);
      const usual = swarm.bodies().length;
      swarm.poke(300, 300);
      const lit = swarm.bodies();
      expect(lit).toHaveLength(usual + embers.click!.spawn);
      for (const spark of lit.slice(usual)) expect(far([300, 300], spark)).toBeLessThan(1);
      run(swarm, 30);
      expect(swarm.bodies()).toHaveLength(usual);
    });

    it("keeps its own number through a resize while a click's sparks are still in the air", () => {
      const embers = pack("embers");
      const [steady, resized] = [createSwarm(embers), createSwarm(embers)];
      for (const swarm of [steady, resized]) swarm.resize(1280, 800);
      resized.poke(300, 300);
      // The window is dragged a little wider, then to half its size: the sparks are no part of either count.
      for (const swarm of [steady, resized]) swarm.resize(1300, 800);
      expect(resized.bodies()).toHaveLength(steady.bodies().length + embers.click!.spawn);
      for (const swarm of [steady, resized]) swarm.resize(640, 400);
      expect(resized.bodies()).toHaveLength(steady.bodies().length + embers.click!.spawn);
      run(resized, 30);
      expect(resized.bodies()).toHaveLength(steady.bodies().length);
    });

    it("snows on the whole page for as long as it runs: a flake reaches the bottom and comes round again", () => {
      const mammoths = pack("mammoths");
      const snow = mammoths.kinds.findIndex((kind) => kind.bare);
      const swarm = createSwarm(mammoths);
      swarm.resize(1280, 800);
      run(swarm, 180);
      const flakes = swarm.bodies().filter((body) => body.kind === snow);
      const low = flakes.filter((body) => body.y > 600).length;
      expect(flakes.length).toBeGreaterThan(20);
      expect(low / flakes.length).toBeGreaterThan(0.12);
      expect(low / flakes.length).toBeLessThan(0.4);
    });

    it("leaves what stays where it is alone: a hand on the wall does not flinch", () => {
      const swarm = createSwarm(pack("hands"));
      swarm.resize(1280, 800);
      const before = swarm.bodies();
      swarm.poke(640, 400);
      const after = swarm.bodies();
      expect(after.slice(0, before.length)).toEqual(before);
      // The click left one more, where it landed, at the nearest depth.
      expect(after).toHaveLength(before.length + 1);
      expect(after.at(-1)).toMatchObject({ depth: 2 });
      expect(far([640, 400], after.at(-1)!)).toBeLessThan(1);
    });

    it("works a thick body's shape into its colour: a dark outline, a lighter middle", () => {
      const slab: Pack = {
        ...WALKERS,
        count: 1,
        kinds: [
          {
            speed: 0,
            frames: [Array.from({ length: 11 }, () => "a".repeat(11))],
            coats: [{ a: "#8090a0" }],
          },
        ],
      };
      const swarm = createSwarm(slab);
      swarm.resize(400, 300);
      const { data, width, layers } = swarm.tiles();
      for (const body of swarm.bodies()) {
        const [size, , , top] = layers[body.depth]!;
        const [x, y] = [Math.round(body.x / size), Math.round(body.y / size)];
        if (x < 6 || y < 6 || x > 400 / size - 6 || y > 300 / size - 6) continue;
        const red = (dx: number, dy: number) => data[((top + y + dy) * width + x + dx) * 4]!;
        // Its own grain and sheen move a tile a little; its place in the picture moves it a lot.
        expect(red(0, 0)).toBeGreaterThan(red(-5, 0) * 1.25);
        expect(red(0, 0)).toBeGreaterThan(red(0, 5) * 1.25);
      }
    });

    it("marks the tiles that give light and the ones that are a character alone", () => {
      const torch: Pack = {
        ...WALKERS,
        count: 4,
        kinds: [
          {
            speed: 0,
            lit: "f",
            bare: { l: "'" },
            frames: [["f.", "a.", "al"]],
            coats: [{ f: "#ffb040", a: "#806040", l: "#806040" }],
          },
        ],
      };
      const swarm = createSwarm(torch);
      swarm.resize(400, 300);
      const kinds = new Set<number>();
      const { data } = swarm.tiles();
      for (let i = 3; i < data.length; i += 4) if (data[i]) kinds.add(data[i]! & 192);
      expect([...kinds].sort((a, b) => a - b)).toEqual([0, 64, 128]);
      // A bare letter is the character its kind gave it.
      for (let i = 3; i < data.length; i += 4)
        if (data[i]! & 64) expect(GLYPHS[(data[i]! & 63) - 1]).toBe("'");
    });

    it("brightens the tiles under the pointer's lamp, and the ones a click's ring is crossing", () => {
      const slab: Pack = {
        ...WALKERS,
        count: 30,
        kinds: [{ speed: 0, frames: [["aa", "aa"]], coats: [{ a: "#405060" }] }],
      };
      const total = (swarm: Swarm) =>
        swarm.tiles().data.reduce((sum, byte, i) => (i % 4 === 3 ? sum : sum + byte), 0);
      const [dark, lamped, rung] = [createSwarm(slab), createSwarm(slab), createSwarm(slab)];
      for (const swarm of [dark, lamped, rung]) swarm.resize(400, 300);
      lamped.hover(200, 150);
      expect(total(lamped)).toBeGreaterThan(total(dark) * 1.05);
      lamped.hover(null);
      expect(total(lamped)).toBe(total(dark));
      rung.poke(200, 150);
      rung.step(0.2);
      dark.step(0.2);
      expect(total(rung)).toBeGreaterThan(total(dark) * 1.02);
    });

    it("knocks: solid ones that meet throw sparks, and ones that are not pass through each other", () => {
      const crowd = (solid: boolean): Pack => ({
        ...WALKERS,
        count: 60,
        kinds: [
          {
            speed: 4,
            wander: 2,
            solid,
            frames: [Array.from({ length: 6 }, () => "a".repeat(6))],
            coats: [{ a: "#ffffff" }],
          },
        ],
      });
      const most = (swarm: Swarm) => {
        swarm.resize(600, 400);
        let seen = 0;
        for (let i = 0; i < 600; i++) {
          swarm.step(1 / 30);
          seen = Math.max(seen, swarm.sparks());
        }
        return seen;
      };
      expect(most(createSwarm(crowd(true)))).toBeGreaterThan(0);
      expect(most(createSwarm(crowd(false)))).toBe(0);
    });

    it("is knocked by the pointer when it walks into one, and never holds more sparks than a picture can take", () => {
      const one: Pack = {
        ...WALKERS,
        count: 3,
        kinds: [
          {
            speed: 1,
            wander: 0,
            home: 0,
            frames: [Array.from({ length: 6 }, () => "a".repeat(6))],
            coats: [{ a: "#ffffff" }],
          },
        ],
      };
      const [calm, struck] = [createSwarm(one, 2), createSwarm(one, 2)];
      for (const swarm of [calm, struck]) swarm.resize(900, 600);
      const start = calm.bodies()[0]!;
      // The pointer comes up from behind it, on its tail.
      struck.hover(start.x - 6, start.y);
      for (const swarm of [calm, struck]) swarm.step(1 / 30);
      expect(struck.sparks()).toBeGreaterThan(0);
      for (const swarm of [calm, struck]) run(swarm, 0.5);
      expect(struck.bodies()[0]!.x).toBeGreaterThan(calm.bodies()[0]!.x + 4);
      for (let i = 0; i < 400; i++) struck.poke(450, 300);
      expect(struck.sparks()).toBeLessThanOrEqual(260);
    });

    it("does nothing before it has a box", () => {
      const swarm = createSwarm(pack("bats"));
      swarm.step(1);
      swarm.poke(10, 10);
      expect(swarm.bodies()).toEqual([]);
    });
  });
});
