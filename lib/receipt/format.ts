import { deriveRequirementStatus } from "@/lib/domain/status";
import { evaluateProjectChecklist } from "@/lib/domain/checklist";
import type { ProjectBundle, RequirementCandidate } from "@/lib/domain/types";

type ReceiptStatus = RequirementCandidate["status"];

function safeInline(value: string): string {
  return value.replace(/\s+/gu, " ").trim().replace(/[\\`*_{}\[\]()#+.!|>~-]/gu, "\\$&");
}

function statusLabel(status: ReceiptStatus): string {
  return ({ confirmed: "Confirmed", needs_review: "Needs review", unclear: "Unclear", missing: "Missing", conflict: "Conflict", ai_suggestion: "AI suggestion", rejected: "Rejected" })[status];
}

function renderCandidate(candidate: RequirementCandidate, status: ReceiptStatus, bundle: ProjectBundle): string {
  const evidenceById = new Map(bundle.evidence.map((span) => [span.id, span]));
  const sourceById = new Map(bundle.messages.map((message) => [message.id, message]));
  const assessment = candidate.assessmentId ? bundle.assessments.find((item) => item.id === candidate.assessmentId) : null;
  const lines = [`- **${safeInline(candidate.claimText)}** — ${statusLabel(status)}`];
  if (candidate.approvedBy && status === "confirmed") {
    lines.push(`  - Approved by: ${safeInline(candidate.approvedBy)}${candidate.approvedAt ? ` (${new Date(candidate.approvedAt).toLocaleDateString()})` : ""}`);
  } else if (candidate.reviewerName) {
    lines.push(`  - Reviewer: ${safeInline(candidate.reviewerName)}`);
  }
  if (assessment) lines.push(`  - L2 ${safeInline(assessment.label)}: ${safeInline(assessment.explanation)}`);
  for (const evidenceId of candidate.evidenceIds) {
    const span = evidenceById.get(evidenceId);
    if (!span) continue;
    const message = sourceById.get(span.messageId);
    const match = span.matchKind === "fuzzy" ? (span.humanConfirmed ? "fuzzy, human linked" : "probable match") : "exact";
    lines.push(`  - Source: ${safeInline(span.sourceSpeaker)}, message ${message?.sequence ?? "?"} (${match}) — “${safeInline(span.quoteText)}”`);
  }
  const reviews = bundle.reviews.filter((event) => event.requirementId === candidate.id);
  for (const event of reviews) {
    const actor = event.actorName ? ` by ${safeInline(event.actorName)}` : "";
    const detail = [event.editedText, event.note].filter(Boolean).map((item) => safeInline(item!)).join("; ");
    lines.push(`  - Review: ${safeInline(event.action)}${actor}${detail ? ` — ${detail}` : ""} (${new Date(event.reviewedAt).toLocaleDateString()})`);
  }
  if (candidate.uncertaintyNotes.length) lines.push(`  - Review note: ${candidate.uncertaintyNotes.map(safeInline).join("; ")}`);
  return lines.join("\n");
}

export function buildScopeReceiptMarkdown(bundle: ProjectBundle): string {
  const assessmentById = new Map(bundle.assessments.map((assessment) => [assessment.id, assessment]));
  const candidates = bundle.candidates.map((candidate) => ({
    candidate,
    status: deriveRequirementStatus(candidate, bundle.evidence.filter((span) => candidate.evidenceIds.includes(span.id)), candidate.assessmentId ? assessmentById.get(candidate.assessmentId) ?? null : null),
  }));
  const group = (status: ReceiptStatus) => candidates.filter((item) => item.status === status && (status !== "ai_suggestion" || item.candidate.category !== "Dependency"));
  const dependencies = candidates.filter((item) => item.candidate.category === "Dependency" && item.status === "ai_suggestion");
  const section = (title: string, items: Array<{ candidate: RequirementCandidate; status: ReceiptStatus }>) => `## ${title}\n${items.length ? items.map(({ candidate, status }) => renderCandidate(candidate, status, bundle)).join("\n") : "- None in the current analysis."}`;
  const candidateById = new Map(bundle.candidates.map((candidate) => [candidate.id, candidate]));
  const evidenceById = new Map(bundle.evidence.map((span) => [span.id, span]));
  const sourceById = new Map(bundle.messages.map((message) => [message.id, message]));
  const questions = bundle.questions.length ? bundle.questions.map((question) => {
    const related = question.requirementId ? candidateById.get(question.requirementId) : undefined;
    const evidence = related?.evidenceIds.map((id) => evidenceById.get(id)).filter((span) => !!span) ?? [];
    const refs = evidence.map((span) => `message ${sourceById.get(span.messageId)?.sequence ?? "?"}`).join(", ");
    return `- ${safeInline(question.questionText)} (priority: ${question.priority})${related ? `\n  - Related item: ${safeInline(related.claimText)}${refs ? `; ${refs}` : ""}` : ""}`;
  }).join("\n") : "- None proposed.";
  const projectDate = new Date(bundle.project.createdAt).toLocaleDateString();
  const generatedDate = new Date().toISOString().slice(0, 10);
  const overview = bundle.project.receiptOverview.trim() || bundle.project.analysisSummary.trim() || "No overview has been analyzed yet.";
  const clientLines: string[] = [];
  if (bundle.project.clientName) clientLines.push(`- Client: ${safeInline(bundle.project.clientName)}`);
  if (bundle.project.clientEmail) clientLines.push(`- Client email: ${safeInline(bundle.project.clientEmail)}`);
  const demoTag = bundle.project.isDemo ? " (DEMO DATA)" : "";
  const checklistLines = evaluateProjectChecklist(bundle).map((slot) => {
    const tag = slot.status === "answered" ? "Answered" : slot.status === "unclear" ? "Unclear" : "Missing";
    return `- [${tag}] **${safeInline(slot.label)}**${slot.matchedClaimText ? ` — ${safeInline(slot.matchedClaimText)}` : ` — Ask: ${safeInline(slot.question)}`}`;
  }).join("\n");
  return [
    `# Scope Receipt: ${safeInline(bundle.project.title)}${demoTag}`,
    "",
    "## Project information",
    `- Type: ${safeInline(bundle.project.type)}`,
    ...clientLines,
    `- Created: ${projectDate}`,
    `- Document version: v${bundle.project.version ?? 1} (generated ${generatedDate})`,
    `- Source messages: ${bundle.messages.length}`,
    `- Current analysis: ${bundle.project.analysisRunId ? "available" : "not run"}`,
    "",
    "## Project overview",
    safeInline(overview),
    "",
    `## Project checklist (${safeInline(bundle.project.type)})`,
    checklistLines,
    "",
    section("Confirmed requirements", group("confirmed")),
    "",
    section("Needs review", group("needs_review")),
    "",
    section("Unclear requirements", group("unclear")),
    "",
    section("Missing information", group("missing")),
    "",
    section("Conflicting instructions", group("conflict")),
    "",
    section("Possible dependencies (unconfirmed)", dependencies),
    "",
    section("AI suggestions (unconfirmed)", group("ai_suggestion")),
    "",
    "## Deliverable ideas (suggestions)",
    bundle.project.deliverableDrafts.length ? bundle.project.deliverableDrafts.map((item) => `- ${safeInline(item)}`).join("\n") : "- None proposed.",
    "",
    "## Clarification questions",
    questions,
    "",
    section("Rejected and excluded from active scope", group("rejected")),
    "",
    "---",
    "Confirmed status requires client-origin evidence, a supported L2 assessment, and explicit human review approval. AI suggestions remain separate from approved scope. This Scope Receipt is not a signed legal contract.",
  ].join("\n");
}
