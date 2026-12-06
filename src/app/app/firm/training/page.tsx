import Link from "next/link";
import { requireUser } from "@/lib/server/session";
import { withTenant } from "@/lib/server/db";
import { can } from "@/lib/auth/permissions";
import { statusOf, syncAssignments } from "@/lib/server/training";
import { moduleByKey } from "@/lib/training/catalog";
import { addMonths, toIsoDate } from "@/lib/rules/dates";

const day = (d: Date | string) => new Date(typeof d === "string" ? `${d}T00:00:00Z` : d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const CHIP: Record<string, { label: string; cls: string }> = {
  "not-started": { label: "Not started", cls: "bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-200" },
  "in-progress": { label: "In progress", cls: "bg-sky-100 text-sky-900 dark:bg-sky-900/40 dark:text-sky-100" },
  overdue: { label: "Overdue", cls: "bg-red-100 text-red-900 dark:bg-red-900/40 dark:text-red-200" },
  done: { label: "Done", cls: "bg-green-100 text-green-900 dark:bg-green-900/40 dark:text-green-200" },
};

/** My Training [redesigned 28 Nov 2026]: what's assigned to me (automatically, by role), due dates and certificates. */
export default async function MyTrainingPage() {
  const s = await requireUser();
  const data = await withTenant(s.firm.id, async (tx) => {
    await syncAssignments(tx, s.firm.id);
    return {
      open: await tx.trainingAssignment.findMany({ where: { userId: s.user.id, completedAt: null, moduleKey: { not: null } }, orderBy: { dueOn: "asc" } }),
      done: await tx.trainingCompletion.findMany({ where: { userId: s.user.id, passed: true }, orderBy: { completedAt: "desc" } }),
    };
  });
  const today = toIsoDate(new Date());
  const dueSoon = data.open.filter((a) => toIsoDate(a.dueOn) <= addMonths(today, 1));
  const nextRefresher = data.done.length ? addMonths(toIsoDate(data.done[data.done.length - 1].completedAt), 12) : null;
  const manage = can(s.user.roles, "approve.compliance");
  return (
    <div className="max-w-3xl space-y-6">
      <div className="space-y-1">
        <h1 className="text-3xl">My Training</h1>
        <p className="text-muted">Every completed course is saved as proof for inspections. {manage && <Link href="/app/inspection-pack#staff-training" className="text-accent underline">Download training register →</Link>}</p>
      </div>
      <section className={`rounded-2xl border p-4 text-sm ${data.open.some((a) => statusOf(a) === "overdue") ? "border-red-300 bg-red-50 dark:border-red-800 dark:bg-red-950" : data.open.length ? "border-amber-300 bg-amber-50 dark:border-amber-800 dark:bg-amber-950" : "border-green-300 bg-green-50 dark:border-green-800 dark:bg-green-950"}`} data-testid="training-status">
        {data.open.length
          ? <p className="font-semibold">{data.open.length} module{data.open.length === 1 ? "" : "s"} due{dueSoon.length ? ` by ${day(dueSoon[dueSoon.length - 1].dueOn)}` : ""}</p>
          : <p className="font-semibold">All training up to date ✓{nextRefresher ? ` · next refresher ${day(nextRefresher)}` : ""}</p>}
      </section>
      {data.open.length === 0 ? (
        <p className="text-sm text-muted">Nothing assigned to you right now.{nextRefresher ? ` Your next refresher is due on ${day(nextRefresher)}.` : " New required training appears here automatically."}</p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {data.open.map((a) => {
            const m = moduleByKey(a.moduleKey!);
            const st = statusOf(a);
            return (
              <li key={a.id} className="flex flex-col justify-between gap-3 rounded-2xl border border-border p-4 text-sm" data-testid="training-card">
                <div className="space-y-1">
                  <p className="font-semibold">{m?.title ?? a.moduleKey}</p>
                  <p className="text-muted">{m?.lengthMin} min · due {day(a.dueOn)}{a.reason === "CONTENT_CHANGE" ? " · updated content" : a.reason === "ANNUAL" ? " · yearly refresher" : ""}{m?.legal === false ? " · product onboarding" : ""}</p>
                  <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${CHIP[st].cls}`}>{CHIP[st].label}</span>
                </div>
                <Link href={`/app/firm/training/${a.id}`} className="self-start rounded-full bg-brand px-4 py-1.5 font-semibold text-brand-ink hover:brightness-105">{st === "in-progress" ? "Continue" : "Start"}</Link>
              </li>
            );
          })}
        </ul>
      )}
      <details className="rounded-2xl border border-border p-4 text-sm" open={data.open.length === 0 && data.done.length > 0 ? true : undefined}>
        <summary className="cursor-pointer font-semibold">Completed ({data.done.length})</summary>
        {data.done.length === 0 ? <p className="mt-2 text-muted">No completed training yet.</p> : (
          <ul className="mt-2 divide-y divide-border">
            {data.done.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>{c.moduleTitle} <span className="text-muted">· version {c.moduleVersion} · {day(c.completedAt)} · score {c.score}%</span></span>
                <a href={`/api/docs/training-certificate/${c.id}`} className="text-accent underline">Download certificate</a>
              </li>
            ))}
          </ul>
        )}
      </details>
      {manage && <p className="text-sm"><Link href="/app/team/training" className="text-accent underline">Team Training</Link>: who has done what, roles and reminders.</p>}
    </div>
  );
}
