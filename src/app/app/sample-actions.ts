"use server";

import { actionError } from "@/lib/server/form";
import { revalidatePath } from "next/cache";
import type { ActionState } from "@/components/form";
import { requireUser } from "@/lib/server/session";
import { adminDb, withTenant } from "@/lib/server/db";
import { loadSampleData, removeSampleData } from "@/lib/server/sample-data";

export async function loadSampleAction(): Promise<ActionState> {
  const s = await requireUser("approve.compliance");
  try {
    await withTenant(s.firm.id, (tx) => loadSampleData(tx, { firmId: s.firm.id, userId: s.user.id }), { timeoutMs: 60_000 });
    await adminDb.user.update({ where: { id: s.user.id }, data: { sampleHintHiddenAt: null } }); // show the "loaded" notice again
  } catch (e) {
    return actionError(e);
  }
  revalidatePath("/app");
  revalidatePath("/app/settings/sample-data");
  return { message: "Sample data loaded: 5 clients (two of them on the sanctions lists), a company with two owners, and a deal with 4 transactions." };
}

export async function removeSampleAction(): Promise<ActionState> {
  const s = await requireUser("approve.compliance");
  const n = await withTenant(s.firm.id, (tx) => removeSampleData(tx, { firmId: s.firm.id, userId: s.user.id }), { timeoutMs: 60_000 });
  revalidatePath("/app");
  revalidatePath("/app/settings/sample-data");
  return { message: `Sample data removed (${n} people and companies).` };
}

/** Closes (or brings back) the dashboard "Load sample data" box for the signed-in person. */
export async function setSampleHintAction(hidden: boolean) {
  const s = await requireUser("approve.compliance");
  await adminDb.user.update({ where: { id: s.user.id }, data: { sampleHintHiddenAt: hidden ? new Date() : null } });
  revalidatePath("/app");
  revalidatePath("/app/settings/sample-data");
}
