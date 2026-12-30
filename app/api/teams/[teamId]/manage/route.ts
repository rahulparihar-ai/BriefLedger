import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/server/auth";
import { cancelInvitation, deleteTeam, leaveTeam, renameTeam } from "@/lib/server/teams";
import { readJsonBody } from "@/lib/api/read-json";
import { apiError, rejectCrossSite } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("rename"), name: z.string().max(100) }),
  z.object({ action: z.literal("leave") }),
  z.object({ action: z.literal("delete") }),
  z.object({ action: z.literal("cancel_invite"), invitationId: z.string().min(1).max(128) }),
]);

export async function POST(request: Request, context: { params: Promise<{ teamId: string }> }) {
  const csrf = rejectCrossSite(request, "team_manage");
  if (csrf) return csrf;
  try {
    const user = requireUser(request);
    const { teamId } = await context.params;
    const input = await readJsonBody(request, 5_000);
    if (!input.ok) return input.response;
    const parsed = Schema.safeParse(input.body);
    if (!parsed.success) return NextResponse.json({ error: "Invalid team action." }, { status: 400 });
    const data = parsed.data;
    if (data.action === "rename") renameTeam(user, teamId, data.name);
    else if (data.action === "leave") leaveTeam(user, teamId);
    else if (data.action === "delete") deleteTeam(user, teamId);
    else cancelInvitation(user, teamId, data.invitationId);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return apiError(error, "Could not update the team.");
  }
}
