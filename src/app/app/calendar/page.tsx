import { CalendarCheck } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import Link from "next/link";
import { requireUser } from "@/lib/server/session";
import { withTenant } from "@/lib/server/db";
import { bucket, type CalendarBucket } from "@/lib/rules/deadlines";
import { toIsoDate } from "@/lib/rules/dates";
import { can } from "@/lib/auth/permissions";
import { whistleblowingHandlers } from "@/lib/server/governance";
import { taskHref, taskLabel } from "@/lib/tasks/labels";
import { ActionForm, Field, Submit } from "@/components/form";
import { ActionButton } from "@/components/action-button";
import { addEventAction, closeEventAction } from "./actions";


const TITLES: Record<CalendarBucket, string> = { overdue: "Overdue", "due-30-days": "Due in the next 30 days", later: "Later", done: "Done" };

export default async function CalendarPage({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const s = await requireUser();
  const { show } = await searchParams;
  const today = toIsoDate(new Date());
  // Case and whistleblowing deadlines are need-to-know: hidden from users who can't open them (§8C.7).
  const hidden = [
    ...(can(s.user.roles, "case.view") ? [] : ["Case"]),
    ...((await withTenant(s.firm.id, (tx) => whistleblowingHandlers(tx, s.firm.id))).includes(s.user.id) ? [] : ["WhistleblowingReport"]),
  ];
  const tasks = await withTenant(s.firm.id, (tx) =>
    tx.task.findMany({
      where: { ...(show === "done" ? { status: "DONE" } : { status: "OPEN" }), objectType: { notIn: hidden }, NOT: { kind: { in: hidden.includes("Case") ? ["transaction-hold", "fiu-request", "discrepancy-report"] : [] } } },
      orderBy: { dueOn: "asc" },
      take: 500,
    }),
  );
  const groups = new Map<CalendarBucket, typeof tasks>();
  for (const t of tasks) {
    const b = bucket({ due: toIsoDate(t.dueOn), done: t.status === "DONE" }, today);
    groups.set(b, [...(groups.get(b) ?? []), t]);
  }
  const href = taskHref;
  const manage = can(s.user.roles, "approve.compliance");
  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-3xl">Compliance Calendar</h1>
        <Link href={show === "done" ? "/app/calendar" : "/app/calendar?show=done"} className="text-sm text-accent underline">{show === "done" ? "Show open" : "Show done"}</Link>
      </div>
      <details className="group" data-testid="add-event">
        <summary className="inline-flex cursor-pointer list-none rounded-full bg-brand px-5 py-2 text-sm font-semibold text-brand-ink hover:brightness-105 [&::-webkit-details-marker]:hidden">Add event</summary>
        <ActionForm action={addEventAction} className="mt-4 max-w-xl space-y-3 rounded-2xl border border-border p-4">
          <Field label="Title" name="title" required />
          <Field label="Date" name="date" type="date" required defaultValue={today} />
          <Field label="Note" name="note" hint="Optional." />
          <Submit>Add event</Submit>
        </ActionForm>
      </details>
      {tasks.length === 0 && <EmptyState icon={CalendarCheck} title="Nothing due" text="Client review dates, report deadlines, reviews and reminders appear here as soon as they are due. You're all caught up." />}
      {(["overdue", "due-30-days", "later", "done"] as CalendarBucket[]).filter((b) => groups.has(b)).map((b) => (
        <section key={b}>
          <h2 className={`mb-2 font-semibold ${b === "overdue" ? "text-red-700 dark:text-red-300" : ""}`}>{TITLES[b]}</h2>
          <ul className="divide-y divide-border rounded-xl border border-border text-sm">
            {groups.get(b)!.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2">
                {t.kind === "custom"
                  ? <span><span className="font-medium">{t.title}</span>{t.note && <span className="block text-xs text-muted">{t.note}</span>}</span>
                  : <Link href={href(t)} className="text-accent underline">{taskLabel(t)}</Link>}
                <span className="flex flex-wrap items-center gap-3">
                  {t.kind === "custom" && t.status === "OPEN" && (t.createdBy === s.user.id || manage) && (
                    <>
                      <ActionButton action={closeEventAction.bind(null, t.id, "DONE")}>Mark done</ActionButton>
                      <ActionButton action={closeEventAction.bind(null, t.id, "CANCELLED")}>Delete</ActionButton>
                    </>
                  )}
                  <span className="text-muted">{toIsoDate(t.dueOn)}</span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
