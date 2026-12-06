/**
 * National risk assessment (NRA) summaries maintained by AMLSync [4 Dec 2026].
 * Content is bundled with the app (no runtime fetch) and scoped strictly by the office's member state:
 * never fall back to another country's content. Add a country by adding its JSON here.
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
export interface Nra { id: string; memberState: string; publisher: string; publishedOn: string; periodCovered: string; nextEdition?: string; sourceUrl: string; contentVersion: number; sectorCards: Record<string, Omit<NraCard, "key">> }

const ALL: Nra[] = [LT as unknown as Nra];

export function nraFor(memberState: string): Nra | null {
  return ALL.find((n) => n.memberState === memberState) ?? null;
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
