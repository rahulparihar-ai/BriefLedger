import { COOKIE, isCrossSite, revokeSession } from "../../lib/security/session";

export const runtime = "nodejs";

export function POST(request: Request) {
  if (isCrossSite(request)) return new Response("Request refused.", { status: 403 });
  revokeSession(request);
  return new Response(null, { status: 303, headers: { Location: "/login", "Set-Cookie": `${COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0` } });
}
