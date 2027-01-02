// Consolidated test suite: pullRequestSyncKey.test, pullRequestReviewGuideInput.test, PullRequestProviderRateLimit.test, PullRequestReviewGuides.test
import { assert, it } from "@effect/vitest";
import { describe, expect } from "vitest";
import * as PullRequestReviewGuides from "../persistence/PullRequestReviewGuides.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import { settledReviewSummary } from "./pullRequestReviewGuideInput.ts";
import { pullRequestSyncKey } from "./pullRequestSyncKey.ts";
import {
  ProjectId,
  ProviderInstanceId,
  type PullRequestActivity,
  type PullRequestReviewGuide,
  type PullRequestReviewThread,
  SourceControlProviderKind,
} from "@caveman-app/protocol";
import * as AzureDevOpsCli from "@caveman-app/source-control-azure-devops/server/AzureDevOpsCli";
import { azureDevOpsProviderFailure } from "@caveman-app/source-control-azure-devops/server/AzureDevOpsPullRequestProvider";
import * as BitbucketApi from "@caveman-app/source-control-bitbucket/server/BitbucketApi";
import { bitbucketProviderFailure } from "@caveman-app/source-control-bitbucket/server/BitbucketPullRequestProvider";
import * as SourceControlRateLimit from "@caveman-app/source-control-core/server/SourceControlRateLimit";
import * as GitHubApi from "@caveman-app/source-control-github/server/GitHubApi";
import { gitHubProviderFailure } from "@caveman-app/source-control-github/server/GitHubPullRequestProvider";
import * as GitLabCli from "@caveman-app/source-control-gitlab/server/GitLabCli";
import { gitLabProviderFailure } from "@caveman-app/source-control-gitlab/server/GitLabPullRequestProvider";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";

describe("pullRequestSyncKey", () => {
  describe("pullRequestSyncKey", () => {
    const reference = { projectId: ProjectId.make("project"), repository: "web", number: 7 };
    it.each([
      "dev.azure.com/org/project/_git/web",
      "ssh.dev.azure.com/v3/org/project/web",
      "vs-ssh.visualstudio.com/v3/org/project/web",
      "org.visualstudio.com/defaultcollection/project/_git/web",
    ])("resolves hostless and checkout-host Azure references for %s", (canonicalKey) => {
      const identity = {
        canonicalKey,
        provider: "azure-devops",
        name: "web",
        displayName: canonicalKey.split("/").slice(1).join("/"),
        locator: {
          source: "git-remote" as const,
          remoteName: "origin",
          remoteUrl: `https://${canonicalKey}`,
        },
      };
      const expected = { host: "dev.azure.com", repository: "org/project/_git/web", number: 7 };
      expect(pullRequestSyncKey(reference, identity)).toEqual(expected);
      expect(
        pullRequestSyncKey({ ...reference, host: canonicalKey.split("/")[0]! }, identity),
      ).toEqual(expected);
      expect(pullRequestSyncKey({ ...reference, repository: "other" }, identity)).toBeNull();
      expect(pullRequestSyncKey({ ...reference, host: "unrelated.test" }, identity)).toBeNull();
    });
    it("normalizes complete hosted aliases without requiring a checkout", () => {
      expect(
        pullRequestSyncKey({
          ...reference,
          host: "org.visualstudio.com",
          repository: "project/_git/web",
        }),
      ).toEqual({ host: "dev.azure.com", repository: "org/project/_git/web", number: 7 });
      expect(
        pullRequestSyncKey({ ...reference, host: "github.com", repository: "acme/web" }),
      ).toEqual({ host: "github.com", repository: "acme/web", number: 7 });
      expect(pullRequestSyncKey(reference)).toBeNull();
    });
  });
});

describe("pullRequestReviewGuideInput", () => {
  const thread = (
    overrides: Partial<PullRequestReviewThread> & { body?: string; login?: string },
  ): PullRequestReviewThread => ({
    id: overrides.id ?? "t1",
    path: overrides.path ?? "src/a.ts",
    line: 1,
    side: "right",
    isResolved: overrides.isResolved ?? false,
    isOutdated: overrides.isOutdated ?? false,
    comments: [
      {
        id: "c1",
        author: { login: overrides.login ?? "macroscope[bot]", name: null, avatarUrl: null },
        body: overrides.body ?? "Possible null dereference",
        createdAt: "2026-10-01T00:00:00.000Z",
        url: null,
      },
    ],
  });

  const activity = (
    reviewThreads: ReadonlyArray<PullRequestReviewThread>,
  ): PullRequestActivity => ({
    comments: [],
    commentCount: 0,
    commentsTruncated: false,
    reviewThreads,
    commits: [],
  });

  describe("settledReviewSummary", () => {
    it("lists resolved and outdated threads and leaves open ones for the guide", () => {
      const summary = settledReviewSummary(
        activity([
          thread({ id: "open", path: "src/open.ts", body: "Still open" }),
          thread({ id: "resolved", path: "src/a.ts", isResolved: true }),
          thread({
            id: "outdated",
            path: "src/b.ts",
            isOutdated: true,
            login: "julius",
            body: "Rename this <!-- bot:meta -->\n\nplease",
          }),
        ]),
      );

      expect(summary).toBe(
        [
          "- src/a.ts (resolved, macroscope[bot]): Possible null dereference",
          "- src/b.ts (outdated, julius): Rename this please",
        ].join("\n"),
      );
    });
  });
});

describe("PullRequestProviderRateLimit", () => {
  const cause = new Error("redacted provider failure");

  it("classifies rate limits from every pull-request provider", () => {
    assert.deepStrictEqual(
      gitHubProviderFailure(
        new GitHubApi.GitHubApiRateLimitError({ host: "github.com", operation: "execute" }),
      ),
      { reason: "rate-limited" },
    );
    assert.deepStrictEqual(
      gitLabProviderFailure(
        new GitLabCli.GitLabCliRateLimitError({
          operation: "execute",
          command: "glab",
          cwd: "/repo",
          cause,
        }),
      ),
      { reason: "rate-limited" },
    );
    assert.deepStrictEqual(
      azureDevOpsProviderFailure(
        new AzureDevOpsCli.AzureDevOpsCliRateLimitError({
          operation: "execute",
          command: "az",
          cwd: "/repo",
          argumentCount: 1,
          cause,
        }),
      ),
      { reason: "rate-limited" },
    );
    assert.deepStrictEqual(
      bitbucketProviderFailure(
        new BitbucketApi.BitbucketResponseError({
          operation: "request",
          status: 429,
          responseBodyLength: 0,
          retryAt: 120_000,
        }),
      ),
      { reason: "rate-limited", retryAt: 120_000 },
    );
  });

  it("keeps GitHub's exact retry time", () => {
    assert.deepStrictEqual(
      gitHubProviderFailure(
        new SourceControlRateLimit.SourceControlRateLimitPausedError({
          provider: SourceControlProviderKind.make("github"),
          host: "github.com",
          retryAt: 1_786_802_400_000,
        }),
      ),
      { reason: "rate-limited", retryAt: 1_786_802_400_000 },
    );
  });
});

describe("PullRequestReviewGuides", () => {
  const layer = PullRequestReviewGuides.layer.pipe(
    Layer.provideMerge(SqlitePersistence.layerMemory),
  );
  const key = { host: "github.com", repository: "acme/widgets", number: 7 };
  const base = {
    headSha: "abc1234",
    generatedAt: "2026-10-19T00:00:00.000Z",
    modelSelection: { instanceId: ProviderInstanceId.make("codex"), model: "gpt-6-luna" },
    stops: [],
  } satisfies PullRequestReviewGuide;

  describe("PullRequestReviewGuideRepository", () => {
    it.effect("keeps a guide's overview and before/after through a round trip", () =>
      Effect.gen(function* () {
        const guides = yield* PullRequestReviewGuides.PullRequestReviewGuideRepository;
        const guide: PullRequestReviewGuide = {
          ...base,
          overview: "Merge gate blocks red CI.",
          beforeAfter: {
            title: "Merge on a Ready row",
            rows: [
              { op: " ", depth: 0, text: "Merge pressed" },
              { op: "+", depth: 1, text: "red CI → refuse", stop: 1 },
            ],
          },
        };
        yield* guides.put(key, guide);
        assert.deepStrictEqual(Option.getOrNull(yield* guides.get(key)), guide);
      }).pipe(Effect.provide(layer)),
    );

    it.effect("reads a guide stored before either field existed", () =>
      Effect.gen(function* () {
        const guides = yield* PullRequestReviewGuides.PullRequestReviewGuideRepository;
        yield* guides.put(key, base);
        assert.deepStrictEqual(Option.getOrNull(yield* guides.get(key)), base);
      }).pipe(Effect.provide(layer)),
    );
  });
});
