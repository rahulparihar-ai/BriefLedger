import { NextResponse } from "next/server";
import { z } from "zod";
import { ReassessRequestSchema } from "@/lib/domain/types";
import { assessSupport, GeminiConfigurationError, GeminiResponseError } from "@/lib/ai/gemini";
import { locateEvidence } from "@/lib/evidence/match";
import { isClientSpeaker, quoteContext } from "@/lib/evidence/verify";
import { redactPersonalData } from "@/lib/privacy/redact";
import { aiGuard } from "@/lib/server/ai-guard";
import { consumeRateLimit } from "@/lib/api/rate-limit";
import { readJsonBody } from "@/lib/api/read-json";
import { getCurrentUser } from "@/lib/server/auth";
import { getDb } from "@/lib/server/db/sqlite";
import { getProjectBundleForUser, saveServerAssessment } from "@/lib/server/projects";
import { requireProjectRole, PermissionError } from "@/lib/server/permissions";
import { AuthError } from "@/lib/server/auth";
import { ConflictError } from "@/lib/server/projects";
import { apiError } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const AuthoritativeAssessSchema = z.object({
  projectId: z.string().min(1).max(128),
  requirementId: z.string().min(1).max(128),
  claimText: z.string().trim().min(1).max(1_000).optional(),
  evidenceIds: z.array(z.string().min(1).max(128)).min(1).max(5).optional(),
}).strict();

function projectExistsOnServer(projectId: string): boolean {
  const row = getDb().prepare("SELECT id FROM projects WHERE id = ?").get(projectId);
  return !!row;
}

export async function POST(request: Request) {
  const denied = aiGuard(request);
  if (denied) return denied;
  if (!consumeRateLimit(request, "assess", 10)) {
    return NextResponse.json({ error: "Support assessment limit reached for this minute. Wait before retrying.", code: "rate_limited" }, { status: 429, headers: { "Retry-After": "60" } });
  }
  const input = await readJsonBody(request, 200_000);
  if (!input.ok) return input.response;

  const user = getCurrentUser(request);
  const rawBody = input.body as { projectId?: string; evidence?: Array<{ evidenceId: string; messageId: string; sourceText?: string; quoteText?: string }> } | null;
  const serverProject = typeof rawBody?.projectId === "string" && projectExistsOnServer(rawBody.projectId);

  // Authoritative server-stored source verification path (prevents browser-manufactured sourceText).
  if (serverProject) {
    try {
      if (!user) {
        return NextResponse.json({ error: "Sign in to assess server-stored requirements.", code: "unauthenticated" }, { status: 401 });
      }
      const projectId = rawBody!.projectId!;
      requireProjectRole(user.id, projectId, "EDITOR");

      const legacyParsed = ReassessRequestSchema.safeParse(input.body);
      const authParsed = AuthoritativeAssessSchema.safeParse(input.body);
      if (!legacyParsed.success && !authParsed.success) {
        return NextResponse.json({ error: "Assessment input is invalid.", details: authParsed.error.issues.slice(0, 5).map((i) => i.message) }, { status: 400 });
      }

      const requirementId = legacyParsed.success ? legacyParsed.data.requirementId : authParsed.data!.requirementId;
      const bundle = getProjectBundleForUser(user.id, projectId, false);
      const candidate = bundle.candidates.find((c) => c.id === requirementId);
      if (!candidate) return NextResponse.json({ error: "Requirement not found in this project.", code: "not_found" }, { status: 404 });

      const messageById = new Map(bundle.messages.map((m) => [m.id, m]));
      const spanById = new Map(bundle.evidence.map((s) => [s.id, s]));

      const targetEvidenceIds = legacyParsed.success
        ? legacyParsed.data.evidence.map((e) => e.evidenceId)
        : authParsed.data!.evidenceIds ?? bundle.evidence.filter((s) => s.requirementId === requirementId && s.selected).map((s) => s.id);

      if (!targetEvidenceIds.length) {
        return NextResponse.json({ error: "Select or relink a verified source span before assessing support.", code: "missing_evidence" }, { status: 400 });
      }

      // If browser also sent sourceText (legacy payload), reject any attempt to tamper with stored originalText.
      if (legacyParsed.success) {
        for (const item of legacyParsed.data.evidence) {
          const storedMsg = messageById.get(item.messageId);
          if (!storedMsg || storedMsg.originalText !== item.sourceText) {
            return NextResponse.json({
              error: "Submitted source text does not match the authoritative stored client message.",
              code: "source_tampered",
            }, { status: 409 });
          }
        }
      }

      const evidenceIds: string[] = [];
      const statements: string[] = [];
      const contexts: string[] = [];
      for (const evId of targetEvidenceIds) {
        const span = spanById.get(evId);
        if (!span || span.requirementId !== requirementId) {
          return NextResponse.json({ error: "Evidence reference does not belong to this requirement.", code: "invalid_evidence" }, { status: 409 });
        }
        const storedMsg = messageById.get(span.messageId);
        if (!storedMsg || !isClientSpeaker(storedMsg.speaker)) {
          return NextResponse.json({ error: "Evidence must come from a stored client message.", code: "non_client_source" }, { status: 409 });
        }
        const storedSlice = storedMsg.originalText.slice(span.startOffset, span.endOffset);
        if (storedSlice !== span.quoteText) {
          return NextResponse.json({ error: "Stored quote does not match the original client message.", code: "source_mismatch" }, { status: 409 });
        }
        evidenceIds.push(span.id);
        statements.push(redactPersonalData(storedSlice).text);
        contexts.push(quoteContext(redactPersonalData(storedMsg.originalText).text, redactPersonalData(storedSlice).text));
      }

      const claimText = candidate.claimText;
      const result = await assessSupport([{ requirementIndex: 0, claimText: redactPersonalData(claimText).text, statements, contexts }]);
      const assessment = result.output.assessments.find((item) => item.requirementIndex === 0);
      if (!assessment) {
        return NextResponse.json({ error: "Gemini did not return a support assessment. Try again.", code: "missing_assessment" }, { status: 502 });
      }
      saveServerAssessment(user, {
        projectId,
        requirementId,
        claimText,
        evidenceIds,
        label: assessment.label,
        explanation: assessment.explanation,
        modelVersion: result.modelVersion,
      });
      return NextResponse.json({
        evidenceIds,
        label: assessment.label,
        explanation: assessment.explanation,
        modelVersion: result.modelVersion,
        bundle: getProjectBundleForUser(user.id, projectId, false),
      }, { headers: { "Cache-Control": "no-store" } });
    } catch (error) {
      if (error instanceof AuthError || error instanceof PermissionError || error instanceof ConflictError) {
        return apiError(error, "Support assessment denied.");
      }
      if (error instanceof GeminiConfigurationError) return NextResponse.json({ error: error.message, code: "missing_configuration" }, { status: 503 });
      if (error instanceof GeminiResponseError) return NextResponse.json({ error: "Gemini returned an unusable support assessment. Try again.", code: "invalid_model_response" }, { status: 502 });
      const status = typeof error === "object" && error !== null && "status" in error ? Number((error as { status?: unknown }).status) : 0;
      if (status === 429) return NextResponse.json({ error: "Gemini is rate limiting requests. Wait a moment and retry.", code: "provider_rate_limited" }, { status: 429, headers: { "Retry-After": "30" } });
      if (status === 401 || status === 403) return NextResponse.json({ error: "Gemini rejected the server credential. Check GEMINI_API_KEY in .env.local.", code: "provider_auth" }, { status: 502 });
      return apiError(error, "Support assessment failed.");
    }
  }

  // Local / IndexedDB mode fallback (non-server projects; explicitly documented as browser-local).
  const parsed = ReassessRequestSchema.safeParse(input.body);
  if (!parsed.success) return NextResponse.json({ error: "Assessment input is invalid.", details: parsed.error.issues.slice(0, 5).map((issue) => issue.message) }, { status: 400 });

  const evidenceIds: string[] = [];
  const statements: string[] = [];
  const contexts: string[] = [];
  for (const item of parsed.data.evidence) {
    const exact = locateEvidence(item.quoteText, [{
      id: item.messageId,
      projectId: parsed.data.projectId,
      sequence: 1,
      speaker: "Client",
      originalText: item.sourceText,
      contentHash: "0".repeat(64),
      createdAt: new Date().toISOString(),
    }], item.messageId).find((match) => match.matchKind === "exact");
    if (!exact) return NextResponse.json({ error: "A selected source quote no longer matches its original message.", code: "source_mismatch" }, { status: 409 });
    evidenceIds.push(item.evidenceId);
    statements.push(redactPersonalData(exact.quoteText).text);
    contexts.push(quoteContext(redactPersonalData(item.sourceText).text, redactPersonalData(exact.quoteText).text));
  }

  try {
    const safeClaimText = redactPersonalData(parsed.data.claimText).text;
    const result = await assessSupport([{ requirementIndex: 0, claimText: safeClaimText, statements, contexts }]);
    const assessment = result.output.assessments.find((item) => item.requirementIndex === 0);
    if (!assessment) return NextResponse.json({ error: "Gemini did not return a support assessment. Try again.", code: "missing_assessment" }, { status: 502 });
    return NextResponse.json({ evidenceIds, label: assessment.label, explanation: assessment.explanation, modelVersion: result.modelVersion }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof GeminiConfigurationError) return NextResponse.json({ error: error.message, code: "missing_configuration" }, { status: 503 });
    if (error instanceof GeminiResponseError) return NextResponse.json({ error: "Gemini returned an unusable support assessment. Try again.", code: "invalid_model_response" }, { status: 502 });
    const status = typeof error === "object" && error !== null && "status" in error ? Number((error as { status?: unknown }).status) : 0;
    if (status === 429) return NextResponse.json({ error: "Gemini is rate limiting requests. Wait a moment and retry.", code: "provider_rate_limited" }, { status: 429, headers: { "Retry-After": "30" } });
    if (status === 401 || status === 403) return NextResponse.json({ error: "Gemini rejected the server credential. Check GEMINI_API_KEY in .env.local.", code: "provider_auth" }, { status: 502 });
    console.error("BriefLedger support reassessment failed", error instanceof Error ? error.name : "UnknownError");
    return NextResponse.json({ error: "Support assessment could not reach Gemini. Retry shortly.", code: "provider_unavailable" }, { status: 502 });
  }
}
