import Link from "next/link";
import { CircleCheck, CircleAlert, CircleX, Download, FileArchive, FileText } from "lucide-react";
import { requireUser } from "@/lib/server/session";
import { withTenant } from "@/lib/server/db";
import { readinessChecks, type ReadinessStatus } from "@/lib/server/readiness";
import { REGISTERS } from "@/lib/server/registers";
import { periodLabel, periodOf, periodQuery, registerRows } from "@/lib/server/inspection-pack";
import { REGISTER_ANCHOR } from "@/lib/inspection-anchors";
import { AutoRefresh } from "@/components/auto-refresh";
import { PACK_KEEP_DAYS } from "@/lib/server/inspection-pack-job";

const ICON: Record<ReadinessStatus, { Icon: typeof CircleCheck; text: string; cls: string }> = {
  OK: { Icon: CircleCheck, text: "Ready", cls: "text-green-700 dark:text-green-400" },
  WARN: { Icon: CircleAlert, text: "Check", cls: "text-amber-700 dark:text-amber-300" },
  FAIL: { Icon: CircleX, text: "Missing", cls: "text-red-700 dark:text-red-300" },
};
const TYPE: Record<string, string> = { PACK: "Inspection pack (ZIP)", SUMMARY: "Summary PDF", REGISTER: "Register" };
const fmt = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

/** Inspection pack: readiness check first, then one download with everything a supervisor may ask for. */
export default async function InspectionPackPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireUser("approve.compliance");
  const sp = await searchParams;
  const p = periodOf(sp);
  const q = periodQuery(p);
  const data = await withTenant(s.firm.id, async (tx) => {
    const users = new Map((await tx.user.findMany({ select: { id: true, name: true } })).map((u) => [u.id, u.name]));
    const history = await tx.inspectionExport.findMany({ orderBy: { createdAt: "desc" }, take: 30 });
    const counts: Record<string, number> = {};
    for (const r of REGISTERS) counts[r.id] = (await registerRows(tx, r.id, p)).length - 1;
    return {
      checks: await readinessChecks(tx, s.firm.id),
      clients: await tx.cddFile.count({ where: { role: "CLIENT" } }),
      documents: await tx.document.count(),
      counts,
      history: history.map((h) => ({ ...h, by: users.get(h.requestedById) ?? "former user" })),
    };
  });
  const ready = data.checks.filter((c) => c.status === "OK").length;
  const total = data.checks.length;
  const lastPack = data.history.find((h) => h.type === "PACK");
  const building = lastPack?.status === "building" && lastPack.createdAt.getTime() > Date.now() - 15 * 60000;
  const prepared = data.history.find((h) => h.type === "PACK" && h.status === "done" && h.storageKey);
  const periodOfRow = (h: { periodFrom: Date | null; periodTo: Date | null }) => `${h.periodFrom ? `${h.periodFrom.toISOString().slice(0, 10)} to ` : "As of "}${h.periodTo?.toISOString().slice(0, 10) ?? ""}`;
  const STATUS: Record<string, string> = { building: " (preparing)", failed: " (could not be prepared)", expired: " (deleted after " + PACK_KEEP_DAYS + " days)" };
  const lastExport = (id: string) => data.history.find((h) => h.type === "REGISTER" && h.registerKey === id);
  const pillars = [...new Set(REGISTERS.map((r) => r.pillar))];
  const tab = (k: string, label: string) => <Link href={`/app/inspection-pack?period=${k}`} aria-current={p.kind === k ? "page" : undefined} className={`rounded-full border px-3 py-1 ${p.kind === k ? "border-accent bg-accent text-white" : "border-border hover:border-accent"}`}>{label}</Link>;

  return (
    <div className="max-w-5xl space-y-8">
      <div className="space-y-2">
        <h1 className="text-3xl">Inspection pack</h1>
        <p className="text-muted">Everything your supervisor may ask for during an inspection. Fix the gaps first, then download.</p>
        <div className="flex flex-wrap items-center gap-2 text-sm" role="group" aria-label="Period">
          {tab("today", "As of today")}{tab("12m", "Last 12 months")}
          <form className="flex flex-wrap items-center gap-2" action="/app/inspection-pack">
            <input type="hidden" name="period" value="custom" />
            <label className="sr-only" htmlFor="from">From</label><input id="from" type="date" name="from" defaultValue={p.kind === "custom" ? p.from ?? "" : ""} required className="rounded border border-border bg-transparent px-2 py-1" />
            <span aria-hidden>–</span>
            <label className="sr-only" htmlFor="to">To</label><input id="to" type="date" name="to" defaultValue={p.kind === "custom" ? p.to : ""} className="rounded border border-border bg-transparent px-2 py-1" />
            <button type="submit" className={`rounded-full border px-3 py-1 ${p.kind === "custom" ? "border-accent bg-accent text-white" : "border-border hover:border-accent"}`}>Custom range</button>
          </form>
        </div>
        <p className="text-xs text-muted">Period: {periodLabel(p)}. Applies to the registers and the summary.</p>
      </div>

      {/* A. Readiness */}
      <section className="space-y-3" data-testid="readiness">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-xl font-semibold">Readiness check</h2>
          <p className="font-semibold">{ready === total ? <span className="text-green-700 dark:text-green-400">Ready for inspection ✓</span> : `${ready} of ${total} ready`}</p>
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-surface" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={ready} aria-label="Readiness"><div className="h-full bg-green-600" style={{ width: `${(ready / total) * 100}%` }} /></div>
        <ul className="divide-y divide-border rounded-2xl border border-border">
          {data.checks.map((c) => { const st = ICON[c.status]; return (
            <li key={c.key} className="flex flex-wrap items-start gap-3 p-3 text-sm" data-testid={`check-${c.key}`}>
              <span className={`flex w-24 shrink-0 items-center gap-1.5 font-semibold ${st.cls}`}><st.Icon aria-hidden className="h-4 w-4" />{st.text}</span>
              <div className="min-w-0 flex-1 space-y-0.5">
                <p><strong>{c.label}</strong> · {c.finding}</p>
                <details className="text-xs text-muted"><summary className="cursor-pointer text-accent">Why?</summary><p className="mt-1">{c.why}</p></details>
              </div>
              {c.status !== "OK" && <Link href={c.fixUrl} className="shrink-0 rounded-full border border-border px-3 py-1 hover:border-accent">Fix →</Link>}
            </li>
          ); })}
        </ul>
        <p className="text-xs text-muted">Gaps don&apos;t stop the download: they&apos;re listed in the summary under &quot;Open items&quot;.</p>
      </section>

      {/* B. Download */}
      <section id="download" className="space-y-3 rounded-2xl border border-border p-4">
        <h2 className="text-xl font-semibold">Download</h2>
        <div className="flex flex-wrap items-center gap-3">
          {building
            ? <span className="inline-flex items-center gap-2 rounded-full bg-brand px-5 py-2 text-sm font-semibold text-brand-ink opacity-60" aria-disabled="true" data-testid="download-pack"><FileArchive aria-hidden className="h-4 w-4" />Preparing Inspection pack…</span>
            : <a href={`/api/inspection-pack?type=pack&${q}`} className="inline-flex items-center gap-2 rounded-full bg-brand px-5 py-2 text-sm font-semibold text-brand-ink hover:brightness-105" data-testid="download-pack"><FileArchive aria-hidden className="h-4 w-4" />Prepare Inspection pack</a>}
          <a href={`/api/inspection-pack?type=summary&${q}`} className="inline-flex items-center gap-2 rounded-full border border-border px-4 py-2 text-sm hover:border-accent"><FileText aria-hidden className="h-4 w-4" />Download summary PDF only</a>
        </div>
        {building && <><AutoRefresh /><p className="text-sm" role="status" data-testid="pack-building">Your Inspection pack ({periodOfRow(lastPack!)}) is being prepared. This takes a few minutes. You can leave this page: we&apos;ll email you when it&apos;s ready.</p></>}
        {!building && lastPack?.status === "failed" && <p className="text-sm text-red-700 dark:text-red-300" role="status">The last Inspection pack could not be prepared. Please try again.</p>}
        {prepared && (
          <p className="flex flex-wrap items-center gap-3 text-sm" data-testid="pack-ready">
            <a href={`/api/inspection-pack/${prepared.id}`} className="inline-flex items-center gap-2 rounded-full border border-accent px-4 py-2 font-semibold text-accent hover:bg-accent hover:text-white"><Download aria-hidden className="h-4 w-4" />Download prepared pack</a>
            <span className="text-muted">{periodOfRow(prepared)} · prepared {fmt(prepared.finishedAt ?? prepared.createdAt)} by {prepared.by} · kept for {PACK_KEEP_DAYS} days</span>
          </p>
        )}
        <p className="text-xs text-muted">Summary PDF + all registers + firm documents + {data.clients} client file{data.clients === 1 ? "" : "s"} with {data.documents} document{data.documents === 1 ? "" : "s"}, in one ZIP. Suspicion report content is never included. The pack is prepared in the background and we email you when it&apos;s ready.</p>
      </section>

      {/* C. Registers */}
      <section className="space-y-4">
        <h2 className="text-xl font-semibold">Registers</h2>
        <p className="text-sm text-muted">Each register on its own, as a spreadsheet (CSV, opens in Excel), for the selected period.</p>
        {pillars.map((pl) => (
          <div key={pl} className="space-y-2">
            <h3 className="text-sm font-semibold uppercase tracking-wider text-muted">{pl}</h3>
            <ul className="grid gap-3 sm:grid-cols-2">
              {REGISTERS.filter((r) => r.pillar === pl).map((r) => { const le = lastExport(r.id); const n = data.counts[r.id]; return (
                <li key={r.id} id={REGISTER_ANCHOR[r.id]} className="flex scroll-mt-24 flex-col justify-between gap-3 rounded-2xl border border-border bg-surface p-4 target:ring-2 target:ring-accent">
                  <div className="space-y-1">
                    <p className="font-semibold">{r.title}</p>
                    <p className="text-sm text-muted">{r.text}</p>
                    <p className="text-xs">{n ? `${n} row${n === 1 ? "" : "s"}` : "Nothing recorded in this period"} · {le ? `last downloaded ${fmt(le.createdAt)} by ${le.by}` : "not downloaded yet"}</p>
                  </div>
                  <a href={`/api/registers/${r.id}?${q}`} aria-label={`Download ${r.title} CSV`} className="inline-flex w-fit items-center gap-2 rounded-full border border-border px-3 py-1.5 text-sm hover:border-accent"><Download aria-hidden className="h-4 w-4" />Download CSV</a>
                </li>
              ); })}
            </ul>
          </div>
        ))}
      </section>

      {/* D. History */}
      <section className="space-y-2" data-testid="export-history">
        <h2 className="text-xl font-semibold">Download history</h2>
        <p className="text-sm text-muted">Every download is recorded and the Owner is told by email.</p>
        {data.history.length === 0 ? <p className="text-sm text-muted">Nothing downloaded yet.</p> : (
          <div className="overflow-x-auto rounded-2xl border border-border">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted"><tr><th className="px-3 py-2">Date</th><th className="px-3 py-2">Who</th><th className="px-3 py-2">What</th><th className="px-3 py-2">Period</th></tr></thead>
              <tbody className="divide-y divide-border">
                {data.history.map((h) => (
                  <tr key={h.id}><td className="px-3 py-2">{fmt(h.createdAt)}</td><td className="px-3 py-2">{h.by}</td><td className="px-3 py-2">{TYPE[h.type] ?? h.type}{STATUS[h.status] ?? ""}{h.registerKey ? `: ${REGISTERS.find((r) => r.id === h.registerKey)?.title ?? h.registerKey}` : ""}</td><td className="px-3 py-2">{periodOfRow(h)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
