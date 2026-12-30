import { requireUser } from "@/lib/server/auth";
import { confirmEmail, createVerificationToken } from "@/lib/server/email-verification";
import { consumeSharedLimit } from "@/lib/server/shared-limit";
import { emailConfig, sendViaResend } from "@/lib/server/resend";
import { apiError, rejectCrossSite } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const escape = (value: string) => value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
// The referrer meta keeps the Origin header on form posts, which the cross-site check needs.
const page = (content: string) => new Response(`<!doctype html><meta charset="utf-8"><meta name="referrer" content="same-origin"><meta name="viewport" content="width=device-width"><title>Verify email</title>${content}`,
  { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });

export function GET(request: Request) {
  const token = new URL(request.url).searchParams.get("token") ?? "";
  return page(`<p>Sign in to BriefLedger in this browser first.</p><form method="post" action="/api/auth/verify"><input type="hidden" name="token" value="${escape(token)}"><button>${token ? "Confirm my email" : "Send verification email"}</button></form>`);
}

export async function POST(request: Request) {
  const csrf = rejectCrossSite(request, "email_verify");
  if (csrf) return csrf;
  try {
    const user = requireUser(request);
    const token = String((await request.formData()).get("token") ?? "");
    if (token) {
      confirmEmail(user.id, token);
      return page(`<p>Email verified. <a href="/workspace">Open workspace</a></p>`);
    }
    if (!consumeSharedLimit(`verify|${user.id}`, 3, 3_600_000)) return page("<p>Too many requests. Try again in an hour.</p>");
    const origin = process.env.APP_URL?.trim().replace(/\/$/, "") || (process.env.NODE_ENV === "production" ? "" : new URL(request.url).origin);
    const config = emailConfig();
    if (!origin || (!config && process.env.NODE_ENV === "production")) return page("<p>Email verification is not configured on this server.</p>");
    const fresh = createVerificationToken(user.id);
    const link = `${origin}/api/auth/verify?token=${fresh}`;
    if (!config) return page(`<p>Development only, no email sent: <a href="${escape(link)}">verification link</a></p>`);
    const sent = await sendViaResend({ to: user.email, subject: "Verify your BriefLedger email", text: `Confirm your email (valid for 1 hour): ${link}`, idempotencyKey: `verify-${user.id}-${fresh.slice(0, 16)}` }, config);
    return page(sent.ok ? "<p>Verification email sent. Check your inbox.</p>" : "<p>The email could not be sent. Try again.</p>");
  } catch (error) {
    return apiError(error, "Could not verify email.");
  }
}
