/**
 * Training catalogue (AMLR Art. 12). Modules are system-defined and versioned; content adapts to the
 * country (Country Pack: FIU, cash limit, record keeping) and the firm's sector.
 *
 * Kept short on purpose (11 Dec 2026): someone who works with clients does two modules —
 * AML essentials (with a lesson for their sector) and our firm's AML Program. Compliance Officers and
 * management add Compliance Officer essentials. Each module is a few illustrated lessons, a
 * "what would you do?" scenario and a quiz drawn from a pool (pass mark 80%).
 */
import type { Profession } from "@/lib/country-pack/professions";
import type { LessonBlock, LessonIcon } from "./blocks";

export type TrainingRole = "client_facing" | "compliance_officer" | "approver" | "back_office";
export const ROLE_LABEL: Record<TrainingRole, string> = { client_facing: "Works with clients", compliance_officer: "Compliance Officer", approver: "Management (approves)", back_office: "Back office (no client contact)" };

export interface Ctx { country: string; fiu: string; cashCap: number; retentionYears: number; firmName: string; coName: string; firmRisk: string; programVersion: number; reportVia: string | null; programTrainingVersion: number; sector: string }
export interface Section { title: string; blocks: LessonBlock[] }
export interface QuizQ { id: string; q: string; options: string[]; answer: number; why: string }
export interface ModuleDef {
  key: string; // "suspicious:<variant>" for the sector modules (key kept from the earlier catalogue)
  title: string;
  summary: string;
  lengthMin: number;
  version: number;
  /** Completions from this version on still count when the content is updated (no immediate retake). */
  retrainFrom?: number;
  legal?: boolean; // false = product onboarding, not legal training
  sections: (c: Ctx) => Section[];
  scenario: (c: Ctx) => { q: string; a: string };
  quiz: (c: Ctx) => QuizQ[];
  /** Questions asked per attempt; the pool holds at least twice as many, so a retry gets a different mix [14 Dec 2026]. */
  ask: number;
}

const eur = (n: number) => `€${n.toLocaleString("en")}`;
const reportRoute = (c: Ctx) => (c.reportVia ? `through the ${c.reportVia}, which forwards them to ${c.fiu}` : `to ${c.fiu}`);

// ---------------------------------------------------------------------------
// Questions shared by several modules
// ---------------------------------------------------------------------------

const quizBase = (c: Ctx): QuizQ[] => [
  { id: "q-cash", q: `A client wants to pay ${eur(c.cashCap + 2000)} in cash. What do you do?`, options: ["Accept it if they show ID", `Refuse: cash of ${eur(c.cashCap)} or more isn't allowed`, "Split it into two receipts"], answer: 1, why: `The cash limit in your country is ${eur(c.cashCap)}, and splitting a payment doesn't get round it.` },
  { id: "q-linked", q: `A buyer pays ${eur(Math.round(c.cashCap * 0.6))} in cash today and the same again next week for the same purchase. What is it?`, options: ["Two separate payments, both fine", `One payment of ${eur(Math.round(c.cashCap * 1.2))}: above the limit`, "Fine if the client signs a declaration"], answer: 1, why: "Payments that belong together count as one. Splitting a payment to stay under a limit is itself a warning sign." },
  { id: "q-tip", q: "You reported a client to the Compliance Officer. The client asks if anything is wrong. You…", options: ["Explain that a report was made", "Say nothing about the report and continue as normal", "Ask the client to explain the payment"], answer: 1, why: "Telling anyone about a report is tipping-off, which is a crime. Stay neutral and tell the Compliance Officer about the call." },
  { id: "q-who", q: "Who decides whether a suspicion is reported to the FIU?", options: ["You", `The Compliance Officer (${c.coName})`, "The client"], answer: 1, why: "Your job is to notice and report inside the firm. The Compliance Officer decides on the report to the FIU." },
  { id: "q-proof", q: "Do you need proof before reporting a suspicion to the Compliance Officer?", options: ["Yes, clear proof", "No, a reasonable doubt is enough"], answer: 1, why: "A suspicion is enough. Investigating on your own could tip the client off." },
  { id: "q-keep", q: "How long do you keep client records after the relationship ends?", options: ["1 year", `${c.retentionYears} years`, "Until the client asks to delete them"], answer: 1, why: `Records are kept for ${c.retentionYears} years after the relationship ends, unless the authorities ask for longer.` },
  { id: "q-bo", q: "A company is owned 30% by Maria, 30% by Tom and 40% by a holding company owned fully by Lea. Who are the beneficial owners?", options: ["Only Lea, the biggest owner", "Maria and Tom only", "Maria, Tom and Lea"], answer: 2, why: "Everyone with 25% or more, directly or through other companies, is a beneficial owner. Lea owns 40% through her holding company." },
  { id: "q-pep", q: "A new client is a former minister's spouse. What applies?", options: ["Nothing special", "Enhanced checks and management approval", "You must refuse the client"], answer: 1, why: "Family members of politically exposed persons are treated the same way: more checks, not a refusal." },
  { id: "q-sanc", q: "A company is 55% owned by a person on the EU sanctions list. The company itself isn't listed. Can you work for it?", options: ["Yes, the company isn't listed", "No: it is treated as sanctioned", "Yes, with management approval"], answer: 1, why: "Sanctions also cover companies owned more than 50% by a listed person." },
  { id: "q-match", q: "Screening shows a possible match: same name, but a different date of birth and nationality. What do you do?", options: ["Refuse the client", "Record 'not the same person' with the reason", "Ignore it; the app will clear it"], answer: 1, why: "A person reviews each possible match and records the reason for the decision." },
  { id: "q-purpose", q: "A client won't say why they want to buy through a newly formed company. What do you do?", options: ["Go ahead: it's their business", "Ask, record the answer, and tell the Compliance Officer if it doesn't make sense", "Refuse without asking"], answer: 1, why: "Understanding the purpose is part of every client check. An answer that doesn't make sense is a reason to tell the Compliance Officer." },
  { id: "q-incomplete", q: "You can't complete the checks on a new client. What happens?", options: ["Start the work and finish the checks later", "Don't take them on, and consider reporting a suspicion", "Ask a colleague to accept them instead"], answer: 1, why: "A client whose checks can't be completed isn't taken on, and the reason they can't be completed may itself be suspicious." },
  { id: "q-data", q: "Can you use copies of clients' identity documents for marketing?", options: ["Yes", "No, only for these checks"], answer: 1, why: "Client data collected for anti-money laundering checks may only be used for those checks." },
];
const pick = (c: Ctx, ids: string[]) => quizBase(c).filter((q) => ids.includes(q.id));

// ---------------------------------------------------------------------------
// AML essentials (everyone who works with clients)
// ---------------------------------------------------------------------------

const essentials = (c: Ctx): Section[] => [
  {
    title: "What money laundering is",
    blocks: [
      { type: "text", body: "Money laundering is making money from crime look like it came from an honest source. Criminals who sell drugs, commit fraud or evade tax end up with money they can't spend openly. They need to move it into the legitimate economy, and they often use ordinary businesses, like ours, to do it." },
      { type: "flow", title: "The three stages of laundering", steps: [
        { title: "Placement", text: "Dirty money first enters the system: cash paid into accounts, used to buy goods, or spread over many small payments.", icon: "cash" },
        { title: "Layering", text: "The money is moved again and again (between accounts, companies and countries) so the trail back to the crime is hard to follow.", icon: "shuffle" },
        { title: "Integration", text: "The money comes back looking clean: as property, a business, a car, a loan repayment or 'consulting fees'.", icon: "building" },
      ] },
      { type: "text", body: "Terrorist financing works the other way round: the money may be clean (salaries, donations), but it is used to fund violence. Amounts are often small, so the warning signs are about who is involved and where the money goes, not how much it is." },
      { type: "example", title: "How it looks in practice", body: "A buyer wants to purchase an apartment for €400,000. The money arrives from three different companies abroad, none of which is linked to the buyer on paper. The buyer says a friend is 'helping out'.", lesson: "Each step on its own may look harmless. Together, they are suspicious and hide where the money came from." },
      { type: "text", body: `From 10 July 2027 the same EU anti-money laundering rules apply directly to ${c.firmName} and every similar firm in the EU. Breaches can lead to fines for the firm and for its managers.` },
      { type: "key", body: "Criminals need people like us because we make their money look legitimate. Our checks make that hard." },
    ],
  },
  {
    title: "Know your client",
    blocks: [
      { type: "text", body: "Before we work for a client we need to know who they really are, who stands behind them and what they want from us. These checks are called client due diligence. If we know our client, it is much harder to utilise our services for illicit activities." },
      { type: "flow", title: "The client check, step by step", steps: [
        { title: "Identify", text: "Write down who the client is: name, date of birth, address, or company details.", icon: "user-check", who: "You, or the client via the secure link" },
        { title: "Verify", text: "Confirm it with a reliable source: an identity document, a video identity check or the company register.", icon: "search", who: "The client's video check, or you" },
        { title: "Find the owners", text: "For a company or trust: who owns or controls it in the end?", icon: "users", who: "You" },
        { title: "Understand the purpose", text: "What do they want from us, and does it make sense for them?", icon: "message", who: "You" },
        { title: "Screen", text: "Check the client and owners against sanctions and politically exposed person lists.", icon: "shield", who: "AMLSync App, automatically" },
        { title: "Decide", text: "Set the risk level and accept, or refuse, the client.", icon: "scale", who: "You" },
      ] },
      { type: "bars", title: "Who counts as an owner (beneficial owner)?", threshold: 25, thresholdLabel: "25%", items: [
        { label: "Anna", value: 40, note: "Owner: holds 25% or more" },
        { label: "Ben", value: 30, note: "Owner: holds 25% or more" },
        { label: "Carla", value: 20, note: "Not an owner by shares, unless she controls the company another way" },
        { label: "Daniel", value: 10, note: "Not an owner by shares" },
      ] },
      { type: "text", body: "A person who owns 25% or more of a company, directly or through other companies, is a beneficial owner. So is anyone who controls it in another way, for example by appointing the directors. If you can't find anyone, the senior managers are recorded instead, and you write down why." },
      { type: "key", body: "A client can't be accepted while any check is still open." },
    ],
  },
  {
    title: "Risk and politically exposed persons",
    blocks: [
      { type: "text", body: "We don't treat every client the same way: we spend more effort where the risk is higher. AMLSync App suggests a risk level from the answers you give; the person deciding can raise it, and must explain why if they lower it." },
      { type: "levels", title: "Risk levels and what they mean", items: [
        { label: "Low risk", tone: "green", text: "Simplified checks: confirm identity, record why the risk is low, and lighter monitoring." },
        { label: "Medium risk", tone: "amber", text: "Standard checks: confirm identity and owners, understand the purpose, and regular monitoring." },
        { label: "High risk", tone: "red", text: "Enhanced checks: proof of where the money and wealth come from, management approval and closer monitoring." },
      ] },
      { type: "cards", title: "Things that raise the risk", items: [
        { title: "Politically exposed persons", text: "People with important public functions, and their families.", icon: "landmark" },
        { title: "High-risk countries", text: "Links with countries on the EU high-risk list or under sanctions.", icon: "globe" },
        { title: "Complex structures", text: "Chains of companies or trusts with no clear business reason.", icon: "building" },
        { title: "Cash", text: "Large or repeated cash payments.", icon: "cash" },
        { title: "Unusual deals", text: "Prices far from market value, or a rush with no explanation.", icon: "alert" },
        { title: "Remote clients", text: "Clients we never meet, where identity is harder to confirm.", icon: "eye" },
      ] },
      { type: "text", body: "Politically exposed persons (PEPs) hold, or held in the last 12 months, an important public function: heads of state and ministers, members of parliament, judges of high courts, ambassadors, central bank boards, senior military officers and board members of state-owned companies. Their spouses, children, parents and close business partners are treated the same way. Being a PEP isn't wrong, but the position brings a higher risk of bribery and corruption." },
      { type: "list", title: "What to do with a PEP", items: [
        "Get management approval before accepting them as a client.",
        "Find out where their wealth and the money for this deal come from.",
        "Monitor the relationship more closely, also for at least 12 months after they leave office.",
      ] },
      { type: "key", body: "Higher risk, or a PEP, doesn't mean 'no'. It means 'check more, and get approval'." },
    ],
  },
  {
    title: "Cash limits",
    blocks: [
      { type: "text", body: `Cash leaves no trail, which is why criminals like it. In your country a business may not accept ${eur(c.cashCap)} or more in cash for one deal. Several smaller payments that belong together count as one payment.` },
      { type: "scale", title: "Cash in one deal (or linked payments)", max: Math.round(c.cashCap * 1.25), unit: "€", marks: [
        ...(c.cashCap > 3000 ? [{ value: 3000, label: "Dealers in goods: identify and verify the buyer", tone: "amber" as const }] : []),
        { value: c.cashCap, label: "Never accept this much cash", tone: "red" as const },
      ] },
      { type: "example", title: "Linked payments", body: `A buyer pays ${eur(Math.round(c.cashCap * 0.4))} in cash on Monday, the same on Wednesday and ${eur(Math.round(c.cashCap * 0.3))} on Friday, for the same purchase.`, lesson: `That is ${eur(Math.round(c.cashCap * 1.1))} in cash for one deal: above the limit. Splitting a payment to stay under a limit is itself a warning sign.` },
      { type: "key", body: `Never accept ${eur(c.cashCap)} or more in cash, however it is split.` },
    ],
  },
  {
    title: "Spotting and reporting a suspicion",
    blocks: [
      { type: "text", body: "You don't need proof, and you don't need to know which crime it might be. A suspicion is enough: something that doesn't make sense for this client and could involve money from crime or terrorist financing. Deciding whether a crime happened is for the Compliance Officer and the authorities. Your job is to notice and to report." },
      { type: "levels", title: "From 'normal' to 'report it'", items: [
        { label: "Makes sense", tone: "green", text: "The deal fits what you know about the client. Carry on." },
        { label: "Unusual", tone: "amber", text: "Something doesn't fit. Ask normal business questions and write down the answer." },
        { label: "Suspicious", tone: "red", text: "The answers don't explain it, or the client avoids them. Report it." },
      ] },
      { type: "cards", title: "Common warning signs", items: [
        { title: "Unclear source of money", text: "The client won't, or can't, say where the money comes from.", icon: "search" },
        { title: "Cash, or split payments", text: "Cash, or amounts split to stay under a limit.", icon: "split" },
        { title: "Someone else pays", text: "Money comes from a third party with no clear link to the client.", icon: "users" },
        { title: "High-risk countries", text: "Money from or to countries with weak controls or sanctions.", icon: "globe" },
        { title: "Rush, or no interest in price", text: "Speed matters more than the deal itself.", icon: "clock" },
        { title: "Documents that look false", text: "Edited, inconsistent or unusually hard to obtain.", icon: "file" },
      ] },
      { type: "flow", title: "What to do", steps: [
        { title: "Stop", text: "Don't go ahead with the deal if you can avoid it.", icon: "hand" },
        { title: "Report", text: "Use 'Report a suspicion' on the client, case or payment in AMLSync App.", icon: "file" },
        { title: "Describe", text: "Write what you saw, when, and why it worries you. Facts, not guesses.", icon: "message" },
        { title: "Compliance Officer decides", text: `${c.coName} reviews it and decides whether to report it ${reportRoute(c)}.`, icon: "user-check" },
        { title: "Wait for instructions", text: "The deal goes ahead only when you're told it may.", icon: "clock" },
      ] },
      { type: "dodont", do: ["Report straight away, even without proof", "Keep your note factual", "Behave normally with the client", "Keep everything confidential"], dont: ["Investigate or collect evidence yourself", "Confront or question the client about the suspicion", "Tell the client, or anyone else, about the report", "Delete or change any records"] },
      { type: "text", body: "Reporting in good faith is protected: you can't be held liable for it, even if it turns out to be nothing. Not reporting a suspicion you had can be an offence." },
      { type: "key", body: "Stop, report, stay quiet." },
    ],
  },
  {
    title: "Sanctions",
    blocks: [
      { type: "text", body: "Sanctions are bans on dealing with certain people, companies and countries. EU and UN sanctions forbid making money, assets or services available to listed people and companies. The ban also covers companies they own or control: more than 50% ownership is enough, even if the company itself isn't on any list. Breaching sanctions is a criminal offence." },
      { type: "bars", title: "Is a company caught by sanctions?", threshold: 50, thresholdLabel: "more than 50%", items: [
        { label: "Listed person owns 60%", value: 60, note: "Caught: treat the company as sanctioned" },
        { label: "Listed person owns 51%", value: 51, note: "Caught" },
        { label: "Listed person owns 30%", value: 30, note: "Not caught by ownership; check whether they control it another way" },
      ] },
      { type: "text", body: "AMLSync App screens every client and owner when they're added and again every day. When a possible match appears, a person must review it: the app can't tell whether two people with the same name are the same person." },
      { type: "flow", title: "Reviewing a possible match", steps: [
        { title: "Compare", text: "Date of birth, nationality, address, photo and other details.", icon: "search" },
        { title: "Not the same person", text: "Record 'not the same person' with the reason, e.g. 'different date of birth'.", icon: "user-check" },
        { title: "Confirmed match", text: "Stop at once. Don't pay, deliver or transfer anything.", icon: "ban" },
        { title: "Freeze and inform", text: "The Compliance Officer freezes what we hold and informs the sanctions authority.", icon: "landmark" },
      ] },
      { type: "key", body: "A confirmed sanctions match means stop, freeze and inform. No exceptions, no 'finishing the deal first'." },
    ],
  },
  {
    title: "Client data, tipping-off and records",
    blocks: [
      { type: "dodont", do: ["Use client data only for these checks", "Share it only with colleagues who need it", "Tell the Compliance Officer at once if files are lost or sent to the wrong person"], dont: ["Use identity copies for marketing or anything else", "Tell a client, or anyone outside the firm, that a suspicion was raised or reported", "Keep copies on personal devices or email"] },
      { type: "timeline", title: "How long we keep records", items: [
        { when: "During the relationship", text: "Every check, document, decision and report is kept in AMLSync App." },
        { when: "Relationship ends", text: `The ${c.retentionYears}-year retention period starts.` },
        { when: `${c.retentionYears} years later`, text: "Records are deleted, unless the authorities ask us to keep them longer." },
      ] },
      { type: "terms", items: [
        { term: "Compliance Officer", meaning: `The person in our firm responsible for anti-money laundering checks and for reports to the authorities. For us: ${c.coName}.` },
        { term: "FIU", meaning: `Financial Intelligence Unit: the national authority that receives reports of suspicious activity. In your country: ${c.fiu}.` },
        { term: "Tipping-off", meaning: "Telling a client, or anyone outside the reporting chain, that a report has been or may be made. It is a crime because it lets criminals hide money or evidence." },
      ] },
      { type: "key", body: "Client data is for these checks only, and reports are never discussed outside the reporting chain." },
    ],
  },
];

// ---------------------------------------------------------------------------
// Sector modules (one per person, from the firm's profession)
// ---------------------------------------------------------------------------

interface Variant {
  label: string; profs: Profession[];
  when: { title: string; text: string; icon: LessonIcon }[];
  signs: { title: string; text: string; icon: LessonIcon }[];
  extra?: LessonBlock[];
  example: { title: string; body: string; lesson: string };
  scenario: { q: string; a: string };
  quiz: QuizQ[];
}

const VARIANTS: Record<string, Variant> = {
  estate: {
    label: "estate agents", profs: ["estate-agent"],
    when: [
      { title: "Sales: both sides", text: "Check the buyer and the seller, and the owners behind any company.", icon: "home" },
      { title: "Lettings with high rents", text: "Check landlord and tenant when the monthly rent is €10,000 or more.", icon: "receipt" },
    ],
    extra: [{ type: "timeline", title: "When the checks happen", items: [
      { when: "First contact", text: "Identify the parties early." },
      { when: "Offer accepted", text: "Verify identity and owners; understand where the money comes from." },
      { when: "Before money or keys change hands", text: "All checks must be complete." },
    ] }],
    signs: [
      { title: "Cash or third-party payments", text: "The deposit or price is paid by someone else, or in cash.", icon: "cash" },
      { title: "No interest in price or viewing", text: "The buyer doesn't negotiate or inspect the property.", icon: "eye" },
      { title: "Quick resales", text: "A property bought and sold again soon at a very different price.", icon: "clock" },
      { title: "Hidden owners", text: "A purchase through companies or trusts with unclear owners.", icon: "building" },
    ],
    example: { title: "A quick resale", body: "A company buys a house for €300,000 and asks you to sell it four months later for €520,000, with no renovation.", lesson: "A big unexplained jump in price can be used to move money between people. Ask what changed, and report if the answer doesn't explain it." },
    scenario: { q: "A buyer offers the full asking price without a viewing and wants to pay the deposit from a company abroad. What do you do?", a: "Find out who owns the company and why it pays. If it isn't clearly explained, pause and report it to the Compliance Officer." },
    quiz: [
      { id: "q-est1", q: "In a property sale, who does the estate agent check?", options: ["Only the buyer", "Only the client who pays the commission", "Both the buyer and the seller"], answer: 2, why: "Estate agents check both parties to the sale." },
      { id: "q-est2", q: "When must the checks be complete?", options: ["Before money or the property changes hands", "Within a month after the sale", "Only if the price is over €1 million"], answer: 0, why: "Verify after the offer is accepted and before money or the property changes hands." },
      { id: "q-est3", q: "A letting has a monthly rent of €12,000. Are checks needed?", options: ["No, lettings are never covered", "Yes, for rents of €10,000 a month or more", "Only for the tenant"], answer: 1, why: "Lettings with a monthly rent of €10,000 or more are covered, for both landlord and tenant." },
    ],
  },
  accountants: {
    label: "accountants and tax advisers", profs: ["accountant", "auditor", "tax-adviser"],
    when: [
      { title: "Every client", text: "Accountants, auditors and tax advisers are covered for all their clients, not only for certain deals.", icon: "briefcase" },
      { title: "All the time", text: "You see a client's finances from the inside, often for years, so you notice when something changes.", icon: "eye" },
    ],
    signs: [
      { title: "Income that doesn't fit", text: "Turnover far above what the business could earn.", icon: "receipt" },
      { title: "Unexplained money in", text: "Loans or capital from unknown sources.", icon: "cash" },
      { title: "Owner and director changes", text: "Frequent changes with no business reason.", icon: "users" },
      { title: "Services that don't seem real", text: "Invoices for 'consulting' with no visible work.", icon: "file" },
      { title: "Backdating", text: "A client asks you to backdate documents.", icon: "clock" },
      { title: "Moving money for the client", text: "Requests to pay or receive money through you.", icon: "shuffle" },
    ],
    extra: [{ type: "text", body: "Professional secrecy gives tax advisers and auditors an exemption from reporting only where national law provides one, and only for certain information. It never covers helping a client launder money. When in doubt, ask the Compliance Officer." }],
    example: { title: "A 'loan' from abroad", body: "A small shop records a €200,000 loan from an offshore company. There's no loan agreement and no interest is paid.", lesson: "Ask for the agreement and the reason. If the answer doesn't explain it, report to the Compliance Officer." },
    scenario: { q: "A client asks you to date an invoice to last year 'for tax reasons'. What do you do?", a: "Refuse, record the request, and tell the Compliance Officer: backdating documents is a warning sign." },
    quiz: [
      { id: "q-acc1", q: "For which clients are accountants covered by these rules?", options: ["Only clients with cash businesses", "All clients", "Only new clients"], answer: 1, why: "Accountants, auditors and tax advisers are covered for all their clients." },
      { id: "q-acc2", q: "A client records large 'consulting' invoices with no visible work. What is this?", options: ["Normal tax planning", "A warning sign to ask about, and report if not explained", "Nothing to do with money laundering"], answer: 1, why: "Invoices for services that don't seem real can be used to move money." },
      { id: "q-acc3", q: "You're unsure whether professional secrecy lets you stay silent. What do you do?", options: ["Stay silent to be safe", "Ask the Compliance Officer", "Ask the client"], answer: 1, why: "The exemption is narrow. The Compliance Officer decides." },
    ],
  },
  legal: {
    label: "lawyers and company service providers", profs: ["advocate", "notary", "tcsp", "bailiff"],
    when: [
      { title: "Property and companies", text: "Buying or selling property or businesses for a client.", icon: "home" },
      { title: "Client money", text: "Handling client money, securities or other assets.", icon: "cash" },
      { title: "Accounts", text: "Opening or managing bank, savings or securities accounts.", icon: "landmark" },
      { title: "Structures", text: "Setting up or running companies, trusts or similar structures.", icon: "building" },
    ],
    extra: [{ type: "levels", title: "Report or not?", items: [
      { label: "Defending a client", tone: "green", text: "Information from defending a client in proceedings is not reported." },
      { label: "Legal advice", tone: "amber", text: "Advice on a client's legal position isn't reported, unless you know the client wants the advice for laundering." },
      { label: "Transactions", tone: "red", text: "Everything else follows the normal rules: report suspicions." },
    ] }],
    signs: [
      { title: "Nominee directors", text: "A company set up with nominee directors for no clear reason.", icon: "users" },
      { title: "Client account misuse", text: "Money paid into your client account and quickly asked back, with no legal work behind it.", icon: "shuffle" },
      { title: "Structures across countries", text: "Complex structures across several countries without a business reason.", icon: "globe" },
      { title: "Splitting deals", text: "Instructions to split deals to stay under thresholds.", icon: "split" },
    ],
    example: { title: "Money back, please", body: "A new client pays €80,000 into your client account for a company purchase, then cancels a week later and asks for the money to be sent to a different company.", lesson: "This can turn dirty money into a clean-looking payment from a law firm. Don't send it to a third party; report it." },
    scenario: { q: "A client asks you to set up three companies with nominee directors and won't say what they're for. What do you do?", a: "Don't go ahead until the purpose is clear. If it stays unexplained, report it to the Compliance Officer." },
    quiz: [
      { id: "q-leg1", q: "Which of these is covered by the rules?", options: ["Defending a client in court", "Setting up a company for a client", "Explaining the law to a client"], answer: 1, why: "Setting up or running companies and similar structures is covered work." },
      { id: "q-leg2", q: "A client asks to pass €80,000 through your client account, with no legal work behind it. What is this?", options: ["Normal practice", "A warning sign: refuse and report", "Fine if the client is known"], answer: 1, why: "The client account should only hold money linked to legal work." },
      { id: "q-leg3", q: "Does legal privilege cover advice you know the client wants for laundering?", options: ["Yes, all advice is privileged", "No"], answer: 1, why: "Privilege never covers advice the client wants for money laundering." },
    ],
  },
  dealers: {
    label: "car and high-value goods dealers", profs: ["hvg-trader", "art-trader"],
    when: [
      { title: "Cash buyers", text: "Identify and verify every buyer paying €3,000 or more in cash, including linked payments.", icon: "user-check" },
      { title: "Suppliers", text: "Check where your goods come from, not only who buys them.", icon: "briefcase" },
      { title: "Cars", text: "Sales of €250,000 or more are reported to the FIU.", icon: "car" },
      { title: "Boats and aircraft", text: "Sales of €7.5 million or more are reported to the FIU.", icon: "ship" },
    ],
    signs: [
      { title: "Cash just under the limit", text: "A buyer pays in cash just under the limit, several times.", icon: "split" },
      { title: "Export to sanctioned areas", text: "Goods to be exported to a country near Russia or Belarus, or another sanctioned area.", icon: "globe" },
      { title: "Third parties", text: "Someone else pays, or collects the goods.", icon: "users" },
      { title: "Buy and return", text: "Goods bought and quickly returned for a refund to another account.", icon: "shuffle" },
    ],
    example: { title: "The car that travels on", body: "A buyer pays for a €90,000 car in two bank transfers from different people and asks for it to be delivered to a port for export to a country bordering Russia.", lesson: "Third-party payments and exports to countries used to get round sanctions are two warning signs together. Pause and report." },
    scenario: { q: "A customer buys a car and returns it the next day, asking for the refund to a different person's account. What do you do?", a: "Refund only to the account that paid, and report it to the Compliance Officer." },
    quiz: [
      { id: "q-dea1", q: "A buyer pays €3,500 in cash for a watch. What must you do?", options: ["Nothing, it's a small amount", "Identify and verify the buyer", "Refuse any cash"], answer: 1, why: "Dealers identify and verify every buyer paying €3,000 or more in cash." },
      { id: "q-dea2", q: "Do you need to check your suppliers?", options: ["Yes", "No, only buyers"], answer: 0, why: "Dealers check their suppliers too, not only their buyers." },
      { id: "q-dea3", q: "A car sale is for €260,000. What else applies?", options: ["Nothing", "It is reported to the FIU", "The buyer must pay in cash"], answer: 1, why: "Car sales of €250,000 or more are reported to the FIU." },
    ],
  },
  metals: {
    label: "precious metals and stones dealers", profs: ["precious-metals"],
    when: [
      { title: "Cash buyers", text: "Identify and verify every buyer paying €3,000 or more in cash, including linked payments.", icon: "user-check" },
      { title: "Suppliers and origin", text: "Check where gold, diamonds and stones come from.", icon: "gem" },
    ],
    signs: [
      { title: "Large cash purchases", text: "Gold or diamonds bought with large amounts of cash.", icon: "cash" },
      { title: "No interest in price or quality", text: "The buyer doesn't care what they pay or what they get.", icon: "eye" },
      { title: "High-risk destinations", text: "Goods to be shipped to a high-risk or sanctioned country.", icon: "globe" },
      { title: "Unclear origin", text: "Sellers who can't show where the goods came from.", icon: "search" },
    ],
    example: { title: "Gold bars, again and again", body: "A customer buys a gold bar for €2,800 in cash every few days, always just under the identification amount.", lesson: "Linked purchases count together. Identify the customer, and report the pattern." },
    scenario: { q: "A seller offers uncut diamonds at a low price but has no papers showing where they came from. What do you do?", a: "Don't buy until the origin is shown. If they can't explain it, report it to the Compliance Officer." },
    quiz: [
      { id: "q-met1", q: "A customer buys gold for €2,800 in cash three times in one week. What applies?", options: ["Nothing, each purchase is small", "Linked purchases count together: identify the customer", "Refuse to sell gold"], answer: 1, why: "Linked payments count as one, so the customer must be identified." },
      { id: "q-met2", q: "Do you need to know where the goods you buy came from?", options: ["Yes", "No"], answer: 0, why: "Dealers check their suppliers and the origin of goods." },
      { id: "q-met3", q: "A buyer doesn't care about price or quality. What is this?", options: ["A good customer", "A warning sign"], answer: 1, why: "Lack of interest in price or quality suggests the purchase is about moving money." },
    ],
  },
  general: {
    label: "your business", profs: [],
    when: [
      { title: "New clients", text: "Check every new client before you start work.", icon: "user-check" },
      { title: "Ongoing work", text: "Keep watching: what clients ask for should keep making sense.", icon: "eye" },
    ],
    signs: [
      { title: "Avoids questions", text: "A client avoids giving information about themselves or the money.", icon: "message" },
      { title: "Payments that don't fit", text: "Payments that don't make sense for the client's business.", icon: "receipt" },
      { title: "Pressure", text: "Pressure to act quickly or to skip checks.", icon: "clock" },
      { title: "Someone else pays", text: "A third party pays with no clear link to the client.", icon: "users" },
    ],
    example: { title: "In a hurry", body: "A new client wants you to start today, offers to pay double and says the identity documents will follow 'next week'.", lesson: "Pressure to skip checks is a warning sign in itself. No work starts until the checks are complete." },
    scenario: { q: "A client offers a bonus if you finish the job before the checks are done. What do you do?", a: "Say no: work only starts after the checks. Tell the Compliance Officer about the offer." },
    quiz: [
      { id: "q-gen1", q: "A client pressures you to skip checks. What is this?", options: ["Normal impatience", "A warning sign"], answer: 1, why: "Pressure to skip checks is a warning sign." },
      { id: "q-gen2", q: "Can work start before the client checks are complete?", options: ["Yes, if the client is in a hurry", "No"], answer: 1, why: "No client is accepted while any check is still open." },
      { id: "q-gen3", q: "A third party with no link to the client pays the invoice. What do you do?", options: ["Accept it", "Ask why, and report if it isn't explained"], answer: 1, why: "Third-party payments are a common way to hide where money comes from." },
    ],
  },
};
export const variantFor = (p: Profession) => Object.entries(VARIANTS).find(([, v]) => v.profs.includes(p))?.[0] ?? "general";

/** The last lesson of AML essentials: what's different in the firm's sector. */
const sectorLesson = (c: Ctx): Section => {
  const d = VARIANTS[c.sector] ?? VARIANTS.general;
  return { title: c.sector === "general" || !VARIANTS[c.sector] ? "In your business" : `For ${d.label}`, blocks: [
    { type: "cards", title: "When the rules apply", items: d.when },
    ...(d.extra ?? []),
    { type: "cards", title: "Warning signs you'll see", items: d.signs },
    { type: "example", ...d.example },
    { type: "key", body: `If something doesn't add up, pause and use 'Report a suspicion'. ${c.coName} takes it from there.` },
  ] };
};

// ---------------------------------------------------------------------------
// The catalogue
// ---------------------------------------------------------------------------

export const MODULES: ModuleDef[] = [
  { key: "essentials", title: "AML essentials", lengthMin: 35, version: 3, retrainFrom: 1, ask: 8,
    summary: "What everyone in the firm needs to know: how money-laundering works, client checks, risk-scoring and PEPs, cash, reporting a suspicion, sanctions, client data, and what's different for your sector.",
    sections: (c) => [...essentials(c), sectorLesson(c)],
    scenario: (c) => ({ q: `A buyer wants to pay ${eur(c.cashCap + 7000)} in cash and says it's 'savings from abroad'. What do you do?`, a: `Refuse the cash: the limit in your country is ${eur(c.cashCap)}. Ask for a bank transfer, and report it to ${c.coName} if the explanation doesn't make sense.` }),
    quiz: (c) => [...quizBase(c), ...(VARIANTS[c.sector] ?? VARIANTS.general).quiz] },
  { key: "our_program", title: "Our firm's AML Program", lengthMin: 5, version: 1, ask: 5, // effective version = the approved AML Program version
    summary: "How we do things at our firm: who's who, our risk level and our rules for taking on clients.",
    sections: (c) => [
      { title: "How we do things here", blocks: [
        { type: "cards", items: [
          { title: "Compliance Officer", text: `${c.coName}. Raise any doubt about a client or payment with them through 'Report a suspicion'.`, icon: "user-check" },
          { title: "Our risk level", text: `Our Business Risk Assessment rates ${c.firmName} as ${c.firmRisk} risk. That decides how strict our client checks are.`, icon: "scale" },
        ] },
        { type: "list", title: "Our rules for taking on clients", items: ["No client is accepted until identity, owners, purpose and screening are complete.", "High-risk and PEP clients need management approval.", "Every decision is recorded with a reason in AMLSync App.", "High-risk clients are reviewed every year, others every few years; the app reminds you."] },
        { type: "key", body: "Our AML Program is how we put the rules into practice. When it changes in a way that affects your work, you'll be asked to take this short module again." },
      ] },
    ],
    scenario: (c) => ({ q: "A long-standing client suddenly asks you to receive money for a third party. What does our program say?", a: `Treat it as a possible warning sign: ask why, record the answer, and tell ${c.coName} if it doesn't make sense.` }),
    quiz: (c) => [...pick(c, ["q-who", "q-bo", "q-pep"]),
      { id: "q-prog1", q: "Can you start work for a client while checks are still open?", options: ["Yes", "No"], answer: 1, why: "No client is accepted until all checks are complete." },
      { id: "q-prog2", q: `What is ${c.firmName}'s current risk level?`, options: ["Low", "Medium", "High"].includes(c.firmRisk) ? ["Low", "Medium", "High"] : [c.firmRisk, "Unknown"], answer: ["Low", "Medium", "High"].includes(c.firmRisk) ? ["Low", "Medium", "High"].indexOf(c.firmRisk) : 0, why: `Our Business Risk Assessment rates the firm as ${c.firmRisk} risk.` },
      { id: "q-prog3", q: "Which clients need management approval before you accept them as a client?", options: ["High-risk and PEP clients", "Every client", "None"], answer: 0, why: "Our rules: high-risk and PEP clients need management approval." },
      { id: "q-prog4", q: "Where is each decision on a client recorded?", options: ["In AMLSync App, with a reason", "In your own notes", "Nowhere: a verbal OK is enough"], answer: 0, why: "Every decision is recorded with a reason in AMLSync App, so it can be shown to a supervisor." },
      { id: "q-prog5", q: "How often are high-risk clients reviewed?", options: ["Every year", "Only when they ask", "Never"], answer: 0, why: "High-risk clients are reviewed every year." },
      { id: "q-prog6", q: "Our AML Program changes in a way that affects your work. What happens?", options: ["You're asked to take this module again", "Nothing changes for you", "You rewrite the program"], answer: 0, why: "When the program changes in a way that affects your work, this module is assigned again." },
      { id: "q-prog7", q: "A client's request doesn't make sense to you. Who do you tell?", options: [`${c.coName}, through 'Report a suspicion'`, "The client's bank", "Nobody"], answer: 0, why: `Doubts go to the Compliance Officer, ${c.coName}, through 'Report a suspicion'.` },
    ] },
  { key: "co_deep", title: "Compliance Officer essentials", lengthMin: 20, version: 3, retrainFrom: 1, ask: 6,
    summary: "For the Compliance Officer and management: keeping the risk assessment current, deciding on reports and staying ready for inspections.",
    sections: (c) => [
      { title: "Your role", blocks: [
        { type: "cards", items: [
          { title: "Risk assessment", text: "Keep the Business Risk Assessment current and review it at least once a year.", icon: "scale" },
          { title: "Enhanced checks", text: "Decide on high-risk and PEP clients, and record every decision with a reason.", icon: "shield" },
          { title: "Reports", text: `Assess every internal report promptly and report ${reportRoute(c)} when there are grounds.`, icon: "file" },
          { title: "Training", text: "Make sure everyone completes their training on time.", icon: "users" },
        ] },
      ] },
      { title: "Reporting to the FIU", blocks: [
        { type: "flow", steps: [
          { title: "Internal report", text: "A colleague reports a suspicion in AMLSync App.", icon: "message" },
          { title: "Assess", text: "Look at the facts, the client file and the payments.", icon: "search" },
          { title: "Decide and record", text: "Report or not, with your reasons, in the case.", icon: "scale" },
          { title: "Report", text: `File the report ${reportRoute(c)} without delay.`, icon: "landmark" },
          { title: "Answer requests", text: "Answer FIU requests within 5 working days, or sooner if they ask.", icon: "clock" },
        ] },
        { type: "key", body: "Never tell the client, and hold the transaction until you're told it may go ahead." },
      ] },
      { title: "Ready for inspections", blocks: [
        { type: "list", title: "Keep these ready in the Inspection pack", items: ["Business Risk Assessment", "AML Program", "Training records", "Client files with decisions and reasons", "Reports and FIU correspondence"] },
      ] },
    ],
    scenario: (c) => ({ q: "A staff member reports a suspicion. What do you do?", a: `Assess it promptly, record your decision and reasons, and report to ${c.fiu} if there are grounds.` }),
    quiz: (c) => [
      { id: "q-co1", q: "How quickly must you answer an FIU request?", options: ["5 working days, or shorter if the FIU says so", "30 days"], answer: 0, why: "FIU requests are answered within 5 working days unless the FIU sets a shorter deadline." },
      { id: "q-co2", q: "You decide not to report an internal suspicion to the FIU. What must you do?", options: ["Nothing", "Record the decision and your reasons in the case"], answer: 1, why: "Every decision, including a decision not to report, is recorded with reasons for the supervisor." },
      { id: "q-co3", q: "How often is the Business Risk Assessment reviewed?", options: ["At least once a year, and when something important changes", "Only when the supervisor asks"], answer: 0, why: "The risk assessment is kept current: at least yearly, and after important changes." },
      { id: "q-co4", q: "While a report to the FIU is being prepared, the transaction should…", options: ["Go ahead as planned", "Be held until you're told it may go ahead"], answer: 1, why: "A suspicious transaction isn't carried out until it's reported and the FIU has had time to act." },
      { id: "q-co5", q: "Who approves taking on a high-risk or PEP client?", options: ["Any member of staff", "Management"], answer: 1, why: "High-risk and PEP clients need management approval." },
      { id: "q-co6", q: "A colleague's integrity declaration shows a conflict with a client. What do you do?", options: ["Keep them away from that client's work", "Nothing", "Ask the client to choose someone else"], answer: 0, why: "Staff with a conflict of interest don't work on that client." },
      { id: "q-co7", q: "Who must complete AML training?", options: ["Everyone who works with clients, including you", "Only new staff"], answer: 0, why: "All staff, including the Compliance Officer, are trained when they join and at least once a year." },
      { id: "q-co8", q: "A client stopped being a minister 6 months ago. What applies?", options: ["Still treat them as a PEP", "Treat them as a standard client"], answer: 0, why: "A former PEP is still treated as a PEP for at least 12 months after leaving the post, and longer while a risk remains." },
      { id: "q-co9", q: "The firm plans to offer a new service. What should happen first?", options: ["Review the Business Risk Assessment", "Wait for the annual review"], answer: 0, why: "The risk assessment is reviewed before a new service, channel or market starts." },
      { id: "q-co10", q: "What should be ready in the Inspection pack?", options: ["Risk assessment, AML Program, training records, client decisions and reports", "Only invoices and contracts"], answer: 0, why: "A supervisor asks for these first, so keep them complete and current." },
      { id: "q-co11", q: "An existing client turns out to be on a sanctions list. What do you do?", options: ["Make no money, assets or services available, and report it", "Finish the current job first"], answer: 0, why: "Sanctions apply at once: nothing may be made available to a listed person, and the match must be reported." },
      ...pick(c, ["q-tip"]),
    ] },
  { key: "app_basics", title: "Using AMLSync (product onboarding)", lengthMin: 10, version: 2, retrainFrom: 1, legal: false, ask: 5,
    summary: "A quick tour of where things are in AMLSync App.",
    sections: () => [{ title: "Getting around", blocks: [
      { type: "cards", items: [
        { title: "Dashboard", text: "Shows what needs you today.", icon: "eye" },
        { title: "Clients", text: "Add clients and run their checks.", icon: "users" },
        { title: "Report a suspicion", text: "On any client, case or payment. Only the Compliance Officer sees reports.", icon: "file" },
        { title: "My Training", text: "Your training and certificates.", icon: "user-check" },
      ] },
    ] }],
    scenario: () => ({ q: "Where do you see what needs doing today?", a: "On the dashboard, under Needs your attention." }),
    quiz: () => [
      { id: "q-app1", q: "Where do you report a suspicion?", options: ["'Report a suspicion' in the app", "By email to the client"], answer: 0, why: "Reports go through the app so only the Compliance Officer sees them." },
      { id: "q-app2", q: "Where are your due trainings?", options: ["My Training", "Billing"], answer: 0, why: "My Training lists everything assigned to you." },
      { id: "q-app3", q: "Where do you add a client?", options: ["All Clients → Add Client", "Settings"], answer: 0, why: "Clients are added under Clients." },
      { id: "q-app4", q: "Who sees internal reports?", options: ["Only the Compliance Officer", "Everyone"], answer: 0, why: "Reports are confidential to the Compliance Officer." },
      { id: "q-app5", q: "Can you accept a client with open checks?", options: ["No", "Yes"], answer: 0, why: "All checks must be complete first." },
      { id: "q-app6", q: "Where do you see upcoming deadlines?", options: ["Compliance Calendar", "Billing"], answer: 0, why: "The Compliance Calendar lists every deadline." },
      { id: "q-app7", q: "Where do you make your integrity declaration?", options: ["Declarations & Checks", "My Training"], answer: 0, why: "Declarations & Checks holds your declaration." },
      { id: "q-app8", q: "How does a client give you their details?", options: ["Through the secure link the app sends", "By email with copies of their ID"], answer: 0, why: "The secure link keeps client data out of email." },
      { id: "q-app9", q: "Where do you log a payment for a case?", options: ["Transactions → Log Transaction", "Settings"], answer: 0, why: "Payments are logged under Transactions." },
      { id: "q-app10", q: "Where are your firm's AML duties explained?", options: ["My Obligations", "Audit Trail"], answer: 0, why: "My Obligations explains each duty." },
    ] },
];

/** Modules merged into AML essentials (6 and 11 Dec 2026): earlier completions keep their titles in the records. */
export const RETIRED_MODULES: Record<string, string> = {
  sanctions_pep: "Sanctions and politically exposed persons (PEPs)",
  data_tipping: "Data protection and tipping-off",
  // Sector modules became the last lesson of AML essentials on 11 Dec 2026.
  ...Object.fromEntries(Object.entries(VARIANTS).map(([v, d]) => [`suspicious:${v}`, v === "general" ? "AML in your business" : `AML for ${d.label}`])),
};

export const moduleByKey = (key: string) => MODULES.find((m) => m.key === key);
export const moduleTitle = (key: string) => moduleByKey(key)?.title ?? RETIRED_MODULES[key] ?? key;

/** Required set per role (system-defined; firms can only add modules on top). */
export function requiredModules(role: TrainingRole, profession: Profession): string[] {
  void profession; // the sector is a lesson inside AML essentials
  const core = ["essentials", "our_program"];
  if (role === "back_office") return ["our_program"];
  if (role === "compliance_officer" || role === "approver") return [...core, "co_deep"];
  return core;
}

/** Quiz: the module's number of questions (5–8) shuffled from the pool (seeded per attempt so a page reload keeps the same set). */
export function drawQuiz<T extends { id: string }>(pool: T[], seed: number, ask = 8): T[] {
  const a = [...pool];
  let x = seed || 1;
  for (let i = a.length - 1; i > 0; i--) { x = (x * 1103515245 + 12345) % 2147483648; const j = x % (i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a.slice(0, Math.min(ask, a.length));
}
export const PASS_MARK = 80;
export const ATTESTATION = "I have read and understood this training and will follow our AML Program.";
