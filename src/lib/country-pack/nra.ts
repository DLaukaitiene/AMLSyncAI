/**
 * National risk assessment (NRA) summaries maintained by AMLSync [4 Dec 2026].
 * Content comes from the NraEdition table (uploaded in the Backoffice), with the JSON bundled here as the
 * fallback, and is scoped strictly by the office's member state: never another country's content.
 */
import LT from "@/content/nra/LT-2019-2022.json";

type Rating = { threat?: string; vulnerability?: string; overall: string; score?: number };
export interface NraCard {
  key: string;
  detail?: "ratings-only" | "not-assessed";
  ml?: Rating; tf?: Rating | { overall: string };
  summary: { en: string; lt?: string };
  scenarios?: string[]; weaknessesNamed?: string[]; nraRecommends?: string[];
  products?: { name: string; ml: { overall: string; score: number } }[];
  relatedCard?: string;
}
export interface Nra { id: string; memberState: string; publisher: string; publishedOn: string; periodCovered: string; sourceUrl: string; contentVersion: number; sectorCards: Record<string, Omit<NraCard, "key">> }

const BUNDLED: Nra[] = [LT as unknown as Nra];
/** Editions loaded from the database (newest per country); set by src/lib/server/nra-store.ts. */
let stored: Nra[] = [];
export function setStoredNra(list: Nra[]) { stored = list; }

export function nraFor(memberState: string): Nra | null {
  return stored.find((n) => n.memberState === memberState) ?? BUNDLED.find((n) => n.memberState === memberState) ?? null;
}

/** Checks an uploaded edition before it is stored; returns the problems in plain words. */
export function checkNraUpload(x: unknown): { ok: true; nra: Nra } | { ok: false; problems: string[] } {
  const n = x as Partial<Nra> | null;
  const problems: string[] = [];
  if (!n || typeof n !== "object") return { ok: false, problems: ["Not a JSON object."] };
  if (typeof n.id !== "string" || n.id.length < 3) problems.push("id: the edition name, e.g. LT-2019-2022.");
  if (typeof n.memberState !== "string" || !/^[A-Z]{2}$/.test(n.memberState)) problems.push("memberState: 2 capital letters, e.g. LT.");
  if (!Number.isInteger(n.contentVersion) || (n.contentVersion as number) < 1) problems.push("contentVersion: a whole number, 1 or more.");
  for (const k of ["publisher", "publishedOn", "periodCovered", "sourceUrl"] as const) if (typeof n[k] !== "string" || !n[k]) problems.push(`${k}: required text.`);
  if (!n.sectorCards || typeof n.sectorCards !== "object" || !Object.keys(n.sectorCards).length) problems.push("sectorCards: at least one sector.");
  else for (const [k, c] of Object.entries(n.sectorCards)) if (!c || typeof (c as NraCard).summary?.en !== "string") problems.push(`sectorCards.${k}: needs summary.en.`);
  return problems.length ? { ok: false, problems } : { ok: true, nra: n as Nra };
}

/** Cards for the firm's sectors, plus related cards (HVG → precious metals, art → HVG, lawyers → notaries only if the firm says so). */
export function nraCards(nra: Nra, sectors: string[], sectorOther?: string | null): NraCard[] {
  const keys: string[] = [];
  const add = (k: string) => { if (nra.sectorCards[k] && !keys.includes(k)) keys.push(k); };
  for (const s of sectors) {
    if (s === "OTHER" && /notar/i.test(sectorOther ?? "")) { add("NOTARY"); continue; }
    add(s);
    if (s === "HVG_TRADER") add("PRECIOUS_METALS");
    if (s === "ART_TRADER") add("HVG_TRADER");
    if (s === "LEGAL" && /notar/i.test(sectorOther ?? "")) add("NOTARY");
  }
  return keys.map((key) => ({ key, ...nra.sectorCards[key] }));
}

/** Badge colour from the 1–4 score: 1 green, 2 yellow, 2.6+ orange, 4 red. */
export function ratingTone(score?: number, overall?: string): "green" | "yellow" | "orange" | "red" | "grey" {
  const s = score ?? ({ low: 1, medium: 2, high: 3, "very high": 4 } as Record<string, number>)[overall ?? ""];
  if (s === undefined) return "grey";
  return s >= 4 ? "red" : s >= 2.6 ? "orange" : s >= 2 ? "yellow" : "green";
}

/** The firm's review counts only for the current edition and content version. */
export function nraReviewCurrent(memberState: string, signOff: { edition: string; contentVersion?: number } | null): boolean {
  const nra = nraFor(memberState);
  if (!nra) return true;
  return !!signOff && signOff.edition === nra.id && signOff.contentVersion === nra.contentVersion;
}
