import { NextResponse } from "next/server";
import { getDbBackendInfo } from "@/lib/server/db/sqlite";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET() {
  try {
    const db = getDbBackendInfo();
    return NextResponse.json({
      ok: true,
      backend: db.backend,
      schemaVersion: db.schemaVersion,
      timestamp: new Date().toISOString(),
    }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ ok: false, error: "Database unavailable" }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
