import { NextResponse } from "next/server";
import { getStorageAdapterStatus } from "@/lib/server/db/adapter";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET() {
  const adapter = getStorageAdapterStatus();
  const geminiConfigured = !!process.env.GEMINI_API_KEY?.trim();
  const emailConfigured = !!(process.env.RESEND_API_KEY?.trim() && process.env.EMAIL_FROM?.trim());
  return NextResponse.json({
    storage: {
      backend: adapter.activeDriver,
      schemaVersion: adapter.schemaVersion,
      postgresUrlConfigured: adapter.configuredDatabaseUrl,
      postgresDriverInstalled: adapter.postgresDriverInstalled,
      syncScope: "server_sqlite_single_instance",
      note: adapter.note,
    },
    integrations: {
      geminiConfigured,
      emailProvider: emailConfigured ? "resend" : null,
      emailConfigured,
    },
  }, { headers: { "Cache-Control": "no-store" } });
}
