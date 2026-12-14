import "server-only";
import { currentProfile } from "./country-profile";
import type { Tx } from "./db";
import { trainedCounts } from "./training";
import { EU_CODES } from "@/lib/geo/countries";
import { EU_HIGH_RISK_THIRD_COUNTRIES } from "@/lib/rules/high-risk-countries";

/** What AMLSync holds for the firm (Step 0 cards). Sample data is left out. */
export interface DataSummary { clients: number; people: number; companies: number; lastAddedDays: number | null; transactions12m: number; screened: number; companiesWithOwners: number; sampleClients: number }

/** A calculated answer: the value, the numbers behind it, and whether there was enough data to rely on it. */
export interface Calc { value: number | number[]; basis: string; sufficient: boolean; href: string }

const MIN_CLIENTS = 10, MIN_TX = 20, MIN_IDV = 10;
const share = (n: number, total: number) => (n === 0 ? 0 : n / total < 0.1 ? 1 : n / total <= 0.3 ? 2 : 3);
const count = (n: number) => (n === 0 ? 0 : n <= 2 ? 1 : n <= 5 ? 2 : 3);
const pct = (n: number, total: number) => `${n} of ${total} (${total ? Math.round((n / total) * 1000) / 10 : 0}%)`;
const CASH_WORDS = /restaurant|cafe|café|bar\b|pub\b|car ?wash|shop|retail|kiosk|market|salon|beauty|taxi|hotel|bakery|grocery|casino|nightclub|restoran|kavin|parduotuv|plovykl/i;
const NPO_WORDS = /charity|non-?profit|ngo\b|association|foundation|asociacij|labdar|paramos fond|viešoji įstaiga|religious/i;

async function load(tx: Tx) {
  const files = await tx.cddFile.findMany({
    where: { role: "CLIENT", status: { notIn: ["REFUSED", "TERMINATED"] } },
    select: { createdAt: true, party: { select: { id: true, kind: true, details: true, ownedBy: { select: { owner: { select: { kind: true, details: true } } } }, screenings: { select: { listKind: true, decision: true }, take: 50 }, verifications: { select: { method: true }, take: 1, orderBy: { verifiedAt: "desc" } } } } },
  });
  const clients = files.filter((f) => !(f.party.details as { sample?: boolean } | null)?.sample);
  const sampleClients = files.length - clients.length;
  const since = new Date(Date.now() - 365 * 86400000);
  const txs = await tx.transaction.findMany({ where: { date: { gte: since } }, select: { amountEUR: true, fromCountry: true } });
  return { clients, txs, sampleClients };
}

export async function dataSummary(tx: Tx): Promise<DataSummary> {
  const { clients, txs, sampleClients } = await load(tx);
  const last = clients.reduce<Date | null>((m, f) => (!m || f.createdAt > m ? f.createdAt : m), null);
  const companies = clients.filter((f) => f.party.kind !== "NATURAL");
  return {
    clients: clients.length, people: clients.length - companies.length, companies: companies.length,
    lastAddedDays: last ? Math.floor((Date.now() - last.getTime()) / 86400000) : null, transactions12m: txs.length,
    screened: clients.filter((f) => f.party.screenings.length > 0).length, companiesWithOwners: companies.filter((f) => f.party.ownedBy.length > 0).length, sampleClients,
  };
}

type D = { isPep?: boolean; isPepFamilyOrAssociate?: boolean; residenceCountry?: string; countryOfCreation?: string; nationalities?: string[]; occupation?: string; natureOfBusiness?: string; legalForm?: string };

/** Calculation per question key. Not enough data → sufficient: false, and the question is asked instead. */
export async function calculate(tx: Tx): Promise<Record<string, Calc>> {
  const { clients, txs } = await load(tx);
  const n = clients.length;
  const d = (x: unknown) => (x ?? {}) as D;
  const enough = n >= MIN_CLIENTS;
  const out: Record<string, Calc> = {};

  const layered = clients.filter((f) => f.party.kind !== "NATURAL" && f.party.ownedBy.some((l) => l.owner.kind !== "NATURAL")).length;
  out["c-structures"] = { value: share(layered, n), basis: `${pct(layered, n)} clients owned through another company, trust or foundation`, sufficient: enough, href: "/app/clients?type=legal" };

  const peps = clients.filter((f) => d(f.party.details).isPep || d(f.party.details).isPepFamilyOrAssociate || f.party.screenings.some((s) => s.listKind === "PEP" && s.decision === "TRUE_MATCH")).length;
  out["c-pep"] = { value: count(peps), basis: `${peps} PEP client${peps === 1 ? "" : "s"} (${n ? Math.round((peps / n) * 1000) / 10 : 0}%), from screening and client data`, sufficient: enough && clients.some((f) => f.party.screenings.length), href: "/app/monitoring-alerts" };

  const home = (f: (typeof clients)[number]) => (f.party.kind === "NATURAL" ? d(f.party.details).residenceCountry : d(f.party.details).countryOfCreation)?.toUpperCase();
  const known = clients.filter((f) => home(f));
  const outside = known.filter((f) => !EU_CODES.includes(home(f)!)).length;
  out["c-nonresident"] = { value: share(outside, known.length), basis: `${pct(outside, known.length)} clients with a known country live or are registered outside the EU`, sufficient: known.length >= MIN_CLIENTS, href: "/app/clients" };

  const described = clients.filter((f) => d(f.party.details).natureOfBusiness || d(f.party.details).occupation);
  const cash = described.filter((f) => CASH_WORDS.test(`${d(f.party.details).natureOfBusiness ?? ""} ${d(f.party.details).occupation ?? ""}`)).length;
  out["c-cashbusiness"] = { value: count(cash), basis: `${cash} of ${described.length} clients with a recorded business or occupation are cash-heavy`, sufficient: described.length >= MIN_CLIENTS, href: "/app/clients" };

  const npo = clients.filter((f) => f.party.kind !== "NATURAL" && NPO_WORDS.test(`${d(f.party.details).legalForm ?? ""} ${d(f.party.details).natureOfBusiness ?? ""}`)).length;
  out["c-npo"] = { value: count(npo), basis: `${npo} non-profit client${npo === 1 ? "" : "s"}`, sufficient: enough, href: "/app/clients?type=legal" };

  const amounts = txs.map((t) => Number(t.amountEUR)).sort((a, b) => a - b);
  const median = amounts.length ? amounts[Math.floor(amounts.length / 2)] : 0;
  out["p-size"] = { value: median < 10000 ? 0 : median < 100000 ? 1 : median < 1000000 ? 2 : 3, basis: `Typical deal €${Math.round(median).toLocaleString("en")} (median of ${amounts.length} transactions in the last 12 months)`, sufficient: amounts.length >= MIN_TX, href: "/app/transactions" };

  const verified = clients.filter((f) => f.party.verifications.length);
  const remote = verified.filter((f) => f.party.verifications[0].method !== "IN_PERSON").length;
  const r = verified.length ? remote / verified.length : 0;
  out["d-remote"] = { value: remote === 0 ? 0 : r < 0.25 ? 1 : r <= 0.75 ? 2 : 3, basis: `${pct(remote, verified.length)} verified clients were identified remotely`, sufficient: verified.length >= MIN_IDV, href: "/app/identity-verification" };

  const countriesOf = (f: (typeof clients)[number]) => [d(f.party.details).residenceCountry, d(f.party.details).countryOfCreation, ...(d(f.party.details).nationalities ?? []), ...f.party.ownedBy.flatMap((l) => [d(l.owner.details).residenceCountry, d(l.owner.details).countryOfCreation, ...(d(l.owner.details).nationalities ?? [])])].filter((x): x is string => !!x).map((x) => x.toUpperCase());
  const hrClients = clients.filter((f) => countriesOf(f).some((c) => EU_HIGH_RISK_THIRD_COUNTRIES.has(c))).length;
  const hrPayments = txs.filter((t) => t.fromCountry && EU_HIGH_RISK_THIRD_COUNTRIES.has(t.fromCountry.toUpperCase())).length;
  const ruby = clients.filter((f) => countriesOf(f).some((c) => c === "RU" || c === "BY")).length + txs.filter((t) => t.fromCountry === "RU" || t.fromCountry === "BY").length;
  const ticked = [...(hrPayments && !hrClients ? [0] : []), ...(hrClients ? [hrClients > 5 ? 2 : 1] : []), ...(ruby ? [3] : [])];
  out["geo"] = { value: ticked, basis: `${hrClients} clients or owners and ${hrPayments} transactions linked to high-risk countries; ${ruby} links to Russia or Belarus`, sufficient: enough, href: "/app/clients" };
  return out;
}

/** Controls AMLSync can see from how the firm uses the app. Not set up in AMLSync yet = not in place (it goes into the action plan). */
export async function deriveControls(tx: Tx, firmId: string): Promise<Record<string, { value: number; basis: string } | undefined>> {
  const firm = await tx.firm.findUniqueOrThrow({ where: { id: firmId }, select: { createdAt: true } });
  const since = firm.createdAt.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  const enforced = { value: 2, basis: `In place: enforced by AMLSync since ${since}` };
  const years = await currentProfile(tx, firmId).then((x) => x.profile.retentionYears, () => null);
  const policy = await tx.policyDocument.findFirst({ where: { kind: "policy", status: { in: ["IN_FORCE", "DRAFT"] } }, orderBy: { version: "desc" } });
  // Training is assigned automatically by role (My Training); "fully trained" = nothing required overdue.
  const tc = await trainedCounts(tx, firmId);
  const assigned = tc.total;
  const t = tc.fully;
  const staff = { length: tc.total };
  return {
    "k-cdd": enforced, "k-screening": enforced, "k-monitoring": enforced, "k-reporting": enforced, "k-records": { ...enforced, basis: `${enforced.basis}${years ? `; records kept for ${years} years, as your Country Profile requires` : ""}` },
    "k-policies": policy ? (policy.status === "IN_FORCE" ? { value: 2, basis: `AML Program approved (version ${policy.version})` } : { value: 1, basis: "AML Program drafted, not approved yet" }) : { value: 0, basis: "No AML Program in AMLSync yet" },
    "k-training": assigned ? { value: t === staff.length ? 2 : t ? 1 : 0, basis: `${t} of ${staff.length} staff trained in the last 12 months` } : { value: 0, basis: "No training in AMLSync yet" },
  };
}
