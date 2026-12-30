import "server-only";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

export type DbBackendInfo = {
  backend: "sqlite";
  configuredDatabaseUrl: boolean;
  filePath: string;
  schemaVersion: number;
};

type Migration = {
  version: number;
  name: string;
  sql: string;
};

const MIGRATIONS: Migration[] = [
  {
    version: 1,
    name: "initial_platform_schema",
    sql: `
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        password_salt TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS sessions (
        token_hash TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS teams (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        created_by TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (created_by) REFERENCES users(id)
      );

      CREATE TABLE IF NOT EXISTS team_members (
        team_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        role TEXT NOT NULL CHECK (role IN ('OWNER', 'ADMIN', 'EDITOR', 'VIEWER')),
        invited_by TEXT,
        joined_at TEXT NOT NULL,
        PRIMARY KEY (team_id, user_id),
        FOREIGN KEY (team_id) REFERENCES teams(id) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS team_invitations (
        id TEXT PRIMARY KEY,
        team_id TEXT NOT NULL,
        email TEXT NOT NULL,
        role TEXT NOT NULL CHECK (role IN ('OWNER', 'ADMIN', 'EDITOR', 'VIEWER')),
        token_hash TEXT NOT NULL UNIQUE,
        token_preview TEXT NOT NULL,
        created_by TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        accepted_by TEXT,
        accepted_at TEXT,
        created_at TEXT NOT NULL,
        FOREIGN KEY (team_id) REFERENCES teams(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS projects (
        id TEXT PRIMARY KEY,
        team_id TEXT,
        owner_id TEXT,
        title TEXT NOT NULL,
        client_name TEXT NOT NULL DEFAULT '',
        client_email TEXT NOT NULL DEFAULT '',
        type TEXT NOT NULL,
        is_demo INTEGER NOT NULL DEFAULT 0,
        version INTEGER NOT NULL DEFAULT 1,
        source_text TEXT NOT NULL DEFAULT '',
        analysis_run_id TEXT,
        analysis_summary TEXT NOT NULL DEFAULT '',
        receipt_overview TEXT NOT NULL DEFAULT '',
        deliverable_drafts_json TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        last_opened_at TEXT,
        FOREIGN KEY (team_id) REFERENCES teams(id) ON DELETE SET NULL,
        FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE SET NULL
      );

      CREATE TABLE IF NOT EXISTS project_members (
        project_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        role TEXT NOT NULL CHECK (role IN ('OWNER', 'ADMIN', 'EDITOR', 'VIEWER')),
        added_by TEXT,
        added_at TEXT NOT NULL,
        PRIMARY KEY (project_id, user_id),
        FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS messages (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        sequence INTEGER NOT NULL,
        speaker TEXT NOT NULL,
        original_text TEXT NOT NULL,
        content_hash TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_messages_project ON messages(project_id, sequence);

      CREATE TABLE IF NOT EXISTS requirements (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        analysis_run_id TEXT NOT NULL,
        claim_text TEXT NOT NULL,
        category TEXT NOT NULL,
        origin TEXT NOT NULL,
        kind TEXT NOT NULL,
        uncertainty_notes_json TEXT NOT NULL DEFAULT '[]',
        evidence_ids_json TEXT NOT NULL DEFAULT '[]',
        assessment_id TEXT,
        review_state TEXT NOT NULL,
        status TEXT NOT NULL,
        reviewer_id TEXT,
        reviewer_name TEXT,
        updated_by TEXT,
        approved_by TEXT,
        approved_at TEXT,
        version INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_requirements_project ON requirements(project_id, analysis_run_id);

      CREATE TABLE IF NOT EXISTS evidence (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        requirement_id TEXT NOT NULL,
        message_id TEXT NOT NULL,
        source_speaker TEXT NOT NULL,
        source_is_client INTEGER NOT NULL,
        quote_text TEXT NOT NULL,
        start_offset INTEGER NOT NULL,
        end_offset INTEGER NOT NULL,
        match_kind TEXT NOT NULL,
        similarity REAL NOT NULL,
        selected INTEGER NOT NULL,
        human_confirmed INTEGER NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_evidence_project ON evidence(project_id, requirement_id);

      CREATE TABLE IF NOT EXISTS assessments (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        requirement_id TEXT NOT NULL,
        evidence_ids_json TEXT NOT NULL DEFAULT '[]',
        label TEXT NOT NULL,
        explanation TEXT NOT NULL,
        model_version TEXT NOT NULL,
        assessed_at TEXT NOT NULL,
        FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_assessments_project ON assessments(project_id, requirement_id);

      CREATE TABLE IF NOT EXISTS reviews (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        requirement_id TEXT NOT NULL,
        actor_id TEXT,
        actor_name TEXT,
        action TEXT NOT NULL,
        edited_text TEXT,
        evidence_id TEXT,
        note TEXT,
        reviewed_at TEXT NOT NULL,
        FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_reviews_project ON reviews(project_id, requirement_id);

      CREATE TABLE IF NOT EXISTS questions (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        analysis_run_id TEXT NOT NULL,
        requirement_id TEXT,
        question_text TEXT NOT NULL,
        priority TEXT NOT NULL,
        answered_at TEXT,
        created_at TEXT NOT NULL,
        FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_questions_project ON questions(project_id, analysis_run_id);

      CREATE TABLE IF NOT EXISTS communications (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        created_by TEXT,
        actor_name TEXT NOT NULL,
        kind TEXT NOT NULL,
        recipient_email TEXT NOT NULL DEFAULT '',
        subject TEXT NOT NULL,
        body TEXT NOT NULL,
        status TEXT NOT NULL,
        idempotency_key TEXT UNIQUE,
        provider TEXT,
        provider_message_id TEXT,
        created_at TEXT NOT NULL,
        sent_at TEXT,
        FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_communications_project ON communications(project_id, created_at);

      CREATE TABLE IF NOT EXISTS activity_logs (
        id TEXT PRIMARY KEY,
        team_id TEXT,
        project_id TEXT,
        actor_id TEXT,
        actor_name TEXT NOT NULL,
        action TEXT NOT NULL,
        target_type TEXT NOT NULL,
        target_id TEXT,
        details TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_activity_project ON activity_logs(project_id, created_at);
      CREATE INDEX IF NOT EXISTS idx_activity_team ON activity_logs(team_id, created_at);
    `,
  },
];

let cachedDb: DatabaseSync | null = null;
let cachedPath = "";

export function resolveDbPath(): string {
  const configuredDir = process.env.BRIEFLEDGER_DATA_DIR?.trim() || path.join(process.cwd(), ".data");
  return path.join(configuredDir, "briefledger.sqlite");
}

function runMigrations(db: DatabaseSync): number {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);
  const appliedRows = db.prepare("SELECT version FROM schema_migrations").all() as Array<{ version: number }>;
  const applied = new Set(appliedRows.map((row) => row.version));
  for (const migration of MIGRATIONS) {
    if (applied.has(migration.version)) continue;
    db.exec("BEGIN IMMEDIATE");
    try {
      db.exec(migration.sql);
      db.prepare("INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)").run(
        migration.version,
        migration.name,
        new Date().toISOString(),
      );
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
  const latest = MIGRATIONS[MIGRATIONS.length - 1]?.version ?? 0;
  return latest;
}

export function getDb(): DatabaseSync {
  const targetPath = resolveDbPath();
  if (cachedDb && cachedPath === targetPath) return cachedDb;
  if (cachedDb) {
    try { cachedDb.close(); } catch { /* ignore */ }
    cachedDb = null;
  }
  mkdirSync(path.dirname(targetPath), { recursive: true });
  const db = new DatabaseSync(targetPath);
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA foreign_keys = ON;");
  db.exec("PRAGMA busy_timeout = 5000;");
  runMigrations(db);
  cachedDb = db;
  cachedPath = targetPath;
  return db;
}

export function resetDbForTests(): void {
  if (cachedDb) {
    try { cachedDb.close(); } catch { /* ignore */ }
  }
  cachedDb = null;
  cachedPath = "";
}

export function getDbBackendInfo(): DbBackendInfo {
  const db = getDb();
  const row = db.prepare("SELECT MAX(version) as version FROM schema_migrations").get() as { version?: number } | undefined;
  return {
    backend: "sqlite",
    configuredDatabaseUrl: !!process.env.DATABASE_URL?.trim(),
    filePath: resolveDbPath(),
    schemaVersion: Number(row?.version ?? 0),
  };
}
