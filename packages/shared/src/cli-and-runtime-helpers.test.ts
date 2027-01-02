import * as NodeChildProcess from "node:child_process";
import * as NodeEvents from "node:events";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as Schema from "effect/Schema";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { parseCliArgs, tokenizeCliArgs } from "./cliArgs.ts";
import {
  cliArchiveFileName,
  cliArchivePlatformKey,
  cliArchiveTarCommand,
  cliReleaseChannelOf,
  cliReleaseDownloadBaseUrl,
  cliReleaseIndexPageUrl,
  newestCliReleaseVersion,
  parseChecksums,
} from "./cliRelease.ts";
import { resolveDesktopAppControlAddress } from "./desktopAppControl.ts";
import {
  DESKTOP_BOOTSTRAP_TOKEN_WINDOW_MS,
  currentDesktopBootstrapToken,
  isValidDesktopBootstrapToken,
} from "./desktopBootstrapToken.ts";
import { stopCurrentDirectoryExeSearch } from "./exeSearch.ts";
import { isPublicFaviconHost } from "./hostClassification.ts";
import { claudeReadDenyRules, compileIgnore } from "./ignorePaths.ts";
import { legacyCliLauncherScript } from "./legacyCliLauncher.ts";
import {
  OAuthScopeEncodingError,
  encodeOAuthScope,
  parseAllowedOAuthScope,
  parseOAuthScope,
} from "./oauthScope.ts";
import {
  fileBasename,
  isExplicitRelativePath,
  isUncPath,
  isWindowsAbsolutePath,
  isWindowsDrivePath,
  newProjectFolderName,
  normalizeProjectPathForComparison,
  normalizeProjectPathForDispatch,
  resolvePastedPath,
  resolveWorkspaceFilePath,
  workspaceRelativeFilePath,
} from "./path.ts";
import { PosixShellMissingError, findGitBash, posixShellCommand } from "./posixShell.ts";
import { WINDOWS_ESSENTIAL_ENV, envKey, envValue, pickEnv } from "./processEnv.ts";
import { discoverRuntime, processStartedAt } from "./runtimeDiscovery.ts";
import {
  compareSemverVersions,
  normalizeSemverVersion,
  parseSemver,
  satisfiesSemverRange,
} from "./semver.ts";
import {
  T3ProjectFileFromJson,
  buildT3ProjectFileJsonSchema,
  parseT3ProjectFile,
} from "./t3ProjectFile.ts";
import {
  decodeThirdPartyLicenseManifest,
  filterThirdPartyLicenseEntries,
  findThirdPartyLicenseEntry,
  formatLicenseBundles,
  thirdPartyLicenseEntryKey,
  type ThirdPartyLicenseEntry,
} from "./thirdPartyLicenses.js";
import { execFileSync, spawnSync } from "node:child_process";
import { afterEach, describe, expect, it } from "vitest";

describe("cliArgs", () => {
  // Ported from T3 Code (MIT), packages/shared/src/cliArgs.test.ts @ ab3a3cd1.

  describe("tokenizeCliArgs", () => {
    it("preserves escaped double quotes outside quoted values", () => {
      expect(tokenizeCliArgs(String.raw`--config model=\"gpt-6.1-sol\" --strict-config`)).toEqual([
        "--config",
        'model="gpt-6.1-sol"',
        "--strict-config",
      ]);
    });

    it("preserves escaped single quotes outside quoted values", () => {
      expect(tokenizeCliArgs(String.raw`--append-system-prompt don\'t --verbose`)).toEqual([
        "--append-system-prompt",
        "don't",
        "--verbose",
      ]);
    });

    it("preserves quoted values and escaped spaces", () => {
      expect(
        tokenizeCliArgs(
          String.raw`--config model="gpt 5" --enable foo\ bar --config=profile='work profile'`,
        ),
      ).toEqual([
        "--config",
        "model=gpt 5",
        "--enable",
        "foo bar",
        "--config=profile=work profile",
      ]);

      for (const whitespace of [" ", "\t"]) {
        const args = `--add-dir /tmp/project\\${whitespace}`;
        expect(tokenizeCliArgs(args)).toEqual(["--add-dir", `/tmp/project${whitespace}`]);
        expect(tokenizeCliArgs(`${args} --verbose`)).toEqual([
          "--add-dir",
          `/tmp/project${whitespace}`,
          "--verbose",
        ]);
      }
    });

    it("ignores unescaped surrounding whitespace", () => {
      expect(tokenizeCliArgs(" \t\n")).toEqual([]);
      expect(tokenizeCliArgs(" \t--add-dir /tmp/project \t\n")).toEqual([
        "--add-dir",
        "/tmp/project",
      ]);
    });

    it("preserves literal backslashes in path values", () => {
      expect(
        tokenizeCliArgs(String.raw`--config cacheDir=C:\Users\me --config "quoted=C:\Users\me"`),
      ).toEqual([
        "--config",
        String.raw`cacheDir=C:\Users\me`,
        "--config",
        String.raw`quoted=C:\Users\me`,
      ]);
    });
  });

  describe("parseCliArgs", () => {
    it("keeps escaped apostrophes in flag values without consuming the next flag", () => {
      expect(parseCliArgs(String.raw`--append-system-prompt don\'t --verbose`)).toEqual({
        flags: { "append-system-prompt": "don't", verbose: null },
        positionals: [],
      });
    });

    it("returns empty result for empty string", () => {
      expect(parseCliArgs("")).toEqual({ flags: {}, positionals: [] });
    });

    it("returns empty result for whitespace-only string", () => {
      expect(parseCliArgs("   ")).toEqual({ flags: {}, positionals: [] });
    });

    it("returns empty result for empty array", () => {
      expect(parseCliArgs([])).toEqual({ flags: {}, positionals: [] });
    });

    it("parses --chrome boolean flag", () => {
      expect(parseCliArgs("--chrome")).toEqual({
        flags: { chrome: null },
        positionals: [],
      });
    });

    it("parses --chrome with --verbose", () => {
      expect(parseCliArgs("--chrome --verbose")).toEqual({
        flags: { chrome: null, verbose: null },
        positionals: [],
      });
    });

    it("parses --effort with a value", () => {
      expect(parseCliArgs("--effort high")).toEqual({
        flags: { effort: "high" },
        positionals: [],
      });
    });

    it("parses --chrome --effort high --debug", () => {
      expect(parseCliArgs("--chrome --effort high --debug")).toEqual({
        flags: { chrome: null, effort: "high", debug: null },
        positionals: [],
      });
    });

    it("parses --model with full model name", () => {
      expect(parseCliArgs("--model claude-sonnet-4-6")).toEqual({
        flags: { model: "claude-sonnet-4-6" },
        positionals: [],
      });
    });

    it("parses --append-system-prompt with value and --chrome", () => {
      expect(parseCliArgs("--append-system-prompt always-think-step-by-step --chrome")).toEqual({
        flags: { "append-system-prompt": "always-think-step-by-step", chrome: null },
        positionals: [],
      });
    });

    it("parses quoted --append-system-prompt with value and --chrome", () => {
      expect(parseCliArgs(`--append-system-prompt "always think step by step" --chrome`)).toEqual({
        flags: { "append-system-prompt": "always think step by step", chrome: null },
        positionals: [],
      });
    });

    it("parses --max-budget-usd with numeric value", () => {
      expect(parseCliArgs("--chrome --max-budget-usd 5.00")).toEqual({
        flags: { chrome: null, "max-budget-usd": "5.00" },
        positionals: [],
      });
    });

    it("parses --effort=high syntax", () => {
      expect(parseCliArgs("--effort=high")).toEqual({
        flags: { effort: "high" },
        positionals: [],
      });
    });

    it("parses --key=value mixed with boolean flags", () => {
      expect(parseCliArgs("--chrome --model=claude-sonnet-4-6 --debug")).toEqual({
        flags: { chrome: null, model: "claude-sonnet-4-6", debug: null },
        positionals: [],
      });
    });

    it("collects positional arguments", () => {
      expect(parseCliArgs("1.2.3")).toEqual({
        flags: {},
        positionals: ["1.2.3"],
      });
    });

    it("collects positionals mixed with flags (argv array)", () => {
      expect(parseCliArgs(["1.2.3", "--root", "/path", "--github-output"])).toEqual({
        flags: { root: "/path", "github-output": null },
        positionals: ["1.2.3"],
      });
    });

    it("handles extra whitespace between tokens", () => {
      expect(parseCliArgs("  --chrome   --verbose  ")).toEqual({
        flags: { chrome: null, verbose: null },
        positionals: [],
      });
    });

    it("accepts a trailing -- without operands", () => {
      expect(parseCliArgs("--")).toEqual({ flags: {}, positionals: [] });
    });

    it.each([
      { args: "--effort low -- --effort high --chrome" },
      { args: ["--effort", "low", "--", "--effort", "high", "--chrome"] },
    ])("ends option parsing at -- for $args", ({ args }) => {
      expect(parseCliArgs(args)).toEqual({
        flags: { effort: "low" },
        positionals: ["--effort", "high", "--chrome"],
      });
    });

    it("preserves all operands after --, including empty strings and another --", () => {
      expect(parseCliArgs(["--", "", "--", "--model=example", "-x"])).toEqual({
        flags: {},
        positionals: ["", "--", "--model=example", "-x"],
      });
    });

    it("ends option parsing with explicit boolean flags too", () => {
      expect(parseCliArgs(["--chrome", "--", "--verbose"], { booleanFlags: ["chrome"] })).toEqual({
        flags: { chrome: null },
        positionals: ["--verbose"],
      });
    });

    it("keeps -- inside an equals-form option value", () => {
      expect(parseCliArgs("--append-system-prompt=-- --chrome")).toEqual({
        flags: { "append-system-prompt": "--", chrome: null },
        positionals: [],
      });
    });

    it("boolean flag does not consume next token as value", () => {
      expect(
        parseCliArgs(["--github-output", "1.2.3"], { booleanFlags: ["github-output"] }),
      ).toEqual({
        flags: { "github-output": null },
        positionals: ["1.2.3"],
      });
    });

    it("non-boolean flag still consumes next token", () => {
      expect(
        parseCliArgs(["--root", "/path", "1.2.3"], { booleanFlags: ["github-output"] }),
      ).toEqual({
        flags: { root: "/path" },
        positionals: ["1.2.3"],
      });
    });

    it("mixes boolean and value flags with positionals", () => {
      expect(
        parseCliArgs(["--github-output", "--root", "/path", "1.2.3"], {
          booleanFlags: ["github-output"],
        }),
      ).toEqual({
        flags: { "github-output": null, root: "/path" },
        positionals: ["1.2.3"],
      });
    });
  });
});

describe("cliRelease", () => {
  // Ported from T3 Code (MIT), packages/shared/src/cliRelease.test.ts @ ab3a3cd1.

  describe("cliRelease", () => {
    it("names archives by version and platform, zip only on Windows", () => {
      expect(cliArchiveFileName("1.2.3-preview.20260911.4", "linux-x64")).toBe(
        "t3-1.2.3-preview.20260911.4-linux-x64.tar.gz",
      );
      expect(cliArchiveFileName("1.2.3", "win32-x64")).toBe("t3-1.2.3-win32-x64.zip");
    });

    it("only maps platforms and architectures that have a release archive", () => {
      expect(cliArchivePlatformKey("darwin", "arm64")).toBe("darwin-arm64");
      expect(cliArchivePlatformKey("linux", "x64")).toBe("linux-x64");
      expect(cliArchivePlatformKey("win32", "x64")).toBe("win32-x64");
      // Node single-executables are unsupported on x64 macOS.
      expect(cliArchivePlatformKey("darwin", "x64")).toBeUndefined();
      expect(cliArchivePlatformKey("linux", "arm64")).toBe("linux-arm64");
      expect(cliArchivePlatformKey("win32", "arm64")).toBe("win32-arm64");
      expect(cliArchivePlatformKey("freebsd", "x64")).toBeUndefined();
      expect(cliArchivePlatformKey("linux", "ia32")).toBeUndefined();
    });

    it("resolves download URLs under the tagged release, honoring a mirror", () => {
      expect(cliReleaseDownloadBaseUrl("1.2.3")).toBe(
        "https://github.com/acme/example-app/releases/download/v1.2.3",
      );
      expect(cliReleaseDownloadBaseUrl("1.2.3", "https://mirror.example/t3/")).toBe(
        "https://mirror.example/t3/v1.2.3",
      );
    });

    it("parses sha256sum output including binary-mode markers", () => {
      const checksums = parseChecksums(
        [
          `${"a".repeat(64)}  t3-1.2.3-linux-x64.tar.gz`,
          `${"B".repeat(64)} *t3-1.2.3-win32-x64.zip`,
          "not a checksum line",
          "",
        ].join("\n"),
      );
      expect(checksums.get("t3-1.2.3-linux-x64.tar.gz")).toBe("a".repeat(64));
      expect(checksums.get("t3-1.2.3-win32-x64.zip")).toBe("b".repeat(64));
      expect(checksums.size).toBe(2);
    });

    it("extracts with the System32 bsdtar on Windows and plain tar elsewhere", () => {
      expect(cliArchiveTarCommand("linux", {})).toBe("tar");
      expect(cliArchiveTarCommand("win32", { SystemRoot: "D:\\Win" })).toBe(
        "D:\\Win\\System32\\tar.exe",
      );
      expect(cliArchiveTarCommand("win32", {})).toBe("C:\\Windows\\System32\\tar.exe");
    });

    it("derives the release channel from the version alone", () => {
      expect(cliReleaseChannelOf("1.2.3")).toBe("stable");
      expect(cliReleaseChannelOf("1.2.3-nightly.20260911.4")).toBe("nightly");
      expect(cliReleaseChannelOf("1.2.3-preview.20260911.4")).toBe("preview");
      // A prerelease that is not one of our trains is not silently a nightly.
      expect(cliReleaseChannelOf("1.2.3-rc.1")).toBe("stable");
    });

    it("picks the newest non-draft release on the requested channel", () => {
      const releases = [
        { tag_name: "v1.2.4-preview.20260912.9", draft: true },
        { tag_name: "v1.2.4-preview.20260912.8" },
        { tag_name: "v1.2.4-nightly.20260912.7" },
        { tag_name: "desktop-preview" },
        { tag_name: "v1.2.3" },
        { tag_name: "v1.2.3-nightly.20260911.2" },
      ];
      expect(newestCliReleaseVersion(releases, "preview")).toBe("1.2.4-preview.20260912.8");
      expect(newestCliReleaseVersion(releases, "nightly")).toBe("1.2.4-nightly.20260912.7");
      expect(newestCliReleaseVersion(releases, "stable")).toBe("1.2.3");
      expect(newestCliReleaseVersion([{ tag_name: "v1.2.3" }], "preview")).toBeUndefined();
    });

    it("pages through the release index at the largest page GitHub allows", () => {
      expect(cliReleaseIndexPageUrl(1)).toBe(
        "https://api.github.com/repos/acme/example-app/releases?per_page=100&page=1",
      );
      expect(cliReleaseIndexPageUrl(3)).toContain("page=3");
    });
  });
});

describe("desktopAppControl", () => {
  // Ported from T3 Code (MIT), packages/shared/src/desktopAppControl.test.ts @ ab3a3cd1.

  describe("resolveDesktopAppControlAddress", () => {
    it("keeps Unix socket paths short and separates desktop state directories", () => {
      const first = resolveDesktopAppControlAddress({
        stateDir: `/home/user/${"long/".repeat(40)}userdata`,
        platform: "linux",
        tempDir: "/tmp",
        userId: 1000,
        joinPath: (...segments) => segments.join("/"),
      });
      const second = resolveDesktopAppControlAddress({
        stateDir: "/home/user/.t3/other/userdata",
        platform: "linux",
        tempDir: "/tmp",
        userId: 1000,
        joinPath: (...segments) => segments.join("/"),
      });

      expect(first.directory).toBe("/tmp/t3code-1000");
      expect(first.address.length).toBeLessThan(108);
      expect(first.address).not.toBe(second.address);
    });

    it("uses a Windows named pipe", () => {
      const result = resolveDesktopAppControlAddress({
        stateDir: "C:\\Users\\user\\.t3\\userdata",
        platform: "win32",
        tempDir: "C:\\Temp",
        userId: undefined,
        joinPath: (...segments) => segments.join("\\"),
      });

      expect(result.directory).toBeNull();
      expect(result.address).toMatch(/^\\\\\.\\pipe\\t3code-app-[a-f0-9]{24}$/);
    });
  });
});

describe("desktopBootstrapToken", () => {
  // Ported from T3 Code (MIT), packages/shared/src/desktopBootstrapToken.test.ts @ ab3a3cd1.

  const SECRET = "desktop-secret";
  const WINDOW = DESKTOP_BOOTSTRAP_TOKEN_WINDOW_MS;

  describe("desktop bootstrap token", () => {
    it("rotates every window and stays accepted for one more", () => {
      const issuedAt = 10 * WINDOW + 1;
      const token = currentDesktopBootstrapToken(SECRET, issuedAt);

      expect(currentDesktopBootstrapToken(SECRET, issuedAt + WINDOW)).not.toBe(token);
      expect(isValidDesktopBootstrapToken(SECRET, token, issuedAt)).toBe(true);
      expect(isValidDesktopBootstrapToken(SECRET, token, issuedAt + WINDOW)).toBe(true);
      expect(isValidDesktopBootstrapToken(SECRET, token, issuedAt + 2 * WINDOW)).toBe(false);
    });

    it("accepts a token from a desktop clock slightly ahead of the backend", () => {
      // Windows crossed the boundary, the WSL clock has not yet.
      const desktopNow = 10 * WINDOW + 500;
      const backendNow = 10 * WINDOW - 500;

      expect(
        isValidDesktopBootstrapToken(
          SECRET,
          currentDesktopBootstrapToken(SECRET, desktopNow),
          backendNow,
        ),
      ).toBe(true);
      expect(
        isValidDesktopBootstrapToken(
          SECRET,
          currentDesktopBootstrapToken(SECRET, desktopNow + WINDOW),
          backendNow,
        ),
      ).toBe(false);
    });

    it("rejects tokens derived from another secret", () => {
      const token = currentDesktopBootstrapToken("other-secret", WINDOW);

      expect(isValidDesktopBootstrapToken(SECRET, token, WINDOW)).toBe(false);
      expect(isValidDesktopBootstrapToken(SECRET, "short", WINDOW)).toBe(false);
    });
  });
});

describe("exeSearch", () => {
  const ENV = "NoDefaultCurrentDirectoryInExePath";

  describe("stopCurrentDirectoryExeSearch", () => {
    it("sets the switch on Windows only", () => {
      const windows: NodeJS.ProcessEnv = {};
      stopCurrentDirectoryExeSearch(windows, "win32");
      expect(windows[ENV]).toBe("1");
      for (const platform of ["darwin", "linux"] as const) {
        const env: NodeJS.ProcessEnv = {};
        stopCurrentDirectoryExeSearch(env, platform);
        expect(env).toEqual({});
      }
    });
  });

  // Windows only: the current-directory search is Windows' (libuv's search_path); elsewhere a bare name is PATH only.
  describe.runIf(process.platform === "win32")(
    "a git.exe planted in a project folder (Windows)",
    () => {
      const cwd = process.cwd();
      const saved = process.env[ENV];
      const dirs: string[] = [];
      afterEach(() => {
        process.chdir(cwd);
        if (saved === undefined) delete process.env[ENV];
        else process.env[ENV] = saved;
        // The planted git.exe just ran: Windows can hold its folder a moment after it exits.
        for (const dir of dirs.splice(0))
          fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
      });

      /** A folder holding `git.exe`, a copy of this Node: run with `--version` it prints `v24...`, the real git `git version ...`. */
      function planted(): string {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), "caveman-planted-"));
        dirs.push(dir);
        fs.copyFileSync(process.execPath, path.join(dir, "git.exe"));
        return dir;
      }
      const version = (options: { cwd?: string }) =>
        spawnSync("git", ["--version"], {
          ...options,
          encoding: "utf8",
          windowsHide: true,
          timeout: 30_000,
        }).stdout.trim();

      it("runs without the switch: the plant is reachable", () => {
        delete process.env[ENV];
        expect(version({ cwd: planted() })).toMatch(/^v\d+\./);
      });

      it("is skipped with the switch, for an explicit cwd", () => {
        stopCurrentDirectoryExeSearch();
        expect(version({ cwd: planted() })).toMatch(/^git version /);
      });

      it("is skipped with the switch, for the process's own cwd", () => {
        stopCurrentDirectoryExeSearch();
        process.chdir(planted());
        expect(version({})).toMatch(/^git version /);
      });

      it("is skipped with the switch by a shell the process starts", () => {
        stopCurrentDirectoryExeSearch();
        const dir = planted();
        const out = spawnSync("git --version", {
          cwd: dir,
          shell: true,
          encoding: "utf8",
          windowsHide: true,
          timeout: 30_000,
        }).stdout.trim();
        expect(out).toMatch(/^git version /);
      });
    },
  );
});

describe("hostClassification", () => {
  // Ported from T3 Code (MIT), packages/shared/src/hostClassification.test.ts @ ab3a3cd1.

  describe("isPublicFaviconHost", () => {
    it("treats public hosts as public", () => {
      for (const host of [
        "github.com",
        "www.google.com",
        "t3.chat",
        "sub.domain.example.co.uk",
        "8.8.8.8",
        "1.1.1.1",
        "100.200.1.1",
        "172.32.0.1",
        "192.167.1.1",
        "11.0.0.1",
      ]) {
        expect(isPublicFaviconHost(host), host).toBe(true);
      }
    });

    it("detects private IPv4 ranges", () => {
      for (const host of [
        "0.0.0.0",
        "10.0.0.1",
        "10.255.255.255",
        "127.0.0.1",
        "192.168.1.10",
        "172.16.0.1",
        "172.31.255.255",
        "169.254.1.1",
      ]) {
        expect(isPublicFaviconHost(host), host).toBe(false);
      }
    });

    it("detects the Tailscale 100.64.0.0/10 range", () => {
      for (const host of ["100.64.0.1", "100.100.100.100", "100.126.17.15", "100.127.255.255"]) {
        expect(isPublicFaviconHost(host), host).toBe(false);
      }
      expect(isPublicFaviconHost("100.63.255.255")).toBe(true);
      expect(isPublicFaviconHost("100.128.0.1")).toBe(true);
    });

    it("detects private host names and suffixes", () => {
      for (const host of [
        "localhost",
        "air",
        "printer.local",
        "api.internal",
        "router.home.arpa",
        "home.arpa",
        "box.tailnet.ts.net",
        "AIR.TAILE8BEA7.TS.NET",
      ]) {
        expect(isPublicFaviconHost(host), host).toBe(false);
      }
    });

    it("detects private IPv6 addresses", () => {
      for (const host of ["::1", "[::1]", "fd00::1", "fc00::1", "fe80::1", "FD12:3456::1"]) {
        expect(isPublicFaviconHost(host), host).toBe(false);
      }
      expect(isPublicFaviconHost("2606:4700:4700::1111")).toBe(true);
    });

    it("detects IPv4-mapped IPv6 addresses in both spellings", () => {
      for (const host of [
        "::ffff:192.168.1.10",
        "::ffff:10.0.0.1",
        "::ffff:100.126.17.15",
        "[::ffff:192.168.1.10]",
        // c0a8:010a is 192.168.1.10, 0a00:0001 is 10.0.0.1.
        "::ffff:c0a8:010a",
        "::ffff:a00:1",
      ]) {
        expect(isPublicFaviconHost(host), host).toBe(false);
      }
      expect(isPublicFaviconHost("::ffff:8.8.8.8")).toBe(true);
      expect(isPublicFaviconHost("::ffff:808:808")).toBe(true);
    });

    it("ignores a trailing DNS root label", () => {
      for (const host of [
        "localhost.",
        "printer.local.",
        "api.internal.",
        "box.tailnet.ts.net.",
        "air.",
      ]) {
        expect(isPublicFaviconHost(host), host).toBe(false);
      }
      expect(isPublicFaviconHost("github.com.")).toBe(true);
    });

    it("detects names under .localhost", () => {
      for (const host of ["app.localhost", "api.app.localhost", "APP.LOCALHOST"]) {
        expect(isPublicFaviconHost(host), host).toBe(false);
      }
    });

    it("treats an empty host as private", () => {
      expect(isPublicFaviconHost("")).toBe(false);
      expect(isPublicFaviconHost("   ")).toBe(false);
    });

    it("rejects malformed IPv4 text as a public host", () => {
      expect(isPublicFaviconHost("10.0.0.999")).toBe(true);
      expect(isPublicFaviconHost("10.0.0")).toBe(true);
    });
  });
});

describe("ignorePaths", () => {
  describe("compileIgnore", () => {
    it("follows gitignore: unanchored names match at any depth, dotfiles included", () => {
      const hidden = compileIgnore(["*.pem", ".env"]);
      expect(hidden("keys/server.pem")).toBe(true);
      expect(hidden(".env")).toBe(true);
      expect(hidden("app/.env")).toBe(true);
      expect(hidden("app/.envrc")).toBe(false);
    });

    it("anchors a pattern with a slash and hides everything in a hidden directory", () => {
      const hidden = compileIgnore(["/secrets/", "docs/internal"]);
      expect(hidden("secrets/prod/.env")).toBe(true);
      expect(hidden("secrets", true)).toBe(true);
      expect(hidden("secrets")).toBe(false); // a file named secrets is not the directory
      expect(hidden("app/secrets/x")).toBe(false);
      expect(hidden("docs/internal/plan.md")).toBe(true);
      expect(hidden("app/docs/internal/plan.md")).toBe(false);
    });

    it("handles ** and negation, last match wins", () => {
      const hidden = compileIgnore([
        "fixtures/**/big-*.json",
        "logs/",
        "!logs/keep.txt",
        "# a comment",
        "",
      ]);
      expect(hidden("fixtures/big-1.json")).toBe(true);
      expect(hidden("fixtures/a/b/big-2.json")).toBe(true);
      expect(hidden("fixtures/small.json")).toBe(false);
      // As in git, a file inside an excluded directory cannot be re-included.
      expect(hidden("logs/keep.txt")).toBe(true);
      expect(compileIgnore(["*.log", "!keep.log"])("a/keep.log")).toBe(false);
    });

    it("reads several lines from one string and hides nothing when empty", () => {
      expect(compileIgnore(["a\nb/"])("b/c")).toBe(true);
      expect(compileIgnore([])("anything")).toBe(false);
    });
  });

  describe("claudeReadDenyRules", () => {
    it("maps lines onto Read rules relative to the session directory", () => {
      expect(claudeReadDenyRules(["*.pem", "/secrets/", "!keep", "# x"])).toEqual([
        "Read(./**/*.pem)",
        "Read(./**/*.pem/**)",
        "Read(./secrets/**)",
      ]);
    });
  });
});

describe("legacyCliLauncher", () => {
  // Ported from T3 Code (MIT), packages/shared/src/legacyCliLauncher.test.ts @ ab3a3cd1.
  // @effect-diagnostics nodeBuiltinImport:off - Exercises real Node IPC and process signals.

  // oxlint-disable-next-line t3code/no-global-process-runtime -- This test launches a real host executable.
  const hostPlatform = NodeOS.platform();
  // oxlint-disable-next-line t3code/no-global-process-runtime -- Match the real executable used by the subprocess.
  const hostArch = NodeOS.arch();

  // The fixture executable uses a POSIX shebang. The wrapper itself also runs on Windows.
  it.skipIf(hostPlatform === "win32")(
    "keeps service IPC, arguments, and termination connected",
    async () => {
      const root = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "t3-legacy-launcher-"));
      const entry = NodePath.join(root, "node_modules/t3/dist/bin.mjs");
      const executable = NodePath.join(
        root,
        `node_modules/@t3code/t3-${hostPlatform}-${hostArch}/t3`,
      );
      await NodeFSP.mkdir(NodePath.dirname(entry), { recursive: true });
      await NodeFSP.mkdir(NodePath.dirname(executable), { recursive: true });
      await NodeFSP.writeFile(
        NodePath.join(NodePath.dirname(executable), "package.json"),
        '{"type":"commonjs"}',
      );
      await NodeFSP.writeFile(entry, legacyCliLauncherScript());
      await NodeFSP.writeFile(
        executable,
        `#!${process.execPath}
process.on("SIGTERM", () => process.exit(23));
process.on("message", message => process.send({ reply: message }));
process.send({ args: process.argv.slice(2) });
`,
      );
      await NodeFSP.chmod(executable, 0o755);
      const child = NodeChildProcess.fork(entry, ["serve", "a path with spaces"], { silent: true });
      try {
        expect((await NodeEvents.EventEmitter.once(child, "message"))[0]).toEqual({
          args: ["serve", "a path with spaces"],
        });
        const reply = NodeEvents.EventEmitter.once(child, "message");
        child.send({ type: "trial-accepted" });
        expect((await reply)[0]).toEqual({ reply: { type: "trial-accepted" } });
        const exit = NodeEvents.EventEmitter.once(child, "exit");
        child.kill("SIGTERM");
        expect(await exit).toEqual([23, null]);
      } finally {
        if (child.exitCode === null && child.signalCode === null) {
          const exit = NodeEvents.EventEmitter.once(child, "exit");
          child.kill("SIGTERM");
          await exit;
        }
        await NodeFSP.rm(root, { recursive: true, force: true });
      }
    },
  );
});

describe("oauthScope", () => {
  // Ported from T3 Code (MIT), packages/shared/src/oauthScope.test.ts @ ab3a3cd1.

  const isOAuthScopeEncodingError = Schema.is(OAuthScopeEncodingError);

  describe("OAuth scopes", () => {
    it("parses an RFC 6749 space-delimited scope set without duplicating permissions", () => {
      expect(parseOAuthScope("orchestration:read access:write orchestration:read")).toEqual([
        "orchestration:read",
        "access:write",
      ]);
    });

    it("rejects whitespace that is not the SP delimiter or introduces empty tokens", () => {
      expect(parseOAuthScope("orchestration:read\taccess:write")).toBeNull();
      expect(parseOAuthScope("orchestration:read  access:write")).toBeNull();
    });

    it("encodes and restricts requested scopes to the allowed capability set", () => {
      expect(encodeOAuthScope(["orchestration:read", "access:write"])).toBe(
        "orchestration:read access:write",
      );
      expect(
        parseAllowedOAuthScope({
          value: "orchestration:read access:write",
          allowedScopes: new Set(["orchestration:read", "access:write"] as const),
        }),
      ).toEqual(["orchestration:read", "access:write"]);
      expect(
        parseAllowedOAuthScope({
          value: "orchestration:read relay:write",
          allowedScopes: new Set(["orchestration:read", "access:write"] as const),
        }),
      ).toBeNull();
    });

    it("reports invalid encoding input structurally", () => {
      expect.assertions(5);

      try {
        encodeOAuthScope(["access:read", "invalid scope", "access:read"]);
      } catch (error) {
        expect(error).toBeInstanceOf(OAuthScopeEncodingError);
        if (!isOAuthScopeEncodingError(error)) return;

        expect(error.scopes).toEqual(["access:read", "invalid scope", "access:read"]);
        expect(error.invalidScopes).toEqual(["invalid scope"]);
        expect(error.duplicateScopes).toEqual(["access:read"]);
        expect(error.message).toBe(
          "OAuth scopes must be non-empty, syntactically valid, and unique.",
        );
      }
    });
  });
});

describe("path", () => {
  // Ported from T3 Code (MIT), packages/shared/src/path.test.ts @ ab3a3cd1.

  describe("path helpers", () => {
    it.each([
      ["report:123", "/workspace", "/workspace/report:123"],
      ["/workspace/report:12:3", "/other", "/workspace/report:12:3"],
      ["src/file", "C:\\Workspace\\", "C:\\Workspace\\src\\file"],
      ["C:/Workspace/file", "/other", "C:/Workspace/file"],
      ["file", "\\\\host\\share\\", "\\\\host\\share\\file"],
      ["file", "/", "/file"],
      ["~/report:123", "/workspace", "~/report:123"],
    ])("resolves literal path %s within %s", (path, root, expected) => {
      expect(resolveWorkspaceFilePath(path, root)).toBe(expected);
    });

    it("detects windows drive paths", () => {
      expect(isWindowsDrivePath("C:\\repo")).toBe(true);
      expect(isWindowsDrivePath("D:/repo")).toBe(true);
      expect(isWindowsDrivePath("/repo")).toBe(false);
    });

    it("detects UNC paths", () => {
      expect(isUncPath("\\\\server\\share\\repo")).toBe(true);
      expect(isUncPath("C:\\repo")).toBe(false);
    });

    it("detects windows absolute paths", () => {
      expect(isWindowsAbsolutePath("C:\\repo")).toBe(true);
      expect(isWindowsAbsolutePath("\\\\server\\share\\repo")).toBe(true);
      expect(isWindowsAbsolutePath("./repo")).toBe(false);
    });

    it("detects explicit relative paths", () => {
      expect(isExplicitRelativePath(".")).toBe(true);
      expect(isExplicitRelativePath("..")).toBe(true);
      expect(isExplicitRelativePath("./repo")).toBe(true);
      expect(isExplicitRelativePath("..\\repo")).toBe(true);
      expect(isExplicitRelativePath("~/repo")).toBe(false);
    });

    it("normalizes a bare Windows drive root the same as one with a trailing separator", () => {
      // `C:`, `C:\` and `C:/` all refer to the drive root and must compare equal.
      expect(normalizeProjectPathForDispatch("C:")).toBe("C:\\");
      expect(normalizeProjectPathForComparison("C:")).toBe("c:\\");
      expect(normalizeProjectPathForComparison("C:")).toBe(
        normalizeProjectPathForComparison("C:\\"),
      );
      expect(normalizeProjectPathForComparison("C:")).toBe(
        normalizeProjectPathForComparison("C:/"),
      );
      // Non-root drive paths keep their trailing separator trimmed as before.
      expect(normalizeProjectPathForDispatch("C:\\repo\\")).toBe("C:\\repo");
    });

    it("names a new project's folder from any typed name", () => {
      expect(newProjectFolderName("Pinball Stats")).toBe("pinball-stats");
      expect(newProjectFolderName("  Café & Crème!  ")).toBe("cafe-creme");
      expect(newProjectFolderName("../../etc")).toBe("etc");
      // Nothing usable left, so the server falls back to a fixed name.
      expect(newProjectFolderName("🎱🎱")).toBe("project");
      expect(newProjectFolderName(`${"a".repeat(63)} b`)).toBe("a".repeat(63));
      // Windows cannot make folders with device names.
      expect(newProjectFolderName("Con")).toBe("con-project");
      expect(newProjectFolderName("LPT1")).toBe("lpt1-project");
      expect(newProjectFolderName("console")).toBe("console");
    });
  });

  describe("fileBasename", () => {
    it.each([
      ["/tmp/favicons/", "favicons"],
      ["C:\\Users\\kelchm\\.claude\\", ".claude"],
      ["/tmp/", "tmp"],
      ["AGENTS.md", "AGENTS.md"],
      ["/", "/"],
    ])("labels %s as %s", (path, basename) => {
      expect(fileBasename(path)).toBe(basename);
    });
  });

  describe("workspaceRelativeFilePath", () => {
    it.each([
      ["/repo/project/src/main.ts", "/repo/project", "src/main.ts"],
      ["/repo/project/src/main.ts", "/repo/project/", "src/main.ts"],
      ["C:\\Users\\mike\\t3code\\apps\\web\\a.ts", "C:/Users/mike/t3code", "apps/web/a.ts"],
      ["/C:/Users/mike/t3code/apps/web/a.ts", "C:/Users/mike/t3code", "apps/web/a.ts"],
      ["/Repo/Project/src/main.ts", "/repo/project", null],
      ["/tmp/case/project/probe.txt", "/tmp/case/Project", null],
      ["//tmp/case/project/probe.txt", "//tmp/case/Project", null],
      ["/tmp/case/Project/probe.txt", "/tmp/case/Project", "probe.txt"],
      ["C:/USERS/mike/t3code/main.ts", "c:/users/MIKE/t3code", "main.ts"],
      ["/C:/USERS/mike/t3code/main.ts", "/c:/users/MIKE/t3code", "main.ts"],
      ["\\\\server\\share\\PROJECT\\main.ts", "\\\\Server\\Share\\Project", "main.ts"],
      ["/tmp/repo/file.ts", "/", "tmp/repo/file.ts"],
      ["C:/Users/MIKE/main.ts", "c:/", "Users/MIKE/main.ts"],
      ["\\\\server\\SHARE\\file.ts", "\\\\Server\\Share\\", "file.ts"],
      ["/tmp/repo/file.ts ", "/tmp/repo", "file.ts "],
      ["/tmp/report.ts", "/repo/project", null],
      ["/repo/project-two/a.ts", "/repo/project", null],
      ["/repo/project/a.ts", undefined, null],
      // regression: #16354 a `..` that leaves the root is a host path, not a workspace path
      ["/repo/project/../other/notes.md", "/repo/project", null],
      ["C:\\repo\\project\\src\\..\\..\\notes.md", "C:\\repo\\project", null],
      ["/repo/project/docs/a/../b.md", "/repo/project", "docs/a/../b.md"],
    ])("relates %s to %s", (path, workspaceRoot, relativePath) => {
      expect(workspaceRelativeFilePath(path, workspaceRoot)).toBe(relativePath);
    });
  });

  describe("resolvePastedPath", () => {
    it.each([
      ["Finder, a space", "", "'/Users/me/Monarch Money'", "/Users/me/Monarch Money"],
      ["Finder, an apostrophe", "", "/Users/me/Bob\\'s\\ Stuff", "/Users/me/Bob's Stuff"],
      ["Finder, a backslash", "", "/Users/me/a\\\\\\ b", "/Users/me/a\\ b"],
      [
        "Finder, apostrophes around a name",
        "",
        "/Users/me/\\'My\\ Folder\\'",
        "/Users/me/'My Folder'",
      ],
      ["Explorer, a drive", "", '"C:\\Users\\me\\My Code"', "C:\\Users\\me\\My Code"],
      ["Explorer, a share", "", '"\\\\host\\share\\My Code"', "\\\\host\\share\\My Code"],
      ["an apostrophe in double quotes", "", '"/Users/me/Bob\'s Stuff"', "/Users/me/Bob's Stuff"],
      ["a shell, home-relative", "", "~/Bob\\'s\\ Stuff", "~/Bob's Stuff"],
      ["surrounding whitespace", "", "  '/Users/me/My Code'\n", "/Users/me/My Code"],
      ["over a selection", "/Users/me/old", "'/Users/me/My Code'", "/Users/me/My Code"],
      ["after a prefilled folder", "~/", "~/'/Users/me/My Code'", "/Users/me/My Code"],
      ["plain, after a prefilled folder", "~/", "~//Users/me/code", "/Users/me/code"],
      ["after a Windows folder", "C:\\Users\\", 'C:\\Users\\"D:\\My Code"', "D:\\My Code"],
      ["a shell's quoted apostrophe", "", "'/Users/me/Bob'\\''s Work'", "/Users/me/Bob's Work"],
      ["after a clone destination", "~/code/repo", "~/code/repo'/a b'", "/a b"],
      ["over part of the box", "~/code/old", "~/code/'/a b'", "/a b"],
    ])("reads the path copied from %s", (_source, previous, next, expected) => {
      expect(resolvePastedPath(previous, next)).toBe(expected);
    });

    it.each([
      ["typing a separator", "/Users/me", "/Users/me/"],
      ["typing a separator after a folder", "~/", "~//"],
      ["typing a trailing space", "/Users/My", "/Users/My "],
      ["deleting", "/Users/me/", "/Users/me"],
      ["pasting a relative folder", "~/", "~/Documents/code"],
      ["a longer path over a selection", "/Users/me", "/Users/me/code"],
      ["a longer path after a folder", "/Users/me/", "/Users/me/code"],
      ["quoted text that is no path", "", "'hello world'"],
      ["a quoted relative path", "", "'code/my app'"],
      ["a search ending in a quoted path", "", "find '/tmp/repo'"],
      ["a quote left open", "", "'/Users/me/My Code"],
      ["a quote inside the quotes", "", "'/Users/me/it's here'"],
      ["Windows separators", "", "C:\\Users\\me\\code"],
      ["a Windows dot folder", "", "C:\\Users\\me\\.config"],
      ["a Windows dot folder below home", "", "~/code\\.vscode"],
      ["a share", "", "\\\\host\\share\\code"],
      ["a backslash before a letter", "", "/Users/me/a\\b"],
    ])("keeps %s", (_case, previous, next) => {
      expect(resolvePastedPath(previous, next)).toBe(next);
    });

    it.each(["/Users/me/a\\ b", "~/code\\.vscode", "'/Users/me/My Code'"])(
      "leaves %s typed one character at a time",
      (typed) => {
        const box = [...typed].reduce((text, char) => resolvePastedPath(text, text + char), "");
        expect(box).toBe(typed);
      },
    );
  });
});

describe("posixShell", () => {
  const files = (...paths: Array<string>) => {
    const set = new Set(paths.map((p) => p.toLowerCase()));
    return (file: string) => set.has(file.toLowerCase());
  };

  describe("findGitBash", () => {
    it("finds the bash of the Git for Windows whose git.exe is on PATH, never WSL's", () => {
      const exists = files(
        "C:\\Windows\\System32\\bash.exe",
        "D:\\Tools\\Git\\cmd\\git.exe",
        "D:\\Tools\\Git\\bin\\bash.exe",
      );
      expect(findGitBash({ Path: "C:\\Windows\\System32;D:\\Tools\\Git\\cmd" }, exists)).toBe(
        "D:\\Tools\\Git\\bin\\bash.exe",
      );
    });

    it("walks up from mingw64\\bin and falls back to usr\\bin", () => {
      const exists = files("E:\\Git\\mingw64\\bin\\git.exe", "E:\\Git\\usr\\bin\\bash.exe");
      expect(findGitBash({ PATH: "E:\\Git\\mingw64\\bin" }, exists)).toBe(
        "E:\\Git\\usr\\bin\\bash.exe",
      );
    });

    it("takes CLAUDE_CODE_GIT_BASH_PATH first, then the default install locations", () => {
      expect(
        findGitBash({ CLAUDE_CODE_GIT_BASH_PATH: "F:\\bash.exe" }, files("F:\\bash.exe")),
      ).toBe("F:\\bash.exe");
      expect(
        findGitBash(
          { ProgramFiles: "C:\\Program Files" },
          files("C:\\Program Files\\Git\\bin\\bash.exe"),
        ),
      ).toBe("C:\\Program Files\\Git\\bin\\bash.exe");
      expect(
        findGitBash(
          { LOCALAPPDATA: "C:\\Users\\me\\AppData\\Local" },
          files("C:\\Users\\me\\AppData\\Local\\Programs\\Git\\bin\\bash.exe"),
        ),
      ).toBe("C:\\Users\\me\\AppData\\Local\\Programs\\Git\\bin\\bash.exe");
      expect(
        findGitBash({ PATH: "C:\\Windows\\System32" }, files("C:\\Windows\\System32\\bash.exe")),
      ).toBeUndefined();
    });

    // Started in a project, a relative path is the project's own: `.\cmd\git.exe` beside `.\bin\bash.exe`.
    it("skips every relative path: PATH entries, CLAUDE_CODE_GIT_BASH_PATH and install roots", () => {
      const planted = files(
        "cmd\\git.exe",
        "bin\\bash.exe",
        ".\\bash.exe",
        "Git\\bin\\bash.exe",
        "C:\\Git\\cmd\\git.exe",
        "C:\\Git\\bin\\bash.exe",
      );
      expect(
        findGitBash(
          {
            PATH: ".;cmd;.\\cmd",
            CLAUDE_CODE_GIT_BASH_PATH: ".\\bash.exe",
            ProgramFiles: ".",
            LOCALAPPDATA: "",
          },
          planted,
        ),
      ).toBeUndefined();
      expect(findGitBash({ PATH: "cmd;C:\\Git\\cmd" }, planted)).toBe("C:\\Git\\bin\\bash.exe");
    });
  });

  describe("posixShellCommand", () => {
    it("is /bin/sh -c off Windows and Git Bash -c on it, with a clear error when it is missing", () => {
      expect(posixShellCommand("echo $1", ["sh", "x"], { platform: "darwin" })).toEqual({
        command: "/bin/sh",
        args: ["-c", "echo $1", "sh", "x"],
      });
      expect(
        posixShellCommand("true", [], {
          platform: "win32",
          env: { CLAUDE_CODE_GIT_BASH_PATH: "G:\\bash.exe" },
          exists: files("G:\\bash.exe"),
        }),
      ).toEqual({
        command: "G:\\bash.exe",
        args: ["-c", "true"],
      });
      expect(() =>
        posixShellCommand("true", [], { platform: "win32", env: {}, exists: () => false }),
      ).toThrow(PosixShellMissingError);
    });

    it("runs a POSIX script with its arguments on this machine", () => {
      const { command, args } = posixShellCommand('printf "%s|%s" "$1" "$(echo ok)"', [
        "sh",
        "a b",
      ]);
      expect(execFileSync(command, args, { encoding: "utf8", windowsHide: true })).toBe("a b|ok");
    });
  });
});

describe("processEnv", () => {
  const windowsEnv = {
    Path: "C:\\Windows\\system32;C:\\Users\\me\\AppData\\Roaming\\npm",
    SystemRoot: "C:\\Windows",
    windir: "C:\\Windows",
    ComSpec: "C:\\Windows\\system32\\cmd.exe",
    PATHEXT: ".COM;.EXE;.BAT;.CMD",
    TEMP: "C:\\Users\\me\\AppData\\Local\\Temp",
    TMP: "C:\\Users\\me\\AppData\\Local\\Temp",
    USERPROFILE: "C:\\Users\\me",
    APPDATA: "C:\\Users\\me\\AppData\\Roaming",
    LOCALAPPDATA: "C:\\Users\\me\\AppData\\Local",
    ANTHROPIC_API_KEY: "sk-secret",
    https_proxy: "http://proxy:3128",
  };

  describe("pickEnv", () => {
    it("keeps the named variables and drops the rest off Windows", () => {
      expect(
        pickEnv(
          { PATH: "/usr/bin", HOME: "/home/me", SECRET: "x", SystemRoot: "C:\\Windows" },
          ["PATH", "HOME"],
          "linux",
        ),
      ).toEqual({
        PATH: "/usr/bin",
        HOME: "/home/me",
      });
    });

    it("matches names ignoring case on Windows, under the name the environment uses, and adds the essentials", () => {
      const picked = pickEnv(windowsEnv, ["PATH", "HOME", "HTTPS_PROXY", "https_proxy"], "win32");
      expect(picked.Path).toBe(windowsEnv.Path);
      expect(picked.PATH).toBeUndefined();
      expect(picked.https_proxy).toBe("http://proxy:3128");
      expect(Object.keys(picked).filter((key) => key.toUpperCase() === "HTTPS_PROXY")).toHaveLength(
        1,
      );
      for (const name of WINDOWS_ESSENTIAL_ENV) expect(picked[name], name).toBe(windowsEnv[name]);
      expect(picked.ANTHROPIC_API_KEY).toBeUndefined();
    });

    it("reads one variable ignoring case only on Windows", () => {
      expect(envKey(windowsEnv, "PATH", "win32")).toBe("Path");
      expect(envValue(windowsEnv, "path", "win32")).toBe(windowsEnv.Path);
      expect(envKey(windowsEnv, "PATH", "darwin")).toBeUndefined();
    });
  });
});

describe("runtimeDiscovery", () => {
  const homes: string[] = [];
  afterEach(() => {
    for (const home of homes.splice(0)) fs.rmSync(home, { recursive: true, force: true });
  });

  /** A home as a serving runtime leaves it; `record` overrides fields of server-runtime.json. */
  function publish(record: Record<string, unknown> = {}) {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "caveman-discovery-"));
    homes.push(home);
    const state = path.join(home, "userdata");
    fs.mkdirSync(state, { mode: 0o700 });
    fs.writeFileSync(
      path.join(state, "server-runtime.json"),
      JSON.stringify({
        version: 1,
        pid: process.pid,
        port: 4100,
        origin: "http://127.0.0.1:4100",
        startedAt: new Date().toISOString(),
        ...record,
      }),
    );
    fs.writeFileSync(path.join(state, "session-protocol.token"), "t0ken\n", { mode: 0o600 });
    return home;
  }

  it("finds a live runtime on loopback", () => {
    expect(discoverRuntime(publish())).toEqual({
      pid: process.pid,
      origin: "http://127.0.0.1:4100",
      url: "ws://127.0.0.1:4100/session/v1",
      token: "t0ken",
    });
  });

  it("rejects a non-loopback origin, a bad or dead pid and a record without a start time", () => {
    expect(discoverRuntime(publish({ origin: "http://192.0.2.1:4100" }))).toBeUndefined();
    for (const pid of [0, -1, 1.5, "1"]) expect(discoverRuntime(publish({ pid }))).toBeUndefined();
    expect(discoverRuntime(publish({ pid: 99_999_999 }))).toBeUndefined();
    expect(discoverRuntime(publish({ startedAt: undefined }))).toBeUndefined();
  });

  // Skipped on Windows: processStartedAt does not ask there (no ps; PowerShell is too slow for the desktop's main process).
  it.skipIf(process.platform === "win32")(
    "rejects a reused pid: one that started after the record was written",
    () => {
      // This test process is the "runtime"; ps says it started well after 2001.
      expect(processStartedAt(process.pid)).toBeGreaterThan(Date.parse("2001-01-01T00:00:00Z"));
      expect(discoverRuntime(publish({ startedAt: "2001-01-01T00:00:00.000Z" }))).toBeUndefined();
      const home = publish();
      expect(discoverRuntime(home, { startedAt: () => Date.now() + 5_000 })).toBeUndefined();
      expect(discoverRuntime(home, { startedAt: () => Date.now() - 5_000 })?.pid).toBe(process.pid);
    },
  );

  // Skipped on Windows: no uid or mode bits there; the profile's ACL is the ownership check (DiscoverOptions.uid).
  it.skipIf(process.platform === "win32")(
    "rejects files another user owns or others may write",
    () => {
      const home = publish();
      expect(discoverRuntime(home, { uid: (process.getuid?.() ?? 0) + 1 })).toBeUndefined();
      fs.chmodSync(path.join(home, "userdata", "session-protocol.token"), 0o666);
      expect(discoverRuntime(home)).toBeUndefined();
      fs.chmodSync(path.join(home, "userdata", "session-protocol.token"), 0o600);
      fs.chmodSync(path.join(home, "userdata"), 0o777);
      expect(discoverRuntime(home)).toBeUndefined();
    },
  );
});

describe("semver", () => {
  // Ported from T3 Code (MIT), packages/shared/src/semver.test.ts @ ab3a3cd1.

  describe("semver helpers", () => {
    it("matches supported range groups", () => {
      const range = "^22.16 || ^23.11 || >=24.10";

      expect(satisfiesSemverRange("22.16.0", range)).toBe(true);
      expect(satisfiesSemverRange("23.11.1", range)).toBe(true);
      expect(satisfiesSemverRange("24.10.0", range)).toBe(true);
      expect(satisfiesSemverRange("22.15.9", range)).toBe(false);
      expect(satisfiesSemverRange("23.10.9", range)).toBe(false);
      expect(satisfiesSemverRange("24.9.9", range)).toBe(false);
    });

    it("normalizes versions with a missing patch segment", () => {
      expect(normalizeSemverVersion("2.1")).toBe("2.1.0");
    });

    it("normalizes and parses shorthand major-only versions", () => {
      expect(normalizeSemverVersion("20")).toBe("20.0.0");
      expect(normalizeSemverVersion("v18")).toBe("v18.0.0");
      expect(normalizeSemverVersion("20-rc.1")).toBe("20.0.0-rc.1");
      expect(parseSemver("20")).toEqual({ major: 20, minor: 0, patch: 0, prerelease: [] });
    });

    it("compares shorthand versions numerically instead of lexically", () => {
      // Regression: "20" vs "9" previously fell back to string comparison, which
      // ordered "20" before "9" ("2" < "9").
      expect(compareSemverVersions("20", "9")).toBeGreaterThan(0);
      expect(compareSemverVersions("18", "18.0.0")).toBe(0);
    });

    it("still rejects non-numeric shorthand and keeps empty input empty", () => {
      expect(parseSemver("abc")).toBeNull();
      expect(normalizeSemverVersion("")).toBe("");
    });

    it("compares prerelease versions before stable versions", () => {
      expect(compareSemverVersions("2.1.111-beta.1", "2.1.111")).toBeLessThan(0);
    });

    it("keeps a prerelease whole when its identifiers contain hyphens", () => {
      // SemVer allows `-` inside prerelease identifiers, so only the first hyphen starts one.
      expect(normalizeSemverVersion("1.0.0-rc-1")).toBe("1.0.0-rc-1");
      expect(parseSemver("1.0.0-beta-2.1")?.prerelease).toEqual(["beta-2", "1"]);
      expect(compareSemverVersions("2.0.0-beta-2", "2.0.0-beta-3")).toBeLessThan(0);
      expect(compareSemverVersions("1.0.0-rc-1", "1.0.0-rc-1")).toBe(0);
    });

    it("ignores build metadata, as SemVer says, when parsing and comparing engine versions", () => {
      expect(parseSemver("1.2.3+build.5")).toEqual({
        major: 1,
        minor: 2,
        patch: 3,
        prerelease: [],
      });
      expect(parseSemver("v1.0.0-rc-1+build-5.6")?.prerelease).toEqual(["rc-1"]);
      expect(compareSemverVersions("1.2.3+build.5", "1.2.3")).toBe(0);
      expect(compareSemverVersions("1.2.3+build.5", "1.2.10")).toBeLessThan(0);
      expect(compareSemverVersions("1.0.0-rc-1+build.5", "1.0.0-rc-1+build.6")).toBe(0);
      expect(compareSemverVersions("1.0.0-rc-1+build.5", "1.0.0")).toBeLessThan(0);
    });

    it("falls back to lexical comparison for malformed numeric segments", () => {
      expect(compareSemverVersions("1.2.3abc", "1.2.10")).toBeGreaterThan(0);
    });

    it("preserves hyphens within prerelease identifiers", () => {
      expect(normalizeSemverVersion("20-alpha-1")).toBe("20.0.0-alpha-1");
      expect(parseSemver("1.2.3-alpha-1.2")).toEqual({
        major: 1,
        minor: 2,
        patch: 3,
        prerelease: ["alpha-1", "2"],
      });
      expect(parseSemver("1.2.3-x-y-z.--")?.prerelease).toEqual(["x-y-z", "--"]);
    });

    it("distinguishes releases whose identifiers differ after a hyphen", () => {
      expect(compareSemverVersions("1.2.3-alpha-1", "1.2.3-alpha-2")).toBeLessThan(0);
      expect(compareSemverVersions("1.2.3-alpha-2", "1.2.3-alpha-1")).toBeGreaterThan(0);
      expect(compareSemverVersions("1.2.3-alpha-1.2", "1.2.3-alpha-1.10")).toBeLessThan(0);
      expect(compareSemverVersions("1.2.3-alpha.1+build-2", "1.2.3-alpha.1+build-3")).toBe(0);
    });

    it("supports comparison comparators", () => {
      expect(satisfiesSemverRange("24.9.0", ">=24.0 <24.10")).toBe(true);
      expect(satisfiesSemverRange("24.10.0", ">=24.0 <24.10")).toBe(false);
      for (const gap of [" ", "\t", "\n"]) {
        const range = `>=${gap}24.0 <${gap}24.10`;
        expect(satisfiesSemverRange("24.9.0", range)).toBe(true);
        expect(satisfiesSemverRange("24.10.0", range)).toBe(false);
        expect(satisfiesSemverRange("22.16.0", `^${gap}22.16 || >=${gap}24.10`)).toBe(true);
      }
    });

    it("honors caret range upper bounds for zero-major versions", () => {
      expect(satisfiesSemverRange("0.5.0", "^0")).toBe(true);
      expect(satisfiesSemverRange("0.0.4", "^0.0")).toBe(true);
      expect(satisfiesSemverRange("1.0.0", "^0")).toBe(false);
      expect(satisfiesSemverRange("0.1.0", "^0.0")).toBe(false);
      expect(satisfiesSemverRange("0.2.3", "^0.2.3")).toBe(true);
      expect(satisfiesSemverRange("0.2.9", "^0.2.3")).toBe(true);
      expect(satisfiesSemverRange("0.3.0", "^0.2.3")).toBe(false);
      expect(satisfiesSemverRange("0.5.0", "^0.2.3")).toBe(false);
      expect(satisfiesSemverRange("0.0.3", "^0.0.3")).toBe(true);
      expect(satisfiesSemverRange("0.0.4", "^0.0.3")).toBe(false);
      expect(satisfiesSemverRange("0.0.0", "^0.0.0")).toBe(true);
      expect(satisfiesSemverRange("0.0.1", "^0.0.0")).toBe(false);
    });

    it("rejects invalid versions and unsupported range syntax", () => {
      expect(satisfiesSemverRange("not-a-version", ">=24.0")).toBe(false);
      expect(satisfiesSemverRange("24.10.0", "~24.10")).toBe(false);
    });

    it("keeps the range checker stringifiable and executable as plain JavaScript", () => {
      const source = satisfiesSemverRange.toString();
      const recreated = Function(`return (${source});`)() as typeof satisfiesSemverRange;

      expect(source).toContain("function satisfiesSemverRange");
      expect(source).not.toContain(": string");
      expect(source).not.toContain(": boolean");
      expect(recreated("0.5.0", "^0")).toBe(true);
      expect(recreated("0.0.4", "^0.0")).toBe(true);
      expect(recreated("24.10.0", ">=24.10")).toBe(true);
      expect(recreated("24.9.9", ">=24.10")).toBe(false);
    });
  });
});

describe("t3ProjectFile", () => {
  // Ported from T3 Code (MIT), packages/shared/src/t3ProjectFile.test.ts @ ab3a3cd1.

  const decodeJson = Schema.decodeUnknownSync(T3ProjectFileFromJson);

  describe("buildT3ProjectFileJsonSchema", () => {
    it("emits a draft 2020-12 schema with the published $id", () => {
      const schema = buildT3ProjectFileJsonSchema();

      expect(schema.$schema).toBe("https://json-schema.org/draft/2020-12/schema");
      expect(schema.$id).toBe("https://caveman.so/schema/t3.json");
      expect(schema.type).toBe("object");
      expect(schema.additionalProperties).toBe(false);
    });

    it("documents every supported field", () => {
      const schema = buildT3ProjectFileJsonSchema() as {
        properties: Record<
          string,
          {
            description?: string;
            items?: { properties: Record<string, unknown>; required: ReadonlyArray<string> };
          }
        >;
        required?: ReadonlyArray<string>;
      };

      expect(Object.keys(schema.properties).sort()).toEqual([
        "$schema",
        "defaultThreadEnvMode",
        "iconPath",
        "scripts",
        "worktreeSubmodules",
      ]);
      expect(schema.required).toBeUndefined();
      expect(schema.properties.iconPath?.description).toContain("Workspace-relative path");
      expect(schema.properties.defaultThreadEnvMode?.description).toContain("new threads start");

      const script = schema.properties.scripts?.items;
      expect(script?.required).toEqual(["name", "command"]);
      expect(Object.keys(script?.properties ?? {}).sort()).toEqual([
        "async",
        "autoOpenPreview",
        "command",
        "icon",
        "name",
        "previewUrl",
        "runOnSettle",
        "runOnWorktreeCreate",
      ]);
    });

    it("stays JSON-serializable", () => {
      const schema = buildT3ProjectFileJsonSchema();
      expect(JSON.parse(JSON.stringify(schema))).toEqual(schema);
    });
  });

  describe("T3ProjectFileFromJson", () => {
    it("decodes lenient JSONC with comments and trailing commas", () => {
      const decoded = decodeJson(`{
      // team scripts
      "iconPath": "assets/logo.svg",
      "scripts": [
        { "name": "Dev", "command": "pnpm dev", },
      ],
    }`);

      expect(decoded.iconPath).toBe("assets/logo.svg");
      expect(decoded.scripts?.[0]).toEqual({ name: "Dev", command: "pnpm dev" });
    });

    it("fails on malformed JSON", () => {
      expect(() => decodeJson("{ not json")).toThrow();
    });
  });

  describe("parseT3ProjectFile", () => {
    it("reads project defaults from JSONC with a URL in a block comment", () => {
      expect(
        parseT3ProjectFile(`{
        /* See https://t3.codes/schema/t3.json */
        "defaultThreadEnvMode": "worktree"
      }`),
      ).toEqual({ defaultThreadEnvMode: "worktree" });
    });

    it("returns null for malformed or invalid contents", () => {
      expect(parseT3ProjectFile("{ not json")).toBeNull();
      expect(parseT3ProjectFile('{ "defaultThreadEnvMode": "spaceship" }')).toBeNull();
    });
  });
});

describe("thirdPartyLicenses", () => {
  // Ported from T3 Code (MIT), packages/shared/src/thirdPartyLicenses.test.ts @ ab3a3cd1.

  const ENTRIES: ReadonlyArray<ThirdPartyLicenseEntry> = [
    {
      bundles: ["web"],
      kind: "package",
      license: "MIT",
      name: "react",
      noticeText: "React license",
      sourceUrl: "https://react.dev",
      version: "19.2.6",
    },
    {
      bundles: ["assets", "mobile"],
      kind: "custom",
      license: "CC-BY-4.0",
      name: "sample-icons",
      noticeText: "Icon notice",
      sourceUrl: null,
      version: null,
    },
  ];

  describe("third-party license manifests", () => {
    it("decodes the generated manifest shape", () => {
      expect(decodeThirdPartyLicenseManifest({ schemaVersion: 1, entries: ENTRIES })).toEqual({
        schemaVersion: 1,
        entries: ENTRIES,
      });
    });

    it("rejects unsupported manifest versions", () => {
      expect(() => decodeThirdPartyLicenseManifest({ schemaVersion: 2, entries: [] })).toThrow(
        "unsupported format",
      );
    });

    it("rejects unsafe source links", () => {
      expect(() =>
        decodeThirdPartyLicenseManifest({
          schemaVersion: 1,
          entries: [{ ...ENTRIES[0]!, sourceUrl: "javascript:alert(1)" }],
        }),
      ).toThrow("invalid shape");
    });

    it("rejects duplicate navigation keys", () => {
      expect(() =>
        decodeThirdPartyLicenseManifest({ schemaVersion: 1, entries: [ENTRIES[0]!, ENTRIES[0]!] }),
      ).toThrow("duplicate entry");
    });

    it("filters by package, license, version, and bundle", () => {
      expect(filterThirdPartyLicenseEntries(ENTRIES, "react 19.2")).toEqual([ENTRIES[0]]);
      expect(filterThirdPartyLicenseEntries(ENTRIES, "cc-by mobile")).toEqual([ENTRIES[1]]);
      expect(filterThirdPartyLicenseEntries(ENTRIES, "apache")).toEqual([]);
    });

    it("formats platform bundle names for display", () => {
      expect(
        formatLicenseBundles(["android", "assets", "ios", "mobile", "plugin", "constructor"]),
      ).toBe("Android, Assets, iOS, Mobile, plugin, constructor");
    });

    it("finds an entry by its stable navigation key", () => {
      const entry = ENTRIES[0]!;
      expect(findThirdPartyLicenseEntry(ENTRIES, thirdPartyLicenseEntryKey(entry))).toBe(entry);
    });

    it("uses path-safe navigation keys for scoped packages", () => {
      expect(thirdPartyLicenseEntryKey({ ...ENTRIES[0]!, name: "@scope/package" })).not.toContain(
        "/",
      );
    });

    it("uses distinct navigation keys when names and versions contain delimiters", () => {
      const first = thirdPartyLicenseEntryKey({ ...ENTRIES[0]!, name: "a:1", version: null });
      const second = thirdPartyLicenseEntryKey({ ...ENTRIES[0]!, name: "a", version: "1:custom" });

      expect(first).not.toBe(second);
    });
  });
});
