import { requireUser } from "@/lib/server/session";
import { withTenant } from "@/lib/server/db";
import { currentProfile } from "@/lib/server/country-profile";
import { setupChecklist, belowNationalDefaults } from "@/lib/rules/country-profile";
import { EU_FIELDS } from "@/lib/country-pack/data";
import { nraCards, nraFor, ratingTone } from "@/lib/country-pack/nra";
import { can } from "@/lib/auth/permissions";
import { ActionForm, CountryField, Field, Submit } from "@/components/form";
import { addOfficeAction, saveProfileAction } from "./actions";
import Link from "next/link";
import { Help } from "@/components/help";
import { nationalSuggestions } from "@/lib/rules/national-suggestions";
import { contactOf, professionOf, resolvePack, PACK_VERSION } from "@/lib/country-pack";
import { toIsoDate } from "@/lib/rules/dates";

const NAMES = new Intl.DisplayNames(["en"], { type: "region" });
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

const area = "w-full rounded border border-border bg-transparent px-3 py-2 text-sm";

export default async function CountryProfilePage({ searchParams }: { searchParams: Promise<{ office?: string }> }) {
  const s = await requireUser("countryProfile.view");
  const edit = can(s.user.roles, "countryProfile.edit");
  const sp = await searchParams;
  const { cur, versions, offices, office, firm } = await withTenant(s.firm.id, async (tx) => {
    const offices = await tx.office.findMany({ where: { isHome: false }, orderBy: { name: "asc" } });
    const office = offices.find((o) => o.id === sp.office) ?? null;
    return {
      offices,
      office,
      cur: await currentProfile(tx, s.firm.id, office?.id ?? null),
      firm: await tx.firm.findUniqueOrThrow({ where: { id: s.firm.id }, select: { sectors: true, profession: true, sectorOther: true } }),
      versions: await tx.countryProfileVersion.findMany({ where: { officeId: office?.id ?? null }, orderBy: { version: "desc" }, take: 20, select: { version: true, createdAt: true, source: true } }),
    };
  });
  const p = cur.profile;
  const checklist = setupChecklist(p);
  const weaker = belowNationalDefaults(p);

  const missing = checklist.filter((c) => c.status === "required-missing");
  const country = NAMES.of(p.memberState) ?? p.memberState;
  // Suggested national details (pre-filled, marked, saved only when the person saves).
  const sectors = firm.sectors as string[];
  const sug = nationalSuggestions(p.memberState, sectors);
  const today = toIsoDate(new Date());
  const cp = resolvePack(p.memberState, professionOf(firm), today);
  const ct = (k: string) => { const x = contactOf(cp.get(k)); return x ? { name: x.name, channel: x.email ?? x.url } : undefined; };
  const sup = contactOf(cp.get("supervisor"));
  const pack = { supervisor: sup ? { name: sup.name, channel: sup.email ?? "" } : undefined, fiu: ct("fiu"), sanctionsAuthority: ct("sanctions"), boRegister: ct("boRegister"), dataProtectionAuthority: ct("dataProtection"), whistleblowing: contactOf(cp.get("whistleblowing"))?.name };
  const retention = cp.get<number>("retentionYears");
  const packVersion = PACK_VERSION[p.memberState] ?? 1;
  const saved = cur.saved;
  const confirmed = !!saved.confirmation && saved.confirmation.packVersion === packVersion;
  const report = (what: string) => `/app/support?subject=${encodeURIComponent(`Country pack error: ${what} (${country})`)}&text=${encodeURIComponent(`The ${what} shown for ${country} looks wrong. The correct one is: `)}`;
  const nra = nraFor(p.memberState);
  const nraCardList = nra ? nraCards(nra, firm.sectors as string[], firm.sectorOther) : [];
  // Holidays: suggest the national list, or add the later years it covers to what the firm saved.
  // Locked only where AMLSync has the national value; EU-wide rows are minimums a country may tighten, so those stay editable.
  const known = Object.fromEntries(["cashCap", "cashReport", "fiuRequestDays", "retentionYears", "holidays"].map((k) => { const c = cp.get(k).current; return [k, !!c && !EU_FIELDS.includes(c)]; })) as Record<"cashCap" | "cashReport" | "fiuRequestDays" | "retentionYears" | "holidays", boolean>;
  const packHolidays = cp.get<string[]>("holidays").current?.value;
  const lastSaved = p.holidays.length ? [...p.holidays].sort().at(-1)! : "";
  const laterSuggested = (sug.holidays ?? []).filter((d) => d > lastSaved);
  const holidaysValue = known.holidays && packHolidays ? [...packHolidays].sort() : [...new Set([...p.holidays, ...laterSuggested])].sort();
  const holidaysThisYear = holidaysValue.filter((d) => d.startsWith(today.slice(0, 4))).length;
  const has = { supervisor: p.supervisors.length > 0, fiu: p.fiu !== null, sanctions: p.sanctionsAuthority !== null, bo: p.boRegister !== null };

  return (
    <div className="max-w-3xl space-y-8">
      {/* 1. What this page is, in two sentences */}
      <div className="space-y-2">
        <h1 className="text-3xl">Country Profile · {country}{office ? ` · ${office.name} (host state)` : " · home state"}</h1>
        <p className="text-muted">The anti-money-laundering rules are the same across the EU, but each country may add its own details: such as which authorities to report to, cash limits and local deadlines. Fill them in for your country; the app will then use them for your reports, deadlines and client checks.</p>
        {offices.length > 0 && (
          <nav className="flex flex-wrap gap-3 text-sm" aria-label="Offices">
            <Link className={office ? "text-accent underline" : "font-semibold"} href="/app/settings/country-profile">Home state</Link>
            {offices.map((o) => <Link key={o.id} className={office?.id === o.id ? "font-semibold" : "text-accent underline"} href={`/app/settings/country-profile?office=${o.id}`}>{o.name} ({o.memberState})</Link>)}
          </nav>
        )}
      </div>

      {/* 2. Where you stand */}
      <section className={`space-y-2 rounded-2xl border p-4 text-sm ${missing.length ? "border-amber-300 bg-amber-50 text-amber-950 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100" : "border-green-300 bg-green-50 text-green-950 dark:border-green-800 dark:bg-green-950 dark:text-green-100"}`} data-testid="country-status">
        {missing.length ? (
          <>
            <p className="font-semibold">{missing.length} thing{missing.length === 1 ? "" : "s"} to fill in</p>
            <ul className="list-disc space-y-0.5 pl-5">{missing.map((c) => <li key={c.parameter}>{PLAIN[c.parameter] ?? c.label}: without it you can draft and download reports, but not record them as sent.</li>)}</ul>
          </>
        ) : <p className="font-semibold">Everything required is filled in ✓</p>}
        {weaker.length > 0 && (
          <div data-testid="below-national">
            <p className="mt-2 font-semibold">Check these against your country&apos;s law</p>
            <ul className="list-disc pl-5">{weaker.map((w) => <li key={w}>{w}</li>)}</ul>
          </div>
        )}
      </section>

      {!edit && <p className="text-sm text-muted">Only a Compliance Officer can change the Country Profile.</p>}

      <ActionForm key={office?.id ?? "home"} action={saveProfileAction} className="space-y-6">
        <input type="hidden" name="officeId" value={office?.id ?? ""} />
        <fieldset disabled={!edit} className="space-y-6">
          {/* 3. Required: who you report to */}
          <Step n={1} title="Who you report to" note={Object.values(pack).every(Boolean) ? undefined : `AMLSync keeps these for your country where we know them. Fill in only the ones marked Missing; ask your supervising body if you're not sure.`}>
            <Authority title="Your AML supervisor" pack={pack.supervisor} report={report("AML supervisor")} filled={has.supervisor} why={<><p>The public body or professional body that checks your firm follows the anti-money-laundering rules. Which one depends on your country and profession: for example a national authority, a bar association or a chamber of auditors.</p><p>It can inspect your firm, ask for your records, and fine you if checks are missing. You inform it of things such as a new Compliance Officer.</p></>}>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Supervisor: name" name="supervisor.name" defaultValue={p.supervisors[0]?.name} />
                <Field label="Supervisor: how to contact them" name="supervisor.channel" defaultValue={p.supervisors[0]?.channel} />
              </div>
              <input type="hidden" name="supervisor.sector" value={p.supervisors[0]?.sector ?? ""} />
            </Authority>
            <Authority title="Financial intelligence unit (FIU)" pack={pack.fiu} report={report("FIU")} filled={has.fiu} why={<><p>The financial intelligence unit is the national body that receives reports when something about a client or a payment looks suspicious.</p><p>When your Compliance Officer decides to report, the report goes here. It may ask you for more information or tell you to hold a payment, and you must not tell the client.</p></>}>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="FIU name" name="fiu.name" defaultValue={p.fiu?.name ?? ""} />
                <Field label="FIU reporting channel" name="fiu.channel" defaultValue={p.fiu?.channel ?? ""} />
              </div>
            </Authority>
            <div className="space-y-1 rounded-lg bg-surface p-3" data-testid="report-route">
              <div className="flex items-start justify-between gap-2">
                <h3 className="font-semibold">Suspicion reports go to</h3>
                <Link href={report("suspicion-report route")} className="shrink-0 text-xs text-accent underline">Report an error</Link>
              </div>
              <p className="text-sm">{p.sroReportingRoute.enabled && p.sroReportingRoute.body ? <>The {p.sroReportingRoute.body}, which forwards them to the {p.fiu?.name ?? "FIU"}.</> : <>{p.fiu?.name ?? "Your FIU"}</>}</p>
            </div>
            <Authority title="Sanctions authority" pack={pack.sanctionsAuthority} report={report("sanctions authority")} filled={has.sanctions} why={<><p>The national body responsible for EU sanctions.</p><p>If a client, or someone who owns or controls them, is on a sanctions list, you must not deal with them, freeze anything you hold for them, and report it to this authority straight away.</p></>}>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Sanctions authority: name" name="sanctionsAuthority.name" defaultValue={p.sanctionsAuthority?.name ?? ""} />
                <Field label="Sanctions authority: how to contact them" name="sanctionsAuthority.channel" defaultValue={p.sanctionsAuthority?.channel ?? ""} />
              </div>
            </Authority>
            <Authority title="Register of company owners" pack={pack.boRegister} report={report("register of company owners")} filled={has.bo} why={<><p>The official national register of who really owns and controls companies (the beneficial owners).</p><p>You check your company clients against it. If what a client tells you doesn&apos;t match the register, you must report the difference to the register.</p></>}>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Owners register: name" name="boRegister.name" defaultValue={p.boRegister?.name ?? ""} />
                <Field label="Owners register: where to report differences" name="boRegister.channel" defaultValue={p.boRegister?.channel ?? ""} />
              </div>
            </Authority>
            <Authority title="Data protection authority" optional pack={pack.dataProtectionAuthority} report={report("data protection authority")} filled={!!p.dataProtectionAuthority} why={<><p>The national body that enforces data protection rules (GDPR).</p><p>If client data is lost, stolen or seen by someone who shouldn&apos;t see it, you may have to report it here within 72 hours. Your privacy notice for clients names it too.</p></>}>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Data protection authority: name" name="dataProtectionAuthority.name" defaultValue={p.dataProtectionAuthority?.name ?? ""} />
                <Field label="Data protection authority: contact" name="dataProtectionAuthority.channel" defaultValue={p.dataProtectionAuthority?.channel ?? ""} />
              </div>
            </Authority>
            <Authority title="Whistleblowing authority" optional pack={pack.whistleblowing ? { name: pack.whistleblowing, channel: "" } : undefined} report={report("whistleblowing authority")} filled={!!p.whistleblowing} why={<><p>The national body where your staff can report wrongdoing outside the firm, for example breaches of the anti-money-laundering rules, and be protected for doing so.</p><p>It&apos;s shown to your staff on the Whistleblowing page.</p></>}>
              <Field label="Where staff can report wrongdoing outside the firm (whistleblowing authority)" name="whistleblowing" defaultValue={p.whistleblowing?.externalChannel ?? ""} />
            </Authority>
          </Step>

          {/* 4. Cash: locked where AMLSync knows the national value */}
          <Step n={2} title="Cash rules">
            {known.cashCap ? (
              <Fact title="Cash limit" report={report("cash limit")}>€{p.cashCapEUR.toLocaleString("en")}<input type="hidden" name="cashCapEUR" value={p.cashCapEUR} /></Fact>
            ) : (
              <Field label="Cash limit (EUR)" name="cashCapEUR" type="number" defaultValue={p.cashCapEUR} hint="The largest cash payment allowed in your residence country. Payments above it are flagged." />
            )}
            {known.cashReport ? (
              <Fact title="Cash payments to report" report={report("cash report")}>
                {p.nationalCashReport.enabled && p.nationalCashReport.thresholdEUR ? <>From €{p.nationalCashReport.thresholdEUR.toLocaleString("en")}, within {p.nationalCashReport.deadlineWorkingDays} working days</> : "None in your country"}
                <input type="hidden" name="cashReport.thresholdEUR" value={p.nationalCashReport.enabled ? p.nationalCashReport.thresholdEUR ?? "" : ""} />
                <input type="hidden" name="cashReport.deadlineWorkingDays" value={p.nationalCashReport.enabled ? p.nationalCashReport.deadlineWorkingDays ?? "" : ""} />
              </Fact>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Report cash payments from (EUR)" name="cashReport.thresholdEUR" type="number" defaultValue={p.nationalCashReport.enabled ? p.nationalCashReport.thresholdEUR ?? "" : ""} hint="Leave empty if your country has no such report." />
                <Field label="Report within (working days)" name="cashReport.deadlineWorkingDays" type="number" defaultValue={p.nationalCashReport.enabled ? p.nationalCashReport.deadlineWorkingDays ?? "" : ""} />
              </div>
            )}
            {p.nationalCashReport.enabled && p.nationalCashReport.thresholdEUR && p.cashCapEUR < p.nationalCashReport.thresholdEUR && <p className="text-xs text-muted">The cash limit is lower, so you shouldn&apos;t receive this much cash at all; the report applies if it happens anyway.</p>}
          </Step>

          {/* 5. National risk assessment: AMLSync's summary for the firm's sector; never another country's content [4 Dec 2026] */}
          <Step n={3} title="Your country's risk assessment">
            {nra ? (
              <>
                <p className="text-sm text-muted">Our summary of the national risk assessment for your sector. Review it once a year.</p>
                <p className="text-xs text-muted">National Risk Assessment {nra.periodCovered} · {nra.publisher.replace(/ \(.*\)$/, "")} · published {fmtDay(nra.publishedOn)} · <a href={nra.sourceUrl} target="_blank" rel="noreferrer" className="text-accent underline">Open source</a></p>
                {nraCardList.length === 0 && <p className="text-sm">Your sector isn&apos;t covered separately. Use the summary for the sectors you work closest to, or add your own notes below.</p>}
                {nraCardList.map((c) => (
                  <div key={c.key} className="space-y-2 rounded-lg bg-surface p-3" data-testid={`nra-card-${c.key}`}>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-semibold">{NRA_SECTOR[c.key] ?? c.key}</h3>
                      {c.ml && <RatingBadge label="Money laundering" r={c.ml} />}
                      {c.tf && c.tf.overall !== "not assessed" && <RatingBadge label="Terrorist financing" r={c.tf} />}
                    </div>
                    <p className="text-sm">{c.summary.en}</p>
                    {c.products && <ul className="text-sm">{c.products.map((x) => <li key={x.name}>{x.name}: {x.ml.overall}</li>)}</ul>}
                    {(c.scenarios || c.weaknessesNamed || c.nraRecommends) && (
                      <details className="text-sm">
                        <summary className="cursor-pointer text-accent">More detail</summary>
                        <div className="mt-2 space-y-2">
                          {c.scenarios && <NraList title="How criminals misuse this sector" items={c.scenarios} />}
                          {c.weaknessesNamed && <NraList title="Weak spots found" items={c.weaknessesNamed} />}
                          {c.nraRecommends && <NraList title="What it recommends" items={c.nraRecommends} />}
                        </div>
                      </details>
                    )}
                  </div>
                ))}
              </>
            ) : (
              <p className="text-sm text-muted">We haven&apos;t summarised this country&apos;s national risk assessment yet. You&apos;ll find it on your FIU&apos;s or supervisor&apos;s website.</p>
            )}
            <Field label="Anything else you've seen in your own business (optional)" name="nraNotes">
              <textarea name="nraNotes" rows={2} className={area} defaultValue={saved.nraNotes} aria-label="Your own observations" />
            </Field>
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" name="nraReviewed" defaultChecked={p.nationalRiskAssessmentReviewed} className="mt-0.5" /> <span>{nra ? "We've reviewed this summary and our Business Risk Assessment reflects it." : "We've checked our country's national risk assessment and our Business Risk Assessment reflects it."}{saved.nraSignOff && p.nationalRiskAssessmentReviewed && <span className="block text-xs text-muted">Reviewed by {saved.nraSignOff.byName} on {fmtDay(saved.nraSignOff.at.slice(0, 10))} · next review {fmtDay(saved.nraSignOff.dueOn)}</span>}{saved.nraSignOff && !p.nationalRiskAssessmentReviewed && nra && <span className="block text-xs font-semibold text-amber-700 dark:text-amber-300">A new version of this summary is out: review it and tick again.</span>}</span>
            </label>
            {p.riskAssessmentWaiver && <input type="hidden" name="raWaiver" value="on" />}
          </Step>

          {/* 6. Deadlines and record keeping: locked where AMLSync knows the national value [4 Dec 2026] */}
          <Step n={4} title="Deadlines and record keeping">
            {known.fiuRequestDays ? (
              <Fact title="Answer FIU requests within" report={report("FIU request deadline")}>{p.fiuRequestWorkingDays} working days<input type="hidden" name="fiuRequestWorkingDays" value={p.fiuRequestWorkingDays} /></Fact>
            ) : (
              <Field label="Answer FIU requests within (working days)" name="fiuRequestWorkingDays" type="number" defaultValue={p.fiuRequestWorkingDays} />
            )}
            {known.retentionYears ? (
              <Fact title="Keep records for" report={report("record keeping period")}>
                {p.retentionYears} years after the relationship ends{retention.upcoming ? <>, {String(retention.upcoming.value)} years from {fmtDay(retention.upcoming.effectiveFrom!)}</> : null}
                <input type="hidden" name="retentionYears" value={p.retentionYears} />
              </Fact>
            ) : (
              <Field label="Keep records for (years)" name="retentionYears" type="number" defaultValue={p.retentionYears} />
            )}
            {known.holidays ? (
              <Fact title="Public holidays" report={report("public holidays")}>
                {holidaysThisYear} days in {today.slice(0, 4)}
                <details className="mt-1 text-xs"><summary className="cursor-pointer text-accent underline">View list</summary><ul className="mt-1 columns-2 sm:columns-3">{holidaysValue.map((d) => <li key={d}>{fmtDay(d)}</li>)}</ul></details>
                <input type="hidden" name="holidays" value={holidaysValue.join("\n")} />
              </Fact>
            ) : (
              <Field label="Public holidays (YYYY-MM-DD, one per line)" name="holidays">
                <textarea name="holidays" rows={4} className={area} defaultValue={holidaysValue.join("\n")} aria-label="Public holidays" />
              </Field>
            )}
            {/* Kept as saved, not asked. */}
            <input type="hidden" name="thresholdReportDeadlineWorkingDays" value={p.thresholdReportDeadlineWorkingDays ?? ""} />
            {WEEKDAYS.map((d, n) => p.workingWeekdays.includes(n + 1) && <input key={d} type="hidden" name={`wd.${n + 1}`} value="on" />)}
            {p.sroReportingRoute.enabled && <input type="hidden" name="sro.enabled" value="on" />}
            <input type="hidden" name="sro.body" value={p.sroReportingRoute.body ?? ""} />
            {p.privilegeNarrowing.enabled && <input type="hidden" name="privilege.enabled" value="on" />}
            <input type="hidden" name="privilege.types" value={p.privilegeNarrowing.transactionTypes.join("\n")} />
            <input type="hidden" name="businessRegister.name" value={p.businessRegister?.name ?? ""} />
            <input type="hidden" name="businessRegister.channel" value={p.businessRegister?.channel ?? ""} />
            <input type="hidden" name="idDocumentTypes" value={p.idDocumentTypes.join("\n")} />
            <input type="hidden" name="acceptedEidSchemes" value={p.acceptedEidSchemes.join("\n")} />
          </Step>

        </fieldset>
        {edit && <Submit>Save and confirm</Submit>}
      </ActionForm>

      {/* Confirm */}
      <section className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-4 text-sm ${confirmed ? "border-green-300 bg-green-50 dark:border-green-800 dark:bg-green-950" : "border-amber-300 bg-amber-50 dark:border-amber-800 dark:bg-amber-950"}`} data-testid="profile-confirm">
        <p>{confirmed ? <><strong>Confirmed ✓</strong> by {saved.confirmation!.byName} on {saved.confirmation!.at.slice(0, 10)}.</> : saved.confirmation ? <><strong>AMLSync updated these details</strong> since you confirmed them. Check them and press Save and confirm.</> : <><strong>Check these details</strong> and press Save and confirm.</>}</p>
      </section>

      {/* 7. Less used */}
      <details className="rounded-xl border border-border p-4 text-sm">
        <summary className="cursor-pointer font-semibold">Version history ({versions.length})</summary>
        <ul className="mt-2 divide-y divide-border">
          {versions.map((v) => (
            <li key={v.version} className="flex justify-between py-2">
              <span>Version {v.version}{v.source ? ` · ${v.source}` : ""}</span>
              <span className="text-muted">{v.createdAt.toISOString().slice(0, 10)}</span>
            </li>
          ))}
        </ul>
      </details>

      {edit && !office && (
        <details className="rounded-xl border border-border p-4 text-sm">
          <summary className="cursor-pointer font-semibold">Office in another country</summary>
          <p className="mt-2 text-muted">If you have a branch or work in another country, inside or outside the EU, add it: work there follows that country&apos;s details, with its own Country Profile.</p>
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

const PLAIN: Partial<Record<string, string>> = {
  supervisors: "Your AML supervisor",
  fiu: "Financial intelligence unit (FIU)",
  sanctionsAuthority: "Sanctions authority",
  boRegister: "Register of company owners",
};

const NRA_SECTOR: Record<string, string> = {
  ACCOUNTANT: "Accountants, auditors and tax advisers", ESTATE_AGENT: "Real estate", TCSP: "Company formation and administration", LEGAL: "Lawyers",
  NOTARY: "Notaries", HVG_TRADER: "Cash trade: cars, art and other valuables", PRECIOUS_METALS: "Precious stones and metals", ART_TRADER: "Art and antiques",
  GAMBLING: "Gambling", CROWDFUNDING: "Crowdfunding and peer-to-peer lending", CREDIT_INTERMEDIARY: "Credit intermediaries", INVESTMENT_MIGRATION: "Investment migration", FOOTBALL: "Football", OTHER: "Your sector",
};
const TONE = { green: "bg-green-100 text-green-900 dark:bg-green-900 dark:text-green-100", yellow: "bg-yellow-100 text-yellow-900 dark:bg-yellow-900 dark:text-yellow-100", orange: "bg-orange-100 text-orange-900 dark:bg-orange-900 dark:text-orange-100", red: "bg-red-100 text-red-900 dark:bg-red-900 dark:text-red-100", grey: "bg-surface text-muted" };

function RatingBadge({ label, r }: { label: string; r: { overall: string; score?: number } }) {
  return <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${TONE[ratingTone(r.score, r.overall)]}`}>{label}: {r.overall}</span>;
}

function NraList({ title, items }: { title: string; items: string[] }) {
  return <div><p className="font-semibold">{title}</p><ul className="list-disc pl-5">{items.map((i) => <li key={i}>{i}</li>)}</ul></div>;
}

function Fact({ title, report, children }: { title: string; report: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1 rounded-lg bg-surface p-3">
      <div className="flex items-start justify-between gap-2">
        <h3 className="font-semibold">{title}</h3>
        <Link href={report} className="shrink-0 text-xs text-accent underline">Report an error</Link>
      </div>
      <div className="text-sm">{children}</div>
    </div>
  );
}

const fmtDay = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

function Step({ n, title, note, children }: { n: number; title: string; note?: string; children: React.ReactNode }) {
  return (
    <section className="space-y-4 rounded-xl border border-border p-4">
      <div className="space-y-1">
        <h2 className="text-lg font-semibold"><span className="mr-2 inline-flex h-6 w-6 items-center justify-center rounded-full bg-brand text-sm text-brand-ink">{n}</span>{title}</h2>
        {note && <p className="text-sm text-muted">{note}</p>}
      </div>
      {children}
    </section>
  );
}

function Authority({ title, filled, optional, pack, report, why, children }: { title: string; filled: boolean; optional?: boolean; pack?: { name: string; channel: string }; report: string; why: React.ReactNode; children: React.ReactNode }) {
  const heading = <h3 className="flex items-center gap-1.5 font-semibold">{title}<Help label={`What is the ${title.toLowerCase()}?`}>{why}</Help></h3>;
  // From AMLSync's country pack: read-only, the same for every firm in the country. Otherwise the firm fills it in.
  if (pack) {
    const email = pack.channel.includes("@") ? pack.channel : null;
    const url = email ? "" : pack.channel.split(" ")[0] || (pack.name.match(/https?:\/\/\S+/)?.[0] ?? "");
    return (
      <div className="space-y-1 rounded-lg bg-surface p-3" data-testid="pack-authority">
        <div className="flex items-start justify-between gap-2">
          {heading}
          <Link href={report} className="shrink-0 text-xs text-accent underline">Report an error</Link>
        </div>
        <p className="text-sm">{pack.name.replace(/,?\s*https?:\/\/\S+/, "")}{email ? <> · <a href={`mailto:${email}`} className="text-accent underline">{email}</a></> : url ? <> · <a href={url} target="_blank" rel="noreferrer" className="text-accent underline">{url.replace(/^https?:\/\//, "")}</a></> : null}</p>
      </div>
    );
  }
  return (
    <div className="space-y-2 rounded-lg bg-surface p-3">
      <div className="flex items-start justify-between gap-2">
        {heading}
        <span className={`shrink-0 text-xs font-semibold ${filled ? "text-green-700 dark:text-green-400" : optional ? "text-muted" : "text-red-700 dark:text-red-300"}`}>{filled ? "Filled ✓" : optional ? "Optional" : "Missing"}</span>
      </div>
      {children}
    </div>
  );
}
