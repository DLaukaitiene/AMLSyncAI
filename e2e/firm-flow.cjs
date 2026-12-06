/* eslint-disable @typescript-eslint/no-require-imports */
// Firm risk assessment and Policy Builder end-to-end (spec §4.1, §4.8, §11.2, §11.3).   CODE=… node e2e/firm-flow.cjs
const { chromium } = require("playwright");
const fs = require("fs");
const { BASE, log, signupFirm, submit, generateProgram } = require("./helpers.cjs");

(async () => {
  const b = await chromium.launch();
  const errors = [];
  const { p } = await signupFirm(b, { code: process.env.CODE, company: "Apskaita ir mokesčiai UAB", email: "owner@apskaita.lt", sector: "ACCOUNTANT" });
  p.on("pageerror", (e) => errors.push(e.message));

  // Company Profile: adding a sector triggers a risk-assessment review
  await p.goto(BASE + "/app/settings/firm");
  await p.getByLabel("Sector").selectOption("HVG_TRADER");
  await submit(p, "Save Company Profile", "review your Business Risk Assessment");
  await p.goto(BASE + "/app/calendar");
  await p.getByText("Review the Business Risk Assessment").waitFor();
  log("new sector → risk-assessment review task");

  // Risk assessment: Data check first; a new firm answers every question from its own knowledge
  await p.goto(BASE + "/app/firm/risk-assessment");
  await p.getByText("Step 1 of 6 · Data check").waitFor();
  await p.getByRole("radio", { name: /new firm/ }).click();
  await p.getByRole("button", { name: "Continue" }).click();
  await p.getByText(/Step 2 of 6 ·/).waitFor();
  const answerCards = async () => {
    for (const card of await p.locator("[data-testid^=q-]").all()) {
      const id = await card.getAttribute("data-testid");
      if (id === "q-geo") await card.getByRole("button", { name: "Links to Russia or Belarus" }).click(); // one very high factor
      else if (id.startsWith("q-k-")) await card.getByRole("radio", { name: "Yes" }).click();
      else await card.getByRole("radio").nth(1).click();
      await p.getByText("All answers saved").waitFor();
    }
  };
  for (let step = 0; step < 4; step++) {
    await answerCards();
    await p.getByRole("button", { name: "Next" }).click();
  }
  await p.getByTestId("bwra-review").waitFor();
  await answerCards(); // controls are filled in by AMLSync; only the independent review is asked here
  await p.getByTestId("risk-meter").first().waitFor();
  await submit(p, "Mark as checked", "Compliance Manager can now approve");
  await submit(p, "Approve", /In force: version 1/);
  const [dl] = await Promise.all([p.waitForEvent("download"), p.getByRole("link", { name: "Download PDF" }).first().click()]);
  const pdf = fs.readFileSync(await dl.path());
  if (pdf.subarray(0, 5).toString() !== "%PDF-" || pdf.length < 5000) throw new Error("bad PDF");
  log("risk assessment answered card by card, checked, approved; PDF", pdf.length, "bytes");

  // Policies
  await p.goto(BASE + "/app/firm/policies");
  await generateProgram(p, /Draft: AML\/CTF policy v1/);
  const draft = await p.locator("section", { hasText: "Draft: AML/CTF policy v1" }).innerText();
  for (const h of ["Risk assessment", "Customer due diligence", "Targeted financial sanctions", "Reporting of suspicions", "Outsourcing and reliance", "Record retention", "Compliance monitoring", "Employee integrity", "Internal communication", "Training"]) {
    if (!draft.includes(h)) throw new Error("policy missing " + h);
  }
  if (!/customer and on our supplier/.test(draft)) throw new Error("HVG text missing");
  log("policy draft covers every Art. 9(2) item and the HVG sector");
  const sec = p.locator("section", { hasText: "Draft: AML/CTF policy v1" });
  await sec.getByText("Edit sections").click();
  await sec.getByLabel("11. Training").fill("All staff complete AML training on joining and every year, plus a sector module for HVG sales staff.");
  await sec.getByRole("button", { name: "Save section" }).last().click();
  await p.getByText("plus a sector module for HVG sales staff").first().waitFor();
  log("section edited");
  await p.goto(BASE + "/app/settings/firm");
  await submit(p, "Switch AI drafting on", "AI drafting switched on.");
  await p.goto(BASE + "/app/firm/policies");
  await sec.getByText("Edit sections").click();
  await sec.getByRole("button", { name: "Improve with AI" }).first().click();
  await p.getByText("Section redrafted with AI").first().waitFor();
  await p.reload();
  await p.locator("section", { hasText: "Draft: AML/CTF policy v1" }).getByText("AI-drafted — review").first().waitFor();
  await p.getByText("Contains AI-drafted sections (marked)").first().waitFor();
  log("policy section improved with AI; marked on the approval screen");
  for (const title of ["AML/CTF policy", "AML/CTF procedures"]) {
    await p.locator("section", { hasText: `Draft: ${title} v1` }).getByRole("button", { name: "Approve and put in force" }).click();
    await p.getByRole("heading", { name: `In force: ${title} v1` }).waitFor();
  }
  log("policy and procedures approved and in force");
  await p.locator("section", { hasText: "In force: AML/CTF policy v1" }).getByRole("button", { name: /I have read and will follow this policy/ }).click();
  await p.locator("section", { hasText: "In force: AML/CTF policy v1" }).getByText("You acknowledged this version.").waitFor();
  log("acknowledged by the user");
  const [dl2] = await Promise.all([p.waitForEvent("download"), p.locator("section", { hasText: "In force: AML/CTF policy v1" }).getByRole("link", { name: "Download PDF" }).click()]);
  const pdf2 = fs.readFileSync(await dl2.path());
  if (pdf2.subarray(0, 5).toString() !== "%PDF-") throw new Error("bad policy PDF");
  fs.writeFileSync(process.env.PDF_OUT ?? "/dev/null", pdf2);
  log("policy PDF:", pdf2.length, "bytes");

  // New version: regenerating creates v2 draft while v1 stays in force
  await generateProgram(p, /Draft: AML\/CTF policy v2/);
  log("new version v2 drafted; v1 stays in force until approved");

  console.log("page errors:", errors);
  await b.close();
})().catch((e) => { console.error("✘", e.message); process.exit(1); });
