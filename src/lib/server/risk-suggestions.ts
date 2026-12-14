import "server-only";
import type { Tx } from "./db";
import { EU_CODES } from "@/lib/geo/countries";
import { EU_HIGH_RISK_THIRD_COUNTRIES } from "@/lib/rules/high-risk-countries";
import { activitySuggestions } from "@/lib/firm/activity-suggestions";

/** Cash, crypto and goods answers from recorded transactions and cases (sample data ignored). */
export async function loadActivitySuggestions(tx: Tx, firmId: string) {
  const firm = await tx.firm.findUniqueOrThrow({ where: { id: firmId }, select: { usesCash: true } });
  const sample = (x: unknown) => !!(x as { sample?: boolean } | null)?.sample;
  const sampleParties = new Set((await tx.party.findMany({ where: { details: { path: ["sample"], equals: true } }, select: { id: true } })).map((p) => p.id));
  const payments = (await tx.transaction.findMany({ select: { method: true, amountEUR: true, customerId: true, matter: { select: { details: true } } } }))
    .filter((t) => !sample(t.matter?.details) && !sampleParties.has(t.customerId)).map((t) => ({ method: t.method, amountEUR: Number(t.amountEUR) }));
  const goodsCases = (await tx.matter.findMany({ where: { type: "GOODS_SALE" }, select: { details: true } }))
    .filter((m) => !sample(m.details)).map((m) => ({ goodsCategory: (m.details as { goodsCategory?: string } | null)?.goodsCategory ?? null }))
    .concat((await tx.deal.findMany({ where: { goodsCategory: { not: null } }, select: { goodsCategory: true, clientId: true } })).filter((d) => !sampleParties.has(d.clientId)).map((d) => ({ goodsCategory: d.goodsCategory })));
  return activitySuggestions({ usesCash: firm.usesCash, payments, goodsCases });
}

/** A suggested answer for a risk-assessment question, and why. */
export type Suggestion = { value: number; why: string };

const share = (n: number, total: number) => (n === 0 ? 0 : n / total < 0.1 ? 1 : n / total <= 0.3 ? 2 : 3); // None / <10% / 10–30% / >30%
const count = (n: number) => (n === 0 ? 0 : n <= 2 ? 1 : n <= 5 ? 2 : 3); // None / one or two (a few) / several (some) / many
const pct = (n: number, total: number) => `${n} of ${total} client${total === 1 ? "" : "s"}`;

/**
 * Answers the app can suggest from data it already has: your clients, transactions and cases (sample data ignored).
 * The person sees them pre-selected and marked "Suggested", and can change them before saving [28 Nov 2026].
 */
export async function suggestRiskAnswers(tx: Tx, firmId: string): Promise<Record<string, Suggestion>> {
  const out: Record<string, Suggestion> = {};
  const firm = await tx.firm.findUniqueOrThrow({ where: { id: firmId }, select: { homeState: true } });
  Object.assign(out, await loadActivitySuggestions(tx, firmId));

  const files = await tx.cddFile.findMany({
    where: { role: "CLIENT", status: { notIn: ["REFUSED", "TERMINATED"] } },
    select: { party: { select: { id: true, kind: true, details: true, ownedBy: { select: { owner: { select: { kind: true, details: true } } } } } } },
  });
  const clients = files.map((f) => f.party).filter((p) => !(p.details as { sample?: boolean } | null)?.sample);
  const total = clients.length;
  if (!total) return out;
  const d = (x: unknown) => (x ?? {}) as { isPep?: boolean; residenceCountry?: string; countryOfCreation?: string; nationalities?: string[] };
  const countries = (x: unknown) => { const v = d(x); return [v.residenceCountry, v.countryOfCreation, ...(v.nationalities ?? [])].filter((c): c is string => !!c).map((c) => c.toUpperCase()); };
  const home = (p: (typeof clients)[number]) => (p.kind === "NATURAL" ? d(p.details).residenceCountry : d(p.details).countryOfCreation)?.toUpperCase();

  const peps = clients.filter((p) => d(p.details).isPep).length;
  out["c-pep"] = { value: count(peps), why: `${peps ? pct(peps, total) : "None of your " + total + " clients"} marked as a PEP in the app.` };

  const known = clients.filter((p) => home(p));
  if (known.length) {
    const outside = known.filter((p) => !EU_CODES.includes(home(p)!)).length;
    out["c-nonresident"] = { value: share(outside, known.length), why: `${outside} of ${known.length} clients with a known country live or are registered outside the EU.` };
    // Cross-border business, worked out from clients instead of asked in the Company Profile [6 Dec 2026].
    const abroad = known.filter((p) => home(p) !== firm.homeState.toUpperCase()).length;
    const pctAbroad = Math.round((abroad / known.length) * 100);
    out["g-crossborder"] = { value: pctAbroad < 10 ? 0 : pctAbroad <= 30 ? 1 : pctAbroad <= 60 ? 2 : 3, why: `${abroad} of ${known.length} clients with a known country live or are registered in another country.` };
  }
  const companies = clients.filter((p) => p.kind !== "NATURAL");
  const layered = companies.filter((p) => p.ownedBy.some((l) => l.owner.kind !== "NATURAL")).length;
  out["c-structures"] = { value: share(layered, total), why: `${layered ? pct(layered, total) : "None of your " + total + " clients"} owned through another company, trust or foundation.` };

  const all = (p: (typeof clients)[number]) => [...countries(p.details), ...p.ownedBy.flatMap((l) => countries(l.owner.details))];
  const ruby = clients.filter((p) => all(p).some((c) => c === "RU" || c === "BY")).length;
  out["g-ru-by"] = { value: count(ruby), why: `${ruby ? pct(ruby, total) : "None of your " + total + " clients"} (or their owners) linked to Russia or Belarus.` };
  const hr = EU_HIGH_RISK_THIRD_COUNTRIES;
  const highRisk = clients.filter((p) => all(p).some((c) => hr.has(c))).length;
  out["g-highrisk"] = { value: highRisk === 0 ? 0 : highRisk <= 2 ? 2 : 3, why: `${highRisk ? pct(highRisk, total) : "None of your " + total + " clients"} (or their owners) linked to an EU high-risk country.` };
  return out;
}
