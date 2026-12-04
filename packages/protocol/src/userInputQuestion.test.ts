// Ported from T3 Code (MIT), packages/contracts/src/userInputQuestion.test.ts @ ab3a3cd1.
import * as Schema from "effect/Schema";
import { describe, expect, it } from "vitest";

import { OrchestrationV2UserInputQuestion } from "./orchestrationV2.ts";
import { UserInputQuestion } from "./providerRuntime.ts";

const question = { id: "editor", header: "Message", question: "Edit message", options: [] };

describe("initial user input answers", () => {
  it("keeps existing question payloads compatible and preserves exact initial text", () => {
    for (const schema of [UserInputQuestion, OrchestrationV2UserInputQuestion]) {
      const decode = Schema.decodeUnknownSync(schema);
      expect(decode(question).initialAnswer).toBeUndefined();
      for (const initialAnswer of [
        "",
        "  fix(server): keep whitespace\n\n",
        "detail\n".repeat(500),
      ]) {
        expect(decode({ ...question, initialAnswer }).initialAnswer).toBe(initialAnswer);
      }
    }
  });
});
