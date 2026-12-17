"use client";

import { useActionState } from "react";
import { CountryField, type ActionState } from "@/components/form";
import { ActionButton } from "@/components/action-button";
import { buySearchPackAction, kybRetrieveAction, kybSearchAction } from "../actions";
import { Help } from "@/components/help";

type Candidate = { id: string; name: string; registrationNumber: string | null; status: string | null; type: string | null; address: string | null };

/** Choose the level, search the register on that level's tier, then retrieve the right company (paid). */
type SearchInfo = { blocked: boolean; remaining: number; message: string | null; recent: { at: string; query: string; country: string; results: { name: string; registrationNumber: string | null }[] }[] } | null;

export function KybSearch({ fileId, name, registrationNumber, country, litePrice, fullPrice, packPrice, ownersRecorded, search }: { fileId: string; name: string; registrationNumber: string; country: string; litePrice: string; fullPrice: string; packPrice: string; ownersRecorded: boolean; search?: SearchInfo }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(kybSearchAction.bind(null, fileId), null);
  const candidates = ((state?.data as { candidates?: Candidate[] } | undefined)?.candidates ?? []);
  const searchedLevel = ((state?.data as { level?: "lite" | "full" } | undefined)?.level ?? "full");
  const cls = "w-full rounded border border-border bg-transparent px-3 py-2 text-sm";
  return (
    <div className="space-y-3 rounded-xl border border-border p-3" data-testid="kyb-search">
      <div className="flex items-start gap-2">
        <p className="text-sm font-semibold">Get it automatically</p>
        <Help>We look the company up in the official register for you and add the extract here. Searching is free{search && !search.blocked ? ` (${search.remaining} free search${search.remaining === 1 ? "" : "es"} left)` : ""}: you only pay when you add the company you found. Searches that find nothing don&apos;t count. If the register has no ownership data, you pay the company-and-status price.</Help>
      </div>
      {search?.blocked && (
        <div className="space-y-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-950 dark:bg-amber-950 dark:text-amber-100" data-testid="kyb-search-paused">
          <p>{search.message}</p>
          <ActionButton action={buySearchPackAction.bind(null, fileId)} variant="primary">Buy 5 more searches ({packPrice})</ActionButton>
        </div>
      )}
      <form action={action} className="space-y-3">
        <fieldset className="flex flex-wrap gap-2">
          <legend className="sr-only">What do you need?</legend>
          <label className="flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm has-[:checked]:border-accent has-[:checked]:bg-accent/10">
            <input type="radio" name="level" value="lite" defaultChecked={ownersRecorded} />
            <span className="font-semibold">Company and status · {litePrice}</span>
            <Help>Registration details, status, legal form, address and officers.{ownersRecorded ? " Enough here: the owners are already recorded." : ""}</Help>
          </label>
          <label className="flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm has-[:checked]:border-accent has-[:checked]:bg-accent/10">
            <input type="radio" name="level" value="full" defaultChecked={!ownersRecorded} />
            <span className="font-semibold">Full ownership · {fullPrice}</span>
            <Help>Everything above, plus the shareholders and beneficial owners through the whole ownership chain.</Help>
          </label>
        </fieldset>
        <label className="block space-y-1 text-sm"><span className="block font-medium">Company name</span><input name="name" defaultValue={name} className={cls} /></label>
        <div className="grid gap-3 sm:grid-cols-2">
          <CountryField label="Country of registration" name="country" defaultValue={country} hint="" />
          <label className="space-y-1 text-sm"><span className="block font-medium">Registration number</span><input name="registrationNumber" defaultValue={registrationNumber} className={cls} /></label>
        </div>
        <button type="submit" disabled={pending} className="rounded-full bg-brand px-4 py-2 text-sm font-semibold text-brand-ink hover:brightness-105 disabled:opacity-60">{pending ? "Searching…" : "Search register"}</button>
      </form>
      {search && search.recent.length > 0 && (
        <details className="text-xs">
          <summary className="cursor-pointer text-muted">Your recent searches ({search.recent.length})</summary>
          <ul className="mt-1 space-y-1">{search.recent.map((r, i) => <li key={i}><span className="text-muted">{r.at} · {r.country} · </span>{r.query}: {r.results.map((c) => c.name + (c.registrationNumber ? ` (${c.registrationNumber})` : "")).join("; ") || "no result"}</li>)}</ul>
          <p className="mt-1 text-muted">To order one, search again.</p>
        </details>
      )}
      {state?.error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{state.error}</p>}
      {state?.message && <p role="status" className="text-sm">{state.message}</p>}
      {candidates.length > 0 && (
        <ul className="divide-y divide-border rounded-lg border border-border text-sm">
          {candidates.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
              <span>
                <span className="font-medium">{c.name}</span>
                <span className="text-muted"> · {[c.registrationNumber, c.type, c.status, c.address].filter(Boolean).join(" · ")}</span>
              </span>
              <span className="flex flex-wrap gap-2">
                {searchedLevel === "lite"
                  ? <ActionButton action={kybRetrieveAction.bind(null, fileId, c.id, "lite")} variant="primary">{`Company and status (${litePrice})`}</ActionButton>
                  : <ActionButton action={kybRetrieveAction.bind(null, fileId, c.id, "full")} variant="primary">{`Full ownership (${fullPrice})`}</ActionButton>}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
