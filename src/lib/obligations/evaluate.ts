import { OBLIGATIONS, type Obligation, type ObligationId } from "./catalog";

/** What the dashboard knows about the firm, gathered on the server. */
export interface ObligationInput {
  onePerson: boolean;
  firmProfileComplete?: boolean; // sectors and number of staff given (the Company Profile in Settings)
  firmSectorsMissing?: boolean;
  staffUnknown?: boolean; // the firm hasn't said how many staff it has yet
  complianceOfficer: string | null; // name
  responsibleManager: string | null; // name
  unassignedDuties: number;
  rolesNotAccepted?: string[]; // appointed, but the person hasn't made their integrity declaration and accepted yet
  riskAssessmentInForce: boolean;
  riskAssessmentDraft?: boolean; // a draft waits for approval
  policyDraft?: boolean;
  riskAssessmentReviewOverdue: boolean;
  policyInForce: boolean;
  policyReviewOverdue: boolean;
  /** What changed since the AML Program was approved (it needs a new version). */
  policyChanges?: string[];
  /** What changed since the Business Risk Assessment was approved (it needs a review). */
  riskAssessmentChanges?: string[];
  countryProfileMissing: number; // required items
  clientsTotal: number;
  clientsInProgress: number;
  clientsStale: number; // in progress for more than 30 days
  openAlerts: number; // client + staff possible matches
  highRiskOrPepAwaitingApproval: number;
  highRiskTotal: number;
  openMatters: number;
  flaggedTransactions: number;
  overdueReviews: number;
  reviewsDue30: number;
  internalReportsOpen: number; // undecided (Compliance Officer)
  reportDrafts: number; // FIU / threshold / cash / sanctions / discrepancy drafts not yet submitted
  reportingOverdue: number; // holds, FIU requests, discrepancy deadlines past due
  openRequests?: number; // FIU / supervisor requests not yet answered
  nextReportDueDays?: number | null; // days until the earliest report deadline (null: as soon as possible)
  fiuName?: string;
  trainingOverdue: number; // modules, across the firm
  trainingOverduePeople?: number;
  staffWithoutTraining: number; // active users with no training completed in the last 12 months
  declarationsToReview: number;
  staffScreeningOpen: number;
  whistleblowingUnacknowledged: number;
  whistleblowingLate: number; // older than 7 days and not acknowledged
  retentionDue: number; // files past their retention date
}

export type ObligationState = "done" | "todo" | "pending" | "blocked" | "overdue" | "na";
export interface ObligationStatus { id: ObligationId; state: ObligationState; detail: string; fix?: { href: string; label: string } }

/** "A changed" / "A and B changed" style list for a status line. */
const changesText = (c: string[]) => (c.length <= 2 ? c.join("; ") : `${c.slice(0, 2).join("; ")} and ${c.length - 2} more`) + ".";
const n = (k: number, one: string, many = one + "s") => `${k} ${k === 1 ? one : many}`;

export function evaluateObligations(i: ObligationInput): ObligationStatus[] {
  const s = (id: ObligationId, state: ObligationState, detail: string): ObligationStatus => ({ id, state, detail });
  const out: Record<ObligationId, ObligationStatus> = {
    "compliance-officer": !i.complianceOfficer || !i.responsibleManager
      ? s("compliance-officer", "todo", !i.complianceOfficer && !i.responsibleManager ? "Nobody is appointed yet." : !i.complianceOfficer ? `Compliance Manager: ${i.responsibleManager}\nAppoint the Compliance Officer.` : `Compliance Officer: ${i.complianceOfficer}\nAppoint the Compliance Manager.`)
      : i.rolesNotAccepted?.length
        ? s("compliance-officer", "todo", `Compliance Officer: ${i.complianceOfficer}\nCompliance Manager: ${i.responsibleManager}\nNot accepted yet: ${i.rolesNotAccepted.join(" and ")}. The person makes their integrity declaration and accepts the role on Roles and duties.`)
      : i.unassignedDuties
        ? s("compliance-officer", "todo", `Compliance Officer: ${i.complianceOfficer}\nCompliance Manager: ${i.responsibleManager}\n${n(i.unassignedDuties, "AML duty", "AML duties")} still without a named person.`)
        : s("compliance-officer", "done", `Compliance Officer: ${i.complianceOfficer}\nCompliance Manager: ${i.responsibleManager}`),
    "risk-assessment": !i.riskAssessmentInForce ? (i.riskAssessmentDraft ? s("risk-assessment", "pending", "Pending approval by management: a draft is ready.") : s("risk-assessment", "todo", "Not approved yet.."))
      : i.riskAssessmentReviewOverdue ? s("risk-assessment", "overdue", "The review is overdue.")
      : i.riskAssessmentChanges?.length ? s("risk-assessment", "todo", `Needs a review: ${changesText(i.riskAssessmentChanges)}`)
      : s("risk-assessment", "done", "Approved and in force."),
    policies: !i.policyInForce ? (i.policyDraft ? s("policies", "pending", "Pending approval by management: a draft is ready.") : s("policies", "todo", i.riskAssessmentInForce ? "Generate it from your risk assessment and approve it." : "Do the risk assessment first; the AML Program is written from it."))
      : i.policyReviewOverdue ? s("policies", "overdue", i.policyChanges?.length ? `Needs an update: ${changesText(i.policyChanges)}` : "The yearly review is overdue.")
      : i.policyChanges?.length ? s("policies", "todo", `Needs an update: ${changesText(i.policyChanges)}`)
      : s("policies", "done", "Approved and in force."),
    "national-rules": i.countryProfileMissing ? s("national-rules", "todo", `${n(i.countryProfileMissing, "required item")} ${i.countryProfileMissing === 1 ? "requires" : "require"} your attention.`) : s("national-rules", "done", "Your supervisor and FIU are recorded."),
    "client-checks": i.clientsStale ? s("client-checks", "overdue", `${n(i.clientsStale, "client")} in progress for more than 30 days.`)
      : i.clientsInProgress ? s("client-checks", "todo", `${n(i.clientsInProgress, "client")} not yet fully checked. Don't start work until they are.`)
      : i.clientsTotal ? s("client-checks", "done", `All ${n(i.clientsTotal, "client")} checked.`)
      : s("client-checks", "todo", "No clients yet. Add your first client before you start work for them."),
    screening: i.openAlerts ? s("screening", "overdue", `${n(i.openAlerts, "possible match", "possible matches")} waiting for your decision.`) : s("screening", "done", "No open matches. Everyone is re-screened daily."),
    "high-risk": i.highRiskOrPepAwaitingApproval ? s("high-risk", "todo", `${n(i.highRiskOrPepAwaitingApproval, "high-risk or PEP client")} without senior management approval.`)
      : s("high-risk", "done", i.highRiskTotal ? `${n(i.highRiskTotal, "high-risk client")}, all approved.` : "No high-risk clients."),
    deals: i.flaggedTransactions ? s("deals", "overdue", `${n(i.flaggedTransactions, "flagged transaction")} to review.`)
      : s("deals", "done", i.openMatters ? `${n(i.openMatters, "open case")}; no flagged transactions.` : "Record your next deal as a case."),
    reviews: i.overdueReviews ? s("reviews", "overdue", `${n(i.overdueReviews, "client review")} overdue.`)
      : i.reviewsDue30 ? s("reviews", "todo", `${n(i.reviewsDue30, "review")} due in the next 30 days.`)
      : s("reviews", "done", "No reviews due."),
    reporting: i.reportingOverdue ? s("reporting", "overdue", `${n(i.reportingOverdue, "reporting deadline")} passed.`)
      : i.flaggedTransactions || i.internalReportsOpen || i.reportDrafts || i.openRequests ? s("reporting", "todo", [
          `${n(i.flaggedTransactions, "flagged transaction")} to assess`,
          ...(i.internalReportsOpen ? [`${n(i.internalReportsOpen, "internal report")} to decide`] : []),
          `${n(i.reportDrafts, "report")} to send${i.reportDrafts ? (i.nextReportDueDays === undefined ? "" : i.nextReportDueDays === null ? " · as soon as possible" : i.nextReportDueDays < 0 ? " · overdue" : i.nextReportDueDays === 0 ? " · due today" : ` · due in ${i.nextReportDueDays} day${i.nextReportDueDays === 1 ? "" : "s"}`) : ""}`,
          `${n(i.openRequests ?? 0, "open request")} from ${i.fiuName || "the FIU"}`,
        ].join(" · ") + ".")
      : s("reporting", "done", "Nothing to assess, send or answer. If anything seems suspicious, tell the Compliance Officer."),
    training: i.trainingOverdue ? { ...s("training", "overdue", `${n(i.trainingOverduePeople || 1, "person", "people")} with overdue training (${n(i.trainingOverdue, "module")} in total).`), fix: { href: "/app/team/training", label: "Team Training" } }
      : i.staffWithoutTraining ? s("training", "todo", `${n(i.staffWithoutTraining, "person", "people")} without AML training in the last 12 months.`)
      : s("training", "done", "Everyone trained in the last 12 months."),
    "staff-integrity": i.onePerson ? s("staff-integrity", "na", "Not needed for a one-person firm.")
      : i.staffUnknown ? s("staff-integrity", "todo", "Add your number of staff in Settings → Company Profile first. If it's just you, this isn't needed.")
      : i.declarationsToReview || i.staffScreeningOpen ? s("staff-integrity", "todo", [i.declarationsToReview ? `${n(i.declarationsToReview, "declaration")} to review` : "", i.staffScreeningOpen ? `${n(i.staffScreeningOpen, "screening match", "screening matches")} to review` : ""].filter(Boolean).join(" · ") + ".")
      : s("staff-integrity", "done", "Declarations reviewed and staff screened."),
    whistleblowing: i.onePerson ? s("whistleblowing", "na", "Not needed for a one-person firm.")
      : i.staffUnknown ? s("whistleblowing", "todo", "Add your number of staff in Settings → Company Profile first. If it's just you, this isn't needed.")
      : i.whistleblowingLate ? s("whistleblowing", "overdue", `${n(i.whistleblowingLate, "report")} not acknowledged within 7 days.`)
      : i.whistleblowingUnacknowledged ? s("whistleblowing", "todo", `${n(i.whistleblowingUnacknowledged, "report")} to acknowledge.`)
      : s("whistleblowing", "done", "The confidential channel is open to staff."),
    records: i.retentionDue ? s("records", "todo", `${n(i.retentionDue, "file")} past the 5-year period: review for deletion.`) : s("records", "done", "Everything is recorded automatically."),
  };
  // A duty that can't be done yet waits for the ones before it ("Pending on Other Tasks"); overdue items always show.
  const isDone = (d: Prereq) => (d === "firm-profile" ? i.firmProfileComplete !== false : ["done", "na"].includes(out[d].state));
  for (const [id, deps] of Object.entries(DEPENDS) as [ObligationId, Prereq[]][]) {
    const st = out[id];
    if (st.state !== "todo" && st.state !== "pending") continue;
    const waiting = deps.filter((d) => !isDone(d));
    if (!waiting.length) continue;
    // Say exactly what is missing from the Company Profile, and link to the first thing to do.
    const profileGap = waiting.includes("firm-profile") ? [...(i.firmSectorsMissing ? ["your sector"] : []), ...(i.staffUnknown ? ["your number of staff"] : [])] : [];
    const names = waiting.map((d) => (d === "firm-profile" ? (profileGap.length ? `add ${list(profileGap)} to your Company Profile` : "complete your Company Profile") : PREREQ_NAME[d]));
    out[id] = { id, state: "blocked", detail: `First: ${list(names)}.`, fix: PREREQ_FIX[waiting[0]] };
  }
  return OBLIGATIONS.map((o) => out[o.id]);
}

type Prereq = ObligationId | "firm-profile";
/** What has to be done before each duty can be done. */
export const DEPENDS: Partial<Record<ObligationId, Prereq[]>> = {
  // Only the set-up chain waits. Work in front of you (suspicion reports, approvals, alerts) never waits.
  "risk-assessment": ["firm-profile"],
  policies: ["firm-profile", "risk-assessment", "national-rules"],
};
const PREREQ_FIX: Partial<Record<Prereq, { href: string; label: string }>> = {
  "firm-profile": { href: "/app/settings/company-profile", label: "Company Profile" }, "risk-assessment": { href: "/app/firm/risk-assessment", label: "Business Risk Assessment" },
  "national-rules": { href: "/app/settings/country-profile", label: "Country Profile" }, "compliance-officer": { href: "/app/firm/governance", label: "Roles and duties" },
};
const PREREQ_NAME: Record<Prereq, string> = {
  "firm-profile": "your Company Profile", "compliance-officer": "appointing the Compliance Officer and Compliance Manager", "risk-assessment": "the Business Risk Assessment",
  "national-rules": "your Country Profile", policies: "the AML Program", "client-checks": "client checks", screening: "screening", "high-risk": "high-risk approvals",
  deals: "cases", reviews: "client reviews", reporting: "reporting", training: "training", "staff-integrity": "staff checks", whistleblowing: "whistleblowing", records: "records",
};
const list = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);

/** The order duties should be done in: set-up first, then the team, then clients and deals. */
export const COMPLETION_ORDER: ObligationId[] = [
  "compliance-officer", "national-rules", "risk-assessment", "policies", "training", "staff-integrity", "whistleblowing",
  "client-checks", "screening", "high-risk", "reviews", "deals", "reporting", "records",
];
/** Dashboard order inside a box: open duties first, in the order they should be done; settled ones last. */
export function byCompletion(a: ObligationStatus, b: ObligationStatus): number {
  const settled = (x: ObligationStatus) => (x.state === "done" || x.state === "na" ? 1 : 0);
  return settled(a) - settled(b) || COMPLETION_ORDER.indexOf(a.id) - COMPLETION_ORDER.indexOf(b.id);
}

/** Totals for the dashboard headline. */
export function obligationSummary(st: ObligationStatus[]) {
  const live = st.filter((x) => x.state !== "na");
  return { total: live.length, done: live.filter((x) => x.state === "done").length, overdue: live.filter((x) => x.state === "overdue").length, todo: live.filter((x) => x.state === "todo" || x.state === "pending" || x.state === "blocked").length };
}

/** Sector note for a firm (first sector that has one). */
export function sectorNote(o: Obligation, sectors: string[]): string | null {
  for (const s of sectors) if (o.sectorNotes?.[s]) return o.sectorNotes[s]!;
  return null;
}
