# Known limitations

- SQLite on a single instance only; no PostgreSQL.
- Invitations and sharing need a verified email (`/api/auth/verify`). In production this needs Resend and `APP_URL`; existing accounts start unverified.
- CSP still allows inline scripts (no nonce). No dependency audit or penetration test has been run.
- No password reset.
- "sent" means Resend accepted the message; "delivered" needs the webhook, not yet tried with real Resend events.
- No scheduled backups, search pagination or real-time collaboration.
- Restored backups lose approvals.
- Login, registration and verification limits are stored in SQLite; AI route limits are in memory. Neither is shared across hosts.
- The built-in PDF writer does not render Devanagari; use the printable HTML export for Hindi.
- Email addresses and phone-like numbers are masked before Gemini requests; names and other text are not.
- AI output can be wrong, so human review is required.
- No security audit, live Gemini accuracy evaluation or live email test has been done on the current code.
