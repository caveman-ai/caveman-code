// Ported from T3 Code (MIT), apps/server/src/cli/authScopes.ts @ ab3a3cd1.
import { AuthGrantScope } from "@caveman-app/protocol";
import { Flag } from "effect/cli";

export const authScopesFlag = (defaults: ReadonlyArray<AuthGrantScope>) =>
  Flag.Literals("scope", AuthGrantScope.literals).pipe(
    Flag.withDescription(
      `Authorization scope to grant. Repeat for multiple scopes; replaces the default set: ${defaults.join(", ")}.`,
    ),
    Flag.atLeast(0),
    Flag.map((scopes) => [...new Set(scopes.length > 0 ? scopes : defaults)]),
  );
