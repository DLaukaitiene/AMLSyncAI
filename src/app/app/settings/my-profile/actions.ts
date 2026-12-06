"use server";

import { revalidatePath } from "next/cache";
import type { ActionState } from "@/components/form";
import { requireUser } from "@/lib/server/session";
import { audit } from "@/lib/server/audit";
import { changeOwnPassword } from "@/lib/server/auth/flows";
import { withTenant } from "@/lib/server/db";

export async function saveMyNameAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const s = await requireUser();
  const name = String(fd.get("name") ?? "").trim().slice(0, 200);
  if (name.length < 2) return { error: "Enter your name.", fieldErrors: { name: ["Enter your name."] } };
  if (name === s.user.name) return { message: "Saved. Nothing changed." };
  await withTenant(s.firm.id, async (tx) => {
    await tx.user.update({ where: { id: s.user.id }, data: { name } });
    await audit(tx, { firmId: s.firm.id, userId: s.user.id, action: "update", objectType: "User", objectId: s.user.id, fields: ["name"] });
  });
  revalidatePath("/app", "layout");
  return { message: "Saved." };
}

export async function changePasswordAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const s = await requireUser();
  const next = String(fd.get("newPassword") ?? "");
  if (next !== String(fd.get("repeatPassword") ?? "")) return { error: "The new passwords don't match.", fieldErrors: { repeatPassword: ["Type the same new password again."] } };
  const r = await changeOwnPassword(s.user.id, s.sessionId, String(fd.get("currentPassword") ?? ""), next);
  if (!r.ok) return { error: r.error, fieldErrors: r.fieldErrors };
  return { message: "Password changed. You stay signed in here; your other sessions were signed out." };
}
