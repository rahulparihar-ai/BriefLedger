import { NextResponse } from "next/server";
import { z } from "zod";
import { ProjectTypeSchema } from "@/lib/domain/types";
import { requireUser } from "@/lib/server/auth";
import { createServerProject, listAccessibleBundles } from "@/lib/server/projects";
import { searchProjectsDetailed, type ProjectSort } from "@/lib/search/projects";
import { readJsonBody } from "@/lib/api/read-json";
import { apiError, rejectCrossSite } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CreateProjectSchema = z.object({
  title: z.string().trim().min(1).max(80),
  type: ProjectTypeSchema,
  clientName: z.string().max(120).optional(),
  clientEmail: z.string().max(160).optional(),
  teamId: z.string().min(1).max(128).nullable().optional(),
}).strict();

export function GET(request: Request) {
  try {
    const user = requireUser(request);
    const url = new URL(request.url);
    const query = url.searchParams.get("q") ?? "";
    const status = url.searchParams.get("status") ?? "";
    const sort = (url.searchParams.get("sort") ?? "updated") as ProjectSort;
    const createdFrom = url.searchParams.get("createdFrom") ?? undefined;
    const createdTo = url.searchParams.get("createdTo") ?? undefined;
    const updatedFrom = url.searchParams.get("updatedFrom") ?? undefined;
    const updatedTo = url.searchParams.get("updatedTo") ?? undefined;
    const projectType = url.searchParams.get("type") ?? undefined;

    const bundles = listAccessibleBundles(user.id);
    const matches = searchProjectsDetailed(bundles, { query, status, sort, createdFrom, createdTo, updatedFrom, updatedTo, projectType });
    return NextResponse.json({
      projects: matches.map((m) => ({
        ...m.bundle.project,
        role: m.bundle.role ?? "VIEWER",
        matchedIn: m.matchedIn,
        messageCount: m.bundle.messages.length,
        candidateCount: m.bundle.candidates.length,
        confirmedCount: m.bundle.candidates.filter((c) => c.status === "confirmed").length,
      })),
      total: bundles.length,
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return apiError(error, "Could not load projects.");
  }
}

export async function POST(request: Request) {
  const csrf = rejectCrossSite(request, "projects_create");
  if (csrf) return csrf;
  try {
    const user = requireUser(request);
    const input = await readJsonBody(request, 20_000);
    if (!input.ok) return input.response;
    const parsed = CreateProjectSchema.safeParse(input.body);
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid project data." }, { status: 400 });
    const project = createServerProject(user, parsed.data);
    return NextResponse.json({ project }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return apiError(error, "Could not create project.");
  }
}
