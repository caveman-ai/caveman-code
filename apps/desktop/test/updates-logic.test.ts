import { merge } from "../scripts/merge-update-manifests.mjs";
import { serveUpdates, servedFile } from "../scripts/mock-update-server.mjs";
import { newerThanFeed, nextRelease, nightlyVersion } from "../scripts/nightly-version.mjs";
import { normalizeReleaseNotes, noteItems } from "../src/updates/releaseNotes.ts";
import {
  appUpdateFeed,
  channelOf,
  feedUrl,
  isNightlyVersion,
  nightlyBuildDay,
  offerable,
  readChannel,
  writeChannel,
} from "../src/updates/updateChannels.ts";
import {
  initialUpdateState,
  notAppliedVersion,
  onChannelChange,
  onCheckFailure,
  onCheckStart,
  onDownloadFailure,
  onDownloadProgress,
  onDownloaded,
  onInstallFailure,
  onNoUpdate,
  onUpdateAvailable,
  type UpdateState,
} from "../src/updates/updateMachine.ts";
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

describe("merge-update-manifests", () => {
  // @ts-expect-error: a plain .mjs script

  const manifest = (arch: string, version = "0.1.0") => `version: ${version}
files:
  - url: Caveman Code-${version}-${arch}-mac.zip
    sha512: ${arch}zip
    size: 1
  - url: Caveman Code-${version}-${arch}.dmg
    sha512: ${arch}dmg
    size: 2
path: Caveman Code-${version}-${arch}-mac.zip
sha512: ${arch}zip
releaseDate: '2026-10-16T00:00:00.000Z'
`;

  describe("merge-update-manifests", () => {
    it("lists every arch's files under the first manifest's version and path", () => {
      const merged: string = merge([manifest("arm64"), manifest("x64")]);
      expect(merged.match(/- url: /g)).toHaveLength(4);
      expect(merged).toContain("  - url: Caveman Code-0.1.0-x64-mac.zip\n    sha512: x64zip");
      expect(
        merged.startsWith("version: 0.1.0\nfiles:\n  - url: Caveman Code-0.1.0-arm64-mac.zip"),
      ).toBe(true);
      expect(
        merged.endsWith(
          "path: Caveman Code-0.1.0-arm64-mac.zip\nsha512: arm64zip\nreleaseDate: '2026-10-16T00:00:00.000Z'\n",
        ),
      ).toBe(true);
    });

    it("refuses manifests of different versions or another shape", () => {
      expect(() => merge([manifest("arm64"), manifest("x64", "0.1.1")])).toThrow(/versions differ/);
      expect(() => merge(["hello: world\n"])).toThrow(/not an electron-builder/);
    });
  });
});

describe("releaseNotes", () => {
  describe("release notes from the feed", () => {
    it("turn a nightly's commit list into items", () => {
      const note =
        "## New\n- desktop: Stable and Nightly channels\n- runtime: faster start\n\n## Fixed\n- web: the composer keeps its draft";
      expect(normalizeReleaseNotes(note, "0.4.3-nightly.20261109.12", "nightly")).toEqual([
        {
          version: "0.4.3-nightly.20261109.12",
          items: [
            "desktop: Stable and Nightly channels",
            "runtime: faster start",
            "web: the composer keeps its draft",
          ],
          releasedAt: "2026-11-09",
        },
      ]);
    });

    it("reduce HTML and markdown to words, drop front matter and comments, and cap the list", () => {
      expect(noteItems("<ul><li>A <b>bold</b> &amp; <a href='x'>linked</a> fix</li></ul>")).toEqual(
        ["A bold & linked fix"],
      );
      expect(
        noteItems(
          "---\nversion: 0.4.3\ntitle: x\n---\n\nIntro line.\n\n## Card\n\n[Docs](https://caveman.so) here\n<!-- draft -->",
        ),
      ).toEqual(["Intro line.", "Docs here"]);
      expect(
        noteItems(Array.from({ length: 20 }, (_, i) => `- item ${i}`).join("\n")),
      ).toHaveLength(8);
      expect(noteItems(`- ${"x".repeat(400)}`)[0]).toHaveLength(220);
      expect(noteItems(null)).toEqual([]);
    });

    it("keep only the channel's entries, newest first, dated by the feed or the nightly's day", () => {
      const notes = normalizeReleaseNotes(
        [
          { version: "0.4.3", note: "- stable fix" },
          { version: "0.4.3-nightly.20261109.2", note: "- second" },
          { version: "0.4.3-nightly.20261108.1", note: "- first" },
          { version: "0.4.3-nightly.20261107.1", note: "" },
          { bad: true },
        ],
        "0.4.3-nightly.20261109.2",
        "nightly",
        "2026-11-09T06:00:00.000Z",
      );
      expect(notes.map((n) => [n.version, n.releasedAt])).toEqual([
        ["0.4.3-nightly.20261109.2", "2026-11-09T06:00:00.000Z"],
        ["0.4.3-nightly.20261108.1", "2026-11-08"],
      ]);
      expect(normalizeReleaseNotes(42, "0.4.3", "stable")).toEqual([]);
    });
  });
});

describe("releaseScripts", () => {
  // @ts-expect-error plain .mjs scripts without type declarations
  // @ts-expect-error plain .mjs scripts without type declarations

  const scripts = fileURLToPath(new URL("../scripts/", import.meta.url));

  describe("nightly versions", () => {
    it("lead to the patch after the newest tag or release note", () => {
      expect(nextRelease(["desktop-v0.4.1", "desktop-v0.4.2", "desktop-v0.3.9"])).toBe("0.4.3");
      expect(nextRelease([])).toBe("0.1.0");
      expect(
        nextRelease(["desktop-v0.4.2", "desktop-v0.4.3-nightly.20261109.1", "v9.9.9-junk"]),
      ).toBe("0.4.3");
      // A release staged but not yet tagged: its notes are on main, so the nightly after it sorts above it.
      expect(nextRelease(["desktop-v0.4.2"], ["README.md", "0.4.2.md", "0.4.3.md"])).toBe("0.4.4");
      expect(
        offerable(
          "0.4.3",
          nightlyVersion(["desktop-v0.4.2"], "20261110", 7, ["0.4.3.md"]),
          "stable",
        ),
      ).toBe(false);
    });

    it("sort above a prerelease, so Stable never offers it over a nightly that may hold newer code", () => {
      expect(nextRelease(["desktop-v0.4.2", "desktop-v0.5.0-rc.1"])).toBe("0.5.1");
      expect(nextRelease(["desktop-v0.1.0-beta.1"])).toBe("0.1.1");
      const nightly = nightlyVersion(["desktop-v0.5.0-rc.1"], "20261110", 3);
      expect(offerable("0.5.0-rc.1", nightly, "stable")).toBe(false);
      expect(offerable("0.5.0", nightly, "stable")).toBe(false);
      expect(offerable("0.5.1", nightly, "stable")).toBe(true);
    });

    it("are <next>-nightly.<YYYYMMDD>.<run>, on the Nightly channel, above the last release and below the next", () => {
      const version = nightlyVersion(["desktop-v0.4.2"], "20261109", 12);
      expect(version).toBe("0.4.3-nightly.20261109.12");
      expect(channelOf(version)).toBe("nightly");
      expect(offerable(version, "0.4.2", "nightly")).toBe(true);
      expect(offerable("0.4.3", version, "stable")).toBe(true);
      expect(offerable("0.4.2", version, "stable")).toBe(false);
      expect(() => nightlyVersion([], "2026-11-09", 1)).toThrow(/YYYYMMDD/);
      expect(() => nightlyVersion([], "20261109", 0)).toThrow(/positive/);
    });

    it("are published only above the nightly the feed serves, so the feed never goes back", () => {
      const feed = "version: 0.4.3-nightly.20261109.12\nfiles:\n  - url: x.zip\n";
      expect(newerThanFeed("0.4.3-nightly.20261110.13", feed)).toBe(true);
      expect(newerThanFeed("0.4.3-nightly.20261109.12", feed)).toBe(false);
      expect(newerThanFeed("0.1.0-nightly.20261110.13", feed)).toBe(false);
      expect(newerThanFeed("0.4.3-nightly.20261110.13", undefined)).toBe(true);
      expect(newerThanFeed("0.4.4", undefined)).toBe(false);
    });
  });

  describe("nightly notes", () => {
    const notes = (version: string) =>
      spawnSync(process.execPath, [join(scripts, "release-notes.mjs"), "nightly", version], {
        encoding: "utf8",
      });
    it("are the feat, fix and perf subjects since the last release, then where it was built from", () => {
      const run = notes("0.4.3-nightly.20261109.12");
      expect(run.status, run.stderr).toBe(0);
      const lines = run.stdout.trim().split("\n");
      expect(lines.at(-1)).toMatch(/^Built from [0-9a-f]{10} on main, \d+ changes since /);
      for (const line of lines.slice(0, -2)) expect(line).toMatch(/^- /);
      // Whole, however many changes there are (a pipe on macOS cut it at 64 KB), and the newest 50 at most.
      expect(lines.slice(0, -2).length).toBeLessThanOrEqual(50);
    });
    it("are only for nightly versions; a stable release still needs its written notes", () => {
      expect(notes("0.4.3").status).toBe(2);
    });
  });

  describe("the mock update server", () => {
    const layout = () => {
      const base = realpathSync(mkdtempSync(join(tmpdir(), "caveman-mock-feed-")));
      const root = join(base, "root");
      mkdirSync(join(root, "code", "nightly", "mac"), { recursive: true });
      writeFileSync(
        join(root, "code", "nightly", "mac", "latest-mac.yml"),
        "version: 0.4.3-nightly.20261109.12\n",
      );
      writeFileSync(join(base, "secret.txt"), "nope\n");
      symlinkSync(join(base, "secret.txt"), join(root, "code", "escape.yml"));
      return { root, base };
    };

    it("serves files inside its root, never outside it, encoded or through a link", () => {
      const { root } = layout();
      expect(servedFile(root, "/code/nightly/mac/latest-mac.yml?noCache=1")).toBe(
        join(root, "code", "nightly", "mac", "latest-mac.yml"),
      );
      expect(servedFile(root, "/%2e%2e/secret.txt")).toBeUndefined();
      expect(servedFile(root, "/../secret.txt")).toBeUndefined();
      expect(servedFile(root, "/code/escape.yml")).toBeUndefined();
      expect(servedFile(root, "/code")).toBeUndefined();
      expect(servedFile(root, "/%E0%A4%A")).toBeUndefined();
      expect(servedFile(root, "/code/x%00.yml")).toBeUndefined();
    });

    it("answers over HTTP as the feed does", async () => {
      const { root } = layout();
      const server = await serveUpdates(root, 0);
      try {
        const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
        const feed = await fetch(`${base}/code/nightly/mac/latest-mac.yml`);
        expect(feed.status).toBe(200);
        expect(await feed.text()).toBe("version: 0.4.3-nightly.20261109.12\n");
        expect((await fetch(`${base}/%2e%2e/secret.txt`)).status).toBe(404);
        expect((await fetch(`${base}/code/escape.yml`)).status).toBe(404);
      } finally {
        server.close();
      }
    });
  });
});

describe("updateChannels", () => {
  describe("update channels", () => {
    it("tell a nightly by its version", () => {
      expect(isNightlyVersion("0.4.3-nightly.20261109.12")).toBe(true);
      expect(channelOf("0.4.3-nightly.20261109.12")).toBe("nightly");
      expect(channelOf("0.4.3")).toBe("stable");
      // Anything else that is not the nightly scheme updates as stable: a hand-made prerelease, a beta.
      expect(channelOf("0.4.3-beta.1")).toBe("stable");
      expect(channelOf("0.4.3-nightly.2026119.1")).toBe("stable");
      expect(nightlyBuildDay("0.4.3-nightly.20261109.12")).toBe("2026-11-09");
      expect(nightlyBuildDay("0.4.3")).toBeUndefined();
    });

    it("put the nightly feed beside the stable one, for the public feeds and a test feed alike", () => {
      expect(feedUrl("stable", "https://download.caveman.so/code/mac")).toBe(
        "https://download.caveman.so/code/mac",
      );
      expect(feedUrl("nightly", "https://download.caveman.so/code/mac")).toBe(
        "https://download.caveman.so/code/nightly/mac",
      );
      expect(feedUrl("nightly", "https://download.caveman.so/code/win/")).toBe(
        "https://download.caveman.so/code/nightly/win",
      );
      expect(feedUrl("nightly", "http://127.0.0.1:3000/code/mac")).toBe(
        "http://127.0.0.1:3000/code/nightly/mac",
      );
    });

    it("offer only a newer build on the channel picked: never an older one, whichever way the switch went", () => {
      // Stable to Nightly: the newest nightly, when it is newer.
      expect(offerable("0.4.3-nightly.20261109.12", "0.4.2", "nightly")).toBe(true);
      expect(offerable("0.4.2-nightly.20261001.3", "0.4.2", "nightly")).toBe(false);
      // Nightly to Stable: an older stable never installs; the stable of the same number does.
      expect(offerable("0.4.2", "0.4.3-nightly.20261109.12", "stable")).toBe(false);
      expect(offerable("0.4.3", "0.4.3-nightly.20261109.12", "stable")).toBe(true);
      expect(offerable("0.5.0", "0.4.3-nightly.20261109.12", "stable")).toBe(true);
      // Nightlies order by day, then run.
      expect(offerable("0.4.3-nightly.20261110.1", "0.4.3-nightly.20261109.12", "nightly")).toBe(
        true,
      );
      expect(offerable("0.4.3-nightly.20261109.13", "0.4.3-nightly.20261109.12", "nightly")).toBe(
        true,
      );
      expect(offerable("0.4.3-nightly.20261108.99", "0.4.3-nightly.20261109.12", "nightly")).toBe(
        false,
      );
      // The same build, another channel's build, and nonsense.
      expect(offerable("0.4.2", "0.4.2", "stable")).toBe(false);
      expect(offerable("0.5.0", "0.4.2", "nightly")).toBe(false);
      expect(offerable("latest", "0.4.2", "stable")).toBe(false);
    });

    it("read the generic feed app-update.yml names", () => {
      expect(
        appUpdateFeed(
          "provider: generic\nurl: https://download.caveman.so/code/mac\nupdaterCacheDirName: x\n",
        ),
      ).toBe("https://download.caveman.so/code/mac");
      expect(appUpdateFeed("provider: github\nowner: x\n")).toBeUndefined();
      expect(appUpdateFeed("provider: generic\nurl: file:///etc\n")).toBeUndefined();
    });

    it("keep the channel picked, else follow the build's own", () => {
      const dir = mkdtempSync(join(tmpdir(), "caveman-channel-"));
      const file = join(dir, "nested", "update-channel.json");
      expect(readChannel(file, "0.4.2")).toBe("stable");
      expect(readChannel(file, "0.4.3-nightly.20261109.12")).toBe("nightly");
      writeChannel(file, "stable");
      expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({ channel: "stable" });
      expect(readChannel(file, "0.4.3-nightly.20261109.12")).toBe("stable");
      writeFileSync(file, "{not json");
      expect(readChannel(file, "0.4.2")).toBe("stable");
      writeFileSync(file, JSON.stringify({ channel: "beta" }));
      expect(readChannel(file, "0.4.3-nightly.20261109.12")).toBe("nightly");
    });
  });
});

describe("updateMachine", () => {
  const AT = "2026-11-09T12:00:00.000Z";
  const idle = initialUpdateState("0.4.2", "stable", null);

  describe("the update state machine", () => {
    it("starts idle, or disabled with the reason", () => {
      expect(idle).toMatchObject({
        status: "idle",
        version: "0.4.2",
        channel: "stable",
        buildChannel: "stable",
        next: null,
        message: null,
        notApplied: null,
      });
      expect(
        initialUpdateState(
          "0.4.3-nightly.20261109.12",
          "stable",
          "Updates are off in development builds.",
        ),
      ).toMatchObject({
        status: "disabled",
        buildChannel: "nightly",
        message: "Updates are off in development builds.",
      });
    });

    it("runs check, found, progress, downloaded", () => {
      const checking = onCheckStart(idle, AT);
      expect(checking).toMatchObject({ status: "checking", checkedAt: AT, next: null });
      const found = onUpdateAvailable(checking, "0.4.3", AT, [
        { version: "0.4.3", items: ["Faster"], releasedAt: null },
      ]);
      expect(found).toMatchObject({ status: "downloading", next: "0.4.3", percent: 0 });
      expect(onDownloadProgress(found, 57.9).percent).toBe(57);
      expect(onDownloadProgress(found, 140).percent).toBe(100);
      expect(onDownloadProgress(found, -3).percent).toBe(0);
      const ready = onDownloaded(onDownloadProgress(found, 99), "0.4.3");
      expect(ready).toMatchObject({
        status: "ready",
        next: "0.4.3",
        percent: 100,
        failed: null,
        message: null,
      });
      expect(ready.notes).toHaveLength(1);
    });

    it("clears an offer when the next check finds nothing", () => {
      const found = onUpdateAvailable(onCheckStart(idle, AT), "0.4.3", AT, [
        { version: "0.4.3", items: ["x"], releasedAt: null },
      ]);
      expect(onNoUpdate(found, AT)).toMatchObject({
        status: "current",
        next: null,
        notes: [],
        percent: null,
      });
    });

    it("names what failed, and a later check clears it", () => {
      const failed = onCheckFailure(onCheckStart(idle, AT), "offline", AT);
      expect(failed).toMatchObject({ status: "error", failed: "check", message: "offline" });
      expect(onCheckStart(failed, AT)).toMatchObject({
        status: "checking",
        failed: null,
        message: null,
      });
      const download = onDownloadFailure(onUpdateAvailable(idle, "0.4.3", AT), "checksum");
      expect(download).toMatchObject({
        status: "error",
        failed: "download",
        next: "0.4.3",
        percent: null,
      });
    });

    it("keeps a ready update ready when its install does not start", () => {
      const ready = onDownloaded(onUpdateAvailable(idle, "0.4.3", AT), "0.4.3");
      expect(onInstallFailure(ready, "No installer")).toMatchObject({
        status: "ready",
        next: "0.4.3",
        failed: "install",
        message: "No installer",
      });
    });

    it("on a channel switch keeps what that channel offers, and starts anything else over", () => {
      const current: UpdateState = onNoUpdate(onCheckStart(idle, AT), AT);
      expect(onChannelChange(current, "nightly")).toMatchObject({
        status: "idle",
        channel: "nightly",
        next: null,
      });
      // Nightly offers only nightlies: a stable download stops, and the Nightly feed's newer build follows.
      const downloading = onUpdateAvailable(idle, "0.4.3", AT);
      expect(onChannelChange(downloading, "nightly")).toMatchObject({
        status: "idle",
        channel: "nightly",
        next: null,
      });
      // A check under way runs again on the new channel.
      expect(onChannelChange(onCheckStart(idle, AT), "nightly")).toMatchObject({
        status: "checking",
        channel: "nightly",
      });
      const failed = onCheckFailure(idle, "offline", AT);
      expect(onChannelChange(failed, "nightly")).toMatchObject({
        status: "idle",
        failed: null,
        message: null,
      });
      const off = initialUpdateState("0.4.2", "stable", "off");
      expect(onChannelChange(off, "nightly")).toMatchObject({
        status: "disabled",
        channel: "nightly",
        message: "off",
      });
    });

    it("on another channel, stops a download or a ready update that channel would not offer", () => {
      const nightly = onUpdateAvailable(idle, "0.4.3-nightly.20261109.4", AT);
      const onNightly = { ...nightly, channel: "nightly" as const };
      // Downloading a nightly, the person goes back to Stable: the download stops (the caller cancels it).
      expect(onChannelChange(onNightly, "stable")).toMatchObject({
        status: "idle",
        channel: "stable",
        next: null,
      });
      const ready = onDownloaded(onNightly, "0.4.3-nightly.20261109.4");
      // Windows: the installer is dropped and kept from installing at quit.
      expect(onChannelChange(ready, "stable")).toMatchObject({ status: "idle", next: null });
      // macOS: Squirrel.Mac already holds it and installs it at quit, so Settings says that.
      expect(onChannelChange(ready, "stable", false)).toMatchObject({
        status: "ready",
        channel: "stable",
        next: "0.4.3-nightly.20261109.4",
        message: "0.4.3-nightly.20261109.4 was already downloaded and installs when you quit.",
      });
      // Back on Nightly, it is an ordinary ready update again.
      expect(
        onChannelChange(onChannelChange(ready, "stable", false), "nightly", false),
      ).toMatchObject({
        status: "ready",
        message: null,
      });
    });

    it("reads an install that did not take from the record it left", () => {
      expect(notAppliedVersion({ from: "0.4.2", to: "0.4.3" }, "0.4.2")).toBe("0.4.3");
      expect(notAppliedVersion({ from: "0.4.2", to: "0.4.3" }, "0.4.3")).toBeNull();
      expect(notAppliedVersion({ from: "0.4.1", to: "0.4.2" }, "0.4.2")).toBeNull();
    });
  });
});
