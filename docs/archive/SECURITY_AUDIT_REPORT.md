# Security audit (2026-12-29, code review)

| ID | Severity | File | Attack and impact | Fix | State |
| --- | --- | --- | --- | --- | --- |
| S-01 | High | api/analyze, api/assess | Anyone spends the Gemini quota | Access gate | Implemented; gate tested, route wiring not executed |
| S-02 | High | api/assess, indexeddb.ts | Caller or browser user forges source, speaker, assessment or approval | Server-side source store | OPEN |
| S-03 | Medium | API routes | Another site triggers requests | Origin and Fetch Metadata checks, SameSite=Strict | Implemented and tested in the gate |
| S-04 | Medium | next.config.ts | Framing, MIME sniffing, injected resources | Headers and CSP | Added, NOT verified on a running server |
| S-05 | Medium | rate-limit.ts | Limits are per process | Shared store | OPEN (infrastructure) |
| S-06 | Medium | CSP | Inline scripts allowed | Per-request nonce | OPEN |
| S-07 | Medium | session.ts | Logout revocation is lost on restart and not shared | Server session store | OPEN |
| S-08 | Low | privacy/redact.ts | Names and addresses reach Gemini | Review data before analysis | OPEN |

No Critical finding was identified; this is not proof that none exists. No penetration test or dependency audit was done. A text search found no dangerouslySetInnerHTML, innerHTML or eval( in app, components or lib; XSS was not tested at runtime.
