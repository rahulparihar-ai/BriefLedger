import { describe, expect, it } from "vitest";
import type { ProjectBundle } from "../domain/types";
import { getRecentProjects, searchProjects, searchProjectsDetailed } from "./projects";

const bundle = (
  title: string,
  message: string,
  updatedAt: string,
  clientName = "",
  createdAt = updatedAt,
) =>
  ({
    project: { title, type: "Website", clientName, clientEmail: "", createdAt, updatedAt, lastOpenedAt: updatedAt, isDemo: false },
    messages: [{ speaker: "Client", originalText: message }],
    candidates: [],
    evidence: [],
    assessments: [],
  }) as unknown as ProjectBundle;

const all = [
  bundle("Bakery", "Client: cake preorders", "2026-01-01T00:00:00.000Z", "Maya Singh", "2026-01-01T00:00:00.000Z"),
  bundle("Atelier", "Client: bookings", "2026-02-01T00:00:00.000Z", "Aarav Patel", "2026-01-15T00:00:00.000Z"),
];

const titles = (query: string, sort: "name" | "updated" = "updated") =>
  searchProjects(all, query, "", sort).map((item) => item.project.title);

describe("project search", () => {
  it("matches message content and sorts", () => {
    expect(titles("PREORDER")).toEqual(["Bakery"]);
    expect(titles("")).toEqual(["Atelier", "Bakery"]);
    expect(titles("", "name")).toEqual(["Atelier", "Bakery"]);
    expect(titles("nothing")).toEqual([]);
  });

  it("matches client name, filters by date range, and returns recent projects", () => {
    const byClient = searchProjectsDetailed(all, { query: "maya" });
    expect(byClient).toHaveLength(1);
    expect(byClient[0].matchedIn).toContain("client");

    const byDate = searchProjectsDetailed(all, { createdFrom: "2026-01-10", createdTo: "2026-01-31" });
    expect(byDate.map((m) => m.bundle.project.title)).toEqual(["Atelier"]);

    expect(getRecentProjects(all, 1)[0].project.title).toBe("Atelier");
  });
});
