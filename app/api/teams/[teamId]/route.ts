import { NextResponse } from "next/server";
import { z } from "zod";
import { TeamRoleSchema } from "@/lib/domain/types";
import { requireUser } from "@/lib/server/auth";
import { listTeamActivity, listTeamInvitations, listTeamMembers, removeTeamMember, updateTeamMemberRole } from "@/lib/server/teams";
import { readJsonBody } from "@/lib/api/read-json";
import { apiError, rejectCrossSite } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const RoleUpdateSchema = z.object({ userId: z.string().min(1).max(128), role: TeamRoleSchema }).strict();

export async function GET(request: Request, context: { params: Promise<{ teamId: string }> }) {
  try {
    const user = requireUser(request);
    const { teamId } = await context.params;
    const members = listTeamMembers(user.id, teamId);
    const activity = listTeamActivity(user.id, teamId);
    let invitations: ReturnType<typeof listTeamInvitations> = [];
    try { invitations = listTeamInvitations(user.id, teamId); } catch { invitations = []; }
    return NextResponse.json({ members, invitations, activity }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return apiError(error, "Could not load team details.");
  }
}

export async function PATCH(request: Request, context: { params: Promise<{ teamId: string }> }) {
  const csrf = rejectCrossSite(request, "team_role_update");
  if (csrf) return csrf;
  try {
    const user = requireUser(request);
    const { teamId } = await context.params;
    const input = await readJsonBody(request, 10_000);
    if (!input.ok) return input.response;
    const parsed = RoleUpdateSchema.safeParse(input.body);
    if (!parsed.success) return NextResponse.json({ error: "Provide a valid userId and role." }, { status: 400 });
    updateTeamMemberRole(user, teamId, parsed.data.userId, parsed.data.role);
    return NextResponse.json({ members: listTeamMembers(user.id, teamId) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return apiError(error, "Could not update member role.");
  }
}

export async function DELETE(request: Request, context: { params: Promise<{ teamId: string }> }) {
  const csrf = rejectCrossSite(request, "team_member_remove");
  if (csrf) return csrf;
  try {
    const user = requireUser(request);
    const { teamId } = await context.params;
    const userId = new URL(request.url).searchParams.get("userId") ?? "";
    if (!userId) return NextResponse.json({ error: "Missing userId." }, { status: 400 });
    removeTeamMember(user, teamId, userId);
    return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return apiError(error, "Could not remove team member.");
  }
}
