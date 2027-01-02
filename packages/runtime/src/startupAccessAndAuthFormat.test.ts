// Consolidated test suite: startupAccess.test, cliAuthFormat.test
import { assert, expect, it } from "@effect/vitest";
import { describe } from "vitest";
import {
  formatIssuedPairingCredential,
  formatIssuedSession,
  formatPairingCredentialList,
  formatSessionList,
} from "./cliAuthFormat.ts";
import {
  buildPairingUrl,
  formatHeadlessServeOutput,
  renderTerminalQrCode,
  resolveHeadlessConnectionHost,
  resolveHeadlessConnectionString,
  resolveListeningPort,
} from "./startupAccess.ts";
import * as DateTime from "effect/DateTime";

describe("startupAccess", () => {
  it("prefers localhost when no explicit host is configured", () => {
    expect(resolveHeadlessConnectionHost(undefined)).toBe("localhost");
    expect(resolveHeadlessConnectionString(undefined, 3773)).toBe("http://localhost:3773");
  });

  it("keeps explicit bind hosts in the connection string", () => {
    expect(resolveHeadlessConnectionString("127.0.0.1", 3773)).toBe("http://127.0.0.1:3773");
    expect(resolveHeadlessConnectionString("::1", 3773)).toBe("http://[::1]:3773");
  });

  it("resolves wildcard hosts to a concrete external interface when one is available", () => {
    const connectionString = resolveHeadlessConnectionString("0.0.0.0", 3773, {
      en0: [
        {
          address: "192.168.1.42",
          netmask: "255.255.255.0",
          family: "IPv4",
          mac: "00:00:00:00:00:00",
          internal: false,
          cidr: "192.168.1.42/24",
        },
      ],
      lo0: [
        {
          address: "127.0.0.1",
          netmask: "255.0.0.0",
          family: "IPv4",
          mac: "00:00:00:00:00:00",
          internal: true,
          cidr: "127.0.0.1/8",
        },
      ],
    });

    expect(connectionString).toBe("http://192.168.1.42:3773");
  });

  it("prefers the actual bound port when an http server address is available", () => {
    expect(resolveListeningPort({ port: 4123 }, 3773)).toBe(4123);
    expect(resolveListeningPort("pipe", 3773)).toBe(3773);
    expect(resolveListeningPort(null, 3773)).toBe(3773);
  });

  it("builds a pairing URL that embeds the token in the hash", () => {
    expect(buildPairingUrl("http://192.168.1.42:3773", "PAIRCODE")).toBe(
      "http://192.168.1.42:3773/pair#token=PAIRCODE",
    );
  });

  it("renders terminal QR codes as a multi-line unicode block grid", () => {
    const qrCode = renderTerminalQrCode("http://192.168.1.42:3773/pair#token=PAIRCODE");

    assert.isTrue(qrCode.includes("█"));
    assert.isTrue(qrCode.split("\n").length > 10);
  });

  it("formats headless serve output with the connection string, token, pairing url, and qr code", () => {
    const output = formatHeadlessServeOutput({
      connectionString: "http://192.168.1.42:3773",
      token: "PAIRCODE",
      pairingUrl: "http://192.168.1.42:3773/pair#token=PAIRCODE",
    });

    expect(output).toContain("Connection string: http://192.168.1.42:3773");
    expect(output).toContain("Token: PAIRCODE");
    expect(output).toContain("Pairing URL: http://192.168.1.42:3773/pair#token=PAIRCODE");
    assert.isTrue(output.includes("█") || output.includes("▀") || output.includes("▄"));
  });
});

describe("cliAuthFormat", () => {
  it("formats issued pairing credentials with the secret and optional pair URL", () => {
    const output = formatIssuedPairingCredential(
      {
        id: "pairing-1",
        credential: "secret-pairing-token",
        scopes: ["orchestration:read"],
        subject: "one-time-token",
        createdAt: DateTime.makeUnsafe("2026-04-08T09:00:00.000Z"),
        expiresAt: DateTime.makeUnsafe("2026-04-08T10:00:00.000Z"),
      },
      { baseUrl: "https://example.com", json: false },
    );

    expect(output).toContain("secret-pairing-token");
    expect(output).toContain("https://example.com/pair#token=secret-pairing-token");
    expect(output).toContain("Expires at: 2026-04-08T10:00:00.000Z");
    expect(output).not.toContain("DateTime.Utc");
  });

  it("formats pairing listings without exposing the secret token", () => {
    const output = formatPairingCredentialList(
      [
        {
          id: "pairing-1",
          subject: "one-time-token",
          label: "Phone",
          scopes: ["orchestration:read"],
          createdAt: DateTime.makeUnsafe("2026-04-08T09:00:00.000Z"),
          expiresAt: DateTime.makeUnsafe("2026-04-08T10:00:00.000Z"),
        },
      ],
      { json: false },
    );

    expect(output).toContain("pairing-1");
    expect(output).not.toContain("secret-pairing-token");
  });

  it("formats issued sessions with the bearer token but omits tokens from listings", () => {
    const issuedOutput = formatIssuedSession(
      {
        sessionId: "session-1" as never,
        token: "secret-session-token",
        method: "bearer-access-token",
        scopes: ["orchestration:read", "access:write"],
        subject: "cli-issued-session",
        client: {
          label: "deploy-bot",
          deviceType: "bot",
        },
        expiresAt: DateTime.makeUnsafe("2026-04-08T10:00:00.000Z"),
      },
      { json: false },
    );

    const listedOutput = formatSessionList(
      [
        {
          sessionId: "session-1" as never,
          method: "bearer-access-token",
          scopes: ["orchestration:read", "access:write"],
          subject: "cli-issued-session",
          client: {
            label: "deploy-bot",
            deviceType: "bot",
          },
          connected: false,
          current: false,
          issuedAt: DateTime.makeUnsafe("2026-04-08T09:00:00.000Z"),
          expiresAt: DateTime.makeUnsafe("2026-04-08T10:00:00.000Z"),
          lastConnectedAt: null,
        },
      ],
      { json: false },
    );

    expect(issuedOutput).toContain("secret-session-token");
    expect(listedOutput).not.toContain("secret-session-token");
  });
});
