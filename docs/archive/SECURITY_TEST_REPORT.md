# Security test report

21 tests passed under `node:test` with a stand-in for Vitest functions (not Vitest). 6 are new access-control tests calling the real guard and login/logout handlers: missing, forged, expired session; login and logout; password change; cross-site; guessing limit; partial configuration.
Earlier Chromium storage check re-run: concurrent review rejected, deletion complete (stub schemas).
Syntax check: 38 TypeScript files, no errors.

| Command | Result |
| --- | --- |
| npm ci | FAILED (no registry access) |
| npm test | FAILED (vitest not installed) |
| npm run typecheck | FAILED (dependencies not installed) |
| npm run build | FAILED (next not installed) |
| npm audit | FAILED (endpoint unreachable) |

NOT tested: analyze/assess with the gate, response headers and CSP, cookies in a real browser, login page, XSS, prompt injection, log content.
