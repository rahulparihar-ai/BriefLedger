"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { ActivityLog, Team, TeamInvitation, TeamMember, TeamRole, UserProfile } from "@/lib/domain/types";

const ROLES: TeamRole[] = ["OWNER", "ADMIN", "EDITOR", "VIEWER"];

export function TeamsPanel({
  user,
  onOpenAuth,
  onTeamsChanged,
}: {
  user: UserProfile | null;
  onOpenAuth: () => void;
  onTeamsChanged?: (teams: Team[]) => void;
}) {
  const [teams, setTeams] = useState<Team[]>([]);
  const [selectedId, setSelectedId] = useState<string>("");
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [invitations, setInvitations] = useState<TeamInvitation[]>([]);
  const [activity, setActivity] = useState<ActivityLog[]>([]);
  const [newTeamName, setNewTeamName] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<TeamRole>("EDITOR");
  const [inviteLink, setInviteLink] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const loadTeams = useCallback(async () => {
    if (!user) return;
    try {
      const res = await fetch("/api/teams");
      const json = await res.json().catch(() => ({})) as { teams?: Team[]; error?: string };
      if (!res.ok) throw new Error(json.error || "Could not load teams.");
      const list = json.teams ?? [];
      setTeams(list);
      onTeamsChanged?.(list);
      if (!selectedId && list.length) setSelectedId(list[0].id);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load teams.");
    }
  }, [user, selectedId, onTeamsChanged]);

  const loadDetails = useCallback(async (teamId: string) => {
    if (!user || !teamId) return;
    try {
      const res = await fetch(`/api/teams/${teamId}`);
      const json = await res.json().catch(() => ({})) as { members?: TeamMember[]; invitations?: TeamInvitation[]; activity?: ActivityLog[]; error?: string };
      if (!res.ok) throw new Error(json.error || "Could not load team details.");
      setMembers(json.members ?? []);
      setInvitations(json.invitations ?? []);
      setActivity(json.activity ?? []);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load team details.");
    }
  }, [user]);

  useEffect(() => { void loadTeams(); }, [loadTeams]);
  useEffect(() => { if (selectedId) void loadDetails(selectedId); }, [selectedId, loadDetails]);

  if (!user) {
    return (
      <div className="screen-content">
        <div className="empty-state panel">
          <h3>Sign in for team collaboration</h3>
          <p>Create individual user accounts, organize teams, invite collaborators via copyable links, and enforce OWNER / ADMIN / EDITOR / VIEWER permissions on the server.</p>
          <button className="button button-dark" style={{ marginTop: 14 }} onClick={onOpenAuth}>Sign in or try Demo Workspace</button>
        </div>
      </div>
    );
  }

  const activeTeam = teams.find((t) => t.id === selectedId) ?? null;
  const canManage = activeTeam?.role === "OWNER" || activeTeam?.role === "ADMIN";

  async function handleCreateTeam(e: FormEvent) {
    e.preventDefault();
    if (!newTeamName.trim()) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const res = await fetch("/api/teams", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newTeamName.trim() }),
      });
      const json = await res.json().catch(() => ({})) as { team?: Team; error?: string };
      if (!res.ok || !json.team) throw new Error(json.error || "Could not create team.");
      setNewTeamName("");
      setSelectedId(json.team.id);
      setNotice(`Team "${json.team.name}" created.`);
      await loadTeams();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not create team.");
    } finally { setBusy(false); }
  }

  async function handleInvite(e: FormEvent) {
    e.preventDefault();
    if (!activeTeam || !inviteEmail.trim()) return;
    setBusy(true); setError(""); setNotice(""); setInviteLink("");
    try {
      const res = await fetch(`/api/teams/${activeTeam.id}/invitations`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: inviteEmail.trim(), role: inviteRole }),
      });
      const json = await res.json().catch(() => ({})) as { inviteUrl?: string; error?: string; note?: string };
      if (!res.ok || !json.inviteUrl) throw new Error(json.error || "Could not create invite link.");
      setInviteLink(json.inviteUrl);
      setInviteEmail("");
      setNotice(json.note || "Invitation link created.");
      await loadDetails(activeTeam.id);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not invite member.");
    } finally { setBusy(false); }
  }

  async function manageTeam(body: Record<string, string>, done: string) {
    if (!activeTeam) return;
    setError(""); setNotice("");
    try {
      const res = await fetch(`/api/teams/${activeTeam.id}/manage`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const json = await res.json().catch(() => ({})) as { error?: string };
      if (!res.ok) throw new Error(json.error || "Could not update the team.");
      setNotice(done);
      if (body.action === "leave" || body.action === "delete") setSelectedId("");
      else await loadDetails(activeTeam.id);
      await loadTeams();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not update the team."); }
  }

  async function changeRole(userId: string, role: TeamRole) {
    if (!activeTeam) return;
    setError(""); setNotice("");
    try {
      const res = await fetch(`/api/teams/${activeTeam.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId, role }),
      });
      const json = await res.json().catch(() => ({})) as { error?: string };
      if (!res.ok) throw new Error(json.error || "Could not update role.");
      setNotice("Member role updated.");
      await loadDetails(activeTeam.id);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not update role."); }
  }

  async function removeMember(userId: string) {
    if (!activeTeam) return;
    setError(""); setNotice("");
    try {
      const res = await fetch(`/api/teams/${activeTeam.id}?userId=${encodeURIComponent(userId)}`, { method: "DELETE" });
      const json = await res.json().catch(() => ({})) as { error?: string };
      if (!res.ok) throw new Error(json.error || "Could not remove member.");
      setNotice("Member removed.");
      await loadDetails(activeTeam.id);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not remove member."); }
  }

  async function copyLink() {
    if (!inviteLink) return;
    try { await navigator.clipboard.writeText(inviteLink); setNotice("Invitation link copied to clipboard."); }
    catch { setNotice("Select and copy the invitation link manually."); }
  }

  return (
    <div className="screen-content">
      <div className="page-heading">
        <div>
          <p className="eyebrow">COLLABORATION &amp; ROLES</p>
          <h1>Teams</h1>
          <p className="page-description">Server-enforced RBAC: OWNER, ADMIN, EDITOR, and VIEWER access across shared projects.</p>
        </div>
      </div>

      {error && <div className="error-banner" role="alert">{error}</div>}
      {notice && <div className="bl-notice-banner" role="status">{notice}</div>}

      <div className="bl-two-col">
        <section className="panel bl-card">
          <p className="eyebrow">CREATE TEAM</p>
          <form onSubmit={handleCreateTeam} className="bl-inline-form">
            <input className="text-input" placeholder="e.g. Product Studio" value={newTeamName} onChange={(e) => setNewTeamName(e.target.value)} maxLength={100} aria-label="New team name" />
            <button className="button button-dark" type="submit" disabled={busy || !newTeamName.trim()}>Create</button>
          </form>

          <p className="eyebrow" style={{ marginTop: 18 }}>YOUR TEAMS ({teams.length})</p>
          {teams.length ? (
            <div className="bl-list">
              {teams.map((team) => (
                <button key={team.id} className={`bl-list-row ${team.id === selectedId ? "active" : ""}`} onClick={() => setSelectedId(team.id)}>
                  <span><b>{team.name}</b><small>{team.memberCount ?? 1} member{(team.memberCount ?? 1) === 1 ? "" : "s"}</small></span>
                  <span className="status-pill draft">{team.role}</span>
                </button>
              ))}
            </div>
          ) : (
            <p className="bl-muted">No teams yet. Create your first team above to start sharing projects.</p>
          )}
        </section>

        <section className="panel bl-card">
          {!activeTeam ? (
            <p className="bl-muted">Select or create a team to manage members, invitations, and activity.</p>
          ) : (
            <>
              <div className="panel-heading">
                <div>
                  <p className="eyebrow">TEAM DETAILS</p>
                  <h2>{activeTeam.name}</h2>
                </div>
                <span className="status-pill confirmed">{activeTeam.role}</span>
              </div>

              {canManage ? (
                <form onSubmit={handleInvite} className="bl-invite-box">
                  <p className="eyebrow">INVITE MEMBER (COPYABLE LINK)</p>
                  <div className="bl-inline-form">
                    <input type="email" className="text-input" placeholder="teammate@company.com" value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} required aria-label="Invitee email" />
                    <select className="bl-select" value={inviteRole} onChange={(e) => setInviteRole(e.target.value as TeamRole)} aria-label="Invitee role">
                      {ROLES.filter((r) => activeTeam.role === "OWNER" || r !== "OWNER").map((r) => <option key={r} value={r}>{r}</option>)}
                    </select>
                    <button className="button button-dark" type="submit" disabled={busy}>Create invite</button>
                  </div>
                  <small className="bl-muted">Email delivery requires RESEND_API_KEY; share the generated link directly.</small>
                  {inviteLink && (
                    <div className="bl-invite-link-row">
                      <input readOnly className="text-input" value={inviteLink} aria-label="Generated invitation link" />
                      <button type="button" className="button button-quiet" onClick={() => void copyLink()}>Copy link</button>
                    </div>
                  )}
                </form>
              ) : (
                <p className="bl-muted" style={{ marginTop: 10 }}>Your role is <b>{activeTeam.role}</b>. Only OWNER or ADMIN members can invite or change roles.</p>
              )}

              <p className="eyebrow" style={{ marginTop: 18 }}>MEMBERS ({members.length})</p>
              <div className="bl-list">
                {members.map((m) => (
                  <div className="bl-member-row" key={m.userId}>
                    <span><b>{m.name}</b><small>{m.email}</small></span>
                    {canManage && m.userId !== user.id ? (
                      <div className="bl-member-actions">
                        <select className="bl-select" value={m.role} onChange={(e) => void changeRole(m.userId, e.target.value as TeamRole)} aria-label={`Role for ${m.name}`}>
                          {ROLES.filter((r) => activeTeam.role === "OWNER" || r !== "OWNER").map((r) => <option key={r} value={r}>{r}</option>)}
                        </select>
                        <button type="button" className="button button-quiet" onClick={() => void removeMember(m.userId)}>Remove</button>
                      </div>
                    ) : (
                      <span className="status-pill confirmed">{m.role}</span>
                    )}
                  </div>
                ))}
              </div>

              {invitations.length > 0 && (
                <>
                  <p className="eyebrow" style={{ marginTop: 18 }}>INVITATIONS ({invitations.length})</p>
                  <div className="bl-list">
                    {invitations.map((inv) => (
                      <div className="bl-member-row" key={inv.id}>
                        <span><b>{inv.email}</b><small>Token {inv.tokenPreview} · Expires {inv.expiresAt.slice(0, 10)}</small></span>
                        <span className={`status-pill ${inv.acceptedAt ? "confirmed" : "unclear"}`}>{inv.acceptedAt ? "Accepted" : inv.role}</span>
                        {!inv.acceptedAt && <button type="button" onClick={() => manageTeam({ action: "cancel_invite", invitationId: inv.id }, "Invitation cancelled.")}>Cancel invite</button>}
                      </div>
                    ))}
                  </div>
                </>
              )}

              {activeTeam && (
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 18 }}>
                  {canManage && <button type="button" onClick={() => { const name = window.prompt("New team name", activeTeam.name); if (name) void manageTeam({ action: "rename", name }, "Team renamed."); }}>Rename team</button>}
                  <button type="button" onClick={() => { if (window.confirm("Leave this team?")) void manageTeam({ action: "leave" }, "You left the team."); }}>Leave team</button>
                  {activeTeam.role === "OWNER" && <button type="button" onClick={() => { if (window.confirm("Delete this team? Projects stay with their owners.")) void manageTeam({ action: "delete" }, "Team deleted."); }}>Delete team</button>}
                </div>
              )}

              <p className="eyebrow" style={{ marginTop: 18 }}>ACTIVITY HISTORY</p>
              {activity.length ? (
                <div className="bl-activity-list">
                  {activity.slice(0, 20).map((ev) => (
                    <div key={ev.id} className="bl-activity-row">
                      <b>{ev.actorName}</b>
                      <span>{ev.details || ev.action}</span>
                      <small>{new Date(ev.createdAt).toLocaleString()}</small>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="bl-muted">No recorded team activity yet.</p>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
