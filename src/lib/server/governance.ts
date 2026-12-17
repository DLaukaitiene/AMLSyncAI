import "server-only";
import { BUILT_IN_TRAINING } from "@/lib/training/built-in";
import type { Prisma } from "@prisma/client";
import type { Tx } from "./db";
import { audit } from "./audit";
import { currentProfile } from "./country-profile";
import { encryptField } from "./crypto";
import { appUrl, sendEmail, notify } from "./email";
import { upsertTask, closeTasks } from "./cdd";
import { annualReportDoc, type AnnualStats } from "@/lib/firm/annual-report";
import { EU_CORE_VERSION } from "@/lib/rules/eu-core";
import { addCalendarDays, addYears, toIsoDate } from "@/lib/rules/dates";
import { professionOf, resolvePack } from "@/lib/country-pack";
import { addWorkingDays } from "@/lib/rules/dates";
import { workingCalendar } from "@/lib/rules/country-profile";
import { dutySetting } from "@/lib/firm/responsibilities";

type Ctx = { firmId: string; userId: string };

/**
 * One-person firm: decided by the firm's own answer to "Number of staff" in its Company Profile
 * (the Company Profile in Settings), not by how many people use the app [27 Nov 2026].
 */
export async function isOnePersonFirm(tx: Tx, firmId: string): Promise<boolean> {
  return (await tx.firm.findUniqueOrThrow({ where: { id: firmId }, select: { size: true } })).size === 1;
}

// ---------------------------------------------------------------------------
// Appointments (Art. 11). Removing the compliance officer → supervisor notice draft.
// ---------------------------------------------------------------------------

const FN_ROLE = { "compliance-officer": "COMPLIANCE_OFFICER", "compliance-manager": "COMPLIANCE_MANAGER" } as const;

/**
 * Removes a function's role from people who held the function before and no longer do
 * (an invited successor triggers this when they accept). Nobody is left with no role: Staff remains.
 */
export async function dropRoleFromFormerHolders(tx: Tx, ctx: { firmId: string; userId: string | null }, fn: "compliance-manager" | "compliance-officer") {
  const role = FN_ROLE[fn];
  const current = await tx.appointment.findFirst({ where: { function: fn, toDate: null }, select: { userId: true } });
  if (!current?.userId) return;
  const former = await tx.appointment.findMany({ where: { function: fn, toDate: { not: null }, userId: { not: null } }, select: { userId: true } });
  for (const id of new Set(former.map((a) => a.userId!).filter((id) => id !== current.userId))) {
    const u = await tx.user.findUnique({ where: { id }, select: { roles: true } });
    if (!u?.roles.includes(role)) continue;
    const rest = u.roles.filter((r) => r !== role);
    await tx.user.update({ where: { id }, data: { roles: rest.length ? rest : ["STAFF"] } });
    await audit(tx, { firmId: ctx.firmId, userId: ctx.userId, action: "update", objectType: "User", objectId: id, fields: [`role-removed:${role}`] });
  }
}

/** Who is appointed: a user of the app, or a person just invited who hasn't accepted yet. */
export type AppointTarget = { userId: string } | { invited: { name: string; email: string } };

export async function appoint(tx: Tx, ctx: Ctx, fn: "compliance-manager" | "compliance-officer", target: string | AppointTarget, reason: string) {
  const t: AppointTarget = typeof target === "string" ? { userId: target } : target;
  const today = toIsoDate(new Date());
  let person: { userId: string | null; name: string; email: string | null };
  if ("userId" in t) {
    const user = await tx.user.findUniqueOrThrow({ where: { id: t.userId } });
    if (user.deactivatedAt) throw new Error("This user has left the firm.");
    if (user.external) throw new Error("External users can't hold this function (Art. 18: these tasks can't be outsourced).");
    const role = FN_ROLE[fn];
    if (!user.roles.includes(role)) await tx.user.update({ where: { id: t.userId }, data: { roles: [...user.roles, role] } });
    person = { userId: user.id, name: user.name, email: null };
  } else {
    person = { userId: null, name: t.invited.name, email: t.invited.email };
  }
  const current = await tx.appointment.findFirst({ where: { function: fn, toDate: null } });
  if (current && (person.userId ? current.userId === person.userId : current.email === person.email)) return { noticeId: null, appointmentId: current.id };
  let noticeId: string | null = null;
  if (current) {
    await tx.appointment.update({ where: { id: current.id }, data: { toDate: new Date(today), reason } });
    if (fn === "compliance-officer") {
      const prevName = current.userId ? (await tx.user.findUniqueOrThrow({ where: { id: current.userId } })).name : current.name ?? "—";
      const { version } = await currentProfile(tx, ctx.firmId);
      const firm = await tx.firm.findUniqueOrThrow({ where: { id: ctx.firmId } });
      const r = await tx.report.create({
        data: {
          firmId: ctx.firmId, type: "SUPERVISOR_NOTICE", format: "text", euCoreVersion: EU_CORE_VERSION, countryProfileVersion: version,
          contentEnc: encryptField(ctx.firmId, JSON.stringify({
            subject: "Removal of the compliance officer (AMLR Art. 11)", firm: firm.name, removedOfficer: prevName, removedOn: today,
            reasons: reason, newOfficer: person.name, newOfficerFrom: today,
          })),
        },
      });
      noticeId = r.id;
    }
  }
  // Appointing yourself counts as accepting, once your integrity declaration is made (not needed in a one-person firm) [11 Dec 2026].
  const selfAccepted = !!person.userId && person.userId === ctx.userId && ((await isOnePersonFirm(tx, ctx.firmId)) || (await tx.integrityDeclaration.count({ where: { userId: person.userId, declaredAt: { gte: new Date(Date.now() - 30 * 86_400_000) } } })) > 0);
  const a = await tx.appointment.create({ data: { firmId: ctx.firmId, function: fn, userId: person.userId, name: person.userId ? null : person.name, email: person.email, fromDate: new Date(today), needsNotice: true, acceptedAt: selfAccepted ? new Date() : null } });
  // The person replaced loses the access that came with the function, once the new holder is on the app [6 Dec 2026].
  if (current && person.userId) await dropRoleFromFormerHolders(tx, ctx, fn);
  await audit(tx, { firmId: ctx.firmId, userId: ctx.userId, action: "create", objectType: "Appointment", objectId: a.id, fields: ["function", person.userId ? "userId" : "email"] });
  if (fn === "compliance-officer") {
    // Country Pack deadline for telling the supervisor (e.g. 7 working days in Lithuania) → Compliance Calendar task.
    const { profile } = await currentProfile(tx, ctx.firmId);
    const firm = await tx.firm.findUniqueOrThrow({ where: { id: ctx.firmId }, select: { profession: true, sectors: true } });
    const days = resolvePack(profile.memberState, professionOf(firm), today).get<number>("coChangeDays").current?.value;
    if (days) await upsertTask(tx, { firmId: ctx.firmId, kind: "co-change-notice", objectType: "Appointment", objectId: a.id, dueOn: addWorkingDays(today, days, workingCalendar(profile)) });
  }
  await syncAppointmentTasks(tx, ctx.firmId);
  return { noticeId, appointmentId: a.id };
}

export const APPOINTMENT_TASK = { "compliance-officer": "appoint-compliance-officer", "compliance-manager": "appoint-compliance-manager" } as const;

/**
 * Compliance Calendar task for each function nobody holds [6 Dec 2026]: no current appointment,
 * or the appointed user has left the firm. Closed once someone is appointed. Idempotent: the
 * daily job, sign-up, appointing and removing a user all call it; an open task keeps its due date.
 */
export async function syncAppointmentTasks(tx: Tx, firmId: string) {
  const appts = await tx.appointment.findMany({ where: { toDate: null } });
  const left = new Set((await tx.user.findMany({ where: { deactivatedAt: { not: null } }, select: { id: true } })).map((u) => u.id));
  for (const [fn, kind] of Object.entries(APPOINTMENT_TASK)) {
    const held = appts.some((a) => a.function === fn && (!a.userId || !left.has(a.userId)));
    if (held) { await closeTasks(tx, firmId, kind); continue; }
    const open = await tx.task.findFirst({ where: { kind, objectId: firmId, status: "OPEN" }, select: { id: true } });
    if (!open) await upsertTask(tx, { firmId, kind, objectType: "Firm", objectId: firmId, dueOn: addCalendarDays(toIsoDate(new Date()), 7), article: "Art. 11" });
  }
}

/** Name to show for an appointment: the user's name, or the invited person's name. */
export function appointeeName(a: { userId: string | null; name: string | null }, users: Map<string, string>): string {
  return (a.userId ? users.get(a.userId) : null) ?? (a.name ? `${a.name} (invited)` : "—");
}

export async function ensureAppointments(tx: Tx, firmId: string) {
  for (const [fn, roles] of [["compliance-manager", ["COMPLIANCE_MANAGER", "OWNER"]], ["compliance-officer", ["COMPLIANCE_OFFICER"]]] as const) {
    if (await tx.appointment.count({ where: { function: fn } })) continue;
    const u = await tx.user.findFirst({ where: { roles: { hasSome: [...roles] }, deactivatedAt: null }, orderBy: { createdAt: "asc" } });
    if (u) await tx.appointment.create({ data: { firmId, function: fn, userId: u.id, fromDate: u.createdAt, acceptedAt: new Date() } });
  }
}

// ---------------------------------------------------------------------------
// Annual compliance report
// ---------------------------------------------------------------------------

export async function collectAnnualStats(tx: Tx, firmId: string): Promise<AnnualStats> {
  const to = toIsoDate(new Date());
  const from = addYears(to, -1);
  const since = new Date(from);
  const firm = await tx.firm.findUniqueOrThrow({ where: { id: firmId } });
  const users = await tx.user.findMany({ where: { deactivatedAt: null } });
  const name = (fn: string) => tx.appointment.findFirst({ where: { function: fn, toDate: null } }).then((a) => users.find((u) => u.id === a?.userId)?.name ?? a?.name ?? "—");
  const files = await tx.cddFile.findMany({ where: { role: "CLIENT" }, include: { riskAssessments: { orderBy: { createdAt: "desc" }, take: 1 }, party: true } });
  const active = files.filter((f) => ["COMPLETE", "SDD", "EDD"].includes(f.status));
  const byRisk: Record<string, number> = {};
  for (const f of active) byRisk[f.riskAssessments[0]?.final ?? "—"] = (byRisk[f.riskAssessments[0]?.final ?? "—"] ?? 0) + 1;
  const cases = await tx.case.findMany({ where: { createdAt: { gte: since } } });
  const ra = await tx.firmRiskAssessment.findFirst({ where: { status: "IN_FORCE" }, orderBy: { version: "desc" } });
  const raApproval = ra?.approvalId ? await tx.approval.findUnique({ where: { id: ra.approvalId } }) : null;
  const pol = await tx.policyDocument.findFirst({ where: { kind: "policy", status: "IN_FORCE" }, orderBy: { version: "desc" }, include: { acknowledgements: true } });
  const polApproval = pol?.approvalId ? await tx.approval.findUnique({ where: { id: pol.approvalId } }) : null;
  return {
    period: { from, to },
    firm: { name: firm.name, sectors: firm.sectors },
    officers: { manager: await name("compliance-manager"), officer: await name("compliance-officer") },
    clients: {
      active: active.length, byRisk,
      accepted: files.filter((f) => f.decidedAt && f.decidedAt >= since && ["COMPLETE", "SDD", "EDD"].includes(f.status)).length,
      refused: files.filter((f) => f.status === "REFUSED" && f.decidedAt && f.decidedAt >= since).length,
      terminated: files.filter((f) => f.status === "TERMINATED" && f.decidedAt && f.decidedAt >= since).length,
      pep: active.filter((f) => (f.party.details as { isPep?: boolean }).isPep).length,
    },
    overdueRefreshes: await tx.task.count({ where: { kind: "refresh", status: "OPEN", dueOn: { lt: new Date(to) } } }),
    screening: {
      checks: await tx.screeningResult.count({ where: { screenedAt: { gte: since } } }),
      hits: await tx.screeningResult.count({ where: { screenedAt: { gte: since }, decision: { in: ["PENDING", "TRUE_MATCH", "FALSE_POSITIVE"] } } }),
      trueMatches: await tx.screeningResult.count({ where: { screenedAt: { gte: since }, decision: "TRUE_MATCH" } }),
    },
    cases: {
      internalReports: cases.filter((c) => c.type === "INTERNAL_SUSPICION").length,
      strFiled: await tx.report.count({ where: { type: "STR", status: "SUBMITTED", submittedAt: { gte: since } } }),
      noReport: cases.filter((c) => c.type === "INTERNAL_SUSPICION" && (c.decision === "no-report" || c.decision === "privilege")).length,
      fiuRequests: cases.filter((c) => c.type === "FIU_REQUEST").length,
      discrepancies: cases.filter((c) => c.type === "DISCREPANCY").length,
      sanctionsHits: cases.filter((c) => c.type === "SANCTIONS_HIT").length,
    },
    thresholdReports: await tx.report.count({ where: { type: "THRESHOLD", createdAt: { gte: since } } }),
    training: {
      assigned: await tx.trainingAssignment.count({ where: { assignedAt: { gte: since } } }),
      completed: await tx.trainingAssignment.count({ where: { assignedAt: { gte: since }, completedAt: { not: null } } }),
    },
    riskAssessment: { version: ra?.version ?? null, residual: (ra?.result as { overallResidual?: string } | null)?.overallResidual ?? null, approvedOn: raApproval ? toIsoDate(raApproval.createdAt) : null },
    policy: { version: pol?.version ?? null, approvedOn: polApproval ? toIsoDate(polApproval.createdAt) : null, unacknowledged: pol ? users.filter((u) => !pol.acknowledgements.some((a) => a.userId === u.id)).length : 0 },
    outsourcing: await tx.outsourcingArrangement.count({ where: { OR: [{ endOn: null }, { endOn: { gte: new Date(to) } }] } }),
    whistleblowing: await tx.whistleblowingReport.count({ where: { createdAt: { gte: since } } }),
    openActions: ((ra?.result as { actions?: string[] } | null)?.actions ?? []).slice(0, 10),
  };
}

export async function generateAnnualReport(tx: Tx, ctx: Ctx) {
  await tx.policyDocument.deleteMany({ where: { kind: "annual-report", status: "DRAFT" } });
  const last = await tx.policyDocument.findFirst({ where: { kind: "annual-report" }, orderBy: { version: "desc" } });
  const version = (last?.version ?? 0) + 1;
  const doc = annualReportDoc(await collectAnnualStats(tx, ctx.firmId), version, toIsoDate(new Date()));
  const row = await tx.policyDocument.create({ data: { firmId: ctx.firmId, kind: "annual-report", version, content: doc as unknown as Prisma.InputJsonValue, euCoreVersion: EU_CORE_VERSION } });
  await audit(tx, { firmId: ctx.firmId, userId: ctx.userId, action: "create", objectType: "PolicyDocument", objectId: row.id });
  return row.id;
}

// ---------------------------------------------------------------------------
// Training (lite, Art. 12)
// ---------------------------------------------------------------------------

/** Finds or creates the firm's copy of each built-in module (by title). */
export async function ensureBuiltInModules(tx: Tx, firmId: string, keys: string[]) {
  const out = [];
  for (const m of BUILT_IN_TRAINING.filter((x) => keys.includes(x.key))) {
    const found = await tx.trainingModule.findFirst({ where: { title: m.title } });
    out.push(found ?? (await tx.trainingModule.create({ data: { firmId, title: m.title, minutes: m.minutes, content: m.content } })));
  }
  return out;
}

export async function assignTraining(tx: Tx, ctx: Ctx, moduleId: string, userIds: string[], dueOn: string) {
  for (const userId of userIds) {
    const exists = await tx.trainingAssignment.findFirst({ where: { moduleId, userId, completedAt: null } });
    if (exists) continue;
    const a = await tx.trainingAssignment.create({ data: { firmId: ctx.firmId, moduleId, userId, dueOn: new Date(dueOn) } });
    await audit(tx, { firmId: ctx.firmId, userId: ctx.userId, action: "create", objectType: "TrainingAssignment", objectId: a.id });
  }
}

export async function completeTraining(tx: Tx, ctx: Ctx & { userName: string }, assignmentId: string) {
  const a = await tx.trainingAssignment.findUniqueOrThrow({ where: { id: assignmentId } });
  if (a.userId !== ctx.userId) throw new Error("You can only complete your own training.");
  await tx.trainingAssignment.update({ where: { id: assignmentId }, data: { completedAt: new Date(), attestation: `I completed this training and understood it. — ${ctx.userName}` } });
  await audit(tx, { firmId: ctx.firmId, userId: ctx.userId, action: "update", objectType: "TrainingAssignment", objectId: assignmentId, fields: ["completedAt"] });
}

// ---------------------------------------------------------------------------
// Integrity declarations (Art. 13) — not for one-person firms
// ---------------------------------------------------------------------------

export const INTEGRITY_QUESTIONS = [
  // {name} is the person making the declaration: each colleague answers about themselves.
  { id: "convictions", text: "Have you ({name}) ever been convicted of, or are you being prosecuted for, a financial crime, fraud, corruption or money laundering?" },
  { id: "aml-sanctions", text: "Have you ({name}) ever been sanctioned by a supervisor or a professional body (for example fined, suspended or struck off)?" },
  { id: "pep", text: "Are you ({name}), or a close family member, a politically exposed person (someone with an important public job, such as a minister, member of parliament or senior judge)?" },
  { id: "understood", text: "Have you ({name}) read and understood the firm's AML Program?", expect: "yes" },
] as const;

export async function declareIntegrity(tx: Tx, ctx: Ctx, kind: "joining" | "annual", answers: Record<string, string>, conflicts: string) {
  const d = await tx.integrityDeclaration.create({ data: { firmId: ctx.firmId, userId: ctx.userId, kind, answers, conflicts: conflicts || null } });
  // No yearly due date: a declaration is made when taking on a role, or whenever something changes [14 Dec 2026].
  await closeTasks(tx, ctx.userId, "integrity-declaration");
  await audit(tx, { firmId: ctx.firmId, userId: ctx.userId, action: "create", objectType: "IntegrityDeclaration", objectId: d.id });
  const flagged = INTEGRITY_QUESTIONS.some((q) => ("expect" in q ? answers[q.id] !== q.expect : answers[q.id] === "yes")) || !!conflicts;
  return { flagged };
}

/** The Compliance Officer has read a declaration (and dealt with anything it raised). */
export async function reviewDeclaration(tx: Tx, ctx: Ctx, id: string) {
  const r = await tx.integrityDeclaration.updateMany({ where: { id, reviewedAt: null }, data: { reviewedAt: new Date(), reviewedBy: ctx.userId } });
  if (r.count) await audit(tx, { firmId: ctx.firmId, userId: ctx.userId, action: "update", objectType: "IntegrityDeclaration", objectId: id, fields: ["reviewedAt"] });
}

// ---------------------------------------------------------------------------
// Whistleblowing (Art. 14) — acknowledge within 7 days (Directive 2019/1937 Art. 9)
// ---------------------------------------------------------------------------

/**
 * Who receives whistleblowing reports: whoever holds the "Whistleblowing channel" duty in Roles and duties
 * (the Compliance Officer unless it was reassigned); the Compliance Manager if there is no Compliance Officer.
 * Nobody else sees the reports or is emailed about them [11 Dec 2026].
 */
export async function whistleblowingHandlers(tx: Tx, firmId: string): Promise<string[]> {
  const active = new Set((await tx.user.findMany({ where: { deactivatedAt: null }, select: { id: true } })).map((u) => u.id));
  const firm = await tx.firm.findUniqueOrThrow({ where: { id: firmId }, select: { responsibilities: true } });
  const set = dutySetting(((firm.responsibilities ?? {}) as Record<string, unknown>).whistleblowing);
  const to = (set.outsourced ? [] : set.to ?? []).filter((id) => active.has(id));
  if (to.length) return to;
  for (const fn of ["compliance-officer", "compliance-manager"]) {
    const a = await tx.appointment.findFirst({ where: { function: fn, toDate: null } });
    if (a?.userId && active.has(a.userId)) return [a.userId];
  }
  return [];
}

export async function submitWhistleblowing(tx: Tx, ctx: Ctx, text: string, anonymous: boolean) {
  const r = await tx.whistleblowingReport.create({
    data: { firmId: ctx.firmId, contentEnc: encryptField(ctx.firmId, JSON.stringify({ text, submittedAt: new Date().toISOString() })), reporterId: anonymous ? null : ctx.userId },
  });
  await upsertTask(tx, { firmId: ctx.firmId, kind: "whistleblowing-ack", objectType: "WhistleblowingReport", objectId: r.id, dueOn: addCalendarDays(toIsoDate(new Date()), 7), article: "Art. 14" });
  // Audit without the reporter, so an anonymous report stays anonymous.
  await tx.auditEvent.create({ data: { firmId: ctx.firmId, userId: null, action: "create", objectType: "WhistleblowingReport", objectId: r.id, fields: [] } });
  // Only the person responsible for the channel is told; the email carries no content, only the link.
  const handlers = await tx.user.findMany({ where: { id: { in: await whistleblowingHandlers(tx, ctx.firmId) } } });
  for (const h of handlers) await notify(h.email, "A whistleblowing report was received", `A new whistleblowing report is waiting for you. Acknowledge it within 7 days:\n${appUrl("/app/firm/whistleblowing")}`);
}

export async function updateWhistleblowing(tx: Tx, ctx: Ctx, id: string, status: "acknowledged" | "closed") {
  await tx.whistleblowingReport.update({ where: { id }, data: { status, ...(status === "acknowledged" ? { acknowledgedAt: new Date() } : { closedAt: new Date() }) } });
  if (status === "acknowledged") await closeTasks(tx, id, "whistleblowing-ack");
  await audit(tx, { firmId: ctx.firmId, userId: ctx.userId, action: "update", objectType: "WhistleblowingReport", objectId: id, fields: ["status"] });
}

// ---------------------------------------------------------------------------
// Outsourcing register (Art. 18): prior notice to the supervisor + written agreement
// ---------------------------------------------------------------------------

export async function addOutsourcing(
  tx: Tx,
  ctx: Ctx,
  o: { provider: string; tasks: string; agreementSignedOn?: string; supervisorNotifiedOn?: string; startOn?: string; notes?: string },
) {
  const row = await tx.outsourcingArrangement.create({
    data: {
      firmId: ctx.firmId, provider: o.provider, tasks: o.tasks, notes: o.notes || null,
      agreementSignedOn: o.agreementSignedOn ? new Date(o.agreementSignedOn) : null,
      supervisorNotifiedOn: o.supervisorNotifiedOn ? new Date(o.supervisorNotifiedOn) : null,
      startOn: o.startOn ? new Date(o.startOn) : null,
    },
  });
  if (!o.supervisorNotifiedOn) {
    const { version } = await currentProfile(tx, ctx.firmId);
    const firm = await tx.firm.findUniqueOrThrow({ where: { id: ctx.firmId } });
    await tx.report.create({
      data: {
        firmId: ctx.firmId, type: "SUPERVISOR_NOTICE", format: "text", euCoreVersion: EU_CORE_VERSION, countryProfileVersion: version,
        contentEnc: encryptField(ctx.firmId, JSON.stringify({
          subject: "Prior notification of outsourcing (AMLR Art. 18)", firm: firm.name, provider: o.provider, tasks: o.tasks, plannedStart: o.startOn ?? "",
          statement: "The firm remains fully responsible. Decisions on risk, on establishing relationships and on reporting are not outsourced.",
        })),
      },
    });
  }
  await audit(tx, { firmId: ctx.firmId, userId: ctx.userId, action: "create", objectType: "OutsourcingArrangement", objectId: row.id });
  return row.id;
}
