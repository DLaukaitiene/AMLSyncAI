import "server-only";
import type { Prisma } from "@prisma/client";
import type { Tx } from "./db";
import { audit } from "./audit";
import { CAN_LOG_IN } from "@/lib/users/active";
import { currentProfile } from "./country-profile";
import { upsertTask } from "./cdd";
import { addCalendarDays, addMonths, toIsoDate } from "@/lib/rules/dates";
import { professionOf, PACK_VERSION } from "@/lib/country-pack";
import type { GeneratedDoc } from "@/lib/docs/model";
import { ATTESTATION, PASS_MARK, RETIRED_MODULES, moduleByKey, moduleTitle, requiredModules, variantFor, type Ctx, type TrainingRole } from "@/lib/training/catalog";

/** A person's training role: chosen on Team Training, or derived from their app roles. null = not trained (external reviewer). */
export function trainingRoleOf(u: { trainingRole: string | null; roles: string[]; external: boolean }): TrainingRole | null {
  if (u.trainingRole) return u.trainingRole as TrainingRole;
  if (u.external || u.roles.includes("EXTERNAL_REVIEWER")) return null;
  if (u.roles.includes("COMPLIANCE_OFFICER")) return "compliance_officer";
  if (u.roles.includes("OWNER") || u.roles.includes("COMPLIANCE_MANAGER")) return "approver";
  if (u.roles.includes("READ_ONLY")) return "back_office";
  return "client_facing";
}

/** The firm's in-force procedures that staff follow, shown in "Our firm's AML Program" (staff may never open the AML Program page). */
const NOT_FOR_STAFF = new Set(["contacts", "red-flags", "officer"]); // contacts and warning signs are taught elsewhere; "officer" is for the CO
function staffProcedures(doc: GeneratedDoc | undefined): Ctx["procedures"] {
  if (!doc?.sections) return [];
  return doc.sections.filter((sec) => !NOT_FOR_STAFF.has(sec.id)).map((sec) => ({
    title: sec.heading.replace(/^\d+\.\s*/, ""),
    items: sec.blocks.flatMap((b) => ("list" in b ? b.list : "p" in b ? [b.p] : [])).filter(Boolean),
  })).filter((x) => x.items.length);
}

/** Country- and firm-aware details used in module content. */
export async function trainingContext(tx: Tx, firmId: string): Promise<Ctx & { packVersion: number }> {
  const { profile } = await currentProfile(tx, firmId);
  const firm = await tx.firm.findUniqueOrThrow({ where: { id: firmId }, select: { name: true, profession: true, sectors: true, programTrainingVersion: true } });
  const co = await tx.appointment.findFirst({ where: { function: "compliance-officer", toDate: null } });
  const coUser = co?.userId ? await tx.user.findUnique({ where: { id: co.userId }, select: { name: true } }) : null;
  const ra = await tx.firmRiskAssessment.findFirst({ where: { status: "IN_FORCE" }, orderBy: { version: "desc" }, select: { result: true } });
  const policy = await tx.policyDocument.findFirst({ where: { kind: "policy", status: "IN_FORCE" }, orderBy: { version: "desc" }, select: { version: true } });
  const proc = await tx.policyDocument.findFirst({ where: { kind: "procedure", status: "IN_FORCE" }, orderBy: { version: "desc" }, select: { content: true } });
  return {
    country: new Intl.DisplayNames(["en"], { type: "region" }).of(profile.memberState) ?? profile.memberState,
    fiu: profile.fiu?.name ?? "the FIU", cashCap: profile.cashCapEUR, retentionYears: profile.retentionYears, firmName: firm.name,
    coName: coUser?.name ?? co?.name ?? "the Compliance Officer", firmRisk: (ra?.result as { overallResidual?: string } | null)?.overallResidual ?? "not yet assessed",
    programVersion: policy?.version ?? 0, reportVia: profile.sroReportingRoute.enabled ? profile.sroReportingRoute.body ?? null : null,
    programTrainingVersion: firm.programTrainingVersion, sector: variantFor(professionOf(firm)),
    procedures: staffProcedures(proc?.content as GeneratedDoc | undefined),
    packVersion: PACK_VERSION[profile.memberState] ?? 1,
  };
}

/** Content version of a module: "Our firm's AML Program" follows the approved AML Program version. */
export const versionOf = (key: string, c: Ctx) => (key === "our_program" ? Math.max(1, c.programVersion) : moduleByKey(key)?.version ?? 1);

/**
 * Oldest completed version that still counts. For "Our firm's AML Program" it is the AML Program version
 * the approver asked staff to retrain on (see decideProgramTraining); for other modules, retrainFrom.
 */
const neededVersion = (key: string, c: Ctx) => (key === "our_program" ? Math.max(1, c.programTrainingVersion) : moduleByKey(key)?.retrainFrom ?? versionOf(key, c));

/** A newer AML Program version is in force and nobody has decided yet whether staff redo its training. */
export async function programTrainingQuestion(tx: Tx, firmId: string) {
  const firm = await tx.firm.findUniqueOrThrow({ where: { id: firmId }, select: { programTrainingAskedVersion: true } });
  const p = await tx.policyDocument.findFirst({ where: { kind: "policy", status: "IN_FORCE" }, orderBy: { version: "desc" }, select: { id: true, version: true } });
  if (!p || p.version <= 1 || p.version <= firm.programTrainingAskedVersion) return null;
  const trained = await tx.trainingCompletion.count({ where: { moduleKey: "our_program", passed: true } });
  return { policyId: p.id, version: p.version, trained };
}

/** The approver's answer: reissue "Our firm's AML Program" to everyone (yes) or keep current completions (no). */
export async function decideProgramTraining(tx: Tx, ctx: { firmId: string; userId: string }, reissue: boolean) {
  const q = await programTrainingQuestion(tx, ctx.firmId);
  if (!q) return 0;
  await tx.firm.update({ where: { id: ctx.firmId }, data: { programTrainingAskedVersion: q.version, ...(reissue ? { programTrainingVersion: q.version } : {}) } });
  await tx.task.updateMany({ where: { kind: "program-training", objectId: q.policyId, status: "OPEN" }, data: { status: "DONE" } });
  await audit(tx, { firmId: ctx.firmId, userId: ctx.userId, action: "update", objectType: "Firm", objectId: ctx.firmId, fields: [reissue ? "programTrainingVersion" : "programTrainingAskedVersion"] });
  return syncAssignments(tx, ctx.firmId);
}

/**
 * Keeps everyone's assignments complete and current: required set by role (on joining / role change),
 * annual refresher 12 months after completion, and content changes (e.g. a new approved AML Program).
 * Run on page loads, after approvals and daily. Never removes required modules.
 */
export async function syncAssignments(tx: Tx, firmId: string): Promise<number> {
  const c = await trainingContext(tx, firmId);
  const firm = await tx.firm.findUniqueOrThrow({ where: { id: firmId }, select: { profession: true, sectors: true, trainingDueDays: true } });
  const prof = professionOf(firm);
  const today = toIsoDate(new Date());
  const users = await tx.user.findMany({ where: CAN_LOG_IN, select: { id: true, trainingRole: true, roles: true, external: true } });
  // Modules merged into AML essentials: open assignments for them are withdrawn (completions stay).
  const retired = await tx.trainingAssignment.findMany({ where: { completedAt: null, moduleKey: { in: Object.keys(RETIRED_MODULES) } }, select: { id: true } });
  if (retired.length) {
    const ids = retired.map((r) => r.id);
    await tx.task.updateMany({ where: { objectId: { in: ids }, kind: "training", status: "OPEN" }, data: { status: "CANCELLED" } });
    await tx.trainingAssignment.deleteMany({ where: { id: { in: ids } } });
  }
  const all = await tx.trainingAssignment.findMany({ where: { moduleKey: { not: null } }, select: { id: true, userId: true, moduleKey: true, moduleVersion: true, completedAt: true, dueOn: true } });
  const done = await tx.trainingCompletion.findMany({ where: { passed: true }, orderBy: { completedAt: "desc" }, select: { userId: true, moduleKey: true, moduleVersion: true, completedAt: true } });
  const external = await tx.externalTraining.findMany({ where: { mappedModuleKey: { not: null } }, select: { attendeeIds: true, mappedModuleKey: true, date: true } });
  let created = 0;
  for (const u of users) {
    const role = trainingRoleOf(u);
    if (!role) continue;
    const mine = all.filter((a) => a.userId === u.id);
    for (const key of requiredModules(role, prof)) {
      const version = versionOf(key, c);
      if (mine.some((a) => a.moduleKey === key && !a.completedAt)) continue; // already open
      const last = done.find((d) => d.userId === u.id && d.moduleKey === key);
      const ext = external.filter((e) => e.mappedModuleKey === key && e.attendeeIds.includes(u.id)).sort((a, b) => +b.date - +a.date)[0];
      const lastDate = [last?.completedAt, ext?.date].filter(Boolean).sort((a, b) => +b! - +a!)[0] ?? null;
      let reason: string | null = null, dueOn = addCalendarDays(today, firm.trainingDueDays);
      if (!lastDate) reason = mine.length ? "ROLE_CHANGE" : "JOINED";
      else if (last && last.moduleVersion < neededVersion(key, c) && (!ext || +last.completedAt >= +ext.date)) reason = "CONTENT_CHANGE";
      else {
        const anniversary = addMonths(toIsoDate(lastDate), 12);
        if (anniversary <= addCalendarDays(today, 30)) { reason = "ANNUAL"; dueOn = anniversary < today ? today : anniversary; }
      }
      if (!reason) continue;
      const a = await tx.trainingAssignment.create({ data: { firmId, userId: u.id, moduleKey: key, moduleVersion: version, reason, dueOn: new Date(dueOn) } });
      await upsertTask(tx, { firmId, kind: "training", objectType: "TrainingAssignment", objectId: a.id, dueOn, article: "Art. 12" });
      created++;
    }
  }
  // Someone who hasn't set up their login has no training task (no deadline on the dashboard or calendar);
  // it comes back once they log in [29 Dec 2026].
  const active = new Set(users.map((u) => u.id));
  const open = all.filter((a) => !a.completedAt);
  const idle = open.filter((a) => !active.has(a.userId)).map((a) => a.id);
  if (idle.length) await tx.task.updateMany({ where: { objectId: { in: idle }, kind: "training", status: "OPEN" }, data: { status: "CANCELLED" } });
  const live = open.filter((a) => active.has(a.userId));
  const withTask = new Set((await tx.task.findMany({ where: { objectId: { in: live.map((a) => a.id) }, kind: "training", status: "OPEN" }, select: { objectId: true } })).map((t) => t.objectId));
  for (const a of live) if (!withTask.has(a.id)) await upsertTask(tx, { firmId, kind: "training", objectType: "TrainingAssignment", objectId: a.id, dueOn: toIsoDate(a.dueOn), article: "Art. 12" });
  return created;
}

export type TrainingStatus = "done" | "overdue" | "in-progress" | "not-started";
export function statusOf(a: { completedAt: Date | null; dueOn: Date; progress: unknown }, today = toIsoDate(new Date())): TrainingStatus {
  if (a.completedAt) return "done";
  if (toIsoDate(a.dueOn) < today) return "overdue";
  return a.progress ? "in-progress" : "not-started";
}

/** Save where the person is in a module, so they can resume. */
export async function saveProgress(tx: Tx, userId: string, assignmentId: string, section: number) {
  const a = await tx.trainingAssignment.findUniqueOrThrow({ where: { id: assignmentId } });
  if (a.userId !== userId) throw new Error("Not your training.");
  const p = (a.progress ?? {}) as { startedAt?: string };
  await tx.trainingAssignment.update({ where: { id: assignmentId }, data: { progress: { section, startedAt: p.startedAt ?? new Date().toISOString() } as Prisma.InputJsonValue } });
}

/**
 * Finish a module: the quiz is marked here on the server (pass mark 80%), then the signed attestation is
 * recorded as an immutable completion with the content and Country Pack versions.
 */
export async function completeModule(tx: Tx, ctx: { firmId: string; userId: string }, assignmentId: string, input: { answers: Record<string, number>; attestationName: string }) {
  const a = await tx.trainingAssignment.findUniqueOrThrow({ where: { id: assignmentId } });
  if (a.userId !== ctx.userId) throw new Error("You can only complete your own training.");
  if (a.completedAt) throw new Error("Already completed.");
  const m = moduleByKey(a.moduleKey ?? "");
  if (!m) throw new Error("Unknown module.");
  const c = await trainingContext(tx, ctx.firmId);
  const pool = m.quiz(c);
  const asked = Object.keys(input.answers).filter((id) => pool.some((q) => q.id === id));
  if (asked.length < Math.min(m.ask, pool.length)) throw new Error("Answer every question.");
  const review = asked.map((id) => { const q = pool.find((x) => x.id === id)!; return { id, correct: q.answer === input.answers[id], why: q.why }; });
  const right = review.filter((r) => r.correct).length;
  const score = Math.round((right / asked.length) * 100);
  if (score < PASS_MARK) return { passed: false, score, review };
  const user = await tx.user.findUniqueOrThrow({ where: { id: ctx.userId }, select: { name: true } });
  const name = input.attestationName.trim();
  if (name.toLowerCase() !== user.name.toLowerCase()) return { passed: true, score, review, error: "Type your full name exactly as it appears in the app to sign." };
  const startedAt = new Date(((a.progress ?? {}) as { startedAt?: string }).startedAt ?? a.assignedAt);
  const done = await tx.trainingCompletion.create({ data: {
    firmId: ctx.firmId, assignmentId, userId: ctx.userId, moduleKey: m.key, moduleVersion: a.moduleVersion ?? versionOf(m.key, c), moduleTitle: m.title,
    startedAt, timeSpentSec: Math.max(1, Math.round((Date.now() - startedAt.getTime()) / 1000)), score, passed: true,
    attestationText: ATTESTATION, attestationName: name, countryPackVersion: c.packVersion,
  } });
  await tx.trainingAssignment.update({ where: { id: assignmentId }, data: { completedAt: done.completedAt, attestation: `${ATTESTATION} — ${name}` } });
  await tx.task.updateMany({ where: { objectId: assignmentId, kind: "training", status: "OPEN" }, data: { status: "DONE" } });
  await audit(tx, { firmId: ctx.firmId, userId: ctx.userId, action: "create", objectType: "TrainingCompletion", objectId: done.id, fields: ["score", "attestation"] });
  return { passed: true, score, review, completionId: done.id };
}

/** "Fully trained": every required module completed (current version) within the last 12 months. */
export async function trainedCounts(tx: Tx, firmId: string) {
  await syncAssignments(tx, firmId);
  const users = await tx.user.findMany({ where: CAN_LOG_IN, select: { id: true, trainingRole: true, roles: true, external: true } });
  const open = await tx.trainingAssignment.findMany({ where: { completedAt: null, moduleKey: { not: null } }, select: { userId: true, dueOn: true } });
  const people = users.filter((u) => trainingRoleOf(u));
  const today = toIsoDate(new Date());
  const fully = people.filter((u) => !open.some((a) => a.userId === u.id && toIsoDate(a.dueOn) <= today)).length;
  return { fully, total: people.length, overdue: open.filter((a) => toIsoDate(a.dueOn) < today).length };
}

/**
 * Daily: sync assignments, then email reminders — when assigned, 3 days before the due date, on the due
 * date, and weekly while overdue; the Compliance Officer is copied once training is over 7 days late.
 */
export async function sendTrainingReminders(firmId: string, send: (to: string, subject: string, text: string) => Promise<void>, link: string): Promise<number> {
  const { withTenant } = await import("./db");
  return withTenant(firmId, async (tx) => {
    await syncAssignments(tx, firmId);
    const today = toIsoDate(new Date());
    const open = await tx.trainingAssignment.findMany({ where: { completedAt: null, moduleKey: { not: null } } });
    const users = new Map((await tx.user.findMany({ where: CAN_LOG_IN, select: { id: true, name: true, email: true } })).map((u) => [u.id, u]));
    const co = await tx.appointment.findFirst({ where: { function: "compliance-officer", toDate: null } });
    const coEmail = co?.userId ? users.get(co.userId)?.email : null;
    let sent = 0;
    for (const a of open) {
      const u = users.get(a.userId);
      if (!u) continue;
      const due = toIsoDate(a.dueOn);
      const last = a.remindedAt ? toIsoDate(a.remindedAt) : null;
      const daysLate = Math.floor((Date.parse(today) - Date.parse(due)) / 86400000);
      const why = !last ? "assigned" : due === addCalendarDays(today, 3) ? "due in 3 days" : due === today ? "due today" : daysLate > 0 && last <= addCalendarDays(today, -7) ? "overdue" : null;
      if (!why || last === today) continue;
      const title = moduleTitle(a.moduleKey!);
      await send(u.email, `AMLSync App: training ${why === "assigned" ? "assigned" : why}`, `Hello ${u.name},\n\n“${title}” is ${why === "assigned" ? `assigned to you, due ${due}` : why === "overdue" ? `overdue since ${due}` : why}.\n\n${link}`);
      if (why === "overdue" && daysLate > 7 && coEmail && coEmail !== u.email) await send(coEmail, "AMLSync App: training overdue", `${u.name}'s training “${title}” is ${daysLate} days overdue.\n\n${link.replace("/app/firm/training", "/app/team/training")}`);
      await tx.trainingAssignment.update({ where: { id: a.id }, data: { remindedAt: new Date() } });
      sent++;
    }
    return sent;
  });
}
