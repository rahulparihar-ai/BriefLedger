import { getDb } from "@/lib/server/db/sqlite";

/** Stored in SQLite: survives restarts and is shared by processes using the same database (not across hosts). */
export function consumeSharedLimit(key: string, max: number, windowMs: number, now = Date.now()): boolean {
  const db = getDb();
  db.exec("CREATE TABLE IF NOT EXISTS rate_limits (key TEXT PRIMARY KEY, started_at INTEGER NOT NULL, count INTEGER NOT NULL)");
  db.prepare("DELETE FROM rate_limits WHERE key = ? AND started_at <= ?").run(key, now - windowMs);
  const row = db.prepare("INSERT INTO rate_limits (key, started_at, count) VALUES (?, ?, 1) ON CONFLICT(key) DO UPDATE SET count = count + 1 RETURNING count").get(key, now) as { count: number };
  return Number(row.count) <= max;
}
