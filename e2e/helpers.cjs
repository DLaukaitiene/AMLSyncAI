/* eslint-disable @typescript-eslint/no-require-imports */
const crypto = require("crypto");

const BASE = process.env.BASE ?? "http://localhost:3100";
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
function b32d(s) { let bits = 0, v = 0; const o = []; for (const c of s.replace(/\s/g, "")) { v = (v << 5) | B32.indexOf(c); bits += 5; if (bits >= 8) { o.push((v >>> (bits - 8)) & 255); bits -= 8; } } return Buffer.from(o); }
function totp(secret) { const b = Buffer.alloc(8); b.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000))); const h = crypto.createHmac("sha1", b32d(secret)).update(b).digest(); const o = h[h.length - 1] & 15; return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, "0"); }
async function lastMail(page, to) { await page.goto(BASE + "/dev/mailbox"); const t = await page.locator(`article[data-to="${to}"] pre`).first().innerText(); return t.match(/http\S+/)[0]; }
const log = (...a) => console.log("✔", ...a);

/** Signs up a firm and returns a page signed in as its Owner/Compliance Officer. */
async function signupFirm(browser, { code, company, email, sector, state = "LT" }, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 1000 } });
  const p = await ctx.newPage();
  await p.goto(BASE + "/signup");
  await p.getByLabel("Invitation code *", { exact: true }).fill(code);
  await p.getByLabel("Company name *", { exact: true }).fill(company);
  await p.getByLabel("EU country where your firm is established").fill(state);
  await p.locator("select[name=sector]").selectOption(sector);
  if (sector === "OTHER") await p.locator("input[name=sectorOther]").fill("Compliance software provider");
  await p.getByLabel("Number of staff (including you) *", { exact: true }).fill("1");
  await p.getByLabel("Your name *", { exact: true }).fill("Owner of " + company);
  await p.getByLabel("Company email *", { exact: true }).fill(email);
  await p.getByLabel("Password *", { exact: true }).fill("correct horse battery staple");
  await p.getByRole("button", { name: "Create account" }).click();
  await p.getByRole("heading", { name: "Check your email" }).waitFor();
  await p.goto(await lastMail(p, email));
  await p.getByRole("button", { name: "Confirm and continue" }).click();
  await p.getByRole("heading", { name: "Set up two-factor authentication" }).waitFor();
  await p.getByText("Can't scan?").click();
  const secret = (await p.locator("details code").innerText()).replace(/\s/g, "");
  await p.getByLabel("6-digit code").fill(totp(secret));
  await p.getByRole("button", { name: /Turn on/ }).click();
  await p.getByTestId("recovery-codes").waitFor();
  await p.getByRole("link", { name: /continue/ }).click();
  await p.getByRole("heading", { name: "Dashboard" }).waitFor();
  // Test firms get high screening limits; the monitoring suite tests the real defaults.
  if (process.env.DATABASE_URL && !opts.realLimits) {
    require("child_process").execSync(`psql -q "${process.env.DATABASE_URL}"`, { input: `UPDATE "Firm" SET "screenLimitMinute" = 100000, "screenLimitDay" = 100000, "screenLimitMonth" = 100000 WHERE "emailDomain" = '${email.split("@")[1]}'` });
  }
  return { p, ctx, secret };
}

/** Submits the form containing `buttonName` and waits for its status/alert message. */
async function submit(p, buttonName, expect) {
  // Accept / Refuse are links next to the client's name that open a pop-up with the form.
  if ((buttonName === "Accept client" || buttonName === "Refuse client") && !(await p.getByTestId("decision").count())) await p.getByRole("link", { name: buttonName, exact: true }).click();
  await p.getByRole("button", { name: buttonName, exact: true }).first().click();
  // Actions with consequences show a warning first: confirm it (the app no longer asks to re-authenticate).
  const box = p.getByTestId("confirm-box").first();
  const shown = await box.waitFor({ timeout: 4000 }).then(() => true, () => false);
  if (shown) await box.getByRole("button", { name: "Confirm" }).click();
  if (!expect) return;
  try {
    await p.getByText(expect).first().waitFor({ timeout: 15000 });
  } catch {
    const alerts = await p.locator("form [role=alert], form [role=status]").allInnerTexts();
    throw new Error(`Expected "${expect}" after "${buttonName}". Messages on page: ${JSON.stringify(alerts)}`);
  }
}

/** AML Program: open the generate panel, confirm the three sources are up to date, generate. */
async function generateProgram(p, expect) {
  await p.getByTestId("generate-program").waitFor();
  for (const l of ["Company Profile", "Business Risk Assessment", "Country Profile"]) await p.getByRole("checkbox", { name: new RegExp(l) }).check();
  await submit(p, "Generate drafts", expect);
}

/** Opens a <details> section by its summary text. Clicking the summary would close a section that is already open. */
async function openSection(p, summaryText) {
  const d = p.locator("details", { has: p.getByText(summaryText, { exact: true }) });
  if (await d.count()) await d.first().evaluate((el) => { el.open = true; });
}

/** Client file: open one of its tabs (the overview only shows the to-do box, tiles and the decision). */
async function tab(p, id) {
  const url = p.url().split("#")[0].split("?")[0];
  await p.goto(id === "overview" ? url : `${url}?tab=${id}`);
}

module.exports = { BASE, totp, lastMail, log, openSection, signupFirm, submit, generateProgram, tab };
