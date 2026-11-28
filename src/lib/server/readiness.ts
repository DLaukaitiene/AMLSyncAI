import "server-only";
import type { Tx } from "./db";
import { currentProfile } from "./country-profile";
import { trainedCounts } from "./training";
import { isOnePersonFirm } from "./governance";
import { PACK_VERSION } from "@/lib/country-pack";
import { NEEDS_REVIEW_WHERE } from "@/lib/monitoring/rules";

export type ReadinessStatus = "OK" | "WARN" | "FAIL";
export interface ReadinessCheck { key: string; label: string; status: ReadinessStatus; finding: string; why: string; fixUrl: string; count?: number }

const day = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

/**
 * Inspection readiness from live data: what a supervisor is likely to ask for, and whether it's in order.
 * Used on the Inspection pack page, the dashboard card and in the summary PDF ("Open items").
 */
export async function readinessChecks(tx: Tx, firmId: string): Promise<ReadinessCheck[]> {
  const now = new Date(), yearAgo = new Date(Date.now() - 365 * 86400000);
  const out: ReadinessCheck[] = [];
  const add = (c: ReadinessCheck) => out.push(c);

  const ra = await tx.firmRiskAssessment.findFirst({ where: { status: "IN_FORCE" }, orderBy: { version: "desc" }, select: { approvalId: true, version: true } });
  const raApproval = ra?.approvalId ? await tx.approval.findUnique({ where: { id: ra.approvalId }, select: { createdAt: true } }) : null;
  const raPending = await tx.firmRiskAssessment.count({ where: { status: { in: ["DRAFT", "PENDING_APPROVAL"] } } });
  add({ key: "bra", label: "Business Risk Assessment", fixUrl: "/app/firm/risk-assessment", why: "Your supervisor first checks that you know your own risks and that management approved the assessment in the last year.",
    ...(!ra ? { status: "FAIL" as const, finding: raPending ? "Started, not approved yet" : "Not done yet" }
      : raApproval && raApproval.createdAt < yearAgo ? { status: "WARN" as const, finding: `Approved ${day(raApproval.createdAt)}: the yearly review is due` }
      : { status: "OK" as const, finding: `Version ${ra.version} approved${raApproval ? ` ${day(raApproval.createdAt)}` : ""}` }) });

  const program = await tx.policyDocument.findFirst({ where: { kind: "policy", status: "IN_FORCE" }, orderBy: { version: "desc" } });
  const draft = await tx.policyDocument.findFirst({ where: { kind: "policy", status: "DRAFT" }, orderBy: { version: "desc" } });
  add({ key: "program", label: "AML Program", fixUrl: "/app/firm/policies", why: "Your written rules must be approved by management and followed by everyone.",
    ...(!program ? { status: "FAIL" as const, finding: draft ? `Version ${draft.version} waiting for approval` : "Not written yet" }
      : draft ? { status: "WARN" as const, finding: `Version ${draft.version} waiting for approval (version ${program.version} in force)` }
      : { status: "OK" as const, finding: `Version ${program.version} in force` }) });

  const co = await tx.appointment.findFirst({ where: { function: "compliance-officer", toDate: null } });
  add({ key: "co", label: "Compliance Officer", fixUrl: "/app/firm/governance", why: "A named Compliance Officer must be appointed and your supervisor told who it is.",
    ...(!co ? { status: "FAIL" as const, finding: "Not appointed" } : co.needsNotice && !co.notifiedAt ? { status: "WARN" as const, finding: "Supervisor notification not recorded" } : { status: "OK" as const, finding: "Appointed" }) });

  const t = await trainedCounts(tx, firmId);
  add({ key: "training", label: "Staff training", fixUrl: "/app/team/training", count: t.total - t.fully, why: "Everyone who works with clients must be trained when they join and every year.",
    ...(t.total === 0 ? { status: "OK" as const, finding: "No staff to train" } : t.fully === t.total ? { status: "OK" as const, finding: `All ${t.total} trained` } : { status: "WARN" as const, finding: `${t.total - t.fully} of ${t.total} staff overdue` }) });

  if (!(await isOnePersonFirm(tx, firmId))) {
    const staff = await tx.user.findMany({ where: { deactivatedAt: null, external: false }, select: { id: true } });
    const declared = new Set((await tx.integrityDeclaration.findMany({ where: { declaredAt: { gte: yearAgo } }, select: { userId: true } })).map((x) => x.userId));
    const missing = staff.filter((u) => !declared.has(u.id)).length;
    add({ key: "integrity", label: "Staff integrity checks", fixUrl: "/app/firm/integrity", count: missing, why: "Staff in AML roles declare their integrity and conflicts every year.",
      ...(missing ? { status: "WARN" as const, finding: `${missing} staff member${missing === 1 ? "" : "s"} not assessed` } : { status: "OK" as const, finding: "All assessed" }) });
  }

  const files = await tx.cddFile.findMany({ where: { role: "CLIENT", status: { notIn: ["REFUSED", "TERMINATED"] } }, select: { status: true, nextRefreshOn: true } });
  const accepted = files.filter((f) => f.status !== "OPEN");
  const current = accepted.filter((f) => !(f.nextRefreshOn && f.nextRefreshOn < now)).length;
  const inProgress = files.length - accepted.length;
  const pct = files.length ? Math.round((current / files.length) * 100) : 100;
  add({ key: "clients", label: "Clients with complete, current checks", fixUrl: "/app/clients?status=open", count: files.length - current, why: "Every client must be fully checked before you work for them, and kept up to date.",
    ...(files.length === 0 ? { status: "OK" as const, finding: "No clients yet" } : pct === 100 ? { status: "OK" as const, finding: `All ${files.length} up to date` } : { status: "WARN" as const, finding: `${pct}% up to date${inProgress ? ` (${inProgress} in progress)` : ""}` }) });

  const overdue = accepted.filter((f) => f.nextRefreshOn && f.nextRefreshOn < now).length;
  add({ key: "reviews", label: "Client reviews", fixUrl: "/app/clients?status=overdue", count: overdue, why: "Client information must be refreshed on time: yearly for high-risk clients.",
    ...(overdue ? { status: "FAIL" as const, finding: `${overdue} overdue` } : { status: "OK" as const, finding: "None overdue" }) });

  const alerts = (await tx.screeningResult.count({ where: { decision: "PENDING" } })) + (await tx.transaction.count({ where: NEEDS_REVIEW_WHERE }));
  add({ key: "alerts", label: "Open screening and payment alerts", fixUrl: "/app/monitoring-alerts", count: alerts, why: "Possible sanctions matches and flagged payments need a decision with a reason.",
    ...(alerts ? { status: "WARN" as const, finding: `${alerts} unresolved` } : { status: "OK" as const, finding: "None open" }) });

  const lateReports = await tx.task.count({ where: { status: "OPEN", objectType: "Case", dueOn: { lt: now } } });
  add({ key: "reports", label: "Internal reports past their deadline", fixUrl: "/app/cases", count: lateReports, why: "Suspicions must be assessed and, if needed, reported to the FIU on time.",
    ...(lateReports ? { status: "FAIL" as const, finding: `${lateReports} past the deadline` } : { status: "OK" as const, finding: "None late" }) });

  const { saved, profile } = await currentProfile(tx, firmId);
  const confirmed = !!saved.confirmation && saved.confirmation.packVersion === (PACK_VERSION[profile.memberState] ?? 1);
  add({ key: "country", label: "Country profile", fixUrl: "/app/settings/country-profile", why: "Your reports, deadlines and cash limits follow your country's details.",
    ...(confirmed ? { status: "OK" as const, finding: `Confirmed by ${saved.confirmation!.byName}` } : { status: "WARN" as const, finding: "Not confirmed yet" }) });
  return out;
}
