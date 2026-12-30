import "server-only";
import { randomUUID } from "node:crypto";
import { getDb } from "@/lib/server/db/sqlite";
import type { TeamRole, UserProfile } from "@/lib/domain/types";

const ROLE_RANK: Record<TeamRole, number> = {
  VIEWER: 1,
  EDITOR: 2,
  ADMIN: 3,
  OWNER: 4,
};

export class PermissionError extends Error {
  status: number;
  code: string;
  constructor(message: string, status = 403, code = "forbidden") {
    super(message);
    this.name = "PermissionError";
    this.status = status;
    this.code = code;
  }
}

export function roleAtLeast(actual: TeamRole | null, required: TeamRole): boolean {
  if (!actual) return false;
  return ROLE_RANK[actual] >= ROLE_RANK[required];
}

export function getTeamRole(userId: string, teamId: string): TeamRole | null {
  const row = getDb()
    .prepare("SELECT role FROM team_members WHERE team_id = ? AND user_id = ?")
    .get(teamId, userId) as { role: TeamRole } | undefined;
  return row?.role ?? null;
}

export function requireTeamRole(userId: string, teamId: string, minimum: TeamRole): TeamRole {
  const role = getTeamRole(userId, teamId);
  if (!role) throw new PermissionError("You do not have access to this team.", 403, "team_access_denied");
  if (!roleAtLeast(role, minimum)) {
    throw new PermissionError(`Requires ${minimum} permission (your role is ${role}).`, 403, "insufficient_role");
  }
  return role;
}

export function getProjectRole(userId: string, projectId: string): TeamRole | null {
  const db = getDb();
  const project = db.prepare("SELECT owner_id, team_id FROM projects WHERE id = ?").get(projectId) as
    | { owner_id: string | null; team_id: string | null }
    | undefined;
  if (!project) return null;
  if (project.owner_id === userId) return "OWNER";

  let best: TeamRole | null = null;
  const direct = db.prepare("SELECT role FROM project_members WHERE project_id = ? AND user_id = ?").get(projectId, userId) as
    | { role: TeamRole }
    | undefined;
  if (direct) best = direct.role;

  if (project.team_id) {
    const teamRole = getTeamRole(userId, project.team_id);
    if (teamRole && (!best || ROLE_RANK[teamRole] > ROLE_RANK[best])) best = teamRole;
  }
  return best;
}

export function requireProjectRole(userId: string, projectId: string, minimum: TeamRole): TeamRole {
  const db = getDb();
  const exists = db.prepare("SELECT id FROM projects WHERE id = ?").get(projectId);
  if (!exists) throw new PermissionError("Project not found.", 404, "not_found");
  const role = getProjectRole(userId, projectId);
  if (!role) throw new PermissionError("You do not have permission to access this project.", 403, "project_access_denied");
  if (!roleAtLeast(role, minimum)) {
    throw new PermissionError(`This action requires ${minimum} access (your role is ${role}).`, 403, "insufficient_role");
  }
  return role;
}

export function logActivity(input: {
  teamId?: string | null;
  projectId?: string | null;
  actor: Pick<UserProfile, "id" | "name"> | null;
  action: string;
  targetType: string;
  targetId?: string | null;
  details?: string;
}): void {
  getDb()
    .prepare(
      "INSERT INTO activity_logs (id, team_id, project_id, actor_id, actor_name, action, target_type, target_id, details, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .run(
      randomUUID(),
      input.teamId ?? null,
      input.projectId ?? null,
      input.actor?.id ?? null,
      input.actor?.name ?? "System",
      input.action,
      input.targetType,
      input.targetId ?? null,
      (input.details ?? "").slice(0, 1_000),
      new Date().toISOString(),
    );
}
