import type { EvidenceSpan, RequirementCandidate, SupportAssessment } from "@/lib/domain/types";

export function canConfirmRequirement(
  candidate: RequirementCandidate,
  evidence: EvidenceSpan[],
  assessment: SupportAssessment | null,
): boolean {
  if (candidate.origin !== "client" || candidate.kind !== "requirement" || candidate.reviewState === "rejected") return false;
  const selected = evidence.filter((span) => span.selected);
  if (selected.length === 0 || selected.some((span) => !span.sourceIsClient || (span.matchKind === "fuzzy" && !span.humanConfirmed))) return false;
  return assessment?.label === "supported" && selected.every((span) => assessment.evidenceIds.includes(span.id));
}

export function deriveRequirementStatus(
  candidate: RequirementCandidate,
  evidence: EvidenceSpan[],
  assessment: SupportAssessment | null,
): RequirementCandidate["status"] {
  if (candidate.reviewState === "rejected") return "rejected";
  if (candidate.kind === "missing") return "missing";
  if (candidate.kind === "conflict") return evidence.filter((span) => span.selected).length >= 2 ? "conflict" : "unclear";
  if (candidate.origin !== "client" || evidence.length === 0) return "ai_suggestion";
  const selected = evidence.filter((span) => span.selected);
  if (selected.length === 0 || selected.some((span) => !span.sourceIsClient || (span.matchKind === "fuzzy" && !span.humanConfirmed))) return "unclear";
  if (assessment?.label !== "supported" || !selected.every((span) => assessment.evidenceIds.includes(span.id))) return "unclear";
  if (candidate.reviewState !== "approved") return "needs_review";
  return "confirmed";
}

export function isConfirmableStatus(status: RequirementCandidate["status"]): boolean {
  return status === "needs_review" || status === "confirmed";
}
