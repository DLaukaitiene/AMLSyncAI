import "server-only";
import type { Prisma } from "@prisma/client";
import type { Tx } from "./db";
import { audit } from "./audit";
import { upsertTask } from "./cdd";
import { currentProfile } from "./country-profile";
import { encryptField } from "./crypto";
import { ruleContextFor, ruleTx } from "./transactions";
import { normalizeFlags, runRules, statusFor } from "@/lib/monitoring/rules";
import { thresholdReportRequired, type GoodsCategory } from "@/lib/rules/cdd-triggers";
import { thresholdReportDue } from "@/lib/rules/deadlines";
import { EU_CORE_VERSION } from "@/lib/rules/eu-core";
import { toIsoDate } from "@/lib/rules/dates";

/**
 * Deals (replace Cases): transactions the firm combines by hand, or a deal recorded
 * in advance with a price and the period its transactions are expected in. Only
 * transactions in the same deal count together for the limits; the 30-day rules
 * still flag possible links for review but never combine anything on their own.
 */
type Ctx = { firmId: string; userId: string | null };

/** The open pre-recorded deal a new transaction of this client belongs to: its date is in the expected period and the price isn't reached yet. */
export async function matchDeal(tx: Tx, clientId: string, date: string): Promise<string | null> {
  const d = new Date(date);
  const deals = await tx.deal.findMany({
    where: { clientId, expectedFrom: { lte: d }, OR: [{ expectedTo: { gte: d } }, { ongoing: true }] },
    include: { transactions: { select: { amountEUR: true } } },
    orderBy: [{ ongoing: "asc" }, { expectedTo: "asc" }], // a deal with an end date first, then an ongoing one
  });
  const open = deals.find((x) => x.ongoing || x.priceEUR === null || x.transactions.reduce((s, t) => s + Number(t.amountEUR), 0) < Number(x.priceEUR));
  return open?.id ?? null;
}

/** Ongoing deals (e.g. monthly fees) only group transactions: they are never added up for the limits. */
export async function ongoingDealIds(tx: Tx): Promise<Set<string>> {
  return new Set((await tx.deal.findMany({ where: { ongoing: true }, select: { id: true } })).map((d) => d.id));
}
export const limitDealId = (dealId: string | null | undefined, ongoing: Set<string>) => (dealId && !ongoing.has(dealId) ? dealId : null);

/**
 * Re-runs the rules on one transaction after its deal changed. A transaction that was
 * already reviewed keeps its decision unless a rule fires that hadn't fired before.
 */
export async function refreshFlags(tx: Tx, ctx: Ctx, id: string) {
  const t = await tx.transaction.findUniqueOrThrow({ where: { id } });
  const dealId = limitDealId(t.dealId, await ongoingDealIds(tx));
  const flags = runRules({ ...ruleTx(t), dealId }, await ruleContextFor(tx, ctx.firmId, t.customerId, toIsoDate(t.date), undefined, t.id, dealId));
  const before = new Set(normalizeFlags(t.flags).map((f) => f.rule));
  const reviewed = t.monitorStatus === "cleared" || t.monitorStatus === "investigated";
  const isNew = flags.some((f) => !before.has(f.rule));
  const monitorStatus = reviewed && !isNew ? t.monitorStatus : statusFor(flags);
  await tx.transaction.update({ where: { id }, data: { flags: flags as unknown as Prisma.InputJsonValue, monitorStatus } });
}

async function refreshDeal(tx: Tx, ctx: Ctx, dealId: string) {
  for (const t of await tx.transaction.findMany({ where: { dealId }, select: { id: true } })) await refreshFlags(tx, ctx, t.id);
  await checkDealThreshold(tx, ctx, dealId);
}

/** High-value goods dealers: a deal for a car, aircraft or boat above the EU amount needs a report to the FIU. */
export async function checkDealThreshold(tx: Tx, ctx: Ctx, dealId: string): Promise<string | null> {
  const deal = await tx.deal.findUniqueOrThrow({ where: { id: dealId } });
  if (!deal.goodsCategory) return null;
  const total = Number((await tx.transaction.aggregate({ where: { dealId }, _sum: { amountEUR: true } }))._sum.amountEUR ?? 0);
  const price = Math.max(total, Number(deal.priceEUR ?? 0));
  const tr = thresholdReportRequired(deal.goodsCategory as GoodsCategory, price);
  if (!tr.required || (await tx.task.count({ where: { kind: "threshold-report", objectId: dealId } }))) return null;
  const { profile, version } = await currentProfile(tx, ctx.firmId);
  const today = toIsoDate(new Date());
  const rep = await tx.report.create({
    data: { firmId: ctx.firmId, type: "THRESHOLD", format: "draft", contentEnc: encryptField(ctx.firmId, JSON.stringify({ category: deal.goodsCategory, total: price, date: today, dealId })), euCoreVersion: EU_CORE_VERSION, countryProfileVersion: version },
  });
  const due = thresholdReportDue(today, profile);
  if (due) await upsertTask(tx, { firmId: ctx.firmId, kind: "threshold-report", objectType: "Deal", objectId: dealId, dueOn: due.due, article: "Art. 74" });
  await audit(tx, { firmId: ctx.firmId, userId: ctx.userId, action: "create", objectType: "Report", objectId: rep.id });
  return tr.explanation ?? null;
}

/** Combines transactions of one client into a deal (a new one, or the deal one of them is already in). */
export async function combineTransactions(tx: Tx, ctx: Ctx, ids: string[]): Promise<{ error?: string; dealId?: string }> {
  const rows = await tx.transaction.findMany({ where: { id: { in: ids } }, select: { id: true, customerId: true, dealId: true } });
  if (rows.length < 2) return { error: "Tick at least two transactions to combine." };
  if (new Set(rows.map((r) => r.customerId)).size > 1) return { error: "Only transactions of the same client can be combined." };
  const deals = [...new Set(rows.map((r) => r.dealId).filter((d): d is string => !!d))];
  if (deals.length > 1) return { error: "These transactions are already in different deals. Remove them from one deal first." };
  const dealId = deals[0] ?? (await tx.deal.create({ data: { firmId: ctx.firmId, clientId: rows[0].customerId, createdBy: ctx.userId } })).id;
  await tx.transaction.updateMany({ where: { id: { in: rows.map((r) => r.id) } }, data: { dealId } });
  await refreshDeal(tx, ctx, dealId);
  await audit(tx, { firmId: ctx.firmId, userId: ctx.userId, action: "update", objectType: "Deal", objectId: dealId, fields: ["transactions"] });
  return { dealId };
}

/** Takes a transaction out of its deal. A combined deal left with nothing in it (no price or period) is deleted. */
export async function removeFromDeal(tx: Tx, ctx: Ctx, id: string) {
  const t = await tx.transaction.findUniqueOrThrow({ where: { id }, select: { dealId: true } });
  if (!t.dealId) return;
  await tx.transaction.update({ where: { id }, data: { dealId: null } });
  await refreshFlags(tx, ctx, id);
  const deal = await tx.deal.findUniqueOrThrow({ where: { id: t.dealId }, include: { _count: { select: { transactions: true } } } });
  if (deal._count.transactions === 0 && deal.priceEUR === null && deal.expectedTo === null && !deal.details) await tx.deal.delete({ where: { id: deal.id } });
  else await refreshDeal(tx, ctx, deal.id);
  await audit(tx, { firmId: ctx.firmId, userId: ctx.userId, action: "update", objectType: "Deal", objectId: t.dealId, fields: ["transactions"] });
}

export interface DealInput { clientId: string; details: string; priceEUR: number | null; expectedFrom: string | null; expectedTo: string | null; ongoing: boolean; goodsCategory: string | null }

/** Records a deal in advance. Transactions of the client recorded later in the expected period join it automatically (earlier ones can be combined by hand). */
export async function createDeal(tx: Tx, ctx: Ctx, d: DealInput): Promise<string> {
  const deal = await tx.deal.create({
    data: {
      firmId: ctx.firmId, clientId: d.clientId, details: d.details, priceEUR: d.priceEUR, goodsCategory: d.goodsCategory, ongoing: d.ongoing, createdBy: ctx.userId,
      expectedFrom: d.expectedFrom ? new Date(d.expectedFrom) : null, expectedTo: d.expectedTo ? new Date(d.expectedTo) : null,
    },
  });
  await checkDealThreshold(tx, ctx, deal.id);
  await audit(tx, { firmId: ctx.firmId, userId: ctx.userId, action: "create", objectType: "Deal", objectId: deal.id });
  return deal.id;
}

export async function updateDeal(tx: Tx, ctx: Ctx, id: string, d: Omit<DealInput, "clientId">) {
  await tx.deal.update({
    where: { id },
    data: { details: d.details, priceEUR: d.priceEUR, goodsCategory: d.goodsCategory, ongoing: d.ongoing, expectedFrom: d.expectedFrom ? new Date(d.expectedFrom) : null, expectedTo: d.expectedTo ? new Date(d.expectedTo) : null },
  });
  await refreshDeal(tx, ctx, id);
  await audit(tx, { firmId: ctx.firmId, userId: ctx.userId, action: "update", objectType: "Deal", objectId: id });
}

/**
 * Compares a new deal with what we know about an accepted client (earlier deal prices,
 * source of funds). A mismatch creates a review task; returns the reasons, or null.
 */
export async function compareDealWithProfile(tx: Tx, firmId: string, dealId: string): Promise<string | null> {
  const deal = await tx.deal.findUniqueOrThrow({ where: { id: dealId } });
  const price = Number(deal.priceEUR ?? 0);
  if (!price) return null;
  if (!(await tx.cddFile.count({ where: { partyId: deal.clientId, status: { in: ["COMPLETE", "SDD", "EDD"] } } }))) return null;
  const earlier = await tx.deal.findMany({ where: { clientId: deal.clientId, id: { not: dealId }, priceEUR: { not: null } }, select: { priceEUR: true } });
  const max = Math.max(0, ...earlier.map((e) => Number(e.priceEUR)));
  const reasons: string[] = [];
  if (max > 0 && price > 2 * max) reasons.push(`price €${price.toLocaleString("en")} is more than twice the client's largest earlier deal (€${max.toLocaleString("en")})`);
  const party = await tx.party.findUniqueOrThrow({ where: { id: deal.clientId } });
  if (price >= 100_000 && !(party.details as { sourceOfFunds?: string } | null)?.sourceOfFunds) reasons.push("large deal and no source of funds on file");
  if (!reasons.length) return null;
  await upsertTask(tx, { firmId, kind: "matter-review", objectType: "Deal", objectId: dealId, dueOn: toIsoDate(new Date()), article: "Art. 26" });
  return reasons.join("; ") + ".";
}

/** Deletes a deal; its transactions stay, no longer combined. */
export async function deleteDeal(tx: Tx, ctx: Ctx, id: string) {
  const ids = (await tx.transaction.findMany({ where: { dealId: id }, select: { id: true } })).map((t) => t.id);
  await tx.transaction.updateMany({ where: { dealId: id }, data: { dealId: null } });
  await tx.deal.delete({ where: { id } });
  for (const t of ids) await refreshFlags(tx, ctx, t);
  await tx.task.updateMany({ where: { objectId: id, status: "OPEN" }, data: { status: "CANCELLED" } });
  await audit(tx, { firmId: ctx.firmId, userId: ctx.userId, action: "delete", objectType: "Deal", objectId: id });
}

/** "1/3" labels: each transaction's position in its deal, by date. */
export function dealPositions(rows: { id: string; dealId: string | null; date: Date }[]): Map<string, string> {
  const by = new Map<string, { id: string; date: Date }[]>();
  for (const r of rows) if (r.dealId) by.set(r.dealId, [...(by.get(r.dealId) ?? []), r]);
  const out = new Map<string, string>();
  for (const list of by.values()) {
    list.sort((a, b) => a.date.getTime() - b.date.getTime() || a.id.localeCompare(b.id));
    list.forEach((r, i) => out.set(r.id, `${i + 1}/${list.length}`));
  }
  return out;
}
