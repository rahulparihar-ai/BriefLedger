import "server-only";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { getDb } from "@/lib/server/db/sqlite";
import { logActivity, PermissionError, requireTeamRole } from "@/lib/server/permissions";
import { isEmailVerified } from "@/lib/server/email-verification";
import type { ActivityLog, Team, TeamInvitation, TeamMember, TeamRole, UserProfile } from "@/lib/domain/types";

function hashInviteToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function listUserTeams(userId: string): Team[] {
  const rows = getDb().prepare(`
    SELECT t.id, t.name, t.created_by, t.created_at, tm.role,
           (SELECT COUNT(*) FROM team_members m WHERE m.team_id = t.id) as member_count
    FROM teams t
    JOIN team_members tm ON tm.team_id = t.id AND tm.user_id = ?
    ORDER BY t.created_at DESC
  `).all(userId) as Array<{ id: string; name: string; created_by: string; created_at: string; role: TeamRole; member_count: number }>;
  return rows.map((r) => ({
    id: r.id, name: r.name, createdBy: r.created_by, createdAt: r.created_at,
    role: r.role, memberCount: Number(r.member_count),
  }));
}

export function createTeam(user: UserProfile, name: string): Team {
  const clean = name.trim();
  if (!clean || clean.length > 100) throw new PermissionError("Team name must be 1–100 characters.", 400, "invalid_name");
  const db = getDb();
  const id = randomUUID();
  const now = new Date().toISOString();
  db.exec("BEGIN IMMEDIATE");
  try {
    db.prepare("INSERT INTO teams (id, name, created_by, created_at) VALUES (?, ?, ?, ?)").run(id, clean, user.id, now);
    db.prepare("INSERT INTO team_members (team_id, user_id, role, invited_by, joined_at) VALUES (?, ?, 'OWNER', ?, ?)").run(id, user.id, user.id, now);
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
  logActivity({ teamId: id, actor: user, action: "team.created", targetType: "team", targetId: id, details: `Created team "${clean}"` });
  return { id, name: clean, createdBy: user.id, createdAt: now, role: "OWNER", memberCount: 1 };
}

export function listTeamMembers(userId: string, teamId: string): TeamMember[] {
  requireTeamRole(userId, teamId, "VIEWER");
  const rows = getDb().prepare(`
    SELECT tm.team_id, tm.user_id, u.email, u.name, tm.role, tm.joined_at
    FROM team_members tm
    JOIN users u ON u.id = tm.user_id
    WHERE tm.team_id = ?
    ORDER BY tm.joined_at ASC
  `).all(teamId) as Array<{ team_id: string; user_id: string; email: string; name: string; role: TeamRole; joined_at: string }>;
  return rows.map((r) => ({ teamId: r.team_id, userId: r.user_id, email: r.email, name: r.name, role: r.role, joinedAt: r.joined_at }));
}

export function listTeamInvitations(userId: string, teamId: string): TeamInvitation[] {
  requireTeamRole(userId, teamId, "ADMIN");
  const rows = getDb().prepare("SELECT id, team_id, email, role, token_preview, expires_at, accepted_at, created_at FROM team_invitations WHERE team_id = ? ORDER BY created_at DESC").all(teamId) as Array<{
    id: string; team_id: string; email: string; role: TeamRole; token_preview: string;
    expires_at: string; accepted_at: string | null; created_at: string;
  }>;
  return rows.map((r) => ({
    id: r.id, teamId: r.team_id, email: r.email, role: r.role,
    tokenPreview: r.token_preview, expiresAt: r.expires_at, acceptedAt: r.accepted_at, createdAt: r.created_at,
  }));
}

export function createTeamInvitation(
  user: UserProfile,
  teamId: string,
  input: { email: string; role: TeamRole },
): { invitation: TeamInvitation; token: string } {
  const actorRole = requireTeamRole(user.id, teamId, "ADMIN");
  const email = input.email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new PermissionError("Enter a valid email address.", 400, "invalid_email");
  if (input.role === "OWNER" && actorRole !== "OWNER") throw new PermissionError("Only a team OWNER can invite another OWNER.", 403, "owner_required");

  const token = randomBytes(24).toString("base64url");
  const id = randomUUID();
  const now = new Date();
  const expires = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
  const preview = `${token.slice(0, 6)}…${token.slice(-4)}`;

  // Re-inviting replaces the pending link, so only one is ever active.
  getDb().prepare("DELETE FROM team_invitations WHERE team_id = ? AND email = ? AND accepted_at IS NULL").run(teamId, email);

  getDb().prepare(`
    INSERT INTO team_invitations (id, team_id, email, role, token_hash, token_preview, created_by, expires_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, teamId, email, input.role, hashInviteToken(token), preview, user.id, expires.toISOString(), now.toISOString());

  logActivity({ teamId, actor: user, action: "team.invited", targetType: "invitation", targetId: id, details: `Invited ${email} as ${input.role}` });
  return {
    invitation: { id, teamId, email, role: input.role, tokenPreview: preview, expiresAt: expires.toISOString(), acceptedAt: null, createdAt: now.toISOString() },
    token,
  };
}

export function acceptTeamInvitation(user: UserProfile, token: string): { teamId: string; role: TeamRole; teamName: string } {
  const db = getDb();
  const row = db.prepare(`
    SELECT i.id, i.team_id, i.email, i.role, i.expires_at, i.accepted_at, t.name as team_name
    FROM team_invitations i
    JOIN teams t ON t.id = i.team_id
    WHERE i.token_hash = ?
  `).get(hashInviteToken(token.trim())) as {
    id: string; team_id: string; email: string; role: TeamRole; expires_at: string; accepted_at: string | null; team_name: string;
  } | undefined;

  if (!row) throw new PermissionError("Invitation link is invalid.", 404, "invite_not_found");
  if (row.accepted_at) throw new PermissionError("This invitation link has already been used.", 409, "invite_used");
  if (Date.parse(row.expires_at) <= Date.now()) throw new PermissionError("This invitation link has expired.", 410, "invite_expired");

  if (row.email !== user.email.trim().toLowerCase()) {
    throw new PermissionError("This invitation was sent to a different email address.", 403, "invite_email_mismatch");
  }
  if (!isEmailVerified(user.id)) {
    throw new PermissionError("Verify your email at /api/auth/verify, then open the invite link again.", 403, "email_unverified");
  }

  const now = new Date().toISOString();
  db.exec("BEGIN IMMEDIATE");
  try {
    db.prepare(`
      INSERT INTO team_members (team_id, user_id, role, invited_by, joined_at)
      VALUES (?, ?, ?, NULL, ?)
      ON CONFLICT(team_id, user_id) DO NOTHING
    `).run(row.team_id, user.id, row.role, now);
    db.prepare("UPDATE team_invitations SET accepted_by = ?, accepted_at = ? WHERE id = ?").run(user.id, now, row.id);
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
  logActivity({ teamId: row.team_id, actor: user, action: "team.joined", targetType: "team_member", targetId: user.id, details: `${user.name} joined as ${row.role}` });
  const joined = db.prepare("SELECT role FROM team_members WHERE team_id = ? AND user_id = ?").get(row.team_id, user.id) as { role: TeamRole };
  return { teamId: row.team_id, role: joined.role, teamName: row.team_name };
}

export function updateTeamMemberRole(user: UserProfile, teamId: string, targetUserId: string, nextRole: TeamRole): void {
  const actorRole = requireTeamRole(user.id, teamId, "ADMIN");
  const db = getDb();
  const target = db.prepare("SELECT role FROM team_members WHERE team_id = ? AND user_id = ?").get(teamId, targetUserId) as { role: TeamRole } | undefined;
  if (!target) throw new PermissionError("Member not found in this team.", 404, "not_found");
  if (target.role === "OWNER" && actorRole !== "OWNER") throw new PermissionError("Only a team OWNER can change another OWNER's role.", 403, "owner_required");
  if (nextRole === "OWNER" && actorRole !== "OWNER") throw new PermissionError("Only a team OWNER can promote someone to OWNER.", 403, "owner_required");

  if (target.role === "OWNER" && nextRole !== "OWNER") {
    const owners = db.prepare("SELECT COUNT(*) as count FROM team_members WHERE team_id = ? AND role = 'OWNER'").get(teamId) as { count: number };
    if (Number(owners.count) <= 1) throw new PermissionError("A team must keep at least one OWNER.", 409, "last_owner");
  }

  db.prepare("UPDATE team_members SET role = ? WHERE team_id = ? AND user_id = ?").run(nextRole, teamId, targetUserId);
  logActivity({ teamId, actor: user, action: "team.role_changed", targetType: "team_member", targetId: targetUserId, details: `Changed role from ${target.role} to ${nextRole}` });
}

export function removeTeamMember(user: UserProfile, teamId: string, targetUserId: string): void {
  const actorRole = requireTeamRole(user.id, teamId, "ADMIN");
  const db = getDb();
  const target = db.prepare("SELECT role FROM team_members WHERE team_id = ? AND user_id = ?").get(teamId, targetUserId) as { role: TeamRole } | undefined;
  if (!target) throw new PermissionError("Member not found.", 404, "not_found");
  if (target.role === "OWNER" && actorRole !== "OWNER") throw new PermissionError("Only a team OWNER can remove an OWNER.", 403, "owner_required");
  if (target.role === "OWNER") {
    const owners = db.prepare("SELECT COUNT(*) as count FROM team_members WHERE team_id = ? AND role = 'OWNER'").get(teamId) as { count: number };
    if (Number(owners.count) <= 1) throw new PermissionError("Cannot remove the last OWNER of a team.", 409, "last_owner");
  }
  db.prepare("DELETE FROM team_members WHERE team_id = ? AND user_id = ?").run(teamId, targetUserId);
  logActivity({ teamId, actor: user, action: "team.member_removed", targetType: "team_member", targetId: targetUserId, details: "Removed member from team" });
}

export function listTeamActivity(userId: string, teamId: string): ActivityLog[] {
  requireTeamRole(userId, teamId, "VIEWER");
  const rows = getDb().prepare("SELECT * FROM activity_logs WHERE team_id = ? ORDER BY created_at DESC LIMIT 100").all(teamId) as Array<{
    id: string; team_id: string | null; project_id: string | null; actor_id: string | null;
    actor_name: string; action: string; target_type: string; target_id: string | null; details: string; created_at: string;
  }>;
  return rows.map((r) => ({
    id: r.id, teamId: r.team_id, projectId: r.project_id, actorId: r.actor_id,
    actorName: r.actor_name, action: r.action, targetType: r.target_type, targetId: r.target_id,
    details: r.details, createdAt: r.created_at,
  }));
}

export function renameTeam(user: UserProfile, teamId: string, name: string): void {
  requireTeamRole(user.id, teamId, "ADMIN");
  const clean = name.trim();
  if (!clean || clean.length > 100) throw new PermissionError("Team name must be 1–100 characters.", 400, "invalid_name");
  getDb().prepare("UPDATE teams SET name = ? WHERE id = ?").run(clean, teamId);
  logActivity({ teamId, actor: user, action: "team.renamed", targetType: "team", targetId: teamId, details: `Renamed team to "${clean}"` });
}

export function leaveTeam(user: UserProfile, teamId: string): void {
  const role = requireTeamRole(user.id, teamId, "VIEWER");
  const db = getDb();
  if (role === "OWNER") {
    const owners = db.prepare("SELECT COUNT(*) as count FROM team_members WHERE team_id = ? AND role = 'OWNER'").get(teamId) as { count: number };
    if (Number(owners.count) <= 1) throw new PermissionError("Make someone else an OWNER or delete the team.", 409, "last_owner");
  }
  db.prepare("DELETE FROM team_members WHERE team_id = ? AND user_id = ?").run(teamId, user.id);
  logActivity({ teamId, actor: user, action: "team.left", targetType: "team_member", targetId: user.id, details: `${user.name} left the team` });
}

/** Members and invitations cascade; team projects stay with their owners. */
export function deleteTeam(user: UserProfile, teamId: string): void {
  requireTeamRole(user.id, teamId, "OWNER");
  getDb().prepare("DELETE FROM teams WHERE id = ?").run(teamId);
}

export function cancelInvitation(user: UserProfile, teamId: string, invitationId: string): void {
  requireTeamRole(user.id, teamId, "ADMIN");
  const result = getDb().prepare("DELETE FROM team_invitations WHERE id = ? AND team_id = ? AND accepted_at IS NULL").run(invitationId, teamId);
  if (!result.changes) throw new PermissionError("No pending invitation found.", 404, "invite_not_found");
  logActivity({ teamId, actor: user, action: "team.invite_cancelled", targetType: "invitation", targetId: invitationId, details: "Cancelled an invitation" });
}
