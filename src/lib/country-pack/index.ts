/**
 * Country Pack: facts that are the same for every firm in a country (or in a profession), supplied and
 * maintained by AMLSync, each with its source. Pure: safe to use in the browser (sector-change preview).
 */
import type { Contact, CountryPackField, Resolved } from "./types";
import { PRIVILEGE_PROFESSIONS, type Profession } from "./professions";
import { EU_FIELDS, LT_FIELDS, PACK_COMPILED, otherCountryFields } from "./data";
import { CASH_CAPS, EU_AUTHORITIES } from "@/lib/rules/national-suggestions";

export * from "./types";
export * from "./professions";
export { PACK_COMPILED };

/** Bumped whenever a country's pack changes; shown in the page header and kept with decisions. */
export const PACK_VERSION: Record<string, number> = { LT: 1 };

function countryRows(memberState: string): CountryPackField[] {
  if (memberState === "LT") return LT_FIELDS;
  const a = EU_AUTHORITIES[memberState] ?? {};
  const u = (x?: { name: string; channel: string }): Contact | undefined => (x ? { name: x.name, url: x.channel } : undefined);
  return otherCountryFields(memberState, { fiu: u(a.fiu), sanctions: u(a.sanctionsAuthority), boRegister: u(a.boRegister), dataProtection: u(a.dataProtectionAuthority) }, CASH_CAPS[memberState]);
}

const active = (f: CountryPackField, day: string) => (!f.effectiveFrom || f.effectiveFrom <= day) && (!f.effectiveTo || f.effectiveTo >= day);
const fits = (f: CountryPackField, p: Profession) => !f.appliesTo?.length || f.appliesTo.includes(p);

export interface Pack {
  memberState: string;
  version: number;
  compiledAt: string;
  profession: Profession;
  get<V = unknown>(key: string): Resolved<V>;
  /** Every value currently shown, for counting "to be confirmed" items. */
  all(): CountryPackField[];
}

/** The pack as it applies to one profession on one day: national rows first, EU rules as the fallback. */
export function resolvePack(memberState: string, profession: Profession, day: string): Pack {
  const rows = [...countryRows(memberState), ...EU_FIELDS];
  const pick = (key: string): Resolved => {
    // Profession-specific rows win over general rows; national rows (listed first) win over EU rows.
    const forKey = rows.filter((f) => f.key === key && fits(f, profession)).sort((x, y) => Number(!!y.appliesTo?.length) - Number(!!x.appliesTo?.length));
    const current = forKey.find((f) => active(f, day)) ?? null;
    const upcoming = forKey.filter((f) => f.effectiveFrom && f.effectiveFrom > day).sort((x, y) => x.effectiveFrom!.localeCompare(y.effectiveFrom!))[0];
    return { current, upcoming };
  };
  const keys = [...new Set(rows.map((r) => r.key))];
  return {
    memberState, version: PACK_VERSION[memberState] ?? 1, compiledAt: PACK_COMPILED, profession,
    get: <V,>(key: string) => pick(key) as Resolved<V>,
    all: () => keys.map((k) => pick(k).current).filter((x): x is CountryPackField => !!x),
  };
}

export const privilegeApplies = (p: Profession) => PRIVILEGE_PROFESSIONS.includes(p);
export const contactOf = (r: Resolved): Contact | null => (r.current?.value && typeof r.current.value === "object" && "name" in (r.current.value as object) ? (r.current.value as Contact) : null);

/** Lithuanian personal code (asmens kodas): format and check digit. */
export function validLtPersonalCode(code: string): boolean {
  if (!/^[3-6]\d{10}$/.test(code)) return false;
  const d = code.split("").map(Number);
  const sum = (w: number[]) => w.reduce((s, x, i) => s + x * d[i], 0) % 11;
  let r = sum([1, 2, 3, 4, 5, 6, 7, 8, 9, 1]);
  if (r === 10) { r = sum([3, 4, 5, 6, 7, 8, 9, 1, 2, 3]); if (r === 10) r = 0; }
  return r === d[10];
}
