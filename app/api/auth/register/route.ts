import { consumeSharedLimit } from "@/lib/server/shared-limit";
import { NextResponse } from "next/server";
import { z } from "zod";
import { buildSessionCookieHeader, registerUser } from "@/lib/server/auth";
import { readJsonBody } from "@/lib/api/read-json";
import { apiError, rejectCrossSite } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const RegisterSchema = z.object({
  name: z.string().trim().min(1).max(120),
  email: z.string().trim().email().max(160),
  password: z.string().min(8).max(200),
}).strict();

export async function POST(request: Request) {
  const csrf = rejectCrossSite(request, "auth_register");
  if (csrf) return csrf;
  const input = await readJsonBody(request, 10_000);
  if (!input.ok) return input.response;
  const parsed = RegisterSchema.safeParse(input.body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid registration details." }, { status: 400 });
  }
  if (!consumeSharedLimit("register", 30, 3_600_000)) return NextResponse.json({ error: "Too many attempts. Try again later." }, { status: 429 });
  try {
    const { user, token } = registerUser(parsed.data);
    return NextResponse.json({ user }, {
      status: 201,
      headers: { "Set-Cookie": buildSessionCookieHeader(token, request), "Cache-Control": "no-store" },
    });
  } catch (error) {
    return apiError(error, "Could not create account.");
  }
}
