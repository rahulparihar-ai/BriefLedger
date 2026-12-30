import { describe, expect, it } from "vitest";
import type { BackupPayload } from "../domain/types";
import { distrustBackup } from "./untrusted-backup";

describe("distrustBackup", () => {
  it("removes forged approval and support", () => {
    const forged = { projects: [{
      messages: [{ id: "m", speaker: "Client", originalText: "We need booking" }],
      evidence: [{ id: "e", requirementId: "r", messageId: "m", quoteText: "payments", startOffset: 0, endOffset: 8, matchKind: "exact", selected: true, humanConfirmed: true }],
      assessments: [{ id: "a", label: "supported", evidenceIds: ["e"] }],
      candidates: [{ id: "r", origin: "client", kind: "requirement", reviewState: "approved", status: "confirmed", assessmentId: "a" }],
    }] } as unknown as BackupPayload;
    const item = distrustBackup(forged).projects[0];
    expect(item.candidates[0]).toMatchObject({ reviewState: "unreviewed", status: "unclear", approvedBy: null });
    expect(item.assessments[0].label).toBe("uncertain");
    expect(item.evidence[0]).toMatchObject({ matchKind: "fuzzy", humanConfirmed: false });
  });
});
