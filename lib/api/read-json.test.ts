import { describe, expect, it } from "vitest";
import { readJsonBody } from "./read-json";

function request(body: string, contentType = "application/json") {
  return new Request("http://localhost/api/test", { method: "POST", headers: { "content-type": contentType }, body });
}

async function status(input: Request, maxBytes = 100) {
  const result = await readJsonBody(input, maxBytes);
  return result.ok ? 200 : result.response.status;
}

describe("readJsonBody", () => {
  it("accepts JSON within the limit", async () => {
    expect(await readJsonBody(request('{"a":"é"}', "application/json; charset=utf-8"), 100)).toEqual({ ok: true, body: { a: "é" } });
  });

  it("rejects the wrong media type, invalid JSON and oversized bytes", async () => {
    expect(await status(request("{}", "text/plain"))).toBe(415);
    expect(await status(request("{"))).toBe(400);
    expect(await status(request(JSON.stringify("é".repeat(60))))).toBe(413);
  });
});
