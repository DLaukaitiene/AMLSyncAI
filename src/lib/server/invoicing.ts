import "server-only";
import { adminDb, withTenant, type Tx } from "./db";
import { appUrl, sendEmail } from "./email";
import { securityEvent } from "./audit";
import { buildInvoice, invoiceNumber, isEu, OVERDUE_PAUSE_DAYS, PAYMENT_TERMS_DAYS, previousMonth, SELLER, type Customer } from "@/lib/billing/invoice";
import { checkVies } from "./backoffice/vies";
import { invoiceCopyName, invoicePdf } from "./invoice-pdf";
import { formatEur } from "@/lib/didit/map";
import { monthlyFeeFor, planOf, spendLimitFor, spendLimitRaisable } from "@/lib/billing/plans";

const iso = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (isoDate: string, n: number) => iso(new Date(Date.parse(isoDate + "T00:00:00Z") + n * 86_400_000));

export function customerOf(f: { name: string; homeState: string; billingName: string | null; billingAddress: string | null; billingCountry: string | null; vatId: string | null; billingCompanyCode: string | null; viesStatus?: string | null; billingOffice?: string | null; invoiceReference?: string | null; vatNotRegistered?: boolean }): Customer {
  return {
    name: f.billingName || f.name, address: f.billingAddress, country: f.billingCountry || f.homeState, vatId: f.vatNotRegistered ? null : f.vatId, companyCode: f.billingCompanyCode,
    viesValid: f.viesStatus === "valid", office: f.billingOffice ?? null, reference: f.invoiceReference ?? null,
  };
}

/** Copy of every invoice, e.g. to the founder's mailbox. */
export const INVOICE_COPY_EMAIL = process.env.INVOICE_COPY_EMAIL ?? "deimena@amlsync.com";


/**
 * Paid checks are allowed unless an invoice is overdue by more than
 * OVERDUE_PAUSE_DAYS, or this month's net spend would pass the firm's limit.
 */
export async function assertCanSpend(tx: Tx, firmId: string, cents: number, today = new Date()): Promise<void> {
  const blocked = await serviceBlock(tx, firmId);
  if (blocked) throw new SpendError(blocked);
  const cutoff = addDays(iso(today), -OVERDUE_PAUSE_DAYS);
  const overdue = await tx.invoice.findFirst({ where: { status: "issued", dueOn: { lt: cutoff } }, orderBy: { dueOn: "asc" } });
  if (overdue) throw new SpendError(`Paid checks are paused: invoice ${overdue.number} was due on ${overdue.dueOn}. Once it is paid, checks resume.`);
  const firm = await tx.firm.findUniqueOrThrow({ where: { id: firmId }, select: { spendLimitCents: true, plan: true } });
  const limit = spendLimitFor(firm.plan, firm.spendLimitCents);
  const monthStart = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
  const spent = -((await tx.creditEntry.aggregate({ where: { kind: { in: ["charge", "refund"] }, createdAt: { gte: monthStart } }, _sum: { amountCents: true } }))._sum.amountCents ?? 0);
  if (spent + cents > limit) {
    throw new SpendError(spendLimitRaisable(firm.plan)
      ? `This month's limit for paid checks (${formatEur(limit)}) is reached. Contact AMLSync to raise it.`
      : `This month's limit for paid checks on the Solo plan (${formatEur(limit)}) is reached. Paid checks start again next month, or move to Starter for a higher limit.`);
  }
}

export class SpendError extends Error {}

/**
 * Firm status set by AMLSyncAI (Backoffice §6.2): paused, suspended and closed
 * firms keep read access and their records, but cannot start new checks or screenings.
 */
export async function serviceBlock(tx: Tx, firmId: string): Promise<string | null> {
  const f = await tx.firm.findUnique({ where: { id: firmId }, select: { status: true } });
  if (!f || f.status === "active") return null;
  return f.status === "cancelled"
    ? "This subscription has ended. Your records stay available read-only until their retention period ends."
    : `New checks and screenings are ${f.status === "paused" ? "paused" : "suspended"} for your firm. Your records stay available. Contact contact@amlsync.com.`;
}

/**
 * Issues last month's invoices for every firm (idempotent: one invoice per firm and month).
 * Entries not yet invoiced are swept up, so late refunds land on the next invoice.
 */
export async function issueMonthlyInvoices(today = new Date()): Promise<{ issued: number; skipped: number }> {
  const period = previousMonth(today);
  const label = period.from.slice(0, 7);
  const firms = await adminDb.firm.findMany();
  let issued = 0, skipped = 0;
  const issuedReverseCharge: string[] = [];
  for (const f0 of firms) {
    let f = f0;
    // Reverse charge only with a VAT number that passes VIES: check again before invoicing (keep the last result if VIES is down).
    if (f.vatId && !f.vatNotRegistered && isEu(f.billingCountry || f.homeState) && (f.billingCountry || f.homeState) !== SELLER.country && !(await adminDb.invoice.findUnique({ where: { firmId_period: { firmId: f.id, period: label } } }))) {
      const before = f.viesStatus;
      const r = await checkVies(f.id).catch(() => ({ status: "unavailable" as const }));
      f = { ...f, viesStatus: r.status === "unavailable" ? before : r.status };
    }
    const done = await adminDb.$transaction(async (tx) => {
      if (await tx.invoice.findUnique({ where: { firmId_period: { firmId: f.id, period: label } } })) return false;
      const entries = await tx.creditEntry.findMany({ where: { firmId: f.id, invoiceId: null, createdAt: { lt: new Date(period.toExclusive + "T00:00:00Z") } }, orderBy: { createdAt: "asc" } });
      const customer = customerOf(f);
      const draft = buildInvoice(monthlyFeeFor(f.plan, f.customFeeCents, f.trialEndsOn, period.from, period.toExclusive, f.cancelledAt ? f.cancelledAt.toISOString().slice(0, 10) : null), planOf(f.plan).name, entries, customer);
      if (draft.netBeforeCreditCents <= 0) return false; // nothing to bill; entries roll forward
      // Continuous numbering across all firms: serialise on an advisory lock.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(424242)`;
      const seq = ((await tx.invoice.aggregate({ _max: { seq: true } }))._max.seq ?? 0) + 1;
      const issuedOn = iso(today);
      const inv = await tx.invoice.create({
        data: {
          firmId: f.id, seq, number: invoiceNumber(today.getUTCFullYear(), seq), period: label, issuedOn, dueOn: addDays(issuedOn, PAYMENT_TERMS_DAYS),
          seller: { ...SELLER }, buyer: { ...customer }, lines: draft.lines as unknown as object,
          netCents: draft.netCents, vatRateBp: draft.rateBp, vatCents: draft.vatCents, totalCents: draft.totalCents, vatNote: draft.vatNote,
        },
      });
      await tx.creditEntry.updateMany({ where: { id: { in: entries.map((e) => e.id) } }, data: { invoiceId: inv.id } });
      if (draft.carryCents > 0) {
        await tx.creditEntry.create({ data: { firmId: f.id, amountCents: draft.carryCents, kind: "carry", description: `Credit carried forward from invoice ${inv.number}`, reference: inv.id } });
      }
      return inv;
    });
    if (!done) { skipped++; continue; }
    issued++;
    if (done.vatRateBp === 0 && /reverse charge/i.test(done.vatNote ?? "")) issuedReverseCharge.push(`${done.number} · ${(done.buyer as { name: string; vatId?: string }).name} · ${(done.buyer as { vatId?: string }).vatId ?? ""} · ${formatEur(done.netCents)} net`);
    const to = f.billingEmail || (await adminDb.user.findFirst({ where: { firmId: f.id, roles: { has: "OWNER" }, deactivatedAt: null }, orderBy: { createdAt: "asc" } }))?.email;
    const pdf = await invoicePdf(done);
    const file = [{ filename: `${done.number}.pdf`, content: pdf, contentType: "application/pdf" }];
    if (to) await sendEmail(to, `AMLSync invoice ${done.number} (${period.label})`, `Your invoice ${done.number} for ${period.label} is attached: ${formatEur(done.totalCents)} incl. VAT, due on ${done.dueOn}.\n\nYou can also download it in AMLSync App under Billing: ${appUrl("/app/billing")}\n\n${SELLER.name}`, file);
    const copyName = invoiceCopyName(done);
    await sendEmail(INVOICE_COPY_EMAIL, copyName, `${copyName}\n\nInvoice ${done.number} to ${(done.buyer as { name: string }).name}: ${formatEur(done.totalCents)} incl. VAT (VAT ${done.vatRateBp / 100} %${done.vatNote ? `, ${done.vatNote}` : ""}), due on ${done.dueOn}.${to ? ` Sent to ${to}.` : " No invoice email on file: send it yourself."}`, [{ filename: `${copyName}.pdf`, content: pdf, contentType: "application/pdf" }]);
    await securityEvent({ firmId: f.id, kind: "invoice-issued", details: { number: done.number, total: done.totalCents } });
  }
  // EC Sales List (recapitulative statement): reverse-charge invoices to EU businesses must be reported to the VMI.
  const rc = issuedReverseCharge.filter(Boolean);
  if (rc.length) await sendEmail(INVOICE_COPY_EMAIL, `EC Sales List: ${rc.length} reverse-charge invoice(s) for ${period.label}`, `These invoices were issued without VAT under the reverse charge. Report them in the EC Sales List (recapitulative statement) to the VMI:\n\n${rc.join("\n")}\n\nAsk your accountant for the form and deadline.`);
  return { issued, skipped };
}

export async function firmInvoices(firmId: string) {
  return withTenant(firmId, (tx) => tx.invoice.findMany({ orderBy: { seq: "desc" } }));
}

/**
 * Asks each new firm once, before its first invoice, for its invoice details
 * (legal name, address, company code, country/office, VAT number or "not
 * VAT-registered", invoice email, PO/reference). Sent once per firm.
 */
export async function requestInvoiceDetails(): Promise<{ sent: number }> {
  const firms = await adminDb.firm.findMany({ where: { status: "active", billingConfirmedAt: null }, select: { id: true, name: true } });
  let sent = 0;
  for (const f of firms) {
    if (await adminDb.invoice.count({ where: { firmId: f.id } })) continue;
    if (await adminDb.securityEvent.count({ where: { firmId: f.id, kind: "billing-details-requested" } })) continue;
    const owner = await adminDb.user.findFirst({ where: { firmId: f.id, roles: { has: "OWNER" }, deactivatedAt: null }, orderBy: { createdAt: "asc" } });
    if (!owner) continue;
    await sendEmail(owner.email, "AMLSync App: your invoice details", [
      `Before we send ${f.name}'s first invoice, please add your invoice details in AMLSync App under Billing → Invoice details:`,
      "",
      "- full legal name and registered address",
      "- company code",
      "- country where the business is established (if you have several, which office receives the service)",
      "- VAT number, or confirm that you aren't VAT-registered",
      "- email for invoices, and any PO or reference number you need on the invoice",
      "",
      appUrl("/app/billing#invoice-details"),
      "",
      SELLER.name,
    ].join("\n"));
    await securityEvent({ firmId: f.id, kind: "billing-details-requested" });
    sent++;
  }
  return { sent };
}
