/**
 * UN Security Council consolidated list (XML, scsanctions.un.org/resources/xml/en/consolidated.xml).
 * Small, dependency-free reader for the fields screening needs. Pure.
 * Format (published): CONSOLIDATED_LIST > INDIVIDUALS > INDIVIDUAL and ENTITIES > ENTITY, with
 * FIRST_NAME…FOURTH_NAME, REFERENCE_NUMBER, *_ALIAS > ALIAS_NAME, NATIONALITY > VALUE,
 * INDIVIDUAL_DATE_OF_BIRTH > DATE | YEAR. [verify] against the live file on first load.
 */
import { normalizeName } from "./match";
import { normalizeCountry, isKnownCountry } from "@/lib/geo/countries";
import type { ParsedEntry } from "./csv";

const decode = (s: string) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n))).replace(/&amp;/g, "&").trim();
const blocks = (xml: string, tag: string) => [...xml.matchAll(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, "g"))].map((m) => m[1]);
const first = (xml: string, tag: string) => { const b = blocks(xml, tag); return b.length ? decode(b[0]) : ""; };

/** The list's own date (root attribute dateGenerated), used as its version. */
export function unListDate(xml: string): string | null {
  return xml.match(/<CONSOLIDATED_LIST[^>]*dateGenerated="([^"]+)"/)?.[1]?.slice(0, 10) ?? null;
}

export function parseUnXml(xml: string): ParsedEntry[] {
  const out: ParsedEntry[] = [];
  const read = (b: string, entityType: "person" | "entity") => {
    const main = ["FIRST_NAME", "SECOND_NAME", "THIRD_NAME", "FOURTH_NAME"].map((t) => first(b, t)).filter(Boolean).join(" ").replace(/\s+/g, " ");
    const aliases = blocks(b, entityType === "person" ? "INDIVIDUAL_ALIAS" : "ENTITY_ALIAS").map((a) => first(a, "ALIAS_NAME")).filter(Boolean);
    const names = [...new Set([main, ...aliases].filter(Boolean))];
    if (!names.length) return;
    const birthDates = entityType === "person"
      ? [...new Set(blocks(b, "INDIVIDUAL_DATE_OF_BIRTH").map((d) => first(d, "DATE") || first(d, "YEAR")).filter(Boolean).map((d) => d.slice(0, 10)))]
      : [];
    const countries = [...new Set(blocks(b, "NATIONALITY").flatMap((n) => blocks(n, "VALUE").map(decode)).map((c) => normalizeCountry(c)).filter((c): c is string => !!c && isKnownCountry(c)))];
    out.push({ entityType, names, normalized: names.map((n) => normalizeName(n, entityType === "entity")), birthDates, countries, reference: `UN-${first(b, "REFERENCE_NUMBER") || first(b, "DATAID")}` });
  };
  for (const b of blocks(xml, "INDIVIDUAL")) read(b, "person");
  for (const b of blocks(xml, "ENTITY")) read(b, "entity");
  return out;
}
