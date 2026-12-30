import type { ProjectBundle } from "../domain/types";
import { deriveRequirementStatus } from "../domain/status";

export type ProjectSort = "updated" | "updated_asc" | "created" | "created_asc" | "name";

export type ProjectSearchFilters = {
  query?: string;
  status?: string;
  sort?: ProjectSort;
  createdFrom?: string;
  createdTo?: string;
  updatedFrom?: string;
  updatedTo?: string;
  projectType?: string;
  includeDemo?: boolean;
};

function startOfDayMs(dateStr: string): number | null {
  if (!dateStr) return null;
  const parsed = Date.parse(`${dateStr}T00:00:00.000Z`);
  return Number.isNaN(parsed) ? null : parsed;
}

function endOfDayMs(dateStr: string): number | null {
  if (!dateStr) return null;
  const parsed = Date.parse(`${dateStr}T23:59:59.999Z`);
  return Number.isNaN(parsed) ? null : parsed;
}

function matchesDateRange(isoValue: string, fromStr?: string, toStr?: string): boolean {
  const valueMs = Date.parse(isoValue);
  if (Number.isNaN(valueMs)) return true;
  const fromMs = startOfDayMs(fromStr ?? "");
  const toMs = endOfDayMs(toStr ?? "");
  if (fromMs !== null && valueMs < fromMs) return false;
  if (toMs !== null && valueMs > toMs) return false;
  return true;
}

export type ProjectSearchMatch = {
  bundle: ProjectBundle;
  matchedIn: Array<"title" | "client" | "type" | "conversation" | "requirement">;
};

/**
 * Searches accessible projects across title, client name/email, type,
 * conversation messages (incl. speaker labels), and requirement claims/categories,
 * with status, project-type, and created/updated date filters plus sorting.
 */
export function searchProjectsDetailed(bundles: ProjectBundle[], filters: ProjectSearchFilters): ProjectSearchMatch[] {
  const needle = (filters.query ?? "").trim().toLowerCase();
  const status = filters.status ?? "";
  const sort: ProjectSort = filters.sort ?? "updated";
  const projectType = filters.projectType ?? "";
  const includeDemo = filters.includeDemo ?? true;

  const matches: ProjectSearchMatch[] = [];
  for (const bundle of bundles) {
    const { project, messages, candidates } = bundle;
    if (!includeDemo && project.isDemo) continue;
    if (projectType && project.type !== projectType) continue;
    if (!matchesDateRange(project.createdAt, filters.createdFrom, filters.createdTo)) continue;
    if (!matchesDateRange(project.updatedAt, filters.updatedFrom, filters.updatedTo)) continue;

    if (status) {
      const hasStatus = candidates.some((candidate) => {
        const spanList = bundle.evidence.filter((span) => candidate.evidenceIds.includes(span.id));
        const assessment = bundle.assessments.find((item) => item.id === candidate.assessmentId) ?? null;
        return deriveRequirementStatus(candidate, spanList, assessment) === status;
      });
      if (!hasStatus) continue;
    }

    const matchedIn: ProjectSearchMatch["matchedIn"] = [];
    if (needle) {
      if (project.title.toLowerCase().includes(needle)) matchedIn.push("title");
      if ((project.clientName ?? "").toLowerCase().includes(needle) || (project.clientEmail ?? "").toLowerCase().includes(needle)) matchedIn.push("client");
      if (project.type.toLowerCase().includes(needle)) matchedIn.push("type");
      if (messages.some((m) => m.originalText.toLowerCase().includes(needle) || m.speaker.toLowerCase().includes(needle))) matchedIn.push("conversation");
      if (candidates.some((c) => c.claimText.toLowerCase().includes(needle) || c.category.toLowerCase().includes(needle))) matchedIn.push("requirement");
      if (matchedIn.length === 0) continue;
    }

    matches.push({ bundle, matchedIn });
  }

  matches.sort((a, b) => {
    switch (sort) {
      case "name":
        return a.bundle.project.title.localeCompare(b.bundle.project.title);
      case "created":
        return b.bundle.project.createdAt.localeCompare(a.bundle.project.createdAt);
      case "created_asc":
        return a.bundle.project.createdAt.localeCompare(b.bundle.project.createdAt);
      case "updated_asc":
        return a.bundle.project.updatedAt.localeCompare(b.bundle.project.updatedAt);
      case "updated":
      default:
        return b.bundle.project.updatedAt.localeCompare(a.bundle.project.updatedAt);
    }
  });

  return matches;
}

/** Backward-compatible search helper preserving the original signature. */
export function searchProjects(bundles: ProjectBundle[], query: string, status: string, sort: ProjectSort): ProjectBundle[] {
  return searchProjectsDetailed(bundles, { query, status, sort }).map((item) => item.bundle);
}

/** Returns recently opened (or most recently updated) projects. */
export function getRecentProjects(bundles: ProjectBundle[], limit = 5): ProjectBundle[] {
  return [...bundles]
    .sort((a, b) => {
      const left = a.project.lastOpenedAt || a.project.updatedAt;
      const right = b.project.lastOpenedAt || b.project.updatedAt;
      return right.localeCompare(left);
    })
    .slice(0, limit);
}
