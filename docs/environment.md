# Configuration

Put values in `.env.local`. Never commit it, and never use a `NEXT_PUBLIC_` prefix for secrets. Restart after changes.

| Variable | Needed for | Default / behaviour when unset |
|---|---|---|
| `GEMINI_API_KEY` | Analysis and support assessment | Those actions show a configuration error |
| `GEMINI_MODEL` | Choosing the model | `gemini-4-hydrogen` |
| `RESEND_API_KEY`, `EMAIL_FROM` | Sending email and invitations | Copy text or invite link yourself |
| `RESEND_WEBHOOK_SECRET` | Delivery status | Webhook returns 503. In Resend, add `https://<host>/api/webhooks/resend` for delivered, bounced and failed events |
| `APP_URL` | Invitation links | Request origin; set it in production |
| `BRIEFLEDGER_DATA_DIR` | SQLite location | `.data` |
| `APP_ACCESS_PASSWORD` (12+), `SESSION_SECRET` (32+) | Legacy `/login` access gate | Not required for account login |
| `DATABASE_URL` | Nothing yet | Setting it does **not** switch to PostgreSQL |

Gemini: create a key in Google AI Studio. Resend: create an API key and verify your sending domain, then use an address on it for `EMAIL_FROM`.
