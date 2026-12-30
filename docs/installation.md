# Installation

Requirements: Node.js 22.12 or newer, npm, and a disk that persists between restarts.

```bash
npm ci
cp .env.example .env.local    # PowerShell: Copy-Item .env.example .env.local
npm run dev                   # http://localhost:3000
```

Production:

```bash
npm run typecheck
npm test
npm run build
npm start
```

There is no lint script. In production, AI analysis and assessment require a signed-in account.

Without an account, projects are kept in the browser (IndexedDB), per origin: `localhost` and `127.0.0.1` are separate. With an account, they are kept in SQLite on the server.
