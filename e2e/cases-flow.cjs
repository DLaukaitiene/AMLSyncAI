/* eslint-disable @typescript-eslint/no-require-imports */
// Suspicion reporting end-to-end (spec §4.6, §11.10).   CODE=… node e2e/cases-flow.cjs
const { chromium } = require("playwright");
const fs = require("fs");
const { BASE, log, signupFirm, submit, lastMail, totp } = require("./helpers.cjs");

(async () => {
  const b = await chromium.launch();
  const errors = [];
  const { p } = await signupFirm(b, { code: process.env.CODE, company: "Būstas UAB", email: "owner@bustas.lt", sector: "ESTATE_AGENT" });
  p.on("pageerror", (e) => errors.push(e.message));

  // Staff member
  await p.goto(BASE + "/app/team");
  await p.getByLabel("Name *").fill("Bob Agent"); await p.getByLabel("Email *").fill("bob@bustas.lt");
  await submit(p, "Send invitation", "Invitation sent");
  const q = await (await b.newContext()).newPage();
  q.on("pageerror", (e) => errors.push(e.message));
  await q.goto(await lastMail(q, "bob@bustas.lt"));
  await q.getByLabel("Choose a password *").fill("another long passphrase 42");
  await q.getByRole("button", { name: "Accept invitation" }).click();
  await q.getByRole("heading", { name: "Set up two-factor authentication" }).waitFor();
  await q.getByText("Can't scan?").click();
  const bs = (await q.locator("details code").innerText()).replace(/\s/g, "");
  await q.getByLabel("6-digit code").fill(totp(bs)); await q.getByRole("button", { name: /Turn on/ }).click();
  await q.getByTestId("recovery-codes").waitFor(); await q.getByRole("link", { name: /continue/ }).click();
  await q.getByRole("heading", { name: "Dashboard" }).waitFor();

  // A client (the buyer)
  await q.goto(BASE + "/app/clients/new");
  await q.getByRole("radio", { name: "No, I'll fill in the details myself" }).check(); await q.getByRole("radio", { name: "Individual or sole trader" }).check(); await q.locator("input[name=purpose]").fill("Tax returns"); await q.locator("input[name=idDocNumber]").fill("AB1234567");
  await q.getByLabel("First names (all) *").fill("Marius"); await q.getByLabel("Surname *").fill("Pirkėjas");
  await q.getByRole("button", { name: "Create client" }).click();
  await q.getByRole("heading", { name: "Marius Pirkėjas" }).waitFor();
  const clientUrl = q.url();
  const logTx = async (amount) => {
    await q.goto(BASE + "/app/transactions?log=1#log");
    const box = q.getByTestId("log-dialog");
    if (!(await box.count())) await q.getByRole("link", { name: "Log Transaction" }).click();
    await box.locator("select[name=customerId]").selectOption({ label: "Marius Pirkėjas" });
    await box.getByLabel("Funds received from the client").check(); await box.getByLabel("Bank reference / description").fill("INV-1");
    await box.getByLabel("Amount", { exact: true }).fill(String(amount));
    await box.getByRole("button", { name: "Record Transaction" }).click();
    return box.locator("[role=alert], [role=status]").first().innerText();
  };
  await q.goto(clientUrl);

  // Staff raises a suspicion, then can't see it
  await q.getByText("Report a suspicion to the Compliance Officer").click();
  await q.getByLabel("What happened? *").fill("Buyer wants to pay €200,000 of the price in cash via a third person");
  await q.getByLabel("Why does it seem suspicious? *").fill("Unexplained third-party cash, buyer avoided questions about the source of funds");
  await q.getByLabel("Amount involved (EUR)").fill("200000");
  await submit(q, "Send report", "Sent to the Compliance Officer");
  log("staff raised an internal report");
  const nav = await q.getByRole("navigation", { name: "Main" }).innerText();
  if (/Reports & authorities|Suspicions/.test(nav)) throw new Error("staff sees Reports & authorities");
  if ((await q.goto(BASE + "/app/cases")).status() !== 404) throw new Error("staff can open cases");
  if ((await q.goto(BASE + "/app/reports")).status() !== 404) throw new Error("staff can open reports");
  log("staff can't open Cases or Reports afterwards (404)");
  await q.goto(clientUrl);
  await q.getByText(/tipping-off is prohibited/).waitFor();
  log("client file shows the tipping-off warning, not the case");

  // CO decides: report + hold
  await p.goto(BASE + "/app/cases");
  await p.getByRole("link", { name: "Internal suspicion report" }).first().click();
  await p.waitForURL(/\/app\/cases\/[0-9a-f-]{36}$/);
  await p.getByText("Buyer wants to pay €200,000").first().waitFor();
  await p.getByRole("radio", { name: "Report to the FIU" }).check();
  await p.getByLabel("Hold the client's transactions for now").check();
  await p.getByLabel("Reasons *").fill("Cash via an unrelated third person with no explanation of source; buyer evasive. Grounds for suspicion.");
  await submit(p, "Record decision", /Held until \d{4}-\d{2}-\d{2}/);
  log("CO decision recorded:", await p.getByText(/Held until/).first().innerText());
  const caseUrl = p.url();
  const times = await p.getByTestId("case-times").innerText();
  if (!/Suspicion formed \(decision to report\)\s*\d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC/.test(times)) throw new Error("locked suspicion time missing: " + times);
  log("suspicion-formed time recorded and shown as locked");

  const held = await logTx(5000);
  if (!/transactions are on hold after a report to the FIU/.test(held)) throw new Error("no hold warning: " + held);
  log("logging a transaction for the client shows the hold");

  // STR: export; submitted blocked until FIU channel set
  await p.goto(caseUrl);
  await p.getByText(/Complete your Country Profile: the FIU reporting channel is empty/).waitFor();
  log("STR can't be marked submitted without an FIU channel");
  const [dl] = await Promise.all([p.waitForEvent("download"), p.getByRole("link", { name: /^Download file/ }).first().click()]);
  const text = fs.readFileSync(await dl.path(), "utf8");
  if (!text.includes("CONFIDENTIAL") || !text.includes("Marius Pirkėjas") || !text.includes("NARRATIVE")) throw new Error("export content:\n" + text);
  log("STR exported:", text.split("\n").slice(0, 2).join(" | "));
  // The FIU comes from the Country Pack: nothing to save before marking the report as sent.
  // AI drafting is on by default.
  await p.goto(caseUrl);
  // AI draft of the narrative (AI_PROVIDER=mock in tests)
  await submit(p, "Draft narrative with AI", "AI draft added");
  await p.reload();
  if (!/\[AI draft\]/.test(await p.getByLabel("Narrative", { exact: true }).inputValue())) throw new Error("AI narrative missing");
  await p.getByText("AI-drafted", { exact: true }).first().waitFor();
  log("STR narrative drafted with AI and marked AI-drafted");
  await p.getByLabel("Submission reference / receipt number *").fill("FNTT-2026-00042");
  await submit(p, "Mark as sent", "Confirm that you reviewed and corrected the AI-drafted narrative.");
  await p.getByLabel("I reviewed and corrected the AI-drafted narrative").check();
  await submit(p, "Mark as sent", /Sent \d{4}-\d{2}-\d{2}, reference FNTT-2026-00042/);
  log("AI-drafted STR can only be submitted after the CO confirms the review");
  log("STR marked submitted with receipt reference");

  // FIU says proceed → hold lifted
  await p.getByLabel("How and when the FIU instructed you *").fill("Phone call from FNTT analyst, 14:10");
  await submit(p, "Record FIU instruction", "The FIU allowed the transaction to proceed.");
  if (/on hold/.test(await logTx(5000))) throw new Error("hold not lifted");
  log("FIU 'proceed' lifts the hold");

  // FIU request with 2-working-day deadline (received Friday)
  await p.goto(BASE + "/app/requests");
  await p.getByText("Log a request").click();
  await p.getByLabel("Received on *").fill("2026-11-13");
  await p.getByLabel("Their reference *").fill("REQ-77");
  await p.getByLabel("What they asked for *").fill("All CDD documents for Marius Pirkėjas");
  await p.getByLabel("Deadline (working days)").fill("2");
  await submit(p, "Log request", "Request logged. Answer by 2026-11-17.");
  log("FIU request due 2026-11-17 (2 working days after Friday 13 Nov)");
  await p.goto(BASE + "/app/calendar");
  await p.getByText("FIU request").first().waitFor();

  // A "no report" decision is kept
  await q.goto(clientUrl);
  await q.getByText("Report a suspicion to the Compliance Officer").click();
  await q.getByLabel("What happened? *").fill("Seller asked to be paid to a relative's account");
  await q.getByLabel("Why does it seem suspicious? *").fill("Transaction to a third party account");
  await submit(q, "Send report", "Sent to the Compliance Officer");
  await p.goto(BASE + "/app/cases");
  await p.getByRole("link", { name: "Internal suspicion report" }).first().click();
  await p.waitForURL(/\/app\/cases\/[0-9a-f-]{36}$/);
  await p.getByRole("radio", { name: /no grounds for suspicion/ }).check();
  await p.getByLabel("Reasons *").fill("Relative is the co-owner on the title deed; documented, no grounds for suspicion.");
  await submit(p, "Record decision", "Investigation · decided · decision: no-report");
  await p.goto(BASE + "/app/cases");
  if (!(await p.getByText("decided (no-report)").count())) throw new Error("no-report not kept");
  log("'no report' decision kept in the case list");

  console.log("page errors:", errors);
  await b.close();
})().catch((e) => { console.error("✘", e.message); process.exit(1); });
