import { consumeSharedLimit } from "@/lib/server/shared-limit";
import { NextResponse } from "next/server";
import { z } from "zod";
import { buildSessionCookieHeader, loginUser } from "@/lib/server/auth";
import { readJsonBody } from "@/lib/api/read-json";
import { apiError, rejectCrossSite } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const LoginSchema = z.object({
  email: z.string().trim().email().max(160),
  password: z.string().min(1).max(200),
}).strict();

export async function POST(request: Request) {
  const csrf = rejectCrossSite(request, "auth_login");
  if (csrf) return csrf;
  const input = await readJsonBody(request, 10_000);
  if (!input.ok) return input.response;
  const parsed = LoginSchema.safeParse(input.body);
  if (!parsed.success) return NextResponse.json({ error: "Enter a valid email and password." }, { status: 400 });
  if (!consumeSharedLimit(`login|${parsed.data.email.toLowerCase()}`, 10, 900_000)) return NextResponse.json({ error: "Too many attempts. Try again later." }, { status: 429 });
  try {
    const { user, token } = loginUser(parsed.data);
    return NextResponse.json({ user }, {
      headers: { "Set-Cookie": buildSessionCookieHeader(token, request), "Cache-Control": "no-store" },
    });
  } catch (error) {
    return apiError(error, "Could not sign in.");
  }
}
