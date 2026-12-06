import Link from "next/link";
import { aiForFirm } from "@/lib/server/ai";
import { requireUser } from "@/lib/server/session";
import { withTenant } from "@/lib/server/db";
import { currentProfile } from "@/lib/server/country-profile";
import { decryptField } from "@/lib/server/crypto";
import { supervisorContact } from "@/lib/server/supervisor-contact";
import { tabCounts } from "@/lib/server/reports-area";
import { RECIPIENT_LABEL, RECIPIENT_OF, countdown, recipientContact, reportDeadline, shortName, type Recipient } from "@/lib/server/outgoing";
import { ReportBlock } from "@/components/report-block";
import { ReportsTabs } from "@/components/reports-tabs";

const ORDER: Recipient[] = ["fiu", "supervisor", "bo", "sanctions"];

/** To send: one card per outgoing report, grouped by recipient, each with its deadline and channel. */
export default async function ToSendPage() {
  const s = await requireUser("case.view");
  const { reports, profile, ai, sup, counts } = await withTenant(s.firm.id, async (tx) => ({
    ai: await aiForFirm(tx, s.firm.id),
    reports: (await tx.report.findMany({ orderBy: { createdAt: "desc" }, take: 200 })).map((r) => ({
      ...r, ...(({ narrative, aiDrafted }) => ({ narrative, aiDrafted }))(JSON.parse(decryptField(s.firm.id, r.contentEnc)) as { narrative?: string; aiDrafted?: boolean }),
    })),
    profile: (await currentProfile(tx, s.firm.id)).profile,
    sup: await supervisorContact(tx, s.firm.id),
    counts: await tabCounts(tx),
  }));
  const pending = reports.filter((r) => r.status !== "SUBMITTED");
  const sent = reports.filter((r) => r.status === "SUBMITTED");
  return (
    <div className="max-w-4xl space-y-8">
      <ReportsTabs active="send" counts={counts} />
      {pending.length === 0 && <p className="text-sm text-muted" data-testid="nothing-to-send">Nothing to send. Reports appear here when the Compliance Officer decides to report a suspicion, a payment needs a cash or threshold report, a register entry is wrong, or the supervisor must be told about a change.</p>}
      {ORDER.map((rec) => {
        const items = pending.filter((r) => RECIPIENT_OF[r.type] === rec);
        if (!items.length) return null;
        const who = recipientContact(rec, profile, sup.email);
        const name = who.name ?? RECIPIENT_LABEL[rec];
        const link = who.channel ? (who.channel.includes("@") ? `mailto:${who.channel}` : who.channel.startsWith("http") ? who.channel : `https://${who.channel}`) : null;
        return (
          <section key={rec} className="space-y-3" data-testid={`send-${rec}`}>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-lg font-semibold">To {name}</h2>
              {link ? <a href={link} target="_blank" rel="noreferrer" className="text-sm text-accent underline">{who.channel}</a> : <Link href="/app/settings/country-profile" className="text-sm text-accent underline">Add the channel in your Country Profile</Link>}
            </div>
            {items.map((r) => {
              const d = reportDeadline(r.type, r.createdAt, profile, sup.coChangeDays);
              const c = d.dueOn ? countdown(d.dueOn) : null;
              return (
                <div key={r.id} className="space-y-1">
                  <p className={`text-sm font-medium ${c?.overdue ? "text-red-700 dark:text-red-300" : c && c.days <= 2 ? "text-amber-700 dark:text-amber-300" : ""}`} data-testid="deadline">
                    {d.rule}{d.dueOn ? ` · by ${d.dueOn} (${c!.text})` : ""}
                  </p>
                  {(r.caseId || r.matterId) && <Link className="text-xs text-accent underline" href={r.caseId ? `/app/cases/${r.caseId}` : `/app/matters/${r.matterId}`}>{r.caseId ? "Open suspicion" : "Open case"}</Link>}
                  <ReportBlock r={r} narrative={r.narrative} aiDrafted={r.aiDrafted} profile={profile} back="/app/reports" ai={ai} recipient={shortName(who.name) ?? RECIPIENT_LABEL[rec]} />
                </div>
              );
            })}
          </section>
        );
      })}
      {sent.length > 0 && (
        <section className="space-y-2">
          <h2 className="font-semibold">Sent</h2>
          <ul className="divide-y divide-border rounded-xl border border-border text-sm">
            {sent.map((r) => <li key={r.id} className="flex flex-wrap justify-between gap-2 px-4 py-2"><span>{r.type === "SUPERVISOR_NOTICE" ? "Notice to supervisor" : RECIPIENT_LABEL[RECIPIENT_OF[r.type]]}</span><span className="text-muted">sent {r.submittedAt?.toISOString().slice(0, 10)} · ref. {r.submissionRef}</span></li>)}
          </ul>
        </section>
      )}
    </div>
  );
}
