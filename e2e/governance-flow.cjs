/* eslint-disable @typescript-eslint/no-require-imports */
// Governance, training, integrity, whistleblowing, outsourcing, annual report, supervisor files (spec §4.1, §4.7, §11.1, §11.11).
//   CODE=… CRON_SECRET=… node e2e/governance-flow.cjs
const { chromium } = require("playwright");
const fs = require("fs");
const { unzipSync, strFromU8 } = require("fflate");
const { BASE, log, openSection, signupFirm, submit, lastMail, totp } = require("./helpers.cjs");

const PNG = Buffer.from("89504e470d0a1a0a0000000d4948445200000001000000010806000000" + "1f15c4890000000d49444154789c6360000002000100e221bc330000000049454e44ae426082", "hex");

(async () => {
  const b = await chromium.launch();
  const errors = [];
  const { p } = await signupFirm(b, { code: process.env.CODE, company: "Teisė ir apskaita UAB", email: "owner@teise.lt", sector: "ACCOUNTANT" });
  p.on("pageerror", (e) => errors.push(e.message));

  // One-person firm (the firm says it has 1 member of staff): Art. 13/14 hidden with reason
  await p.goto(BASE + "/app/settings/company-profile"); await p.getByLabel("Number of staff (including you)").fill("1"); await submit(p, "Save Company Profile", /^Saved/);
  await p.goto(BASE + "/app/firm/whistleblowing"); await p.getByText(/not needed in a one-person firm/).waitFor();
  await p.goto(BASE + "/app/firm/integrity"); await p.getByText(/don't apply to a one-person firm/).waitFor();
  log("one-person firm: whistleblowing and integrity hidden with the reason");

  await p.goto(BASE + "/app/settings/company-profile"); await p.getByLabel("Number of staff (including you)").fill("2"); await submit(p, "Save Company Profile", /^Saved/);
  // Invite Bob
  await p.goto(BASE + "/app/team");
  await p.getByLabel("Name *").fill("Viktor Malenko"); await p.getByLabel("Email *").fill("bob@teise.lt");
  await submit(p, "Send invitation", "Invitation sent");
  const q = await (await b.newContext()).newPage();
  q.on("pageerror", (e) => errors.push(e.message));
  await q.goto(await lastMail(q, "bob@teise.lt"));
  await q.getByLabel("Choose a password *").fill("another long passphrase 42");
  await q.getByRole("button", { name: "Accept invitation" }).click();
  await q.getByRole("heading", { name: "Set up two-factor authentication" }).waitFor();
  await q.getByText("Can't scan?").click();
  const bs = (await q.locator("details code").innerText()).replace(/\s/g, "");
  await q.getByLabel("6-digit code").fill(totp(bs)); await q.getByRole("button", { name: /Turn on/ }).click();
  await q.getByTestId("recovery-codes").waitFor(); await q.getByRole("link", { name: /continue/ }).click();
  await q.getByRole("heading", { name: "Dashboard" }).waitFor();

  // Integrity declaration by Bob
  await q.goto(BASE + "/app/firm/integrity");
  await q.getByText("Make declaration", { exact: true }).first().click();
  for (const n of ["convictions", "aml-sanctions", "pep"]) await q.locator(`input[name=${n}][value=no]`).check();
  await q.locator("input[name=understood][value=yes]").check();
  await q.getByLabel(/conflicts of interest/i).fill("My brother is a director of client Baltic Trade UAB");
  await submit(q, "Submit", "The Compliance Officer will follow up");
  await p.goto(BASE + "/app/firm/integrity"); await p.getByText(/conflict: My brother/).waitFor();
  log("integrity declaration with a conflict is flagged to the CO");

  // Staff screening (free, against the loaded lists): the colleague's name matches the TEST list
  // Runs automatically in the daily job (new staff, changed lists): no button on the page.
  await (await b.newContext()).request.get(BASE + "/api/cron/daily", { headers: { Authorization: `Bearer ${process.env.CRON_SECRET}` }, timeout: 300_000 });
  await p.reload();
  const staff = p.getByTestId("staff-screening");
  await staff.getByText("Possible match: review").waitFor();
  await staff.getByRole("radio", { name: "Not the same person" }).check();
  await staff.getByLabel("Reason *").fill("Different date of birth and nationality (Lithuanian, born 1990).");
  await submit(p, "Record review"); // the form goes away once reviewed, so wait for the new status
  await staff.getByText("Not the same person (reviewed)").waitFor();
  await staff.getByText(/Review: Different date of birth/).waitFor();
  log("staff screening: possible match found and cleared by the CO with a reason");

  // Anonymous whistleblowing
  await q.goto(BASE + "/app/firm/whistleblowing");
  await q.getByLabel("What do you want to report?", { exact: true }).fill("A colleague accepted €15,000 in cash from a client last week without recording it.");
  await submit(q, "Send report", "acknowledged within 7 days");
  if ((await q.goto(BASE + "/app/firm/whistleblowing")) && (await q.getByText("Received reports").count())) throw new Error("staff sees reports");
  await p.goto(BASE + "/app/firm/whistleblowing");
  await p.getByText("A colleague accepted €15,000").waitFor();
  if (!(await p.getByText("anonymous · received").count())) throw new Error("not anonymous");
  await submit(p, "Acknowledge", /anonymous · acknowledged/);
  log("anonymous whistleblowing report received and acknowledged; staff can't see reports");

  // Training: required modules are assigned automatically by role; completion needs the quiz and a signature
  await q.goto(BASE + "/app/firm/training");
  if ((await q.getByTestId("training-card").count()) < 2) throw new Error("✘ 2 required modules should be assigned automatically");
  for (const t of ["AML essentials", "Our firm's AML Program"]) await q.getByTestId("training-card").getByText(t).first().waitFor();
  await p.goto(BASE + "/app/team/training");
  await p.getByTestId("training-matrix").getByText("Viktor Malenko").waitFor();
  const row = p.getByTestId("training-matrix").locator("tr", { hasText: "Viktor Malenko" });
  await row.locator("summary", { hasText: "Add module" }).click();
  await row.getByLabel(/Optional module/).selectOption({ label: "Using AMLSync (product onboarding)" });
  await row.getByRole("button", { name: "Add" }).click();
  await row.getByText("Added.").waitFor();
  await q.goto(BASE + "/app/firm/training");
  await q.getByTestId("training-card").filter({ hasText: "Using AMLSync" }).getByRole("link", { name: "Start" }).click();
  for (let i = 0; i < 2; i++) await q.getByRole("button", { name: "Next" }).click();
  for (const g of await q.getByTestId("quiz").getByRole("radiogroup").all()) await g.getByRole("radio").first().click();
  await q.getByLabel(/confirm the statement above/).check();
  await q.getByRole("button", { name: "Submit and confirm" }).click();
  await q.getByTestId("training-done").waitFor();
  log("required training assigned automatically; optional module completed with quiz and signed attestation");

  // Outsourcing without notice → draft supervisor notice
  await p.goto(BASE + "/app/firm/outsourcing");
  await p.getByLabel("Provider *").fill("AMLSync UAB");
  await p.getByLabel("Tasks outsourced *").fill("Review of screening hits and EDD memo preparation");
  await submit(p, "Add", "a draft notice is in Reports");
  log("outsourcing added; supervisor notice drafted");

  // Appoint Bob as compliance officer → removal notice for the previous officer
  await p.goto(BASE + "/app/firm/governance");
  const ap = p.getByTestId("appointments");
  await ap.getByTestId("appointments-change").click();
  const sw = ap.getByRole("switch");
  if (await sw.isChecked()) await sw.uncheck();
  await ap.getByLabel("Compliance Officer", { exact: true }).selectOption({ label: "Viktor Malenko" });
  await ap.getByLabel("Reason for the change").first().fill("Workload: owner hands over the function");
  await ap.getByRole("button", { name: "Save" }).click();
  await p.getByText(/Viktor Malenko since/).waitFor();
  // Not confirmed until Viktor declares and accepts, so the supervisor notice waits too.
  await ap.getByTestId("not-accepted-compliance-officer").waitFor();
  if (await ap.getByTestId("inform-regulator-compliance-officer").count()) throw new Error("inform supervisor shown before the role was accepted");
  await p.goto(BASE + "/app/reports");
  if ((await p.getByText("Notice to supervisor").count()) < 2) throw new Error("expected 2 supervisor notices");
  log("officer change recorded; removal notice drafted (Reports has 2 supervisor notices)");

  // Annual report
  await p.goto(BASE + "/app/firm/annual-report");
  await submit(p, "Generate from system data", /Draft v1/);
  const ar = await p.locator("article").first().innerText();
  if (!/Training completed\s*1 of 2|1 of 2/.test(ar) && !/Training completion/.test(ar)) log("annual report training line:", ar.match(/Training[^\n]*/g));
  await submit(p, "Approve (Compliance Manager)", /Approved v1/);
  log("annual report generated from data and approved");

  // Client with a document → client supervisor file
  await p.goto(BASE + "/app/clients/new");
  await p.getByRole("radio", { name: "No, I'll fill in the details myself" }).check(); await p.getByRole("radio", { name: "Individual or sole trader" }).check(); await p.locator("input[name=purpose]").fill("Tax returns"); await p.locator("input[name=idDocNumber]").fill("AB1234567");
  await p.getByLabel("First names (all) *").fill("Jonas"); await p.getByLabel("Surname *").fill("Klientas");
  await p.getByRole("button", { name: "Create client" }).click();
  await p.getByRole("heading", { name: "Jonas Klientas" }).waitFor();
  const clientBase = p.url().split("?")[0];
  await p.goto(clientBase + "?tab=compliance");
  fs.writeFileSync("/tmp/id-card.png", PNG);
  await p.getByText("Or record a check you did yourself (free): in person or eID").click();
  await p.getByLabel("Copy of the ID document (optional)").setInputFiles("/tmp/id-card.png");
  await submit(p, "Upload", "Uploaded.");
  await p.goto(clientBase);
  await openSection(p, "More about this file");
  await p.getByRole("link", { name: /Download client file/ }).click(); await p.waitForURL(/\/app\/confirm/);
  const [dl] = await Promise.all([p.waitForEvent("download"), p.getByRole("link", { name: "Confirm and download" }).click()]);
  const zip = unzipSync(fs.readFileSync(await dl.path()));
  const names = Object.keys(zip);
  if (!names.includes("summary.pdf") || !names.includes("data.json") || !names.some((n) => n.startsWith("documents/id-"))) throw new Error("client zip: " + names);
  if (!Buffer.from(zip[names.find((n) => n.startsWith("documents/"))]).equals(PNG)) throw new Error("document differs");
  const data = JSON.parse(strFromU8(zip["data.json"]));
  if (JSON.stringify(data).includes("nationalIdEnc\":{")) throw new Error("encrypted blobs leaked");
  log("client supervisor file:", names.join(", "));

  // Inspection pack: summary, firm documents, registers and client files in one ZIP
  await p.goto(BASE + "/app/inspection-pack");
  await p.getByTestId("readiness").waitFor();
  await p.getByTestId("download-pack").click(); await p.waitForURL(/\/app\/confirm/);
  await p.getByRole("link", { name: "Confirm and prepare" }).click(); await p.waitForURL(/\/app\/inspection-pack/);
  await p.getByTestId("pack-ready").waitFor({ timeout: 120_000 });
  const [dl2] = await Promise.all([p.waitForEvent("download"), p.getByRole("link", { name: "Download prepared pack" }).click()]);
  const fz = Object.keys(unzipSync(fs.readFileSync(await dl2.path())));
  if (!fz.includes("00_Summary.pdf") || !fz.includes("01_Firm/annual-report-v1.pdf") || !fz.some((n) => n.startsWith("02_Registers/")) || !fz.some((n) => n.startsWith("03_Clients/"))) throw new Error("inspection pack: " + fz);
  log("inspection pack:", fz.length, "files");
  await p.goto(BASE + "/app/inspection-pack");
  await p.getByTestId("export-history").getByText("Inspection pack (ZIP)").waitFor();
  await p.goto(BASE + "/dev/mailbox");
  await p.getByText("AMLSync App: inspection evidence exported").first().waitFor();
  log("Owner notified of the export");

  // Signed-out request can't export
  const r = await (await b.newContext()).request.get(BASE + "/api/supervisor-file/firm", { maxRedirects: 0 });
  if (r.status() !== 404) throw new Error("anonymous export status " + r.status());
  log("signed-out export request: 404");

  console.log("page errors:", errors);
  await b.close();
})().catch((e) => { console.error("✘", e.message); process.exit(1); });
