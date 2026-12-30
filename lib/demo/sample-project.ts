import { createId, hashSourceText } from "@/lib/conversation/segment";
import type { ProjectBundle, CommunicationRecord } from "@/lib/domain/types";

/**
 * Generates a realistic, clearly labelled DEMO project ("Juniper & Co. Café Website")
 * so hackathon judges can explore the complete BriefLedger workflow in under two minutes
 * without needing to configure an API key first.
 * Every evidence span uses exact character offsets against the immutable source message.
 */
export async function buildDemoProjectBundle(ownerId: string | null = null, teamId: string | null = null): Promise<ProjectBundle> {
  const projectId = `demo-${createId()}`;
  const runId = `demo-run-${createId()}`;
  const now = new Date().toISOString();
  const earlier = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();

  const msgSpecs = [
    {
      speaker: "Client",
      text: "Client: Hi team, we need a public website for Juniper & Co. Café showing our seasonal menu, opening hours, and location map so customers can visit us.",
    },
    {
      speaker: "Client",
      text: "Client: Please launch before our Autumn Roastery event on October 15. Mobile layout must load fast because most guests open it on their phones.",
    },
    {
      speaker: "Client",
      text: "Client: Online cake ordering might be useful later, maybe phase 2? Not completely sure yet if we want checkout on day one.",
    },
    {
      speaker: "Client",
      text: "Client: Let's keep the site completely minimalist with no reservation widget. Actually, wait — our weekend brunch manager just asked if we should let guests book a table directly on the homepage.",
    },
  ];

  const messages = await Promise.all(msgSpecs.map(async (spec, index) => ({
    id: `${projectId}-m${index + 1}`,
    projectId,
    sequence: index + 1,
    speaker: spec.speaker,
    originalText: spec.text,
    contentHash: await hashSourceText(spec.text),
    createdAt: earlier,
  })));

  const makeSpan = (reqId: string, msgIdx: number, quote: string, selected = true, humanConfirmed = false) => {
    const msg = messages[msgIdx];
    const startOffset = msg.originalText.indexOf(quote);
    if (startOffset < 0) throw new Error(`Demo quote missing in message ${msgIdx + 1}: ${quote}`);
    return {
      id: `${reqId}-ev-${Math.random().toString(36).slice(2, 8)}`,
      projectId,
      requirementId: reqId,
      messageId: msg.id,
      sourceSpeaker: msg.speaker,
      sourceIsClient: true,
      quoteText: quote,
      startOffset,
      endOffset: startOffset + quote.length,
      matchKind: "exact" as const,
      similarity: 1,
      selected,
      humanConfirmed,
      createdAt: earlier,
    };
  };

  // Requirement 1: Confirmed
  const r1 = `${projectId}-r1`;
  const e1 = makeSpan(r1, 0, "public website for Juniper & Co. Café showing our seasonal menu, opening hours, and location map", true, true);
  const a1 = {
    id: `${r1}-a1`, projectId, requirementId: r1, evidenceIds: [e1.id],
    label: "supported" as const,
    explanation: "Client explicitly requests a public website displaying the seasonal menu, opening hours, and location map.",
    modelVersion: "demo-seed", assessedAt: earlier,
  };

  // Requirement 2: Needs review (passes evidence + L2, awaiting human approve!)
  const r2 = `${projectId}-r2`;
  const e2 = makeSpan(r2, 1, "Mobile layout must load fast because most guests open it on their phones.", true, false);
  const a2 = {
    id: `${r2}-a1`, projectId, requirementId: r2, evidenceIds: [e2.id],
    label: "supported" as const,
    explanation: "Direct statement requesting fast-loading mobile layout for phone visitors.",
    modelVersion: "demo-seed", assessedAt: earlier,
  };

  // Requirement 3: Unclear
  const r3 = `${projectId}-r3`;
  const e3 = makeSpan(r3, 2, "Online cake ordering might be useful later, maybe phase 2?", true, false);
  const a3 = {
    id: `${r3}-a1`, projectId, requirementId: r3, evidenceIds: [e3.id],
    label: "ambiguous" as const,
    explanation: "Client hedges about whether online ordering belongs in launch scope or Phase 2.",
    modelVersion: "demo-seed", assessedAt: earlier,
  };

  // Requirement 4: Missing
  const r4 = `${projectId}-r4`;

  // Requirement 5: Conflict
  const r5 = `${projectId}-r5`;
  const e5a = makeSpan(r5, 3, "no reservation widget", true, false);
  const e5b = makeSpan(r5, 3, "let guests book a table directly on the homepage", true, false);

  // Requirement 6: AI Suggestion
  const r6 = `${projectId}-r6`;

  // Requirement 7: Dependency
  const r7 = `${projectId}-r7`;
  const e7 = makeSpan(r7, 1, "launch before our Autumn Roastery event on October 15", false, false);

  // Requirement 8: Rejected
  const r8 = `${projectId}-r8`;

  const candidates = [
    {
      id: r1, projectId, analysisRunId: runId,
      claimText: "Public café website displaying seasonal menu, opening hours, and location map.",
      category: "Core Pages", origin: "client" as const, kind: "requirement" as const,
      uncertaintyNotes: [], evidenceIds: [e1.id], assessmentId: a1.id,
      reviewState: "approved" as const, status: "confirmed" as const,
      reviewerId: ownerId, reviewerName: "Demo Reviewer", updatedBy: "Demo Reviewer",
      approvedBy: "Demo Reviewer", approvedAt: now, version: 2, createdAt: earlier, updatedAt: now,
    },
    {
      id: r2, projectId, analysisRunId: runId,
      claimText: "Fast-loading mobile-responsive layout optimized for phone visitors.",
      category: "Performance", origin: "client" as const, kind: "requirement" as const,
      uncertaintyNotes: ["Confirm target load-time benchmark if contractual."],
      evidenceIds: [e2.id], assessmentId: a2.id,
      reviewState: "unreviewed" as const, status: "needs_review" as const,
      reviewerId: null, reviewerName: null, updatedBy: null,
      approvedBy: null, approvedAt: null, version: 1, createdAt: earlier, updatedAt: earlier,
    },
    {
      id: r3, projectId, analysisRunId: runId,
      claimText: "Online cake ordering and checkout flow.",
      category: "E-commerce", origin: "client" as const, kind: "requirement" as const,
      uncertaintyNotes: ["Client mentioned 'maybe phase 2' — confirm whether deferred or in MVP."],
      evidenceIds: [e3.id], assessmentId: a3.id,
      reviewState: "unreviewed" as const, status: "unclear" as const,
      reviewerId: null, reviewerName: null, updatedBy: null,
      approvedBy: null, approvedAt: null, version: 1, createdAt: earlier, updatedAt: earlier,
    },
    {
      id: r4, projectId, analysisRunId: runId,
      claimText: "Brand assets, photography, and final menu copy ownership not provided.",
      category: "Content", origin: "checklist" as const, kind: "missing" as const,
      uncertaintyNotes: ["No usable answer was found in the supplied conversation."],
      evidenceIds: [], assessmentId: null,
      reviewState: "unreviewed" as const, status: "missing" as const,
      reviewerId: null, reviewerName: null, updatedBy: null,
      approvedBy: null, approvedAt: null, version: 1, createdAt: earlier, updatedAt: earlier,
    },
    {
      id: r5, projectId, analysisRunId: runId,
      claimText: "Conflict: Client initially requested no reservation widget, then mentioned homepage table booking.",
      category: "Conflict", origin: "client" as const, kind: "conflict" as const,
      uncertaintyNotes: ["Both instructions remain in the receipt until the client resolves them."],
      evidenceIds: [e5a.id, e5b.id], assessmentId: null,
      reviewState: "unreviewed" as const, status: "conflict" as const,
      reviewerId: null, reviewerName: null, updatedBy: null,
      approvedBy: null, approvedAt: null, version: 1, createdAt: earlier, updatedAt: earlier,
    },
    {
      id: r6, projectId, analysisRunId: runId,
      claimText: "Add Google Business Profile structured data (LocalBusiness schema) for local search visibility.",
      category: "SEO", origin: "ai-suggestion" as const, kind: "suggestion" as const,
      uncertaintyNotes: ["Recommended best practice for hospitality websites — not requested by client."],
      evidenceIds: [], assessmentId: null,
      reviewState: "unreviewed" as const, status: "ai_suggestion" as const,
      reviewerId: null, reviewerName: null, updatedBy: null,
      approvedBy: null, approvedAt: null, version: 1, createdAt: earlier, updatedAt: earlier,
    },
    {
      id: r7, projectId, analysisRunId: runId,
      claimText: "October 15 launch depends on receiving final seasonal menu, photos, and hosting domain access.",
      category: "Dependency", origin: "ai-suggestion" as const, kind: "suggestion" as const,
      uncertaintyNotes: ["Dependency interpretation is a suggestion until confirmed with the client."],
      evidenceIds: [e7.id], assessmentId: null,
      reviewState: "unreviewed" as const, status: "ai_suggestion" as const,
      reviewerId: null, reviewerName: null, updatedBy: null,
      approvedBy: null, approvedAt: null, version: 1, createdAt: earlier, updatedAt: earlier,
    },
    {
      id: r8, projectId, analysisRunId: runId,
      claimText: "Multilingual loyalty mobile app with push notifications.",
      category: "Out of Scope", origin: "ai-suggestion" as const, kind: "suggestion" as const,
      uncertaintyNotes: ["Excluded during scoping review."],
      evidenceIds: [], assessmentId: null,
      reviewState: "rejected" as const, status: "rejected" as const,
      reviewerId: ownerId, reviewerName: "Demo Reviewer", updatedBy: "Demo Reviewer",
      approvedBy: null, approvedAt: null, version: 2, createdAt: earlier, updatedAt: now,
    },
  ];

  const reviews = [
    {
      id: `${r1}-rev1`, projectId, requirementId: r1,
      action: "approve" as const, actorId: ownerId, actorName: "Demo Reviewer",
      editedText: null, evidenceId: null, note: "Verified directly against message 1.", reviewedAt: now,
    },
    {
      id: `${r8}-rev1`, projectId, requirementId: r8,
      action: "reject" as const, actorId: ownerId, actorName: "Demo Reviewer",
      editedText: null, evidenceId: null, note: "Out of scope for the café website phase.", reviewedAt: now,
    },
  ];

  const questions = [
    {
      id: `${projectId}-q1`, projectId, analysisRunId: runId, requirementId: r5,
      questionText: "Should the homepage stay minimalist without reservations, or include a table-booking widget for weekend brunch?",
      priority: "high" as const, answeredAt: null, createdAt: earlier,
    },
    {
      id: `${projectId}-q2`, projectId, analysisRunId: runId, requirementId: r3,
      questionText: "Is online cake ordering part of the October 15 launch, or deferred to Phase 2?",
      priority: "high" as const, answeredAt: null, createdAt: earlier,
    },
    {
      id: `${projectId}-q3`, projectId, analysisRunId: runId, requirementId: r4,
      questionText: "Who will provide the final café photography, seasonal menu copy, and domain DNS access?",
      priority: "medium" as const, answeredAt: null, createdAt: earlier,
    },
  ];

  const communications: CommunicationRecord[] = [
    {
      id: `${projectId}-comm1`,
      projectId,
      createdBy: ownerId,
      actorName: "Demo Reviewer",
      kind: "clarification",
      recipientEmail: "hello@juniper-demo.example",
      subject: "Quick scope clarifications — Juniper & Co. Café Website (DEMO)",
      body: "Hi Juniper & Co. team,\n\nThanks for sharing the brief! Before we lock in the October 15 timeline, could you confirm two quick items?\n\n1. Table booking widget: should we keep the homepage minimalist without bookings, or include a weekend brunch booking flow?\n2. Online cake ordering: should this launch on October 15 or move to Phase 2?\n\nBest,\nDemo Reviewer",
      status: "draft",
      idempotencyKey: null,
      provider: null,
      providerMessageId: null,
      createdAt: earlier,
      sentAt: null,
    },
  ];

  return {
    project: {
      id: projectId,
      title: "Juniper & Co. Café Website",
      type: "Website",
      clientName: "Juniper & Co. (Demo Client)",
      clientEmail: "hello@juniper-demo.example",
      teamId,
      ownerId,
      isDemo: true,
      version: 2,
      createdAt: earlier,
      updatedAt: now,
      lastOpenedAt: now,
      sourceText: messages.map((m) => m.originalText).join("\n\n"),
      analysisRunId: runId,
      analysisSummary: "Public café website featuring seasonal menu, opening hours, location map, and fast mobile performance targeting an October 15 launch. Online ordering and table reservations require clarification before locking scope.",
      receiptOverview: "DEMO DATA — Public website for Juniper & Co. Café targeting the Autumn Roastery event on October 15. One core requirement is approved; one awaits human approval; ordering scope and brunch reservations remain open.",
      deliverableDrafts: ["Responsive public website (menu, hours, location)", "Performance tuning for mobile visitors", "Launch checklist & DNS handover"],
    },
    messages,
    candidates,
    evidence: [e1, e2, e3, e5a, e5b, e7],
    assessments: [a1, a2, a3],
    reviews,
    questions,
    communications,
    role: "OWNER",
  };
}
