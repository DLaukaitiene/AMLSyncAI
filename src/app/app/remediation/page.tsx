import Link from "next/link";
import { requireUser } from "@/lib/server/session";
import { withTenant } from "@/lib/server/db";
import { can } from "@/lib/auth/permissions";
import { ImportForm } from "./import-form";
import { PageTitle } from "@/components/help";
import { CLIENT_COLUMNS, MAX_CLIENT_ROWS } from "@/lib/remediation/format";

type Rem = { gaps: { id: string; label: string }[]; priority?: number; risk?: string; lastCddDate?: string | null };

export default async function RemediationPage() {
  const s = await requireUser("client.view");
  const files = await withTenant(s.firm.id, (tx) =>
    tx.cddFile.findMany({ where: { source: "back-book" }, include: { party: { select: { displayName: true, kind: true } } } }),
  );
  const open = files.filter((f) => f.status === "OPEN").sort((a, b) => ((b.remediation as Rem).priority ?? 0) - ((a.remediation as Rem).priority ?? 0));
  const done = files.length - open.length;
  return (
    <div className="space-y-8">
      <div className="space-y-1">
        <p className="text-sm"><Link href="/app/clients" className="text-accent underline">All Clients</Link></p>
        <PageTitle className="text-3xl" help={<>A .csv or .xlsx file, up to {MAX_CLIENT_ROWS.toLocaleString("en")} rows and 5 MB. Each client is screened and risk-scored; then update their files, high-risk first.</>}>Import Clients</PageTitle>
        {files.length > 0 && <p className="text-sm"><strong>{done}</strong> of {files.length} files remediated ({Math.round((done / files.length) * 100)}%).</p>}
      </div>
      {can(s.user.roles, "client.edit") && (
        <div className="max-w-4xl space-y-6">
          <section className="space-y-3 rounded-2xl border border-border p-4">
            <h2 className="font-semibold">1. Download the template</h2>
            <div className="flex flex-wrap gap-3 text-sm" data-testid="templates">
              <a className="rounded-full border border-border px-4 py-2 font-semibold hover:border-accent" href="/api/remediation/template?format=xlsx">Download template (.xlsx, with instructions)</a>
              <a className="rounded-full border border-border px-4 py-2 font-semibold hover:border-accent" href="/api/remediation/template?format=csv">Download template (.csv)</a>
            </div>
            <details className="text-sm">
              <summary className="cursor-pointer text-accent">What each column means</summary>
              <div className="mt-2 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead><tr>{["Column", "Required", "Format", "Example"].map((h) => <th key={h} className="px-2 py-1">{h}</th>)}</tr></thead>
                  <tbody className="divide-y divide-border">{CLIENT_COLUMNS.map((c) => <tr key={c.name}><td className="px-2 py-1 font-mono">{c.name}</td><td className="px-2 py-1">{c.required}</td><td className="px-2 py-1">{c.en} <span className="text-muted">({c.format})</span></td><td className="px-2 py-1 font-mono">{c.example}</td></tr>)}</tbody>
                </table>
              </div>
            </details>
          </section>
          <section className="space-y-3 rounded-2xl border border-border p-4">
            <h2 className="font-semibold">2. Upload the file</h2>
            <ImportForm />
          </section>
        </div>
      )}
      {open.length > 0 && (
        <section>
          <h2 className="mb-2 text-lg font-semibold">To do ({open.length})</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm" data-testid="todo">
              <thead className="text-left text-muted"><tr><th className="py-1 pr-3 font-normal">Client</th><th className="py-1 pr-3 font-normal">Risk</th><th className="py-1 pr-3 font-normal">Gaps</th><th className="py-1 font-normal">Last CDD</th></tr></thead>
              <tbody className="divide-y divide-border">
                {open.slice(0, 500).map((f) => {
                  const r = f.remediation as Rem;
                  return (
                    <tr key={f.id}>
                      <td className="py-1 pr-3"><Link className="text-accent underline" href={`/app/clients/${f.id}`}>{f.party.displayName}</Link></td>
                      <td className={`py-1 pr-3 ${r.risk === "High" ? "text-red-700 dark:text-red-300" : ""}`}>{r.risk ?? "—"}</td>
                      <td className="py-1 pr-3">{r.gaps.map((g) => g.label).join("; ") || "none — review and accept"}</td>
                      <td className="py-1">{r.lastCddDate ?? "unknown"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
