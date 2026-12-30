import { getDb } from "@/lib/server/db/sqlite";
import { verifyWebhook } from "@/lib/server/resend-webhook";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const secret = process.env.RESEND_WEBHOOK_SECRET?.trim();
  if (!secret) return Response.json({ error: "Webhook is not configured." }, { status: 503 });
  const body = await request.text();
  if (body.length > 100_000 || !verifyWebhook(body, request.headers, secret)) return Response.json({ error: "Invalid signature." }, { status: 401 });
  let event: { type?: string; data?: { email_id?: string } };
  try { event = JSON.parse(body); } catch { return Response.json({ error: "Invalid body." }, { status: 400 }); }
  const status = event.type === "email.delivered" ? "delivered" : event.type === "email.bounced" || event.type === "email.failed" ? "failed" : null;
  // Only "sent" rows change, so replayed events have no effect.
  if (status && event.data?.email_id) {
    getDb().prepare("UPDATE communications SET status = ? WHERE provider_message_id = ? AND status = 'sent'").run(status, event.data.email_id);
  }
  return Response.json({ ok: true });
}
