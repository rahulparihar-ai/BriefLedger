# Security configuration

Set on the server: `GEMINI_API_KEY`, `APP_ACCESS_PASSWORD` (12+ characters, random), `SESSION_SECRET` (32+ random characters, e.g. `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`).

- Production without both access values: API routes answer 503.
- Development with neither: routes are open. Do not expose a development server.
- Sign in at `/login`; sign out from the same page.
- Production needs HTTPS (the cookie is Secure), a proxy that sets Host and forwarded IP correctly, a quota and billing cap in Google, and collection of `{"security": ...}` log lines.
