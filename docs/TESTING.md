# Testing

## Current code (29 December 2026)
`npm test`, `npm run typecheck` and `npm run build` have **not** been run since the latest changes, because dependencies could not be installed.

Ad hoc Node 22 scripts (not part of the repository, not Vitest):

| Check | Result |
|---|---|
| Invitation: replaced link, wrong account, correct account, reuse, owner keeps role (SQLite) | 5 of 5 as expected |
| Cancel invitation, rename permission, last-owner leave, leave removes access, delete team keeps projects (SQLite) | Passed |
| Backup restored into another account; original unchanged; cross-user read refused | Passed |
| Webhook signature: valid accepted, tampered and stale rejected | Passed |
| Unverified accept and share refused; token tied to account, expires, single use | Passed |
| Stored rate limit blocks then resets; card, PAN, API key, phone masking | Passed |
| Forged approval in a backup is removed by the sanitising function | Passed |
| Email sender with mocked provider: acceptance, network failure | Passed |

## Existing test files, stand-in runner (not Vitest)
29 December 2026, Node 22, `node:test` with a substitute for the Vitest functions, no packages installed:
13 files, 32 tests passed, 0 failed.
Not run (they need missing packages): analyze route, assess route, analyze-conversation, gemini, status, security-trust.

## Automation to run
- `.github/workflows/ci.yml`: clean install, typecheck, tests, build, audit on push.
- `node scripts/smoke.mjs` with `npm run dev` running (without Resend): register, verify, project, messages, PDF. Add `LIVE_GEMINI=1` for one live analysis. Neither has been run.
- [Manual browser checklist](QA_CHECKLIST.md)

## Results to add
Run these and paste the real output here, with the date and Node version.

```bash
npm ci
npm run typecheck
npm test
npm run build
```

## Screenshots to add (in `docs/screenshots/`)
Use demo data only, with no keys or real client details.

1. `dashboard.png`
2. `conversation.png`
3. `review-evidence.png`
4. `scope-receipt.png`
5. `pdf-export.png`
6. `team-invite.png` (hide the invite link)
7. `tests-and-build.png`
