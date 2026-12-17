"use client";

import { useState } from "react";
import { Field, SelectWithOther } from "@/components/form";

export interface PlannedDeal { clientId: string; name: string; from: string; to: string | null }
export interface LinkableTx { id: string; clientId: string; date: string; time: string | null; amountEUR: number; dealName: string | null }

const sel = "w-full rounded border border-border bg-background px-3 py-2 text-sm";
const eur = new Intl.NumberFormat("en-IE", { style: "currency", currency: "EUR" });
const CURRENCIES = ["EUR", "USD", "GBP", "CHF", "PLN", "SEK", "NOK", "DKK", "CZK", "HUF", "RON", "BGN"];

/**
 * Log Transaction fields [17 Dec 2026]: only what the record needs. Required: client, money in or out,
 * date, amount, method, reference. Optional: time, IBAN (gives the country), who paid if not the client,
 * the transaction it belongs with. The rest only appears when it applies.
 */
export function LogTransactionFields({ clients, txs, planned, defaultClient, today }: { clients: { id: string; displayName: string }[]; txs: LinkableTx[]; planned: PlannedDeal[]; defaultClient?: string; today: string }) {
  const [client, setClient] = useState(defaultClient ?? "");
  const [currency, setCurrency] = useState("EUR");
  const [dir, setDir] = useState<"" | "in" | "out">("");
  const [third, setThird] = useState(false);
  const mine = txs.filter((t) => t.clientId === client);
  const plans = planned.filter((d) => d.clientId === client);
  return (
    <>
      <Field label="Client" name="customerId">
        <select name="customerId" className={sel} aria-label="Client" value={client} onChange={(e) => setClient(e.target.value)}>
          <option value="" disabled>Choose…</option>
          {clients.map((c) => <option key={c.id} value={c.id}>{c.displayName}</option>)}
        </select>
      </Field>
      <fieldset className="space-y-1">
        <legend className="sr-only">Direction</legend>
        <div className="grid grid-cols-2 gap-2">
          {([["in", "Funds received from the client"], ["out", "Funds sent to the client"]] as const).map(([v, l]) => (
            <label key={v} className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm ${dir === v ? "border-accent bg-accent/10" : "border-border hover:border-accent"}`}>
              <input type="radio" name="direction" value={v} checked={dir === v} onChange={() => setDir(v)} required /> {l}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="grid grid-cols-[1fr_8rem] gap-2">
        <Field label="Date" name="date" type="date" defaultValue={today} />
        <Field label="Time" name="time" type="time" hint="Optional" />
      </div>
      <div className="grid grid-cols-[1fr_6.5rem] gap-2">
        <Field label="Amount" name="amountEUR" type="number" inputMode="decimal" hint="e.g. 12500.00" />
        <Field label="Currency" name="currency">
          <select name="currency" className={sel} aria-label="Currency" value={currency} onChange={(e) => setCurrency(e.target.value)}>
            {CURRENCIES.map((c) => <option key={c}>{c}</option>)}
          </select>
        </Field>
      </div>
      {currency !== "EUR" && <Field label={`Exchange rate: euros for 1 ${currency}`} name="fxRate" inputMode="decimal" hint="From the bank statement, e.g. 0.92" />}
      <SelectWithOther label="Method" name="method" defaultValue="bank-transfer" otherValue="other" options={[["bank-transfer", "Bank transfer"], ["cash", "Cash"], ["card", "Card"], ["crypto", "Crypto-assets"]]} />
      <Field label="IBAN" name="iban" hint={dir === "out" ? "Optional: the account it was paid to. We take the country from it." : "Optional: the account it came from. We take the country from it."} />
      <div className="sm:col-span-2">
        <Field label="Reference or description" name="description" hint="The bank reference or invoice number, or what it is for, e.g. deposit for the flat at 12 Main Street." />
      </div>
      <div className="space-y-2 sm:col-span-2">
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="thirdPartyPayer" checked={third} onChange={(e) => setThird(e.target.checked)} /> {dir === "out" ? "Paid to someone other than the client" : "Paid by someone other than the client"}</label>
        {third && <Field label={dir === "out" ? "Who received it" : "Who paid"} name="counterpartyName" />}
      </div>
      <fieldset className="space-y-1 sm:col-span-2" data-testid="belongs-with">
        <legend className="text-sm font-medium">Belongs with (optional)</legend>
        <input type="hidden" name="dealChoice" value="1" />
        {!client ? <p className="text-xs text-muted">Choose the client first.</p> : (
          <div key={client} className="max-h-48 space-y-1 overflow-y-auto rounded-lg border border-border p-2 text-sm">
            <label className="flex items-center gap-2"><input type="checkbox" name="deal" value="auto" defaultChecked /> Automatic <span className="text-xs text-muted">· assigned based on the deal&apos;s settings{plans.length ? ` (${plans.map((d) => d.name).slice(0, 2).join(", ")})` : ""}</span></label>
            {mine.map((t) => (
              <label key={t.id} className="flex items-center gap-2"><input type="checkbox" name="deal" value={`tx:${t.id}`} /> {t.date}{t.time ? ` ${t.time}` : ""} · {eur.format(t.amountEUR)} · {t.dealName || "not linked yet"}</label>
            ))}
            {mine.length === 0 && <p className="text-xs text-muted">This client has no other transactions yet.</p>}
          </div>
        )}
      </fieldset>
      <label className="flex items-center gap-2 self-end pb-2 text-sm"><input type="checkbox" name="occasional" /> One-off: no ongoing relationship with this client</label>
    </>
  );
}
