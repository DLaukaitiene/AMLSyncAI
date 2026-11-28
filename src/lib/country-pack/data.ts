/**
 * Country Pack data, maintained by AMLSync (changed only through a reviewed pull request; the Backoffice
 * editor comes later). Every value carries its source. Values we haven't confirmed with local counsel are
 * sourceType "TBC" and stay flagged in the app until they are.
 */
import type { Contact, CountryPackField } from "./types";
import type { Profession } from "./professions";
import { EU_HOLIDAYS } from "@/lib/rules/eu-holidays";
import { COMMON_EDD_CASES } from "@/lib/rules/national-suggestions";

export const PACK_COMPILED = "2026-11-28";
const AMLR = "https://eur-lex.europa.eu/eli/reg/2024/1624/oj";
const EU_SRC = { sourceType: "EU" as const, sourceUrl: AMLR, verifiedAt: PACK_COMPILED, verifiedBy: "AMLSync, from Regulation (EU) 2024/1624 (AMLR)" };
const TBC = { sourceType: "TBC" as const, verifiedBy: "Compiled by AMLSync; being confirmed with local counsel" };
const LT_LAW = "Law on the Prevention of Money Laundering and Terrorist Financing (Lithuania)";
const LT_NAT = { sourceType: "NATIONAL" as const, verifiedAt: "2026-11-23", verifiedBy: "AMLSync legal pre-review" };

const c = (name: string, url: string): Contact => ({ name, url });
type F = CountryPackField;

/** EU rules: the same in every member state (a national pack row with the same key takes precedence). */
export const EU_FIELDS: F[] = [
  { key: "fiuRequestDays", value: 5, display: "5 working days, or shorter if the FIU says so", legalRef: "AMLR Art. 69", summary: "When the FIU asks you for information, you must answer within 5 working days. The FIU can set a shorter deadline in its request.", ...EU_SRC },
  { key: "holdDays", value: 3, display: "3 working days, unless the FIU instructs otherwise", legalRef: "AMLR Art. 71", summary: "If you report a transaction you haven't carried out yet, hold it while the FIU looks at it.", ...EU_SRC },
  { key: "highValueGoods", value: null, display: "Deadline set by your FIU", legalRef: "AMLR Art. 74", summary: "Sales of cars worth €250,000 or more, and of aircraft or boats worth €7.5 million or more, must be reported to the FIU. The FIU sets the deadline.", ...EU_SRC },
  { key: "boDiscrepancyDays", value: 14, display: "14 days", legalRef: "AMLR Art. 24", summary: "If what a client tells you about its owners doesn't match the register of company owners, report the difference to the register.", ...EU_SRC },
  { key: "outsourcingNotice", value: true, display: "Tell your supervisor before you outsource any anti-money-laundering task", legalRef: "AMLR Art. 18", summary: "You can outsource some tasks, such as identity checks, but you stay responsible and must tell your supervisor first.", ...EU_SRC },
  { key: "breachReporting", value: true, display: "Report your firm's own anti-money-laundering breaches to your supervisor", legalRef: "AMLR Art. 14", summary: "Staff must be able to report breaches inside the firm, and the firm deals with them. Serious breaches may need reporting to your supervisor.", ...EU_SRC },
  { key: "retentionYears", value: 5, display: "5 years after the relationship ends", legalRef: "AMLR Art. 77", summary: "Keep client records for 5 years after the relationship or transaction ends. In individual cases the period can be extended.", ...EU_SRC },
  { key: "cashCap", value: 10000, display: "€10,000 (EU maximum from 10 Jul 2027)", legalRef: "AMLR Art. 80", summary: "From 10 July 2027 no business may accept cash of €10,000 or more. Countries can set a lower limit.", ...EU_SRC },
];

const LT_SUPERVISORS: { appliesTo: Profession[]; value: Contact }[] = [
  { appliesTo: ["crowdfunding", "credit-intermediary"], value: { ...c("Bank of Lithuania (Lietuvos bankas)", "https://www.lb.lt"), email: "info@lb.lt" } },
  { appliesTo: ["auditor"], value: { ...c("Lithuanian Chamber of Auditors (Lietuvos auditorių rūmai)", "https://www.lar.lt"), email: "info@lar.lt" } },
  { appliesTo: ["advocate"], value: { ...c("Lithuanian Bar (Lietuvos advokatūra)", "https://www.advokatura.lt"), email: "info@advokatura.lt" } },
  { appliesTo: ["notary"], value: { ...c("Chamber of Notaries (Lietuvos notarų rūmai)", "https://www.notarai.lt"), email: "info@notarai.lt" } },
  { appliesTo: ["bailiff"], value: { ...c("Chamber of Bailiffs (Lietuvos antstolių rūmai)", "https://www.antstoliai.lt"), email: "info@antstoliai.lt" } },
  { appliesTo: ["precious-metals"], value: { ...c("Assay Office (Prabavimo rūmai)", "https://www.prabavimorumai.lt"), email: "info@prabavimorumai.lt" } },
  { appliesTo: ["gambling"], value: { ...c("Gaming Control Authority (Lošimų priežiūros tarnyba)", "https://lpt.lrv.lt"), email: "info@lpt.lt" } },
];
const FNTT: Contact = { ...c("Financial Crime Investigation Service (FNTT, Finansinių nusikaltimų tyrimo tarnyba)", "https://www.fntt.lt"), email: "info@fntt.lt" };
const SUPERVISOR_SUMMARY = "Which body supervises you depends on your profession. It can inspect your firm, ask for your records and fine you if checks are missing.";

export const LT_FIELDS: F[] = [
  ...LT_SUPERVISORS.map((s): F => ({ key: "supervisor", value: s.value, display: s.value.name, appliesTo: s.appliesTo, summary: SUPERVISOR_SUMMARY, sourceUrl: s.value.url, ...TBC })),
  { key: "supervisor", value: FNTT, display: FNTT.name, ...TBC, summary: `${SUPERVISOR_SUMMARY} FNTT supervises firms without a professional supervisor, such as accountants, estate agents, car dealers and company service providers.`, sourceUrl: FNTT.url, ...TBC },
  { key: "coChangeDays", value: 7, display: "Within 7 working days", legalRef: LT_LAW, summary: "When your Compliance Officer changes, inform your supervisor within 7 working days. The app adds a task to your Compliance Calendar.", sourceUrl: FNTT.url, ...LT_NAT },
  { key: "strRoute", value: { via: "Lithuanian Bar (Lietuvos advokatūra)" }, display: "Through the Lithuanian Bar (Lietuvos advokatūra), which forwards them to FNTT", appliesTo: ["advocate"], legalRef: `${LT_LAW}; AMLR Art. 70`, summary: "Advocates send suspicion reports to the Bar, which forwards them to the FIU.", sourceUrl: "https://www.advokatura.lt", ...LT_NAT },
  { key: "strRoute", value: { via: null }, display: "FNTT", legalRef: LT_LAW, summary: "You send suspicion reports straight to the FIU.", sourceUrl: FNTT.url, ...LT_NAT },
  { key: "fiu", value: FNTT, display: FNTT.name, legalRef: LT_LAW, summary: "Lithuania's financial intelligence unit. Suspicion reports and cash reports go here.", sourceUrl: FNTT.url, ...LT_NAT },
  { key: "sanctions", value: FNTT, display: FNTT.name, summary: "Report frozen funds and assets of sanctioned people or companies here. The Ministry of Foreign Affairs coordinates sanctions policy; for some Russia/Belarus trade bans, customs or other authorities are responsible.", sourceUrl: FNTT.url, ...TBC },
  { key: "boRegister", value: c("JANGIS, Centre of Registers (Registrų centras)", "https://www.registrucentras.lt"), display: "JANGIS, Centre of Registers (Registrų centras)", legalRef: "AMLR Art. 24", summary: "Lithuania's register of who really owns companies. Discrepancies are reported through the Centre of Registers' JANGIS service.", sourceUrl: "https://www.registrucentras.lt", ...LT_NAT },
  { key: "businessRegister", value: c("Register of Legal Entities (JAR), Centre of Registers", "https://www.registrucentras.lt"), display: "Register of Legal Entities (JAR), Centre of Registers", legalRef: "AMLR Art. 23(4)", summary: "Use an extract from the Register of Legal Entities as proof that a company client exists and who represents it.", sourceUrl: "https://www.registrucentras.lt", ...LT_NAT },
  { key: "dataProtection", value: c("State Data Protection Inspectorate (VDAI)", "https://vdai.lrv.lt"), display: "State Data Protection Inspectorate (VDAI)", legalRef: "GDPR Art. 33", summary: "Report personal data breaches here within 72 hours. Your privacy notice for clients names it.", sourceUrl: "https://vdai.lrv.lt", ...LT_NAT },
  { key: "whistleblowing", value: c("Prosecutor General's Office", "https://www.prokuraturos.lt"), display: "Prosecutor General's Office", legalRef: "Law on the Protection of Whistleblowers (Lithuania)", summary: "Where your staff can report wrongdoing outside the firm and be protected for doing so.", sourceUrl: "https://www.prokuraturos.lt", ...LT_NAT },
  { key: "cashCap", value: 5000, display: "€5,000 in Lithuania (EU maximum €10,000 from 10 Jul 2027)", legalRef: "Law on Restriction of Cash Payments (Lithuania); AMLR Art. 80", summary: "Businesses in Lithuania may not accept cash payments above €5,000, including linked payments that add up past it.", ...TBC },
  { key: "cashReport", value: { thresholdEUR: 15000, days: 7 }, display: "Cash payments of €15,000 or more → report to FNTT within 7 working days", legalRef: LT_LAW, summary: "Lithuania requires a report to FNTT for cash operations of €15,000 or more.", possibleChange: "2027-07-10", sourceUrl: FNTT.url, ...LT_NAT },
  { key: "highValueGoods", value: null, display: "Deadline set by FNTT", legalRef: "AMLR Art. 74", summary: "Sales of cars worth €250,000 or more, and of aircraft or boats worth €7.5 million or more, must be reported to FNTT. FNTT sets the deadline.", ...EU_SRC },
  { key: "retentionYears", value: 8, display: "8 years after the relationship ends", effectiveTo: "2027-07-09", legalRef: `${LT_LAW}; AMLR Art. 77`, summary: "Lithuanian law requires 8 years until the EU rules apply. Case-by-case extensions are possible.", ...TBC },
  { key: "retentionYears", value: 5, display: "5 years after the relationship ends, plus case-by-case extensions", effectiveFrom: "2027-07-10", legalRef: "AMLR Art. 77", summary: "From 10 July 2027 the EU period of 5 years applies; it can be extended in individual cases.", ...TBC },
  { key: "nra", value: { edition: "LT-current", publisher: "FNTT", url: FNTT.url, situations: COMMON_EDD_CASES.map((x) => x.id) }, display: "Latest Lithuanian national risk assessment (edition to be confirmed), published by FNTT", summary: "The national risk assessment lists the businesses, clients and countries Lithuania sees as risky. AMLSync ticks the high-risk situations it names; clients in them always get enhanced checks.", sourceUrl: FNTT.url, ...TBC },
  { key: "idDocuments", value: ["Passport", "Lithuanian identity card (asmens tapatybės kortelė)", "EU/EEA national identity card", "Lithuanian residence permit"], display: "Passport · Lithuanian identity card · EU/EEA identity card · Lithuanian residence permit", legalRef: "AMLR Art. 22", summary: "Identity documents you can accept to verify a person.", ...TBC },
  { key: "eidSchemes", value: ["Lithuanian identity card (eID)"], display: "Lithuanian identity card (eID), and other eIDAS-notified schemes", legalRef: "AMLR Art. 22(6); eIDAS Regulation", summary: "Electronic identification you can accept instead of a document check.", ...TBC },
  { key: "nationalIdFormat", value: { pattern: "^[3-6]\\d{2}(0[1-9]|1[0-2])(0[1-9]|[12]\\d|3[01])\\d{4}$" }, display: "Personal code (asmens kodas): 11 digits, e.g. 3YYMMDDNNNC; the app checks the last digit", legalRef: "Population Register (Lithuania)", summary: "The first digit gives century and sex, then the date of birth, a serial number and a check digit.", ...LT_NAT },
  { key: "taxIdFormat", value: null, display: "People: personal code · companies: 9-digit company code · VAT: LT + 9 or 12 digits", legalRef: "State Tax Inspectorate (VMI)", summary: "The tax number of a person is their personal code; a company uses its company code.", sourceUrl: "https://www.vmi.lt", ...LT_NAT },
  { key: "pepFunctions", value: FNTT, display: "Lithuania's official list of prominent public functions", legalRef: "AMLR Art. 2(34), 43", summary: "The screening uses this list to decide who counts as a politically exposed person (PEP).", sourceUrl: FNTT.url, ...TBC },
  { key: "nationalSanctions", value: null, display: "No separate national financial sanctions list: the EU and UN lists apply", summary: "Clients and their owners are checked against the EU and UN lists loaded in the app.", ...TBC },
  { key: "holidays", value: EU_HOLIDAYS.LT, display: `${EU_HOLIDAYS.LT.length} public holidays, 2026–2028`, legalRef: "Labour Code (Lithuania)", summary: "Deadlines in working days skip weekends and these public holidays.", sourceType: "NATIONAL", verifiedAt: PACK_COMPILED, verifiedBy: "AMLSync, from the date-holidays public calendar" },
];

/** Other EU countries: what AMLSync has compiled so far (all to be confirmed), plus public holidays. */
export function otherCountryFields(memberState: string, authorities: Partial<Record<"fiu" | "sanctions" | "boRegister" | "dataProtection", Contact>>, cashCap?: number): F[] {
  const out: F[] = [];
  const add = (key: string, v: Contact | undefined, summary: string) => { if (v) out.push({ key, value: v, display: v.name, summary, sourceUrl: v.url, ...TBC }); };
  add("fiu", authorities.fiu, "Your country's financial intelligence unit. Suspicion reports go here.");
  add("sanctions", authorities.sanctions, "Report frozen funds and assets of sanctioned people or companies here.");
  add("boRegister", authorities.boRegister, "Your country's register of who really owns companies.");
  add("dataProtection", authorities.dataProtection, "Report personal data breaches here within 72 hours.");
  if (cashCap) out.push({ key: "cashCap", value: cashCap, display: `€${cashCap.toLocaleString("en")} (EU maximum €10,000 from 10 Jul 2027)`, legalRef: "National law; AMLR Art. 80", summary: "The largest cash payment a business may accept.", ...TBC });
  const h = EU_HOLIDAYS[memberState];
  if (h) out.push({ key: "holidays", value: h, display: `${h.length} public holidays, 2026–2028`, summary: "Deadlines in working days skip weekends and these public holidays.", sourceType: "NATIONAL", verifiedAt: PACK_COMPILED, verifiedBy: "AMLSync, from the date-holidays public calendar" });
  return out;
}
