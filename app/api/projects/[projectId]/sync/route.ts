import { NextResponse } from "next/server";
import { ReviewRequestSchema, ScopeReceiptEditsSchema } from "@/lib/domain/types";
import { requireUser } from "@/lib/server/auth";
import { getProjectBundleForUser, recordServerReview, saveServerReceiptEdits } from "@/lib/server/projects";
import { readJsonBody } from "@/lib/api/read-json";
import { apiError, rejectCrossSite } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request, context: { params: Promise<{ projectId: string }> }) {
  const csrf = rejectCrossSite(request, "project_sync");
  if (csrf) return csrf;
  try {
    const user = requireUser(request);
    const { projectId } = await context.params;
    const input = await readJsonBody(request, 500_000);
    if (!input.ok) return input.response;
    const body = input.body as { kind?: string; payload?: unknown };

    // Security invariant: Clients may NOT submit forged AI analysis or forged "supported" assessments.
    // Analysis must run through POST /api/analyze; L2 reassessment must run through POST /api/assess.
    if (body?.kind === "analysis" || body?.kind === "assessment") {
      return NextResponse.json({
        error: "Direct client writes of AI analysis or support assessments are disabled. Use /api/analyze or /api/assess so the server verifies stored source messages.",
        code: "server_verification_required",
      }, { status: 403, headers: { "Cache-Control": "no-store" } });
    }

    if (body?.kind === "review") {
      const parsed = ReviewRequestSchema.safeParse(body.payload);
      if (!parsed.success || parsed.data.projectId !== projectId) return NextResponse.json({ error: "Invalid review request." }, { status: 400 });
      const result = recordServerReview(user, parsed.data);
      return NextResponse.json({ ...result, bundle: getProjectBundleForUser(user.id, projectId) }, { headers: { "Cache-Control": "no-store" } });
    }
    if (body?.kind === "receipt") {
      const parsed = ScopeReceiptEditsSchema.safeParse(body.payload);
      if (!parsed.success || parsed.data.projectId !== projectId) return NextResponse.json({ error: "Invalid Scope Receipt edits." }, { status: 400 });
      saveServerReceiptEdits(user, parsed.data);
      return NextResponse.json({ bundle: getProjectBundleForUser(user.id, projectId) }, { headers: { "Cache-Control": "no-store" } });
    }
    return NextResponse.json({ error: "Unknown sync action." }, { status: 400 });
  } catch (error) {
    return apiError(error, "Could not save project update.");
  }
}
