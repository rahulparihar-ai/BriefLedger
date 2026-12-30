import { describe, expect, it } from "vitest";
import { buildScopeReceiptMarkdown } from "./format";
import type { ProjectBundle } from "@/lib/domain/types";

const now = "2026-01-01T00:00:00.000Z";
const bundle: ProjectBundle = {
  project: { id: "p1", title: "Studio website", type: "Website", clientName: "Studio Co", clientEmail: "hello@studio.example", teamId: null, ownerId: null, isDemo: false, version: 1, createdAt: now, updatedAt: now, lastOpenedAt: now, sourceText: "Client: Build a booking website.", analysisRunId: "run1", analysisSummary: "A booking site.", receiptOverview: "" as string, deliverableDrafts: ["Booking flow"] },
  messages: [{ id: "m1", projectId: "p1", sequence: 1, speaker: "Client", originalText: "Client: Build a booking website.", contentHash: "a".repeat(64), createdAt: now }],
  candidates: [
    { id: "r1", projectId: "p1", analysisRunId: "run1", claimText: "Build a booking website", category: "Website", origin: "client", kind: "requirement", uncertaintyNotes: [], evidenceIds: ["e1"], assessmentId: "a1", reviewState: "approved", status: "confirmed", reviewerId: null, reviewerName: "Reviewer", updatedBy: "Reviewer", approvedBy: "Reviewer", approvedAt: now, version: 1, createdAt: now, updatedAt: now },
    { id: "r2", projectId: "p1", analysisRunId: "run1", claimText: "Offer a payment option", category: "Dependency", origin: "ai-suggestion", kind: "suggestion", uncertaintyNotes: ["Needs confirmation"], evidenceIds: [], assessmentId: null, reviewState: "unreviewed", status: "ai_suggestion", reviewerId: null, reviewerName: null, updatedBy: null, approvedBy: null, approvedAt: null, version: 1, createdAt: now, updatedAt: now },
    { id: "r3", projectId: "p1", analysisRunId: "run1", claimText: "Old draft", category: "Website", origin: "client", kind: "requirement", uncertaintyNotes: [], evidenceIds: ["e1"], assessmentId: "a1", reviewState: "rejected", status: "rejected", reviewerId: null, reviewerName: null, updatedBy: null, approvedBy: null, approvedAt: null, version: 1, createdAt: now, updatedAt: now },
  ],
  evidence: [{ id: "e1", projectId: "p1", requirementId: "r1", messageId: "m1", sourceSpeaker: "Client", sourceIsClient: true, quoteText: "Build a booking website", startOffset: 8, endOffset: 32, matchKind: "exact", similarity: 1, selected: true, humanConfirmed: false, createdAt: now }],
  assessments: [{ id: "a1", projectId: "p1", requirementId: "r1", evidenceIds: ["e1"], label: "supported", explanation: "Direct request.", modelVersion: "test", assessedAt: now }],
  reviews: [{ id: "v1", projectId: "p1", requirementId: "r1", action: "approve", actorId: null, actorName: "Reviewer", editedText: null, evidenceId: null, note: null, reviewedAt: now }],
  questions: [{ id: "q1", projectId: "p1", analysisRunId: "run1", requirementId: "r1", questionText: "Which payment provider?", priority: "medium", answeredAt: null, createdAt: now }],
};

describe("Scope Receipt Markdown", () => {
  it("includes project details, supporting source, review state, questions, dependencies, and rejected appendix", () => {
    const receipt = buildScopeReceiptMarkdown(bundle);
    expect(receipt).toContain("## Project information");
    expect(receipt).toContain("## Confirmed requirements");
    expect(receipt).toContain("Approved by: Reviewer");
    expect(receipt).toContain("not a signed legal contract");
    expect(receipt).toContain("Client, message 1 (exact)");
    expect(receipt).toContain("## Possible dependencies (unconfirmed)");
    expect(receipt).toContain("Offer a payment option");
    expect(receipt).toContain("## Clarification questions");
    expect(receipt).toContain("Related item: Build a booking website");
    expect(receipt).toContain("## Rejected and excluded from active scope");
    expect(receipt).toContain("Old draft");
  });

  it("escapes model or user markup in exported content", () => {
    const receipt = buildScopeReceiptMarkdown({ ...bundle, project: { ...bundle.project, title: "# Broken heading" } });
    expect(receipt).toContain("\\# Broken heading");
  });
});
