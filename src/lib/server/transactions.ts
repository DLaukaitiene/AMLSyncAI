import "server-only";
import type { Prisma } from "@prisma/client";
import { adminDb, type Tx } from "./db";
import { audit } from "./audit";
import { raiseSuspicion } from "./cases";
import { normalizeFlags, runRules, statusFor, type MonitoringFlag, type RuleContext, type RuleTx } from "@/lib/monitoring/rules";
import { EU_HIGH_RISK_THIRD_COUNTRIES } from "@/lib/rules/high-risk-countries";
import { toIsoDate } from "@/lib/rules/dates";
import { currentProfile } from "./country-profile";

/** The cash limit comes from the Country Profile (Country Pack facts plus any stricter firm value); the old firm setting is only a fallback. */
export async function cashLimitFor(tx: Tx, firmId: string): Promise<number> {
  try { return (await currentProfile(tx, firmId)).profile.cashCapEUR; }
  catch { return (await tx.firm.findUniqueOrThrow({ where: { id: firmId }, select: { txCashLegalLimitEUR: true } })).txCashLegalLimitEUR; }
}

type Ctx = { firmId: string; userId: string };

/** EU high-risk third countries from the admin-maintained table (falls back to the built-in list if it is empty). */
export async function highRiskCountrySet(): Promise<Set<string>> {
  const rows = await adminDb.highRiskCountry.findMany({ select: { code: true } });
  return new Set(rows.length ? rows.map((r) => r.code.toUpperCase()) : EU_HIGH_RISK_THIRD_COUNTRIES);
}

/** Everything the rules need about a client, read once (also used by the import preview). */
export async function ruleContextFor(tx: Tx, firmId: string, customerId: string, date: string, highRisk?: Set<string>, excludeId?: string, dealId?: string | null): Promise<RuleContext> {
  const firm = await tx.firm.findUniqueOrThrow({ where: { id: firmId }, select: { txCashThresholdEUR: true, txHighValueThresholdEUR: true, txCashLegalLimitEUR: true, txRulesOff: true } });
  const party = await tx.party.findUnique({ where: { id: customerId }, select: { details: true } });
  const files = await tx.cddFile.findMany({ where: { partyId: customerId }, include: { riskAssessments: { orderBy: { createdAt: "desc" }, take: 1 } } });
  const end = new Date(date + "T23:59:59Z");
  const kycComplete = files.some((f) => ["COMPLETE", "SDD", "EDD"].includes(f.status) && !!f.decidedAt && f.decidedAt <= end);
  const from = new Date(Date.parse(date) - 366 * 86_400_000), to = new Date(Date.parse(date) + 31 * 86_400_000);
  const ongoing = new Set((await tx.deal.findMany({ where: { ongoing: true }, select: { id: true } })).map((d) => d.id)); // groups only, never added up
  const history = await tx.transaction.findMany({ where: { customerId, OR: [{ date: { gte: from, lte: to } }, ...(dealId ? [{ dealId }] : [])], ...(excludeId ? { id: { not: excludeId } } : {}) } });
  return {
    settings: { cashThresholdEUR: Math.min(firm.txCashThresholdEUR, 3_000), cashLegalLimitEUR: await cashLimitFor(tx, firmId), highValueThresholdEUR: firm.txHighValueThresholdEUR, occasionalThresholdEUR: 10_000, rulesOff: firm.txRulesOff ?? [] },
    highRiskCountries: highRisk ?? (await highRiskCountrySet()),
    kycComplete,
    clientHighRisk: files.some((f) => f.riskAssessments[0]?.final === "HIGH"),
    clientIsPep: !!(party?.details as { isPep?: boolean } | null)?.isPep,
    history: history.map((h) => ({ ...ruleTx(h), dealId: h.dealId && !ongoing.has(h.dealId) ? h.dealId : null })),
  };
}

export const ruleTx = (x: { id: string; date: Date; amountEUR: unknown; method: string; occasional: boolean; thirdPartyPayer: boolean; fromCountry: string | null; dealId?: string | null }): RuleTx => ({
  id: x.id, date: toIsoDate(x.date), amountEUR: Number(x.amountEUR), method: x.method, occasional: x.occasional, thirdPartyPayer: x.thirdPartyPayer, fromCountry: x.fromCountry, dealId: x.dealId ?? null,
});

/** Runs the monitoring rules (src/lib/monitoring/rules.ts) on a recorded transaction and stores the flags and status. */
export async function applyTransactionFlags(tx: Tx, ctx: Ctx, transactionId: string, highRisk?: Set<string>): Promise<MonitoringFlag[]> {
  const t = await tx.transaction.findUniqueOrThrow({ where: { id: transactionId } });
  const dealId = t.dealId && !(await tx.deal.count({ where: { id: t.dealId, ongoing: true } })) ? t.dealId : null;
  const flags = runRules({ ...ruleTx(t), dealId }, await ruleContextFor(tx, ctx.firmId, t.customerId, toIsoDate(t.date), highRisk, t.id, dealId));
  await tx.transaction.update({ where: { id: t.id }, data: { flags: flags as unknown as Prisma.InputJsonValue, monitorStatus: statusFor(flags) } });
  if (flags.length) await audit(tx, { firmId: ctx.firmId, userId: null, action: "update", objectType: "Transaction", objectId: t.id, fields: ["monitorStatus", ...flags.map((f) => `flag:${f.rule}`)] });
  return flags;
}

export type ReviewAction = "clear" | "investigate" | "flag";
const NEXT: Record<ReviewAction, string> = { clear: "cleared", investigate: "investigated", flag: "flagged" };
const STAMP: Record<ReviewAction, string> = { clear: "Reviewed", investigate: "Reported internally", flag: "Sent for review" };

/** Every status change needs a written rationale (kept in the record and the audit trail). */
export async function reviewTransaction(tx: Tx, ctx: Ctx, id: string, action: ReviewAction, note: string) {
  if (!note.trim()) throw new Error("Write a reason.");
  const t = await tx.transaction.findUniqueOrThrow({ where: { id } });
  const stamp = `${new Date().toISOString().slice(0, 16).replace("T", " ")} ${STAMP[action]}: ${note.trim()}`;
  await tx.transaction.update({
    where: { id },
    data: { monitorStatus: NEXT[action], reviewNote: t.reviewNote ? `${t.reviewNote}\n${stamp}` : stamp, reviewedById: ctx.userId, reviewedAt: new Date() },
  });
  await audit(tx, { firmId: ctx.firmId, userId: ctx.userId, action: action === "clear" ? "approve" : "update", objectType: "Transaction", objectId: id, fields: ["monitorStatus"] });
}

/**
 * Escalates a transaction to the Compliance Officer as an internal suspicion
 * report (Art. 69) — the CO then decides whether to report to the FIU.
 */
export async function raiseFromTransaction(tx: Tx, ctx: Ctx, id: string, note: string, withLinked = false) {
  if (!note.trim()) throw new Error("Describe what makes this suspicious.");
  const t = await tx.transaction.findUniqueOrThrow({ where: { id }, include: { deal: { select: { details: true } } } });
  const party = await tx.party.findUnique({ where: { id: t.customerId }, select: { displayName: true } });
  const flags = normalizeFlags(t.flags);
  // With withLinked, the deal's other transactions not yet reported join the same report.
  const linked = t.dealId && withLinked
    ? await tx.transaction.findMany({ where: { dealId: t.dealId, id: { not: id }, caseId: null }, orderBy: [{ date: "asc" }, { id: "asc" }] })
    : [];
  const fmt = (x: { amountEUR: unknown; date: Date; method: string }) => `€${Number(x.amountEUR).toLocaleString("en-IE")} on ${toIsoDate(x.date)} (${x.method})`;
  const total = Number(t.amountEUR) + linked.reduce((a, x) => a + Number(x.amountEUR), 0);
  const caseId = await raiseSuspicion(tx, ctx, {
    partyIds: [t.customerId], matterIds: [],
    summary: `Transaction of ${fmt(t)} — ${party?.displayName ?? "client"}${t.deal?.details ? `, ${t.deal.details}` : ""}${linked.length ? `, with ${linked.length} linked transaction${linked.length === 1 ? "" : "s"} (deal total €${total.toLocaleString("en-IE")})` : ""}`,
    details: [
      note.trim(),
      flags.length ? `Flags: ${flags.map((f) => `${f.rule} ${f.message}`).join("; ")}` : "",
      t.description ? `Description: ${t.description}` : "",
      linked.length ? `Linked transactions in the same deal: ${linked.map(fmt).join("; ")}` : "",
    ].filter(Boolean).join("\n"),
    attempted: false, amountEUR: total,
  });
  // The reason goes into the case only (Compliance Officer); the transaction shows a neutral note,
  // because everyone who can see the client can see it (need-to-know, no tipping-off, Art. 73).
  await reviewTransaction(tx, ctx, id, "investigate", "Escalated to the Compliance Officer for review.");
  await tx.transaction.update({ where: { id }, data: { caseId } });
  for (const x of linked) {
    await reviewTransaction(tx, ctx, x.id, "investigate", "Escalated to the Compliance Officer with a linked transaction of the same deal.");
    await tx.transaction.update({ where: { id: x.id }, data: { caseId } });
  }
  return caseId;
}
