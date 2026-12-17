/**
 * Client prices are FIXED in euro [decided 17 Dec 2026]: they do not follow the exchange rate, and
 * AMLSync App carries any exchange-rate loss. The fixed list (FIXED_PRICES_CENTS) was set from the old rule
 * (Didit USD list price at the ECB rate + €1/€2/€3 margin, rounded up) with a buffer, then rounded.
 * The USD costs below stay as the record of what each service costs us (margin reporting, price reviews).
 * List prices from didit.me/pricing, checked 20 Nov 2026; KYB prices are Didit staging rates (subject to change).
 */

export const DIDIT_USD = {
  kycBundle: 0.33, // ID + passive liveness + face match + device/IP
  nfc: 0.15,
  amlScreening: 0.2,
  ongoingMonitoringYear: 0.07,
  smartId: 0.21,
  kybLite: 2.0,
  kybShareholdersEurope: 4.0,
  kybShareholdersRest: 5.0,
  kybUboEurope: 5.0,
  kybUboRest: 9.0,
  /** Successful standalone registry search on a paid company-data source (Didit, 20 Nov 2026). Empty, failed and sandbox searches are free. */
  registrySearch: 0.5,
} as const;

/** eID wallets (per completed verification). */
export const WALLET_USD: Record<string, number> = { "smart-id": 0.21, "mobile-id": 0.21, mitid: 0.25, bankid: 0.2, ftn: 0.25 };
/** Didit cost of a verification done with an eID wallet: the wallet plus AML screening. Unknown wallets: the dearest one. */
export function walletIdvUsd(provider: string | null | undefined): number {
  const k = (provider ?? "").toLowerCase().replace(/[_\s]+/g, " ").trim();
  const key = /smart/.test(k) ? "smart-id" : /mobile/.test(k) ? "mobile-id" : /mitid/.test(k) ? "mitid" : /bankid/.test(k) ? "bankid" : /finnish|ftn|trust network/.test(k) ? "ftn" : "";
  return (WALLET_USD[key] ?? Math.max(...Object.values(WALLET_USD))) + DIDIT_USD.amlScreening;
}

/**
 * Countries on Didit's cheaper "most of Europe" KYB rate (didit.me/pricing, 20 Nov 2026). Exception: Lithuania stays on
 * the higher rate: Didit confirmed in writing (20 Nov 2026) Lite $2, Shareholders $5, UBO $9 for Lithuania.
 */
export const KYB_EUROPE_RATE = new Set(["AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IS", "IE", "IT", "LV", "LI", "LU", "MT", "NL", "NO", "PL", "PT", "RO", "SK", "SI", "ES", "SE", "CH", "GB"]);

/** What each service sold in AMLSync App is made of (one billable unit each). */
export const SERVICE_USD = {
  /** Identity check workflow: KYC bundle + NFC chip reading + AML screening. */
  idv: DIDIT_USD.kycBundle + DIDIT_USD.nfc + DIDIT_USD.amlScreening,
  screen: DIDIT_USD.amlScreening,
  /** Pack of 5 extra register searches, sold as one item. */
  searchPack: 5 * DIDIT_USD.registrySearch,
  kybLite: DIDIT_USD.kybLite,
  kybShareholders: (country: string) => (KYB_EUROPE_RATE.has(country.toUpperCase()) ? DIDIT_USD.kybShareholdersEurope : DIDIT_USD.kybShareholdersRest),
  kybFull: (country: string) => (KYB_EUROPE_RATE.has(country.toUpperCase()) ? DIDIT_USD.kybUboEurope : DIDIT_USD.kybUboRest),
};

/** Margin in euro cents for one billable unit costing `usd` at Didit. */
export function marginCents(usd: number): number {
  const u = Math.round(usd * 10000) / 10000;
  return u < 0.5 ? 100 : u <= 2 ? 200 : 300;
}

/** Client price in euro cents, rounded up to the next 5 cents. `usdPerEur` is the ECB reference rate (USD for 1 EUR). */
export function clientPriceCents(usd: number, usdPerEur: number): number {
  if (!(usdPerEur > 0)) throw new Error("No exchange rate.");
  const costCents = (usd / usdPerEur) * 100;
  const exact = costCents + marginCents(usd);
  return Math.ceil(Math.round(exact * 1e6) / 1e6 / 5) * 5;
}

export interface ClientPrices {
  idv: number;
  /** ID check done with an eID wallet (Smart-ID, Mobile-ID…): the lower price, the difference is refunded. */
  idvWallet: number;
  screen: number;
  kybLite: number;
  searchPack: number;
  kybShareholders: (country: string) => number;
  kybFull: (country: string) => number;
}

/** Fixed client prices in euro cents, excl. VAT [decided 17 Dec 2026]. */
export const FIXED_PRICES_CENTS = {
  idv: 290,
  idvWallet: 150,
  screen: 120,
  kybLite: 390,
  searchPack: 550,
  kybShareholdersEurope: 690,
  kybShareholdersRest: 790,
  kybFullEurope: 790,
  kybFullRest: 1190,
} as const;

export function fixedPrices(): ClientPrices {
  const f = FIXED_PRICES_CENTS;
  const europe = (c: string) => KYB_EUROPE_RATE.has(c.toUpperCase());
  return {
    idv: f.idv,
    idvWallet: f.idvWallet,
    screen: f.screen,
    kybLite: f.kybLite,
    searchPack: f.searchPack,
    kybShareholders: (c) => (europe(c) ? f.kybShareholdersEurope : f.kybShareholdersRest),
    kybFull: (c) => (europe(c) ? f.kybFullEurope : f.kybFullRest),
  };
}

/** ECB daily XML → { date, usdPerEur } or null. */
export function parseEcbXml(xml: string): { date: string; usdPerEur: number } | null {
  const date = xml.match(/time=['"](\d{4}-\d{2}-\d{2})['"]/)?.[1];
  const usd = xml.match(/currency=['"]USD['"]\s+rate=['"]([\d.]+)['"]/)?.[1];
  return date && usd && Number(usd) > 0 ? { date, usdPerEur: Number(usd) } : null;
}
