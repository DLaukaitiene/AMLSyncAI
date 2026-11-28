import type { CountryProfile } from "@/lib/rules/country-profile";
import { COMMON_EDD_CASES } from "@/lib/rules/national-suggestions";
import { contactOf, type Pack } from ".";

/** Firm overrides that may only make a rule stricter. "lower" = a smaller number is stricter. */
export const OVERRIDABLE = {
  fiuRequestDays: { label: "Answer FIU requests within (working days)", stricter: "lower" },
  cashCap: { label: "Cash limit (EUR)", stricter: "lower" },
  cashReportThreshold: { label: "Report cash payments from (EUR)", stricter: "lower" },
  cashReportDays: { label: "Report cash payments within (working days)", stricter: "lower" },
  retentionYears: { label: "Keep records for (years)", stricter: "higher" },
} as const;
export type OverrideKey = keyof typeof OVERRIDABLE;

export function isStricter(key: OverrideKey, value: number, packValue: number | null | undefined): boolean {
  if (packValue == null) return value > 0;
  return OVERRIDABLE[key].stricter === "lower" ? value < packValue : value > packValue;
}

/** The NRA edition a sign-off must match; countries without one in the pack use the firm's own review. */
export const nraEdition = (pack: Pack) => (pack.get<{ edition: string }>("nra").current?.value.edition ?? "own");

/**
 * The profile the app works with: the firm's saved profile, with every Country Pack fact applied
 * (facts can't be overwritten), then the firm's stricter overrides on top.
 */
export function applyPack(p: CountryProfile, pack: Pack, today: string): CountryProfile {
  const ch = (key: string) => { const x = contactOf(pack.get(key)); return x ? { name: x.name, channel: x.url } : null; };
  const num = (key: string) => pack.get<number>(key).current?.value;
  const route = pack.get<{ via: string | null }>("strRoute").current?.value;
  const cashReport = pack.get<{ thresholdEUR: number; days: number }>("cashReport").current?.value;
  const nra = pack.get<{ situations: string[] }>("nra").current?.value;
  const sup = ch("supervisor");
  const wb = contactOf(pack.get("whistleblowing"));
  const packCases = nra ? COMMON_EDD_CASES.filter((c) => nra.situations.includes(c.id)).map((c) => ({ id: c.id, description: c.description })) : [];
  const out: CountryProfile = {
    ...p,
    supervisors: sup ? [{ ...sup, sector: "All sectors" }] : p.supervisors,
    fiu: ch("fiu") ? { ...p.fiu, ...ch("fiu")! } : p.fiu,
    sanctionsAuthority: ch("sanctions") ?? p.sanctionsAuthority,
    boRegister: ch("boRegister") ? { ...p.boRegister, ...ch("boRegister")! } : p.boRegister,
    businessRegister: ch("businessRegister") ?? p.businessRegister,
    dataProtectionAuthority: ch("dataProtection") ?? p.dataProtectionAuthority,
    whistleblowing: wb ? { externalChannel: `${wb.name}, ${wb.url}` } : p.whistleblowing,
    sroReportingRoute: route === undefined ? p.sroReportingRoute : route.via ? { enabled: true, body: route.via } : { enabled: false },
    cashCapEUR: num("cashCap") ?? p.cashCapEUR,
    nationalCashReport: cashReport ? { enabled: true, thresholdEUR: cashReport.thresholdEUR, deadlineWorkingDays: cashReport.days } : p.nationalCashReport,
    fiuRequestWorkingDays: num("fiuRequestDays") ?? p.fiuRequestWorkingDays,
    retentionYears: num("retentionYears") ?? p.retentionYears,
    holidays: pack.get<string[]>("holidays").current?.value ?? p.holidays,
    workingWeekdays: [1, 2, 3, 4, 5],
    idDocumentTypes: pack.get<string[]>("idDocuments").current?.value ?? p.idDocumentTypes,
    acceptedEidSchemes: pack.get<string[]>("eidSchemes").current?.value ?? p.acceptedEidSchemes,
    additionalEddCases: [...packCases, ...p.additionalEddCases.filter((c) => !packCases.some((x) => x.id === c.id))],
    nationalRiskAssessmentReviewed: !!p.nraSignOff && p.nraSignOff.edition === nraEdition(pack) && p.nraSignOff.dueOn >= today,
  };
  for (const o of p.overrides) {
    if (o.fieldKey === "fiuRequestDays") out.fiuRequestWorkingDays = Math.min(out.fiuRequestWorkingDays, o.value);
    if (o.fieldKey === "cashCap") out.cashCapEUR = Math.min(out.cashCapEUR, o.value);
    if (o.fieldKey === "retentionYears") out.retentionYears = Math.max(out.retentionYears, o.value);
    if (o.fieldKey === "cashReportThreshold" && out.nationalCashReport.enabled) out.nationalCashReport = { ...out.nationalCashReport, thresholdEUR: Math.min(out.nationalCashReport.thresholdEUR ?? o.value, o.value) };
    if (o.fieldKey === "cashReportDays" && out.nationalCashReport.enabled) out.nationalCashReport = { ...out.nationalCashReport, deadlineWorkingDays: Math.min(out.nationalCashReport.deadlineWorkingDays ?? o.value, o.value) };
  }
  return out;
}
