import type { Prisma } from "@prisma/client";
import { requireUser } from "@/lib/server/session";
import { withTenant } from "@/lib/server/db";
import { can } from "@/lib/auth/permissions";
import { draftRiskAssessment, riskAssessmentAsDoc, saveRiskAnswers } from "@/lib/server/firm-docs";
import { currentProfile } from "@/lib/server/country-profile";
import { calculate, dataSummary, deriveControls } from "@/lib/server/bwra-calc";
import { ActionButton } from "@/components/action-button";
import { DocView } from "@/components/doc-view";
import { Help } from "@/components/help";
import { approveRiskAssessmentAction, startRiskAssessmentAction } from "../actions";
import { checkAction, saveAnswerAction, setReadinessAction, unchangedSinceLastAction } from "./bwra-actions";
import { BwraWizard, type Change } from "./wizard";
import { CONTROLS, QUESTIONS, toScoringAnswers, type Meta } from "@/lib/firm/bwra";
import { professionOf } from "@/lib/country-pack/professions";
import { bwraChanges } from "@/lib/server/bwra-drift";
import { lastSourceCheck } from "@/lib/server/source-checks";
import type { BwraSources } from "@/lib/firm/bwra-drift";

const srcLine = (x: BwraSources | null) => x ? ` · EU high-risk country list of ${day(new Date(x.highRiskListDate))}${x.nra ? ` · national risk assessment ${x.nra.periodCovered ?? ""}`.trimEnd() : ""}` : "";
const day = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

/** Business Risk Assessment [redesigned 28 Nov 2026]: data check first, then answers from data or best knowledge. */
export default async function RiskAssessmentPage() {
  const s = await requireUser();
  const edit = can(s.user.roles, "approve.compliance");
  const data = await withTenant(s.firm.id, async (tx) => {
    // First visit: open the assessment straight away (no "Start" button).
    if (edit && !(await tx.firmRiskAssessment.count())) await draftRiskAssessment(tx, { firmId: s.firm.id, userId: s.user.id });
    let draft = await tx.firmRiskAssessment.findFirst({ where: { status: { in: ["DRAFT", "PENDING_APPROVAL"] } }, orderBy: { version: "desc" } });
    // Controls AMLSync sees (AML Program, training…) stay up to date in a draft without asking the firm.
    if (edit && draft?.status === "DRAFT" && draft.path) {
      const meta = { ...((draft.answerMeta ?? {}) as unknown as Meta) };
      const derived = await deriveControls(tx, s.firm.id);
      let changed = false;
      for (const c of CONTROLS) {
        const d = derived[c.key];
        if (d && (meta[c.key]?.value !== d.value || meta[c.key]?.calcBasis !== d.basis)) { meta[c.key] = { source: "CALCULATED", value: d.value, calcValue: d.value, calcBasis: d.basis }; changed = true; }
      }
      if (changed) {
        const prof = professionOf(await tx.firm.findUniqueOrThrow({ where: { id: s.firm.id }, select: { profession: true, sectors: true } }));
        draft = await tx.firmRiskAssessment.update({ where: { id: draft.id }, data: { answerMeta: meta as unknown as Prisma.InputJsonValue } });
        await saveRiskAnswers(tx, { firmId: s.firm.id, userId: s.user.id }, draft.id, toScoringAnswers(meta, prof));
      }
    }
    const current = await tx.firmRiskAssessment.findFirst({ where: { status: "IN_FORCE" }, orderBy: { version: "desc" } });
    const firm = await tx.firm.findUniqueOrThrow({ where: { id: s.firm.id }, select: { profession: true, sectors: true } });
    const checker = draft?.checkedById ? await tx.user.findUnique({ where: { id: draft.checkedById }, select: { name: true } }) : null;
    return {
      draft, current, firm, checker,
      currentDoc: current ? await riskAssessmentAsDoc(tx, s.firm.id, current.id) : null,
      summary: await dataSummary(tx),
      calcs: draft ? await calculate(tx) : {},
      profile: (await currentProfile(tx, s.firm.id)).profile,
      drift: current ? await bwraChanges(tx, s.firm.id) : null,
    };
  });
  const checked = data.current ? await lastSourceCheck(data.profile.memberState) : null;
  const profession = professionOf(data.firm);
  // What changed since the last approved assessment, for answers AMLSync calculates.
  const prevMeta = (data.current?.answerMeta ?? {}) as unknown as Meta;
  const changes: Change[] = [];
  for (const q of QUESTIONS) {
    const prev = prevMeta[q.key]?.calcValue, now = data.calcs[q.key];
    if (prev === undefined || !now?.sufficient || JSON.stringify(prev) === JSON.stringify(now.value)) continue;
    const label = (v: unknown) => (Array.isArray(v) ? (v.length ? v.map((i) => q.options[i as number]).join(", ") : "None") : q.options[v as number] ?? "—");
    const score = (v: unknown) => (Array.isArray(v) ? v.length : (v as number));
    changes.push({ label: q.label, from: label(prev), to: label(now.value), up: score(now.value) > score(prev) });
  }
  const hrefs = Object.fromEntries(Object.entries(data.calcs).map(([k, c]) => [k, c.href]));
  const d = data.draft;

  return (
    <div className="max-w-6xl space-y-8">
      <div className="space-y-1">
        <h1 className="text-3xl">Business Risk Assessment</h1>
        <p className="text-muted">
          Also review it before you start a new service{"\u00a0"}<Help label="What counts as a new service?"><p>Something new you offer clients, for example company formation, acting as a nominee, holding or moving client money, or work for crypto businesses.</p></Help>, channel{"\u00a0"}<Help label="What is a channel?"><p>How you take on and deal with clients, for example onboarding fully online without meeting them, working through agents or introducers, or a new platform or app.</p></Help> or market{"\u00a0"}<Help label="What is a new market?"><p>New countries or client groups, for example clients from outside the EU, from higher-risk countries, or a new type of client such as property developers.</p></Help>.
        </p>
      </div>

      {data.current && data.currentDoc && (
        <section className="space-y-3 rounded-xl border border-border p-4">
          <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">In force: version {data.current.version}</h2><a className="text-sm text-accent underline" href={`/api/docs/risk-assessment/${data.current.id}`}>Download PDF</a></div>
          <p className="text-xs text-muted">{data.current.path === "A" && data.current.dataSnapshotAt ? `Based on AMLSync data · ${(data.current.dataBasis as { clients?: number } | null)?.clients ?? "?"} clients · ${day(data.current.dataSnapshotAt)}` : data.current.path ? "Based on the firm's estimates" : ""}{srcLine(data.current.sources as BwraSources | null)}{checked ? ` · sources checked by AMLSync on ${day(checked)}` : ""}</p>
          <details><summary className="cursor-pointer text-sm">Show</summary><div className="mt-3"><DocView doc={data.currentDoc} /></div></details>
        </section>
      )}

      {data.drift && data.drift.items.length > 0 && (
        <section className="space-y-1 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100" data-testid="bwra-changed">
          <p className="font-semibold">Changed since version {data.drift.version} was approved:</p>
          <ul className="list-disc space-y-0.5 pl-5">{data.drift.items.map((x) => <li key={x.text}>{x.href ? <a href={x.href} className="underline">{x.text}</a> : x.text}</li>)}</ul>
          <p>{d ? "Your new version below uses today's data." : edit ? "Start a review and approve a new version." : "The Owner or Compliance Officer needs to review it."}</p>
        </section>
      )}

      {!d && edit && <ActionButton action={startRiskAssessmentAction} variant="primary">{data.current ? "Start the annual review" : "Start the risk assessment"}</ActionButton>}

      {d && (
        <BwraWizard
          run={{ id: d.id, status: d.status, readiness: d.readiness, coveragePct: d.coveragePct, path: d.path, snapshot: d.dataSnapshotAt ? day(d.dataSnapshotAt) : null, snapshotClients: (d.dataBasis as { clients?: number } | null)?.clients ?? null, checkedBy: data.checker?.name ?? null, checkedAt: d.checkedAt ? day(d.checkedAt) : null }}
          meta={(d.answerMeta ?? {}) as unknown as Meta}
          profession={profession}
          summary={data.summary}
          changes={changes}
          canEdit={edit}
          canApprove={can(s.user.roles, "approve.management")}
          nationalReviewed={data.profile.nationalRiskAssessmentReviewed}
          eddCases={data.profile.additionalEddCases.map((c) => c.description)}
          hrefs={hrefs}
          setReadiness={setReadinessAction.bind(null, d.id)}
          saveAnswer={saveAnswerAction.bind(null, d.id)}
          unchanged={data.current?.readiness ? unchangedSinceLastAction.bind(null, d.id) : null}
          check={checkAction.bind(null, d.id)}
          approve={approveRiskAssessmentAction.bind(null, d.id)}
        />
      )}
    </div>
  );
}
