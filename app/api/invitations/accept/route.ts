import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/server/auth";
import { acceptTeamInvitation } from "@/lib/server/teams";
import { readJsonBody } from "@/lib/api/read-json";
import { apiError, rejectCrossSite } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const AcceptSchema = z.object({ token: z.string().min(10).max(200) }).strict();

export async function POST(request: Request) {
  const csrf = rejectCrossSite(request, "invite_accept");
  if (csrf) return csrf;
  try {
    const user = requireUser(request);
    const input = await readJsonBody(request, 10_000);
    if (!input.ok) return input.response;
    const parsed = AcceptSchema.safeParse(input.body);
    if (!parsed.success) return NextResponse.json({ error: "Invalid invitation token." }, { status: 400 });
    const result = acceptTeamInvitation(user, parsed.data.token);
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return apiError(error, "Could not accept invitation.");
  }
}
