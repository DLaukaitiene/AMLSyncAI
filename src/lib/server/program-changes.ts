import "server-only";
import type { Tx } from "./db";
import { upsertTask } from "./cdd";
import { toIsoDate } from "@/lib/rules/dates";

const IGNORED_PROFILE_FIELDS = ["confirmation", "firmClosureDays"];

export interface ProgramChange { key: "risk-assessment" | "country-profile" | "sector"; text: string; href: string }

/**
 * What the AML Program is written from that changed after it was approved [6 Dec 2026].
 * The AML Program never rewrites itself: the firm generates a new version and approves it again.
 */
export async function programChanges(tx: Tx, firmId: string): Promise<ProgramChange[]> {
  const docs = await tx.policyDocument.findMany({ where: { kind: { in: ["policy", "procedure"] }, status: "IN_FORCE", approvalId: { not: null } }, select: { approvalId: true } });
  if (!docs.length) return [];
  const approvals = await tx.approval.findMany({ where: { id: { in: docs.map((d) => d.approvalId!) } }, select: { createdAt: true } });
  if (!approvals.length) return [];
  // The older of the two approvals: anything after it isn't reflected in the whole AML Program.
  const since = approvals.reduce((a, b) => (a.createdAt < b.createdAt ? a : b));
  const out: ProgramChange[] = [];

  const ra = await tx.firmRiskAssessment.findFirst({ where: { status: "IN_FORCE", approvalId: { not: null } }, orderBy: { version: "desc" }, select: { approvalId: true } });
  const raApproval = ra ? await tx.approval.findUnique({ where: { id: ra.approvalId! }, select: { createdAt: true } }) : null;
  if (raApproval && raApproval.createdAt > since.createdAt) out.push({ key: "risk-assessment", text: "A new Business Risk Assessment was approved", href: "/app/firm/risk-assessment" });

  // Re-confirming the profile or adding closure days doesn't change what the AML Program says.
  const profileEdits = await tx.auditEvent.findMany({ where: { firmId, objectType: "CountryProfile", action: "update", at: { gt: since.createdAt } }, select: { fields: true } });
  if (profileEdits.some((e) => e.fields.some((f) => !IGNORED_PROFILE_FIELDS.includes(f)))) out.push({ key: "country-profile", text: "Your Country Profile changed", href: "/app/settings/country-profile" });

  const sectorChange = await tx.auditEvent.findFirst({ where: { firmId, objectType: "Firm", fields: { has: "sectors" }, at: { gt: since.createdAt } }, select: { id: true } });
  if (sectorChange) out.push({ key: "sector", text: "Your sector changed in the Company Profile", href: "/app/settings/firm#company-profile" });
  return out;
}

/** Call after a source of the AML Program changes: if it's now out of date, the review task is due today. */
export async function flagProgramIfChanged(tx: Tx, firmId: string) {
  if (!(await programChanges(tx, firmId)).length) return;
  const policy = await tx.policyDocument.findFirst({ where: { kind: "policy", status: "IN_FORCE" }, select: { id: true } });
  if (!policy) return;
  await upsertTask(tx, { firmId, kind: "policy-review", objectType: "PolicyDocument", objectId: policy.id, dueOn: toIsoDate(new Date()), article: "Art. 9" });
}
