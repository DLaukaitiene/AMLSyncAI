/**
 * Is the approved Business Risk Assessment still right? [6 Dec 2026]
 * Compares the answers it was approved with against (1) what the firm's data says today
 * (clients, owners, transactions, controls) and (2) the outside sources it was based on
 * (EU high-risk country list, national risk assessment). Pure.
 */
import { NOT_SURE, type Answers } from "./risk-assessment";

export interface BwraSources {
  highRiskListDate: string;
  highRiskCountries: string[];
  nra: { id: string; contentVersion: number; periodCovered?: string } | null;
}

export interface DriftItem { kind: "data" | "control" | "list" | "nra"; text: string; href?: string }

/** Names for the answers the app can check against the data. */
export const DRIFT_LABEL: Record<string, string> = {
  "c-structures": "Clients owned through other companies, trusts or foundations",
  "c-pep": "PEP clients",
  "c-nonresident": "Clients living or registered outside the EU",
  "c-cashbusiness": "Cash-heavy client businesses",
  "c-npo": "Non-profit clients",
  "p-size": "Typical deal size",
  "p-cash": "Cash transactions",
  "p-crypto": "Crypto transactions",
  "p-goods": "High-value goods",
  "d-remote": "Clients identified remotely",
  "g-highrisk": "Links to high-risk countries",
  "g-ru-by": "Links to Russia or Belarus",
  "g-crossborder": "Clients from other countries",
  "k-policies": "AML Program",
  "k-training": "Staff training",
};

const NAMES = typeof Intl !== "undefined" ? new Intl.DisplayNames(["en"], { type: "region" }) : null;
const country = (c: string) => NAMES?.of(c) ?? c;
const list = (cs: string[]) => cs.map(country).join(", ");

export function bwraDrift(i: {
  approved: Answers;
  /** Today's values from the data, same scale as the answers. */
  now: Record<string, { value: number; why: string }>;
  /** Today's controls. A lower value means a weaker control. */
  controlsNow: Record<string, { value: number; basis: string } | undefined>;
  sourcesThen: BwraSources | null;
  sourcesNow: BwraSources;
  /** Clients (or their owners) linked to each country. */
  clientsByCountry?: Record<string, number>;
}): DriftItem[] {
  const out: DriftItem[] = [];
  for (const [k, n] of Object.entries(i.now)) {
    const was = i.approved[k];
    if (typeof was !== "number" || was === NOT_SURE || !DRIFT_LABEL[k] || k.startsWith("k-")) continue;
    if (n.value > was) out.push({ kind: "data", text: `${DRIFT_LABEL[k]}: higher than in your assessment. ${n.why}` });
  }
  for (const [k, c] of Object.entries(i.controlsNow)) {
    const was = i.approved[k];
    if (!c || typeof was !== "number" || was === NOT_SURE || !DRIFT_LABEL[k]) continue;
    if (c.value < was) out.push({ kind: "control", text: `${DRIFT_LABEL[k]}: weaker than in your assessment. ${c.basis}` });
  }
  const then = i.sourcesThen;
  if (then) {
    const before = new Set(then.highRiskCountries);
    const added = i.sourcesNow.highRiskCountries.filter((c) => !before.has(c)).sort();
    const removed = then.highRiskCountries.filter((c) => !i.sourcesNow.highRiskCountries.includes(c)).sort();
    if (added.length) {
      const linked = added.reduce((n, c) => n + (i.clientsByCountry?.[c] ?? 0), 0);
      out.push({ kind: "list", text: `Added to the EU high-risk country list: ${list(added)}.${linked ? ` ${linked} of your client${linked === 1 ? " is" : "s are"} linked to ${added.length === 1 ? "it" : "them"}.` : " None of your clients are linked to them."}`, href: linked ? "/app/clients?risk=HIGH" : undefined });
    }
    if (removed.length) out.push({ kind: "list", text: `Removed from the EU high-risk country list: ${list(removed)}.` });
    const a = then.nra, b = i.sourcesNow.nra;
    if (b && (!a || a.id !== b.id || a.contentVersion !== b.contentVersion)) {
      out.push({ kind: "nra", text: `A new national risk assessment is available${b.periodCovered ? ` (${b.periodCovered})` : ""}.`, href: "/app/settings/country-profile#nra" });
    }
  }
  return out;
}

/** Does any item mean the risk may now be higher (so the review comes forward)? */
export const needsEarlyReview = (items: DriftItem[]) => items.some((x) => x.kind !== "list" || x.text.startsWith("Added"));
