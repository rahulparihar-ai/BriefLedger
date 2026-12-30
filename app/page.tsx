import Link from "next/link";

function Brand({ light = false }: { light?: boolean }) {
  return (
    <Link className={`brand ${light ? "brand-light" : ""}`} href="/" aria-label="BriefLedger home">
      <span className="brand-mark" aria-hidden="true">
        <span />
        <span />
        <span />
      </span>
      <span>briefledger</span>
    </Link>
  );
}

function MiniPreview() {
  return (
    <div className="preview-shell" aria-label="BriefLedger workspace preview">
      <div className="preview-sidebar">
        <div className="preview-brand"><span className="brand-mark small"><span /><span /><span /></span> briefledger</div>
        <div className="preview-nav active"><span className="preview-nav-icon">▦</span> Overview</div>
        <div className="preview-nav"><span className="preview-nav-icon">▤</span> Projects</div>
        <div className="preview-nav"><span className="preview-nav-icon">◷</span> Activity</div>
        <div className="preview-side-bottom"><span className="preview-avatar">BL</span><span>Workspace<small>Local storage</small></span></div>
      </div>
      <div className="preview-main">
        <div className="preview-topline"><span>Workspace / Juniper &amp; Co.</span><span className="preview-demo">DEMO DATA</span></div>
        <div className="preview-title-row"><div><p className="eyebrow">PROJECT OVERVIEW</p><h3>A website that starts with what was said.</h3></div><span className="preview-more">···</span></div>
        <div className="preview-stats"><div><small>REQUIREMENTS</small><b>07 <em>items</em></b></div><div><small>NEED A REPLY</small><b>04 <em>questions</em></b></div><div><small>REVIEW STATUS</small><b><i className="preview-status-dot" /> In progress</b></div></div>
        <div className="preview-section-heading"><b>Requirement ledger</b><span>View all →</span></div>
        <div className="preview-ledger">
          <div className="preview-ledger-row"><span className="preview-ledger-icon green">✓</span><span><b>Public website with a menu</b><small>“We need a website for the café, with our menu.”</small></span><span className="preview-pill green-pill">CONFIRMED</span></div>
          <div className="preview-ledger-row"><span className="preview-ledger-icon amber">?</span><span><b>Online ordering</b><small>“Ordering might be useful later.”</small></span><span className="preview-pill amber-pill">UNCLEAR</span></div>
          <div className="preview-ledger-row"><span className="preview-ledger-icon gray">+</span><span><b>Page list and purpose</b><small>Not answered in the conversation</small></span><span className="preview-pill gray-pill">MISSING</span></div>
        </div>
        <div className="preview-proof"><span className="preview-proof-mark">✳</span><span><b>Evidence before confidence</b><small>Every candidate stays connected to its source.</small></span><span className="preview-proof-link">See the receipt ↗</span></div>
      </div>
    </div>
  );
}

export default function Home() {
  return (
    <main className="landing-page">
      <header className="landing-header">
        <Brand />
        <nav className="landing-nav" aria-label="Main navigation">
          <a href="#how-it-works">How it works</a>
          <a href="#principle">The evidence rule</a>
        </nav>
        <Link className="button button-dark header-cta" href="/workspace">Open workspace <span aria-hidden="true">↗</span></Link>
      </header>

      <section className="landing-hero">
        <div className="hero-copy">
          <div className="hero-kicker"><span className="kicker-dot" /> MADE FOR THE MOMENT BEFORE THE ESTIMATE</div>
          <h1>A clear scope,<br /><span>with receipts.</span></h1>
          <p className="hero-lede">Client conversations are full of decisions, loose ends, and “maybe later.” BriefLedger turns them into a project brief you can trace back to the words that started it.</p>
          <div className="hero-actions">
            <Link className="button button-dark button-large" href="/workspace">Explore the workspace <span aria-hidden="true">→</span></Link>
            <a className="text-link" href="#how-it-works">See how it works <span aria-hidden="true">↓</span></a>
          </div>
          <div className="hero-note"><span className="hero-note-mark">✳</span><span>AI can help organize the conversation.<br /><b>Your evidence and review decide what counts.</b></span></div>
        </div>
        <div className="hero-visual">
          <div className="visual-orbit orbit-one" /><div className="visual-orbit orbit-two" />
          <div className="floating-note note-top"><span className="floating-note-icon">“</span><span><small>CLIENT SAID</small><b>“We need a website<br />for the café, with our menu.”</b></span></div>
          <MiniPreview />
          <div className="floating-note note-bottom"><span className="floating-check">✓</span><span><small>REVIEWED BY YOU</small><b>Source checked. Scope stays clear.</b></span></div>
        </div>
      </section>

      <section className="principle-strip" id="principle">
        <div className="principle-label">THE BRIEFLEDGER RULE</div>
        <p>Every requirement should lead back to something the client actually said.</p>
        <div className="principle-stamp">SOURCE<br />FIRST <span>↗</span></div>
      </section>

      <section className="how-section" id="how-it-works">
        <div className="section-intro"><div><p className="eyebrow">FROM CONVERSATION TO SCOPE</p><h2>Keep the context.<br />Lose the guesswork.</h2></div><p>BriefLedger puts the original message next to the interpretation, so unresolved details stay visible before work begins.</p></div>
        <div className="how-grid">
          <article className="how-card"><span className="how-number">01</span><div className="how-symbol message-symbol">“</div><h3>Bring the conversation</h3><p>Paste a chat or email thread. Keep the original wording and message order in view.</p><span className="how-arrow">↗</span></article>
          <article className="how-card"><span className="how-number">02</span><div className="how-symbol evidence-symbol"><span>✓</span><i /></div><h3>Review each claim</h3><p>Check the source quote, see what is still uncertain, and approve only what the evidence supports.</p><span className="how-arrow">↗</span></article>
          <article className="how-card"><span className="how-number">03</span><div className="how-symbol receipt-symbol"><span /><span /><span /></div><h3>Share a Scope Receipt</h3><p>Bring confirmed scope, open questions, missing details, and suggestions into one editable brief.</p><span className="how-arrow">↗</span></article>
        </div>
      </section>

      <section className="landing-bottom"><div><p className="eyebrow">CLEAR BEFORE COMMITTED</p><h2>Start with what was said.</h2></div><Link className="button button-coral button-large" href="/workspace">Open BriefLedger <span aria-hidden="true">→</span></Link></section>
      <footer className="landing-footer"><Brand /><span>Evidence-backed briefs for the work ahead.</span><span>Source first. Reviewed by you.</span></footer>
    </main>
  );
}
