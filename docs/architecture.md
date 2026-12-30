# Architecture

Next.js app (React UI and API routes) with SQLite on the server and IndexedDB for signed-out use.

| Folder | Role |
|---|---|
| `components/`, `app/` | UI and API routes |
| `lib/ai/` | Gemini extraction and support assessment |
| `lib/evidence/` | Quote matching and verification |
| `lib/domain/` | Types, status rules, checklists |
| `lib/server/` | Accounts, teams, permissions, projects, database |
| `lib/receipt/` | Scope Receipt, PDF, printable HTML, drafts |

## Signed-in flow
1. Messages are saved on the server.
2. `/api/analyze` reads the stored messages and sends masked text to Gemini.
3. Quotes are matched against the source; `/api/assess` checks whether they support the claim.
4. A person reviews. Only client requirements with selected evidence, a supported assessment and approval become Confirmed. Editing or relinking clears the approval.

Access is enforced in the API by project and team role (`OWNER`, `ADMIN`, `EDITOR`, `VIEWER`). Accounts use scrypt password hashes and server-stored sessions in HttpOnly cookies.
