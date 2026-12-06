import type { Sector } from "@prisma/client";

/**
 * Professions: finer than the onboarding sector, because the supervisor and the suspicion-report route
 * depend on them (e.g. advocate vs notary). Each maps to the sector the rest of the app uses.
 */
export const PROFESSIONS = {
  accountant: { label: "Accountant or bookkeeper", sector: "ACCOUNTANT" },
  auditor: { label: "Auditor", sector: "ACCOUNTANT" },
  "tax-adviser": { label: "Tax adviser", sector: "ACCOUNTANT" },
  advocate: { label: "Advocate (lawyer)", sector: "LEGAL" },
  notary: { label: "Notary", sector: "LEGAL" },
  bailiff: { label: "Bailiff", sector: "OTHER" },
  "estate-agent": { label: "Estate agent", sector: "ESTATE_AGENT" },
  "precious-metals": { label: "Dealer in precious metals or stones", sector: "PRECIOUS_METALS" },
  "hvg-trader": { label: "Dealer in high-value goods (cars, boats, luxury goods)", sector: "HVG_TRADER" },
  "art-trader": { label: "Art dealer", sector: "ART_TRADER" },
  tcsp: { label: "Company or trust service provider", sector: "TCSP" },
  gambling: { label: "Gambling operator", sector: "GAMBLING" },
  crowdfunding: { label: "Crowdfunding platform", sector: "CROWDFUNDING" },
  "credit-intermediary": { label: "Credit intermediary", sector: "CREDIT_INTERMEDIARY" },
  "investment-migration": { label: "Investment migration agent", sector: "INVESTMENT_MIGRATION" },
  football: { label: "Football club or agent", sector: "FOOTBALL" },
  other: { label: "Other business", sector: "OTHER" },
} as const satisfies Record<string, { label: string; sector: Sector }>;
export type Profession = keyof typeof PROFESSIONS;

const FROM_SECTOR: Partial<Record<string, Profession>> = {
  ACCOUNTANT: "accountant", LEGAL: "advocate", ESTATE_AGENT: "estate-agent", PRECIOUS_METALS: "precious-metals", HVG_TRADER: "hvg-trader",
  ART_TRADER: "art-trader", TCSP: "tcsp", GAMBLING: "gambling", CROWDFUNDING: "crowdfunding", CREDIT_INTERMEDIARY: "credit-intermediary",
  INVESTMENT_MIGRATION: "investment-migration", FOOTBALL: "football",
};

/** The firm's profession: what it chose, or the closest one to its onboarding sector. */
export function professionOf(firm: { profession?: string | null; sectors: readonly string[] }): Profession {
  if (firm.profession && firm.profession in PROFESSIONS) return firm.profession as Profession;
  for (const s of firm.sectors) if (FROM_SECTOR[s]) return FROM_SECTOR[s]!;
  return "other";
}

/** Professions that may rely on professional confidentiality (legal privilege) when deciding whether to report. */
export const PRIVILEGE_PROFESSIONS: readonly Profession[] = ["advocate", "notary", "tax-adviser", "accountant", "auditor"];
