import { obligationSummary, type ObligationStatus } from "./evaluate";

/** Short words for each duty in the summary email: what it is and what's open, nothing more [21 Dec 2026]. */
const LABEL: Record<string, string> = {
  "compliance-officer": "Compliance Officer", "risk-assessment": "Firm risk assessment", policies: "AML policies", "national-rules": "Supervisor and FIU details",
  "client-checks": "Client checks", screening: "Screening", "high-risk": "High-risk clients", deals: "Transactions", reviews: "Client reviews", reporting: "Reporting",
  training: "Training", "staff-integrity": "Staff checks", whistleblowing: "Whistleblowing", records: "Records",
};

export function shortStatus(s: ObligationStatus): string {
  const d = s.detail;
  const k = Number(d.match(/\d+/)?.[0] ?? 0);
  const n = (one: string, many = one + "s") => `${k} ${k === 1 ? one : many}`;
  const draftOrReview = s.state === "pending" ? "draft to approve" : s.state === "overdue" ? "review overdue" : /Needs/.test(d) ? "update needed" : "not done yet";
  switch (s.id) {
    case "compliance-officer": return /Nobody/.test(d) ? "not appointed yet" : /Appoint the/.test(d) ? "one role still to appoint" : /Not accepted/.test(d) ? "role not accepted yet" : `${n("duty", "duties")} without a person`;
    case "risk-assessment": case "policies": return draftOrReview;
    case "national-rules": return `${n("item")} missing`;
    case "client-checks": return s.state === "overdue" ? `${n("client")} stuck for over 30 days` : /No clients/.test(d) ? "add your first client" : `${n("client")} not fully checked`;
    case "screening": return `${n("possible match", "possible matches")} to decide`;
    case "high-risk": return `${n("client")} waiting for approval`;
    case "deals": return `${k} flagged, to review`;
    case "reviews": return s.state === "overdue" ? `${n("review")} overdue` : `${n("review")} due soon`;
    case "reporting": return s.state === "overdue" ? `${n("deadline")} passed` : "items to assess or send";
    case "training": return s.state === "overdue" ? `${n("person", "people")} overdue` : `${n("person", "people")} not trained this year`;
    case "staff-integrity": return /Add your number/.test(d) ? "add your number of staff" : "declarations or matches to review";
    case "whistleblowing": return /Add your number/.test(d) ? "add your number of staff" : s.state === "overdue" ? `${n("report")} not acknowledged in time` : `${n("report")} to acknowledge`;
    case "records": return `${n("file")} to review for deletion`;
    default: return d.split("\n")[0];
  }
}

/** The summary text: where the firm stands, as short bullets, most urgent first. */
export function summaryLines(firmName: string, statuses: ObligationStatus[], dashboardUrl: string): { subject: string; text: string } {
  const sum = obligationSummary(statuses);
  const act = statuses.filter((s) => s.state === "overdue");
  const todo = statuses.filter((s) => s.state === "todo" || s.state === "pending" || s.state === "blocked");
  const item = (s: ObligationStatus) => `- ${LABEL[s.id] ?? s.id}: ${shortStatus(s)}`;
  const blocks = [
    `${firmName}: ${sum.done} of ${sum.total} AML duties in order.`,
    ...(act.length ? [["Act now:", ...act.map(item)].join("\n")] : []),
    ...(todo.length ? [["To do:", ...todo.map(item)].join("\n")] : []),
    ...(!act.length && !todo.length ? ["Everything is in order. Well done."] : []),
    `Open your dashboard:\n${dashboardUrl}`,
    "Change how often you get this email in Settings → Email settings.",
  ];
  return {
    subject: act.length ? `AMLSync App: ${act.length} ${act.length === 1 ? "thing needs" : "things need"} action now` : "AMLSync App: your compliance summary",
    text: blocks.join("\n\n"),
  };
}
