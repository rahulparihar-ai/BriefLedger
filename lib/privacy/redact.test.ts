import { describe, expect, it } from "vitest";
import { redactPersonalData, restoreModelQuote } from "./redact";

describe("personal data masking", () => {
  it("masks emails and phone numbers and restores original evidence text", () => {
    const source = "Email client@example.com or call +1 (415) 555-2671 about launch.";
    const result = redactPersonalData(source);
    expect(result.text).not.toContain("client@example.com");
    expect(result.text).not.toContain("415");
    expect(restoreModelQuote(result.text, result.redactions)).toBe(source);
  });

  it("leaves non-personal short numeric references intact", () => {
    expect(redactPersonalData("Use ticket 12345 for the project.").text).toBe("Use ticket 12345 for the project.");
  });
});
