import type { Prisma } from "@prisma/client";
import { FilterForm } from "@/components/filter-form";
import { matches } from "@/lib/search";
import Link from "next/link";
import { FilePicker } from "@/components/file-picker";
import { ArrowLeftRight, Link2, Paperclip } from "lucide-react";
import { LinkSelectBar } from "@/components/link-select-bar";
import { LogClientLink, type LinkableTx, type PlannedDeal } from "@/components/log-client-link";
import { requireUser } from "@/lib/server/session";
import { withTenant } from "@/lib/server/db";
import { can } from "@/lib/auth/permissions";
import { ActionForm, CountryField, Field, SelectWithOther, Submit } from "@/components/form";
import { Chip, type Tone } from "@/components/chips";
import { EmptyState } from "@/components/empty-state";
import { toIsoDate } from "@/lib/rules/dates";
import { REVIEW_MAX_BYTES, REVIEW_MAX_FILES } from "@/lib/transactions/format";
import { normalizeFlags, NEEDS_REVIEW_WHERE, RULE_IDS } from "@/lib/monitoring/rules";
import { clientFileForParties } from "@/lib/server/client-of-party";
import { combineAction, deleteTransactionByMistakeAction, logTransactionAction, removeFromDealAction, reviewTransactionAction, saveLinkAction, unlinkAllAction } from "./actions";
import { ActionButton } from "@/components/action-button";
import { dealPositions } from "@/lib/server/deals";
import { PageTitle } from "@/components/help";
import { transactionDeleteBlocker } from "@/lib/server/mistake-delete";

/**
 * Transaction Monitoring (ClearAML's layout; AMLR Art. 26): every transaction in
 * one log, red flags raised automatically, and a written reason for every
 * review decision. Escalation goes to the Compliance Officer as an internal
 * suspicion report — the CO decides whether to report to the FIU.
 */
const STATUS: Record<string, [string, Tone]> = {
  flagged: ["Needs review", "red"], pending: ["Needs review", "amber"], clear: ["No flags", "grey"], investigated: ["Reported internally", "red"], cleared: ["Reviewed", "green"],
};
/** "review" = every transaction with a flag that nobody has reviewed yet (high, medium or low). */
const FILTERS = ["all", "review", "cleared", "investigated", "clear"] as const;
const FILTER_LABEL: Record<string, string> = { all: "All statuses", review: "Needs review", cleared: "Reviewed", investigated: "Reported internally", clear: "No flags" };
const SEV_TONE: Record<string, string> = { high: "text-red-800 dark:text-red-300", medium: "text-amber-800 dark:text-amber-300", low: "text-muted" };
const eur = (n: number) => `€${n.toLocaleString("en-IE", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
const sel = "w-full rounded border border-border bg-background px-3 py-2 text-sm";

export default async function TransactionsPage({ searchParams }: { searchParams: Promise<{ status?: string; q?: string; client?: string; rule?: string; severity?: string; batch?: string; log?: string; linked?: string; review?: string; select?: string; deleted?: string }> }) {
  const s = await requireUser("client.view");
  const sp = await searchParams;
  const asked = sp.status === "flagged" || sp.status === "pending" ? "review" : sp.status ?? ""; // old links
  const status = (FILTERS as readonly string[]).includes(asked) ? asked : "all";
  const q = sp.q?.trim();
  if (sp.client && !/^[0-9a-f-]{36}$/i.test(sp.client)) sp.client = undefined;
  if (sp.batch && !/^[0-9a-f-]{36}$/i.test(sp.batch)) sp.batch = undefined;
  const rule = (RULE_IDS as string[]).includes(sp.rule ?? "") ? sp.rule! : "";
  const severity = ["high", "medium", "low"].includes(sp.severity ?? "") ? sp.severity! : "";
  const focus = sp.review && /^[0-9a-f-]{36}$/i.test(sp.review) ? sp.review : null; // "Review" opens this transaction alone
  const r = s.user.roles;
  const selecting = sp.select === "1" && !focus;
  const data = await withTenant(s.firm.id, async (tx) => {
    const firm = await tx.firm.findUniqueOrThrow({ where: { id: s.firm.id }, select: { txCashThresholdEUR: true, txHighValueThresholdEUR: true, txRulesOff: true } });
    const parties = (await tx.party.findMany({ select: { id: true, displayName: true } })).filter((p) => matches(p.displayName, q ?? "")); // any case, accents ignored
    const where = {
        AND: [status === "review" ? NEEDS_REVIEW_WHERE : status === "clear" ? { OR: [{ monitorStatus: "clear" }, { monitorStatus: "pending", flags: { equals: [] } }] } : status !== "all" ? { monitorStatus: status } : {}],
        ...(sp.client ? { customerId: sp.client } : {}),
        ...(sp.batch ? { importBatchId: sp.batch } : {}),
        ...(rule || severity ? { flags: { array_contains: [{ ...(rule ? { rule } : {}), ...(severity ? { severity } : {}) }] } } : {}),
        ...(q ? { OR: [{ customerId: { in: parties.map((p) => p.id) } }, { description: { contains: q, mode: "insensitive" as const } }] } : {}),
    } satisfies Prisma.TransactionWhereInput;
    const include = { deal: { select: { id: true, details: true, priceEUR: true, expectedFrom: true, expectedTo: true, ongoing: true } } };
    // Reported internally (report still open) and needs-review come first whatever their date, then the newest.
    const top = focus
      ? await tx.transaction.findMany({ where: { id: focus }, include })
      : await tx.transaction.findMany({ where: { AND: [where, { OR: [{ monitorStatus: "investigated" }, NEEDS_REVIEW_WHERE] }] }, orderBy: { date: "desc" }, take: 500, include });
    const rest = focus ? [] : await tx.transaction.findMany({ where: { AND: [where, { id: { notIn: top.map((t) => t.id) } }] }, orderBy: { date: "desc" }, take: 300, include });
    const caseIds = [...new Set(top.map((t) => t.caseId).filter((c): c is string => !!c))];
    const openCases = new Set(caseIds.length ? (await tx.case.findMany({ where: { id: { in: caseIds }, status: { notIn: ["resolved", "closed"] } }, select: { id: true } })).map((c) => c.id) : []);
    const rank = (x: { monitorStatus: string; flags: unknown; caseId: string | null }) =>
      x.monitorStatus === "investigated" ? (x.caseId && openCases.has(x.caseId) ? 3 : 0) : x.monitorStatus === "flagged" ? 2 : x.monitorStatus === "pending" && normalizeFlags(x.flags).length ? 1 : 0;
    const all = [...top, ...rest].sort((a, b) => rank(b) - rank(a) || b.date.getTime() - a.date.getTime());
    const sums = await tx.transaction.aggregate({ _sum: { amountEUR: true }, _count: true });
    const counts = { review: await tx.transaction.count({ where: NEEDS_REVIEW_WHERE }), cleared: await tx.transaction.count({ where: { monitorStatus: { in: ["cleared", "investigated"] } } }) };
    const names = new Map((await tx.party.findMany({ where: { id: { in: [...new Set(all.map((t) => t.customerId))] } }, select: { id: true, displayName: true } })).map((p) => [p.id, p.displayName]));
    const clientIds = [...new Set((await tx.cddFile.findMany({ select: { partyId: true } })).map((f) => f.partyId))];
    const clients = (await tx.party.findMany({ where: { id: { in: clientIds } }, select: { id: true, displayName: true } })).sort((a, b) => a.displayName.localeCompare(b.displayName));
    const linkable: LinkableTx[] = sp.log === "1"
      ? (await tx.transaction.findMany({ orderBy: [{ date: "desc" }, { createdAt: "desc" }], take: 500, select: { id: true, customerId: true, date: true, time: true, amountEUR: true, deal: { select: { details: true } } } }))
          .map((t) => ({ id: t.id, clientId: t.customerId, date: toIsoDate(t.date), time: t.time, amountEUR: Number(t.amountEUR), dealName: t.deal?.details || null }))
      : [];
    const planned: PlannedDeal[] = sp.log === "1"
      ? (await tx.deal.findMany({ where: { expectedFrom: { not: null }, OR: [{ expectedTo: { gte: new Date(Date.now() - 365 * 86_400_000) } }, { ongoing: true }] }, select: { clientId: true, details: true, expectedFrom: true, expectedTo: true, ongoing: true } }))
          .map((d) => ({ clientId: d.clientId, name: d.details || "deal", from: toIsoDate(d.expectedFrom!), to: d.ongoing || !d.expectedTo ? null : toIsoDate(d.expectedTo) }))
      : [];
    const dealIds = [...new Set(all.map((t) => t.dealId).filter((d): d is string => !!d))];
    const inDeals = dealIds.length ? await tx.transaction.findMany({ where: { dealId: { in: dealIds } }, select: { id: true, dealId: true, date: true, caseId: true, monitorStatus: true } }) : [];
    const positions = dealPositions(inDeals);
    const reportedDeals = new Set(inDeals.filter((x) => x.monitorStatus === "investigated").map((x) => x.dealId!));
    // Per deal: transactions not yet in an internal report (they can be reported together).
    const unreported = new Map<string, string[]>();
    for (const x of inDeals) if (!x.caseId) unreported.set(x.dealId!, [...(unreported.get(x.dealId!) ?? []), x.id]);
    const linked = sp.linked && /^[0-9a-f-]{36}$/i.test(sp.linked)
      ? await tx.deal.findUnique({ where: { id: sp.linked }, include: { transactions: { orderBy: [{ date: "asc" }, { id: "asc" }], select: { id: true, date: true, amountEUR: true, method: true, description: true } } } })
      : null;
    const firmSectors = (await tx.firm.findUniqueOrThrow({ where: { id: s.firm.id }, select: { sectors: true } })).sectors;
    const docIds = all.flatMap((t) => t.attachments);
    const docs = new Map((docIds.length ? await tx.document.findMany({ where: { id: { in: docIds } }, select: { id: true, fileName: true, malwareScan: true } }) : []).map((d) => [d.id, d]));
    return { reportedDeals, unreported, firm, linked, linkedClient: linked ? (await tx.party.findUnique({ where: { id: linked.clientId }, select: { displayName: true } }))?.displayName ?? "Client" : null, goods: firmSectors.includes("HVG_TRADER"), docs, all, sums, counts, names, clients, linkable, planned, positions, files: await clientFileForParties(tx, all.map((t) => t.customerId)) };
  });
  const qs = (st: string) => `/app/transactions?${new URLSearchParams({ ...(st !== "all" ? { status: st } : {}), ...(q ? { q } : {}), ...(sp.client ? { client: sp.client } : {}), ...(rule ? { rule } : {}), ...(severity ? { severity } : {}) })}`;
  const manage = can(r, "approve.compliance");
  const edit = can(r, "client.edit");
  const card = "rounded-2xl border border-border bg-surface p-4";
  const renderRow = (t: (typeof data.all)[number]) => {
            const flags = normalizeFlags(t.flags);
            const [label, tone] = t.monitorStatus === "pending" && !flags.length ? STATUS.clear : STATUS[t.monitorStatus] ?? STATUS.pending;
            const amount = Number(t.amountEUR);
            const fileId = data.files.get(t.customerId);
            const others = t.dealId ? (data.unreported.get(t.dealId) ?? []).filter((x) => x !== t.id).length : 0;
            const flagList = <ul className="space-y-1" data-testid="flags">{flags.map((f, i) => <li key={i} className={SEV_TONE[f.severity] ?? ""}><span className="font-semibold">{f.rule}</span> · {f.severity} · {f.message}</li>)}</ul>;
            return (
              <li key={t.id} className={`rounded-2xl border p-4 text-sm ${t.monitorStatus === "investigated" ? "border-2 border-red-500 dark:border-red-500" : t.monitorStatus === "flagged" ? "border-red-300 dark:border-red-800" : t.monitorStatus === "pending" && flags.length ? "border-amber-300 dark:border-amber-800" : "border-border"}`} data-testid="transaction">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-0.5">
                    <p>
                      {edit && selecting && <input type="checkbox" name="ids" value={t.id} form="combine" data-client={t.customerId} aria-label={`Select to link: ${eur(amount)} on ${toIsoDate(t.date)}`} className="mr-2 h-5 w-5 align-middle accent-[var(--color-accent)] disabled:opacity-30" />}
                      <span className="font-semibold">{eur(amount)}</span>{" "}
                      <span className="text-muted">· {t.method}{t.fromCountry ? ` · from ${t.fromCountry}` : ""}{t.thirdPartyPayer ? " · third-party payer" : ""} · {toIsoDate(t.date)}</span>
                    </p>
                    <p>
                      {fileId ? <Link href={`/app/clients/${fileId}?tab=transactions`} className="font-medium text-accent hover:underline">{data.names.get(t.customerId) ?? "Client"}</Link> : <span className="font-medium">{data.names.get(t.customerId) ?? "Client"}</span>}
                    </p>
                    {t.description && <p className="text-muted">{t.description}</p>}
                    {t.deal && (
                      <p className="text-xs" data-testid="linked">
                        <span className="font-semibold">Linked {data.positions.get(t.id)}</span>
                        <span className="text-muted">{t.deal.details ? ` · ${t.deal.details}` : ""}{t.deal.priceEUR ? ` · ${t.deal.ongoing ? "usually" : "price"} ${eur(Number(t.deal.priceEUR))}` : ""}{t.deal.ongoing ? " · ongoing" : t.deal.expectedFrom && t.deal.expectedTo ? ` · expected ${toIsoDate(t.deal.expectedFrom)} to ${toIsoDate(t.deal.expectedTo)}` : ""}</span>
                        {" · "}<Link href={`/app/transactions?linked=${t.deal.id}`} scroll={false} className="text-accent underline">{edit ? "Deal details" : "See linked"}</Link>
                        {t.monitorStatus !== "investigated" && data.reportedDeals.has(t.deal.id) && <span className="ml-2 font-semibold text-red-600 dark:text-red-400" data-testid="linked-reported">· A linked transaction was reported internally</span>}
                      </p>
                    )}
                  </div>
                  {flags.length > 0 ? (
                    <span tabIndex={0} className="group relative cursor-help outline-none" aria-label={`${label}: ${flags.length} rule(s) triggered`}>
                      <Chip tone={tone}>{label}</Chip> <span className="text-xs text-muted underline decoration-dotted">{flags.length} {flags.length === 1 ? "rule" : "rules"}</span>
                      <span role="tooltip" className="absolute right-0 top-full z-20 mt-1 hidden w-80 max-w-[80vw] rounded-xl border border-border bg-background p-3 text-xs shadow-lg group-hover:block group-focus:block">{flagList}</span>
                    </span>
                  ) : <Chip tone={tone}>{label}</Chip>}
                </div>
                {t.attachments.length > 0 && (
                  <ul className="mt-2 flex flex-wrap gap-2 text-xs" data-testid="attachments" aria-label="Attached files">
                    {t.attachments.map((id) => data.docs.get(id)).filter((d) => d).map((d) => (
                      <li key={d!.id}>
                        {d!.malwareScan === "clean" ? (
                          <a href={`/api/files/${d!.id}`} className="inline-flex max-w-[16rem] items-center gap-1.5 rounded-full border border-border px-3 py-1 hover:border-accent">
                            <Paperclip aria-hidden className="h-3.5 w-3.5 shrink-0 text-accent" /><span className="truncate">{d!.fileName}</span>
                          </a>
                        ) : (
                          <span className="inline-flex max-w-[16rem] items-center gap-1.5 rounded-full border border-border px-3 py-1 text-muted">
                            <Paperclip aria-hidden className="h-3.5 w-3.5 shrink-0" /><span className="truncate">{d!.fileName}</span> · {d!.malwareScan === "pending" ? "being checked" : "blocked"}
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
                {t.reviewNote && t.monitorStatus !== "investigated" && <p className="mt-2 whitespace-pre-line text-xs text-muted">{t.reviewNote}</p>}
                {t.caseId && can(r, "case.view") && <Link href={`/app/cases/${t.caseId}`} className="mt-2 inline-flex rounded-full border border-accent px-4 py-1.5 text-sm font-semibold text-accent hover:bg-accent/10">Open the report</Link>}
                {edit && t.monitorStatus !== "investigated" && !focus && (
                  <Link href={`${qs(status)}${qs(status).endsWith("?") ? "" : "&"}review=${t.id}`} className="mt-2 inline-flex rounded-full border border-accent px-4 py-1.5 text-sm font-semibold text-accent hover:bg-accent/10">Review</Link>
                )}
                {edit && t.monitorStatus !== "investigated" && focus === t.id && (
                  <div className="mt-3">
                    <ActionForm action={reviewTransactionAction.bind(null, t.id)} className="mt-2 space-y-2 rounded-lg border border-border p-3">
                      {flags.length > 0 && <div className="rounded-lg bg-surface p-2 text-xs"><p className="mb-1 font-semibold">Why it was flagged</p>{flagList}</div>}
                      <p className="text-xs text-muted">Does this transaction make sense for this client? If yes, mark it as reviewed. If something seems wrong, report it to the Compliance Officer. Either way, write down why.</p>
                      <fieldset className="group space-y-1">
                        <legend className="sr-only">Decision</legend>
                        {manage && t.monitorStatus !== "cleared" && <label className="flex items-center gap-2"><input type="radio" name="action" value="clear" /> Nothing suspicious: mark as reviewed</label>}
                        {can(r, "case.raise") && <label className="flex items-center gap-2"><input type="radio" name="action" value="raise" /> Suspicious: report to the Compliance Officer</label>}
                        {can(r, "case.raise") && others > 0 && (
                          <fieldset className="ml-6 hidden space-y-1 text-xs group-has-[[value=raise]:checked]:block" data-testid="report-scope">
                            <legend className="text-muted">If you report it, include:</legend>
                            <label className="flex items-center gap-2"><input type="radio" name="scope" value="one" defaultChecked /> Only this transaction</label>
                            <label className="flex items-center gap-2"><input type="radio" name="scope" value="all" /> All linked transactions ({others + 1})</label>
                          </fieldset>
                        )}
                        {!manage && t.monitorStatus !== "flagged" && <label className="flex items-center gap-2"><input type="radio" name="action" value="flag" /> Ask the Compliance Officer to look at it</label>}
                      </fieldset>
                      <Field label="Reason" name="note" required hint="Kept in the record and the audit trail." />
                      <div className="space-y-1">
                        <p className="text-sm font-medium">Supporting files <span className="font-normal text-muted">(optional)</span></p>
                        <FilePicker name="files" accept=".pdf,.jpg,.jpeg,.png,.heic,.docx" label="Add files" max={REVIEW_MAX_FILES} maxBytes={REVIEW_MAX_BYTES}
                          hint={`Up to ${REVIEW_MAX_FILES} files, ${REVIEW_MAX_BYTES / 1024 / 1024} MB in total: PDF, JPG, PNG, HEIC or Word. Saved to the client's documents.`} />
                      </div>
                      <Submit variant="secondary">Record decision</Submit>
                    </ActionForm>
                    {!transactionDeleteBlocker(t) && (
                      <details className="mt-3 text-sm" data-testid="delete-transaction">
                        <summary className="cursor-pointer text-muted underline">Recorded this transaction by mistake?</summary>
                        <ActionForm action={deleteTransactionByMistakeAction.bind(null, t.id)} className="mt-2 space-y-2 rounded-xl border border-red-300 p-3">
                          <p className="text-muted">Only possible before it is reviewed or reported. The deletion and your reason are kept in the audit trail.</p>
                          <Field label="Reason" name="reason" required hint="e.g. duplicate, or wrong client" />
                          <Submit variant="danger">Delete transaction</Submit>
                        </ActionForm>
                      </details>
                    )}
                  </div>
                )}
              </li>
            );
  };
  if (focus) {
    const back = qs(status);
    return (
      <div className="space-y-6">
        <Link href={back} className="text-sm text-accent underline">← All transactions</Link>
        <PageTitle className="text-3xl">Review transaction</PageTitle>
        {data.all.length ? <ul className="max-w-3xl space-y-2">{data.all.map(renderRow)}</ul> : <p className="text-sm text-muted">This transaction was not found.</p>}
      </div>
    );
  }
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <PageTitle className="text-3xl">Transaction Monitoring</PageTitle>
        {edit && (
          <div className="flex gap-2">
            {data.clients.length > 0 && <Link href={`${qs(status)}${qs(status).endsWith("?") ? "" : "&"}log=1`} scroll={false} className="rounded-full bg-brand px-5 py-2 text-sm font-semibold text-brand-ink hover:brightness-105">Log Transaction</Link>}
            <Link href="/app/transactions/import" className="rounded-full border border-border px-5 py-2 text-sm font-semibold hover:border-accent">Import</Link>
          </div>
        )}
      </div>
      {edit && data.clients.length === 0 && (
        <p className="rounded-2xl border border-dashed border-border p-4 text-sm text-muted"><Link href="/app/clients/new" className="text-accent underline">Add a client</Link> first, then log their transactions here.</p>
      )}

      <ul className="grid grid-cols-2 gap-4 lg:grid-cols-3">
        <li><Link href={qs("all")} className={`block h-full ${card} hover:border-accent`}><span className="block text-sm text-muted">All transactions</span><span className="block font-[family-name:var(--font-heading)] text-2xl font-extrabold">{eur(Number(data.sums._sum.amountEUR ?? 0))}</span><span className="text-xs text-muted">{data.sums._count} {data.sums._count === 1 ? "transaction" : "transactions"}</span></Link></li>
        <li><Link href={qs("review")} className={`block h-full ${card} hover:border-accent`}><span className="block text-sm text-muted">Needs review</span><span className={`block font-[family-name:var(--font-heading)] text-2xl font-extrabold ${data.counts.review ? "text-red-700 dark:text-red-300" : ""}`}>{data.counts.review}</span><span className="text-xs text-muted">Flagged by the rules, not yet reviewed</span></Link></li>
        <li><Link href={qs("cleared")} className={`block h-full ${card} hover:border-accent`}><span className="block text-sm text-muted">Reviewed</span><span className="block font-[family-name:var(--font-heading)] text-2xl font-extrabold">{data.counts.cleared}</span><span className="text-xs text-muted">With a written reason</span></Link></li>
      </ul>


      <div className="flex flex-wrap items-center justify-between gap-3">
      <FilterForm className="flex flex-wrap items-center gap-2" label="Search transactions">
        <input name="q" defaultValue={q} placeholder="Search client or description" aria-label="Search transactions" className="w-full max-w-xs rounded-lg border border-border bg-background px-3 py-2 text-sm" />
        <select name="status" defaultValue={status} aria-label="Status" className="rounded-lg border border-border bg-background px-3 py-2 text-sm">
          {FILTERS.map((f) => <option key={f} value={f}>{FILTER_LABEL[f]}</option>)}
        </select>
        {rule && <input type="hidden" name="rule" value={rule} />}
        <select name="severity" defaultValue={severity} aria-label="Severity" className="rounded-lg border border-border bg-background px-3 py-2 text-sm">
          <option value="">Any severity</option><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option>
        </select>
        {sp.client && <input type="hidden" name="client" value={sp.client} />}
        {(q || status !== "all" || sp.client || rule || severity || sp.batch) && <Link href="/app/transactions" className="px-2 text-sm text-accent underline">Clear</Link>}
      </FilterForm>
      {edit && data.all.length > 1 && !selecting && (
        <Link href={`${qs(status)}${qs(status).endsWith("?") ? "" : "&"}select=1`} className="inline-flex items-center gap-2 rounded-full border-2 border-accent px-4 py-2 text-sm font-semibold text-accent hover:bg-accent/10" data-testid="link-start">
          <Link2 aria-hidden className="h-4 w-4" />Link single-deal transactions
        </Link>
      )}
      </div>
      {sp.deleted === "1" && <p role="status" className="rounded-lg border border-border bg-surface px-3 py-2 text-sm">Transaction deleted. The deletion and your reason are kept in the audit trail.</p>}
      {selecting && <p className="rounded-xl border border-accent bg-accent/10 p-3 text-sm" role="status" data-testid="link-prompt">Select the transactions of one client that belong to the same deal, then press <span className="font-semibold">Confirm</span> at the bottom.</p>}
      {selecting && <ActionForm id="combine" action={combineAction} className="text-sm"><LinkSelectBar cancelHref={qs(status)} /></ActionForm>}

      {data.all.length === 0 ? (
        <EmptyState icon={ArrowLeftRight} title="No transactions here" text="Record transactions with Log Transaction or Import. Cash, high-value and unusual transactions are flagged automatically." />
      ) : (
        <>
          <ul className="space-y-2">{data.all.map(renderRow)}</ul>
        </>
      )}

      <p className="text-sm text-muted">{RULE_IDS.length - (data.firm.txRulesOff?.length ?? 0)} of {RULE_IDS.length} red-flag rules are on. <Link href="/app/settings/transaction-monitoring" className="text-accent underline">Adjust the rules in Settings</Link></p>
      {edit && sp.log === "1" && data.clients.length > 0 && (
        <div role="dialog" aria-modal="true" aria-labelledby="log-title" className="fixed inset-0 z-40 flex items-start justify-center overflow-y-auto bg-black/40 p-4" data-testid="log-dialog">
          <div id="log" className="mt-12 w-full max-w-2xl space-y-4 rounded-2xl border border-border bg-background p-5 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <h2 id="log-title" className="font-[family-name:var(--font-heading)] text-xl font-bold">Log Transaction</h2>
              <Link href={qs(status)} scroll={false} className="rounded-full border border-border px-3 py-1 text-sm hover:border-accent" aria-label="Close">Close</Link>
            </div>
              <ActionForm action={logTransactionAction} className="grid gap-4 sm:grid-cols-2">
                <LogClientLink clients={data.clients} txs={data.linkable} planned={data.planned} defaultClient={sp.client} />
                <div className="grid grid-cols-[1fr_8rem] gap-2"><Field label="Date" name="date" type="date" defaultValue={toIsoDate(new Date())} /><Field label="Time (optional)" name="time" type="time" /></div>
                <Field label="Amount" name="amountEUR" type="number" inputMode="decimal" hint="Dot for decimals, e.g. 12500.00" />
                <Field label="Currency" name="currency" defaultValue="EUR" hint="3 letters, e.g. EUR, USD" />
                <Field label="Exchange rate (only if not EUR)" name="fxRate" inputMode="decimal" hint="Euros per 1 unit of the currency, e.g. 0.92" />
                <SelectWithOther label="Method" name="method" defaultValue="bank-transfer" otherValue="other" options={[["bank-transfer", "Bank transfer"], ["cash", "Cash"], ["card", "Card"], ["crypto", "Crypto-assets"]]} />
                <CountryField label="Funds come from (country)" name="fromCountry" />
                <Field label="Description" name="description" hint="E.g. deposit for the flat at 12 Main Street" />
                <Field label="Direction" name="direction">
                  <select name="direction" className={sel} aria-label="Direction" defaultValue=""><option value="">—</option><option value="in">Received (in)</option><option value="out">Paid out (out)</option></select>
                </Field>
                <Field label="Counterparty name" name="counterpartyName" hint="Who paid or was paid, if not the client" />
                <Field label="Your reference" name="externalId" hint="Invoice number or bank reference" />
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="thirdPartyPayer" /> Paid by someone other than the client</label>
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="occasional" /> Occasional transaction (no ongoing relationship)</label>
                <div className="sm:col-span-2"><Submit>Record Transaction</Submit></div>
              </ActionForm>
          </div>
        </div>
      )}
      {data.linked && (() => {
        const l = data.linked;
        const close = qs(status);
        const received = l.transactions.reduce((n, t) => n + Number(t.amountEUR), 0);
        return (
          <div role="dialog" aria-modal="true" aria-labelledby="linked-title" className="fixed inset-0 z-40 flex items-start justify-center overflow-y-auto bg-black/40 p-4" data-testid="linked-card">
            <div className="mt-12 w-full max-w-2xl space-y-4 rounded-2xl border border-border bg-background p-5 shadow-xl">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 id="linked-title" className="font-[family-name:var(--font-heading)] text-xl font-bold">Linked transactions</h2>
                  <p className="text-sm text-muted">{data.linkedClient} · {eur(received)} in {l.transactions.length} {l.transactions.length === 1 ? "transaction" : "transactions"}{l.priceEUR ? (l.ongoing ? `, usually ${eur(Number(l.priceEUR))}` : ` of ${eur(Number(l.priceEUR))}`) : ""}. {l.ongoing ? "Ongoing: grouped, not added up for the limits." : "They count together for the limits."}</p>
                </div>
                <Link href={close} scroll={false} className="rounded-full border border-border px-3 py-1 text-sm hover:border-accent" aria-label="Close">Close</Link>
              </div>
              <ol className="divide-y divide-border rounded-xl border border-border text-sm">
                {l.transactions.map((t, i) => (
                  <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                    <span><span className="text-muted">{i + 1}/{l.transactions.length}</span> · <span className="font-semibold">{eur(Number(t.amountEUR))}</span> <span className="text-muted">· {t.method} · {toIsoDate(t.date)}{t.description ? ` · ${t.description}` : ""}</span></span>
                    {edit && <ActionButton action={removeFromDealAction.bind(null, t.id)}>Unlink</ActionButton>}
                  </li>
                ))}
              </ol>
              {edit && (
                <ActionForm action={saveLinkAction.bind(null, l.id)} className="grid gap-3 sm:grid-cols-2">
                  <Field label="Deal details" name="details" defaultValue={l.details} hint="E.g. Sale of 12 Main Street, flat 5" />
                  <Field label="Price (EUR, optional)" name="priceEUR" type="number" inputMode="decimal" defaultValue={l.priceEUR ? String(Number(l.priceEUR)) : undefined} />
                  <Field label="More transactions expected from (optional)" name="expectedFrom" type="date" defaultValue={l.expectedFrom ? toIsoDate(l.expectedFrom) : undefined} />
                  <Field label="More transactions expected until (optional)" name="expectedTo" type="date" defaultValue={l.expectedTo ? toIsoDate(l.expectedTo) : undefined} hint="The client's transactions in this period link here automatically." />
                  <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" name="ongoing" defaultChecked={l.ongoing} /> Ongoing, no end date (e.g. monthly fees). Groups only: not added up for the limits.</label>
                  {data.goods && (
                    <Field label="What is sold" name="goodsCategory">
                      <select name="goodsCategory" className={sel} aria-label="What is sold" defaultValue={l.goodsCategory ?? ""}><option value="">Not one of these</option><option value="motor-vehicle">Car or other motor vehicle</option><option value="aircraft">Aircraft</option><option value="watercraft">Boat or ship</option></select>
                    </Field>
                  )}
                  <div className="flex flex-wrap items-center gap-3 sm:col-span-2"><Submit>Save</Submit></div>
                </ActionForm>
              )}
              {edit && <ActionButton action={unlinkAllAction.bind(null, l.id)} variant="danger">Unlink all</ActionButton>}
            </div>
          </div>
        );
      })()}
    </div>
  );
}
