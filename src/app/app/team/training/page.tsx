import { ExternalTrainingSection } from "../training-register/section";
import Link from "next/link";
import { requireUser } from "@/lib/server/session";
import { withTenant } from "@/lib/server/db";
import { ActionButton } from "@/components/action-button";
import { ActionForm, Submit } from "@/components/form";
import { statusOf, syncAssignments, trainedCounts, trainingRoleOf } from "@/lib/server/training";
import { MODULES, ROLE_LABEL, moduleByKey, requiredModules, variantFor, type TrainingRole } from "@/lib/training/catalog";
import { professionOf } from "@/lib/country-pack/professions";
import { addCalendarDays, toIsoDate } from "@/lib/rules/dates";
import { addModuleAction, sendReminderAction, setDueDaysAction, setTrainingRoleAction } from "../../firm/training/actions";

const day = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

/** Team Training [28 Nov 2026]: who has done what. Required modules are assigned automatically by role. */
export default async function TeamTrainingPage({ searchParams }: { searchParams: Promise<{ filter?: string; role?: string }> }) {
  const s = await requireUser("approve.compliance");
  const sp = await searchParams;
  const d = await withTenant(s.firm.id, async (tx) => {
    await syncAssignments(tx, s.firm.id);
    return {
      users: await tx.user.findMany({ where: { deactivatedAt: null }, select: { id: true, name: true, trainingRole: true, roles: true, external: true }, orderBy: { name: "asc" } }),
      as: await tx.trainingAssignment.findMany({ where: { moduleKey: { not: null } }, orderBy: { assignedAt: "desc" }, include: { completions: { where: { passed: true }, take: 1 } } }),
      firm: await tx.firm.findUniqueOrThrow({ where: { id: s.firm.id }, select: { profession: true, sectors: true, trainingDueDays: true } }),
      counts: await trainedCounts(tx, s.firm.id),
    };
  });
  const prof = professionOf(d.firm);
  const today = toIsoDate(new Date()), in30 = addCalendarDays(today, 30);
  const cols = ["essentials", `suspicious:${variantFor(prof)}`, "sanctions_pep", "our_program", "data_tipping", "co_deep"];
  const people = d.users.map((u) => ({ ...u, role: trainingRoleOf(u) })).filter((u) => u.role);
  const cell = (userId: string, key: string) => d.as.find((a) => a.userId === userId && a.moduleKey === key);
  const open = d.as.filter((a) => !a.completedAt);
  const dueSoon = open.filter((a) => toIsoDate(a.dueOn) >= today && toIsoDate(a.dueOn) <= in30).length;
  const shown = people.filter((u) => (!sp.role || u.role === sp.role)
    && (sp.filter !== "overdue" || open.some((a) => a.userId === u.id && statusOf(a) === "overdue"))
    && (sp.filter !== "due30" || open.some((a) => a.userId === u.id && toIsoDate(a.dueOn) <= in30)));
  const pct = d.counts.total ? Math.round((d.counts.fully / d.counts.total) * 100) : 100;
  const optional = MODULES.filter((m) => !cols.includes(m.key) && !m.key.startsWith("suspicious:"));

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-3xl">Team Training</h1>
        <p className="text-muted">Required training is assigned automatically from each person&apos;s role, with an annual refresher; it can&apos;t be removed. Completed training is part of your <Link href="/app/inspection-pack#staff-training" className="text-accent underline">Inspection pack</Link>.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-3" data-testid="training-kpis">
        <Kpi label="Staff fully trained" value={`${pct}%`} sub={`${d.counts.fully} of ${d.counts.total}`} />
        <Kpi label="Overdue" value={String(d.counts.overdue)} sub="modules" tone={d.counts.overdue ? "bad" : undefined} />
        <Kpi label="Due in 30 days" value={String(dueSoon)} sub="modules" />
      </div>
      <nav className="flex flex-wrap gap-2 text-sm" aria-label="Filters">
        {[["", "Everyone"], ["overdue", "Overdue"], ["due30", "Due in 30 days"]].map(([f, l]) => <Link key={f} href={`/app/team/training${f ? `?filter=${f}` : ""}`} className={`rounded-full border px-3 py-1 ${(sp.filter ?? "") === f && !sp.role ? "border-accent font-semibold" : "border-border"}`}>{l}</Link>)}
        {(Object.keys(ROLE_LABEL) as TrainingRole[]).map((r) => <Link key={r} href={`/app/team/training?role=${r}`} className={`rounded-full border px-3 py-1 ${sp.role === r ? "border-accent font-semibold" : "border-border"}`}>{ROLE_LABEL[r]}</Link>)}
      </nav>
      <div className="overflow-x-auto rounded-2xl border border-border">
        <table className="w-full text-sm" data-testid="training-matrix">
          <thead className="bg-surface text-left text-xs text-muted">
            <tr><th className="px-3 py-2 font-medium">Person</th>{cols.map((k) => <th key={k} className="px-3 py-2 font-medium">{moduleByKey(k)?.title.replace(/ under the EU AML Regulation| \(.*\)/g, "")}</th>)}<th className="px-3 py-2"><span className="sr-only">Actions</span></th></tr>
          </thead>
          <tbody className="divide-y divide-border">
            {shown.length === 0 && <tr><td colSpan={cols.length + 2} className="px-3 py-4 text-muted">Nobody matches this filter.</td></tr>}
            {shown.map((u) => {
              const req = requiredModules(u.role!, prof);
              return (
                <tr key={u.id} className="align-top">
                  <td className="px-3 py-2"><span className="font-medium">{u.name}</span><span className="block text-xs text-muted">{ROLE_LABEL[u.role!]}</span></td>
                  {cols.map((k) => {
                    const a = cell(u.id, k);
                    if (!req.includes(k)) return <td key={k} className="px-3 py-2 text-xs text-muted">Not required</td>;
                    if (!a) return <td key={k} className="px-3 py-2 text-xs text-muted">—</td>;
                    const st = statusOf(a);
                    const cls = st === "done" ? "bg-green-100 text-green-900 dark:bg-green-900/40 dark:text-green-200" : st === "overdue" ? "bg-red-100 text-red-900 dark:bg-red-900/40 dark:text-red-200" : "bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-100";
                    return <td key={k} className="px-3 py-2"><span className={`inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${cls}`}>{st === "done" ? `Done ${day(a.completedAt!)}${a.completions[0] ? ` · ${a.completions[0].score}%` : ""}` : st === "overdue" ? `Overdue · ${day(a.dueOn)}` : `Due ${day(a.dueOn)}`}</span></td>;
                  })}
                  <td className="space-y-1 px-3 py-2 text-xs">
                    <ActionButton action={sendReminderAction.bind(null, u.id)}>Send reminder</ActionButton>
                    <details><summary className="cursor-pointer text-accent underline">Change role</summary>
                      <ActionForm action={setTrainingRoleAction.bind(null, u.id)} className="mt-1 flex flex-wrap items-center gap-2">
                        <select name="role" defaultValue={u.role!} aria-label={`Training role: ${u.name}`} className="rounded border border-border bg-background px-2 py-1">{(Object.keys(ROLE_LABEL) as TrainingRole[]).map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</select>
                        <Submit variant="secondary">Preview and save</Submit>
                      </ActionForm>
                    </details>
                    {optional.length > 0 && <details><summary className="cursor-pointer text-accent underline">Add module</summary>
                      <ActionForm action={addModuleAction.bind(null, u.id)} className="mt-1 flex flex-wrap items-center gap-2">
                        <select name="moduleKey" aria-label={`Optional module for ${u.name}`} className="rounded border border-border bg-background px-2 py-1">{optional.map((m) => <option key={m.key} value={m.key}>{m.title}</option>)}</select>
                        <Submit variant="secondary">Add</Submit>
                      </ActionForm>
                    </details>}
                    <a href="#external" className="block text-accent underline">Record external training</a>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-end justify-between gap-4 text-sm">
        <ActionForm action={setDueDaysAction} className="flex flex-wrap items-end gap-2">
          <label className="space-y-1"><span className="block text-xs font-medium">New training is due within (days, 7–30)</span><input name="days" type="number" min={7} max={30} defaultValue={d.firm.trainingDueDays} className="w-24 rounded border border-border bg-transparent px-2 py-1" /></label>
          <Submit variant="secondary">Save</Submit>
        </ActionForm>
        <p>
          Export:{" "}
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- file download, not a page */}
          <a href="/api/registers/training" className="text-accent underline">Training register (CSV)</a>
        </p>
      </div>
      <ExternalTrainingSection />
    </div>
  );
}

function Kpi({ label, value, sub, tone }: { label: string; value: string; sub: string; tone?: "bad" }) {
  return <div className="rounded-2xl border border-border p-4"><p className="text-xs text-muted">{label}</p><p className={`text-3xl font-semibold ${tone === "bad" ? "text-red-700 dark:text-red-300" : ""}`}>{value}</p><p className="text-xs text-muted">{sub}</p></div>;
}
