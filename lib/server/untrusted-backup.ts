import { deriveRequirementStatus } from "../domain/status";
import { isClientSpeaker } from "../evidence/verify";
import type { BackupPayload } from "../domain/types";

/** An uploaded backup is user-editable, so it cannot carry approvals or "supported" assessments. */
export function distrustBackup(payload: BackupPayload): BackupPayload {
  return {
    ...payload,
    projects: payload.projects.map((item) => {
      const messages = new Map(item.messages.map((m) => [m.id, m]));
      const evidence = item.evidence.map((e) => {
        const source = messages.get(e.messageId);
        const isClient = !!source && isClientSpeaker(source.speaker);
        const exact = !!source && source.originalText.slice(e.startOffset, e.endOffset) === e.quoteText;
        return { ...e, sourceIsClient: isClient, humanConfirmed: false, matchKind: exact ? e.matchKind : ("fuzzy" as const) };
      });
      const assessments = item.assessments.map((a) => ({
        ...a, label: "uncertain" as const, explanation: "Restored from backup. Reassess before approval.",
      }));
      const candidates = item.candidates.map((c) => {
        const next = { ...c, reviewState: c.reviewState === "approved" ? ("unreviewed" as const) : c.reviewState, approvedBy: null, approvedAt: null };
        const spans = evidence.filter((e) => e.requirementId === c.id);
        const assessment = assessments.find((a) => a.id === c.assessmentId) ?? null;
        return { ...next, status: deriveRequirementStatus(next, spans, assessment) };
      });
      return { ...item, evidence, assessments, candidates };
    }),
  };
}
