import { NextResponse, after } from "next/server";
import { withTenant } from "@/lib/server/db";
import { audit } from "@/lib/server/audit";
import { afterExport, guardExport, watermarkFor } from "@/lib/server/export-guard";
import { periodLabel, periodOf, summaryDoc } from "@/lib/server/inspection-pack";
import { readinessChecks } from "@/lib/server/readiness";
import { renderPdf } from "@/lib/docs/pdf";
import { buildPackInBackground } from "@/lib/server/inspection-pack-job";

export const maxDuration = 300;

/**
 * Inspection pack. The summary PDF downloads straight away. The whole ZIP is prepared
 * in the background: the person goes back to the page and gets an email when it's ready.
 * Logged, and the Owner is told.
 */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const s = await guardExport(req, "/app/inspection-pack", q.get("type") === "summary" ? "export" : "pack");
  if (s instanceof NextResponse) return s;
  const p = periodOf({ period: q.get("period"), from: q.get("from"), to: q.get("to") });
  const summaryOnly = q.get("type") === "summary";
  const wm = watermarkFor(s);
  if (!summaryOnly) {
    const job = await withTenant(s.firm.id, async (tx) => {
      const running = await tx.inspectionExport.findFirst({ where: { type: "PACK", status: "building", createdAt: { gt: new Date(Date.now() - 15 * 60000) } } });
      if (running) return null;
      return tx.inspectionExport.create({ data: { firmId: s.firm.id, type: "PACK", status: "building", periodFrom: p.from ? new Date(p.from) : null, periodTo: new Date(p.to), requestedById: s.user.id } });
    });
    if (job) after(() => buildPackInBackground(s, job.id, p, wm));
    return NextResponse.redirect(new URL("/app/inspection-pack#download", req.url), 303);
  }
  const body = await withTenant(s.firm.id, async (tx) => {
    const out = await renderPdf(await summaryDoc(tx, s.firm.id, p, s.user.name, await readinessChecks(tx, s.firm.id), ["00_Summary.pdf (this file)"]), { watermark: wm });
    await tx.inspectionExport.create({ data: { firmId: s.firm.id, type: "SUMMARY", periodFrom: p.from ? new Date(p.from) : null, periodTo: new Date(p.to), requestedById: s.user.id, fileSize: out.length } });
    await audit(tx, { firmId: s.firm.id, userId: s.user.id, action: "export", objectType: "Firm", objectId: s.firm.id, fields: ["inspection-summary", periodLabel(p)] });
    return out;
  }, { timeoutMs: 120_000 });
  await afterExport(s, "the Inspection pack summary");
  const date = new Date().toISOString().slice(0, 10);
  return new NextResponse(new Uint8Array(body), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="inspection-summary-${date}.pdf"`, "Cache-Control": "private, no-store" },
  });
}
