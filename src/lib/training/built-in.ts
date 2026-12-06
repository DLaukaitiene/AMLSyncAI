/**
 * Built-in AML training: short illustrated modules in plain words. Core modules
 * for everyone; a sector module for the firm's sector. Each module is a set of
 * lessons (theory + simple visuals) and a short knowledge check. Completion is
 * recorded with an attestation and counts towards the yearly training duty.
 *
 * The firm's database keeps a plain-text copy of each module (`content`), made
 * from the lessons, so the record stays readable without this file.
 */

/** Icons a lesson may use (mapped to lucide icons in the player). */
export type LessonIcon =
  | "cash" | "globe" | "users" | "building" | "file" | "clock" | "shuffle" | "landmark" | "scale" | "alert"
  | "user-check" | "search" | "eye" | "lock" | "archive" | "home" | "car" | "gem" | "briefcase" | "receipt"
  | "ship" | "hand" | "split" | "ban" | "message" | "shield";

export type Tone = "green" | "amber" | "red" | "blue";

export type LessonBlock =
  /** A paragraph of theory. */
  | { type: "text"; body: string }
  /** A bullet list with an optional heading. */
  | { type: "list"; title?: string; items: string[] }
  /** Numbered steps shown as a flow with arrows. */
  | { type: "flow"; title?: string; steps: { title: string; text: string; icon?: LessonIcon }[] }
  /** A grid of cards, e.g. warning signs. */
  | { type: "cards"; title?: string; items: { title: string; text: string; icon: LessonIcon }[] }
  /** Two columns: what to do and what not to do. */
  | { type: "dodont"; do: string[]; dont: string[] }
  /** A money scale with marks, e.g. cash limits. */
  | { type: "scale"; title: string; max: number; unit: string; marks: { value: number; label: string; tone: Tone }[] }
  /** Bars against a threshold line, e.g. who counts as an owner. */
  | { type: "bars"; title: string; threshold: number; thresholdLabel: string; items: { label: string; value: number; note?: string }[] }
  /** Three levels side by side, e.g. low / standard / high risk. */
  | { type: "levels"; title?: string; items: { label: string; tone: Tone; text: string }[] }
  /** A timeline of points in time. */
  | { type: "timeline"; title?: string; items: { when: string; text: string }[] }
  /** A short real-life story. */
  | { type: "example"; title: string; body: string; lesson?: string }
  /** Words to know. */
  | { type: "terms"; items: { term: string; meaning: string }[] }
  /** The one thing to remember. */
  | { type: "key"; body: string };

export interface Lesson { title: string; blocks: LessonBlock[] }
export interface QuizQuestion { q: string; options: string[]; answer: number; why: string }

export interface BuiltInModule {
  key: string;
  title: string;
  /** Earlier titles of this module, so firms' existing copies still open as lessons. */
  aliases?: string[];
  summary: string;
  minutes: number;
  sectors?: string[];
  lessons: Lesson[];
  quiz: QuizQuestion[];
  /** Plain-text copy kept in the firm's records. */
  content: string;
}

type ModuleDef = Omit<BuiltInModule, "content">;

const DEFS: ModuleDef[] = [
  // -------------------------------------------------------------------------
  {
    key: "essentials",
    title: "AML essentials",
    aliases: ["AML essentials under the EU AML Regulation"],
    summary: "What money laundering is, why firms like ours are targeted, and the five habits that protect us.",
    minutes: 30,
    lessons: [
      {
        title: "What money laundering is",
        blocks: [
          { type: "text", body: "Money laundering is making money from crime look like it came from an honest source. Criminals who sell drugs, commit fraud or evade tax end up with money they can't spend openly. They need to move it into the normal economy, and they often use ordinary businesses, like ours, to do it." },
          {
            type: "flow", title: "The three stages of laundering",
            steps: [
              { title: "Placement", text: "Dirty money first enters the system: cash paid into accounts, used to buy goods, or spread over many small payments.", icon: "cash" },
              { title: "Layering", text: "The money is moved again and again (between accounts, companies and countries) so the trail back to the crime is hard to follow.", icon: "shuffle" },
              { title: "Integration", text: "The money comes back looking clean: as property, a business, a car, a loan repayment or 'consulting fees'.", icon: "building" },
            ],
          },
          { type: "text", body: "Terrorist financing works the other way round: the money may be clean (salaries, donations), but it is used to fund violence. Amounts are often small, so the warning signs are about who is involved and where the money goes, not how much it is." },
          { type: "example", title: "How it looks in practice", body: "A buyer wants to purchase an apartment for €400,000. The money arrives from three different companies abroad, none of which is linked to the buyer on paper. The buyer says a friend is 'helping out'.", lesson: "Each step on its own may look harmless. Together, they hide where the money came from. Our checks are designed to see the whole picture." },
          { type: "key", body: "Criminals need people like us (agents, accountants, lawyers, dealers) because we make their money look normal. Our checks make that hard." },
        ],
      },
      {
        title: "Know your client",
        blocks: [
          { type: "text", body: "Before we work for a client we need to know who they really are, who stands behind them and what they want from us. These checks are called client due diligence. They protect the firm: if we know our client, it is much harder to use us without our knowing." },
          {
            type: "flow", title: "The client check, step by step",
            steps: [
              { title: "Identify", text: "Write down who the client is: name, date of birth, address, or company details.", icon: "user-check" },
              { title: "Verify", text: "Confirm it with a reliable source: an identity document, a video identity check or the company register.", icon: "search" },
              { title: "Find the owners", text: "For a company or trust: who owns or controls it in the end?", icon: "users" },
              { title: "Understand the purpose", text: "What do they want from us, and does it make sense for them?", icon: "message" },
              { title: "Screen", text: "Check the client and owners against sanctions and politically exposed person lists.", icon: "shield" },
              { title: "Decide", text: "Set the risk level and accept, or refuse, the client.", icon: "scale" },
            ],
          },
          {
            type: "bars", title: "Who counts as an owner (beneficial owner)?", threshold: 25, thresholdLabel: "25%",
            items: [
              { label: "Anna", value: 40, note: "Owner: holds 25% or more" },
              { label: "Ben", value: 30, note: "Owner: holds 25% or more" },
              { label: "Carla", value: 20, note: "Not an owner by shares, unless she controls the company another way" },
              { label: "Daniel", value: 10, note: "Not an owner by shares" },
            ],
          },
          { type: "text", body: "A person who owns 25% or more of a company, directly or through other companies, is a beneficial owner. So is anyone who controls it in another way, for example by appointing the directors or by an agreement. If you can't find anyone, the senior managers are recorded instead, and you write down why." },
          { type: "key", body: "A client can't be accepted while any check is still open." },
        ],
      },
      {
        title: "Risk: not every client is the same",
        blocks: [
          { type: "text", body: "We don't treat every client the same way. We spend more effort where the risk is higher. This is called the risk-based approach. AMLSync App suggests a risk level from the answers you give; the person deciding can raise it, and must explain why if they lower it." },
          {
            type: "levels", title: "Risk levels and what they mean",
            items: [
              { label: "Low risk", tone: "green", text: "Simple, clear clients, such as a local salaried buyer with a bank mortgage. Basic checks may be enough." },
              { label: "Medium risk", tone: "amber", text: "The normal level. Full client checks and normal monitoring." },
              { label: "High risk", tone: "red", text: "Enhanced checks: proof of where the money and wealth come from, senior approval and closer monitoring." },
            ],
          },
          {
            type: "cards", title: "Things that raise the risk",
            items: [
              { title: "Politically exposed persons", text: "Ministers, judges, senior officials and their families.", icon: "landmark" },
              { title: "High-risk countries", text: "Links with countries on the EU high-risk list or under sanctions.", icon: "globe" },
              { title: "Complex structures", text: "Chains of companies or trusts with no clear business reason.", icon: "building" },
              { title: "Cash", text: "Large or repeated cash payments.", icon: "cash" },
              { title: "Unusual deals", text: "Prices far from market value or a rush with no explanation.", icon: "alert" },
              { title: "Remote clients", text: "Clients we never meet, where identity is harder to confirm.", icon: "eye" },
            ],
          },
          { type: "key", body: "Higher risk doesn't mean 'no'. It means 'check more, and get senior approval'." },
        ],
      },
      {
        title: "Cash limits",
        blocks: [
          { type: "text", body: "Cash leaves no trail, which is why criminals like it. EU rules limit how much cash a business may accept, and your country may set a lower limit. Several smaller payments that belong together count as one payment." },
          {
            type: "scale", title: "Cash in one deal (or linked payments)", max: 12000, unit: "€",
            marks: [
              { value: 3000, label: "Dealers in goods: identify the buyer", tone: "amber" },
              { value: 10000, label: "Never accept this much cash", tone: "red" },
            ],
          },
          { type: "example", title: "Linked payments", body: "A buyer pays €4,000 in cash on Monday, €4,000 on Wednesday and €3,000 on Friday for the same purchase.", lesson: "That is €11,000 in cash for one deal: above the limit. Splitting a payment to stay under a limit is itself a warning sign." },
          { type: "key", body: "Never accept €10,000 or more in cash, or your country's lower limit, however it is split." },
        ],
      },
      {
        title: "Suspicion, sanctions and records",
        blocks: [
          {
            type: "flow", title: "If something feels wrong",
            steps: [
              { title: "Notice", text: "Something doesn't make sense for this client.", icon: "eye" },
              { title: "Pause", text: "Don't complete the deal if you can avoid it.", icon: "hand" },
              { title: "Report", text: "Use 'Report a suspicion' in AMLSync App. Write what you saw and why.", icon: "file" },
              { title: "Leave it to the Compliance Officer", text: "They decide whether to report it to the authorities.", icon: "user-check" },
            ],
          },
          { type: "dodont", do: ["Report even without proof", "Write down the facts you noticed", "Carry on as normal with the client"], dont: ["Investigate on your own", "Tell the client, or anyone else, about the report (this is 'tipping-off', a crime)", "Complete the deal before you're told it may go ahead"] },
          { type: "text", body: "Sanctions are bans on dealing with certain people, companies and countries. A true sanctions match means we stop at once and make nothing available to that person. The Compliance Officer informs the authority." },
          {
            type: "timeline", title: "How long we keep records",
            items: [
              { when: "During the relationship", text: "Every check, document, decision and report is kept in AMLSync App." },
              { when: "Relationship ends", text: "The 5-year retention period starts." },
              { when: "5 years later", text: "Records are deleted, unless the authorities ask us to keep them longer." },
            ],
          },
          { type: "terms", items: [
            { term: "Compliance Officer", meaning: "The person in our firm who is responsible for anti-money laundering checks and for reports to the authorities." },
            { term: "FIU", meaning: "Financial Intelligence Unit: the national authority that receives reports of suspicious activity." },
            { term: "Tipping-off", meaning: "Telling a client, or anyone outside the reporting chain, that a report has been or may be made." },
          ] },
          { type: "key", body: "If in doubt, report it. You are protected when you report in good faith." },
        ],
      },
    ],
    quiz: [
      { q: "A client wants to pay €6,000 in cash today and €6,000 in cash next week for the same purchase. What do you do?", options: ["Accept it: each payment is under €10,000", "Refuse the cash: together it is €12,000 for one deal", "Accept it if the client signs a declaration"], answer: 1, why: "Linked payments count as one. €12,000 in cash is above the limit, and splitting a payment is itself a warning sign." },
      { q: "A company is owned 30% by Maria, 30% by Tom and 40% by a holding company owned fully by Lea. Who are the beneficial owners?", options: ["Only Lea, the biggest owner", "Maria and Tom only", "Maria, Tom and Lea"], answer: 2, why: "Everyone with 25% or more, directly or through other companies, is a beneficial owner. Lea owns 40% through her holding company." },
      { q: "You think a client's money may come from crime, but you have no proof. What should you do?", options: ["Collect more evidence first", "Report it to the Compliance Officer now", "Ask the client to explain"], answer: 1, why: "No proof is needed. Report your suspicion; investigating on your own or questioning the client could tip them off." },
      { q: "After you report a suspicion, the client calls and asks why the deal is delayed. What do you say?", options: ["'There is a compliance review because we reported you'", "Nothing about the report: give a neutral answer and inform the Compliance Officer", "Tell them to ask the authorities"], answer: 1, why: "Telling the client about a report is tipping-off, which is a crime. Stay neutral and let the Compliance Officer know about the call." },
      { q: "How long do we keep client records after the relationship ends?", options: ["1 year", "5 years", "Forever"], answer: 1, why: "Records are kept for 5 years after the relationship ends, unless the authorities ask us to keep them longer." },
    ],
  },
  // -------------------------------------------------------------------------
  {
    key: "suspicion",
    title: "Spotting and reporting suspicious activity",
    summary: "What counts as suspicion, the warning signs to look for, and exactly what to do (and not do) when you notice one.",
    minutes: 20,
    lessons: [
      {
        title: "What counts as a suspicion",
        blocks: [
          { type: "text", body: "You don't need proof, and you don't need to know which crime it might be. A suspicion is enough: something that doesn't make sense for this client and could involve money from crime or the financing of terrorism." },
          { type: "levels", title: "From 'normal' to 'report it'", items: [
            { label: "Makes sense", tone: "green", text: "The deal fits what you know about the client. Carry on." },
            { label: "Unusual", tone: "amber", text: "Something doesn't fit. Ask normal business questions and write down the answer." },
            { label: "Suspicious", tone: "red", text: "The answers don't explain it, or the client avoids them. Report it." },
          ] },
          { type: "text", body: "Your job is not to decide whether a crime happened. That is for the Compliance Officer and, after them, the authorities. Your job is to notice and to report." },
          { type: "key", body: "Report a suspicion, not a certainty." },
        ],
      },
      {
        title: "Warning signs",
        blocks: [
          { type: "cards", title: "Common warning signs", items: [
            { title: "Unclear source of money", text: "The client won't, or can't, say where the money comes from.", icon: "search" },
            { title: "Cash, or split payments", text: "Cash, or amounts split to stay under a limit.", icon: "split" },
            { title: "Someone else pays", text: "Money comes from a third party with no clear link to the client.", icon: "users" },
            { title: "High-risk countries", text: "Money from or to countries with weak controls or sanctions.", icon: "globe" },
            { title: "Needless complexity", text: "Companies or trusts layered on top of each other for no reason.", icon: "building" },
            { title: "Rush, or no interest in price", text: "Speed matters more than the deal itself.", icon: "clock" },
            { title: "Price far from market", text: "Much higher or lower than the item is worth.", icon: "receipt" },
            { title: "Documents that look false", text: "Edited, inconsistent or unusually hard to obtain.", icon: "file" },
          ] },
          { type: "example", title: "One sign, or several?", body: "A client pays with a transfer from his brother's account. That alone can have a simple family reason. But he also refuses to say why, and asks to complete the deal in two days.", lesson: "Look at the signs together. Several small signs that the client can't explain are a reason to report." },
        ],
      },
      {
        title: "What to do",
        blocks: [
          { type: "flow", title: "From noticing to reporting", steps: [
            { title: "Stop", text: "Don't go ahead with the deal if you can avoid it.", icon: "hand" },
            { title: "Report", text: "Click 'Report a suspicion to the Compliance Officer' on the client, case or payment.", icon: "file" },
            { title: "Describe", text: "Write what you saw, when, and why it worries you. Facts, not guesses.", icon: "message" },
            { title: "Compliance Officer decides", text: "They review it and decide whether to report it to the FIU.", icon: "user-check" },
            { title: "Wait for instructions", text: "The deal goes ahead only when you're told it may.", icon: "clock" },
          ] },
          { type: "dodont", do: ["Report straight away", "Keep your note factual", "Behave normally with the client", "Keep everything confidential"], dont: ["Investigate or collect evidence yourself", "Confront or question the client about the suspicion", "Tell the client, colleagues outside the process, or family", "Delete or change any records"] },
          { type: "text", body: "Reporting in good faith is protected: you can't be held liable for it, even if it turns out to be nothing. Not reporting a suspicion you had can be an offence." },
          { type: "terms", items: [
            { term: "FIU", meaning: "Financial Intelligence Unit: the national authority that receives reports of suspicious activity. It may ask us to hold a transaction for a few days while it looks into it." },
            { term: "Tipping-off", meaning: "Telling anyone that a report has been, or may be, made. It is a crime because it lets criminals hide money or evidence." },
          ] },
          { type: "key", body: "Stop, report, stay quiet." },
        ],
      },
    ],
    quiz: [
      { q: "Which of these is enough to report a suspicion?", options: ["Proof that the money comes from crime", "Something that doesn't make sense for this client and that they can't explain", "Only a match on a sanctions list"], answer: 1, why: "No proof is needed. Something unusual that the client can't explain is enough." },
      { q: "A buyer pays from the account of a company that has no link to them, and won't say why. What is the right first step?", options: ["Ask the company for its accounts", "Report it to the Compliance Officer in AMLSync App", "Complete the deal and keep an eye on the buyer"], answer: 1, why: "A third party paying without explanation is a warning sign. Report it; don't investigate yourself." },
      { q: "Your colleague asks why a deal is on hold. You reported it. What do you say?", options: ["Tell them about the report, since they work here", "Say only that the Compliance Officer is handling it", "Say the client is a criminal"], answer: 1, why: "Keep reports to the people who need to know. Even inside the firm, share only what is necessary." },
      { q: "What protects you when you report?", options: ["Nothing: you could be sued by the client", "Reports in good faith are protected by law", "Only if the suspicion turns out to be true"], answer: 1, why: "A report made in good faith is protected, even if it turns out to be nothing." },
    ],
  },
  // -------------------------------------------------------------------------
  {
    key: "sanctions",
    title: "Sanctions and politically exposed persons (PEPs)",
    summary: "Who is on sanctions lists, what to do with a possible match, and how to work with politically exposed persons.",
    minutes: 15,
    lessons: [
      {
        title: "Sanctions",
        blocks: [
          { type: "text", body: "EU and UN sanctions forbid making money, assets or services available to listed people and companies. The ban also covers companies they own or control: more than 50% ownership is enough, even if the company itself isn't on any list." },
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
            { title: "Inform", text: "The Compliance Officer freezes and informs the sanctions authority.", icon: "landmark" },
          ] },
          { type: "key", body: "A confirmed sanctions match means stop, freeze and inform. No exceptions, no 'finishing the deal first'." },
        ],
      },
      {
        title: "Politically exposed persons",
        blocks: [
          { type: "text", body: "Politically exposed persons (PEPs) hold, or held, an important public function. Being a PEP isn't wrong, but their position makes them a higher risk of bribery and corruption, so we check them more closely." },
          { type: "cards", title: "Who counts as a PEP", items: [
            { title: "Heads of state and ministers", text: "Including deputy and assistant ministers.", icon: "landmark" },
            { title: "Members of parliament", text: "And members of governing bodies of political parties.", icon: "users" },
            { title: "Judges", text: "Of supreme, constitutional and other high courts.", icon: "scale" },
            { title: "Senior officials", text: "Ambassadors, central bank boards, senior military officers.", icon: "shield" },
            { title: "State company leaders", text: "Board members of state-owned companies.", icon: "building" },
            { title: "Family and close associates", text: "Spouses, children, parents and close business partners.", icon: "users" },
          ] },
          { type: "list", title: "What to do with a PEP", items: [
            "Get senior management approval before accepting them.",
            "Find out where their wealth and the money for this deal come from.",
            "Monitor the relationship more closely.",
          ] },
          { type: "timeline", items: [
            { when: "In office", text: "Enhanced checks apply." },
            { when: "Leaves office", text: "Enhanced checks continue." },
            { when: "At least 12 months later", text: "Review whether the higher risk has ended." },
          ] },
          { type: "key", body: "PEP means 'check more and get approval', not 'refuse'." },
        ],
      },
    ],
    quiz: [
      { q: "A company is 55% owned by a person on the EU sanctions list. The company itself isn't listed. Can we work for it?", options: ["Yes, the company isn't listed", "No: more than 50% ownership by a listed person means it is treated as sanctioned", "Yes, with senior approval"], answer: 1, why: "Sanctions cover companies owned more than 50% by a listed person." },
      { q: "Screening shows a possible match: same name, but a different date of birth and nationality. What do you do?", options: ["Refuse the client", "Record 'not the same person' with the reason", "Ignore it; the app will clear it"], answer: 1, why: "A person must review each possible match and record the reason for the decision." },
      { q: "A new client is the spouse of a government minister. What applies?", options: ["Nothing special", "They are treated as a PEP: senior approval, source of wealth and closer monitoring", "We must refuse them"], answer: 1, why: "Family members of PEPs are treated as PEPs. Being a PEP means more checks, not a refusal." },
    ],
  },
  // -------------------------------------------------------------------------
  {
    key: "real-estate", sectors: ["ESTATE_AGENT"],
    title: "AML for real estate agents",
    summary: "Who to check in a sale or letting, when to do it, and the warning signs in property deals.",
    minutes: 15,
    lessons: [
      {
        title: "Who and when",
        blocks: [
          { type: "text", body: "Property is a favourite way to launder money: one deal moves a large sum, and the property holds its value. That is why estate agents must check the people on both sides." },
          { type: "cards", title: "Who you check", items: [
            { title: "Sales: both sides", text: "The buyer and the seller, and the owners behind any company.", icon: "home" },
            { title: "Lettings: high rents", text: "Landlord and tenant when the monthly rent is €10,000 or more.", icon: "receipt" },
          ] },
          { type: "timeline", title: "When the checks happen", items: [
            { when: "First contact", text: "Identify the parties early." },
            { when: "Offer accepted", text: "Verify identity and owners; understand where the money comes from." },
            { when: "Before money or keys change hands", text: "All checks must be complete." },
          ] },
        ],
      },
      {
        title: "Warning signs in property deals",
        blocks: [
          { type: "cards", items: [
            { title: "Cash or third-party payments", text: "The deposit or price is paid by someone else, or in cash.", icon: "cash" },
            { title: "No interest in price or viewing", text: "The buyer doesn't negotiate or inspect the property.", icon: "eye" },
            { title: "Quick resales", text: "A property bought and sold again soon at a much higher price.", icon: "clock" },
            { title: "Hidden owners", text: "A purchase through companies or trusts with unclear owners.", icon: "building" },
          ] },
          { type: "example", title: "A quick resale", body: "A company buys a house for €300,000 and asks you to sell it four months later for €520,000, with no renovation.", lesson: "A big unexplained jump in price can be used to move money between people. Ask what changed, and report if the answer doesn't explain it." },
          { type: "key", body: "Check both sides, and finish the checks before money or keys change hands." },
        ],
      },
    ],
    quiz: [
      { q: "In a property sale, who does the estate agent check?", options: ["Only the buyer", "Only the client who pays the commission", "Both the buyer and the seller"], answer: 2, why: "Estate agents check both parties to the sale." },
      { q: "When must the checks be complete?", options: ["Before money or the property changes hands", "Within a month after the sale", "Only if the price is over €1 million"], answer: 0, why: "Verify after the offer is accepted and before money or the property changes hands." },
      { q: "A letting has a monthly rent of €12,000. Are checks needed?", options: ["No, lettings are never covered", "Yes, for rents of €10,000 a month or more", "Only for the tenant"], answer: 1, why: "Lettings with a monthly rent of €10,000 or more are covered, for both landlord and tenant." },
    ],
  },
  // -------------------------------------------------------------------------
  {
    key: "accountants", sectors: ["ACCOUNTANT"],
    title: "AML for accountants, auditors and tax advisers",
    summary: "Why every client is covered, what to watch for in the books, and how professional secrecy fits in.",
    minutes: 15,
    lessons: [
      {
        title: "Every client, all the time",
        blocks: [
          { type: "text", body: "Accountants, auditors and tax advisers are covered for all their clients, not only for certain deals. You see a client's finances from the inside, often for years, so you're well placed to notice when something changes." },
          { type: "cards", title: "Warning signs in the books", items: [
            { title: "Income that doesn't fit", text: "Turnover far above what the business could earn.", icon: "receipt" },
            { title: "Unexplained money in", text: "Loans or capital from unknown sources.", icon: "cash" },
            { title: "Owner and director changes", text: "Frequent changes with no business reason.", icon: "users" },
            { title: "Services that don't seem real", text: "Invoices for 'consulting' with no visible work.", icon: "file" },
            { title: "Moving money for the client", text: "Requests to pay or receive money through you.", icon: "shuffle" },
          ] },
        ],
      },
      {
        title: "Professional secrecy",
        blocks: [
          { type: "text", body: "Tax advisers and auditors have an exemption from reporting only where national law gives one, and only for certain information. It never covers helping a client launder money." },
          { type: "example", title: "A 'loan' from abroad", body: "A small shop records a €200,000 loan from an offshore company. There's no loan agreement and no interest is paid.", lesson: "Ask for the agreement and the reason. If the answer doesn't explain it, report to the Compliance Officer." },
          { type: "key", body: "When in doubt about secrecy, ask the Compliance Officer. Don't decide alone." },
        ],
      },
    ],
    quiz: [
      { q: "For which clients are accountants covered by AML rules?", options: ["Only clients with cash businesses", "All clients", "Only new clients"], answer: 1, why: "Accountants, auditors and tax advisers are covered for all their clients." },
      { q: "A client records large 'consulting' invoices with no visible work. What is this?", options: ["Normal tax planning", "A warning sign to ask about, and report if not explained", "Nothing to do with AML"], answer: 1, why: "Invoices for services that don't seem real can be used to move money." },
      { q: "You're unsure whether professional secrecy lets you stay silent. What do you do?", options: ["Stay silent to be safe", "Ask the Compliance Officer", "Ask the client"], answer: 1, why: "The exemption is narrow. The Compliance Officer decides." },
    ],
  },
  // -------------------------------------------------------------------------
  {
    key: "legal", sectors: ["LEGAL"],
    title: "AML for lawyers and notaries",
    summary: "Which work is covered, how legal privilege fits in, and the warning signs in client work.",
    minutes: 15,
    lessons: [
      {
        title: "When the rules apply",
        blocks: [
          { type: "text", body: "Lawyers and notaries are covered when they take part in, or help plan, certain transactions for a client." },
          { type: "cards", title: "Covered work", items: [
            { title: "Property and companies", text: "Buying or selling property or businesses.", icon: "home" },
            { title: "Client money", text: "Handling client money, securities or other assets.", icon: "cash" },
            { title: "Accounts", text: "Opening or managing bank, savings or securities accounts.", icon: "landmark" },
            { title: "Structures", text: "Setting up or running companies, trusts or similar structures.", icon: "building" },
          ] },
        ],
      },
      {
        title: "Privilege and warning signs",
        blocks: [
          { type: "levels", title: "Report or not?", items: [
            { label: "Defending a client", tone: "green", text: "Information from defending a client in proceedings is not reported." },
            { label: "Legal advice", tone: "amber", text: "Advice on a client's legal position isn't reported, unless you know the client wants the advice for laundering." },
            { label: "Transactions", tone: "red", text: "Everything else follows the normal rules: report suspicions." },
          ] },
          { type: "cards", title: "Warning signs", items: [
            { title: "Client account misuse", text: "Money passing through the client account with no legal work behind it.", icon: "shuffle" },
            { title: "No clear purpose", text: "Transactions that make no legal or business sense.", icon: "alert" },
            { title: "Structuring", text: "Instructions to split deals to stay under thresholds.", icon: "split" },
          ] },
          { type: "key", body: "Privilege protects legal advice and defence, never laundering." },
        ],
      },
    ],
    quiz: [
      { q: "Which of these is covered by AML rules?", options: ["Defending a client in court", "Setting up a company for a client", "Explaining the law to a client"], answer: 1, why: "Setting up or running companies and similar structures is covered work." },
      { q: "A client asks to pass €80,000 through your client account, with no legal work behind it. What is this?", options: ["Normal practice", "A warning sign: refuse and report", "Fine if the client is known"], answer: 1, why: "The client account should only hold money linked to legal work." },
      { q: "Does privilege cover advice you know the client wants for laundering?", options: ["Yes, all advice is privileged", "No", "Only for notaries"], answer: 1, why: "Privilege never covers advice that the client wants for money laundering." },
    ],
  },
  // -------------------------------------------------------------------------
  {
    key: "dealers", sectors: ["HVG_TRADER", "PRECIOUS_METALS", "ART_TRADER"],
    title: "AML for dealers in high-value goods",
    summary: "Cash limits for buyers, checking your suppliers, reportable sales and warning signs at the counter.",
    minutes: 15,
    lessons: [
      {
        title: "Cash and checks",
        blocks: [
          { type: "scale", title: "Cash from one buyer (including linked payments)", max: 12000, unit: "€", marks: [
            { value: 3000, label: "Identify and verify the buyer", tone: "amber" },
            { value: 10000, label: "Never accept this much cash", tone: "red" },
          ] },
          { type: "text", body: "Your country may set a lower cash limit. Check your Country Profile in AMLSync App." },
          { type: "cards", title: "Who you check", items: [
            { title: "Buyers", text: "Paying €3,000 or more in cash, including linked payments.", icon: "user-check" },
            { title: "Suppliers", text: "Where your goods come from, not only who buys them.", icon: "briefcase" },
          ] },
        ],
      },
      {
        title: "Reportable sales and warning signs",
        blocks: [
          { type: "cards", title: "Sales reported to the FIU", items: [
            { title: "Cars", text: "Sales of €250,000 or more.", icon: "car" },
            { title: "Boats and aircraft", text: "Sales of €7.5 million or more.", icon: "ship" },
          ] },
          { type: "cards", title: "Warning signs at the counter", items: [
            { title: "Many small payments", text: "Paying in small amounts to stay under a limit.", icon: "split" },
            { title: "Third parties", text: "Someone else pays, or collects the goods.", icon: "users" },
            { title: "Buy and return", text: "Goods bought and quickly returned for a refund to another account.", icon: "shuffle" },
            { title: "Quick resale", text: "Goods bought and resold at once, at a loss.", icon: "gem" },
          ] },
          { type: "key", body: "Identify every cash buyer from €3,000, and never take €10,000 or more in cash." },
        ],
      },
    ],
    quiz: [
      { q: "A buyer pays €3,500 in cash for a watch. What must you do?", options: ["Nothing, it's under €10,000", "Identify and verify the buyer", "Refuse the cash"], answer: 1, why: "Dealers identify and verify every buyer paying €3,000 or more in cash." },
      { q: "Do you need to check your suppliers?", options: ["Yes", "No, only buyers", "Only foreign suppliers"], answer: 0, why: "Dealers check their suppliers too, not only their buyers." },
      { q: "A customer buys a necklace and returns it the next day, asking for the refund to a different person's account. What is this?", options: ["Normal customer service", "A warning sign to report", "Fine if the receipt is shown"], answer: 1, why: "Buying, returning and refunding to someone else can be used to make cash look clean." },
    ],
  },
];

/** Plain-text copy of a module, kept in the firm's records. */
export function moduleToText(m: ModuleDef): string {
  const out: string[] = [m.summary];
  for (const l of m.lessons) {
    out.push(`## ${l.title}`);
    for (const b of l.blocks) {
      switch (b.type) {
        case "text": out.push(b.body); break;
        case "key": out.push(`Remember: ${b.body}`); break;
        case "list": out.push([b.title, ...b.items.map((i) => `- ${i}`)].filter(Boolean).join("\n")); break;
        case "flow": out.push([b.title, ...b.steps.map((s, i) => `${i + 1}. ${s.title}: ${s.text}`)].filter(Boolean).join("\n")); break;
        case "cards": out.push([b.title, ...b.items.map((c) => `- ${c.title}: ${c.text}`)].filter(Boolean).join("\n")); break;
        case "dodont": out.push(["Do:", ...b.do.map((i) => `- ${i}`), "Don't:", ...b.dont.map((i) => `- ${i}`)].join("\n")); break;
        case "scale": out.push([b.title, ...b.marks.map((k) => `- ${b.unit}${k.value.toLocaleString("en")}: ${k.label}`)].join("\n")); break;
        case "bars": out.push([b.title, ...b.items.map((k) => `- ${k.label} (${k.value}%): ${k.note ?? ""}`)].join("\n")); break;
        case "levels": out.push([b.title, ...b.items.map((k) => `- ${k.label}: ${k.text}`)].filter(Boolean).join("\n")); break;
        case "timeline": out.push([b.title, ...b.items.map((k) => `- ${k.when}: ${k.text}`)].filter(Boolean).join("\n")); break;
        case "example": out.push([`Example: ${b.title}`, b.body, b.lesson].filter(Boolean).join("\n")); break;
        case "terms": out.push(b.items.map((t) => `${t.term}: ${t.meaning}`).join("\n")); break;
      }
    }
  }
  return out.join("\n\n");
}

export const BUILT_IN_TRAINING: BuiltInModule[] = DEFS.map((m) => ({ ...m, content: moduleToText(m) }));

/** Modules that apply to a firm: the core ones plus its sector's. */
export function modulesForFirm(sectors: string[]): BuiltInModule[] {
  return BUILT_IN_TRAINING.filter((m) => !m.sectors || m.sectors.some((s) => sectors.includes(s)));
}

/** The built-in module a stored module copy came from (by its current or an earlier title). */
export function builtInByTitle(title: string): BuiltInModule | undefined {
  return BUILT_IN_TRAINING.find((m) => m.title === title || m.aliases?.includes(title));
}
