import { filePreviewDelimiter, parseDelimitedPreview } from "./delimitedPreview.ts";
import {
  FILE_TEXT_PREVIEW_MAX_BYTES,
  decodeFilePreviewText,
  filePreviewKind,
  hostPreviewMimeTypeFromExtension,
  isWorkspaceAudioPreviewPath,
  isWorkspaceBrowserPreviewPath,
  isWorkspaceImagePreviewPath,
  isWorkspacePreviewEntryPath,
  isWorkspaceVideoPreviewPath,
  mediaKindFromPath,
} from "./filePreview.ts";
import {
  HTML_RENDER_DECK_TOKENS,
  HTML_RENDER_MAX_HEIGHT,
  htmlRenderFrameHeight,
  htmlRenderReferencesEqual,
  htmlRenderTheme,
  htmlRenderThemeFragment,
  htmlRenderThemeMessage,
  injectHtmlRenderBootstrap,
  readHtmlRenderContentHeight,
  readHtmlRenderKeyDown,
  readHtmlRenderLinkRequest,
  readHtmlRenderReference,
} from "./htmlRender.ts";
import { imageMimeType, isSvgAttachment } from "./image.ts";
import { readImageDimensions } from "./imageDimensions.ts";
import {
  MAX_GENERATED_IMAGES,
  isImageGeneration,
  readGeneratedImagePaths,
} from "./imageGeneration.ts";
import {
  PreviewUrlNormalizationError,
  isLoopbackHost,
  newPreviewTabId,
  normalizePreviewUrl,
  resolveAddressBarInput,
} from "./preview.ts";
import { PREVIEW_VIEWPORT_PRESETS, resolvePreviewViewport } from "./previewViewport.ts";
import {
  PROJECT_FAVICON_FALLBACK_MARKER,
  getProjectFaviconCacheKey,
  isProjectFaviconFallbackUrl,
} from "./projectFavicon.ts";
import { htmlRenderFromToolItem } from "./toolOutput.ts";
import { videoMimeType } from "./video.ts";
import { describe, expect, it, test } from "vitest";

describe("delimitedPreview", () => {
  // Ported from T3 Code (MIT), packages/shared/src/delimitedPreview.test.ts @ ab3a3cd1.

  describe("delimited file previews", () => {
    it("respects a specific MIME type before the extension", () => {
      expect(filePreviewDelimiter({ name: "data.CSV", mimeType: "text/plain" })).toBe(",");
      expect(filePreviewDelimiter({ name: "data.csv", mimeType: "application/pdf" })).toBeNull();
    });
    it("preserves quoted separators, escaped quotes, blank cells and line breaks", () => {
      expect(
        parseDelimitedPreview('\ufeffname,notes,empty\r\n"A, B","say ""hi""\nagain",\r\n', ","),
      ).toEqual({
        rows: [
          ["name", "notes", "empty"],
          ["A, B", 'say "hi"\nagain', ""],
        ],
        truncated: false,
      });
      expect(parseDelimitedPreview("one\ttwo\n\tthree", "\t").rows).toEqual([
        ["one", "two"],
        ["", "three"],
      ]);
    });
    describe.each([",", "\t"] as const)("with delimiter %j", (delimiter) => {
      it("preserves a final quoted empty record without requiring a line ending", () => {
        for (const ending of ["", "\n", "\r\n"]) {
          expect(parseDelimitedPreview(`name\r\nAlice\r\n""${ending}`, delimiter)).toEqual({
            rows: [["name"], ["Alice"], [""]],
            truncated: false,
          });
        }
        expect(parseDelimitedPreview('""', delimiter)).toEqual({
          rows: [[""]],
          truncated: false,
        });
      });
      it("does not invent records for empty input or a trailing line ending", () => {
        for (const prefix of ["", "\ufeff"]) {
          expect(parseDelimitedPreview(prefix, delimiter).rows).toEqual([]);
          expect(parseDelimitedPreview(`${prefix}name\r\n`, delimiter).rows).toEqual([["name"]]);
          expect(parseDelimitedPreview(`${prefix}""`, delimiter).rows).toEqual([[""]]);
        }
      });
      it("keeps a quoted empty record at the row limit", () => {
        const text = `${"name\n".repeat(99)}""`;
        const preview = parseDelimitedPreview(text, delimiter);
        expect(preview.rows).toHaveLength(100);
        expect(preview.rows.at(-1)).toEqual([""]);
        expect(preview.truncated).toBe(false);
        expect(parseDelimitedPreview(`${text}\nextra`, delimiter).truncated).toBe(true);
      });
    });
    it("bounds rows, columns and cell length and reports partial content", () => {
      const table = parseDelimitedPreview(
        Array.from({ length: 101 }, () =>
          Array.from({ length: 31 }, () => "x".repeat(2001)).join(","),
        ).join("\n"),
        ",",
      );
      expect(table.truncated).toBe(true);
      expect(table.rows).toHaveLength(100);
      expect(table.rows[0]).toHaveLength(30);
      expect(table.rows[0]?.[0]).toHaveLength(2000);
      expect(parseDelimitedPreview('a,"unfinished', ",").truncated).toBe(true);
    });
  });
});

describe("filePreview", () => {
  // Ported from T3 Code (MIT), packages/shared/src/filePreview.test.ts @ ab3a3cd1.

  describe("workspace file previews", () => {
    it.each(["report.html", "report.HTM", "document#draft.pdf", "reports?old/document.pdf"])(
      "recognizes browser preview path %s",
      (path) => {
        expect(isWorkspaceBrowserPreviewPath(path)).toBe(true);
        expect(isWorkspacePreviewEntryPath(path)).toBe(true);
      },
    );

    it.each([
      "icon.png",
      "photo.JPEG",
      "animation.gif",
      "vector#mark.svg",
      "photo?edited.JPEG",
      "images#archive/icon.png",
      "texture.webp",
      "image.avif",
    ])("recognizes image preview path %s", (path) => {
      expect(isWorkspaceImagePreviewPath(path)).toBe(true);
      expect(isWorkspacePreviewEntryPath(path)).toBe(true);
    });

    it.each([
      "README.md",
      "src/index.ts",
      "image.png.ts",
      "png",
      "image.png#notes.txt",
      "image.svg?notes.txt",
      "document.pdf?download=1",
      "report.html#notes.txt",
      "image%2Epng",
    ])("rejects non-preview path %s", (path) => {
      expect(isWorkspacePreviewEntryPath(path)).toBe(false);
    });

    it("serves audio in place from the host like video and browser documents", () => {
      expect(isWorkspaceAudioPreviewPath("notes/recording.WAV")).toBe(true);
      expect(isWorkspaceAudioPreviewPath("recording.wav.ts")).toBe(false);
      expect(hostPreviewMimeTypeFromExtension(".m4a")).toBe("audio/mp4");
      expect(hostPreviewMimeTypeFromExtension(".mp4")).toBe("video/mp4");
      expect(hostPreviewMimeTypeFromExtension(".txt")).toBeNull();
    });
  });

  describe("media path parsing", () => {
    it.each([
      ["https://cdn.example/clip.webm?download=1#t=2", "video"],
      ["https://example.com/download?name=recording.mp4", null],
      ["https://example.png", null],
      ["images%2Fresult%2Epng", "image"],
      ["images/result%23v2.png", "image"],
      ["images/result.png%23secret.txt", null],
      ["images/result.png%3Fsecret.txt", null],
      ["/tmp/100%.png", "image"],
    ])("classifies the decoded pathname of %s", (source, kind) => {
      expect(mediaKindFromPath(source)).toBe(kind);
    });

    it.each([
      ["recording.mp4#t=2", "video", false],
      ["recording%2Emp4", "video", false],
      ["recording#take2.mp4", null, true],
      ["recording?take2.mp4", null, true],
    ])("distinguishes authored URLs from literal filenames in %s", (source, kind, literalVideo) => {
      expect(mediaKindFromPath(source)).toBe(kind);
      expect(isWorkspaceVideoPreviewPath(source)).toBe(literalVideo);
    });
  });

  describe("attachment preview classification", () => {
    it.each([
      ["example.json", "application/octet-stream", "text"],
      ["README.md", "text/plain", "markdown"],
      ["component.tsx", "", "text"],
      ["report.pdf", "application/pdf", "pdf"],
      ["page.HTML", "", "html"],
      ["recording.mp3", "", "audio"],
      ["payload", "application/problem+json", "text"],
      ["archive.zip", "application/zip", "unsupported"],
      ["misleading.json", "application/pdf", "pdf"],
      ["misleading.pdf", "application/zip", "unsupported"],
    ])("classifies %s (%s) as %s", (name, mimeType, expected) => {
      expect(filePreviewKind({ name, mimeType })).toBe(expected);
    });
    it("rejects binary and invalid UTF-8 data", () => {
      expect(() => decodeFilePreviewText(new Uint8Array([65, 0, 66]))).toThrow("binary");
      expect(() => decodeFilePreviewText(new Uint8Array([255]))).toThrow("UTF-8");
    });
    it("does not corrupt a multi-byte character at the preview boundary", () => {
      const bytes = new Uint8Array(FILE_TEXT_PREVIEW_MAX_BYTES + 1).fill(97);
      bytes[FILE_TEXT_PREVIEW_MAX_BYTES - 1] = 0xe2;
      bytes[FILE_TEXT_PREVIEW_MAX_BYTES] = 0x82;
      const preview = decodeFilePreviewText(bytes);
      expect(preview.truncated).toBe(true);
      expect(preview.text.endsWith("�")).toBe(false);
      expect(preview.text.length).toBe(FILE_TEXT_PREVIEW_MAX_BYTES - 1);
    });
  });
});

describe("htmlRender", () => {
  // Ported from T3 Code (MIT), packages/shared/src/htmlRender.test.ts @ ab3a3cd1.

  const reference = { attachmentId: "thread-abc-123.html", title: "Chart", height: 420 };

  describe("injectHtmlRenderBootstrap", () => {
    it("puts the theme ahead of the page's own head content", () => {
      const html =
        "<!doctype html><html><head><style>:root{--background:red}</style></head><body>x</body></html>";
      const injected = injectHtmlRenderBootstrap(html);
      const themeAt = injected.indexOf('<style id="t3-theme">');
      expect(themeAt).toBeGreaterThan(injected.indexOf("<head>"));
      expect(themeAt).toBeLessThan(injected.indexOf(":root{--background:red}"));
      expect(injected).toContain('<meta charset="utf-8">');
      expect(injected).toContain('name="viewport"');
    });

    it("wraps fragments without a head and keeps existing meta tags", () => {
      const fragment =
        '<meta charset="utf-8"><meta name="viewport" content="width=device-width"><p>hi</p>';
      const injected = injectHtmlRenderBootstrap(fragment);
      expect(injected.startsWith("<!doctype html><head>")).toBe(true);
      expect(injected.match(/charset/g)).toHaveLength(1);
      expect(injected.match(/name="viewport"/g)).toHaveLength(1);
      expect(injected.endsWith("<p>hi</p>")).toBe(true);
    });

    it.each(["textarea", "title", "xmp", "iframe", "noembed", "noframes", "noscript", "plaintext"])(
      "keeps the bootstrap outside %s content",
      (tag) => {
        const fragment = `<${tag}><head><meta name="viewport"></head></${tag}>`;
        const injected = injectHtmlRenderBootstrap(fragment);
        expect(injected.startsWith("<!doctype html><head>")).toBe(true);
        expect(injected.indexOf('<style id="t3-theme">')).toBeLessThan(
          injected.indexOf(`<${tag}>`),
        );
        expect(injected).toContain('<meta name="viewport" content="width=device-width');
        expect(injected.endsWith(fragment)).toBe(true);
      },
    );

    it.each([
      '<template><head><meta name="viewport"></head></template>',
      '<template><template>inner</template><head><meta name="viewport"></head></template>',
    ])("keeps the bootstrap outside inert template content: %s", (fragment) => {
      const injected = injectHtmlRenderBootstrap(fragment);
      expect(injected.startsWith("<!doctype html><head>")).toBe(true);
      expect(injected.indexOf('<style id="t3-theme">')).toBeLessThan(
        injected.indexOf("<template>"),
      );
      expect(injected).toContain('<meta name="viewport" content="width=device-width');
      expect(injected.endsWith(fragment)).toBe(true);
    });

    it("ignores tags written inside comments and scripts", () => {
      const html =
        '<!-- copy <head> and <meta name="viewport"> here --><html><head>' +
        "<script>const tag = '<meta name=\"viewport\">';</script></head><body>x</body></html>";
      const injected = injectHtmlRenderBootstrap(html);
      expect(injected.indexOf('<style id="t3-theme">')).toBeGreaterThan(
        injected.indexOf("<html><head>"),
      );
      expect(injected).toContain('<meta name="viewport" content="width=device-width');
    });
  });

  describe("readHtmlRenderLinkRequest", () => {
    it("accepts only http(s) URLs in an MCP Apps ui/open-link request", () => {
      const link = (url: unknown, modifiers = {}) => ({
        jsonrpc: "2.0",
        id: 1,
        method: "ui/open-link",
        params: { url, ...modifiers },
      });
      expect(readHtmlRenderLinkRequest(link("https://example.com/a"))).toEqual({
        id: 1,
        url: "https://example.com/a",
        metaKey: false,
        ctrlKey: false,
      });
      expect(
        readHtmlRenderLinkRequest(link("https://example.com/a", { metaKey: true, ctrlKey: "yes" })),
      ).toEqual({ id: 1, url: "https://example.com/a", metaKey: true, ctrlKey: false });
      expect(readHtmlRenderLinkRequest(link("javascript:alert(1)"))).toBeUndefined();
      expect(readHtmlRenderLinkRequest(link("file:///etc/passwd"))).toBeUndefined();
      expect(
        readHtmlRenderLinkRequest({
          jsonrpc: "2.0",
          method: "ui/open-link",
          params: { url: "https://example.com" },
        }),
      ).toBeUndefined();
      expect(
        readHtmlRenderLinkRequest({ type: "t3-html-render-link", url: "https://example.com" }),
      ).toBeUndefined();
    });
  });

  describe("readHtmlRenderKeyDown", () => {
    it("reads the key of a keydown notification and nothing else", () => {
      const notification = (params: unknown) => ({
        jsonrpc: "2.0",
        method: "t3/notifications/keydown",
        params,
      });
      expect(
        readHtmlRenderKeyDown(notification({ key: "k", code: "KeyK", metaKey: true })),
      ).toEqual({
        key: "k",
        code: "KeyK",
        metaKey: true,
        ctrlKey: false,
        shiftKey: false,
        altKey: false,
        repeat: false,
      });
      expect(readHtmlRenderKeyDown(notification({ key: 1, code: "KeyK" }))).toBeUndefined();
      expect(
        readHtmlRenderKeyDown({ jsonrpc: "2.0", method: "ui/open-link", params: { key: "k" } }),
      ).toBeUndefined();
    });
  });

  describe("readHtmlRenderContentHeight", () => {
    it("reads only the height of an MCP Apps size-changed notification", () => {
      const notification = (params: unknown) => ({
        jsonrpc: "2.0",
        method: "ui/notifications/size-changed",
        params,
      });
      expect(readHtmlRenderContentHeight(notification({ height: 412 }))).toBe(412);
      expect(readHtmlRenderContentHeight(notification({ height: "412" }))).toBe(undefined);
      expect(readHtmlRenderContentHeight(notification({ height: 0 }))).toBe(undefined);
      expect(readHtmlRenderContentHeight({ ...notification({ height: 412 }), method: "x" })).toBe(
        undefined,
      );
    });
  });

  describe("htmlRenderThemeMessage", () => {
    it("is an MCP Apps host-context-changed notification carrying the theme variables", () => {
      const theme = htmlRenderTheme(HTML_RENDER_DECK_TOKENS.dark, "dark");
      expect(htmlRenderThemeMessage(theme)).toEqual({
        jsonrpc: "2.0",
        method: "ui/notifications/host-context-changed",
        params: { theme: "dark", styles: { variables: theme.variables } },
      });
    });
  });

  describe("htmlRenderTheme", () => {
    it("exposes the brand as --accent, the app's chart series, and a decodable fragment", () => {
      const theme = htmlRenderTheme({ primary: "1 2% 3%", "chart-2": "4 5% 6%" }, "light");
      expect(theme.variables["--accent"]).toBe("hsl(1 2% 3%)");
      expect(theme.variables["--chart-2"]).toBe("hsl(4 5% 6%)");
      expect(theme.variables["--chart-6"]).toBe(
        `hsl(${HTML_RENDER_DECK_TOKENS.light["chart-other"]})`,
      );
      expect(theme.variables["--destructive-surface"]).toBe(
        `hsl(${HTML_RENDER_DECK_TOKENS.light.destructive} / 0.12)`,
      );
      const fragment = htmlRenderThemeFragment(theme);
      expect(JSON.parse(decodeURIComponent(fragment.slice("#t3-theme=".length)))).toEqual(theme);
      expect(fragment).not.toContain("&");
    });

    it("keeps a state colour's -foreground as text in that colour, as stored pages expect", () => {
      const { variables } = htmlRenderTheme(HTML_RENDER_DECK_TOKENS.light, "light");
      for (const state of ["destructive", "warning", "success", "info"]) {
        expect(variables[`--${state}-foreground`]).toBe(variables[`--${state}`]);
      }
    });

    it("falls back to the deck for a token the theme leaves unset", () => {
      expect(htmlRenderTheme({ background: "  " }, "dark").variables["--background"]).toBe(
        `hsl(${HTML_RENDER_DECK_TOKENS.dark.background})`,
      );
    });
  });

  describe("readHtmlRenderReference", () => {
    it("clamps height and rejects malformed references", () => {
      expect(readHtmlRenderReference({ ...reference, height: 99_999 })?.height).toBe(2000);
      expect(readHtmlRenderReference({ ...reference, title: "  " })?.title).toBe("HTML");
      expect(readHtmlRenderReference({ ...reference, attachmentId: 4 })).toBeUndefined();
      expect(readHtmlRenderReference({ ...reference, height: Number.NaN })).toBeUndefined();
    });
  });

  describe("htmlRenderFromToolItem", () => {
    const result = { htmlRender: reference, message: "Rendered above your reply." };

    it("reads the reference from each provider's result envelope", () => {
      for (const [toolName, output] of [
        ["mcp__caveman-code__html_render", [{ type: "text", text: JSON.stringify(result) }]],
        ["caveman-code.html_render", { structuredContent: result, content: [] }],
        ["caveman-code-thread_1_html_render", JSON.stringify(result)],
        ["html_render", result],
        ["mcp__t3-code__html_render", [{ type: "text", text: JSON.stringify(result) }]],
        ["t3-code.html_render", { structuredContent: result, content: [] }],
        ["t3-code-thread_1_html_render", JSON.stringify(result)],
      ] as const) {
        expect(htmlRenderFromToolItem({ toolName, output })).toEqual(reference);
      }
    });

    it("ignores other tools and failed calls", () => {
      expect(
        htmlRenderFromToolItem({ toolName: "mcp__caveman-code__html_preview", output: result }),
      ).toBe(undefined);
      expect(htmlRenderFromToolItem({ toolName: "mcp__other__html_render", output: result })).toBe(
        undefined,
      );
      expect(
        htmlRenderFromToolItem({ toolName: "html_render", output: { ...result, isError: true } }),
      ).toBeUndefined();
    });
  });

  describe("htmlRenderFrameHeight", () => {
    const measured = readHtmlRenderReference({
      ...reference,
      height: 1500,
      heights: [
        [728, 1403],
        [390, 1290],
        [1000, 1660],
      ],
    })!;

    it("takes the taller neighbor between measured widths and holds the ends", () => {
      expect(measured.heights?.map(([width]) => width)).toEqual([390, 728, 1000]);
      expect(htmlRenderFrameHeight(measured, 728)).toBe(1403);
      expect(htmlRenderFrameHeight(measured, 559)).toBe(1403);
      expect(htmlRenderFrameHeight(measured, 320)).toBe(1290);
    });

    it("takes the taller layout when a breakpoint falls between measured widths", () => {
      // 900px tall below a 600px media query, 450px above it.
      const responsive = readHtmlRenderReference({
        ...reference,
        height: 2000,
        heights: [
          [520, 900],
          [640, 450],
        ],
      })!;
      expect(htmlRenderFrameHeight(responsive, 590)).toBe(900);
      expect(htmlRenderFrameHeight(responsive, 640)).toBe(450);
    });

    it("fits a page the client lays out taller than the server measured", () => {
      // The agent passed contentHeight at the column width, so the page should never scroll.
      const fitted = { ...measured, height: 1403 };
      expect(htmlRenderFrameHeight(fitted, 728, 1415)).toBe(1415);
      expect(htmlRenderFrameHeight(fitted, 1400)).toBe(1660);
      expect(htmlRenderFrameHeight(fitted, 728, 5000)).toBe(HTML_RENDER_MAX_HEIGHT);
    });

    it("keeps the agent's height when it asked for a scrolling frame or the page is unmeasured", () => {
      const scrolling = { ...measured, height: 600 };
      expect(htmlRenderFrameHeight(scrolling, 728, 1415)).toBe(600);
      expect(htmlRenderFrameHeight(scrolling, 1400)).toBe(600);
      expect(htmlRenderFrameHeight(reference, 728)).toBe(reference.height);
      expect(htmlRenderFrameHeight(reference, 728, 900)).toBe(reference.height);
      expect(htmlRenderFrameHeight(reference, 728, 300)).toBe(300);
    });

    it("drops a malformed table and compares tables by value", () => {
      expect(readHtmlRenderReference({ ...reference, heights: [[728, "x"]] })?.heights).toBe(
        undefined,
      );
      const copy = readHtmlRenderReference(JSON.parse(JSON.stringify(measured)))!;
      expect(htmlRenderReferencesEqual(measured, copy)).toBe(true);
      expect(htmlRenderReferencesEqual(measured, { ...copy, heights: [[390, 1290]] })).toBe(false);
    });
  });
});

describe("image", () => {
  // Ported from T3 Code (MIT), packages/shared/src/image.test.ts @ ab3a3cd1.

  describe("imageMimeType", () => {
    it("recognizes a picture the file picker left untyped", () => {
      // The document picker types every pick as a plain file, often with no mime at all.
      expect(imageMimeType({ name: "IMG_4997.PNG", mimeType: "" })).toBe("image/png");
      expect(imageMimeType({ name: "shot.jpg", mimeType: "application/octet-stream" })).toBe(
        "image/jpeg",
      );
    });

    it("trusts a declared supported type", () => {
      expect(imageMimeType({ name: "no-extension", mimeType: "image/webp" })).toBe("image/webp");
      expect(imageMimeType({ name: "x.png", mimeType: "image/png; charset=binary" })).toBe(
        "image/png",
      );
    });

    it("leaves images the provider cannot accept as files", () => {
      // Promoting these would put an attachment on the image path that cannot be sent.
      expect(imageMimeType({ name: "scan.heic", mimeType: "image/heic" })).toBeNull();
      expect(imageMimeType({ name: "logo.svg", mimeType: "image/svg+xml" })).toBeNull();
    });

    it("leaves documents and videos alone", () => {
      expect(imageMimeType({ name: "notes.txt", mimeType: "text/plain" })).toBeNull();
      expect(imageMimeType({ name: "clip.mp4", mimeType: "video/mp4" })).toBeNull();
      expect(imageMimeType({ name: "noext", mimeType: "" })).toBeNull();
    });
  });

  describe("legacy attachments", () => {
    it("recognizes a picture that was sent before pictures were typed by content", () => {
      // Older messages recorded these as plain files; the bytes are still a picture, so the
      // chat view can render a thumbnail rather than a download row.
      expect(imageMimeType({ name: "IMG_4996.PNG", mimeType: "application/octet-stream" })).toBe(
        "image/png",
      );
      expect(imageMimeType({ name: "1000000020.png", mimeType: "" })).toBe("image/png");
    });
  });

  describe("a declared non-image type", () => {
    it("wins over a misleading picture extension", () => {
      // The filename fallback exists for attachments whose type was never recorded. A definite
      // type is what the file actually is, so a `.png` name cannot promote a PDF to a picture.
      expect(imageMimeType({ name: "report.png", mimeType: "application/pdf" })).toBeNull();
      expect(imageMimeType({ name: "archive.jpg", mimeType: "application/zip" })).toBeNull();
      expect(imageMimeType({ name: "clip.png", mimeType: "video/mp4" })).toBeNull();
    });

    it("still falls back when the type is absent or generic", () => {
      expect(imageMimeType({ name: "IMG_4996.PNG", mimeType: "application/octet-stream" })).toBe(
        "image/png",
      );
      expect(imageMimeType({ name: "1000000020.png", mimeType: "" })).toBe("image/png");
    });
  });

  describe("isSvgAttachment", () => {
    it("recognizes SVG previews without promoting them to provider images", () => {
      for (const mimeType of [
        "image/svg+xml",
        "IMAGE/SVG+XML; charset=utf-8",
        "",
        "application/octet-stream",
      ]) {
        const attachment = { name: "diagram.SVG", mimeType };
        expect(isSvgAttachment(attachment)).toBe(true);
        expect(imageMimeType(attachment)).toBeNull();
      }
      expect(isSvgAttachment({ name: "diagram.svg", mimeType: "application/pdf" })).toBe(false);
      expect(isSvgAttachment({ name: "photo.png", mimeType: "image/png" })).toBe(false);
    });
  });
});

describe("imageDimensions", () => {
  // Ported from T3 Code (MIT), packages/shared/src/imageDimensions.test.ts @ ab3a3cd1.

  function bytes(...parts: ReadonlyArray<number | string | ReadonlyArray<number>>): Uint8Array {
    const out: number[] = [];
    for (const part of parts) {
      if (typeof part === "string") for (const c of part) out.push(c.charCodeAt(0));
      else if (typeof part === "number") out.push(part);
      else out.push(...part);
    }
    return Uint8Array.from(out);
  }

  const u32 = (n: number) => [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
  const u16 = (n: number) => [(n >>> 8) & 0xff, n & 0xff];
  const u16le = (n: number) => [n & 0xff, (n >>> 8) & 0xff];

  describe("readImageDimensions", () => {
    it("reads a PNG IHDR", () => {
      const png = bytes(
        [0x89],
        "PNG",
        [0x0d, 0x0a, 0x1a, 0x0a],
        u32(13),
        "IHDR",
        u32(1600),
        u32(900),
      );
      expect(readImageDimensions(png)).toEqual({ width: 1600, height: 900 });
    });

    it("reads a GIF logical screen", () => {
      expect(readImageDimensions(bytes("GIF89a", u16le(320), u16le(240)))).toEqual({
        width: 320,
        height: 240,
      });
    });

    it("reads a JPEG start-of-frame after an APP segment", () => {
      const app1 = bytes([0xff, 0xe1], u16(2 + 6), "Exif\0\0");
      const sof0 = bytes([0xff, 0xc0], u16(17), [8], u16(1400), u16(720));
      expect(readImageDimensions(bytes([0xff, 0xd8], [...app1], [...sof0]))).toEqual({
        width: 720,
        height: 1400,
      });
    });

    it("swaps the axes for a JPEG whose EXIF orientation rotates it 90 degrees", () => {
      // Big-endian TIFF with one IFD0 entry: tag 0x0112 (orientation), SHORT, count 1, value 6.
      const tiff = [
        0x4d, 0x4d, 0x00, 0x2a, 0x00, 0x00, 0x00, 0x08, 0x00, 0x01, 0x01, 0x12, 0x00, 0x03, 0x00,
        0x00, 0x00, 0x01, 0x00, 0x06, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
      ];
      const exif = ["Exif\0\0", tiff] as const;
      const app1 = bytes([0xff, 0xe1], u16(2 + 6 + tiff.length), ...exif);
      const sof0 = bytes([0xff, 0xc0], u16(17), [8], u16(3024), u16(4032));
      expect(readImageDimensions(bytes([0xff, 0xd8], [...app1], [...sof0]))).toEqual({
        width: 3024,
        height: 4032,
      });
      // A later XMP APP1 segment must not clear the rotation.
      const xmp = bytes([0xff, 0xe1], u16(2 + 29), "http://ns.adobe.com/xap/1.0/\0");
      expect(readImageDimensions(bytes([0xff, 0xd8], [...app1], [...xmp], [...sof0]))).toEqual({
        width: 3024,
        height: 4032,
      });
      // Orientation 1 leaves the frame size alone.
      const upright = [...tiff];
      upright[19] = 0x01;
      const app1Upright = bytes([0xff, 0xe1], u16(2 + 6 + upright.length), "Exif\0\0", upright);
      expect(readImageDimensions(bytes([0xff, 0xd8], [...app1Upright], [...sof0]))).toEqual({
        width: 4032,
        height: 3024,
      });
    });

    it("steps over standalone TEM and restart markers", () => {
      const sof0 = bytes([0xff, 0xc0], u16(17), [8], u16(10), u16(20));
      expect(
        readImageDimensions(bytes([0xff, 0xd8], [0xff, 0x01], [0xff, 0xd3], [...sof0])),
      ).toEqual({ width: 20, height: 10 });
    });

    it("does not mistake a Huffman table marker for a frame", () => {
      const dht = bytes([0xff, 0xc4], u16(4), [0, 0]);
      const sof2 = bytes([0xff, 0xc2], u16(17), [8], u16(10), u16(20));
      expect(readImageDimensions(bytes([0xff, 0xd8], [...dht], [...sof2]))).toEqual({
        width: 20,
        height: 10,
      });
    });

    it("reads each WebP container flavour", () => {
      const riff = (chunk: string, body: ReadonlyArray<number>) =>
        bytes("RIFF", u32(0), "WEBP", chunk, u32(body.length), body);
      // VP8: frame tag (3), start code (3), then 14-bit width and height.
      expect(
        readImageDimensions(
          riff("VP8 ", [0, 0, 0, 0x9d, 0x01, 0x2a, ...u16le(800), ...u16le(600)]),
        ),
      ).toEqual({ width: 800, height: 600 });
      // VP8L: signature 0x2f, then width-1 (14 bits) and height-1 (14 bits) packed LE.
      const packed = (800 - 1) | ((600 - 1) << 14);
      expect(
        readImageDimensions(
          riff("VP8L", [
            0x2f,
            packed & 0xff,
            (packed >>> 8) & 0xff,
            (packed >>> 16) & 0xff,
            (packed >>> 24) & 0xff,
          ]),
        ),
      ).toEqual({ width: 800, height: 600 });
      // VP8X: flags (4), then 24-bit width-1 and height-1.
      expect(
        readImageDimensions(
          riff("VP8X", [
            0,
            0,
            0,
            0,
            799 & 0xff,
            (799 >> 8) & 0xff,
            0,
            599 & 0xff,
            (599 >> 8) & 0xff,
            0,
          ]),
        ),
      ).toEqual({ width: 800, height: 600 });
    });

    it("returns null for unsupported, truncated, or zero-sized input", () => {
      expect(readImageDimensions(bytes("<svg xmlns='http://www.w3.org/2000/svg'/>"))).toBeNull();
      expect(readImageDimensions(bytes([0x89], "PNG"))).toBeNull();
      expect(readImageDimensions(bytes("GIF89a", u16le(0), u16le(240)))).toBeNull();
      expect(readImageDimensions(bytes([0xff, 0xd8], [0xff, 0xd9]))).toBeNull();
      expect(readImageDimensions(new Uint8Array())).toBeNull();
    });
  });
});

describe("imageGeneration", () => {
  describe("bounded generated-image references", () => {
    test("keeps eight whole paths in order, including Windows and spaces", () => {
      const paths = [
        "C:\\work\\first.PNG",
        "/tmp/a moon.webp",
        ...Array.from({ length: 6 }, (_, i) => `/tmp/${i}.png`),
      ];
      expect(paths).toHaveLength(MAX_GENERATED_IMAGES);
      expect(readGeneratedImagePaths(paths)).toEqual(paths);
      expect(readGeneratedImagePaths(paths)).not.toBe(paths);
    });
    test.each([
      null,
      [],
      "x.png",
      Array(9).fill("/tmp/a.png"),
      [42],
      [""],
      ["/tmp/bad\0.png"],
      ["https://example.com/a.png"],
      ["file:///etc/a.png"],
      ["data:image/png;base64,AAAA.png"],
      ["//server/share/a.png"],
      ["\\\\server\\share\\a.png"],
      ["/tmp/a.svg"],
      ["/" + "x".repeat(4_096) + ".png"],
      ["/" + "月".repeat(1_400) + ".png"],
      Array(8).fill("/" + "x".repeat(1_100) + ".png"),
    ])("rejects malformed, network, active-media and over-budget references (%#)", (paths) => {
      expect(readGeneratedImagePaths(paths)).toBeUndefined();
    });
    test("the shared classifier is specific to generation, including MCP/dynamic namespaces", () => {
      for (const name of [
        "image_generation",
        "images.generate_image",
        "mcp__studio__generate_images",
        "art/imageGeneration",
        "imagegen",
      ])
        expect(isImageGeneration(name)).toBe(true);
      for (const name of [
        "imageView",
        "view_image",
        "image_generation_extra",
        "browser.screenshot",
        "my_generate_image",
      ])
        expect(isImageGeneration(name)).toBe(false);
    });
  });
});

describe("preview", () => {
  // Ported from T3 Code (MIT), packages/shared/src/preview.test.ts @ ab3a3cd1.

  describe("resolveAddressBarInput", () => {
    it.each([
      [
        "localhost:3000/?next=https://example.com",
        "http://localhost:3000/?next=https://example.com",
      ],
      ["127.0.0.1:3000/#https://example.com", "http://127.0.0.1:3000/#https://example.com"],
      ["example.com/https://example.org", "https://example.com/https://example.org"],
    ])("opens the outer address when it contains another URL: %s", (input, expected) => {
      expect(resolveAddressBarInput(input)).toBe(expected);
    });

    it("opens what users type as addresses", () => {
      expect(resolveAddressBarInput("localhost:5173")).toBe("http://localhost:5173/");
      expect(resolveAddressBarInput("127.0.0.1:3000/path")).toBe("http://127.0.0.1:3000/path");
      expect(resolveAddressBarInput("my-box.tailnet.ts.net")).toBe(
        "https://my-box.tailnet.ts.net/",
      );
      expect(resolveAddressBarInput("cnn.com")).toBe("https://cnn.com/");
      expect(resolveAddressBarInput("devbox:8080")).toBe("https://devbox:8080/");
      expect(resolveAddressBarInput(" https://example.com/a b ")).toBe("https://example.com/a%20b");
      expect(resolveAddressBarInput("example.com:8080")).toBe("https://example.com:8080/");
      expect(resolveAddressBarInput("[::1]:3000")).toBe("http://[::1]:3000/");
      expect(resolveAddressBarInput("192.168.1.5:3000")).toBe("https://192.168.1.5:3000/");
    });

    it("searches for text that is not an address", () => {
      expect(resolveAddressBarInput("weather")).toBe("https://duckduckgo.com/?q=weather");
      expect(resolveAddressBarInput("how to center a div")).toBe(
        "https://duckduckgo.com/?q=how%20to%20center%20a%20div",
      );
      expect(resolveAddressBarInput("what is cnn.com")).toBe(
        "https://duckduckgo.com/?q=what%20is%20cnn.com",
      );
      expect(resolveAddressBarInput("what is https://example.com")).toBe(
        "https://duckduckgo.com/?q=what%20is%20https%3A%2F%2Fexample.com",
      );
      expect(resolveAddressBarInput("what is 10:30")).toBe(
        "https://duckduckgo.com/?q=what%20is%2010%3A30",
      );
      expect(resolveAddressBarInput("note: buy milk")).toBe(
        "https://duckduckgo.com/?q=note%3A%20buy%20milk",
      );
    });

    it("still rejects empty input and unsupported schemes", () => {
      expect(() => resolveAddressBarInput("  ")).toThrow(PreviewUrlNormalizationError);
      expect(() => resolveAddressBarInput("ftp://example.com")).toThrow(
        PreviewUrlNormalizationError,
      );
      expect(() => resolveAddressBarInput("mailto:alice@example.com")).toThrow(
        PreviewUrlNormalizationError,
      );
      expect(() => resolveAddressBarInput("data:text/plain,hello")).toThrow(
        PreviewUrlNormalizationError,
      );
      // A known scheme with a numeric payload is not a host and port.
      for (const input of ["ftp:21", "tel:5551234"]) {
        expect(() => resolveAddressBarInput(input)).toThrow(PreviewUrlNormalizationError);
      }
      expect(resolveAddressBarInput("devbox:8080")).toBe("https://devbox:8080/");
    });
  });

  describe("newPreviewTabId", () => {
    it("returns a unique tab id every call", () => {
      const a = newPreviewTabId();
      const b = newPreviewTabId();
      expect(a).not.toBe(b);
      expect(a.startsWith("tab_")).toBe(true);
    });
  });

  describe("isLoopbackHost", () => {
    it.each(["localhost", "127.0.0.1", "0.0.0.0", "::1", "[::1]"])("%s is loopback", (host) => {
      expect(isLoopbackHost(host)).toBe(true);
    });

    it.each(["example.com", "192.168.1.10", "10.0.0.1", ""])("%s is not loopback", (host) => {
      expect(isLoopbackHost(host)).toBe(false);
    });
  });

  describe("normalizePreviewUrl", () => {
    it("treats bare loopback hosts as http", () => {
      expect(normalizePreviewUrl("localhost:5173")).toBe("http://localhost:5173/");
      expect(normalizePreviewUrl("127.0.0.1:3000")).toBe("http://127.0.0.1:3000/");
    });

    it("treats bare public hosts as https", () => {
      expect(normalizePreviewUrl("example.com")).toBe("https://example.com/");
    });

    it("keeps about:blank, the empty tab an agent opens to reset one", () => {
      expect(normalizePreviewUrl("about:blank")).toBe("about:blank");
      expect(normalizePreviewUrl(" About:Blank ")).toBe("about:blank");
    });

    it("respects explicit schemes", () => {
      expect(normalizePreviewUrl("https://localhost:5173")).toBe("https://localhost:5173/");
      expect(normalizePreviewUrl("http://example.com/path?q=1")).toBe(
        "http://example.com/path?q=1",
      );
    });

    it("rejects empty input", () => {
      try {
        normalizePreviewUrl("   ");
        expect.unreachable("expected URL normalization to fail");
      } catch (error) {
        expect(error).toBeInstanceOf(PreviewUrlNormalizationError);
        expect(error).toMatchObject({ inputLength: 3, reason: "empty" });
        expect(error).not.toHaveProperty("rawUrl");
        expect("cause" in (error as object)).toBe(false);
      }
    });

    it("rejects unsupported protocols", () => {
      try {
        normalizePreviewUrl("ftp://example.com");
        expect.unreachable("expected URL normalization to fail");
      } catch (error) {
        expect(error).toBeInstanceOf(PreviewUrlNormalizationError);
        expect(error).toMatchObject({
          inputLength: "ftp://example.com".length,
          reason: "unsupported-protocol",
          protocol: "ftp:",
        });
      }
    });

    // Ours keeps about:blank (above), so the refused URL here is another scheme.
    it("tells agents how to open a blank tab and which URLs are accepted", () => {
      expect(() => normalizePreviewUrl("ftp://example.com")).toThrow(
        /preview_open, omit url when creating a new tab[^.]*blank tab/i,
      );
      expect(() => normalizePreviewUrl("ftp://example.com")).toThrow(/http\(s\)/i);
      expect(() => normalizePreviewUrl("ftp://example.com")).toThrow(/schemeless host/i);
    });

    it("rejects unparseable input without retaining credentials or tokens", () => {
      const rawUrl = "https://user:password@example.com:bad/path?access_token=secret#fragment";
      try {
        normalizePreviewUrl(rawUrl);
        expect.unreachable("expected URL normalization to fail");
      } catch (error) {
        expect(error).toBeInstanceOf(PreviewUrlNormalizationError);
        expect(error).toMatchObject({
          inputLength: rawUrl.length,
          reason: "parse",
          protocol: "https:",
        });
        expect(error).not.toHaveProperty("rawUrl");
        expect((error as PreviewUrlNormalizationError).cause).toBeInstanceOf(Error);
        expect((error as PreviewUrlNormalizationError).message).not.toContain(
          ((error as PreviewUrlNormalizationError).cause as Error).message,
        );
        expect((error as PreviewUrlNormalizationError).message).not.toMatch(
          /user|password|access_token|secret|fragment/,
        );
      }
    });

    it("reports explicit non-web schemes instead of reading them as a host", () => {
      // Ours keeps about:blank itself (an empty tab); any other about: page is refused.
      for (const [rawUrl, protocol] of [
        ["about:config", "about:"],
        ["mailto:alice@example.com", "mailto:"],
        ["javascript:alert(1)", "javascript:"],
      ] as const) {
        expect(() => normalizePreviewUrl(rawUrl)).toThrow(
          expect.objectContaining({ reason: "unsupported-protocol", protocol }),
        );
      }
      expect(normalizePreviewUrl("localhost:3000")).toBe("http://localhost:3000/");
      expect(normalizePreviewUrl("devbox:8080")).toBe("https://devbox:8080/");
    });
  });
});

describe("previewViewport", () => {
  // Ported from T3 Code (MIT), packages/shared/src/previewViewport.test.ts @ ab3a3cd1.

  describe("previewViewport", () => {
    it("resolves fill and exact freeform viewports", () => {
      expect(resolvePreviewViewport({ mode: "fill" })).toEqual({ _tag: "fill" });
      expect(resolvePreviewViewport({ mode: "freeform", width: 1024, height: 768 })).toEqual({
        _tag: "freeform",
        width: 1024,
        height: 768,
      });
    });

    it("resolves device presets in either orientation", () => {
      expect(resolvePreviewViewport({ mode: "preset", preset: "iphone-12-pro" })).toEqual({
        _tag: "preset",
        width: 390,
        height: 844,
        presetId: "iphone-12-pro",
      });
      expect(
        resolvePreviewViewport({
          mode: "preset",
          preset: "iphone-12-pro",
          orientation: "landscape",
        }),
      ).toEqual({
        _tag: "preset",
        width: 844,
        height: 390,
        presetId: "iphone-12-pro",
      });
    });

    it("matches Chrome's standard device catalog ordering", () => {
      expect(PREVIEW_VIEWPORT_PRESETS.map((preset) => preset.label)).toEqual([
        "iPhone SE",
        "iPhone XR",
        "iPhone 12 Pro",
        "iPhone 14 Pro Max",
        "Pixel 7",
        "Samsung Galaxy S8+",
        "Samsung Galaxy S20 Ultra",
        "iPad Mini",
        "iPad Air",
        "iPad Pro",
        "Surface Pro 7",
        "Surface Duo",
        "Galaxy Z Fold 5",
        "Asus Zenbook Fold",
        "Samsung Galaxy A51/71",
        "Nest Hub",
        "Nest Hub Max",
      ]);
    });
  });
});

describe("projectFavicon", () => {
  // Ported from T3 Code (MIT), packages/shared/src/projectFavicon.test.ts @ ab3a3cd1.

  describe("project favicon", () => {
    it("uses the project and versioned filename as the cache identity", () => {
      const firstUrl =
        "https://environment.example/api/assets/first-signed-token/v1-20-favicon.svg";
      const refreshedUrl =
        "https://environment.example/api/assets/refreshed-signed-token/v1-20-favicon.svg";

      expect(getProjectFaviconCacheKey("environment-1", "/workspace", firstUrl)).toBe(
        getProjectFaviconCacheKey("environment-1", "/workspace", refreshedUrl),
      );
      expect(getProjectFaviconCacheKey("environment-1", "/workspace", firstUrl)).not.toBe(
        getProjectFaviconCacheKey(
          "environment-1",
          "/workspace",
          "https://environment.example/api/assets/refreshed-signed-token/v2-20-favicon.svg",
        ),
      );
      expect(getProjectFaviconCacheKey("environment-1", "/workspace", firstUrl)).not.toBe(
        getProjectFaviconCacheKey("environment-2", "/workspace", firstUrl),
      );
    });

    it("identifies fallback asset URLs by their dedicated filename", () => {
      expect(
        isProjectFaviconFallbackUrl(
          `https://environment.example/api/assets/signed-token/${PROJECT_FAVICON_FALLBACK_MARKER}`,
        ),
      ).toBe(true);
      expect(
        isProjectFaviconFallbackUrl(`/api/assets/signed-token/${PROJECT_FAVICON_FALLBACK_MARKER}`),
      ).toBe(true);
    });

    it("does not mistake real favicons or query parameters for fallbacks", () => {
      expect(
        isProjectFaviconFallbackUrl("https://environment.example/api/assets/token/favicon.svg"),
      ).toBe(false);
      expect(
        isProjectFaviconFallbackUrl(
          `https://environment.example/api/assets/token/favicon.svg?name=${PROJECT_FAVICON_FALLBACK_MARKER}`,
        ),
      ).toBe(false);
      expect(isProjectFaviconFallbackUrl(null)).toBe(false);
    });
  });
});

describe("video", () => {
  // Ported from T3 Code (MIT), packages/shared/src/video.test.ts @ ab3a3cd1.

  describe("videoMimeType", () => {
    it("recognizes a saved video with a generic picker MIME type", () => {
      expect(videoMimeType({ name: "Recording.MOV", mimeType: "application/octet-stream" })).toBe(
        "video/quicktime",
      );
    });

    it("keeps an explicit video MIME type authoritative and removes parameters", () => {
      expect(videoMimeType({ name: "recording.mp4", mimeType: " VIDEO/WebM; codecs=vp9 " })).toBe(
        "video/webm",
      );
    });

    it.each(["README", "report.pdf", "file.constructor", "file.__proto__"])(
      "does not mistake %s for a video",
      (name) => {
        expect(videoMimeType({ name, mimeType: "application/octet-stream" })).toBeNull();
      },
    );

    it("keeps a declared non-video MIME type instead of inferring from the extension", () => {
      expect(videoMimeType({ name: "recording.mp4", mimeType: "application/pdf" })).toBeNull();
      expect(videoMimeType({ name: "recording.mp4", mimeType: "image/png" })).toBeNull();
    });
  });
});
