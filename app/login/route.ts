import { consumeRateLimit } from "../../lib/api/rate-limit";
import { authSettings, COOKIE, createToken, isCrossSite, logSecurity, passwordMatches, SESSION_SECONDS } from "../../lib/security/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function page(message: string, status = 200, headers: Record<string, string> = {}) {
  return new Response(`<!doctype html><html lang="en"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Sign in · BriefLedger</title>
<body style="font-family:system-ui;max-width:320px;margin:15vh auto;padding:0 16px"><h1>BriefLedger</h1><p role="status">${message}</p>
<form method="post" action="/login"><label>Access password<br><input type="password" name="password" required maxlength="200" autocomplete="current-password"></label> <button>Sign in</button></form>
<form method="post" action="/logout"><p><button>Sign out</button></p></form></body></html>`, { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", ...headers } });
}

export function GET() {
  return page("Enter the access password for this deployment.");
}

export async function POST(request: Request) {
  if (isCrossSite(request)) return page("Request refused.", 403);
  if (!consumeRateLimit(request, "login", 5)) {
    logSecurity("login_rate_limited", "login");
    return page("Too many attempts. Wait a minute.", 429, { "Retry-After": "60" });
  }
  const settings = authSettings();
  if (!settings.configured) return page("Access control is not configured on the server.", 503);
  const length = Number(request.headers.get("content-length") ?? 0);
  const body = length > 2_000 ? "" : await request.text();
  const given = body.length > 2_000 ? "" : new URLSearchParams(body).get("password") ?? "";
  if (!passwordMatches(given, settings.password)) {
    logSecurity("login_failed", "login");
    return page("Incorrect password.", 401);
  }
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return new Response(null, { status: 303, headers: { Location: "/workspace", "Cache-Control": "no-store", "Set-Cookie": `${COOKIE}=${createToken()}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_SECONDS}${secure}` } });
}
