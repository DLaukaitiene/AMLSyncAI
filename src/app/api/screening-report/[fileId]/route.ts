import { NextResponse } from "next/server";
import { getSession } from "@/lib/server/session";
import { withTenant } from "@/lib/server/db";
import { audit } from "@/lib/server/audit";
import { can } from "@/lib/auth/permissions";
import { renderPdf } from "@/lib/docs/pdf";
import type { GeneratedDoc } from "@/lib/docs/model";
import { safeFileName } from "@/lib/files/validate";
import { loadClientFile } from "@/lib/server/cdd";

const RESULT: Record<string, string> = { NO_MATCH: "No match", PENDING: "Possible match, to be decided", FALSE_POSITIVE: "Not the same person", TRUE_MATCH: "Same person (confirmed match)" };

/** Screening evidence for one client file as a PDF: who was checked, against which list, when, and the outcome [17 Dec 2026]. */
export async function GET(_: Request, { params }: { params: Promise<{ fileId: string }> }) {
  const { fileId } = await params;
  const s = await getSession();
  if (!s || s.stage !== "ACTIVE" || !can(s.user.roles, "client.view") || !/^[0-9a-f-]{36}$/i.test(fileId)) return new NextResponse("Not found", { status: 404 });
  const r = await withTenant(s.firm.id, async (tx) => {
    const file = await tx.cddFile.findUnique({ where: { id: fileId }, include: { party: { select: { id: true, displayName: true } } } });
    if (!file) return null;
    const cf = await loadClientFile(tx, s.firm.id, fileId);
    const ids = [...cf.tree.parties.keys()];
    const parties = new Map((await tx.party.findMany({ where: { id: { in: ids } }, select: { id: true, displayName: true } })).map((p) => [p.id, p.displayName]));
    const results = await tx.screeningResult.findMany({ where: { partyId: { in: ids } }, orderBy: { screenedAt: "desc" }, take: 500 });
    const full = await tx.diditSession.findMany({ where: { partyId: { in: ids }, kind: "aml" }, orderBy: { createdAt: "desc" }, take: 50 });
    await audit(tx, { firmId: s.firm.id, userId: s.user.id, action: "export", objectType: "ScreeningReport", objectId: fileId });
    return { file, parties, results, full };
  });
  if (!r) return new NextResponse("Not found", { status: 404 });
  const latest = new Map<string, (typeof r.results)[number]>();
  for (const x of r.results) if (!latest.has(`${x.partyId}:${x.listName}`)) latest.set(`${x.partyId}:${x.listName}`, x);
  const day = (d: Date) => d.toISOString().slice(0, 16).replace("T", " ");
  const doc: GeneratedDoc = {
    title: `Screening report: ${r.file.party.displayName}`,
    subtitle: `${s.firm.name} · client file ${fileId.slice(0, 8)}`,
    meta: [`Exported ${day(new Date())} UTC`],
    sections: [
      { id: "latest", heading: "1. Latest result per person and list", blocks: [
        latest.size ? { table: { head: ["Person or company", "List", "Checked (UTC)", "Result"], rows: [...latest.values()].map((x) => [r.parties.get(x.partyId) ?? "—", `${x.listName.replace(/^Didit AML/, "Full screening")} v${x.listVersion}`, day(x.screenedAt), RESULT[x.decision] ?? x.decision]) } } : { p: "Not screened yet." },
      ] },
      { id: "decisions", heading: "2. Decisions on possible matches", blocks: [
        r.results.some((x) => x.decision === "TRUE_MATCH" || x.decision === "FALSE_POSITIVE")
          ? { table: { head: ["Person or company", "Matched name", "Decision", "Reason"], rows: r.results.filter((x) => x.decision === "TRUE_MATCH" || x.decision === "FALSE_POSITIVE").map((x) => [r.parties.get(x.partyId) ?? "—", (x.matchData as { matchedName?: string } | null)?.matchedName ?? "—", RESULT[x.decision], x.comment ?? ""]) } }
          : { p: "No possible matches needed a decision." },
      ] },
      { id: "full", heading: "3. Full screening (PEP, sanctions, negative news)", blocks: [
        r.full.length ? { table: { head: ["Person or company", "Date (UTC)", "Status"], rows: r.full.map((x) => [r.parties.get(x.partyId ?? "") ?? "—", day(x.createdAt), x.status]) } } : { p: "No full screening was run." },
      ] },
    ],
  };
  const pdf = await renderPdf(doc, { watermark: `${s.firm.name} · exported by ${s.user.name} · ${day(new Date())} UTC · confidential` });
  return new NextResponse(new Uint8Array(pdf), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${safeFileName(`screening-${r.file.party.displayName}-${new Date().toISOString().slice(0, 10)}.pdf`)}"`, "Cache-Control": "private, no-store" },
  });
}
