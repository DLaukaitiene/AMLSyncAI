/**
 * Training catalogue [redesigned 28 Nov 2026] (AMLR Art. 12). Modules are system-defined and versioned;
 * content adapts to the country (Country Pack: FIU, cash limit, record keeping) and the firm's sector.
 * Full course content is still to be written: sections are short placeholders, plus 5+ quiz questions each.
 */
import type { Profession } from "@/lib/country-pack/professions";

export type TrainingRole = "client_facing" | "compliance_officer" | "approver" | "back_office";
export const ROLE_LABEL: Record<TrainingRole, string> = { client_facing: "Works with clients", compliance_officer: "Compliance Officer", approver: "Management (approves)", back_office: "Back office (no client contact)" };

export interface Ctx { country: string; fiu: string; cashCap: number; retentionYears: number; firmName: string; coName: string; firmRisk: string; programVersion: number; reportVia: string | null }
export interface Section { title: string; body: string }
export interface QuizQ { id: string; q: string; options: string[]; answer: number }
export interface ModuleDef {
  key: string; // "suspicious:<variant>" for sector versions
  title: string;
  lengthMin: number;
  version: number;
  legal?: boolean; // false = product onboarding, not legal training
  sections: (c: Ctx) => Section[];
  scenario: (c: Ctx) => { q: string; a: string };
  quiz: (c: Ctx) => QuizQ[];
}

const eur = (n: number) => `€${n.toLocaleString("en")}`;

const VARIANTS: Record<string, { label: string; flags: string[]; profs: Profession[] }> = {
  estate: { label: "estate agents", profs: ["estate-agent"], flags: ["A buyer pays a large share in cash or from an unknown third party", "A property is resold quickly at a very different price", "The buyer is a company with no clear owner"] },
  accountants: { label: "accountants and tax advisers", profs: ["accountant", "auditor", "tax-adviser"], flags: ["Invoices that don't match the client's real business", "Money moving through the client's accounts with no business reason", "A client asks you to backdate documents"] },
  legal: { label: "lawyers and company service providers", profs: ["advocate", "notary", "tcsp", "bailiff"], flags: ["A client wants a company set up with nominee directors for no clear reason", "Funds paid into your client account and quickly asked back", "Complex structures across several countries"] },
  dealers: { label: "car and high-value goods dealers", profs: ["hvg-trader", "art-trader"], flags: ["A buyer wants to pay in cash just under the limit, several times", "A buyer wants the car exported to a country near Russia or Belarus", "A third party pays for the goods"] },
  metals: { label: "precious metals and stones dealers", profs: ["precious-metals"], flags: ["Large cash purchases of gold or diamonds", "A buyer isn't interested in price or quality", "Goods to be shipped to a high-risk country"] },
  general: { label: "your business", profs: [], flags: ["A client avoids giving information about themselves or the money", "Payments that don't make sense for the client's business", "Pressure to act quickly or skip checks"] },
};
export const variantFor = (p: Profession) => Object.entries(VARIANTS).find(([, v]) => v.profs.includes(p))?.[0] ?? "general";

const quizBase = (c: Ctx): QuizQ[] => [
  { id: "q-cash", q: `A client wants to pay ${eur(c.cashCap + 2000)} in cash. What do you do?`, options: ["Accept it if they show ID", `Refuse: cash above ${eur(c.cashCap)} isn't allowed`, "Split it into two receipts"], answer: 1 },
  { id: "q-tip", q: "You reported a client to the Compliance Officer. The client asks if anything is wrong. You…", options: ["Explain that a report was made", "Say nothing about the report and continue as normal", "Ask the client to explain the payment"], answer: 1 },
  { id: "q-who", q: "Who decides whether a suspicion is reported to the FIU?", options: ["You", `The Compliance Officer (${c.coName})`, "The client"], answer: 1 },
  { id: "q-keep", q: "How long do you keep client records after the relationship ends?", options: ["1 year", `${c.retentionYears} years`, "Until the client asks to delete them"], answer: 1 },
  { id: "q-bo", q: "Before working for a company, you must know…", options: ["Only the company name", "Who really owns or controls it", "Its bank balance"], answer: 1 },
  { id: "q-pep", q: "A new client is a former minister's spouse. What applies?", options: ["Nothing special", "Enhanced checks and management approval", "You must refuse the client"], answer: 1 },
];

export const MODULES: ModuleDef[] = [
  { key: "essentials", title: "AML essentials under the EU AML Regulation", lengthMin: 30, version: 1,
    sections: (c) => [
      { title: "Why it matters", body: `From 10 July 2027 the EU AML Regulation applies directly to ${c.firmName}. Breaches can lead to fines for the firm and its managers.` },
      { title: "Know your client", body: "Before working for a client, identify and verify them and the people who own or control them, understand the purpose of the work and screen everyone against sanctions lists." },
      { title: "Higher risk", body: "Politically exposed persons, high-risk countries, complex structures and unusual payments need enhanced checks and management approval." },
      { title: "Cash", body: `Never accept cash above ${eur(c.cashCap)} in ${c.country}, including linked payments that add up past it.` },
    ],
    scenario: (c) => ({ q: `A buyer wants to pay ${eur(c.cashCap + 7000)} in cash. What do you do?`, a: `Refuse the cash: the limit in ${c.country} is ${eur(c.cashCap)}. Ask for a bank transfer, and tell the Compliance Officer if it seems suspicious.` }),
    quiz: quizBase },
  ...Object.entries(VARIANTS).map(([v, d]): ModuleDef => ({
    key: `suspicious:${v}`, title: `Spotting and reporting suspicious activity (${d.label})`, lengthMin: 20, version: 1,
    sections: (c) => [
      { title: "What is suspicious", body: "Anything that doesn't make sense for the client, the money or the deal. You don't need proof, only a reason to doubt." },
      { title: `Warning signs for ${d.label}`, body: d.flags.map((f) => `• ${f}`).join("\n") },
      { title: "What to do", body: `Tell the Compliance Officer (${c.coName}) straight away with “Report a suspicion” in the app. Don't investigate yourself and don't warn the client. ${c.reportVia ? `Reports go through the ${c.reportVia}, which forwards them to ${c.fiu}.` : `Reports go to ${c.fiu}.`}` },
    ],
    scenario: () => ({ q: `${d.flags[0]}. What do you do?`, a: "Pause, don't warn the client, and report it to the Compliance Officer in the app." }),
    quiz: (c) => [...quizBase(c).filter((q) => q.id === "q-tip" || q.id === "q-who"), ...d.flags.map((f, i) => ({ id: `q-flag-${i}`, q: `“${f}”. Is this a warning sign?`, options: ["Yes", "No"], answer: 0 })), { id: "q-proof", q: "Do you need proof before reporting a suspicion internally?", options: ["Yes, clear proof", "No, a reasonable doubt is enough"], answer: 1 }],
  })),
  { key: "sanctions_pep", title: "Sanctions and politically exposed persons (PEPs)", lengthMin: 15, version: 1,
    sections: () => [
      { title: "Sanctions", body: "You must not deal with people or companies on EU or UN sanctions lists, or those they own or control. Breaching sanctions is a criminal offence." },
      { title: "Freezing", body: "If a client or owner is sanctioned: stop, freeze anything you hold for them, and report it to the sanctions authority straight away." },
      { title: "PEPs", body: "People with important public jobs, their family and close associates need enhanced checks and management approval." },
    ],
    scenario: () => ({ q: "Screening shows a possible sanctions match for a client's owner. What do you do?", a: "Don't proceed. Ask the Compliance Officer to review the match; if confirmed, freeze and report." }),
    quiz: (c) => [...quizBase(c).filter((q) => q.id === "q-pep"), { id: "q-sanc1", q: "Is breaching EU sanctions a criminal offence?", options: ["Yes", "No"], answer: 0 }, { id: "q-sanc2", q: "A client is owned 60% by a sanctioned person. Can you work for them?", options: ["Yes", "No"], answer: 1 }, { id: "q-sanc3", q: "Who reviews a possible sanctions match?", options: ["The Compliance Officer", "The client"], answer: 0 }, { id: "q-sanc4", q: "If funds must be frozen, you…", options: ["Return them to the client", "Keep them frozen and report"], answer: 1 }] },
  { key: "our_program", title: "Our firm's AML Program", lengthMin: 10, version: 1, // effective version = the approved AML Program version
    sections: (c) => [
      { title: "Who's who", body: `Our Compliance Officer is ${c.coName}. Raise any doubt about a client or payment with them through “Report a suspicion” in the app.` },
      { title: "Our risk level", body: `Our Business Risk Assessment rates ${c.firmName} as ${c.firmRisk} risk. That decides how strict our client checks are.` },
      { title: "Taking on clients", body: "No client is accepted until identity, owners, purpose and screening are complete. High-risk and PEP clients need management approval." },
      { title: "Reviews", body: "Client information is refreshed regularly: every year for high-risk clients and every few years for others. The app reminds you." },
    ],
    scenario: (c) => ({ q: "A long-standing client suddenly asks you to receive money for a third party. What does our program say?", a: `Treat it as a possible red flag: ask why, record the answer, and tell ${c.coName} if it doesn't make sense.` }),
    quiz: (c) => [...quizBase(c).filter((q) => ["q-who", "q-bo", "q-pep"].includes(q.id)), { id: "q-prog1", q: "Can you start work for a client while checks are still open?", options: ["Yes", "No"], answer: 1 }, { id: "q-prog2", q: `What is ${c.firmName}'s current risk level?`, options: ["Low", "Medium", "High"].includes(c.firmRisk) ? ["Low", "Medium", "High"] : [c.firmRisk, "Unknown"], answer: ["Low", "Medium", "High"].includes(c.firmRisk) ? ["Low", "Medium", "High"].indexOf(c.firmRisk) : 0 }] },
  { key: "data_tipping", title: "Data protection and tipping-off", lengthMin: 10, version: 1,
    sections: (c) => [
      { title: "Client data", body: `Use client data only for these checks, share it only with people who need it, and keep it for ${c.retentionYears} years after the relationship ends.` },
      { title: "Tipping-off", body: "Never tell a client, or anyone outside the firm, that a suspicion was raised or reported. It's a criminal offence." },
    ],
    scenario: () => ({ q: "A client's accountant calls asking whether you reported their client. You…", a: "Say nothing about any report and refer them to the Compliance Officer." }),
    quiz: (c) => [...quizBase(c).filter((q) => ["q-tip", "q-keep"].includes(q.id)), { id: "q-gdpr1", q: "Can you use client ID copies for marketing?", options: ["Yes", "No"], answer: 1 }, { id: "q-gdpr2", q: "Client files are lost. Who must you tell?", options: ["Nobody", "The Compliance Officer, who may report it to the data protection authority"], answer: 1 }, { id: "q-tip2", q: "Is tipping-off a criminal offence?", options: ["Yes", "No"], answer: 0 }] },
  { key: "co_deep", title: "Compliance Officer essentials", lengthMin: 45, version: 1,
    sections: (c) => [
      { title: "Risk assessment and EDD", body: "Keep the Business Risk Assessment current, decide on enhanced checks, and record every decision with a reason." },
      { title: "Reporting to the FIU", body: `${c.reportVia ? `File reports through the ${c.reportVia}, which forwards them to ${c.fiu}.` : `File reports to ${c.fiu}.`} Answer FIU requests within 5 working days.` },
      { title: "Inspections", body: "Keep your inspection pack ready: risk assessment, AML Program, training records, client files." },
    ],
    scenario: (c) => ({ q: "A staff member reports a suspicion. What do you do?", a: `Assess it promptly, record your decision and reasons, and report to ${c.fiu} if there are grounds.` }),
    quiz: (c) => [...quizBase(c), { id: "q-co1", q: "How quickly must you answer an FIU request?", options: ["5 working days, or shorter if the FIU says so", "30 days"], answer: 0 }] },
  { key: "app_basics", title: "Using AMLSync (product onboarding)", lengthMin: 10, version: 1, legal: false,
    sections: () => [{ title: "Getting around", body: "Clients, checks, alerts and reports all live in the menu on the left. The dashboard shows what needs you today." }],
    scenario: () => ({ q: "Where do you see what needs doing today?", a: "On the dashboard, under Needs your attention." }),
    quiz: () => [{ id: "q-app1", q: "Where do you report a suspicion?", options: ["“Report a suspicion” in the app", "By email to the client"], answer: 0 }, { id: "q-app2", q: "Where are your due trainings?", options: ["My Training", "Billing"], answer: 0 }, { id: "q-app3", q: "Where do you add a client?", options: ["Clients → Add Client", "Settings"], answer: 0 }, { id: "q-app4", q: "Who sees internal reports?", options: ["Only the Compliance Officer", "Everyone"], answer: 0 }, { id: "q-app5", q: "Can you accept a client with open checks?", options: ["No", "Yes"], answer: 0 }] },
];

export const moduleByKey = (key: string) => MODULES.find((m) => m.key === key);

/** Required set per role (system-defined; firms can only add modules on top). */
export function requiredModules(role: TrainingRole, profession: Profession): string[] {
  const core = ["essentials", `suspicious:${variantFor(profession)}`, "sanctions_pep", "our_program", "data_tipping"];
  if (role === "back_office") return ["our_program"];
  if (role === "compliance_officer" || role === "approver") return [...core, "co_deep"];
  return core;
}

/** Quiz: 5–8 questions shuffled from the pool (seeded per attempt so a page reload keeps the same set). */
export function drawQuiz(pool: QuizQ[], seed: number): QuizQ[] {
  const a = [...pool];
  let x = seed || 1;
  for (let i = a.length - 1; i > 0; i--) { x = (x * 1103515245 + 12345) % 2147483648; const j = x % (i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a.slice(0, Math.min(8, Math.max(5, a.length)));
}
export const PASS_MARK = 80;
export const ATTESTATION = "I have read and understood this training and will follow our AML Program.";
