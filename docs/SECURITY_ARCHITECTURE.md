# Security architecture

Before: browser (IndexedDB) → open API routes → Gemini.
After: browser (IndexedDB) → access gate (origin check, signed session) → throttle → validation → Gemini.

The session is an HMAC-signed expiry and random ID in an HttpOnly, SameSite=Strict cookie (Secure in production), valid 8 hours. Changing the password or secret ends all sessions.

This is ONE shared operator password, not user accounts. There is no per-user authorization or project ownership, because the server stores no projects. Project data stays in the browser and is not protected by the login.

Server-authoritative evidence needs: identity provider, database holding immutable source messages with owner IDs, API calls that pass IDs only, server-side confirmation with an append-only log, and migration of local projects. None of this is implemented.

Encryption: the app encrypts nothing at rest. Transport encryption depends on HTTPS at the host.
