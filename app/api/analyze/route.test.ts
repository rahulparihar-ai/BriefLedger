import { afterEach, describe, expect, it } from "vitest";

import { NextRequest } from "next/server";
import { POST } from "./route";

function request(body: string, headers: Record<string, string> = {}) {
  return new NextRequest("http://localhost/api/analyze", { method: "POST", headers: { "content-type": "application/json", ...headers }, body });
}

describe("POST /api/analyze", () => {
  const originalApiKey = process.env.GEMINI_API_KEY;
  afterEach(() => {
    if (originalApiKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = originalApiKey;
  });

  it("rejects malformed JSON and invalid schemas", async () => {
    expect((await POST(request("{"))).status).toBe(400);
    expect((await POST(request(JSON.stringify({ projectId: "p1", projectType: "Website", messages: [] })))).status).toBe(400);
  });

  it("rejects an oversized body before calling the model", async () => {
    const oversized = request(" ".repeat(20), { "content-length": "1000001" });
    expect((await POST(oversized)).status).toBe(413);
  });

  it("returns an actionable missing-key error", async () => {
    delete process.env.GEMINI_API_KEY;
    const response = await POST(request(JSON.stringify({ projectId: "p1", projectType: "Website", messages: [{ id: "m1", sequence: 1, speaker: "Client", text: "We need a studio website." }] })));
    expect(response.status).toBe(503);
    expect((await response.json()).code).toBe("missing_configuration");
  });

  it("limits repeated analysis requests from the same client", async () => {
    delete process.env.GEMINI_API_KEY;
    const headers = { "x-forwarded-for": "203.0.113.45" };
    const body = JSON.stringify({ projectId: "p1", projectType: "Website", messages: [{ id: "m1", sequence: 1, speaker: "Client", text: "We need a studio website." }] });
    for (let count = 0; count < 5; count += 1) await POST(request(body, headers));
    const response = await POST(request(body, headers));
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("60");
  });
});
