/**
 * Policy Builder (spec §4.8, §11.3; AMLR Art. 9(2)).
 * Generates the AML/CTF policy and the procedures in plain language from the
 * Company Profile, its risk assessment and its Country Profile. Policies are
 * approved by management; procedures at least by the compliance manager.
 */
import type { DocSection, GeneratedDoc } from "@/lib/docs/model";
import type { CountryProfile } from "@/lib/rules/country-profile";
import { EU_CORE } from "@/lib/rules/eu-core";

/** The Art. 9(2) minimum list — every generated policy must cover each item. */
export const ART_9_2_ITEMS = [
  { id: "risk-assessment", heading: "Risk assessment" },
  { id: "risk-management", heading: "Risk management and internal controls" },
  { id: "cdd", heading: "Customer due diligence, including politically exposed persons" },
  { id: "sanctions", heading: "Targeted financial sanctions" },
  { id: "reporting", heading: "Reporting of suspicions" },
  { id: "outsourcing", heading: "Outsourcing and reliance" },
  { id: "records", heading: "Record retention and data protection" },
  { id: "monitoring", heading: "Compliance monitoring and remediation" },
  { id: "integrity", heading: "Employee integrity" },
  { id: "communication", heading: "Internal communication" },
  { id: "training", heading: "Training" },
] as const;

export interface PolicyInput {
  firm: { name: string; sectors: string[]; memberState: string; onePersonFirm: boolean };
  officers: { complianceManager: string; complianceOfficer: string };
  riskLevel?: string; // overall residual risk from the approved risk assessment
  riskActions?: string[];
  profile: CountryProfile;
}

const SECTOR_TEXT: Record<string, string> = {
  ACCOUNTANT: "accounting, audit and tax services",
  ESTATE_AGENT: "real estate agency services, including lettings with a monthly rent of €10,000 or more",
  HVG_TRADER: "trading in high-value goods",
  PRECIOUS_METALS: "trading in precious metals and stones",
  TCSP: "trust and company services",
  LEGAL: "legal services covered by the AML rules",
  ART_TRADER: "trading in works of art and cultural goods",
};

function sectorSpecific(sectors: string[]): string[] {
  const out: string[] = [];
  if (sectors.includes("ESTATE_AGENT")) out.push("In a property sale we carry out CDD on both the buyer and the seller, after the offer is accepted and before any funds or property move (Art. 19(6), 23).");
  if (sectors.some((s) => s === "HVG_TRADER" || s === "PRECIOUS_METALS")) {
    out.push("We carry out CDD on our customer and on our supplier (Art. 19(6)). We identify customers paying €3,000 or more in cash, including linked transactions (Art. 19(4)).");
    out.push(`We report sales of motor vehicles of €${EU_CORE.reporting.motorVehicleEUR.toLocaleString("en")} or more and of aircraft or watercraft of €${EU_CORE.reporting.aircraftWatercraftEUR.toLocaleString("en")} or more to the FIU (Art. 74).`);
  }
  if (sectors.includes("TCSP")) out.push("We carry out CDD whenever we form a company or arrange a transfer of ownership of a legal entity, whatever the value (Art. 19(1)(c)).");
  if (sectors.some((s) => s === "ACCOUNTANT" || s === "LEGAL")) out.push("The duty to report does not apply to information received while ascertaining a client's legal position or defending or representing the client in proceedings (Art. 70(2)). The Compliance Officer records every decision that this exemption applies.");
  return out;
}

const NOT_APPOINTED = "(not yet appointed)";

export function buildPolicy(i: PolicyInput, version: number, date: string): GeneratedDoc {
  const p = i.profile;
  const fiu = p.fiu ? `${p.fiu.name} (${p.fiu.channel})` : "the national FIU (to be entered in the Country Profile)";
  const supervisor = p.supervisors[0]?.name ?? "our supervisor (to be entered in the Country Profile)";
  const cashCap = p.cashCapEUR.toLocaleString("en");
  const services = i.firm.sectors.map((s) => SECTOR_TEXT[s] ?? s.toLowerCase().replaceAll("_", " ")).join("; ");
  const cm = i.officers.complianceManager || NOT_APPOINTED;
  const co = i.officers.complianceOfficer || NOT_APPOINTED;

  const s: Record<(typeof ART_9_2_ITEMS)[number]["id"], string[]> = {
    "risk-assessment": [
      `${i.firm.name} provides ${services}. Our Business Risk Assessment covers money laundering, terrorist financing and sanctions evasion${i.riskLevel ? `; the current residual risk is ${i.riskLevel}` : ""}.`,
      "It looks at four kinds of risk: our clients, the countries involved, our services and transactions, and how we deal with clients (face to face or remotely). Its results decide the controls in this policy.",
      "The Compliance Officer drafts it and management approves it. We update it at least once a year, after any significant change, and before launching a new product, service, delivery channel or market (Art. 10).",
      p.nationalRiskAssessmentReviewed ? "We have taken the national risk assessment into account." : "We will review the national risk assessment and record its findings in our Country Profile.",
    ],
    "risk-management": [
      `Management is responsible for this policy. ${cm} is the Compliance Manager (the member of management responsible for AML) and ${co} is the Compliance Officer (Art. 11).`,
      "The Compliance Officer has access to all client records and information needed for the role, and decides on suspicion reports independently.",
      i.firm.onePersonFirm
        ? "If the Compliance Officer is unavailable for a long period, client work that needs AML checks stops until they return or a replacement is appointed."
        : "When the Compliance Officer is away, the Compliance Manager acts as deputy, unless management names another deputy in writing.",
      "Other AML duties are assigned to named people in our Roles and Duties register, which management keeps up to date.",
      "We do not accept clients whose risk we cannot manage: clients who won't explain the purpose of the work or the source of their money, whose ownership we cannot see through, or who are subject to sanctions.",
      "We apply measures in proportion to risk. Client risk is calculated from the client, the countries involved, the service and how we deal with the client, and rated Low, Medium or High; the reasons are recorded. Only the Compliance Officer may override a rating, with written reasons.",
    ],
    cdd: [
      `We carry out CDD when we start a business relationship, for occasional transactions of €${EU_CORE.cdd.occasionalTransactionEUR.toLocaleString("en")} or more (including linked transactions), when we suspect money laundering or terrorist financing, and when we doubt information we hold (Art. 19).`,
      "CDD means identifying and verifying the client and anyone acting for them, identifying the beneficial owners (25% or more, or control by other means), understanding the purpose of the relationship, screening against sanctions, and monitoring the relationship (Art. 20).",
      "We complete these checks before we start the relationship or carry out the transaction.",
      "If no beneficial owner can be identified after all reasonable steps, we record the company's most senior manager(s) as beneficial owner and keep a record of the steps taken and why they failed (Art. 63(4)).",
      "We verify identity with a national eID where possible, otherwise in person or with a remote document check including NFC chip reading and liveness. A client cannot be accepted while any mandatory item is open.",
      "Simplified due diligence is used only for Low-risk clients, with reasons recorded; verification may then be completed within 60 days (Art. 33). Enhanced due diligence applies to High-risk clients, to politically exposed persons, their family and close associates, and to links with high-risk third countries (Art. 34, 42–46).",
      "Senior management must approve establishing or continuing a relationship with a politically exposed person. We establish the source of wealth and source of funds and monitor the relationship more closely. Former PEPs stay in scope for at least 12 months.",
      "During the relationship we watch for transactions that are unusually large, unusually complex, follow an unusual pattern or have no clear economic or lawful purpose, and examine them (Art. 26).",
      `If what we find differs from the central register of beneficial owners, we report the difference to the register within ${EU_CORE.reporting.discrepancyCalendarDays} days unless the client corrects it (Art. 24).`,
      `We review client information at least every year for EDD clients and every ${EU_CORE.monitoring.refreshYearsStandard} years for others, and whenever circumstances change (Art. 26).`,
      "If we cannot complete CDD, we do not start or continue the relationship, we consider a suspicious transaction report and we record the decision (Art. 21).",
      "We do not accept anonymous clients or entities with bearer shares (Art. 79).",
      `We do not accept cash transactions of €${cashCap} or more (Art. 80${p.cashCapEUR < EU_CORE.cash.capEUR ? " and national law" : ""}).`,
      ...sectorSpecific(i.firm.sectors),
    ],
    sanctions: [
      "We screen every client, beneficial owner and company in the ownership structure against EU and UN sanctions lists and the national lists in our Country Profile, before we act and whenever the lists change. Screening is never reduced for low-risk clients.",
      "Work stops until a possible match is resolved. A match that is ruled out (false positive) is closed with a written reason, which we keep.",
      "A company owned more than 50% by sanctioned persons, together and through ownership chains, or controlled by one, is treated as sanctioned.",
      `If we find a true match we stop, make no funds or economic resources available, freeze assets where we hold them and notify ${p.sanctionsAuthority?.name ?? "the national sanctions authority"} without delay. We also apply the EU sectoral restrictions relating to Russia and Belarus.`,
    ],
    reporting: [
      "Any employee who suspects money laundering or terrorist financing reports it internally to the Compliance Officer at once. The Compliance Officer assesses every report, normally within 1 working day, and records the decision and the reasons, including decisions not to report.",
      "Staff who report in good faith are protected from any adverse treatment. Reports and their assessments are kept separately from the client file, and only the Compliance Officer and management can see them.",
      `Suspicious transactions, including attempted transactions, are reported to ${fiu} (Art. 69)${p.sroReportingRoute.enabled && p.sroReportingRoute.body ? `, or through ${p.sroReportingRoute.body} where the law allows (Art. 70(1))` : ""}.`,
      "We do not carry out a transaction we suspect until we have reported it. It may go ahead if the FIU gives no instruction within 3 working days (Art. 71).",
      `We answer requests from the FIU within ${p.fiuRequestWorkingDays} working days or any shorter deadline it sets.`,
      "We never tell the client or anyone else that a report has been or may be made (Art. 73).",
    ],
    outsourcing: [
      `We may outsource tasks to a service provider only under a written agreement and after notifying ${supervisor} (Art. 18). We remain fully responsible. Decisions on risk, on accepting clients and on reporting are never outsourced.`,
      "If we rely on CDD performed by another obliged entity, we have a written agreement and can obtain the documents within 5 working days (Art. 48–50).",
    ],
    records: [
      `We keep CDD records, transaction records and our assessments for ${p.retentionYears} years after the relationship ends, the occasional transaction is carried out or the client is refused, then delete them unless an authority orders a longer period (Art. 77).`,
      "Records are kept in AMLSync App, not in email or on personal drives. Access is limited to staff who need it, and we can give records to the FIU or the supervisor without delay when asked.",
      "We process personal data only to meet our AML obligations, inform clients about it, and never reuse it commercially. Clients can ask for an explanation of automated steps and challenge them, except where this would reveal a report (Art. 76).",
    ],
    monitoring: [
      "The Compliance Officer checks regularly that this policy is applied, tracks every deadline in the Compliance Calendar and reports to management each year in an annual compliance report.",
      "This policy and the procedures are reviewed at least once a year and after any change in the law, in our business or in the risk assessment.",
      "Where it is proportionate to our size and risk, an independent person checks our AML controls. Weaknesses found by these checks or by an independent review are recorded with an owner and a deadline, and fixed.",
    ],
    integrity: i.firm.onePersonFirm
      ? ["As a one-person firm, the employee integrity checks do not apply."]
      : [
          "Before staff start, and periodically after, we check that they have the integrity and skills for their role, and they declare conflicts of interest (Art. 13). Staff with a conflict do not work on that client.",
        ],
    communication: [
      "Staff can reach the Compliance Officer at any time. Changes to this policy are communicated to all staff, who confirm they have read them.",
      ...(i.firm.onePersonFirm ? [] : ["Staff can report breaches of AML rules through an internal channel that protects their identity (Art. 14)."]),
    ],
    training: [
      "All staff, including the Compliance Officer, receive AML training when they join and at least once a year, adapted to their role. Completion is recorded (Art. 12).",
      "Training covers warning signs of money laundering, terrorist financing and sanctions evasion, our procedures, how to report a suspicion, and the duty not to tell the client.",
    ],
  };

  const purpose: DocSection = { id: "purpose", heading: "Purpose and scope", blocks: [
    { p: `This policy sets out how ${i.firm.name} prevents money laundering, terrorist financing and sanctions evasion. It applies to everyone who works for us: management, staff and contractors.` },
    { p: "It takes effect when management approves it; the approval and the next review date are shown at the top. The step-by-step procedures are in a separate document." },
    { p: "Breaking this policy is a disciplinary matter and may also be a breach of the law." },
  ] };
  const sections: DocSection[] = [
    purpose,
    ...ART_9_2_ITEMS.map((it, n) => ({
      id: it.id, heading: `${n + 1}. ${it.heading}`,
      blocks: [
        ...s[it.id].map((t) => ({ p: noArticles(t) })),
        ...(it.id === "risk-management" && i.riskActions?.length ? [{ p: "Open actions from the risk assessment:" }, { list: i.riskActions.slice(0, 5) }] : []),
      ],
    })),
  ];

  return {
    title: "AML/CTF policy",
    subtitle: i.firm.name,
    meta: [`Version ${version} · ${date}`, `EU Core ${EU_CORE.version}`],
    sections,
  };
}

/** The policy reads in plain language: article references such as "(Art. 19(6), 23)" are left out [11 Dec 2026]. */
export const noArticles = (t: string) => t.replace(/\s*\(Arts?\. (?:[^()]|\([^()]*\))*\)/g, "");

/** Step-by-step procedures (what staff do). Plain language, no law references. */
export function buildProcedures(i: PolicyInput, version: number, date: string): GeneratedDoc {
  const steps = (xs: string[]) => [{ list: xs }];
  const cash = `€${i.profile.cashCapEUR.toLocaleString("en")}`;
  const co = i.officers.complianceOfficer || NOT_APPOINTED;
  const deputy = i.firm.onePersonFirm ? null : i.officers.complianceManager || NOT_APPOINTED;
  return {
    title: "AML/CTF procedures",
    subtitle: i.firm.name,
    meta: [`Version ${version} · ${date}`],
    sections: [
      { id: "contacts", heading: "Who to contact", blocks: [
        { p: `Compliance Officer: ${co}.${deputy ? ` When they are away: ${deputy} (Compliance Manager).` : ""} If you are unsure about anything in these procedures, ask before you act.` },
      ] },
      { id: "new-client", heading: "1. New client or new deal", blocks: steps([
        "Create the client (or the case and each party) in AMLSync App with at least the name and email.",
        "Send the client the secure portal link, or enter the information yourself.",
        "Verify identity: national eID first; otherwise in person or remote document + NFC + liveness, with the reason recorded.",
        "For companies: record the register extract and the ownership structure until you reach the people who own or control it. If no such person can be found, record the company's most senior managers and what you tried.",
        "Resolve every screening match as true match or false positive, with a comment.",
        "Check the risk result. If enhanced checks apply, follow section 5.",
        "Do not start work, sign an agreement or accept money until 'What to do next' is empty.",
      ]) },
      { id: "red-flags", heading: "2. Warning signs to look out for", blocks: [
        { p: "None of these proves wrongdoing, but each one is a reason to ask questions and, if the answer doesn't make sense, to report it (section 4):" },
        { list: [
          "The client wants to pay in cash, or pays a large amount in cash.",
          "Someone other than the client pays, or money comes from or goes to an unexpected country.",
          "The client is in an unusual hurry, or doesn't care about price or fees.",
          "The client avoids meeting, won't give information, or gives documents that look altered.",
          "The ownership structure is complicated with no clear business reason (for example several companies in different countries).",
          "The price is far above or below market value, or the deal makes no economic sense.",
          "The client or the money is linked to a high-risk country or a country under sanctions.",
          "Instructions change often or at the last minute, or the client asks to cancel and get a refund to a different account.",
          "The client's wealth or income doesn't fit what you know about them.",
        ] },
      ] },
      { id: "transactions", heading: "3. Transactions", blocks: steps([
        "Record each transaction for the client. AMLSync App flags when client checks are needed, including for linked transactions.",
        `Refuse cash of ${cash} or more, including several smaller transactions that add up to it.`,
        "If a transaction doesn't fit what you know about the client, report it internally before going ahead.",
      ]) },
      { id: "suspicion", heading: "4. If something feels wrong", blocks: steps([
        "Use 'Report a suspicion to the Compliance Officer' on the client, case or transaction. Don't investigate further on your own.",
        "Don't tell the client or anyone else. If the client asks why things are delayed, say only that internal checks are still in progress.",
        "Don't complete the transaction until the Compliance Officer tells you it may go ahead.",
      ]) },
      { id: "edd", heading: "5. Politically exposed persons and high-risk clients", blocks: steps([
        "Complete the enhanced checks on the client's 'Risk & EDD' tab.",
        "Ask where the client's wealth comes from (for example salary, business sale, inheritance) and where the money for this transaction comes from, and keep the evidence.",
        "Record approval from senior management on the same tab before you start or continue the relationship.",
        "Review the client at least once a year and check their transactions more closely.",
      ]) },
      { id: "sanctions", heading: "6. Possible sanctions match", blocks: steps([
        "Stop all work for the client. Don't make any transaction, return money or hand over any asset.",
        "Don't tell the client.",
        "Tell the Compliance Officer at once.",
        `Compliance Officer: confirm whether it is a true match. If it is, freeze what we hold, notify ${i.profile.sanctionsAuthority?.name ?? "the national sanctions authority"} without delay and record it. If not, close it as a false positive with the reason.`,
      ]) },
      { id: "incomplete", heading: "7. If the client checks can't be completed", blocks: steps([
        "Don't start the work, or stop it if it has already started.",
        "Don't tell the client about any suspicion; you may simply say that you cannot act for them.",
        "Tell the Compliance Officer, who decides whether to report and records the decision.",
      ]) },
      { id: "ending", heading: "8. Ending a client relationship", blocks: steps([
        "Use 'End relationship' on the client and record the reason.",
        "If the reason is a suspicion, report it to the Compliance Officer first (section 4).",
        "Don't delete anything: the file is kept for the retention period, and AMLSync App reminds us when it is due for deletion.",
      ]) },
      { id: "monitoring", heading: "9. Ongoing monitoring and client reviews", blocks: steps([
        "Check the Compliance Calendar every week and clear overdue items first.",
        "When a client's details change (new owner, new country, unusual transaction), update the file and review the risk.",
        "When a client review is due: re-run screening, confirm the owners and the information on file are still correct, review the risk rating and record the review.",
      ]) },
      { id: "staff", heading: "10. Your own duties", blocks: steps([
        "Complete your AML training when you join and every year.",
        ...(i.firm.onePersonFirm ? [] : ["Complete your integrity declaration every year and tell the Compliance Officer about any conflict of interest with a client."]),
        "Keep all client documents in AMLSync App, not in email or on personal drives.",
        "Read and acknowledge each new version of the policy and these procedures.",
      ]) },
      { id: "officer", heading: "11. Compliance Officer", blocks: steps([
        "Assess every internal report, normally within 1 working day, and record the decision and reasons. File suspicious transaction reports through the FIU channel and record the receipt.",
        "Answer FIU requests within the deadline in the Calendar.",
        `When the client's information differs from the public register of beneficial owners, report the difference within ${EU_CORE.reporting.discrepancyCalendarDays} days unless the client corrects it.`,
        "Keep the Country Profile up to date and review it every year.",
        "Prepare the annual compliance report for management and review the policy and these procedures every year.",
      ]) },
    ],
  };
}
