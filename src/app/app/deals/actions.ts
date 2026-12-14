"use server";

import { revalidatePath } from "next/cache";
import type { ActionState } from "@/components/form";
import { requireUser } from "@/lib/server/session";
import { withTenant } from "@/lib/server/db";
import { createDeal, deleteDeal, updateDeal, type DealInput } from "@/lib/server/deals";

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const GOODS = ["motor-vehicle", "aircraft", "watercraft"];

function readDeal(fd: FormData): { error?: ActionState; d?: Omit<DealInput, "clientId"> } {
  const details = String(fd.get("details") ?? "").trim().slice(0, 300);
  const priceRaw = String(fd.get("priceEUR") ?? "").trim().replace(",", ".");
  const price = priceRaw ? Number(priceRaw) : null;
  if (price !== null && !(price > 0)) return { error: { error: "Enter the price as a number, e.g. 250000.", fieldErrors: { priceEUR: ["A number."] } } };
  const from = String(fd.get("expectedFrom") ?? ""), to = String(fd.get("expectedTo") ?? "");
  if ((from && !DATE.test(from)) || (to && !DATE.test(to))) return { error: { error: "Choose the dates again." } };
  if ((from && !to) || (!from && to)) return { error: { error: "Enter both dates of the expected period, or neither.", fieldErrors: { expectedTo: ["Both dates."] } } };
  if (from && to && from > to) return { error: { error: "The period ends before it starts.", fieldErrors: { expectedTo: ["After the start."] } } };
  const g = String(fd.get("goodsCategory") ?? "");
  return { d: { details, priceEUR: price, expectedFrom: from || null, expectedTo: to || null, goodsCategory: GOODS.includes(g) ? g : null } };
}

/** Records a deal in advance: transactions of the client in the expected period join it automatically. */
export async function createDealAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const s = await requireUser("client.edit");
  const clientId = String(fd.get("clientId") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(clientId)) return { error: "Choose the client.", fieldErrors: { clientId: ["Required."] } };
  const r = readDeal(fd);
  if (r.error) return r.error;
  if (!r.d!.details) return { error: "Describe the deal, e.g. Sale of 12 Main Street.", fieldErrors: { details: ["Required."] } };
  await withTenant(s.firm.id, async (tx) => {
    if (!(await tx.party.count({ where: { id: clientId } }))) throw new Error("Client not found.");
    await createDeal(tx, { firmId: s.firm.id, userId: s.user.id }, { clientId, ...r.d! });
  });
  revalidatePath("/app/deals");
  revalidatePath("/app/transactions");
  return { message: r.d!.expectedFrom ? "Deal recorded. Transactions of this client in the expected period join it automatically." : "Deal recorded. Add transactions to it when you log them." };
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
