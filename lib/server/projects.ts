import "server-only";
import { randomUUID } from "node:crypto";
import { getDb } from "@/lib/server/db/sqlite";
import { logActivity, PermissionError, requireProjectRole, requireTeamRole } from "@/lib/server/permissions";
import { hashSourceText, segmentConversation } from "@/lib/conversation/segment";
import { canConfirmRequirement, deriveRequirementStatus } from "@/lib/domain/status";
import { isEmailVerified } from "@/lib/server/email-verification";
import { verifyEvidenceSpans } from "@/lib/evidence/verify";
import { buildDemoProjectBundle } from "@/lib/demo/sample-project";
import type {
  ActivityLog,
  AnalysisResponse,
  BackupPayload,
  ClarificationQuestion,
  CommunicationKind,
  CommunicationRecord,
  CommunicationStatus,
  EvidenceSpan,
  Project,
  ProjectBundle,
  ProjectMember,
  ProjectType,
  RequirementCandidate,
  ReviewEvent,
  ReviewRequest,
  SourceMessage,
  SupportAssessment,
  TeamRole,
  UserProfile,
} from "@/lib/domain/types";

export class ConflictError extends Error {
  status = 409;
  code = "conflict";
  latest?: unknown;
  constructor(message: string, latest?: unknown) {
    super(message);
    this.name = "ConflictError";
    this.latest = latest;
  }
}

type ProjectRow = {
  id: string; team_id: string | null; owner_id: string | null; title: string;
  client_name: string; client_email: string; type: ProjectType; is_demo: number;
  version: number; source_text: string; analysis_run_id: string | null;
  analysis_summary: string; receipt_overview: string; deliverable_drafts_json: string;
  created_at: string; updated_at: string; last_opened_at: string | null;
};

function rowToProject(row: ProjectRow): Project {
  let deliverables: string[] = [];
  try { deliverables = JSON.parse(row.deliverable_drafts_json || "[]"); } catch { deliverables = []; }
  return {
    id: row.id,
    title: row.title,
    type: row.type,
    clientName: row.client_name ?? "",
    clientEmail: row.client_email ?? "",
    teamId: row.team_id,
    ownerId: row.owner_id,
    isDemo: !!row.is_demo,
    version: row.version || 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastOpenedAt: row.last_opened_at,
    sourceText: row.source_text ?? "",
    analysisRunId: row.analysis_run_id,
    analysisSummary: row.analysis_summary ?? "",
    receiptOverview: row.receipt_overview ?? "",
    deliverableDrafts: deliverables,
  };
}

export function listAccessibleProjects(userId: string): Array<Project & { role: TeamRole }> {
  const db = getDb();
  const rows = db.prepare(`
    SELECT DISTINCT p.*
    FROM projects p
    LEFT JOIN project_members pm ON pm.project_id = p.id AND pm.user_id = ?
    LEFT JOIN team_members tm ON tm.team_id = p.team_id AND tm.user_id = ?
    WHERE p.owner_id = ? OR pm.user_id IS NOT NULL OR tm.user_id IS NOT NULL
    ORDER BY p.updated_at DESC
  `).all(userId, userId, userId) as ProjectRow[];

  return rows.map((row) => {
    const project = rowToProject(row);
    let role: TeamRole = "VIEWER";
    if (project.ownerId === userId) role = "OWNER";
    else {
      const rank: Record<TeamRole, number> = { VIEWER: 1, EDITOR: 2, ADMIN: 3, OWNER: 4 };
      const pm = db.prepare("SELECT role FROM project_members WHERE project_id = ? AND user_id = ?").get(project.id, userId) as { role: TeamRole } | undefined;
      const tm = project.teamId
        ? (db.prepare("SELECT role FROM team_members WHERE team_id = ? AND user_id = ?").get(project.teamId, userId) as { role: TeamRole } | undefined)
        : undefined;
      const candidates: TeamRole[] = [];
      if (pm) candidates.push(pm.role);
      if (tm) candidates.push(tm.role);
      role = candidates.sort((a, b) => rank[b] - rank[a])[0] ?? "VIEWER";
    }
    return { ...project, role };
  });
}

export function getProjectBundleForUser(userId: string, projectId: string, touchOpened = false): ProjectBundle {
  const role = requireProjectRole(userId, projectId, "VIEWER");
  const db = getDb();
  if (touchOpened) {
    db.prepare("UPDATE projects SET last_opened_at = ? WHERE id = ?").run(new Date().toISOString(), projectId);
  }
  const projectRow = db.prepare("SELECT * FROM projects WHERE id = ?").get(projectId) as ProjectRow;
  const project = rowToProject(projectRow);

  const messages = (db.prepare("SELECT * FROM messages WHERE project_id = ? ORDER BY sequence ASC").all(projectId) as Array<{
    id: string; project_id: string; sequence: number; speaker: string; original_text: string; content_hash: string; created_at: string;
  }>).map((m): SourceMessage => ({
    id: m.id, projectId: m.project_id, sequence: m.sequence, speaker: m.speaker,
    originalText: m.original_text, contentHash: m.content_hash, createdAt: m.created_at,
  }));

  const reqRows = db.prepare("SELECT * FROM requirements WHERE project_id = ? AND analysis_run_id = ?").all(
    projectId, project.analysisRunId ?? "",
  ) as Array<{
    id: string; project_id: string; analysis_run_id: string; claim_text: string; category: string;
    origin: RequirementCandidate["origin"]; kind: RequirementCandidate["kind"];
    uncertainty_notes_json: string; evidence_ids_json: string; assessment_id: string | null;
    review_state: RequirementCandidate["reviewState"]; status: RequirementCandidate["status"];
    reviewer_id: string | null; reviewer_name: string | null; updated_by: string | null;
    approved_by: string | null; approved_at: string | null; version: number; created_at: string; updated_at: string;
  }>;

  const candidates: RequirementCandidate[] = reqRows.map((r) => ({
    id: r.id, projectId: r.project_id, analysisRunId: r.analysis_run_id, claimText: r.claim_text,
    category: r.category, origin: r.origin, kind: r.kind,
    uncertaintyNotes: JSON.parse(r.uncertainty_notes_json || "[]"),
    evidenceIds: JSON.parse(r.evidence_ids_json || "[]"),
    assessmentId: r.assessment_id, reviewState: r.review_state, status: r.status,
    reviewerId: r.reviewer_id, reviewerName: r.reviewer_name, updatedBy: r.updated_by,
    approvedBy: r.approved_by, approvedAt: r.approved_at, version: r.version || 1,
    createdAt: r.created_at, updatedAt: r.updated_at,
  }));

  const currentIds = new Set(candidates.map((c) => c.id));
  const rawEvidence = (db.prepare("SELECT * FROM evidence WHERE project_id = ?").all(projectId) as Array<{
    id: string; project_id: string; requirement_id: string; message_id: string;
    source_speaker: string; source_is_client: number; quote_text: string;
    start_offset: number; end_offset: number; match_kind: EvidenceSpan["matchKind"];
    similarity: number; selected: number; human_confirmed: number; created_at: string;
  }>).filter((e) => currentIds.has(e.requirement_id)).map((e): EvidenceSpan => ({
    id: e.id, projectId: e.project_id, requirementId: e.requirement_id, messageId: e.message_id,
    sourceSpeaker: e.source_speaker, sourceIsClient: !!e.source_is_client, quoteText: e.quote_text,
    startOffset: e.start_offset, endOffset: e.end_offset, matchKind: e.match_kind,
    similarity: e.similarity, selected: !!e.selected, humanConfirmed: !!e.human_confirmed, createdAt: e.created_at,
  }));

  const assessments: SupportAssessment[] = (db.prepare("SELECT * FROM assessments WHERE project_id = ?").all(projectId) as Array<{
    id: string; project_id: string; requirement_id: string; evidence_ids_json: string;
    label: SupportAssessment["label"]; explanation: string; model_version: string; assessed_at: string;
  }>).filter((a) => currentIds.has(a.requirement_id)).map((a) => ({
    id: a.id, projectId: a.project_id, requirementId: a.requirement_id,
    evidenceIds: JSON.parse(a.evidence_ids_json || "[]"),
    label: a.label, explanation: a.explanation, modelVersion: a.model_version, assessedAt: a.assessed_at,
  }));

  const reviews: ReviewEvent[] = (db.prepare("SELECT * FROM reviews WHERE project_id = ? ORDER BY reviewed_at ASC").all(projectId) as Array<{
    id: string; project_id: string; requirement_id: string; action: ReviewEvent["action"];
    actor_id: string | null; actor_name: string | null; edited_text: string | null;
    evidence_id: string | null; note: string | null; reviewed_at: string;
  }>).map((v) => ({
    id: v.id, projectId: v.project_id, requirementId: v.requirement_id, action: v.action,
    actorId: v.actor_id, actorName: v.actor_name, editedText: v.edited_text,
    evidenceId: v.evidence_id, note: v.note, reviewedAt: v.reviewed_at,
  }));

  const questions: ClarificationQuestion[] = (db.prepare("SELECT * FROM questions WHERE project_id = ? AND analysis_run_id = ?").all(
    projectId, project.analysisRunId ?? "",
  ) as Array<{
    id: string; project_id: string; analysis_run_id: string; requirement_id: string | null;
    question_text: string; priority: ClarificationQuestion["priority"]; answered_at: string | null; created_at: string;
  }>).map((q) => ({
    id: q.id, projectId: q.project_id, analysisRunId: q.analysis_run_id, requirementId: q.requirement_id,
    questionText: q.question_text, priority: q.priority, answeredAt: q.answered_at, createdAt: q.created_at,
  }));

  const communications = listProjectCommunicationsInternal(projectId);

  return {
    project,
    messages,
    candidates,
    evidence: verifyEvidenceSpans(rawEvidence, messages),
    assessments,
    reviews,
    questions,
    communications,
    role,
  };
}

export function listAccessibleBundles(userId: string): ProjectBundle[] {
  return listAccessibleProjects(userId).map((p) => getProjectBundleForUser(userId, p.id, false));
}

export function createServerProject(
  user: UserProfile,
  input: { title: string; type: ProjectType; clientName?: string; clientEmail?: string; teamId?: string | null },
): Project {
  const title = input.title.trim();
  if (!title || title.length > 80) throw new ConflictError("Project title must be 1–80 characters.");
  if (input.teamId) requireTeamRole(user.id, input.teamId, "EDITOR");

  const db = getDb();
  const id = randomUUID();
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO projects (
      id, team_id, owner_id, title, client_name, client_email, type, is_demo, version,
      source_text, analysis_run_id, analysis_summary, receipt_overview, deliverable_drafts_json,
      created_at, updated_at, last_opened_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, 1, '', NULL, '', '', '[]', ?, ?, ?)
  `).run(
    id, input.teamId ?? null, user.id, title, (input.clientName ?? "").trim(),
    (input.clientEmail ?? "").trim(), input.type, now, now, now,
  );
  logActivity({ teamId: input.teamId ?? null, projectId: id, actor: user, action: "project.created", targetType: "project", targetId: id, details: `Created project "${title}"` });
  return getProjectBundleForUser(user.id, id).project;
}

export function updateServerProject(
  user: UserProfile,
  projectId: string,
  input: { title: string; type: ProjectType; clientName?: string; clientEmail?: string; teamId?: string | null; expectedVersion?: number },
): Project {
  requireProjectRole(user.id, projectId, "EDITOR");
  const db = getDb();
  const currentRow = db.prepare("SELECT * FROM projects WHERE id = ?").get(projectId) as ProjectRow;
  if (input.expectedVersion !== undefined && currentRow.version !== input.expectedVersion) {
    throw new ConflictError("This project was updated elsewhere. Reload the latest version before saving.", rowToProject(currentRow));
  }
  const nextTeamId = input.teamId !== undefined ? input.teamId : currentRow.team_id;
  if (nextTeamId && nextTeamId !== currentRow.team_id) {
    requireProjectRole(user.id, projectId, "ADMIN");
    requireTeamRole(user.id, nextTeamId, "EDITOR");
  }
  const now = new Date().toISOString();
  const nextVersion = (currentRow.version || 1) + 1;
  db.prepare(`
    UPDATE projects
    SET title = ?, type = ?, client_name = ?, client_email = ?, team_id = ?, version = ?, updated_at = ?
    WHERE id = ?
  `).run(
    input.title.trim(), input.type,
    input.clientName !== undefined ? input.clientName.trim() : currentRow.client_name,
    input.clientEmail !== undefined ? input.clientEmail.trim() : currentRow.client_email,
    nextTeamId, nextVersion, now, projectId,
  );
  logActivity({ teamId: nextTeamId, projectId, actor: user, action: "project.updated", targetType: "project", targetId: projectId, details: `Updated details for "${input.title.trim()}" (v${nextVersion})` });
  return getProjectBundleForUser(user.id, projectId).project;
}

export function deleteServerProject(user: UserProfile, projectId: string): void {
  const role = requireProjectRole(user.id, projectId, "OWNER");
  if (role !== "OWNER") throw new PermissionError("Only the project owner can delete a project.", 403, "owner_required");
  const db = getDb();
  const row = db.prepare("SELECT title, team_id FROM projects WHERE id = ?").get(projectId) as { title: string; team_id: string | null };
  db.prepare("DELETE FROM projects WHERE id = ?").run(projectId);
  logActivity({ teamId: row.team_id, projectId, actor: user, action: "project.deleted", targetType: "project", targetId: projectId, details: `Deleted project "${row.title}"` });
}

export async function appendServerMessages(user: UserProfile, projectId: string, rawText: string): Promise<SourceMessage[]> {
  requireProjectRole(user.id, projectId, "EDITOR");
  if (rawText.length > 100_000) throw new ConflictError("Conversation is over the 100,000 character limit.");
  const db = getDb();
  const projectRow = db.prepare("SELECT * FROM projects WHERE id = ?").get(projectId) as ProjectRow;
  const countRow = db.prepare("SELECT COUNT(*) as count FROM messages WHERE project_id = ?").get(projectId) as { count: number };
  const segments = segmentConversation(rawText, projectId, Number(countRow.count) + 1);
  if (!segments.length) throw new ConflictError("Paste at least one non-empty client message.");
  if (Number(countRow.count) + segments.length > 200) throw new ConflictError("A project can hold up to 200 messages.");
  const additions: SourceMessage[] = await Promise.all(segments.map(async (seg) => ({
    ...seg,
    contentHash: await hashSourceText(seg.originalText),
  })));
  const now = new Date().toISOString();
  db.exec("BEGIN IMMEDIATE");
  try {
    const insert = db.prepare("INSERT INTO messages (id, project_id, sequence, speaker, original_text, content_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)");
    for (const msg of additions) insert.run(msg.id, msg.projectId, msg.sequence, msg.speaker, msg.originalText, msg.contentHash, msg.createdAt);
    const mergedText = projectRow.source_text ? `${projectRow.source_text}\n\n${rawText}` : rawText;
    db.prepare("UPDATE projects SET source_text = ?, version = version + 1, updated_at = ? WHERE id = ?").run(mergedText, now, projectId);
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
  logActivity({ teamId: projectRow.team_id, projectId, actor: user, action: "messages.appended", targetType: "project", targetId: projectId, details: `Added ${additions.length} immutable source message(s)` });
  return additions;
}

export function persistServerAnalysis(user: UserProfile, response: AnalysisResponse): void {
  requireProjectRole(user.id, response.projectId, "EDITOR");
  const db = getDb();
  const projectRow = db.prepare("SELECT team_id FROM projects WHERE id = ?").get(response.projectId) as { team_id: string | null };
  const now = new Date().toISOString();
  db.exec("BEGIN IMMEDIATE");
  try {
    db.prepare("UPDATE projects SET analysis_run_id = ?, analysis_summary = ?, deliverable_drafts_json = ?, version = version + 1, updated_at = ? WHERE id = ?").run(
      response.analysisRunId, response.overview, JSON.stringify(response.deliverables), now, response.projectId,
    );
    const insReq = db.prepare(`
      INSERT OR REPLACE INTO requirements (
        id, project_id, analysis_run_id, claim_text, category, origin, kind,
        uncertainty_notes_json, evidence_ids_json, assessment_id, review_state, status,
        reviewer_id, reviewer_name, updated_by, approved_by, approved_at, version, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const insEv = db.prepare(`
      INSERT OR REPLACE INTO evidence (
        id, project_id, requirement_id, message_id, source_speaker, source_is_client,
        quote_text, start_offset, end_offset, match_kind, similarity, selected, human_confirmed, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const insAs = db.prepare(`
      INSERT OR REPLACE INTO assessments (
        id, project_id, requirement_id, evidence_ids_json, label, explanation, model_version, assessed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const item of response.candidates) {
      const c = item.candidate;
      insReq.run(
        c.id, c.projectId, c.analysisRunId, c.claimText, c.category, c.origin, c.kind,
        JSON.stringify(c.uncertaintyNotes), JSON.stringify(c.evidenceIds), c.assessmentId,
        c.reviewState, c.status, c.reviewerId ?? null, c.reviewerName ?? null, user.name,
        c.approvedBy ?? null, c.approvedAt ?? null, 1, c.createdAt, c.updatedAt,
      );
      for (const e of item.evidence) {
        insEv.run(
          e.id, e.projectId, e.requirementId, e.messageId, e.sourceSpeaker, e.sourceIsClient ? 1 : 0,
          e.quoteText, e.startOffset, e.endOffset, e.matchKind, e.similarity, e.selected ? 1 : 0, e.humanConfirmed ? 1 : 0, e.createdAt,
        );
      }
      if (item.assessment) {
        const a = item.assessment;
        insAs.run(a.id, a.projectId, a.requirementId, JSON.stringify(a.evidenceIds), a.label, a.explanation, a.modelVersion, a.assessedAt);
      }
    }
    const insQ = db.prepare("INSERT OR REPLACE INTO questions (id, project_id, analysis_run_id, requirement_id, question_text, priority, answered_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
    for (const q of response.questions) {
      insQ.run(q.id, q.projectId, q.analysisRunId, q.requirementId, q.questionText, q.priority, q.answeredAt, q.createdAt);
    }
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
  logActivity({ teamId: projectRow.team_id, projectId: response.projectId, actor: user, action: "analysis.completed", targetType: "project", targetId: response.projectId, details: `Analyzed ${response.candidates.length} candidate(s) and ${response.questions.length} question(s)` });
}

export function recordServerReview(user: UserProfile, request: ReviewRequest): { candidate: RequirementCandidate; event: ReviewEvent } {
  requireProjectRole(user.id, request.projectId, "EDITOR");
  const bundle = getProjectBundleForUser(user.id, request.projectId, false);
  const existing = bundle.candidates.find((c) => c.id === request.requirementId);
  if (!existing) throw new PermissionError("Requirement not found in this project.", 404, "not_found");
  if (request.expectedUpdatedAt && existing.updatedAt !== request.expectedUpdatedAt) {
    throw new ConflictError("This requirement was updated by another user or tab. Reload before retrying.", existing);
  }

  const evidence = bundle.evidence.filter((s) => s.requirementId === existing.id);
  const assessment = bundle.assessments.find((a) => a.id === existing.assessmentId) ?? null;
  const now = new Date().toISOString();
  const db = getDb();

  let candidate: RequirementCandidate = { ...existing, updatedAt: now, updatedBy: user.name, version: (existing.version ?? 1) + 1 };
  let event: ReviewEvent;
  let extraAssessment: SupportAssessment | null = null;
  let evidenceUpdates: EvidenceSpan[] = [];

  if (request.action === "approve") {
    if (!canConfirmRequirement(existing, evidence, assessment)) {
      throw new ConflictError("This item cannot be confirmed. It needs client evidence, a supported L2 assessment, and a selected source span first.");
    }
    candidate = { ...candidate, reviewState: "approved", approvedBy: user.name, approvedAt: now };
    candidate.status = deriveRequirementStatus(candidate, evidence, assessment);
    event = { id: randomUUID(), projectId: request.projectId, requirementId: request.requirementId, action: "approve", actorId: user.id, actorName: user.name, editedText: null, evidenceId: null, note: null, reviewedAt: now };
  } else if (request.action === "reject") {
    candidate = { ...candidate, reviewState: "rejected", approvedBy: null, approvedAt: null };
    candidate.status = deriveRequirementStatus(candidate, evidence, assessment);
    event = { id: randomUUID(), projectId: request.projectId, requirementId: request.requirementId, action: "reject", actorId: user.id, actorName: user.name, editedText: null, evidenceId: null, note: request.note ?? "Rejected during human review.", reviewedAt: now };
  } else if (request.action === "reopen") {
    candidate = { ...candidate, reviewState: "unreviewed", approvedBy: null, approvedAt: null };
    candidate.status = deriveRequirementStatus(candidate, evidence, assessment);
    event = { id: randomUUID(), projectId: request.projectId, requirementId: request.requirementId, action: "reopen", actorId: user.id, actorName: user.name, editedText: null, evidenceId: null, note: "Reopened for human review.", reviewedAt: now };
  } else if (request.action === "edit") {
    extraAssessment = {
      id: randomUUID(), projectId: existing.projectId, requirementId: existing.id,
      evidenceIds: evidence.filter((s) => s.selected).map((s) => s.id),
      label: "uncertain", explanation: "The wording changed. Reassess this claim against its source before approval.",
      modelVersion: "human-edit-awaiting-reassessment", assessedAt: now,
    };
    candidate = { ...candidate, claimText: request.editedText, reviewState: "edited", assessmentId: extraAssessment.id, approvedBy: null, approvedAt: null };
    candidate.status = deriveRequirementStatus(candidate, evidence, extraAssessment);
    event = { id: randomUUID(), projectId: request.projectId, requirementId: request.requirementId, action: "edit", actorId: user.id, actorName: user.name, editedText: request.editedText, evidenceId: null, note: "Support must be reassessed after wording edit.", reviewedAt: now };
  } else if (request.action === "relink") {
    const target = evidence.find((s) => s.id === request.evidenceId);
    if (!target) throw new ConflictError("Choose an evidence span linked to this requirement.");
    evidenceUpdates = evidence.map((s) => ({ ...s, selected: s.id === target.id, humanConfirmed: s.id === target.id ? true : s.humanConfirmed }));
    extraAssessment = {
      id: randomUUID(), projectId: existing.projectId, requirementId: existing.id,
      evidenceIds: [target.id], label: "uncertain",
      explanation: "Evidence was relinked. Reassess support for the selected source before approval.",
      modelVersion: "human-relink-awaiting-reassessment", assessedAt: now,
    };
    candidate = { ...candidate, assessmentId: extraAssessment.id, reviewState: "unreviewed", approvedBy: null, approvedAt: null };
    candidate.status = deriveRequirementStatus(candidate, evidenceUpdates, extraAssessment);
    event = { id: randomUUID(), projectId: request.projectId, requirementId: request.requirementId, action: "relink", actorId: user.id, actorName: user.name, editedText: null, evidenceId: target.id, note: "Evidence changed; support needs reassessment.", reviewedAt: now };
  } else if (request.action === "assign") {
    candidate = { ...candidate, reviewerId: request.reviewerId, reviewerName: request.reviewerName };
    event = { id: randomUUID(), projectId: request.projectId, requirementId: request.requirementId, action: "assign", actorId: user.id, actorName: user.name, editedText: null, evidenceId: null, note: request.reviewerName ? `Assigned reviewer: ${request.reviewerName}` : "Unassigned reviewer", reviewedAt: now };
  } else {
    event = { id: randomUUID(), projectId: request.projectId, requirementId: request.requirementId, action: "note", actorId: user.id, actorName: user.name, editedText: null, evidenceId: null, note: request.note, reviewedAt: now };
  }

  db.exec("BEGIN IMMEDIATE");
  try {
    db.prepare(`
      UPDATE requirements
      SET claim_text = ?, assessment_id = ?, review_state = ?, status = ?,
          reviewer_id = ?, reviewer_name = ?, updated_by = ?, approved_by = ?, approved_at = ?,
          version = ?, updated_at = ?
      WHERE id = ?
    `).run(
      candidate.claimText, candidate.assessmentId, candidate.reviewState, candidate.status,
      candidate.reviewerId ?? null, candidate.reviewerName ?? null, candidate.updatedBy ?? user.name,
      candidate.approvedBy ?? null, candidate.approvedAt ?? null, candidate.version, candidate.updatedAt, candidate.id,
    );
    for (const span of evidenceUpdates) {
      db.prepare("UPDATE evidence SET selected = ?, human_confirmed = ? WHERE id = ?").run(span.selected ? 1 : 0, span.humanConfirmed ? 1 : 0, span.id);
    }
    if (extraAssessment) {
      db.prepare("INSERT INTO assessments (id, project_id, requirement_id, evidence_ids_json, label, explanation, model_version, assessed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").run(
        extraAssessment.id, extraAssessment.projectId, extraAssessment.requirementId, JSON.stringify(extraAssessment.evidenceIds),
        extraAssessment.label, extraAssessment.explanation, extraAssessment.modelVersion, extraAssessment.assessedAt,
      );
    }
    db.prepare("INSERT INTO reviews (id, project_id, requirement_id, actor_id, actor_name, action, edited_text, evidence_id, note, reviewed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").run(
      event.id, event.projectId, event.requirementId, event.actorId, event.actorName,
      event.action, event.editedText, event.evidenceId, event.note, event.reviewedAt,
    );
    db.prepare("UPDATE projects SET version = version + 1, updated_at = ? WHERE id = ?").run(now, request.projectId);
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }

  logActivity({ teamId: bundle.project.teamId, projectId: request.projectId, actor: user, action: `requirement.${request.action}`, targetType: "requirement", targetId: candidate.id, details: `${request.action} on "${candidate.claimText.slice(0, 80)}"` });
  return { candidate, event };
}

export function saveServerAssessment(
  user: UserProfile,
  input: { projectId: string; requirementId: string; claimText: string; evidenceIds: string[]; label: SupportAssessment["label"]; explanation: string; modelVersion: string },
): RequirementCandidate {
  requireProjectRole(user.id, input.projectId, "EDITOR");
  const bundle = getProjectBundleForUser(user.id, input.projectId, false);
  const current = bundle.candidates.find((c) => c.id === input.requirementId);
  if (!current) throw new PermissionError("Requirement not found.", 404, "not_found");
  const spans = bundle.evidence.filter((e) => e.requirementId === input.requirementId);
  const selectedIds = spans.filter((e) => e.selected).map((e) => e.id);
  const unchanged = current.claimText === input.claimText && selectedIds.length === input.evidenceIds.length && selectedIds.every((id) => input.evidenceIds.includes(id));
  if (!unchanged) throw new ConflictError("The requirement or its evidence changed during assessment. Reassess support.");

  const now = new Date().toISOString();
  const assessment: SupportAssessment = {
    id: randomUUID(), projectId: input.projectId, requirementId: input.requirementId,
    evidenceIds: input.evidenceIds, label: input.label, explanation: input.explanation,
    modelVersion: input.modelVersion, assessedAt: now,
  };
  const updated: RequirementCandidate = { ...current, assessmentId: assessment.id, updatedAt: now, updatedBy: user.name, version: (current.version ?? 1) + 1 };
  updated.status = deriveRequirementStatus(updated, spans, assessment);
  const db = getDb();
  db.exec("BEGIN IMMEDIATE");
  try {
    db.prepare("INSERT INTO assessments (id, project_id, requirement_id, evidence_ids_json, label, explanation, model_version, assessed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").run(
      assessment.id, assessment.projectId, assessment.requirementId, JSON.stringify(assessment.evidenceIds),
      assessment.label, assessment.explanation, assessment.modelVersion, assessment.assessedAt,
    );
    db.prepare("UPDATE requirements SET assessment_id = ?, status = ?, updated_by = ?, version = ?, updated_at = ? WHERE id = ?").run(
      updated.assessmentId, updated.status, updated.updatedBy, updated.version, updated.updatedAt, updated.id,
    );
    db.prepare("UPDATE projects SET version = version + 1, updated_at = ? WHERE id = ?").run(now, input.projectId);
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
  return updated;
}

export function saveServerReceiptEdits(
  user: UserProfile,
  input: { projectId: string; overview: string; questions: Array<{ id: string; questionText: string }> },
): void {
  requireProjectRole(user.id, input.projectId, "EDITOR");
  const db = getDb();
  const now = new Date().toISOString();
  const projectRow = db.prepare("SELECT team_id FROM projects WHERE id = ?").get(input.projectId) as { team_id: string | null };
  db.exec("BEGIN IMMEDIATE");
  try {
    db.prepare("UPDATE projects SET receipt_overview = ?, version = version + 1, updated_at = ? WHERE id = ?").run(input.overview, now, input.projectId);
    const updQ = db.prepare("UPDATE questions SET question_text = ? WHERE id = ? AND project_id = ?");
    for (const q of input.questions) updQ.run(q.questionText, q.id, input.projectId);
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
  logActivity({ teamId: projectRow.team_id, projectId: input.projectId, actor: user, action: "receipt.edited", targetType: "project", targetId: input.projectId, details: "Updated Scope Receipt overview and/or clarification questions" });
}

export function listProjectMembers(userId: string, projectId: string): ProjectMember[] {
  requireProjectRole(userId, projectId, "VIEWER");
  const rows = getDb().prepare(`
    SELECT pm.project_id, pm.user_id, u.email, u.name, pm.role, pm.added_at
    FROM project_members pm
    JOIN users u ON u.id = pm.user_id
    WHERE pm.project_id = ?
    ORDER BY pm.added_at ASC
  `).all(projectId) as Array<{ project_id: string; user_id: string; email: string; name: string; role: TeamRole; added_at: string }>;
  return rows.map((r) => ({ projectId: r.project_id, userId: r.user_id, email: r.email, name: r.name, role: r.role, addedAt: r.added_at }));
}

export function shareProjectWithEmail(user: UserProfile, projectId: string, email: string, role: TeamRole): ProjectMember {
  requireProjectRole(user.id, projectId, "ADMIN");
  if (role === "OWNER") throw new PermissionError("Cannot assign OWNER via sharing.", 400, "invalid_role");
  const db = getDb();
  const target = db.prepare("SELECT id, email, name FROM users WHERE email = ?").get(email.trim().toLowerCase()) as { id: string; email: string; name: string } | undefined;
  if (!target) throw new PermissionError("No BriefLedger account found with that email. Ask them to register first or invite them to a team.", 404, "user_not_found");
  if (!isEmailVerified(target.id)) throw new PermissionError("That account has not verified its email yet.", 403, "email_unverified");
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO project_members (project_id, user_id, role, added_by, added_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(project_id, user_id) DO UPDATE SET role = excluded.role, added_by = excluded.added_by
  `).run(projectId, target.id, role, user.id, now);
  logActivity({ projectId, actor: user, action: "project.shared", targetType: "project_member", targetId: target.id, details: `Shared with ${target.email} as ${role}` });
  return { projectId, userId: target.id, email: target.email, name: target.name, role, addedAt: now };
}

export function removeProjectMember(user: UserProfile, projectId: string, targetUserId: string): void {
  requireProjectRole(user.id, projectId, "ADMIN");
  getDb().prepare("DELETE FROM project_members WHERE project_id = ? AND user_id = ?").run(projectId, targetUserId);
  logActivity({ projectId, actor: user, action: "project.unshared", targetType: "project_member", targetId: targetUserId, details: "Removed project collaborator" });
}

function listProjectCommunicationsInternal(projectId: string): CommunicationRecord[] {
  const rows = getDb().prepare("SELECT * FROM communications WHERE project_id = ? ORDER BY created_at DESC").all(projectId) as Array<{
    id: string; project_id: string; created_by: string | null; actor_name: string;
    kind: CommunicationKind; recipient_email: string; subject: string; body: string;
    status: CommunicationStatus; idempotency_key: string | null; provider: string | null;
    provider_message_id: string | null; created_at: string; sent_at: string | null;
  }>;
  return rows.map((r) => ({
    id: r.id, projectId: r.project_id, createdBy: r.created_by, actorName: r.actor_name,
    kind: r.kind, recipientEmail: r.recipient_email, subject: r.subject, body: r.body,
    status: r.status, idempotencyKey: r.idempotency_key, provider: r.provider,
    providerMessageId: r.provider_message_id, createdAt: r.created_at, sentAt: r.sent_at,
  }));
}

export function listProjectCommunications(userId: string, projectId: string): CommunicationRecord[] {
  requireProjectRole(userId, projectId, "VIEWER");
  return listProjectCommunicationsInternal(projectId);
}

export function saveCommunicationRecord(
  user: UserProfile,
  input: {
    projectId: string;
    kind: CommunicationKind;
    recipientEmail: string;
    subject: string;
    body: string;
    status: CommunicationStatus;
    idempotencyKey?: string | null;
    provider?: string | null;
    providerMessageId?: string | null;
    sentAt?: string | null;
  },
): { record: CommunicationRecord; deduplicated: boolean } {
  requireProjectRole(user.id, input.projectId, "EDITOR");
  const db = getDb();
  if (input.idempotencyKey) {
    const existing = db.prepare("SELECT * FROM communications WHERE idempotency_key = ?").get(input.idempotencyKey) as {
      id: string; project_id: string; created_by: string | null; actor_name: string;
      kind: CommunicationKind; recipient_email: string; subject: string; body: string;
      status: CommunicationStatus; idempotency_key: string | null; provider: string | null;
      provider_message_id: string | null; created_at: string; sent_at: string | null;
    } | undefined;
    if (existing) {
      return {
        deduplicated: true,
        record: {
          id: existing.id, projectId: existing.project_id, createdBy: existing.created_by,
          actorName: existing.actor_name, kind: existing.kind, recipientEmail: existing.recipient_email,
          subject: existing.subject, body: existing.body, status: existing.status,
          idempotencyKey: existing.idempotency_key, provider: existing.provider,
          providerMessageId: existing.provider_message_id, createdAt: existing.created_at, sentAt: existing.sent_at,
        },
      };
    }
  }
  const id = randomUUID();
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO communications (
      id, project_id, created_by, actor_name, kind, recipient_email, subject, body,
      status, idempotency_key, provider, provider_message_id, created_at, sent_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id, input.projectId, user.id, user.name, input.kind, input.recipientEmail.trim(),
    input.subject.trim(), input.body, input.status, input.idempotencyKey ?? null,
    input.provider ?? null, input.providerMessageId ?? null, now, input.sentAt ?? null,
  );
  logActivity({ projectId: input.projectId, actor: user, action: `communication.${input.status}`, targetType: "communication", targetId: id, details: `${input.kind}: "${input.subject.slice(0, 80)}"` });
  const record: CommunicationRecord = {
    id, projectId: input.projectId, createdBy: user.id, actorName: user.name,
    kind: input.kind, recipientEmail: input.recipientEmail.trim(), subject: input.subject.trim(),
    body: input.body, status: input.status, idempotencyKey: input.idempotencyKey ?? null,
    provider: input.provider ?? null, providerMessageId: input.providerMessageId ?? null,
    createdAt: now, sentAt: input.sentAt ?? null,
  };
  return { record, deduplicated: false };
}

export function setCommunicationOutcome(id: string, status: "sent" | "failed", providerMessageId: string | null): string | null {
  const sentAt = status === "sent" ? new Date().toISOString() : null;
  getDb().prepare("UPDATE communications SET status = ?, provider_message_id = ?, sent_at = ? WHERE id = ?").run(status, providerMessageId, sentAt, id);
  return sentAt;
}

export function listProjectActivity(userId: string, projectId: string): ActivityLog[] {
  requireProjectRole(userId, projectId, "VIEWER");
  const rows = getDb().prepare("SELECT * FROM activity_logs WHERE project_id = ? ORDER BY created_at DESC LIMIT 100").all(projectId) as Array<{
    id: string; team_id: string | null; project_id: string | null; actor_id: string | null;
    actor_name: string; action: string; target_type: string; target_id: string | null; details: string; created_at: string;
  }>;
  return rows.map((r) => ({
    id: r.id, teamId: r.team_id, projectId: r.project_id, actorId: r.actor_id,
    actorName: r.actor_name, action: r.action, targetType: r.target_type, targetId: r.target_id,
    details: r.details, createdAt: r.created_at,
  }));
}

export function exportUserBackup(userId: string): BackupPayload {
  const bundles = listAccessibleBundles(userId);
  return {
    format: "briefledger-backup",
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    projects: bundles.map((b) => ({
      project: b.project,
      messages: b.messages,
      candidates: b.candidates,
      evidence: b.evidence,
      assessments: b.assessments,
      reviews: b.reviews,
      questions: b.questions,
      communications: b.communications ?? [],
    })),
  };
}

export function importBackupForUser(user: UserProfile, payload: BackupPayload): { imported: number; skipped: number } {
  const db = getDb();
  let imported = 0;
  let skipped = 0;
  for (const item of payload.projects) {
    const existing = db.prepare("SELECT id, owner_id FROM projects WHERE id = ?").get(item.project.id) as { id: string; owner_id: string | null } | undefined;
    const projectId = existing ? (existing.owner_id === user.id ? null : randomUUID()) : item.project.id;
    if (projectId === null) {
      skipped += 1;
      continue;
    }
    const idMap = new Map<string, string>();
    const mapId = (oldId: string) => {
      if (projectId === item.project.id) return oldId;
      let next = idMap.get(oldId);
      if (!next) { next = randomUUID(); idMap.set(oldId, next); }
      return next;
    };
    const now = new Date().toISOString();
    db.exec("BEGIN IMMEDIATE");
    try {
      db.prepare(`
        INSERT INTO projects (
          id, team_id, owner_id, title, client_name, client_email, type, is_demo, version,
          source_text, analysis_run_id, analysis_summary, receipt_overview, deliverable_drafts_json,
          created_at, updated_at, last_opened_at
        ) VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        projectId, user.id, item.project.title, item.project.clientName ?? "", item.project.clientEmail ?? "",
        item.project.type, item.project.isDemo ? 1 : 0, item.project.version ?? 1,
        item.project.sourceText, item.project.analysisRunId ? mapId(item.project.analysisRunId) : null,
        item.project.analysisSummary, item.project.receiptOverview ?? "",
        JSON.stringify(item.project.deliverableDrafts ?? []),
        item.project.createdAt, item.project.updatedAt || now, now,
      );
      const insMsg = db.prepare("INSERT INTO messages (id, project_id, sequence, speaker, original_text, content_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)");
      for (const m of item.messages) insMsg.run(mapId(m.id), projectId, m.sequence, m.speaker, m.originalText, m.contentHash, m.createdAt);

      const insReq = db.prepare(`
        INSERT INTO requirements (
          id, project_id, analysis_run_id, claim_text, category, origin, kind,
          uncertainty_notes_json, evidence_ids_json, assessment_id, review_state, status,
          reviewer_id, reviewer_name, updated_by, approved_by, approved_at, version, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const c of item.candidates) {
        insReq.run(
          mapId(c.id), projectId, mapId(c.analysisRunId), c.claimText, c.category, c.origin, c.kind,
          JSON.stringify(c.uncertaintyNotes), JSON.stringify(c.evidenceIds.map(mapId)),
          c.assessmentId ? mapId(c.assessmentId) : null, c.reviewState, c.status,
          c.reviewerId ?? null, c.reviewerName ?? null, c.updatedBy ?? user.name,
          c.approvedBy ?? null, c.approvedAt ?? null, c.version ?? 1, c.createdAt, c.updatedAt,
        );
      }

      const insEv = db.prepare(`
        INSERT INTO evidence (
          id, project_id, requirement_id, message_id, source_speaker, source_is_client,
          quote_text, start_offset, end_offset, match_kind, similarity, selected, human_confirmed, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const e of item.evidence) {
        insEv.run(
          mapId(e.id), projectId, mapId(e.requirementId), mapId(e.messageId), e.sourceSpeaker,
          e.sourceIsClient ? 1 : 0, e.quoteText, e.startOffset, e.endOffset, e.matchKind,
          e.similarity, e.selected ? 1 : 0, e.humanConfirmed ? 1 : 0, e.createdAt,
        );
      }

      const insAs = db.prepare("INSERT INTO assessments (id, project_id, requirement_id, evidence_ids_json, label, explanation, model_version, assessed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
      for (const a of item.assessments) {
        insAs.run(mapId(a.id), projectId, mapId(a.requirementId), JSON.stringify(a.evidenceIds.map(mapId)), a.label, a.explanation, a.modelVersion, a.assessedAt);
      }

      const insRev = db.prepare("INSERT INTO reviews (id, project_id, requirement_id, actor_id, actor_name, action, edited_text, evidence_id, note, reviewed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
      for (const v of item.reviews) {
        insRev.run(mapId(v.id), projectId, mapId(v.requirementId), v.actorId ?? null, v.actorName ?? null, v.action, v.editedText, v.evidenceId ? mapId(v.evidenceId) : null, v.note, v.reviewedAt);
      }

      const insQ = db.prepare("INSERT INTO questions (id, project_id, analysis_run_id, requirement_id, question_text, priority, answered_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
      for (const q of item.questions) {
        insQ.run(mapId(q.id), projectId, mapId(q.analysisRunId), q.requirementId ? mapId(q.requirementId) : null, q.questionText, q.priority, q.answeredAt, q.createdAt);
      }

      const insComm = db.prepare(`
        INSERT INTO communications (
          id, project_id, created_by, actor_name, kind, recipient_email, subject, body,
          status, idempotency_key, provider, provider_message_id, created_at, sent_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?)
      `);
      for (const comm of item.communications ?? []) {
        insComm.run(
          mapId(comm.id), projectId, comm.createdBy ?? user.id, comm.actorName, comm.kind,
          comm.recipientEmail, comm.subject, comm.body, comm.status, comm.provider ?? null,
          comm.providerMessageId ?? null, comm.createdAt, comm.sentAt ?? null,
        );
      }

      db.exec("COMMIT");
      imported += 1;
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }
  }
  logActivity({ actor: user, action: "backup.imported", targetType: "backup", details: `Imported ${imported} project(s), skipped ${skipped} existing` });
  return { imported, skipped };
}

export async function seedDemoProjectForUser(user: UserProfile): Promise<ProjectBundle> {
  const existing = listAccessibleProjects(user.id).find((p) => p.isDemo);
  if (existing) return getProjectBundleForUser(user.id, existing.id, true);
  const demo = await buildDemoProjectBundle(user.id, null);
  importBackupForUser(user, {
    format: "briefledger-backup",
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    projects: [{
      project: demo.project,
      messages: demo.messages,
      candidates: demo.candidates,
      evidence: demo.evidence,
      assessments: demo.assessments,
      reviews: demo.reviews,
      questions: demo.questions,
      communications: demo.communications ?? [],
    }],
  });
  return getProjectBundleForUser(user.id, demo.project.id, true);
}
