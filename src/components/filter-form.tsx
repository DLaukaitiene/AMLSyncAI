"use client";

import { useRef } from "react";
import { usePathname, useRouter } from "next/navigation";

/**
 * A search-and-filter form that applies itself: a choice applies at once, typing applies after a short
 * pause, and the search box keeps its focus. No Apply button [14 Dec 2026].
 */
export function FilterForm({ children, className, label }: { children: React.ReactNode; className?: string; label?: string }) {
  const ref = useRef<HTMLFormElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const router = useRouter();
  const pathname = usePathname();
  const apply = () => {
    if (!ref.current) return;
    const p = new URLSearchParams();
    for (const [k, v] of new FormData(ref.current)) if (typeof v === "string" && v.trim()) p.append(k, v);
    const qs = p.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };
  return (
    <form
      ref={ref}
      role="search"
      aria-label={label}
      className={className}
      onSubmit={(e) => { e.preventDefault(); apply(); }}
      onChange={(e) => {
        const t = e.target as unknown as HTMLInputElement;
        if (timer.current) clearTimeout(timer.current);
        if (t.tagName === "INPUT" && (t.type === "text" || t.type === "search")) timer.current = setTimeout(apply, 350);
        else apply();
      }}
    >
      {children}
    </form>
  );
}
