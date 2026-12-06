import { requireAdmin } from "@/lib/server/backoffice/access";
import { adminDb } from "@/lib/server/db";
import { Badge, fmtDateTime, Page, Section, Table } from "@/components/admin";
import { EU_CORE, EU_CORE_VERSION } from "@/lib/rules/eu-core";
import { countryProfileSchema, setupChecklist } from "@/lib/rules/country-profile";
import { PROFESSIONS, resolvePack, type Profession } from "@/lib/country-pack";
import { toIsoDate } from "@/lib/rules/dates";
import { ActionForm, Field, Submit } from "@/components/form";
import { nraFor } from "@/lib/country-pack/nra";
import { ensureNraLoaded } from "@/lib/server/nra-store";
import { recordSourceCheckAction, uploadNraAction } from "./actions";
import { sourceRows } from "@/lib/server/source-checks";
import { CHECK_EVERY_MONTHS } from "@/lib/backoffice/source-checks";

const EU = ["AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE", "IT", "LV", "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE"];
/** Parameters marked [verify] in src/lib/rules/eu-core.ts (§3A.4 provisional parameters). */
const PROVISIONAL = new Set(["cdd.linkedTransactionWindowDays"]);

function flatten(o: Record<string, unknown>, prefix = ""): [string, string][] {
  return Object.entries(o).flatMap(([k, v]) => (v && typeof v === "object" && !Array.isArray(v) ? flatten(v as Record<string, unknown>, `${prefix}${k}.`) : [[`${prefix}${k}`, String(v)] as [string, string]]));
}

/**
 * Rules content (§14): the EU Core catalogue (in code, versioned, changed by
 * pull request with review), Country Profile coverage across firms (counts of
 * filled parameters, never firm data), and official list freshness.
 */
export default async function ContentPage() {
  const admin = await requireAdmin("content.view");
  await ensureNraLoaded(true);
  const sources = await sourceRows();
  const nraRows = await adminDb.nraEdition.findMany({ orderBy: { createdAt: "desc" }, take: 50, select: { id: true, editionId: true, memberState: true, contentVersion: true, uploadedBy: true, createdAt: true } });
  const [profiles, lists] = await Promise.all([
    adminDb.countryProfileVersion.findMany({ orderBy: { version: "desc" }, distinct: ["firmId", "officeId"], select: { memberState: true, data: true } }),
    adminDb.screeningList.findMany({ where: { firmId: null }, orderBy: { loadedAt: "desc" }, select: { name: true, version: true, loadedAt: true, active: true, _count: { select: { entries: true } } } }),
  ]);
  const byState = new Map<string, { profiles: number; required: number; requiredMissing: number; reviewed: number }>();
  for (const p of profiles) {
    const parsed = countryProfileSchema.safeParse(p.data);
    if (!parsed.success) continue;
    const c = setupChecklist(parsed.data);
    const s = byState.get(p.memberState) ?? { profiles: 0, required: 0, requiredMissing: 0, reviewed: 0 };
    s.profiles++;
    s.required += c.filter((x) => x.status === "filled" || x.status === "required-missing").length;
    s.requiredMissing += c.filter((x) => x.status === "required-missing").length;
    if (parsed.data.nationalRiskAssessmentReviewed) s.reviewed++;
    byState.set(p.memberState, s);
  }
  const rules = flatten(EU_CORE as unknown as Record<string, unknown>).filter(([k]) => k !== "version");
  // Country Pack values still "To be confirmed" (AMLSync-only view), across countries and professions.
  const today = toIsoDate(new Date());
  const tbc = new Map<string, { state: string; key: string; display: string; professions: Set<string> }>();
  for (const st of EU) for (const prof of Object.keys(PROFESSIONS) as Profession[]) {
    for (const f of resolvePack(st, prof, today).all()) {
      if (f.sourceType !== "TBC") continue;
      const id = `${st}|${f.key}|${f.display}`;
      const row = tbc.get(id) ?? { state: st, key: f.key, display: f.display, professions: new Set<string>() };
      row.professions.add(prof);
      tbc.set(id, row);
    }
  }
  const allProfs = Object.keys(PROFESSIONS).length;
  const errorReports = await adminDb.countryPackErrorReport.findMany({ where: { status: "open" }, orderBy: { createdAt: "desc" }, take: 100 });
  return (
    <Page title="Rules content" intro={`EU Core ${EU_CORE_VERSION}. Rule changes are made in src/lib/rules/ through a reviewed pull request (four eyes) with tests, then released with release notes. Firms fill in Country Profiles themselves; AMLSync-maintained Country Packs are not built yet.`}>
      <Section title="Source checks" note={`Every ${CHECK_EVERY_MONTHS} months (FATF and the EU list also after each FATF plenary), check each official source for new rules and lists, update the app if needed, and record the check. Firms see the date of the last check on their Business Risk Assessment. The EU and UN sanctions lists download automatically every Monday.`}>
        <Table testId="source-checks" head={["Source", "Last checked", "Outcome", "Next due", ""]} rows={sources.map((x) => [
          <span key="t"><span className="block font-medium">{x.url ? <a href={x.url} target="_blank" rel="noreferrer" className="text-accent underline">{x.title}</a> : x.title}</span><span className="block text-xs text-muted">{x.what}</span></span>,
          x.lastCheckedAt ? `${fmtDateTime(x.lastCheckedAt)} · ${x.lastBy}` : "never",
          x.lastOutcome ? `${x.lastOutcome === "updated" ? "Updated" : "No change"}${x.lastNote ? `: ${x.lastNote}` : ""}` : "—",
          <Badge key="d" tone={x.overdue ? "bad" : "ok"}>{x.overdue ? "due now" : x.due.toISOString().slice(0, 10)}</Badge>,
          admin.can("content.edit") ? (
            <ActionForm key="f" action={recordSourceCheckAction.bind(null, x.key)} className="flex flex-wrap items-center gap-2">
              <select name="outcome" aria-label={`Outcome for ${x.title}`} className="rounded border border-border bg-transparent px-2 py-1 text-sm" defaultValue="no-change"><option value="no-change">No change</option><option value="updated">Updated</option></select>
              <input name="note" aria-label={`What changed: ${x.title}`} placeholder="What changed (if updated)" className="rounded border border-border bg-transparent px-2 py-1 text-sm" />
              <Submit variant="secondary">Record check</Submit>
            </ActionForm>
          ) : null,
        ])} />
      </Section>
      <Section title="National risk assessments" note="Sector summaries firms see in Country Profile, Step 3. The newest upload per country is in force; countries without an upload use the content bundled with the app. A new contentVersion asks firms there to review it again.">
        <Table testId="nra-editions" head={["State", "In force", "Content version", "Source"]} rows={EU.map((st) => { const n = nraFor(st); return n ? [st, n.id, String(n.contentVersion), nraRows.some((r) => r.memberState === st) ? "Uploaded" : "Bundled"] : null; }).filter((r): r is string[] => !!r)} />
        {nraRows.length > 0 && <Table head={["Uploaded", "Edition", "Version", "By"]} rows={nraRows.map((r) => [fmtDateTime(r.createdAt), `${r.memberState} · ${r.editionId}`, String(r.contentVersion), r.uploadedBy])} />}
        {admin.can("content.edit") && (
          <ActionForm action={uploadNraAction} className="mt-3 space-y-3">
            <Field label="JSON file (same format as src/content/nra/LT-2019-2022.json)" name="file">
              <input type="file" name="file" accept=".json,application/json" aria-label="JSON file" className="text-sm" />
            </Field>
            <Submit variant="secondary">Upload edition</Submit>
          </ActionForm>
        )}
      </Section>
      <Section title="Country Profile coverage" note="Per member state: firm profiles in use and how many required parameters are still empty. A state is ready to sell when AMLSync has a legally reviewed Country Pack for it [decide].">
        <Table testId="coverage" head={["State", "Profiles in use", "Required parameters missing", "National risk assessment reviewed", "State"]} rows={EU.map((st) => {
          const s = byState.get(st);
          const tone = !s ? "neutral" : s.requiredMissing === 0 ? "ok" : s.requiredMissing < s.required / 2 ? "warn" : "bad";
          return [st, s?.profiles ?? 0, s ? `${s.requiredMissing} of ${s.required}` : "—", s ? `${s.reviewed} of ${s.profiles}` : "—", <Badge key="b" tone={tone}>{!s ? "no firms" : tone === "ok" ? "complete" : tone === "warn" ? "partial" : "gaps"}</Badge>];
        })} />
      </Section>
      <Section title="Country Pack: error reports" note="Sent by firms with 'Report an error' on Settings → Country Profile. Fix the value in src/lib/country-pack/ (reviewed pull request), then close the report.">
        <Table testId="pack-errors" head={["Received", "State", "Field", "What's wrong", "Source"]} rows={errorReports.map((r) => [fmtDateTime(r.createdAt), r.memberState, <code key="k" className="text-xs">{r.fieldKey}</code>, r.message, r.source ?? "—"])} />
      </Section>
      <Section title="Country Pack: to be confirmed" note="Values firms see with an amber 'To be confirmed' chip. Confirm each with local counsel, then change its source to EU or NATIONAL with the legal reference and verification date.">
        <Table testId="pack-tbc" head={["State", "Field", "Value", "Professions"]} rows={[...tbc.values()].map((r) => [r.state, <code key="k" className="text-xs">{r.key}</code>, r.display, r.professions.size === allProfs ? "all" : [...r.professions].join(", ")])} />
      </Section>
      <div className="grid gap-6 lg:grid-cols-2">
        <Section title="EU Core catalogue" note="AMLR (EU) 2024/1624 unless stated. Application date 10 July 2027.">
          <Table head={["Parameter", "Value", ""]} rows={rules.map(([k, v]) => [<code key="k" className="text-xs">{k}</code>, v, PROVISIONAL.has(k) ? <Badge key="p" tone="warn">provisional [verify]</Badge> : ""])} />
        </Section>
        <Section title="Sanctions list ingestion" note="Load with scripts/load-list.mts; re-screening of all firms runs after each load (/api/cron/rescreen).">
          <Table head={["List", "Version", "Entries", "Loaded", "Freshness"]} rows={lists.map((l) => [l.name + (l.active ? "" : " (inactive)"), l.version, l._count.entries, fmtDateTime(l.loadedAt), Date.now() - l.loadedAt.getTime() > 86_400_000 ? <Badge key="f" tone="warn">older than 24 h</Badge> : <Badge key="f" tone="ok">fresh</Badge>])} empty="No official list loaded." />
        </Section>
      </div>
    </Page>
  );
}
