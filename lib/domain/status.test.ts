import { describe, expect, it } from "vitest";
import { canConfirmRequirement, deriveRequirementStatus } from "./status";
import { EvidenceSpanSchema, RequirementCandidateSchema, SupportAssessmentSchema } from "./types";

const now = "2026-01-01T00:00:00.000Z";
function candidate(overrides: Record<string, unknown> = {}) {
  return RequirementCandidateSchema.parse({ id: "r1", projectId: "p1", analysisRunId: "run1", claimText: "A booking website", category: "Website", origin: "client", kind: "requirement", uncertaintyNotes: [], evidenceIds: ["e1"], assessmentId: "a1", reviewState: "unreviewed", status: "unclear", createdAt: now, updatedAt: now, ...overrides });
}
function evidence(overrides: Record<string, unknown> = {}) {
  return EvidenceSpanSchema.parse({ id: "e1", projectId: "p1", requirementId: "r1", messageId: "m1", sourceSpeaker: "Client", sourceIsClient: true, quoteText: "We need a booking website.", startOffset: 0, endOffset: 27, matchKind: "exact", similarity: 1, selected: true, humanConfirmed: false, createdAt: now, ...overrides });
}
function assessment(overrides: Record<string, unknown> = {}) {
  return SupportAssessmentSchema.parse({ id: "a1", projectId: "p1", requirementId: "r1", evidenceIds: ["e1"], label: "supported", explanation: "The quote directly requests this website.", modelVersion: "test-model", assessedAt: now, ...overrides });
}

describe("requirement confirmation gate", () => {
  it("requires explicit human approval after exact client evidence and supported L2", () => {
    expect(deriveRequirementStatus(candidate(), [evidence()], assessment())).toBe("needs_review");
    expect(canConfirmRequirement(candidate(), [evidence()], assessment())).toBe(true);
    expect(deriveRequirementStatus(candidate({ reviewState: "approved" }), [evidence()], assessment())).toBe("confirmed");
  });

  it("blocks fuzzy evidence until a human relinks it", () => {
    const probable = evidence({ matchKind: "fuzzy", similarity: 0.83 });
    expect(canConfirmRequirement(candidate(), [probable], assessment())).toBe(false);
    expect(deriveRequirementStatus(candidate({ reviewState: "approved" }), [probable], assessment())).toBe("unclear");
    const humanLinked = evidence({ matchKind: "fuzzy", similarity: 0.83, humanConfirmed: true });
    expect(canConfirmRequirement(candidate(), [humanLinked], assessment())).toBe(true);
  });

  it("blocks unsupported, incomplete, and non-client assessments", () => {
    expect(canConfirmRequirement(candidate(), [evidence()], assessment({ label: "unsupported" }))).toBe(false);
    expect(canConfirmRequirement(candidate(), [evidence()], assessment({ evidenceIds: [] }))).toBe(false);
    expect(canConfirmRequirement(candidate(), [evidence({ sourceIsClient: false })], assessment())).toBe(false);
    expect(deriveRequirementStatus(candidate({ origin: "ai-suggestion" }), [evidence()], assessment())).toBe("ai_suggestion");
  });

  it("keeps gaps and unresolved conflicts in their own states", () => {
    expect(deriveRequirementStatus(candidate({ kind: "missing", origin: "checklist" }), [], null)).toBe("missing");
    expect(deriveRequirementStatus(candidate({ kind: "conflict" }), [evidence(), evidence({ id: "e2", selected: true })], null)).toBe("conflict");
  });
});
