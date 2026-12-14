"use server";

import { revalidatePath } from "next/cache";
import type { ActionState } from "@/components/form";
import { requireUser } from "@/lib/server/session";
import { withTenant } from "@/lib/server/db";
import { compareDealWithProfile, createDeal, deleteDeal, updateDeal, type DealInput } from "@/lib/server/deals";
import { parseDealForm } from "@/lib/deals/form";
import { toIsoDate } from "@/lib/rules/dates";

function readDeal(fd: FormData): { error?: ActionState; d?: Omit<DealInput, "clientId"> } {
  const r = parseDealForm(fd, toIsoDate(new Date()));
  return r.error ? { error: { error: r.error, fieldErrors: { [r.field ?? "details"]: [r.error] } } } : { d: r.d };
}

/** Records a deal in advance: transactions of the client in the expected period join it automatically. */
export async function createDealAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const s = await requireUser("client.edit");
  const clientId = String(fd.get("clientId") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(clientId)) return { error: "Choose the client.", fieldErrors: { clientId: ["Required."] } };
  const r = readDeal(fd);
  if (r.error) return r.error;
  if (!r.d!.details) return { error: "Describe the deal, e.g. Sale of 12 Main Street.", fieldErrors: { details: ["Required."] } };
  const review = await withTenant(s.firm.id, async (tx) => {
    if (!(await tx.party.count({ where: { id: clientId } }))) throw new Error("Client not found.");
    const id = await createDeal(tx, { firmId: s.firm.id, userId: s.user.id }, { clientId, ...r.d! });
    return compareDealWithProfile(tx, s.firm.id, id);
  });
  revalidatePath("/app/deals");
  revalidatePath("/app/transactions");
  const note = review ? ` Review needed: ${review}` : "";
  return { message: (r.d!.ongoing ? "Deal recorded. The client's transactions from the start date join it automatically, with no end date." : r.d!.expectedFrom ? "Deal recorded. Transactions of this client in the expected period join it automatically." : "Deal recorded. Link transactions to it when you log them.") + note };
}

export async function updateDealAction(id: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const s = await requireUser("client.edit");
  const r = readDeal(fd);
  if (r.error) return r.error;
  await withTenant(s.firm.id, (tx) => updateDeal(tx, { firmId: s.firm.id, userId: s.user.id }, id, r.d!));
  revalidatePath("/app/deals");
  revalidatePath("/app/transactions");
  return { message: "Deal saved." };
}

/** Deletes the deal; its transactions stay, no longer combined. */
export async function deleteDealAction(id: string, fd?: FormData): Promise<ActionState> {
  const s = await requireUser("client.edit");
  if (fd?.get("confirmed") !== "yes") return { data: { confirm: "Delete this deal? Its transactions stay, but no longer count together." } };
  await withTenant(s.firm.id, (tx) => deleteDeal(tx, { firmId: s.firm.id, userId: s.user.id }, id));
  revalidatePath("/app/deals");
  revalidatePath("/app/transactions");
  return { message: "Deal deleted." };
}
