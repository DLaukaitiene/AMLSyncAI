/* eslint-disable @typescript-eslint/no-require-imports */
// Monitoring and refresh (spec §4.5, §4A.5, §11.8–11.9).   CODE=… CRON_SECRET=… DATABASE_URL=… node e2e/monitoring-flow.cjs
const { chromium } = require("playwright");
const { execSync } = require("child_process");
const { BASE, log, openSection, signupFirm, submit, tab } = require("./helpers.cjs");
const sql = (q) => execSync(`psql "${process.env.DATABASE_URL}" -tAc ${JSON.stringify(q)}`).toString().trim();

(async () => {
  const b = await chromium.launch();
  const errors = [];
  const { p } = await signupFirm(b, { code: process.env.CODE, company: "Stebėsena UAB", email: "owner@stebesena.lt", sector: "ACCOUNTANT" });
  p.on("pageerror", (e) => errors.push(e.message));

  // Accepted client with email
  await p.goto(BASE + "/app/clients/new");
  await p.getByRole("radio", { name: "No, I'll fill in the details myself" }).check(); await p.getByRole("radio", { name: "Individual or sole trader" }).check(); await p.locator("input[name=purpose]").fill("Tax returns"); await p.locator("input[name=idDocNumber]").fill("AB1234567");
  await p.getByLabel("First names (all) *").fill("Rūta"); await p.getByLabel("Surname *").fill("Klientė");
  await p.getByLabel("Email").fill("ruta@example.lt");
  await p.getByLabel("Purpose and intended nature of the relationship").fill("Personal tax returns");
  await p.getByRole("button", { name: "Create client" }).click();
  await p.getByRole("heading", { name: "Rūta Klientė" }).waitFor();
  const fileUrl = p.url();
  const fileId = fileUrl.split("/").pop();
  await tab(p, "verification");
  await openSection(p, "Record a check done another way (in person, eID)");
  await p.locator("select[name=method]").selectOption("IN_PERSON");
  await p.getByLabel("Document type").fill("ID card"); await p.getByLabel("Document number").fill("AB1234567");
  await p.getByLabel("Why national eID wasn't used").fill("Met the client in the office");
  await submit(p, "Record verification", "Identity verification recorded.");
  await tab(p, "overview");
  await submit(p, "Accept client", /Accepted · Risk/);

  // Refresh due in 10 days → cron sends a refresh link
  sql(`UPDATE "CddFile" SET "nextRefreshOn" = (now() + interval '10 days')::date WHERE id = '${fileId}'`);
  const res = await (await b.newContext()).request.post(BASE + "/api/cron/refresh", { headers: { Authorization: `Bearer ${process.env.CRON_SECRET}` } });
  const body = await res.json();
  if (body.sent !== 1) throw new Error("cron: " + JSON.stringify(body));
  log("refresh job: link sent to the client", JSON.stringify(body));
  const bad = await (await b.newContext()).request.post(BASE + "/api/cron/refresh", { headers: { Authorization: "Bearer wrong" } });
  if (bad.status() !== 401) throw new Error("cron auth");

  // Client confirms nothing changed
  const c = await (await b.newContext()).newPage();
  await c.goto(BASE + "/dev/mailbox");
  const link = (await c.locator('article[data-to="ruta@example.lt"] pre').first().innerText()).match(/http\S+/)[0];
  await c.goto(link);
  await submit(c, "Send me a code", "We've sent a 6-digit code");
  await c.goto(BASE + "/dev/mailbox");
  const code = (await c.locator('article[data-to="ruta@example.lt"] pre').first().innerText()).match(/\b\d{6}\b/)[0];
  await c.goto(link);
  await c.getByLabel("6-digit code *").fill(code);
  await c.getByRole("button", { name: "Continue" }).click();
  await c.getByRole("heading", { name: "Has anything changed?" }).waitFor();
  await c.getByLabel(/nothing has changed since I last gave/i).check();
  await c.getByRole("button", { name: "Confirm nothing has changed" }).click();
  await c.getByRole("heading", { name: "Thank you" }).waitFor();
  await p.goto(fileUrl);
  const head = await p.locator("main p").nth(1).innerText();
  if (!/Next refresh 2031/.test(head)) throw new Error("not renewed: " + head);
  log("client confirmed nothing changed; clean screening → renewed automatically:", head);

  // Russia: services to a Russian-established company are blocked, even with an override
  await p.goto(BASE + "/app/clients/new");
  await p.getByRole("radio", { name: "No, I'll fill in the details myself" }).check();
  await p.getByRole("radio", { name: "Company or other organisation" }).check(); await p.locator("input[name=purpose]").fill("Annual accounts");
  await p.getByLabel("Legal name *").fill("Moskva Trading OOO");
  await p.getByLabel("Registered office country").fill("RU");
  await p.getByLabel("Nature of relationship").fill("Bookkeeping");
  await p.getByRole("button", { name: "Create client" }).click();
  await p.getByRole("heading", { name: "Moskva Trading OOO" }).waitFor();
  await p.getByText(/entities established in Russia are prohibited/).first().waitFor();
  await p.getByRole("link", { name: "Accept client", exact: true }).click();
  await p.getByLabel(/Reason to accept with open items/).fill("Long-standing client, small fees");
  await submit(p, "Accept client", /Cannot be overridden/);
  log("Russia rule pack: service to a Russian-established entity blocked, override refused");

  // Per-deal monitoring
  const deal = async (title, price) => {
    await p.goto(BASE + "/app/deals");
    const box = p.getByTestId("new-deal");
    if ((await box.getAttribute("open")) === null) await box.locator("summary").click();
    await box.locator("select[name=clientId]").selectOption({ label: "Rūta Klientė" });
    await box.getByLabel("Deal details").fill(title);
    await box.getByLabel("Price (EUR, optional)").fill(String(price));
    await box.getByRole("button", { name: "Record deal" }).click();
    return box.getByText(/Deal recorded\./).first().innerText();
  };
  await deal("2026 tax return", 2000);
  const msg = await deal("Advice on sale of company", 250000);
  if (!/Review needed: price €250,000 is more than twice/.test(msg)) throw new Error("no review: " + msg);
  log("new deal far above the client's earlier deals → review:", msg);

  // Screening limits (Solo plan: 5 per minute, 30 per day, 100 per month)
  const firmId = sql(`SELECT id FROM "Firm" WHERE name = 'Stebėsena UAB'`);
  sql(`UPDATE "Firm" SET plan = 'solo', "screenLimitMinute" = 5, "screenLimitDay" = 30, "screenLimitMonth" = 100 WHERE id = '${firmId}'`);
  sql(`DELETE FROM "ScreeningEvent" WHERE "firmId" = '${firmId}'`);
  sql(`INSERT INTO "ScreeningEvent" (id, "firmId", "partyId", source, "createdAt") SELECT gen_random_uuid(), '${firmId}', gen_random_uuid(), 'lists', now() - interval '5 minutes' FROM generate_series(1, 30)`);
  await p.goto(BASE + "/app/clients/new");
  await p.getByRole("radio", { name: "No, I'll fill in the details myself" }).check(); await p.getByRole("radio", { name: "Individual or sole trader" }).check(); await p.locator("input[name=purpose]").fill("Tax returns"); await p.locator("input[name=idDocNumber]").fill("AB1234567");
  await p.getByLabel("First names (all) *").fill("Over"); await p.getByLabel("Surname *").fill("Limit");
  await p.getByRole("button", { name: "Create client" }).click();
  await p.getByRole("heading", { name: "Over Limit" }).waitFor();
  const overLimitUrl = p.url() + "?tab=screening";
  await p.getByText(/haven't been screened yet/).first().waitFor();
  await p.getByText(/Request more screenings/).first().waitFor();
  await p.goto(overLimitUrl);
  await submit(p, "Screen again now (EU/UN lists, free)", "You've reached your screening limit (30 per day)");
  if (!sql(`SELECT count(*) FROM "SecurityEvent" WHERE "firmId" = '${firmId}' AND kind = 'screening-limit-day'`).match(/^[1-9]/)) throw new Error("no security event");
  await p.goto(BASE + "/app");
  await p.getByTestId("screening-usage").getByText(/30 of 30 today/).waitFor();
  await submit(p, "Request more screenings", "We'll raise your limit within 1 business day");
  if (!sql(`SELECT count(*) FROM "DevEmail" WHERE "to" = 'deimena@amlsync.com' AND subject LIKE '%asks for more screenings%'`).match(/^[1-9]/)) throw new Error("✘ no request email to operations");
  log("limit reached: dashboard shows usage; 'Request more screenings' emails operations");
  await submit(p, "Buy 30 more screenings (€10.00)", "30 more screenings added for this month (€10.00 on your next invoice)");
  await p.goto(BASE + "/app/billing");
  await p.getByTestId("screening-usage").getByText(/30 of 60 today/).waitFor();
  if (sql(`SELECT "amountCents" || '|' || "clientRef" FROM "CreditEntry" WHERE "firmId" = '${firmId}' AND "clientRef" = 'Extra screenings'`) !== "-1000|Extra screenings") throw new Error("✘ pack not charged");
  await p.goto(overLimitUrl);
  await submit(p, "Screen again now (EU/UN lists, free)", /screened against|No possible matches|possible match/);
  log("bought 30 more screenings for €10: today's limit 60, charged on the invoice, screening runs again at once");
  const alerts = sql(`SELECT count(*) FROM "DevEmail" WHERE "to" = 'deimena@amlsync.com' AND subject LIKE '%daily screening limit%'`);
  if (alerts !== "1") throw new Error("expected one alert email to AMLSync App, got " + alerts);
  log("30-per-day limit: party left unscreened, acceptance blocked, client told to contact us, one alert to AMLSync App");
  sql(`DELETE FROM "ScreeningEvent" WHERE "firmId" = '${firmId}'`);
  await p.goto(overLimitUrl);
  await p.getByRole("button", { name: "Screen again now (EU/UN lists, free)", exact: true }).click();
  await p.getByText(/Screened against/).first().waitFor();
  log("after the limit is raised / window passes, screening runs");

  console.log("page errors:", errors);
  await b.close();
})().catch((e) => { console.error("✘", e.message); process.exit(1); });
