import { z } from "zod";

export const ProjectTypeSchema = z.enum(["Website", "E-commerce", "Mobile app"]);
export type ProjectType = z.infer<typeof ProjectTypeSchema>;

export const AssessmentLabelSchema = z.enum(["supported", "ambiguous", "unsupported", "uncertain"]);
export type AssessmentLabel = z.infer<typeof AssessmentLabelSchema>;

export const RequirementOriginSchema = z.enum(["client", "ai-suggestion", "checklist"]);
export const RequirementKindSchema = z.enum(["requirement", "missing", "conflict", "suggestion"]);
export const RequirementStatusSchema = z.enum([
  "confirmed",
  "needs_review",
  "unclear",
  "missing",
  "conflict",
  "ai_suggestion",
  "rejected",
]);
export const ReviewStateSchema = z.enum(["unreviewed", "approved", "edited", "rejected"]);
export const EvidenceMatchKindSchema = z.enum(["exact", "fuzzy"]);
export const ReviewActionSchema = z.enum(["approve", "edit", "reject", "relink", "note", "assign", "reopen"]);

export const TeamRoleSchema = z.enum(["OWNER", "ADMIN", "EDITOR", "VIEWER"]);
export type TeamRole = z.infer<typeof TeamRoleSchema>;

export const CommunicationKindSchema = z.enum(["clarification", "missing", "conflict", "approval"]);
export type CommunicationKind = z.infer<typeof CommunicationKindSchema>;

export const CommunicationStatusSchema = z.enum(["draft", "opened_mail_app", "sent", "delivered", "failed"]);
export type CommunicationStatus = z.infer<typeof CommunicationStatusSchema>;

const id = z.string().min(1).max(128);
const timestamp = z.iso.datetime();

export const ProjectSchema = z.object({
  id,
  title: z.string().trim().min(1).max(80),
  type: ProjectTypeSchema,
  clientName: z.string().max(120).default(""),
  clientEmail: z.string().max(160).default(""),
  teamId: id.nullable().default(null),
  ownerId: id.nullable().default(null),
  isDemo: z.boolean().default(false),
  version: z.number().int().positive().default(1),
  createdAt: timestamp,
  updatedAt: timestamp,
  lastOpenedAt: timestamp.nullable().default(null),
  sourceText: z.string().max(100_000),
  analysisRunId: id.nullable(),
  analysisSummary: z.string().max(1_000),
  receiptOverview: z.string().max(1_000).default(""),
  deliverableDrafts: z.array(z.string().max(500)).max(40),
}).strict();
export type Project = z.infer<typeof ProjectSchema>;

export const SourceMessageSchema = z.object({
  id,
  projectId: id,
  sequence: z.number().int().positive(),
  speaker: z.string().max(80),
  originalText: z.string().min(1).max(20_000),
  contentHash: z.string().regex(/^[a-f0-9]{64}$/),
  createdAt: timestamp,
}).strict();
export type SourceMessage = z.infer<typeof SourceMessageSchema>;

export const EvidenceSpanSchema = z.object({
  id,
  projectId: id,
  requirementId: id,
  messageId: id,
  sourceSpeaker: z.string().max(80),
  sourceIsClient: z.boolean(),
  quoteText: z.string().min(1).max(20_000),
  startOffset: z.number().int().nonnegative(),
  endOffset: z.number().int().positive(),
  matchKind: EvidenceMatchKindSchema,
  similarity: z.number().min(0).max(1),
  selected: z.boolean(),
  humanConfirmed: z.boolean(),
  createdAt: timestamp,
}).strict().refine((value) => value.endOffset > value.startOffset, "Evidence offsets must be ordered.");
export type EvidenceSpan = z.infer<typeof EvidenceSpanSchema>;

export const SupportAssessmentSchema = z.object({
  id,
  projectId: id,
  requirementId: id,
  evidenceIds: z.array(id).max(20),
  label: AssessmentLabelSchema,
  explanation: z.string().min(1).max(1_000),
  modelVersion: z.string().max(100),
  assessedAt: timestamp,
}).strict();
export type SupportAssessment = z.infer<typeof SupportAssessmentSchema>;

export const RequirementCandidateSchema = z.object({
  id,
  projectId: id,
  analysisRunId: id,
  claimText: z.string().min(1).max(1_000),
  category: z.string().min(1).max(80),
  origin: RequirementOriginSchema,
  kind: RequirementKindSchema,
  uncertaintyNotes: z.array(z.string().max(500)).max(12),
  evidenceIds: z.array(id).max(20),
  assessmentId: id.nullable(),
  reviewState: ReviewStateSchema,
  status: RequirementStatusSchema,
  reviewerId: id.nullable().default(null),
  reviewerName: z.string().max(120).nullable().default(null),
  updatedBy: z.string().max(120).nullable().default(null),
  approvedBy: z.string().max(120).nullable().default(null),
  approvedAt: timestamp.nullable().default(null),
  version: z.number().int().positive().default(1),
  createdAt: timestamp,
  updatedAt: timestamp,
}).strict();
export type RequirementCandidate = z.infer<typeof RequirementCandidateSchema>;

export const ReviewEventSchema = z.object({
  id,
  projectId: id,
  requirementId: id,
  action: ReviewActionSchema,
  actorId: id.nullable().default(null),
  actorName: z.string().max(120).nullable().default(null),
  editedText: z.string().max(1_000).nullable(),
  evidenceId: id.nullable(),
  note: z.string().max(500).nullable(),
  reviewedAt: timestamp,
}).strict();
export type ReviewEvent = z.infer<typeof ReviewEventSchema>;

export const ClarificationQuestionSchema = z.object({
  id,
  projectId: id,
  analysisRunId: id,
  requirementId: id.nullable(),
  questionText: z.string().min(1).max(500),
  priority: z.enum(["high", "medium", "low"]),
  answeredAt: timestamp.nullable(),
  createdAt: timestamp,
}).strict();
export type ClarificationQuestion = z.infer<typeof ClarificationQuestionSchema>;

export const CommunicationRecordSchema = z.object({
  id,
  projectId: id,
  createdBy: id.nullable().default(null),
  actorName: z.string().max(120).default("Local reviewer"),
  kind: CommunicationKindSchema,
  recipientEmail: z.string().max(160).default(""),
  subject: z.string().min(1).max(200),
  body: z.string().min(1).max(20_000),
  status: CommunicationStatusSchema,
  idempotencyKey: z.string().min(1).max(128).nullable().default(null),
  provider: z.string().max(60).nullable().default(null),
  providerMessageId: z.string().max(200).nullable().default(null),
  createdAt: timestamp,
  sentAt: timestamp.nullable().default(null),
}).strict();
export type CommunicationRecord = z.infer<typeof CommunicationRecordSchema>;

export const ActivityLogSchema = z.object({
  id,
  teamId: id.nullable(),
  projectId: id.nullable(),
  actorId: id.nullable(),
  actorName: z.string().max(120),
  action: z.string().min(1).max(80),
  targetType: z.string().min(1).max(60),
  targetId: z.string().max(128).nullable(),
  details: z.string().max(1_000),
  createdAt: timestamp,
}).strict();
export type ActivityLog = z.infer<typeof ActivityLogSchema>;

export const UserProfileSchema = z.object({
  id,
  email: z.string().email().max(160),
  name: z.string().trim().min(1).max(120),
  createdAt: timestamp,
}).strict();
export type UserProfile = z.infer<typeof UserProfileSchema>;

export const TeamSchema = z.object({
  id,
  name: z.string().trim().min(1).max(100),
  createdBy: id,
  createdAt: timestamp,
  role: TeamRoleSchema.optional(),
  memberCount: z.number().int().nonnegative().optional(),
}).strict();
export type Team = z.infer<typeof TeamSchema>;

export const TeamMemberSchema = z.object({
  teamId: id,
  userId: id,
  email: z.string().email(),
  name: z.string(),
  role: TeamRoleSchema,
  joinedAt: timestamp,
}).strict();
export type TeamMember = z.infer<typeof TeamMemberSchema>;

export const TeamInvitationSchema = z.object({
  id,
  teamId: id,
  email: z.string().email(),
  role: TeamRoleSchema,
  tokenPreview: z.string(),
  expiresAt: timestamp,
  acceptedAt: timestamp.nullable(),
  createdAt: timestamp,
}).strict();
export type TeamInvitation = z.infer<typeof TeamInvitationSchema>;

export const ProjectMemberSchema = z.object({
  projectId: id,
  userId: id,
  email: z.string().email(),
  name: z.string(),
  role: TeamRoleSchema,
  addedAt: timestamp,
}).strict();
export type ProjectMember = z.infer<typeof ProjectMemberSchema>;

export const AnalysisRequestSchema = z.object({
  projectId: id,
  projectType: ProjectTypeSchema,
  messages: z.array(z.object({
    id,
    sequence: z.number().int().positive(),
    speaker: z.string().max(80),
    text: z.string().min(1).max(20_000),
  }).strict()).min(1).max(200),
}).strict().superRefine((value, context) => {
  const total = value.messages.reduce((sum, message) => sum + message.text.length, 0);
  if (total > 100_000) context.addIssue({ code: "custom", message: "Conversation is over the 100,000 character limit." });
  const ids = new Set(value.messages.map((message) => message.id));
  if (ids.size !== value.messages.length) context.addIssue({ code: "custom", message: "Message IDs must be unique." });
});
export type AnalysisRequest = z.infer<typeof AnalysisRequestSchema>;

export const AnalysisResponseSchema = z.object({
  projectId: id,
  analysisRunId: id,
  overview: z.string().max(1_000),
  deliverables: z.array(z.string().max(500)).max(40),
  candidates: z.array(z.object({
    candidate: RequirementCandidateSchema,
    evidence: z.array(EvidenceSpanSchema).max(20),
    assessment: SupportAssessmentSchema.nullable(),
  }).strict()).max(200),
  questions: z.array(ClarificationQuestionSchema).max(100),
  modelVersion: z.string().max(100),
}).strict();
export type AnalysisResponse = z.infer<typeof AnalysisResponseSchema>;

export const ReviewRequestSchema = z.discriminatedUnion("action", [
  z.object({ projectId: id, requirementId: id, action: z.literal("approve"), expectedUpdatedAt: z.string().optional() }).strict(),
  z.object({ projectId: id, requirementId: id, action: z.literal("reject"), note: z.string().max(500).optional(), expectedUpdatedAt: z.string().optional() }).strict(),
  z.object({ projectId: id, requirementId: id, action: z.literal("edit"), editedText: z.string().trim().min(1).max(1_000), expectedUpdatedAt: z.string().optional() }).strict(),
  z.object({ projectId: id, requirementId: id, action: z.literal("relink"), evidenceId: id, expectedUpdatedAt: z.string().optional() }).strict(),
  z.object({ projectId: id, requirementId: id, action: z.literal("note"), note: z.string().trim().min(1).max(500), expectedUpdatedAt: z.string().optional() }).strict(),
  z.object({ projectId: id, requirementId: id, action: z.literal("assign"), reviewerId: id.nullable(), reviewerName: z.string().max(120).nullable(), expectedUpdatedAt: z.string().optional() }).strict(),
  z.object({ projectId: id, requirementId: id, action: z.literal("reopen"), expectedUpdatedAt: z.string().optional() }).strict(),
]);
export type ReviewRequest = z.infer<typeof ReviewRequestSchema>;

export const ScopeReceiptEditsSchema = z.object({
  projectId: id,
  overview: z.string().max(1_000),
  questions: z.array(z.object({ id, questionText: z.string().trim().min(1).max(500) }).strict()).max(100),
}).strict().superRefine((value, context) => {
  if (new Set(value.questions.map((question) => question.id)).size !== value.questions.length) context.addIssue({ code: "custom", message: "Receipt question IDs must be unique." });
});
export type ScopeReceiptEdits = z.infer<typeof ScopeReceiptEditsSchema>;

export const ReassessRequestSchema = z.object({
  projectId: id,
  requirementId: id,
  claimText: z.string().trim().min(1).max(1_000),
  evidence: z.array(z.object({
    evidenceId: id,
    messageId: id,
    sourceText: z.string().min(1).max(20_000),
    quoteText: z.string().min(1).max(2_000),
  }).strict()).min(1).max(5).refine((items) => new Set(items.map((item) => item.evidenceId)).size === items.length, "Evidence IDs must be unique."),
}).strict();
export type ReassessRequest = z.infer<typeof ReassessRequestSchema>;

export type ProjectBundle = {
  project: Project;
  messages: SourceMessage[];
  candidates: RequirementCandidate[];
  evidence: EvidenceSpan[];
  assessments: SupportAssessment[];
  reviews: ReviewEvent[];
  questions: ClarificationQuestion[];
  communications?: CommunicationRecord[];
  role?: TeamRole;
};

export const GeminiExtractionSchema = z.object({
  overview: z.string().max(1_000),
  requirements: z.array(z.object({
    claimText: z.string().min(1).max(1_000),
    category: z.string().min(1).max(80),
    sourceEvidence: z.array(z.object({ messageId: z.string().max(128), quote: z.string().max(2_000) }).strict()).max(5),
    uncertaintyNotes: z.array(z.string().max(500)).max(8),
  }).strict()).max(120),
  missing: z.array(z.object({
    detail: z.string().min(1).max(500),
    category: z.string().min(1).max(80),
    question: z.string().max(500),
  }).strict()).max(60),
  conflicts: z.array(z.object({
    summary: z.string().min(1).max(500),
    firstMessageId: z.string().max(128),
    firstQuote: z.string().max(2_000),
    secondMessageId: z.string().max(128),
    secondQuote: z.string().max(2_000),
  }).strict()).max(40),
  suggestions: z.array(z.object({
    claimText: z.string().min(1).max(1_000),
    category: z.string().min(1).max(80),
    reason: z.string().min(1).max(500),
  }).strict()).max(40),
  questions: z.array(z.object({
    questionText: z.string().min(1).max(500),
    relatedRequirementIndex: z.number().int().min(-1).max(119),
    priority: z.enum(["high", "medium", "low"]),
  }).strict()).max(100),
  dependencies: z.array(z.object({
    claimText: z.string().min(1).max(1_000),
    dependsOn: z.string().min(1).max(500),
    sourceQuote: z.string().max(2_000),
    messageId: z.string().max(128),
    reason: z.string().min(1).max(500),
  }).strict()).max(40),
  deliverables: z.array(z.string().min(1).max(500)).max(40),
}).strict();
export type GeminiExtraction = z.infer<typeof GeminiExtractionSchema>;

export const GeminiAssessmentSchema = z.object({
  assessments: z.array(z.object({
    requirementIndex: z.number().int().nonnegative().max(119),
    label: AssessmentLabelSchema,
    explanation: z.string().min(1).max(1_000),
  }).strict()).max(120),
}).strict();
export type GeminiAssessment = z.infer<typeof GeminiAssessmentSchema>;

export const BackupPayloadSchema = z.object({
  format: z.literal("briefledger-backup"),
  schemaVersion: z.number().int().positive(),
  exportedAt: timestamp,
  projects: z.array(z.object({
    project: ProjectSchema,
    messages: z.array(SourceMessageSchema),
    candidates: z.array(RequirementCandidateSchema),
    evidence: z.array(EvidenceSpanSchema),
    assessments: z.array(SupportAssessmentSchema),
    reviews: z.array(ReviewEventSchema),
    questions: z.array(ClarificationQuestionSchema),
    communications: z.array(CommunicationRecordSchema).optional().default([]),
  })).max(200),
}).strict();
export type BackupPayload = z.infer<typeof BackupPayloadSchema>;
