"use server";

import { revalidatePath } from "next/cache";
import type { ActionState } from "@/components/form";
import { requireUser } from "@/lib/server/session";
import { withTenant } from "@/lib/server/db";
import { audit } from "@/lib/server/audit";
import { can } from "@/lib/auth/permissions";

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** An event added by hand: anyone in the firm can add one; it shows to everyone who sees the calendar. */
export async function addEventAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const s = await requireUser();
  const title = String(fd.get("title") ?? "").trim().slice(0, 200);
  const date = String(fd.get("date") ?? "");
  const note = String(fd.get("note") ?? "").trim().slice(0, 1000);
  if (!title) return { error: "Enter a title.", fieldErrors: { title: ["Required."] } };
  if (!DATE.test(date)) return { error: "Choose a date.", fieldErrors: { date: ["Required."] } };
  await withTenant(s.firm.id, async (tx) => {
    const t = await tx.task.create({ data: { firmId: s.firm.id, kind: "custom", objectType: "Firm", objectId: s.firm.id, dueOn: new Date(`${date}T00:00:00Z`), title, note: note || null, createdBy: s.user.id } });
    await audit(tx, { firmId: s.firm.id, userId: s.user.id, action: "create", objectType: "Task", objectId: t.id });
  });
  revalidatePath("/app/calendar");
  revalidatePath("/app");
  return { message: "Event added." };
}

/** Done or deleted (cancelled): by whoever added it, or by the Compliance Officer / management. */
export async function closeEventAction(id: string, status: "DONE" | "CANCELLED", fd?: FormData): Promise<ActionState> {
  if (status === "CANCELLED" && fd?.get("confirmed") !== "yes") return { data: { confirm: "Delete this event? It is removed from the calendar for everyone." } };
  const s = await requireUser();
  const r = await withTenant(s.firm.id, async (tx) => {
    const t = await tx.task.findFirst({ where: { id, kind: "custom" } });
    if (!t) return "missing";
    if (t.createdBy !== s.user.id && !can(s.user.roles, "approve.compliance")) return "denied";
    await tx.task.update({ where: { id }, data: { status } });
    await audit(tx, { firmId: s.firm.id, userId: s.user.id, action: status === "DONE" ? "update" : "delete", objectType: "Task", objectId: id, fields: ["status"] });
    return "ok";
  });
  if (r !== "ok") return { error: r === "missing" ? "Event not found." : "Only the person who added it, or the Compliance Officer, can change it." };
  revalidatePath("/app/calendar");
  revalidatePath("/app");
  return { message: status === "DONE" ? "Marked as done." : "Event deleted." };
}
