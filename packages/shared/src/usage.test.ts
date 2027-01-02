import * as Schema from "effect/Schema";
import {
  enumerateHourStarts,
  formatDateTimeShort,
  formatHourShort,
  formatPercent,
  formatRelativeHourShort,
  makeWindow,
} from "./usageFormat.ts";
import {
  collectExternalUsageLinks,
  collectLimitAccounts,
  collectLimitNotices,
  collectLimitPools,
  collectProviderUsageLimits,
  displayLimitWindows,
  elapsedShare,
  formatResetsIn,
  isUsageLimitsCommand,
  limitsNotice,
  paceOf,
  paceRemainingPercent,
  providersWithLimits,
  remainingPercent,
  type LimitAccount,
  usesChatGptSharing,
  withUsageLimitsCommands,
} from "./usageLimits.ts";
import { isModelCostUnknown, mergeUsage, type EnvironmentUsage } from "./usageMerge.ts";
import {
  EnvironmentId,
  ProviderDriverKind,
  ProviderInstanceId,
  USAGE_CONTRACT_VERSION,
  USAGE_MERGE_COMPATIBLE_SINCE,
  UsageSummary,
  type ServerProvider,
  type UsageBucket,
  type UsageDay,
  type UsageProviderKind,
} from "@caveman-app/protocol";
import { describe, expect, it, vi } from "vitest";

describe("usageFormat", () => {
  // Ported from T3 Code (MIT), packages/shared/src/usageFormat.test.ts @ ab3a3cd1.
  // @effect-diagnostics globalDate:off -- A fixed instant keeps calendar-window assertions deterministic.

  describe("formatPercent", () => {
    it("distinguishes a small positive share from zero", () => {
      expect(formatPercent(0)).toBe("0.0%");
      expect(formatPercent(0.0004)).toBe("<0.1%");
      expect(formatPercent(0.0009)).toBe("<0.1%");
      expect(formatPercent(0.001)).toBe("0.1%");
      expect(formatPercent(0.023)).toBe("2.3%");
      expect(formatPercent(0.00004, 2)).toBe("<0.01%");
    });
  });

  describe("hourly usage formatting", () => {
    it("keeps requested zones separate when formatting repeated calls", () => {
      const instant = "2026-08-11T12:37:00.000Z";
      for (const zone of ["UTC", "America/New_York", "Asia/Kathmandu", "UTC"]) {
        expect(formatHourShort(instant, zone)).toBe(
          new Intl.DateTimeFormat("en-US", { timeZone: zone, hour: "numeric" }).format(
            new Date(instant),
          ),
        );
      }
      expect(() => formatHourShort(instant, "Etc/Unknown")).toThrow(RangeError);
      expect(formatHourShort("invalid", "UTC")).toBe("invalid");
    });

    it("uses the current system zone when no zone is supplied", () => {
      try {
        vi.stubEnv("TZ", "UTC");
        expect(formatHourShort("2026-08-11T12:37:00.000Z")).toBe("12 PM");
        vi.stubEnv("TZ", "America/New_York");
        expect(formatHourShort("2026-08-11T12:37:00.000Z")).toBe("8 AM");
      } finally {
        vi.unstubAllEnvs();
      }
    });

    it("enumerates 24 fixed buckets across a rolling window", () => {
      const hours = enumerateHourStarts("2026-08-10T12:37:00.000Z", "2026-08-11T12:37:00.000Z");

      expect(hours).toHaveLength(24);
      expect(hours[0]).toBe("2026-08-10T12:37:00.000Z");
      expect(hours[23]).toBe("2026-08-11T11:37:00.000Z");
    });

    it("formats rolling instants in the requested time zone", () => {
      expect(formatHourShort("2026-08-11T00:37:00.000Z", "UTC")).toBe("12 AM");
      expect(formatHourShort("2026-08-11T12:37:00.000Z", "UTC")).toBe("12 PM");
      expect(formatDateTimeShort("2026-08-11T17:37:00.000Z", "UTC")).toBe("Aug 11, 5 PM");
    });

    it("disambiguates repeated hours during a fall-back transition", () => {
      expect(formatHourShort("2026-11-01T05:37:00.000Z", "America/New_York")).toBe("1 AM EDT");
      expect(formatHourShort("2026-11-01T06:37:00.000Z", "America/New_York")).toBe("1 AM EST");
      expect(formatHourShort("2026-11-01T05:37:00.000Z", "America/New_York", false)).toBe(
        "01:00 EDT",
      );
      expect(formatHourShort("2026-11-01T06:37:00.000Z", "America/New_York", false)).toBe(
        "01:00 EST",
      );
    });

    it.each([
      [true, "2 PM", "12 AM"],
      [false, "14:00", "00:00"],
    ])("formats hourly usage labels with hour12=%s", (hour12, afternoon, midnight) => {
      const instant = "2026-08-11T14:37:00.000Z";

      expect(formatHourShort(instant, "UTC", hour12)).toBe(afternoon);
      expect(formatHourShort("2026-08-11T00:37:00.000Z", "UTC", hour12)).toBe(midnight);
      expect(formatDateTimeShort(instant, "UTC", hour12)).toBe(`Aug 11, ${afternoon}`);
      expect(formatRelativeHourShort(instant, instant, "UTC", hour12)).toBe(`${afternoon} today`);
      expect(formatRelativeHourShort(instant, "2026-08-12T15:37:00.000Z", "UTC", hour12)).toBe(
        `${afternoon} yesterday`,
      );
      expect(formatRelativeHourShort(instant, "2026-08-14T15:37:00.000Z", "UTC", hour12)).toBe(
        `Aug 11, ${afternoon}`,
      );
    });

    it("makes hourly tooltip dates relative to the window in its requested time zone", () => {
      const windowEnd = "2026-08-11T14:37:00.000Z";

      expect(formatRelativeHourShort("2026-08-10T17:37:00.000Z", windowEnd, "UTC")).toBe(
        "5 PM yesterday",
      );
      expect(formatRelativeHourShort("2026-08-11T14:37:00.000Z", windowEnd, "UTC")).toBe(
        "2 PM today",
      );
      expect(
        formatRelativeHourShort(
          "2026-08-11T01:37:00.000Z",
          "2026-08-11T10:37:00.000Z",
          "America/Los_Angeles",
        ),
      ).toBe("6 PM yesterday");
    });

    it("builds an exact minute-aligned 24-hour request", () => {
      const window = makeWindow(1, new Date("2026-08-11T12:37:42.123Z"), "hour");

      expect(window.resolution).toBe("hour");
      expect(window.sinceTime).toBe("2026-08-10T12:37:00.000Z");
      expect(window.untilTime).toBe("2026-08-11T12:37:00.000Z");
    });

    it("degrades an unknown resolved zone to UTC instead of crashing", () => {
      const resolved = new Intl.DateTimeFormat().resolvedOptions();
      const resolvedOptions = vi
        .spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions")
        .mockReturnValue({ ...resolved, timeZone: "Etc/Unknown" });

      try {
        const now = new Date("2026-08-11T12:37:42.123Z");

        expect(makeWindow(1, now, "hour").timeZone).toBe("UTC");
        expect(makeWindow(30, now).timeZone).toBe("UTC");
      } finally {
        resolvedOptions.mockRestore();
      }
    });
  });
});

describe("usageLimits", () => {
  // Ported from T3 Code (MIT), packages/shared/src/usageLimits.test.ts @ ab3a3cd1.

  const now = Date.parse("2026-09-03T12:00:00.000Z");

  const window = {
    id: "five_hour",
    kind: "session",
    label: "Session",
    usedPercent: 40,
    windowDurationMins: 300,
    resetsAt: "2026-09-03T14:00:00.000Z",
  } as const;

  function provider(overrides: Partial<ServerProvider>): ServerProvider {
    return {
      instanceId: ProviderInstanceId.make("codex"),
      driver: ProviderDriverKind.make("codex"),
      enabled: true,
      installed: true,
      version: null,
      status: "ready",
      auth: { status: "authenticated" },
      checkedAt: "2026-09-03T11:00:00.000Z",
      models: [],
      slashCommands: [],
      skills: [],
      ...overrides,
    };
  }

  describe("pace", () => {
    it.each([
      ["2026-09-03T12:01:00.000Z", "resets in 1m"],
      ["2026-09-03T12:00:59.999Z", "Resets momentarily"],
      ["2026-09-03T12:00:00.001Z", "Resets momentarily"],
      ["2026-09-03T12:00:00.000Z", "resets now"],
      ["2026-09-03T11:59:59.999Z", "resets now"],
    ])("formats the reset boundary at %s", (resetsAt, label) => {
      expect(formatResetsIn({ ...window, resetsAt }, now)).toBe(label);
    });

    it("ignores invalid reset timestamps", () => {
      expect(formatResetsIn({ ...window, resetsAt: "invalid" }, now)).toBeNull();
    });

    it("places the clock three fifths through a five-hour window with two hours left", () => {
      expect(elapsedShare(window, now)).toBeCloseTo(0.6);
      expect(paceRemainingPercent(window, now)).toBe(40);
      expect(paceOf(window, now)).toBe("under");
      expect(paceOf({ ...window, usedPercent: 62 }, now)).toBe("on");
      expect(paceOf({ ...window, usedPercent: 80 }, now)).toBe("ahead");
    });

    it("has no pace without a reset or a duration", () => {
      expect(paceOf({ ...window, resetsAt: undefined }, now)).toBeNull();
      expect(paceOf({ ...window, windowDurationMins: undefined }, now)).toBeNull();
      expect(paceRemainingPercent({ ...window, resetsAt: undefined }, now)).toBeNull();
      expect(paceRemainingPercent({ ...window, windowDurationMins: undefined }, now)).toBeNull();
      expect(formatResetsIn({ ...window, resetsAt: undefined }, now)).toBeNull();
    });

    it("keeps pace marks within the bar before a window starts and after it expires", () => {
      expect(paceRemainingPercent(window, Date.parse("2026-09-03T08:00:00.000Z"))).toBe(100);
      expect(paceRemainingPercent(window, Date.parse("2026-09-03T15:00:00.000Z"))).toBe(0);
    });

    it("phrases the reset as a countdown", () => {
      expect(formatResetsIn(window, now)).toBe("resets in 2h 0m");
      expect(formatResetsIn({ ...window, resetsAt: "2026-09-06T15:30:00.000Z" }, now)).toBe(
        "resets in 3d 3h",
      );
      expect(formatResetsIn({ ...window, resetsAt: "2026-09-03T11:00:00.000Z" }, now)).toBe(
        "resets now",
      );
    });
  });

  describe("limitsNotice", () => {
    it("explains empty bars and passes provider messages through", () => {
      const checkedAt = "2026-09-03T11:00:00.000Z";
      expect(limitsNotice({ checkedAt, windows: [window] })).toBeNull();
      expect(limitsNotice({ checkedAt, windows: [] })).toBe("No limits reported.");
      expect(limitsNotice({ checkedAt, windows: [], unavailable: { reason: "unsupported" } })).toBe(
        "This account has no subscription limits.",
      );
      expect(
        limitsNotice({
          checkedAt,
          windows: [],
          unavailable: { reason: "probeFailed", message: "Codex timed out." },
        }),
      ).toBe("Codex timed out.");
    });
  });

  describe("providersWithLimits", () => {
    it("keeps only usable providers whose driver reports limits at all", () => {
      const limits = { checkedAt: "2026-09-03T11:00:00.000Z", windows: [window] };
      const codex = provider({ usageLimits: limits });
      expect(
        providersWithLimits([
          codex,
          provider({
            instanceId: ProviderInstanceId.make("cursor"),
            driver: ProviderDriverKind.make("cursor"),
          }),
          provider({
            instanceId: ProviderInstanceId.make("off"),
            enabled: false,
            usageLimits: limits,
          }),
          provider({
            instanceId: ProviderInstanceId.make("gone"),
            installed: false,
            usageLimits: limits,
          }),
          provider({
            instanceId: ProviderInstanceId.make("shadow"),
            availability: "unavailable",
            usageLimits: limits,
          }),
        ]),
      ).toEqual([codex]);
    });
  });

  describe("pools", () => {
    const checkedAt = "2026-09-03T11:00:00.000Z";
    const weekly = {
      id: "seven_day",
      kind: "weekly",
      label: "Weekly",
      windowDurationMins: 7 * 24 * 60,
      resetsAt: "2026-09-06T12:00:00.000Z",
    } as const;
    const claude = ProviderDriverKind.make("claudeAgent");
    const laptop = { entry: { target: { label: "Laptop" } } };
    /** Instances on one environment, each with its own id and limits. */
    const instances = (
      accounts: ReadonlyArray<{
        readonly id: string;
        readonly driver: ServerProvider["driver"];
        readonly usageLimits: NonNullable<ServerProvider["usageLimits"]>;
      }>,
    ) =>
      new Map([
        [
          EnvironmentId.make("env-a"),
          {
            ...laptop,
            serverConfig: {
              providers: accounts.map((account) =>
                provider({
                  instanceId: ProviderInstanceId.make(account.id),
                  driver: account.driver,
                  usageLimits: account.usageLimits,
                }),
              ),
            },
          },
        ],
      ]);

    it("merges one account reported natively on two environments into one entry", () => {
      const native = provider({
        driver: claude,
        instanceId: ProviderInstanceId.make("claude"),
        auth: { status: "authenticated", email: "Same@example.com" },
        usageLimits: { checkedAt, windows: [{ ...window, usedPercent: 40 }] },
      });
      const input = new Map([
        [EnvironmentId.make("env-a"), { ...laptop, serverConfig: { providers: [native] } }],
        [
          EnvironmentId.make("env-b"),
          {
            entry: { target: { label: "Desktop" } },
            serverConfig: {
              providers: [
                {
                  ...native,
                  usageLimits: {
                    checkedAt: "2026-09-03T11:30:00.000Z",
                    windows: [{ ...window, usedPercent: 55 }],
                  },
                },
              ],
            },
          },
        ],
      ]);
      const accounts = collectLimitAccounts(input);
      expect(accounts).toHaveLength(1);
      expect(accounts[0]).toMatchObject({
        key: "env-a:claude",
        // Desktop's read is fresher, so its credits and its redeem are the ones on show.
        redeem: { environmentId: "env-b", input: { instanceId: "claude" } },
        environments: [
          { environmentId: "env-a", label: "Laptop" },
          { environmentId: "env-b", label: "Desktop" },
        ],
      });
      // The fresher snapshot wins.
      expect(accounts[0]?.limits.windows[0]?.usedPercent).toBe(55);
    });

    it("merges OpenCode Go limits from machines with the same API key", () => {
      const go = provider({
        driver: ProviderDriverKind.make("opencode"),
        instanceId: ProviderInstanceId.make("opencode"),
        auth: { status: "authenticated" },
        usageLimits: {
          checkedAt,
          credentialFingerprint: "shared-go-key",
          windows: [{ ...window, id: "go_rolling", usedPercent: 3 }],
        },
      });
      const input = new Map([
        [EnvironmentId.make("env-a"), { ...laptop, serverConfig: { providers: [go] } }],
        [
          EnvironmentId.make("env-b"),
          {
            entry: { target: { label: "Desktop" } },
            serverConfig: {
              providers: [
                {
                  ...go,
                  usageLimits: {
                    ...go.usageLimits!,
                    checkedAt: "2026-09-03T11:30:00.000Z",
                    windows: [{ ...window, id: "go_rolling", usedPercent: 4 }],
                  },
                },
              ],
            },
          },
        ],
      ]);
      const accounts = collectLimitAccounts(input);
      expect(accounts).toHaveLength(1);
      expect(accounts[0]?.environments).toEqual([
        { environmentId: "env-a", label: "Laptop" },
        { environmentId: "env-b", label: "Desktop" },
      ]);
      expect(collectLimitPools(accounts, now)[0]?.windows[0]?.members).toHaveLength(1);
      expect(accounts[0]?.limits.windows[0]?.usedPercent).toBe(4);

      const differentKey = {
        ...go,
        usageLimits: { ...go.usageLimits!, credentialFingerprint: "other-go-key" },
      };
      input.set(EnvironmentId.make("env-b"), {
        entry: { target: { label: "Desktop" } },
        serverConfig: { providers: [differentKey] },
      });
      expect(collectLimitAccounts(input)).toHaveLength(2);

      input.set(EnvironmentId.make("env-a"), {
        ...laptop,
        serverConfig: {
          providers: [{ ...go, auth: { status: "authenticated", email: "same@example.com" } }],
        },
      });
      input.set(EnvironmentId.make("env-b"), {
        entry: { target: { label: "Desktop" } },
        serverConfig: {
          providers: [
            { ...differentKey, auth: { status: "authenticated", email: "SAME@example.com" } },
          ],
        },
      });
      expect(collectLimitAccounts(input)).toHaveLength(1);
    });

    it("redeems on the environment whose snapshot supplied the credits on show", () => {
      const stale = provider({
        auth: { status: "authenticated", email: "same@example.com" },
        usageLimits: {
          checkedAt,
          windows: [window],
          resetCredits: { availableCount: 0 },
        },
      });
      const fresh = {
        ...stale,
        usageLimits: {
          checkedAt: "2026-09-03T11:30:00.000Z",
          windows: [window],
          resetCredits: { availableCount: 2 },
        },
      };
      const input = new Map([
        [EnvironmentId.make("env-a"), { ...laptop, serverConfig: { providers: [stale] } }],
        [
          EnvironmentId.make("env-b"),
          { entry: { target: { label: "Desktop" } }, serverConfig: { providers: [fresh] } },
        ],
      ]);
      const [account] = collectLimitAccounts(input);
      expect(account?.limits.resetCredits?.availableCount).toBe(2);
      expect(account?.redeem).toEqual({ environmentId: "env-b", input: { instanceId: "codex" } });
    });

    it("does not give old credits the timestamp of a newer window-only read", () => {
      const snapshots = [
        { checkedAt, windows: [window], resetCredits: { availableCount: 2 } },
        { checkedAt: "2026-09-03T12:00:00.000Z", windows: [window] },
        {
          checkedAt: "2026-09-03T11:30:00.000Z",
          windows: [window],
          resetCredits: { availableCount: 1 },
        },
      ];
      const input = new Map(
        snapshots.map((usageLimits, i) => [
          EnvironmentId.make(`env-${i}`),
          {
            ...laptop,
            serverConfig: {
              providers: [
                provider({
                  auth: { status: "authenticated", email: "same@example.com" },
                  usageLimits,
                }),
              ],
            },
          },
        ]),
      );
      const [account] = collectLimitAccounts(input);
      expect(account?.limits.checkedAt).toBe("2026-09-03T12:00:00.000Z");
      expect(account?.limits.resetCredits?.availableCount).toBe(1);
      expect(account?.redeem?.environmentId).toBe("env-2");
    });

    it("keeps one email in two workspaces apart while merging each workspace's duplicates", () => {
      const login = (instanceId: string, workspaceId: string, usedPercent: number) =>
        provider({
          instanceId: ProviderInstanceId.make(instanceId),
          auth: { status: "authenticated", email: "same@example.com", workspaceId },
          usageLimits: { checkedAt, windows: [{ ...weekly, usedPercent }] },
        });
      const input = new Map([
        [
          EnvironmentId.make("env-a"),
          {
            ...laptop,
            serverConfig: {
              providers: [login("business", "ws-business", 8), login("personal", "ws-plus", 26)],
            },
          },
        ],
        [
          EnvironmentId.make("env-b"),
          {
            entry: { target: { label: "Desktop" } },
            serverConfig: { providers: [login("personal", "ws-plus", 26)] },
          },
        ],
      ]);
      const accounts = collectLimitAccounts(input);
      expect(accounts.map((account) => account.key)).toEqual(["env-a:business", "env-a:personal"]);
      expect(accounts[0]?.limits.windows[0]?.usedPercent).toBe(8);
      expect(accounts[1]?.environments.map((environment) => environment.label)).toEqual([
        "Laptop",
        "Desktop",
      ]);
    });

    it("names an environment once however many of its instances share the account", () => {
      const shared = provider({
        auth: { status: "authenticated", email: "same@example.com" },
        usageLimits: { checkedAt, windows: [window] },
      });
      const input = new Map([
        [
          EnvironmentId.make("env-a"),
          {
            ...laptop,
            serverConfig: {
              providers: [shared, { ...shared, instanceId: ProviderInstanceId.make("work") }],
            },
          },
        ],
      ]);
      expect(collectLimitAccounts(input)[0]?.environments).toEqual([
        { environmentId: "env-a", label: "Laptop" },
      ]);
    });

    it("pools Codex windows by kind, whichever slot reported them", () => {
      const codexAccount = (id: string, slots: readonly string[]) => ({
        id,
        driver: ProviderDriverKind.make("codex"),
        usageLimits: {
          checkedAt,
          windows: slots.map((slot) => ({ ...weekly, id: slot, usedPercent: 50 })),
        },
      });
      const pooled = (accounts: ReturnType<typeof codexAccount>[]) =>
        collectLimitPools(collectLimitAccounts(instances(accounts)), now)[0]?.windows ?? [];
      // A weekly-only plan reports weekly as `primary`. The pool keeps one id
      // whichever account sorts first.
      for (const order of [
        [codexAccount("business", ["primary"]), codexAccount("plus", ["secondary"])],
        [codexAccount("plus", ["secondary"]), codexAccount("business", ["primary"])],
      ]) {
        const windows = pooled(order);
        expect(windows.map((window) => window.id)).toEqual(["weekly"]);
        expect(windows[0]?.members).toHaveLength(2);
      }
      // A second window of the same kind on one account stays apart, with its own id.
      expect(
        pooled([codexAccount("a", ["secondary"]), codexAccount("b", ["primary", "secondary"])]).map(
          (window) => window.id,
        ),
      ).toEqual(["weekly", "weekly:secondary"]);
    });

    it("pools windows by id across accounts and orders resets by when they land", () => {
      const input = instances([
        {
          id: "a",
          driver: claude,
          usageLimits: {
            checkedAt,
            windows: [
              { ...window, usedPercent: 80, resetsAt: "2026-09-03T13:00:00.000Z" },
              { ...weekly, usedPercent: 20 },
            ],
          },
        },
        {
          id: "b",
          driver: claude,
          usageLimits: {
            checkedAt,
            windows: [{ ...window, usedPercent: 40 }],
          },
        },
        {
          id: "c",
          driver: ProviderDriverKind.make("codex"),
          usageLimits: { checkedAt, windows: [{ ...weekly, usedPercent: 50 }] },
        },
        {
          id: "unsupported",
          driver: claude,
          usageLimits: {
            checkedAt,
            windows: [],
            unavailable: { reason: "unsupported" as const },
          },
        },
      ]);
      const pools = collectLimitPools(collectLimitAccounts(input), now);
      expect(pools.map((pool) => [pool.driver, pool.accounts.length])).toEqual([
        ["claudeAgent", 2],
        ["codex", 1],
      ]);
      const [session, week] = pools[0]!.windows;
      // A member with no reset has no clock, so it does not vote on pace.
      const untimed = collectLimitPools(
        collectLimitAccounts(input).map((account) =>
          account.key === "env-a:b"
            ? {
                ...account,
                limits: {
                  ...account.limits,
                  windows: account.limits.windows.map((w) => ({ ...w, resetsAt: undefined })),
                },
              }
            : account,
        ),
        now,
      );
      // Only a votes: 80% used, 80% elapsed.
      expect(untimed[0]?.windows[0]?.pace).toBe("on");
      // a is 80% through its window and b 60%: the pool is 70% elapsed, 60% used.
      expect(session).toMatchObject({
        id: "five_hour",
        remainingPercent: 40,
        usedPercent: 60,
        pace: "under",
      });
      expect(
        session?.resets.map((reset) => [reset.member.account.key, reset.restoresPercent]),
      ).toEqual([
        ["env-a:a", 40],
        ["env-a:b", 20],
      ]);
      expect(week).toMatchObject({ id: "seven_day", remainingPercent: 80, members: [{}] });
      // Codex reports `primary` for both its five-hour and (on Go) monthly window.
      const mixed = collectLimitPools(
        [
          ...collectLimitAccounts(input),
          {
            key: "go",
            driver: claude,
            displayName: "Go",
            email: undefined,
            plan: undefined,
            accentColor: undefined,
            environments: [],
            redeem: null,
            limits: {
              checkedAt,
              windows: [
                {
                  id: "five_hour",
                  kind: "monthly",
                  label: "Monthly",
                  usedPercent: 82,
                  windowDurationMins: 30 * 24 * 60,
                  resetsAt: "2026-09-14T12:00:00.000Z",
                },
              ],
            },
          },
        ],
        now,
      );
      expect(mixed[0]?.windows.map((window) => [window.kind, window.members.length])).toEqual([
        ["session", 2],
        ["weekly", 1],
        ["monthly", 1],
      ]);
      // Session resets determine the account order for every row.
      expect(session?.members.map((member) => member.account.key)).toEqual(["env-a:a", "env-a:b"]);
      expect(pools[0]?.accounts.map((account) => account.key)).toEqual(["env-a:a", "env-a:b"]);
    });
  });

  describe("pooled account columns", () => {
    const weekly = {
      ...window,
      id: "seven_day",
      kind: "weekly",
      label: "Weekly",
      windowDurationMins: 7 * 24 * 60,
    } as const;
    const account = (key: string, windows: LimitAccount["limits"]["windows"]): LimitAccount => ({
      key,
      driver: ProviderDriverKind.make("claudeAgent"),
      displayName: key,
      email: undefined,
      plan: undefined,
      accentColor: undefined,
      environments: [],
      redeem: null,
      limits: { checkedAt: "2026-09-03T11:00:00.000Z", windows },
    });
    const keys = (pool: ReturnType<typeof collectLimitPools>[number]) =>
      pool.windows.map((row) =>
        row.columns.map((member) => (member.window ? member.account.key : null)),
      );

    it.each([
      ["claudeAgent", "13:00", 40, "14:00", 100],
      ["codex", "14:00", 100, "14:00", 100],
      ["claudeAgent", "15:00", 100, "15:00", 100],
      ["codex", "15:00", 40, "14:00", 60],
    ] as const)(
      "%s session resetting at %s with %i percent spent becomes usable at %s with %i percent restored",
      (driver, sessionReset, usedPercent, usableAt, restoresPercent) => {
        const at = (time: string) => `2026-09-03T${time}:00.000Z`;
        const a = {
          ...account("a", [
            {
              ...window,
              id: driver === "codex" ? "primary" : window.id,
              usedPercent,
              resetsAt: at(sessionReset),
            },
            {
              ...weekly,
              id: driver === "codex" ? "secondary" : weekly.id,
              usedPercent: 100,
              resetsAt: at("14:00"),
            },
          ]),
          driver: ProviderDriverKind.make(driver),
        };
        const [session] = collectLimitPools([a], now)[0]!.windows;
        expect.soft(session?.remainingPercent).toBe(0);
        expect(session?.resets[0]).toMatchObject({
          at: Date.parse(at(usableAt)),
          restoresPercent,
        });
      },
    );

    it("excludes weekly-blocked sessions from the pool without changing snapshots or model allowances", () => {
      const blocked = account("blocked", [
        window,
        { ...weekly, usedPercent: 100 },
        { ...weekly, id: "seven_day_fable", usedPercent: 20 },
      ]);
      const accounts = [
        blocked,
        account("available", [
          { ...window, usedPercent: 20 },
          { ...weekly, usedPercent: 99 },
          { ...weekly, id: "seven_day_fable", usedPercent: 40 },
        ]),
        { ...blocked, key: "cursor", driver: ProviderDriverKind.make("cursor") },
      ];
      const snapshot = structuredClone(accounts);
      const [claude, cursor] = collectLimitPools(accounts, now);
      expect.soft(claude?.windows.map((row) => row.remainingPercent)).toEqual([40, 1, 70]);
      expect.soft(cursor?.windows.map((row) => row.remainingPercent)).toEqual([60, 0, 80]);
      expect(accounts).toEqual(snapshot);
    });

    it("keeps session columns across rows with opposite reset and usage orders", () => {
      const accounts = [
        account("a", [
          { ...weekly, usedPercent: 80, resetsAt: "2026-09-05T12:00:00.000Z" },
          { ...window, usedPercent: 10, resetsAt: "2026-09-03T15:00:00.000Z" },
        ]),
        account("b", [
          { ...weekly, usedPercent: 20, resetsAt: "2026-09-06T12:00:00.000Z" },
          { ...window, usedPercent: 90, resetsAt: "2026-09-03T13:00:00.000Z" },
        ]),
      ];
      const [pool] = collectLimitPools(accounts, now);
      expect(pool!.accounts.map((account) => account.key)).toEqual(["b", "a"]);
      expect(keys(pool!)).toEqual([
        ["b", "a"],
        ["b", "a"],
      ]);
      expect(pool!.windows[1]!.resets.map((reset) => reset.member.account.key)).toEqual(["a", "b"]);
      expect(pool!.windows[1]!.remainingPercent).toBe(50);
      expect(keys(collectLimitPools(accounts.toReversed(), now)[0]!)).toEqual(keys(pool!));
    });

    it.each([undefined, "invalid", "2026-09-03T11:30:00.000Z"])(
      "keeps blocked sessions empty without predicting a refill from a missing or stale clock (%s)",
      (resetsAt) => {
        const [pool] = collectLimitPools(
          [
            account("session-clock", [
              { ...window, resetsAt },
              { ...weekly, usedPercent: 100 },
            ]),
            account("weekly-clock", [window, { ...weekly, usedPercent: 100, resetsAt }]),
          ],
          now,
        );
        expect(pool!.windows[0]).toMatchObject({ remainingPercent: 0, pace: null, resets: [] });
        expect(pool!.windows[0]!.columns.map((column) => column.window?.resetsAt)).toEqual([
          undefined,
          undefined,
        ]);
      },
    );

    it("orders by usable session refill and clears suppression after a fresh weekly reading", () => {
      const blocked = account("blocked", [
        { ...window, resetsAt: "2026-09-03T13:00:00.000Z" },
        { ...weekly, usedPercent: 100, resetsAt: "2026-09-03T15:00:00.000Z" },
      ]);
      const available = account("available", [window]);
      const [before] = collectLimitPools([blocked, available], now);
      expect(before!.accounts.map((account) => account.key)).toEqual(["available", "blocked"]);
      expect(before!.windows[0]!.remainingPercent).toBe(30);
      const refreshed = {
        ...blocked,
        limits: {
          checkedAt: "2026-09-03T12:00:00.000Z",
          windows: [blocked.limits.windows[0]!, { ...weekly, usedPercent: 10 }],
        },
      };
      const [after] = collectLimitPools([refreshed, available], now);
      expect(after!.accounts.map((account) => account.key)).toEqual(["blocked", "available"]);
      expect(after!.windows[0]!.remainingPercent).toBe(60);
      expect(after!.windows[0]!.resets[0]).toMatchObject({
        at: Date.parse("2026-09-03T13:00:00.000Z"),
        restoresPercent: 20,
      });
    });

    it("preserves gaps without counting missing windows toward pooled quota", () => {
      const [pool] = collectLimitPools(
        [
          account("a", [window]),
          account("b", [
            { ...window, resetsAt: "2026-09-03T15:00:00.000Z" },
            { ...weekly, usedPercent: 80 },
          ]),
          account("c", [weekly]),
        ],
        now,
      );
      expect(keys(pool!)).toEqual([
        ["a", "b", null],
        [null, "b", "c"],
      ]);
      expect(pool!.windows[1]!.members.map((member) => member.account.key)).toEqual(["b", "c"]);
      expect(pool!.windows[1]!.remainingPercent).toBe(40);
      expect(pool!.windows[1]!.resets.map((reset) => reset.restoresPercent)).toEqual([40, 20]);
    });

    it("falls back to weekly resets when no account reports a session", () => {
      const [pool] = collectLimitPools(
        [
          account("a", [{ ...weekly, resetsAt: "2026-09-06T12:00:00.000Z" }]),
          account("b", [{ ...weekly, resetsAt: "2026-09-05T12:00:00.000Z" }]),
        ],
        now,
      );
      expect(keys(pool!)).toEqual([["b", "a"]]);
    });

    it("sorts unknown resets last and breaks ties consistently", () => {
      const accounts = [
        account("z", [{ ...window, resetsAt: undefined }]),
        account("b", [window]),
        account("a", [window]),
        account("y", [{ ...window, resetsAt: "invalid" }]),
      ];
      expect(keys(collectLimitPools(accounts, now)[0]!)).toEqual([["a", "b", "y", "z"]]);
      expect(keys(collectLimitPools(accounts.toReversed(), now)[0]!)).toEqual([
        ["a", "b", "y", "z"],
      ]);
    });
  });

  describe("Cursor limit presentation", () => {
    const cursorAccount: LimitAccount = {
      key: "cursor",
      driver: ProviderDriverKind.make("cursor"),
      displayName: "Cursor",
      email: undefined,
      plan: undefined,
      accentColor: undefined,
      environments: [],
      redeem: null,
      limits: {
        checkedAt: "2026-09-03T11:00:00.000Z",
        windows: [
          { id: "apiPercentUsed", kind: "monthly", label: "Other Models", usedPercent: 49 },
          { id: "autoPercentUsed", kind: "monthly", label: "Cursor Models", usedPercent: 9 },
          { id: "totalPercentUsed", kind: "monthly", label: "Overall", usedPercent: 15 },
        ],
      },
    };

    it("hides the combined percentage and orders the two pools", () => {
      const [pool] = collectLimitPools([cursorAccount], now);
      const display = displayLimitWindows(pool!);
      expect(display.map((window) => window.id)).toEqual(["autoPercentUsed", "apiPercentUsed"]);
    });

    it("keeps the combined percentage as a card if either allowance is missing", () => {
      const [pool] = collectLimitPools(
        [
          {
            ...cursorAccount,
            limits: {
              ...cursorAccount.limits,
              windows: cursorAccount.limits.windows.filter(
                (window) => window.id !== "apiPercentUsed",
              ),
            },
          },
        ],
        now,
      );
      const display = displayLimitWindows(pool!);
      expect(display.map((window) => window.id)).toEqual(["totalPercentUsed", "autoPercentUsed"]);
    });
  });

  describe("collectLimitNotices", () => {
    const checkedAt = "2026-09-03T11:00:00.000Z";
    const claude = ProviderDriverKind.make("claudeAgent");
    const laptop = { entry: { target: { label: "Laptop" } } };

    it("names failures and silence, skips unsupported accounts, and labels environments only when several", () => {
      const failed = provider({
        instanceId: ProviderInstanceId.make("claude"),
        driver: claude,
        displayName: "Claude Max",
        usageLimits: { checkedAt, windows: [], unavailable: { reason: "probeFailed" } },
      });
      const apiKey = provider({
        instanceId: ProviderInstanceId.make("api"),
        driver: claude,
        usageLimits: { checkedAt, windows: [], unavailable: { reason: "unsupported" } },
      });
      const silent = provider({ usageLimits: { checkedAt, windows: [] } });
      const one = new Map([
        [
          EnvironmentId.make("env-a"),
          {
            ...laptop,
            serverConfig: {
              providers: [failed, apiKey, silent],
            },
          },
        ],
      ]);
      expect(collectLimitNotices(one)).toEqual([
        "Claude Max: Could not read limits.",
        "codex: No limits reported.",
      ]);

      one.set(EnvironmentId.make("env-b"), {
        entry: { target: { label: "Desktop" } },
        serverConfig: { providers: [] },
      });
      expect(collectLimitNotices(one)[0]).toBe("Laptop · Claude Max: Could not read limits.");
    });
  });

  describe("/usage-limits", () => {
    const limits = { checkedAt: "2026-09-03T11:00:00.000Z", windows: [window] };
    const selected = provider({
      usageLimits: limits,
      auth: { status: "authenticated", email: "same@example.com" },
    });
    it("keeps accounts and custom instances separate, filtering by driver", () => {
      const report = collectProviderUsageLimits(
        selected.instanceId,
        [
          selected,
          provider({
            instanceId: ProviderInstanceId.make("codex-work"),
            displayName: "Work",
            usageLimits: { ...limits, resetCredits: { availableCount: 2 } },
          }),
          provider({
            driver: ProviderDriverKind.make("claude"),
            instanceId: ProviderInstanceId.make("claude"),
            usageLimits: limits,
          }),
        ],
        now,
      );
      expect(report?.createdAt).toBe("2026-09-03T12:00:00.000Z");
      expect(report?.accounts.map((account) => account.id)).toEqual(["codex", "codex-work"]);
      expect(report?.accounts[0]).toMatchObject({
        instanceId: selected.instanceId,
        email: selected.auth.email,
      });
      expect(report?.accounts[1]).toMatchObject({
        displayName: "Work",
        limits: { resetCredits: { availableCount: 2 } },
      });
      expect(report?.notices).toEqual([]);
    });

    it("advertises global and workspace commands only for providers present in Limits", () => {
      const withWorkspace = provider({
        usageLimits: limits,
        workspaceSnapshots: [
          { cwd: "/tmp/project", checkedAt: limits.checkedAt, slashCommands: [], skills: [] },
        ],
      });
      const [supported] = withUsageLimitsCommands([withWorkspace]);
      expect(supported?.slashCommands.map((command) => command.name)).toEqual(["usage-limits"]);
      expect(
        supported?.workspaceSnapshots?.[0]?.slashCommands.map((command) => command.name),
      ).toEqual(["usage-limits"]);
      expect(withUsageLimitsCommands([provider({})])[0]?.slashCommands).toEqual([]);
      // A provider's own command of the same name is left alone without coverage.
      const ownCommand = provider({
        slashCommands: [{ name: "usage-limits", description: "Provider's own" }],
      });
      expect(withUsageLimitsCommands([ownCommand])[0]?.slashCommands).toEqual([
        { name: "usage-limits", description: "Provider's own" },
      ]);
      expect(
        withUsageLimitsCommands([selected])[0]?.slashCommands.map((command) => command.name),
      ).toEqual(["usage-limits"]);
    });
  });

  describe("remainingPercent", () => {
    it("inverts and clamps the reported usage", () => {
      expect(remainingPercent(window)).toBe(60);
      expect(remainingPercent({ ...window, usedPercent: 0 })).toBe(100);
      expect(remainingPercent({ ...window, usedPercent: 100 })).toBe(0);
      expect(remainingPercent({ ...window, usedPercent: 33.4 })).toBe(67);
    });
  });

  describe("isUsageLimitsCommand", () => {
    it("recognizes only the standalone local action", () => {
      expect(isUsageLimitsCommand("  /USAGE-LIMITS\n")).toBe(true);
      expect(isUsageLimitsCommand("/usage-limits explain")).toBe(false);
      expect(isUsageLimitsCommand("Explain /usage-limits")).toBe(false);
      expect(isUsageLimitsCommand("/usage")).toBe(false);
    });
  });

  describe("external usage settings", () => {
    it("deduplicates destinations across accounts and environments without inventing quota pools", () => {
      const managed = provider({
        usageLimits: {
          checkedAt: "2026-09-03T11:00:00.000Z",
          windows: [],
          unavailable: { reason: "unsupported", message: "Track usage in ChatGPT." },
          externalUsage: { label: "ChatGPT usage", url: "https://chatgpt.com/#settings/Usage" },
        },
      });
      const presentations = new Map([
        [
          EnvironmentId.make("a"),
          {
            entry: { target: { label: "A" } },
            serverConfig: {
              providers: [managed, { ...managed, instanceId: ProviderInstanceId.make("personal") }],
            },
          },
        ],
        [
          EnvironmentId.make("b"),
          { entry: { target: { label: "B" } }, serverConfig: { providers: [managed] } },
        ],
      ]);
      expect(collectExternalUsageLinks(presentations)).toEqual([
        {
          ...managed.usageLimits!.externalUsage,
          message: "Track usage in ChatGPT.",
          accounts: [`${managed.instanceId} on A`, "personal on A", `${managed.instanceId} on B`],
        },
      ]);
      expect(collectLimitAccounts(presentations)).toEqual([]);
      expect(collectLimitNotices(presentations)).toEqual([]);
    });
    it("omits disabled, uninstalled and signed-out providers", () => {
      const managed = provider({
        usageLimits: {
          checkedAt: "2026-09-03T11:00:00.000Z",
          windows: [],
          externalUsage: { label: "ChatGPT usage", url: "https://chatgpt.com/#settings/Usage" },
        },
      });
      const presentations = new Map([
        [
          EnvironmentId.make("a"),
          {
            entry: { target: { label: "A" } },
            serverConfig: {
              providers: [
                { ...managed, enabled: false },
                { ...managed, installed: false },
                { ...managed, auth: { status: "unauthenticated" as const } },
                provider({}),
              ],
            },
          },
        ],
      ]);
      expect(collectExternalUsageLinks(presentations)).toEqual([]);
    });
  });

  describe("ChatGPT sharing presentation", () => {
    it("requires verified sharing metadata rather than the Codex driver or login type", () => {
      const codex = provider({ auth: { status: "authenticated", type: "chatgpt" } });
      expect(usesChatGptSharing(codex)).toBe(false);
      expect(
        usesChatGptSharing({ ...codex, auth: { ...codex.auth, subscriptionSharing: true } }),
      ).toBe(true);
      expect(
        usesChatGptSharing({
          ...codex,
          auth: { status: "unauthenticated", subscriptionSharing: true },
        }),
      ).toBe(false);
    });
  });

  describe("Antigravity limit presentation", () => {
    it("keeps the shared Claude/GPT bucket separate from Gemini and pairs their windows", () => {
      const antigravity = provider({
        instanceId: ProviderInstanceId.make("antigravity"),
        driver: ProviderDriverKind.make("antigravity"),
        usageLimits: {
          checkedAt: "2026-10-09T12:00:00.000Z",
          windows: [
            { ...window, id: "3p-5h", label: "Claude & GPT (shared) · 5-hour", usedPercent: 90 },
            { ...window, id: "gemini-5h", label: "Gemini · 5-hour", usedPercent: 20 },
            {
              ...window,
              id: "3p-weekly",
              kind: "weekly",
              label: "Claude & GPT (shared) · Weekly",
              usedPercent: 100,
            },
            {
              ...window,
              id: "gemini-weekly",
              kind: "weekly",
              label: "Gemini · Weekly",
              usedPercent: 10,
            },
          ],
        },
      });
      const accounts = collectLimitAccounts(
        new Map([
          [
            EnvironmentId.make("a"),
            {
              entry: { target: { label: "Local" } },
              serverConfig: {
                providers: [
                  provider({
                    usageLimits: { checkedAt: "2026-10-09T12:00:00.000Z", windows: [window] },
                  }),
                  antigravity,
                ],
              },
            },
          ],
        ]),
      );
      const pools = collectLimitPools(accounts, now);
      expect(pools.map((pool) => pool.driver)).toEqual(["codex", "antigravity"]);
      const windows = displayLimitWindows(pools[1]!);
      expect(windows.map((window) => window.id)).toEqual([
        "gemini-5h",
        "gemini-weekly",
        "3p-5h",
        "3p-weekly",
      ]);
      expect(windows.map((window) => window.remainingPercent)).toEqual([80, 90, 10, 0]);
    });
  });
});

describe("usageMerge", () => {
  // Ported from T3 Code (MIT), packages/shared/src/usageMerge.test.ts @ ab3a3cd1.

  const decodeSummary = Schema.decodeUnknownSync(UsageSummary);
  const encodeSummary = Schema.encodeSync(UsageSummary);

  function bucket(overrides: Partial<UsageBucket> = {}): UsageBucket {
    return {
      day: "2026-08-07" as UsageDay,
      provider: "claude",
      model: "claude-fable-5",
      totals: {
        uncachedInputTokens: 100,
        cachedInputTokens: 1000,
        cacheCreationTokens: 10,
        outputTokens: 50,
        reasoningTokens: 0,
      },
      costUsd: 10,
      cacheSavingsUsd: 2,
      costSource: "modelPriced",
      records: 5,
      unpricedRecords: 0,
      sessions: 1,
      ...overrides,
    };
  }

  function summary(
    buckets: readonly UsageBucket[],
    sources: readonly {
      provider: UsageProviderKind;
      hostId: string;
      homePath: string;
      volumeId?: string;
      distinctSessions?: number;
    }[],
    contractVersion: number = USAGE_CONTRACT_VERSION,
  ): UsageSummary {
    return {
      contractVersion,
      readAt: "2026-08-07T00:00:00.000Z",
      timeZone: "UTC",
      sinceDay: "2026-08-01" as UsageDay,
      untilDay: "2026-08-31" as UsageDay,
      buckets,
      sources: sources.map((source) => ({
        fingerprint: {
          hostId: source.hostId,
          provider: source.provider,
          resolvedHomePath: source.homePath,
          volumeId: source.volumeId ?? `vol-${source.hostId}`,
        },
        status: "ok" as const,
        scannedFiles: 1,
        skippedFiles: 0,
        malformedRecords: 0,
        distinctSessions: source.distinctSessions ?? 1,
        message: null,
      })),
      pricing: { status: "fresh", source: "litellm", fetchedAt: null, knownModels: 10 },
      scanDurationMs: 1,
    };
  }

  function environment(id: string, usageSummary: UsageSummary): EnvironmentUsage {
    return { environmentId: id as EnvironmentId, label: id, summary: usageSummary };
  }

  describe("mergeUsage", () => {
    it("counts a Cursor account once across servers while retaining each server's other providers", () => {
      const account = {
        provider: "cursor" as const,
        hostId: "cursor.com",
        homePath: "cursor-account:account-hash",
        volumeId: "account-hash",
      };
      const merged = mergeUsage(
        [
          environment(
            "mac",
            summary([bucket({ provider: "cursor", sourcePath: account.homePath })], [account]),
          ),
          environment(
            "linux",
            summary(
              [
                bucket({ provider: "cursor", sourcePath: account.homePath }),
                bucket({ provider: "opencode", sourcePath: "/opencode" }),
              ],
              [account, { provider: "opencode", hostId: "linux", homePath: "/opencode" }],
            ),
          ),
        ],
        USAGE_CONTRACT_VERSION,
      );
      expect(
        merged.providers.map((provider) => [provider.provider, provider.costUsd]).sort(),
      ).toEqual([
        ["cursor", 10],
        ["opencode", 10],
      ]);
      expect(merged.duplicateSources).toHaveLength(1);
    });

    it("sums environments that read different transcript directories", () => {
      const merged = mergeUsage(
        [
          environment(
            "env-a",
            summary([bucket()], [{ provider: "claude", hostId: "mac", homePath: "/a/.claude" }]),
          ),
          environment(
            "env-b",
            summary([bucket()], [{ provider: "claude", hostId: "linux", homePath: "/b/.claude" }]),
          ),
        ],
        USAGE_CONTRACT_VERSION,
      );

      expect(merged.costUsd).toBe(20);
      expect(merged.records).toBe(10);
      expect(merged.duplicateSources).toHaveLength(0);
    });

    it("counts a shared transcript directory once", () => {
      // Two worktree servers on one machine resolve the same provider home.
      const shared = { provider: "claude" as const, hostId: "mac", homePath: "/home/theo/.claude" };
      const merged = mergeUsage(
        [
          environment("env-a", summary([bucket()], [shared])),
          environment("env-b", summary([bucket()], [shared])),
        ],
        USAGE_CONTRACT_VERSION,
      );

      expect(merged.costUsd).toBe(10);
      expect(merged.records).toBe(5);
      expect(merged.sessions).toBe(1);
      expect(merged.duplicateSources).toHaveLength(1);
      expect(merged.contributingEnvironments).toEqual(["env-a"]);
    });

    it("drops only the duplicated provider, keeping the environment's other one", () => {
      const sharedClaude = {
        provider: "claude" as const,
        hostId: "mac",
        homePath: "/home/theo/.claude",
      };
      const merged = mergeUsage(
        [
          environment("env-a", summary([bucket()], [sharedClaude])),
          environment(
            "env-b",
            summary(
              [bucket(), bucket({ provider: "codex", model: "gpt-5.6-sol", costUsd: 4 })],
              [sharedClaude, { provider: "codex", hostId: "mac", homePath: "/home/theo/.codex" }],
            ),
          ),
        ],
        USAGE_CONTRACT_VERSION,
      );

      // env-b's claude bucket is dropped, its codex bucket survives.
      expect(merged.costUsd).toBe(14);
      expect(merged.providers.map((provider) => provider.provider).sort()).toEqual([
        "claude",
        "codex",
      ]);
      expect(merged.sessions).toBe(2);
      expect(
        Object.fromEntries(
          merged.providers.map((provider) => [provider.provider, provider.sessions]),
        ),
      ).toEqual({ claude: 1, codex: 1 });
    });

    it("counts overlapping provider roots once while keeping each environment's unique root", () => {
      const source = (homePath: string) => ({
        provider: "opencode" as const,
        hostId: "host",
        homePath,
      });
      const usage = (sourcePath: string, costUsd: number) =>
        bucket({ provider: "opencode", sourcePath, costUsd });
      const merged = mergeUsage(
        [
          environment(
            "env-a",
            summary([usage("/shared", 10), usage("/a", 2)], [source("/shared"), source("/a")]),
          ),
          environment(
            "env-b",
            summary([usage("/shared", 10), usage("/b", 3)], [source("/shared"), source("/b")]),
          ),
        ],
        USAGE_CONTRACT_VERSION,
      );
      expect(merged.costUsd).toBe(15);
      expect(merged.sessions).toBe(3);
    });

    it("uses the newest scan when environments share the same transcript directory", () => {
      const source = { provider: "claude" as const, hostId: "mac", homePath: "/home/theo/.claude" };
      const environments = [
        environment("env-a", summary([bucket({ costUsd: 4, records: 2 })], [source])),
        environment("env-b", {
          ...summary([bucket()], [source]),
          readAt: "2026-08-07T01:00:00.000Z",
        }),
      ];

      for (const ordered of [environments, environments.toReversed()]) {
        const merged = mergeUsage(ordered, USAGE_CONTRACT_VERSION);
        expect(merged.costUsd).toBe(10);
        expect(merged.records).toBe(5);
        expect(merged.sessions).toBe(1);
        expect(merged.contributingEnvironments).toEqual(["env-b"]);
        expect(merged.duplicateSources).toEqual(["env-a: /home/theo/.claude"]);
      }
    });

    it("prefers a complete scan over a newer partial scan of the same directory", () => {
      const source = { provider: "claude" as const, hostId: "mac", homePath: "/home/theo/.claude" };
      const incomplete = summary([bucket({ costUsd: 4, records: 2 })], [source]);
      const partial = environment("new", {
        ...incomplete,
        readAt: "2026-08-07T01:00:00.000Z",
        sources: incomplete.sources.map((entry) => ({ ...entry, status: "partial" as const })),
      });
      const complete = environment("old", summary([bucket()], [source]));

      for (const ordered of [
        [partial, complete],
        [complete, partial],
      ]) {
        const merged = mergeUsage(ordered, USAGE_CONTRACT_VERSION);
        expect(merged.costUsd).toBe(10);
        expect(merged.contributingEnvironments).toEqual(["old"]);
        expect(merged.duplicateSources).toEqual(["new: /home/theo/.claude"]);
      }
      expect(mergeUsage([partial], USAGE_CONTRACT_VERSION).costUsd).toBe(4);
    });

    it("keeps new cells from a later partial scan without recounting older cells", () => {
      const source = { provider: "claude" as const, hostId: "mac", homePath: "/home/theo/.claude" };
      const complete = environment(
        "old",
        summary([bucket()], [source], USAGE_MERGE_COMPATIBLE_SINCE),
      );
      const partialSummary = summary(
        [
          bucket({ sourcePath: source.homePath, costUsd: 4, records: 2 }),
          bucket({
            day: "2026-08-08" as UsageDay,
            sourcePath: source.homePath,
            costUsd: 3,
            records: 1,
          }),
        ],
        [{ ...source, distinctSessions: 2 }],
      );
      const partial = environment("new", {
        ...partialSummary,
        readAt: "2026-08-08T01:00:00.000Z",
        sources: partialSummary.sources.map((entry) => ({ ...entry, status: "partial" as const })),
      });

      for (const ordered of [
        [complete, partial],
        [partial, complete],
      ]) {
        const merged = mergeUsage(ordered, USAGE_CONTRACT_VERSION);
        expect(merged.costUsd).toBe(13);
        expect(merged.records).toBe(6);
        expect(merged.sessions).toBe(2);
        expect(merged.daily.map(({ day, costUsd }) => [day, costUsd])).toEqual([
          ["2026-08-07", 10],
          ["2026-08-08", 3],
        ]);
        expect(merged.contributingEnvironments).toEqual(
          ordered.map(({ environmentId }) => environmentId),
        );
        expect(merged.duplicateSources).toEqual(["new: /home/theo/.claude"]);
      }
    });

    it("retains a complete cell when a larger partial cell may have skipped old records", () => {
      const source = { provider: "claude" as const, hostId: "mac", homePath: "/home/theo/.claude" };
      const complete = environment("old", summary([bucket()], [source]));
      const partialSummary = summary(
        [
          bucket({
            costUsd: 4,
            records: 6,
            totals: {
              uncachedInputTokens: 80,
              cachedInputTokens: 500,
              cacheCreationTokens: 10,
              outputTokens: 30,
              reasoningTokens: 0,
            },
          }),
        ],
        [{ ...source, distinctSessions: 2 }],
      );
      const partial = environment("new", {
        ...partialSummary,
        readAt: "2026-08-07T01:00:00.000Z",
        sources: partialSummary.sources.map((entry) => ({ ...entry, status: "partial" as const })),
      });

      const merged = mergeUsage([complete, partial], USAGE_CONTRACT_VERSION);
      expect(merged.costUsd).toBe(10);
      expect(merged.totalTokens).toBe(1160);
      expect(merged.records).toBe(5);
      expect(merged.sessions).toBe(1);
      expect(merged.contributingEnvironments).toEqual(["old"]);
    });

    it("identifies an environment reporting an older contract version", () => {
      const merged = mergeUsage(
        [
          environment(
            "env-a",
            summary([bucket()], [{ provider: "claude", hostId: "mac", homePath: "/a" }]),
          ),
          environment(
            "env-b",
            summary(
              [bucket()],
              [{ provider: "claude", hostId: "linux", homePath: "/b" }],
              USAGE_MERGE_COMPATIBLE_SINCE - 1,
            ),
          ),
        ],
        USAGE_CONTRACT_VERSION,
      );

      expect(merged.costUsd).toBe(10);
      expect(merged.contractMismatches).toEqual([
        {
          environmentId: "env-b",
          direction: "serverBehind",
          contractVersion: USAGE_MERGE_COMPATIBLE_SINCE - 1,
        },
      ]);
    });

    it("identifies an environment reporting a newer contract version", () => {
      const merged = mergeUsage(
        [
          environment(
            "env-a",
            summary(
              [bucket()],
              [{ provider: "claude", hostId: "mac", homePath: "/a" }],
              USAGE_CONTRACT_VERSION + 1,
            ),
          ),
        ],
        USAGE_CONTRACT_VERSION,
      );

      expect(merged.costUsd).toBe(0);
      expect(merged.contractMismatches).toEqual([
        {
          environmentId: "env-a",
          direction: "clientBehind",
          contractVersion: USAGE_CONTRACT_VERSION + 1,
        },
      ]);
    });

    it("keeps the previous compatible contract version so additive provider expansions still merge", () => {
      const merged = mergeUsage(
        [
          environment(
            "env-a",
            summary(
              [bucket({ costUsd: 10 })],
              [{ provider: "claude", hostId: "mac", homePath: "/a" }],
            ),
          ),
          environment(
            "env-b",
            summary(
              [bucket({ costUsd: 4, provider: "codex", model: "gpt-5.6-sol" })],
              [{ provider: "codex", hostId: "linux", homePath: "/b" }],
              USAGE_CONTRACT_VERSION - 1,
            ),
          ),
        ],
        USAGE_CONTRACT_VERSION,
      );

      expect(merged.costUsd).toBe(14);
      expect(merged.contractMismatches).toEqual([]);
    });

    it("keeps known usage when newer providers and bucket variants cannot be decoded", () => {
      const known = summary([bucket()], [{ provider: "claude", hostId: "mac", homePath: "/a" }]);
      const decoded = decodeSummary({
        ...known,
        buckets: [
          ...known.buckets,
          { ...bucket(), provider: "future-provider", costUsd: 100 },
          { ...bucket(), costSource: "future-pricing", costUsd: 200 },
        ],
        sources: [
          ...known.sources,
          {
            ...known.sources[0],
            fingerprint: {
              ...known.sources[0]?.fingerprint,
              provider: "future-provider",
            },
          },
        ],
      });
      expect(decoded).toEqual(known);
      const merged = mergeUsage([environment("env-a", decoded)], USAGE_CONTRACT_VERSION);
      expect(merged.costUsd).toBe(10);
      expect(merged.totalTokens).toBe(1160);
      expect(merged.contractMismatches).toEqual([]);
    });

    it("normalizes model names during decoding before grouping usage", () => {
      const decoded = decodeSummary(
        summary(
          [
            bucket({ provider: "codex", model: " gpt-5 " }),
            bucket({ provider: "codex", model: "gpt-5" }),
          ],
          [{ provider: "codex", hostId: "mac", homePath: "/a" }],
        ),
      );

      expect(decoded.buckets.map((entry) => entry.model)).toEqual(["gpt-5", "gpt-5"]);
      const merged = mergeUsage([environment("env-a", decoded)], USAGE_CONTRACT_VERSION);
      expect(merged.models).toHaveLength(1);
      expect(merged.models[0]).toMatchObject({ model: "gpt-5", costUsd: 20, totalTokens: 2320 });
    });

    it("keeps all supported providers when encoding a response", () => {
      const current = summary(
        [bucket(), bucket({ provider: "grok" })],
        [
          { provider: "claude", hostId: "mac", homePath: "/a" },
          { provider: "grok", hostId: "mac", homePath: "/b" },
        ],
      );
      expect(encodeSummary(current)).toEqual(current);
      expect(decodeSummary(encodeSummary(current))).toEqual(current);
    });

    it("still rejects a malformed summary envelope", () => {
      expect(() => decodeSummary({ ...summary([], []), buckets: null })).toThrow();
    });

    it("excludes a future incompatible contract even when its buckets still decode", () => {
      const decoded = decodeSummary(
        summary(
          [bucket()],
          [{ provider: "claude", hostId: "mac", homePath: "/a" }],
          USAGE_CONTRACT_VERSION + 1,
        ),
      );
      const merged = mergeUsage([environment("env-a", decoded)], USAGE_CONTRACT_VERSION);
      expect(merged.costUsd).toBe(0);
      expect(merged.contractMismatches).toEqual([
        {
          environmentId: "env-a",
          direction: "clientBehind",
          contractVersion: USAGE_CONTRACT_VERSION + 1,
        },
      ]);
    });

    it("derives provider shares and cost quality", () => {
      const merged = mergeUsage(
        [
          environment(
            "env-a",
            summary(
              [
                bucket({ costUsd: 75 }),
                bucket({
                  provider: "codex",
                  model: "gpt-5.6-sol",
                  costUsd: 25,
                  unpricedRecords: 5,
                }),
              ],
              [
                { provider: "claude", hostId: "mac", homePath: "/a/.claude" },
                { provider: "codex", hostId: "mac", homePath: "/a/.codex" },
              ],
            ),
          ),
        ],
        USAGE_CONTRACT_VERSION,
      );

      expect(merged.providers[0]?.provider).toBe("claude");
      expect(merged.providers[0]?.costShare).toBeCloseTo(0.75, 5);
      expect(merged.costQuality.unpricedShare).toBeCloseTo(0.5, 5);
      expect(merged.costQuality.cacheSavingsUsd).toBe(4);
    });

    it("derives model token shares independently of their cost shares", () => {
      const merged = mergeUsage(
        [
          environment(
            "env-a",
            summary(
              [
                bucket({ costUsd: 90 }),
                bucket({
                  provider: "codex",
                  model: "gpt-5.6-sol",
                  costUsd: 10,
                  totals: {
                    uncachedInputTokens: 3 * 1160,
                    cachedInputTokens: 0,
                    cacheCreationTokens: 0,
                    outputTokens: 0,
                    reasoningTokens: 0,
                  },
                }),
              ],
              [
                { provider: "claude", hostId: "mac", homePath: "/a/.claude" },
                { provider: "codex", hostId: "mac", homePath: "/a/.codex" },
              ],
            ),
          ),
        ],
        USAGE_CONTRACT_VERSION,
      );

      const byModel = Object.fromEntries(merged.models.map((model) => [model.model, model]));
      expect(byModel["claude-fable-5"]?.costShare).toBeCloseTo(0.9, 5);
      expect(byModel["claude-fable-5"]?.tokenShare).toBeCloseTo(0.25, 5);
      expect(byModel["gpt-5.6-sol"]?.costShare).toBeCloseTo(0.1, 5);
      expect(byModel["gpt-5.6-sol"]?.tokenShare).toBeCloseTo(0.75, 5);
    });

    it("marks a model with no known rates as unpriced rather than free", () => {
      const merged = mergeUsage(
        [
          environment(
            "env-a",
            summary(
              [
                bucket({ costUsd: 75 }),
                bucket({
                  provider: "codex",
                  model: "unknown-model",
                  costUsd: 0,
                  costSource: "unpriced",
                  unpricedRecords: 5,
                }),
              ],
              [
                { provider: "claude", hostId: "mac", homePath: "/a/.claude" },
                { provider: "codex", hostId: "mac", homePath: "/a/.codex" },
              ],
            ),
          ),
        ],
        USAGE_CONTRACT_VERSION,
      );

      expect(merged.models.find((model) => model.model === "unknown-model")?.unpricedRecords).toBe(
        5,
      );
      expect(merged.models.filter(isModelCostUnknown).map((model) => model.model)).toEqual([
        "unknown-model",
      ]);
    });

    it("splits cost by category and speed, counting older servers as unsplit standard cost", () => {
      const merged = mergeUsage(
        [
          environment(
            "env-a",
            summary(
              [
                bucket({
                  costUsd: 10,
                  categoryCostUsd: { input: 1, cacheRead: 2, cacheWrite: 3, output: 4 },
                  fastCostUsd: 6,
                  speedPremiumUsd: 3,
                }),
                bucket({
                  provider: "codex",
                  model: "unknown-model",
                  costUsd: 0,
                  costSource: "unpriced",
                  unpricedRecords: 5,
                }),
                // Reported cost on one record, no rates for the other four.
                bucket({
                  provider: "codex",
                  model: "partly-reported",
                  costUsd: 0,
                  unpricedRecords: 4,
                }),
              ],
              [
                { provider: "claude", hostId: "mac", homePath: "/a/.claude" },
                { provider: "codex", hostId: "mac", homePath: "/a/.codex" },
              ],
            ),
          ),
          environment(
            "env-b",
            summary(
              [bucket({ costUsd: 5 })],
              [{ provider: "claude", hostId: "linux", homePath: "/b/.claude" }],
              USAGE_MERGE_COMPATIBLE_SINCE,
            ),
          ),
        ],
        USAGE_CONTRACT_VERSION,
      );

      expect(merged.categoryCost).toEqual({
        input: 1,
        cacheRead: 2,
        cacheWrite: 3,
        output: 4,
        unsplit: 5,
      });
      expect(merged.speedCost).toEqual({ standard: 9, fast: 6, ultrafast: 0, premium: 3 });
      expect(merged.models.map(({ model, unpricedTokens }) => [model, unpricedTokens])).toEqual([
        ["claude-fable-5", 0],
        ["unknown-model", 1160],
        ["partly-reported", 928],
      ]);
    });

    it("orders models by cost descending", () => {
      const merged = mergeUsage(
        [
          environment(
            "env-a",
            summary(
              [
                bucket({ provider: "claude", model: "lower-cost", costUsd: 4 }),
                bucket({ provider: "codex", model: "higher-cost", costUsd: 9 }),
              ],
              [
                { provider: "claude", hostId: "mac", homePath: "/a/.claude" },
                { provider: "codex", hostId: "mac", homePath: "/a/.codex" },
              ],
            ),
          ),
        ],
        USAGE_CONTRACT_VERSION,
      );

      expect(merged.models.map((model) => model.model)).toEqual(["higher-cost", "lower-cost"]);
    });

    it("keeps two machines apart when hostname and home path collide", () => {
      // Every Mac resolves /Users/theo/.claude, so a hostname clash used to make
      // one machine's usage vanish. Filesystem identity separates them.
      const shape = { provider: "claude" as const, hostId: "mac", homePath: "/Users/theo/.claude" };
      const merged = mergeUsage(
        [
          environment("env-a", summary([bucket()], [{ ...shape, volumeId: "16777220:1234" }])),
          environment("env-b", summary([bucket()], [{ ...shape, volumeId: "16777221:9999" }])),
        ],
        USAGE_CONTRACT_VERSION,
      );

      expect(merged.costUsd).toBe(20);
      expect(merged.duplicateSources).toHaveLength(0);
    });

    it("still collapses two servers reading the same directory", () => {
      const same = {
        provider: "claude" as const,
        hostId: "mac",
        homePath: "/Users/theo/.claude",
        volumeId: "16777220:1234",
      };
      const merged = mergeUsage(
        [
          environment("env-a", summary([bucket()], [same])),
          environment("env-b", summary([bucket()], [same])),
        ],
        USAGE_CONTRACT_VERSION,
      );

      expect(merged.costUsd).toBe(10);
      expect(merged.duplicateSources).toHaveLength(1);
    });

    it("totals sessions from per-directory distinct counts, not per-bucket sums", () => {
      // One session that spans two days appears in two buckets. Summing bucket
      // sessions would say 2; the source's distinct count says 1.
      const merged = mergeUsage(
        [
          environment(
            "env-a",
            summary(
              [
                bucket({ day: "2026-08-06" as UsageDay }),
                bucket({ day: "2026-08-07" as UsageDay }),
              ],
              [
                {
                  provider: "claude",
                  hostId: "mac",
                  homePath: "/a/.claude",
                  distinctSessions: 1,
                },
              ],
            ),
          ),
        ],
        USAGE_CONTRACT_VERSION,
      );

      expect(merged.sessions).toBe(1);
      expect(merged.providers[0]?.sessions).toBe(1);
    });

    it("returns empty totals with no environments", () => {
      const merged = mergeUsage([], USAGE_CONTRACT_VERSION);
      expect(merged.costUsd).toBe(0);
      expect(merged.daily).toHaveLength(0);
      expect(merged.hourly).toHaveLength(0);
    });

    it("omits providers with no sessions or usage", () => {
      const merged = mergeUsage(
        [
          environment(
            "env-a",
            summary(
              [],
              [
                {
                  provider: "claude",
                  hostId: "mac",
                  homePath: "/a/.claude",
                  distinctSessions: 0,
                },
              ],
            ),
          ),
        ],
        USAGE_CONTRACT_VERSION,
      );

      expect(merged.providers).toEqual([]);
    });

    it("derives hourly totals without losing the daily rollup", () => {
      const merged = mergeUsage(
        [
          environment(
            "env-a",
            summary(
              [
                bucket({ hourStart: "2026-08-07T09:37:00.000Z", costUsd: 3 }),
                bucket({ hourStart: "2026-08-07T10:37:00.000Z", costUsd: 7 }),
              ],
              [{ provider: "claude", hostId: "mac", homePath: "/a/.claude" }],
            ),
          ),
        ],
        USAGE_CONTRACT_VERSION,
      );

      expect(merged.hourly.map((hour) => [hour.hourStart, hour.costUsd])).toEqual([
        ["2026-08-07T09:37:00.000Z", 3],
        ["2026-08-07T10:37:00.000Z", 7],
      ]);
      expect(merged.daily).toHaveLength(1);
      expect(merged.daily[0]?.costUsd).toBe(10);
    });
  });
});
