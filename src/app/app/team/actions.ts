"use server";

import { revalidatePath } from "next/cache";
import type { ActionState } from "@/components/form";
import { requireUser, revokeAllSessions, confirmFirst } from "@/lib/server/session";
import { createInvitation, inviteSchema, resetUserMfa } from "@/lib/server/auth/flows";
import { adminDb } from "@/lib/server/db";
import { withTenant } from "@/lib/server/db";
import { audit, securityEvent } from "@/lib/server/audit";
import { syncAppointmentTasks } from "@/lib/server/governance";
import { formToObject, zodErrors } from "@/lib/server/form";
import { EMAIL_FAILED, EmailDeliveryError } from "@/lib/server/email";
import { ROLE_CHOICES } from "@/lib/auth/role-guide";
import { ROLE_LABELS } from "@/lib/auth/permissions";


export async function inviteAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const s = await requireUser("team.invite");
  const raw = formToObject(fd);
  const parsed = inviteSchema.safeParse({ ...raw, allowExternal: true });
  if (!parsed.success) return zodErrors(parsed.error);
  if (parsed.data.role === "OWNER" && !s.user.roles.includes("OWNER")) return { error: "Only an Owner can invite another Owner." };
  let r: Awaited<ReturnType<typeof createInvitation>>;
  try {
    r = await createInvitation(s.firm.id, s.user.id, parsed.data);
  } catch (e) {
    if (e instanceof EmailDeliveryError) return { error: EMAIL_FAILED };
    throw e;
  }
  if (!r.ok) return { error: r.error, fieldErrors: r.fieldErrors };
  revalidatePath("/app/team");
  return { message: `Invitation sent to ${parsed.data.email}. It expires in 72 hours.` };
}

export async function removeUserAction(userId: string, fd?: FormData): Promise<ActionState> {
  const s = await requireUser("team.remove");
  { const c = confirmFirst(fd, "This removes the person from your firm: they're signed out everywhere and can no longer sign in. Their past work stays in the records."); if (c) return c; }
  if (userId === s.user.id) return { error: "You can't remove yourself." };
  await withTenant(s.firm.id, async (tx) => {
    const target = await tx.user.findUniqueOrThrow({ where: { id: userId } });
    if (target.roles.includes("OWNER") && !s.user.roles.includes("OWNER")) throw new Error("Only an Owner can remove an Owner.");
    const owners = await tx.user.count({ where: { roles: { has: "OWNER" }, deactivatedAt: null } });
    if (target.roles.includes("OWNER") && owners <= 1) throw new Error("A firm must keep at least one Owner.");
    // Records and approvals stay attributed to the user (§8C.3 leavers).
    await tx.user.update({ where: { id: userId }, data: { deactivatedAt: new Date() } });
    await audit(tx, { firmId: s.firm.id, userId: s.user.id, action: "update", objectType: "User", objectId: userId, fields: ["deactivatedAt"] });
    await syncAppointmentTasks(tx, s.firm.id); // they may have held the Compliance Officer or Manager function
  });
  await revokeAllSessions(userId);
  await securityEvent({ firmId: s.firm.id, userId: s.user.id, kind: "user-removed", details: { target: userId } });
  revalidatePath("/app/team");
  return { message: "User removed. All their sessions were signed out." };
}

export async function revokeInviteAction(inviteId: string): Promise<ActionState> {
  const s = await requireUser("team.invite");
  await withTenant(s.firm.id, async (tx) => {
    await tx.invitation.update({ where: { id: inviteId }, data: { revokedAt: new Date() } });
    await audit(tx, { firmId: s.firm.id, userId: s.user.id, action: "update", objectType: "Invitation", objectId: inviteId, fields: ["revokedAt"] });
  });
  revalidatePath("/app/team");
  return { message: "Invitation withdrawn." };
}

export async function signOutEverywhereAction(): Promise<ActionState> {
  const s = await requireUser();
  await revokeAllSessions(s.user.id, s.sessionId);
  await securityEvent({ firmId: s.firm.id, userId: s.user.id, kind: "sign-out-everywhere" });
  return { message: "All your other sessions were signed out." };
}

export async function resetMfaAction(userId: string, fd?: FormData): Promise<ActionState> {
  const s = await requireUser("team.remove");
  { const c = confirmFirst(fd, "This resets the person's two-factor authentication and signs them out everywhere. They'll set it up again at their next sign-in."); if (c) return c; }
  try {
    await resetUserMfa(s.firm.id, s.user.id, userId);
  } catch (e) {
    return { error: (e as Error).message };
  }
  revalidatePath("/app/team");
  return { message: "Two-factor reset. The user sets it up again at the next sign-in." };
}

export async function revokeSessionAction(sessionId: string): Promise<ActionState> {
  const s = await requireUser();
  await adminDb.session.updateMany({ where: { id: sessionId, userId: s.user.id }, data: { revokedAt: new Date() } });
  revalidatePath("/app/team");
  return { message: "Session signed out." };
}

/** Changes a member's role (Owner or Compliance Officer), after a Confirm step. Takes effect on their next click. */
export async function changeRoleAction(userId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const s = await requireUser("team.invite");
  const choice = ROLE_CHOICES.find(([k]) => k === String(fd.get("role") ?? ""));
  if (!choice) return { error: "Choose a role." };
  if (userId === s.user.id) return { error: "You can't change your own role. Ask another Owner or Compliance Officer." };
  const roles = choice[1];
  { const c = confirmFirst(fd, `This changes what the person can do in the app to: ${roles.map((r) => ROLE_LABELS[r]).join(" + ")}. It takes effect straight away.`); if (c) return c; }
  try {
    await withTenant(s.firm.id, async (tx) => {
      const target = await tx.user.findUniqueOrThrow({ where: { id: userId } });
      if (target.deactivatedAt) throw new Error("This person has left the firm.");
      const ownerChange = target.roles.includes("OWNER") !== roles.includes("OWNER");
      if (ownerChange && !s.user.roles.includes("OWNER")) throw new Error("Only an Owner can give or take away the Owner role.");
      if (target.external && roles.some((r) => r !== "EXTERNAL_REVIEWER" && r !== "READ_ONLY")) throw new Error("People outside your firm can only be External Reviewer or Read-only.");
      if (!target.external && roles.includes("EXTERNAL_REVIEWER")) throw new Error("External Reviewer is for people outside your firm.");
      if (target.roles.includes("OWNER") && !roles.includes("OWNER") && (await tx.user.count({ where: { roles: { has: "OWNER" }, deactivatedAt: null } })) <= 1) throw new Error("A firm must keep at least one Owner.");
      // Appointed functions keep their role: change the appointment in Governance first.
      const fns = (await tx.appointment.findMany({ where: { userId, toDate: null }, select: { function: true } })).map((a) => a.function);
      if (fns.includes("compliance-officer") && !roles.includes("COMPLIANCE_OFFICER")) throw new Error(`${target.name} is your appointed Compliance Officer. Appoint someone else in Governance first.`);
      if (fns.includes("compliance-manager") && !roles.includes("COMPLIANCE_MANAGER")) throw new Error(`${target.name} is your appointed Compliance Manager. Appoint someone else in Governance first.`);
      await tx.user.update({ where: { id: userId }, data: { roles } });
      await audit(tx, { firmId: s.firm.id, userId: s.user.id, action: "update", objectType: "User", objectId: userId, fields: ["roles", ...roles.map((r) => `role:${r}`)] });
    });
  } catch (e) {
    return { error: (e as Error).message };
  }
  revalidatePath("/app/team");
  return { message: "Role changed." };
}
