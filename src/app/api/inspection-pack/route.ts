import { NextResponse } from "next/server";
import { withTenant } from "@/lib/server/db";
import { audit } from "@/lib/server/audit";
import { afterExport, guardExport, watermarkFor } from "@/lib/server/export-guard";
import { buildPack, periodLabel, periodOf, summaryDoc } from "@/lib/server/inspection-pack";
import { readinessChecks } from "@/lib/server/readiness";
import { renderPdf } from "@/lib/docs/pdf";

export const maxDuration = 300;

/** Inspection pack: the whole ZIP, or the summary PDF only. Logged, and the Owner is told. */
export async function GET(req: Request) {
  const s = await guardExport(req, "/app/inspection-pack");
  if (s instanceof NextResponse) return s;
  const q = new URL(req.url).searchParams;
  const p = periodOf({ period: q.get("period"), from: q.get("from"), to: q.get("to") });
  const summaryOnly = q.get("type") === "summary";
  const wm = watermarkFor(s);
  const body = await withTenant(s.firm.id, async (tx) => {
    const out = summaryOnly
      ? await renderPdf(await summaryDoc(tx, s.firm.id, p, s.user.name, await readinessChecks(tx, s.firm.id), ["00_Summary.pdf (this file)"]), { watermark: wm })
      : await buildPack(tx, s.firm.id, p, s.user.name, wm);
    await tx.inspectionExport.create({ data: { firmId: s.firm.id, type: summaryOnly ? "SUMMARY" : "PACK", periodFrom: p.from ? new Date(p.from) : null, periodTo: new Date(p.to), requestedById: s.user.id, fileSize: out.length } });
    await audit(tx, { firmId: s.firm.id, userId: s.user.id, action: "export", objectType: "Firm", objectId: s.firm.id, fields: [summaryOnly ? "inspection-summary" : "inspection-pack", periodLabel(p)] });
    return out;
  }, { timeoutMs: 280_000 });
  await afterExport(s, summaryOnly ? "the Inspection pack summary" : "the Inspection pack");
  const date = new Date().toISOString().slice(0, 10);
  return new NextResponse(new Uint8Array(body), {
    headers: summaryOnly
      ? { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="inspection-summary-${date}.pdf"`, "Cache-Control": "private, no-store" }
      : { "Content-Type": "application/zip", "Content-Disposition": `attachment; filename="inspection-pack-${date}.zip"`, "Cache-Control": "private, no-store" },
  });
}
