// Ported from T3 Code (MIT), packages/contracts/src/orchestrationDispatch.ts @ ab3a3cd1.
import * as Schema from "effect/Schema";

import { TrimmedNonEmptyString } from "./baseSchemas.ts";

/**
 * A command dispatch failure. `bootstrapThreadDisposition` tells a client whether the
 * thread a bootstrap turn would have created was removed or never created.
 */
export class OrchestrationDispatchCommandError extends Schema.TaggedError<OrchestrationDispatchCommandError>()(
  "OrchestrationDispatchCommandError",
  {
    message: TrimmedNonEmptyString,
    cause: Schema.optional(Schema.Defect()),
    bootstrapThreadDisposition: Schema.optional(Schema.Literals(["deleted", "not-created"])),
  },
) {}
