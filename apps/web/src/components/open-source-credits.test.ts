import { describe, expect, test } from "vitest";
import {
  NOTICES_URL,
  OPEN_SOURCE_CREDITS,
  OPEN_SOURCE_CREDITS_EVENT,
} from "./OpenSourceCredits.tsx";

describe("OpenSourceCredits", () => {
  test("credits core upstream foundations with valid HTTPS URLs and licenses", () => {
    const names = OPEN_SOURCE_CREDITS.map((c) => c.name);
    expect(names).toContain("T3 Code");
    expect(names).toContain("MonoCode");
    expect(names).toContain("Pi");
    for (const credit of OPEN_SOURCE_CREDITS) {
      expect(credit.url).toMatch(/^https:\/\//);
      expect(credit.license.length).toBeGreaterThan(0);
      expect(credit.note.length).toBeGreaterThan(0);
    }
    expect(NOTICES_URL).toMatch(/^https:\/\/github\.com\/caveman-ai\/caveman-code\//);
    expect(OPEN_SOURCE_CREDITS_EVENT).toBe("caveman:open-source-credits");
  });
});
