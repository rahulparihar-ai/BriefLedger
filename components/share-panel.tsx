"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { ActivityLog, ProjectBundle, ProjectMember, Team, TeamRole, UserProfile } from "@/lib/domain/types";

export function SharePanel({
  bundle,
  user,
  teams,
  onAssignTeam,
  onOpenAuth,
}: {
  bundle: ProjectBundle;
  user: UserProfile | null;
  teams: Team[];
  onAssignTeam: (teamId: string | null) => Promise<void>;
  onOpenAuth: () => void;
}) {
  const [members, setMembers] = useState<ProjectMember[]>([]);
  const [activity, setActivity] = useState<ActivityLog[]>([]);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<TeamRole>("EDITOR");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!user) return;
    try {
      const res = await fetch(`/api/projects/${bundle.project.id}/share`);
      const json = await res.json().catch(() => ({})) as { members?: ProjectMember[]; activity?: ActivityLog[]; error?: string };
      if (!res.ok) { setError(json.error || "Could not load sharing settings."); return; }
      setMembers(json.members ?? []);
      setActivity(json.activity ?? []);
    } catch { setError("Could not load sharing settings."); }
  }, [user, bundle.project.id]);

  useEffect(() => { void load(); }, [load]);

  if (!user) {
    return (
      <div className="empty-state panel">
        <h3>Sign in to share this project</h3>
        <p>Server-side project sharing, team assignment, reviewer attribution, and activity history require an account.</p>
        <button className="button button-dark" style={{ marginTop: 12 }} onClick={onOpenAuth}>Sign in or try Demo</button>
      </div>
    );
  }

  const canAdmin = bundle.role === "OWNER" || bundle.role === "ADMIN";

  async function share(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setError(""); setNotice("");
    try {
      const res = await fetch(`/api/projects/${bundle.project.id}/share`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim(), role }),
      });
      const json = await res.json().catch(() => ({})) as { error?: string };
      if (!res.ok) throw new Error(json.error || "Could not share project.");
      setEmail("");
      setNotice("Project shared.");
      await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not share project."); }
    finally { setBusy(false); }
  }

  async function remove(userId: string) {
    setError(""); setNotice("");
    try {
      const res = await fetch(`/api/projects/${bundle.project.id}/share?userId=${encodeURIComponent(userId)}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Could not remove collaborator.");
      setNotice("Collaborator removed.");
      await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not remove collaborator."); }
  }

  return (
    <div className="bl-two-col">
      <section className="panel bl-card">
        <p className="eyebrow">PROJECT ACCESS &amp; SHARING</p>
        <h2 style={{ margin: "6px 0 8px" }}>Your role: {bundle.role ?? "VIEWER"}</h2>
        {error && <p className="field-error" role="alert">{error}</p>}
        {notice && <p className="receipt-notice" role="status">{notice}</p>}

        {canAdmin ? (
          <>
            <label className="field-label" htmlFor="project-team-select" style={{ marginTop: 12 }}>Linked team</label>
            <select
              id="project-team-select"
              className="bl-select"
              style={{ width: "100%" }}
              value={bundle.project.teamId ?? ""}
              onChange={(e) => void onAssignTeam(e.target.value || null).then(() => load())}
            >
              <option value="">Personal project (not assigned to a team)</option>
              {teams.map((t) => <option key={t.id} value={t.id}>{t.name} ({t.role})</option>)}
            </select>

            <form onSubmit={share} className="bl-invite-box" style={{ marginTop: 14 }}>
              <p className="eyebrow">SHARE WITH AN EXISTING ACCOUNT</p>
              <div className="bl-inline-form">
                <input type="email" className="text-input" placeholder="colleague@company.com" value={email} onChange={(e) => setEmail(e.target.value)} required />
                <select className="bl-select" value={role} onChange={(e) => setRole(e.target.value as TeamRole)}>
                  <option value="ADMIN">ADMIN</option>
                  <option value="EDITOR">EDITOR</option>
                  <option value="VIEWER">VIEWER</option>
                </select>
                <button className="button button-dark" disabled={busy}>Share</button>
              </div>
            </form>
          </>
        ) : (
          <p className="bl-muted">Only OWNER or ADMIN collaborators can modify sharing permissions.</p>
        )}

        <p className="eyebrow" style={{ marginTop: 18 }}>DIRECT COLLABORATORS ({members.length})</p>
        {members.length ? (
          <div className="bl-list">
            {members.map((m) => (
              <div className="bl-member-row" key={m.userId}>
                <span><b>{m.name}</b><small>{m.email}</small></span>
                <div className="bl-member-actions">
                  <span className="status-pill draft">{m.role}</span>
                  {canAdmin && <button type="button" className="button button-quiet" onClick={() => void remove(m.userId)}>Remove</button>}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="bl-muted">No direct collaborators added yet.</p>
        )}
      </section>

      <section className="panel bl-card">
        <p className="eyebrow">PROJECT ACTIVITY LOG</p>
        <h3 style={{ margin: "6px 0 10px" }}>Recent edits &amp; approvals</h3>
        {activity.length ? (
          <div className="bl-activity-list">
            {activity.slice(0, 25).map((ev) => (
              <div className="bl-activity-row" key={ev.id}>
                <b>{ev.actorName}</b>
                <span>{ev.details || ev.action}</span>
                <small>{new Date(ev.createdAt).toLocaleString()}</small>
              </div>
            ))}
          </div>
        ) : (
          <p className="bl-muted">Activity will appear here as messages, reviews, and approvals are saved.</p>
        )}
      </section>
    </div>
  );
}
