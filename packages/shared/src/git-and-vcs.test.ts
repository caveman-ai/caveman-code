import {
  changeRequestUrlFor,
  matchesLinkedPullRequestUrl,
  parseChangeRequestUrl,
  pullRequestCandidateUrlFromReferenceAutolink,
  siblingPullRequestUrl,
} from "./changeRequestUrl.ts";
import {
  WORKTREE_BRANCH_PREFIX,
  applyGitStatusStreamEvent,
  buildTemporaryWorktreeBranchName,
  flattenTemporaryWorktreeBranchName,
  formatGeneratedBranchName,
  isTemporaryWorktreeBranch,
  normalizeGitRemoteUrl,
  parseGitHubRepositoryNameWithOwnerFromRemoteUrl,
  parseOriginUrlFromGitConfig,
  resolveAutoFeatureBranchName,
  sanitizeFeatureBranchName,
} from "./git.ts";
import { quoteGitPatchPath, unquoteGitPatchPath } from "./gitPatchPath.ts";
import {
  detectSourceControlProviderFromRemoteUrl,
  getChangeRequestTerminologyForKind,
  isSshRemoteUrl,
  resolveChangeRequestPresentation,
  sourceControlRepositorySelector,
} from "./sourceControl.ts";
import { normalizeThreadPullRequestKey } from "./threadPullRequests.ts";
import {
  ProjectId,
  SourceControlProviderKind,
  type VcsStatusRemoteResult,
  type VcsStatusResult,
} from "@caveman-app/protocol";
import { describe, expect, it } from "vitest";

describe("changeRequestUrl", () => {
  // Ported from T3 Code (MIT), packages/shared/src/changeRequestUrl.test.ts @ ab3a3cd1.

  describe("parseChangeRequestUrl", () => {
    it("reads a GitHub pull request, lower-casing the repository", () => {
      expect(parseChangeRequestUrl("https://github.com/T3Tools/T3Code/pull/123")).toEqual({
        host: "github.com",
        repository: "t3tools/t3code",
        number: 123,
      });
    });

    it("reads a pull request on a GitHub Enterprise host", () => {
      expect(parseChangeRequestUrl("https://github.acme.test/platform/api/pull/7")).toEqual({
        host: "github.acme.test",
        repository: "platform/api",
        number: 7,
      });
    });

    it("reads Forgejo URLs even when the hostname contains github", () => {
      expect(parseChangeRequestUrl("https://github.internal/team/repo/pulls/7")).toEqual({
        host: "github.internal",
        authority: "github.internal",
        repository: "team/repo",
        number: 7,
      });
    });

    it("reads a supported GitHub host with a middle DNS label", () => {
      expect(parseChangeRequestUrl("https://code.github.example.com/acme/web/pull/42")).toEqual({
        host: "code.github.example.com",
        repository: "acme/web",
        number: 42,
      });
      expect(
        pullRequestCandidateUrlFromReferenceAutolink(
          "https://code.github.example.com/acme/web/issues/42",
        ),
      ).toBe("https://code.github.example.com/acme/web/pull/42");
    });

    it("reads a GitLab merge request on any host, nested groups and all", () => {
      expect(
        parseChangeRequestUrl("https://gitlab.com/t3tools/platform/t3code/-/merge_requests/42"),
      ).toEqual({ host: "gitlab.com", repository: "t3tools/platform/t3code", number: 42 });
      expect(
        parseChangeRequestUrl("https://code.acme.test/team/project/-/merge_requests/9"),
      ).toEqual({ host: "code.acme.test", repository: "team/project", number: 9 });
    });

    it("reads Bitbucket and both Azure DevOps URL forms", () => {
      expect(parseChangeRequestUrl("https://bitbucket.org/workspace/repo/pull-requests/5")).toEqual(
        {
          host: "bitbucket.org",
          repository: "workspace/repo",
          number: 5,
        },
      );
      expect(
        parseChangeRequestUrl("https://dev.azure.com/acme/platform/_git/t3code/pullrequest/17"),
      ).toEqual({ host: "dev.azure.com", repository: "acme/platform/_git/t3code", number: 17 });
      expect(
        parseChangeRequestUrl("https://acme.visualstudio.com/platform/_git/t3code/pullrequest/17"),
      ).toEqual({ host: "acme.visualstudio.com", repository: "platform/_git/t3code", number: 17 });
    });

    it("survives trailing segments, a trailing slash and a query string", () => {
      expect(parseChangeRequestUrl("https://github.com/t3tools/t3code/pull/123/files?w=1")).toEqual(
        {
          host: "github.com",
          repository: "t3tools/t3code",
          number: 123,
        },
      );
      expect(parseChangeRequestUrl("https://github.com/t3tools/t3code/pull/123/")).toEqual({
        host: "github.com",
        repository: "t3tools/t3code",
        number: 123,
      });
    });

    it("claims nothing it cannot be sure of", () => {
      for (const link of [
        "https://github.com/t3tools/t3code/issues/123",
        "https://github.com/t3tools/t3code/commit/0a1b2c3",
        "https://github.com/t3tools/t3code",
        "https://github.com/t3tools/t3code/pull/abc",
        "https://gitlab.com/t3tools/t3code/-/issues/12",
        "https://blog.example.test/2026/updates/pull/3",
        "javascript:alert(1)//github.com/t3tools/t3code/pull/1",
        "not a url",
        "https://scm.example.test/tfs/Collection/Project/_git/Repo",
        "https://scm.example.test/tfs/Collection/Project/pullrequest/123",
        "https://scm.example.test/tfs/Collection/Project/_git/Repo/pullrequest/abc",
        "https://scm.example.test/tfs/Collection/Project/_git/Repo/pullrequest/0",
        "https://scm.example.test/tfs/Collection/Project/_git/Repo/pullrequest/9007199254740992",
        "ftp://scm.example.test/tfs/Collection/Project/_git/Repo/pullrequest/123",
      ]) {
        expect(parseChangeRequestUrl(link), link).toBeNull();
      }
    });

    it("reads Azure DevOps Server links and keeps servers on different ports distinct", () => {
      for (const host of ["scm.example.test", "git.cafe", "code.bitbucket.example.test"]) {
        const repository = "tfs/collection/project/_git/repo";
        const linked = {
          projectId: ProjectId.make("project-1"),
          host,
          repository,
          number: 123,
          url: `https://${host.toUpperCase()}:8443/tfs/Collection/Project/_git/Repo/pullrequest/123`,
        };
        const other = { ...linked, url: linked.url.replace(":8443/", ":9443/") };
        expect.soft(parseChangeRequestUrl(linked.url), host).toEqual({
          host,
          authority: `${host}:8443`,
          repository,
          number: 123,
        });
        expect
          .soft(matchesLinkedPullRequestUrl(linked, `${linked.url}?view=files`), host)
          .toBe(true);
        expect.soft(matchesLinkedPullRequestUrl(linked, other.url), host).toBe(false);
        expect.soft([linked, other].map(normalizeThreadPullRequestKey), host).toEqual([
          { host: `${host}:8443`, repository, number: 123 },
          { host: `${host}:9443`, repository, number: 123 },
        ]);
      }
    });
  });

  describe("siblingPullRequestUrl", () => {
    it("recognizes Forgejo on custom HTTP hosts", () => {
      expect(
        parseChangeRequestUrl("http://git.example.test:3000/team/repo/pulls/42/files"),
      ).toEqual({
        host: "git.example.test",
        authority: "git.example.test:3000",
        repository: "team/repo",
        number: 42,
      });
    });
    it.each([
      [
        "http://git.example.test:3000/team/repo/pulls/42/files",
        "http://git.example.test:3000/team/repo/pulls/43",
      ],
      [
        "https://git.example.test/forgejo/team/repo/pulls/42/files",
        "https://git.example.test/forgejo/team/repo/pulls/43",
      ],
      ["https://github.com/pull/1/pull/42/files", "https://github.com/pull/1/pull/43"],
      [
        "https://git.acme.test/team/merge_requests/1/repo/-/merge_requests/42/diffs",
        "https://git.acme.test/team/merge_requests/1/repo/-/merge_requests/43",
      ],

      [
        "https://github.com/acme/web/pull/42#discussion_r123",
        "https://github.com/acme/web/pull/43",
      ],
      ["https://github.com/acme/web/pull/42/files?w=1", "https://github.com/acme/web/pull/43"],
      [
        "https://github.acme.test:8443/acme/web/pull/42/",
        "https://github.acme.test:8443/acme/web/pull/43",
      ],
      [
        "https://git.acme.test/acme/web/-/merge_requests/42/diffs",
        "https://git.acme.test/acme/web/-/merge_requests/43",
      ],
      [
        "https://bitbucket.org/acme/web/pull-requests/42",
        "https://bitbucket.org/acme/web/pull-requests/43",
      ],
      [
        "https://dev.azure.com/acme/project/_git/web/pullrequest/42?view=files",
        "https://dev.azure.com/acme/project/_git/web/pullrequest/43",
      ],
    ])("builds a canonical sibling of %s", (url, expected) => {
      expect(siblingPullRequestUrl(url, 43)).toBe(expected);
    });
    it("rejects non-PR URLs and invalid numbers", () => {
      expect(siblingPullRequestUrl("https://github.com/acme/web/issues/42", 43)).toBeNull();
      expect(siblingPullRequestUrl("https://github.com/acme/web/pull/42", 0)).toBeNull();
    });
  });

  describe("changeRequestUrlFor", () => {
    it("preserves the origin when the Forgejo host already contains its port", () => {
      expect(
        changeRequestUrlFor(
          "forgejo",
          "forge.example:3000",
          "team/repo",
          42,
          "http://forge.example:3000/team/repo.git",
        ),
      ).toBe("http://forge.example:3000/team/repo/pulls/42");
    });

    it.each([
      ["http://forge.example:3000/git/owner/repo.git", "http://forge.example:3000"],
      ["https://forge.example:8443/git/owner/repo.git", "https://forge.example:8443"],
      ["git@forge.example:git/owner/repo.git", "https://forge.example"],
      ["http://other.example:3000/git/owner/repo.git", "https://forge.example"],
    ])("preserves the matching Forgejo web origin from %s", (remoteUrl, origin) => {
      expect(changeRequestUrlFor("forgejo", "forge.example", "git/owner/repo", 42, remoteUrl)).toBe(
        `${origin}/git/owner/repo/pulls/42`,
      );
    });

    it.each([
      ["ssh.dev.azure.com", "v3/org/project/web"],
      ["vs-ssh.visualstudio.com", "v3/org/project/web"],
      ["org.visualstudio.com", "defaultcollection/project/_git/web"],
      ["dev.azure.com", "org/project/_git/web"],
    ])("builds a browser URL from the Azure remote %s/%s", (host, repository) => {
      const url = changeRequestUrlFor("azure-devops", host, repository, 42);
      expect(url).toBe("https://dev.azure.com/org/project/_git/web/pullrequest/42");
      expect(parseChangeRequestUrl(url!)).toEqual({
        host: "dev.azure.com",
        repository: "org/project/_git/web",
        number: 42,
      });
    });
  });
});

describe("git", () => {
  // Ported from T3 Code (MIT), packages/shared/src/git.test.ts @ ab3a3cd1.

  describe("normalizeGitRemoteUrl", () => {
    it("canonicalizes equivalent GitHub remotes across protocol variants", () => {
      expect(normalizeGitRemoteUrl("git@github.com:T3Tools/T3Code.git")).toBe(
        "github.com/t3tools/t3code",
      );
      expect(normalizeGitRemoteUrl("https://github.com/T3Tools/T3Code.git")).toBe(
        "github.com/t3tools/t3code",
      );
      expect(normalizeGitRemoteUrl("ssh://git@github.com/T3Tools/T3Code")).toBe(
        "github.com/t3tools/t3code",
      );
    });

    it("preserves nested group paths for providers like GitLab", () => {
      expect(normalizeGitRemoteUrl("git@gitlab.com:T3Tools/platform/T3Code.git")).toBe(
        "gitlab.com/t3tools/platform/t3code",
      );
      expect(normalizeGitRemoteUrl("https://gitlab.com/T3Tools/platform/T3Code.git")).toBe(
        "gitlab.com/t3tools/platform/t3code",
      );
    });

    it("drops explicit ports from URL-shaped remotes", () => {
      expect(normalizeGitRemoteUrl("https://gitlab.company.com:8443/team/project.git")).toBe(
        "gitlab.company.com/team/project",
      );
      expect(normalizeGitRemoteUrl("ssh://git@gitlab.company.com:2222/team/project.git")).toBe(
        "gitlab.company.com/team/project",
      );
    });

    it("normalizes SCP-like remotes with non-git SSH users", () => {
      expect(normalizeGitRemoteUrl("gitlab@gitlab.example.com:group/project.git")).toBe(
        "gitlab.example.com/group/project",
      );
      expect(normalizeGitRemoteUrl("deploy@bitbucket.org:workspace/repo.git")).toBe(
        "bitbucket.org/workspace/repo",
      );
      expect(normalizeGitRemoteUrl("code.example.test:team/repo.git")).toBe(
        "code.example.test/team/repo",
      );
      expect(normalizeGitRemoteUrl("git@code.example.test:/team/repo.git")).toBe(
        "code.example.test/team/repo",
      );
      expect(normalizeGitRemoteUrl("C:/repos/project")).toBe("c:/repos/project");
      expect(normalizeGitRemoteUrl("git@x:team/project.git")).toBe("x/team/project");
    });

    it("gives an Azure DevOps repository the same key over SSH as over HTTPS", () => {
      expect(normalizeGitRemoteUrl("git@ssh.dev.azure.com:v3/T3Tools/Platform/T3Code")).toBe(
        "dev.azure.com/t3tools/platform/_git/t3code",
      );
      expect(
        normalizeGitRemoteUrl("ssh://git@ssh.dev.azure.com:22/v3/T3Tools/Platform/T3Code"),
      ).toBe("dev.azure.com/t3tools/platform/_git/t3code");
      expect(
        normalizeGitRemoteUrl("https://T3Tools@dev.azure.com/T3Tools/Platform/_git/T3Code"),
      ).toBe("dev.azure.com/t3tools/platform/_git/t3code");
    });

    it("puts the organization back in the host on the name dev.azure.com replaced", () => {
      expect(
        normalizeGitRemoteUrl("T3Tools@vs-ssh.visualstudio.com:v3/T3Tools/Platform/T3Code"),
      ).toBe("t3tools.visualstudio.com/platform/_git/t3code");
      expect(normalizeGitRemoteUrl("https://T3Tools.visualstudio.com/Platform/_git/T3Code")).toBe(
        "t3tools.visualstudio.com/platform/_git/t3code",
      );
    });

    it("leaves an Azure SSH host it cannot read as the path it was given", () => {
      // Not `v3`, and not four segments: rewriting either would invent a repository that the web
      // spelling has no name for, so the remote stands as it arrived.
      expect(normalizeGitRemoteUrl("git@ssh.dev.azure.com:v4/T3Tools/Platform/T3Code")).toBe(
        "ssh.dev.azure.com/v4/t3tools/platform/t3code",
      );
      expect(normalizeGitRemoteUrl("git@ssh.dev.azure.com:v3/T3Tools/T3Code")).toBe(
        "ssh.dev.azure.com/v3/t3tools/t3code",
      );
    });
  });

  describe("parseOriginUrlFromGitConfig", () => {
    it("reads the origin url and ignores other remotes", () => {
      const config = [
        "[core]",
        "\trepositoryformatversion = 0",
        '[remote "upstream"]',
        "\turl = https://github.com/other/repo.git",
        '[remote "origin"]',
        "\turl = git@github.com:acme/example-app.git",
        "\tfetch = +refs/heads/*:refs/remotes/origin/*",
        '[branch "main"]',
        "\tremote = origin",
      ].join("\n");
      expect(parseOriginUrlFromGitConfig(config)).toBe("git@github.com:acme/example-app.git");
    });

    it("strips inline comments and quotes from the url value", () => {
      expect(
        parseOriginUrlFromGitConfig(
          '[remote "origin"]\n\turl = https://github.com/acme/repo.git # mirror\n',
        ),
      ).toBe("https://github.com/acme/repo.git");
      expect(
        parseOriginUrlFromGitConfig('[remote "origin"]\n\turl = "git@github.com:acme/repo.git"\n'),
      ).toBe("git@github.com:acme/repo.git");
    });

    it("accepts legacy dotted headers, header comments, and line continuations", () => {
      expect(parseOriginUrlFromGitConfig("[remote.origin]\n\turl = git@github.com:a/b.git\n")).toBe(
        "git@github.com:a/b.git",
      );
      // Git folds the dotted form to lowercase but keeps quoted names as written.
      expect(parseOriginUrlFromGitConfig("[remote.Origin]\n\turl = git@github.com:a/b.git\n")).toBe(
        "git@github.com:a/b.git",
      );
      expect(
        parseOriginUrlFromGitConfig(
          '[remote "Origin"]\n\turl = git@github.com:x/y.git\n[remote "origin"]\n\turl = git@github.com:a/b.git\n',
        ),
      ).toBe("git@github.com:a/b.git");
      expect(
        parseOriginUrlFromGitConfig(
          '[remote "origin"] # primary\n\turl = git@github.com:a/b.git\n',
        ),
      ).toBe("git@github.com:a/b.git");
      expect(
        parseOriginUrlFromGitConfig(
          '[remote "origin"]\n\turl = https://github.com/acme/\\\n\t\trepo.git\n',
        ),
      ).toBe("https://github.com/acme/repo.git");
    });

    it("reads settings on the remote header line", () => {
      const upstream = '\n[remote "upstream"]\n\turl = https://github.com/other/source.git\n';
      expect(
        parseOriginUrlFromGitConfig(`[remote "origin"] url = git@github.com:a/b.git${upstream}`),
      ).toBe("git@github.com:a/b.git");
      expect(parseOriginUrlFromGitConfig("[remote.Origin]url=git@github.com:a/b.git\n")).toBe(
        "git@github.com:a/b.git",
      );
      expect(
        parseOriginUrlFromGitConfig(
          `[remote "origin"] fetch = +refs/heads/*:refs/remotes/origin/*\n\turl = git@github.com:a/b.git${upstream}`,
        ),
      ).toBe("git@github.com:a/b.git");
    });

    it("falls back to the first remote when there is no origin", () => {
      const config = [
        '[remote "upstream"]',
        "\turl = https://github.com/acme/repo.git",
        '[remote "fork"]',
        "\turl = https://github.com/me/repo.git",
      ].join("\n");
      expect(parseOriginUrlFromGitConfig(config)).toBe("https://github.com/acme/repo.git");
    });

    it("returns null when there is no remote section", () => {
      expect(parseOriginUrlFromGitConfig("[core]\n\tbare = false\n")).toBeNull();
      expect(parseOriginUrlFromGitConfig("")).toBeNull();
    });
  });

  describe("parseGitHubRepositoryNameWithOwnerFromRemoteUrl", () => {
    it("extracts the owner and repository from common GitHub remote shapes", () => {
      expect(
        parseGitHubRepositoryNameWithOwnerFromRemoteUrl("git@github.com:T3Tools/T3Code.git"),
      ).toBe("T3Tools/T3Code");
      expect(
        parseGitHubRepositoryNameWithOwnerFromRemoteUrl("https://github.com/T3Tools/T3Code.git"),
      ).toBe("T3Tools/T3Code");
      expect(
        parseGitHubRepositoryNameWithOwnerFromRemoteUrl("ssh://github.com/T3Tools/T3Code.git"),
      ).toBe("T3Tools/T3Code");
    });
  });

  describe("isTemporaryWorktreeBranch", () => {
    it("matches the generated temporary worktree refName format", () => {
      expect(
        isTemporaryWorktreeBranch(
          buildTemporaryWorktreeBranchName((byteLength) => {
            expect(byteLength).toBe(4);
            return "DEADBEEF";
          }),
        ),
      ).toBe(true);
    });

    it("matches generated temporary worktree refs", () => {
      expect(isTemporaryWorktreeBranch(`${WORKTREE_BRANCH_PREFIX}/deadbeef`)).toBe(true);
      expect(isTemporaryWorktreeBranch(` ${WORKTREE_BRANCH_PREFIX}/deadbeef `)).toBe(true);
      expect(isTemporaryWorktreeBranch(`${WORKTREE_BRANCH_PREFIX}/DEADBEEF`)).toBe(true);
    });

    it("normalizes a UUID-shaped random callback to the canonical 8-hex form", () => {
      expect(buildTemporaryWorktreeBranchName(() => "f4ae4e0e-f971-4d48-b4f2-9cf0aa54ab12")).toBe(
        `${WORKTREE_BRANCH_PREFIX}/f4ae4e0e`,
      );
    });

    it("matches legacy t3code temporary worktree refs", () => {
      expect(isTemporaryWorktreeBranch("t3code/deadbeef")).toBe(true);
      expect(isTemporaryWorktreeBranch("t3code-deadbeef")).toBe(true);
      expect(isTemporaryWorktreeBranch("t3code/f4ae4e0e-f971-4d48-b4f2-9cf0aa54ab12")).toBe(true);
      expect(
        isTemporaryWorktreeBranch(`${WORKTREE_BRANCH_PREFIX}/f4ae4e0e-f971-4d48-b4f2-9cf0aa54ab12`),
      ).toBe(false);
    });

    it("rejects UUID-shaped refs that are not RFC 4122 v4", () => {
      // version nibble is not 4
      expect(isTemporaryWorktreeBranch("t3code/f4ae4e0e-f971-1d48-b4f2-9cf0aa54ab12")).toBe(false);
      // variant nibble is not [89ab]
      expect(isTemporaryWorktreeBranch("t3code/f4ae4e0e-f971-4d48-c4f2-9cf0aa54ab12")).toBe(false);
    });

    it("matches the flat fallback used when a plain t3 branch exists", () => {
      const flat = flattenTemporaryWorktreeBranchName(`${WORKTREE_BRANCH_PREFIX}/deadbeef`);
      expect(flat).toBe(`${WORKTREE_BRANCH_PREFIX}-deadbeef`);
      expect(isTemporaryWorktreeBranch(flat)).toBe(true);
      expect(isTemporaryWorktreeBranch(`${WORKTREE_BRANCH_PREFIX}-deadbeef-extra`)).toBe(false);
      expect(isTemporaryWorktreeBranch(`${WORKTREE_BRANCH_PREFIX}-feature`)).toBe(false);
      expect(
        flattenTemporaryWorktreeBranchName("t3code/f4ae4e0e-f971-4d48-b4f2-9cf0aa54ab12"),
      ).toBe(`${WORKTREE_BRANCH_PREFIX}-f4ae4e0e`);
      expect(flattenTemporaryWorktreeBranchName("t3code-deadbeef")).toBe(
        `${WORKTREE_BRANCH_PREFIX}-deadbeef`,
      );
      expect(flattenTemporaryWorktreeBranchName("t3code/deadbeef")).toBe(
        `${WORKTREE_BRANCH_PREFIX}-deadbeef`,
      );
    });

    it("rejects non-temporary refName names", () => {
      expect(isTemporaryWorktreeBranch(`${WORKTREE_BRANCH_PREFIX}/feature/demo`)).toBe(false);
      expect(isTemporaryWorktreeBranch("main")).toBe(false);
      expect(isTemporaryWorktreeBranch(`${WORKTREE_BRANCH_PREFIX}/deadbeef-extra`)).toBe(false);
    });
  });

  describe("applyGitStatusStreamEvent", () => {
    it("treats a remote-only update as a repository when local state is missing", () => {
      const remote: VcsStatusRemoteResult = {
        hasUpstream: true,
        aheadCount: 2,
        behindCount: 1,
        pr: null,
      };

      expect(applyGitStatusStreamEvent(null, { _tag: "remoteUpdated", remote })).toEqual({
        isRepo: true,
        hasPrimaryRemote: false,
        isDefaultRef: false,
        refName: null,
        hasWorkingTreeChanges: false,
        workingTree: { files: [], insertions: 0, deletions: 0 },
        hasUpstream: true,
        aheadCount: 2,
        behindCount: 1,
        pr: null,
      });
    });

    it("preserves local-only fields when applying a remote update", () => {
      const current: VcsStatusResult = {
        isRepo: true,
        sourceControlProvider: {
          kind: SourceControlProviderKind.make("github"),
          name: "GitHub",
          baseUrl: "https://github.com",
        },
        hasPrimaryRemote: true,
        isDefaultRef: false,
        refName: "feature/demo",
        hasWorkingTreeChanges: true,
        workingTree: {
          files: [{ path: "src/demo.ts", insertions: 1, deletions: 0 }],
          insertions: 1,
          deletions: 0,
        },
        hasUpstream: false,
        aheadCount: 0,
        behindCount: 0,
        pr: null,
      };

      const remote: VcsStatusRemoteResult = {
        hasUpstream: true,
        aheadCount: 2,
        behindCount: 1,
        pr: null,
      };

      expect(applyGitStatusStreamEvent(current, { _tag: "remoteUpdated", remote })).toEqual({
        ...current,
        hasUpstream: true,
        aheadCount: 2,
        behindCount: 1,
        pr: null,
      });
    });
  });

  describe("sanitizeFeatureBranchName", () => {
    it.each(["feature", "fix", "team/jules"])("preserves the %s namespace", (namespace) => {
      expect(sanitizeFeatureBranchName(`${namespace}/refine-toolbar`)).toBe(
        `${namespace}/refine-toolbar`,
      );
    });

    it("sanitizes an explicit namespace before preserving it", () => {
      expect(sanitizeFeatureBranchName(' "FIX//Calendar recruitment filter" ')).toBe(
        "fix/calendar-recruitment-filter",
      );
    });

    it.each([
      ["refine toolbar", "feature/refine-toolbar"],
      ["", "feature/update"],
      [" /?. / ", "feature/update"],
      ["fix///", "feature/fix"],
    ])("keeps the fallback for unprefixed input %s", (input, expected) => {
      expect(sanitizeFeatureBranchName(input)).toBe(expected);
    });

    it("keeps the existing length limit for namespaced branches", () => {
      expect(sanitizeFeatureBranchName(`fix/${"x".repeat(80)}`)).toBe(`fix/${"x".repeat(60)}`);
    });

    it("keeps accented letters as their plain letters", () => {
      expect(sanitizeFeatureBranchName("fix/Añadir validación del café")).toBe(
        "fix/anadir-validacion-del-cafe",
      );
    });
  });

  describe("resolveAutoFeatureBranchName", () => {
    it("resolves case-insensitive collisions within the generated namespace", () => {
      expect(
        resolveAutoFeatureBranchName(
          ["FIX/refine-toolbar", "fix/refine-toolbar-2"],
          "fix/refine-toolbar",
        ),
      ).toBe("fix/refine-toolbar-3");
    });

    it("keeps the fallback when no preferred branch is supplied", () => {
      expect(resolveAutoFeatureBranchName(["feature/update"])).toBe("feature/update-2");
    });

    it.each([
      ["fix/name", ["fix"], "fix-2/name"],
      ["team/jules/fix/name", ["team/jules"], "team/jules-2/fix/name"],
      ["fix/name", ["fix/name/child"], "fix/name-2"],
      ["FIX/name", ["FIX", "FIX-2"], "fix-3/name"],
      ["fix/name", ["fixes", "fix/name-extra/child"], "fix/name"],
      [undefined, ["feature", "feature-2"], "feature-3/update"],
    ])("resolves %s against namespace blockers %j", (preferredBranch, existingNames, expected) => {
      expect(resolveAutoFeatureBranchName(existingNames, preferredBranch)).toBe(expected);
    });
  });

  describe("formatGeneratedBranchName", () => {
    it.each(["t3code", "t3code/"])("joins static prefix %s with one slash", (prefix) => {
      expect(
        formatGeneratedBranchName("Add Search", { mode: "static", prefix, instructions: "" }),
      ).toBe("t3code/add-search");
    });
    it("supports an empty prefix and preserves user prefix casing", () => {
      expect(
        formatGeneratedBranchName("Add Search", { mode: "static", prefix: "", instructions: "" }),
      ).toBe("add-search");
      expect(
        formatGeneratedBranchName("Add Search", {
          mode: "static",
          prefix: "Team/Julius/",
          instructions: "",
        }),
      ).toBe("Team/Julius/add-search");
    });
    it.each([
      ["release..candidate", "release-candidate/add-search"],
      [" Team / Jules.lock/", "Team/Jules-lock/add-search"],
      ["-team//feature@{new}", "team/feature-new/add-search"],
      [" /?. / ", "add-search"],
    ])("normalizes invalid static prefix %s", (prefix, expected) => {
      expect(
        formatGeneratedBranchName("Add Search", { mode: "static", prefix, instructions: "" }),
      ).toBe(expected);
    });
    it("uses the model's semantic prefix without the stored static prefix", () => {
      expect(
        formatGeneratedBranchName("feat/Add Search", {
          mode: "semantic",
          prefix: "t3code",
          instructions: "",
        }),
      ).toBe("feat/add-search");
    });
    it("preserves the full custom name, including case, dots and length", () => {
      const branch = `Julius/ABC-123/release.v2-${"x".repeat(70)}`;
      expect(
        formatGeneratedBranchName(` ${branch} `, {
          mode: "custom",
          prefix: "ignored",
          instructions: "",
        }),
      ).toBe(branch);
    });
  });
});

describe("gitPatchPath", () => {
  // Ported from T3 Code (MIT), packages/shared/src/gitPatchPath.test.ts @ ab3a3cd1.

  const BELL = "\u0007";
  const UNIT_SEPARATOR = "\u001f";
  const DELETE = "\u007f";

  describe("quoteGitPatchPath", () => {
    it("leaves a name a header can carry as itself", () => {
      expect(quoteGitPatchPath("src/app.ts")).toBe("src/app.ts");
      expect(quoteGitPatchPath("with space.txt")).toBe("with space.txt");
      // Outside ASCII is only quoted for what a terminal can show, and a diff viewer is not one.
      expect(quoteGitPatchPath("café/résumé.ts")).toBe("café/résumé.ts");
      expect(quoteGitPatchPath("🚀.ts")).toBe("🚀.ts");
    });

    it("writes git's escape for a character the header would read as its own", () => {
      expect(quoteGitPatchPath("tab\tfile.txt")).toBe('"tab\\tfile.txt"');
      expect(quoteGitPatchPath("line\nfile.txt")).toBe('"line\\nfile.txt"');
      expect(quoteGitPatchPath('quo"te.txt')).toBe('"quo\\"te.txt"');
      expect(quoteGitPatchPath("back\\slash.txt")).toBe('"back\\\\slash.txt"');
      expect(quoteGitPatchPath(`ring${BELL}.txt`)).toBe('"ring\\a.txt"');
    });

    it("writes the octal of a control character git has no name for", () => {
      expect(quoteGitPatchPath(`unit${UNIT_SEPARATOR}.txt`)).toBe('"unit\\037.txt"');
      expect(quoteGitPatchPath(`del${DELETE}.txt`)).toBe('"del\\177.txt"');
    });
  });

  describe("a name written into a header and read back out", () => {
    const names = [
      "src/app.ts",
      "with space.txt",
      "café/résumé.ts",
      "🚀.ts",
      "\uFEFFtab\tfile.txt",
      "tab\tfile.txt",
      "line\nfile.txt",
      "carriage\rfile.txt",
      'quo"te.txt',
      "back\\slash.txt",
      `ring${BELL}.txt`,
      `unit${UNIT_SEPARATOR}.txt`,
      `del${DELETE}.txt`,
      `every\t\n\r"\\${BELL}.txt`,
    ];

    it.each(names)("is the name that went in: %j", (name) => {
      const written = quoteGitPatchPath(name);
      expect(unquoteGitPatchPath(written)).toBe(name);
      // A parser that takes the quotes off itself, as the clients' one does, gets there too.
      const unwrapped = written.startsWith('"') ? written.slice(1, -1) : written;
      expect(unquoteGitPatchPath(unwrapped)).toBe(name);
    });

    it("carries the whole name past the first thing a header stops at", () => {
      const written = quoteGitPatchPath("tab\tfile.txt");

      // The bug this guards: a header line ends at a tab and splits on a space, so the name written
      // as itself would be read as `tab` and marked viewed under a path no host has.
      expect(written).not.toContain("\t");
      expect(written).not.toContain("\n");
      expect(unquoteGitPatchPath(written)).not.toBe("tab");
    });
  });

  describe("unquoteGitPatchPath", () => {
    it.each(['"\\357\\273\\277note.txt"', "\\357\\273\\277note.txt"])(
      "preserves an escaped U+FEFF at the start of a filename: %j",
      (token) => {
        expect(unquoteGitPatchPath(token)).toBe("\uFEFFnote.txt");
      },
    );

    it("leaves a token git saw no need to quote alone", () => {
      expect(unquoteGitPatchPath("src/app.ts")).toBe("src/app.ts");
      expect(unquoteGitPatchPath("with space.txt")).toBe("with space.txt");
      expect(unquoteGitPatchPath("")).toBe("");
      expect(unquoteGitPatchPath('"')).toBe('"');
    });

    it("reads the octal escapes a host with core.quotePath on writes", () => {
      expect(unquoteGitPatchPath('"caf\\303\\251/r\\303\\251sum\\303\\251.ts"')).toBe(
        "café/résumé.ts",
      );
      expect(unquoteGitPatchPath('"\\360\\237\\232\\200.ts"')).toBe("🚀.ts");
    });
  });

  describe("a name a parser handed back with its quotes already off", () => {
    it("is read for the escapes it still carries", () => {
      expect(unquoteGitPatchPath("tab\\tfile.txt")).toBe("tab\tfile.txt");
      expect(unquoteGitPatchPath("caf\\303\\251.ts")).toBe("café.ts");
    });

    it("reads an escape git would never write the way C reads it", () => {
      expect(unquoteGitPatchPath("odd\\zname.txt")).toBe("oddzname.txt");
      expect(unquoteGitPatchPath("trailing\\")).toBe("trailing\\");
      expect(unquoteGitPatchPath("short\\12.txt")).toBe("short12.txt");
    });
  });
});

describe("sourceControl", () => {
  // Ported from T3 Code (MIT), packages/shared/src/sourceControl.test.ts @ ab3a3cd1.

  describe("source control presentation", () => {
    it("uses merge request terminology for GitLab", () => {
      expect(getChangeRequestTerminologyForKind(SourceControlProviderKind.make("gitlab"))).toEqual({
        shortLabel: "MR",
        singular: "merge request",
      });
    });

    it("uses pull request terminology for GitHub-compatible providers", () => {
      expect(getChangeRequestTerminologyForKind(SourceControlProviderKind.make("github"))).toEqual({
        shortLabel: "PR",
        singular: "pull request",
      });
      expect(
        getChangeRequestTerminologyForKind(SourceControlProviderKind.make("azure-devops")),
      ).toEqual({
        shortLabel: "PR",
        singular: "pull request",
      });
      expect(
        getChangeRequestTerminologyForKind(SourceControlProviderKind.make("bitbucket")),
      ).toEqual({
        shortLabel: "PR",
        singular: "pull request",
      });
    });

    it("falls back to generic change request copy for unknown providers", () => {
      expect(
        resolveChangeRequestPresentation({
          kind: SourceControlProviderKind.make("unknown"),
          name: "forge",
          baseUrl: "",
        }),
      ).toEqual(
        expect.objectContaining({
          shortName: "change request",
          longName: "change request",
        }),
      );
    });
  });

  describe("detectSourceControlProviderFromRemoteUrl", () => {
    it("detects common source control hosts", () => {
      expect(detectSourceControlProviderFromRemoteUrl("git@github.com:owner/repo.git")?.kind).toBe(
        "github",
      );
      expect(
        detectSourceControlProviderFromRemoteUrl("https://gitlab.com/group/repo.git")?.kind,
      ).toBe("gitlab");
      expect(
        detectSourceControlProviderFromRemoteUrl("https://dev.azure.com/org/project/_git/repo")
          ?.kind,
      ).toBe("azure-devops");
      expect(
        detectSourceControlProviderFromRemoteUrl("git@bitbucket.org:workspace/repo.git")?.kind,
      ).toBe("bitbucket");
    });

    it("detects Forgejo and Gitea hosts while preserving HTTP origins", () => {
      for (const host of ["codeberg.org", "forgejo.example.test", "gitea.example.test"]) {
        expect(
          detectSourceControlProviderFromRemoteUrl(`http://${host}:3000/team/repo.git`),
        ).toEqual({
          kind: "forgejo",
          name: "Forgejo",
          baseUrl: `http://${host}:3000`,
        });
      }
      expect(getChangeRequestTerminologyForKind(SourceControlProviderKind.make("forgejo"))).toEqual(
        {
          shortLabel: "PR",
          singular: "pull request",
        },
      );
    });

    it("detects Azure DevOps SSH remotes", () => {
      // The default Azure DevOps SSH clone URL uses the ssh.dev.azure.com host.
      expect(
        detectSourceControlProviderFromRemoteUrl("git@ssh.dev.azure.com:v3/org/project/repo")?.kind,
      ).toBe("azure-devops");
      expect(
        detectSourceControlProviderFromRemoteUrl(
          "ssh://git@ssh.dev.azure.com:22/v3/org/project/repo",
        )?.kind,
      ).toBe("azure-devops");
      // Legacy visualstudio.com SSH host stays classified too.
      expect(
        detectSourceControlProviderFromRemoteUrl("git@vs-ssh.visualstudio.com:v3/org/project/repo")
          ?.kind,
      ).toBe("azure-devops");
    });

    it("preserves ports while classifying by hostname", () => {
      expect(
        detectSourceControlProviderFromRemoteUrl("https://gitlab.com:8443/group/repo.git"),
      ).toEqual({
        kind: "gitlab",
        name: "GitLab",
        baseUrl: "https://gitlab.com:8443",
      });
      expect(
        detectSourceControlProviderFromRemoteUrl(
          "https://self-hosted.example.test:8443/group/repo.git",
        ),
      ).toEqual({
        kind: "unknown",
        name: "self-hosted.example.test:8443",
        baseUrl: "https://self-hosted.example.test:8443",
      });
    });

    it("does not reuse SSH ports for HTTPS provider URLs", () => {
      expect(
        detectSourceControlProviderFromRemoteUrl("ssh://git@gitlab.example.test:24/group/repo.git"),
      ).toEqual({
        kind: "gitlab",
        name: "GitLab Self-Hosted",
        baseUrl: "https://gitlab.example.test",
      });
      expect(
        detectSourceControlProviderFromRemoteUrl("ssh://git@code.example.test:24/team/project.git"),
      ).toEqual({
        kind: "unknown",
        name: "code.example.test",
        baseUrl: "https://code.example.test",
      });
    });

    it("matches self-hosted providers by complete DNS labels", () => {
      expect(
        detectSourceControlProviderFromRemoteUrl("https://github.example.com/owner/repo.git")?.kind,
      ).toBe("github");
      expect(
        detectSourceControlProviderFromRemoteUrl("https://gitlab.example.com/group/repo.git")?.kind,
      ).toBe("gitlab");
      expect(
        detectSourceControlProviderFromRemoteUrl("https://bitbucket.example.com/workspace/repo.git")
          ?.kind,
      ).toBe("bitbucket");
    });

    it("detects GitHub Enterprise Cloud data residency hosts on ghe.com", () => {
      expect(
        detectSourceControlProviderFromRemoteUrl("https://acme.ghe.com/owner/repo.git"),
      ).toEqual({
        kind: "github",
        name: "GitHub Self-Hosted",
        baseUrl: "https://acme.ghe.com",
      });
      expect(
        detectSourceControlProviderFromRemoteUrl("git@acme.ghe.com:owner/repo.git")?.kind,
      ).toBe("github");
      expect(detectSourceControlProviderFromRemoteUrl("https://ghe.com/owner/repo.git")?.kind).toBe(
        "unknown",
      );
    });

    it("does not match provider names embedded in unrelated DNS labels", () => {
      expect(
        detectSourceControlProviderFromRemoteUrl("https://notgithub.example.com/owner/repo.git")
          ?.kind,
      ).toBe("unknown");
      expect(
        detectSourceControlProviderFromRemoteUrl("https://notgitlab.example.com/group/repo.git")
          ?.kind,
      ).toBe("unknown");
      expect(
        detectSourceControlProviderFromRemoteUrl(
          "https://notbitbucket.example.com/workspace/repo.git",
        )?.kind,
      ).toBe("unknown");
    });

    it("detects SSH remotes with non-git SSH users (e.g. gitlab@, deploy@)", () => {
      expect(
        detectSourceControlProviderFromRemoteUrl("gitlab@gitlab.example.com:group/project.git")
          ?.kind,
      ).toBe("gitlab");
      expect(
        detectSourceControlProviderFromRemoteUrl("gitlab@gitlab.example.com:group/project.git")
          ?.baseUrl,
      ).toBe("https://gitlab.example.com");
      expect(
        detectSourceControlProviderFromRemoteUrl("deploy@github.com:owner/repo.git")?.kind,
      ).toBe("github");
      expect(
        detectSourceControlProviderFromRemoteUrl("git@bitbucket.org:workspace/repo.git")?.kind,
      ).toBe("bitbucket");
    });

    it("detects SCP remotes without a user, which git accepts as [user@]host:path", () => {
      // ~/.ssh/config supplies the user; normalizeGitRemoteUrl keys these like git@host:path.
      expect(detectSourceControlProviderFromRemoteUrl("github.com:owner/repo.git")).toEqual(
        detectSourceControlProviderFromRemoteUrl("git@github.com:owner/repo.git"),
      );
      expect(
        detectSourceControlProviderFromRemoteUrl("gitlab.com:group/sub/project.git")?.kind,
      ).toBe("gitlab");
      expect(detectSourceControlProviderFromRemoteUrl("codeberg.org:owner/repo.git")?.kind).toBe(
        "forgejo",
      );
      expect(
        detectSourceControlProviderFromRemoteUrl("bitbucket.org:workspace/repo.git")?.kind,
      ).toBe("bitbucket");
      expect(detectSourceControlProviderFromRemoteUrl("code.example.com:team/repo.git")).toEqual({
        kind: "unknown",
        name: "code.example.com",
        baseUrl: "https://code.example.com",
      });
    });

    it("reads a Windows drive path as no remote host", () => {
      expect(detectSourceControlProviderFromRemoteUrl("C:/Users/me/repo")).toBeNull();
      expect(detectSourceControlProviderFromRemoteUrl("C:\\Users\\me\\repo")).toBeNull();
    });

    it("reads a remote-helper URL as no remote host", () => {
      // git takes `<transport>::<address>` as a remote helper before it considers [user@]host:path.
      expect(
        detectSourceControlProviderFromRemoteUrl("codecommit::us-east-1://my-repo"),
      ).toBeNull();
      expect(detectSourceControlProviderFromRemoteUrl("gcrypt::git@github.com:o/r.git")).toBeNull();
      expect(detectSourceControlProviderFromRemoteUrl("hg::https://github.com/o/r")).toBeNull();
      expect(
        detectSourceControlProviderFromRemoteUrl("persistent-https::https://github.com/o/r"),
      ).toBeNull();
    });
  });

  describe("isSshRemoteUrl", () => {
    it("recognises SCP-like SSH URLs with any SSH user prefix", () => {
      expect(isSshRemoteUrl("git@github.com:owner/repo.git")).toBe(true);
      expect(isSshRemoteUrl("gitlab@gitlab.example.com:group/project.git")).toBe(true);
      expect(isSshRemoteUrl("deploy@bitbucket.org:workspace/repo.git")).toBe(true);
    });

    it("recognises SCP-like SSH URLs without a user", () => {
      expect(isSshRemoteUrl("github.com:owner/repo.git")).toBe(true);
      expect(isSshRemoteUrl("work-alias:owner/repo.git")).toBe(true);
    });

    it("recognises ssh:// URLs with any case", () => {
      expect(isSshRemoteUrl("ssh://git@gitlab.example.com/group/project.git")).toBe(true);
      expect(isSshRemoteUrl("ssh://git@gitlab.example.com:22/group/project.git")).toBe(true);
      expect(isSshRemoteUrl("SSH://git@gitlab.example.com/group/project.git")).toBe(true);
      expect(isSshRemoteUrl("SsH://git@gitlab.example.com/group/project.git")).toBe(true);
    });

    it("returns false for HTTPS, local paths, and SCP-like paths without a colon", () => {
      expect(isSshRemoteUrl("https://gitlab.example.com/group/project.git")).toBe(false);
      expect(isSshRemoteUrl("/home/user/repos/project")).toBe(false);
      expect(isSshRemoteUrl("")).toBe(false);
      expect(isSshRemoteUrl("deploy@github.com/project/repo")).toBe(false);
      expect(isSshRemoteUrl("C:/Users/me/repo")).toBe(false);
      expect(isSshRemoteUrl("C:\\Users\\me\\repo")).toBe(false);
      expect(isSshRemoteUrl("git://github.com/owner/repo.git")).toBe(false);
    });

    it("returns false for remote-helper URLs", () => {
      expect(isSshRemoteUrl("codecommit::us-east-1://repo")).toBe(false);
      expect(isSshRemoteUrl("gcrypt::git@github.com:o/r.git")).toBe(false);
    });

    it.each([
      "git@github.com:owner/repo.git",
      "ssh://git@github.com/owner/repo.git",
      "github.com:owner/repo.git",
      "github-work:owner/repo.git",
    ])("reads %s as SSH", (remoteUrl) => {
      expect(isSshRemoteUrl(remoteUrl)).toBe(true);
    });

    it.each([
      "https://github.com/owner/repo.git",
      "C:/repos/repo",
      "/srv/git/repo.git",
      "./team:group/repo",
      "file:///srv/git/repo.git",
      "hg::owner/repo",
    ])("does not read %s as SSH", (remoteUrl) => {
      expect(isSshRemoteUrl(remoteUrl)).toBe(false);
    });

    it("detects the host of a `host:path` remote with no user", () => {
      expect(detectSourceControlProviderFromRemoteUrl("github.com:owner/repo.git")).toEqual({
        kind: "github",
        name: "GitHub",
        baseUrl: "https://github.com",
      });
      expect(detectSourceControlProviderFromRemoteUrl("gitlab.com:group/sub/project")?.kind).toBe(
        "gitlab",
      );
      expect(detectSourceControlProviderFromRemoteUrl("C:/repos/repo")).toBeNull();
    });
  });

  it("names an Azure DevOps repository by its own name, not its project path", () => {
    // `az repos pr list --repository` takes a name and detects the organisation and project from
    // the checkout; the recorded `org/project/_git/repo` path is refused, and the repository then
    // reads as unavailable on the page.
    const selector = sourceControlRepositorySelector({
      provider: "azure-devops",
      displayName: "contoso/payments/_git/checkout",
      owner: "contoso",
      name: "checkout",
    });
    expect(selector).toBe("checkout");
  });

  it("falls back to the path's last segment where an Azure identity has no name", () => {
    const selector = sourceControlRepositorySelector({
      provider: "azure-devops",
      displayName: "contoso/payments/_git/checkout",
    });
    expect(selector).toBe("checkout");
  });

  it("decodes an Azure DevOps repository name that the remote URL percent-encodes", () => {
    // A remote spells a space as `%20`, and `az repos pr list --repository` reads that literally.
    const selector = sourceControlRepositorySelector({
      provider: "azure-devops",
      displayName: "contoso/payments%20(eu)/_git/checkout%20(eu)",
      owner: "contoso",
      name: "checkout%20(eu)",
    });
    expect(selector).toBe("checkout (eu)");
  });

  it("keeps a GitLab identity's whole path, because a nested group is part of the name", () => {
    const selector = sourceControlRepositorySelector({
      provider: "gitlab",
      displayName: "group/subgroup/service",
      owner: "group",
      name: "service",
    });
    expect(selector).toBe("group/subgroup/service");
  });

  it("puts owner and name back together for an identity recorded before displayName", () => {
    const selector = sourceControlRepositorySelector({
      provider: "github",
      owner: "t3tools",
      name: "t3code",
    });
    expect(selector).toBe("t3tools/t3code");
  });

  it("names nothing for a project with no remote to name it by", () => {
    expect(sourceControlRepositorySelector(null)).toBeNull();
    expect(sourceControlRepositorySelector({ provider: "github" })).toBeNull();
  });
});
