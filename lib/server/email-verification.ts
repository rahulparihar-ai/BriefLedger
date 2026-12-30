import { createHash, randomBytes } from "node:crypto";
import { getDb } from "@/lib/server/db/sqlite";
import { PermissionError } from "@/lib/server/permissions";

const digest = (value: string) => createHash("sha256").update(value).digest("hex");

function db() {
  const handle = getDb();
  handle.exec(`CREATE TABLE IF NOT EXISTS verified_users (user_id TEXT PRIMARY KEY, verified_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS email_tokens (user_id TEXT PRIMARY KEY, token_hash TEXT NOT NULL, expires_at INTEGER NOT NULL);`);
  return handle;
}

export function isEmailVerified(userId: string): boolean {
  return !!db().prepare("SELECT 1 FROM verified_users WHERE user_id = ?").get(userId);
}

/** One live token per account; a new one replaces the old. */
export function createVerificationToken(userId: string, now = Date.now()): string {
  const token = randomBytes(32).toString("base64url");
  db().prepare("INSERT OR REPLACE INTO email_tokens (user_id, token_hash, expires_at) VALUES (?, ?, ?)").run(userId, digest(token), now + 3_600_000);
  return token;
}

/** The signed-in account must own the token, so a mail scanner or another person cannot confirm it. */
export function confirmEmail(userId: string, token: string, now = Date.now()): void {
  const used = db().prepare("DELETE FROM email_tokens WHERE user_id = ? AND token_hash = ? AND expires_at > ?").run(userId, digest(token), now);
  if (!used.changes) throw new PermissionError("Verification link is invalid or expired.", 400, "bad_token");
  db().prepare("INSERT OR REPLACE INTO verified_users (user_id, verified_at) VALUES (?, ?)").run(userId, new Date(now).toISOString());
}
