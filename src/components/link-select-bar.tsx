"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Link2, X } from "lucide-react";

/**
 * Bottom bar while picking transactions to link: counts the picks, keeps Confirm
 * off until two are picked, and greys out other clients' transactions after the first pick.
 * Sits inside the "combine" form, so Confirm submits the ticked ids.
 */
export function LinkSelectBar({ cancelHref }: { cancelHref: string }) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    const boxes = () => Array.from(document.querySelectorAll<HTMLInputElement>('input[name="ids"][form="combine"]'));
    const sync = () => {
      const picked = boxes().filter((b) => b.checked);
      const client = picked[0]?.dataset.client;
      for (const b of boxes()) b.disabled = !!client && !b.checked && b.dataset.client !== client;
      setCount(picked.length);
    };
    const onChange = (e: Event) => { if ((e.target as HTMLElement).matches?.('input[name="ids"]')) sync(); };
    document.addEventListener("change", onChange);
    sync();
    return () => document.removeEventListener("change", onChange);
  }, []);
  return (
    <div className="fixed inset-x-0 bottom-4 z-30 flex justify-center px-4" data-testid="link-bar">
      <div className="flex flex-wrap items-center gap-3 rounded-full border border-border bg-background py-2 pl-5 pr-2 text-sm shadow-xl">
        <span aria-live="polite">{count === 0 ? "Select transactions to link" : count === 1 ? "1 selected · select at least one more" : `${count} selected`}</span>
        <button type="submit" disabled={count < 2} className="inline-flex items-center gap-1.5 rounded-full bg-brand px-4 py-2 font-semibold text-brand-ink hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-50">
          <Link2 aria-hidden className="h-4 w-4" />Confirm
        </button>
        <Link href={cancelHref} className="inline-flex items-center gap-1.5 rounded-full border-2 border-border px-4 py-1.5 font-semibold hover:border-foreground">
          <X aria-hidden className="h-4 w-4" />Cancel
        </Link>
      </div>
    </div>
  );
}
