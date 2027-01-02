import * as Arbitrary from "effect/Arbitrary";
import * as Cause from "effect/Cause";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as IdAllocator from "./IdAllocator.ts";
import * as ProviderAdapter from "@caveman-app/engine-core/server/ProviderAdapter";
import * as Schema from "effect/Schema";
import { HookBlockedPrompt } from "./SessionPlugins.ts";
import { ContextHandoffBackgroundWorkError, ContextHandoffBudgetError, MAX_PROVIDER_FAILURE_CODE_LENGTH, MAX_PROVIDER_FAILURE_MESSAGE_LENGTH, knownProviderFailureMessage, makeProviderFailure, makeProviderFailureTurnItem } from "./failure.ts";
import { sequences } from "@caveman-app/model-check";
import { NodeId, ProviderDriverKind, ProviderSessionId, ProviderThreadId, ProviderTurnId, RunId, ThreadId } from "@caveman-app/protocol";
import { assert, describe, expect, it } from "@effect/vitest";

describe("server/failure", () => {
// Ported from T3 Code (MIT), packages/provider-core/src/server/failure.test.ts @ ab3a3cd1.



it("redacts credentials and URL secrets from provider failures", () => {
  const failure = makeProviderFailure({
    message:
      'request failed: Authorization: Bearer bearer-secret https://user:pass@example.test/path?access_token=url-secret#fragment {"token":"json-secret"} api_key=key-secret sk-abcdefghijklmnop',
    code: "provider_rejected",
    class: "provider_error",
  });

  assert.equal(failure.class, "provider_error");
  assert.equal(failure.code, "provider_rejected");
  assert.include(failure.message, "[REDACTED]");
  assert.include(failure.message, "https://example.test/path");
  assert.notInclude(failure.message, "bearer-secret");
  assert.notInclude(failure.message, "user:pass");
  assert.notInclude(failure.message, "url-secret");
  assert.notInclude(failure.message, "json-secret");
  assert.notInclude(failure.message, "key-secret");
  assert.notInclude(failure.message, "sk-abcdefghijklmnop");
});

it("replaces unsafe control characters without stripping whitespace", () => {
  const failure = makeProviderFailure({ message: "before\u0000\u0007\t\nafter\u007f" });

  assert.equal(failure.message, "before  \t\nafter");
});

it("bounds provider-controlled failure strings", () => {
  const failure = makeProviderFailure({
    message: "m".repeat(MAX_PROVIDER_FAILURE_MESSAGE_LENGTH + 500),
    code: "c".repeat(MAX_PROVIDER_FAILURE_CODE_LENGTH + 50),
  });

  assert.equal(failure.message.length, MAX_PROVIDER_FAILURE_MESSAGE_LENGTH);
  assert.equal(failure.code?.length, MAX_PROVIDER_FAILURE_CODE_LENGTH);
  assert.match(failure.message, /…$/u);
  assert.match(failure.code ?? "", /…$/u);
});

it("redacts credentials whose key names end in a credential word", () => {
  const failure = makeProviderFailure({
    code: '{"refresh_token":"code value"}',
    message:
      'oauth refresh failed: client_secret=client-value refresh_token=refresh-value {"client_secret":"json-value"} clientSecret: camel-value X-Auth-Token: header-value max_tokens=4096',
  });

  assert.equal(failure.code, '{"refresh_token":"[REDACTED]"}');
  assert.equal(
    failure.message,
    'oauth refresh failed: client_secret=[REDACTED] refresh_token=[REDACTED] {"client_secret":"[REDACTED]"} clientSecret: [REDACTED] X-Auth-Token: [REDACTED] max_tokens=4096',
  );
});

it("does not split a surrogate pair at the truncation boundary", () => {
  const failure = makeProviderFailure({
    message: `${"a".repeat(MAX_PROVIDER_FAILURE_MESSAGE_LENGTH - 2)}🚀tail`,
  });

  assert.equal(failure.message.length, MAX_PROVIDER_FAILURE_MESSAGE_LENGTH - 1);
  assert.equal(failure.message.at(-1), "…");
  assert.notMatch(failure.message.slice(0, -1), /[\uD800-\uDBFF]$/u);
});

it("does not expose arbitrary cause messages and preserves explicit messages", () => {
  const cause = new Error("Adapter failed", {
    cause: new Error("Session expired. Sign in again."),
  });
  for (const value of [
    cause,
    Cause.fail(cause),
    "Session expired. Sign in again.",
    { message: "Session expired. Sign in again." },
  ]) {
    assert.equal(makeProviderFailure({ cause: value }).message, "Provider turn failed.");
    assert.equal(
      makeProviderFailure({ cause: value, message: "Provider connection closed." }).message,
      "Provider connection closed.",
    );
  }
});

it("preserves actionable handoff errors wrapped by turn startup", () => {
  for (const error of [new ContextHandoffBudgetError(), new ContextHandoffBackgroundWorkError()]) {
    const cause = new ProviderAdapter.ProviderAdapterTurnStartError({
      driver: ProviderDriverKind.make("codex"),
      threadId: ThreadId.make("thread:handoff-error"),
      providerThreadId: ProviderThreadId.make("provider-thread:handoff-error"),
      runId: RunId.make("run:handoff-error"),
      cause: error,
    });
    assert.equal(makeProviderFailure({ cause: Cause.fail(cause) }).message, error.message);
  }
});

it("shows a plugin hook's reason for refusing a prompt, wrapped by turn startup", () => {
  const cause = new ProviderAdapter.ProviderAdapterTurnStartError({
    driver: ProviderDriverKind.make("caveman"),
    threadId: ThreadId.make("thread:hook-blocked"),
    providerThreadId: ProviderThreadId.make("provider-thread:hook-blocked"),
    runId: RunId.make("run:hook-blocked"),
    cause: new HookBlockedPrompt({ reason: "no deploys from chat" }),
  });
  assert.equal(makeProviderFailure({ cause: Cause.fail(cause) }).message, "A plugin's hook stopped this message: no deploys from chat");
});

it.each([
  ["previous_turn_active", "the previous turn is still running"],
  ["attachment_unreadable", "an attachment could not be read"],
] as const)("names %s without exposing provider detail or losing guidance", (reason, wording) => {
  const failure = makeProviderFailure({
    cause: Cause.fail({
      _tag: "ProviderAdapterTurnStartError",
      cause: Cause.fail(
        new ProviderAdapter.ProviderAdapterProtocolError({
          driver: ProviderDriverKind.make("claudeAgent"),
          detail: `Private configuration: ${"x".repeat(5000)}`,
          reason,
        }),
      ),
    }),
  });
  assert.equal(
    failure.message,
    `The provider could not start this turn: ${wording}. Retry the turn; if it keeps failing, check the provider setup and server logs.`,
  );
});

it("names how the provider process exited and the stage it failed in, without its output", () => {
  for (const [exit, status] of [
    [{ signal: "SIGILL" }, " after signal SIGILL"],
    [{ code: 134 }, " with code 134"],
    [{}, ""],
    [{ signal: "SIGILL Bearer signal-secret" }, ""],
  ] as const) {
    const sessionOpenFailure = {
      _tag: "ProviderSessionOpenError",
      cause: new ProviderAdapter.ProviderAdapterOpenSessionError({
        driver: ProviderDriverKind.make("antigravity"),
        providerSessionId: ProviderSessionId.make("provider-session:private-id"),
        cause: {
          _tag: "AcpProcessExitedError",
          ...exit,
          pid: 4242,
          stderr: "*** SIGILL *** token=stderr-secret",
          cause: new Error("Process interrupted with private-detail"),
        },
      }),
    };
    const expected = `The provider session could not be opened: the provider process exited${status}. Check the server logs for the provider's output, then retry the turn.`;
    assert.equal(knownProviderFailureMessage(sessionOpenFailure), expected);
    assert.equal(makeProviderFailure({ cause: Cause.fail(sessionOpenFailure) }).message, expected);
  }
  assert.equal(
    makeProviderFailure({ cause: { _tag: "AcpProcessExitedError", code: 1 } }).message,
    "The provider process exited with code 1. Check the server logs for the provider's output, then retry the turn.",
  );
});

it("keeps unrecognized reasons and provider text out of category messages", () => {
  for (const cause of [
    "Private launch command",
    { _tag: "ProviderAdapterProtocolError", detail: "Pi model 'private-config' is invalid" },
    { _tag: "ProviderAdapterProtocolError", reason: "private-config" },
    { _tag: "ProviderAdapterProtocolError", reason: "constructor" },
    { _tag: "constructor", cause: "private-config" },
    {
      _tag: "CodexAppServerRequestError",
      method: "thread/goal/set",
      message: "thread not found: private-thread",
    },
    {
      _tag: "CodexAppServerRequestError",
      method: "turn/start",
      message: "goal objective must be at most 4000 characters",
    },
  ]) {
    assert.equal(
      makeProviderFailure({ cause: { _tag: "ProviderAdapterTurnStartError", cause } }).message,
      "The provider could not start this turn. Retry the turn; if it keeps failing, check the provider setup and server logs.",
    );
  }
  assert.equal(
    makeProviderFailure({
      cause: { _tag: "ProviderAdapterProtocolError", reason: "previous_turn_active" },
    }).message,
    "Provider turn failed.",
  );
});

it("uses the innermost category without carrying an outer reason into it", () => {
  assert.equal(
    makeProviderFailure({
      cause: {
        _tag: "ProviderAdapterTurnStartError",
        cause: {
          _tag: "ProviderAdapterProtocolError",
          reason: "previous_turn_active",
          cause: Cause.fail({ _tag: "ProviderAdapterOpenSessionError" }),
        },
      },
    }).message,
    "The provider session could not be opened. Check that the provider is installed and signed in, then retry the turn.",
  );
});

it("explains a native thread another client is writing to", () => {
  const inUse = new ProviderAdapter.ProviderAdapterThreadInUseError({
    driver: ProviderDriverKind.make("codex"),
    providerThreadId: ProviderThreadId.make("provider-thread:in-use"),
    detail: "This conversation is open in another Codex client.",
    cause: new Error("thread provider-thread:in-use already has an active writer"),
  });
  const cause = new ProviderAdapter.ProviderAdapterTurnStartError({
    driver: ProviderDriverKind.make("codex"),
    threadId: ThreadId.make("thread:in-use"),
    providerThreadId: ProviderThreadId.make("provider-thread:in-use"),
    runId: RunId.make("run:in-use"),
    cause: inUse,
  });
  assert.equal(makeProviderFailure({ cause: Cause.fail(cause) }).message, inUse.message);
});

it("does not expose defect text nested inside a known error category", () => {
  const failure = makeProviderFailure({
    cause: {
      _tag: "ProviderAdapterEventStreamError",
      cause: new Error(
        `Session rejected: Bearer nested-secret https://user:pass@example.test/path?token=secret ${"x".repeat(5000)}`,
      ),
    },
  });
  assert.include(failure.message, "provider event stream closed unexpectedly");
  assert.notInclude(failure.message, "Session rejected:");
  assert.notInclude(failure.message, "nested-secret");
  assert.notInclude(failure.message, "user:pass");
  assert.notInclude(failure.message, "token=secret");
  assert.isBelow(failure.message.length, MAX_PROVIDER_FAILURE_MESSAGE_LENGTH);
});

it("handles cyclic causes and throwing accessors", () => {
  const cyclic: { message: string; cause?: unknown } = {
    message: "Provider disconnected. Retry the turn.",
  };
  cyclic.cause = cyclic;
  assert.equal(makeProviderFailure({ cause: cyclic }).message, "Provider turn failed.");
  assert.equal(
    makeProviderFailure({
      cause: {
        get message() {
          throw new Error("unreadable");
        },
        get cause() {
          throw new Error("unreadable");
        },
      },
    }).message,
    "Provider turn failed.",
  );
});

it("falls back when inspecting a provider cause throws", () => {
  const cause = new Proxy(
    {},
    {
      has() {
        throw new Error("unreadable provider cause");
      },
    },
  );
  assert.equal(makeProviderFailure({ cause }).message, "Provider turn failed.");
});

it("does not serialize arbitrary provider causes", () => {
  const failure = makeProviderFailure({
    cause: {
      payload: { authorization: "Bearer nested-secret" },
      stack: "private provider stack",
    },
    class: "transport_error",
  });

  assert.deepEqual(failure, {
    class: "transport_error",
    message: "Provider turn failed.",
    code: null,
    retryable: null,
  });
});

it.effect("keys terminal failure items by provider turn across retries and fallback paths", () =>
  Effect.gen(function* () {
    const idAllocator = yield* IdAllocator.IdAllocatorV2;
    const driver = ProviderDriverKind.make("codex");
    const runId = RunId.make("run:provider-failure-id");
    const base = {
      idAllocator,
      driver,
      threadId: ThreadId.make("thread:provider-failure-id"),
      runId,
      nodeId: NodeId.make("node:provider-failure-id"),
      providerThreadId: ProviderThreadId.make("provider-thread:provider-failure-id"),
      itemOrdinal: 101,
      failure: makeProviderFailure({ message: "Provider failed" }),
      occurredAt: DateTime.makeUnsafe("2026-06-22T12:00:00.000Z"),
    } as const;
    const firstTurnId = ProviderTurnId.make("provider-turn:provider-failure-id:first");
    const secondTurnId = ProviderTurnId.make("provider-turn:provider-failure-id:second");

    const firstAttempt = makeProviderFailureTurnItem({
      ...base,
      providerTurnId: firstTurnId,
    });
    const retriedAttempt = makeProviderFailureTurnItem({
      ...base,
      providerTurnId: secondTurnId,
    });
    const ingestorFallback = makeProviderFailureTurnItem({
      ...base,
      runId: null,
      nodeId: null,
      providerTurnId: firstTurnId,
    });

    assert.notEqual(firstAttempt.id, retriedAttempt.id);
    assert.equal(firstAttempt.id, ingestorFallback.id);
    assert.equal(firstAttempt.ordinal, 101);
  }).pipe(Effect.provide(IdAllocator.layer)),
);
});

describe("server/failure.modelcheck", () => {
// A provider failure crosses into events, transcripts and Cloud copies (.claude/skills/secret-containment):
// makeProviderFailure must strip every credential form it names (Bearer and Basic tokens, http(s) URL userinfo, query
// and fragment, quoted and key=value credentials, sk- keys) and stay within its bound without splitting a surrogate
// pair. A message it made is not always a fixed point: that finding is pinned below.


const canary = (n: number) => `cnry${n}Q7xZ9w`;
/** Each credential form the redaction names, carrying its own canary. */
const CREDENTIALS: ReadonlyArray<readonly [form: string, value: string]> = [
  [`Authorization: Bearer ${canary(1)}`, canary(1)],
  [`Basic ${canary(2)}`, canary(2)],
  [`https://user:${canary(3)}@api.example.test/v1`, canary(3)],
  [`https://${canary(4)}@api.example.test/`, canary(4)],
  [`https://api.example.test/v1?access_token=${canary(5)}&x=1`, canary(5)],
  [`https://api.example.test/v1#${canary(6)}`, canary(6)],
  [`{"api_key":"${canary(7)}"}`, canary(7)],
  [`{'password': '${canary(8)}'}`, canary(8)],
  [`token=${canary(9)}`, canary(9)],
  [`secret: "${canary(10)}"`, canary(10)],
  [`credential = '${canary(11)}'`, canary(11)],
  [`sk-${canary(12)}abcdefgh`, canary(12)],
];
const FILLER = [
  "request failed:",
  "(",
  ").",
  ",",
  "\n",
  "\t",
  "\u0000",
  "\u007f",
  "🚀",
  "é",
  '"',
  "'",
  "…",
];
const FRAGMENTS = [...CREDENTIALS.map(([form]) => form), ...FILLER];
/** Padding that puts the truncation boundary just before, inside or after what follows. Words are space-separated, as
 * provider text is: the patterns start at a word boundary, so `xBearer t` is not a credential form. */
const PADDING = [0, 4_000, 4_070, 4_085, 4_090, 4_094, 4_095, 4_096];

const holds = (message: string, code?: string) => {
  const failure = makeProviderFailure({ message, ...(code === undefined ? {} : { code }) });
  for (const [form, value] of CREDENTIALS) {
    if (message.includes(value))
      expect(
        failure.message,
        `${form} survived in ${JSON.stringify(failure.message.slice(-200))}`,
      ).not.toContain(value);
    if (code?.includes(value))
      expect(failure.code ?? "", `${form} survived in the code`).not.toContain(value);
  }
  expect(failure.message.length, "within the bound").toBeLessThanOrEqual(
    MAX_PROVIDER_FAILURE_MESSAGE_LENGTH,
  );
  expect((failure.code ?? "").length).toBeLessThanOrEqual(MAX_PROVIDER_FAILURE_CODE_LENGTH);
  expect(failure.message, "the cut splits no surrogate pair").not.toMatch(/[\uD800-\uDBFF]…$/u);
  const again = makeProviderFailure({ message: failure.message }).message;
  for (const [form, value] of CREDENTIALS)
    expect(again, `${form} came back on a second pass`).not.toContain(value);
};

describe("makeProviderFailure: no named credential form survives, within its bound", () => {
  it("every message of up to 3 fragments, and of up to 2 at every padding (exhaustive)", () => {
    let messages = 0;
    for (const pad of PADDING) {
      for (const parts of sequences(FRAGMENTS, pad === 0 ? 3 : 2)) {
        holds(["x".repeat(pad), ...parts].join(" "));
        messages++;
      }
    }
    for (const [form] of CREDENTIALS) holds("ok", `E: ${form}`);
    console.log(
      `[secret-containment] makeProviderFailure: ${messages} messages and ${CREDENTIALS.length} codes, exhaustive to 3 fragments (2 when padded to the bound)`,
    );
  });

  it.prop(
    "longer messages of up to 12 fragments (sampled)",
    [
      Arbitrary.schema(Schema.Literals(PADDING as unknown as [number, ...Array<number>])),
      Arbitrary.array(Arbitrary.schema(Schema.Literals(FRAGMENTS as [string, ...Array<string>])), {
        maxLength: 12,
      }),
    ],
    ([pad, parts]) => holds(["x".repeat(pad), ...parts].join(" ")),
    { arbitrary: { runs: 2000, seed: 20261106 } },
  );

  it("FINDING (no leak): a message cut at the bound inside a URL changes when it passes through again", () => {
    const first = makeProviderFailure({
      message: `${"x".repeat(4_070)} https://user:${canary(3)}@api.example.test/v1`,
    }).message;
    const second = makeProviderFailure({ message: first }).message;
    expect(
      second,
      "the second pass is now a fixed point: the finding is fixed, delete this test",
    ).not.toBe(first);
    console.log(
      `[secret-containment] FINDING on makeProviderFailure: the cut leaves ${JSON.stringify(first.slice(-24))}; a second pass reads it as a URL and gives ${JSON.stringify(second.slice(-24))}`,
    );
  });
});
});
