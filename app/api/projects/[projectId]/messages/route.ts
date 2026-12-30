import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/server/auth";
import { appendServerMessages, getProjectBundleForUser } from "@/lib/server/projects";
import { readJsonBody } from "@/lib/api/read-json";
import { apiError, rejectCrossSite } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MessagesSchema = z.object({ rawText: z.string().min(1).max(100_000) }).strict();

export async function POST(request: Request, context: { params: Promise<{ projectId: string }> }) {
  const csrf = rejectCrossSite(request, "project_messages");
  if (csrf) return csrf;
  try {
    const user = requireUser(request);
    const { projectId } = await context.params;
    const input = await readJsonBody(request, 250_000);
    if (!input.ok) return input.response;
    const parsed = MessagesSchema.safeParse(input.body);
    if (!parsed.success) return NextResponse.json({ error: "Provide non-empty conversation text (up to 100,000 characters)." }, { status: 400 });
    const additions = await appendServerMessages(user, projectId, parsed.data.rawText);
    const bundle = getProjectBundleForUser(user.id, projectId, false);
    return NextResponse.json({ additions, bundle }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return apiError(error, "Could not save messages.");
  }
}
