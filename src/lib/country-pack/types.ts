import type { Profession } from "./professions";

/** Where a value comes from. TBC = AMLSync is confirming it with local counsel; usable meanwhile, never shown as verified. */
export type SourceType = "EU" | "NATIONAL" | "TBC";
export type Contact = { name: string; url: string; email?: string };

/**
 * One Country Pack value (spec "CountryPackField"). Several rows with the same key and different
 * effectiveFrom/effectiveTo dates model a dated change (e.g. record retention on 10 Jul 2027).
 */
export interface CountryPackField<V = unknown> {
  key: string;
  value: V;
  /** Plain-language value as shown to the firm. */
  display: string;
  effectiveFrom?: string; // YYYY-MM-DD
  effectiveTo?: string; // YYYY-MM-DD, inclusive
  sourceType: SourceType;
  legalRef?: string;
  sourceUrl?: string;
  /** One or two sentences for the side panel. */
  summary: string;
  verifiedAt?: string;
  verifiedBy?: string;
  /** Only for these professions (others get another row for the same key). Empty = everyone. */
  appliesTo?: readonly Profession[];
  /** A change is expected on this date but not confirmed yet ("Changes 10 Jul 2027?"). */
  possibleChange?: string;
}

export interface Resolved<V = unknown> {
  current: CountryPackField<V> | null;
  /** The next dated value, if one is already known (shown as "Changes …"). */
  upcoming?: CountryPackField<V>;
}
