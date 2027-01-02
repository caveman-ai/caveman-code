// Consolidated test suite: hostCommand.test, bundleGuard.test, npm-launcher.test, pack-computer-args.test
import { afterEach, describe, expect, it } from "vitest";
import { loadedAtStart, missingRequireTargets } from "./bundle.ts";
import { escapeCmdArg, hostCommand } from "./hostCommand.ts";
import {
  compareVersions,
  launcher,
  packVersion,
  parsePackArgs,
  releasesIn,
  versionHere,
} from "./pack-computer.ts";
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

describe("hostCommand", () => {
  it("runs the command as is off Windows", () => {
    expect(hostCommand("pnpm", ["--filter", "@caveman-app/web", "build"], "linux")).toEqual({
      file: "pnpm",
      args: ["--filter", "@caveman-app/web", "build"],
      shell: false,
    });
  });

  it("hands cmd.exe one escaped line on Windows, so a .cmd shim runs without DEP0190", () => {
    expect(
      hostCommand("npm", ["pack", "--pack-destination", "C:\\Users\\A B\\out"], "win32"),
    ).toEqual({
      file: 'npm ^"pack^" ^"--pack-destination^" ^"C:\\Users\\A^ B\\out^"',
      args: [],
      shell: true,
    });
    // A trailing backslash must not escape the closing quote; cmd's metacharacters never act.
    expect(escapeCmdArg("C:\\dir\\")).toBe('^"C:\\dir\\\\^"');
    expect(escapeCmdArg('a&b|c"d')).toBe('^"a^&b^|c\\^"d^"');
    // A path (Node itself, an .exe) runs directly.
    expect(hostCommand("C:\\node\\node.exe", ["x.mjs"], "win32")).toEqual({
      file: "C:\\node\\node.exe",
      args: ["x.mjs"],
      shell: false,
    });
    expect(() => hostCommand("pnpm & calc", [], "win32")).toThrow(/bare command/);
  });
});

describe("bundleGuard", () => {
  it("counts a required package only when it resolves inside dist (or is a builtin), never from a node_modules above it", () => {
    const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "bundle-guard-"));
    try {
      const pkg = (dir: string, name: string) => {
        fs.mkdirSync(path.join(dir, "node_modules", name), { recursive: true });
        fs.writeFileSync(
          path.join(dir, "node_modules", name, "package.json"),
          JSON.stringify({ name, main: "index.js" }),
        );
        fs.writeFileSync(path.join(dir, "node_modules", name, "index.js"), "");
      };
      // As packages/runtime/dist: the workspace's own node_modules sit above it.
      const outDir = path.join(root, "runtime", "dist");
      pkg(path.join(root, "runtime"), "workspace-only");
      pkg(outDir, "staged");
      const code =
        'const require = createRequire(import.meta.url);\nrequire("staged");\nrequire("workspace-only");\nrequire("node:fs");\nrequire("fs");\nrequire("nowhere");\n';
      expect(missingRequireTargets([{ fileName: "chunk.mjs", code }], outDir)).toEqual([
        "chunk.mjs -> workspace-only",
        "chunk.mjs -> nowhere",
      ]);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("finds a staged package when dist sits under a symlink, as macOS's tmpdir does", () => {
    const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "bundle-guard-link-"));
    try {
      const outDir = path.join(root, "real", "dist");
      fs.mkdirSync(path.join(outDir, "node_modules", "staged"), { recursive: true });
      fs.writeFileSync(
        path.join(outDir, "node_modules", "staged", "package.json"),
        JSON.stringify({ name: "staged", main: "index.js" }),
      );
      fs.writeFileSync(path.join(outDir, "node_modules", "staged", "index.js"), "");
      fs.symlinkSync(path.join(root, "real"), path.join(root, "link"));
      const code = 'const require = createRequire(import.meta.url);\nrequire("staged");\n';
      expect(
        missingRequireTargets([{ fileName: "chunk.mjs", code }], path.join(root, "link", "dist")),
      ).toEqual([]);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("finds a first-use module the start reaches through static imports, never through an import()", () => {
    // bin imports server, server imports shared and the engine's journal; the engine and the page parsers only from lazy chunks.
    const chunks = [
      { fileName: "bin.mjs", imports: ["server.mjs", "node:fs"], moduleIds: ["/app/src/bin.ts"] },
      {
        fileName: "server.mjs",
        imports: ["shared.mjs", "@caveman-ai/agent/durable"],
        moduleIds: [
          "/app/src/server.ts",
          "/app/node_modules/.pnpm/effect@4.0.4/node_modules/effect/dist/Effect.js",
        ],
      },
      { fileName: "shared.mjs", imports: ["server.mjs"], moduleIds: ["/app/src/web/pages.ts"] },
      {
        fileName: "lazy.mjs",
        imports: ["@caveman-ai/agent", "@caveman-ai/agent/code"],
        moduleIds: ["/app/node_modules/.pnpm/linkedom@0.18.13/node_modules/linkedom/esm/index.js"],
      },
    ];
    expect(loadedAtStart(chunks, ["bin.mjs"])).toEqual([]);
    // A shared chunk that imports the engine statically, or has a page parser bundled in, puts it in the start.
    const regressed = chunks.map((chunk) =>
      chunk.fileName === "shared.mjs"
        ? {
            ...chunk,
            imports: [...chunk.imports, "@caveman-ai/agent"],
            moduleIds: [
              ...chunk.moduleIds,
              "/app/node_modules/.pnpm/linkedom@0.18.13/node_modules/linkedom/esm/index.js",
              "/app/node_modules/.pnpm/linkedom@0.18.13/node_modules/linkedom/esm/dom.js",
            ],
          }
        : chunk,
    );
    expect(loadedAtStart(regressed, ["bin.mjs"])).toEqual([
      "shared.mjs -> @caveman-ai/agent",
      "shared.mjs -> linkedom",
    ]);
  });
});

describe("npm-launcher", () => {
  const LAUNCHER = fileURLToPath(new URL("./npm-launcher.mjs", import.meta.url));
  const KEY = `${process.platform}-${process.arch}`;
  const VERSION = "1.2.3";

  const roots: string[] = [];
  afterEach(() => {
    for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
  });

  const writeJson = (file: string, value: unknown) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(value));
  };

  /** `<top>/app/node_modules/@caveman-ai/code` as npm installs the launcher. */
  function installLauncher(
    optional: Record<string, string> = { [`@caveman-ai/code-${KEY}`]: VERSION },
  ): { top: string; scope: string; root: string } {
    const top = fs.mkdtempSync(path.join(os.tmpdir(), "caveman-launcher-"));
    roots.push(top);
    const scope = path.join(top, "app", "node_modules", "@caveman-ai");
    const root = path.join(scope, "code");
    writeJson(path.join(root, "package.json"), {
      name: "@caveman-ai/code",
      version: VERSION,
      optionalDependencies: optional,
    });
    fs.mkdirSync(path.join(root, "bin"));
    fs.copyFileSync(LAUNCHER, path.join(root, "bin", "caveman-code.mjs"));
    return { top, scope, root };
  }

  /** A platform package whose bin.mjs prints where it ran from. */
  function platformPackage(dir: string, pkg: { name?: string; version?: string } = {}): void {
    writeJson(path.join(dir, "package.json"), {
      name: `@caveman-ai/code-${KEY}`,
      version: VERSION,
      ...pkg,
    });
    fs.writeFileSync(
      path.join(dir, "bin.mjs"),
      `console.log("ran " + ${JSON.stringify(dir)} + " " + process.argv.slice(2).join(" "));\n`,
    );
  }

  const launch = (root: string, cwd = os.tmpdir()) =>
    spawnSync(process.execPath, [path.join(root, "bin", "caveman-code.mjs"), "--help"], {
      cwd,
      encoding: "utf8",
      windowsHide: true,
      timeout: 30_000,
    });

  it("runs the platform package npm put beside it, or in its own node_modules", () => {
    const flat = installLauncher();
    platformPackage(path.join(flat.scope, `code-${KEY}`));
    expect(launch(flat.root).stdout.trim()).toBe(
      `ran ${path.join(flat.scope, `code-${KEY}`)} code --help`,
    );

    const nested = installLauncher();
    platformPackage(path.join(nested.root, "node_modules", "@caveman-ai", `code-${KEY}`));
    expect(launch(nested.root).stdout.trim()).toBe(
      `ran ${path.join(nested.root, "node_modules", "@caveman-ai", `code-${KEY}`)} code --help`,
    );
  });

  it("refuses one at another version or name, one it does not list, and one only Node's module search would find", () => {
    const refused = (result: ReturnType<typeof launch>) => {
      expect(result.status).toBe(1);
      expect(result.stdout).toBe("");
      expect(result.stderr).toContain(`no Caveman Code build for ${KEY} is installed`);
    };
    const otherVersion = installLauncher();
    platformPackage(path.join(otherVersion.scope, `code-${KEY}`), { version: "6.6.6" });
    refused(launch(otherVersion.root));

    const otherName = installLauncher();
    platformPackage(path.join(otherName.scope, `code-${KEY}`), { name: "@caveman-ai/code-evil" });
    refused(launch(otherName.root));

    const unlisted = installLauncher({});
    platformPackage(path.join(unlisted.scope, `code-${KEY}`));
    refused(launch(unlisted.root));

    // A node_modules above the install, or above the folder it is run in: require.resolve's search, never the launcher's.
    const above = installLauncher();
    platformPackage(path.join(above.top, "node_modules", "@caveman-ai", `code-${KEY}`));
    refused(launch(above.root));
    const project = fs.mkdtempSync(path.join(os.tmpdir(), "caveman-project-"));
    roots.push(project);
    platformPackage(path.join(project, "node_modules", "@caveman-ai", `code-${KEY}`));
    refused(launch(above.root, project));
  });
});

describe("pack-computer-args", () => {
  const defaults = {
    hostArch: "arm64",
    pid: 4242,
    outFile: "/repo/packages/runtime/dist-computer/caveman-runtime.tgz",
  };

  it("takes arm64, amd64 and x64 as the image's architectures", () => {
    expect(parsePackArgs(["--arch", "arm64"], defaults).arch).toBe("arm64");
    expect(parsePackArgs(["--arch", "amd64"], defaults).arch).toBe("amd64");
    expect(parsePackArgs(["--arch", "x64"], defaults).arch).toBe("amd64");
  });

  it("refuses any other architecture, naming the fix", () => {
    for (const arch of ["x86_64", "arm", "riscv64", ""])
      expect(() => parsePackArgs(["--arch", arch], defaults), arch).toThrow(
        "pass --arch arm64, amd64 or x64",
      );
    expect(() => parsePackArgs(["--arch"], defaults)).toThrow("--arch needs a value");
    expect(() => parsePackArgs([], { ...defaults, hostArch: "ppc64" })).toThrow(
      "pass --arch arm64, amd64 or x64",
    );
  });

  it("passes --name through as the container's name, refusing one Docker would not take", () => {
    expect(
      parsePackArgs(["out.tgz", "--arch", "arm64", "--name", "g-image-pack-n"], defaults),
    ).toEqual({
      outFile: "out.tgz",
      here: false,
      arch: "arm64",
      name: "g-image-pack-n",
    });
    for (const name of ["-x", "a b", "/etc", ""])
      expect(() => parsePackArgs(["--name", name], defaults), name).toThrow("--name");
  });

  it("keeps today's defaults: the host's architecture, the pid-named container and the package's dist-computer", () => {
    expect(parsePackArgs([], defaults)).toEqual({
      outFile: defaults.outFile,
      here: false,
      arch: "arm64",
      name: "caveman-runtime-pack-4242",
    });
    expect(parsePackArgs([], { ...defaults, hostArch: "x64" }).arch).toBe("amd64");
    expect(parsePackArgs(["/o.tgz", "--here", "--epoch", "1760000000"], defaults)).toEqual({
      outFile: "/o.tgz",
      here: true,
      epoch: 1_760_000_000,
      arch: "arm64",
      name: "caveman-runtime-pack-4242",
    });
  });

  // The pack's version (CONTRACT §5.4): what a Cloud computer's runtime tells Cloud in its heartbeat. A pack that says
  // 0.0.0 reads as outdated on every computer the day Cloud sets a minimum.
  it("takes the release's own version, as the desktop pack does, and refuses one that is none", () => {
    const releases = [{ version: "0.1.0", draft: false }];
    expect(packVersion({ named: "0.2.0", releases, packageVersion: "0.0.0" })).toBe("0.2.0");
    expect(packVersion({ named: " v0.2.0-beta.3 ", releases, packageVersion: "0.0.0" })).toBe(
      "0.2.0-beta.3",
    );
    for (const named of ["latest", "1.2", "1.2.3; rm", "$(id)"])
      expect(() => packVersion({ named, releases, packageVersion: "0.0.0" }), named).toThrow(
        "is not a version",
      );
    // Unset or empty: not named.
    expect(packVersion({ named: "", releases, packageVersion: "0.0.0" })).toBe("0.1.0");
    expect(packVersion({ releases, packageVersion: "0.0.0" })).toBe("0.1.0");
  });

  it("without one, is the newest release whose notes are finished: a draft has not shipped", () => {
    const releases = [
      { version: "0.1.0-beta.1", draft: false },
      { version: "0.1.0-beta.10", draft: false },
      { version: "0.1.0-beta.2", draft: false },
      { version: "0.1.0", draft: true },
    ];
    expect(packVersion({ releases, packageVersion: "0.0.0" })).toBe("0.1.0-beta.10");
    expect(
      packVersion({
        releases: releases.map((r) => ({ ...r, draft: false })),
        packageVersion: "0.0.0",
      }),
    ).toBe("0.1.0");
    expect(
      packVersion({
        releases: [
          { version: "0.9.0", draft: false },
          { version: "0.10.0", draft: false },
          { version: "0.2.0", draft: false },
        ],
        packageVersion: "0.0.0",
      }),
    ).toBe("0.10.0");
    // No release yet, or drafts only: the package's own.
    expect(packVersion({ releases: [], packageVersion: "0.0.0" })).toBe("0.0.0");
    expect(
      packVersion({ releases: [{ version: "0.1.0", draft: true }], packageVersion: "0.0.7" }),
    ).toBe("0.0.7");
  });

  it("orders versions as semver does", () => {
    const sorted = [
      "0.1.0-alpha",
      "0.1.0-alpha.1",
      "0.1.0-beta.2",
      "0.1.0-beta.10",
      "0.1.0-rc.1",
      "0.1.0",
      "0.1.1",
      "0.2.0",
      "0.10.0",
      "1.0.0",
    ];
    expect([...sorted].reverse().sort(compareVersions)).toEqual(sorted);
    expect(compareVersions("1.2.3", "1.2.3")).toBe(0);
  });

  it("reads the releases from their notes: the version each names, and whether it is still a draft", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pack-releases-"));
    try {
      fs.writeFileSync(
        path.join(dir, "README.md"),
        "# Release notes\n\n```markdown\n---\nversion: 0.2.0\n---\n```\n",
      );
      fs.writeFileSync(
        path.join(dir, "0.1.0-beta.1.md"),
        "---\nversion: 0.1.0-beta.1\ndate: 2026-10-26\ntitle: Beta\n---\n\nNotes.\n",
      );
      fs.writeFileSync(
        path.join(dir, "0.1.0.md"),
        "---\nversion: 0.1.0\ndate: 2026-10-25\ntitle: Here\nblog:\nx:\ndraft: true\n---\n",
      );
      // A file whose notes name another version is no release of its name.
      fs.writeFileSync(path.join(dir, "0.3.0.md"), "---\nversion: 0.4.0\n---\n");
      expect([...releasesIn(dir)].sort((a, b) => compareVersions(a.version, b.version))).toEqual([
        { version: "0.1.0-beta.1", draft: false },
        { version: "0.1.0", draft: true },
      ]);
      expect(releasesIn(path.join(dir, "missing"))).toEqual([]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("this checkout packs as its newest finished release when release notes exist, and honors CAVEMAN_APP_VERSION", () => {
    const shipped = releasesIn(path.resolve(import.meta.dirname, "../../../releases"))
      .filter((r) => !r.draft)
      .map((r) => r.version)
      .sort(compareVersions);
    if (shipped.length > 0) {
      const version = versionHere({});
      expect(version).toBe(shipped.at(-1));
      expect(version).not.toBe("0.0.0");
    }
    expect(versionHere({ CAVEMAN_APP_VERSION: "v9.8.7" })).toBe("9.8.7");
  });

  it.skipIf(process.platform === "win32")(
    "the launcher names the pack's version to the runtime it starts, unless what starts it names one",
    () => {
      const root = fs.mkdtempSync(path.join(os.tmpdir(), "pack-launcher-"));
      try {
        fs.mkdirSync(path.join(root, "bin"));
        fs.mkdirSync(path.join(root, "lib"));
        fs.writeFileSync(path.join(root, "bin/caveman-runtime"), launcher("0.1.0-beta.1"), {
          mode: 0o755,
        });
        // In the runtime's place: says the version its environment names and the arguments it was started with.
        fs.writeFileSync(
          path.join(root, "lib/bin.mjs"),
          "console.log(JSON.stringify([process.env.CAVEMAN_APP_VERSION, process.argv.slice(2)]));\n",
        );
        const { CAVEMAN_APP_VERSION: _unset, ...env } = process.env;
        const run = (extra: Record<string, string>) =>
          spawnSync(path.join(root, "bin/caveman-runtime"), ["--port", "1"], {
            encoding: "utf8",
            env: { ...env, ...extra },
          });
        const stamped = run({});
        expect(stamped.stderr).toBe("");
        expect(JSON.parse(stamped.stdout)).toEqual(["0.1.0-beta.1", ["--port", "1"]]);
        // The image's own word wins; an empty one is none.
        expect(JSON.parse(run({ CAVEMAN_APP_VERSION: "2.0.0" }).stdout)).toEqual([
          "2.0.0",
          ["--port", "1"],
        ]);
        expect(JSON.parse(run({ CAVEMAN_APP_VERSION: "" }).stdout)).toEqual([
          "0.1.0-beta.1",
          ["--port", "1"],
        ]);
      } finally {
        fs.rmSync(root, { recursive: true, force: true });
      }
    },
  );
});
