import { emailConfig, sendViaResend } from "@/lib/server/resend";
import { NextResponse } from "next/server";
import { z } from "zod";
import { CommunicationKindSchema, CommunicationStatusSchema } from "@/lib/domain/types";
import { requireUser } from "@/lib/server/auth";
import { getProjectBundleForUser, listProjectCommunications, saveCommunicationRecord, setCommunicationOutcome } from "@/lib/server/projects";
import { generateEmailDraftFromBundle } from "@/lib/receipt/communication";
import { readJsonBody } from "@/lib/api/read-json";
import { apiError, rejectCrossSite } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("draft"), kind: CommunicationKindSchema }).strict(),
  z.object({
    action: z.literal("save"),
    kind: CommunicationKindSchema,
    recipientEmail: z.string().max(160),
    subject: z.string().trim().min(1).max(200),
    body: z.string().trim().min(1).max(20_000),
    status: CommunicationStatusSchema.refine((s) => s !== "sent", "Use action='send' to send via provider."),
    idempotencyKey: z.string().min(1).max(128).optional(),
  }).strict(),
  z.object({
    action: z.literal("send"),
    kind: CommunicationKindSchema,
    recipientEmail: z.string().trim().email().max(160),
    subject: z.string().trim().min(1).max(200),
    body: z.string().trim().min(1).max(20_000),
    idempotencyKey: z.string().min(8).max(128),
  }).strict(),
]);

export async function GET(request: Request, context: { params: Promise<{ projectId: string }> }) {
  try {
    const user = requireUser(request);
    const { projectId } = await context.params;
    return NextResponse.json({
      communications: listProjectCommunications(user.id, projectId),
      emailConfigured: !!(process.env.RESEND_API_KEY?.trim() && process.env.EMAIL_FROM?.trim()),
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return apiError(error, "Could not load communications.");
  }
}

export async function POST(request: Request, context: { params: Promise<{ projectId: string }> }) {
  const csrf = rejectCrossSite(request, "project_comms");
  if (csrf) return csrf;
  try {
    const user = requireUser(request);
    const { projectId } = await context.params;
    const input = await readJsonBody(request, 60_000);
    if (!input.ok) return input.response;
    const parsed = ActionSchema.safeParse(input.body);
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid communication request." }, { status: 400 });

    if (parsed.data.action === "draft") {
      const bundle = getProjectBundleForUser(user.id, projectId, false);
      const draft = generateEmailDraftFromBundle(bundle, parsed.data.kind, user.name);
      return NextResponse.json({ draft }, { headers: { "Cache-Control": "no-store" } });
    }

    if (parsed.data.action === "save") {
      const saved = saveCommunicationRecord(user, {
        projectId,
        kind: parsed.data.kind,
        recipientEmail: parsed.data.recipientEmail,
        subject: parsed.data.subject,
        body: parsed.data.body,
        status: parsed.data.status,
        idempotencyKey: parsed.data.idempotencyKey ?? null,
      });
      return NextResponse.json(saved, { status: saved.deduplicated ? 200 : 201, headers: { "Cache-Control": "no-store" } });
    }

    const config = emailConfig();
    if (!config) {
      return NextResponse.json({
        error: "Email delivery provider is not configured (set RESEND_API_KEY and EMAIL_FROM). Use Copy email or Open in email app instead — no email was sent.",
        code: "email_provider_not_configured",
      }, { status: 503 });
    }

    const { kind, recipientEmail, subject, body, idempotencyKey } = parsed.data;
    const { record, deduplicated } = saveCommunicationRecord(user, {
      projectId, kind, recipientEmail, subject, body, idempotencyKey, status: "draft", provider: "resend",
    });
    if (deduplicated) {
      if (record.projectId !== projectId || record.recipientEmail !== recipientEmail.trim() || record.subject !== subject.trim() || record.body !== body) {
        return NextResponse.json({ error: "This message changed since the last attempt. Reload and send again.", code: "key_reused" }, { status: 409 });
      }
      if (record.status === "sent" || record.status === "delivered") return NextResponse.json({ record, deduplicated: true }, { headers: { "Cache-Control": "no-store" } });
    }

    // Unsent records are retried; the idempotency key stops Resend sending twice.
    const result = await sendViaResend({ to: recipientEmail, subject, text: body, idempotencyKey }, config);
    if (!result.ok) {
      setCommunicationOutcome(record.id, "failed", null);
      return NextResponse.json({ error: result.error }, { status: 502 });
    }
    const sent = setCommunicationOutcome(record.id, "sent", result.id);
    return NextResponse.json({ record: { ...record, status: "sent", providerMessageId: result.id, sentAt: sent }, deduplicated: false }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return apiError(error, "Could not handle communication request.");
  }
}
