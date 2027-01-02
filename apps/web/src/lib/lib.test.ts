import {
  chipGroups,
  isFiltering,
  offered,
  parseFilters,
  passes,
  toggled,
  type Facet,
  type Filters,
} from "./facets.ts";
import { matchFields, matchWord, merge, pieces } from "./fuzzy.ts";
import { baseName, isTypedPath, parentPath, pathKey, tildify } from "./paths.ts";
import { computerNoun, osOf, revealLabelFor } from "./platform.ts";
import { isStaleChunk } from "./stale-chunk.ts";
import { afterEach, describe, expect, it, test, vi } from "vitest";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("lib/facets", () => {
  interface Item {
    readonly id: string;
    readonly kind: string;
    readonly tags: ReadonlyArray<string>;
    readonly hot: boolean;
  }
  const items: ReadonlyArray<Item> = [
    { id: "a", kind: "x", tags: ["t1", "t2"], hot: true },
    { id: "b", kind: "x", tags: ["t1"], hot: false },
    { id: "c", kind: "y", tags: [], hot: false },
    { id: "d", kind: "y", tags: ["t3"], hot: true },
  ];
  const FACETS: ReadonlyArray<Facet<Item>> = [
    {
      key: "kind",
      label: "Kind",
      values: (i) => [i.kind],
      order: ["y", "x"],
      labelOf: (v) => v.toUpperCase(),
    },
    { key: "tag", label: "Tag", values: (i) => i.tags, max: 2 },
    { key: "hot", label: "Hot", values: (i) => (i.hot ? ["hot"] : []) },
  ];
  const none: Filters = { query: "", picked: {}, sort: "a" };
  const with_ = (picked: Filters["picked"], query = ""): Filters => ({ ...none, picked, query });
  const all = () => true;

  describe("chipGroups", () => {
    it("counts each chip against the other facets and the search, in the facet's order, with labels", () => {
      const g = chipGroups(items, FACETS, {}, all);
      expect(g.map((x) => [x.key, x.chips.map((c) => [c.label, c.count])])).toEqual([
        [
          "kind",
          [
            ["Y", 2],
            ["X", 2],
          ],
        ],
        [
          "tag",
          [
            ["t1", 2],
            ["t2", 1],
          ],
        ],
        ["hot", [["hot", 2]]],
      ]);
    });
    it("a chip's count ignores its own facet, so a second pick in the same facet still shows what it adds", () => {
      const g = chipGroups(items, FACETS, { kind: ["x"], hot: ["hot"] }, all);
      expect(g.find((x) => x.key === "kind")!.chips.map((c) => c.count)).toEqual([1, 1]);
      expect(g.find((x) => x.key === "tag")!.chips.map((c) => c.count)).toEqual([1, 1]);
      expect(g.find((x) => x.key === "hot")!.chips.map((c) => c.count)).toEqual([1]);
    });
    it("the search narrows the counts but never which chips are offered", () => {
      const g = chipGroups(items, FACETS, {}, (i) => i.id === "c");
      expect(g.map((x) => [x.key, x.chips.map((c) => c.count)])).toEqual([
        ["kind", [1, 0]],
        ["tag", [0, 0]],
        ["hot", [0]],
      ]);
    });
    it("a chip every item has, or none has, is not offered; a facet with no chips left is dropped", () => {
      const same = items.map((i) => ({ ...i, kind: "x", hot: true }));
      expect(chipGroups(same, FACETS, {}, all).map((g) => g.key)).toEqual(["tag"]);
    });
    it("max keeps the most common chips", () => {
      const g = chipGroups(
        items,
        [{ key: "tag", label: "Tag", values: (i) => i.tags, max: 1 }],
        {},
        all,
      );
      expect(g[0]!.chips.map((c) => c.value)).toEqual(["t1"]);
    });
  });

  describe("passes and toggled", () => {
    it("any-of within a facet, all facets together, one facet skipped on request", () => {
      const picked = { kind: ["x"], tag: ["t2", "t3"] };
      expect(items.filter((i) => passes(FACETS, picked, i)).map((i) => i.id)).toEqual(["a"]);
      expect(items.filter((i) => passes(FACETS, picked, i, "kind")).map((i) => i.id)).toEqual([
        "a",
        "d",
      ]);
    });
    it("toggles a value on and off, dropping an empty facet", () => {
      const on = toggled(none, "kind", "x");
      expect(on.picked).toEqual({ kind: ["x"] });
      expect(toggled(on, "kind", "y").picked).toEqual({ kind: ["x", "y"] });
      expect(toggled(on, "kind", "x").picked).toEqual({});
    });
  });

  describe("offered", () => {
    it("drops picks the page does not show, keeps the ones it does, zero counts included", () => {
      const groups = chipGroups(items, FACETS, {}, (i) => i.id === "c");
      const f = with_({ kind: ["x", "zzz"], tag: ["t3"], nope: ["1"] }, "q");
      expect(offered(f, groups)).toEqual(with_({ kind: ["x"] }, "q"));
    });
  });

  describe("filter state", () => {
    it("knows when it narrows the list", () => {
      expect(isFiltering(none)).toBe(false);
      expect(isFiltering({ ...none, sort: "b" })).toBe(false);
      expect(isFiltering(with_({}, " x"))).toBe(true);
      expect(isFiltering(with_({ kind: ["x"] }))).toBe(true);
    });
    it("reads itself back from storage and shrugs off junk", () => {
      const f: Filters = { query: "sl", picked: { kind: ["x"] }, sort: "b" };
      expect(parseFilters(JSON.stringify(f), ["a", "b"])).toEqual(f);
      expect(parseFilters(null, ["a"])).toEqual(none);
      expect(parseFilters("{nope", ["a"])).toEqual(none);
      expect(
        parseFilters(
          JSON.stringify({ query: 3, picked: { kind: ["x", 4], tag: [] }, sort: "zzz" }),
          ["a"],
        ),
      ).toEqual(with_({ kind: ["x"] }));
    });
  });
});

describe("lib/fuzzy", () => {
  describe("matchWord", () => {
    it("a substring hits, best at a word start, and says where", () => {
      expect(matchWord("slack", "Slack")).toEqual({ score: 100, ranges: [[0, 5]] });
      expect(matchWord("draft", "Read and draft messages")!.ranges).toEqual([[9, 14]]);
      expect(matchWord("draft", "Read and draft messages")!.score).toBeGreaterThan(
        matchWord("raft", "Read and draft messages")!.score,
      );
    });
    it("letters in order hit, three or more of them, with the gaps marked", () => {
      expect(matchWord("slk", "Slack")).toEqual({
        score: 30 - 4 - 2,
        ranges: [
          [0, 2],
          [4, 5],
        ],
      });
      expect(matchWord("sk", "Slack")).toBeNull();
      expect(matchWord("xyz", "Slack")).toBeNull();
    });
    it("the tightest run wins over the leftmost one", () => {
      expect(matchWord("isue", "Jira issues and Confluence pages")!.ranges).toEqual([
        [5, 7],
        [8, 10],
      ]);
    });
    it("letters spread too far apart are no hit; an empty word hits nothing", () => {
      expect(matchWord("rem", "Read and draft messages")).toBeNull();
      expect(matchWord("", "Slack")).toBeNull();
    });
  });

  describe("matchFields", () => {
    const fields = [
      { text: "Slack", weight: 1 },
      { text: "Read and draft messages", weight: 0.8 },
      { text: "Salesforce", weight: 0.6 },
    ];
    it("no query matches everything with nothing to mark", () => {
      expect(matchFields("  ", fields)).toEqual({ score: 0, ranges: [[], [], []] });
    });
    it("every word must hit some field", () => {
      expect(matchFields("slack draft", fields)).not.toBeNull();
      expect(matchFields("salesforce", fields)).not.toBeNull();
      expect(matchFields("slack linear", fields)).toBeNull();
    });
    it("marks each field where it hit", () => {
      const m = matchFields("sla mess", fields)!;
      expect(m.ranges).toEqual([[[0, 3]], [[15, 19]], []]);
    });
    it("a hit in the first field outranks the second, which outranks the third", () => {
      const first = matchFields("deploy", [
        { text: "Deploy kit", weight: 1 },
        { text: "x", weight: 0.8 },
      ])!.score;
      const second = matchFields("deploy", [
        { text: "Ship", weight: 1 },
        { text: "deploy fast", weight: 0.8 },
      ])!.score;
      const third = matchFields("deploy", [
        { text: "Other", weight: 1 },
        { text: "Something", weight: 0.8 },
        { text: "Deploy Inc", weight: 0.6 },
      ])!.score;
      expect(first).toBeGreaterThan(second);
      expect(second).toBeGreaterThan(third);
    });
  });

  describe("merge and pieces", () => {
    it("joins overlapping ranges in order", () => {
      expect(
        merge([
          [5, 8],
          [0, 3],
          [2, 4],
          [8, 9],
        ]),
      ).toEqual([
        [0, 4],
        [5, 9],
      ]);
    });
    it("cuts text into plain and hit pieces", () => {
      expect(pieces("Slack", [[1, 3]])).toEqual([
        { text: "S", hit: false },
        { text: "la", hit: true },
        { text: "ck", hit: false },
      ]);
      expect(pieces("Slack", [])).toEqual([{ text: "Slack", hit: false }]);
      expect(pieces("Slack", [[0, 5]])).toEqual([{ text: "Slack", hit: true }]);
    });
  });
});

describe("lib/paths", () => {
  test("a typed path is a POSIX, home, drive or UNC path", () => {
    for (const raw of [
      "/Users/me/app",
      "~",
      "~/code",
      "C:\\src\\app",
      "c:/src/app",
      "\\\\server\\share\\app",
    ])
      expect(isTypedPath(raw)).toBe(true);
    for (const raw of ["app", "acme/widgets", "C:", "https://github.com/a/b", "github.com/a/b"])
      expect(isTypedPath(raw)).toBe(false);
  });

  test("the home folder reads ~ on macOS, Linux and Windows", () => {
    expect(tildify("/Users/me/code/app")).toBe("~/code/app");
    expect(tildify("/home/me")).toBe("~");
    expect(tildify("C:\\Users\\me\\code\\app")).toBe("~\\code\\app");
    expect(tildify("c:/users/me/code")).toBe("~/code");
    expect(tildify("D:\\work\\app")).toBe("D:\\work\\app");
    expect(tildify("/Users/me", false)).toBe("/Users/me");
    expect(tildify("C:\\Users\\me", false)).toBe("C:\\Users\\me");
    expect(tildify("C:\\Users\\me\\x", false)).toBe("~\\x");
  });

  test("names and parents in either separator", () => {
    expect(baseName("/Users/me/app/")).toBe("app");
    expect(baseName("C:\\src\\app")).toBe("app");
    expect(parentPath("/Users/me/app")).toBe("/Users/me");
    expect(parentPath("/app")).toBe("/");
    expect(parentPath("C:\\src\\app")).toBe("C:\\src");
    expect(parentPath("C:\\app")).toBe("C:\\");
    expect(pathKey("C:\\Src\\App")).toBe(pathKey("c:/src/app"));
  });
});

describe("lib/platform", () => {
  test("reads the OS from Chromium's client hints, navigator.platform or the user agent", () => {
    expect(osOf({ platform: "MacIntel" })).toBe("mac");
    expect(osOf({ platform: "iPad" })).toBe("mac");
    expect(osOf({ userAgentData: { platform: "macOS" }, platform: "" })).toBe("mac");
    expect(osOf({ userAgentData: { platform: "Windows" }, platform: "Win32" })).toBe("windows");
    expect(osOf({ platform: "Win32" })).toBe("windows");
    // A browser that reports nothing in navigator.platform still names Windows in its user agent.
    expect(
      osOf({
        platform: "",
        userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
      }),
    ).toBe("windows");
    expect(osOf({ userAgentData: { platform: "Linux" }, platform: "Linux x86_64" })).toBe("linux");
    expect(osOf({ platform: "" })).toBe("other");
    expect(osOf(undefined)).toBe("other");
  });

  test("names the computer and its file manager as the OS does", () => {
    expect([computerNoun("mac"), computerNoun("windows"), computerNoun("linux")]).toEqual([
      "Mac",
      "PC",
      "computer",
    ]);
    expect([revealLabelFor("mac"), revealLabelFor("windows"), revealLabelFor("linux")]).toEqual([
      "Reveal in Finder",
      "Show in File Explorer",
      "Show in file manager",
    ]);
  });
});

describe("lib/stale-chunk", () => {
  test("a chunk the browser can no longer fetch is told apart from a surface's own error", () => {
    // Chrome, Safari, Firefox, and Vite's CSS preload.
    expect(
      isStaleChunk(
        new TypeError(
          "Failed to fetch dynamically imported module: http://127.0.0.1:47251/assets/TerminalSurface-D7JoNa94.js",
        ),
      ),
    ).toBe(true);
    expect(isStaleChunk(new TypeError("Importing a module script failed."))).toBe(true);
    expect(
      isStaleChunk(
        new TypeError("error loading dynamically imported module: app://assets/Files-1.js"),
      ),
    ).toBe(true);
    expect(
      isStaleChunk(new Error("Unable to preload CSS for /assets/TerminalSurface-9RQJ1adl.css")),
    ).toBe(true);
    expect(isStaleChunk(new Error("Cannot read properties of undefined (reading 'path')"))).toBe(
      false,
    );
    expect(isStaleChunk("params do not match fs.read")).toBe(false);
  });
});
