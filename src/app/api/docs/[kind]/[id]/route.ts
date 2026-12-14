import { NextResponse } from "next/server";
import { getSession } from "@/lib/server/session";
import { withTenant } from "@/lib/server/db";
import { audit } from "@/lib/server/audit";
import { can } from "@/lib/auth/permissions";
import { MATCH_THRESHOLD } from "@/lib/screening/match";
import { riskAssessmentAsDoc } from "@/lib/server/firm-docs";
import { renderPdf } from "@/lib/docs/pdf";
import { renderCertificate } from "@/lib/docs/certificate";
import { PASS_MARK } from "@/lib/training/catalog";
import type { GeneratedDoc } from "@/lib/docs/model";

/** PDF of a firm document (risk assessment, policy, procedures), watermarked with user and time. */
export async function GET(_: Request, { params }: { params: Promise<{ kind: string; id: string }> }) {
  const { kind, id } = await params;
  const s = await getSession();
  if (!s || s.stage !== "ACTIVE") return new NextResponse("Not found", { status: 404 });
  const footer = `${s.firm.name} · exported by ${s.user.name} · ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC`;
  if (kind === "training-certificate") {
    // Designed certificate with the firm's logo [14 Dec 2026].
    const data = await withTenant(s.firm.id, async (tx) => {
      const c = await tx.trainingCompletion.findUnique({ where: { id } });
      if (!c) return null;
      const u = await tx.user.findUnique({ where: { id: c.userId }, select: { name: true } });
      const firm = await tx.firm.findUniqueOrThrow({ where: { id: s.firm.id }, select: { name: true } });
      const logo = await tx.firmLogo.findUnique({ where: { firmId: s.firm.id } });
      await audit(tx, { firmId: s.firm.id, userId: s.user.id, action: "export", objectType: "TrainingCompletion", objectId: id });
      return { c, name: u?.name ?? c.attestationName, firm: firm.name, logo };
    });
    if (!data) return new NextResponse("Not found", { status: 404 });
    const pdf = await renderCertificate({
      firmName: data.firm, logo: data.logo ? { data: new Uint8Array(data.logo.data), type: data.logo.type } : null,
      name: data.name, module: data.c.moduleTitle, completedAt: data.c.completedAt, score: data.c.score, passMark: PASS_MARK,
      attestation: data.c.attestationText, signedBy: data.c.attestationName, certificateNo: data.c.id.slice(0, 8).toUpperCase(),
      contentVersion: data.c.moduleVersion, footer,
    });
    return new NextResponse(new Uint8Array(pdf), {
      headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="Training-certificate-${data.c.moduleTitle.replace(/[^A-Za-z0-9]+/g, "-")}.pdf"`, "Cache-Control": "private, no-store" },
    });
  }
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
    if (kind === "staff-screening") {
      const r = await tx.staffScreening.findUnique({ where: { id } });
      if (!r || !can(s.user.roles, "approve.compliance")) return null;
      const names = new Map((await tx.user.findMany({ where: { id: { in: [r.userId, r.screenedById, r.reviewedById].filter((x): x is string => !!x) } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
      const firm = await tx.firm.findUniqueOrThrow({ where: { id: s.firm.id }, select: { name: true } });
      await audit(tx, { firmId: s.firm.id, userId: s.user.id, action: "export", objectType: "StaffScreening", objectId: id });
      const lists = (r.listsUsed ?? []) as { name: string; version: string; loadedAt: string }[];
      const matches = r.matches as { listName: string; matchedName: string; score: number; reference: string | null }[];
      const result = r.status === "clear" ? "No match" : r.status === "possible-match" ? "Possible match: to review" : r.status === "cleared" ? "Not the same person (reviewed)" : "Confirmed match";
      return {
        title: "Staff screening result", subtitle: `${names.get(r.userId) ?? ""} · ${firm.name}`, meta: [`Screened ${r.screenedAt.toISOString().slice(0, 16).replace("T", " ")} UTC`],
        sections: [
          { id: "result", heading: "Result", blocks: [{ kv: [["Name", names.get(r.userId) ?? ""], ["Result", result], ["Screened by", r.screenedById ? names.get(r.screenedById) ?? "" : "Automatic check"], ...(r.reviewNote ? [["Review", `${r.reviewNote}${r.reviewedById ? ` (${names.get(r.reviewedById) ?? ""})` : ""}`] as [string, string]] : [])] }] },
          { id: "method", heading: "How names were matched", blocks: [{ kv: [["Fuzzy matching", "Yes"], ["What it allows for", "Accents, punctuation, upper/lower case, word order and small spelling differences"], ["Shown as a possible match from", `${Math.round(MATCH_THRESHOLD * 100)}% similarity`]] }] },
          { id: "lists", heading: "Lists checked", blocks: [lists.length ? { table: { head: ["List", "Version", "Loaded"], rows: lists.map((l) => [l.name, l.version, l.loadedAt]) } } : { p: `${r.listsChecked} list(s); the list names were not recorded for checks made before 11 Dec 2026.` }] },
          { id: "matches", heading: "Matches", blocks: [matches.length ? { table: { head: ["List", "Name on the list", "Similarity", "Reference"], rows: matches.map((m) => [m.listName, m.matchedName, `${Math.round(m.score * 100)}%`, m.reference ?? ""]) } } : { p: "No names on these lists matched." }] },
        ],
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
