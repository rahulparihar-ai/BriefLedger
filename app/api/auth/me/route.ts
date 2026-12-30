import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/server/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request) {
  const user = getCurrentUser(request);
  return NextResponse.json({ user }, { headers: { "Cache-Control": "no-store" } });
}
