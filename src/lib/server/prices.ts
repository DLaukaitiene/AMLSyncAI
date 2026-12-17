import "server-only";
import { adminDb } from "./db";
import { fixedPrices, parseEcbXml, type ClientPrices } from "@/lib/didit/pricing";

/**
 * Client prices are fixed in euro (see FIXED_PRICES_CENTS); they don't depend on the exchange rate.
 * The ECB USD rate is still fetched daily by the cron job, for USD transactions in the transaction import.
 */
const ECB_URL = "https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml";

export async function refreshFxRate(): Promise<{ date: string; usdPerEur: number } | null> {
  try {
    const res = await fetch(ECB_URL, { signal: AbortSignal.timeout(8_000), cache: "no-store" });
    if (!res.ok) return null;
    const r = parseEcbXml(await res.text());
    if (!r) return null;
    await adminDb.fxRate.upsert({ where: { date: r.date }, create: { date: r.date, usdPerEur: r.usdPerEur }, update: { usdPerEur: r.usdPerEur, fetchedAt: new Date() } });
    return r;
  } catch {
    return null;
  }
}

export async function currentPrices(): Promise<ClientPrices> {
  return fixedPrices();
}

/** For pages. Prices are fixed, so this never returns null; the nullable type is kept for callers. */
export async function currentPricesOrNull(): Promise<ClientPrices | null> {
  return fixedPrices();
}
