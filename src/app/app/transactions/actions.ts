"use server";

import { revalidatePath } from "next/cache";
import type { ActionState } from "@/components/form";
import { requireUser } from "@/lib/server/session";
import { withTenant } from "@/lib/server/db";
import { audit } from "@/lib/server/audit";
import { can } from "@/lib/auth/permissions";
import { raiseFromTransaction, reviewTransaction, type ReviewAction } from "@/lib/server/transactions";
import { formToObject } from "@/lib/server/form";
import { recordTransaction } from "@/lib/server/record-transaction";
import { redirect } from "next/navigation";
import { combineTransactions, deleteDeal, removeFromDeal, updateDeal } from "@/lib/server/deals";
import { storeDocument } from "@/lib/server/storage";
import { REVIEW_MAX_BYTES, REVIEW_MAX_FILES } from "@/lib/transactions/format";
import type { Tx } from "@/lib/server/db";

/** Log Transaction: the client, and optionally a deal ("auto" joins a deal recorded in advance when it fits). */
export async function logTransactionAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const s = await requireUser("client.edit");
  const o = formToObject(fd);
  const r = await withTenant(s.firm.id, (tx) => recordTransaction(tx, { firmId: s.firm.id, userId: s.user.id }, o, { deal: o.deal || "auto" }));
  revalidatePath("/app/transactions");
  return r;
}

/** Link the ticked transactions (one deal); then the card to record the deal details opens. */
export async function combineAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const s = await requireUser("client.edit");
  const ids = fd.getAll("ids").map(String).filter((x) => /^[0-9a-f-]{36}$/i.test(x));
  const r = await withTenant(s.firm.id, (tx) => combineTransactions(tx, { firmId: s.firm.id, userId: s.user.id }, ids));
  if (r.error) return { error: r.error };
  revalidatePath("/app/transactions");
  redirect(`/app/transactions?linked=${r.dealId}`); // opens the card to record the deal details
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const GOODS = ["motor-vehicle", "aircraft", "watercraft"];

/** The deal details recorded on linked transactions: what it's for, price, the period more transactions are expected in. */
export async function saveLinkAction(dealId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const s = await requireUser("client.edit");
  const details = String(fd.get("details") ?? "").trim().slice(0, 300);
  const priceRaw = String(fd.get("priceEUR") ?? "").trim().replace(",", ".");
  const priceEUR = priceRaw ? Number(priceRaw) : null;
  if (priceEUR !== null && !(priceEUR > 0)) return { error: "Enter the price as a number, e.g. 250000.", fieldErrors: { priceEUR: ["A number."] } };
  const from = String(fd.get("expectedFrom") ?? ""), to = String(fd.get("expectedTo") ?? "");
  if ((from && !DATE.test(from)) || (to && !DATE.test(to))) return { error: "Choose the dates again." };
  if ((from && !to) || (!from && to)) return { error: "Enter both dates of the period, or neither.", fieldErrors: { expectedTo: ["Both dates."] } };
  if (from && to && from > to) return { error: "The period ends before it starts.", fieldErrors: { expectedTo: ["After the start."] } };
  const g = String(fd.get("goodsCategory") ?? "");
  await withTenant(s.firm.id, (tx) => updateDeal(tx, { firmId: s.firm.id, userId: s.user.id }, dealId, { details, priceEUR, expectedFrom: from || null, expectedTo: to || null, goodsCategory: GOODS.includes(g) ? g : null }));
  revalidatePath("/app/transactions");
  return { message: to ? "Saved. The client's next transactions in this period are linked automatically." : "Saved." };
}

/** Unlinks every transaction of the group; they stay recorded, no longer counted together. */
export async function unlinkAllAction(dealId: string, fd?: FormData): Promise<ActionState> {
  const s = await requireUser("client.edit");
  if (fd?.get("confirmed") !== "yes") return { data: { confirm: "Unlink all these transactions? They stay recorded but no longer count together." } };
  await withTenant(s.firm.id, (tx) => deleteDeal(tx, { firmId: s.firm.id, userId: s.user.id }, dealId));
  revalidatePath("/app/transactions");
  redirect("/app/transactions");
}

/** Unlink one transaction from the others. */
export async function removeFromDealAction(id: string, fd?: FormData): Promise<ActionState> {
  const s = await requireUser("client.edit");
  if (fd?.get("confirmed") !== "yes") return { data: { confirm: "Unlink this transaction? It will no longer count together with the others." } };
  await withTenant(s.firm.id, (tx) => removeFromDeal(tx, { firmId: s.firm.id, userId: s.user.id }, id));
  revalidatePath("/app/transactions");
  return { message: "Unlinked." };
}

/** Evidence files sent with a review: stored on the client's file and linked to the transaction. */
async function attachFiles(tx: Tx, ctx: { firmId: string; userId: string }, id: string, files: File[]) {
  if (!files.length) return;
  const t = await tx.transaction.findUniqueOrThrow({ where: { id }, select: { customerId: true, attachments: true } });
  const ids: string[] = [];
  for (const f of files) {
    const r = await storeDocument(tx, { firmId: ctx.firmId, partyId: t.customerId, kind: "transaction-evidence", fileName: f.name, bytes: new Uint8Array(await f.arrayBuffer()), uploadedBy: `staff:${ctx.userId}` });
    if (!r.ok) throw new Error(`${f.name}: ${r.error}`);
    ids.push(r.documentId);
  }
  await tx.transaction.update({ where: { id }, data: { attachments: [...t.attachments, ...ids] } });
}

export async function reviewTransactionAction(id: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const s = await requireUser("client.edit");
  const action = String(fd.get("action") ?? "");
  const note = String(fd.get("note") ?? "").trim();
  const ctx = { firmId: s.firm.id, userId: s.user.id };
  if (!note) return { error: "Write a reason.", fieldErrors: { note: ["Required."] } };
  const files = fd.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);
  if (files.length > REVIEW_MAX_FILES) return { error: `Attach at most ${REVIEW_MAX_FILES} files.`, fieldErrors: { files: ["Too many files."] } };
  if (files.reduce((n, f) => n + f.size, 0) > REVIEW_MAX_BYTES) return { error: `Files can be ${REVIEW_MAX_BYTES / 1024 / 1024} MB in total. Attach a smaller scan or a PDF.`, fieldErrors: { files: ["Too large."] } };
  try {
    if (action === "raise") {
      if (!can(s.user.roles, "case.raise")) return { error: "You can't raise internal reports." };
      await withTenant(s.firm.id, async (tx) => { await raiseFromTransaction(tx, ctx, id, note); await attachFiles(tx, ctx, id, files); });
      revalidatePath("/app/transactions");
      return { message: "Internal suspicion report sent to the Compliance Officer. Don't tell the client." };
    }
    if (!["clear", "investigate", "flag"].includes(action)) return { error: "Choose what to do." };
    if (action !== "flag" && !can(s.user.roles, "approve.compliance")) return { error: "Only the Compliance Officer can mark a transaction as reviewed. You can ask them to look at it." };
    await withTenant(s.firm.id, async (tx) => { await reviewTransaction(tx, ctx, id, action as ReviewAction, note); await attachFiles(tx, ctx, id, files); });
  } catch (e) {
    return { error: (e as Error).message };
  }
  revalidatePath("/app/transactions");
  return { message: action === "clear" ? "Marked as reviewed." : action === "investigate" ? "Marked as reported internally." : "Sent to the Compliance Officer for review." };
}
