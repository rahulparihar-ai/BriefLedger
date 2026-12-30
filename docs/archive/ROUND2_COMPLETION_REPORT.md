# BriefLedger — Round 2 Completion Report

**Hack The Future 2026 — Round 2**  
**Date:** 2026-12-29

---

## 1. Fixed Feature-Completion Checklist

| # | Area | Acceptance Criteria | Status | Notes |
|---|---|---|---|---|
| 1 | Core workflow | Create project (minimal + optional client info), paste + file upload, Gemini analysis, classification, evidence links, edit/review, human approval gate, Scope Receipt | **Complete & built** (live Gemini needs key) | `.txt/.md/.csv/.json/.eml` upload up to 200 KB |
| 2 | Domain checklists | Explicit 5-slot checklists for Website, E-commerce, and Mobile app (Round 1 Proposal p. 10); never auto-closed by AI suggestions | **Complete & verified** | Shown in Workspace Overview, Markdown, PDF table, and Unicode HTML print |
| 3 | Judge demo experience | Guided clearly labelled sample/demo project, clean dashboard, responsive UI, zero dead controls | **Complete & verified** | **Juniper & Co. Café Website (`DEMO DATA`)** works in both local and server modes |
| 4 | Advanced project search | Name, client, conversation, requirements, status, type, created/updated date filters, sort (newest/oldest/name), recent projects, clear filters, working sidebar search | **Complete & verified** | Tested in Vitest, Node E2E, and live HTTP `/api/projects?q=...` |
| 5 | Professional PDF generation | Styled multi-page A4 business PDF with banner, client info, KPI strip, all status sections, AI suggestions labelled, evidence refs, human approvals, Domain Checklist table, version, date, running headers/footers, `Page X of Y`, Unicode/Hindi path | **Complete & verified** | Demo 3-page PDF (`23,197` B) & multi-page 8-page PDF (`59,209` B) verified via `pypdf` and live `/api/projects/[id]/pdf` |
| 6 | Persistent storage & sync | Real SQLite backend + migrations, persistence across restarts, sync status, optimistic concurrency conflict detection, backup/restore JSON, IndexedDB migration import, Postgres config path + adapter status | **Complete & verified** | `lib/server/db/sqlite.ts` + `adapter.ts` + `docs/migrations/postgres.sql` |
| 7 | Team collaboration | Individual accounts, teams, copyable single-use invite links, member list, project sharing, server-enforced `OWNER`/`ADMIN`/`EDITOR`/`VIEWER`, reviewer assignment, edit/approval attribution, activity history | **Complete & verified** | Tested in Node E2E + live HTTP (`VIEWER` got `403` on PATCH!) |
| 8 | Client communication | 4 draft types (clarification, missing, conflict, approval), editable composer, copy, `mailto:`, optional Resend provider, communication history, duplicate-send idempotency guard | **Complete & verified** (live Resend needs key) | Duplicate guard verified in live HTTP + honest `503` when Resend unset |
| 9 | Eval runner (Round 1 p. 14) | Executable benchmark script for `evals/cases.json` | **Complete (live run needs `GEMINI_API_KEY`)** | `node scripts/run-evals.mjs [url]` |
| 10 | Verification & build | `npm ci`, `npm run typecheck`, `npm test`, `npm run build`, live HTTP smoke tests, `pypdf` inspection | **PASSED** | See exact results below |
| 11 | Deliverables & packaging | Updated README, reports, architecture, setup, demo flow, `BriefLedger_Round2_Final.zip` | **Complete** | Packaged cleanly excluding `node_modules`, `.next`, `.data` |

---

## 2. Actual Executed Verification Results (2026-12-29)

Executed on **`D:\BriefLedger_Round2\BriefLedger`** (Node.js `v24.21.0`, npm `11.19.0`, Python `3.14.8`):

- **`npm ci`**: **PASSED** — `113` packages added, `0 vulnerabilities`.
- **`npm run typecheck` (`tsc --noEmit`)**: **PASSED** — `0` errors.
- **`npm test` (`vitest run`)**: **PASSED** — **16/16 test files, 45/45 tests passed**.
- **`npm run build` (`next build` — Next.js 16.5.2 Turbopack)**: **PASSED** — compiled cleanly, all 26 routes built.
- **Live production server HTTP smoke test (`next start`)**: **10/10 PASSED**
  1. `GET /` and `GET /workspace` → `200`
  2. `GET /api/status` → `sqlite v1`
  3. `POST /api/auth/register` → `201`
  4. `GET /api/auth/me` → authenticated
  5. `POST /api/auth/demo` → seeded demo project
  6. `GET /api/projects?q=juniper` → `1` match (`client`)
  7. `GET /api/projects/[id]/pdf` → `23,197` bytes, `3` pages, valid `%PDF-1.4`
  8. Projects + Immutable Messages + Comms draft + idempotency dedup + honest `503` unconfigured Resend send
  9. Team + Invite link + `/invite/[token]` + Accept + **Live RBAC `403` enforced on `VIEWER`**
  10. `GET /api/backup` → valid JSON export
- **PDF page inspection (`pypdf`)**:
  - `sample_receipt_demo.pdf`: **3 pages**, `23,197` bytes, all sections + Domain Checklist verified.
  - `sample_receipt_multipage.pdf`: **8 pages**, `59,209` bytes, all sections + Domain Checklist + `Page 1 of 8`…`Page 8 of 8` verified.
- **Node E2E checks**: **9/9 PASSED** (including DB close & reopen persistence check, conflict detection, and Devanagari Unicode HTML verification).

---

## 3. Bugs Caught & Fixed During Round 2 Verification

1. **Local IndexedDB `assign` fallthrough bug (`lib/storage/indexeddb.ts`)**: `assign` actions previously fell through to the `relink` branch; `approve` didn't record `approvedBy` / `approvedAt`. Fixed.
2. **Test fixture type alignment (`lib/receipt/format.test.ts`)**: Updated raw `ProjectBundle` literals and assertions to match extended schema fields and receipt footer wording.
3. **Production HTTP `Secure` cookie bug (`lib/server/auth.ts` + auth routes)**: `buildSessionCookieHeader` previously set `; Secure` unconditionally when `NODE_ENV === "production"`, which breaks session cookies over plain `http://127.0.0.1` or LAN IPs during local demos. Fixed to check `x-forwarded-proto` / `request.url` so HTTPS deployments keep `; Secure` ON while local HTTP demos work seamlessly.

---

## 4. What Still Requires External Credentials / Hosting

1. **Live Gemini extraction & L2 reassessment** (+ running `node scripts/run-evals.mjs`): requires `GEMINI_API_KEY` in `.env.local`.
2. **Direct transactional email delivery**: requires `RESEND_API_KEY` and `EMAIL_FROM` in `.env.local`. Without them, editable **Copy email** / **Open in email app (`mailto:`)** works honestly without faking sends.
3. **Hosted multi-instance cloud PostgreSQL**: default runtime uses persistent single-instance SQLite (`.data/briefledger.sqlite`). For serverless hosts like Vercel, run `docs/migrations/postgres.sql` and wire a hosted `pg` driver.
4. **Live public deployment**: not deployed externally in this session.
5. **Direct Devanagari glyphs in raw PDF-1.4 binary**: raw WinAnsi PDF writer honestly reports replaced characters; use **Print / Save Unicode & Hindi PDF** for full Devanagari rendering.
