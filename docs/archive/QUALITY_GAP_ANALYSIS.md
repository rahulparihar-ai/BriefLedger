# Quality gap analysis (2026-12-29)

| ID | Sev | Location | Actual → expected | Reproduce | Acceptance | Status |
| --- | --- | --- | --- | --- | --- | --- |
| Q-01 | P1 | analyze-conversation.ts, assess route | Assessor saw only the cropped quote → must see surrounding text | Quote "need online payments" from "We do not need online payments" | Context reaches the model; live model does not mark it supported | Fixed in code; model behavior BLOCKED |
| Q-02 | P1 | indexeddb.ts getProjectBundle, saveAssessment | Stored offsets and speaker flags were trusted → recheck against the message | Edit a stored quote, then approve | Approval blocked | Fixed, checked in Chromium |
| Q-03 | P1 | API routes | No authentication or server source store | Send invented sourceText to /api/assess | Server loads its own records | Open (needs backend) |
| Q-04 | P2 | analyze-conversation.ts | A later correction is not considered when assessing an earlier quote | "10 pages" then "5 pages" | Older claim not supported | Open |
| Q-05 | P2 | gemini.ts | No explicit timeout, retry or token-budget batching | Large conversation or stalled provider | Bounded wait, partial results kept | 60 s wait limit added (not run); retry open |
| Q-06 | P2 | indexeddb.ts recordReview | Read and write are separate transactions | Review in two tabs | Conflicting write rejected | Fixed, checked in Chromium |
| Q-07 | P2 | storage and UI | No project deletion | Try to remove a project | Confirmed, complete deletion | Added; storage checked, UI not run |
| Q-08 | P3 | package.json | No lint or end-to-end tests | Inspect scripts | Both run in CI | Open |

No original product specification file is in the repository; docs/architecture.md was used. Search was added later (not run in a browser). Accessibility, viewports and performance were not audited in this pass.
