// Consolidated test suite: auth.test, trace.test, server.desktop.test
import { assert, it } from "@effect/vitest";
import { describe, expect, test } from "vitest";
import { cli } from "../binCli.ts";
import { descendantsOf } from "../testUtils/processTree.ts";
import { formatTraceSummary, makeTraceSpanSummary } from "./trace.ts";
import { connect } from "@caveman-app/session-protocol/client";
import * as NetService from "@caveman-app/shared/Net";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { Command } from "effect/cli";
import * as TestClock from "effect/testing/TestClock";
import * as TestConsole from "effect/testing/TestConsole";
import { execFileSync, spawn } from "node:child_process";
import { createPublicKey, generateKeyPairSync } from "node:crypto";
import * as NodeFS from "node:fs";
import * as net from "node:net";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { fileURLToPath } from "node:url";

describe("auth", () => {
  const layerCli = Layer.mergeAll(
    NodeServices.layer,
    NodeCrypto.layer,
    NetService.layer,
    TestConsole.layer,
  );
  const runCli = (args: ReadonlyArray<string>) => Command.runWith(cli, { version: "0.0.0" })(args);

  describe("scripted auth output", () => {
    it.effect.each(
      [
        ["auth", "session", "issue", "--token-only"],
        ["auth", "session", "list", "--json"],
        ["auth", "pairing", "list", "--json"],
      ].map((command) => ({ command, label: command.join(" ") })),
    )("prints only the result for $label after removing an abandoned upload", ({ command }) =>
      Effect.gen(function* () {
        const baseDir = NodeFS.mkdtempSync(
          NodePath.join(NodeOS.tmpdir(), "caveman-cli-quiet-test-"),
        );
        const attachmentsDir = NodePath.join(baseDir, "userdata", "attachments");
        NodeFS.mkdirSync(attachmentsDir, { recursive: true });
        // An abandoned upload makes config resolution log that it removed it.
        const abandoned = NodePath.join(attachmentsDir, "abandoned.part");
        NodeFS.writeFileSync(abandoned, "");
        const jan2020Seconds = 1_577_836_800;
        NodeFS.utimesSync(abandoned, jan2020Seconds, jan2020Seconds);
        // The sweep reads Clock, so a week past the upload's mtime makes it expired.
        yield* TestClock.setTime((jan2020Seconds + 7 * 24 * 60 * 60) * 1000);

        yield* runCli([...command, "--base-dir", baseDir]);
        const lines = yield* TestConsole.logLines;

        assert.isFalse(NodeFS.existsSync(abandoned));
        assert.lengthOf(lines, 1);
        const output = String(lines[0]);
        if (command.includes("--json")) {
          assert.deepEqual(JSON.parse(output), []);
        } else {
          assert.match(output.trim(), /^[\w-]+\.[\w-]+/);
        }
        NodeFS.rmSync(baseDir, { recursive: true, force: true });
      }).pipe(Effect.provide(layerCli)),
    );
  });
});

describe("trace", () => {
  const MINUTE_MS = 60_000;

  function span(name: string, durationMs: number, endMs: number, exitTag = "Success") {
    return JSON.stringify({
      type: "effect-span",
      name,
      traceId: "trace",
      spanId: "span",
      durationMs,
      endTimeUnixNano: String(BigInt(endMs) * 1_000_000n),
      exit: { _tag: exitTag, cause: "cause" },
    });
  }

  function browserSpan(
    name: string,
    status: { code: string; message?: string },
    attributes: Record<string, unknown> = {},
  ) {
    return JSON.stringify({
      type: "otlp-span",
      name,
      durationMs: 1,
      endTimeUnixNano: "1000000",
      status,
      attributes,
    });
  }

  it("reports count, rate, percentiles, and exits per span name", () => {
    // Ten `refresh` spans of 1..10 ms end over minutes 0..9, and one `probe`
    // span ends at minute 10, so the recorded window is 10 minutes.
    const refreshes = Array.from({ length: 10 }, (_, index) =>
      span(
        "refresh",
        index + 1,
        index * MINUTE_MS,
        index === 0 ? "Interrupted" : index === 1 ? "Failure" : "Success",
      ),
    );
    const summarizer = makeTraceSpanSummary();
    [...refreshes, span("probe", 2_500, 10 * MINUTE_MS)].forEach(summarizer.addLine);
    const summary = summarizer.finish();

    assert.strictEqual(summary.spanCount, 11);
    assert.strictEqual(summary.minutes, 10);
    assert.deepStrictEqual(summary.spans, [
      {
        name: "refresh",
        count: 10,
        perMinute: 1,
        p50Ms: 5,
        p90Ms: 9,
        maxMs: 10,
        interrupted: 1,
        failures: 1,
      },
      {
        name: "probe",
        count: 1,
        perMinute: 0.1,
        p50Ms: 2_500,
        p90Ms: 2_500,
        maxMs: 2_500,
        interrupted: 0,
        failures: 0,
      },
    ]);
  });

  it("drops spans that ended before the window and counts unreadable lines", () => {
    const summarizer = makeTraceSpanSummary(MINUTE_MS);
    [
      span("old", 1, 0),
      "",
      "{not json",
      JSON.stringify({ name: "no-duration" }),
      // Ends past the largest Date, so the report could not print it.
      JSON.stringify({ name: "far-future", durationMs: 1, endTimeUnixNano: "9".repeat(22) }),
      span("recent", 4, 5 * MINUTE_MS),
    ].forEach(summarizer.addLine);
    const summary = summarizer.finish();

    assert.strictEqual(summary.skippedLineCount, 3);
    assert.deepStrictEqual(
      summary.spans.map((entry) => [entry.name, entry.count, entry.perMinute]),
      [["recent", 1, undefined]],
    );
  });

  it("reads failures and interrupts of browser spans from their OTLP status", () => {
    const summarizer = makeTraceSpanSummary();
    [
      browserSpan("render", { code: "2", message: "boom" }),
      browserSpan("render", { code: "0" }, { "effect.fiber.interrupted": true }),
      // Clients before Effect 4.0.2.
      browserSpan("render", { code: "1", message: "Interrupted" }),
      browserSpan("render", { code: "1" }),
    ].forEach(summarizer.addLine);

    const [render] = summarizer.finish().spans;
    assert.deepStrictEqual([render?.count, render?.interrupted, render?.failures], [4, 2, 1]);
  });

  it("prints durations that round up to a second in seconds", () => {
    const summarizer = makeTraceSpanSummary();
    [span("rpc", 999.4, MINUTE_MS), span("rpc", 999.6, 2 * MINUTE_MS)].forEach(summarizer.addLine);

    const row = formatTraceSummary(summarizer.finish(), 25)
      .split("\n")
      .find((line) => line.startsWith("rpc"));
    assert.deepStrictEqual(row?.trim().split(/\s+/).slice(3, 6), ["999ms", "1s", "1s"]);
  });
});

describe("server.desktop", () => {
  const BIN = fileURLToPath(new URL("../bin.ts", import.meta.url));

  const alive = (pid: number) => {
    try {
      process.kill(pid, 0);
      return true;
    } catch {
      return false;
    }
  };

  test(
    "a runtime started by the desktop takes its descriptor and agents key however late they come, answers engine.list, and its stdin closing stops it and its children",
    { timeout: 180_000 },
    async () => {
      const home = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "runtime-desktop-eof-"));
      const port = await new Promise<number>((resolve) => {
        const probe = net.createServer().listen(0, "127.0.0.1", () => {
          const { port } = probe.address() as net.AddressInfo;
          probe.close(() => resolve(port));
        });
      });
      const repo = NodePath.join(home, "repo");
      NodeFS.mkdirSync(repo);
      const git = (...args: Array<string>) =>
        execFileSync("git", ["-C", repo, ...args], { stdio: "ignore", windowsHide: true });
      git("init", "-q", "-b", "main");
      NodeFS.writeFileSync(NodePath.join(repo, "README.md"), "hi\n");
      git("add", ".");
      git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "init");
      const env: NodeJS.ProcessEnv = {
        ...process.env,
        HOME: home,
        USERPROFILE: home,
        XDG_CONFIG_HOME: NodePath.join(home, "xdg"),
      };
      delete env.CLAUDE_CONFIG_DIR;
      delete env.CODEX_HOME;
      const token = "desktop-token";
      const child = spawn(process.execPath, ["--disable-sigusr1", BIN, "--bootstrap-fd", "3"], {
        env,
        stdio: ["pipe", "ignore", "pipe", "pipe"],
        windowsHide: true,
      });
      const exited = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>(
        (resolve) => child.once("exit", (code, signal) => resolve({ code, signal })),
      );
      let stderr = "";
      child.stderr!.setEncoding("utf8").on("data", (chunk: string) => (stderr += chunk));
      let client: ReturnType<typeof connect> | undefined;
      try {
        // Written well after the runtime starts to read it (startupTrace's "modules loaded"), past upstream 1 s wait.
        const deadlineLoaded = Date.now() + 120_000;
        while (!stderr.includes("startup: modules loaded") && Date.now() < deadlineLoaded)
          await new Promise((resolve) => setTimeout(resolve, 100));
        await new Promise((resolve) => setTimeout(resolve, 2_000));
        const agentsKey = generateKeyPairSync("ec", { namedCurve: "prime256v1" })
          .privateKey.export({ format: "pem", type: "pkcs8" })
          .toString();
        const fd3 = child.stdio[3] as NodeJS.WritableStream;
        fd3.end(
          `${JSON.stringify({ mode: "desktop", noBrowser: true, host: "127.0.0.1", port, t3Home: NodePath.join(home, "state"), desktopBootstrapToken: token, agentsKey })}\n`,
        );
        const deadline = Date.now() + 120_000;
        let status = 0;
        // Before it serves, the port answers 503 with Retry-After (rejectRequestsUntilServing): ask again, as the desktop does.
        while ((status === 0 || status === 503) && Date.now() < deadline) {
          status = await fetch(`http://127.0.0.1:${port}/session/v1`, {
            signal: AbortSignal.timeout(2000),
          }).then(
            (r) => r.status,
            () => 0,
          );
          if (status === 0 || status === 503)
            await new Promise((resolve) => setTimeout(resolve, 250));
        }
        expect(status).toBe(401);

        // It answers as the desktop asks, well within the desktop's wait.
        client = connect(`ws://127.0.0.1:${port}/session/v1`, token);
        const asked = Date.now();
        const { engines } = await client.call("engine.list", {});
        expect(Date.now() - asked).toBeLessThan(10_000);
        expect(engines.map((e) => e.id)).toEqual(expect.arrayContaining(["claude-agent", "codex"]));
        // The agents key it signs mail to the person's other Macs with: the descriptor's.
        const { agents } = await client.call("device.agents", {});
        expect(agents?.public_key.x).toBe(createPublicKey(agentsKey).export({ format: "jwk" }).x);

        // A child of its own: a terminal's shell.
        const workspace = await client.call("workspace.create", {
          request_id: "eof-w",
          repo: { path: repo },
        });
        await client.call("term.open", {
          request_id: "eof-t",
          workspace_id: workspace.id,
          cols: 80,
          rows: 24,
        });
        let before: Array<string> = [];
        for (let i = 0; i < 50 && before.length === 0; i++) {
          await new Promise((resolve) => setTimeout(resolve, 200));
          // Windows gives every console process a conhost; it goes with the runtime and proves nothing.
          before = descendantsOf(child.pid!).filter((row) => !/conhost/i.test(row));
        }
        expect(before.length).toBeGreaterThan(0);
        client.close();
        client = undefined;

        child.stdin!.end();
        const outcome = await Promise.race([
          exited,
          new Promise<"still running">((resolve) =>
            setTimeout(() => resolve("still running"), 30_000),
          ),
        ]);
        expect(outcome, stderr.slice(-3000)).toEqual({ code: 0, signal: null });
        let left = before;
        for (let i = 0; i < 25 && left.length > 0; i++) {
          await new Promise((resolve) => setTimeout(resolve, 200));
          left = left.filter((row) => alive(Number(row.split(" ")[0])));
        }
        expect(left).toEqual([]);
      } finally {
        client?.close();
        if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
        NodeFS.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
      }
    },
  );
});
