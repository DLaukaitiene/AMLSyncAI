import "server-only";
import { unzipSync, strToU8, zipSync } from "fflate";
import type { Tx } from "./db";
import { readinessChecks, type ReadinessCheck } from "./readiness";
import { firmSupervisorFile, clientSupervisorFile } from "./supervisor-file";
import { buildRegister, REGISTERS, toCsv, type RegisterId } from "./registers";
import { currentProfile } from "./country-profile";
import { supervisorContact } from "./supervisor-contact";
import { trainedCounts } from "./training";
import { renderPdf } from "@/lib/docs/pdf";
import type { GeneratedDoc } from "@/lib/docs/model";
import { NEEDS_REVIEW_WHERE } from "@/lib/monitoring/rules";
import { safeFileName } from "@/lib/files/validate";
import { toIsoDate } from "@/lib/rules/dates";

/** The period the pack covers. "today" = everything up to now. */
export interface Period { kind: "today" | "12m" | "custom"; from: string | null; to: string }

export function periodOf(q: { period?: string | null; from?: string | null; to?: string | null }): Period {
  const today = toIsoDate(new Date());
  const ok = (x?: string | null) => (x && /^\d{4}-\d{2}-\d{2}$/.test(x) ? x : null);
  if (q.period === "12m") return { kind: "12m", from: toIsoDate(new Date(Date.now() - 365 * 86400000)), to: today };
  if (q.period === "custom" && ok(q.from)) { const to = ok(q.to) ?? today; return { kind: "custom", from: ok(q.from)! <= to ? ok(q.from) : to, to }; }
  return { kind: "today", from: null, to: today };
}
export const periodLabel = (p: Period) => (p.kind === "today" ? `As of ${p.to}` : `${p.from} to ${p.to}`);
export const periodQuery = (p: Period) => (p.kind === "today" ? "period=today" : p.kind === "12m" ? "period=12m" : `period=custom&from=${p.from}&to=${p.to}`);

/** Which column dates a row: "range" registers keep rows inside the period; "upto" ones keep rows that existed by its end. */
const DATE_COL: Record<RegisterId, { col: number; mode: "range" | "upto" }> = {
  clients: { col: 6, mode: "upto" }, risk: { col: 1, mode: "range" }, verifications: { col: 5, mode: "range" }, screening: { col: 8, mode: "range" },
  transactions: { col: 0, mode: "range" }, matters: { col: 4, mode: "upto" }, suspicious: { col: 2, mode: "range" }, training: { col: 4, mode: "upto" }, audit: { col: 0, mode: "range" },
};

export async function registerRows(tx: Tx, id: RegisterId, p: Period) {
  const rows = await buildRegister(tx, id);
  const [head, ...body] = rows;
  const { col, mode } = DATE_COL[id];
  const keep = body.filter((r) => {
    const v = String(r[col] ?? "").slice(0, 10);
    if (!v) return true;
    return v <= p.to && (mode === "upto" || !p.from || v >= p.from);
  });
  return [head, ...keep];
}

/** 00_Summary.pdf: a short, plain overview for the inspector, with the open items listed honestly. */
export async function summaryDoc(tx: Tx, firmId: string, p: Period, by: string, checks: ReadinessCheck[], index: string[]): Promise<GeneratedDoc> {
  const firm = await tx.firm.findUniqueOrThrow({ where: { id: firmId } });
  const { profile } = await currentProfile(tx, firmId);
  const sup = await supervisorContact(tx, firmId);
  const users = new Map((await tx.user.findMany({ select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  const appts = await tx.appointment.findMany({ where: { toDate: null } });
  const who = (fn: string) => { const a = appts.find((x) => x.function === fn); return a ? (a.userId ? users.get(a.userId) ?? "—" : a.name ?? "—") : "Not appointed"; };
  const co = appts.find((a) => a.function === "compliance-officer");
  const ra = await tx.firmRiskAssessment.findFirst({ where: { status: "IN_FORCE" }, orderBy: { version: "desc" } });
  const raApproval = ra?.approvalId ? await tx.approval.findUnique({ where: { id: ra.approvalId } }) : null;
  const raResult = (ra?.result ?? {}) as { overallResidual?: string; groups?: { group: string; inherent: string }[] };
  const program = await tx.policyDocument.findFirst({ where: { kind: "policy", status: "IN_FORCE" }, orderBy: { version: "desc" } });
  const progApproval = program ? await tx.approval.findFirst({ where: { objectId: program.id }, orderBy: { createdAt: "desc" } }) : null;
  const files = await tx.cddFile.findMany({ where: { role: "CLIENT" }, select: { status: true, nextRefreshOn: true, riskAssessments: { select: { final: true }, orderBy: { createdAt: "desc" }, take: 1 } } });
  const count = <T,>(xs: T[], f: (x: T) => string) => Object.entries(xs.reduce<Record<string, number>>((m, x) => { const k = f(x) || "—"; m[k] = (m[k] ?? 0) + 1; return m; }, {}));
  const now = new Date();
  const overdue = files.filter((f) => f.status !== "OPEN" && f.nextRefreshOn && f.nextRefreshOn < now).length;
  const from = p.from ? new Date(p.from) : new Date(0), to = new Date(p.to + "T23:59:59Z");
  const alertsRaised = await tx.screeningResult.count({ where: { screenedAt: { gte: from, lte: to } } });
  const alertsOpen = await tx.screeningResult.count({ where: { decision: "PENDING" } });
  const flagged = await tx.transaction.count({ where: NEEDS_REVIEW_WHERE });
  const t = await trainedCounts(tx, firmId);
  const internal = await tx.case.count({ where: { type: "INTERNAL_SUSPICION", createdAt: { gte: from, lte: to } } });
  const fiuReports = await tx.report.count({ where: { type: "STR", status: "SUBMITTED", submittedAt: { gte: from, lte: to } } });
  const open = checks.filter((c) => c.status !== "OK");
  const today = toIsoDate(now);
  return {
    title: "Inspection pack: summary",
    subtitle: `${firm.name} · ${periodLabel(p)}`,
    meta: [`Generated ${now.toISOString().slice(0, 16).replace("T", " ")} UTC by ${by}`],
    sections: [
      { id: "firm", heading: "1. Firm", blocks: [{ kv: [["Name", firm.name], ["Registration number", firm.billingCompanyCode ?? "—"], ["Address", firm.billingAddress ?? "—"], ["Country", profile.memberState], ["Sector(s)", firm.sectors.join(", ")], ["Supervisor", sup.name ?? "—"], ["Period", periodLabel(p)]] }] },
      { id: "gov", heading: "2. Governance", blocks: [{ kv: [["Compliance Officer", who("compliance-officer")], ["Compliance Manager", who("responsible-manager")], ["Supervisor told about the Compliance Officer", co?.notifiedAt ? toIsoDate(co.notifiedAt) : co?.needsNotice ? "Not recorded" : "Not needed"]] }] },
      { id: "ra", heading: "3. Business Risk Assessment", blocks: ra ? [{ kv: [["Version", String(ra.version)], ["Approved", raApproval ? toIsoDate(raApproval.createdAt) : "—"], ["Next review", raApproval ? toIsoDate(new Date(raApproval.createdAt.getTime() + 365 * 86400000)) : "—"], ["Overall risk after controls", raResult.overallResidual ?? "—"]] }, ...(raResult.groups?.length ? [{ table: { head: ["Area", "Risk"], rows: raResult.groups.map((g) => [g.group, g.inherent]) } }] : [])] : [{ p: "Not approved yet." }] },
      { id: "program", heading: "4. AML Program", blocks: [program ? { kv: [["Version", String(program.version)], ["Approved", progApproval ? toIsoDate(progApproval.createdAt) : "—"], ["Approved by", progApproval ? users.get(progApproval.userId) ?? "—" : "—"]] } : { p: "Not approved yet." }] },
      { id: "clients", heading: "5. Clients", blocks: [{ kv: [["Clients", String(files.length)], ["Reviews overdue", String(overdue)]] }, { table: { head: ["Status", "Clients"], rows: count(files, (f) => f.status).map(([k, v]) => [k, String(v)]) } }, { table: { head: ["Risk level", "Clients"], rows: count(files, (f) => String(f.riskAssessments[0]?.final ?? "Not assessed")).map(([k, v]) => [k, String(v)]) } }] },
      { id: "screening", heading: "6. Screening and transactions", blocks: [{ kv: [["Possible matches raised in the period", String(alertsRaised)], ["Possible matches still open", String(alertsOpen)], ["Flagged transactions not yet assessed", String(flagged)]] }] },
      { id: "training", heading: "7. Training", blocks: [{ kv: [["Staff fully trained", t.total ? `${t.fully} of ${t.total} (${Math.round((t.fully / t.total) * 100)}%)` : "No staff"]] }] },
      { id: "reporting", heading: "8. Reporting (counts only)", blocks: [{ kv: [["Internal suspicion reports in the period", String(internal)], ["Reports sent to the FIU in the period", String(fiuReports)]] }, { p: "The content of suspicion reports is never included in this pack." }] },
      { id: "open", heading: "9. Open items", blocks: [open.length ? { table: { head: ["Item", "Finding", "Found on"], rows: open.map((c) => [c.label, c.finding, today]) } } : { p: "None: every readiness check passed." }] },
      { id: "index", heading: "10. Contents of this pack", blocks: [{ list: index }] },
    ],
  };
}

/** Builds the ZIP: summary, firm documents, registers for the period and every client's file. */
export async function buildPack(tx: Tx, firmId: string, p: Period, by: string, watermark: string): Promise<Uint8Array> {
  const files: Record<string, Uint8Array> = {};
  const firmZip = unzipSync((await firmSupervisorFile(tx, firmId, watermark)).zip);
  const rename: [RegExp, (m: RegExpMatchArray) => string][] = [
    [/^risk-assessment-v(\d+)\.pdf$/, (m) => `Business_Risk_Assessment_v${m[1]}.pdf`],
    [/^policy-v(\d+)\.pdf$/, (m) => `AML_Program_v${m[1]}.pdf`],
    [/^firm-summary\.pdf$/, () => "Roles_duties_training_staff_checks_outsourcing.pdf"],
    [/^country-profile-current\.json$/, () => "Country_profile.json"],
  ];
  for (const [n, b] of Object.entries(firmZip)) { const r = rename.find(([re]) => re.test(n)); files[`01_Firm/${r ? r[1](n.match(r[0])!) : n}`] = b; }
  for (const reg of REGISTERS) files[`02_Registers/${reg.title.replace(/\s+/g, "_")}.csv`] = strToU8("﻿" + toCsv(await registerRows(tx, reg.id, p)));
  const clients = await tx.cddFile.findMany({ where: { role: "CLIENT", createdAt: { lte: new Date(p.to + "T23:59:59Z") } }, include: { party: { select: { displayName: true } } }, orderBy: { createdAt: "asc" } });
  for (const f of clients) {
    const dir = `03_Clients/${safeFileName(f.party.displayName).slice(0, 60)}_${f.id.slice(0, 8)}`;
    for (const [n, b] of Object.entries(unzipSync((await clientSupervisorFile(tx, firmId, f.id, watermark)).zip))) files[`${dir}/${n}`] = b;
  }
  const index = ["00_Summary.pdf", ...Object.keys(files).filter((k) => !k.startsWith("03_Clients/")), `03_Clients/: ${clients.length} client folder${clients.length === 1 ? "" : "s"}`];
  files["00_Summary.pdf"] = await renderPdf(await summaryDoc(tx, firmId, p, by, await readinessChecks(tx, firmId), index), { watermark });
  return zipSync(files, { level: 0 });
}
