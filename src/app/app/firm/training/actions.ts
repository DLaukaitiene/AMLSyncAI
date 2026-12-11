"use server";

import { revalidatePath } from "next/cache";
import type { ActionState } from "@/components/form";
import { requireUser, confirmFirst } from "@/lib/server/session";
import { adminDb, withTenant } from "@/lib/server/db";
import { audit } from "@/lib/server/audit";
import { upsertTask } from "@/lib/server/cdd";
import { appUrl, notify } from "@/lib/server/email";
import { completeModule, decideProgramTraining, saveProgress, syncAssignments, trainingContext, versionOf, trainingRoleOf } from "@/lib/server/training";
import { MODULES, ROLE_LABEL, moduleByKey, moduleTitle, requiredModules, type TrainingRole } from "@/lib/training/catalog";
import { professionOf } from "@/lib/country-pack/professions";
import { addCalendarDays, toIsoDate } from "@/lib/rules/dates";

export type CompleteResult = { passed: boolean; score: number; error?: string; completionId?: string; review?: { id: string; correct: boolean; why: string }[] };

const done = () => { revalidatePath("/app/firm/training"); revalidatePath("/app/team/training"); };

export async function saveProgressAction(assignmentId: string, section: number): Promise<void> {
  const s = await requireUser();
  await withTenant(s.firm.id, (tx) => saveProgress(tx, s.user.id, assignmentId, section));
}

/** Quiz answers + typed name. The server marks the quiz; only a pass with a signature completes the module. */
export async function completeModuleAction(assignmentId: string, answers: Record<string, number>, confirmed: boolean): Promise<CompleteResult> {
  const s = await requireUser();
  if (!confirmed) return { passed: false, score: 0, error: "Tick the box to confirm the statement." };
  try {
    // Signed in the user's own name: the app already knows who they are.
    const r = await withTenant(s.firm.id, (tx) => completeModule(tx, { firmId: s.firm.id, userId: s.user.id }, assignmentId, { answers, attestationName: s.user.name }));
    if (r.completionId) done();
    return r;
  } catch (e) {
    return { passed: false, score: 0, error: (e as Error).message };
  }
}

/** Team Training: email a reminder about open training now. */
export async function sendReminderAction(userId: string): Promise<ActionState> {
  const s = await requireUser("approve.compliance");
  const open = await withTenant(s.firm.id, (tx) => tx.trainingAssignment.findMany({ where: { userId, completedAt: null, moduleKey: { not: null } }, select: { moduleKey: true, dueOn: true } }));
  const u = await adminDb.user.findFirst({ where: { id: userId, firmId: s.firm.id }, select: { email: true, name: true } });
  if (!u || !open.length) return { error: "Nothing open to remind about." };
  await notify(u.email, "AMLSync App: training to complete", `Hello ${u.name},\n\nPlease complete your AML training:\n${open.map((a) => `- ${moduleTitle(a.moduleKey!)} (due ${toIsoDate(a.dueOn)})`).join("\n")}\n\n${appUrl("/app/firm/training")}`);
  return { message: `Reminder sent to ${u.name}.` };
}

/** Change someone's training role; assignments are recomputed (required modules are added, never removed). */
export async function setTrainingRoleAction(userId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const s = await requireUser("approve.compliance");
  const role = String(fd.get("role") ?? "") as TrainingRole;
  if (!(role in ROLE_LABEL)) return { error: "Choose a role." };
  return withTenant(s.firm.id, async (tx) => {
    const u = await tx.user.findFirstOrThrow({ where: { id: userId }, select: { name: true, trainingRole: true, roles: true, external: true } });
    const prof = professionOf(await tx.firm.findUniqueOrThrow({ where: { id: s.firm.id }, select: { profession: true, sectors: true } }));
    const before = trainingRoleOf(u);
    const added = requiredModules(role, prof).filter((k) => !before || !requiredModules(before, prof).includes(k));
    { const c = confirmFirst(fd, `${u.name} becomes “${ROLE_LABEL[role]}”. ${added.length ? `New required training: ${added.map((k) => moduleByKey(k)?.title ?? k).join(", ")}.` : "No new required training."} Training already assigned stays.`); if (c) return c; }
    await tx.user.update({ where: { id: userId }, data: { trainingRole: role } });
    await audit(tx, { firmId: s.firm.id, userId: s.user.id, action: "update", objectType: "User", objectId: userId, fields: ["trainingRole"] });
    const n = await syncAssignments(tx, s.firm.id);
    done();
    return { message: `Saved. ${n} new assignment${n === 1 ? "" : "s"}.` };
  });
}

/** Add an optional module for someone (required ones are assigned automatically). */
export async function addModuleAction(userId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const s = await requireUser("approve.compliance");
  const key = String(fd.get("moduleKey") ?? "");
  if (!MODULES.some((m) => m.key === key)) return { error: "Choose a module." };
  return withTenant(s.firm.id, async (tx) => {
    if (await tx.trainingAssignment.findFirst({ where: { userId, moduleKey: key, completedAt: null } })) return { error: "Already assigned." };
    const firm = await tx.firm.findUniqueOrThrow({ where: { id: s.firm.id }, select: { trainingDueDays: true } });
    const dueOn = addCalendarDays(toIsoDate(new Date()), firm.trainingDueDays);
    const a = await tx.trainingAssignment.create({ data: { firmId: s.firm.id, userId, moduleKey: key, moduleVersion: versionOf(key, await trainingContext(tx, s.firm.id)), reason: "MANUAL", dueOn: new Date(dueOn) } });
    await upsertTask(tx, { firmId: s.firm.id, kind: "training", objectType: "TrainingAssignment", objectId: a.id, dueOn, article: "Art. 12" });
    done();
    return { message: "Added." };
  });
}

/** Count external training as the refresher for a module (Compliance Officer, with a reason). */
export async function mapExternalAction(externalId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const s = await requireUser("approve.compliance");
  const key = String(fd.get("moduleKey") ?? "");
  const reason = String(fd.get("reason") ?? "").trim();
  if (key && !moduleByKey(key)) return { error: "Choose a module." };
  if (key && reason.length < 3) return { error: "Give a reason." };
  await withTenant(s.firm.id, async (tx) => {
    await tx.externalTraining.update({ where: { id: externalId }, data: { mappedModuleKey: key || null, mappedById: key ? s.user.id : null, mappingReason: key ? reason : null } });
    await audit(tx, { firmId: s.firm.id, userId: s.user.id, action: "update", objectType: "ExternalTraining", objectId: externalId, fields: ["mappedModuleKey"] });
  });
  done(); revalidatePath("/app/team/training");
  return { message: key ? "Counts as the refresher for that module." : "Mapping removed." };
}

/** Days to complete newly assigned training (7–30). */
export async function setDueDaysAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const s = await requireUser("approve.compliance");
  const n = Math.round(Number(fd.get("days")));
  if (!(n >= 7 && n <= 30)) return { error: "Between 7 and 30 days." };
  await withTenant(s.firm.id, (tx) => tx.firm.update({ where: { id: s.firm.id }, data: { trainingDueDays: n } }));
  done();
  return { message: `New training is due within ${n} days.` };
}

/** After a new AML Program version: reissue "Our firm's AML Program" training to everyone, or keep current completions. */
export async function decideProgramTrainingAction(reissue: boolean, fd?: FormData): Promise<ActionState> {
  const s = await requireUser("approve.compliance");
  if (reissue) { const c = confirmFirst(fd, "Everyone who does this training gets “Our firm's AML Program” again, with the new version, and is reminded by email until it's done."); if (c) return c; }
  const n = await withTenant(s.firm.id, (tx) => decideProgramTraining(tx, { firmId: s.firm.id, userId: s.user.id }, reissue));
  done(); revalidatePath("/app/firm/policies");
  return { message: reissue ? `Training reissued: ${n} assignment${n === 1 ? "" : "s"}.` : "Saved. Current training stays valid." };
}
