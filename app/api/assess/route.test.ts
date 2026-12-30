import { beforeEach, describe, expect, it, vi } from "vitest";

const { assessSupport } = vi.hoisted(() => ({ assessSupport: vi.fn() }));
vi.mock("@/lib/ai/gemini", () => ({
  assessSupport,
  GeminiConfigurationError: class GeminiConfigurationError extends Error {},
  GeminiResponseError: class GeminiResponseError extends Error {},
}));

import { POST } from "./route";

function request(body: unknown) {
  return new Request("http://localhost/api/assess", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
}

describe("POST /api/assess", () => {
  beforeEach(() => assessSupport.mockReset());

  it("rejects a quote that does not match the supplied original message", async () => {
    const response = await POST(request({ projectId: "p1", requirementId: "r1", claimText: "A booking website", evidence: [{ evidenceId: "e1", messageId: "m1", sourceText: "We need a studio site.", quoteText: "We need a mobile app." }] }));
    expect(response.status).toBe(409);
    expect(assessSupport).not.toHaveBeenCalled();
  });

  it("redacts personal data in both the claim and evidence before L2 assessment", async () => {
    assessSupport.mockResolvedValue({ output: { assessments: [{ requirementIndex: 0, label: "supported", explanation: "Direct request." }] }, modelVersion: "test-model" });
    const source = "Please send booking details to hello@example.com after checkout.";
    const response = await POST(request({ projectId: "p1", requirementId: "r1", claimText: "Send booking details to hello@example.com after checkout", evidence: [{ evidenceId: "e1", messageId: "m1", sourceText: source, quoteText: source }] }));
    expect(response.status).toBe(200);
    expect(assessSupport).toHaveBeenCalledWith([{ requirementIndex: 0, claimText: "Send booking details to [EMAIL_1] after checkout", statements: ["Please send booking details to [EMAIL_1] after checkout"], contexts: ["Please send booking details to [EMAIL_1] after checkout."] }]);
  });

  it("rejects caller-supplied confirmation or approval state", async () => {
    const response = await POST(request({ projectId: "p1", requirementId: "r1", claimText: "A booking website", confirmed: true, reviewState: "approved", evidence: [{ evidenceId: "e1", messageId: "m1", sourceText: "We need a booking website.", quoteText: "We need a booking website." }] }));
    expect(response.status).toBe(400);
    expect(assessSupport).not.toHaveBeenCalled();
  });
});
