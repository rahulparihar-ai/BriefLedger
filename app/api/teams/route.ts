import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/server/auth";
import { createTeam, listUserTeams } from "@/lib/server/teams";
import { readJsonBody } from "@/lib/api/read-json";
import { apiError, rejectCrossSite } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CreateTeamSchema = z.object({ name: z.string().trim().min(1).max(100) }).strict();

export function GET(request: Request) {
  try {
    const user = requireUser(request);
    return NextResponse.json({ teams: listUserTeams(user.id) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return apiError(error, "Could not load teams.");
  }
}

export async function POST(request: Request) {
  const csrf = rejectCrossSite(request, "teams_create");
  if (csrf) return csrf;
  try {
    const user = requireUser(request);
    const input = await readJsonBody(request, 10_000);
    if (!input.ok) return input.response;
    const parsed = CreateTeamSchema.safeParse(input.body);
    if (!parsed.success) return NextResponse.json({ error: "Enter a team name (1–100 characters)." }, { status: 400 });
    const team = createTeam(user, parsed.data.name);
    return NextResponse.json({ team }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return apiError(error, "Could not create team.");
  }
}
