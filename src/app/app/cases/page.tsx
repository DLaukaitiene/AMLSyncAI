import Link from "next/link";
import { requireUser } from "@/lib/server/session";
import { withTenant } from "@/lib/server/db";
import { CASE_LABELS, readContent } from "@/lib/server/cases";
import { NEEDS_REVIEW_WHERE } from "@/lib/monitoring/rules";
import { ReportsTabs } from "@/components/reports-tabs";
import { InPack } from "@/components/in-pack";
import { tabCounts } from "@/lib/server/reports-area";
import { countdown } from "@/lib/server/outgoing";
import { toIsoDate } from "@/lib/rules/dates";

/** Suspicions: internal reports → assessment → decision. Compliance Officer only (tipping-off ban). */
export default async function SuspicionsPage() {
  const s = await requireUser("case.view");
  const { cases, flagged, counts, holds } = await withTenant(s.firm.id, async (tx) => {
    const cs = await tx.case.findMany({ where: { type: { not: "FIU_REQUEST" } }, orderBy: { createdAt: "desc" }, take: 200 });
    return {
      cases: cs.map((c) => ({ ...c, summary: readContent(s.firm.id, c).summary ?? "" })),
      flagged: await tx.transaction.findMany({ where: NEEDS_REVIEW_WHERE, orderBy: { date: "desc" }, take: 10, select: { id: true, date: true, amountEUR: true, description: true, matterId: true, matter: { select: { title: true } } } }),
      counts: await tabCounts(tx),
      holds: await tx.task.findMany({ where: { kind: "transaction-hold", status: "OPEN" }, orderBy: { dueOn: "asc" }, select: { objectId: true, dueOn: true } }),
    };
  });
  const open = cases.filter((c) => c.status === "open" || (c.status === "decided" && c.decision === "report"));
  const isOwnerToo = s.user.roles.includes("OWNER");
  return (
    <div className="max-w-4xl space-y-8">
      <ReportsTabs active="suspicions" counts={counts} />
      <InPack anchor="suspicions" />
      <p className="text-sm text-muted" data-testid="suspicions-access">
        Only the Compliance Officer sees this tab{isOwnerToo ? ": you see it because you are also the Compliance Officer" : ""}. Every assessment is kept, including decisions not to report.
      </p>

      {holds.length > 0 && (
        <section className="space-y-2 rounded-xl border border-red-300 bg-red-50 p-4 text-sm dark:border-red-800 dark:bg-red-950" data-testid="holds">
          <h2 className="font-semibold">Transactions on hold</h2>
          <p>Don&apos;t carry them out until they&apos;re reported. After reporting, they may go ahead if the FIU gives no instruction within 3 working days.</p>
          <ul>{holds.map((h) => { const c = countdown(toIsoDate(h.dueOn)); return <li key={h.objectId}><Link href={`/app/cases/${h.objectId}`} className="text-accent underline">Open suspicion</Link> · hold ends {toIsoDate(h.dueOn)} ({c.text})</li>; })}</ul>
        </section>
      )}

      <section className="space-y-2" data-testid="flagged-to-assess">
        <h2 className="font-semibold">Flagged payments not yet assessed ({counts.flagged})</h2>
        {flagged.length === 0 ? <p className="text-sm text-muted">No flagged payments waiting. The monitoring rules flag unusual payments here.</p> : (
          <ul className="divide-y divide-border rounded-xl border border-border text-sm">
            {flagged.map((t) => (
              <li key={t.id} className="flex flex-wrap justify-between gap-2 px-4 py-2">
                <Link href={`/app/matters/${t.matterId}`} className="text-accent underline">{t.matter.title}</Link>
                <span className="text-muted">€{Number(t.amountEUR).toLocaleString("en")} · {toIsoDate(t.date)}{t.description ? ` · ${t.description.slice(0, 60)}` : ""}</span>
              </li>
            ))}
            {counts.flagged > flagged.length && <li className="px-4 py-2"><Link href="/app/transactions?status=flagged" className="text-accent underline">See all {counts.flagged}</Link></li>}
          </ul>
        )}
      </section>

      <section className="space-y-2">
        <h2 className="font-semibold">Needs a decision ({open.length})</h2>
        <CaseList cases={open} empty="No open suspicions. Anyone can raise a concern from a client or a payment." />
      </section>
      <section className="space-y-2">
        <h2 className="font-semibold">All suspicions</h2>
        <CaseList cases={cases} empty="Nothing recorded yet. Each concern raised and every decision (report, don't report, legal privilege) is kept here." />
      </section>
    </div>
  );
}

const STATUS: Record<string, string> = { open: "to decide", decided: "decided", closed: "closed", answered: "answered" };
const DECISION: Record<string, string> = { report: "report", "no-report": "don't report", privilege: "legal privilege" };

function CaseList({ cases, empty }: { cases: { id: string; type: keyof typeof CASE_LABELS; status: string; decision: string | null; createdAt: Date; dueOn: Date | null; summary: string }[]; empty: string }) {
  if (!cases.length) return <p className="text-sm text-muted">{empty}</p>;
  return (
    <ul className="divide-y divide-border rounded-xl border border-border text-sm">
      {cases.map((c) => (
        <li key={c.id} className="flex flex-wrap justify-between gap-2 px-4 py-2">
          <span><Link href={`/app/cases/${c.id}`} className="text-accent underline">{CASE_LABELS[c.type]}</Link> <span className="text-muted">· {c.summary.slice(0, 80)}</span></span>
          <span className="text-muted">{STATUS[c.status] ?? c.status}{c.decision ? ` (${DECISION[c.decision] ?? c.decision})` : ""} · {toIsoDate(c.createdAt)}{c.dueOn ? ` · due ${toIsoDate(c.dueOn)}` : ""}</span>
        </li>
      ))}
    </ul>
  );
}
