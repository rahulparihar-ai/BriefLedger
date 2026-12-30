import { getCurrentUser } from "@/lib/server/auth";
import { authSettings, isCrossSite } from "@/lib/security/session";

const deny = (status: number, code: string, error: string) =>
  Response.json({ error, code }, { status, headers: { "Cache-Control": "no-store" } });

/** Access rule for AI routes: an account session. Anonymous use only in unconfigured local development. */
export function aiGuard(request: Request): Response | null {
  if (isCrossSite(request)) return deny(403, "cross_site", "Cross-site requests are not allowed.");
  if (getCurrentUser(request)) return null;
  if (process.env.NODE_ENV !== "production" && !authSettings().partial) return null;
  return deny(401, "unauthenticated", "Sign in to your account, then retry.");
}
