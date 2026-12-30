# BriefLedger bug and mitigation report

This register distinguishes code fixes from known architecture limits. Severity describes user or security impact; a documented risk is not represented as fixed merely because it is disclosed.

| ID | Severity | Description and reproduction | Affected files | Fix / mitigation | Retest result |
| --- | --- | --- | --- | --- | --- |
| BL-01 | P2 | Opening a single project fetched and validated all records from all projects. Add unrelated records and open one project; work and corruption recovery scaled with the whole database. | `lib/storage/indexeddb.ts` | Fetch project by primary key and related data by `projectId` indexes. | PASS: typecheck, unit suite, production build, and real-browser create/save/reload/open workflow. |
| BL-02 | P1 | A local “Confirmed” status could be mistaken for server-verified client approval. Source, approval and review events are in browser IndexedDB; the server has no review mutation or trusted message store. | `components/workspace-client.tsx`, `lib/receipt/format.ts`, `docs/KNOWN_LIMITATIONS.md` | Added visible and exported wording that defines Confirmed as browser-local review and says it is not a signed client agreement. Server authority remains an unresolved architecture limit. | PASS: receipt export unit test checks for the local-only disclaimer. NOT A SERVER SECURITY FIX. |
| BL-03 | P1 | An unauthenticated public deployment can receive Gemini requests, and process-local rate limits do not provide a shared quota across serverless instances. | `app/api/analyze/route.ts`, `app/api/assess/route.ts`, `lib/api/rate-limit.ts`, `docs/KNOWN_LIMITATIONS.md` | Existing input limits, Zod validation, safe provider errors, redaction, and in-process throttling remain. Documented the public quota risk and access-control requirement. | PARTIAL: route unit tests exercise input limits and per-process limits. Multi-instance/public abuse testing was not run. |
| BL-04 | P2 | Real Gemini quality, malformed live responses, and provider outages could not be tested without `GEMINI_API_KEY`. | `lib/ai/gemini.ts`, `docs/FINAL_TEST_REPORT.md` | Retained actual Gemini SDK integration and mocked failure/schema tests; made no measured-accuracy claim. | BLOCKED: no `.env.local` or non-empty key was present. |
| BL-05 | P2 | Save as PDF uses the browser's native print dialog, which was not available to inspect during browser QA. | `components/workspace-client.tsx`, `app/globals.css`, `docs/FINAL_TEST_REPORT.md` | Kept the implemented print action and print stylesheet; recorded the verification boundary. | PARTIAL: `window.print()` wiring and print CSS exist; no PDF artifact was produced or visually checked. |
| BL-06 | P2 | Vitest's shallow `node_modules` exclusion did not cover a nested output folder. When `outputs/BriefLedger_Final/node_modules` existed, the test runner discovered dependency-owned Zod test files and ran them as project tests. | `vitest.config.mts` | Changed exclusions to recursive `node_modules`, `.next`, and `outputs` globs so generated artifacts do not enter the source test suite. | PASS: final `npm test` ran only 9 project files; 24 tests passed. |

## Correction pass, 2026-12-29

| ID | Severity | Problem | Fix | Verification |
| --- | --- | --- | --- | --- |
| BL-07 | P1 | Editing a requirement while its reassessment was running attached the old “supported” result to the new wording, which could then be approved. | `saveAssessment` re-reads the claim and selected evidence inside its write transaction and discards a stale result. | Checked in headless Chromium with real IndexedDB and stubbed schemas. UI not exercised. |
| BL-08 | P2 | A dependency proposal longer than 1,000 characters after joining failed schema validation and with it the whole analysis. | Label is truncated to 1,000 characters. | Regression test added; NOT RUN (needs installed dependencies). |
| BL-09 | P2 | Request bodies were buffered in full before the size check; assess had no declared-length check or media type check. | Shared bounded reader; non-JSON media types get 415. | Reader tests passed in a stand-in runner. Route tests NOT RUN. |
| BL-10 | P2 | Rotating forwarded-IP values bypassed the limiter and grew its map. | Added a per-process total per route. This is not global protection. | Limiter tests passed in a stand-in runner. |
| BL-11 | P3 | Duplicate evidence IDs were accepted by `/api/assess`. | Schema rejects them. | NOT RUN. |
| BL-12 | P3 | Personal and event branding in UI and documents; broken limitations link in the deployment guide. | Replaced with neutral labels; link corrected. | Repository text search. |

Results for BL-01 to BL-06 above are from the earlier 2026-12-28 run and were not repeated.

## No P0 issues found

No reproducible P0 data-loss or remote privilege-escalation defect was found in the reviewed local MVP path. IndexedDB is not tamper-resistant storage, so this statement does not imply server security or multi-user readiness.
