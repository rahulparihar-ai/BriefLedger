import "server-only";
import { NextResponse } from "next/server";
import { AuthError } from "@/lib/server/auth";
import { PermissionError } from "@/lib/server/permissions";
import { ConflictError } from "@/lib/server/projects";
import { isCrossSite, logSecurity } from "@/lib/security/session";

export function rejectCrossSite(request: Request, route: string): NextResponse | null {
  if (!isCrossSite(request)) return null;
  logSecurity("cross_site_blocked", route);
  return NextResponse.json(
    { error: "Cross-site requests are not allowed.", code: "cross_site" },
    { status: 403, headers: { "Cache-Control": "no-store" } },
  );
}

export function apiError(error: unknown, fallback = "Request failed."): NextResponse {
  if (error instanceof AuthError) {
    return NextResponse.json({ error: error.message, code: error.code }, { status: error.status, headers: { "Cache-Control": "no-store" } });
  }
  if (error instanceof PermissionError) {
    return NextResponse.json({ error: error.message, code: error.code }, { status: error.status, headers: { "Cache-Control": "no-store" } });
  }
  if (error instanceof ConflictError) {
    return NextResponse.json({ error: error.message, code: error.code, latest: error.latest ?? null }, { status: error.status, headers: { "Cache-Control": "no-store" } });
  }
  console.error("BriefLedger API error:", error instanceof Error ? error.message : error);
  return NextResponse.json({ error: fallback, code: "internal_error" }, { status: 500, headers: { "Cache-Control": "no-store" } });
}
