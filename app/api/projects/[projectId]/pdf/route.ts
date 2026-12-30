import { NextResponse } from "next/server";
import { requireUser } from "@/lib/server/auth";
import { getProjectBundleForUser } from "@/lib/server/projects";
import { generateScopeReceiptPdf } from "@/lib/receipt/pdf";
import { apiError } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request, context: { params: Promise<{ projectId: string }> }) {
  try {
    const user = requireUser(request);
    const { projectId } = await context.params;
    const bundle = getProjectBundleForUser(user.id, projectId, false);
    const pdf = generateScopeReceiptPdf(bundle);
    const safeName = bundle.project.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "scope-receipt";
    return new NextResponse(Buffer.from(pdf.bytes), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${safeName}-v${bundle.project.version ?? 1}.pdf"`,
        "X-BriefLedger-Pages": String(pdf.pageCount),
        "X-BriefLedger-Replaced-Chars": String(pdf.replaced),
        "X-BriefLedger-Has-Unicode": pdf.hasUnicode ? "true" : "false",
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return apiError(error, "Could not generate PDF.");
  }
}
