import "server-only";
import { getDbBackendInfo, type DbBackendInfo } from "@/lib/server/db/sqlite";

export type DatabaseDriverKind = "sqlite" | "postgres";

export type StorageAdapterStatus = {
  activeDriver: "sqlite";
  configuredDatabaseUrl: boolean;
  postgresDriverInstalled: boolean;
  schemaVersion: number;
  note: string;
};

/**
 * Resolves the active persistence adapter honestly.
 * - Default runtime: persistent local SQLite via Node 24 built-in `node:sqlite`.
 * - Production multi-instance path: `DATABASE_URL` + `docs/migrations/postgres.sql` + installing `pg`.
 * Never pretends PostgreSQL is connected when it is not.
 */
export function getStorageAdapterStatus(): StorageAdapterStatus {
  const info: DbBackendInfo = getDbBackendInfo();
  const hasUrl = info.configuredDatabaseUrl;
  return {
    activeDriver: "sqlite",
    configuredDatabaseUrl: hasUrl,
    postgresDriverInstalled: false,
    schemaVersion: info.schemaVersion,
    note: hasUrl
      ? "DATABASE_URL is set, but this build ships the zero-dependency SQLite adapter. Run docs/migrations/postgres.sql and wire the `pg` driver for hosted multi-instance PostgreSQL."
      : "Using persistent local SQLite database (.data/briefledger.sqlite) with WAL mode and versioned migrations.",
  };
}
