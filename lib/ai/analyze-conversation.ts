import "server-only";
import { AnalysisResponseSchema, RequirementCandidateSchema, EvidenceSpanSchema, SupportAssessmentSchema, ClarificationQuestionSchema, type AnalysisRequest, type AnalysisResponse, type EvidenceSpan, type RequirementCandidate, type SourceMessage, type SupportAssessment } from "@/lib/domain/types";
import { deriveRequirementStatus } from "@/lib/domain/status";
import { createId } from "@/lib/conversation/segment";
import { locateEvidence } from "@/lib/evidence/match";
import { isClientSpeaker, quoteContext } from "@/lib/evidence/verify";
import { redactPersonalData, restoreModelQuote, type Redaction } from "@/lib/privacy/redact";
import { assessSupport, extractConversation } from "@/lib/ai/gemini";

type Draft = { candidate: RequirementCandidate; evidence: EvidenceSpan[]; assessment: SupportAssessment | null };

function quoteMatches(quote: string, preferredMessageId: string, messages: SourceMessage[], redactionsByMessage: Map<string, Redaction[]>): ReturnType<typeof locateEvidence> {
  if (!quote.trim()) return [];
  const exact: ReturnType<typeof locateEvidence> = [];
  const fuzzy: ReturnType<typeof locateEvidence> = [];
  const ordered = [...messages].sort((left, right) => {
    if (left.id === preferredMessageId) return -1;
    if (right.id === preferredMessageId) return 1;
    return left.sequence - right.sequence;
  });
  for (const message of ordered) {
    const restored = restoreModelQuote(quote, redactionsByMessage.get(message.id) ?? []);
    const matches = locateEvidence(restored, [message], message.id);
    if (matches[0]?.matchKind === "exact") exact.push(...matches);
    else fuzzy.push(...matches);
  }
  if (exact.length) return [exact[0]];
  fuzzy.sort((left, right) => right.similarity - left.similarity || left.startOffset - right.startOffset);
  const unique: ReturnType<typeof locateEvidence> = [];
  for (const match of fuzzy) {
    if (unique.some((item) => item.messageId === match.messageId && Math.abs(item.startOffset - match.startOffset) < 4)) continue;
    unique.push(match);
    if (unique.length === 3) break;
  }
  return unique;
}

function makeEvidence(projectId: string, requirementId: string, matches: ReturnType<typeof locateEvidence>, messages: SourceMessage[], now: string): EvidenceSpan[] {
  const sourceById = new Map(messages.map((message) => [message.id, message]));
  return matches.map((match) => {
    const source = sourceById.get(match.messageId);
    return EvidenceSpanSchema.parse({
      id: createId(), projectId, requirementId, messageId: match.messageId,
      sourceSpeaker: source?.speaker ?? "Unknown", sourceIsClient: !!source && isClientSpeaker(source.speaker),
      quoteText: match.quoteText, startOffset: match.startOffset, endOffset: match.endOffset,
      matchKind: match.matchKind, similarity: match.similarity, selected: match.selected,
      humanConfirmed: match.humanConfirmed, createdAt: now,
    });
  });
}

function makeCandidate(input: {
  projectId: string;
  analysisRunId: string;
  claimText: string;
  category: string;
  origin: RequirementCandidate["origin"];
  kind: RequirementCandidate["kind"];
  uncertaintyNotes: string[];
  evidenceIds: string[];
  assessmentId: string | null;
  status: RequirementCandidate["status"];
  now: string;
}): RequirementCandidate {
  return RequirementCandidateSchema.parse({
    id: createId(), projectId: input.projectId, analysisRunId: input.analysisRunId,
    claimText: input.claimText.trim(), category: input.category.trim() || "Other",
    origin: input.origin, kind: input.kind, uncertaintyNotes: input.uncertaintyNotes.slice(0, 12),
    evidenceIds: input.evidenceIds, assessmentId: input.assessmentId, reviewState: "unreviewed",
    status: input.status, createdAt: input.now, updatedAt: input.now,
  });
}

function makeAssessment(projectId: string, requirementId: string, evidenceIds: string[], label: SupportAssessment["label"], explanation: string, modelVersion: string, now: string): SupportAssessment {
  return SupportAssessmentSchema.parse({ id: createId(), projectId, requirementId, evidenceIds, label, explanation, modelVersion, assessedAt: now });
}

export async function analyzeConversation(request: AnalysisRequest): Promise<AnalysisResponse> {
  const messages: SourceMessage[] = request.messages.map((message) => ({
    ...message,
    projectId: request.projectId,
    originalText: message.text,
    contentHash: "0".repeat(64),
    createdAt: new Date().toISOString(),
  }));
  const redactionsByMessage = new Map<string, Redaction[]>();
  const maskedMessages = messages.map((message) => {
    const redacted = redactPersonalData(message.originalText);
    redactionsByMessage.set(message.id, redacted.redactions);
    return { id: message.id, sequence: message.sequence, speaker: message.speaker, text: redacted.text };
  });
  const extracted = await extractConversation({ projectType: request.projectType, messages: maskedMessages });
  const now = new Date().toISOString();
  const analysisRunId = createId();
  const drafts: Draft[] = [];
  const baseCandidateIds: string[] = [];
  const supportTasks: Array<{ requirementIndex: number; claimText: string; statements: string[]; contexts: string[]; draftIndex: number; evidenceIds: string[] }> = [];

  for (const [index, proposal] of extracted.output.requirements.entries()) {
    if (drafts.length >= 180) break;
    const matches = proposal.sourceEvidence.flatMap((item) => quoteMatches(item.quote, item.messageId, messages, redactionsByMessage)).filter((match, matchIndex, all) => all.findIndex((other) => other.messageId === match.messageId && other.startOffset === match.startOffset) === matchIndex).slice(0, 5);
    const id = createId();
    const evidence = makeEvidence(request.projectId, id, matches, messages, now);
    const hasClientEvidence = evidence.some((span) => span.sourceIsClient);
    const origin: RequirementCandidate["origin"] = hasClientEvidence ? "client" : "ai-suggestion";
    const candidate = makeCandidate({
      projectId: request.projectId, analysisRunId, claimText: proposal.claimText, category: proposal.category,
      origin, kind: "requirement", uncertaintyNotes: proposal.uncertaintyNotes,
      evidenceIds: evidence.map((span) => span.id), assessmentId: null, status: "unclear", now,
    });
    // Keep the ID allocated before constructing evidence and candidate consistent.
    const consistentEvidence = evidence.map((span) => ({ ...span, requirementId: candidate.id }));
    candidate.evidenceIds = consistentEvidence.map((span) => span.id);
    baseCandidateIds[index] = candidate.id;
    const draftIndex = drafts.length;
    let assessment: SupportAssessment | null = null;
    const selectedExact = consistentEvidence.filter((span) => span.selected && span.matchKind === "exact" && span.sourceIsClient);
    if (selectedExact.length) {
      supportTasks.push({ requirementIndex: supportTasks.length, claimText: candidate.claimText, statements: selectedExact.map((span) => redactPersonalData(span.quoteText).text), contexts: selectedExact.map((span) => quoteContext(maskedMessages.find((message) => message.id === span.messageId)?.text ?? "", redactPersonalData(span.quoteText).text)), draftIndex, evidenceIds: selectedExact.map((span) => span.id) });
    } else if (hasClientEvidence && consistentEvidence.length) {
      assessment = makeAssessment(request.projectId, candidate.id, [], "uncertain", "A probable source match needs human confirmation before its claim can be assessed.", extracted.modelVersion, now);
    }
    candidate.assessmentId = assessment?.id ?? null;
    candidate.status = deriveRequirementStatus(candidate, consistentEvidence, assessment);
    drafts.push({ candidate, evidence: consistentEvidence, assessment });
  }

  if (supportTasks.length) {
    const support = await assessSupport(supportTasks.map(({ requirementIndex, claimText, statements, contexts }) => ({ requirementIndex, claimText, statements, contexts })));
    const results = new Map(support.output.assessments.map((item) => [item.requirementIndex, item]));
    for (const task of supportTasks) {
      const result = results.get(task.requirementIndex);
      const draft = drafts[task.draftIndex];
      if (!draft) continue;
      const assessment = makeAssessment(request.projectId, draft.candidate.id, task.evidenceIds, result?.label ?? "uncertain", result?.explanation ?? "No support assessment was returned for this item.", support.modelVersion, now);
      draft.assessment = assessment;
      draft.candidate.assessmentId = assessment.id;
      draft.candidate.status = deriveRequirementStatus(draft.candidate, draft.evidence, assessment);
    }
  }

  for (const proposal of extracted.output.missing) {
    if (drafts.length >= 200) break;
    const candidate = makeCandidate({ projectId: request.projectId, analysisRunId, claimText: proposal.detail, category: proposal.category, origin: "checklist", kind: "missing", uncertaintyNotes: ["No usable answer was found in the supplied conversation."], evidenceIds: [], assessmentId: null, status: "missing", now });
    drafts.push({ candidate, evidence: [], assessment: null });
  }

  for (const proposal of extracted.output.conflicts) {
    if (drafts.length >= 200) break;
    const candidateId = createId();
    const first = quoteMatches(proposal.firstQuote, proposal.firstMessageId, messages, redactionsByMessage);
    const second = quoteMatches(proposal.secondQuote, proposal.secondMessageId, messages, redactionsByMessage);
    const evidence = [...makeEvidence(request.projectId, candidateId, first.slice(0, 1), messages, now), ...makeEvidence(request.projectId, candidateId, second.slice(0, 1), messages, now)];
    const origin = evidence.length === 2 && evidence.every((span) => span.sourceIsClient) ? "client" : "ai-suggestion";
    const candidate = makeCandidate({ projectId: request.projectId, analysisRunId, claimText: proposal.summary, category: "Conflict", origin, kind: "conflict", uncertaintyNotes: ["Both instructions remain in the receipt until the client resolves them."], evidenceIds: evidence.map((span) => span.id), assessmentId: null, status: evidence.filter((span) => span.selected).length === 2 ? "conflict" : "unclear", now });
    evidence.forEach((span) => { span.requirementId = candidate.id; });
    drafts.push({ candidate, evidence, assessment: null });
  }

  for (const proposal of extracted.output.suggestions) {
    if (drafts.length >= 200) break;
    const candidate = makeCandidate({ projectId: request.projectId, analysisRunId, claimText: proposal.claimText, category: proposal.category, origin: "ai-suggestion", kind: "suggestion", uncertaintyNotes: [proposal.reason], evidenceIds: [], assessmentId: null, status: "ai_suggestion", now });
    drafts.push({ candidate, evidence: [], assessment: null });
  }

  for (const proposal of extracted.output.dependencies) {
    if (drafts.length >= 200) break;
    const id = createId();
    const matches = quoteMatches(proposal.sourceQuote, proposal.messageId, messages, redactionsByMessage);
    const evidence = makeEvidence(request.projectId, id, matches, messages, now).map((span) => ({ ...span, requirementId: id, selected: false }));
    const candidate = makeCandidate({ projectId: request.projectId, analysisRunId, claimText: `${proposal.claimText} depends on ${proposal.dependsOn}`.slice(0, 1_000), category: "Dependency", origin: "ai-suggestion", kind: "suggestion", uncertaintyNotes: [proposal.reason, "Dependency interpretation is a suggestion until a reviewer and client clarify it."], evidenceIds: evidence.map((span) => span.id), assessmentId: null, status: "ai_suggestion", now });
    evidence.forEach((span) => { span.requirementId = candidate.id; });
    drafts.push({ candidate, evidence, assessment: null });
  }

  const rawQuestions = extracted.output.questions.map((item) => ClarificationQuestionSchema.parse({
    id: createId(), projectId: request.projectId, analysisRunId,
    requirementId: baseCandidateIds[item.relatedRequirementIndex] ?? null,
    questionText: item.questionText, priority: item.priority, answeredAt: null, createdAt: now,
  }));
  for (const [index, gap] of extracted.output.missing.entries()) {
    if (!gap.question.trim() || rawQuestions.length >= 100) continue;
    const missingDraft = drafts.find((draft) => draft.candidate.kind === "missing" && draft.candidate.claimText === gap.detail);
    rawQuestions.push(ClarificationQuestionSchema.parse({ id: createId(), projectId: request.projectId, analysisRunId, requirementId: missingDraft?.candidate.id ?? null, questionText: gap.question, priority: index < 3 ? "high" : "medium", answeredAt: null, createdAt: now }));
  }

  // Deduplicate normalized identical clarification questions while keeping highest priority order.
  const seenQuestions = new Set<string>();
  const questions = rawQuestions.filter((q) => {
    const key = q.questionText.toLowerCase().replace(/[^a-z0-9\u0900-\u097f]+/gi, " ").trim();
    if (!key || seenQuestions.has(key)) return false;
    seenQuestions.add(key);
    return true;
  });

  return AnalysisResponseSchema.parse({
    projectId: request.projectId,
    analysisRunId,
    overview: extracted.output.overview,
    deliverables: extracted.output.deliverables,
    candidates: drafts,
    questions,
    modelVersion: extracted.modelVersion,
  });
}
