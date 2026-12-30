import {
  AnalysisResponseSchema,
  ClarificationQuestionSchema,
  EvidenceSpanSchema,
  ProjectSchema,
  RequirementCandidateSchema,
  ReviewEventSchema,
  ScopeReceiptEditsSchema,
  SourceMessageSchema,
  SupportAssessmentSchema,
  type AnalysisResponse,
  type ClarificationQuestion,
  type EvidenceSpan,
  type Project,
  type ProjectBundle,
  type ProjectType,
  type RequirementCandidate,
  type ReviewEvent,
  type ReviewRequest,
  type SourceMessage,
  type SupportAssessment,
} from "@/lib/domain/types";
import { verifyEvidenceSpans } from "@/lib/evidence/verify";
import { canConfirmRequirement, deriveRequirementStatus } from "@/lib/domain/status";
import { createId, hashSourceText, segmentConversation } from "@/lib/conversation/segment";

const DB_NAME = "briefledger-local";
const DB_VERSION = 1;
type StoreName = "projects" | "messages" | "requirements" | "evidence" | "assessments" | "reviews" | "questions";

export class StorageError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "StorageError";
  }
}

export class StorageCorruptionError extends StorageError {
  constructor(store: string) {
    super(`A saved ${store} record is invalid. It was left untouched so it can be recovered.`);
    this.name = "StorageCorruptionError";
  }
}

export class ReviewGateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ReviewGateError";
  }
}

function openDatabase(): Promise<IDBDatabase> {
  if (typeof window === "undefined" || !window.indexedDB) {
    return Promise.reject(new StorageError("This browser does not support IndexedDB. Use a current browser to save project data."));
  }
  return new Promise((resolve, reject) => {
    const request = window.indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains("projects")) database.createObjectStore("projects", { keyPath: "id" });
      if (!database.objectStoreNames.contains("messages")) {
        const store = database.createObjectStore("messages", { keyPath: "id" });
        store.createIndex("projectId", "projectId", { unique: false });
      }
      if (!database.objectStoreNames.contains("requirements")) {
        const store = database.createObjectStore("requirements", { keyPath: "id" });
        store.createIndex("projectId", "projectId", { unique: false });
        store.createIndex("analysisRunId", "analysisRunId", { unique: false });
      }
      for (const name of ["evidence", "assessments", "reviews", "questions"] as const) {
        if (!database.objectStoreNames.contains(name)) {
          const store = database.createObjectStore(name, { keyPath: "id" });
          store.createIndex("projectId", "projectId", { unique: false });
          if (name !== "questions") store.createIndex("requirementId", "requirementId", { unique: false });
        }
      }
    };
    request.onsuccess = () => {
      request.result.onversionchange = () => request.result.close();
      resolve(request.result);
    };
    request.onerror = () => reject(new StorageError("Could not open local project storage.", { cause: request.error }));
    request.onblocked = () => reject(new StorageError("Project storage is busy in another tab. Close other BriefLedger tabs and try again."));
  });
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(new StorageError("A local storage request failed.", { cause: request.error }));
  });
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(new StorageError("The local change was cancelled.", { cause: transaction.error }));
    transaction.onerror = () => reject(new StorageError("The local change could not be saved.", { cause: transaction.error }));
  });
}

function parseRecords<T>(records: unknown[], schema: { safeParse: (value: unknown) => { success: boolean; data?: T } }, store: StoreName): T[] {
  const parsed: T[] = [];
  for (const record of records) {
    const result = schema.safeParse(record);
    if (!result.success) throw new StorageCorruptionError(store);
    parsed.push(result.data as T);
  }
  return parsed;
}

async function getAll<T>(database: IDBDatabase, storeName: StoreName, schema: { safeParse: (value: unknown) => { success: boolean; data?: T } }): Promise<T[]> {
  const transaction = database.transaction(storeName, "readonly");
  const records = await requestResult(transaction.objectStore(storeName).getAll());
  await transactionDone(transaction);
  return parseRecords<T>(records, schema, storeName);
}

async function getByProject<T>(database: IDBDatabase, storeName: Exclude<StoreName, "projects">, projectId: string, schema: { safeParse: (value: unknown) => { success: boolean; data?: T } }): Promise<T[]> {
  const transaction = database.transaction(storeName, "readonly");
  const records = await requestResult(transaction.objectStore(storeName).index("projectId").getAll(projectId));
  await transactionDone(transaction);
  return parseRecords<T>(records, schema, storeName);
}

export async function listProjects(): Promise<Project[]> {
  const database = await openDatabase();
  try {
    const projects = await getAll<Project>(database, "projects", ProjectSchema);
    return projects.sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
  } finally {
    database.close();
  }
}

export async function getProjectBundle(projectId: string): Promise<ProjectBundle | null> {
  const database = await openDatabase();
  try {
    const projectTransaction = database.transaction("projects", "readonly");
    const rawProject = await requestResult(projectTransaction.objectStore("projects").get(projectId));
    await transactionDone(projectTransaction);
    if (rawProject === undefined) return null;
    const projectResult = ProjectSchema.safeParse(rawProject);
    if (!projectResult.success) throw new StorageCorruptionError("projects");
    const project = projectResult.data;
    const [messages, requirements, evidence, assessments, reviews, questions] = await Promise.all([
      getByProject<SourceMessage>(database, "messages", projectId, SourceMessageSchema),
      getByProject<RequirementCandidate>(database, "requirements", projectId, RequirementCandidateSchema),
      getByProject<EvidenceSpan>(database, "evidence", projectId, EvidenceSpanSchema),
      getByProject<SupportAssessment>(database, "assessments", projectId, SupportAssessmentSchema),
      getByProject<ReviewEvent>(database, "reviews", projectId, ReviewEventSchema),
      getByProject<ClarificationQuestion>(database, "questions", projectId, ClarificationQuestionSchema),
    ]);
    const currentCandidates = requirements.filter((item) => item.projectId === projectId && item.analysisRunId === project.analysisRunId);
    const currentIds = new Set(currentCandidates.map((item) => item.id));
    const currentEvidence = evidence.filter((item) => item.projectId === projectId && currentIds.has(item.requirementId));
    const currentAssessments = assessments.filter((item) => item.projectId === projectId && currentIds.has(item.requirementId));
    const currentReviews = reviews.filter((item) => item.projectId === projectId);
    return {
      project,
      messages: messages.filter((item) => item.projectId === projectId).sort((a, b) => a.sequence - b.sequence),
      candidates: currentCandidates,
      evidence: verifyEvidenceSpans(currentEvidence, messages),
      assessments: currentAssessments,
      reviews: currentReviews.sort((a, b) => a.reviewedAt.localeCompare(b.reviewedAt)),
      questions: questions.filter((item) => item.projectId === projectId && item.analysisRunId === project.analysisRunId),
    };
  } finally {
    database.close();
  }
}

export async function createProject(
  title: string,
  type: ProjectType,
  meta?: { clientName?: string; clientEmail?: string; isDemo?: boolean },
): Promise<Project> {
  const now = new Date().toISOString();
  const project = ProjectSchema.parse({
    id: createId(),
    title: title.trim(),
    type,
    clientName: meta?.clientName?.trim() ?? "",
    clientEmail: meta?.clientEmail?.trim() ?? "",
    teamId: null,
    ownerId: null,
    isDemo: meta?.isDemo ?? false,
    version: 1,
    createdAt: now,
    updatedAt: now,
    lastOpenedAt: now,
    sourceText: "",
    analysisRunId: null,
    analysisSummary: "",
    receiptOverview: "",
    deliverableDrafts: [],
  });
  const database = await openDatabase();
  try {
    const transaction = database.transaction("projects", "readwrite");
    transaction.objectStore("projects").add(project);
    await transactionDone(transaction);
    return project;
  } finally {
    database.close();
  }
}

export async function updateProject(
  projectId: string,
  title: string,
  type: ProjectType,
  meta?: { clientName?: string; clientEmail?: string },
): Promise<Project> {
  const normalizedTitle = title.trim();
  if (!normalizedTitle) throw new StorageError("Add a project name to continue.");
  const database = await openDatabase();
  try {
    const transaction = database.transaction("projects", "readwrite");
    const done = transactionDone(transaction);
    const store = transaction.objectStore("projects");
    const existingResult = ProjectSchema.safeParse(await requestResult(store.get(projectId)));
    if (!existingResult.success) {
      transaction.abort();
      await done.catch(() => undefined);
      throw new StorageError("Project was not found or its saved data is invalid.");
    }
    const updated = ProjectSchema.parse({
      ...existingResult.data,
      title: normalizedTitle,
      type,
      clientName: meta?.clientName !== undefined ? meta.clientName.trim() : existingResult.data.clientName,
      clientEmail: meta?.clientEmail !== undefined ? meta.clientEmail.trim() : existingResult.data.clientEmail,
      version: (existingResult.data.version ?? 1) + 1,
      updatedAt: new Date().toISOString(),
    });
    store.put(updated);
    await done;
    return updated;
  } catch (error) {
    if (error instanceof StorageError) throw error;
    throw new StorageError("Project details could not be saved.", { cause: error });
  } finally {
    database.close();
  }
}

export async function importProjectBundle(bundle: ProjectBundle): Promise<void> {
  const database = await openDatabase();
  try {
    const stores: StoreName[] = ["projects", "messages", "requirements", "evidence", "assessments", "reviews", "questions"];
    const transaction = database.transaction(stores, "readwrite");
    transaction.objectStore("projects").put(ProjectSchema.parse(bundle.project));
    for (const m of bundle.messages) transaction.objectStore("messages").put(SourceMessageSchema.parse(m));
    for (const c of bundle.candidates) transaction.objectStore("requirements").put(RequirementCandidateSchema.parse(c));
    for (const e of bundle.evidence) transaction.objectStore("evidence").put(EvidenceSpanSchema.parse(e));
    for (const a of bundle.assessments) transaction.objectStore("assessments").put(SupportAssessmentSchema.parse(a));
    for (const r of bundle.reviews) transaction.objectStore("reviews").put(ReviewEventSchema.parse(r));
    for (const q of bundle.questions) transaction.objectStore("questions").put(ClarificationQuestionSchema.parse(q));
    await transactionDone(transaction);
  } finally {
    database.close();
  }
}

export async function listAllProjectBundles(): Promise<ProjectBundle[]> {
  const projects = await listProjects();
  const bundles = await Promise.all(projects.map((p) => getProjectBundle(p.id)));
  return bundles.filter((b): b is ProjectBundle => !!b);
}

export async function saveConversation(projectId: string, rawText: string): Promise<SourceMessage[]> {
  if (rawText.length > 100_000) throw new StorageError("Conversation is over the 100,000 character limit.");
  const database = await openDatabase();
  try {
    const readTransaction = database.transaction(["projects", "messages"], "readonly");
    const [rawProject, rawMessages] = await Promise.all([
      requestResult(readTransaction.objectStore("projects").get(projectId)),
      requestResult(readTransaction.objectStore("messages").index("projectId").getAll(projectId)),
    ]);
    await transactionDone(readTransaction);
    const projectResult = ProjectSchema.safeParse(rawProject);
    if (!projectResult.success) throw new StorageError("Project was not found or its saved data is invalid.");
    const oldMessages = parseRecords<SourceMessage>(rawMessages, SourceMessageSchema, "messages");
    const segments = segmentConversation(rawText, projectId, oldMessages.length + 1);
    if (segments.length === 0) throw new StorageError("Paste at least one non-empty client message.");
    if (oldMessages.length + segments.length > 200) throw new StorageError("A project can hold up to 200 messages. Start another project to continue this conversation.");
    if (segments.some((segment) => segment.originalText.length > 20_000)) throw new StorageError("Each message must be 20,000 characters or fewer. Separate long conversations into smaller messages with blank lines.");
    const newMessages = segments.map(async (segment) => ({
      ...segment,
      contentHash: await hashSourceText(segment.originalText),
    }));
    const additions = await Promise.all(newMessages);
    const nextProject = ProjectSchema.parse({
      ...projectResult.data,
      sourceText: projectResult.data.sourceText ? `${projectResult.data.sourceText}\n\n${rawText}` : rawText,
      updatedAt: new Date().toISOString(),
    });
    const writeTransaction = database.transaction(["projects", "messages"], "readwrite");
    writeTransaction.objectStore("projects").put(nextProject);
    for (const message of additions) writeTransaction.objectStore("messages").add(SourceMessageSchema.parse(message));
    await transactionDone(writeTransaction);
    return additions;
  } catch (error) {
    if (error instanceof StorageError) throw error;
    throw new StorageError("Could not save this conversation. Your current text remains in the editor.", { cause: error });
  } finally {
    database.close();
  }
}

export async function persistAnalysis(response: AnalysisResponse): Promise<void> {
  const parsed = AnalysisResponseSchema.parse(response);
  const database = await openDatabase();
  try {
    const transaction = database.transaction(["projects", "requirements", "evidence", "assessments", "questions"], "readwrite");
    const projectStore = transaction.objectStore("projects");
    const rawProject = await requestResult(projectStore.get(parsed.projectId));
    const projectResult = ProjectSchema.safeParse(rawProject);
    if (!projectResult.success) {
      transaction.abort();
      throw new StorageError("Project was not found or its saved data is invalid.");
    }
    projectStore.put({ ...projectResult.data, analysisRunId: parsed.analysisRunId, analysisSummary: parsed.overview, deliverableDrafts: parsed.deliverables, updatedAt: new Date().toISOString() });
    for (const item of parsed.candidates) {
      transaction.objectStore("requirements").put(item.candidate);
      for (const span of item.evidence) transaction.objectStore("evidence").put(span);
      if (item.assessment) transaction.objectStore("assessments").put(item.assessment);
    }
    for (const question of parsed.questions) transaction.objectStore("questions").put(question);
    await transactionDone(transaction);
  } catch (error) {
    if (error instanceof StorageError) throw error;
    throw new StorageError("Analysis completed but could not be saved locally. Run it again after checking browser storage.", { cause: error });
  } finally {
    database.close();
  }
}

export async function saveScopeReceiptEdits(edits: {
  projectId: string;
  overview: string;
  questions: Array<{ id: string; questionText: string }>;
}): Promise<void> {
  const parsed = ScopeReceiptEditsSchema.parse(edits);
  const database = await openDatabase();
  try {
    const transaction = database.transaction(["projects", "questions"], "readwrite");
    const done = transactionDone(transaction);
    const projectStore = transaction.objectStore("projects");
    const questionStore = transaction.objectStore("questions");
    const [rawProject, rawQuestions] = await Promise.all([
      requestResult(projectStore.get(parsed.projectId)),
      requestResult(questionStore.index("projectId").getAll(parsed.projectId)),
    ]);
    const projectResult = ProjectSchema.safeParse(rawProject);
    if (!projectResult.success) {
      transaction.abort();
      await done.catch(() => undefined);
      throw new StorageError("Project was not found or its saved data is invalid.");
    }
    const project = projectResult.data;
    const questions = parseRecords<ClarificationQuestion>(rawQuestions, ClarificationQuestionSchema, "questions");
    const currentQuestions = new Map(questions.filter((question) => question.analysisRunId === project.analysisRunId).map((question) => [question.id, question]));
    for (const edit of parsed.questions) {
      const current = currentQuestions.get(edit.id);
      if (!current) {
        transaction.abort();
        await done.catch(() => undefined);
        throw new StorageError("A clarification question changed or belongs to a different analysis. Reload the receipt and try again.");
      }
    }
    projectStore.put(ProjectSchema.parse({ ...project, receiptOverview: parsed.overview, updatedAt: new Date().toISOString() }));
    for (const edit of parsed.questions) {
      const current = currentQuestions.get(edit.id)!;
      questionStore.put(ClarificationQuestionSchema.parse({ ...current, questionText: edit.questionText }));
    }
    await done;
  } catch (error) {
    if (error instanceof StorageError) throw error;
    throw new StorageError("Scope Receipt changes could not be saved. Your source messages remain unchanged.", { cause: error });
  } finally {
    database.close();
  }
}

export async function recordReview(request: ReviewRequest): Promise<{ candidate: RequirementCandidate; event: ReviewEvent }> {
  const bundle = await getProjectBundle(request.projectId);
  if (!bundle) throw new StorageError("Project was not found in this browser.");
  const existing = bundle.candidates.find((item) => item.id === request.requirementId);
  if (!existing) throw new StorageError("Requirement was not found in this project.");
  const evidence = bundle.evidence.filter((item) => item.requirementId === existing.id);
  const assessment = bundle.assessments.find((item) => item.id === existing.assessmentId) ?? null;
  const now = new Date().toISOString();
  let candidate: RequirementCandidate = { ...existing, updatedAt: now };
  let evidenceUpdate: EvidenceSpan[] = [];
  let editedText: string | null = null;
  let evidenceId: string | null = null;
  let note: string | null = null;

  if (request.action === "approve") {
    if (!canConfirmRequirement(existing, evidence, assessment)) {
      throw new ReviewGateError("This item cannot be confirmed. It needs client evidence, a supported assessment, and a selected source span first.");
    }
    candidate = { ...candidate, reviewState: "approved", approvedBy: "Local reviewer", approvedAt: now, updatedBy: "Local reviewer" };
  } else if (request.action === "reject") {
    candidate = { ...candidate, reviewState: "rejected", approvedBy: null, approvedAt: null, updatedBy: "Local reviewer" };
    note = request.note ?? null;
  } else if (request.action === "reopen") {
    candidate = { ...candidate, reviewState: "unreviewed", approvedBy: null, approvedAt: null, updatedBy: "Local reviewer" };
    note = "Reopened for human review.";
  } else if (request.action === "assign") {
    candidate = { ...candidate, reviewerId: request.reviewerId, reviewerName: request.reviewerName, updatedBy: "Local reviewer" };
    const assignEvent = ReviewEventSchema.parse({ id: createId(), projectId: request.projectId, requirementId: request.requirementId, action: "assign", actorId: null, actorName: "Local reviewer", editedText: null, evidenceId: null, note: request.reviewerName ? `Assigned reviewer: ${request.reviewerName}` : "Unassigned reviewer", reviewedAt: now });
    await writeReview(existing.updatedAt, candidate, assignEvent, [], null);
    return { candidate, event: assignEvent };
  } else if (request.action === "edit") {
    const nextAssessment: SupportAssessment = SupportAssessmentSchema.parse({
      id: createId(), projectId: existing.projectId, requirementId: existing.id,
      evidenceIds: evidence.filter((span) => span.selected).map((span) => span.id),
      label: "uncertain", explanation: "The wording changed. Reassess this claim against its source before approval.",
      modelVersion: "human-edit-awaiting-reassessment", assessedAt: now,
    });
    candidate = { ...candidate, claimText: request.editedText, reviewState: "edited", assessmentId: nextAssessment.id };
    candidate.status = deriveRequirementStatus(candidate, evidence, nextAssessment);
    const editEvent = ReviewEventSchema.parse({ id: createId(), projectId: request.projectId, requirementId: request.requirementId, action: "edit", editedText: request.editedText, evidenceId: null, note: "Support must be reassessed after the wording edit.", reviewedAt: now });
    await writeReview(existing.updatedAt, candidate, editEvent, evidenceUpdate, nextAssessment);
    return { candidate, event: editEvent };
  } else if (request.action === "note") {
    note = request.note;
    const noteEvent = ReviewEventSchema.parse({ id: createId(), projectId: request.projectId, requirementId: request.requirementId, action: "note", editedText: null, evidenceId: null, note, reviewedAt: now });
    await writeReview(existing.updatedAt, candidate, noteEvent, [], null);
    return { candidate, event: noteEvent };
  } else {
    const target = evidence.find((item) => item.id === request.evidenceId);
    if (!target) throw new ReviewGateError("Choose an evidence span linked to this requirement.");
    evidenceUpdate = evidence.map((item) => ({ ...item, selected: item.id === target.id, humanConfirmed: item.id === target.id ? true : item.humanConfirmed }));
    const staleAssessment: SupportAssessment = SupportAssessmentSchema.parse({
      id: createId(), projectId: existing.projectId, requirementId: existing.id,
      evidenceIds: [target.id], label: "uncertain", explanation: "Evidence was relinked. Reassess support for the selected source before approval.",
      modelVersion: "human-relink-awaiting-reassessment", assessedAt: now,
    });
    candidate = { ...candidate, assessmentId: staleAssessment.id };
    candidate = { ...candidate, reviewState: "unreviewed" };
    evidenceId = target.id;
    candidate.status = deriveRequirementStatus(candidate, evidenceUpdate, staleAssessment);
    const relinkEvent = ReviewEventSchema.parse({ id: createId(), projectId: request.projectId, requirementId: request.requirementId, action: "relink", editedText: null, evidenceId: target.id, note: "Evidence changed; support needs reassessment.", reviewedAt: now });
    await writeReview(existing.updatedAt, candidate, relinkEvent, evidenceUpdate, staleAssessment);
    return { candidate, event: relinkEvent };
  }

  const updatedEvidence = evidenceUpdate.length ? evidenceUpdate : evidence;
  candidate.status = deriveRequirementStatus(candidate, updatedEvidence, assessment);
  const event = ReviewEventSchema.parse({ id: createId(), projectId: request.projectId, requirementId: request.requirementId, action: request.action, editedText, evidenceId, note, reviewedAt: now });
  await writeReview(existing.updatedAt, candidate, event, evidenceUpdate, null);
  return { candidate, event };
}

async function writeReview(expectedUpdatedAt: string, candidate: RequirementCandidate, event: ReviewEvent, evidence: EvidenceSpan[], assessment: SupportAssessment | null): Promise<void> {
  const database = await openDatabase();
  try {
    const storeNames: StoreName[] = ["requirements", "reviews"];
    if (evidence.length) storeNames.push("evidence");
    if (assessment) storeNames.push("assessments");
    const transaction = database.transaction(storeNames, "readwrite");
    const done = transactionDone(transaction);
    const stored = await requestResult(transaction.objectStore("requirements").get(candidate.id)) as RequirementCandidate | undefined;
    if (stored?.updatedAt !== expectedUpdatedAt) {
      transaction.abort();
      await done.catch(() => undefined);
      throw new StorageError("This requirement changed in another tab. Reload and review it again.");
    }
    transaction.objectStore("requirements").put(RequirementCandidateSchema.parse(candidate));
    transaction.objectStore("reviews").add(ReviewEventSchema.parse(event));
    for (const span of evidence) transaction.objectStore("evidence").put(EvidenceSpanSchema.parse(span));
    if (assessment) transaction.objectStore("assessments").add(SupportAssessmentSchema.parse(assessment));
    await done;
  } finally {
    database.close();
  }
}

export async function saveAssessment(projectId: string, requirementId: string, assessedClaimText: string, evidenceIds: string[], label: SupportAssessment["label"], explanation: string, modelVersion: string): Promise<RequirementCandidate> {
  const bundle = await getProjectBundle(projectId);
  if (!bundle) throw new StorageError("Project was not found in this browser.");
  if (!bundle.candidates.some((item) => item.id === requirementId)) throw new StorageError("Requirement was not found in this project.");
  const assessment = SupportAssessmentSchema.parse({ id: createId(), projectId, requirementId, evidenceIds, label, explanation, modelVersion, assessedAt: new Date().toISOString() });
  const database = await openDatabase();
  try {
    const transaction = database.transaction(["assessments", "requirements", "evidence", "messages"], "readwrite");
    const done = transactionDone(transaction);
    // Re-read inside the write transaction: the wording or evidence may have changed while the model was responding.
    const [rawCandidate, rawSpans, rawMessages] = await Promise.all([
      requestResult(transaction.objectStore("requirements").get(requirementId)),
      requestResult(transaction.objectStore("evidence").index("requirementId").getAll(requirementId)),
      requestResult(transaction.objectStore("messages").index("projectId").getAll(projectId)),
    ]);
    const current = RequirementCandidateSchema.safeParse(rawCandidate);
    const spans = verifyEvidenceSpans(parseRecords<EvidenceSpan>(rawSpans, EvidenceSpanSchema, "evidence"), parseRecords<SourceMessage>(rawMessages, SourceMessageSchema, "messages"));
    const selectedIds = spans.filter((span) => span.selected).map((span) => span.id);
    const unchanged = current.success
      && current.data?.claimText === assessedClaimText
      && selectedIds.length === evidenceIds.length
      && selectedIds.every((id) => evidenceIds.includes(id));
    if (!unchanged || !current.data) {
      transaction.abort();
      await done.catch(() => undefined);
      throw new StorageError("The requirement or its evidence changed during assessment. The result was discarded; reassess support.");
    }
    const candidate: RequirementCandidate = { ...current.data, assessmentId: assessment.id, updatedAt: assessment.assessedAt };
    candidate.status = deriveRequirementStatus(candidate, spans, assessment);
    transaction.objectStore("assessments").add(assessment);
    transaction.objectStore("requirements").put(RequirementCandidateSchema.parse(candidate));
    await done;
    return candidate;
  } finally {
    database.close();
  }
}

/** Removes a project and all of its records in one transaction. */
export async function deleteProject(projectId: string): Promise<void> {
  const database = await openDatabase();
  try {
    const children = ["messages", "requirements", "evidence", "assessments", "reviews", "questions"] as const;
    const transaction = database.transaction(["projects", ...children], "readwrite");
    const done = transactionDone(transaction);
    transaction.objectStore("projects").delete(projectId);
    for (const name of children) {
      const store = transaction.objectStore(name);
      const request = store.index("projectId").getAllKeys(projectId);
      request.onsuccess = () => request.result.forEach((key) => store.delete(key));
    }
    await done;
  } finally {
    database.close();
  }
}

export async function getMessageById(projectId: string, messageId: string): Promise<SourceMessage | null> {
  const bundle = await getProjectBundle(projectId);
  return bundle?.messages.find((message) => message.id === messageId) ?? null;
}

export function countsForProject(bundle: ProjectBundle): { messages: number; candidates: number; confirmed: number; unresolved: number } {
  const evidenceByRequirement = new Map<string, EvidenceSpan[]>();
  for (const span of bundle.evidence) evidenceByRequirement.set(span.requirementId, [...(evidenceByRequirement.get(span.requirementId) ?? []), span]);
  const assessmentById = new Map(bundle.assessments.map((assessment) => [assessment.id, assessment]));
  const statuses = bundle.candidates.map((candidate) => deriveRequirementStatus(candidate, evidenceByRequirement.get(candidate.id) ?? [], candidate.assessmentId ? assessmentById.get(candidate.assessmentId) ?? null : null));
  return { messages: bundle.messages.length, candidates: bundle.candidates.length, confirmed: statuses.filter((status) => status === "confirmed").length, unresolved: statuses.filter((status) => status !== "confirmed" && status !== "rejected").length };
}
