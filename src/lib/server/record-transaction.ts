import "server-only";
import type { ActionState } from "@/components/form";
import type { Tx } from "./db";
import { audit } from "./audit";
import { currentProfile } from "./country-profile";
import { upsertTask } from "./cdd";
import { encryptField } from "./crypto";
import { applyTransactionFlags } from "./transactions";
import { checkDealThreshold, limitDealId, matchDeal, ongoingDealIds, refreshFlags } from "./deals";
import { evaluateCddTriggers, checkCashPayment, thresholdReportRequired, type GoodsCategory, type Sector } from "@/lib/rules/cdd-triggers";
import { thresholdReportDue, cashReportDue } from "@/lib/rules/deadlines";
import { EU_CORE_VERSION } from "@/lib/rules/eu-core";
import { toIsoDate } from "@/lib/rules/dates";
import { toEur, validateRow } from "@/lib/transactions/format";
import { normalizeCountry } from "@/lib/geo/countries";

export const SECTOR_KEY: Record<string, Sector> = {
  ACCOUNTANT: "accountant", ESTATE_AGENT: "estate-agent", HVG_TRADER: "hvg-trader", PRECIOUS_METALS: "precious-metals", TCSP: "tcsp", LEGAL: "legal",
  ART_TRADER: "art-trader", GAMBLING: "gambling", CROWDFUNDING: "crowdfunding", CREDIT_INTERMEDIARY: "credit-intermediary", INVESTMENT_MIGRATION: "investment-migration",
};

/**
 * Records one transaction for a client and runs the CDD triggers, cash cap, national
 * cash report, threshold report and monitoring rules. `deal`: "auto" joins a deal
 * recorded in advance when the date and price fit, "none" leaves it alone, or a deal id.
 * `matterId` only for the old case pages (until Cases are removed).
 */
export async function recordTransaction(
  tx: Tx,
  ctx: { firmId: string; userId: string },
  o: Record<string, string | undefined>,
  opts: { deal: string; matterId?: string | null },
): Promise<ActionState> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(o.date ?? "")) return { error: "Enter the date.", fieldErrors: { date: ["YYYY-MM-DD"] } };
  const currency = String(o.currency ?? "EUR").trim().toUpperCase() || "EUR";
  const v = validateRow({
    date: o.date!, client_code: o.customerId ?? "", amount: String(o.amountEUR ?? o.amount ?? "").trim(), currency, fx_rate: String(o.fxRate ?? ""),
    method: o.method || "bank-transfer", direction: String(o.direction ?? ""), counterparty_name: String(o.counterpartyName ?? ""),
    from_country: normalizeCountry(o.fromCountry) ?? "", third_party_payer: o.thirdPartyPayer === "on" ? "yes" : "no", occasional: o.occasional === "on" ? "yes" : "no",
    description: String(o.description ?? ""), external_id: String(o.externalId ?? ""),
  });
  if (!v.ok) return { error: `Check the transaction: ${v.error}.` };
  if (currency !== "EUR" && !v.row.fxRate) return { error: `Enter the exchange rate (euros per 1 ${currency}).`, fieldErrors: { fxRate: ["Required for other currencies."] } };
  const amount = currency === "EUR" ? v.row.originalAmount : toEur(v.row.originalAmount, v.row.fxRate!);
  const method = v.row.method as "cash";
  const methodStored = o.method === "other" && String(o.methodOther ?? "").trim() ? `other: ${String(o.methodOther).trim().slice(0, 100)}` : method;
  const customerId = o.customerId ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(customerId)) return { error: "Choose the client.", fieldErrors: { customerId: ["Required."] } };
  const date = o.date!;

  const matterId = opts.matterId ?? null;
  const matter = matterId ? await tx.matter.findUniqueOrThrow({ where: { id: matterId } }) : null;
  if (matterId && !(await tx.matterParty.count({ where: { matterId, partyId: customerId } }))) return { error: "The payer must be a party to this matter." };
  if (!(await tx.party.count({ where: { id: customerId } }))) return { error: "Choose the client.", fieldErrors: { customerId: ["Not found."] } };

  let dealId: string | null = null;
  if (opts.deal === "auto") dealId = await matchDeal(tx, customerId, date);
  else if (opts.deal !== "none" && opts.deal) {
    const d = await tx.deal.findUnique({ where: { id: opts.deal }, select: { id: true, clientId: true } });
    if (!d) return { error: "Choose the deal again.", fieldErrors: { deal: ["Not found."] } };
    if (d.clientId !== customerId) return { error: "This deal belongs to another client.", fieldErrors: { deal: ["Another client."] } };
    dealId = d.id;
  }

  // A matter of an office in another member state uses that office's Country Profile.
  const { profile, version } = await currentProfile(tx, ctx.firmId, matter?.officeId ?? null);
  const firm = await tx.firm.findUniqueOrThrow({ where: { id: ctx.firmId }, select: { sectors: true } });
  const messages: string[] = [];

  if (method === "cash") {
    const c = checkCashPayment(amount, profile);
    if (c.blocked) return { error: c.message! };
    if (c.nationalReportRequired) messages.push("A national cash report is required: a draft was created.");
  }

  const ongoing = await ongoingDealIds(tx); // ongoing deals group only: never added up for the limits
  const history = (await tx.transaction.findMany({ where: { customerId } })).map((t) => ({
    id: t.id, customerId: t.customerId, date: toIsoDate(t.date), amountEUR: Number(t.amountEUR), method: t.method as "cash", occasional: t.occasional, dealId: limitDealId(t.dealId, ongoing),
  }));
  const t = await tx.transaction.create({
    data: {
      firmId: ctx.firmId, matterId, dealId, customerId, date: new Date(date), amountEUR: amount, method: methodStored, occasional: o.occasional === "on",
      description: v.row.description, thirdPartyPayer: v.row.thirdPartyPayer, fromCountry: v.row.fromCountry,
      originalAmount: v.row.originalAmount, originalCurrency: currency, fxRate: currency === "EUR" ? null : v.row.fxRate,
      direction: v.row.direction, counterpartyName: v.row.counterpartyName, externalId: v.row.externalId,
    },
  });
  await audit(tx, { firmId: ctx.firmId, userId: ctx.userId, action: "create", objectType: "Transaction", objectId: t.id, fields: ["amountEUR", "method", ...(dealId ? ["dealId"] : [])] });

  const sector = matter?.sector ?? firm.sectors[0] ?? "OTHER";
  const triggers = evaluateCddTriggers({
    sector: SECTOR_KEY[sector] ?? "other",
    profile,
    history,
    newTransaction: { id: t.id, customerId, date, amountEUR: amount, method, occasional: o.occasional === "on", dealId: limitDealId(dealId, ongoing) },
  });
  for (const tr of triggers) {
    messages.push(`Client checks required: ${tr.explanation}`);
    const role = matterId ? (await tx.matterParty.findFirst({ where: { matterId, partyId: customerId } }))?.role ?? "CLIENT" : "CLIENT";
    const file = await tx.cddFile.upsert({ where: { partyId_role: { partyId: customerId, role } }, create: { firmId: ctx.firmId, partyId: customerId, role }, update: {} });
    if (file.status === "OPEN") await upsertTask(tx, { firmId: ctx.firmId, kind: "cdd-required", objectType: "CddFile", objectId: file.id, dueOn: date, article: tr.article });
  }

  if (method === "cash" && profile.nationalCashReport.enabled && profile.nationalCashReport.thresholdEUR && amount >= profile.nationalCashReport.thresholdEUR) {
    await tx.report.create({
      data: { firmId: ctx.firmId, matterId, type: "CASH", format: "draft", contentEnc: encryptField(ctx.firmId, JSON.stringify({ transactionId: t.id, amount, date })), euCoreVersion: EU_CORE_VERSION, countryProfileVersion: version },
    });
    const due = cashReportDue(date, profile);
    if (due) {
      await upsertTask(tx, { firmId: ctx.firmId, kind: "cash-report", objectType: matterId ? "Matter" : "Transaction", objectId: matterId ?? t.id, dueOn: due.due, article: due.article });
      messages.push(`Report it to your FIU by ${due.due} (${profile.nationalCashReport.deadlineWorkingDays} working days).`);
    }
  }

  const category = (matter?.details as { goodsCategory?: GoodsCategory } | undefined)?.goodsCategory;
  if (matterId && category) {
    const total = Number((await tx.transaction.aggregate({ where: { matterId }, _sum: { amountEUR: true } }))._sum.amountEUR ?? 0);
    const tr = thresholdReportRequired(category, total);
    if (tr.required && (await tx.report.count({ where: { matterId, type: "THRESHOLD" } })) === 0) {
      const rep = await tx.report.create({
        data: { firmId: ctx.firmId, matterId, type: "THRESHOLD", format: "draft", contentEnc: encryptField(ctx.firmId, JSON.stringify({ category, total, date })), euCoreVersion: EU_CORE_VERSION, countryProfileVersion: version },
      });
      const due = thresholdReportDue(date, profile);
      if (due) await upsertTask(tx, { firmId: ctx.firmId, kind: "threshold-report", objectType: "Matter", objectId: matterId, dueOn: due.due, article: "Art. 74" });
      await audit(tx, { firmId: ctx.firmId, userId: ctx.userId, action: "create", objectType: "Report", objectId: rep.id });
      messages.push(tr.explanation!);
    }
  }

  const flags = await applyTransactionFlags(tx, ctx, t.id);
  if (dealId) {
    // The other transactions of the deal now count this one too.
    for (const other of await tx.transaction.findMany({ where: { dealId, id: { not: t.id } }, select: { id: true } })) await refreshFlags(tx, ctx, other.id);
    const report = await checkDealThreshold(tx, ctx, dealId);
    if (report) messages.push(report);
    if (opts.deal === "auto") messages.push("Linked to the client's transactions for this deal.");
  }
  if (flags.length) messages.push(`Needs review: ${flags.map((f) => f.message).join(" ")}`);
  return { message: messages.length ? messages.join(" ") : "Transaction recorded. No client checks, report or red flag needed." };
}
