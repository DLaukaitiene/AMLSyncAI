/* eslint-disable @typescript-eslint/no-require-imports */
// Transaction Monitoring (Art. 26): CODE=… node e2e/transactions-flow.cjs
const { chromium } = require("playwright");
const { BASE, log, signupFirm, submit } = require("./helpers.cjs");

(async () => {
  const b = await chromium.launch();
  const errors = [];
  const { p, ctx } = await signupFirm(b, { code: process.env.CODE, company: "Mokėjimai UAB", email: "owner@mokejimai.lt", sector: "ESTATE_AGENT" });
  p.on("pageerror", (e) => errors.push(e.message));

  await p.goto(BASE + "/app/transactions");
  await p.getByRole("heading", { name: "Transaction Monitoring" }).waitFor();
  await p.getByRole("link", { name: "Add a client" }).waitFor();
  log("empty Transaction Monitoring page asks for a client first");

  await p.goto(BASE + "/app/clients/new");
  await p.getByRole("radio", { name: "No, I'll fill in the details myself" }).check(); await p.getByRole("radio", { name: "Individual or sole trader" }).check(); await p.locator("input[name=purpose]").fill("Tax returns"); await p.locator("input[name=idDocNumber]").fill("AB1234567");
  await p.getByLabel("First names (all) *").fill("Jonas"); await p.getByLabel("Surname *").fill("Pirkėjas");
  await p.getByRole("button", { name: "Create client" }).click();
  await p.getByRole("heading", { name: "Jonas Pirkėjas" }).waitFor();

  // 1) An ordinary transfer: recorded, no flag
  await p.goto(BASE + "/app/transactions");
  const logTx = async (amount, method, extra = async () => {}) => {
    const box = p.getByTestId("log-dialog");
    if (!(await box.count())) await p.getByRole("link", { name: "Log Transaction" }).click();
    await box.locator("select[name=customerId]").selectOption({ label: "Jonas Pirkėjas" });
    await box.getByLabel("Incoming", { exact: true }).check(); await box.getByLabel("Bank reference / description").fill("INV-1");
    await box.getByLabel("Amount", { exact: true }).fill(String(amount));
    await box.locator("select[name=method]").selectOption(method);
    await extra(box);
    await box.getByRole("button", { name: "Record Transaction" }).click();
  };
  await logTx(1500, "bank-transfer");
  await p.getByText(/Transaction for a client whose KYC isn't complete/).first().waitFor();
  log("R9: a transaction for a client whose due diligence isn't complete is flagged");
  // 2) Cash above the €3,000 default threshold → R1
  await logTx(4000, "cash", async (box) => { await box.getByLabel("Bank reference / description").fill("Reservation fee paid in cash"); });
  await p.getByText(/Cash of €4,000: identify and verify the customer/).first().waitFor();
  // Validation shared with the import: another currency needs an exchange rate
  {
    const box = p.getByTestId("log-dialog");
    if (!(await box.count())) await p.getByRole("link", { name: "Log Transaction" }).click();
    await box.locator("select[name=currency]").selectOption("USD");
    await box.getByLabel("Exchange rate: euros for 1 USD").waitFor();
    await box.locator("select[name=currency]").selectOption("EUR");
  }
  // 3) Crypto from a third party in a high-risk country → three flags
  await logTx(20000, "crypto", async (box) => { await box.getByLabel("Transfer done on the client's behalf").check(); await box.getByLabel("Who paid").fill("Third Party Ltd"); await box.getByLabel("Client's IBAN").fill("KP12 3456 7890 1234"); });
  await p.getByTestId("transaction").filter({ hasText: "€20,000" }).first().waitFor();
  await p.reload();
  const rows = p.getByTestId("transaction");
  if ((await rows.count()) !== 3) throw new Error("✘ expected 3 transactions, got " + (await rows.count()));
  if (!/Needs review/.test(await rows.first().innerText())) throw new Error("✘ flagged should be listed first");
  const crypto = await rows.filter({ hasText: "€20,000" }).getByTestId("flags").first().textContent();
  for (const r of ["R6", "R7", "R9", "R11"]) if (!crypto.includes(r)) throw new Error(`✘ crypto row missing ${r}: ${crypto}`);
  log("rules R1, R6, R7, R9, R11 flag with rule, severity and message; flagged listed first");
  await p.goto(BASE + "/app/transactions?rule=R7");
  if ((await p.getByTestId("transaction").count()) !== 1) throw new Error("✘ rule filter");
  await p.goto(BASE + "/app/transactions?severity=medium&rule=R1");
  if ((await p.getByTestId("transaction").count()) !== 1) throw new Error("✘ rule + severity filter");
  await p.goto(BASE + "/app/transactions");
  log("filter by rule and severity");

  // Clear the cash one with a reason
  const cashRow = rows.filter({ hasText: "€4,000" });
  await cashRow.getByRole("link", { name: "Review", exact: true }).click();
  if ((await p.getByTestId("transaction").count()) !== 1) throw new Error("✘ review should show only that transaction");
  await cashRow.getByRole("radio", { name: /mark as reviewed/ }).check();
  await cashRow.getByLabel("Reason *").fill("Reservation fee, receipt issued, cash below the €10,000 EU limit and client identified");
  await cashRow.getByRole("button", { name: "Record decision" }).click();
  await p.getByTestId("transaction").filter({ hasText: "€4,000" }).getByText("Reviewed", { exact: true }).waitFor();
  log("reviewing needs a reason; transaction marked Reviewed");

  await p.getByRole("link", { name: "← All transactions" }).click();
  if ((await p.getByTestId("transaction").count()) < 2) throw new Error("✘ list not shown after the review");
  // Escalate the crypto one to the Compliance Officer
  const cryptoRow = p.getByTestId("transaction").filter({ hasText: "€20,000" });
  await cryptoRow.getByRole("link", { name: "Review", exact: true }).click();
  await cryptoRow.getByRole("radio", { name: /report to the Compliance Officer/ }).check();
  await cryptoRow.getByLabel("Reason *").fill("Crypto from a third party in North Korea, buyer could not explain the source");
  await cryptoRow.getByRole("button", { name: "Record decision" }).click();
  await p.getByTestId("transaction").filter({ hasText: "€20,000" }).getByText("Reported internally", { exact: true }).waitFor();
  await p.getByTestId("transaction").filter({ hasText: "€20,000" }).getByRole("link", { name: "Open the report" }).click();
  await p.getByText(/Transaction of €20,000/).first().waitFor();
  log("escalation creates an internal suspicion report for the Compliance Officer; transaction Reported internally");

  // Client's Transactions tab, dashboard, register export
  await p.goto(BASE + "/app/transactions");
  await p.getByTestId("transaction").first().getByRole("link", { name: "Jonas Pirkėjas" }).click();
  await p.getByRole("navigation", { name: "Profile tabs" }).getByRole("link", { name: /Transactions/ }).click();
  await p.getByTestId("client-transactions").getByText("€20,000").waitFor();
  log("client profile Transactions tab");

  // Settings → Transaction monitoring
  await p.goto(BASE + "/app/settings/transaction-monitoring");
  if (await p.getByLabel("Cash: identify and verify the customer from (EUR)").count()) throw new Error("✘ cash fields shown without cash");
  await p.getByLabel("High-value transaction review from (EUR)").waitFor();
  await p.getByLabel("Our firm accepts or pays cash").check();
  await submit(p, "Save settings", "Settings saved");
  await p.reload();
  await p.getByLabel("Cash: identify and verify the customer from (EUR)").fill("5000");
  await submit(p, "Save settings", /between €100 and €3,000/);
  await p.getByLabel("Cash: identify and verify the customer from (EUR)").fill("1000");
  await p.getByTestId("rule-toggles").getByLabel(/^R8 /).uncheck();
  await submit(p, "Save settings", "Settings saved");
  await p.reload();
  await p.getByTestId("cash-limit").getByText(/Cash limit: €[\d,]+/).waitFor();
  if (await p.getByTestId("rule-toggles").getByLabel(/^R8 /).isChecked()) throw new Error("✘ R8 still on");
  log("settings: cash fields only with cash; €3,000 EU rule enforced; cash limit read from Country Profile; R8 switched off");

  // Linked transactions: link two by hand, record the deal details on the card, the next one in the period links itself
  await p.goto(BASE + "/app/transactions");
  await p.getByRole("link", { name: "Link single-deal transactions" }).click();
  await p.getByTestId("link-prompt").waitFor();
  await p.getByTestId("transaction").filter({ hasText: "€1,500" }).locator("input[name=ids]").check();
  await p.getByTestId("transaction").filter({ hasText: "€4,000" }).locator("input[name=ids]").check();
  await p.getByRole("button", { name: "Confirm" }).click();
  const card = p.getByTestId("linked-card");
  await card.getByText(/€5,500 in 2 transactions/).waitFor();
  await card.getByLabel("Deal details").fill("Sale of Vokiečių g. 3");
  await card.getByLabel("Price (EUR, optional)").fill("180000");
  await card.getByLabel("More transactions expected from (optional)").fill("2020-01-01");
  await card.getByLabel("More transactions expected until (optional)").fill("2099-12-31");
  await card.getByRole("button", { name: "Save" }).click();
  await card.getByText(/linked automatically/).first().waitFor();
  await card.getByRole("link", { name: "Close" }).click();
  await p.getByTestId("transaction").filter({ hasText: "€1,500" }).getByTestId("linked").getByText(/Linked [12]\/2/).waitFor();
  await p.getByTestId("transaction").filter({ hasText: "€1,500" }).getByTestId("linked").getByText(/Sale of Vokiečių g\. 3/).waitFor();
  await logTx(2500, "bank-transfer");
  await p.getByText(/Linked to the client's transactions for this deal/).first().waitFor();
  await p.reload();
  await p.getByTestId("log-dialog").getByRole("link", { name: "Close" }).click();
  await p.getByTestId("transaction").filter({ hasText: "€2,500" }).getByTestId("linked").getByRole("link", { name: "Sale of Vokiečių g. 3" }).click();
  await card.getByText(/€8,000 in 3 transactions of €180,000/).waitFor();
  await card.getByRole("listitem").filter({ hasText: "€2,500" }).getByRole("button", { name: "Unlink" }).click();
  await p.getByRole("button", { name: "Confirm" }).click();
  await p.getByText("Unlinked.").first().waitFor();
  // Deals page: an ongoing deal (monthly fees, no end date)
  await p.goto(BASE + "/app/deals");
  await p.getByText("Record a deal").click();
  const nd = p.getByTestId("new-deal");
  await nd.locator("select[name=clientId]").selectOption({ label: "Jonas Pirkėjas" });
  await nd.getByLabel("Deal details").fill("Monthly bookkeeping");
  await nd.getByLabel("Price (EUR, optional)").fill("300");
  await nd.getByLabel(/Ongoing, no end date/).check();
  await nd.getByRole("button", { name: "Record deal" }).click();
  await p.getByText(/with no end date/).first().waitFor();
  await p.reload();
  await p.getByTestId("deal").filter({ hasText: "Monthly bookkeeping" }).getByText("Ongoing", { exact: true }).waitFor();
  await p.getByTestId("deal").filter({ hasText: "Sale of Vokiečių g. 3" }).waitFor();
  log("linked transactions: link by hand (1/2, 2/2), deal details on the card and under each transaction, next one in the period links itself, unlink");

  const csv = await (await ctx.request.get(BASE + "/api/registers/transactions?confirmed=1", { maxRedirects: 0 })).text();
  if (!csv.includes("Reservation fee") || !csv.includes("investigated") || !csv.includes("Paid in crypto-assets")) throw new Error("✘ transaction log CSV: " + csv.slice(0, 300));
  log("Reports: Transaction Log CSV with flags and reviews");

  console.log("page errors:", errors);
  await b.close();
  if (errors.length) process.exit(1);
})().catch((e) => { console.error("✘", e.message); process.exit(1); });
