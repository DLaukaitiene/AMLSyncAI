import { nationalSuggestions } from "@/lib/rules/national-suggestions";
import { emailOf } from "@/lib/firm/regulator-notice";
import { Help } from "@/components/help";
import Link from "next/link";
import { notFound } from "next/navigation";
import { aiForFirm } from "@/lib/server/ai";
import { requireUser } from "@/lib/server/session";
import { withTenant } from "@/lib/server/db";
import { currentProfile } from "@/lib/server/country-profile";
import { decryptField } from "@/lib/server/crypto";
import { CASE_LABELS, readContent } from "@/lib/server/cases";
import { ActionForm, Field, Submit } from "@/components/form";
import { ActionButton } from "@/components/action-button";
import { ReceiptForm, ReportBlock } from "@/components/report-block";
import { toIsoDate } from "@/lib/rules/dates";
import { answerFiuAction, decideAction, fiuInstructionAction, noteAction, resolveDiscrepancyAction, sanctionsNoticeAction } from "../actions";

const PROFESSIONS = ["ACCOUNTANT", "LEGAL"];

export default async function CasePage({ params }: { params: Promise<{ caseId: string }> }) {
  const { caseId } = await params;
  const s = await requireUser("case.view");
  const data = await withTenant(s.firm.id, async (tx) => {
    const c = await tx.case.findUnique({ where: { id: caseId } });
    if (!c) return null;
    const content = readContent(s.firm.id, c);
    const parties = await tx.party.findMany({ where: { id: { in: c.partyIds } }, include: { cddFiles: { select: { id: true, role: true } } } });
    const txs = await tx.transaction.findMany({ where: { caseId }, select: { id: true, date: true, amountEUR: true, customerId: true, deal: { select: { id: true, details: true } } }, orderBy: { date: "asc" } });
    const reports = (await tx.report.findMany({ where: { caseId }, orderBy: { createdAt: "asc" } })).map((r) => ({
      ...r, ...(({ narrative, aiDrafted }) => ({ narrative, aiDrafted }))(JSON.parse(decryptField(s.firm.id, r.contentEnc)) as { narrative?: string; aiDrafted?: boolean }),
    }));
    const users = new Map((await tx.user.findMany({ select: { id: true, name: true } })).map((u) => [u.id, u.name]));
    const firm = await tx.firm.findUniqueOrThrow({ where: { id: s.firm.id } });
    const ai = await aiForFirm(tx, s.firm.id);
    const { profile } = await currentProfile(tx, s.firm.id);
    return { c, content, parties, txs, reports, users, firm, profile, ai };
  });
  if (!data) notFound();
  const { c, content, parties, txs, reports, users, firm, profile } = data;
  const today = toIsoDate(new Date());
  const strReport = c.type === "INTERNAL_SUSPICION" ? reports.find((r) => r.type === "STR") : undefined;
  const otherReports = reports.filter((r) => r !== strReport);
  const holdActive = c.holdEndsOn && !c.fiuInstruction && toIsoDate(c.holdEndsOn) > today;

  return (
    <div className="max-w-4xl space-y-6">
      <div className="space-y-1">
        <p className="text-sm text-muted">Suspicion · {c.status}{c.decision ? ` · decision: ${c.decision}` : ""}</p>
        <h1 className="text-3xl">{CASE_LABELS[c.type]}</h1>
        <p className="text-sm">Opened {c.createdAt.toISOString().slice(0, 10)}{c.dueOn ? ` · due ${toIsoDate(c.dueOn)}` : ""}</p>
      </div>

      {c.holdEndsOn && (() => {
        const sent = strReport?.status === "SUBMITTED";
        const deals = [...new Map(txs.filter((t) => t.deal).map((t) => [t.deal!.id, t.deal!])).values()];
        const stopped = c.fiuInstruction === "stop";
        const tone = c.fiuInstruction === "proceed" || (!holdActive && sent) ? "bg-green-50 text-green-950 dark:bg-green-950 dark:text-green-100" : stopped ? "bg-red-50 text-red-950 dark:bg-red-950 dark:text-red-100" : "bg-amber-50 text-amber-950 dark:bg-amber-950 dark:text-amber-100";
        return (
          <section className={`space-y-3 rounded-xl p-4 text-sm ${tone}`} data-testid="deal-paused">
            <h2 className="text-base font-semibold">
              {c.fiuInstruction === "proceed" ? "You may go ahead" : stopped ? "Deal stopped by the FIU" : !sent ? "Deal paused: send the report first" : holdActive ? `Deal paused until ${toIsoDate(c.holdEndsOn!)}` : "Pause over: you may go ahead"}
            </h2>
            <p>
              {c.fiuInstruction === "proceed" ? "The FIU allowed you to go ahead." :
                stopped ? "The FIU told you not to go ahead. Keep everything paused until it says otherwise." :
                !sent ? "Don't go ahead with anything for this client until you have sent the report to the FIU." :
                holdActive ? "The FIU can tell you to stop. If it says nothing by then, you may go ahead." :
                `The waiting time ended on ${toIsoDate(c.holdEndsOn!)} without an answer from the FIU.`}
            </p>
            <div className="flex flex-wrap gap-2" aria-label="What is paused">
              {parties.map((p) => <span key={p.id} className="rounded-full bg-background/70 px-3 py-1">Client: {p.cddFiles[0] ? <Link className="underline" href={`/app/clients/${p.cddFiles[0].id}`}>{p.displayName}</Link> : p.displayName}</span>)}
              {deals.map((d) => <span key={d.id} className="rounded-full bg-background/70 px-3 py-1">Deal: <a className="underline" href={`/app/transactions?linked=${d.id}`} target="_blank" rel="noopener">{d.details || "Deal"}</a></span>)}
              {txs.map((t) => <span key={t.id} className="rounded-full bg-background/70 px-3 py-1">Transaction: €{Number(t.amountEUR).toLocaleString("en-IE")} on {toIsoDate(t.date)}</span>)}
            </div>
            {holdActive && sent && !c.fiuInstruction && (
              <ActionForm action={fiuInstructionAction.bind(null, caseId)} className="space-y-2 rounded-lg bg-background/70 p-3">
                <p className="font-medium">Did the FIU answer?</p>
                <fieldset className="flex flex-wrap gap-6">
                  <label className="flex items-center gap-2"><input type="radio" name="instruction" value="proceed" defaultChecked /> You may go ahead</label>
                  <label className="flex items-center gap-2"><input type="radio" name="instruction" value="stop" /> Don&apos;t go ahead</label>
                </fieldset>
                <Field label="How and when the FIU told you" name="note" required />
                <Submit variant="secondary">Record the FIU&apos;s answer</Submit>
              </ActionForm>
            )}
          </section>
        );
      })()}

      {(c.decidedAt || c.suspicionFormedAt) && (
        <section data-testid="case-times" className="grid gap-6 rounded-xl border border-border bg-surface p-4 text-sm md:grid-cols-2">
          {c.type === "INTERNAL_SUSPICION" && c.decision && (() => {
            const entry = [...(content.log ?? [])].reverse().find((l) => l.action.startsWith("decision:"));
            const label = c.decision === "report" ? "Report to the FIU" : c.decision === "privilege" ? "Don't report: professional confidentiality applies" : "Don't report (no grounds for suspicion)";
            return (
              <div className="space-y-2" data-testid="decision-made">
                <h2 className="font-semibold">Decision <span className="ml-1 rounded-full border border-border px-2 py-0.5 text-xs font-normal text-muted">locked</span></h2>
                <p><span className={`inline-flex rounded-full px-3 py-1 text-sm font-semibold ${c.decision === "report" ? "bg-red-100 text-red-900 dark:bg-red-900/40 dark:text-red-100" : "bg-green-100 text-green-900 dark:bg-green-900/40 dark:text-green-100"}`}>{label}</span></p>
                {entry?.text && <p><span className="text-muted">Reasons:</span> {entry.text}</p>}
                <p className="text-xs text-muted">{c.decidedAt ? fmtTime(c.decidedAt) : ""}{entry ? ` · ${users.get(entry.by) ?? "—"}` : ""}</p>
                {c.decision !== "report" && <p className="text-muted">Nothing to send. The decision and reasons are kept in the record.</p>}
              </div>
            );
          })()}
          <div>
            <h2 className="font-semibold">Recorded times <span className="ml-1 rounded-full border border-border px-2 py-0.5 text-xs font-normal text-muted">locked</span></h2>
            <dl className="mt-2 grid gap-1 sm:grid-cols-[12rem_1fr]">
              <dt className="text-muted">Internal report raised</dt><dd>{fmtTime(c.createdAt)}</dd>
              {c.suspicionFormedAt && (<><dt className="text-muted">Suspicion formed (decision to report)</dt><dd>{fmtTime(c.suspicionFormedAt)}</dd></>)}
              {c.decidedAt && (<><dt className="text-muted">Decision recorded</dt><dd>{fmtTime(c.decidedAt)}</dd></>)}
            </dl>
            <p className="mt-2 text-xs text-muted">Set automatically and cannot be edited.</p>
          </div>
        </section>
      )}

      <details className="group space-y-2 rounded-xl border border-border p-4 text-sm [&>*+*]:mt-2" open={!c.decision} data-testid="case-details">
        <summary className="cursor-pointer font-semibold">Details</summary>
        {parties.length > 0 && (
          <p>Concerns: {parties.map((p, i) => (
            <span key={p.id}>{i > 0 && ", "}{p.cddFiles[0] ? <Link className="text-accent underline" href={`/app/clients/${p.cddFiles[0].id}`}>{p.displayName}</Link> : p.displayName}</span>
          ))}</p>
        )}
        {txs.length > 0 && <p>Transactions: {txs.map((t, i) => <span key={t.id}>{i > 0 && ", "}<Link className="text-accent underline" href={`/app/transactions?client=${t.customerId}`}>€{Number(t.amountEUR).toLocaleString("en")} on {toIsoDate(t.date)}</Link></span>)}</p>}
        {content.summary && (() => {
          // The deal named in the summary opens in a new tab [17 Dec 2026].
          const deal = txs.find((t) => t.deal?.details && content.summary!.includes(t.deal.details))?.deal;
          if (!deal?.details) return <p><strong>What happened:</strong> {content.summary}</p>;
          const [before, ...rest] = content.summary!.split(deal.details);
          return <p><strong>What happened:</strong> {before}<a href={`/app/transactions?linked=${deal.id}`} target="_blank" rel="noopener" className="text-accent underline" data-testid="case-deal-link">{deal.details}</a>{rest.join(deal.details)}</p>;
        })()}
        {content.details && <WhySuspicious text={content.details} />}
        {content.amountEUR ? <p><strong>Amount:</strong> €{content.amountEUR.toLocaleString("en")}</p> : null}
        {content.attempted && <p>Attempted transaction (not carried out).</p>}
        {content.reason && <p><strong>Reason:</strong> {content.reason}</p>}
        {content.fiu && <p><strong>FIU request {content.fiu.reference}</strong> received {content.fiu.received}: {content.fiu.request}</p>}
        {content.discrepancy && <p><strong>{content.discrepancy.register}:</strong> {content.discrepancy.description}</p>}
        {typeof content.list === "string" && <p><strong>List:</strong> {content.list} (v{String(content.listVersion)}) — {String(content.comment ?? "")}</p>}
        <h3 className="pt-2 font-semibold">History</h3>
        <ul className="text-muted">
          {(content.log ?? []).map((l, i) => <li key={i}>{l.at.slice(0, 16).replace("T", " ")} · {users.get(l.by) ?? "—"} · {l.action}{l.text ? `: ${l.text}` : ""}</li>)}
        </ul>
        {c.type !== "INTERNAL_SUSPICION" && (
          <ActionForm action={noteAction.bind(null, caseId)} className="flex items-end gap-2">
            <div className="flex-1"><Field label="Add a note" name="text" /></div>
            <Submit variant="secondary">Add</Submit>
          </ActionForm>
        )}
      </details>

      {c.type === "INTERNAL_SUSPICION" && c.status === "open" && (
        <section className="space-y-3 rounded-xl border border-border p-4">
          <h2 className="font-semibold">Decision</h2>
          <ActionForm action={decideAction.bind(null, caseId)} className="space-y-3">
            <fieldset className="space-y-1 text-sm">
              <label className="flex items-center gap-2"><input type="radio" name="decision" value="report" /> Report to the FIU{profile.sroReportingRoute.enabled && profile.sroReportingRoute.body ? ` (through the ${profile.sroReportingRoute.body}, which forwards it)` : ""}</label>
              <label className="flex items-center gap-2"><input type="radio" name="decision" value="no-report" /> Don&apos;t report (no grounds for suspicion)</label>
              {firm.sectors.some((x) => PROFESSIONS.includes(x)) && (
                <label className="flex items-center gap-2">
                  <input type="radio" name="decision" value="privilege" /> Don&apos;t report: professional confidentiality applies
                </label>
              )}
              {firm.sectors.some((x) => PROFESSIONS.includes(x)) && (
                <p className="ml-6 text-xs text-muted" data-testid="privilege-info">
                  Lawyers, and tax advisers or accountants giving legal advice, don&apos;t have to report what they learn while working out a client&apos;s legal position or defending them in court. It doesn&apos;t apply if you know the client is asking for advice in order to launder money.
                  {profile.privilegeNarrowing.enabled && profile.privilegeNarrowing.transactionTypes.length ? ` In your country it doesn't cover: ${profile.privilegeNarrowing.transactionTypes.join(", ")}.` : ""}
                </p>
              )}
            </fieldset>
            <div className="flex items-center gap-2 text-sm">
              <label className="flex items-center gap-2"><input type="checkbox" name="hold" defaultChecked={txs.length > 0} /> Pause the deal for now</label>
              <Help>You can&apos;t stop a bank payment, and you don&apos;t need to. Pausing means you don&apos;t go ahead with the client&apos;s deal or service for now: don&apos;t sign, hand over, accept more money or pay anything out until the FIU answers or the waiting time ends. Don&apos;t send money back to the client without the FIU&apos;s agreement: it can alert them and move the money on.</Help>
            </div>
            <Field label="Reasons" name="reasons" required />
            <p className="text-xs text-muted">Once recorded, the decision and its time are locked and can&apos;t be edited.</p>
            <Submit>Record decision</Submit>
          </ActionForm>
        </section>
      )}

      {c.type === "INTERNAL_SUSPICION" && c.decision === "report" && strReport && (
        <section className="space-y-3 rounded-xl border-2 border-accent p-4 text-sm" data-testid="fiu-steps">
          {strReport.status === "SUBMITTED" ? (
            <>
              <h2 className="font-semibold">Sent to the FIU</h2>
              <ReceiptForm r={strReport} back={`/app/cases/${caseId}`} />
            </>
          ) : (
            <>
              <h2 className="font-semibold">Next: send the report to the FIU</h2>
              <p className="text-muted">Send it promptly. Don&apos;t tell the client or anyone involved that you are reporting.</p>
              <ol className="ml-5 list-decimal space-y-1">
                <li>Check the report text below and correct anything wrong.</li>
                <li>Download the report file.</li>
                <li>
                  {(() => {
                    // Short name and the email to send to [17 Dec 2026]: "Send it to FNTT: dokumentas@fntt.lt".
                    const sugg = nationalSuggestions(profile.memberState, []).fiu;
                    const fiu = profile.fiu ?? sugg;
                    if (!fiu) return <>Send it to your FIU. Add its email in <Link href="/app/settings/country-profile" className="text-accent underline">Country Profile</Link> so it shows here.</>;
                    const short = fiu.name.match(/\(([A-Z][A-Za-z]{1,10})[,)]/)?.[1] ?? fiu.name;
                    const email = emailOf(fiu.channel) ?? (sugg ? emailOf(sugg.channel) : null);
                    const via = profile.sroReportingRoute.enabled && profile.sroReportingRoute.body ? ` through the ${profile.sroReportingRoute.body}` : "";
                    return email
                      ? <>Send it to {short}{via}: <a href={`mailto:${email}`} className="font-semibold text-accent underline">{email}</a></>
                      : <>Send it to {short}{via}: {/^https?:\/\//.test(fiu.channel) ? <a href={fiu.channel} target="_blank" rel="noreferrer" className="text-accent underline">{fiu.channel}</a> : fiu.channel}</>;
                  })()}
                </li>
                <li>Press <span className="font-semibold">Mark as sent</span>. Add the receipt confirmation when you get it.</li>
              </ol>
              <ReportBlock r={strReport} narrative={strReport.narrative} aiDrafted={strReport.aiDrafted} profile={profile} back={`/app/cases/${caseId}`} ai={data.ai} />
            </>
          )}
        </section>
      )}


      {c.type === "FIU_REQUEST" && c.status === "open" && (
        <ActionForm action={answerFiuAction.bind(null, caseId)} className="space-y-2 rounded-xl border border-border p-4">
          <h2 className="font-semibold">Answer</h2>
          <Field label="What you sent and how" name="note" required />
          <Submit>Mark as answered</Submit>
        </ActionForm>
      )}

      {c.type === "DISCREPANCY" && c.status === "open" && (
        <ActionForm action={resolveDiscrepancyAction.bind(null, caseId)} className="space-y-2 rounded-xl border border-border p-4">
          <h2 className="font-semibold">Client corrected the register?</h2>
          <p className="text-sm text-muted">If the client corrects the register before the deadline, no report is needed. Otherwise submit the report below.</p>
          <Field label="How it was corrected" name="note" />
          <Submit variant="secondary">Mark resolved</Submit>
        </ActionForm>
      )}

      {c.type === "SANCTIONS_HIT" && !reports.some((r) => r.type === "SANCTIONS_NOTICE") && (
        <ActionButton action={sanctionsNoticeAction.bind(null, caseId)}>Draft notice to sanctions authority</ActionButton>
      )}

      {otherReports.length > 0 && (
        <section className="space-y-3">
          <h2 className="font-semibold">Reports</h2>
          {otherReports.map((r) => <ReportBlock key={r.id} r={r} narrative={r.narrative} aiDrafted={r.aiDrafted} profile={profile} back={`/app/cases/${caseId}`} ai={data.ai} />)}
        </section>
      )}
    </div>
  );
}

function fmtTime(d: Date) {
  return d.toISOString().slice(0, 16).replace("T", " ") + " UTC";
}

/** "Why suspicious": the reporter's reason, then flags and linked transactions as bullet lists (stored as lines). */
function WhySuspicious({ text }: { text: string }) {
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  const list = (label: string, items: string[]) => (
    <div key={label}>
      <p className="font-semibold">{label}</p>
      <ul className="ml-5 list-disc space-y-0.5">{items.map((x, i) => <li key={i}>{x.replace(/;$/, "")}</li>)}</ul>
    </div>
  );
  const reason = lines.filter((l) => !/^(Flags|Description|Linked transactions in the same deal):/.test(l));
  return (
    <div className="space-y-2" data-testid="why-suspicious">
      <p><strong>Why suspicious:</strong> {reason.join(" ") || "—"}</p>
      {lines.map((l) => {
        if (l.startsWith("Flags: ")) return list("Flags", l.slice(7).split(/;\s*(?=R\d+\b)/));
        if (l.startsWith("Linked transactions in the same deal: ")) return list("Linked transactions in the same deal", l.slice(38).split(/;\s*/));
        if (l.startsWith("Description: ")) return <p key="d"><strong>Description:</strong> {l.slice(13)}</p>;
        return null;
      })}
    </div>
  );
}
