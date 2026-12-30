import { NextResponse } from "next/server";
import { z } from "zod";
import { ProjectTypeSchema } from "@/lib/domain/types";
import { requireUser } from "@/lib/server/auth";
import { deleteServerProject, getProjectBundleForUser, updateServerProject } from "@/lib/server/projects";
import { readJsonBody } from "@/lib/api/read-json";
import { apiError, rejectCrossSite } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UpdateSchema = z.object({
  title: z.string().trim().min(1).max(80),
  type: ProjectTypeSchema,
  clientName: z.string().max(120).optional(),
  clientEmail: z.string().max(160).optional(),
  teamId: z.string().min(1).max(128).nullable().optional(),
  expectedVersion: z.number().int().positive().optional(),
}).strict();

export async function GET(request: Request, context: { params: Promise<{ projectId: string }> }) {
  try {
    const user = requireUser(request);
    const { projectId } = await context.params;
    const bundle = getProjectBundleForUser(user.id, projectId, true);
    return NextResponse.json({ bundle }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return apiError(error, "Could not load project.");
  }
}

export async function PATCH(request: Request, context: { params: Promise<{ projectId: string }> }) {
  const csrf = rejectCrossSite(request, "project_update");
  if (csrf) return csrf;
  try {
    const user = requireUser(request);
    const { projectId } = await context.params;
    const input = await readJsonBody(request, 20_000);
    if (!input.ok) return input.response;
    const parsed = UpdateSchema.safeParse(input.body);
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid project update." }, { status: 400 });
    const project = updateServerProject(user, projectId, parsed.data);
    return NextResponse.json({ project }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return apiError(error, "Could not update project.");
  }
}

export async function DELETE(request: Request, context: { params: Promise<{ projectId: string }> }) {
  const csrf = rejectCrossSite(request, "project_delete");
  if (csrf) return csrf;
  try {
    const user = requireUser(request);
    const { projectId } = await context.params;
    deleteServerProject(user, projectId);
    return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return apiError(error, "Could not delete project.");
  }
}
