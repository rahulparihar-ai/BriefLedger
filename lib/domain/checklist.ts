import { deriveRequirementStatus } from "@/lib/domain/status";
import type { ProjectBundle, ProjectType } from "@/lib/domain/types";

export type ChecklistSlotStatus = "answered" | "unclear" | "missing";

export type ChecklistSlotDefinition = {
  key: string;
  label: string;
  question: string;
  keywords: string[];
};

export type EvaluatedChecklistSlot = {
  key: string;
  label: string;
  status: ChecklistSlotStatus;
  question: string;
  matchedClaimText: string | null;
};

/**
 * Explicit domain checklists (6 distinct slots per project type).
 * Matches Round 1 Proposal (Section 9) & Round 2 completion spec:
 * - Website: Page list & purpose, Target audience, Brand assets, Content ownership, Domain & hosting, Launch date
 * - E-commerce: Catalogue size, Selling model, Payment gateway & currency, Shipping & service area, Tax requirements, Returns & inventory
 * - Mobile app: Target platforms, User roles & sign-in, Main user journeys, Backend & API requirements, Device support, Maintenance requirements
 *
 * Rule: A slot is "answered" ONLY when a confirmed client-originated requirement covers it.
 * AI guesses or suggestions can NEVER close a missing slot.
 */
export const PROJECT_CHECKLISTS: Record<ProjectType, ChecklistSlotDefinition[]> = {
  Website: [
    {
      key: "pages",
      label: "Page list and purpose",
      question: "Which exact pages are needed at launch (e.g., Home, Menu, About, Contact) and what is each page's goal?",
      keywords: ["page", "menu", "home", "about", "contact", "gallery", "location", "map", "hours", "landing", "website", "site"],
    },
    {
      key: "audience",
      label: "Target audience",
      question: "Who is the primary audience for the website (e.g., local walk-in guests, mobile users, B2B buyers)?",
      keywords: ["audience", "customer", "guest", "visitor", "user", "phone", "mobile", "local"],
    },
    {
      key: "brand",
      label: "Brand assets",
      question: "Will you provide the logo, brand colors, typography, photography, and any design references?",
      keywords: ["brand", "logo", "photo", "photography", "asset", "design", "reference", "color", "colour", "style"],
    },
    {
      key: "content_owner",
      label: "Content ownership",
      question: "Who owns writing and approving final copy, images, and ongoing menu/content updates?",
      keywords: ["copy", "content owner", "content ownership", "who will provide", "final copy", "edit price", "self-service", "cms"],
    },
    {
      key: "domain_hosting",
      label: "Domain and hosting",
      question: "Do you already own the domain name and hosting account, or should we recommend and configure them?",
      keywords: ["domain", "dns", "hosting", "server", "ssl", "deployment", "vercel", "netlify"],
    },
    {
      key: "launch_date",
      label: "Launch date",
      question: "What is your exact target launch date or event deadline?",
      keywords: ["launch", "deadline", "october", "january", "february", "march", "date", "go live", "before"],
    },
  ],
  "E-commerce": [
    {
      key: "catalog_size",
      label: "Catalogue size",
      question: "Roughly how many products/SKUs and variants will launch on day one?",
      keywords: ["product", "catalogue", "catalog", "sku", "variant", "item", "cake", "shop", "store"],
    },
    {
      key: "selling_model",
      label: "Selling model",
      question: "Is this one-time purchases, preorders, subscriptions, B2C, or B2B wholesale?",
      keywords: ["preorder", "pre-order", "subscription", "wholesale", "b2b", "b2c", "order", "checkout"],
    },
    {
      key: "payment_gateway",
      label: "Payment gateway and currency",
      question: "Which payment gateway (e.g., Razorpay, Stripe, UPI) and currencies must be supported?",
      keywords: ["payment", "gateway", "razorpay", "stripe", "upi", "currency", "inr", "usd", "pay online", "card"],
    },
    {
      key: "shipping",
      label: "Shipping and service area",
      question: "Where do you deliver/ship, and how should delivery fees or pickup windows work?",
      keywords: ["shipping", "delivery", "pickup", "service area", "km", "pincode", "radius", "dispatch"],
    },
    {
      key: "tax_requirements",
      label: "Tax requirements",
      question: "Which taxes apply (e.g., GST/VAT rates, inclusive vs exclusive pricing) and are tax invoices needed?",
      keywords: ["tax", "gst", "vat", "invoice", "hsn", "receipt"],
    },
    {
      key: "returns_inventory",
      label: "Returns and inventory",
      question: "How should returns, refunds, cancellations, and low-stock/inventory tracking work?",
      keywords: ["return", "refund", "inventory", "stock", "cancellation", "exchange"],
    },
  ],
  "Mobile app": [
    {
      key: "platforms",
      label: "Target platforms",
      question: "Should the first release target iOS, Android, or both (and is a web admin panel required)?",
      keywords: ["ios", "android", "iphone", "play store", "app store", "cross-platform", "platform"],
    },
    {
      key: "roles_auth",
      label: "User roles and sign-in",
      question: "What user roles exist and how should users sign in (phone OTP, email/password, Google)?",
      keywords: ["login", "log in", "sign in", "otp", "phone", "account", "role", "admin", "auth"],
    },
    {
      key: "core_journeys",
      label: "Main user journeys",
      question: "What are the top 3–5 must-have user flows for v1 launch?",
      keywords: ["flow", "journey", "booking", "reserve", "notification", "push", "dashboard", "chat", "order"],
    },
    {
      key: "backend_api",
      label: "Backend and API requirements",
      question: "Is there an existing backend/API, or should a new backend, database, and third-party integrations be built?",
      keywords: ["api", "backend", "database", "server", "sms", "whatsapp", "integration", "sync", "webhook"],
    },
    {
      key: "device_support",
      label: "Device support",
      question: "Which minimum OS versions, screen sizes (phone/tablet), and offline capabilities are required?",
      keywords: ["offline", "minimum", "os version", "tablet", "device", "screen size", "responsive"],
    },
    {
      key: "maintenance",
      label: "Maintenance requirements",
      question: "What post-launch support, app-store updates, crash monitoring, and maintenance SLA are expected?",
      keywords: ["maintenance", "sla", "post-launch", "monitoring", "crash", "update", "support plan"],
    },
  ],
};

function matchesKeywords(text: string, keywords: string[]): boolean {
  const hay = text.toLowerCase();
  return keywords.some((kw) => hay.includes(kw));
}

export function evaluateProjectChecklist(bundle: ProjectBundle): EvaluatedChecklistSlot[] {
  const defs = PROJECT_CHECKLISTS[bundle.project.type] ?? PROJECT_CHECKLISTS.Website;
  const assessmentById = new Map(bundle.assessments.map((a) => [a.id, a]));
  const items = bundle.candidates.map((candidate) => ({
    candidate,
    status: deriveRequirementStatus(
      candidate,
      bundle.evidence.filter((span) => candidate.evidenceIds.includes(span.id)),
      candidate.assessmentId ? assessmentById.get(candidate.assessmentId) ?? null : null,
    ),
  }));

  return defs.map((slot) => {
    // 1. Confirmed client requirement wins → answered
    const confirmed = items.find(
      (i) => i.status === "confirmed" && i.candidate.origin === "client" && matchesKeywords(i.candidate.claimText, slot.keywords),
    );
    if (confirmed) {
      return { key: slot.key, label: slot.label, status: "answered", question: slot.question, matchedClaimText: confirmed.candidate.claimText };
    }

    // 2. Explicit missing gap matched → missing
    const explicitMissing = items.find(
      (i) => i.status === "missing" && matchesKeywords(`${i.candidate.claimText} ${i.candidate.category}`, slot.keywords),
    );
    if (explicitMissing) {
      return { key: slot.key, label: slot.label, status: "missing", question: slot.question, matchedClaimText: explicitMissing.candidate.claimText };
    }

    // 3. Needs review / unclear / conflict client candidate → unclear (never auto-closed!)
    const partial = items.find(
      (i) =>
        ["needs_review", "unclear", "conflict"].includes(i.status) &&
        i.candidate.origin === "client" &&
        matchesKeywords(i.candidate.claimText, slot.keywords),
    );
    if (partial) {
      return { key: slot.key, label: slot.label, status: "unclear", question: slot.question, matchedClaimText: partial.candidate.claimText };
    }

    // 4. Unanswered — AI suggestions do NOT close a missing slot!
    return { key: slot.key, label: slot.label, status: "missing", question: slot.question, matchedClaimText: null };
  });
}

export function checklistSummary(slots: EvaluatedChecklistSlot[]): {
  answered: number;
  unclear: number;
  missing: number;
  total: number;
} {
  return {
    answered: slots.filter((s) => s.status === "answered").length,
    unclear: slots.filter((s) => s.status === "unclear").length,
    missing: slots.filter((s) => s.status === "missing").length,
    total: slots.length,
  };
}
