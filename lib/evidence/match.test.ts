import { describe, expect, it } from "vitest";
import { locateEvidence, normalizeQuote } from "./match";
import type { SourceMessage } from "@/lib/domain/types";

function message(id: string, sequence: number, originalText: string): SourceMessage {
  return { id, projectId: "p1", sequence, speaker: "Client", originalText, contentHash: "a".repeat(64), createdAt: "2026-01-01T00:00:00.000Z" };
}

describe("source evidence matching", () => {
  it("matches normalized punctuation and spacing while returning original offsets", () => {
    const source = message("m1", 1, "Client: We need a two-step checkout — with email confirmation.");
    const match = locateEvidence("we need a two step checkout with email confirmation", [source])[0];
    expect(match?.matchKind).toBe("exact");
    expect(source.originalText.slice(match!.startOffset, match!.endOffset)).toBe(match?.quoteText);
    expect(match?.quoteText).toBe("We need a two-step checkout — with email confirmation");
    expect(normalizeQuote("A—B")).toBe("a b");
  });

  it("prefers the requested message for an exact quote", () => {
    const first = message("m1", 1, "We need a client booking portal.");
    const second = message("m2", 2, "We need a client booking portal for memberships.");
    expect(locateEvidence("We need a client booking portal", [first, second], "m2")[0]?.messageId).toBe("m2");
  });

  it("returns fuzzy candidates as unselected and not human-confirmed", () => {
    const source = message("m1", 1, "We need checkout to send a confirmation email after customers pay.");
    const match = locateEvidence("We need checkout confirmation email", [source])[0];
    expect(match?.matchKind).toBe("fuzzy");
    expect(match?.selected).toBe(false);
    expect(match?.humanConfirmed).toBe(false);
  });

  it("returns no evidence when the quote is absent", () => {
    expect(locateEvidence("A phrase that never appears", [message("m1", 1, "Build a website for our studio.")])).toEqual([]);
  });
});
