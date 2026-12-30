# BriefLedger upgrade audit

**Scope:** Repository review against the product specification. Reviewed the Next.js app, route handlers, Gemini client, domain/evidence logic, IndexedDB repository, receipt generator, tests, configuration, and user documentation before edits.

## Product and architecture findings

The product specification defines an evidence-backed Scope Receipt, separates quote existence (L1), claim support (L2), and human review (L3), and explicitly chooses browser-local IndexedDB for the MVP. The existing app follows that shape: Gemini proposes structured candidates; `lib/evidence/match.ts` finds source spans; `lib/domain/status.ts` derives status; `lib/storage/indexeddb.ts` records local review; and `lib/receipt/format.ts` derives export groups from current saved data.

The specification also says that a browser-local design has no account or remote database. That means the MVP can gate its own UI, but it cannot prove who reviewed a record or that a request's copy of a source message is the original. The product must not present its local state as a server attestation or signed client agreement.

## Findings and actions

| ID | Severity | Finding and reproduction | Files | Action / recommendation |
| --- | --- | --- | --- | --- |
| AUD-01 | P1 | **No server-authoritative confirmation boundary.** Approve a valid item in one browser; inspect the data path. Review and source records live in IndexedDB. `/api/analyze` and `/api/assess` return proposals/assessments but do not load an authoritative project or write a review. A direct caller can submit a fabricated `sourceText` to `/api/assess`; the route can check the quote against that submitted text, not against a trusted server copy. | `lib/storage/indexeddb.ts`, `app/api/analyze/route.ts`, `app/api/assess/route.ts`, `lib/domain/status.ts` | Kept the local evidence and human gates. Added an explicit local-review disclaimer to the app and Markdown export. Do not claim server enforcement. A future server-authoritative gate requires authenticated identity, server-side immutable source records, and server-side review mutations. |
| AUD-02 | P1 | **Public API quota exposure.** A public deployment has no app authentication. Repeated requests can consume Gemini quota; the limiter is in-memory per process and its forwarded-IP key is not a deployment-wide identity. | `app/api/analyze/route.ts`, `app/api/assess/route.ts`, `lib/api/rate-limit.ts`, `docs/deployment.md` | Size/schema checks, safe errors, redaction, and a per-process limiter already exist. Added the precise risk to the final limitations. Put hosting access control in front of a public demo; use shared quota/auth for a public service. |
| AUD-03 | P2 | **Opening one project scanned every project's records.** As local projects accumulated, opening a project fetched and schema-checked all messages, requirements, spans, assessments, reviews, and questions. A corrupt unrelated record could also block the selected project. | `lib/storage/indexeddb.ts` | Changed project loading to fetch the selected project by primary key and child records through their `projectId` indexes. This bounds reads to that project's records. Rechecked with build/typecheck/tests and browser persistence after the change. |
| AUD-04 | P2 | **Live model behavior is unverified in this workspace.** The model integration is real and unit-tested with mocked responses, but `.env.local` is absent, so live extraction, provider timeout behavior, and realistic-language quality could not be observed. | `lib/ai/gemini.ts`, `app/api/analyze/route.test.ts`, `docs/FINAL_TEST_REPORT.md` | Left the real provider integration in place; did not substitute canned output or make accuracy claims. The final test report marks live Gemini checks blocked by missing local credentials. |
| AUD-05 | P2 | **Print-to-PDF depends on a native browser dialog.** `window.print()` and print CSS are present, but the available browser session did not expose the native dialog for output inspection. | `components/workspace-client.tsx`, `app/globals.css`, `docs/FINAL_TEST_REPORT.md` | Reported as partially verified; Markdown copy/download was verified separately. |
| AUD-06 | P3 | **No lint command is configured.** `package.json` has no lint script and the project has no ESLint setup. | `package.json` | Documented as not configured. No lint stack was added without a demonstrated code-quality need. |

## Evidence-integrity review

- Exact matching normalizes case, compatibility forms, whitespace, and punctuation while retaining offsets into original text. Fuzzy matches remain unselected until a person relinks them.
- L2 is only requested for selected exact client spans during initial extraction. Reassessment checks a quote against the submitted source text, but that source copy is not server-authoritative.
- `canConfirmRequirement` requires client origin, selected client evidence, supported assessment tied to selected evidence, and no rejected state. `recordReview` requires that gate before storing an approve event. These are application-local gates.
- New model candidates are created with `reviewState: "unreviewed"`; model output cannot directly request an approval event.
- Edited claims and relinked evidence invalidate the support assessment and require reassessment.
- Exports derive status again from current records and keep unclear, missing, conflict, dependency, and suggestion groups separate. The exported footer now explains the local-only meaning of “Confirmed.”

## Remaining architecture boundary

This build is suitable for a local demonstration with synthetic or appropriately consented test conversations. It is not a multi-user secure record of client agreement. A local browser user can modify IndexedDB, and the server cannot prove reviewer identity or independently retrieve the original source. Do not use “Confirmed” as a signature or contract substitute.
