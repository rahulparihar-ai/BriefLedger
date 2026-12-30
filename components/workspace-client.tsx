"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import {
  AnalysisResponseSchema,
  BackupPayloadSchema,
  ProjectTypeSchema,
  type AnalysisResponse,
  type Project,
  type ProjectBundle,
  type ProjectType,
  type RequirementCandidate,
  type ReviewRequest,
  type Team,
  type UserProfile,
} from "@/lib/domain/types";
import { canConfirmRequirement, deriveRequirementStatus } from "@/lib/domain/status";
import { checklistSummary, evaluateProjectChecklist } from "@/lib/domain/checklist";
import { buildScopeReceiptMarkdown } from "@/lib/receipt/format";
import {
  createProject as createLocalProject,
  deleteProject as deleteLocalProject,
  getProjectBundle as getLocalBundle,
  importProjectBundle as importLocalBundle,
  listAllProjectBundles,
  listProjects as listLocalProjects,
  persistAnalysis as persistLocalAnalysis,
  recordReview as recordLocalReview,
  saveAssessment as saveLocalAssessment,
  saveConversation as saveLocalConversation,
  saveScopeReceiptEdits as saveLocalReceiptEdits,
  updateProject as updateLocalProject,
  StorageError,
} from "@/lib/storage/indexeddb";
import { buildPrintableReceiptHtml, generateScopeReceiptPdf } from "@/lib/receipt/pdf";
import { getRecentProjects, searchProjectsDetailed, type ProjectSort } from "@/lib/search/projects";
import { buildDemoProjectBundle } from "@/lib/demo/sample-project";
import { AuthModal } from "@/components/auth-modal";
import { TeamsPanel } from "@/components/teams-panel";
import { CommunicationPanel } from "@/components/communication-panel";
import { SharePanel } from "@/components/share-panel";

type Screen = "Overview" | "Projects" | "Teams" | "Workspace";
type ProjectTab = "Overview" | "Conversation" | "Requirements" | "Scope Receipt" | "Client Email" | "Team & Access";
type LedgerFilter = "All" | "Confirmed" | "Needs review" | "Unclear" | "Missing" | "Conflicts" | "AI Suggestions" | "Rejected";
type Status = RequirementCandidate["status"];
type ServerStatus = {
  storage?: { backend: string; schemaVersion: number; postgresUrlConfigured: boolean; syncScope: string };
  integrations?: { geminiConfigured: boolean; emailConfigured: boolean; emailProvider: string | null };
};

function Icon({ name, size = 18 }: { name: string; size?: number }) {
  const common = { width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.7, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true as const };
  const shapes: Record<string, React.ReactNode> = {
    grid: <><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></>,
    folder: <><path d="M3.5 6.5h6l2 2h9v9.8a1.7 1.7 0 0 1-1.7 1.7H5.2a1.7 1.7 0 0 1-1.7-1.7z"/><path d="M3.5 9h17"/></>,
    file: <><path d="M7 3.5h7l4.5 4.6v12.4H7z"/><path d="M14 3.8v4.8h4.3M9.5 13h6M9.5 16.5h6"/></>,
    plus: <><path d="M12 5v14M5 12h14"/></>,
    search: <><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 4.5 4.5"/></>,
    chevron: <path d="m9 18 6-6-6-6"/>,
    arrow: <><path d="M5 12h14"/><path d="m13 6 6 6-6 6"/></>,
    check: <path d="m5 12 4.2 4.2L19 6.8"/>,
    clock: <><circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3.5 2"/></>,
    spark: <><path d="m12 3 1.5 6 6 1.5-6 1.5-1.5 6-1.5-6L4.5 10.5 10.5 9z"/></>,
    quote: <><path d="M9.5 11H5.8a.8.8 0 0 1-.8-.8V7.5a.8.8 0 0 1 .8-.8h3.7v4.3a6 6 0 0 1-4.5 5.8M19 11h-3.7a.8.8 0 0 1-.8-.8V7.5a.8.8 0 0 1 .8-.8H19v4.3a6 6 0 0 1-4.5 5.8"/></>,
    users: <><circle cx="9" cy="8" r="3"/><path d="M3 19a6 6 0 0 1 12 0"/><circle cx="17" cy="9" r="2.2"/><path d="M15.5 19a4.5 4.5 0 0 1 5.5-4.3"/></>,
    mail: <><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></>,
    menu: <><path d="M4 7h16M4 12h16M4 17h16"/></>,
    close: <><path d="m6 6 12 12M18 6 6 18"/></>,
    copy: <><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></>,
    upload: <><path d="M12 16V4m0 0-4 4m4-4 4 4"/><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/></>,
  };
  return <svg {...common}>{shapes[name] ?? shapes.file}</svg>;
}

function Wordmark() {
  return <Link href="/" className="workspace-brand"><span className="workspace-mark"><i/><i/><i/></span><span>briefledger</span></Link>;
}

function statusText(status: Status): string {
  return ({ confirmed: "Confirmed", needs_review: "Needs review", unclear: "Unclear", missing: "Missing", conflict: "Conflict", ai_suggestion: "AI suggestion", rejected: "Rejected" })[status];
}

function StatusPill({ status }: { status: Status | "draft" | "in-review" }) {
  const text = status === "draft" ? "Draft" : status === "in-review" ? "In review" : statusText(status);
  return <span className={`status-pill ${status}`}><span />{text}</span>;
}

function getBundleCounts(bundle: ProjectBundle) {
  const evidenceById = new Map<string, ProjectBundle["evidence"]>();
  const assessmentById = new Map(bundle.assessments.map((a) => [a.id, a]));
  for (const span of bundle.evidence) evidenceById.set(span.requirementId, [...(evidenceById.get(span.requirementId) ?? []), span]);
  const statuses = bundle.candidates.map((c) => deriveRequirementStatus(c, evidenceById.get(c.id) ?? [], c.assessmentId ? assessmentById.get(c.assessmentId) ?? null : null));
  return {
    confirmed: statuses.filter((s) => s === "confirmed").length,
    review: statuses.filter((s) => s === "needs_review").length,
    unclear: statuses.filter((s) => s === "unclear").length,
    missing: statuses.filter((s) => s === "missing").length,
    conflicts: statuses.filter((s) => s === "conflict").length,
    suggestions: statuses.filter((s) => s === "ai_suggestion").length,
    rejected: statuses.filter((s) => s === "rejected").length,
  };
}

function Sidebar({
  screen, onScreen, onNew, onProject, projects, user, onOpenAuth, onSignOut, mobileOpen, onMobileClose, onQuickSearch,
}: {
  screen: Screen; onScreen: (s: Screen) => void; onNew: () => void; onProject: (p: Project) => void;
  projects: Project[]; user: UserProfile | null; onOpenAuth: () => void; onSignOut: () => void;
  mobileOpen: boolean; onMobileClose: () => void; onQuickSearch: (query: string) => void;
}) {
  const [quickQuery, setQuickQuery] = useState("");
  const matching = useMemo(() => {
    const q = quickQuery.trim().toLowerCase();
    if (!q) return [];
    return projects.filter((p) => p.title.toLowerCase().includes(q) || (p.clientName ?? "").toLowerCase().includes(q)).slice(0, 4);
  }, [projects, quickQuery]);

  return <>
    {mobileOpen && <button className="mobile-scrim" onClick={onMobileClose} aria-label="Close navigation"/>}
    <aside className={`app-sidebar ${mobileOpen ? "mobile-open" : ""}`}>
      <div className="sidebar-top"><Wordmark/><button className="icon-button sidebar-mobile-close" onClick={onMobileClose} aria-label="Close navigation"><Icon name="close"/></button></div>
      <div className="workspace-switcher">
        <span className="workspace-avatar">{user ? user.name.slice(0, 2).toUpperCase() : "BL"}</span>
        <span className="switcher-copy"><b>{user ? user.name : "Local workspace"}</b><small>{user ? "Server SQLite DB" : "This browser only"}</small></span>
      </div>
      <div className="sidebar-search-wrap">
        <form onSubmit={(e) => { e.preventDefault(); onQuickSearch(quickQuery); onMobileClose(); }} className="sidebar-search">
          <Icon name="search" size={16}/>
          <input
            type="search"
            value={quickQuery}
            onChange={(e) => setQuickQuery(e.target.value)}
            placeholder="Search projects…"
            aria-label="Quick project search"
          />
        </form>
        {matching.length > 0 && (
          <div className="sidebar-search-results">
            {matching.map((p) => (
              <button key={p.id} type="button" onClick={() => { onProject(p); setQuickQuery(""); onMobileClose(); }}>
                <b>{p.title}</b>
                {p.clientName && <small>{p.clientName}</small>}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="sidebar-section-label">WORKSPACE</div>
      <nav className="sidebar-nav" aria-label="Workspace navigation">
        <button className={`sidebar-link ${screen === "Overview" ? "selected" : ""}`} onClick={() => { onScreen("Overview"); onMobileClose(); }}><Icon name="grid" size={18}/><span>Overview</span></button>
        <button className={`sidebar-link ${screen === "Projects" ? "selected" : ""}`} onClick={() => { onScreen("Projects"); onMobileClose(); }}><Icon name="folder" size={18}/><span>Projects</span><span className="nav-count">{projects.length}</span></button>
        <button className={`sidebar-link ${screen === "Teams" ? "selected" : ""}`} onClick={() => { onScreen("Teams"); onMobileClose(); }}><Icon name="users" size={18}/><span>Teams</span></button>
      </nav>
      <div className="sidebar-project-heading"><span className="sidebar-section-label">RECENT PROJECTS</span><button className="sidebar-add" onClick={onNew} aria-label="Create project"><Icon name="plus" size={17}/></button></div>
      {projects.slice(0, 5).map((project) => (
        <button key={project.id} className="sidebar-project-link" onClick={() => { onProject(project); onMobileClose(); }}>
          <span className="project-color-dot"/>
          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{project.title}</span>
          {project.isDemo && <span className="demo-tag">DEMO</span>}
        </button>
      ))}
      <div className="sidebar-spacer"/>
      <div className="evidence-note"><div className="evidence-note-icon"><Icon name="spark" size={16}/></div><div><b>Evidence comes first.</b><p>AI proposals never approve themselves.</p><span>Source · support · human review</span></div></div>
      <div className="sidebar-profile">
        {user ? (
          <>
            <span className="profile-avatar">{user.name.slice(0, 2).toUpperCase()}</span>
            <span style={{ minWidth: 0 }}><b style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{user.name}</b><small style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{user.email}</small></span>
            <button type="button" className="bl-text-btn" onClick={onSignOut}>Out</button>
          </>
        ) : (
          <button type="button" className="button button-quiet" style={{ width: "100%", minHeight: 38 }} onClick={onOpenAuth}>Sign in / Try Demo</button>
        )}
      </div>
    </aside>
  </>;
}

function Topbar({ title, onMenu, onNew, syncLabel, syncState }: { title: string; onMenu: () => void; onNew: () => void; syncLabel: string; syncState: "saved" | "saving" | "error" }) {
  return <header className="workspace-topbar">
    <button className="icon-button mobile-menu-button" onClick={onMenu} aria-label="Open navigation"><Icon name="menu"/></button>
    <div className="breadcrumbs"><span>Workspace</span><Icon name="chevron" size={14}/><span>{title}</span></div>
    <div className="topbar-actions">
      <span className={`environment-badge sync-${syncState}`}><i/> {syncLabel}</span>
      <button className="button button-dark topbar-new" onClick={onNew}><Icon name="plus" size={16}/> New project</button>
    </div>
  </header>;
}

function PageHeading({ eyebrow, title, description, action }: { eyebrow?: string; title: string; description?: string; action?: React.ReactNode }) {
  return <div className="page-heading"><div>{eyebrow && <p className="eyebrow">{eyebrow}</p>}<h1>{title}</h1>{description && <p className="page-description">{description}</p>}</div>{action && <div className="heading-action">{action}</div>}</div>;
}

function ProjectDialog({
  project, onClose, onCreate, onUpdate,
}: {
  project?: Project; onClose: () => void;
  onCreate: (title: string, type: ProjectType, clientName: string, clientEmail: string) => Promise<void>;
  onUpdate: (projectId: string, title: string, type: ProjectType, clientName: string, clientEmail: string) => Promise<void>;
}) {
  const [title, setTitle] = useState(project?.title ?? "");
  const [type, setType] = useState<ProjectType>(project?.type ?? "Website");
  const [clientName, setClientName] = useState(project?.clientName ?? "");
  const [clientEmail, setClientEmail] = useState(project?.clientEmail ?? "");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!title.trim()) { setError("Add a project name to continue."); return; }
    setSaving(true);
    try {
      if (project) await onUpdate(project.id, title.trim(), type, clientName.trim(), clientEmail.trim());
      else await onCreate(title.trim(), type, clientName.trim(), clientEmail.trim());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save project.");
    } finally { setSaving(false); }
  }

  return <div className="modal-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget && !saving) onClose(); }}>
    <section className="project-modal" role="dialog" aria-modal="true" aria-labelledby="project-dialog-title">
      <button className="icon-button modal-close" onClick={onClose} aria-label="Close dialog"><Icon name="close"/></button>
      <p className="eyebrow">{project ? "PROJECT DETAILS" : "A NEW PROJECT"}</p>
      <h2 id="project-dialog-title">{project ? "Edit project details" : "Start with the basics."}</h2>
      <p className="modal-copy">Only a project name is required. Client info is optional and appears in Search, PDFs, and email drafts.</p>
      <form onSubmit={submit}>
        <label className="field-label" htmlFor="project-title">Project name *</label>
        <input autoFocus id="project-title" className="text-input" value={title} onChange={(e) => { setTitle(e.target.value); setError(""); }} placeholder="e.g. Northstar studio website" maxLength={80}/>
        <div className="bl-two-col-tight" style={{ marginTop: 12 }}>
          <div>
            <label className="field-label" htmlFor="project-client">Client name (optional)</label>
            <input id="project-client" className="text-input" value={clientName} onChange={(e) => setClientName(e.target.value)} placeholder="e.g. Northstar Studio" maxLength={120}/>
          </div>
          <div>
            <label className="field-label" htmlFor="project-client-email">Client email (optional)</label>
            <input id="project-client-email" type="email" className="text-input" value={clientEmail} onChange={(e) => setClientEmail(e.target.value)} placeholder="client@company.com" maxLength={160}/>
          </div>
        </div>
        <span className="field-label type-label" id="project-type-label">Project type</span>
        <div className="type-options" role="group" aria-labelledby="project-type-label">
          {ProjectTypeSchema.options.map((option) => (
            <button key={option} type="button" aria-pressed={type === option} className={`type-option ${type === option ? "selected" : ""}`} onClick={() => setType(option)}>
              <span className="type-option-icon"><Icon name={option === "Website" ? "grid" : option === "E-commerce" ? "folder" : "file"} size={17}/></span>
              {option}
              <span className="type-radio"/>
            </button>
          ))}
        </div>
        {error && <p className="field-error" role="alert">{error}</p>}
        <div className="modal-actions">
          <button type="button" className="button button-quiet" onClick={onClose} disabled={saving}>Cancel</button>
          <button type="submit" className="button button-dark" disabled={saving}>{saving ? "Saving…" : project ? "Save changes" : "Create project →"}</button>
        </div>
      </form>
    </section>
  </div>;
}

function Overview({
  projects, bundles, stats, onNew, onOpen, onProjects, onLoadDemo, storageError, user, serverStatus,
  localCountToMigrate, onMigrateLocal, onExportBackup, onImportBackup, onOpenAuth,
}: {
  projects: Project[]; bundles: ProjectBundle[];
  stats: { candidates: number; confirmed: number; questions: number };
  onNew: () => void; onOpen: (p: Project) => void; onProjects: () => void; onLoadDemo: () => Promise<void>;
  storageError: string; user: UserProfile | null; serverStatus: ServerStatus | null;
  localCountToMigrate: number; onMigrateLocal: () => Promise<void>;
  onExportBackup: () => Promise<void>; onImportBackup: (file: File) => Promise<void>;
  onOpenAuth: () => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const recent = getRecentProjects(bundles, 5);
  return <div className="screen-content overview-screen">
    <div className="welcome-line">
      <div>
        <p className="eyebrow">{user ? "PERSISTENT SERVER WORKSPACE" : "YOUR LOCAL WORKSPACE"}</p>
        <h1>Workspace overview <span className="wave">✳</span></h1>
        <p>Turn messy client chats into source-linked, human-approved Scope Receipts.</p>
      </div>
      <div className="bl-action-row">
        <button className="button button-quiet" onClick={() => void onLoadDemo()}>Try Demo Project</button>
        <button className="button button-dark" onClick={onNew}><Icon name="plus" size={16}/> Create a project</button>
      </div>
    </div>

    {storageError && <div className="error-banner" role="alert"><Icon name="clock" size={17}/><span><b>Storage notice:</b> {storageError}</span></div>}
    {user && localCountToMigrate > 0 && (
      <div className="bl-info-banner" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, marginBottom: 14 }}>
        <span>Found <b>{localCountToMigrate}</b> project{localCountToMigrate === 1 ? "" : "s"} saved in this browser&apos;s IndexedDB. Migrate them to your server database so nothing is lost.</span>
        <button className="button button-dark" onClick={() => void onMigrateLocal()}>Migrate now</button>
      </div>
    )}

    <div className="overview-metrics">
      <div className="metric-card"><div className="metric-label">YOUR PROJECTS <span className="metric-icon navy"><Icon name="folder" size={16}/></span></div><div className="metric-value">{projects.length}<span>{user ? "in SQLite DB" : "in IndexedDB"}</span></div><div className="metric-foot">Persists across restarts &amp; reloads</div></div>
      <div className="metric-card"><div className="metric-label">REQUIREMENTS <span className="metric-icon coral"><Icon name="file" size={16}/></span></div><div className="metric-value">{stats.candidates}<span>extracted items</span></div><div className="metric-foot">AI output stays unconfirmed until review</div></div>
      <div className="metric-card"><div className="metric-label">CONFIRMED <span className="metric-icon amber"><Icon name="check" size={16}/></span></div><div className="metric-value">{stats.confirmed}<span>human approved</span></div><div className="metric-foot">Client evidence + L2 support + human approval</div></div>
    </div>

    <div className="dashboard-grid">
      <section className="panel recent-panel">
        <div className="panel-heading"><div><p className="eyebrow">RECENTLY ACTIVE</p><h2>Projects</h2></div><button className="subtle-link" onClick={onProjects}>Search all <Icon name="arrow" size={14}/></button></div>
        {recent.length ? recent.map(({ project }) => (
          <button key={project.id} className="project-row" onClick={() => onOpen(project)}>
            <span className="project-thumb new-thumb"><Icon name="file" size={21}/></span>
            <span className="project-main-copy">
              <span className="project-title-line"><b>{project.title}</b>{project.isDemo && <span className="demo-tag">DEMO DATA</span>}</span>
              <small>{project.type}{project.clientName ? ` · ${project.clientName}` : ""} · v{project.version ?? 1}</small>
              <span className="project-progress"><span><i style={{ width: project.analysisRunId ? "75%" : project.sourceText ? "35%" : "10%" }}/></span><em>{project.analysisRunId ? "Analysis ready" : project.sourceText ? "Ready to analyze" : "Needs conversation"}</em></span>
            </span>
            <span className="project-row-status"><StatusPill status={project.analysisRunId ? "in-review" : "draft"}/><small>{new Date(project.updatedAt).toLocaleDateString()}</small></span>
            <Icon name="chevron" size={17}/>
          </button>
        )) : (
          <div className="empty-projects">
            <div className="empty-ledger-icon"><Icon name="folder" size={20}/></div>
            <b>Explore BriefLedger in two minutes.</b>
            <p>Load the clearly labelled <b>Juniper &amp; Co. Demo Project</b> or create your own project from a client conversation.</p>
            <div className="bl-action-row" style={{ marginTop: 10 }}>
              <button className="button button-coral" onClick={() => void onLoadDemo()}>Load Demo Project</button>
              <button className="button button-dark" onClick={onNew}><Icon name="plus" size={15}/> New project</button>
            </div>
          </div>
        )}
      </section>

      <aside className="overview-aside">
        <section className="panel focus-panel">
          <p className="eyebrow">SYSTEM STATUS</p>
          <h2 style={{ margin: "6px 0 10px" }}>Honest runtime readiness</h2>
          <div className="bl-status-list">
            <div><span>Storage backend</span><b>{user ? "SQLite DB (persisted)" : "IndexedDB (browser)"}</b></div>
            <div><span>Gemini AI key</span><b>{serverStatus?.integrations?.geminiConfigured ? "Configured" : "Not set"}</b></div>
            <div><span>Email provider</span><b>{serverStatus?.integrations?.emailConfigured ? "Resend active" : "Draft / mailto"}</b></div>
            <div><span>Team accounts</span><b>{user ? `Signed in (${user.email})` : "Local mode"}</b></div>
          </div>
          <div className="bl-action-row" style={{ marginTop: 12 }}>
            {!user && <button className="button button-quiet" onClick={onOpenAuth}>Sign in / Accounts</button>}
            <button className="button button-quiet" onClick={() => void onExportBackup()}>Export backup</button>
            <button className="button button-quiet" onClick={() => fileRef.current?.click()}>Restore JSON</button>
            <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void onImportBackup(f); e.target.value = ""; }} />
          </div>
        </section>
      </aside>
    </div>
  </div>;
}

function ProjectsScreen({
  bundles, onNew, onOpen, initialQuery,
}: {
  bundles: ProjectBundle[]; onNew: () => void; onOpen: (p: Project) => void; initialQuery: string;
}) {
  const [query, setQuery] = useState(initialQuery);
  const [status, setStatus] = useState("");
  const [projectType, setProjectType] = useState("");
  const [createdFrom, setCreatedFrom] = useState("");
  const [createdTo, setCreatedTo] = useState("");
  const [updatedFrom, setUpdatedFrom] = useState("");
  const [updatedTo, setUpdatedTo] = useState("");
  const [sort, setSort] = useState<ProjectSort>("updated");

  useEffect(() => { setQuery(initialQuery); }, [initialQuery]);

  const matches = useMemo(() => searchProjectsDetailed(bundles, {
    query, status, projectType, createdFrom, createdTo, updatedFrom, updatedTo, sort,
  }), [bundles, query, status, projectType, createdFrom, createdTo, updatedFrom, updatedTo, sort]);

  const hasFilters = !!(query || status || projectType || createdFrom || createdTo || updatedFrom || updatedTo || sort !== "updated");
  function clearFilters() {
    setQuery(""); setStatus(""); setProjectType(""); setCreatedFrom(""); setCreatedTo(""); setUpdatedFrom(""); setUpdatedTo(""); setSort("updated");
  }

  return <div className="screen-content">
    <PageHeading
      eyebrow="ADVANCED SEARCH & FILTERS"
      title="Projects"
      description="Search project names, clients, conversation content, and extracted requirements."
      action={<button className="button button-dark" onClick={onNew}><Icon name="plus" size={16}/> New project</button>}
    />

    <section className="panel bl-search-bar">
      <div className="bl-search-row">
        <input type="search" className="text-input" aria-label="Search projects" placeholder="Search name, client, conversation text, or requirement…" value={query} onChange={(e) => setQuery(e.target.value)}/>
        <select className="bl-select" aria-label="Filter by requirement status" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">Any status</option>
          {["confirmed", "needs_review", "unclear", "missing", "conflict", "ai_suggestion", "rejected"].map((v) => <option key={v} value={v}>{v.replace("_", " ")}</option>)}
        </select>
        <select className="bl-select" aria-label="Filter by project type" value={projectType} onChange={(e) => setProjectType(e.target.value)}>
          <option value="">Any type</option>
          {ProjectTypeSchema.options.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
        <select className="bl-select" aria-label="Sort projects" value={sort} onChange={(e) => setSort(e.target.value as ProjectSort)}>
          <option value="updated">Newest updated</option>
          <option value="updated_asc">Oldest updated</option>
          <option value="created">Newest created</option>
          <option value="created_asc">Oldest created</option>
          <option value="name">Name (A–Z)</option>
        </select>
      </div>
      <div className="bl-date-row">
        <label>Created from <input type="date" value={createdFrom} onChange={(e) => setCreatedFrom(e.target.value)}/></label>
        <label>Created to <input type="date" value={createdTo} onChange={(e) => setCreatedTo(e.target.value)}/></label>
        <label>Updated from <input type="date" value={updatedFrom} onChange={(e) => setUpdatedFrom(e.target.value)}/></label>
        <label>Updated to <input type="date" value={updatedTo} onChange={(e) => setUpdatedTo(e.target.value)}/></label>
        {hasFilters && <button type="button" className="button button-quiet" onClick={clearFilters}>Clear filters</button>}
      </div>
      <p className="bl-muted" style={{ margin: "8px 0 0" }}>Showing <b>{matches.length}</b> of {bundles.length} project{bundles.length === 1 ? "" : "s"}</p>
    </section>

    <div className="project-list-panel panel">
      <div className="project-list-head"><span>PROJECT / CLIENT</span><span>TYPE</span><span>STATUS</span><span>UPDATED</span><span/></div>
      {matches.map(({ bundle, matchedIn }) => (
        <button className="project-list-row" key={bundle.project.id} onClick={() => onOpen(bundle.project)}>
          <span className="list-project-name">
            <span className="table-project-icon new-thumb"><Icon name="file" size={18}/></span>
            <span style={{ minWidth: 0 }}>
              <b>{bundle.project.title}</b> {bundle.project.isDemo && <span className="demo-tag">DEMO</span>}
              <small style={{ display: "block", color: "#8592a1" }}>
                {bundle.project.clientName || "No client specified"}
                {matchedIn.length > 0 && ` · matched in ${matchedIn.join(", ")}`}
              </small>
            </span>
          </span>
          <span>{bundle.project.type}</span>
          <StatusPill status={bundle.project.analysisRunId ? "in-review" : "draft"}/>
          <span>{new Date(bundle.project.updatedAt).toLocaleString()}</span>
          <Icon name="chevron" size={16}/>
        </button>
      ))}
    </div>

    {!matches.length && (
      <div className="empty-state panel" style={{ marginTop: 12 }}>
        <div className="empty-state-icon"><Icon name="search" size={22}/></div>
        <h3>{bundles.length ? "No matching projects" : "No projects yet"}</h3>
        <p>{bundles.length ? "Try clearing one of your search terms or date filters." : "Create your first project or load the demo project from Overview."}</p>
        {bundles.length > 0 ? <button className="button button-quiet" style={{ marginTop: 10 }} onClick={clearFilters}>Clear search &amp; filters</button> : <button className="button button-dark" style={{ marginTop: 10 }} onClick={onNew}>Create project</button>}
      </div>
    )}
  </div>;
}

function MessageList({ bundle }: { bundle: ProjectBundle }) {
  return <div className="source-message-list">{bundle.messages.map((m) => (
    <article id={`source-message-${m.id}`} tabIndex={-1} className="source-message panel" key={m.id}>
      <div className="source-message-meta"><span className="source-message-avatar">{m.speaker.slice(0, 1).toUpperCase()}</span><b>{m.speaker}</b><span>Message {m.sequence}</span><span className="source-immutable"><Icon name="check" size={12}/> Original · read only</span></div>
      <p>{m.originalText}</p>
      <small className="source-hash">SHA-256 {m.contentHash.slice(0, 14)}…</small>
    </article>
  ))}</div>;
}

function RequirementCard({
  candidate, bundle, onReview, onReassess, canEdit, currentUserName,
}: {
  candidate: RequirementCandidate; bundle: ProjectBundle;
  onReview: (request: ReviewRequest) => Promise<void>;
  onReassess: (candidate: RequirementCandidate) => Promise<void>;
  canEdit: boolean;
  currentUserName: string | null;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(candidate.claimText);
  const [showRelink, setShowRelink] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [addingNote, setAddingNote] = useState(false);
  const [noteDraft, setNoteDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const evidence = bundle.evidence.filter((span) => candidate.evidenceIds.includes(span.id));
  const selectedEvidence = evidence.filter((span) => span.selected);
  const assessment = bundle.assessments.find((a) => a.id === candidate.assessmentId) ?? null;
  const status = deriveRequirementStatus(candidate, evidence, assessment);
  const sourceById = new Map(bundle.messages.map((m) => [m.id, m]));
  const reviewHistory = bundle.reviews.filter((ev) => ev.requirementId === candidate.id);
  const confirmable = canEdit && canConfirmRequirement(candidate, evidence, assessment);

  async function run(action: () => Promise<void>) {
    setBusy(true); setError("");
    try { await action(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Review action could not be saved."); }
    finally { setBusy(false); }
  }

  const supportNeedsRefresh = !!selectedEvidence.length && (!assessment || assessment.label !== "supported" || !selectedEvidence.every((s) => assessment.evidenceIds.includes(s.id)));

  return <article className="requirement-card panel">
    <div className="requirement-card-top">
      <StatusPill status={status}/>
      <span className="requirement-source-label">
        {candidate.category} · {candidate.origin === "client" ? "Client-originated" : candidate.origin === "checklist" ? "Checklist gap" : "AI proposal"}
        {candidate.reviewerName && ` · Reviewer: ${candidate.reviewerName}`}
      </span>
    </div>
    {editing ? (
      <div className="requirement-edit">
        <label className="field-label" htmlFor={`edit-${candidate.id}`}>Requirement wording</label>
        <textarea id={`edit-${candidate.id}`} value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={1_000}/>
        <div>
          <button className="button button-quiet" onClick={() => { setDraft(candidate.claimText); setEditing(false); }}>Cancel</button>
          <button className="button button-dark" disabled={busy || !draft.trim()} onClick={() => void run(async () => { await onReview({ projectId: candidate.projectId, requirementId: candidate.id, action: "edit", editedText: draft.trim(), expectedUpdatedAt: candidate.updatedAt }); setEditing(false); })}>
            {busy ? "Saving…" : "Save wording"}
          </button>
        </div>
      </div>
    ) : <h3>{candidate.claimText}</h3>}

    {evidence.length ? <div className="requirement-evidence-list">{evidence.map((span) => {
      const source = sourceById.get(span.messageId);
      return <div className={`evidence-quote ${span.selected ? "selected-evidence" : "candidate-evidence"}`} key={span.id}>
        <div className="evidence-quote-meta"><Icon name="quote" size={14}/><b>{span.sourceSpeaker}</b><span>Message {source?.sequence ?? "?"}</span><span className={`match-badge ${span.matchKind}`}>{span.matchKind === "exact" ? "L1 · exact" : `L1 · probable ${Math.round(span.similarity * 100)}%`}</span>{span.selected && <span className="selected-source-label">{span.humanConfirmed ? "Human linked" : "Selected source"}</span>}</div>
        <blockquote>{span.quoteText}</blockquote>
      </div>;
    })}</div> : <div className="no-evidence-note"><Icon name="clock" size={14}/><span>No matching source quote. Remains a suggestion until client evidence is linked.</span></div>}

    {candidate.uncertaintyNotes.length > 0 && <ul className="uncertainty-list">{candidate.uncertaintyNotes.map((note, idx) => <li key={`${idx}-${note}`}>{note}</li>)}</ul>}
    {assessment && <div className={`support-assessment ${assessment.label}`}><span className="support-label">L2 · {assessment.label}</span><span>{assessment.explanation}</span><small>{assessment.modelVersion}</small></div>}
    {candidate.approvedBy && status === "confirmed" && <p className="bl-approved-tag">Approved by <b>{candidate.approvedBy}</b>{candidate.approvedAt ? ` on ${new Date(candidate.approvedAt).toLocaleDateString()}` : ""}</p>}

    <div className="requirement-review-bar">
      <span>
        <span className="tiny-avatar">{candidate.origin === "client" ? "CL" : candidate.origin === "checklist" ? "GAP" : "AI"}</span>
        {reviewHistory.length > 0 && <button className="history-toggle" onClick={() => setShowHistory((v) => !v)}>{reviewHistory.length} review event{reviewHistory.length === 1 ? "" : "s"}</button>}
      </span>
      <div className="review-actions">
        {canEdit && currentUserName && (
          <button className="review-action" disabled={busy} onClick={() => void run(() => onReview({ projectId: candidate.projectId, requirementId: candidate.id, action: "assign", reviewerId: null, reviewerName: candidate.reviewerName === currentUserName ? null : currentUserName }))}>
            {candidate.reviewerName === currentUserName ? "Unassign me" : "Assign to me"}
          </button>
        )}
        {canEdit && evidence.length > 0 && <button className="review-action" onClick={() => setShowRelink((v) => !v)}>Relink</button>}
        {canEdit && <button className="review-action" onClick={() => { setDraft(candidate.claimText); setEditing((v) => !v); }}>Edit</button>}
        {canEdit && <button className="review-action" onClick={() => setAddingNote((v) => !v)}>Note</button>}
        {canEdit && status === "rejected" ? (
          <button className="review-action" disabled={busy} onClick={() => void run(() => onReview({ projectId: candidate.projectId, requirementId: candidate.id, action: "reopen", expectedUpdatedAt: candidate.updatedAt }))}>Reopen</button>
        ) : canEdit && (
          <button className="review-action reject-action" disabled={busy} onClick={() => void run(() => onReview({ projectId: candidate.projectId, requirementId: candidate.id, action: "reject", note: "Rejected during human review.", expectedUpdatedAt: candidate.updatedAt }))}>Reject</button>
        )}
        <button className="button button-dark approve-button" disabled={busy || !confirmable} onClick={() => void run(() => onReview({ projectId: candidate.projectId, requirementId: candidate.id, action: "approve", expectedUpdatedAt: candidate.updatedAt }))}>
          {status === "confirmed" ? <><Icon name="check" size={14}/> Confirmed</> : "Approve"}
        </button>
      </div>
    </div>

    {addingNote && <div className="requirement-note-editor">
      <textarea maxLength={500} value={noteDraft} onChange={(e) => setNoteDraft(e.target.value)} placeholder="Add a decision or follow-up note."/>
      <button className="button button-quiet" disabled={busy || !noteDraft.trim()} onClick={() => void run(async () => { await onReview({ projectId: candidate.projectId, requirementId: candidate.id, action: "note", note: noteDraft.trim() }); setNoteDraft(""); setAddingNote(false); })}>Save note</button>
    </div>}
    {canEdit && supportNeedsRefresh && candidate.origin === "client" && <div className="reassess-row"><span>Source or wording changed; rerun L2 before approval.</span><button className="review-action" disabled={busy} onClick={() => void run(() => onReassess(candidate))}>Reassess support</button></div>}
    {showRelink && <div className="relink-panel"><b>Choose source span</b>{evidence.map((span) => <button key={span.id} disabled={busy} onClick={() => void run(async () => { await onReview({ projectId: candidate.projectId, requirementId: candidate.id, action: "relink", evidenceId: span.id }); setShowRelink(false); })}><span>{span.sourceSpeaker} · {span.matchKind === "exact" ? "Exact" : `Probable ${Math.round(span.similarity * 100)}%`}</span><small>“{span.quoteText}”</small></button>)}</div>}
    {showHistory && <div className="review-history">{reviewHistory.map((ev) => <div key={ev.id}><span>{new Date(ev.reviewedAt).toLocaleString()}</span><b>{ev.action}{ev.actorName ? ` · ${ev.actorName}` : ""}</b>{ev.editedText && <small>{ev.editedText}</small>}{ev.note && <small>{ev.note}</small>}</div>)}</div>}
    {error && <p className="review-error" role="alert">{error}</p>}
  </article>;
}

function ProjectWorkspace({
  bundle, tab, onTab, onEditProject, onSaveMessages, onSaveReceiptEdits, onAnalyze, analyzing, analysisError,
  onReview, onReassess, onDelete, user, teams, emailConfigured, onAssignTeam, onOpenAuth, onReload,
}: {
  bundle: ProjectBundle; tab: ProjectTab; onTab: (t: ProjectTab) => void;
  onEditProject: () => void; onDelete: () => Promise<void>;
  onSaveMessages: (text: string) => Promise<void>; onAnalyze: () => Promise<void>;
  onSaveReceiptEdits: (overview: string, questions: Array<{ id: string; questionText: string }>) => Promise<void>;
  analyzing: boolean; analysisError: string;
  onReview: (request: ReviewRequest) => Promise<void>;
  onReassess: (candidate: RequirementCandidate) => Promise<void>;
  user: UserProfile | null; teams: Team[]; emailConfigured: boolean;
  onAssignTeam: (teamId: string | null) => Promise<void>;
  onOpenAuth: () => void; onReload: () => Promise<void>;
}) {
  const [conversationDraft, setConversationDraft] = useState("");
  const [addingMessages, setAddingMessages] = useState(false);
  const [conversationError, setConversationError] = useState("");
  const [savingMessages, setSavingMessages] = useState(false);
  const [filter, setFilter] = useState<LedgerFilter>("All");
  const [reqQuery, setReqQuery] = useState("");
  const [receiptNotice, setReceiptNotice] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const uploadRef = useRef<HTMLInputElement>(null);

  const checklist = useMemo(() => evaluateProjectChecklist(bundle), [bundle]);
  const clSummary = useMemo(() => checklistSummary(checklist), [checklist]);
  const canEdit = !user || bundle.role !== "VIEWER";
  const canDelete = !user || bundle.role === "OWNER";
  const counts = getBundleCounts(bundle);
  const assessmentById = new Map(bundle.assessments.map((a) => [a.id, a]));
  const statusFor = (c: RequirementCandidate) => deriveRequirementStatus(c, bundle.evidence.filter((s) => c.evidenceIds.includes(s.id)), c.assessmentId ? assessmentById.get(c.assessmentId) ?? null : null);

  const filters: Array<{ label: LedgerFilter; count: number }> = [
    { label: "All", count: bundle.candidates.length }, { label: "Confirmed", count: counts.confirmed }, { label: "Needs review", count: counts.review },
    { label: "Unclear", count: counts.unclear }, { label: "Missing", count: counts.missing }, { label: "Conflicts", count: counts.conflicts },
    { label: "AI Suggestions", count: counts.suggestions }, { label: "Rejected", count: counts.rejected },
  ];

  const shownCandidates = bundle.candidates.filter((c) => {
    if (!c.claimText.toLowerCase().includes(reqQuery.trim().toLowerCase())) return false;
    const st = statusFor(c);
    if (filter === "All") return st !== "rejected";
    if (filter === "Needs review") return st === "needs_review";
    if (filter === "Conflicts") return st === "conflict";
    if (filter === "AI Suggestions") return st === "ai_suggestion";
    return st === filter.toLowerCase().replaceAll(" ", "_");
  });

  async function saveMsgs() {
    if (!conversationDraft.trim()) { setConversationError("Paste or upload at least one non-empty message first."); return; }
    setSavingMessages(true); setConversationError("");
    try { await onSaveMessages(conversationDraft); setConversationDraft(""); setAddingMessages(false); }
    catch (cause) { setConversationError(cause instanceof Error ? cause.message : "Could not save messages."); }
    finally { setSavingMessages(false); }
  }

  async function handleFileUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > 200_000) { setConversationError("Supported files must be under 200 KB."); return; }
    try {
      const text = await file.text();
      setConversationDraft((prev) => (prev ? `${prev}\n\n${text.trim()}` : text.trim()));
      setAddingMessages(true);
      setConversationError("");
    } catch {
      setConversationError("Could not read the selected file.");
    }
  }

  async function downloadPdf() {
    try {
      if (user) {
        const res = await fetch(`/api/projects/${bundle.project.id}/pdf`);
        if (res.ok) {
          const blob = await res.blob();
          const replaced = Number(res.headers.get("X-BriefLedger-Replaced-Chars") ?? 0);
          const url = URL.createObjectURL(blob);
          const a = document.createElement("a");
          a.href = url; a.download = `${bundle.project.title.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "scope-receipt"}-v${bundle.project.version ?? 1}.pdf`;
          a.click(); URL.revokeObjectURL(url);
          setReceiptNotice(replaced > 0 ? `PDF downloaded (${replaced} non-Latin-1/Hindi chars replaced). Use Print Unicode PDF for full Hindi rendering.` : "Professional Scope Receipt PDF downloaded.");
          return;
        }
      }
      const { bytes, replaced } = generateScopeReceiptPdf(bundle);
      const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
      const a = document.createElement("a");
      a.href = url; a.download = `${bundle.project.title.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "scope-receipt"}-v${bundle.project.version ?? 1}.pdf`;
      a.click(); URL.revokeObjectURL(url);
      setReceiptNotice(replaced > 0 ? `PDF downloaded (${replaced} non-Latin-1/Hindi chars replaced). Use Print Unicode PDF for full Hindi rendering.` : "Professional Scope Receipt PDF downloaded.");
    } catch {
      setReceiptNotice("PDF generation failed. Try Print Unicode PDF instead.");
    }
  }

  function printUnicodePdf() {
    const html = buildPrintableReceiptHtml(bundle);
    const win = window.open("", "_blank", "noopener,noreferrer");
    if (!win) { setReceiptNotice("Allow pop-ups to open the printable Unicode/Hindi Scope Receipt."); return; }
    win.document.open(); win.document.write(html); win.document.close();
    win.focus(); window.setTimeout(() => win.print(), 250);
  }

  function downloadMd() {
    const blob = new Blob([buildScopeReceiptMarkdown(bundle)], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = `${bundle.project.title.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "scope-receipt"}.md`;
    a.click(); URL.revokeObjectURL(url);
    setReceiptNotice("Markdown downloaded.");
  }

  async function copyText(text: string, okMsg: string) {
    try { await navigator.clipboard.writeText(text); setReceiptNotice(okMsg); }
    catch { setReceiptNotice("Clipboard unavailable. Download Markdown instead."); }
  }

  const tabs: ProjectTab[] = ["Overview", "Conversation", "Requirements", "Scope Receipt", "Client Email", "Team & Access"];

  return <div className="screen-content project-workspace-screen">
    <div className="project-workspace-heading">
      <div>
        <div className="project-title-kicker">
          <span className="project-color-dot"/> {bundle.project.type}
          {bundle.project.clientName && ` · ${bundle.project.clientName}`}
          {bundle.project.isDemo && <span className="demo-tag">DEMO DATA</span>}
          {bundle.role && <span className="status-pill draft" style={{ marginLeft: 4 }}>{bundle.role}</span>}
        </div>
        <h1>{bundle.project.title}</h1>
        <p>{bundle.messages.length} original message{bundle.messages.length === 1 ? "" : "s"} · v{bundle.project.version ?? 1} · {!canEdit ? "Read-only access" : "Editable"}</p>
      </div>
      <div className="bl-action-row">
        {canEdit && <button type="button" className="button button-quiet" onClick={onEditProject}>Edit details</button>}
        {canDelete && (
          <button type="button" className="button button-quiet" onClick={() => { if (!confirmDelete) { setConfirmDelete(true); return; } void onDelete(); }} onBlur={() => setConfirmDelete(false)}>
            {confirmDelete ? "Confirm delete" : "Delete"}
          </button>
        )}
      </div>
    </div>

    <div className="project-workspace-tabs" role="tablist" aria-label="Project sections">
      {tabs.map((item) => (
        <button key={item} role="tab" aria-selected={tab === item} className={tab === item ? "active" : ""} onClick={() => onTab(item)}>
          {item}{item === "Requirements" && <span>{bundle.candidates.length}</span>}
        </button>
      ))}
    </div>

    {tab === "Overview" && (
      <div className="project-overview-grid" style={{ marginTop: 14 }}>
        <section className="panel conversation-panel">
          <div className="panel-heading"><div><p className="eyebrow">SOURCE MATERIAL</p><h2>Client conversation</h2></div><span className="source-count">{bundle.messages.length} messages</span></div>
          {bundle.messages.length > 0 ? (
            <>
              <MessageList bundle={bundle}/>
              {canEdit && (
                <div className="conversation-editor-footer">
                  <button className="button button-quiet" onClick={() => uploadRef.current?.click()}><Icon name="upload" size={14}/> Upload file</button>
                  <button className="button button-quiet" onClick={() => setAddingMessages((v) => !v)}><Icon name="plus" size={14}/>{addingMessages ? "Close intake" : "Append messages"}</button>
                </div>
              )}
            </>
          ) : (
            <>
              <p className="conversation-caption">Paste messages (blank line between each) or upload a `.txt`, `.md`, `.csv`, `.json`, or `.eml` file.</p>
              <textarea className="conversation-textarea" value={conversationDraft} onChange={(e) => setConversationDraft(e.target.value)} placeholder={"Client: We need a website for our café.\n\nClient: Launch before October 15."} disabled={!canEdit}/>
              <div className="conversation-editor-footer">
                <button className="button button-quiet" onClick={() => uploadRef.current?.click()} disabled={!canEdit}><Icon name="upload" size={14}/> Upload source file</button>
                <button className="button button-dark" disabled={!canEdit || savingMessages || !conversationDraft.trim()} onClick={() => void saveMsgs()}>{savingMessages ? "Saving…" : "Save source messages"}</button>
              </div>
            </>
          )}
          <input ref={uploadRef} type="file" accept=".txt,.md,.csv,.json,.eml,text/plain" hidden onChange={(e) => void handleFileUpload(e)}/>
          {addingMessages && bundle.messages.length > 0 && (
            <div className="append-messages" style={{ marginTop: 12 }}>
              <textarea className="conversation-textarea" value={conversationDraft} onChange={(e) => setConversationDraft(e.target.value)} placeholder="Paste new messages or uploaded content here…"/>
              <div className="conversation-editor-footer"><span>Appends with new immutable message IDs.</span><button className="button button-dark" disabled={savingMessages || !conversationDraft.trim()} onClick={() => void saveMsgs()}>{savingMessages ? "Saving…" : "Append messages"}</button></div>
            </div>
          )}
          {conversationError && <p className="review-error" role="alert">{conversationError}</p>}
        </section>

        <aside className="analysis-card panel">
          <p className="eyebrow">GEMINI ANALYSIS</p>
          <h2>{bundle.candidates.length ? "Review extracted requirements." : "Turn messages into reviewable claims."}</h2>
          <p>Gemini extracts candidates. Exact quote matching and your human approval control what becomes Confirmed.</p>
          <button className="button button-dark analyze-button" style={{ marginTop: 14, width: "100%" }} disabled={!canEdit || analyzing || !bundle.messages.length} onClick={() => void onAnalyze()}>
            {analyzing ? "Analyzing…" : bundle.candidates.length ? "Run new analysis" : "Analyze conversation"} <Icon name="arrow" size={15}/>
          </button>
          {analysisError && <p className="field-error" role="alert">{analysisError}</p>}
          <div className="bl-mini-stats">
            <div><b>{counts.confirmed}</b><span>Confirmed</span></div>
            <div><b>{counts.review}</b><span>Needs review</span></div>
            <div><b>{counts.unclear}</b><span>Unclear</span></div>
            <div><b>{counts.missing}</b><span>Missing</span></div>
            <div><b>{counts.conflicts}</b><span>Conflicts</span></div>
            <div><b>{counts.suggestions}</b><span>AI suggest.</span></div>
          </div>
          <div className="bl-action-row" style={{ marginTop: 12 }}>
            <button className="button button-quiet" onClick={() => onTab("Requirements")}>Review ledger</button>
            <button className="button button-quiet" onClick={() => onTab("Scope Receipt")}>Scope Receipt</button>
          </div>
        </aside>
        <section className="panel bl-card" style={{ gridColumn: "1 / -1" }}>
          <div className="panel-heading">
            <div>
              <p className="eyebrow">DOMAIN CHECKLIST · {bundle.project.type.toUpperCase()}</p>
              <h2 style={{ margin: "4px 0 0" }}>{clSummary.answered}/{clSummary.total} slots confirmed by client evidence</h2>
            </div>
            <button
              type="button"
              className="button button-quiet"
              onClick={() => {
                const open = checklist.filter((s) => s.status !== "answered").map((s, i) => `${i + 1}. ${s.label}: ${s.question}`).join("\n");
                void copyText(open || "All checklist slots are answered.", open ? "Unanswered checklist questions copied." : "All checklist slots are answered.");
              }}
            >
              Copy open questions
            </button>
          </div>
          <div className="bl-checklist-grid" style={{ marginTop: 12 }}>
            {checklist.map((slot) => (
              <div key={slot.key} className={`bl-checklist-item ${slot.status}`}>
                <div className="panel-heading">
                  <b>{slot.label}</b>
                  <span className={`status-pill ${slot.status === "answered" ? "confirmed" : slot.status === "unclear" ? "unclear" : "missing"}`}>{slot.status}</span>
                </div>
                <small>{slot.matchedClaimText || `Ask: ${slot.question}`}</small>
              </div>
            ))}
          </div>
        </section>
      </div>
    )}

    {tab === "Conversation" && (
      <section className="panel full-conversation" style={{ marginTop: 14 }}>
        <div className="panel-heading"><div><p className="eyebrow">IMMUTABLE SOURCE</p><h2>Original client messages</h2></div><span className="source-count">{bundle.messages.length} messages</span></div>
        <MessageList bundle={bundle}/>
        {canEdit && (
          <div className="append-messages" style={{ marginTop: 14 }}>
            <textarea className="conversation-textarea" value={conversationDraft} onChange={(e) => setConversationDraft(e.target.value)} placeholder="Paste additional messages or upload a supported text file…"/>
            <div className="conversation-editor-footer">
              <button className="button button-quiet" onClick={() => uploadRef.current?.click()}><Icon name="upload" size={14}/> Upload file</button>
              <button className="button button-dark" disabled={savingMessages || !conversationDraft.trim()} onClick={() => void saveMsgs()}>{savingMessages ? "Saving…" : "Append messages"}</button>
            </div>
            <input ref={uploadRef} type="file" accept=".txt,.md,.csv,.json,.eml,text/plain" hidden onChange={(e) => void handleFileUpload(e)}/>
          </div>
        )}
        {conversationError && <p className="review-error" role="alert">{conversationError}</p>}
      </section>
    )}

    {tab === "Requirements" && <>
      <div className="ledger-summary">
        <div><p className="eyebrow">REQUIREMENT LEDGER</p><h2>{bundle.candidates.length} extracted item{bundle.candidates.length === 1 ? "" : "s"}</h2><p>Quote matching, L2 support, and human approval remain separate gates.</p></div>
        {canEdit && <button className="button button-dark" disabled={analyzing || !bundle.messages.length} onClick={() => void onAnalyze()}>{analyzing ? "Analyzing…" : "Analyze again"}</button>}
      </div>
      {analysisError && <div className="error-banner" role="alert">{analysisError}</div>}
      <div className="ledger-filter-row">{filters.map((f) => <button key={f.label} className={`ledger-filter ${filter === f.label ? "active" : ""}`} onClick={() => setFilter(f.label)}>{f.label} <span>{f.count}</span></button>)}</div>
      <input type="search" className="list-search" placeholder="Filter requirements by wording…" value={reqQuery} onChange={(e) => setReqQuery(e.target.value)}/>
      <div className="ledger-list">
        {shownCandidates.map((c) => <RequirementCard key={c.id} candidate={c} bundle={bundle} onReview={onReview} onReassess={onReassess} canEdit={canEdit} currentUserName={user?.name ?? null}/>)}
      </div>
      {!shownCandidates.length && <div className="empty-state panel"><h3>No matching requirements</h3><p>Switch filters or run Gemini analysis to extract requirement candidates.</p></div>}
    </>}

    {tab === "Scope Receipt" && (
      <div className="receipt-layout">
        <section className="receipt-document panel">
          <div className="receipt-head">
            <div><p className="eyebrow">BRIEFLEDGER · SCOPE RECEIPT · v{bundle.project.version ?? 1}</p><h2>{bundle.project.title}</h2><p>{bundle.project.clientName ? `Client: ${bundle.project.clientName}` : "Evidence-backed project scope"} · Generated {new Date().toISOString().slice(0, 10)}</p></div>
            <span className="receipt-demo-stamp">{bundle.project.isDemo ? "DEMO DATA" : counts.confirmed > 0 ? "REVIEWED" : "DRAFT"}</span>
          </div>
          <div className="receipt-rule"/>
          <section className="receipt-section"><div className="receipt-section-title"><span>01</span><h3>Project overview</h3></div><p>{bundle.project.receiptOverview || bundle.project.analysisSummary || "No overview yet."}</p></section>
          {(["confirmed", "needs_review", "unclear", "missing", "conflict", "ai_suggestion", "rejected"] as Status[]).map((st, idx) => {
            const list = bundle.candidates.filter((c) => statusFor(c) === st);
            return (
              <section className="receipt-section" key={st}>
                <div className="receipt-section-title"><span>{String(idx + 2).padStart(2, "0")}</span><h3>{statusText(st)}</h3><b>{String(list.length).padStart(2, "0")}</b></div>
                {list.length ? list.map((c) => (
                  <div className="receipt-item" key={c.id}>
                    <span className={`receipt-item-mark ${st}`}>{st === "confirmed" ? "✓" : "·"}</span>
                    <span><b>{c.claimText}</b>{c.approvedBy && st === "confirmed" && <small>Approved by {c.approvedBy}</small>}</span>
                  </div>
                )) : <p className="receipt-empty">None in the current analysis.</p>}
              </section>
            );
          })}
          <section className="receipt-section"><div className="receipt-section-title"><span>09</span><h3>Clarification questions</h3><b>{String(bundle.questions.length).padStart(2, "0")}</b></div>{bundle.questions.length ? <ol className="receipt-questions">{bundle.questions.map((q) => <li key={q.id}>{q.questionText} <small>({q.priority})</small></li>)}</ol> : <p className="receipt-empty">No questions proposed.</p>}</section>
        </section>
        <aside className="receipt-aside">
          <div className="receipt-actions panel">
            <p className="eyebrow">EXPORT &amp; SHARE</p>
            <h3>Download Scope Receipt</h3>
            <button className="receipt-action-button" onClick={() => void downloadPdf()}><Icon name="file" size={16}/> Download PDF (styled business doc)</button>
            <button className="receipt-action-button" onClick={printUnicodePdf}><Icon name="file" size={16}/> Print / Save Unicode &amp; Hindi PDF</button>
            <button className="receipt-action-button" onClick={downloadMd}><Icon name="file" size={16}/> Download Markdown</button>
            <button className="receipt-action-button" onClick={() => void copyText(buildScopeReceiptMarkdown(bundle), "Scope Receipt Markdown copied.")}><Icon name="copy" size={16}/> Copy Markdown</button>
            <button className="receipt-action-button" onClick={() => onTab("Client Email")}><Icon name="mail" size={16}/> Draft client email</button>
            {receiptNotice && <p className="receipt-notice" role="status">{receiptNotice}</p>}
          </div>
          <ScopeReceiptQuickEditor bundle={bundle} canEdit={canEdit} onSaveEdits={onSaveReceiptEdits} onSaved={() => setReceiptNotice("Receipt overview & questions saved.")}/>
        </aside>
      </div>
    )}

    {tab === "Client Email" && (
      <div style={{ marginTop: 14 }}>
        <CommunicationPanel bundle={bundle} user={user} emailConfigured={emailConfigured} canEdit={canEdit} onHistoryChanged={onReload}/>
      </div>
    )}

    {tab === "Team & Access" && (
      <div style={{ marginTop: 14 }}>
        <SharePanel bundle={bundle} user={user} teams={teams} onAssignTeam={onAssignTeam} onOpenAuth={onOpenAuth}/>
      </div>
    )}
  </div>;
}

function ScopeReceiptQuickEditor({
  bundle, canEdit, onSaveEdits, onSaved,
}: {
  bundle: ProjectBundle; canEdit: boolean;
  onSaveEdits: (overview: string, questions: Array<{ id: string; questionText: string }>) => Promise<void>;
  onSaved: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [overview, setOverview] = useState(bundle.project.receiptOverview || bundle.project.analysisSummary);
  const [questionDrafts, setQuestionDrafts] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  if (!canEdit) return null;
  if (!editing) {
    return (
      <button
        className="button button-quiet"
        style={{ width: "100%" }}
        onClick={() => {
          setOverview(bundle.project.receiptOverview || bundle.project.analysisSummary);
          setQuestionDrafts(Object.fromEntries(bundle.questions.map((q) => [q.id, q.questionText])));
          setEditing(true);
        }}
      >
        Edit overview &amp; questions
      </button>
    );
  }
  return <div className="panel bl-card">
    <label className="field-label" htmlFor="quick-overview">Overview text</label>
    <textarea id="quick-overview" className="conversation-textarea" style={{ minHeight: 100 }} value={overview} onChange={(e) => setOverview(e.target.value)} maxLength={1_000}/>
    {bundle.questions.length > 0 && (
      <div style={{ marginTop: 10 }}>
        <span className="field-label">Clarification questions</span>
        {bundle.questions.map((q, idx) => (
          <textarea
            key={q.id}
            aria-label={`Question ${idx + 1}`}
            className="conversation-textarea"
            style={{ minHeight: 54, marginTop: 6 }}
            maxLength={500}
            value={questionDrafts[q.id] ?? q.questionText}
            onChange={(e) => setQuestionDrafts((prev) => ({ ...prev, [q.id]: e.target.value }))}
          />
        ))}
      </div>
    )}
    <div className="bl-action-row" style={{ marginTop: 8 }}>
      <button
        className="button button-dark"
        disabled={saving}
        onClick={() => {
          setSaving(true);
          const nextQuestions = bundle.questions.map((q) => ({ id: q.id, questionText: (questionDrafts[q.id] ?? q.questionText).trim() || q.questionText }));
          void onSaveEdits(overview.trim(), nextQuestions).then(() => { setEditing(false); onSaved(); }).finally(() => setSaving(false));
        }}
      >
        {saving ? "Saving…" : "Save changes"}
      </button>
      <button className="button button-quiet" onClick={() => setEditing(false)}>Cancel</button>
    </div>
  </div>;
}

export default function WorkspaceClient() {
  const [screen, setScreen] = useState<Screen>("Overview");
  const [projectTab, setProjectTab] = useState<ProjectTab>("Overview");
  const [user, setUser] = useState<UserProfile | null>(null);
  const [serverStatus, setServerStatus] = useState<ServerStatus | null>(null);
  const [teams, setTeams] = useState<Team[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [bundles, setBundles] = useState<ProjectBundle[]>([]);
  const [selectedBundle, setSelectedBundle] = useState<ProjectBundle | null>(null);
  const [localCountToMigrate, setLocalCountToMigrate] = useState(0);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [editingProject, setEditingProject] = useState<Project | null>(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [storageError, setStorageError] = useState("");
  const [analysisError, setAnalysisError] = useState("");
  const [analyzing, setAnalyzing] = useState(false);
  const [syncState, setSyncState] = useState<"saved" | "saving" | "error">("saved");

  const refreshData = useCallback(async (activeUser: UserProfile | null) => {
    try {
      if (activeUser) {
        const [projRes, teamRes] = await Promise.all([fetch("/api/projects"), fetch("/api/teams")]);
        if (!projRes.ok) throw new Error("Could not load projects from server.");
        const projJson = await projRes.json() as { projects: Project[] };
        const fullBundles = await Promise.all(
          (projJson.projects ?? []).map(async (p) => {
            const r = await fetch(`/api/projects/${p.id}`);
            if (!r.ok) return null;
            const j = await r.json() as { bundle?: ProjectBundle };
            return j.bundle ?? null;
          }),
        );
        const valid = fullBundles.filter((b): b is ProjectBundle => !!b);
        setProjects(valid.map((b) => b.project));
        setBundles(valid);
        if (teamRes.ok) {
          const teamJson = await teamRes.json() as { teams?: Team[] };
          setTeams(teamJson.teams ?? []);
        }
        try {
          const local = await listLocalProjects();
          setLocalCountToMigrate(local.length);
        } catch { setLocalCountToMigrate(0); }
      } else {
        const saved = await listAllProjectBundles();
        setBundles(saved);
        setProjects(saved.map((b) => b.project));
        setLocalCountToMigrate(0);
        setTeams([]);
      }
      setStorageError("");
    } catch (cause) {
      setStorageError(cause instanceof Error ? cause.message : "Could not load projects.");
      setSyncState("error");
    }
  }, []);

  useEffect(() => {
    void (async () => {
      try {
        const [meRes, statusRes] = await Promise.all([fetch("/api/auth/me"), fetch("/api/status")]);
        const meJson = meRes.ok ? await meRes.json() as { user: UserProfile | null } : { user: null };
        const stJson = statusRes.ok ? await statusRes.json() as ServerStatus : null;
        setUser(meJson.user ?? null);
        setServerStatus(stJson);
        await refreshData(meJson.user ?? null);
      } catch {
        await refreshData(null);
      }
    })();
  }, [refreshData]);

  const stats = useMemo(() => ({
    candidates: bundles.reduce((s, b) => s + b.candidates.length, 0),
    confirmed: bundles.reduce((s, b) => s + getBundleCounts(b).confirmed, 0),
    questions: bundles.reduce((s, b) => s + b.questions.length, 0),
  }), [bundles]);

  async function openProject(project: Project, tab: ProjectTab = "Overview") {
    try {
      if (user) {
        const r = await fetch(`/api/projects/${project.id}`);
        if (!r.ok) {
          const j = await r.json().catch(() => ({})) as { error?: string };
          throw new Error(j.error || "Access denied or project not found.");
        }
        const j = await r.json() as { bundle: ProjectBundle };
        setSelectedBundle(j.bundle);
      } else {
        const b = await getLocalBundle(project.id);
        if (!b) throw new StorageError("Project not found in local storage.");
        setSelectedBundle(b);
      }
      setProjectTab(tab); setScreen("Workspace"); setAnalysisError("");
    } catch (cause) {
      setStorageError(cause instanceof Error ? cause.message : "Could not open project.");
    }
  }

  async function reloadSelected() {
    if (!selectedBundle) return;
    setSyncState("saving");
    if (user) {
      const r = await fetch(`/api/projects/${selectedBundle.project.id}`);
      if (r.ok) { const j = await r.json() as { bundle: ProjectBundle }; setSelectedBundle(j.bundle); }
    } else {
      const b = await getLocalBundle(selectedBundle.project.id);
      if (b) setSelectedBundle(b);
    }
    await refreshData(user);
    setSyncState("saved");
  }

  async function handleCreateProject(title: string, type: ProjectType, clientName: string, clientEmail: string) {
    setSyncState("saving");
    if (user) {
      const r = await fetch("/api/projects", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, type, clientName, clientEmail }),
      });
      const j = await r.json().catch(() => ({})) as { project?: Project; error?: string };
      if (!r.ok || !j.project) { setSyncState("error"); throw new Error(j.error || "Could not create project."); }
      await refreshData(user);
      await openProject(j.project, "Conversation");
    } else {
      const p = await createLocalProject(title, type, { clientName, clientEmail });
      await refreshData(null);
      await openProject(p, "Conversation");
    }
    setDialogOpen(false);
    setSyncState("saved");
  }

  async function handleUpdateProject(projectId: string, title: string, type: ProjectType, clientName: string, clientEmail: string) {
    setSyncState("saving");
    if (user) {
      const r = await fetch(`/api/projects/${projectId}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, type, clientName, clientEmail, expectedVersion: selectedBundle?.project.version }),
      });
      const j = await r.json().catch(() => ({})) as { error?: string };
      if (!r.ok) { setSyncState("error"); throw new Error(j.error || "Could not update project."); }
    } else {
      await updateLocalProject(projectId, title, type, { clientName, clientEmail });
    }
    setEditingProject(null);
    await reloadSelected();
  }

  async function handleLoadDemo() {
    setSyncState("saving");
    try {
      if (user) {
        const res = await fetch("/api/auth/demo", { method: "POST" });
        const json = await res.json() as { demoProjectId?: string; user?: UserProfile };
        if (!res.ok) throw new Error("Could not load demo project.");
        await refreshData(user);
        if (json.demoProjectId) {
          const r = await fetch(`/api/projects/${json.demoProjectId}`);
          if (r.ok) { const j = await r.json() as { bundle: ProjectBundle }; setSelectedBundle(j.bundle); setScreen("Workspace"); setProjectTab("Overview"); }
        }
      } else {
        const existing = bundles.find((b) => b.project.isDemo);
        if (existing) { setSelectedBundle(existing); setScreen("Workspace"); setProjectTab("Overview"); setSyncState("saved"); return; }
        const demo = await buildDemoProjectBundle(null, null);
        await importLocalBundle(demo);
        await refreshData(null);
        setSelectedBundle(demo); setScreen("Workspace"); setProjectTab("Overview");
      }
      setSyncState("saved");
    } catch (cause) {
      setStorageError(cause instanceof Error ? cause.message : "Could not load demo project.");
      setSyncState("error");
    }
  }

  async function handleSaveMessages(text: string) {
    if (!selectedBundle) return;
    setSyncState("saving");
    if (user) {
      const r = await fetch(`/api/projects/${selectedBundle.project.id}/messages`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rawText: text }),
      });
      const j = await r.json().catch(() => ({})) as { bundle?: ProjectBundle; error?: string };
      if (!r.ok || !j.bundle) { setSyncState("error"); throw new Error(j.error || "Could not save messages."); }
      setSelectedBundle(j.bundle);
      await refreshData(user);
    } else {
      await saveLocalConversation(selectedBundle.project.id, text);
      await reloadSelected();
    }
    setSyncState("saved");
  }

  async function handleAnalyze() {
    if (!selectedBundle?.messages.length) { setAnalysisError("Save source messages first."); return; }
    setAnalyzing(true); setAnalysisError(""); setSyncState("saving");
    try {
      const res = await fetch("/api/analyze", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId: selectedBundle.project.id,
          projectType: selectedBundle.project.type,
          messages: selectedBundle.messages.map((m) => ({ id: m.id, sequence: m.sequence, speaker: m.speaker, text: m.originalText })),
        }),
      });
      const raw = await res.json().catch(() => null) as unknown;
      if (!res.ok) {
        const msg = typeof raw === "object" && raw !== null && "error" in raw ? String((raw as { error: unknown }).error) : `Analysis failed (${res.status}).`;
        throw new Error(msg);
      }
      const parsed = AnalysisResponseSchema.safeParse(raw);
      if (!parsed.success) throw new Error("Invalid analysis response.");
      // In server mode, POST /api/analyze already verified stored messages and persisted the analysis in SQLite.
      if (!user) {
        await persistLocalAnalysis(parsed.data as AnalysisResponse);
      }
      await reloadSelected();
      setProjectTab("Requirements");
    } catch (cause) {
      setAnalysisError(cause instanceof Error ? cause.message : "Analysis failed.");
      setSyncState("error");
    } finally { setAnalyzing(false); }
  }

  async function handleReview(request: ReviewRequest) {
    setSyncState("saving");
    if (user) {
      const r = await fetch(`/api/projects/${request.projectId}/sync`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "review", payload: request }),
      });
      const j = await r.json().catch(() => ({})) as { error?: string };
      if (!r.ok) { setSyncState("error"); throw new Error(j.error || "Could not save review."); }
    } else {
      await recordLocalReview(request);
    }
    await reloadSelected();
  }

  async function handleReassess(candidate: RequirementCandidate) {
    if (!selectedBundle) return;
    const selectedEvidence = selectedBundle.evidence.filter((s) => candidate.evidenceIds.includes(s.id) && s.selected);
    const messages = new Map(selectedBundle.messages.map((m) => [m.id, m]));
    if (!selectedEvidence.length) throw new Error("Select or relink a source span first.");
    if (user) {
      // Authoritative server path: never send browser-supplied sourceText. Server loads stored messages & persists assessment.
      const res = await fetch("/api/assess", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId: candidate.projectId,
          requirementId: candidate.id,
          evidenceIds: selectedEvidence.map((s) => s.id),
        }),
      });
      const raw = await res.json().catch(() => null) as { error?: string } | null;
      if (!res.ok) throw new Error(raw?.error || "Reassessment failed.");
      await reloadSelected();
      return;
    }
    const evidence = selectedEvidence.map((s) => {
      const src = messages.get(s.messageId);
      if (!src) throw new Error("Linked source message is missing.");
      return { evidenceId: s.id, messageId: s.messageId, sourceText: src.originalText, quoteText: s.quoteText };
    });
    const res = await fetch("/api/assess", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ projectId: candidate.projectId, requirementId: candidate.id, claimText: candidate.claimText, evidence }),
    });
    const raw = await res.json().catch(() => null) as { label?: "supported" | "ambiguous" | "unsupported" | "uncertain"; evidenceIds?: string[]; explanation?: string; modelVersion?: string; error?: string } | null;
    if (!res.ok || !raw?.label || !raw.evidenceIds) throw new Error(raw?.error || "Reassessment failed.");
    await saveLocalAssessment(candidate.projectId, candidate.id, candidate.claimText, raw.evidenceIds, raw.label, raw.explanation ?? "", raw.modelVersion ?? "");
    await reloadSelected();
  }

  async function handleSaveReceiptEdits(overview: string, questions: Array<{ id: string; questionText: string }>) {
    if (!selectedBundle) return;
    setSyncState("saving");
    if (user) {
      const r = await fetch(`/api/projects/${selectedBundle.project.id}/sync`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "receipt", payload: { projectId: selectedBundle.project.id, overview, questions } }),
      });
      if (!r.ok) { setSyncState("error"); throw new Error("Could not save Scope Receipt edits."); }
    } else {
      await saveLocalReceiptEdits({ projectId: selectedBundle.project.id, overview, questions });
    }
    await reloadSelected();
  }

  async function handleAssignTeam(teamId: string | null) {
    if (!selectedBundle || !user) return;
    const r = await fetch(`/api/projects/${selectedBundle.project.id}`, {
      method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: selectedBundle.project.title, type: selectedBundle.project.type, teamId }),
    });
    if (!r.ok) { const j = await r.json().catch(() => ({})) as { error?: string }; setStorageError(j.error || "Could not link team."); return; }
    await reloadSelected();
  }

  async function handleDeleteProject() {
    if (!selectedBundle) return;
    if (user) {
      const r = await fetch(`/api/projects/${selectedBundle.project.id}`, { method: "DELETE" });
      if (!r.ok) { const j = await r.json().catch(() => ({})) as { error?: string }; setStorageError(j.error || "Could not delete project."); return; }
    } else {
      await deleteLocalProject(selectedBundle.project.id);
    }
    setSelectedBundle(null); setScreen("Projects"); await refreshData(user);
  }

  async function handleMigrateLocal() {
    if (!user) return;
    const localBundles = await listAllProjectBundles();
    const res = await fetch("/api/backup", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ format: "briefledger-backup", schemaVersion: 1, exportedAt: new Date().toISOString(), projects: localBundles.map((b) => ({ project: b.project, messages: b.messages, candidates: b.candidates, evidence: b.evidence, assessments: b.assessments, reviews: b.reviews, questions: b.questions, communications: b.communications ?? [] })) }),
    });
    if (!res.ok) { setStorageError("Could not migrate local projects."); return; }
    await refreshData(user);
  }

  async function handleExportBackup() {
    if (user) {
      window.location.href = "/api/backup";
      return;
    }
    const payload = { format: "briefledger-backup", schemaVersion: 1, exportedAt: new Date().toISOString(), projects: bundles };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = `briefledger-local-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click(); URL.revokeObjectURL(url);
  }

  async function handleImportBackup(file: File) {
    try {
      const raw = JSON.parse(await file.text()) as unknown;
      const parsed = BackupPayloadSchema.safeParse(raw);
      if (!parsed.success) throw new Error("Invalid BriefLedger backup JSON.");
      if (user) {
        const res = await fetch("/api/backup", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(parsed.data) });
        if (!res.ok) throw new Error("Server rejected backup import.");
      } else {
        for (const item of parsed.data.projects) await importLocalBundle(item);
      }
      await refreshData(user);
    } catch (cause) {
      setStorageError(cause instanceof Error ? cause.message : "Backup restore failed.");
    }
  }

  async function handleSignOut() {
    await fetch("/api/auth/logout", { method: "POST" });
    setUser(null); setSelectedBundle(null); setScreen("Overview");
    await refreshData(null);
  }

  const syncLabel = syncState === "saving" ? "SAVING…" : syncState === "error" ? "SYNC ERROR" : user ? "SAVED TO SERVER DB" : "STORED ON DEVICE";
  const pageTitle = screen === "Workspace" && selectedBundle ? selectedBundle.project.title : screen;

  return <div className="workspace-app">
    <Sidebar
      screen={screen} onScreen={setScreen} onNew={() => setDialogOpen(true)}
      onProject={(p) => void openProject(p, "Overview")} projects={projects}
      user={user} onOpenAuth={() => setAuthOpen(true)} onSignOut={() => void handleSignOut()}
      mobileOpen={mobileOpen} onMobileClose={() => setMobileOpen(false)}
      onQuickSearch={(q) => { setSearchQuery(q); setScreen("Projects"); }}
    />
    <main className="app-main">
      <Topbar title={pageTitle} onMenu={() => setMobileOpen(true)} onNew={() => setDialogOpen(true)} syncLabel={syncLabel} syncState={syncState}/>
      {screen === "Overview" && (
        <Overview
          projects={projects} bundles={bundles} stats={stats} onNew={() => setDialogOpen(true)}
          onOpen={(p) => void openProject(p)} onProjects={() => setScreen("Projects")}
          onLoadDemo={handleLoadDemo} storageError={storageError} user={user} serverStatus={serverStatus}
          localCountToMigrate={localCountToMigrate} onMigrateLocal={handleMigrateLocal}
          onExportBackup={handleExportBackup} onImportBackup={handleImportBackup}
          onOpenAuth={() => setAuthOpen(true)}
        />
      )}
      {screen === "Projects" && <ProjectsScreen bundles={bundles} onNew={() => setDialogOpen(true)} onOpen={(p) => void openProject(p)} initialQuery={searchQuery}/>}
      {screen === "Teams" && <TeamsPanel user={user} onOpenAuth={() => setAuthOpen(true)} onTeamsChanged={setTeams}/>}
      {screen === "Workspace" && selectedBundle && (
        <ProjectWorkspace
          key={selectedBundle.project.id} bundle={selectedBundle} tab={projectTab} onTab={setProjectTab}
          onEditProject={() => setEditingProject(selectedBundle.project)} onDelete={handleDeleteProject}
          onSaveMessages={handleSaveMessages} onSaveReceiptEdits={handleSaveReceiptEdits}
          onAnalyze={handleAnalyze} analyzing={analyzing} analysisError={analysisError}
          onReview={handleReview} onReassess={handleReassess}
          user={user} teams={teams} emailConfigured={!!serverStatus?.integrations?.emailConfigured}
          onAssignTeam={handleAssignTeam} onOpenAuth={() => setAuthOpen(true)} onReload={reloadSelected}
        />
      )}
    </main>
    {dialogOpen && <ProjectDialog onClose={() => setDialogOpen(false)} onCreate={handleCreateProject} onUpdate={handleUpdateProject}/>}
    {editingProject && <ProjectDialog project={editingProject} onClose={() => setEditingProject(null)} onCreate={handleCreateProject} onUpdate={handleUpdateProject}/>}
    {authOpen && (
      <AuthModal
        onClose={() => setAuthOpen(false)}
        onAuthenticated={async (authedUser, demoProjectId) => {
          setUser(authedUser);
          await refreshData(authedUser);
          if (demoProjectId) {
            const r = await fetch(`/api/projects/${demoProjectId}`);
            if (r.ok) { const j = await r.json() as { bundle: ProjectBundle }; setSelectedBundle(j.bundle); setScreen("Workspace"); setProjectTab("Overview"); }
          }
        }}
      />
    )}
  </div>;
}
