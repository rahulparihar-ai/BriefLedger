# BriefLedger — Final Feature Status

**Date:** 2026-12-29  
**Team:** CODE TITANS · Hack The Future 2026 — Round 2

Features are strictly separated by verification level. No feature is marked verified unless actually executed.

---

## 1. Implemented and Tested (Automated Vitest / Node / Live HTTP / `pypdf`)

- **Project CRUD & Categories**: Create, edit, delete Website, E-commerce, and Mobile app projects with optional `clientName` and `clientEmail`.
- **Immutable Source Conversations**: Multi-message segmentation, stable IDs, sequence order, SHA-256 content hashes, append-only updates.
- **Authoritative Server-Side Evidence Verification**: `POST /api/assess` & `POST /api/analyze` verify quotes against SQLite-stored source messages, rejecting browser-tampered `sourceText` (`409 source_tampered`) and unauthorized users (`403`).
- **Blocked Forged `/sync` Writes**: Clients cannot inject forged AI analyses or forged `supported` assessments through `POST /api/projects/[projectId]/sync` (`403 server_verification_required`).
- **Deterministic L1 Quote Matching & Source Offsets**: Exact normalized match + fuzzy candidate match requiring manual relink.
- **Privacy Masking & Exact Restoration**: Email & phone-pattern redaction prior to Gemini calls without corrupting original source offsets.
- **Server-Enforced Confirmation Gate**: `Confirmed` requires client origin, verified selected evidence, `supported` L2 assessment, and explicit human approval.
- **Classification Separation**: `Confirmed`, `Needs review`, `Unclear`, `Missing`, `Conflicting`, `Dependencies`, `AI Suggestions`, and `Rejected`.
- **Conflict Preservation & Question Deduplication**: Both contradictory quotes preserved; normalized duplicate clarification questions removed.
- **6-Slot Project Checklists**: Website (6), E-commerce (6), and Mobile app (6) — never auto-closed by AI suggestions. Included in Workspace UI, Markdown, PDF, and printable HTML.
- **Human Review Lifecycle & History**: Approve, Edit (invalidates prior approval & assessment), Reject, Relink evidence, Note, Assign Reviewer, **Reopen** — persistent append-only review trail + optimistic concurrency (`409`).
- **Scope Receipt & Exports**: Editable overview and clarification questions, Markdown export, styled multi-page A4 business PDF (`pypdf` verified: 3-page demo & 8-page stress test), running headers/footers, `Page X of Y`, consistent statuses (rejected never shown as Confirmed).
- **Advanced Project Search**: Searches name, client name/email, type, conversation text, requirements; filters by status, type, created/updated date ranges; sorts newest/oldest/name; recent projects; clear filters.
- **Server SQLite Persistence & Backup**: Node 24 built-in `node:sqlite`, WAL mode, foreign keys, versioned `schema_migrations`, restart persistence verified, JSON backup export & non-destructive restore, IndexedDB-to-server migration.
- **Individual Accounts & Session Auth**: Salted `scrypt` hashing, SHA-256-hashed DB sessions, protocol-aware `Secure` cookie flag (works on both HTTPS production and local HTTP demos).
- **CSRF / Origin Protection**: `rejectCrossSite` enforced across all mutating `/api/**` routes.
- **Team Collaboration & RBAC**: Team creation, single-use copyable invite links (`/invite/[token]`), reuse rejection, member role changes, removal, project sharing, server-enforced `OWNER`/`ADMIN`/`EDITOR`/`VIEWER` (`VIEWER` returns `403` on writes), activity log.
- **Client Communication Drafts & History**: 4 templates (`clarification`, `missing`, `conflict`, `approval`), persisted per-project history, idempotency duplicate-send guard, honest `503` when Resend is unconfigured.
- **Health & Status Endpoints**: `GET /api/health` and `GET /api/status` (reporting active SQLite backend and credential status without exposing secrets).
- **Demo Workspace**: Clearly labelled `Juniper & Co. Café Website (DEMO DATA)` working in both local and server modes.

---

## 2. Implemented but Not Live-Tested (External Credentials or Manual Browser QA Needed)

- **Live Gemini API extraction & L2 support assessment**: Code, bounded retry logic (max 2 retries on transient errors), Zod validation, and mocked tests are complete; live calls require `GEMINI_API_KEY`.
- **Direct transactional email delivery (Resend)**: Real `fetch("https://api.resend.com/emails")` integration implemented; requires `RESEND_API_KEY` + `EMAIL_FROM`.
- **File upload UI (`.txt`, `.md`, `.csv`, `.json`, `.eml`) & browser print dialog (`Print / Save Unicode & Hindi PDF`)**: Implemented in UI; manual click-through in a real browser recommended before live demo.
- **Local IndexedDB offline mode**: Code updated & `assign`/`reopen` bugs fixed; automated IndexedDB browser test not yet executed.

---

## 3. Partially Implemented

- **PostgreSQL multi-instance deployment**: Reference SQL migration (`docs/migrations/postgres.sql`) and `lib/server/db/adapter.ts` status helper exist, **but the active runtime database is SQLite-only**. Do not treat PostgreSQL as active without installing `pg` and deploying a Postgres database adapter.
- **Direct Devanagari/Hindi glyphs in binary PDF-1.4**: Zero-dependency Helvetica/WinAnsi PDF writer honestly detects and reports replaced characters. Use **Print / Save Unicode & Hindi PDF** (`buildPrintableReceiptHtml`) for crisp Devanagari rendering via system fonts.
- **Evaluation benchmark (`evals/cases.json` + `scripts/run-evals.mjs`)**: Runner and 30 cases are ready, awaiting a configured `GEMINI_API_KEY` for real precision/coverage measurements.

---

## 4. Not Implemented (Out of Scope / Future Round 3)

- Live public cloud deployment URL (not deployed externally in this session).
- Automated Playwright browser E2E suite (not installed in repo; live HTTP smoke test + Vitest run instead).
- Real-time collaborative WebSocket cursors / live presence.
- Autonomous client negotiation or payment/contract execution.
