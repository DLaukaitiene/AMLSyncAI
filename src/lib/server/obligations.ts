import "server-only";
import { readinessChecks } from "./readiness";
import { programChanges } from "./program-changes";
import { bwraChanges } from "./bwra-drift";
import { NEEDS_REVIEW_WHERE } from "@/lib/monitoring/rules";
import type { Tx } from "./db";
import { currentProfile } from "./country-profile";
import { isOnePersonFirm } from "./governance";
import { setupChecklist, type CountryProfile } from "@/lib/rules/country-profile";
import { supervisorContact } from "./supervisor-contact";
import { countdown, reportDeadline, shortName } from "./outgoing";
import { resolveDuties, type Holder } from "@/lib/firm/responsibilities";
import { evaluateObligations, type ObligationInput } from "@/lib/obligations/evaluate";
import type { ObligationId } from "@/lib/obligations/catalog";

const DAY = 86_400_000;

/** Gathers what the obligations dashboard needs. Case data only for people who may see cases. */
/** Reports to send, the earliest deadline and open requests from authorities (Compliance Officer view only). */
async function reportingDetail(tx: Tx, firmId: string, profile: CountryProfile, see: boolean) {
  if (!see) return { reportDrafts: 0, openRequests: 0, nextReportDueDays: undefined, fiuName: shortName(profile.fiu?.name) ?? undefined };
  const drafts = await tx.report.findMany({ where: { status: "DRAFT" }, select: { type: true, createdAt: true } });
  const co = drafts.some((d) => d.type === "SUPERVISOR_NOTICE") ? (await supervisorContact(tx, firmId)).coChangeDays : null;
  const dues = drafts.map((d) => reportDeadline(d.type, d.createdAt, profile, co).dueOn);
  const dated = dues.filter((d): d is string => !!d).map((d) => countdown(d).days);
  return {
    reportDrafts: drafts.length,
    openRequests: await tx.case.count({ where: { type: "FIU_REQUEST", status: "open" } }),
    nextReportDueDays: !drafts.length ? undefined : dues.some((d) => d === null) ? null : Math.min(...dated),
    fiuName: shortName(profile.fiu?.name) ?? undefined,
  };
}

export async function obligationInput(tx: Tx, firmId: string, opts: { seeCases: boolean }): Promise<ObligationInput & { sectors: string[]; staff: { id: string; name: string }[] }> {
  const now = new Date();
  const today = new Date(now.toISOString().slice(0, 10));
  const in30 = new Date(now.getTime() + 30 * DAY);
  const yearAgo = new Date(now.getTime() - 365 * DAY);
  const firm = await tx.firm.findUniqueOrThrow({ where: { id: firmId }, select: { sectors: true, responsibilities: true } });
  const users = await tx.user.findMany({ where: { deactivatedAt: null }, select: { id: true, name: true, external: true, emailVerifiedAt: true, passwordHash: true } });
  // Training duties count only people who have set up their login [29 Dec 2026].
  const staff = users.filter((u) => !u.external && u.emailVerifiedAt && u.passwordHash);
  const name = new Map(users.map((u) => [u.id, u.name]));
  const appts = await tx.appointment.findMany({ where: { toDate: null } });
  const appointed = (fn: string) => { const a = appts.find((x) => x.function === fn); return a ? (a.userId ? name.get(a.userId) : null) ?? (a.name ? `${a.name} (invited)` : null) : null; };
  const resp = (firm.responsibilities ?? {}) as Record<string, unknown>;
  const holderOf = (fn: string): Holder | null => { const a = appts.find((x) => x.function === fn); return a ? { userId: a.userId, name: (a.userId ? name.get(a.userId) : null) ?? a.name ?? "—" } : null; };
  const { profile } = await currentProfile(tx, firmId);
  const openTaskOverdue = (kinds: string[]) => tx.task.count({ where: { status: "OPEN", kind: { in: kinds }, dueOn: { lt: today } } });

  const files = await tx.cddFile.findMany({
    where: { role: "CLIENT", status: { notIn: ["REFUSED", "TERMINATED"] } },
    select: { id: true, status: true, createdAt: true, nextRefreshOn: true, party: { select: { details: true } }, riskAssessments: { orderBy: { createdAt: "desc" }, take: 1, select: { final: true } } },
  });
  const accepted = files.filter((f) => f.status !== "OPEN");
  const approvals = new Set((await tx.approval.findMany({ where: { objectType: { in: ["CddFile:edd", "CddFile:pep"] } }, select: { objectId: true, objectType: true } })).map((a) => `${a.objectType}:${a.objectId}`));
  const high = files.filter((f) => f.riskAssessments[0]?.final === "HIGH");
  const awaiting = files.filter((f) => (f.riskAssessments[0]?.final === "HIGH" && !approvals.has(`CddFile:edd:${f.id}`)) || (!!(f.party.details as { isPep?: boolean }).isPep && !approvals.has(`CddFile:pep:${f.id}`))).length;

  const trained = new Set([
    ...(await tx.trainingAssignment.findMany({ where: { completedAt: { gte: yearAgo } }, select: { userId: true } })).map((x) => x.userId),
    ...(await tx.externalTraining.findMany({ where: { date: { gte: yearAgo } }, select: { attendeeIds: true } })).flatMap((x) => x.attendeeIds),
  ]);
  // Declarations are a to-do only once made: the Compliance Officer reviews each new one [14 Dec 2026].
  const declarationsToReview = await tx.integrityDeclaration.count({ where: { reviewedAt: null } });
  const onePerson = await isOnePersonFirm(tx, firmId);
  const staffUnknown = (await tx.firm.findUniqueOrThrow({ where: { id: firmId }, select: { size: true } })).size == null;
  const wb = onePerson ? [] : await tx.whistleblowingReport.findMany({ where: { status: "received" }, select: { createdAt: true } });

  return {
    sectors: firm.sectors,
    staff: staff.map((u) => ({ id: u.id, name: u.name })),
    onePerson,
    ...(await (async () => { const f = await tx.firm.findUniqueOrThrow({ where: { id: firmId }, select: { sectors: true } }); return { firmSectorsMissing: f.sectors.length === 0, firmProfileComplete: f.sectors.length > 0 && staffUnknown === false }; })()),
    staffUnknown,
    complianceOfficer: appointed("compliance-officer"),
    responsibleManager: appointed("compliance-manager"),
    rolesNotAccepted: appts.filter((a) => !a.acceptedAt).map((a) => (a.function === "compliance-officer" ? "Compliance Officer" : "Compliance Manager")),
    unassignedDuties: resolveDuties(resp, { "compliance-manager": holderOf("compliance-manager"), "compliance-officer": holderOf("compliance-officer") }, name).filter((d) => d.source === "none").length,
    riskAssessmentInForce: (await tx.firmRiskAssessment.count({ where: { status: "IN_FORCE" } })) > 0,
    riskAssessmentDraft: (await tx.firmRiskAssessment.count({ where: { status: "PENDING_APPROVAL" } })) > 0,
    policyDraft: (await tx.policyDocument.count({ where: { kind: "policy", status: "DRAFT" } })) > 0,
    riskAssessmentReviewOverdue: (await openTaskOverdue(["risk-assessment-review"])) > 0,
    policyInForce: (await tx.policyDocument.count({ where: { kind: "policy", status: "IN_FORCE" } })) > 0,
    policyReviewOverdue: (await openTaskOverdue(["policy-review"])) > 0,
    policyChanges: (await programChanges(tx, firmId)).map((c) => c.text),
    riskAssessmentChanges: ((await bwraChanges(tx, firmId))?.items ?? []).map((x) => x.text.split(". ")[0].replace(/\.$/, "")),
    countryProfileMissing: setupChecklist(profile).filter((c) => c.status === "required-missing").length,
    clientsTotal: files.length,
    clientsInProgress: files.filter((f) => f.status === "OPEN").length,
    clientsStale: files.filter((f) => f.status === "OPEN" && f.createdAt < new Date(now.getTime() - 30 * DAY)).length,
    openAlerts: (await tx.screeningResult.count({ where: { decision: "PENDING" } })) + (await tx.staffScreening.count({ where: { status: "possible-match" } })),
    highRiskOrPepAwaitingApproval: awaiting,
    highRiskTotal: high.length,
    deals: await tx.deal.count(),
    flaggedTransactions: await tx.transaction.count({ where: NEEDS_REVIEW_WHERE }),
    overdueReviews: accepted.filter((f) => f.nextRefreshOn && f.nextRefreshOn < now).length,
    reviewsDue30: accepted.filter((f) => f.nextRefreshOn && f.nextRefreshOn >= now && f.nextRefreshOn <= in30).length,
    internalReportsOpen: opts.seeCases ? await tx.case.count({ where: { type: "INTERNAL_SUSPICION", status: "open" } }) : 0,
    ...(await reportingDetail(tx, firmId, profile, opts.seeCases)),
    reportingOverdue: opts.seeCases ? await openTaskOverdue(["fiu-request", "discrepancy-report", "threshold-report", "cash-report"]) : 0,
    // Same modules as each person's My Training: active colleagues, open modules past their due date [14 Dec 2026].
    ...(await (async () => {
      const ids = new Set(staff.map((u) => u.id));
      const late = (await tx.trainingAssignment.findMany({ where: { completedAt: null, moduleKey: { not: null }, dueOn: { lt: now } }, select: { userId: true } })).filter((a) => ids.has(a.userId));
      return { trainingOverdue: late.length, trainingOverduePeople: new Set(late.map((a) => a.userId)).size };
    })()),
    staffWithoutTraining: staff.filter((u) => !trained.has(u.id)).length,
    declarationsToReview: onePerson ? 0 : declarationsToReview,
    staffScreeningOpen: onePerson ? 0 : (await tx.staffScreening.count({ where: { status: "possible-match" } })), // screening itself runs automatically
    whistleblowingUnacknowledged: wb.length,
    whistleblowingLate: wb.filter((w) => w.createdAt < new Date(now.getTime() - 7 * DAY)).length,
    retentionDue: await tx.cddFile.count({ where: { retentionUntil: { lt: today }, OR: [{ legalHoldUntil: null }, { legalHoldUntil: { lt: today } }] } }),
  };
}

/** Inspection readiness gaps, folded into the obligation they belong to [11 Dec 2026]. */
const READINESS_TO_OBLIGATION: Record<string, ObligationId> = {
  bra: "risk-assessment", program: "policies", co: "compliance-officer", training: "training", integrity: "staff-integrity",
  clients: "client-checks", reviews: "reviews", alerts: "screening", reports: "reporting",
};

export async function firmObligations(tx: Tx, firmId: string, opts: { seeCases: boolean }) {
  const input = await obligationInput(tx, firmId, opts);
  const statuses = evaluateObligations(input);
  // An obligation that looks in order but has an inspection gap (e.g. supervisor not informed) shows that gap.
  for (const c of await readinessChecks(tx, firmId)) {
    const id = READINESS_TO_OBLIGATION[c.key];
    const st = id && statuses.find((x) => x.id === id);
    if (!st || c.status === "OK" || st.state !== "done") continue;
    st.state = c.status === "FAIL" ? "overdue" : "todo";
    st.detail = `${st.detail}\n${c.finding}`;
    st.fix = { href: c.fixUrl, label: "Fix" };
  }
  return { input, statuses };
}
