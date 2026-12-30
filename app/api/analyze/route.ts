import { NextResponse, type NextRequest } from "next/server";
import { AnalysisRequestSchema } from "@/lib/domain/types";
import { analyzeConversation } from "@/lib/ai/analyze-conversation";
import { GeminiConfigurationError, GeminiResponseError } from "@/lib/ai/gemini";
import { aiGuard } from "@/lib/server/ai-guard";
import { consumeRateLimit } from "@/lib/api/rate-limit";
import { readJsonBody } from "@/lib/api/read-json";
import { getCurrentUser, AuthError } from "@/lib/server/auth";
import { getDb } from "@/lib/server/db/sqlite";
import { ConflictError, getProjectBundleForUser, persistServerAnalysis } from "@/lib/server/projects";
import { PermissionError, requireProjectRole } from "@/lib/server/permissions";
import { apiError } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 1_000_000;

function projectExistsOnServer(projectId: string): boolean {
  return !!getDb().prepare("SELECT id FROM projects WHERE id = ?").get(projectId);
}

function safeProviderError(error: unknown): NextResponse {
  if (error instanceof GeminiConfigurationError) return NextResponse.json({ error: error.message, code: "missing_configuration" }, { status: 503 });
  if (error instanceof GeminiResponseError) return NextResponse.json({ error: "Gemini returned an unusable response. Your saved conversation is unchanged; try analysis again.", code: "invalid_model_response" }, { status: 502 });
  const status = typeof error === "object" && error !== null && "status" in error ? Number((error as { status?: unknown }).status) : 0;
  if (status === 429) return NextResponse.json({ error: "Gemini is rate limiting requests. Wait a moment and retry.", code: "provider_rate_limited" }, { status: 429, headers: { "Retry-After": "30" } });
  if (status === 401 || status === 403) return NextResponse.json({ error: "Gemini rejected the server credential. Check GEMINI_API_KEY in .env.local.", code: "provider_auth" }, { status: 502 });
  return NextResponse.json({ error: "Analysis could not reach Gemini. Your saved conversation is unchanged; retry shortly.", code: "provider_unavailable" }, { status: 502 });
}

export async function POST(request: NextRequest) {
  const denied = aiGuard(request);
  if (denied) return denied;
  if (!consumeRateLimit(request, "analyze")) return NextResponse.json({ error: "Analysis limit reached for this minute. Wait before retrying.", code: "rate_limited" }, { status: 429, headers: { "Retry-After": "60" } });

  const input = await readJsonBody(request, MAX_BODY_BYTES);
  if (!input.ok) return input.response;

  const parsed = AnalysisRequestSchema.safeParse(input.body);
  if (!parsed.success) return NextResponse.json({ error: "Conversation input is invalid or exceeds a supported limit.", code: "invalid_input", details: parsed.error.issues.slice(0, 8).map((issue) => issue.message) }, { status: 400 });

  const user = getCurrentUser(request);
  const serverProject = projectExistsOnServer(parsed.data.projectId);

  if (serverProject) {
    try {
      if (!user) {
        return NextResponse.json({ error: "Sign in to analyze server-stored projects.", code: "unauthenticated" }, { status: 401 });
      }
      requireProjectRole(user.id, parsed.data.projectId, "EDITOR");
      const bundle = getProjectBundleForUser(user.id, parsed.data.projectId, false);
      if (!bundle.messages.length) {
        return NextResponse.json({ error: "Save source messages on the server before running analysis.", code: "no_messages" }, { status: 400 });
      }
      // Authoritative stored messages only — ignore any altered browser text/speaker labels.
      const result = await analyzeConversation({
        projectId: bundle.project.id,
        projectType: bundle.project.type,
        messages: bundle.messages.map((m) => ({ id: m.id, sequence: m.sequence, speaker: m.speaker, text: m.originalText })),
      });
      persistServerAnalysis(user, result);
      return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
    } catch (error) {
      if (error instanceof AuthError || error instanceof PermissionError || error instanceof ConflictError) {
        return apiError(error, "Analysis denied.");
      }
      console.error("BriefLedger analysis request failed", error instanceof Error ? error.name : "UnknownError");
      return safeProviderError(error);
    }
  }

  try {
    const result = await analyzeConversation(parsed.data);
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("BriefLedger analysis request failed", error instanceof Error ? error.name : "UnknownError");
    return safeProviderError(error);
  }
}
