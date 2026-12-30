# BriefLedger — Final Test Report

**Date:** 2026-12-29  
**Environment:** Windows, Node.js `v24.21.0`, npm `11.19.0`, Python `3.14.8`  
**Verified Build Directory:** `D:\BriefLedger_Round2\BriefLedger`

---

## 1. Commands Executed & Results

| Command | Result | Details |
|---|---|---|
| `npm ci` | **PASSED** | `113` packages added, `0 vulnerabilities` |
| `npm run typecheck` (`tsc --noEmit`) | **PASSED** | `0` TypeScript errors |
| `npm test` (`vitest run`) | **PASSED** | **17/17 test files, 50/50 tests passed** (includes new `lib/server/security-trust.test.ts` covering authoritative evidence trust, CSRF, `/sync` bypass rejection, material edit invalidation, reject → reopen, single-use invites, RBAC, and backup round-trip) |
| `npm run build` (`next build`, Next.js 16.5.2 Turbopack) | **PASSED** | All routes compiled cleanly (static + dynamic App Router handlers incl. `/api/health`) |
| `node smoke-live.cjs` (against real `next start` on `127.0.0.1:3123`) | **PASSED (11/11)** | `/`, `/workspace`, `/api/status`, `/api/health`, register (`Secure flag=false` over HTTP), `/api/auth/me`, demo seed, search `?q=juniper`, real PDF download (`23,197` B, `3` pages), messages + comms draft + idempotency + honest `503` send, team + invite + accept + live RBAC `403`, backup export, forged `/sync` `403`, cross-site CSRF `403` |
| Python `pypdf` PDF page inspection | **PASSED** | Demo 3-page PDF & multi-page 8-page PDF parsed cleanly with all sections, Domain Checklist table, running headers, and `Page X of Y` footers |

## 2. Real Bug Caught & Fixed During Testing

During the initial run of `lib/server/security-trust.test.ts`, Vitest caught:
- **`app/api/assess/route.ts` returned `502 provider_auth` instead of `403 project_access_denied`** when an unauthorized user attempted to assess another user's project, because the `catch` block inspected `error.status === 403` without first checking `instanceof PermissionError`.
- **Fix applied:** Explicitly checked `instanceof AuthError || instanceof PermissionError || instanceof ConflictError` before Gemini provider status mapping in both `app/api/assess/route.ts` and `app/api/analyze/route.ts`.
- Earlier during live smoke testing, caught and fixed:
  - **Protocol-aware `Secure` cookie flag** (`lib/server/auth.ts`) so local HTTP demos (`http://127.0.0.1`) keep sessions while HTTPS deployments automatically set `; Secure`.
  - **Local IndexedDB `assign` fallthrough bug** (`lib/storage/indexeddb.ts`).

## 3. Blocked / Not Executed Tests & Exact Reasons

| Test | Status | Reason |
|---|---|---|
| Live Gemini API calls & 30-case `evals/cases.json` run | **BLOCKED** | `GEMINI_API_KEY` not configured in this environment. Mocked Gemini schema/retry/evidence tests passed. |
| Live Resend email delivery | **BLOCKED** | `RESEND_API_KEY` and `EMAIL_FROM` not configured. Route honestly returns `503 email_provider_not_configured`. |
| Playwright browser E2E click-through | **NOT EXECUTED** | Playwright is not installed in `package.json`; API/SSR/route/SQLite/PDF verification was executed directly instead. Recommended manual browser walkthrough is documented in `README.md`. |
| Live public cloud deployment | **NOT EXECUTED** | No hosting credentials connected. |

## 4. Test Suites Executed in Vitest (`17` Files / `50` Tests)

- `lib/server/security-trust.test.ts` (4 tests)
- `lib/domain/checklist.test.ts` (2 tests)
- `lib/domain/status.test.ts` (4 tests)
- `lib/ai/analyze-conversation.test.ts` (3 tests)
- `lib/ai/gemini.test.ts` (2 tests)
- `lib/evidence/match.test.ts` (4 tests)
- `lib/evidence/verify.test.ts` (3 tests)
- `lib/privacy/redact.test.ts` (2 tests)
- `lib/conversation/segment.test.ts` (2 tests)
- `lib/receipt/format.test.ts` (2 tests)
- `lib/receipt/pdf.test.ts` (3 tests)
- `lib/search/projects.test.ts` (2 tests)
- `lib/security/session.test.ts` (6 tests)
- `lib/api/rate-limit.test.ts` (2 tests)
- `lib/api/read-json.test.ts` (2 tests)
- `app/api/analyze/route.test.ts` (4 tests)
- `app/api/assess/route.test.ts` (3 tests)
