import { AlertTriangle, CheckCircle2, Clock, GraduationCap, ListTodo } from "lucide-react";
import { requireUser } from "@/lib/server/session";
import { withTenant } from "@/lib/server/db";
import { can } from "@/lib/auth/permissions";
import { builtInByTitle, modulesForFirm } from "@/lib/training/built-in";
import { ActionForm, Submit } from "@/components/form";
import { EmptyState } from "@/components/empty-state";
import { TrainingPlayer, type PlayerModule } from "@/components/training/training-player";
import { assignTrainingAction, completeTrainingAction } from "../records-actions";

const day = (d: Date) => d.toISOString().slice(0, 10);

/** The module as lessons: built-in modules get their illustrated lessons; others show their stored text. */
function playerModule(stored: { title: string; minutes: number; content: string }): PlayerModule {
  const b = builtInByTitle(stored.title);
  if (b) return { title: b.title, summary: b.summary, minutes: b.minutes, lessons: b.lessons, quiz: b.quiz };
  return {
    title: stored.title, minutes: stored.minutes, quiz: [],
    lessons: [{ title: stored.title, blocks: stored.content.split(/\n{2,}/).filter(Boolean).map((body) => ({ type: "text" as const, body })) }],
  };
}

function Stat({ icon: Icon, label, value, tone = "" }: { icon: typeof Clock; label: string; value: string | number; tone?: string }) {
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-border p-4">
      <span className={`inline-flex h-10 w-10 items-center justify-center rounded-xl ${tone || "bg-brand/15 text-accent"}`}><Icon aria-hidden className="h-5 w-5" /></span>
      <div><p className="text-2xl font-bold leading-none tabular-nums">{value}</p><p className="mt-1 text-xs text-muted">{label}</p></div>
    </div>
  );
}

export default async function TrainingPage() {
  const s = await requireUser();
  const manage = can(s.user.roles, "approve.compliance");
  const data = await withTenant(s.firm.id, async (tx) => ({
    mine: await tx.trainingAssignment.findMany({ where: { userId: s.user.id }, include: { module: true }, orderBy: { dueOn: "asc" } }),
    all: manage ? await tx.trainingAssignment.findMany({ include: { module: { select: { title: true } } }, orderBy: { assignedAt: "desc" }, take: 300 }) : [],
    users: await tx.user.findMany({ where: { deactivatedAt: null }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    sectors: (await tx.firm.findUniqueOrThrow({ where: { id: s.firm.id }, select: { sectors: true } })).sectors as string[],
  }));
  const today = day(new Date());
  const open = data.mine.filter((a) => !a.completedAt);
  const done = data.mine.filter((a) => a.completedAt).sort((a, b) => +b.completedAt! - +a.completedAt!);
  const overdue = open.filter((a) => day(a.dueOn) < today).length;
  const minutesLeft = open.reduce((n, a) => n + (builtInByTitle(a.module.title)?.minutes ?? a.module.minutes), 0);

  const names = new Map(data.users.map((u) => [u.id, u.name]));
  const team = [...new Set(data.all.map((a) => a.userId))].map((userId) => {
    const rows = data.all.filter((a) => a.userId === userId);
    return {
      userId, name: names.get(userId) ?? "Former user", total: rows.length,
      completed: rows.filter((a) => a.completedAt).length,
      overdue: rows.filter((a) => !a.completedAt && day(a.dueOn) < today).length,
      rows,
    };
  }).sort((a, b) => b.overdue - a.overdue || a.name.localeCompare(b.name));

  return (
    <div className="max-w-4xl space-y-10">
      <div>
        <h1 className="text-3xl">My Training</h1>
        <p className="mt-1 text-sm text-muted">Short illustrated lessons on spotting and stopping money laundering, each with a quick knowledge check. Completions are part of the supervisor file.</p>
      </div>

      <section className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-4">
          <Stat icon={ListTodo} label="To do" value={open.length} />
          <Stat icon={AlertTriangle} label="Overdue" value={overdue} tone={overdue ? "bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200" : ""} />
          <Stat icon={CheckCircle2} label="Completed" value={done.length} tone="bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-200" />
          <Stat icon={Clock} label="Minutes left" value={minutesLeft} />
        </div>

        {data.mine.length === 0 ? (
          <EmptyState icon={GraduationCap} title="Nothing assigned to you" text="When the Compliance Officer assigns training, it appears here. Everyone completes it on joining and every year." />
        ) : (
          <>
            {open.length > 0 && <h2 className="pt-2 text-lg">To do</h2>}
            {open.map((a) => (
              <TrainingPlayer key={a.id} id={a.id} module={playerModule(a.module)} dueOn={day(a.dueOn)} completedOn={null}
                overdue={day(a.dueOn) < today} completeAction={completeTrainingAction.bind(null, a.id)} />
            ))}
            {done.length > 0 && <h2 className="pt-4 text-lg">Completed</h2>}
            {done.map((a) => (
              <TrainingPlayer key={a.id} id={a.id} module={playerModule(a.module)} dueOn={day(a.dueOn)} completedOn={day(a.completedAt!)} overdue={false} />
            ))}
          </>
        )}
      </section>

      {manage && (
        <section className="space-y-5 border-t border-border pt-8">
          <div>
            <h2 className="text-xl">Assign training</h2>
            <p className="mt-1 text-sm text-muted">Choose who should do the training. Everyone gets AML essentials plus the module for your sector, on joining and every year. It is due 30 days after you assign it, and each completion is recorded with the person&apos;s confirmation.</p>
          </div>
          <ActionForm action={assignTrainingAction} className="space-y-5 rounded-2xl border border-border p-5">
            <div className="space-y-2">
              <p className="text-sm font-semibold">What each person gets</p>
              <ol className="grid gap-2 sm:grid-cols-2">
                {modulesForFirm(data.sectors).map((m, i) => (
                  <li key={m.key} className="flex gap-3 rounded-xl border border-border bg-surface p-3 text-sm">
                    <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-navy text-xs font-bold text-white dark:bg-brand dark:text-brand-ink">{i + 1}</span>
                    <span className="space-y-0.5">
                      <span className="block font-medium">{m.title}</span>
                      <span className="block text-xs text-muted">{m.minutes} min · {m.lessons.length} lessons · {m.quiz.length} questions{m.sectors ? " · for your sector" : " · for everyone"}</span>
                    </span>
                  </li>
                ))}
              </ol>
            </div>
            <fieldset>
              <legend className="mb-2 text-sm font-semibold">People</legend>
              <div className="flex flex-wrap gap-2">
                {data.users.map((u) => (
                  <label key={u.id} className="flex cursor-pointer items-center gap-2 rounded-full border border-border px-3 py-1.5 text-sm hover:border-accent has-[:checked]:border-accent has-[:checked]:bg-brand/5">
                    <input type="checkbox" name="userId" value={u.id} defaultChecked /> {u.name}
                  </label>
                ))}
              </div>
            </fieldset>
            <Submit variant="secondary">Assign</Submit>
          </ActionForm>

          {team.length > 0 && (
            <div className="space-y-3">
              <h3 className="text-lg">Team progress</h3>
              <ul className="divide-y divide-border rounded-2xl border border-border">
                {team.map((t) => (
                  <li key={t.userId}>
                    <details className="group">
                      <summary className="flex cursor-pointer list-none flex-wrap items-center gap-3 px-4 py-3 text-sm">
                        <span className="min-w-[8rem] flex-1 font-medium">{t.name}</span>
                        <span className="flex w-48 items-center gap-2">
                          <span className="h-2 flex-1 overflow-hidden rounded-full bg-surface"><span className="block h-full rounded-full bg-brand" style={{ width: `${Math.round((t.completed / t.total) * 100)}%` }} /></span>
                          <span className="w-12 text-right text-xs tabular-nums">{t.completed}/{t.total}</span>
                        </span>
                        <span className="w-20 text-right text-xs">{t.overdue ? <span className="font-semibold text-red-700 dark:text-red-300">{t.overdue} overdue</span> : t.completed === t.total ? <span className="text-green-700 dark:text-green-300">All done</span> : <span className="text-muted">On track</span>}</span>
                      </summary>
                      <ul className="space-y-1 bg-surface px-4 py-3 text-sm">
                        {t.rows.map((a) => (
                          <li key={a.id} className="flex justify-between gap-3">
                            <span>{builtInByTitle(a.module.title)?.title ?? a.module.title}</span>
                            <span className={a.completedAt ? "text-green-700 dark:text-green-300" : day(a.dueOn) < today ? "text-red-700 dark:text-red-300" : "text-muted"}>
                              {a.completedAt ? `completed ${day(a.completedAt)}` : `due ${day(a.dueOn)}`}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </details>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
