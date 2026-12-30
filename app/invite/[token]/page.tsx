"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";

export default function AcceptInvitePage() {
  const params = useParams<{ token: string }>();
  const router = useRouter();
  const [status, setStatus] = useState<"idle" | "busy" | "done" | "error">("idle");
  const [message, setMessage] = useState("");

  async function accept() {
    setStatus("busy");
    setMessage("");
    try {
      const res = await fetch("/api/invitations/accept", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: params.token }),
      });
      const json = await res.json().catch(() => ({})) as { error?: string; teamName?: string; role?: string };
      if (!res.ok) {
        setStatus("error");
        setMessage(res.status === 401
          ? "Please sign in or create an account in the workspace first, then reopen this invite link."
          : json.error || "Could not accept invitation.");
        return;
      }
      setStatus("done");
      setMessage(`Joined "${json.teamName}" as ${json.role}. Redirecting to workspace…`);
      window.setTimeout(() => router.push("/workspace"), 1200);
    } catch {
      setStatus("error");
      setMessage("Network error while accepting the invitation.");
    }
  }

  return (
    <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 24, background: "#f6f7f8" }}>
      <section style={{ width: "min(440px, 100%)", background: "#fff", border: "1px solid #e5e9ee", borderRadius: 12, padding: 28, boxShadow: "0 16px 42px rgba(26,46,73,.07)" }}>
        <p style={{ margin: 0, fontSize: 10, fontWeight: 700, letterSpacing: 1.4, color: "#728093" }}>BRIEFLEDGER · TEAM INVITATION</p>
        <h1 style={{ margin: "10px 0 8px", fontSize: 22, color: "#172943" }}>Accept team invite</h1>
        <p style={{ margin: "0 0 18px", fontSize: 13, color: "#5e6c7b", lineHeight: 1.6 }}>
          Join this shared BriefLedger team workspace to collaborate on client conversations, requirements, and Scope Receipts.
        </p>
        {message && (
          <p role="status" style={{ padding: "10px 12px", borderRadius: 8, background: status === "done" ? "#eaf5ef" : "#fef2f2", color: status === "done" ? "#2f6e55" : "#991b1b", fontSize: 12 }}>
            {message}
          </p>
        )}
        <div style={{ display: "flex", gap: 10, marginTop: 18 }}>
          <button className="button button-dark" disabled={status === "busy" || status === "done"} onClick={() => void accept()}>
            {status === "busy" ? "Joining…" : "Accept invitation"}
          </button>
          <Link className="button button-quiet" href="/workspace">Open workspace</Link>
        </div>
      </section>
    </main>
  );
}
