import { requireUser } from "@/lib/server/session";
import { withTenant } from "@/lib/server/db";
import { can } from "@/lib/auth/permissions";
import { INTEGRITY_QUESTIONS, isOnePersonFirm } from "@/lib/server/governance";
import { ActionForm, Field, Submit } from "@/components/form";
import { ActionButton } from "@/components/action-button";
import { reviewDeclarationAction, reviewStaffScreeningAction } from "../records-actions";
import { IntegrityForm } from "@/components/integrity-form";
import { latestStaffScreening } from "@/lib/server/staff-screening";
import { PageTitle, Help } from "@/components/help";

export default async function IntegrityPage() {
  const s = await requireUser();
  const manage = can(s.user.roles, "approve.compliance");
  const data = await withTenant(s.firm.id, async (tx) => ({
    onePerson: await isOnePersonFirm(tx, s.firm.id),
    mine: await tx.integrityDeclaration.findFirst({ where: { userId: s.user.id }, orderBy: { declaredAt: "desc" } }),
    all: manage ? await tx.integrityDeclaration.findMany({ orderBy: { declaredAt: "desc" }, take: 200 }) : [],
    names: new Map((await tx.user.findMany({ select: { id: true, name: true } })).map((u) => [u.id, u.name])),
    staff: manage ? await tx.user.findMany({ where: { deactivatedAt: null }, select: { id: true, name: true }, orderBy: { name: "asc" } }) : [],
    screening: manage ? await latestStaffScreening(tx) : new Map(),
  }));
  if (data.onePerson) {
    return (
      <div className="max-w-3xl space-y-2">
        <h1 className="text-3xl">Declarations &amp; Checks</h1>
        <p className="text-sm">Not required: staff checks don&apos;t apply to a one-person firm. This page becomes available when you invite colleagues.</p>
      </div>
    );
  }
  return (
    <div className="max-w-3xl space-y-8">
      <PageTitle className="text-3xl">Declarations &amp; Checks</PageTitle>
      {data.mine && <p className="text-sm">Your last declaration: {data.mine.declaredAt.toISOString().slice(0, 10)}.</p>}
      <details className="group" data-testid="declaration">
        <summary className="inline-flex cursor-pointer list-none rounded-full bg-brand px-5 py-2 text-sm font-semibold text-brand-ink hover:brightness-105 [&::-webkit-details-marker]:hidden">Make declaration</summary>
        <div className="mt-4"><IntegrityForm name={s.user.name} /></div>
      </details>
      {manage && (
        <section data-testid="staff-screening" className="space-y-3">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold">Staff screening</h2>
              <div className="flex items-start gap-2 text-sm text-muted"><p>Runs automatically for new staff and when lists change.</p><Help>Your colleagues&apos; names are checked against the sanctions and PEP lists loaded in the app. It doesn&apos;t count towards your screening limits.</Help></div>
            </div>
          </div>
          <ul className="divide-y divide-border rounded-xl border border-border text-sm">
            {data.staff.map((u) => {
              const r = data.screening.get(u.id);
              const matches = (r?.matches ?? []) as { listName: string; matchedName: string; score: number; reference: string | null }[];
              const label = !r ? "Not screened yet" : r.status === "clear" ? "No match" : r.status === "possible-match" ? "Possible match: review" : r.status === "cleared" ? "Not the same person (reviewed)" : "Confirmed match";
              const tone = !r ? "text-muted" : r.status === "possible-match" || r.status === "confirmed" ? "text-red-700 dark:text-red-300" : "text-emerald-700 dark:text-emerald-300";
              return (
                <li key={u.id} className="space-y-2 px-4 py-2">
                  <div className="flex flex-wrap justify-between gap-2">
                    <span>{u.name}</span>
                    <span className={tone}>{label}{r ? ` · ${r.screenedAt.toISOString().slice(0, 10)}` : ""}{r && <> · <a href={`/api/docs/staff-screening/${r.id}`} className="text-accent underline">PDF</a></>}</span>
                  </div>
                  {r && matches.length > 0 && (
                    <ul className="text-xs text-muted">
                      {matches.map((m, i) => <li key={i}>{m.listName}: {m.matchedName} ({Math.round(m.score * 100)}%){m.reference ? ` · ref ${m.reference}` : ""}</li>)}
                    </ul>
                  )}
                  {r?.reviewNote && <p className="text-xs text-muted">Review: {r.reviewNote}</p>}
                  {r?.status === "possible-match" && (
                    <ActionForm action={reviewStaffScreeningAction} className="space-y-2 rounded-lg border border-border p-3">
                      <input type="hidden" name="id" value={r.id} />
                      <div className="flex flex-wrap gap-4">
                        <label className="flex items-center gap-2"><input type="radio" name="outcome" value="cleared" /> Not the same person</label>
                        <label className="flex items-center gap-2"><input type="radio" name="outcome" value="confirmed" /> Confirmed match</label>
                      </div>
                      <Field label="Reason" name="note" required hint="E.g. different date of birth and nationality." />
                      <Submit>Record review</Submit>
                    </ActionForm>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}
      {manage && (
        <section>
          <h2 className="mb-2 text-lg font-semibold">All declarations</h2>
          <ul className="divide-y divide-border rounded-xl border border-border text-sm">
            {data.all.map((d) => {
              const a = d.answers as Record<string, string>;
              const flags = INTEGRITY_QUESTIONS.filter((q) => ("expect" in q ? a[q.id] !== q.expect : a[q.id] === "yes")).map((q) => q.id);
              return (
                <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2">
                  <span>{data.names.get(d.userId)} · {d.kind} · {d.declaredAt.toISOString().slice(0, 10)}{(flags.length > 0 || d.conflicts) && <span className="text-red-700 dark:text-red-300">{flags.length ? ` · check: ${flags.join(", ")}` : ""}{d.conflicts ? ` · conflict: ${d.conflicts}` : ""}</span>}</span>
                  {d.reviewedAt
                    ? <span className="text-muted">Reviewed {d.reviewedAt.toISOString().slice(0, 10)}{d.reviewedBy ? ` by ${data.names.get(d.reviewedBy) ?? "—"}` : ""}</span>
                    : <ActionButton action={reviewDeclarationAction.bind(null, d.id)}>Mark as reviewed</ActionButton>}
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
