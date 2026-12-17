"use client";

import { useState } from "react";
import { Field } from "@/components/form";

export interface PlannedDeal { clientId: string; name: string; from: string; to: string | null }
export interface LinkableTx { id: string; clientId: string; date: string; time: string | null; amountEUR: number; dealName: string | null }

const sel = "w-full rounded border border-border bg-background px-3 py-2 text-sm";
const eur = new Intl.NumberFormat("en-IE", { style: "currency", currency: "EUR" });

/** Log Transaction: Client + "Link to". Only the chosen client's transactions are offered, named date and time · amount · deal. */
export function LogClientLink({ clients, txs, planned, defaultClient }: { clients: { id: string; displayName: string }[]; txs: LinkableTx[]; planned: PlannedDeal[]; defaultClient?: string }) {
  const [client, setClient] = useState(defaultClient ?? "");
  const mine = txs.filter((t) => t.clientId === client);
  const plans = planned.filter((d) => d.clientId === client);
  const hint = !client ? "Choose the client first."
    : plans.length
      ? `Automatic: joins a planned deal when the date falls in its period (${plans.slice(0, 2).map((d) => `“${d.name}”, ${d.from} to ${d.to ?? "ongoing"}`).join("; ")}). Otherwise it stays on its own.`
      : "Automatic: this client has no planned deal, so it stays on its own. To group it, pick the transaction it belongs with.";
  return (
    <>
      <Field label="Client" name="customerId">
        <select name="customerId" className={sel} aria-label="Client" value={client} onChange={(e) => setClient(e.target.value)}>
          <option value="" disabled>Choose…</option>
          {clients.map((c) => <option key={c.id} value={c.id}>{c.displayName}</option>)}
        </select>
      </Field>
      <Field label="Link to (optional)" name="deal" hint={hint}>
        <select key={client} name="deal" className={sel} aria-label="Link to" defaultValue="auto" disabled={!client}>
          <option value="auto">Automatic</option>
          <option value="none">Don&apos;t link</option>
          {mine.length > 0 && (
            <optgroup label="Same deal as">
              {mine.map((t) => <option key={t.id} value={`tx:${t.id}`}>{t.date}{t.time ? ` ${t.time}` : ""} · {eur.format(t.amountEUR)} · {t.dealName || "not linked yet"}</option>)}
            </optgroup>
          )}
        </select>
      </Field>
    </>
  );
}
