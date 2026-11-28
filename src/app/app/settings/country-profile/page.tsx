import Link from "next/link";
import { requireUser } from "@/lib/server/session";
import { withTenant } from "@/lib/server/db";
import { currentProfile } from "@/lib/server/country-profile";
import { setupChecklist } from "@/lib/rules/country-profile";
import { toIsoDate } from "@/lib/rules/dates";
import { can } from "@/lib/auth/permissions";
import { ActionForm, CountryField, Field, Submit } from "@/components/form";
import { ActionButton } from "@/components/action-button";
import { Help } from "@/components/help";
import { ProfessionChange, ReportError, SourceChips, type ChipField } from "@/components/country-pack-ui";
import { contactOf, privilegeApplies, professionOf, resolvePack, type Resolved } from "@/lib/country-pack";
import { OVERRIDABLE, nraEdition } from "@/lib/country-pack/apply";
import { COMMON_EDD_CASES } from "@/lib/rules/national-suggestions";
import { t } from "@/lib/i18n";
import { addOfficeAction } from "./actions";
import { addOverrideAction, confirmProfileAction, removeOverrideAction, reportPackErrorAction, saveClosureDaysAction, saveMissingAuthoritiesAction, saveNraAction, setProfessionAction } from "./pack-actions";

const NAMES = new Intl.DisplayNames(["en"], { type: "region" });
const ADJ: Record<string, string> = { LT: "Lithuanian" };
const day = (d: string) => new Date(`${d.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const area = "w-full rounded border border-border bg-transparent px-3 py-2 text-sm";

/**
 * Country Profile [redesigned 28 Nov 2026]: AMLSync supplies the country facts (read-only, each with its
 * source); the firm only confirms what is about the firm: its profession, stricter rules of its own, and
 * its review of the national risk assessment.
 */
export default async function CountryProfilePage({ searchParams }: { searchParams: Promise<{ office?: string }> }) {
  const s = await requireUser("countryProfile.view");
  const edit = can(s.user.roles, "countryProfile.edit");
  const sp = await searchParams;
  const today = toIsoDate(new Date());
  const d = await withTenant(s.firm.id, async (tx) => {
    const offices = await tx.office.findMany({ where: { isHome: false }, orderBy: { name: "asc" } });
    const office = offices.find((o) => o.id === sp.office) ?? null;
    return {
      offices, office,
      cur: await currentProfile(tx, s.firm.id, office?.id ?? null),
      firm: await tx.firm.findUniqueOrThrow({ where: { id: s.firm.id }, select: { profession: true, sectors: true } }),
      versions: await tx.countryProfileVersion.findMany({ where: { officeId: office?.id ?? null }, orderBy: { version: "desc" }, take: 20, select: { version: true, createdAt: true, source: true } }),
    };
  });
  const { cur, office, offices } = d;
  const p = cur.profile, saved = cur.saved;
  const officeId = office?.id ?? null;
  const country = NAMES.of(p.memberState) ?? p.memberState;
  const national = ADJ[p.memberState] ?? "National";
  const profession = professionOf(d.firm);
  const pack = resolvePack(p.memberState, profession, today);
  const report = (key: string) => reportPackErrorAction.bind(null, key, p.memberState);
  const chip = (title: string, r: Resolved, display?: string): ChipField | null => r.current ? {
    title, display: display ?? r.current.display, sourceType: r.current.sourceType, legalRef: r.current.legalRef, sourceUrl: r.current.sourceUrl, summary: r.current.summary,
    verifiedAt: r.current.verifiedAt, verifiedBy: r.current.verifiedBy, possibleChange: r.current.possibleChange, currentUntil: r.current.effectiveTo,
    upcoming: r.upcoming ? { display: r.upcoming.display, effectiveFrom: r.upcoming.effectiveFrom! } : null,
  } : null;
  const override = (k: string) => saved.overrides.find((o) => o.fieldKey === k);
  const missing = setupChecklist(p).filter((c) => c.status === "required-missing");
  const tbc = pack.all().filter((f) => f.sourceType === "TBC").length;
  const confirmed = !!saved.confirmation && saved.confirmation.packVersion === pack.version;
  const nra = pack.get<{ edition: string; url: string; situations: string[] }>("nra");
  const edition = nraEdition(pack);
  const signOff = saved.nraSignOff;
  const signedCurrent = !!signOff && signOff.edition === edition;
  const nraOk = p.nationalRiskAssessmentReviewed;
  const packCaseIds = new Set(nra.current?.value.situations ?? []);
  const firmCases = saved.additionalEddCases.filter((c) => !packCaseIds.has(c.id));
  const supervisor = contactOf(pack.get("supervisor"));
  const fiu = contactOf(pack.get("fiu"));
  const route = pack.get<{ via: string | null }>("strRoute");

  const Row = ({ label, r, value, k, badge }: { label: string; r: Resolved; value?: string; k: string; badge?: React.ReactNode }) => {
    const c = chip(label, r, value);
    return (
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 py-2" data-testid={`fact-${k}`}>
        <div className="min-w-0 space-y-0.5">
          <p className="text-xs text-muted">{label}</p>
          <p className="font-medium">{value ?? r.current?.display ?? `Not in the Country Pack for ${country} yet`}{badge}</p>
        </div>
        {c && <div className="flex shrink-0 justify-end"><SourceChips f={c} national={national} /></div>}
      </div>
    );
  };
  const Card = ({ title, help, children, k }: { title: string; help?: React.ReactNode; children: React.ReactNode; k: string }) => (
    <section className="space-y-1 rounded-2xl border border-border bg-background p-4 text-sm" data-testid={`card-${k}`}>
      <div className="flex items-start justify-between gap-2">
        <h3 className="flex items-center gap-1.5 font-semibold">{title}{help && <Help label={`What is this: ${title}?`}>{help}</Help>}</h3>
        <ReportError action={report(k)} />
      </div>
      <div className="divide-y divide-border">{children}</div>
    </section>
  );
  // A list box with one "Report an error" at its top right.
  const Box = ({ k, children }: { k: string; children: React.ReactNode }) => (
    <div className="relative rounded-2xl border border-border bg-background px-4 pt-8 text-sm">
      <div className="absolute right-4 top-2"><ReportError action={report(k)} /></div>
      <div className="divide-y divide-border">{children}</div>
    </div>
  );
  const Stricter = ({ k }: { k: string }) => { const o = override(k); return o ? <span className="ml-2 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-900 dark:bg-emerald-900/40 dark:text-emerald-200" title={`Reason: ${o.reason}`}>{t("cp.stricter")}: {o.value}</span> : null; };

  return (
    <div className="max-w-5xl space-y-8">
      {/* Header card */}
      <section className="space-y-3 rounded-2xl border border-border bg-background p-5" data-testid="cp-header">
        <div className="space-y-1">
          <h1 className="text-3xl">{t("cp.title")}</h1>
          <p className="font-medium">{t("cp.header", { country, where: office ? `${office.name} (${t("cp.host")})` : t("cp.home"), version: pack.version, date: day(pack.compiledAt) })}</p>
          <p className="text-muted">{t("cp.intro")}</p>
          {!edit && <p className="text-sm text-muted">Only a Compliance Officer can change the Country Profile.</p>}
        </div>
        {offices.length > 0 && (
          <nav className="flex flex-wrap gap-3 text-sm" aria-label="Offices">
            <Link className={office ? "text-accent underline" : "font-semibold"} href="/app/settings/country-profile">Home country</Link>
            {offices.map((o) => <Link key={o.id} className={office?.id === o.id ? "font-semibold" : "text-accent underline"} href={`/app/settings/country-profile?office=${o.id}`}>{o.name} ({o.memberState})</Link>)}
          </nav>
        )}
        <ProfessionChange action={setProfessionAction} memberState={p.memberState} current={profession} today={today} canEdit={edit && !office} />
        <div className="space-y-1 rounded-xl bg-surface p-3 text-sm" data-testid="country-status">
          <p className="font-semibold">{t("cp.status")}</p>
          <ul className="space-y-1">
            <li>{p.supervisors.length ? <>✓ Supervisor: {p.supervisors[0].name}</> : <>✗ Supervisor missing: you can&apos;t record notices to your supervisor as sent.</>}</li>
            <li>{p.fiu ? <>✓ Suspicion reports: {p.sroReportingRoute.enabled ? `through the ${p.sroReportingRoute.body}` : p.fiu.name}</> : <>✗ FIU missing: you can draft suspicion reports but not record them as sent.</>}</li>
            {!p.sanctionsAuthority && <li>✗ Sanctions authority missing: you can&apos;t record a freezing report as sent.</li>}
            {!p.boRegister && <li>✗ Register of company owners missing: you can&apos;t record a discrepancy report as sent.</li>}
            <li>{nraOk ? <>✓ National risk assessment reviewed · next review due {day(signOff!.dueOn)}</> : signOff && !signedCurrent ? <>⚠ A new national risk assessment was published: review it again (<a href="#nra" className="text-accent underline">below</a>).</> : signOff ? <>⚠ National risk assessment review overdue since {day(signOff.dueOn)} (<a href="#nra" className="text-accent underline">review</a>).</> : <>⚠ National risk assessment not reviewed yet: your Business Risk Assessment can&apos;t take it into account (<a href="#nra" className="text-accent underline">review</a>).</>}</li>
            <li>{confirmed ? <>✓ Details confirmed by {saved.confirmation!.byName}</> : <>⚠ Not confirmed yet: check the details and confirm at the bottom of the page.</>}</li>
            {saved.overrides.length > 0 && <li>✓ {saved.overrides.length} stricter rule{saved.overrides.length === 1 ? "" : "s"} of your own</li>}
          </ul>
          {tbc > 0 && <p className="pt-1 text-xs text-muted">{t("cp.tbcCount", { n: tbc })}</p>}
        </div>
      </section>

      {/* Section 1 */}
      <section className="space-y-3">
        <h2 className="text-xl font-semibold">1. {t("cp.s1")}</h2>
        <div className="grid items-start gap-4 md:grid-cols-2">
          <Card k="supervisor" title={t("cp.supervisor")} help={<p>The public body or professional body that checks your firm follows the anti-money-laundering rules. It can inspect you, ask for records and fine you. It depends on your profession.</p>}>
            <Row k="supervisor" label="Supervisor" r={pack.get("supervisor")} />
            {supervisor?.email && <p className="py-2">Email for notices: <a href={`mailto:${supervisor.email}`} className="text-accent underline">{supervisor.email}</a></p>}
          </Card>
          <Card k="str" title={t("cp.str")} help={<p>When your Compliance Officer decides something about a client or payment is suspicious, the report goes here. Never tell the client.</p>}>
            <Row k="strRoute" label="Where you send them" r={route} value={route.current ? (route.current.value.via ? `Through the ${route.current.value.via}, which forwards them to ${fiu?.name ?? "the FIU"}` : fiu?.name ?? "The FIU") : fiu?.name ?? "Your FIU"} />
            <Row k="fiu" label="Financial intelligence unit (FIU)" r={pack.get("fiu")} />
            {fiu && <p className="py-2 text-muted">What you send: suspicion reports, cash reports and answers to FIU requests.</p>}
            {privilegeApplies(profession) && <p className="rounded-lg bg-surface p-2 text-xs" data-testid="privilege-note">Professional confidentiality: as a {profession === "accountant" ? "professional giving legal advice" : "legal professional"}, you don&apos;t have to report what you learn while working out a client&apos;s legal position or defending them. You&apos;ll see this option again when deciding on a report.</p>}
          </Card>
          <Card k="sanctions" title={t("cp.sanctions")} help={<p>If a client or its owner is on a sanctions list, stop, freeze anything you hold for them and report it here straight away.</p>}>
            <Row k="sanctions" label="Report freezes to" r={pack.get("sanctions")} />
          </Card>
          <Card k="bo" title={t("cp.bo")} help={<p>The official register of who really owns companies. Check company clients against it and report differences.</p>}>
            <Row k="boRegister" label="Register" r={pack.get("boRegister")} />
            <Row k="boDiscrepancyDays" label="Report differences within" r={pack.get("boDiscrepancyDays")} />
          </Card>
          <Card k="business" title={t("cp.business")} help={<p>Use an extract as proof that a company client exists and who represents it.</p>}>
            <Row k="businessRegister" label="Register" r={pack.get("businessRegister")} />
          </Card>
          <Card k="dpa" title={t("cp.dpa")} help={<p>Report personal data breaches here within 72 hours.</p>}>
            <Row k="dataProtection" label="Authority" r={pack.get("dataProtection")} />
          </Card>
          <Card k="whistle" title={t("cp.whistle")} help={<p>Where your staff can report wrongdoing outside the firm and be protected.</p>}>
            <Row k="whistleblowing" label="Authority" r={pack.get("whistleblowing")} />
          </Card>
        </div>
        {missing.length > 0 && (
          <div className="space-y-2 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100" data-testid="missing-authorities">
            <p>{t("cp.notInPack", { country })}</p>
            {edit && (
              <ActionForm action={saveMissingAuthoritiesAction} className="grid gap-3 sm:grid-cols-2">
                <input type="hidden" name="officeId" value={officeId ?? ""} />
                {!p.supervisors.length && <><Field label="Supervisor: name" name="supervisor.name" /><Field label="Supervisor: how to contact them" name="supervisor.channel" /></>}
                {!p.fiu && <><Field label="FIU name" name="fiu.name" /><Field label="FIU reporting channel" name="fiu.channel" /></>}
                {!p.sanctionsAuthority && <><Field label="Sanctions authority: name" name="sanctionsAuthority.name" /><Field label="Sanctions authority: how to contact them" name="sanctionsAuthority.channel" /></>}
                {!p.boRegister && <><Field label="Owners register: name" name="boRegister.name" /><Field label="Owners register: where to report differences" name="boRegister.channel" /></>}
                <div className="sm:col-span-2"><Submit variant="secondary">Save</Submit></div>
              </ActionForm>
            )}
          </div>
        )}
      </section>

      {/* Section 2 */}
      <section className="space-y-3">
        <h2 className="text-xl font-semibold">2. {t("cp.s2")}</h2>
        <Box k="cash">
          <Row k="cashCap" label="Largest cash payment you may accept" r={pack.get("cashCap")} badge={<Stricter k="cashCap" />} />
          <Row k="cashReport" label="Report large cash payments to the FIU" r={pack.get("cashReport")} value={pack.get("cashReport").current ? undefined : `No national cash-report rule in the Country Pack for ${country}`} badge={<><Stricter k="cashReportThreshold" /><Stricter k="cashReportDays" /></>} />
        </Box>
      </section>

      {/* Section 3 */}
      <section className="space-y-3">
        <h2 className="text-xl font-semibold">3. {t("cp.s3")}</h2>
        <Box k="deadlines">
          <Row k="fiuRequestDays" label="Answer FIU requests" r={pack.get("fiuRequestDays")} badge={<Stricter k="fiuRequestDays" />} />
          <Row k="holdDays" label="Hold a suspicious transaction" r={pack.get("holdDays")} />
          <Row k="highValueGoods" label="High-value goods reports (cars from €250,000; aircraft or boats from €7.5 million)" r={pack.get("highValueGoods")} />
          <Row k="boDiscrepancyDays" label="Register of company owners: report differences" r={pack.get("boDiscrepancyDays")} />
          <Row k="retentionYears" label="Keep records" r={pack.get("retentionYears")} badge={<Stricter k="retentionYears" />} />
        </Box>
        {edit && (
          <details className="rounded-2xl border border-border p-4 text-sm" data-testid="overrides">
            <summary className="cursor-pointer font-semibold">Use a stricter rule in your firm</summary>
            <p className="mt-2 text-muted">You can make a rule stricter for your firm (a shorter deadline, a lower cash limit, longer record keeping), never more relaxed. Give a reason; it&apos;s kept with the version.</p>
            {saved.overrides.length > 0 && (
              <ul className="mt-2 divide-y divide-border rounded-xl border border-border">
                {saved.overrides.map((o) => (
                  <li key={o.fieldKey} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                    <span>{OVERRIDABLE[o.fieldKey as keyof typeof OVERRIDABLE]?.label ?? o.fieldKey}: <strong>{o.value}</strong> <span className="text-xs text-muted">· {o.reason} · {o.createdBy}, {day(o.createdAt)}</span></span>
                    <ActionButton action={removeOverrideAction.bind(null, o.fieldKey, officeId)}>Remove</ActionButton>
                  </li>
                ))}
              </ul>
            )}
            <ActionForm action={addOverrideAction} className="mt-3 grid gap-3 sm:grid-cols-3">
              <input type="hidden" name="officeId" value={officeId ?? ""} />
              <label className="space-y-1"><span className="block text-xs font-medium">Rule</span>
                <select name="fieldKey" className="w-full rounded border border-border bg-background px-2 py-1.5" aria-label="Rule">{Object.entries(OVERRIDABLE).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select>
              </label>
              <Field label="Your stricter value" name="value" type="number" />
              <Field label="Reason" name="reason" />
              <div className="sm:col-span-3"><Submit variant="secondary">Add stricter rule</Submit></div>
            </ActionForm>
          </details>
        )}
      </section>

      {/* Section 4 */}
      <section className="space-y-3" id="nra">
        <h2 className="text-xl font-semibold">4. {t("cp.s4")}</h2>
        <div className="space-y-3 rounded-2xl border border-border bg-background p-4 text-sm">
          {nra.current ? <Row k="nra" label="Edition" r={nra} /> : <p className="text-muted">AMLSync hasn&apos;t added {country}&apos;s national risk assessment yet. You&apos;ll usually find it on your FIU&apos;s or supervisor&apos;s website: add the high-risk situations it names below, then sign off.</p>}
          <ActionForm action={saveNraAction} className="space-y-3">
            <input type="hidden" name="officeId" value={officeId ?? ""} />
            {nra.current && (
              <fieldset className="space-y-1">
                <legend className="text-xs font-medium">High-risk situations it names (ticked by AMLSync; clients in them always get enhanced checks)</legend>
                {COMMON_EDD_CASES.filter((c) => packCaseIds.has(c.id)).map((c) => <label key={c.id} className="flex items-start gap-2"><input type="checkbox" checked disabled readOnly className="mt-0.5" /> {c.description}</label>)}
              </fieldset>
            )}
            <Field label="Situations you add (one per line)" name="extra">
              <textarea name="extra" rows={2} className={area} defaultValue={firmCases.map((c) => c.description).join("\n")} aria-label="Situations you add" disabled={!edit} />
            </Field>
            <label className="flex items-start gap-2"><input type="checkbox" name="signOff" disabled={!edit} className="mt-0.5" /> <span>I&apos;ve reviewed the national risk assessment and our Business Risk Assessment reflects it.<span className="block text-xs text-muted">{signOff ? `Last signed off by ${signOff.byName} on ${day(signOff.at)}${signedCurrent ? ` · next review due ${day(signOff.dueOn)}` : " · a new edition has been published since"}.` : "Not signed off yet."} Signing off sets the next review in 12 months and adds it to your Compliance Calendar.</span></span></label>
            {edit && <Submit variant="primary">Save</Submit>}
          </ActionForm>
        </div>
      </section>

      {/* Section 5 */}
      <section className="space-y-3">
        <h2 className="text-xl font-semibold">5. {t("cp.s5")}</h2>
        <Box k="identification">
          <Row k="idDocuments" label="Accepted identity documents" r={pack.get("idDocuments")} />
          <Row k="eidSchemes" label="Accepted electronic identification (eIDAS)" r={pack.get("eidSchemes")} />
          <Row k="nationalIdFormat" label="National identity number" r={pack.get("nationalIdFormat")} />
          <Row k="taxIdFormat" label="Tax identification number" r={pack.get("taxIdFormat")} />
          <Row k="pepFunctions" label="Politically exposed persons: official list of prominent public functions" r={pack.get("pepFunctions")} />
          <Row k="nationalSanctions" label="National sanctions list" r={pack.get("nationalSanctions")} />
        </Box>
      </section>

      {/* Section 6 */}
      <section className="space-y-3">
        <h2 className="text-xl font-semibold">6. {t("cp.s6")}</h2>
        <div className="space-y-3 rounded-2xl border border-border bg-background p-4 text-sm">
          <Row k="workingDays" label="Working days" r={{ current: { key: "workingDays", value: null, display: "Monday to Friday", sourceType: "EU", summary: "Deadlines counted in working days skip weekends and public holidays.", legalRef: "Regulation 1182/71" } }} />
          <Row k="holidays" label="Public holidays" r={pack.get("holidays")} />
          {pack.get<string[]>("holidays").current && (
            <details><summary className="cursor-pointer text-xs text-accent underline">See the dates</summary><p className="mt-2 text-xs text-muted">{pack.get<string[]>("holidays").current!.value.map(day).join(" · ")}</p></details>
          )}
          <ActionForm action={saveClosureDaysAction} className="space-y-2">
            <input type="hidden" name="officeId" value={officeId ?? ""} />
            <Field label="Your own closure days (YYYY-MM-DD, one per line)" name="days" hint="Only for your firm's calendar. Legal deadlines don't change.">
              <textarea name="days" rows={2} className={area} defaultValue={saved.firmClosureDays.join("\n")} aria-label="Your own closure days" disabled={!edit} />
            </Field>
            {edit && <Submit variant="secondary">Save closure days</Submit>}
          </ActionForm>
        </div>
      </section>

      {/* Confirm */}
      <section className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-4 text-sm ${confirmed ? "border-green-300 bg-green-50 dark:border-green-800 dark:bg-green-950" : "border-amber-300 bg-amber-50 dark:border-amber-800 dark:bg-amber-950"}`} data-testid="profile-confirm">
        <p>{confirmed ? <><strong>Confirmed ✓</strong> by {saved.confirmation!.byName} on {day(saved.confirmation!.at)}.</> : saved.confirmation ? <><strong>AMLSync updated these details</strong> since you confirmed them on {day(saved.confirmation.at)}. Check them and confirm again.</> : <><strong>Check these details and confirm</strong> they fit your firm. If something looks wrong, use “Report an error”.</>}</p>
        {edit && !confirmed && <ActionButton action={confirmProfileAction.bind(null, officeId, pack.version)} variant="primary">Confirm</ActionButton>}
      </section>

      {/* Footer */}
      <details className="rounded-xl border border-border p-4 text-sm">
        <summary className="cursor-pointer font-semibold">{t("cp.history")}</summary>
        <p className="mt-2 text-muted">Country Pack {country} v{pack.version}, compiled {day(pack.compiledAt)}. Your firm&apos;s changes (stricter rules, risk assessment sign-offs) are saved as versions; decisions keep the version that applied at the time.</p>
        <ul className="mt-2 divide-y divide-border">
          {d.versions.map((v) => <li key={v.version} className="flex justify-between py-2"><span>Version {v.version}{v.source ? ` · ${v.source}` : ""}</span><span className="text-muted">{v.createdAt.toISOString().slice(0, 10)}</span></li>)}
        </ul>
      </details>
      {edit && !office && (
        <details className="rounded-xl border border-border p-4 text-sm">
          <summary className="cursor-pointer font-semibold">{t("cp.offices")}</summary>
          <p className="mt-2 text-muted">If you have a branch or work in another country, inside or outside the EU, add it: it gets its own tab with that country&apos;s pack.</p>
          <ActionForm action={addOfficeAction} className="mt-3 grid gap-3 sm:grid-cols-3">
            <Field label="Office name" name="name" required />
            <CountryField label="Country of the office" name="memberState" required euFirst />
            <div className="flex items-end gap-2"><Submit variant="secondary">Add office</Submit></div>
          </ActionForm>
        </details>
      )}
    </div>
  );
}
