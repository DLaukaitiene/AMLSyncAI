import { NextResponse } from "next/server";
import { getSession } from "@/lib/server/session";
import { withTenant } from "@/lib/server/db";
import { audit } from "@/lib/server/audit";
import { riskAssessmentAsDoc } from "@/lib/server/firm-docs";
import { renderPdf } from "@/lib/docs/pdf";
import type { GeneratedDoc } from "@/lib/docs/model";

/** PDF of a firm document (risk assessment, policy, procedures), watermarked with user and time. */
export async function GET(_: Request, { params }: { params: Promise<{ kind: string; id: string }> }) {
  const { kind, id } = await params;
  const s = await getSession();
  if (!s || s.stage !== "ACTIVE") return new NextResponse("Not found", { status: 404 });
  const doc = await withTenant(s.firm.id, async (tx): Promise<GeneratedDoc | null> => {
    if (kind === "risk-assessment") {
      if (!(await tx.firmRiskAssessment.findUnique({ where: { id } }))) return null;
      await audit(tx, { firmId: s.firm.id, userId: s.user.id, action: "export", objectType: "FirmRiskAssessment", objectId: id });
      return riskAssessmentAsDoc(tx, s.firm.id, id);
    }
    if (kind === "policy") {
      const p = await tx.policyDocument.findUnique({ where: { id } });
      if (!p) return null;
      await audit(tx, { firmId: s.firm.id, userId: s.user.id, action: "export", objectType: "PolicyDocument", objectId: id });
      return p.content as unknown as GeneratedDoc;
    }
    if (kind === "training-certificate") {
      const c = await tx.trainingCompletion.findUnique({ where: { id } });
      if (!c) return null;
      const u = await tx.user.findUnique({ where: { id: c.userId }, select: { name: true } });
      const firm = await tx.firm.findUniqueOrThrow({ where: { id: s.firm.id }, select: { name: true } });
      await audit(tx, { firmId: s.firm.id, userId: s.user.id, action: "export", objectType: "TrainingCompletion", objectId: id });
      const dt = (x: Date) => x.toISOString().slice(0, 16).replace("T", " ") + " UTC";
      return {
        title: "Training certificate", subtitle: `${u?.name ?? ""} · ${firm.name}`, meta: [`AMLR (EU) 2024/1624 Art. 12 · Country Pack v${c.countryPackVersion}`],
        sections: [{ id: "c", heading: c.moduleTitle, blocks: [{ kv: [["Name", u?.name ?? ""], ["Firm", firm.name], ["Module", c.moduleTitle], ["Content version", String(c.moduleVersion)], ["Started", dt(c.startedAt)], ["Completed", dt(c.completedAt)], ["Time spent", `${Math.round(c.timeSpentSec / 60)} min`], ["Quiz score", `${c.score}% (pass mark 80%)`], ["Attestation", `“${c.attestationText}” — signed ${c.attestationName}, ${dt(c.completedAt)}`]] }] }],
      } as GeneratedDoc;
    }
    return null;
  });
  if (!doc) return new NextResponse("Not found", { status: 404 });
  const pdf = await renderPdf(doc, { watermark: `${s.firm.name} · exported by ${s.user.name} · ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC` });
  return new NextResponse(new Uint8Array(pdf), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${doc.title.replace(/[^A-Za-z0-9]+/g, "-")}.pdf"`, "Cache-Control": "private, no-store" },
  });
}
