import { describe, expect, it } from "vitest";
import { sendViaResend } from "./resend";

const msg = { to: "a@example.com", subject: "s", text: "t", idempotencyKey: "k" };
const config = { apiKey: "test", from: "b@example.com" };

describe("sendViaResend (mocked)", () => {
  it("reports acceptance, rejection and network failure", async () => {
    expect(await sendViaResend(msg, config, async () => Response.json({ id: "x" }))).toEqual({ ok: true, id: "x" });
    expect(await sendViaResend(msg, config, async () => Response.json({ message: "bad" }, { status: 422 }))).toEqual({ ok: false, error: "bad" });
    expect((await sendViaResend(msg, config, async () => { throw new Error("down"); })).ok).toBe(false);
  });
});
