"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Link2, X } from "lucide-react";

type Pick = { id: string; client: string };
const KEY = "aml-link-picks";
const load = (): Pick[] => { try { return JSON.parse(sessionStorage.getItem(KEY) ?? "[]") as Pick[]; } catch { return []; } };
const save = (p: Pick[]) => { try { sessionStorage.setItem(KEY, JSON.stringify(p)); } catch {} };

/**
 * Bottom bar while picking transactions to link. Picks are kept while you search and filter
 * [17 Dec 2026], so you can find the right transactions in several steps. Confirm stays off until
 * two are picked; other clients' transactions are greyed out after the first pick.
 * Sits inside the "combine" form: picks hidden by a filter are sent as hidden fields.
 */
export function LinkSelectBar({ cancelHref }: { cancelHref: string }) {
  const [picks, setPicks] = useState<Pick[]>([]);
  useEffect(() => {
    let store = load();
    const boxes = () => Array.from(document.querySelectorAll<HTMLInputElement>('input[name="ids"][form="combine"]'));
    const apply = () => {
      const client = store[0]?.client;
      for (const b of boxes()) {
        b.checked = store.some((p) => p.id === b.value);
        b.disabled = !!client && !b.checked && b.dataset.client !== client;
      }
      setPicks([...store]);
    };
    const onChange = (e: Event) => {
      const b = e.target as HTMLInputElement;
      if (!b.matches?.('input[name="ids"][form="combine"]')) return;
      store = b.checked ? [...store.filter((p) => p.id !== b.value), { id: b.value, client: b.dataset.client ?? "" }] : store.filter((p) => p.id !== b.value);
      save(store);
      apply();
    };
    document.addEventListener("change", onChange);
    // Rows change when you filter: tick the picks again.
    const mo = new MutationObserver(() => { if (boxes().some((b) => b.checked !== store.some((p) => p.id === b.value))) apply(); });
    mo.observe(document.body, { childList: true, subtree: true });
    apply();
    return () => { document.removeEventListener("change", onChange); mo.disconnect(); };
  }, []);
  const visible = typeof document === "undefined" ? new Set<string>() : new Set(Array.from(document.querySelectorAll<HTMLInputElement>('input[name="ids"][form="combine"]')).map((b) => b.value));
  const count = picks.length;
  return (
    <div className="fixed inset-x-0 bottom-4 z-30 flex justify-center px-4" data-testid="link-bar">
      {picks.filter((p) => !visible.has(p.id)).map((p) => <input key={p.id} type="hidden" name="ids" value={p.id} />)}
      <div className="flex flex-wrap items-center gap-3 rounded-full border border-border bg-background py-2 pl-5 pr-2 text-sm shadow-xl">
        <span aria-live="polite">{count === 0 ? "Select transactions to link" : count === 1 ? "1 selected · select at least one more" : `${count} selected`}</span>
        <button type="submit" disabled={count < 2} onClick={() => setTimeout(() => save([]), 0)} className="inline-flex items-center gap-1.5 rounded-full bg-brand px-4 py-2 font-semibold text-brand-ink hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-50">
          <Link2 aria-hidden className="h-4 w-4" />Confirm
        </button>
        <Link href={cancelHref} onClick={() => save([])} className="inline-flex items-center gap-1.5 rounded-full border-2 border-border px-4 py-1.5 font-semibold hover:border-foreground">
          <X aria-hidden className="h-4 w-4" />Cancel
        </Link>
      </div>
    </div>
  );
}
