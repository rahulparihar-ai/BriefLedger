import { describe, expect, it } from "vitest";
import type { EvidenceSpan, SourceMessage } from "@/lib/domain/types";
import { quoteContext, verifyEvidenceSpans } from "./verify";

const message = { id: "m1", projectId: "p1", speaker: "Client", originalText: "We do not need online payments." } as SourceMessage;
const span = { projectId: "p1", messageId: "m1", startOffset: 0, endOffset: 9, quoteText: "We do not", selected: true, sourceIsClient: true, humanConfirmed: true } as EvidenceSpan;
const check = (change: Partial<EvidenceSpan>, source = message) => verifyEvidenceSpans([{ ...span, ...change }], [source])[0].selected;

describe("stored evidence verification", () => {
  it("keeps a span that matches its source", () => expect(check({})).toBe(true));
  it("rejects altered quotes, offsets, message, project or speaker", () => {
    expect(check({ quoteText: "We do need" })).toBe(false);
    expect(check({ startOffset: 3 })).toBe(false);
    expect(check({ messageId: "other" })).toBe(false);
    expect(check({ projectId: "p2" })).toBe(false);
    expect(check({}, { ...message, speaker: "Developer" })).toBe(false);
  });
  it("keeps the negation around a cropped quote", () => {
    expect(quoteContext(message.originalText, "need online payments")).toContain("do not need");
  });
});
