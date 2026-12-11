import { SECTORS } from "@/lib/server/auth/flows";
import { requireUser } from "@/lib/server/session";
import { withTenant } from "@/lib/server/db";
import { can } from "@/lib/auth/permissions";
import type { GeneratedDoc } from "@/lib/docs/model";
import { ActionForm, Submit } from "@/components/form";
import { ActionButton } from "@/components/action-button";
import { DocView } from "@/components/doc-view";
import { acknowledgeAction, aiSectionAction, approvePolicyAction, editSectionAction, generatePoliciesAction } from "../actions";
import { decideProgramTrainingAction } from "../training/actions";
import { programTrainingQuestion } from "@/lib/server/training";
import { GraduationCap } from "lucide-react";
import { aiForFirm } from "@/lib/server/ai";
import { GenerateProgram, type SourceCheck } from "@/components/generate-program";
import { currentProfile } from "@/lib/server/country-profile";
import { setupChecklist } from "@/lib/rules/country-profile";

export default async function PoliciesPage() {
  const s = await requireUser();
  const ai = await withTenant(s.firm.id, (tx) => aiForFirm(tx, s.firm.id));
  const docs = await withTenant(s.firm.id, async (tx) => {
    const rows = await tx.policyDocument.findMany({ where: { status: { in: ["DRAFT", "IN_FORCE"] } }, orderBy: [{ kind: "asc" }, { version: "desc" }], include: { acknowledgements: true } });
    const users = await tx.user.findMany({ where: { deactivatedAt: null }, select: { id: true, name: true } });
    return rows.map((r) => ({ ...r, doc: r.content as unknown as GeneratedDoc, missingAck: users.filter((u) => !r.acknowledgements.some((a) => a.userId === u.id)).map((u) => u.name), mine: r.acknowledgements.some((a) => a.userId === s.user.id) }));
  });
  const edit = can(s.user.roles, "approve.compliance");
  // What the AML Program is written from, with a quick status for each (shown before generating).
  const sources: SourceCheck[] = await withTenant(s.firm.id, async (tx) => {
    const firm = await tx.firm.findUniqueOrThrow({ where: { id: s.firm.id }, select: { sectors: true, size: true } });
    const ra = await tx.firmRiskAssessment.findFirst({ where: { status: "IN_FORCE" }, orderBy: { version: "desc" } });
    let missing = 0;
    try { missing = setupChecklist((await currentProfile(tx, s.firm.id)).profile).filter((c) => c.status === "required-missing").length; } catch { missing = 1; }
    return [
      { key: "firm", label: "Company Profile", href: "/app/settings/company-profile", linkText: "Company Profile", warn: !firm.sectors.length || firm.size == null,
        detail: `Sector: ${SECTORS.find(([v]) => v === firm.sectors[0])?.[1] ?? "not given"} · staff: ${firm.size ?? "not given"}` },
      { key: "ra", label: "Business Risk Assessment", href: "/app/firm/risk-assessment", linkText: "Business Risk Assessment", warn: !ra,
        detail: ra ? `Version ${ra.version} in force` : "Not approved yet: the AML Program will use default answers" },
      { key: "country", label: "Country Profile", href: "/app/settings/country-profile", linkText: "Country Profile", warn: missing > 0,
        detail: missing ? `${missing} required item(s) missing` : "Complete" },
    ];
  });
  const askTraining = edit ? await withTenant(s.firm.id, (tx) => programTrainingQuestion(tx, s.firm.id)) : null;
  const inForce = docs.filter((d) => d.status === "IN_FORCE");
  const drafts = docs.filter((d) => d.status === "DRAFT");
  return (
    <div className="max-w-4xl space-y-8">
      <h1 className="text-3xl">AML Program</h1>
      {askTraining && (
        <section className="flex flex-wrap gap-4 rounded-2xl border border-amber-300 bg-amber-50 p-5 dark:border-amber-800 dark:bg-amber-950" data-testid="program-training-question">
          <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand/15 text-accent"><GraduationCap aria-hidden className="h-5 w-5" /></span>
          <div className="min-w-0 flex-1 space-y-3">
            <div className="space-y-1">
              <p className="font-semibold">Should staff redo the “Our firm&apos;s AML Program” training?</p>
              <p className="text-sm">AML Program version {askTraining.version} is now in force. If the changes affect how staff work (for example who to report to, or the rules for taking on clients), ask them to do the 5-minute training again. {askTraining.trained ? `${askTraining.trained} completion${askTraining.trained === 1 ? "" : "s"} so far are on an earlier version.` : ""}</p>
            </div>
            <div className="flex flex-wrap gap-3">
              <ActionButton action={decideProgramTrainingAction.bind(null, true)} variant="primary">Yes, reissue the training</ActionButton>
              <ActionButton action={decideProgramTrainingAction.bind(null, false)}>No, current training is enough</ActionButton>
            </div>
          </div>
        </section>
      )}
      {edit && <GenerateProgram action={generatePoliciesAction} sources={sources} />}

      {drafts.map((d) => (
        <section key={d.id} className="space-y-4 rounded-md border border-amber-400 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">Draft: {d.doc.title} v{d.version}</h2>
            <a className="text-sm text-accent underline" href={`/api/docs/policy/${d.id}`}>Download PDF</a>
          </div>
          {edit && (
            <details>
              <summary className="cursor-pointer text-sm">Edit sections</summary>
              <div className="mt-3 space-y-4">
                {d.doc.sections.map((sec) => (
                  <div key={sec.id} className="space-y-1">
                  <ActionForm action={editSectionAction.bind(null, d.id, sec.id)} className="space-y-1">
                    <label className="block text-sm font-medium" htmlFor={`${d.id}-${sec.id}`}>{sec.heading}</label>
                    <textarea id={`${d.id}-${sec.id}`} name="text" rows={5} className="w-full rounded border border-border bg-transparent px-3 py-2 text-sm"
                      defaultValue={sec.blocks.map((b) => ("p" in b ? b.p : "list" in b ? b.list.join("\n") : "")).join("\n\n")} />
                    <Submit variant="secondary">Save section</Submit>
                  </ActionForm>
                  {ai && <ActionButton action={aiSectionAction.bind(null, d.id, sec.id, "/app/firm/policies")}>Improve with AI</ActionButton>}
                  </div>
                ))}
              </div>
            </details>
          )}
          <DocView doc={d.doc} />
          {d.doc.sections.some((x) => x.aiDrafted) && <p className="text-sm">Contains AI-drafted sections (marked). Approving confirms you reviewed them.</p>}
          {can(s.user.roles, "approve.management")
            ? <ActionButton action={approvePolicyAction.bind(null, d.id)} variant="primary">Approve and put in force</ActionButton>
            : <p className="text-sm text-muted">Needs approval by management (Owner).</p>}
        </section>
      ))}

      {inForce.map((d) => (
        <section key={d.id} className="space-y-3 rounded-xl border border-border p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">In force: {d.doc.title} v{d.version}</h2>
            <a className="text-sm text-accent underline" href={`/api/docs/policy/${d.id}`}>Download PDF</a>
          </div>
          {d.mine ? <p className="text-sm">You acknowledged this version.</p> : <ActionButton action={acknowledgeAction.bind(null, d.id)} variant="primary">I have read and will follow this {d.kind}</ActionButton>}
          {edit && d.missingAck.length > 0 && <p className="text-sm text-muted">Not yet acknowledged by: {d.missingAck.join(", ")}</p>}
          <details><summary className="cursor-pointer text-sm">Show</summary><div className="mt-3"><DocView doc={d.doc} /></div></details>
        </section>
      ))}
    </div>
  );
}
