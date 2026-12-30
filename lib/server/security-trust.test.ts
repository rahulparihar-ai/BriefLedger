import { confirmEmail, createVerificationToken } from "./email-verification";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const { assessSupportMock } = vi.hoisted(() => ({ assessSupportMock: vi.fn() }));
vi.mock("@/lib/ai/gemini", () => ({
  assessSupport: assessSupportMock,
  extractConversation: vi.fn(),
  GeminiConfigurationError: class GeminiConfigurationError extends Error {},
  GeminiResponseError: class GeminiResponseError extends Error {},
}));

import { resetDbForTests } from "@/lib/server/db/sqlite";
import { buildSessionCookieHeader, registerUser } from "@/lib/server/auth";
import {
  appendServerMessages,
  createServerProject,
  exportUserBackup,
  getProjectBundleForUser,
  importBackupForUser,
  recordServerReview,
  seedDemoProjectForUser,
} from "@/lib/server/projects";
import { createTeam, createTeamInvitation, acceptTeamInvitation } from "@/lib/server/teams";
import { buildScopeReceiptMarkdown } from "@/lib/receipt/format";
import { generateScopeReceiptPdf } from "@/lib/receipt/pdf";
import { POST as syncPost } from "@/app/api/projects/[projectId]/sync/route";
import { POST as assessPost } from "@/app/api/assess/route";

describe("evidence trust, RBAC, review lifecycle, and CSRF enforcement", () => {
  let tmpDir = "";
  let owner: ReturnType<typeof registerUser>;
  let viewer: ReturnType<typeof registerUser>;
  let outsider: ReturnType<typeof registerUser>;

  beforeAll(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "bl-sec-"));
    process.env.BRIEFLEDGER_DATA_DIR = tmpDir;
    resetDbForTests();
    owner = registerUser({ name: "Alice Owner", email: "alice-sec@example.com", password: "password123" });
    viewer = registerUser({ name: "Bob Viewer", email: "bob-sec@example.com", password: "password123" });
    outsider = registerUser({ name: "Eve Outsider", email: "eve-sec@example.com", password: "password123" });
  });

  afterAll(() => {
    resetDbForTests();
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { /* ignore */ }
  });

  it("blocks direct forged assessment/analysis writes via /sync and enforces CSRF", async () => {
    const project = createServerProject(owner.user, { title: "Trust Test", type: "Website" });
    const cookie = buildSessionCookieHeader(owner.token).split(";")[0];

    // Forged assessment blocked (403)
    const forgedAssessment = await syncPost(
      new Request(`http://app.test/api/projects/${project.id}/sync`, {
        method: "POST",
        headers: { host: "app.test", "content-type": "application/json", cookie },
        body: JSON.stringify({ kind: "assessment", payload: { label: "supported" } }),
      }),
      { params: Promise.resolve({ projectId: project.id }) },
    );
    expect(forgedAssessment.status).toBe(403);

    // Forged analysis blocked (403)
    const forgedAnalysis = await syncPost(
      new Request(`http://app.test/api/projects/${project.id}/sync`, {
        method: "POST",
        headers: { host: "app.test", "content-type": "application/json", cookie },
        body: JSON.stringify({ kind: "analysis", payload: {} }),
      }),
      { params: Promise.resolve({ projectId: project.id }) },
    );
    expect(forgedAnalysis.status).toBe(403);

    // Cross-site request blocked (403)
    const crossSite = await syncPost(
      new Request(`http://app.test/api/projects/${project.id}/sync`, {
        method: "POST",
        headers: { host: "app.test", origin: "https://evil.example", "content-type": "application/json", cookie },
        body: JSON.stringify({ kind: "receipt", payload: {} }),
      }),
      { params: Promise.resolve({ projectId: project.id }) },
    );
    expect(crossSite.status).toBe(403);
  });

  it("rejects browser-tampered sourceText on /api/assess against stored messages", async () => {
    const demo = await seedDemoProjectForUser(owner.user);
    const req = demo.candidates.find((c) => c.status === "needs_review")!;
    const ev = demo.evidence.find((e) => e.requirementId === req.id && e.selected)!;
    const ownerCookie = buildSessionCookieHeader(owner.token).split(";")[0];

    assessSupportMock.mockReset();
    const tampered = await assessPost(new Request("http://app.test/api/assess", {
      method: "POST",
      headers: { host: "app.test", "content-type": "application/json", cookie: ownerCookie },
      body: JSON.stringify({
        projectId: demo.project.id,
        requirementId: req.id,
        claimText: req.claimText,
        evidence: [{
          evidenceId: ev.id,
          messageId: ev.messageId,
          sourceText: "MANUFACTURED FAKE CLIENT TEXT",
          quoteText: ev.quoteText,
        }],
      }),
    }));
    expect(tampered.status).toBe(409);
    expect((await tampered.json()).code).toBe("source_tampered");
    expect(assessSupportMock).not.toHaveBeenCalled();

    // Outsider cannot assess someone else's project
    const outsiderCookie = buildSessionCookieHeader(outsider.token).split(";")[0];
    const unauth = await assessPost(new Request("http://app.test/api/assess", {
      method: "POST",
      headers: { host: "app.test", "content-type": "application/json", cookie: outsiderCookie },
      body: JSON.stringify({ projectId: demo.project.id, requirementId: req.id, evidenceIds: [ev.id] }),
    }));
    expect(unauth.status).toBe(403);
  });

  it("invalidates approval on material edit, supports reject -> reopen, blocks stale concurrency, and keeps exports honest", async () => {
    const demo = await seedDemoProjectForUser(owner.user);
    const approved = demo.candidates.find((c) => c.status === "confirmed")!;
    expect(approved.approvedBy).toBeTruthy();

    // Edit invalidates prior approval & sets uncertain assessment awaiting reassessment
    const edited = recordServerReview(owner.user, {
      projectId: demo.project.id,
      requirementId: approved.id,
      action: "edit",
      editedText: "Public café website plus full native iOS loyalty app.",
      expectedUpdatedAt: approved.updatedAt,
    });
    expect(edited.candidate.status).not.toBe("confirmed");
    expect(edited.candidate.approvedBy).toBeNull();

    // Concurrent stale update rejected (409)
    expect(() =>
      recordServerReview(owner.user, {
        projectId: demo.project.id,
        requirementId: approved.id,
        action: "note",
        note: "Stale tab write",
        expectedUpdatedAt: approved.updatedAt,
      }),
    ).toThrow(/updated by another/i);

    // Reject then reopen
    const rejected = recordServerReview(owner.user, {
      projectId: demo.project.id,
      requirementId: approved.id,
      action: "reject",
      note: "Scope expanded beyond agreement",
    });
    expect(rejected.candidate.status).toBe("rejected");

    // Exported Markdown never lists the rejected item under Confirmed
    const afterRejectBundle = getProjectBundleForUser(owner.user.id, demo.project.id);
    const md = buildScopeReceiptMarkdown(afterRejectBundle);
    const confirmedSection = md.split("## Confirmed requirements")[1]?.split("## ")[0] ?? "";
    expect(confirmedSection).not.toContain("native iOS loyalty app");
    expect(generateScopeReceiptPdf(afterRejectBundle).pageCount).toBeGreaterThanOrEqual(2);

    const reopened = recordServerReview(owner.user, {
      projectId: demo.project.id,
      requirementId: approved.id,
      action: "reopen",
    });
    expect(reopened.candidate.reviewState).toBe("unreviewed");
    expect(reopened.candidate.status).not.toBe("rejected");
  });

  it("enforces single-use team invitations, viewer read-only RBAC, and backup round-trip", async () => {
    const team = createTeam(owner.user, "QA Team");
    const invite = createTeamInvitation(owner.user, team.id, { email: viewer.user.email, role: "VIEWER" });
    confirmEmail(viewer.user.id, createVerificationToken(viewer.user.id));
    acceptTeamInvitation(viewer.user, invite.token);
    expect(() => acceptTeamInvitation(outsider.user, invite.token)).toThrow(/already been used/i);

    const proj = createServerProject(owner.user, { title: "RBAC Project", type: "E-commerce", teamId: team.id });
    await appendServerMessages(owner.user, proj.id, "Client: Need Stripe checkout.");
    await expect(() => appendServerMessages(viewer.user, proj.id, "Client: Unauthorized change.")).rejects.toThrow(/requires EDITOR/i);

    const backup = exportUserBackup(owner.user.id);
    const restored = importBackupForUser(outsider.user, backup);
    expect(restored.imported).toBeGreaterThanOrEqual(1);
  });
});
