/* eslint-disable @typescript-eslint/no-require-imports */
// Due-diligence end-to-end (spec §11.4–11.10, §11.15). Needs the TEST list from
// e2e/fixtures/test-sanctions.csv loaded and two fresh sign-up codes:
//   CODE1=… CODE2=… node e2e/cdd-flow.cjs
const { chromium } = require("playwright");
const { BASE, log, openSection, signupFirm, submit, tab } = require("./helpers.cjs");

(async () => {
  const b = await chromium.launch();
  const errors = [];

  // ---------------- Accountant: company client with 3-level ownership ----------------
  const { p } = await signupFirm(b, { code: process.env.CODE1, company: "Skaičiai ir partneriai", email: "owner@skaiciai.lt", sector: "ACCOUNTANT" });
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(BASE + "/app/clients/new");
  await p.getByRole("radio", { name: "No, I'll fill in the details myself" }).check();
  await p.getByRole("radio", { name: "Company or other organisation" }).check(); await p.locator("input[name=purpose]").fill("Annual accounts");
  await p.getByLabel("Legal name *").fill("Baltic Trade UAB");
  await p.getByLabel("Registration number").fill("304000000");
  await p.getByLabel("Registered office country").fill("LT");
  await p.getByLabel("Nature of relationship").fill("Annual accounts and tax returns");
  await p.getByRole("button", { name: "Create client" }).click();
  await p.getByRole("heading", { name: "Baltic Trade UAB" }).waitFor();
  log("company client created");
  await tab(p, "directors");

  const addOwner = async ({ of, kind, pct, first, last, name, dob, control }) => {
    await p.getByText("Add a director, shareholder or controller").click();
    const f = p.locator("details", { hasText: "Add a director, shareholder or controller" });
    await f.locator("select[name=ownedId]").selectOption({ label: of });
    if (control) { await f.locator("select[name=linkType]").selectOption("CONTROL"); await f.getByLabel("Position, or how they control it").fill(control); }
    else await f.getByLabel("% held").fill(String(pct));
    if (kind === "LEGAL") { await f.getByLabel("Company / legal entity").check(); await f.getByLabel("Legal name *").fill(name); }
    else { await f.getByLabel("First names (all) *").fill(first); await f.getByLabel("Surname *").fill(last); if (dob) await f.getByLabel("Date of birth").fill(dob); }
    await f.getByRole("button", { name: "Add", exact: true }).click();
    await p.getByText("Added. Beneficial owners and screening were updated.").first().waitFor();
    await p.reload();
  };
  await addOwner({ of: "Baltic Trade UAB", kind: "LEGAL", pct: 50, name: "X Holding OÜ" });
  await addOwner({ of: "Baltic Trade UAB", kind: "NATURAL", pct: 10, first: "Anna", last: "Owner" });
  await addOwner({ of: "Baltic Trade UAB", kind: "NATURAL", pct: 40, first: "Carl", last: "Minority" });
  await addOwner({ of: "X Holding OÜ", kind: "LEGAL", pct: 60, name: "Y Invest SIA" });
  await addOwner({ of: "X Holding OÜ", kind: "NATURAL", pct: 40, first: "Ivan", last: "Sidorov", dob: "1990-01-01" });
  await addOwner({ of: "Y Invest SIA", kind: "NATURAL", pct: 100, first: "Anna", last: "Owner2" });
  const boText = await p.locator("#ownership").innerText();
  if (!/Carl Minority — 40%/.test(boText) || !/Anna Owner2 — 30%/.test(boText)) throw new Error("BO calc wrong:\n" + boText);
  if (!/Anna Owner 10%/.test(boText) || !/Ivan Sidorov 20%/.test(boText)) throw new Error("below-threshold list wrong:\n" + boText);
  log("3-level structure: Carl 40%, Anna Owner2 30% (60%×50%) are BOs; Ivan 20%, Anna 10% below threshold");

  // Screening hit on Ivan Sidorov blocks acceptance
  await tab(p, "screening");
  await p.getByText("Possible match").first().waitFor();
  log("screening hit:", (await p.getByText("Possible match").first().innerText()).slice(0, 100));
  await tab(p, "overview");
  if (!(await p.getByTestId("todo-box").getByText(/Resolve 1 possible screening match/).count())) throw new Error("gate missing screening item");
  // Try to accept before resolving
  await p.getByRole("link", { name: "Accept client", exact: true }).click(); await p.getByRole("button", { name: "Accept client", exact: true }).click();
  await p.getByText(/Can't accept yet/).first().waitFor();
  log("accept refused while screening match and register extract are open");
  if (!(await p.getByText(/check these people:[\s\S]*Carl Minority/).count())) throw new Error("✘ gate missing people checks");
  await tab(p, "directors");
  const checks = p.getByTestId("checks-per-person");
  const row = (n) => checks.locator("li", { hasText: n });
  if (!/beneficial owner/.test(await row("Carl Minority").innerText()) || !/Needed/.test(await row("Carl Minority").innerText())) throw new Error("✘ Carl: " + await row("Carl Minority").innerText());
  if (!/shareholder below threshold/.test(await row("Anna Owner").first().innerText()) || !/Screening only/.test(await row("Anna Owner").first().innerText())) throw new Error("✘ Anna: " + await row("Anna Owner").first().innerText());
  if (!/owning company/.test(await row("X Holding").innerText())) throw new Error("✘ X Holding: " + await row("X Holding").innerText());
  log("checks per person: beneficial owners need reasonable measures, below-threshold owners screening only, owning companies their chain; acceptance blocked");
  await tab(p, "screening");
  await p.getByLabel("Reason for your decision *").fill("Different date of birth (1990 vs 1965) and nationality LT; not the listed person.");
  await submit(p, "Record decision", "Decided matches (1)");
  await tab(p, "verification");
  await openSection(p, "Or check the register yourself (free) and record it");
  await p.getByLabel("Register", { exact: true }).fill("JANGIS");
  await p.getByLabel("Extract date").fill("2027-08-01");
  await submit(p, "Record extract", "Register extract recorded");
  await tab(p, "directors");
  if (await p.getByTestId("checks-per-person").getByText("Needed").count()) throw new Error("✘ checks still needed after the register extract");
  log("after the register extract, reasonable measures for the owners are done");
  await tab(p, "overview");
  await p.getByRole("heading", { name: "Ready to decide" }).waitFor();
  await submit(p, "Accept client", /Accepted · Risk/);
  const header = await p.locator("main p").nth(1).innerText() + " " + await p.getByTestId("todo-box").innerText();
  if (!/Accepted/.test(header) || !/Next review 20(3[1-9])/.test(header)) throw new Error("header: " + header);
  log("accepted; header:", header);

  // ---------------- PEP natural person → EDD ----------------
  await p.goto(BASE + "/app/clients/new");
  await p.getByRole("radio", { name: "No, I'll fill in the details myself" }).check(); await p.getByRole("radio", { name: "Individual or sole trader" }).check(); await p.locator("input[name=purpose]").fill("Tax returns"); await p.locator("input[name=idDocNumber]").fill("AB1234567");
  await p.getByLabel("First names (all) *").fill("Petras");
  await p.getByLabel("Surname *").fill("Politikas");
  await p.getByLabel("Nationalities").fill("LT");
  await p.getByText("Risk questionnaire").click();
  await p.getByRole("checkbox", { name: /Politically exposed person/ }).check();
  await p.getByLabel("Prominent public function").fill("Member of Parliament");
  await p.getByLabel("Purpose and intended nature of the relationship").fill("Personal income tax returns");
  await p.getByRole("button", { name: "Create client" }).click();
  await p.getByRole("heading", { name: "Petras Politikas" }).waitFor();
  await tab(p, "risk");
  await p.getByRole("heading", { name: "Risk assessment" }).waitFor(); await p.getByTestId("risk-level").getByText("High risk").waitFor();
  log("PEP → risk High, EDD required");
  await tab(p, "verification");
  await openSection(p, "Or record a check you did yourself (free): in person or eID");
  await p.locator("select[name=method]").selectOption("IN_PERSON");
  await p.getByLabel("Document type").fill("ID card");
  await p.getByLabel("Document number").fill("LT1234567");
  await p.getByLabel("Why national eID wasn't used").fill("Client came to the office in person");
  await submit(p, "Record verification", "Identity verification recorded.");
  await tab(p, "risk");
  for (const box of await p.locator("input[name^='edd.']").all()) await box.check();
  await submit(p, "Save checklist", "EDD checklist saved (8/8).");
  await p.reload();
  await p.getByLabel("Reasons *", { exact: true }).fill("Source of wealth: MP salary, documented; low-value tax engagement.");
  await submit(p, "Approve", "Approved.");
  await p.getByLabel("Reasons, incl. source of wealth and funds *").fill("Salary as MP, bank statements reviewed. Continue monitoring yearly.");
  await submit(p, "Approve PEP relationship", /PEP: approval to establish or continue\s*Approved\./);
  await tab(p, "overview");
  await submit(p, "Accept client", /Accepted \(EDD\)/);
  const pepHeader = await p.locator("main p").nth(1).innerText() + " " + await p.getByTestId("todo-box").innerText();
  if (!/Accepted \(EDD\)/.test(pepHeader) || !/Next review 2027-/.test(pepHeader)) throw new Error("PEP header: " + pepHeader);
  log("PEP accepted with EDD; refresh in 1 year:", pepHeader);

  // Refuse with suspicion → retention clock + tipping-off warning
  await p.goto(BASE + "/app/clients/new");
  await p.getByRole("radio", { name: "No, I'll fill in the details myself" }).check(); await p.getByRole("radio", { name: "Individual or sole trader" }).check(); await p.locator("input[name=purpose]").fill("Tax returns"); await p.locator("input[name=idDocNumber]").fill("AB1234567");
  await p.getByLabel("First names (all) *").fill("Nora");
  await p.getByLabel("Surname *").fill("Nobody");
  await p.getByRole("button", { name: "Create client" }).click();
  await p.getByRole("heading", { name: "Nora Nobody" }).waitFor();
  await p.getByRole("link", { name: "Refuse client", exact: true }).click();
  await p.getByTestId("decision").getByLabel("Reason *").fill("Client would not provide ID or explain the source of funds.");
  await p.getByLabel(/Yes: report internally to the Compliance Officer/).check();
  await submit(p, "Refuse client", /Refused · Risk/);
  await p.getByText(/tipping-off is prohibited/).waitFor();
  const rh = await p.locator("main p").nth(1).innerText() + " " + await p.getByTestId("todo-box").textContent();
  if (!/Refused/.test(rh) || !/deleted after 2034/.test(rh)) throw new Error("refusal header: " + rh);
  log("refused with internal suspicion report; retention clock:", rh);

  // Retention: backdate the refused file, then delete it from the Records page (needs DATABASE_URL).
  if (process.env.DATABASE_URL) {
    const { execSync } = require("child_process");
    const sql = (q) => execSync(`psql "${process.env.DATABASE_URL}" -tAc ${JSON.stringify(q)}`).toString().trim();
    sql(`UPDATE "CddFile" SET "retentionUntil" = now() - interval '1 day' FROM "Party" WHERE "Party".id = "CddFile"."partyId" AND "Party"."displayName" = 'Nora Nobody'`);
    const partyId = sql(`SELECT id FROM "Party" WHERE "displayName" = 'Nora Nobody'`);
    await p.goto(BASE + "/app/records");
    await p.getByText("Nora Nobody").waitFor();
    await p.getByLabel(/permanently deleted/).check();
    await p.getByRole("button", { name: "Delete selected records", exact: true }).click();
    await p.getByText("1 client record(s) permanently deleted").waitFor();
    const left = sql(`SELECT (SELECT count(*) FROM "Party" WHERE id = '${partyId}') || ',' || (SELECT count(*) FROM "Case" WHERE '${partyId}' = ANY("partyIds")) || ',' || (SELECT count(*) FROM "Approval" WHERE "objectId" IN (SELECT id FROM "CddFile" WHERE "partyId" = '${partyId}'))`);
    const auditRow = sql(`SELECT action || ' ' || "objectType" || ' ' || array_to_string(fields, ',') FROM "AuditEvent" WHERE "objectId" = '${partyId}' ORDER BY id DESC LIMIT 1`);
    if (left !== "0,0,0") throw new Error("purge left data: " + left);
    log("retention purge: party, case and approvals deleted; audit keeps only:", JSON.stringify(auditRow));
  }

  await p.goto(BASE + "/app/calendar");
  log("calendar:", (await p.locator("main").innerText()).replace(/\s+/g, " ").slice(0, 200));

  // ---------------- Jewellery trader: supplier CDD, linked transactions, cash cap ----------------
  const { p: q } = await signupFirm(b, { code: process.env.CODE2, company: "Auksas UAB", email: "owner@auksas.lt", sector: "HVG_TRADER" });
  q.on("pageerror", (e) => errors.push(e.message));
  await q.goto(BASE + "/app/clients/new");
  await q.getByRole("radio", { name: "No, I'll fill in the details myself" }).check(); await q.getByRole("radio", { name: "Individual or sole trader" }).check(); await q.locator("input[name=purpose]").fill("Tax returns"); await q.locator("input[name=idDocNumber]").fill("AB1234567");
  await q.getByLabel("First names (all) *").fill("Jonas"); await q.getByLabel("Surname *").fill("Pirkėjas");
  await q.getByRole("button", { name: "Create client" }).click();
  await q.getByRole("heading", { name: "Jonas Pirkėjas" }).waitFor();

  const pay = async (date, amount, method) => {
    await q.goto(BASE + "/app/transactions?log=1#log");
    const f = q.getByTestId("log-dialog");
    if (!(await f.count())) await q.getByRole("link", { name: "Log Transaction" }).click();
    await f.locator("select[name=customerId]").selectOption({ label: "Jonas Pirkėjas" });
    await f.getByLabel("Incoming", { exact: true }).check(); await f.getByLabel("Bank reference / description").fill("INV-1");
    await f.getByLabel("Date").fill(date);
    await f.getByLabel("Amount", { exact: true }).fill(String(amount));
    await f.locator("select[name=method]").selectOption(method);
    await f.locator("input[name=occasional]").check();
    await f.getByRole("button", { name: "Record Transaction" }).click();
  };
  await pay("2027-08-01", 4000, "bank-transfer"); await q.getByText(/Needs review: Transaction for a client whose KYC isn.t complete/).first().waitFor(); await q.reload();
  await pay("2027-08-10", 4000, "bank-transfer"); await q.getByText(/Needs review/).first().waitFor(); await q.reload();
  await pay("2027-08-20", 4000, "bank-transfer"); await q.getByText(/Client checks required: 3 linked occasional transactions total €12,000/).first().waitFor();
  log("linked-transaction test: third €4,000 transaction triggers CDD");
  await q.reload();
  await pay("2027-08-21", 12000, "cash"); await q.getByText(/Cash transactions above €5,000 are not allowed/).first().waitFor();
  log("cash €12,000 blocked by the Lithuanian €5,000 cash limit");
  await q.reload();
  await pay("2027-08-21", 3000, "cash"); await q.getByText(/Cash transactions of €3,000 reach the €3,000 identification threshold/).first().waitFor();
  log("cash €3,000 triggers identification (Art. 19(4))");

  console.log("page errors:", errors);
  await b.close();
})().catch((e) => { console.error("✘", e.message); process.exit(1); });
