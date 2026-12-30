import { deriveRequirementStatus } from "@/lib/domain/status";
import { checklistSummary, evaluateProjectChecklist } from "@/lib/domain/checklist";
import type { ProjectBundle, RequirementCandidate } from "@/lib/domain/types";

// Professional dependency-free PDF-1.4 business document writer (A4: 595 x 842 pt).
// Standard Type1 Helvetica covers WinAnsi/Latin-1. For Devanagari/Hindi or other non-Latin-1 scripts,
// `replaced` reports any unrenderable characters and `buildPrintableReceiptHtml` provides full Unicode
// output via browser/system fonts.

const ASCII_MAP: Record<string, string> = {
  "\u2018": "'", "\u2019": "'", "\u201c": '"', "\u201d": '"',
  "\u2013": "-", "\u2014": "-", "\u2026": "...", "\u00b7": "-",
  "\u2192": "->", "\u2197": "->", "\u2022": "-", "\u2713": "[ok]",
  "\u25cb": "o", "\u00a0": " ", "\t": " ", "\r": "",
};

const PAGE_W = 595;
const PAGE_H = 842;
const MARGIN_X = 44;
const CONTENT_W = PAGE_W - MARGIN_X * 2; // 507 pt
const FOOTER_Y = 34;
const BOTTOM_LIMIT = 56;
const TOP_START_CONTINUATION = 776;

type RGB = [number, number, number];
const COLORS: Record<string, RGB> = {
  navy: [0.09, 0.16, 0.26],
  navyLight: [0.93, 0.95, 0.97],
  coral: [0.91, 0.47, 0.40],
  ink: [0.11, 0.16, 0.23],
  muted: [0.40, 0.46, 0.53],
  subtle: [0.58, 0.63, 0.69],
  border: [0.85, 0.88, 0.91],
  cardBg: [0.985, 0.988, 0.992],
  quoteBg: [0.96, 0.965, 0.97],
  white: [1, 1, 1],
  confirmed: [0.24, 0.54, 0.44],
  confirmedBg: [0.92, 0.96, 0.94],
  needs_review: [0.25, 0.46, 0.65],
  needs_reviewBg: [0.92, 0.95, 0.98],
  unclear: [0.71, 0.48, 0.18],
  unclearBg: [1.0, 0.96, 0.90],
  missing: [0.42, 0.47, 0.53],
  missingBg: [0.94, 0.95, 0.96],
  conflict: [0.72, 0.27, 0.26],
  conflictBg: [0.99, 0.93, 0.93],
  ai_suggestion: [0.46, 0.36, 0.63],
  ai_suggestionBg: [0.95, 0.94, 0.98],
  rejected: [0.55, 0.40, 0.39],
  rejectedBg: [0.96, 0.94, 0.94],
};

function charWidthFactor(char: string): number {
  if (/[ilI.,:;'|!j]/.test(char)) return 0.28;
  if (/[frt()\[\]{}\-/"\\]/.test(char)) return 0.38;
  if (/[MW@%]/.test(char)) return 0.96;
  if (/[A-Zmw]/.test(char)) return 0.78;
  if (/[0-9]/.test(char)) return 0.58;
  if (char === " ") return 0.28;
  return 0.54;
}

function measureWidth(text: string, fontSize: number): number {
  let units = 0;
  for (const char of text) units += charWidthFactor(char);
  return units * fontSize;
}

function wrapText(text: string, maxWidthPt: number, fontSize: number): string[] {
  const safeMax = Math.max(40, maxWidthPt);
  const paragraphs = text.split("\n");
  const out: string[] = [];
  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) { out.push(""); continue; }
    let line = "";
    for (let word of trimmed.split(/\s+/)) {
      if (line && measureWidth(`${line} ${word}`, fontSize) > safeMax) {
        out.push(line);
        line = "";
      }
      while (measureWidth(word, fontSize) > safeMax) {
        let cut = 1;
        while (cut < word.length && measureWidth(word.slice(0, cut + 1), fontSize) <= safeMax) cut += 1;
        out.push(word.slice(0, cut));
        word = word.slice(cut);
      }
      line = line ? `${line} ${word}` : word;
    }
    if (line) out.push(line);
  }
  return out.length ? out : [""];
}

function rgbFill(color: RGB): string { return `${color[0].toFixed(3)} ${color[1].toFixed(3)} ${color[2].toFixed(3)} rg`; }
function rgbStroke(color: RGB): string { return `${color[0].toFixed(3)} ${color[1].toFixed(3)} ${color[2].toFixed(3)} RG`; }
function escPdf(value: string): string { return value.replace(/[\\()]/g, "\\$&"); }

export function containsNonLatin1(text: string): boolean {
  return /[^\x09\x0a\x0d\x20-\x7e\xa0-\xff]/u.test(text);
}

class PdfDocBuilder {
  pages: string[][] = [[]];
  y = PAGE_H - 42;
  replaced = 0;
  private runningHeader = "";

  constructor(runningHeader = "") {
    this.runningHeader = runningHeader;
  }

  clean(value: string): string {
    return [...value]
      .map((ch) => ASCII_MAP[ch] ?? ch)
      .join("")
      .replace(/[^\x20-\x7e\xa0-\xff]/gu, () => { this.replaced += 1; return "?"; });
  }

  current(): string[] { return this.pages[this.pages.length - 1]; }

  newPage() {
    this.pages.push([]);
    this.y = TOP_START_CONTINUATION;
    if (this.runningHeader) {
      this.rect(0, PAGE_H - 28, PAGE_W, 28, COLORS.navyLight);
      this.text(MARGIN_X, PAGE_H - 18, this.runningHeader, 7.5, true, COLORS.navy);
      this.line(MARGIN_X, PAGE_H - 28, PAGE_W - MARGIN_X, PAGE_H - 28, COLORS.border, 0.6);
    }
  }

  ensureSpace(heightNeeded: number) {
    if (this.y - heightNeeded < BOTTOM_LIMIT) this.newPage();
  }

  rect(x: number, y: number, w: number, h: number, fill?: RGB, stroke?: RGB, lineWidth = 0.6) {
    const ops: string[] = ["q"];
    if (fill) ops.push(rgbFill(fill));
    if (stroke) ops.push(rgbStroke(stroke), `${lineWidth.toFixed(2)} w`);
    const paint = fill && stroke ? "B" : fill ? "f" : "S";
    ops.push(`${x.toFixed(1)} ${y.toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)} re ${paint}`, "Q");
    this.current().push(ops.join(" "));
  }

  line(x1: number, y1: number, x2: number, y2: number, stroke: RGB, lineWidth = 0.6) {
    this.current().push(`q ${rgbStroke(stroke)} ${lineWidth.toFixed(2)} w ${x1.toFixed(1)} ${y1.toFixed(1)} m ${x2.toFixed(1)} ${y2.toFixed(1)} l S Q`);
  }

  text(x: number, y: number, raw: string, size: number, bold = false, color: RGB = COLORS.ink) {
    const cleanText = this.clean(raw);
    this.current().push(`q ${rgbFill(color)} BT /F${bold ? 2 : 1} ${size.toFixed(1)} Tf ${x.toFixed(1)} ${y.toFixed(1)} Td (${escPdf(cleanText)}) Tj ET Q`);
  }

  textRight(rightX: number, y: number, raw: string, size: number, bold = false, color: RGB = COLORS.ink) {
    const cleanText = this.clean(raw);
    const w = measureWidth(cleanText, size) * (bold ? 1.04 : 0.96);
    this.current().push(`q ${rgbFill(color)} BT /F${bold ? 2 : 1} ${size.toFixed(1)} Tf ${Math.max(MARGIN_X, rightX - w).toFixed(1)} ${y.toFixed(1)} Td (${escPdf(cleanText)}) Tj ET Q`);
  }

  finalize(footerLeft: string): { bytes: Uint8Array<ArrayBuffer>; replaced: number; pageCount: number } {
    const total = this.pages.length;
    const objects: string[] = [
      "<< /Type /Catalog /Pages 2 0 R >>",
      "",
      "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
      "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>",
    ];
    const kids: string[] = [];
    this.pages.forEach((pageOps, index) => {
      const footerRule = `q ${rgbStroke(COLORS.border)} 0.60 w ${MARGIN_X} ${FOOTER_Y + 11} m ${PAGE_W - MARGIN_X} ${FOOTER_Y + 11} l S Q`;
      const leftStr = escPdf(this.clean(footerLeft));
      const rightStr = escPdf(this.clean(`Page ${index + 1} of ${total}`));
      const rightW = measureWidth(`Page ${index + 1} of ${total}`, 7.5);
      const stream = [
        ...pageOps,
        footerRule,
        `q ${rgbFill(COLORS.subtle)} BT /F1 7.5 Tf ${MARGIN_X} ${FOOTER_Y} Td (${leftStr}) Tj ET Q`,
        `q ${rgbFill(COLORS.muted)} BT /F2 7.5 Tf ${(PAGE_W - MARGIN_X - rightW).toFixed(1)} ${FOOTER_Y} Td (${rightStr}) Tj ET Q`,
      ].join("\n");
      const id = objects.length + 1;
      kids.push(`${id} 0 R`);
      objects.push(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${id + 1} 0 R >>`,
        `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
      );
    });
    objects[1] = `<< /Type /Pages /Kids [${kids.join(" ")}] /Count ${kids.length} >>`;

    let out = "%PDF-1.4\n";
    const offsets = objects.map((object, index) => {
      const at = out.length;
      out += `${index + 1} 0 obj\n${object}\nendobj\n`;
      return at;
    });
    const xref = out.length;
    out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((at) => `${String(at).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    return {
      bytes: Uint8Array.from(out, (char) => char.charCodeAt(0)),
      replaced: this.replaced,
      pageCount: total,
    };
  }
}

function statusDisplay(status: RequirementCandidate["status"]): { label: string; color: RGB; bg: RGB } {
  switch (status) {
    case "confirmed": return { label: "CONFIRMED", color: COLORS.confirmed, bg: COLORS.confirmedBg };
    case "needs_review": return { label: "NEEDS REVIEW", color: COLORS.needs_review, bg: COLORS.needs_reviewBg };
    case "unclear": return { label: "UNCLEAR", color: COLORS.unclear, bg: COLORS.unclearBg };
    case "missing": return { label: "MISSING", color: COLORS.missing, bg: COLORS.missingBg };
    case "conflict": return { label: "CONFLICT", color: COLORS.conflict, bg: COLORS.conflictBg };
    case "ai_suggestion": return { label: "AI SUGGESTION", color: COLORS.ai_suggestion, bg: COLORS.ai_suggestionBg };
    case "rejected": return { label: "REJECTED", color: COLORS.rejected, bg: COLORS.rejectedBg };
  }
}

/** Generates a styled, multi-page business Scope Receipt PDF directly from a ProjectBundle. */
export function generateScopeReceiptPdf(bundle: ProjectBundle): {
  bytes: Uint8Array<ArrayBuffer>;
  replaced: number;
  pageCount: number;
  hasUnicode: boolean;
} {
  const generatedDate = new Date().toISOString().slice(0, 10);
  const versionLabel = `v${bundle.project.version ?? 1}`;
  const doc = new PdfDocBuilder(`BRIEFLEDGER SCOPE RECEIPT  |  ${bundle.project.title}  (${versionLabel})`);

  const assessmentById = new Map(bundle.assessments.map((a) => [a.id, a]));
  const evidenceById = new Map(bundle.evidence.map((e) => [e.id, e]));
  const messageById = new Map(bundle.messages.map((m) => [m.id, m]));
  const candidateById = new Map(bundle.candidates.map((c) => [c.id, c]));

  const items = bundle.candidates.map((candidate) => ({
    candidate,
    status: deriveRequirementStatus(
      candidate,
      bundle.evidence.filter((span) => candidate.evidenceIds.includes(span.id)),
      candidate.assessmentId ? assessmentById.get(candidate.assessmentId) ?? null : null,
    ),
  }));

  const countOf = (status: RequirementCandidate["status"]) => items.filter((i) => i.status === status).length;
  const confirmedCount = countOf("confirmed");
  const reviewCount = countOf("needs_review");
  const unclearCount = countOf("unclear");
  const missingCount = countOf("missing");
  const conflictCount = countOf("conflict");
  const suggestionCount = countOf("ai_suggestion");

  // --- Page 1 Hero Banner ---
  const bannerH = 92;
  doc.rect(0, PAGE_H - bannerH, PAGE_W, bannerH, COLORS.navy);
  doc.rect(0, PAGE_H - bannerH - 4, PAGE_W, 4, COLORS.coral);
  doc.text(MARGIN_X, PAGE_H - 26, "BRIEFLEDGER  |  EVIDENCE-BACKED SCOPE RECEIPT", 8, true, COLORS.coral);

  const titleLines = wrapText(bundle.project.title, CONTENT_W - 110, 19);
  doc.text(MARGIN_X, PAGE_H - 52, titleLines[0] ?? bundle.project.title, 19, true, COLORS.white);
  const subText = bundle.project.isDemo
    ? "DEMO DATA - Sample project brief generated for walkthrough"
    : "Structured project requirements linked to original client messages";
  doc.text(MARGIN_X, PAGE_H - 74, subText, 8.5, false, [0.80, 0.85, 0.90]);

  const badgeText = bundle.project.isDemo ? "DEMO DATA" : confirmedCount > 0 ? "REVIEWED" : "DRAFT";
  const badgeColor = bundle.project.isDemo ? COLORS.unclear : confirmedCount > 0 ? COLORS.confirmed : COLORS.coral;
  doc.rect(PAGE_W - MARGIN_X - 88, PAGE_H - 58, 88, 24, badgeColor);
  doc.text(PAGE_W - MARGIN_X - 75, PAGE_H - 49, badgeText, 8, true, COLORS.white);

  doc.y = PAGE_H - bannerH - 20;

  // --- Metadata Grid ---
  const metaH = 58;
  doc.rect(MARGIN_X, doc.y - metaH, CONTENT_W, metaH, COLORS.cardBg, COLORS.border, 0.8);
  const colW = CONTENT_W / 3;
  const drawMetaCell = (col: number, row: number, label: string, value: string) => {
    const cx = MARGIN_X + col * colW + 10;
    const cy = doc.y - (row === 0 ? 15 : 41);
    doc.text(cx, cy, label, 6.8, true, COLORS.subtle);
    const valLines = wrapText(value || "-", colW - 20, 8.5);
    doc.text(cx, cy - 11, valLines[0] ?? "-", 8.5, true, COLORS.ink);
  };
  drawMetaCell(0, 0, "PROJECT TYPE", bundle.project.type);
  drawMetaCell(1, 0, "CLIENT", bundle.project.clientName || "Not specified");
  drawMetaCell(2, 0, "CLIENT EMAIL", bundle.project.clientEmail || "Not specified");
  drawMetaCell(0, 1, "CREATED / VERSION", `${bundle.project.createdAt.slice(0, 10)}  |  ${versionLabel}`);
  drawMetaCell(1, 1, "GENERATED DATE", generatedDate);
  drawMetaCell(2, 1, "SOURCE MESSAGES", `${bundle.messages.length} original message${bundle.messages.length === 1 ? "" : "s"}`);
  doc.y -= metaH + 14;

  // --- KPI Summary Strip ---
  const kpis: Array<{ label: string; value: number; color: RGB }> = [
    { label: "CONFIRMED", value: confirmedCount, color: COLORS.confirmed },
    { label: "NEEDS REVIEW", value: reviewCount, color: COLORS.needs_review },
    { label: "UNCLEAR", value: unclearCount, color: COLORS.unclear },
    { label: "MISSING", value: missingCount, color: COLORS.missing },
    { label: "CONFLICTS", value: conflictCount, color: COLORS.conflict },
    { label: "AI SUGGEST.", value: suggestionCount, color: COLORS.ai_suggestion },
  ];
  const kpiGap = 6;
  const kpiW = (CONTENT_W - kpiGap * (kpis.length - 1)) / kpis.length;
  const kpiH = 42;
  kpis.forEach((kpi, idx) => {
    const kx = MARGIN_X + idx * (kpiW + kpiGap);
    doc.rect(kx, doc.y - kpiH, kpiW, kpiH, COLORS.white, COLORS.border, 0.6);
    doc.rect(kx, doc.y - 3, kpiW, 3, kpi.color);
    doc.text(kx + 8, doc.y - 16, kpi.label, 6.2, true, COLORS.muted);
    doc.text(kx + 8, doc.y - 33, String(kpi.value), 14, true, kpi.color);
  });
  doc.y -= kpiH + 18;

  // --- Helper: Section Heading ---
  let sectionNo = 1;
  const drawSectionHeading = (title: string, countText?: string, note?: string) => {
    const needed = note ? 44 : 30;
    doc.ensureSpace(needed + 26); // Keep heading with content below
    const num = String(sectionNo++).padStart(2, "0");
    doc.rect(MARGIN_X, doc.y - 16, 20, 16, COLORS.navy);
    doc.text(MARGIN_X + 5, doc.y - 11, num, 7.5, true, COLORS.white);
    doc.text(MARGIN_X + 27, doc.y - 11.5, title, 11, true, COLORS.navy);
    if (countText) doc.textRight(PAGE_W - MARGIN_X, doc.y - 11, countText, 8, true, COLORS.muted);
    doc.line(MARGIN_X, doc.y - 20, PAGE_W - MARGIN_X, doc.y - 20, COLORS.border, 0.8);
    doc.y -= 26;
    if (note) {
      const noteLines = wrapText(note, CONTENT_W, 7.8);
      for (const nl of noteLines) {
        doc.text(MARGIN_X, doc.y - 8, nl, 7.8, false, COLORS.muted);
        doc.y -= 10.5;
      }
      doc.y -= 3;
    }
  };

  // --- Project Overview ---
  const overviewText = bundle.project.receiptOverview.trim() || bundle.project.analysisSummary.trim() || "No project overview has been written or analyzed yet.";
  drawSectionHeading("Project Overview");
  const overviewLines = wrapText(overviewText, CONTENT_W - 22, 9.2);
  const ovH = overviewLines.length * 13 + 16;
  doc.ensureSpace(ovH + 8);
  doc.rect(MARGIN_X, doc.y - ovH, CONTENT_W, ovH, COLORS.cardBg, COLORS.border, 0.6);
  doc.rect(MARGIN_X, doc.y - ovH, 3, ovH, COLORS.coral);
  let oy = doc.y - 15;
  for (const ol of overviewLines) {
    doc.text(MARGIN_X + 12, oy, ol, 9.2, false, COLORS.ink);
    oy -= 13;
  }
  doc.y -= ovH + 16;

  // --- Helper: Requirement Card ---
  const drawCandidateCard = (candidate: RequirementCandidate, status: RequirementCandidate["status"]) => {
    const st = statusDisplay(status);
    const claimLines = wrapText(candidate.claimText, CONTENT_W - 96, 9.2);
    const quotes = candidate.evidenceIds
      .map((id) => evidenceById.get(id))
      .filter((s): s is NonNullable<typeof s> => !!s);
    const assessment = candidate.assessmentId ? assessmentById.get(candidate.assessmentId) ?? null : null;
    const reviews = bundle.reviews.filter((r) => r.requirementId === candidate.id);

    const quoteBlocks = quotes.map((span) => {
      const msg = messageById.get(span.messageId);
      const matchTag = span.matchKind === "fuzzy" ? (span.humanConfirmed ? "fuzzy, human linked" : "probable match") : "exact";
      const header = `Source: ${span.sourceSpeaker}, msg #${msg?.sequence ?? "?"} (${matchTag})`;
      const qLines = wrapText(`"${span.quoteText}"`, CONTENT_W - 40, 8);
      return { header, qLines, h: 14 + qLines.length * 10.5 + 4 };
    });

    const metaBits: string[] = [];
    if (status === "confirmed" && candidate.approvedBy) {
      metaBits.push(`Approved by ${candidate.approvedBy}${candidate.approvedAt ? ` on ${candidate.approvedAt.slice(0, 10)}` : ""}`);
    } else if (candidate.reviewerName) {
      metaBits.push(`Assigned reviewer: ${candidate.reviewerName}`);
    }
    if (assessment) metaBits.push(`L2 ${assessment.label}: ${assessment.explanation}`);
    for (const ev of reviews.slice(-2)) {
      const actor = ev.actorName ? ` by ${ev.actorName}` : "";
      metaBits.push(`Review (${ev.action}${actor}, ${ev.reviewedAt.slice(0, 10)})${ev.note ? `: ${ev.note}` : ""}`);
    }
    for (const note of candidate.uncertaintyNotes.slice(0, 2)) metaBits.push(`Note: ${note}`);

    const metaLines = metaBits.flatMap((bit) => wrapText(bit, CONTENT_W - 26, 7.6));
    const cardH = Math.max(
      34,
      10 + claimLines.length * 12 +
      (quoteBlocks.length ? 4 + quoteBlocks.reduce((s, b) => s + b.h + 4, 0) : 0) +
      (metaLines.length ? 4 + metaLines.length * 10 : 0) +
      8,
    );

    // If a single card is huge, keep page break safe
    doc.ensureSpace(Math.min(cardH + 8, PAGE_H - 160));
    const topY = doc.y;
    const drawH = Math.min(cardH, topY - BOTTOM_LIMIT);
    doc.rect(MARGIN_X, topY - drawH, CONTENT_W, drawH, COLORS.white, COLORS.border, 0.5);
    doc.rect(MARGIN_X, topY - drawH, 3.5, drawH, st.color);

    // Status pill top right
    const pillW = Math.max(58, measureWidth(st.label, 6.2) + 12);
    doc.rect(PAGE_W - MARGIN_X - pillW - 7, topY - 17, pillW, 12, st.bg);
    doc.text(PAGE_W - MARGIN_X - pillW - 1, topY - 13.5, st.label, 6.2, true, st.color);

    let cy = topY - 14;
    for (const cl of claimLines) {
      if (cy < BOTTOM_LIMIT + 10) { doc.newPage(); cy = doc.y - 12; }
      doc.text(MARGIN_X + 11, cy, cl, 9.2, true, COLORS.ink);
      cy -= 12;
    }

    for (const qb of quoteBlocks) {
      if (cy - qb.h < BOTTOM_LIMIT + 4) { doc.newPage(); cy = doc.y - 8; }
      doc.rect(MARGIN_X + 11, cy - qb.h + 5, CONTENT_W - 22, qb.h, COLORS.quoteBg);
      doc.text(MARGIN_X + 17, cy - 5, qb.header, 6.8, true, COLORS.muted);
      let qy = cy - 15;
      for (const ql of qb.qLines) {
        doc.text(MARGIN_X + 17, qy, ql, 8, false, COLORS.ink);
        qy -= 10.5;
      }
      cy -= qb.h + 4;
    }

    if (metaLines.length) {
      cy -= 2;
      for (const ml of metaLines) {
        if (cy < BOTTOM_LIMIT + 6) { doc.newPage(); cy = doc.y - 8; }
        doc.text(MARGIN_X + 11, cy, ml, 7.6, false, COLORS.muted);
        cy -= 10;
      }
    }

    doc.y = Math.min(doc.y - drawH, cy) - 7;
  };

  const renderGroup = (title: string, groupItems: typeof items, note?: string) => {
    drawSectionHeading(title, `${groupItems.length} item${groupItems.length === 1 ? "" : "s"}`, note);
    if (!groupItems.length) {
      doc.ensureSpace(24);
      doc.rect(MARGIN_X, doc.y - 20, CONTENT_W, 20, COLORS.cardBg, COLORS.border, 0.4);
      doc.text(MARGIN_X + 10, doc.y - 13, "None recorded in the current analysis.", 8, false, COLORS.subtle);
      doc.y -= 30;
      return;
    }
    for (const entry of groupItems) drawCandidateCard(entry.candidate, entry.status);
    doc.y -= 8;
  };

  renderGroup("Confirmed Requirements", items.filter((i) => i.status === "confirmed"), "Passed source evidence, L2 support assessment, and explicit human approval.");
  renderGroup("Needs Human Review", items.filter((i) => i.status === "needs_review"), "Evidence and L2 support passed; awaiting explicit human approval.");
  renderGroup("Unclear Requirements", items.filter((i) => i.status === "unclear"));
  renderGroup("Missing Information", items.filter((i) => i.status === "missing"));
  renderGroup("Conflicting Instructions", items.filter((i) => i.status === "conflict"), "Both conflicting statements remain visible until the client clarifies.");
  renderGroup("Possible Dependencies (Unconfirmed)", items.filter((i) => i.status === "ai_suggestion" && i.candidate.category.toLowerCase() === "dependency"), "Unconfirmed dependency notes; not part of approved scope.");
  renderGroup("AI Suggestions (Separately Labelled)", items.filter((i) => i.status === "ai_suggestion" && i.candidate.category.toLowerCase() !== "dependency"), "AI-generated recommendations ONLY. Never part of confirmed client scope without client evidence and approval.");

  // --- Deliverable Ideas ---
  drawSectionHeading("Deliverable Ideas (Unconfirmed)", `${bundle.project.deliverableDrafts.length} item${bundle.project.deliverableDrafts.length === 1 ? "" : "s"}`);
  if (bundle.project.deliverableDrafts.length) {
    for (const deliv of bundle.project.deliverableDrafts) {
      const lines = wrapText(`- ${deliv}`, CONTENT_W - 14, 8.6);
      doc.ensureSpace(lines.length * 11.5 + 4);
      for (const l of lines) { doc.text(MARGIN_X + 6, doc.y - 9, l, 8.6, false, COLORS.ink); doc.y -= 11.5; }
    }
    doc.y -= 8;
  } else {
    doc.ensureSpace(24);
    doc.text(MARGIN_X + 6, doc.y - 10, "No deliverable ideas proposed.", 8, false, COLORS.subtle);
    doc.y -= 24;
  }

  // --- Clarification Questions Table ---
  drawSectionHeading("Clarification Questions for Client", `${bundle.questions.length} question${bundle.questions.length === 1 ? "" : "s"}`);
  if (bundle.questions.length) {
    const colWidths = [26, 285, 62, 134]; // sums to 507
    const drawTableHeader = () => {
      doc.ensureSpace(24);
      doc.rect(MARGIN_X, doc.y - 19, CONTENT_W, 19, COLORS.navy);
      let tx = MARGIN_X;
      ["#", "Question", "Priority", "Related Item"].forEach((h, i) => {
        doc.text(tx + 6, doc.y - 12.5, h, 7.2, true, COLORS.white);
        tx += colWidths[i];
      });
      doc.y -= 19;
    };
    drawTableHeader();
    bundle.questions.forEach((q, idx) => {
      const related = q.requirementId ? candidateById.get(q.requirementId)?.claimText ?? "-" : "-";
      const qLines = wrapText(q.questionText, colWidths[1] - 12, 8);
      const rLines = wrapText(related, colWidths[3] - 12, 7.4);
      const rowLines = Math.max(qLines.length, rLines.length, 1);
      const rowH = rowLines * 10.5 + 10;
      if (doc.y - rowH < BOTTOM_LIMIT) {
        doc.newPage();
        drawTableHeader();
      }
      doc.rect(MARGIN_X, doc.y - rowH, CONTENT_W, rowH, idx % 2 === 1 ? COLORS.cardBg : COLORS.white, COLORS.border, 0.4);
      doc.text(MARGIN_X + 6, doc.y - 12, String(idx + 1), 8, true, COLORS.muted);
      qLines.forEach((line, li) => doc.text(MARGIN_X + colWidths[0] + 6, doc.y - 12 - li * 10.5, line, 8, false, COLORS.ink));
      const priColor = q.priority === "high" ? COLORS.conflict : q.priority === "medium" ? COLORS.unclear : COLORS.muted;
      doc.text(MARGIN_X + colWidths[0] + colWidths[1] + 6, doc.y - 12, q.priority.toUpperCase(), 6.8, true, priColor);
      rLines.forEach((line, li) => doc.text(MARGIN_X + colWidths[0] + colWidths[1] + colWidths[2] + 6, doc.y - 12 - li * 10.5, line, 7.4, false, COLORS.muted));
      doc.y -= rowH;
    });
    doc.y -= 14;
  } else {
    doc.ensureSpace(24);
    doc.text(MARGIN_X + 6, doc.y - 10, "No clarification questions proposed.", 8, false, COLORS.subtle);
    doc.y -= 24;
  }

  // --- Domain Checklist Table ---
  const checklistSlots = evaluateProjectChecklist(bundle);
  const clSum = checklistSummary(checklistSlots);
  drawSectionHeading(
    `Domain Checklist (${bundle.project.type})`,
    `${clSum.answered}/${clSum.total} answered`,
    "A slot is marked Answered ONLY by a confirmed client-evidenced requirement. AI guesses never close a slot.",
  );
  {
    const clWidths = [138, 66, 303]; // sums to 507
    doc.ensureSpace(24);
    doc.rect(MARGIN_X, doc.y - 19, CONTENT_W, 19, COLORS.navy);
    doc.text(MARGIN_X + 6, doc.y - 12.5, "Checklist Item", 7.2, true, COLORS.white);
    doc.text(MARGIN_X + clWidths[0] + 6, doc.y - 12.5, "Status", 7.2, true, COLORS.white);
    doc.text(MARGIN_X + clWidths[0] + clWidths[1] + 6, doc.y - 12.5, "Evidence / Open Question", 7.2, true, COLORS.white);
    doc.y -= 19;
    checklistSlots.forEach((slot, idx) => {
      const detail = slot.matchedClaimText || `Ask: ${slot.question}`;
      const dLines = wrapText(detail, clWidths[2] - 12, 7.6);
      const lLines = wrapText(slot.label, clWidths[0] - 12, 7.8);
      const rowH = Math.max(dLines.length, lLines.length, 1) * 10 + 10;
      if (doc.y - rowH < BOTTOM_LIMIT) doc.newPage();
      doc.rect(MARGIN_X, doc.y - rowH, CONTENT_W, rowH, idx % 2 === 1 ? COLORS.cardBg : COLORS.white, COLORS.border, 0.4);
      lLines.forEach((line, li) => doc.text(MARGIN_X + 6, doc.y - 12 - li * 10, line, 7.8, true, COLORS.ink));
      const sColor = slot.status === "answered" ? COLORS.confirmed : slot.status === "unclear" ? COLORS.unclear : COLORS.missing;
      doc.text(MARGIN_X + clWidths[0] + 6, doc.y - 12, slot.status.toUpperCase(), 6.6, true, sColor);
      dLines.forEach((line, li) => doc.text(MARGIN_X + clWidths[0] + clWidths[1] + 6, doc.y - 12 - li * 10, line, 7.6, false, COLORS.muted));
      doc.y -= rowH;
    });
    doc.y -= 14;
  }

  // --- Rejected Appendix ---
  renderGroup("Rejected / Excluded from Active Scope", items.filter((i) => i.status === "rejected"));

  // --- Disclaimer Box ---
  const discText = "Disclaimer: Confirmed status requires client-origin source evidence, a supported L2 assessment, and explicit human review approval. AI suggestions remain separate from approved scope. This Scope Receipt is a project scoping record and not a legally binding contract.";
  const discLines = wrapText(discText, CONTENT_W - 20, 7.4);
  const discH = discLines.length * 10 + 14;
  doc.ensureSpace(discH + 6);
  doc.rect(MARGIN_X, doc.y - discH, CONTENT_W, discH, COLORS.confirmedBg, COLORS.border, 0.5);
  let dy = doc.y - 12;
  for (const dl of discLines) { doc.text(MARGIN_X + 10, dy, dl, 7.4, false, COLORS.confirmed); dy -= 10; }
  doc.y -= discH + 8;

  const hasUnicode = containsNonLatin1([
    bundle.project.title,
    bundle.project.clientName,
    overviewText,
    ...bundle.candidates.map((c) => c.claimText),
    ...bundle.evidence.map((e) => e.quoteText),
    ...bundle.questions.map((q) => q.questionText),
  ].join(" "));

  const finalized = doc.finalize(`BriefLedger Scope Receipt  |  Generated ${generatedDate}  |  ${versionLabel}`);
  return { ...finalized, hasUnicode };
}

/**
 * Backward-compatible Markdown-to-PDF writer kept for existing callers and unit tests.
 */
export function receiptPdf(markdown: string, footer: string): { bytes: Uint8Array<ArrayBuffer>; replaced: number } {
  const doc = new PdfDocBuilder();
  const lines: Array<{ text: string; size: number; bold: boolean; indent: number; gap: number }> = [];
  for (const raw of markdown.split("\n")) {
    const heading = raw.match(/^(#{1,3}) (.*)$/);
    const size = heading ? (heading[1].length === 1 ? 16 : 11.5) : 9.2;
    const indent = raw.length - raw.trimStart().length;
    const body = (heading ? heading[2] : raw.trim())
      .replace(/\\([\\`*_{}[\]()#+\-.!<>|~])/g, "$1")
      .replace(/\*\*([^*]+)\*\*/g, "$1")
      .replaceAll("&lt;", "<")
      .replaceAll("&gt;", ">")
      .replaceAll("&amp;", "&");
    wrapText(body, CONTENT_W - indent * 5, size).forEach((text, index) =>
      lines.push({ text, size, bold: !!heading, indent: indent * 5, gap: heading && index === 0 ? 8 : 0 }),
    );
  }
  doc.y = PAGE_H - 48;
  for (const line of lines) {
    const needed = line.size * 1.45 + line.gap;
    if (doc.y - needed - (line.bold ? 28 : 0) < BOTTOM_LIMIT) doc.newPage();
    doc.y -= needed;
    if (line.text) doc.text(MARGIN_X + line.indent, doc.y, line.text, line.size, line.bold, line.bold ? COLORS.navy : COLORS.ink);
  }
  const result = doc.finalize(footer);
  return { bytes: result.bytes, replaced: result.replaced };
}

function escHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/**
 * Full Unicode / Hindi (Devanagari) printable HTML document for browser Print / Save as PDF.
 */
export function buildPrintableReceiptHtml(bundle: ProjectBundle): string {
  const assessmentById = new Map(bundle.assessments.map((a) => [a.id, a]));
  const evidenceById = new Map(bundle.evidence.map((e) => [e.id, e]));
  const messageById = new Map(bundle.messages.map((m) => [m.id, m]));
  const items = bundle.candidates.map((candidate) => ({
    candidate,
    status: deriveRequirementStatus(
      candidate,
      bundle.evidence.filter((span) => candidate.evidenceIds.includes(span.id)),
      candidate.assessmentId ? assessmentById.get(candidate.assessmentId) ?? null : null,
    ),
  }));
  const generated = new Date().toISOString().slice(0, 10);
  const overview = bundle.project.receiptOverview.trim() || bundle.project.analysisSummary.trim() || "No overview yet.";
  const sections: Array<[string, RequirementCandidate["status"], string]> = [
    ["Confirmed Requirements", "confirmed", "#3e8a70"],
    ["Needs Review", "needs_review", "#3b74a6"],
    ["Unclear Requirements", "unclear", "#b47b2e"],
    ["Missing Information", "missing", "#6b7280"],
    ["Conflicting Instructions", "conflict", "#b94a48"],
    ["AI Suggestions (Unconfirmed)", "ai_suggestion", "#745ba1"],
    ["Rejected / Excluded", "rejected", "#8b6663"],
  ];
  const renderSection = (title: string, status: RequirementCandidate["status"], color: string) => {
    const group = items.filter((i) => i.status === status);
    const body = group.length
      ? group.map(({ candidate }) => {
          const quotes = candidate.evidenceIds
            .map((id) => evidenceById.get(id))
            .filter((s): s is NonNullable<typeof s> => !!s)
            .map((span) => `<div class="quote"><b>${escHtml(span.sourceSpeaker)} (msg #${messageById.get(span.messageId)?.sequence ?? "?"})</b>: “${escHtml(span.quoteText)}”</div>`)
            .join("");
          const approval = status === "confirmed" && candidate.approvedBy
            ? `<div class="meta">Approved by ${escHtml(candidate.approvedBy)}${candidate.approvedAt ? ` on ${escHtml(candidate.approvedAt.slice(0, 10))}` : ""}</div>`
            : "";
          return `<div class="card" style="border-left-color:${color}"><div class="claim">${escHtml(candidate.claimText)}</div>${quotes}${approval}</div>`;
        }).join("")
      : `<p class="empty">None recorded in the current analysis.</p>`;
    return `<section><h2>${escHtml(title)} <span>${group.length}</span></h2>${body}</section>`;
  };
  const checklistHtml = evaluateProjectChecklist(bundle)
    .map((slot) => `<tr><td><b>${escHtml(slot.label)}</b></td><td>${escHtml(slot.status.toUpperCase())}</td><td>${escHtml(slot.matchedClaimText || `Ask: ${slot.question}`)}</td></tr>`)
    .join("");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${escHtml(bundle.project.title)} — Scope Receipt</title>
<style>
  @page { size: A4; margin: 14mm; }
  body { font-family: "Nirmala UI", "Noto Sans Devanagari", "Mangal", Inter, system-ui, sans-serif; color: #172943; margin: 0; font-size: 11pt; line-height: 1.5; }
  header { background: #172943; color: #fff; padding: 20px 24px; border-bottom: 4px solid #e87967; margin-bottom: 18px; }
  header h1 { margin: 4px 0; font-size: 20pt; }
  header small { color: #e87967; letter-spacing: 1px; font-weight: 700; }
  .meta-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; padding: 12px; border: 1px solid #d7dde3; background: #f8fafc; margin-bottom: 18px; font-size: 9pt; }
  section { margin-bottom: 16px; break-inside: avoid; }
  h2 { font-size: 12pt; border-bottom: 1px solid #e5e9ee; padding-bottom: 4px; display: flex; justify-content: space-between; }
  .card { border: 1px solid #e5e9ee; border-left: 4px solid #172943; padding: 10px 12px; margin: 8px 0; break-inside: avoid; }
  table { width: 100%; border-collapse: collapse; font-size: 9pt; }
  th, td { border: 1px solid #d7dde3; padding: 6px 8px; text-align: left; vertical-align: top; }
  th { background: #172943; color: #fff; }
  .claim { font-weight: 700; }
  .quote { margin-top: 6px; background: #f4f6f8; padding: 6px 8px; font-size: 9.5pt; }
  .meta { margin-top: 4px; font-size: 8.5pt; color: #3e8a70; }
  .empty { color: #788493; font-size: 9.5pt; }
  footer { margin-top: 24px; border-top: 1px solid #d7dde3; padding-top: 8px; font-size: 8.5pt; color: #64748b; }
</style></head><body>
<header><small>BRIEFLEDGER · SCOPE RECEIPT${bundle.project.isDemo ? " · DEMO DATA" : ""}</small><h1>${escHtml(bundle.project.title)}</h1><div>${escHtml(bundle.project.type)} · Version v${bundle.project.version ?? 1} · Generated ${generated}</div></header>
<div class="meta-grid"><div><b>Client</b><br>${escHtml(bundle.project.clientName || "Not specified")}</div><div><b>Email</b><br>${escHtml(bundle.project.clientEmail || "Not specified")}</div><div><b>Source messages</b><br>${bundle.messages.length}</div></div>
<section><h2>Project Overview</h2><p>${escHtml(overview)}</p></section>
${sections.map(([title, status, color]) => renderSection(title, status, color)).join("\n")}
<section><h2>Domain Checklist (${escHtml(bundle.project.type)})</h2><table><thead><tr><th>Item</th><th>Status</th><th>Evidence / Open Question</th></tr></thead><tbody>${checklistHtml}</tbody></table></section>
<footer>Confirmed status requires client-origin evidence, supported L2 assessment, and explicit human approval. AI suggestions remain separate from confirmed scope.</footer>
</body></html>`;
}
