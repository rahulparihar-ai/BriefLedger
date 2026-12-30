import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

// Single-operator access gate. It does not provide user accounts or per-project authorization.
export const COOKIE = "bl_session";
export const SESSION_SECONDS = 8 * 60 * 60;
const revoked = new Map<string, number>(); // per process only

export function authSettings() {
  const password = process.env.APP_ACCESS_PASSWORD ?? "";
  const secret = process.env.SESSION_SECRET ?? "";
  return { password, secret, configured: password.length >= 12 && secret.length >= 32, partial: !!(password || secret) };
}

export function logSecurity(event: string, route: string) {
  console.warn(JSON.stringify({ security: event, route, at: new Date().toISOString() }));
}

const digest = (value: string) => createHash("sha256").update(value).digest();
export const passwordMatches = (given: string, expected: string) => timingSafeEqual(digest(given), digest(expected));

// The password is part of the key, so changing it ends existing sessions.
function sign(payload: string): string {
  const { secret, password } = authSettings();
  return createHmac("sha256", secret).update(`${payload}.${password}`).digest("base64url");
}

export function createToken(now = Date.now()): string {
  const payload = `${Math.floor(now / 1000) + SESSION_SECONDS}.${randomBytes(16).toString("base64url")}`;
  return `${payload}.${sign(payload)}`;
}

function readToken(request: Request): string {
  const match = (request.headers.get("cookie") ?? "").match(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]*)`));
  return match?.[1] ?? "";
}

export function hasSession(request: Request, now = Date.now()): boolean {
  const [expires, nonce, signature, extra] = readToken(request).split(".");
  if (!signature || extra !== undefined || !authSettings().configured) return false;
  if (!passwordMatches(signature, sign(`${expires}.${nonce}`))) return false;
  return Number(expires) > now / 1000 && !revoked.has(nonce);
}

export function revokeSession(request: Request, now = Date.now()) {
  if (!hasSession(request, now)) return;
  const [expires, nonce] = readToken(request).split(".");
  for (const [key, until] of revoked) if (until <= now / 1000) revoked.delete(key);
  revoked.set(nonce, Number(expires));
}

export function isCrossSite(request: Request): boolean {
  if (request.headers.get("sec-fetch-site") === "cross-site") return true;
  const origin = request.headers.get("origin");
  if (!origin) return false;
  try {
    return new URL(origin).host !== (request.headers.get("host") ?? new URL(request.url).host);
  } catch {
    return true;
  }
}

const deny = (status: number, code: string, error: string) => Response.json({ error, code }, { status, headers: { "Cache-Control": "no-store" } });

/** Call first in every protected route. Returns a response when the request must be refused. */
export function guard(request: Request, route: string): Response | null {
  if (isCrossSite(request)) {
    logSecurity("cross_site_blocked", route);
    return deny(403, "cross_site", "Cross-site requests are not allowed.");
  }
  const settings = authSettings();
  if (!settings.configured) {
    // Open only for local development with nothing set; otherwise fail closed.
    if (!settings.partial && process.env.NODE_ENV !== "production") return null;
    return deny(503, "access_not_configured", "Set APP_ACCESS_PASSWORD (12+ characters) and SESSION_SECRET (32+ characters) on the server.");
  }
  if (hasSession(request)) return null;
  logSecurity("unauthenticated", route);
  return deny(401, "unauthenticated", "Sign in at /login, then retry.");
}
