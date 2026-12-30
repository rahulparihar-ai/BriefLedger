import { emailConfig, sendViaResend } from "@/lib/server/resend";
import { NextResponse } from "next/server";
import { z } from "zod";
import { TeamRoleSchema } from "@/lib/domain/types";
import { requireUser } from "@/lib/server/auth";
import { createTeamInvitation } from "@/lib/server/teams";
import { readJsonBody } from "@/lib/api/read-json";
import { apiError, rejectCrossSite } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const InviteSchema = z.object({
  email: z.string().trim().email().max(160),
  role: TeamRoleSchema,
}).strict();

export async function POST(request: Request, context: { params: Promise<{ teamId: string }> }) {
  const csrf = rejectCrossSite(request, "team_invite");
  if (csrf) return csrf;
  try {
    const user = requireUser(request);
    const { teamId } = await context.params;
    const input = await readJsonBody(request, 10_000);
    if (!input.ok) return input.response;
    const parsed = InviteSchema.safeParse(input.body);
    if (!parsed.success) return NextResponse.json({ error: "Provide a valid email and role." }, { status: 400 });
    const { invitation, token } = createTeamInvitation(user, teamId, parsed.data);
    const origin = process.env.APP_URL?.trim().replace(/\/$/, "") || new URL(request.url).origin;
    const inviteUrl = `${origin}/invite/${token}`;
    const config = emailConfig();
    const sent = config
      ? await sendViaResend({ to: invitation.email, subject: "Your BriefLedger team invitation", text: `Join the team: ${inviteUrl}\nThis link expires in 7 days.`, idempotencyKey: `invite-${invitation.id}` }, config)
      : null;
    return NextResponse.json({
      invitation,
      inviteUrl,
      emailAccepted: !!sent?.ok,
      note: sent?.ok
        ? "Invitation email accepted by Resend (delivery not confirmed)."
        : `${sent ? "The invitation email failed." : "Email is not configured."} Copy the link and share it yourself.`,
    }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return apiError(error, "Could not create invitation.");
  }
}
