# API routes

| Route | Methods |
|---|---|
| `/api/auth/register`, `/login`, `/logout`, `/demo` | POST |
| `/api/auth/me` | GET |
| `/api/auth/verify` | GET (page), POST (send or confirm) |
| `/api/analyze`, `/api/assess` | POST |
| `/api/projects` | GET, POST |
| `/api/projects/[projectId]` | GET, PATCH, DELETE |
| `/api/projects/[projectId]/messages`, `/sync` | POST |
| `/api/projects/[projectId]/communications` | GET, POST |
| `/api/projects/[projectId]/share` | GET, POST, DELETE |
| `/api/projects/[projectId]/pdf` | GET |
| `/api/teams` | GET, POST |
| `/api/teams/[teamId]` | GET, PATCH, DELETE (removes a member) |
| `/api/teams/[teamId]/invitations` | POST |
| `/api/invitations/accept` | POST (account email must match the invitation) |
| `/api/teams/[teamId]/manage` | POST (rename, leave, delete, cancel invitation) |
| `/api/webhooks/resend` | POST (signed) |
| `/api/backup` | GET, POST |
| `/api/health`, `/api/status` | GET |
