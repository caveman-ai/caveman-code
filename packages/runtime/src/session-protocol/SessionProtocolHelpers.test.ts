// Consolidated test suite: readWindow.test, macMail.test, diffSections.test, secrets-overlap.test, companions.test, oneAnswer.test, builderState.test, createdPullRequest.test, gitInstalled.test, devices.test
import { assert, it } from "@effect/vitest";
import { afterEach, describe, expect, test } from "vitest";
import { noConnectionMessage, noConnectionNote } from "../cloudLink/modelConnections.ts";
import { chainScrubbers } from "../secrets/EgressScrub.ts";
import { failedWhy } from "./builderState.ts";
import { listCompanions } from "./companions.ts";
import { readBackCreatedPullRequest } from "./createdPullRequest.ts";
import { testDevice } from "./devices.testkit.ts";
import { frameCrypto, queuedCallAllowed } from "./devices.ts";
import { splitDiffSections } from "./diffSections.ts";
import { type GitProbe, checkGit, gitProblem } from "./gitInstalled.ts";
import { wholeUtf8 } from "./handlers.ts";
import { broaderThan, mailMessageId } from "./macMail.ts";
import { oneAnswerPerAsk } from "./oneAnswer.ts";
import {
  channelKeyBytes,
  channelKeys,
  createScrubber,
  ephemeralKey,
  openFrame,
  sealFrame,
  signCall,
  toBase64url,
} from "@caveman-app/session-protocol";
import { companionGuide } from "@caveman-app/shared/companion";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Option from "effect/Option";
import * as TestClock from "effect/testing/TestClock";
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

describe("readWindow", () => {
  test("a read window that stops inside a character ends before it (T3 #21466)", () => {
    const text = Buffer.from("aé€😀", "utf8"); // 1 + 2 + 3 + 4 bytes
    for (let end = 0; end <= text.length; end++) {
      const window = wholeUtf8(text.subarray(0, end));
      // Always whole characters: decoding and encoding again gives the same bytes.
      expect(Buffer.from(window.toString("utf8"), "utf8").equals(window), `end ${end}`).toBe(true);
      expect(end - window.length, `end ${end}`).toBeLessThan(4);
    }
    expect(wholeUtf8(text.subarray(0, 4)).toString("utf8")).toBe("aé");
    expect(wholeUtf8(text).toString("utf8")).toBe("aé€😀");
    // Bytes that are no UTF-8 are left to the binary check.
    expect(wholeUtf8(Buffer.from([0x00, 0xff, 0xfe]))).toEqual(Buffer.from([0x00, 0xff, 0xfe]));
  });
});

describe("macMail", () => {
  describe("mailMessageId", () => {
    it("is one message per sending chat and request key: a retry is the same mail, another chat's same key is not", () => {
      const id = mailMessageId("caveman:w1", "q1");
      expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
      expect(mailMessageId("caveman:w1", "q1")).toBe(id);
      expect(mailMessageId("caveman:w2", "q1")).not.toBe(id);
      expect(mailMessageId("caveman:w1", "q2")).not.toBe(id);
    });
  });

  describe("broaderThan", () => {
    it("ranks T3's runtime modes, and treats grill as default and anything unknown as broader", () => {
      const limits = { runtimeMode: "auto-accept-edits", interactionMode: "default" };
      expect(broaderThan({ runtimeMode: "full-access", interactionMode: "default" }, limits)).toBe(
        true,
      );
      expect(
        broaderThan({ runtimeMode: "approval-required", interactionMode: "grill" }, limits),
      ).toBe(false);
      expect(
        broaderThan({ runtimeMode: "auto-accept-edits", interactionMode: "default" }, limits),
      ).toBe(false);
      expect(
        broaderThan({ runtimeMode: "something-new", interactionMode: "default" }, limits),
      ).toBe(true);
      expect(
        broaderThan({ runtimeMode: "approval-required", interactionMode: "plan" }, limits),
      ).toBe(true);
    });
  });
});

describe("diffSections", () => {
  test("one whole git diff splits into each file's own patch, in numstat's order", () => {
    const repo = fs.mkdtempSync(path.join(os.tmpdir(), "diff-sections-"));
    const git = (...args: Array<string>) =>
      execFileSync("git", ["-c", "user.email=t@t", "-c", "user.name=t", ...args], {
        cwd: repo,
        encoding: "utf8",
      });
    git("init", "-q", "-b", "main");
    fs.writeFileSync(path.join(repo, "a.ts"), "one\ntwo\n");
    fs.mkdirSync(path.join(repo, "dir with space"));
    fs.writeFileSync(path.join(repo, "dir with space", "b.md"), "diff --git looks like a header\n");
    fs.writeFileSync(path.join(repo, "c.bin"), Buffer.from([0, 1, 2, 3]));
    git("add", ".");
    git("commit", "-qm", "init");
    fs.writeFileSync(path.join(repo, "a.ts"), "one\nthree\n");
    fs.writeFileSync(
      path.join(repo, "dir with space", "b.md"),
      "diff --git looks like a header\ndiff --git again\n",
    );
    fs.writeFileSync(path.join(repo, "c.bin"), Buffer.from([0, 9, 2, 3]));
    const files = git("diff", "--numstat", "--no-renames", "HEAD")
      .split("\n")
      .filter(Boolean)
      .map((l) => l.split("\t").slice(2).join("\t"));
    const sections = splitDiffSections(git("diff", "--no-renames", "HEAD"));
    expect(sections).toEqual(files.map((file) => git("diff", "--no-renames", "HEAD", "--", file)));
    expect(splitDiffSections("")).toEqual([]);
  });
});

describe("secrets-overlap", () => {
  const project = "Ab3dEf9h-ProjectTailZ9";
  const encoded = Buffer.from(project).toString("base64");

  test.each([
    { name: "raw", prefix: `runtime-${project.slice(0, 8)}`, suffix: project.slice(8) },
    { name: "same start", prefix: project.slice(0, 8), suffix: project.slice(8) },
    { name: "base64", prefix: `runtime-${encoded.slice(0, 12)}`, suffix: encoded.slice(12) },
    {
      name: "wrapped base64",
      prefix: `runtime-${encoded.slice(0, 4)}\r\n${encoded.slice(4, 12)}`,
      suffix: encoded.slice(12),
    },
  ])(
    "$name: an overlapping runtime credential cannot consume a project secret's prefix",
    ({ prefix, suffix }) => {
      const stream = chainScrubbers(
        createScrubber([{ name: "PROJECT", value: project }]),
        createScrubber([{ name: "RUNTIME", value: prefix }]),
      ).stream();
      const out = stream.push(prefix) + stream.push(suffix) + stream.flush();
      expect(out).toContain("[secret:PROJECT]");
      for (let at = 0; at + 8 <= suffix.length; at++)
        expect(out).not.toContain(suffix.slice(at, at + 8));
    },
  );
});

describe("companions", () => {
  const dirs: string[] = [];
  const tempDir = () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "companions-"));
    dirs.push(dir);
    return dir;
  };
  afterEach(() => dirs.splice(0).forEach((d) => fs.rmSync(d, { recursive: true, force: true })));

  it("makes the folder with the guide, and hands over its companion files as written", async () => {
    const folder = path.join(tempDir(), ".caveman", "companions");
    expect((await listCompanions(folder)).files).toEqual([]);
    expect(fs.readFileSync(path.join(folder, "README.md"), "utf8")).toBe(companionGuide(folder));

    fs.writeFileSync(path.join(folder, "rex.json"), '{"name":"Rex"}');
    fs.writeFileSync(path.join(folder, "notes.txt"), "not a companion");
    fs.writeFileSync(path.join(folder, "huge.json"), "x".repeat(70 * 1024));
    fs.symlinkSync("/etc/hosts", path.join(folder, "link.json"));
    fs.writeFileSync(path.join(folder, "README.md"), "edited by hand");
    const { files } = await listCompanions(folder);
    expect(files).toEqual([
      { id: "huge", problem: expect.stringContaining("at most") },
      { id: "rex", text: '{"name":"Rex"}' },
    ]);
    expect(fs.readFileSync(path.join(folder, "README.md"), "utf8")).toBe(companionGuide(folder));
  });
});

describe("oneAnswer", () => {
  test("two answers to one ask in the same instant: one goes through, the other hears it was answered, though the engine's record lags", async () => {
    const answerOnce = oneAnswerPerAsk();
    // The engine's record of the ask (the projection) shows the first answer only well after both arrived.
    const dispatched: Array<string> = [];
    const answer = (device: string) =>
      Effect.gen(function* () {
        yield* Effect.sleep("30 millis");
        dispatched.push(device);
        return device;
      });
    const already = Effect.fail("this ask was already answered");
    const outcomes = await Promise.all(
      ["desktop", "phone", "web"].map((device) =>
        Effect.runPromise(
          answerOnce("s1\0ask-1", answer(device), already).pipe(
            Effect.match({ onSuccess: (d) => `ok ${d}`, onFailure: (e) => e }),
          ),
        ),
      ),
    );
    expect(outcomes.filter((o) => o.startsWith("ok"))).toHaveLength(1);
    expect(outcomes.filter((o) => !o.startsWith("ok"))).toEqual([
      "this ask was already answered",
      "this ask was already answered",
    ]);
    // The engine was sent one answer.
    expect(dispatched).toHaveLength(1);
    // Another ask is its own.
    expect(await Effect.runPromise(answerOnce("s1\0ask-2", answer("phone"), already))).toBe(
      "phone",
    );
  });

  test("an answer that fails leaves the ask open for the next one", async () => {
    const answerOnce = oneAnswerPerAsk();
    const already = Effect.fail("this ask was already answered");
    await expect(
      Effect.runPromise(answerOnce("s1\0ask-1", Effect.fail("engine gone"), already)),
    ).rejects.toThrow();
    expect(await Effect.runPromise(answerOnce("s1\0ask-1", Effect.succeed("ok"), already))).toBe(
      "ok",
    );
    await expect(
      Effect.runPromise(answerOnce("s1\0ask-1", Effect.succeed("again"), already)),
    ).rejects.toThrow();
  });
});

describe("builderState", () => {
  test("a builder that failed because nothing connected runs its agent says the chat's own first sentence, for every agent, on a Mac and in Cloud", () => {
    const cases = [
      ["claude-agent", undefined],
      ["codex", undefined],
      ["caveman", "openrouter"],
      ["caveman", "anthropic"],
      ["caveman", undefined],
    ] as const;
    for (const place of ["cloud", "mac"] as const) {
      for (const [engine, provider] of cases) {
        const title = noConnectionNote(engine, provider, place).title;
        // As an engine's CLI reports it: its own prefix, then the request's error.
        const error = `API Error: 401 ${noConnectionMessage(engine, provider, place)}`;
        expect(
          failedWhy({ status: "failed", error }),
          `${engine} ${provider ?? "no provider"} ${place}`,
        ).toBe(title);
      }
    }
    expect(noConnectionNote("claude-agent").title).toBe("Claude isn't connected for Cloud.");
  });

  test("any other failure gets one sentence of ours by its class, and a stop says it was stopped", () => {
    expect(failedWhy({ status: "interrupted" })).toBe("It was stopped.");
    expect(
      failedWhy({ status: "failed", error: "ECONNRESET", failure: { class: "transport_error" } }),
    ).toBe("It lost touch with its agent.");
    expect(failedWhy({ status: "failed", error: "exit 1" })).toBe(
      "Its agent stopped with an error.",
    );
  });
});

describe("createdPullRequest", () => {
  it.effect("reads a created pull request back once the host lists it", () =>
    Effect.gen(function* () {
      let calls = 0;
      const lookup = Effect.suspend(() => {
        calls += 1;
        if (calls === 1) return Effect.fail(new Error("list read failed"));
        return Effect.succeed(calls === 2 ? undefined : { number: 7, url: "https://host/pr/7" });
      });

      const fiber = yield* readBackCreatedPullRequest(lookup).pipe(Effect.forkChild);
      yield* TestClock.adjust("2 seconds");
      const found = yield* Fiber.join(fiber);

      assert.deepStrictEqual(found, Option.some({ number: 7, url: "https://host/pr/7" }));
      assert.strictEqual(calls, 3);
    }),
  );

  it.effect("gives up after a few tries without failing", () =>
    Effect.gen(function* () {
      let calls = 0;
      const lookup = Effect.suspend(() => {
        calls += 1;
        return Effect.fail(new Error("list read failed"));
      });

      const fiber = yield* readBackCreatedPullRequest(lookup).pipe(Effect.forkChild);
      yield* TestClock.adjust("10 seconds");

      assert.deepStrictEqual(yield* Fiber.join(fiber), Option.none());
      assert.strictEqual(calls, 4);
    }),
  );

  it.effect("does not wait when the first read finds it", () =>
    Effect.gen(function* () {
      const found = yield* readBackCreatedPullRequest(Effect.succeed({ number: 1 }));
      assert.deepStrictEqual(found, Option.some({ number: 1 }));
    }),
  );
});

describe("gitInstalled", () => {
  const ran = (exitCode: number, stdout: string, stderr = "") =>
    Effect.succeed({ exitCode, stdout, stderr });
  const probe = (over: Partial<GitProbe>): GitProbe => ({
    platform: "darwin",
    onPath: Effect.succeed("/usr/bin/git"),
    developerDir: Effect.succeed("/Library/Developer/CommandLineTools"),
    exists: () => true,
    version: ran(0, "git version 2.50.1 (Apple Git-155)\n"),
    gitBash: () => "C:\\Program Files\\Git\\bin\\bash.exe",
    ...over,
  });
  const check = (over: Partial<GitProbe>) => Effect.runPromise(checkGit(probe(over)));

  test("a Mac with the Command Line Tools, or its own git, has git", async () => {
    expect(await check({})).toEqual({ ready: true, version: "2.50.1" });
    // Homebrew's git: the developer folder is not asked about.
    expect(
      await check({
        onPath: Effect.succeed("/opt/homebrew/bin/git"),
        developerDir: Effect.die("not asked"),
      }),
    ).toEqual({ ready: true, version: "2.50.1" });
  });

  test("a Mac with only Apple's stub is told to install the Command Line Tools, and the stub is never run", async () => {
    const stubRun = Effect.die("the stub would open Apple's installer");
    const none = await check({ developerDir: Effect.succeed(undefined), version: stubRun });
    expect(none).toMatchObject({
      ready: false,
      install: { label: "Install developer tools", command: "xcode-select --install", runs: true },
    });
    expect(none.problem).toMatch(/^Git comes with Apple's Command Line Tools/);
    // A developer folder whose tools were removed is the same.
    expect(await check({ exists: () => false, version: stubRun })).toEqual(none);
    // An unaccepted Xcode license: git runs and refuses.
    expect(
      await check({
        developerDir: Effect.succeed("/Applications/Xcode.app/Contents/Developer"),
        version: ran(
          69,
          "",
          "You have not agreed to the Xcode license agreements. Please run 'sudo xcodebuild -license'",
        ),
      }),
    ).toMatchObject({
      ready: false,
      install: { command: "sudo xcodebuild -license accept" },
    });
  });

  test("Windows without Git for Windows, or without its bash, is told to install it", async () => {
    const win = {
      platform: "win32" as const,
      onPath: Effect.die("not asked on Windows"),
      developerDir: Effect.die("not asked on Windows"),
    };
    expect(await check({ ...win, version: ran(0, "git version 2.51.0.windows.1\n") })).toEqual({
      ready: true,
      version: "2.51.0.windows.1",
    });
    const none = await check({ ...win, version: Effect.succeed(undefined) });
    expect(none).toMatchObject({
      ready: false,
      install: { label: "Install Git for Windows", url: "https://git-scm.com/download/win" },
    });
    expect(none.problem).toMatch(/^Git for Windows isn't installed/);
    expect(
      await check({ ...win, version: ran(0, "git version 2.51.0\n"), gitBash: () => undefined }),
    ).toMatchObject({
      ready: false,
      version: "2.51.0",
      install: { label: "Install Git for Windows" },
    });
  });

  test("a git failure reads as what's missing only when git is", () => {
    expect(gitProblem({ ready: true, version: "2.50.1" }, "/x is not a git repository")).toBe(
      "/x is not a git repository",
    );
    expect(
      gitProblem(
        { ready: false, problem: "Git for Windows isn't installed." },
        "could not clone x: git did not finish",
      ),
    ).toBe("Git for Windows isn't installed.");
  });
});

describe("devices", () => {
  test("This Mac runs a queued call only when a device it allowed for that person signed exactly it", async () => {
    const phone = await testDevice("iPhone, Safari");
    const stranger = await testDevice("Someone else");
    const allowed = [
      { device_id: phone.device_id, user_id: "user-1", public_key: phone.public_key },
    ];
    const call = {
      session_id: "s1",
      request_id: "r1",
      method: "turn.submit",
      params: { session_id: "s1", kind: "followup", input: { text: "go" } },
    };
    const now = Date.now();
    const signed = await signCall(phone, call, now);
    expect(await queuedCallAllowed(allowed, "user-1", call, signed, now)).toEqual({ ok: true });
    // No device fields: a stolen Cloud session, or Cloud itself, queued it.
    expect((await queuedCallAllowed(allowed, "user-1", call, undefined, now)).ok).toBe(false);
    // Signed by a device this Mac never allowed, or allowed for another person.
    expect(
      (await queuedCallAllowed(allowed, "user-1", call, await signCall(stranger, call, now), now))
        .ok,
    ).toBe(false);
    expect((await queuedCallAllowed(allowed, "user-2", call, signed, now)).ok).toBe(false);
    // The phone's signature on another call, or another request id (a replay with new params).
    expect(
      (
        await queuedCallAllowed(
          allowed,
          "user-1",
          { ...call, params: { ...call.params, input: { text: "rm -rf /" } } },
          signed,
          now,
        )
      ).ok,
    ).toBe(false);
    expect(
      (await queuedCallAllowed(allowed, "user-1", { ...call, request_id: "r2" }, signed, now)).ok,
    ).toBe(false);
    // A day later: refused (the runtime no longer remembers the request id).
    expect(
      (await queuedCallAllowed(allowed, "user-1", call, signed, now + 24 * 60 * 60 * 1000)).ok,
    ).toBe(false);
  });

  test("the runtime seals and opens frames at once with Node's AES-GCM, byte for byte as a device's WebCrypto does", async () => {
    const runtime = await ephemeralKey();
    const device = await ephemeralKey();
    const bind = {
      runtime_id: "rt-1",
      nonce: toBase64url(crypto.getRandomValues(new Uint8Array(32))),
      runtime_key: runtime.public_key,
      device_key: device.public_key,
    };
    // The device's WebCrypto keys, and the same keys as the runtime derives them for Node.
    const keys = await channelKeys({
      ...bind,
      privateKey: device.privateKey,
      peer_key: runtime.public_key,
    });
    const mac = frameCrypto(
      await channelKeyBytes({
        ...bind,
        privateKey: runtime.privateKey,
        peer_key: device.public_key,
      }),
    );
    const body = JSON.stringify({
      jsonrpc: "2.0",
      method: "session.event",
      params: { text: "é and 🦴" },
    });
    // To the device: the same frame WebCrypto makes, and the device opens it at its place only.
    expect(mac.seal(1, body)).toBe(await sealFrame(keys.to_device, 1, body, "to_device"));
    expect(await openFrame(keys.to_device, 7, mac.seal(7, body), "to_device")).toBe(body);
    expect(await openFrame(keys.to_device, 8, mac.seal(7, body), "to_device")).toBeUndefined();
    // From the device: opened at its place, under its direction's key; moved, changed or under the other key, never.
    const fromPhone = await sealFrame(keys.to_runtime, 3, body, "to_runtime");
    expect(mac.open(3, fromPhone)).toBe(body);
    expect(mac.open(4, fromPhone)).toBeUndefined();
    expect(mac.open(3, await sealFrame(keys.to_device, 3, body, "to_device"))).toBeUndefined();
    const parsed = JSON.parse(fromPhone) as { device_frame: { seq: number; ct: string } };
    const flipped = `${parsed.device_frame.ct.slice(0, 10)}${parsed.device_frame.ct[10] === "A" ? "B" : "A"}${parsed.device_frame.ct.slice(11)}`;
    expect(mac.open(3, JSON.stringify({ device_frame: { seq: 3, ct: flipped } }))).toBeUndefined();
    expect(mac.open(3, "not a frame")).toBeUndefined();
    expect(() => mac.seal(0, body)).toThrow();
  });
});
