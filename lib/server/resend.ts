export type SendResult = { ok: true; id: string | null } | { ok: false; error: string };

export function emailConfig() {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from = process.env.EMAIL_FROM?.trim();
  return apiKey && from ? { apiKey, from } : null;
}

/** "ok" means Resend accepted the message, not that it was delivered. */
export async function sendViaResend(
  message: { to: string; subject: string; text: string; idempotencyKey: string },
  config: { apiKey: string; from: string },
  fetcher: typeof fetch = fetch,
): Promise<SendResult> {
  try {
    const res = await fetcher("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${config.apiKey}`, "Content-Type": "application/json", "Idempotency-Key": message.idempotencyKey },
      body: JSON.stringify({ from: config.from, to: [message.to], subject: message.subject, text: message.text }),
      signal: AbortSignal.timeout(10_000),
    });
    const json = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
    return res.ok ? { ok: true, id: json.id ?? null } : { ok: false, error: json.message || "Email provider rejected the message." };
  } catch {
    return { ok: false, error: "No response from the email provider. Retry to confirm; the same key prevents a duplicate." };
  }
}
