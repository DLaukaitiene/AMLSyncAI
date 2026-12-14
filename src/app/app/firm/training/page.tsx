import Link from "next/link";
import { CheckCircle2, GraduationCap } from "lucide-react";
import { requireUser } from "@/lib/server/session";
import { withTenant } from "@/lib/server/db";
import { can } from "@/lib/auth/permissions";
import { statusOf, syncAssignments, trainingContext } from "@/lib/server/training";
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
      ctx: await trainingContext(tx, s.firm.id),
      open: await tx.trainingAssignment.findMany({ where: { userId: s.user.id, completedAt: null, moduleKey: { not: null } }, orderBy: { dueOn: "asc" } }),
      done: await tx.trainingCompletion.findMany({ where: { userId: s.user.id, passed: true }, orderBy: { completedAt: "desc" } }),
    };
  });
  const today = toIsoDate(new Date());
  const dueSoon = data.open.filter((a) => toIsoDate(a.dueOn) <= addMonths(today, 1));
  const nextRefresher = data.done.length ? addMonths(toIsoDate(data.done[data.done.length - 1].completedAt), 12) : null;
  const manage = can(s.user.roles, "approve.compliance");
  return (
    <div className="max-w-4xl space-y-6">
      <div className="space-y-1">
        <h1 className="text-3xl">My Training</h1>
        <p className="text-muted">{manage && <Link href="/app/inspection-pack#staff-training" className="text-accent underline">Download training register →</Link>}</p>
      </div>
      <section className={`rounded-2xl border p-4 text-sm ${data.open.some((a) => statusOf(a) === "overdue") ? "border-red-300 bg-red-50 dark:border-red-800 dark:bg-red-950" : data.open.length ? "border-amber-300 bg-amber-50 dark:border-amber-800 dark:bg-amber-950" : "border-green-300 bg-green-50 dark:border-green-800 dark:bg-green-950"}`} data-testid="training-status">
        {data.open.length
          ? <p className="font-semibold">{(() => {
              // Past the due date it says overdue, not "due by" [14 Dec 2026].
              const late = data.open.filter((a) => statusOf(a) === "overdue");
              const plural = (k: number) => `${k} module${k === 1 ? "" : "s"}`;
              return late.length
                ? `${plural(late.length)} overdue since ${day(late[0].dueOn)}${data.open.length > late.length ? ` · ${plural(data.open.length - late.length)} still to do` : ""}`
                : `${plural(data.open.length)} due${dueSoon.length ? ` by ${day(dueSoon[dueSoon.length - 1].dueOn)}` : ""}`;
            })()}</p>
          : <p className="font-semibold">All training up to date ✓{nextRefresher ? ` · next refresher ${day(nextRefresher)}` : ""}</p>}
      </section>
      {data.open.length === 0 ? (
        <p className="text-sm text-muted">Nothing assigned to you right now.{nextRefresher ? ` Your next refresher is due on ${day(nextRefresher)}.` : " New required training appears here automatically."}</p>
      ) : (
        <ul className="space-y-3">
          {data.open.map((a) => {
            const m = moduleByKey(a.moduleKey!);
            const st = statusOf(a);
            const lessons = m ? m.sections(data.ctx).length : 0;
            const steps = lessons + 2; // lessons + scenario + quiz
            const at = ((a.progress ?? {}) as { section?: number }).section;
            const pct = at === undefined ? 0 : Math.min(100, Math.round(((at + 1) / steps) * 100));
            return (
              <li key={a.id} className="flex flex-wrap items-center gap-4 rounded-2xl border border-border p-5 shadow-[var(--shadow-card)]" data-testid="training-card">
                <span className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-brand/15 text-accent"><GraduationCap aria-hidden className="h-6 w-6" /></span>
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="font-semibold">{m?.title ?? a.moduleKey}</p>
                  {m?.summary && <p className="text-sm text-muted">{m.summary}</p>}
                  <p className="flex flex-wrap items-center gap-2 pt-1 text-xs text-muted">
                    <span className={`inline-block rounded-full px-2 py-0.5 font-semibold ${CHIP[st].cls}`}>{CHIP[st].label}</span>
                    <span>{m?.lengthMin} min · {lessons} {lessons === 1 ? "lesson" : "lessons"} · due {day(a.dueOn)}{a.reason === "CONTENT_CHANGE" ? " · updated content" : a.reason === "ANNUAL" ? " · yearly refresher" : ""}{m?.legal === false ? " · product onboarding" : ""}</span>
                  </p>
                  {pct > 0 && <div className="flex items-center gap-2 pt-1"><div className="h-1.5 w-40 overflow-hidden rounded-full bg-surface"><div className="h-full rounded-full bg-brand" style={{ width: `${pct}%` }} /></div><span className="text-xs tabular-nums text-muted">{pct}%</span></div>}
                </div>
                <Link href={`/app/firm/training/${a.id}`} className="w-28 shrink-0 rounded-full bg-brand px-4 py-2 text-center text-sm font-semibold text-brand-ink hover:brightness-105">{st === "in-progress" ? "Continue" : "Start"}</Link>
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
                <span><CheckCircle2 aria-hidden className="mr-1.5 inline h-4 w-4 text-green-600" />{c.moduleTitle} <span className="text-muted">· version {c.moduleVersion} · {day(c.completedAt)} · score {c.score}%</span></span>
                <span className="flex gap-4">
                  {c.moduleKey && moduleByKey(c.moduleKey) && <Link href={`/app/firm/training/${c.assignmentId}`} className="text-accent underline">Read again</Link>}
                  <a href={`/api/docs/training-certificate/${c.id}`} className="text-accent underline">Download certificate</a>
                </span>
              </li>
            ))}
          </ul>
        )}
      </details>
      {manage && <p className="text-sm"><Link href="/app/team/training" className="text-accent underline">Team Training</Link>: who has done what, roles and reminders.</p>}
    </div>
  );
}
