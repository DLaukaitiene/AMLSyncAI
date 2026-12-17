"use client";

import { CircleHelp } from "lucide-react";
import { useState } from "react";

/**
 * The app's one way to explain things [24 Nov 2026]: a (?) that opens a short note on demand,
 * so pages show what to do and the explanations stay out of the way. Works without JavaScript.
 */
export function Help({ children, label = "What is this?", align = "left" }: { children: React.ReactNode; label?: string; align?: "left" | "right" }) {
  // The note always opens inside the screen: it shifts left when the (?) is near the right edge [17 Dec 2026].
  const [shift, setShift] = useState(0);
  return (
    <details
      className="relative inline-block align-middle"
      data-testid="help"
      onToggle={(e) => {
        const el = e.currentTarget;
        if (!el.open) return setShift(0);
        const panel = el.querySelector<HTMLElement>("[data-help-panel]");
        if (!panel) return;
        const r = el.getBoundingClientRect();
        const w = panel.offsetWidth;
        const vw = document.documentElement.clientWidth;
        const start = align === "right" ? r.right - w : r.left;
        const fix = start + w > vw - 12 ? vw - 12 - (start + w) : start < 12 ? 12 - start : 0;
        setShift(fix);
      }}
    >
      <summary aria-label={label} title={label} className="inline-flex cursor-pointer list-none rounded-full text-accent marker:hidden hover:brightness-110 focus-visible:outline-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
        <CircleHelp aria-hidden className="h-5 w-5" />
      </summary>
      <div data-help-panel style={shift ? { transform: `translateX(${shift}px)` } : undefined} className={`absolute z-30 mt-2 w-[min(26rem,calc(100vw-24px))] space-y-1.5 whitespace-normal rounded-xl border border-border bg-background p-3 text-left text-sm font-normal leading-relaxed text-muted shadow-[var(--shadow)] ${align === "right" ? "right-0" : "left-0"}`}>
        {children}
      </div>
    </details>
  );
}

/**
 * Page title with a short intro shown under it. A (?) is only for explaining a difficult or new term,
 * never for what a page is about [28 Nov 2026].
 */
export function PageTitle({ children, help, className = "text-3xl" }: { children: React.ReactNode; help?: React.ReactNode; className?: string }) {
  return (
    <div className="space-y-1">
      <h1 className={className}>{children}</h1>
      {help ? <p className="max-w-3xl text-muted" data-testid="page-intro">{help}</p> : null}
    </div>
  );
}
