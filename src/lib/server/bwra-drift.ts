import "server-only";
import type { Tx } from "./db";
import { currentProfile } from "./country-profile";
import { calculate, deriveControls } from "./bwra-calc";
import { suggestRiskAnswers } from "./risk-suggestions";
import { loadClientFile, persistRiskIfChanged, upsertTask } from "./cdd";
import { nraFor } from "@/lib/country-pack/nra";
import { EU_HIGH_RISK_THIRD_COUNTRIES, HIGH_RISK_LIST_DATE } from "@/lib/rules/high-risk-countries";
import { geoToScores } from "@/lib/firm/bwra";
import { bwraDrift, needsEarlyReview, type BwraSources, type DriftItem } from "@/lib/firm/bwra-drift";
import type { Answers } from "@/lib/firm/risk-assessment";
import { addCalendarDays, toIsoDate } from "@/lib/rules/dates";

/** How soon the review is due once something has changed. */
const EARLY_REVIEW_DAYS = 30;

/** The outside sources in force today: EU high-risk country list and the national risk assessment. */
export async function currentSources(tx: Tx, firmId: string): Promise<BwraSources> {
  const { profile } = await currentProfile(tx, firmId);
  const nra = nraFor(profile.memberState);
  return {
    highRiskListDate: HIGH_RISK_LIST_DATE,
    highRiskCountries: [...EU_HIGH_RISK_THIRD_COUNTRIES].sort(),
    nra: nra ? { id: nra.id, contentVersion: nra.contentVersion, periodCovered: nra.periodCovered } : null,
  };
}

type D = { residenceCountry?: string; countryOfCreation?: string; nationalities?: string[] };
const countriesOf = (x: unknown) => { const v = (x ?? {}) as D; return [v.residenceCountry, v.countryOfCreation, ...(v.nationalities ?? [])].filter((c): c is string => !!c).map((c) => c.toUpperCase()); };

/** Active clients (sample data left out) with every country linked to them or their owners. */
async function clientCountries(tx: Tx) {
  const files = await tx.cddFile.findMany({
    where: { role: "CLIENT", status: { notIn: ["REFUSED", "TERMINATED"] } },
    select: { id: true, party: { select: { details: true, ownedBy: { select: { owner: { select: { details: true } } } } } } },
  });
  return files.filter((f) => !(f.party.details as { sample?: boolean } | null)?.sample)
    .map((f) => ({ fileId: f.id, countries: new Set([...countriesOf(f.party.details), ...f.party.ownedBy.flatMap((l) => countriesOf(l.owner.details))]) }));
}

/** Today's values for the answers the app can work out, on the same scale as the assessment. */
async function valuesNow(tx: Tx, firmId: string) {
  const out: Record<string, { value: number; why: string }> = {};
  for (const [k, v] of Object.entries(await suggestRiskAnswers(tx, firmId))) out[k] = { value: v.value, why: v.why };
  for (const [k, c] of Object.entries(await calculate(tx))) {
    if (!c.sufficient) continue;
    if (k === "geo") for (const [g, v] of Object.entries(geoToScores(c.value as number[]))) out[g] = { value: Math.max(v, out[g]?.value ?? 0), why: c.basis };
    else if (typeof c.value === "number") out[k] = { value: c.value, why: c.basis };
  }
  return out;
}

/** What changed since the Business Risk Assessment in force was approved. Null when there is none in force. */
export async function bwraChanges(tx: Tx, firmId: string): Promise<{ id: string; version: number; sources: BwraSources | null; items: DriftItem[] } | null> {
  const ra = await tx.firmRiskAssessment.findFirst({ where: { status: "IN_FORCE" }, orderBy: { version: "desc" } });
  if (!ra) return null;
  const sourcesNow = await currentSources(tx, firmId);
  const sourcesThen = (ra.sources as BwraSources | null) ?? null;
  const clientsByCountry: Record<string, number> = {};
  for (const c of await clientCountries(tx)) for (const k of c.countries) clientsByCountry[k] = (clientsByCountry[k] ?? 0) + 1;
  const items = bwraDrift({ approved: ra.answers as Answers, now: await valuesNow(tx, firmId), controlsNow: await deriveControls(tx, firmId), sourcesThen, sourcesNow, clientsByCountry });
  return { id: ra.id, version: ra.version, sources: sourcesThen, items };
}

/**
 * Nightly, but cheap: (1) only when the high-risk list in the app changed, clients linked to a newly
 * listed country are re-scored and get a review task; (2) when the sources changed, or once a month
 * for the client data, the approved assessment is compared and its review comes forward to within 30 days.
 */
export async function syncBwraReview(tx: Tx, firmId: string) {
  const today = toIsoDate(new Date());
  const due = addCalendarDays(today, EARLY_REVIEW_DAYS);
  let clientsFlagged = 0;
  const firm = await tx.firm.findUniqueOrThrow({ where: { id: firmId }, select: { highRiskListSeen: true } });
  // Clients are re-scored only when the high-risk list in the app changed since the last run.
  const listChanged = firm.highRiskListSeen !== HIGH_RISK_LIST_DATE;
  if (listChanged) for (const c of await clientCountries(tx)) {
    if (![...c.countries].some((x) => EU_HIGH_RISK_THIRD_COUNTRIES.has(x))) continue;
    const before = await tx.clientRiskAssessment.findFirst({ where: { cddFileId: c.fileId }, orderBy: { createdAt: "desc" } });
    const after = await persistRiskIfChanged(tx, firmId, await loadClientFile(tx, firmId, c.fileId));
    const had = ((before?.factors ?? []) as { id: string }[]).some((f) => f.id === "high-risk-country");
    const has = ((after.factors ?? []) as { id: string }[]).some((f) => f.id === "high-risk-country");
    if (before && after.id !== before.id && has && !had) {
      await upsertTask(tx, { firmId, kind: "country-risk-review", objectType: "CddFile", objectId: c.fileId, dueOn: due });
      clientsFlagged++;
    }
  }
  if (listChanged) await tx.firm.update({ where: { id: firmId }, data: { highRiskListSeen: HIGH_RISK_LIST_DATE } });
  const ra = await tx.firmRiskAssessment.findFirst({ where: { status: "IN_FORCE" }, orderBy: { version: "desc" } });
  if (!ra) return { clientsFlagged, changes: 0, broughtForward: false };
  // The full comparison with the client data runs once a month, or at once when the sources in the app changed.
  const now = await currentSources(tx, firmId);
  const then = ra.sources as BwraSources | null;
  const sourcesChanged = !!then && (then.highRiskListDate !== now.highRiskListDate || then.nra?.id !== now.nra?.id || then.nra?.contentVersion !== now.nra?.contentVersion);
  if (!sourcesChanged && then && new Date().getUTCDate() !== 1) return { clientsFlagged, changes: 0, broughtForward: false };
  if (!ra.sources) {
    // Approved before sources were recorded: today's sources become the starting point.
    await tx.firmRiskAssessment.update({ where: { id: ra.id }, data: { sources: now as object } });
  }
  const ch = await bwraChanges(tx, firmId);
  let broughtForward = false;
  if (ch && needsEarlyReview(ch.items)) {
    const open = await tx.task.findFirst({ where: { kind: "risk-assessment-review", status: "OPEN" } });
    if (!open) await upsertTask(tx, { firmId, kind: "risk-assessment-review", objectType: "FirmRiskAssessment", objectId: ch.id, dueOn: due });
    else if (toIsoDate(open.dueOn) > due) await tx.task.update({ where: { id: open.id }, data: { dueOn: new Date(due) } });
    broughtForward = !open || toIsoDate(open.dueOn) > due;
  }
  return { clientsFlagged, changes: ch?.items.length ?? 0, broughtForward };
}
