# Database, backup and restore

The only runtime database is SQLite (Node's `node:sqlite`), stored at `.data/briefledger.sqlite`. Tables are created by `lib/server/db/sqlite.ts` on first use.

`docs/migrations/postgres.sql` is a reference schema only. No PostgreSQL driver or adapter exists.

Hosting: use one instance with a persistent disk. Hosts with temporary filesystems will lose data.

## Backup and restore
- While signed in, use **Export backup** to download JSON (`GET /api/backup`).
- Import it with `POST /api/backup`. A project you already own with the same ID is skipped.
- Restored approvals are reset, so requirements must be reassessed and approved again.
- There is no scheduled backup. For a full copy, stop the app and copy the data directory.
