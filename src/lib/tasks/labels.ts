/** Task names and where each task is done — shared by the Compliance Calendar and the dashboard. */
export const TASK_KIND: Record<string, string> = {
  "nra-review": "Review the national risk assessment", training: "Staff training due", "co-change-notice": "Inform your supervisor: Compliance Officer changed", "appoint-compliance-officer": "Appoint your Compliance Officer", "appoint-compliance-manager": "Appoint your Compliance Manager",
  refresh: "CDD refresh", "sdd-verification": "SDD verification (60 days)", "cdd-required": "CDD required", "threshold-report": "Threshold report", "cash-report": "National cash report",
  "discrepancy-report": "BO register discrepancy (14 days)", "transaction-hold": "Transaction hold (3 working days)", "fiu-request": "FIU request",
  "former-pep": "Former PEP review", "retention-end": "Records deletion", "portal-review": "Review client portal submission", "risk-assessment-review": "Review the Business Risk Assessment", "country-risk-review": "Client linked to a newly high-risk country", "policy-review": "Review the AML Program", "program-training": "Decide if staff redo the AML Program training", "annual-report": "Annual compliance report", "refresh-review": "Refresh needs review", "idv-review": "Identity check needs review", "idv-mismatch": "Identity check differs from the file", "provider-purge": "Delete the identity check at the provider (retry)", "kyb-mismatch": "Company register differs from the file", "kyb-inactive": "Company is not active in the register", "kyb-owners": "Add the owners found in the company register", "matter-review": "New deal doesn't match the client profile", "integrity-declaration": "Integrity declaration", "whistleblowing-ack": "Acknowledge whistleblowing report (7 days)", "portal-stalled": "Client hasn't completed the portal (7+ days)", "risk-raised": "Client became high risk: do the extra checks",
};

/** A task's name: the title typed for a calendar event, else the name of its kind. */
export const taskLabel = (t: { kind: string; title?: string | null }) => t.title ?? TASK_KIND[t.kind] ?? t.kind;

export function taskHref(t: { objectType: string; objectId: string; kind: string }): string {
  if (t.kind === "custom") return "/app/calendar";
  if (t.kind.startsWith("appoint-")) return "/app/firm/governance";
  return t.objectType === "CddFile" ? `/app/clients/${t.objectId}` : t.objectType === "Matter" || t.objectType === "Transaction" ? "/app/transactions" : t.objectType === "Deal" ? "/app/deals" : t.objectType === "Case" ? `/app/cases/${t.objectId}`
    : t.objectType === "TrainingAssignment" ? "/app/team/training"
    : t.objectType === "Appointment" ? `/app/firm/governance/notify/${t.objectId}`
    : t.kind === "nra-review" ? "/app/settings/country-profile#nra"
    : t.objectType === "FirmRiskAssessment" || t.objectType === "Firm" ? "/app/firm/risk-assessment" : t.objectType === "PolicyDocument" ? (t.kind === "annual-report" ? "/app/firm/annual-report" : "/app/firm/policies")
    : t.objectType === "User" ? "/app/firm/integrity" : t.objectType === "WhistleblowingReport" ? "/app/firm/whistleblowing" : "/app/calendar";
}
