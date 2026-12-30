# Platform expansion status (2026-12-29)

| Capability | State |
| --- | --- |
| Project search, status filter, sorting | Added. Search function tested; UI not run. Searches this browser only. No client-name field, date filter or recently-opened list. |
| PDF download | Added, generated in the browser. Sample rendered and inspected; button not run. Latin-1 only (no Devanagari); the app reports replaced characters. |
| Client communication | Email draft of clarification questions via the mail app. No sending, history or delivery tracking. |
| Cloud sync and backup | NOT IMPLEMENTED. Needs a database and accounts. |
| Team collaboration and roles | NOT IMPLEMENTED. Needs accounts and server-side authorization. |
| Server-authoritative evidence | NOT IMPLEMENTED. Same dependency. |

Suggested order: PostgreSQL with migrations; user accounts and sessions; server-stored source messages and approvals; import of local projects; teams; sync conflicts; email provider.

`npm ci`, `npm test`, `npm run typecheck`, `npm run build` and `npm audit` still cannot run here (no registry). 24 dependency-free tests passed with a stand-in runner.
