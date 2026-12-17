import "server-only";
import type { ActionState } from "@/components/form";
import type { Tx } from "./db";
import { audit } from "./audit";
import { currentProfile } from "./country-profile";
import { upsertTask } from "./cdd";
import { encryptField } from "./crypto";
import { applyTransactionFlags } from "./transactions";
import { checkDealThreshold, limitDealId, matchDeal, ongoingDealIds, refreshFlags } from "./deals";
import { evaluateCddTriggers, checkCashPayment, type Sector } from "@/lib/rules/cdd-triggers";
import { cashReportDue } from "@/lib/rules/deadlines";
import { clientHeld, clientSanctioned } from "./cases";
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
 */
export async function recordTransaction(
  tx: Tx,
  ctx: { firmId: string; userId: string },
  o: Record<string, string | undefined>,
  opts: { deal: string },
): Promise<ActionState> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(o.date ?? "")) return { error: "Enter the date.", fieldErrors: { date: ["YYYY-MM-DD"] } };
  // Manual entry [17 Dec 2026]: money in or out and a reference are required; the IBAN gives the country.
  if (o.direction !== "in" && o.direction !== "out") return { error: "Choose whether the money was received or paid out.", fieldErrors: { direction: ["Required."] } };
  if (!String(o.description ?? "").trim()) return { error: "Enter the reference or a description.", fieldErrors: { description: ["Required."] } };
  if (o.thirdPartyPayer === "on" && !String(o.counterpartyName ?? "").trim()) return { error: "Enter who paid or received the money.", fieldErrors: { counterpartyName: ["Required."] } };
  const iban = String(o.iban ?? "").replace(/\s+/g, "").toUpperCase();
  if (iban && !/^[A-Z]{2}\d{2}[A-Z0-9]{8,30}$/.test(iban)) return { error: "Check the IBAN.", fieldErrors: { iban: ["e.g. LT12 1000 0111 0100 1000"] } };
  if (iban && !o.fromCountry) o.fromCountry = iban.slice(0, 2);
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
  const time = String(o.time ?? "").trim();
  if (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return { error: "Enter the time as HH:MM.", fieldErrors: { time: ["HH:MM"] } };

  const customer = await tx.party.findUnique({ where: { id: customerId }, select: { details: true } });
  if (!customer) return { error: "Choose the client.", fieldErrors: { customerId: ["Not found."] } };
  // A client added as "one-off sale under the limit": their transactions are one-off, so the limit applies [17 Dec 2026].
  const belowLimitClient = !!(customer.details as { oneOffBelowLimit?: boolean } | null)?.oneOffBelowLimit;
  const occasional = o.occasional === "on" || belowLimitClient;

  // "Belongs with" [17 Dec 2026]: any mix of "auto" (a planned deal whose settings fit) and the client's own transactions.
  const picks = opts.deal.split(",").map((x) => x.trim()).filter(Boolean);
  const txIds = picks.filter((x) => x.startsWith("tx:")).map((x) => x.slice(3));
  const dealPick = picks.find((x) => /^[0-9a-f-]{36}$/i.test(x));
  let dealId: string | null = null;
  let joinIds: string[] = [];
  let autoLinked = false;
  if (txIds.length) {
    const others = await tx.transaction.findMany({ where: { id: { in: txIds } }, select: { id: true, customerId: true, dealId: true } });
    if (others.length !== new Set(txIds).size) return { error: "Choose the transactions again.", fieldErrors: { deal: ["Not found."] } };
    if (others.some((x) => x.customerId !== customerId)) return { error: "Only transactions of the same client can be linked.", fieldErrors: { deal: ["Another client."] } };
    const deals = [...new Set(others.map((x) => x.dealId).filter((x): x is string => !!x))];
    if (deals.length > 1) return { error: "Those transactions are already in different deals. Pick transactions from one deal.", fieldErrors: { deal: ["Different deals."] } };
    dealId = deals[0] ?? null;
    joinIds = others.filter((x) => !x.dealId).map((x) => x.id);
  }
  if (dealPick) {
    const d = await tx.deal.findUnique({ where: { id: dealPick }, select: { id: true, clientId: true } });
    if (!d) return { error: "Choose the deal again.", fieldErrors: { deal: ["Not found."] } };
    if (d.clientId !== customerId) return { error: "This deal belongs to another client.", fieldErrors: { deal: ["Another client."] } };
    if (dealId && dealId !== d.id) return { error: "Those transactions belong to another deal.", fieldErrors: { deal: ["Different deals."] } };
    dealId = d.id;
  }
  if (picks.includes("auto")) {
    const matched = await matchDeal(tx, customerId, date);
    if (matched && !dealId) { dealId = matched; autoLinked = true; }
  }
  if (!dealId && joinIds.length) dealId = (await tx.deal.create({ data: { firmId: ctx.firmId, clientId: customerId, createdBy: ctx.userId } })).id;

  const { profile, version } = await currentProfile(tx, ctx.firmId);
  const firm = await tx.firm.findUniqueOrThrow({ where: { id: ctx.firmId }, select: { sectors: true } });
  const messages: string[] = [];
  if (await clientSanctioned(tx, customerId)) messages.push("Warning: this client is a confirmed sanctions match. Their assets are frozen: don't carry out transactions for them.");
  if (await clientHeld(tx, customerId)) messages.push("Warning: this client's deal is paused after a report to the FIU. Don't go ahead with it until the pause ends or the FIU allows it.");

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
      firmId: ctx.firmId, dealId, customerId, date: new Date(date), time: time || null, iban: iban || null, amountEUR: amount, method: methodStored, occasional,
      description: v.row.description, thirdPartyPayer: v.row.thirdPartyPayer, fromCountry: v.row.fromCountry,
      originalAmount: v.row.originalAmount, originalCurrency: currency, fxRate: currency === "EUR" ? null : v.row.fxRate,
      direction: v.row.direction, counterpartyName: v.row.counterpartyName, externalId: v.row.externalId,
    },
  });
  await audit(tx, { firmId: ctx.firmId, userId: ctx.userId, action: "create", objectType: "Transaction", objectId: t.id, fields: ["amountEUR", "method", ...(dealId ? ["dealId"] : [])] });

  const sector = firm.sectors[0] ?? "OTHER";
  const triggers = evaluateCddTriggers({
    sector: SECTOR_KEY[sector] ?? "other",
    profile,
    history,
    newTransaction: { id: t.id, customerId, date, amountEUR: amount, method, occasional, dealId: limitDealId(dealId, ongoing) },
  });
  if (triggers.length && belowLimitClient) {
    // The deal reached the limit: the one-off client now needs checks.
    await tx.party.update({ where: { id: customerId }, data: { details: { ...(customer.details as Record<string, unknown>), oneOffBelowLimit: false, checksStartedBy: t.id } } });
  }
  for (const tr of triggers) {
    messages.push(`Client checks required: ${tr.explanation}`);
    const file = await tx.cddFile.upsert({ where: { partyId_role: { partyId: customerId, role: "CLIENT" } }, create: { firmId: ctx.firmId, partyId: customerId, role: "CLIENT" }, update: {} });
    if (file.status === "OPEN") await upsertTask(tx, { firmId: ctx.firmId, kind: "cdd-required", objectType: "CddFile", objectId: file.id, dueOn: date, article: tr.article });
  }

  if (method === "cash" && profile.nationalCashReport.enabled && profile.nationalCashReport.thresholdEUR && amount >= profile.nationalCashReport.thresholdEUR) {
    await tx.report.create({
      data: { firmId: ctx.firmId, type: "CASH", format: "draft", contentEnc: encryptField(ctx.firmId, JSON.stringify({ transactionId: t.id, amount, date })), euCoreVersion: EU_CORE_VERSION, countryProfileVersion: version },
    });
    const due = cashReportDue(date, profile);
    if (due) {
      await upsertTask(tx, { firmId: ctx.firmId, kind: "cash-report", objectType: "Transaction", objectId: t.id, dueOn: due.due, article: due.article });
      messages.push(`Report it to your FIU by ${due.due} (${profile.nationalCashReport.deadlineWorkingDays} working days).`);
    }
  }

  if (dealId && joinIds.length) {
    await tx.transaction.updateMany({ where: { id: { in: joinIds } }, data: { dealId } });
    for (const id of joinIds) await refreshFlags(tx, ctx, id);
  }
  const flags = await applyTransactionFlags(tx, ctx, t.id);
  if (dealId) {
    // The other transactions of the deal now count this one too.
    for (const other of await tx.transaction.findMany({ where: { dealId, id: { not: t.id } }, select: { id: true } })) await refreshFlags(tx, ctx, other.id);
    const report = await checkDealThreshold(tx, ctx, dealId);
    if (report) messages.push(report);
    messages.push(autoLinked ? "Linked to the client's transactions for this deal." : "Linked to the transactions you chose.");
  }
  if (flags.length) messages.push(`Needs review: ${flags.map((f) => f.message).join(" ")}`);
  return { message: messages.length ? messages.join(" ") : "Transaction recorded. No client checks, report or red flag needed." };
}
