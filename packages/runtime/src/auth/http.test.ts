// Consolidated test suite: http.test, EnvironmentAuthAdmin.test, serverInternalPaths.test
import { expect, it } from "@effect/vitest";
import { afterAll, describe, test } from "vitest";
import * as ServerConfig from "../config.ts";
import * as ServerEnvironment from "../environment/ServerEnvironment.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as EnvironmentAuth from "./EnvironmentAuth.ts";
import * as ServerSecretStore from "./ServerSecretStore.ts";
import * as SessionStore from "./SessionStore.ts";
import * as AuthHttp from "./http.ts";
import { makeIsServerInternalPath, makeServerInternalPathCheck } from "./serverInternalPaths.ts";
import {
  AuthAccessTokenType,
  AuthAdministrativeScopes,
  AuthEnvironmentBootstrapTokenType,
  AuthSessionId,
  AuthTokenExchangeGrantType,
  EnvironmentAuthenticatedAuth,
  EnvironmentHttpApi,
} from "@caveman-app/protocol";
import { symlinksSupported } from "@caveman-app/shared/testing/symlinks";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import * as Tracer from "effect/Tracer";
import * as SecureRandom from "effect/crypto/SecureRandom";
import { HttpServerRequest } from "effect/http";
import * as HttpApi from "effect/http-api/HttpApi";
import * as HttpApiBuilder from "effect/http-api/HttpApiBuilder";
import * as Etag from "effect/http/Etag";
import * as HttpPlatform from "effect/http/HttpPlatform";
import * as HttpRouter from "effect/http/HttpRouter";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

describe("http", () => {
  const DEV_TOKEN = "reusable-dev-auth-token-that-is-long-enough";
  class AuthTestApi extends HttpApi.make("environment").add(EnvironmentHttpApi.groups.auth) {}

  const layerConfig = Layer.effect(
    ServerConfig.ServerConfig,
    Effect.gen(function* () {
      const config = yield* ServerConfig.ServerConfig;
      return {
        ...config,
        mode: "web",
        devUrl: new URL("http://127.0.0.1:5173"),
        devAuthToken: Redacted.make(DEV_TOKEN),
      } satisfies ServerConfig.ServerConfig["Service"];
    }),
  ).pipe(Layer.provide(ServerConfig.layerTest(process.cwd(), { prefix: "t3-auth-http-test-" })));

  const layerEnvironmentAuth = EnvironmentAuth.layer.pipe(
    Layer.provide(SqlitePersistence.layerMemory),
    Layer.provide(ServerSecretStore.layer),
    Layer.provide(ServerEnvironment.layerIdentity),
    Layer.provide(layerConfig),
  );
  const layerRoutes = HttpApiBuilder.layer(AuthTestApi).pipe(
    Layer.provide(AuthHttp.layer),
    Layer.provide(AuthHttp.layerAuthenticatedAuth),
    Layer.provideMerge(layerEnvironmentAuth),
    Layer.provide(layerConfig),
    Layer.provideMerge(
      HttpPlatform.layer.pipe(
        Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),
        Layer.provideMerge(Etag.layerWeak),
      ),
    ),
    Layer.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),
  );

  const encodeJson = Schema.encodeSync(Schema.fromJsonString(Schema.Unknown));
  const postJson = (path: string, body: unknown, headers?: Readonly<Record<string, string>>) =>
    new Request(`http://127.0.0.1${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: encodeJson(body),
    });

  it.effect("sets the selected browser session cookies through the HTTP route", () =>
    Effect.gen(function* () {
      const random = yield* SecureRandom.SecureRandom;
      const unusedSecretStore = ServerSecretStore.ServerSecretStore.of({
        get: () => Effect.succeedNone,
        set: () => Effect.void,
        create: () => Effect.void,
        getOrCreateRandom: () => Effect.die("Not used by these routes."),
        remove: () => Effect.void,
      });
      const requestContext = Context.make(SecureRandom.SecureRandom, random).pipe(
        Context.add(ServerSecretStore.ServerSecretStore, unusedSecretStore),
      );
      return yield* Effect.acquireUseRelease(
        Effect.sync(
          () =>
            [
              HttpRouter.toWebHandler(layerRoutes, { disableLogger: true }),
              HttpRouter.toWebHandler(layerRoutes, { disableLogger: true }),
            ] as const,
        ),
        ([environmentA, environmentB]) =>
          Effect.tryPromise(async () => {
            const devResponse = await environmentA.handler(
              postJson("/api/auth/browser-session", { credential: DEV_TOKEN }),
              requestContext,
            );
            expect(devResponse.status).toBe(200);
            const retiredScopeResponse = await environmentA.handler(
              new Request("http://127.0.0.1/oauth/token", {
                method: "POST",
                body: new URLSearchParams({
                  grant_type: AuthTokenExchangeGrantType,
                  subject_token: DEV_TOKEN,
                  subject_token_type: AuthEnvironmentBootstrapTokenType,
                  requested_token_type: AuthAccessTokenType,
                  scope: "review:write",
                }),
              }),
              requestContext,
            );
            expect(retiredScopeResponse.status).toBe(400);
            expect(await retiredScopeResponse.json()).toMatchObject({ reason: "invalid_scope" });

            const devCookies = devResponse.headers.getSetCookie();
            const devCookie = devCookies.find((cookie) => cookie.startsWith("t3_dev_session_"));
            expect(devCookie).toContain("HttpOnly");
            expect(devCookie).toContain(`=${DEV_TOKEN};`);
            expect(devCookies).toContainEqual(
              expect.stringMatching(/^t3_session_[^=]*=;.*Max-Age=0/),
            );
            const devCookieHeader = devCookie?.split(";", 1)[0] ?? "";
            const environmentBSession = await environmentB.handler(
              new Request("http://127.0.0.1/api/auth/session", {
                headers: { cookie: devCookieHeader },
              }),
              requestContext,
            );
            expect(environmentBSession.status).toBe(200);
            expect(await environmentBSession.json()).toMatchObject({ authenticated: true });

            const pairingResponse = await environmentA.handler(
              postJson(
                "/api/auth/pairing-token",
                { scopes: ["orchestration:read"] },
                { cookie: devCookieHeader },
              ),
              requestContext,
            );
            expect(pairingResponse.status).toBe(200);
            const pairing = (await pairingResponse.json()) as { credential: string };
            const restrictedResponse = await environmentA.handler(
              postJson("/api/auth/browser-session", { credential: pairing.credential }),
              requestContext,
            );
            expect(restrictedResponse.status).toBe(200);
            const restrictedCookies = restrictedResponse.headers.getSetCookie();
            expect(restrictedCookies).toHaveLength(1);
            expect(restrictedCookies[0]).toMatch(/^t3_session_/);
            expect(restrictedCookies[0]).not.toContain("t3_dev_session_");
          }),
        ([environmentA, environmentB]) =>
          Effect.promise(() => Promise.all([environmentA.dispose(), environmentB.dispose()])),
      );
    }).pipe(Effect.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer))),
  );
});

describe("EnvironmentAuthAdmin", () => {
  const layerServerConfig = (
    overrides?: Partial<Pick<ServerConfig.ServerConfig["Service"], "desktopBootstrapToken">>,
  ) =>
    Layer.effect(
      ServerConfig.ServerConfig,
      Effect.gen(function* () {
        const config = yield* ServerConfig.ServerConfig;
        return {
          ...config,
          ...overrides,
        } satisfies ServerConfig.ServerConfig["Service"];
      }),
    ).pipe(
      Layer.provide(
        ServerConfig.layerTest(process.cwd(), {
          prefix: "t3-auth-control-plane-test-",
        }),
      ),
    );

  const layerEnvironmentAuth = (
    overrides?: Partial<Pick<ServerConfig.ServerConfig["Service"], "desktopBootstrapToken">>,
  ) =>
    EnvironmentAuth.layer.pipe(
      Layer.provideMerge(ServerSecretStore.layer),
      Layer.provideMerge(SqlitePersistence.layerMemory),
      Layer.provide(ServerEnvironment.layerIdentity),
      Layer.provide(layerServerConfig(overrides)),
    );

  it.layer(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer))(
    "EnvironmentAuth administrative operations",
    (it) => {
      it.effect("creates, lists, and revokes client pairing links", () =>
        Effect.gen(function* () {
          const environmentAuth = yield* EnvironmentAuth.EnvironmentAuth;

          const created = yield* environmentAuth.createPairingLink({
            scopes: ["orchestration:read"],
            subject: "one-time-token",
            label: "CI phone",
          });
          const listedBeforeRevoke = yield* environmentAuth.listPairingLinks();
          const revoked = yield* environmentAuth.revokePairingLink(created.id);
          const listedAfterRevoke = yield* environmentAuth.listPairingLinks();

          expect(created.scopes).toEqual(["orchestration:read"]);
          expect(created.credential.length).toBeGreaterThan(0);
          expect(listedBeforeRevoke).toHaveLength(1);
          expect(listedBeforeRevoke[0]?.id).toBe(created.id);
          expect(listedBeforeRevoke[0]?.label).toBe("CI phone");
          expect(listedBeforeRevoke[0]).not.toHaveProperty("credential");
          expect(revoked).toBe(true);
          expect(listedAfterRevoke).toHaveLength(0);
        }).pipe(Effect.provide(layerEnvironmentAuth())),
      );

      it.effect("issues bearer access token sessions without exposing raw tokens", () =>
        Effect.gen(function* () {
          const environmentAuth = yield* EnvironmentAuth.EnvironmentAuth;
          const sessionCredentials = yield* SessionStore.SessionStore;

          const issued = yield* environmentAuth.issueSession({
            label: "deploy-bot",
          });
          const verified = yield* sessionCredentials.verify(issued.token);
          const listedBeforeRevoke = yield* environmentAuth.listSessions();
          const revoked = yield* environmentAuth.revokeSession(issued.sessionId);
          const listedAfterRevoke = yield* environmentAuth.listSessions();

          expect(issued.method).toBe("bearer-access-token");
          expect(issued.scopes).toEqual(AuthAdministrativeScopes);
          expect(issued.client.deviceType).toBe("bot");
          expect(issued.client.label).toBe("deploy-bot");
          expect(verified.sessionId).toBe(issued.sessionId);
          expect(verified.scopes).toEqual(AuthAdministrativeScopes);
          expect(verified.method).toBe("bearer-access-token");
          expect(listedBeforeRevoke).toHaveLength(1);
          expect(listedBeforeRevoke[0]?.sessionId).toBe(issued.sessionId);
          expect("token" in (listedBeforeRevoke[0] ?? {})).toBe(false);
          expect(revoked).toBe(true);
          expect(listedAfterRevoke).toHaveLength(0);
        }).pipe(Effect.provide(layerEnvironmentAuth())),
      );

      it.effect("surfaces lastConnectedAt through the listed session view", () =>
        Effect.gen(function* () {
          const environmentAuth = yield* EnvironmentAuth.EnvironmentAuth;
          const sessionCredentials = yield* SessionStore.SessionStore;

          const issued = yield* environmentAuth.issueSession({
            label: "remote-ipad",
          });
          const beforeConnect = yield* environmentAuth.listSessions();
          yield* sessionCredentials.markConnected(issued.sessionId);
          const afterConnect = yield* environmentAuth.listSessions();

          expect(beforeConnect[0]?.lastConnectedAt).toBeNull();
          expect(afterConnect[0]?.lastConnectedAt).not.toBeNull();
        }).pipe(Effect.provide(layerEnvironmentAuth())),
      );
    },
  );
});

describe("serverInternalPaths", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "server-internal-paths-"));
  afterAll(() => fs.rmSync(root, { recursive: true, force: true }));
  const stateDir = path.join(root, "userdata");
  const config = { stateDir, secretsDir: path.join(stateDir, "secrets") };
  const write = (file: string) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, "x");
    return file;
  };

  const refused = [
    path.join(config.secretsDir, "server-signing-key.bin"),
    path.join(config.secretsDir, "not-written-yet.bin"),
    path.join(stateDir, "statev2.sqlite"),
    path.join(stateDir, "statev2.sqlite-wal"),
    path.join(stateDir, "server-owner.sqlite"),
    path.join(stateDir, "session-protocol.token"),
    path.join(stateDir, "proxy", "credentials.json"),
    path.join(stateDir, "cloud-link", "identity.json"),
    path.join(stateDir, "claude-env", "env"),
    path.join(stateDir, "plugin-credentials", "github.json"),
  ];
  const served = [
    path.join(stateDir, "attachments", "shot.png"),
    path.join(stateDir, "browser-artifacts", "page.png"),
    path.join(stateDir, "settings.json"),
    path.join(stateDir, "logs", "statev2.sqlite.txt"),
    path.join(root, "project", "data.sqlite"),
  ];
  for (const file of [...refused, ...served]) if (!file.includes("not-written-yet")) write(file);

  describe("server internal paths", () => {
    test("refuses the secrets, databases and credential files in the state dir, nothing else", () => {
      const internal = makeServerInternalPathCheck(config);
      for (const file of refused) expect(internal(file), file).toBe(true);
      for (const file of served) expect(internal(file), file).toBe(false);
      // `..` resolves first.
      expect(
        internal(path.join(config.secretsDir, "..", "secrets", "server-signing-key.bin")),
      ).toBe(true);
      expect(internal(path.join(config.secretsDir, "..", "attachments", "shot.png"))).toBe(false);
    });

    test.skipIf(!symlinksSupported)("follows symlinks to what they name", () => {
      const internal = makeServerInternalPathCheck(config);
      const link = path.join(root, "project", "shot.png");
      fs.symlinkSync(path.join(config.secretsDir, "server-signing-key.bin"), link);
      expect(internal(link)).toBe(true);
      const dbLink = path.join(root, "project", "db");
      fs.symlinkSync(stateDir, dbLink);
      expect(internal(path.join(dbLink, "statev2.sqlite"))).toBe(true);
      expect(internal(path.join(dbLink, "attachments", "shot.png"))).toBe(false);
    });

    test.skipIf(process.platform === "win32")("refuses another way into an open file", () => {
      const internal = makeServerInternalPathCheck(config);
      expect(internal("/dev/fd/987")).toBe(true);
      expect(internal("/proc/self/environ")).toBe(true);
    });

    test("the Effect check answers the same", async () => {
      const answers = await Effect.runPromise(
        Effect.gen(function* () {
          const isServerInternalPath = yield* makeIsServerInternalPath;
          return yield* Effect.forEach([...refused, ...served], isServerInternalPath);
        }).pipe(
          Effect.provide(
            ServerConfig.layer(config as unknown as ServerConfig.ServerConfig["Service"]),
          ),
          Effect.provide(NodeServices.layer),
        ),
      );
      expect(answers).toEqual([...refused.map(() => true), ...served.map(() => false)]);
    });
  });
});
