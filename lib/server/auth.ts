import "server-only";
import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from "node:crypto";
import { getDb } from "@/lib/server/db/sqlite";
import type { UserProfile } from "@/lib/domain/types";

export const USER_SESSION_COOKIE = "bl_user_session";
export const USER_SESSION_TTL_DAYS = 14;

export class AuthError extends Error {
  status: number;
  code: string;
  constructor(message: string, status = 401, code = "unauthenticated") {
    super(message);
    this.name = "AuthError";
    this.status = status;
    this.code = code;
  }
}

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function hashPassword(password: string, salt?: string): { hash: string; salt: string } {
  const actualSalt = salt ?? randomBytes(16).toString("hex");
  const hash = scryptSync(password, actualSalt, 64).toString("hex");
  return { hash, salt: actualSalt };
}

export function verifyPassword(password: string, expectedHash: string, salt: string): boolean {
  const derived = Buffer.from(hashPassword(password, salt).hash, "hex");
  const expected = Buffer.from(expectedHash, "hex");
  if (derived.length !== expected.length) return false;
  return timingSafeEqual(derived, expected);
}

function createSessionToken(userId: string): { token: string; expiresAt: string } {
  const db = getDb();
  const token = randomBytes(32).toString("base64url");
  const now = new Date();
  const expires = new Date(now.getTime() + USER_SESSION_TTL_DAYS * 24 * 60 * 60 * 1000);
  db.prepare("INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)").run(
    hashToken(token),
    userId,
    expires.toISOString(),
    now.toISOString(),
  );
  return { token, expiresAt: expires.toISOString() };
}

function isHttpsRequest(request?: Request): boolean {
  if (!request) return process.env.NODE_ENV === "production";
  const proto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase();
  if (proto) return proto === "https";
  return request.url.startsWith("https://");
}

export function buildSessionCookieHeader(token: string, request?: Request): string {
  const maxAge = USER_SESSION_TTL_DAYS * 24 * 60 * 60;
  const secure = isHttpsRequest(request) ? "; Secure" : "";
  return `${USER_SESSION_COOKIE}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${secure}`;
}

export function buildClearSessionCookieHeader(): string {
  return `${USER_SESSION_COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`;
}

export function readUserSessionToken(request: Request): string {
  const cookieHeader = request.headers.get("cookie") ?? "";
  const match = cookieHeader.match(new RegExp(`(?:^|;\\s*)${USER_SESSION_COOKIE}=([^;]*)`));
  return match?.[1] ?? "";
}

export function getCurrentUser(request: Request): UserProfile | null {
  const token = readUserSessionToken(request);
  if (!token) return null;
  const db = getDb();
  const row = db.prepare(`
    SELECT u.id, u.email, u.name, u.created_at, s.expires_at
    FROM sessions s
    JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ?
  `).get(hashToken(token)) as { id: string; email: string; name: string; created_at: string; expires_at: string } | undefined;

  if (!row) return null;
  if (Date.parse(row.expires_at) <= Date.now()) {
    db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(hashToken(token));
    return null;
  }
  return { id: row.id, email: row.email, name: row.name, createdAt: row.created_at };
}

export function requireUser(request: Request): UserProfile {
  const user = getCurrentUser(request);
  if (!user) throw new AuthError("Please sign in to access saved workspaces and team features.", 401, "unauthenticated");
  return user;
}

export function registerUser(input: { name: string; email: string; password: string }): { user: UserProfile; token: string } {
  const db = getDb();
  const email = input.email.trim().toLowerCase();
  const name = input.name.trim();
  if (!name || name.length > 120) throw new AuthError("Please provide a valid display name.", 400, "invalid_name");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new AuthError("Please provide a valid email address.", 400, "invalid_email");
  if (input.password.length < 8) throw new AuthError("Password must be at least 8 characters long.", 400, "weak_password");

  const existing = db.prepare("SELECT id FROM users WHERE email = ?").get(email) as { id: string } | undefined;
  if (existing) throw new AuthError("An account with this email already exists. Try signing in instead.", 409, "email_exists");

  const id = randomUUID();
  const createdAt = new Date().toISOString();
  const { hash, salt } = hashPassword(input.password);
  db.prepare("INSERT INTO users (id, email, name, password_hash, password_salt, created_at) VALUES (?, ?, ?, ?, ?, ?)").run(
    id, email, name, hash, salt, createdAt,
  );
  const { token } = createSessionToken(id);
  return { user: { id, email, name, createdAt }, token };
}

export function loginUser(input: { email: string; password: string }): { user: UserProfile; token: string } {
  const db = getDb();
  const email = input.email.trim().toLowerCase();
  const row = db.prepare("SELECT id, email, name, password_hash, password_salt, created_at FROM users WHERE email = ?").get(email) as
    | { id: string; email: string; name: string; password_hash: string; password_salt: string; created_at: string }
    | undefined;
  if (!row || !verifyPassword(input.password, row.password_hash, row.password_salt)) {
    throw new AuthError("Incorrect email or password.", 401, "invalid_credentials");
  }
  const { token } = createSessionToken(row.id);
  return { user: { id: row.id, email: row.email, name: row.name, createdAt: row.created_at }, token };
}

export function logoutUser(request: Request): void {
  const token = readUserSessionToken(request);
  if (!token) return;
  getDb().prepare("DELETE FROM sessions WHERE token_hash = ?").run(hashToken(token));
}

export function findOrCreateDemoUser(): { user: UserProfile; token: string; isNew: boolean } {
  const db = getDb();
  const email = "demo@briefledger.local";
  const existing = db.prepare("SELECT id, email, name, created_at FROM users WHERE email = ?").get(email) as
    | { id: string; email: string; name: string; created_at: string }
    | undefined;
  if (existing) {
    const { token } = createSessionToken(existing.id);
    return { user: { id: existing.id, email: existing.email, name: existing.name, createdAt: existing.created_at }, token, isNew: false };
  }
  const id = "demo-user-briefledger";
  const createdAt = new Date().toISOString();
  const { hash, salt } = hashPassword(randomBytes(24).toString("hex"));
  db.prepare("INSERT INTO users (id, email, name, password_hash, password_salt, created_at) VALUES (?, ?, ?, ?, ?, ?)").run(
    id, email, "Demo Judge", hash, salt, createdAt,
  );
  const { token } = createSessionToken(id);
  return { user: { id, email, name: "Demo Judge", createdAt }, token, isNew: true };
}
