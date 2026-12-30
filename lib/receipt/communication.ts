import { deriveRequirementStatus } from "@/lib/domain/status";
import type { CommunicationKind, ProjectBundle } from "@/lib/domain/types";

export type EmailDraft = {
  kind: CommunicationKind;
  recipientEmail: string;
  subject: string;
  body: string;
  source: "template" | "gemini";
};

export function generateEmailDraftFromBundle(bundle: ProjectBundle, kind: CommunicationKind, senderName = "BriefLedger team"): EmailDraft {
  const assessmentById = new Map(bundle.assessments.map((a) => [a.id, a]));
  const items = bundle.candidates.map((candidate) => ({
    candidate,
    status: deriveRequirementStatus(
      candidate,
      bundle.evidence.filter((span) => candidate.evidenceIds.includes(span.id)),
      candidate.assessmentId ? assessmentById.get(candidate.assessmentId) ?? null : null,
    ),
  }));

  const greeting = bundle.project.clientName ? `Hi ${bundle.project.clientName},` : "Hello,";
  const signOff = `\n\nBest regards,\n${senderName}`;
  const recipientEmail = bundle.project.clientEmail || "";

  if (kind === "missing") {
    const missing = items.filter((i) => i.status === "missing");
    const lines = missing.length
      ? missing.map((item, idx) => `${idx + 1}. ${item.candidate.claimText}`)
      : ["No missing-requirement gaps are currently listed."];
    return {
      kind,
      recipientEmail,
      source: "template",
      subject: `Missing details needed — ${bundle.project.title}`,
      body: `${greeting}\n\nTo complete the scope for ${bundle.project.title}, we still need the following missing details:\n\n${lines.join("\n")}\n\nOnce you share these details, we will update the Scope Receipt and confirm next steps.${signOff}`,
    };
  }

  if (kind === "conflict") {
    const conflicts = items.filter((i) => i.status === "conflict");
    const lines = conflicts.length
      ? conflicts.map((item, idx) => {
          const quotes = item.candidate.evidenceIds
            .map((id) => bundle.evidence.find((e) => e.id === id))
            .filter((s): s is NonNullable<typeof s> => !!s)
            .map((s) => `   - "${s.quoteText}" (${s.sourceSpeaker})`)
            .join("\n");
          return `${idx + 1}. ${item.candidate.claimText}${quotes ? `\n${quotes}` : ""}`;
        })
      : ["No conflicting instructions are currently flagged."];
    return {
      kind,
      recipientEmail,
      source: "template",
      subject: `Please confirm conflicting instructions — ${bundle.project.title}`,
      body: `${greeting}\n\nWhile reviewing our notes for ${bundle.project.title}, we noticed a couple of statements that appear to conflict. Please confirm which direction you would like us to follow:\n\n${lines.join("\n\n")}\n\nKeeping both items on hold until you confirm so nothing is built from an assumption.${signOff}`,
    };
  }

  if (kind === "approval") {
    const confirmed = items.filter((i) => i.status === "confirmed");
    const pending = items.filter((i) => ["needs_review", "unclear", "missing", "conflict"].includes(i.status));
    const confirmedList = confirmed.length
      ? confirmed.map((i, idx) => `${idx + 1}. ${i.candidate.claimText}`).join("\n")
      : "- No requirements have been approved internally yet.";
    const openNote = pending.length
      ? `\n\nItems still open for confirmation (${pending.length}):\n${pending.slice(0, 8).map((i) => `- [${i.status.replace("_", " ")}] ${i.candidate.claimText}`).join("\n")}`
      : "";
    return {
      kind,
      recipientEmail,
      source: "template",
      subject: `Scope approval request — ${bundle.project.title} (v${bundle.project.version ?? 1})`,
      body: `${greeting}\n\nPlease review the current Scope Receipt for ${bundle.project.title} (version v${bundle.project.version ?? 1}) and reply to confirm whether we may proceed.\n\nConfirmed requirements (${confirmed.length}):\n${confirmedList}${openNote}\n\nAI suggestions remain excluded from confirmed scope unless explicitly approved by you.${signOff}`,
    };
  }

  // Default: general clarification questions
  const qLines = bundle.questions.length
    ? bundle.questions.map((q, idx) => `${idx + 1}. [${q.priority.toUpperCase()}] ${q.questionText}`)
    : ["No clarification questions are currently listed."];
  return {
    kind: "clarification",
    recipientEmail,
    source: "template",
    subject: `Clarification questions — ${bundle.project.title}`,
    body: `${greeting}\n\nThank you for discussing ${bundle.project.title} with us. Before we finalize the Scope Receipt, could you please help clarify the following?\n\n${qLines.join("\n")}\n\nWe will update the project scope as soon as we hear back.${signOff}`,
  };
}
