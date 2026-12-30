import { describe, expect, it } from "vitest";
import { checklistSummary, evaluateProjectChecklist, PROJECT_CHECKLISTS } from "./checklist";
import { buildDemoProjectBundle } from "@/lib/demo/sample-project";

describe("domain project checklists", () => {
  it("defines 6 explicit slots for Website, E-commerce, and Mobile app", () => {
    expect(PROJECT_CHECKLISTS.Website).toHaveLength(6);
    expect(PROJECT_CHECKLISTS["E-commerce"]).toHaveLength(6);
    expect(PROJECT_CHECKLISTS["Mobile app"]).toHaveLength(6);
    expect(PROJECT_CHECKLISTS.Website.map((s) => s.key)).toEqual([
      "pages",
      "audience",
      "brand",
      "content_owner",
      "domain_hosting",
      "launch_date",
    ]);
    expect(PROJECT_CHECKLISTS["E-commerce"].map((s) => s.key)).toContain("tax_requirements");
    expect(PROJECT_CHECKLISTS["Mobile app"].map((s) => s.key)).toContain("maintenance");
  });

  it("marks slots answered only by confirmed client requirements and never by AI suggestions", async () => {
    const demo = await buildDemoProjectBundle();
    const slots = evaluateProjectChecklist(demo);
    expect(slots.find((s) => s.key === "pages")?.status).toBe("answered");

    const summary = checklistSummary(slots);
    expect(summary.total).toBe(6);
    expect(summary.answered).toBeGreaterThanOrEqual(1);
    expect(summary.missing + summary.unclear).toBeGreaterThanOrEqual(1);

    // Strip all client requirements -> 0 slots may be answered even with AI suggestions present
    const aiOnly = {
      ...demo,
      candidates: demo.candidates.filter((c) => c.origin !== "client"),
    };
    expect(checklistSummary(evaluateProjectChecklist(aiOnly)).answered).toBe(0);
  });
});
