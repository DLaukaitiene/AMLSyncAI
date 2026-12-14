import Link from "next/link";
import { Handshake } from "lucide-react";
import { requireUser } from "@/lib/server/session";
import { withTenant } from "@/lib/server/db";
import { can } from "@/lib/auth/permissions";
import { PageTitle } from "@/components/help";
import { EmptyState } from "@/components/empty-state";
import { Chip } from "@/components/chips";
import { ActionForm, Field, Submit } from "@/components/form";
import { ActionButton } from "@/components/action-button";
import { clientFileForParties } from "@/lib/server/client-of-party";
import { toIsoDate } from "@/lib/rules/dates";
import { createDealAction, deleteDealAction, updateDealAction } from "./actions";
import { removeFromDealAction } from "../transactions/actions";

const eur = (n: number) => `€${n.toLocaleString("en-IE", { maximumFractionDigits: 2 })}`;
const sel = "w-full rounded-lg border border-border bg-background px-3 py-2 text-sm";
const GOODS: [string, string][] = [["", "Not one of these"], ["motor-vehicle", "Car or other motor vehicle"], ["aircraft", "Aircraft"], ["watercraft", "Boat or ship"]];

/** Deals: transactions combined by hand, or a deal recorded in advance (price and expected period). */
export default async function DealsPage() {
  const s = await requireUser("client.view");
  const edit = can(s.user.roles, "client.edit");
  const data = await withTenant(s.firm.id, async (tx) => {
    const firm = await tx.firm.findUniqueOrThrow({ where: { id: s.firm.id }, select: { sectors: true } });
    const deals = await tx.deal.findMany({ orderBy: { createdAt: "desc" }, take: 300, include: { transactions: { orderBy: { date: "asc" }, select: { id: true, date: true, amountEUR: true, method: true, description: true, monitorStatus: true } } } });
    const clientIds = [...new Set((await tx.cddFile.findMany({ select: { partyId: true } })).map((f) => f.partyId))];
    const parties = await tx.party.findMany({ where: { id: { in: [...new Set([...clientIds, ...deals.map((d) => d.clientId)])] } }, select: { id: true, displayName: true } });
    return {
      goods: firm.sectors.includes("HVG_TRADER"),
      deals,
      names: new Map(parties.map((p) => [p.id, p.displayName])),
      clients: parties.filter((p) => clientIds.includes(p.id)).sort((a, b) => a.displayName.localeCompare(b.displayName)),
      files: await clientFileForParties(tx, deals.map((d) => d.clientId)),
    };
  });
  const dealFields = (d?: (typeof data.deals)[number]) => (
    <>
      <Field label="Deal details" name="details" defaultValue={d?.details} hint="E.g. Sale of 12 Main Street, flat 5" />
      <Field label="Price (EUR, optional)" name="priceEUR" type="number" inputMode="decimal" defaultValue={d?.priceEUR ? String(Number(d.priceEUR)) : undefined} hint="For ongoing work: the usual amount each time." />
      <Field label="Transactions expected from (optional)" name="expectedFrom" type="date" defaultValue={d?.expectedFrom ? toIsoDate(d.expectedFrom) : undefined} />
      <Field label="Transactions expected until (optional)" name="expectedTo" type="date" defaultValue={d?.expectedTo ? toIsoDate(d.expectedTo) : undefined} hint="The client's transactions in this period join the deal automatically." />
      <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" name="ongoing" defaultChecked={d?.ongoing} /> Ongoing, no end date (e.g. monthly bookkeeping fees). Groups the transactions only: they are not added up for the limits.</label>
      {data.goods && (
        <Field label="What is sold" name="goodsCategory">
          <select name="goodsCategory" className={sel} aria-label="What is sold" defaultValue={d?.goodsCategory ?? ""}>{GOODS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        </Field>
      )}
    </>
  );
  return (
    <div className="max-w-4xl space-y-6">
      <PageTitle className="text-3xl" help={<>A deal groups the transactions that belong together, for example the deposit and the instalments for one property. Only transactions in the same deal count together for the limits.</>}>Deals</PageTitle>
      <p className="text-sm text-muted">Link transactions on the <Link href="/app/transactions" className="text-accent underline">Transactions</Link> page, or record a deal in advance here: its transactions join it automatically when they come in. For regular work such as monthly fees, tick Ongoing.</p>

      {edit && data.clients.length > 0 && (
        <details className="rounded-2xl border border-border p-4" data-testid="new-deal">
          <summary className="inline-flex cursor-pointer rounded-full bg-brand px-5 py-2 text-sm font-semibold text-brand-ink hover:brightness-105">Record a deal</summary>
          <ActionForm action={createDealAction} className="mt-3 grid gap-4 sm:grid-cols-2">
            <Field label="Client" name="clientId">
              <select name="clientId" className={sel} aria-label="Client" defaultValue=""><option value="" disabled>Choose…</option>{data.clients.map((c) => <option key={c.id} value={c.id}>{c.displayName}</option>)}</select>
            </Field>
            {dealFields()}
            <div className="sm:col-span-2"><Submit>Record deal</Submit></div>
          </ActionForm>
        </details>
      )}

      {data.deals.length === 0 ? (
        <EmptyState icon={Handshake} title="No deals yet" text="Record a deal in advance, or tick transactions on the Transactions page and link them." />
      ) : (
        <ul className="space-y-3">
          {data.deals.map((d) => {
            const received = d.transactions.reduce((n, t) => n + Number(t.amountEUR), 0);
            const price = d.priceEUR === null ? null : Number(d.priceEUR);
            const fileId = data.files.get(d.clientId);
            const name = data.names.get(d.clientId) ?? "Client";
            const [state, tone] = d.ongoing ? ["Ongoing", "green"] as const
              : price !== null && received >= price ? ["Received in full", "green"] as const
              : d.expectedTo && d.expectedTo < new Date() ? ["Expected period over", "amber"] as const
              : d.expectedTo ? ["Waiting for transactions", "grey"] as const : ["Linked", "grey"] as const;
            return (
              <li key={d.id} id={d.id} className="scroll-mt-24 rounded-2xl border border-border p-4 text-sm" data-testid="deal">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-0.5">
                    <p className="font-semibold">{d.details || "Linked transactions"}</p>
                    <p>{fileId ? <Link href={`/app/clients/${fileId}?tab=transactions`} className="text-accent hover:underline">{name}</Link> : name}</p>
                    <p className="text-muted">
                      {eur(received)} received in {d.transactions.length} {d.transactions.length === 1 ? "transaction" : "transactions"}
                      {price !== null && (d.ongoing ? <> · usually {eur(price)}</> : <> of {eur(price)}</>)}
                      {d.ongoing && d.expectedFrom ? <> · since {toIsoDate(d.expectedFrom)}, no end date</> : d.expectedFrom && d.expectedTo && <> · expected {toIsoDate(d.expectedFrom)} to {toIsoDate(d.expectedTo)}</>}
                    </p>
                  </div>
                  <Chip tone={tone}>{state}</Chip>
                </div>
                {d.transactions.length > 0 && (
                  <ol className="mt-3 divide-y divide-border rounded-xl border border-border">
                    {d.transactions.map((t, i) => (
                      <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                        <span><span className="text-muted">{i + 1}/{d.transactions.length}</span> · <span className="font-semibold">{eur(Number(t.amountEUR))}</span> <span className="text-muted">· {t.method} · {toIsoDate(t.date)}{t.description ? ` · ${t.description}` : ""}</span></span>
                        {edit && <ActionButton action={removeFromDealAction.bind(null, t.id)}>Unlink</ActionButton>}
                      </li>
                    ))}
                  </ol>
                )}
                {edit && (
                  <div className="mt-3 flex flex-wrap items-start gap-3">
                    <details className="flex-1">
                      <summary className="cursor-pointer text-accent">Edit deal</summary>
                      <ActionForm action={updateDealAction.bind(null, d.id)} className="mt-2 grid gap-3 sm:grid-cols-2">
                        {dealFields(d)}
                        <div className="sm:col-span-2"><Submit variant="secondary">Save</Submit></div>
                      </ActionForm>
                    </details>
                    <ActionButton action={deleteDealAction.bind(null, d.id)} variant="danger">Delete deal</ActionButton>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
