// Ported from T3 Code (MIT), packages/source-control-azure-devops/src/server/driver.ts @ 13aa882c22.
import { SourceControlProviderKind } from "@caveman-app/protocol";
import { defineSourceControlDriver } from "@caveman-app/source-control-core/server/driver";
import * as Effect from "effect/Effect";

import * as AzureDevOpsPullRequestProvider from "./AzureDevOpsPullRequestProvider.ts";
import * as AzureDevOpsSourceControlProvider from "./AzureDevOpsSourceControlProvider.ts";

export const driver = defineSourceControlDriver({
  kind: SourceControlProviderKind.make("azure-devops"),
  make: Effect.all({
    sourceControl: AzureDevOpsSourceControlProvider.make,
    discovery: Effect.succeed(AzureDevOpsSourceControlProvider.discovery),
    pullRequests: AzureDevOpsPullRequestProvider.make,
  }),
});
