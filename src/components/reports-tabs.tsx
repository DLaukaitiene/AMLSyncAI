import Link from "next/link";

const TABS = [
  { href: "/app/cases", key: "suspicions", label: "Suspicions" },
  { href: "/app/reports", key: "send", label: "To send" },
  { href: "/app/requests", key: "requests", label: "Requests from authorities" },
] as const;

/** Header for the "Reports & authorities" area: title, the tipping-off reminder and the three tabs. */
export function ReportsTabs({ active, counts }: { active: (typeof TABS)[number]["key"]; counts?: Partial<Record<(typeof TABS)[number]["key"], number>> }) {
  return (
    <div className="space-y-3">
      <h1 className="text-3xl">Reports &amp; authorities</h1>
      <p className="text-sm text-muted" data-testid="tipping-off">Never tell the client, or anyone outside the firm, that a suspicion was raised or reported.</p>
      <nav className="flex flex-wrap gap-1 border-b border-border" aria-label="Reports & authorities">
        {TABS.map((t) => (
          <Link key={t.key} href={t.href} aria-current={active === t.key ? "page" : undefined}
            className={`-mb-px rounded-t-lg border px-4 py-2 text-sm ${active === t.key ? "border-border border-b-background bg-background font-semibold" : "border-transparent text-muted hover:text-foreground"}`}>
            {t.label}{counts?.[t.key] ? <span className="ml-1.5 rounded-full bg-red-100 px-1.5 text-xs font-semibold text-red-800 dark:bg-red-900/50 dark:text-red-100">{counts[t.key]}</span> : null}
          </Link>
        ))}
      </nav>
    </div>
  );
}
