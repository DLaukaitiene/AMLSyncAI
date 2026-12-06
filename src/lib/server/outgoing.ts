import "server-only";
import type { ReportType } from "@prisma/client";
import { workingCalendar, type CountryProfile } from "@/lib/rules/country-profile";
import { addCalendarDays, addWorkingDays, diffCalendarDays, toIsoDate, type IsoDate } from "@/lib/rules/dates";

/** Who each outgoing report goes to. */
export type Recipient = "fiu" | "supervisor" | "bo" | "sanctions";
export const RECIPIENT_OF: Record<ReportType, Recipient> = { STR: "fiu", THRESHOLD: "fiu", CASH: "fiu", SUPERVISOR_NOTICE: "supervisor", DISCREPANCY: "bo", SANCTIONS_NOTICE: "sanctions" };
export const RECIPIENT_LABEL: Record<Recipient, string> = { fiu: "Financial Intelligence Unit (FIU)", supervisor: "Your supervisor", bo: "Beneficial ownership register", sanctions: "Sanctions authority" };

/** The authority's name and channel from the Country Profile. */
export function recipientContact(r: Recipient, p: CountryProfile, supervisorEmail?: string | null): { name: string | null; channel: string | null } {
  const c = r === "fiu" ? p.fiu : r === "bo" ? p.boRegister : r === "sanctions" ? p.sanctionsAuthority : p.supervisors[0] ?? null;
  return { name: c?.name || null, channel: (r === "supervisor" && supervisorEmail) || c?.channel || null };
}

/** "Financial Crime Investigation Service (FNTT, …)" → "FNTT"; names without an acronym stay as they are. */
export function shortName(name: string | null | undefined): string | null {
  if (!name) return null;
  const m = name.match(/\(([A-ZĄČĘĖĮŠŲŪŽ]{2,10})\b/);
  return m ? m[1] : name;
}

/** The clock for each report type. dueOn null = "as soon as possible". */
export function reportDeadline(type: ReportType, createdAt: Date, p: CountryProfile, coChangeDays?: number | null): { dueOn: IsoDate | null; rule: string } {
  const from = toIsoDate(createdAt);
  const cal = workingCalendar(p);
  switch (type) {
    case "STR": return { dueOn: null, rule: "As soon as possible" };
    case "SANCTIONS_NOTICE": return { dueOn: null, rule: "Without delay" };
    case "DISCREPANCY": return { dueOn: addCalendarDays(from, 14), rule: "Within 14 days" };
    case "CASH":
    case "THRESHOLD": { const d = p.nationalCashReport.deadlineWorkingDays ?? p.thresholdReportDeadlineWorkingDays ?? 7; return { dueOn: addWorkingDays(from, d, cal), rule: `Within ${d} working days` }; }
    case "SUPERVISOR_NOTICE": { const d = coChangeDays ?? 7; return { dueOn: addWorkingDays(from, d, cal), rule: `Within ${d} working days` }; }
  }
}

/** "due in 6 days" / "due today" / "3 days overdue". */
export function countdown(dueOn: IsoDate, today: IsoDate = toIsoDate(new Date())): { text: string; overdue: boolean; days: number } {
  const days = diffCalendarDays(today, dueOn);
  return { days, overdue: days < 0, text: days === 0 ? "due today" : days > 0 ? `due in ${days} day${days === 1 ? "" : "s"}` : `${-days} day${days === -1 ? "" : "s"} overdue` };
}
