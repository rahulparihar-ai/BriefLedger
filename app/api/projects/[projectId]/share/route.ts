import { NextResponse } from "next/server";
import { z } from "zod";
import { TeamRoleSchema } from "@/lib/domain/types";
import { requireUser } from "@/lib/server/auth";
import { listProjectActivity, listProjectMembers, removeProjectMember, shareProjectWithEmail } from "@/lib/server/projects";
import { readJsonBody } from "@/lib/api/read-json";
import { apiError, rejectCrossSite } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ShareSchema = z.object({
  email: z.string().trim().email().max(160),
  role: TeamRoleSchema,
}).strict();

export async function GET(request: Request, context: { params: Promise<{ projectId: string }> }) {
  try {
    const user = requireUser(request);
    const { projectId } = await context.params;
    return NextResponse.json({
      members: listProjectMembers(user.id, projectId),
      activity: listProjectActivity(user.id, projectId),
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return apiError(error, "Could not load collaborators.");
  }
}

export async function POST(request: Request, context: { params: Promise<{ projectId: string }> }) {
  const csrf = rejectCrossSite(request, "project_share");
  if (csrf) return csrf;
  try {
    const user = requireUser(request);
    const { projectId } = await context.params;
    const input = await readJsonBody(request, 10_000);
    if (!input.ok) return input.response;
    const parsed = ShareSchema.safeParse(input.body);
    if (!parsed.success) return NextResponse.json({ error: "Provide a valid email and role." }, { status: 400 });
    const member = shareProjectWithEmail(user, projectId, parsed.data.email, parsed.data.role);
    return NextResponse.json({ member }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return apiError(error, "Could not share project.");
  }
}

export async function DELETE(request: Request, context: { params: Promise<{ projectId: string }> }) {
  const csrf = rejectCrossSite(request, "project_unshare");
  if (csrf) return csrf;
  try {
    const user = requireUser(request);
    const { projectId } = await context.params;
    const userId = new URL(request.url).searchParams.get("userId") ?? "";
    if (!userId) return NextResponse.json({ error: "Missing userId." }, { status: 400 });
    removeProjectMember(user, projectId, userId);
    return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return apiError(error, "Could not remove collaborator.");
  }
}
