// API smoke test against `npm run dev` without Resend: node scripts/smoke.mjs
const base = process.env.BASE_URL || "http://localhost:3000";
let cookie = "";
async function call(path, { json, form, expect = 200 } = {}) {
  const res = await fetch(base + path, {
    method: json || form ? "POST" : "GET",
    headers: { origin: base, cookie, ...(json && { "content-type": "application/json" }) },
    body: json ? JSON.stringify(json) : form && new URLSearchParams(form),
  });
  if (res.status !== expect) throw new Error(`${path}: expected ${expect}, got ${res.status} ${(await res.text()).slice(0, 200)}`);
  cookie = res.headers.get("set-cookie")?.split(";")[0] || cookie;
  console.log("ok", res.status, path.split("?")[0]);
  return res;
}
const user = { name: "Smoke", email: `smoke-${Date.now()}@example.com`, password: "smoke-password-1" };
await call("/api/health");
await call("/api/auth/register", { json: user, expect: 201 });
const html = await (await call("/api/auth/verify", { form: { token: "" } })).text();
const token = html.match(/token=([\w-]+)/)?.[1];
if (!token) throw new Error("No development verification link (is Resend configured?)");
await call("/api/auth/verify", { form: { token } });
const { project } = await (await call("/api/projects", { json: { title: "Smoke", type: "Website" }, expect: 201 })).json();
await call(`/api/projects/${project.id}/messages`, { json: { rawText: "Client: We need online table booking by March." }, expect: 201 });
if (process.env.LIVE_GEMINI === "1") {
  const { bundle } = await (await call(`/api/projects/${project.id}`)).json();
  await call("/api/analyze", { json: { projectId: project.id, projectType: "Website", messages: bundle.messages.map((m) => ({ id: m.id, sequence: m.sequence, speaker: m.speaker, text: m.originalText })) } });
}
const pdf = await call(`/api/projects/${project.id}/pdf`);
if (!(await pdf.text()).startsWith("%PDF")) throw new Error("Not a PDF");
console.log("SMOKE PASSED");
