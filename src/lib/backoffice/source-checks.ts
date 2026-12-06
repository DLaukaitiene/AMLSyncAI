/**
 * Official sources AMLSync checks every 6 months for new rules and lists [6 Dec 2026].
 * Sanctions and PEP lists are not here: they are loaded and re-screened automatically every day.
 * Pure.
 */
export const CHECK_EVERY_MONTHS = 6;

export interface Source { key: string; title: string; what: string; url: string }

export const EU_SOURCES: Source[] = [
  { key: "eu-high-risk", title: "EU high-risk country list", what: "Countries added or removed. Update src/lib/rules/high-risk-countries.ts.", url: "https://finance.ec.europa.eu/financial-crime/anti-money-laundering-and-countering-financing-terrorism-international-level_en" },
  { key: "fatf", title: "FATF lists (call for action, increased monitoring)", what: "Changes after each FATF plenary (February, June, October).", url: "https://www.fatf-gafi.org/en/countries/black-and-grey-lists.html" },
  { key: "eu-rules", title: "EU AML rules and AMLA guidance", what: "New regulations, technical standards and guidelines. Update the EU Core.", url: "https://www.amla.europa.eu/" },
  { key: "eu-sanctions-measures", title: "EU sanctions measures (Russia, Belarus and others)", what: "New sectoral measures. Update src/lib/rules/sectoral-sanctions.ts.", url: "https://www.sanctionsmap.eu/" },
];

/** Per country where AMLSync has firms: its national risk assessment and national rules. */
export function countrySources(states: string[]): Source[] {
  return [...new Set(states)].sort().flatMap((st) => [
    { key: `nra:${st}`, title: `National risk assessment (${st})`, what: "A new edition or update. Upload it under National risk assessments.", url: "" },
    { key: `pack:${st}`, title: `National rules (${st})`, what: "Cash limits, deadlines, record keeping, authorities and holidays. Update the Country Pack.", url: "" },
  ]);
}

/** When a source is next due: 6 months after its last check; due now if never checked. */
export function nextDue(lastCheckedAt: Date | null): Date {
  if (!lastCheckedAt) return new Date(0);
  const d = new Date(lastCheckedAt);
  d.setUTCMonth(d.getUTCMonth() + CHECK_EVERY_MONTHS);
  return d;
}
export const isDue = (lastCheckedAt: Date | null, now = new Date()) => nextDue(lastCheckedAt) <= now;
