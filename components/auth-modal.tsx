"use client";

import { useState, type FormEvent } from "react";
import type { UserProfile } from "@/lib/domain/types";

export function AuthModal({
  onClose,
  onAuthenticated,
}: {
  onClose: () => void;
  onAuthenticated: (user: UserProfile, demoProjectId?: string) => Promise<void>;
}) {
  const [mode, setMode] = useState<"login" | "register">("register");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const endpoint = mode === "register" ? "/api/auth/register" : "/api/auth/login";
      const payload = mode === "register" ? { name: name.trim(), email: email.trim(), password } : { email: email.trim(), password };
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({})) as { user?: UserProfile; error?: string };
      if (!res.ok || !json.user) throw new Error(json.error || "Authentication failed.");
      await onAuthenticated(json.user);
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not authenticate.");
    } finally {
      setBusy(false);
    }
  }

  async function startDemo() {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/auth/demo", { method: "POST" });
      const json = await res.json().catch(() => ({})) as { user?: UserProfile; demoProjectId?: string; error?: string };
      if (!res.ok || !json.user) throw new Error(json.error || "Could not open demo workspace.");
      await onAuthenticated(json.user, json.demoProjectId);
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not start demo mode.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <section className="project-modal" role="dialog" aria-modal="true" aria-labelledby="auth-dialog-title">
        <button className="icon-button modal-close" onClick={onClose} aria-label="Close sign in dialog">×</button>
        <p className="eyebrow">SERVER PERSISTENCE &amp; TEAMS</p>
        <h2 id="auth-dialog-title">{mode === "register" ? "Create an account" : "Sign in to BriefLedger"}</h2>
        <p className="modal-copy">Save projects in the server database, collaborate with teams, share links, and keep communication history.</p>

        <div className="bl-segment">
          <button type="button" className={mode === "register" ? "active" : ""} onClick={() => { setMode("register"); setError(""); }}>Create account</button>
          <button type="button" className={mode === "login" ? "active" : ""} onClick={() => { setMode("login"); setError(""); }}>Sign in</button>
        </div>

        <form onSubmit={submit}>
          {mode === "register" && (
            <>
              <label className="field-label" htmlFor="auth-name">Your name</label>
              <input id="auth-name" className="text-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Rahul Sharma" required maxLength={120} />
            </>
          )}
          <label className="field-label" htmlFor="auth-email" style={{ marginTop: mode === "register" ? 12 : 0 }}>Email</label>
          <input id="auth-email" type="email" className="text-input" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" required maxLength={160} />
          <label className="field-label" htmlFor="auth-password" style={{ marginTop: 12 }}>Password</label>
          <input id="auth-password" type="password" className="text-input" value={password} onChange={(e) => setPassword(e.target.value)} placeholder={mode === "register" ? "At least 8 characters" : "Your password"} required minLength={mode === "register" ? 8 : 1} maxLength={200} />
          {error && <p className="field-error" role="alert">{error}</p>}
          <div className="modal-actions">
            <button type="button" className="button button-quiet" onClick={onClose} disabled={busy}>Stay local</button>
            <button type="submit" className="button button-dark" disabled={busy}>{busy ? "Please wait…" : mode === "register" ? "Create account" : "Sign in"}</button>
          </div>
        </form>

        <div className="bl-demo-divider"><span>OR FOR JUDGES</span></div>
        <button type="button" className="button button-coral" style={{ width: "100%" }} disabled={busy} onClick={() => void startDemo()}>
          Try Demo Workspace (Juniper &amp; Co. — DEMO DATA)
        </button>
      </section>
    </div>
  );
}
