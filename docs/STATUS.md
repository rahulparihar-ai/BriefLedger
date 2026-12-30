# BriefLedger checklist status (partial audit)

Verified = run here with a Node script (not Vitest). Implemented = code seen, not tested. "Not checked" = no claim either way.
Vitest, typecheck, build and browser tests have not been run.

| Area | Status | Notes |
|---|---|---|
| Invite: email match, single use, replaced link | Verified | Node script on SQLite |
| Invite expiry | Implemented | |
| Project edit/delete, project search | Implemented | Pagination missing |
| AI analyse and assess routes | Implemented | Live use needs Gemini key |
| Server-side evidence check, approval rules | Implemented | |
| Backup restore resets approvals | Implemented | Function run; route not run |
| Accounts: register, login, logout, sessions | Implemented | |
| Email verification gate for invites and sharing | Verified | Functions on SQLite; verify page not run |
| Password reset | Missing | |
| Teams, roles, project sharing | Implemented | Role cases need tests |
| Cancel invite; rename, leave, delete team | Verified | Server functions; route and buttons untested |
| Backup restore to another user, cross-user access refusal | Verified | Server functions on SQLite |
| Resend sending | Implemented | Live use needs key and sender address |
| Email delivery webhook | Implemented | Signature check verified; route not run |
| PostgreSQL | Missing | |
| Dashboard | Not checked | |
| Markdown/PDF export, Hindi in PDF | Not checked | |
| Requirement intelligence, checklists | Not checked | |
| UI, responsive, accessibility | Not checked | |
| Security list (section 12) | Not checked | No security audit done |
| Documentation | Partial | Older docs not reconciled |
