import Link from "next/link";
import { requireUser } from "@/lib/server/session";
import { withTenant } from "@/lib/server/db";
import { readContent } from "@/lib/server/cases";
import { currentProfile } from "@/lib/server/country-profile";
import { supervisorContact } from "@/lib/server/supervisor-contact";
import { tabCounts } from "@/lib/server/reports-area";
import { countdown, shortName } from "@/lib/server/outgoing";
import { toIsoDate } from "@/lib/rules/dates";
import { ActionForm, Field, Submit } from "@/components/form";
import { ReportsTabs } from "@/components/reports-tabs";
import { fiuRequestAction } from "../cases/actions";

/** Requests from authorities: incoming FIU and supervisor requests, each with its deadline and the reply sent. */
export default async function RequestsPage() {
  const s = await requireUser("case.view");
  const { rows, profile, sup, counts } = await withTenant(s.firm.id, async (tx) => ({
    rows: (await tx.case.findMany({ where: { type: "FIU_REQUEST" }, orderBy: { createdAt: "desc" }, take: 200 })).map((c) => {
      const content = readContent(s.firm.id, c);
      return { id: c.id, status: c.status, dueOn: c.dueOn, fiu: content.fiu, reply: [...(content.log ?? [])].reverse().find((l) => l.action === "answered")?.text };
    }),
    profile: (await currentProfile(tx, s.firm.id)).profile,
    sup: await supervisorContact(tx, s.firm.id),
    counts: await tabCounts(tx),
  }));
  const fiuName = shortName(profile.fiu?.name) || "the FIU";
  const supName = sup.name || "your supervisor";
  const open = rows.filter((r) => r.status === "open");
  const done = rows.filter((r) => r.status !== "open");
  const Row = ({ r }: { r: (typeof rows)[number] }) => {
    const c = r.dueOn && r.status === "open" ? countdown(toIsoDate(r.dueOn)) : null;
    return (
      <li className="space-y-0.5 px-4 py-2">
        <p className="flex flex-wrap justify-between gap-2">
          <Link href={`/app/cases/${r.id}`} className="text-accent underline">{r.fiu?.from === "supervisor" ? supName : fiuName} · ref. {r.fiu?.reference}</Link>
          <span className={c?.overdue ? "font-semibold text-red-700 dark:text-red-300" : "text-muted"}>{r.status === "open" ? `answer by ${r.dueOn ? toIsoDate(r.dueOn) : "?"}${c ? ` (${c.text})` : ""}` : "answered"}</span>
        </p>
        <p className="text-xs text-muted">Received {r.fiu?.received}: {r.fiu?.request}</p>
        {r.reply && <p className="text-xs">Reply sent: {r.reply}</p>}
      </li>
    );
  };
  return (
    <div className="max-w-4xl space-y-8">
      <ReportsTabs active="requests" counts={counts} />
      <section className="space-y-2">
        <h2 className="font-semibold">Open requests ({open.length})</h2>
        {open.length ? <ul className="divide-y divide-border rounded-xl border border-border text-sm">{open.map((r) => <Row key={r.id} r={r} />)}</ul>
          : <p className="text-sm text-muted">No open requests. When {fiuName} or {supName} asks you for information, log it here so the deadline is counted for you.</p>}
      </section>
      {done.length > 0 && (
        <section className="space-y-2"><h2 className="font-semibold">Answered</h2><ul className="divide-y divide-border rounded-xl border border-border text-sm">{done.map((r) => <Row key={r.id} r={r} />)}</ul></section>
      )}
      <details className="max-w-xl rounded-xl border border-border p-4 text-sm">
        <summary className="cursor-pointer font-semibold">Log a request</summary>
        <ActionForm action={fiuRequestAction} className="mt-3 space-y-3">
          <Field label="From" name="from">
            <select name="from" aria-label="From" className="w-full rounded border border-border bg-transparent px-3 py-2 text-sm"><option value="fiu">{fiuName}</option><option value="supervisor">{supName}</option></select>
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Received on" name="received" type="date" required />
            <Field label="Their reference" name="reference" required />
          </div>
          <Field label="What they asked for" name="request" required />
          <Field label="Deadline (working days)" name="deadlineWorkingDays" type="number" hint={`Leave empty for ${profile.fiuRequestWorkingDays} working days; enter a shorter deadline if they set one.`} />
          <Submit variant="secondary">Log request</Submit>
        </ActionForm>
      </details>
    </div>
  );
}
