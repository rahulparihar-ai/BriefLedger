import { NextResponse } from "next/server";
import { buildSessionCookieHeader, findOrCreateDemoUser } from "@/lib/server/auth";
import { seedDemoProjectForUser } from "@/lib/server/projects";
import { apiError, rejectCrossSite } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const csrf = rejectCrossSite(request, "auth_demo");
  if (csrf) return csrf;
  try {
    const { user, token } = findOrCreateDemoUser();
    const demoBundle = await seedDemoProjectForUser(user);
    return NextResponse.json({ user, demoProjectId: demoBundle.project.id }, {
      headers: { "Set-Cookie": buildSessionCookieHeader(token, request), "Cache-Control": "no-store" },
    });
  } catch (error) {
    return apiError(error, "Could not start demo workspace.");
  }
}
