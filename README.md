# BriefLedger (Hack The Future 2026, Round 2) — Team CODE TITANS

BriefLedger turns client conversations into source-linked requirements and an editable **Scope Receipt**. A requirement is marked Confirmed only with matching client evidence, a "supported" assessment and explicit human approval.

## Features in the code
See [docs/STATUS.md](docs/STATUS.md) for what has and has not been tested.

- Projects, conversation intake, search and filters
- Gemini requirement extraction and support assessment
- Review: approve, edit, reject, relink, history
- Scope Receipt with Markdown, PDF and printable HTML export
- Accounts, teams, roles, project sharing, invitations
- Backup and restore, client email drafts, optional Resend sending

Not built: PostgreSQL, password reset.

## Quick start
Needs Node.js 22.12+ and npm.

```bash
npm ci
cp .env.example .env.local    # PowerShell: Copy-Item .env.example .env.local
npm run dev
```

Open http://localhost:3000.

## Documentation
- [Installation](docs/installation.md)
- [Configuration and API keys](docs/environment.md)
- [Database, backup and restore](docs/database.md)
- [Testing](docs/TESTING.md)
- [Feature status](docs/STATUS.md)
- [Known limitations](docs/KNOWN_LIMITATIONS.md)
