import { NextResponse } from "next/server";
import { BackupPayloadSchema } from "@/lib/domain/types";
import { requireUser } from "@/lib/server/auth";
import { exportUserBackup, importBackupForUser } from "@/lib/server/projects";
import { readJsonBody } from "@/lib/api/read-json";
import { distrustBackup } from "@/lib/server/untrusted-backup";
import { apiError, rejectCrossSite } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request) {
  try {
    const user = requireUser(request);
    const payload = exportUserBackup(user.id);
    return new NextResponse(JSON.stringify(payload, null, 2), {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="briefledger-backup-${new Date().toISOString().slice(0, 10)}.json"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return apiError(error, "Could not export backup.");
  }
}

export async function POST(request: Request) {
  const csrf = rejectCrossSite(request, "backup_import");
  if (csrf) return csrf;
  try {
    const user = requireUser(request);
    const input = await readJsonBody(request, 5_000_000);
    if (!input.ok) return input.response;
    const parsed = BackupPayloadSchema.safeParse(input.body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid backup file format.", details: parsed.error.issues.slice(0, 5).map((i) => i.message) }, { status: 400 });
    }
    const result = importBackupForUser(user, distrustBackup(parsed.data));
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return apiError(error, "Could not import backup.");
  }
}
