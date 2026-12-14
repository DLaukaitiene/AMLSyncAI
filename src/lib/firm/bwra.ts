/**
 * Business Risk Assessment flow [redesigned 28 Nov 2026]: which questions exist, who sees them, what
 * AMLSync can calculate, and how answers map onto the unchanged scoring (risk-assessment.ts). Pure.
 */
import type { Profession } from "@/lib/country-pack/professions";
import { RISK_QUESTIONS, CONTROL_QUESTIONS, NOT_SURE, type Answers } from "./risk-assessment";

export type Area = "customers" | "services" | "channels" | "countries";
export const AREAS: { id: Area; label: string; group: string }[] = [
  { id: "customers", label: "Customers", group: "Customers" },
  { id: "services", label: "Services and transactions", group: "Products, services and transactions" },
  { id: "channels", label: "How you meet clients", group: "Delivery channels" },
  { id: "countries", label: "Countries", group: "Geography" },
];
/** Controls have no step of their own: AMLSync fills them in; the one question it can't answer is on Review. */
export const STEPS = ["customers", "services", "channels", "countries", "review"] as const;
export type Step = (typeof STEPS)[number];

export type AnswerSource = "CALCULATED" | "PREFILLED" | "USER" | "NOT_APPLICABLE";
/** One stored answer (spec "BwraAnswer"). */
export interface AnswerMeta {
  value?: number | number[]; // number, or for "geo" the ticked options
  source: AnswerSource;
  calcValue?: number | number[];
  calcBasis?: string;
  suggested?: number; // sector default waiting for confirmation (Path B)
  suggestedWhy?: string;
  overrideReason?: string;
  answeredBy?: string;
  answeredAt?: string;
}
export type Meta = Record<string, AnswerMeta>;

const TRADERS: Profession[] = ["hvg-trader", "precious-metals"];
/** Sectors that handle deals with a clear value (a property, an item, a company sale). Accountants, auditors and tax advisers don't. */
const DEALS: Profession[] = ["estate-agent", "precious-metals", "hvg-trader", "art-trader", "advocate", "notary", "credit-intermediary", "investment-migration", "crowdfunding", "football", "other"];
const FORMATION: Profession[] = ["accountant", "auditor", "tax-adviser", "advocate", "notary", "tcsp"];

export interface Question {
  key: string; // scoring id, or "geo" (combined countries question)
  area: Area;
  label: string; // one line
  help: (p: Profession) => string; // one line, sector-specific examples
  why: string; // side panel: plain explanation
  legal: string;
  options: string[];
  multi?: boolean;
  calculable: boolean; // Path A can calculate it from the firm's data
  star?: boolean; // always asked (the app can't know)
  shownTo?: readonly Profession[];
  defaults?: Partial<Record<Profession, number>>;
}

const opt = (id: string) => RISK_QUESTIONS.find((q) => q.id === id)!.options;
const pick = (p: Profession, m: Partial<Record<Profession, string>>, d: string) => m[p] ?? d;

export const QUESTIONS: Question[] = [
  { key: "c-structures", area: "customers", calculable: true, label: "Clients owned through other companies, trusts or foundations", options: opt("c-structures"),
    help: (p) => pick(p, { "estate-agent": "e.g. a buyer that is a company owned by another company", "hvg-trader": "e.g. a car bought by a company owned by a holding company" }, "e.g. a client company owned by a holding company or a trust"),
    why: "Layers of companies make it harder to see who really owns and controls a client, so they are used to hide money.", legal: "AMLR Art. 10; Annex I and III" },
  { key: "c-pep", area: "customers", calculable: true, label: "Politically exposed persons (PEPs) among your clients", options: opt("c-pep"),
    help: () => "Including their family and close associates, e.g. a minister's spouse", why: "People with important public jobs are more exposed to bribery and corruption, so the law treats them as higher risk.", legal: "AMLR Art. 10; Art. 42–46" },
  { key: "c-nonresident", area: "customers", calculable: true, label: "Clients living or registered outside the EU", options: opt("c-nonresident"),
    help: () => "People living, or companies registered, outside the EU", why: "Clients outside the EU are harder to check and may fall under weaker rules.", legal: "AMLR Art. 10; Annex III" },
  { key: "c-cashbusiness", area: "customers", calculable: true, label: "Clients whose business takes a lot of cash", options: opt("c-cashbusiness"),
    help: (p) => pick(p, { "estate-agent": "e.g. a restaurant owner buying a flat" }, "e.g. restaurants, bars, car washes, shops"), why: "Cash is hard to trace, so cash-heavy businesses are used more often to mix in criminal money.", legal: "AMLR Art. 10; Annex III" },
  { key: "c-npo", area: "customers", calculable: true, label: "Charities or non-profits sending money abroad", options: opt("c-npo"),
    help: () => "e.g. associations or foundations sending aid to other countries", why: "Money sent abroad by non-profits can be misused to fund terrorism.", legal: "AMLR Art. 10; Annex III" },
  { key: "p-clientmoney", area: "services", calculable: false, star: true, label: "Does client money or property pass through your hands?", options: opt("p-clientmoney"),
    help: (p) => pick(p, { "estate-agent": "e.g. you hold a buyer's deposit", accountant: "e.g. you pay a client's bills from your account", advocate: "e.g. client money in your escrow account" }, "e.g. you receive or hold money for a client"),
    why: "If money passes through you, you could be used to move or clean it.", legal: "AMLR Art. 10; Annex III" },
  { key: "p-size", area: "services", calculable: true, shownTo: DEALS, label: "Typical size of a deal you handle", options: opt("p-size"),
    help: (p) => pick(p, { "estate-agent": "The property price, not your fee", "hvg-trader": "The price of the car or item", "precious-metals": "The value of the sale", "art-trader": "The price of the artwork", advocate: "e.g. the price of a property or company you help buy or sell, not your fee", notary: "e.g. the price of a property or company in the deal, not your fee" }, "The value of the transaction, not your fee"),
    why: "Larger deals move more money at once and attract more attempts to launder it.", legal: "AMLR Art. 10; Annex II and III",
    defaults: { "estate-agent": 2, "hvg-trader": 1, "precious-metals": 1, "art-trader": 1, accountant: 0, "tax-adviser": 0 } },
  { key: "p-cash", area: "services", calculable: false, label: "Do you accept cash?", options: opt("p-cash"), help: () => "For your fees or for the deal itself", why: "Cash leaves no trace; large cash transactions are a common warning sign.", legal: "AMLR Art. 10; Art. 80" },
  { key: "p-corporate", area: "services", calculable: false, star: true, shownTo: FORMATION, label: "Company formation, registered address or nominee services", options: opt("p-corporate"),
    help: () => "e.g. setting up companies, or acting as director or shareholder for a client", why: "These services can be used to hide who really owns a business.", legal: "AMLR Art. 10; Annex III" },
  { key: "p-crypto", area: "services", calculable: false, star: true, label: "Transactions in crypto", options: opt("p-crypto"), help: () => "e.g. Bitcoin, Ether or stablecoins such as USDT", why: "Crypto moves across borders quickly and can be hard to trace.", legal: "AMLR Art. 10; Annex III" },
  { key: "p-goods", area: "services", calculable: false, star: true, shownTo: TRADERS, label: "Goods that could end up in sanctioned countries", options: opt("p-goods"),
    help: () => "e.g. cars, spare parts, electronics, luxury or dual-use goods", why: "Some goods are banned for export to Russia, Belarus and other sanctioned countries, including through other countries.", legal: "EU Regulations 833/2014 and 765/2006" },
  { key: "d-remote", area: "channels", calculable: true, label: "Clients you never meet in person", options: opt("d-remote"), help: () => "Only by email, phone, video or an online form", why: "Without meeting someone, it's easier for them to pretend to be someone else.", legal: "AMLR Art. 10; Annex III" },
  { key: "d-intermediaries", area: "channels", calculable: false, star: true, label: "Clients who come through introducers or agents", options: opt("d-intermediaries"),
    help: (p) => pick(p, { "estate-agent": "e.g. buyers brought by another agency or a broker" }, "e.g. agents or partner firms that pass clients and documents to you"), why: "You rely on someone else's checks, which may be weaker than yours.", legal: "AMLR Art. 10; Annex III" },
  { key: "geo", area: "countries", calculable: true, multi: true, label: "Links to high-risk countries, war zones, or Russia and Belarus", options: GEO_OPTIONS(),
    help: () => "Through clients, their owners, suppliers or transactions; tick all that apply", why: "Some countries have weak anti-money-laundering rules or are at war; Russia and Belarus are under strict EU sanctions.", legal: "AMLR Art. 10; Art. 29; EU sanctions regulations" },
];

function GEO_OPTIONS() {
  return ["Occasional, indirect links to high-risk countries or war zones", "Clients or owners based in high-risk countries or war zones", "Regular business with high-risk countries or war zones", "Links to Russia or Belarus"];
}
/** The combined countries question → the two scoring factors (unchanged scoring). */
export function geoToScores(ticked: number[]): { "g-highrisk": number; "g-ru-by": number } {
  const hr = ticked.includes(2) ? 3 : ticked.includes(1) ? 2 : ticked.includes(0) ? 1 : 0;
  return { "g-highrisk": hr, "g-ru-by": ticked.includes(3) ? 2 : 0 };
}

export const visible = (q: Question, p: Profession) => !q.shownTo || q.shownTo.includes(p);

/** Controls: enforced by AMLSync (shown as In place), derived from app use, or asked. */
export const CONTROLS: { key: string; label: string; kind: "enforced" | "derived" | "ask"; href: string }[] = [
  { key: "k-cdd", label: "Client checks before you accept a client", kind: "enforced", href: "/app/clients" },
  { key: "k-screening", label: "Sanctions screening of clients and their owners", kind: "enforced", href: "/app/monitoring-alerts" },
  { key: "k-monitoring", label: "Ongoing monitoring and refresh reminders", kind: "enforced", href: "/app/calendar" },
  { key: "k-reporting", label: "Internal suspicion reporting", kind: "enforced", href: "/app/cases" },
  { key: "k-records", label: "Record keeping for as long as your country requires", kind: "enforced", href: "/app/records" },
  { key: "k-policies", label: "Written AML Program, approved", kind: "derived", href: "/app/firm/policies" },
  { key: "k-training", label: "Staff trained in the last 12 months", kind: "derived", href: "/app/firm/training" },
  { key: "k-review", label: "Independent review in the last 2 years", kind: "ask", href: "" },
];

/** All answers for scoring, from the stored meta: hidden questions count as "not applicable" (0). */
export function toScoringAnswers(meta: Meta, p: Profession): Answers {
  const a: Answers = {};
  for (const q of QUESTIONS) {
    const m = meta[q.key];
    if (!visible(q, p)) { if (q.key !== "geo") a[q.key] = 0; continue; }
    if (m?.value === undefined) continue;
    if (q.key === "geo") Object.assign(a, geoToScores(m.value as number[]));
    else a[q.key] = m.value as number;
  }
  if (a["c-nonresident"] !== undefined) a["g-crossborder"] = a["c-nonresident"] === NOT_SURE ? NOT_SURE : a["c-nonresident"]; // merged into "outside the EU"
  for (const c of CONTROL_QUESTIONS) if (typeof meta[c.id]?.value === "number") a[c.id] = meta[c.id].value as number;
  return a;
}

/** Questions still to answer in this run (for progress and "minutes left"). */
export function openQuestions(meta: Meta, p: Profession): string[] {
  return [...QUESTIONS.filter((q) => visible(q, p)).map((q) => q.key), ...CONTROLS.map((c) => c.key)].filter((k) => meta[k]?.value === undefined);
}
