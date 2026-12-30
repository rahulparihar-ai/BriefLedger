import { NextResponse } from "next/server";
import { buildClearSessionCookieHeader, logoutUser } from "@/lib/server/auth";
import { rejectCrossSite } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function POST(request: Request) {
  const csrf = rejectCrossSite(request, "auth_logout");
  if (csrf) return csrf;
  logoutUser(request);
  return NextResponse.json({ ok: true }, {
    headers: { "Set-Cookie": buildClearSessionCookieHeader(), "Cache-Control": "no-store" },
  });
}
