/* eslint-disable @typescript-eslint/no-require-imports */
// Identification-only scope (service outside AMLR): CODE=… node e2e/scope-flow.cjs
const { chromium } = require("playwright");
const { BASE, log, signupFirm, submit, tab } = require("./helpers.cjs");

(async () => {
  const b = await chromium.launch();
  const errors = [];
  const { p } = await signupFirm(b, { code: process.env.CODE, company: "Teisininkai ir Ko", email: "owner@teisininkai.lt", sector: "LEGAL" });
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(BASE + "/app/clients/new");
  await p.getByRole("radio", { name: "Send the client a verification link (recommended)" }).check(); await p.getByRole("radio", { name: "Individual or sole trader" }).check(); await p.locator("input[name=purpose]").fill("Tax returns");
  await p.getByLabel("First names (all) *").fill("Petras");
  await p.getByLabel("Surname *").fill("Ginčas");
  await p.getByLabel("Email").fill("petras@example.lt");
  await p.getByRole("button", { name: "Create client" }).click();
  await p.getByRole("heading", { name: "Petras Ginčas" }).waitFor();
  const { execSync } = require("child_process");
  const mails = execSync(`psql -At "${process.env.DATABASE_URL}"`, { input: `SELECT count(*) FROM "DevEmail" WHERE "to" = 'petras@example.lt'` }).toString().trim();
  if (mails !== "1") throw new Error("✘ verification link not sent on create: " + mails);
  log("client created with an email: verification link sent straight away");
  await p.getByRole("link", { name: "Accept client", exact: true }).click(); await p.getByRole("button", { name: "Accept client", exact: true }).click();
  await p.getByText(/Can't accept yet/).first().waitFor();
  log("full due diligence: can't accept without verification and purpose");

  await p.getByTestId("more-actions").locator("summary").click();
  await p.getByRole("link", { name: "Record as identification only" }).click();
  await p.locator("select[name=scopeReason]").selectOption("litigation-only");
  await p.locator("input[name=scopeNote]").fill("Defence in a civil court case");
  await p.getByRole("button", { name: "Record as identification only", exact: true }).click();
  await p.getByText("Identification only", { exact: true }).first().waitFor();
  await p.getByRole("link", { name: "Close" }).click();
  await submit(p, "Accept client", /Accepted/);
  log("identification only (court proceedings): accepted after identification and screening, no verification needed");

  await p.getByTestId("more-actions").locator("summary").click();
  await p.getByRole("link", { name: "Stop identification only" }).click();
  await p.getByRole("button", { name: "Stop identification only", exact: true }).click();
  await p.getByText("the normal checks apply", { exact: false }).first().waitFor();
  await p.getByRole("link", { name: "Close" }).click();
  await p.getByRole("link", { name: "Accept client", exact: true }).waitFor();
  log("switched to full due diligence: the file reopens until full CDD is done");

  // New client files always start with full due diligence (no firm-wide default) [6 Dec 2026].
  // Ownership tracing per branch
  await p.goto(BASE + "/app/clients/new");
  await p.getByRole("radio", { name: "I'll fill in the details myself" }).check();
  await p.getByRole("radio", { name: "Company or other organisation" }).check(); await p.locator("input[name=purpose]").fill("Annual accounts");
  await p.getByLabel("Legal name *").fill("Šakos UAB");
  await p.getByRole("button", { name: "Create client" }).click();
  await p.getByRole("heading", { name: "Šakos UAB" }).waitFor();
  await tab(p, "directors");
  const addOwner = async (fill) => {
    await p.getByText("Add a director, shareholder or controller").click();
    const f = p.locator("details", { hasText: "Add a director, shareholder or controller" });
    await fill(f);
    await f.getByRole("button", { name: "Add", exact: true }).click();
    await p.getByText("Added. Beneficial owners and screening were updated.").first().waitFor();
    await p.reload();
  };
  await addOwner(async (f) => { await f.getByLabel("% held").fill("30"); await f.getByLabel("Company / legal entity").check(); await f.getByLabel("Legal name *").fill("Holdingas SIA"); });
  await addOwner(async (f) => { await f.getByLabel("% held").fill("50"); await f.getByLabel("First names (all) *").fill("Rūta"); await f.getByLabel("Surname *").fill("Savininkė"); });
  const br = p.getByTestId("ownership-branches");
  const t1 = await br.innerText();
  if (!/2 open branch\(es\), 50% of the client/.test(t1) || !/Holdingas SIA · no owners recorded · 30% of the client/.test(t1) || !/20% of its shares not accounted for/.test(t1)) throw new Error("✘ branches: " + t1);
  await tab(p, "overview");
  if (!(await p.getByText("Identify the beneficial owners or record the senior managing officials.").count())) throw new Error("✘ BO gate missing");
  await tab(p, "directors");
  log("open branches shown with their share: Holdingas SIA 30% (no owners), 20% unaccounted; beneficial owners not resolved");
  const row = br.locator("li", { hasText: "Holdingas SIA" });
  await row.getByText("No further look-through needed").click();
  await row.locator("select[name=reason]").selectOption("listed");
  await row.locator("input[name=note]").fill("Listed on Nasdaq Riga");
  await row.getByRole("button", { name: "Close branch" }).click();
  await br.getByText(/all branches closed/).waitFor();
  const t2 = await br.innerText();
  if (!/Closed: Listed on an EU regulated market/.test(t2) || !/Closed: open branches together are below 25%/.test(t2)) throw new Error("✘ after close: " + t2);
  await tab(p, "overview");
  if (await p.getByText("Identify the beneficial owners or record the senior managing officials.").count()) throw new Error("✘ BO gate still open");
  log("listed holding closed with a reason; the remaining 20% closes automatically (can't reach 25%); beneficial owner Rūta Savininkė resolved");
  // AI ownership draft from an uploaded shareholder register (AI_PROVIDER=mock)
  // AI drafting is on by default.
  await p.goto(BASE + "/app/clients/new");
  await p.getByRole("radio", { name: "I'll fill in the details myself" }).check();
  await p.getByRole("radio", { name: "Company or other organisation" }).check(); await p.locator("input[name=purpose]").fill("Annual accounts");
  await p.getByLabel("Legal name *").fill("Dokumentų UAB");
  await p.getByRole("button", { name: "Create client" }).click();
  await p.getByRole("heading", { name: "Dokumentų UAB" }).waitFor();
  const clientUrl = p.url().split("?")[0];
  require("fs").writeFileSync("/tmp/shareholders.pdf", "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n");
  await p.goto(clientUrl + "?tab=details");
  await p.getByTestId("ai-ownership").locator("summary").click();
  await p.getByTestId("ai-ownership").locator("input[type=file]").setInputFiles("/tmp/shareholders.pdf");
  await submit(p, "Upload", "Uploaded.");
  await p.goto(clientUrl + "?tab=verification#identity");
  const ai = p.getByTestId("ai-ownership");
  await ai.getByText("Draft the owners from a document (AI)").click();
  await submit(p, "Draft the owners", /The AI found 3 people and companies/);
  await p.reload();
  await p.getByTestId("ai-ownership-note").waitFor();
  const people = p.getByTestId("register-people");
  await people.getByText("Jonas Savininkas").waitFor();
  if (await people.locator("li", { hasText: "Petras Vadovas" }).getByRole("button", { name: "Add to ownership" }).count()) throw new Error("✘ director offered as owner");
  await people.locator("li", { hasText: "Jonas Savininkas" }).getByRole("button", { name: "Add to ownership" }).click();
  await people.locator("li", { hasText: "Jonas Savininkas" }).getByText("In the structure").waitFor();
  log("AI read the shareholder register: 3 found, owner Jonas Savininkas (60%) added after review; the director is not offered as an owner");
  console.log("page errors:", errors);
  await b.close();
})().catch((e) => { console.log("✘", e.message); process.exit(1); });
