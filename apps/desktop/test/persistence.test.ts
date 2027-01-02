import { MAX_HELD, drainSpool, gatedTransport, readSpool } from "../src/crashReports.ts";
import { RotatingLog } from "../src/rotatingLog.ts";
import { writeFileStaged } from "../src/stagedWrite.ts";
import { type CrashGate } from "../src/telemetry.ts";
import { writeWindowState } from "../src/windowState.ts";
import { createEnvelope, serializeEnvelope, type Envelope, type Transport } from "@sentry/core";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, test, vi } from "vitest";

describe("crashReports", () => {
  const envelope = (id: string): Envelope =>
    createEnvelope({ event_id: id }, [
      [{ type: "event" }, { event_id: id, message: id }],
    ]) as Envelope;
  const inner = () => {
    const sent: string[] = [];
    const transport: Transport = {
      send: async (e) => (sent.push(String((e[0] as { event_id: string }).event_id)), {}),
      flush: async () => true,
    };
    return { sent, transport };
  };

  describe("the gated transport", () => {
    it("sends, holds until released, or drops, as the gate says at each send", async () => {
      let gate: CrashGate = "hold";
      const { sent, transport } = inner();
      const t = gatedTransport(
        transport,
        async () => gate,
        () => undefined,
      );
      await t.send(envelope("a"));
      await t.send(envelope("b"));
      expect(sent).toEqual([]);
      await t.release();
      expect(sent).toEqual([]);
      gate = "send";
      await t.release();
      expect(sent).toEqual(["a", "b"]);
      await t.send(envelope("c"));
      gate = "drop";
      await t.send(envelope("d"));
      expect(sent).toEqual(["a", "b", "c"]);
    });

    it("drops what it held when the gate closes, and holds at most MAX_HELD", async () => {
      let gate: CrashGate = "hold";
      const { sent, transport } = inner();
      const t = gatedTransport(
        transport,
        async () => gate,
        () => undefined,
      );
      for (let i = 0; i < MAX_HELD + 5; i++) await t.send(envelope(String(i)));
      gate = "drop";
      await t.release();
      gate = "send";
      await t.release();
      expect(sent).toEqual([]);
      gate = "hold";
      for (let i = 0; i < MAX_HELD + 5; i++) await t.send(envelope(String(i)));
      gate = "send";
      await t.release();
      expect(sent).toHaveLength(MAX_HELD);
    });
  });

  describe("the runtime's spool", () => {
    const spool = (names: string[]) => {
      const dir = mkdtempSync(join(tmpdir(), "caveman-crash-spool-"));
      for (const name of names) writeFileSync(join(dir, name), serializeEnvelope(envelope(name)));
      return dir;
    };

    it("sends each report through the transport and deletes it, oldest first", async () => {
      const dir = spool(["2-b.envelope", "1-a.envelope"]);
      const send = vi.fn(async (_envelope: Envelope) => undefined);
      expect(await drainSpool(dir, async () => "send", send)).toBe(2);
      expect(send.mock.calls.map(([e]) => (e[0] as { event_id: string }).event_id)).toEqual([
        "1-a.envelope",
        "2-b.envelope",
      ]);
      expect(readdirSync(dir)).toEqual([]);
    });

    it("leaves them for after the disclosure, and deletes them unsent when they may not go", async () => {
      const dir = spool(["1-a.envelope"]);
      const send = vi.fn(async (_envelope: Envelope) => undefined);
      expect(await drainSpool(dir, async () => "hold", send)).toBe(0);
      expect(readdirSync(dir)).toEqual(["1-a.envelope"]);
      expect(await drainSpool(dir, async () => "drop", send)).toBe(0);
      expect(readdirSync(dir)).toEqual([]);
      expect(send).not.toHaveBeenCalled();
    });

    it("deletes a damaged report, an unfinished write once stale, and one too old to matter", async () => {
      const dir = spool(["3-ok.envelope"]);
      writeFileSync(join(dir, "1-bad.envelope"), "not an envelope");
      writeFileSync(join(dir, "2-new.envelope.tmp"), "half");
      writeFileSync(join(dir, "0-old.envelope.tmp"), "half");
      writeFileSync(join(dir, "0-ancient.envelope"), serializeEnvelope(envelope("ancient")));
      const longAgo = new Date(Date.now() - 40 * 24 * 60 * 60 * 1000);
      utimesSync(join(dir, "0-ancient.envelope"), longAgo, longAgo);
      utimesSync(join(dir, "0-old.envelope.tmp"), longAgo, longAgo);
      expect(
        readSpool(dir).map(({ file, envelope }) => [
          file.slice(dir.length + 1),
          envelope !== undefined,
        ]),
      ).toEqual([
        ["1-bad.envelope", false],
        ["3-ok.envelope", true],
      ]);
      expect(existsSync(join(dir, "0-ancient.envelope"))).toBe(false);
      expect(existsSync(join(dir, "0-old.envelope.tmp"))).toBe(false);
      expect(existsSync(join(dir, "2-new.envelope.tmp"))).toBe(true);
      const send = vi.fn(async (_envelope: Envelope) => undefined);
      expect(await drainSpool(dir, async () => "send", send)).toBe(1);
      expect(readdirSync(dir)).toEqual(["2-new.envelope.tmp"]);
    });
  });
});

describe("rotatingLog", () => {
  test("turns over at the cap and keeps only the newest old files", async () => {
    const dir = mkdtempSync(join(tmpdir(), "caveman-log-"));
    const log = new RotatingLog(dir, "desktop.log", 100, 2);
    for (let i = 0; i < 10; i++) log.write(`${String(i).repeat(39)}\n`); // 40 bytes each: two lines a file
    await log.close();
    expect(readdirSync(dir).sort()).toEqual(["desktop.1.log", "desktop.2.log", "desktop.log"]);
    expect(readFileSync(join(dir, "desktop.log"), "utf8")).toBe(
      `${"8".repeat(39)}\n${"9".repeat(39)}\n`,
    );
    expect(readFileSync(join(dir, "desktop.1.log"), "utf8").startsWith("6")).toBe(true);
    expect(readFileSync(join(dir, "desktop.2.log"), "utf8").startsWith("4")).toBe(true);
  });

  test("a file already over the cap at launch turns over first", async () => {
    const dir = mkdtempSync(join(tmpdir(), "caveman-log-"));
    writeFileSync(join(dir, "desktop.log"), "x".repeat(150));
    const log = new RotatingLog(dir, "desktop.log", 100, 3);
    log.write("fresh\n");
    await log.close();
    expect(readFileSync(join(dir, "desktop.log"), "utf8")).toBe("fresh\n");
    expect(readFileSync(join(dir, "desktop.1.log"), "utf8")).toBe("x".repeat(150));
  });

  const contents = (dir: string, ...names: string[]) =>
    Object.fromEntries(
      names.map((name) => [
        name,
        existsSync(join(dir, name)) ? readFileSync(join(dir, name), "utf8") : null,
      ]),
    );

  // Windows will not rename or delete a log file another process holds open (a log viewer, an antivirus scan): EBUSY or
  // EPERM. A directory in an old file's place makes the turnover fail the same way on every platform.
  test("keeps logging after a turnover that failed, and turns over once it can", async () => {
    const dir = mkdtempSync(join(tmpdir(), "caveman-log-"));
    const log = new RotatingLog(dir, "desktop.log", 100, 2);
    log.write(`${"a".repeat(59)}\n`);
    mkdirSync(join(dir, "desktop.2.log"));
    log.write(`${"b".repeat(59)}\n`); // over the cap: the turnover fails
    rmSync(join(dir, "desktop.2.log"), { recursive: true });
    log.write("runtime: exited code=1\n");
    log.write(`${"c".repeat(59)}\n`); // over the cap again: this turnover goes through
    await log.close();
    expect(contents(dir, "desktop.log", "desktop.1.log")).toEqual({
      "desktop.log": `${"c".repeat(59)}\n`,
      "desktop.1.log": `${"a".repeat(59)}\n${"b".repeat(59)}\nruntime: exited code=1\n`,
    });
  });

  test("a file over the cap at launch whose turnover fails still opens, and logs", async () => {
    const dir = mkdtempSync(join(tmpdir(), "caveman-log-"));
    writeFileSync(join(dir, "desktop.log"), "x".repeat(150));
    mkdirSync(join(dir, "desktop.3.log"));
    let log: RotatingLog | undefined;
    expect(() => (log = new RotatingLog(dir, "desktop.log", 100, 3))).not.toThrow();
    log!.write("fresh\n");
    await log!.close();
    expect(readFileSync(join(dir, "desktop.log"), "utf8")).toBe(`${"x".repeat(150)}fresh\n`);
  });
});

describe("stagedWrite", () => {
  const dirs: string[] = [];
  const scratch = () => {
    const dir = mkdtempSync(join(tmpdir(), "caveman-staged-"));
    dirs.push(dir);
    return dir;
  };
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  describe("staged writes", () => {
    it("replace the file whole, with the mode asked for, and leave nothing beside it", () => {
      const dir = scratch();
      const file = join(dir, "state.json");
      writeFileSync(file, "old\n");
      writeFileStaged(file, "new\n", { mode: 0o600 });
      expect(readFileSync(file, "utf8")).toBe("new\n");
      expect(readdirSync(dir)).toEqual(["state.json"]);
      if (process.platform !== "win32") expect(statSync(file).mode & 0o777).toBe(0o600);
    });

    it("take their staging file with them when the rename fails", () => {
      const dir = scratch();
      // A directory in the file's place: the write lands, the rename can't replace it (as Windows' EPERM/EBUSY can't).
      const file = join(dir, "state.json");
      mkdirSync(join(file, "occupied"), { recursive: true });
      expect(() => writeFileStaged(file, "new\n")).toThrow();
      expect(readdirSync(dir)).toEqual(["state.json"]);
    });

    it("take their staging file with them when the write fails", () => {
      const dir = scratch();
      expect(() => writeFileStaged(join(dir, "missing", "state.json"), "new\n")).toThrow();
      expect(readdirSync(dir)).toEqual([]);
    });

    it("leave no staging file beside the window's state when saving it fails", () => {
      const dir = scratch();
      const file = join(dir, "window-state.json");
      mkdirSync(join(file, "occupied"), { recursive: true });
      expect(() =>
        writeWindowState(file, {
          bounds: { x: 20, y: 20, width: 1200, height: 800 },
          maximized: true,
        }),
      ).toThrow();
      expect(readdirSync(dir)).toEqual(["window-state.json"]);
    });
  });
});
