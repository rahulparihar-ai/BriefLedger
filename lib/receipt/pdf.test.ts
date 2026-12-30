import { describe, expect, it } from "vitest";
import { buildPrintableReceiptHtml, containsNonLatin1, generateScopeReceiptPdf, receiptPdf } from "./pdf";
import { buildDemoProjectBundle } from "@/lib/demo/sample-project";

const text = (markdown: string) => new TextDecoder("latin1").decode(receiptPdf(markdown, "Footer").bytes);

describe("receipt PDF", () => {
  it("paginates long content and numbers pages", () => {
    const pdf = text(Array.from({ length: 200 }, (_, index) => `- item ${index}`).join("\n"));
    expect(pdf.startsWith("%PDF-1.4")).toBe(true);
    expect(pdf).toContain("item 199");
    expect(pdf).toContain("Page 2 of ");
  });

  it("reports characters it cannot draw and escapes PDF syntax", () => {
    expect(receiptPdf("नम", "f").replaced).toBe(2);
    expect(text("a (b) c")).toContain("a \\(b\\) c");
  });

  it("generates a styled multi-page business Scope Receipt PDF and detects Unicode", async () => {
    const demo = await buildDemoProjectBundle();
    const result = generateScopeReceiptPdf(demo);
    expect(result.pageCount).toBeGreaterThanOrEqual(2);
    expect(result.bytes.length).toBeGreaterThan(2_000);
    const raw = new TextDecoder("latin1").decode(result.bytes);
    expect(raw.startsWith("%PDF-1.4")).toBe(true);
    expect(raw).toContain("BRIEFLEDGER");
    expect(raw).toContain("Page 1 of ");

    expect(containsNonLatin1("नमस्ते कैफे")).toBe(true);
    const html = buildPrintableReceiptHtml({ ...demo, project: { ...demo.project, title: "नमस्ते कैफे" } });
    expect(html).toContain("नमस्ते कैफे");
  });
});
