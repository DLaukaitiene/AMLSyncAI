"use client";

import { useEffect } from "react";

/** Shown instead of a technical crash page [17 Dec 2026]: plain words, try again, and a way to tell us. */
export function ErrorScreen({ error, reset, inApp }: { error: Error & { digest?: string }; reset: () => void; inApp: boolean }) {
  useEffect(() => { console.error(error); }, [error]);
  const ref = error.digest?.slice(0, 10) ?? "";
  const href = `/app/support?subject=${encodeURIComponent(`Something went wrong${ref ? ` (ref ${ref})` : ""}`)}&text=${encodeURIComponent(`Page: ${typeof window !== "undefined" ? window.location.pathname : ""}\nReference: ${ref}\nWhat I was doing: `)}`;
  return (
    <div className="mx-auto max-w-lg space-y-4 rounded-2xl border border-border bg-background p-6 text-center shadow-[var(--shadow)]" role="alert">
      <h1 className="text-xl font-semibold">Something went wrong</h1>
      <p className="text-sm text-muted">This page couldn&apos;t load. Nothing you saved earlier is lost. Please try again.</p>
      <div className="flex flex-wrap justify-center gap-2">
        <button type="button" onClick={() => reset()} className="rounded-full bg-brand px-4 py-2 text-sm font-semibold text-brand-ink hover:brightness-105">Try again</button>
        {inApp ? <a href={href} className="rounded-full border border-border px-4 py-2 text-sm font-semibold hover:border-accent">Tell us about it</a>
          : <a href="mailto:contact@amlsync.com" className="rounded-full border border-border px-4 py-2 text-sm font-semibold hover:border-accent">Contact us</a>}
      </div>
      {ref && <p className="text-xs text-muted">Reference: {ref}</p>}
    </div>
  );
}
