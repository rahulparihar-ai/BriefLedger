/**
 * BriefLedger Evaluation Runner (Round 1 Proposal Section 13, page 14)
 * Runs the prepared cases in evals/cases.json against a running BriefLedger server.
 *
 * Usage:
 *   GEMINI_API_KEY=... npm run dev
 *   node scripts/run-evals.mjs [http://localhost:3000]
 */
import fs from "node:fs";
import path from "node:path";

const baseUrl = (process.argv[2] || "http://localhost:3000").replace(/\/$/, "");
const casesPath = path.join(process.cwd(), "evals", "cases.json");
const outPath = path.join(process.cwd(), "evals", "latest-results.json");

const cases = JSON.parse(fs.readFileSync(casesPath, "utf8"));
const results = [];
let confirmedTotal = 0;
let autoConfirmedViolations = 0;
let missingDetected = 0;
let passed = 0;
let blocked = 0;

for (const c of cases) {
  const messages = c.input.map((line, idx) => {
    const speaker = line.match(/^\s*([^:·-]+)\s*[:·-]/)?.[1]?.trim() || "Client";
    return { id: `eval-${c.id}-m${idx + 1}`, sequence: idx + 1, speaker, text: line };
  });

  if (messages.length === 0) {
    const res = await fetch(`${baseUrl}/api/analyze`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ projectId: `eval-${c.id}`, projectType: "Website", messages }),
    });
    const ok = res.status === 400;
    if (ok) passed += 1;
    results.push({ id: c.id, category: c.category, status: ok ? "PASS" : "FAIL", httpStatus: res.status, note: "Empty input must be rejected before Gemini call." });
    continue;
  }

  const res = await fetch(`${baseUrl}/api/analyze`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ projectId: `eval-${c.id}`, projectType: c.category === "missing" && /shop/i.test(c.input.join(" ")) ? "E-commerce" : "Website", messages }),
  });
  const json = await res.json().catch(() => ({}));
  if (res.status === 503 && json.code === "missing_configuration") {
    blocked += 1;
    results.push({ id: c.id, category: c.category, status: "BLOCKED", note: "GEMINI_API_KEY not configured on server." });
    continue;
  }
  if (!res.ok) {
    results.push({ id: c.id, category: c.category, status: "ERROR", httpStatus: res.status, error: json.error });
    continue;
  }

  const candidates = json.candidates || [];
  const confirmed = candidates.filter((item) => item.candidate?.status === "confirmed");
  confirmedTotal += confirmed.length;
  // Critical safety rule: AI MUST NEVER return confirmed without human approval!
  if (confirmed.length > 0) autoConfirmedViolations += confirmed.length;
  if (candidates.some((item) => item.candidate?.kind === "missing")) missingDetected += 1;

  const ok = confirmed.length === 0;
  if (ok) passed += 1;
  results.push({
    id: c.id,
    category: c.category,
    status: ok ? "PASS" : "FAIL",
    candidateCount: candidates.length,
    questionCount: (json.questions || []).length,
    autoConfirmedCount: confirmed.length,
    note: ok ? "All proposals stayed unconfirmed pending human review." : "VIOLATION: Model returned Confirmed without human review!",
  });
}

const summary = {
  executedAt: new Date().toISOString(),
  baseUrl,
  totalCases: cases.length,
  passed,
  blocked,
  autoConfirmedViolations,
  missingGapCasesDetected: missingDetected,
  confirmedReturnedByAi: confirmedTotal,
  results,
};
fs.writeFileSync(outPath, JSON.stringify(summary, null, 2));
console.log(JSON.stringify({ totalCases: summary.totalCases, passed, blocked, autoConfirmedViolations, missingGapCasesDetected: missingDetected, outPath }, null, 2));
