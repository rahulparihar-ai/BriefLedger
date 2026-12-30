"use client";

import { useCallback, useEffect, useState } from "react";
import type { CommunicationKind, CommunicationRecord, ProjectBundle, UserProfile } from "@/lib/domain/types";
import { generateEmailDraftFromBundle } from "@/lib/receipt/communication";

const KINDS: Array<{ id: CommunicationKind; label: string; desc: string }> = [
  { id: "clarification", label: "Clarification questions", desc: "General open questions from the analysis" },
  { id: "missing", label: "Missing details", desc: "Gaps where the client gave no answer" },
  { id: "conflict", label: "Conflicting instructions", desc: "Contradictory quotes awaiting confirmation" },
  { id: "approval", label: "Scope approval request", desc: "Summary of confirmed vs open items" },
];

export function CommunicationPanel({
  bundle,
  user,
  emailConfigured,
  canEdit,
  onHistoryChanged,
}: {
  bundle: ProjectBundle;
  user: UserProfile | null;
  emailConfigured: boolean;
  canEdit: boolean;
  onHistoryChanged?: () => Promise<void>;
}) {
  const [kind, setKind] = useState<CommunicationKind>("clarification");
  const initial = generateEmailDraftFromBundle(bundle, "clarification", user?.name ?? "BriefLedger team");
  const [recipientEmail, setRecipientEmail] = useState(initial.recipientEmail);
  const [subject, setSubject] = useState(initial.subject);
  const [body, setBody] = useState(initial.body);
  const [history, setHistory] = useState<CommunicationRecord[]>(bundle.communications ?? []);
  const [idempotencyKey, setIdempotencyKey] = useState(() => `comm-${crypto.randomUUID()}`);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const loadHistory = useCallback(async () => {
    if (!user) return;
    try {
      const res = await fetch(`/api/projects/${bundle.project.id}/communications`);
      if (!res.ok) return;
      const json = await res.json() as { communications?: CommunicationRecord[] };
      if (json.communications) setHistory(json.communications);
    } catch { /* ignore */ }
  }, [user, bundle.project.id]);

  useEffect(() => { void loadHistory(); }, [loadHistory]);

  function regenerate(nextKind: CommunicationKind) {
    setKind(nextKind);
    const draft = generateEmailDraftFromBundle(bundle, nextKind, user?.name ?? "BriefLedger team");
    setRecipientEmail(draft.recipientEmail);
    setSubject(draft.subject);
    setBody(draft.body);
    setIdempotencyKey(`comm-${crypto.randomUUID()}`);
    setNotice(`Prepared ${nextKind} draft from current project state. Review and edit before sending.`);
    setError("");
  }

  async function copyEmail() {
    const text = `To: ${recipientEmail || "(recipient)"}\nSubject: ${subject}\n\n${body}`;
    try { await navigator.clipboard.writeText(text); setNotice("Email draft copied to clipboard."); }
    catch { setNotice("Clipboard unavailable. Select and copy the text manually."); }
  }

  async function saveRecord(status: "draft" | "opened_mail_app") {
    if (!user) { setNotice("Sign in to save communication history on the server."); return; }
    setBusy(true); setError(""); setNotice("");
    try {
      const res = await fetch(`/api/projects/${bundle.project.id}/communications`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "save", kind, recipientEmail, subject, body, status, idempotencyKey: status === "draft" ? undefined : idempotencyKey }),
      });
      const json = await res.json().catch(() => ({})) as { error?: string; deduplicated?: boolean };
      if (!res.ok) throw new Error(json.error || "Could not save communication record.");
      setNotice(json.deduplicated ? "Duplicate avoided — existing record preserved." : status === "draft" ? "Draft saved to project history." : "Logged as opened in your email app (not confirmed sent).");
      setIdempotencyKey(`comm-${crypto.randomUUID()}`);
      await loadHistory();
      await onHistoryChanged?.();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save draft.");
    } finally { setBusy(false); }
  }

  async function openMailApp() {
    const mailto = `mailto:${encodeURIComponent(recipientEmail)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    if (mailto.length > 1_900) {
      setError("Draft is too long for a mailto link. Use Copy email and paste into your email client.");
      return;
    }
    window.location.href = mailto;
    if (user && canEdit) await saveRecord("opened_mail_app");
    else setNotice("Opened your default email app. Delivery is not tracked.");
  }

  async function sendViaProvider() {
    if (!user) { setError("Sign in first to send emails through the configured provider."); return; }
    if (!recipientEmail.trim()) { setError("Enter a recipient email address first."); return; }
    setBusy(true); setError(""); setNotice("");
    try {
      const res = await fetch(`/api/projects/${bundle.project.id}/communications`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "send", kind, recipientEmail: recipientEmail.trim(), subject: subject.trim(), body: body.trim(), idempotencyKey }),
      });
      const json = await res.json().catch(() => ({})) as { error?: string; deduplicated?: boolean };
      if (!res.ok) throw new Error(json.error || "Could not send email.");
      setNotice(json.deduplicated ? "Duplicate send prevented — this email was already processed." : "Email sent via configured provider (Resend).");
      setIdempotencyKey(`comm-${crypto.randomUUID()}`);
      await loadHistory();
      await onHistoryChanged?.();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Send failed.");
    } finally { setBusy(false); }
  }

  return (
    <div className="bl-two-col">
      <section className="panel bl-card">
        <p className="eyebrow">CLIENT COMMUNICATION COMPOSER</p>
        <h2 style={{ margin: "6px 0 8px" }}>Draft &amp; review before sending</h2>
        <p className="bl-muted">Nothing is ever sent automatically. Review, edit, and choose how to deliver.</p>

        <div className="bl-kind-grid">
          {KINDS.map((item) => (
            <button key={item.id} type="button" className={`bl-kind-card ${kind === item.id ? "active" : ""}`} onClick={() => regenerate(item.id)}>
              <b>{item.label}</b>
              <small>{item.desc}</small>
            </button>
          ))}
        </div>

        <label className="field-label" htmlFor="comm-to" style={{ marginTop: 14 }}>Recipient email</label>
        <input id="comm-to" type="email" className="text-input" value={recipientEmail} onChange={(e) => setRecipientEmail(e.target.value)} placeholder="client@company.com" disabled={!canEdit} />

        <label className="field-label" htmlFor="comm-subject" style={{ marginTop: 10 }}>Subject</label>
        <input id="comm-subject" className="text-input" value={subject} onChange={(e) => setSubject(e.target.value)} disabled={!canEdit} />

        <label className="field-label" htmlFor="comm-body" style={{ marginTop: 10 }}>Message body</label>
        <textarea id="comm-body" className="conversation-textarea" style={{ minHeight: 220 }} value={body} onChange={(e) => setBody(e.target.value)} disabled={!canEdit} />

        {!emailConfigured && (
          <div className="bl-info-banner" style={{ marginTop: 12 }}>
            <b>Provider not configured:</b> Direct sending requires <code>RESEND_API_KEY</code> and <code>EMAIL_FROM</code>. Copy email and Open in email app work immediately — delivery status is never faked.
          </div>
        )}

        {error && <p className="field-error" role="alert">{error}</p>}
        {notice && <p className="receipt-notice" role="status">{notice}</p>}

        <div className="bl-action-row" style={{ marginTop: 14 }}>
          <button type="button" className="button button-quiet" onClick={() => void copyEmail()}>Copy email</button>
          <button type="button" className="button button-quiet" onClick={() => void openMailApp()}>Open in email app</button>
          {user && canEdit && <button type="button" className="button button-quiet" disabled={busy} onClick={() => void saveRecord("draft")}>Save draft</button>}
          {emailConfigured && canEdit && (
            <button type="button" className="button button-dark" disabled={busy || !recipientEmail.trim()} onClick={() => void sendViaProvider()}>
              {busy ? "Sending…" : "Send via Resend"}
            </button>
          )}
        </div>
      </section>

      <section className="panel bl-card">
        <p className="eyebrow">COMMUNICATION HISTORY</p>
        <h3 style={{ margin: "6px 0 10px" }}>Project log ({history.length})</h3>
        {!user && <p className="bl-muted">Sign in to persist drafts and communication history on the server database.</p>}
        {history.length ? (
          <div className="bl-list">
            {history.map((item) => (
              <div className="bl-comm-row" key={item.id}>
                <div className="panel-heading">
                  <b>{item.subject}</b>
                  <span className={`status-pill ${item.status === "sent" || item.status === "delivered" ? "confirmed" : item.status === "failed" ? "conflict" : "draft"}`}>{item.status.replaceAll("_", " ")}</span>
                </div>
                <small>{item.kind} · To: {item.recipientEmail || "unspecified"} · {item.actorName} · {new Date(item.createdAt).toLocaleString()}</small>
                <p>{item.body.slice(0, 180)}{item.body.length > 180 ? "…" : ""}</p>
              </div>
            ))}
          </div>
        ) : (
          <p className="bl-muted">No drafts or sent messages recorded for this project yet.</p>
        )}
      </section>
    </div>
  );
}
