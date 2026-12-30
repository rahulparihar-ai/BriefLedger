# BriefLedger — Round 2 Submission Notes

**Team:** CODE TITANS (Solo Participant: Rahul Parihar)  
**Event:** Hack The Future 2026 — Round 2

---

## 1. What Was Built

BriefLedger turns informal client chat/email threads into structured, source-linked, editable, and human-approved **Scope Receipts**. Its core safeguard remains unchanged: **AI proposes, evidence verifies, and humans decide.** AI output can never silently become a `Confirmed` requirement.

## 2. Completed and Verified Features

- **Core Evidence Pipeline**: Immutable message intake (paste or `.txt/.md/.csv/.json/.eml` upload) with SHA-256 hashes, Gemini structured extraction with bounded transient retries, deterministic L1 quote matching (exact + fuzzy candidate), independent L2 claim-support assessment, and server-enforced L3 human confirmation gate.
- **Authoritative Server Verification**: For server-persisted projects, `/api/analyze` and `/api/assess` load immutable stored messages directly from SQLite, rejecting browser-tampered `sourceText` (`409`) and unauthorized users (`403`). Direct client writes of forged AI assessments via `/sync` are blocked (`403`).
- **6-Slot Project Checklists**: Explicit domain checklists for **Website**, **E-commerce**, and **Mobile app** (6 slots each). Only confirmed client-evidenced requirements mark a slot `answered`.
- **Conflict, Missing, Dependency & Question Intelligence**: Separates `Confirmed`, `Needs review`, `Unclear`, `Missing`, `Conflicting`, `Dependencies`, `AI Suggestions`, and `Rejected`, and deduplicates identical clarification questions.
- **Human Review Workflow**: Approve, Edit (invalidates prior approval & assessment), Reject, Relink evidence, Note, Assign reviewer, and **Reopen** — with persistent review history and optimistic concurrency conflict detection (`409`).
- **Editable Scope Receipt & Exports**: Inline editing for both overview and clarification questions, Markdown export, styled multi-page A4 business PDF (`generateScopeReceiptPdf`, verified with `pypdf`), and full Unicode/Hindi printable HTML export (`buildPrintableReceiptHtml`).
- **Advanced Search**: Searches title, client name/email, type, conversation text, and requirements; filters by status, type, created/updated dates; sorts newest/oldest/name; recent projects; working sidebar quick search.
- **Persistent SQLite Backend & Backup**: Node 24 built-in `node:sqlite` (WAL, foreign keys, versioned `schema_migrations`), restart persistence verified, JSON backup export & non-destructive restore, one-click IndexedDB migration.
- **Accounts, Teams & Server-Side RBAC**: Individual accounts (`scrypt` password hashing, hashed DB sessions, CSRF origin checks across mutating routes), teams, copyable single-use invite links (`/invite/[token]`), project sharing, `OWNER`/`ADMIN`/`EDITOR`/`VIEWER` enforcement, activity history.
- **Client Communication Composer**: 4 editable draft types (`clarification`, `missing`, `conflict`, `approval`), Copy, `mailto:`, persisted history, idempotency duplicate-send guard, optional Resend adapter (honestly returns `503` when credentials are absent).
- **Judge Demo Mode**: Clearly labelled **Juniper & Co. Café Website (`DEMO DATA`)** project ready to explore without an API key.

## 3. Technology Stack & Architecture

- **Frontend**: Next.js `16.5.2` (App Router, Turbopack), React `19.3.0`, TypeScript `5.9.0`, Tailwind CSS `4.3.0`.
- **Validation & Security**: Zod `4.6.6`, salted `scrypt` + SHA-256 session tokens, `HttpOnly` protocol-aware cookies, `isCrossSite` CSRF checks, PII email/phone redaction before model calls, per-process rate limiting.
- **AI**: Google Gemini API via official `@google/genai` SDK (default model `gemini-4-hydrogen`, configurable via `GEMINI_MODEL`), structured JSON output, `store: false`, bounded retries (max 2 on transient errors), 60 s timeout.
- **Database**: Built-in `node:sqlite` (`DatabaseSync`, WAL mode, versioned migrations) at `.data/briefledger.sqlite` (configurable via `BRIEFLEDGER_DATA_DIR`). Reference PostgreSQL DDL is provided in `docs/migrations/postgres.sql` for future multi-instance deployment.
- **Exports**: Zero-dependency PDF-1.4 business document writer (`lib/receipt/pdf.ts`) + Unicode/Devanagari printable HTML export + Markdown formatter (`lib/receipt/format.ts`).

## 4. What Changed From Round 1 Proposal (and Why)

- **Expanded beyond browser-only IndexedDB**: Added an optional persistent SQLite backend, individual user accounts, team collaboration/RBAC, backup/restore, and IndexedDB migration so the product behaves as a real multi-user tool while still supporting offline local mode.
- **Expanded scope beyond pasting text**: Added file upload (`.txt/.md/.csv/.json/.eml`), advanced cross-project search, styled multi-page A4 business PDF generation, and client email drafting with history & duplicate guards.
- **Hardened evidence trust boundary**: Server-stored projects verify quotes strictly against authoritative stored messages rather than trusting browser-supplied `sourceText`.
- **Upgraded checklists**: All three project types now ship with explicit 6-slot deterministic checklists (rather than one detailed + two compact checklists).

## 5. Known Limitations & Unfinished Items

- **Live Gemini & Resend credentials not present during build**: Mocked AI tests and unconfigured `503` handling are verified; real Gemini extraction (`scripts/run-evals.mjs`) and Resend email delivery require API keys in `.env.local`.
- **Single-instance SQLite runtime**: Default deployment uses local disk SQLite. Multi-instance serverless platforms (e.g., Vercel) require connecting a hosted PostgreSQL database using `docs/migrations/postgres.sql`.
- **Devanagari glyphs in binary PDF-1.4**: Raw Helvetica/WinAnsi PDF writer reports replaced characters honestly; full Hindi rendering uses the **Print / Save Unicode & Hindi PDF** button.
- **No Playwright browser suite installed**: Verified via Vitest (`17` files, `50` tests), `tsc`, `next build`, `pypdf` PDF inspection, and `11` live HTTP production server checks.

## 6. Three Proposed Round 3 Improvements (Planned, Not Yet Built)

1. **Multi-message reasoning & evaluated Hinglish evidence intelligence**: Run the 30-case `evals/cases.json` benchmark across Gemini models, add tracked precision/coverage/false-confirmed reporting, and implement client-reply reconciliation proposals with diff previews.
2. **Hosted PostgreSQL adapter & real-time team collaboration**: Wire a production `pg` driver against `docs/migrations/postgres.sql` for serverless/multi-instance cloud sync, plus real-time update notifications and approval sign-off workflows.
3. **Traceable client portal & scope-change management**: Give clients a read-only clarification portal link to answer questions directly, turning replies into versioned scope-change proposals that still require human approval.
