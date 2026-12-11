import { describe, expect, it } from "vitest";
import { ART_9_2_ITEMS, buildPolicy, buildProcedures, noArticles } from "./policy-builder";
import { defaultCountryProfile, parseCountryProfile } from "@/lib/rules/country-profile";

const input = (sectors: string[], onePersonFirm = false) => ({
  firm: { name: "JIP", sectors, memberState: "LT", onePersonFirm },
  officers: { complianceManager: "Anna", complianceOfficer: "Anna" },
  profile: defaultCountryProfile("LT"),
});

describe("Policy Builder (§11.3)", () => {
  it("has a section for every Art. 9(2) item", () => {
    const doc = buildPolicy(input(["ACCOUNTANT"]), 1, "2027-07-01");
    for (const item of ART_9_2_ITEMS) expect(doc.sections.map((s) => s.heading).join("|")).toContain(item.heading);
    expect(doc.sections).toHaveLength(ART_9_2_ITEMS.length + 1); // + Purpose and scope
    expect(doc.sections[0].id).toBe("purpose");
  });

  it("is tailored to sector and Country Profile", () => {
    const p = parseCountryProfile({ memberState: "LT", cashCapEUR: 5000, fiu: { name: "FNTT", channel: "portal" } });
    if (!p.ok) throw new Error();
    const text = JSON.stringify(buildPolicy({ ...input(["ESTATE_AGENT", "HVG_TRADER"]), profile: p.profile }, 1, "x"));
    expect(text).toMatch(/both the buyer and the seller/);
    expect(text).toMatch(/customer and on our supplier/);
    expect(text).toMatch(/€5,000 or more/);
    expect(text).toMatch(/FNTT/);
    const acc = JSON.stringify(buildPolicy(input(["ACCOUNTANT"]), 1, "x"));
    expect(acc).toMatch(/defending or representing the client in proceedings\. /);
    expect(acc).not.toMatch(/Art\. ?\d|Regulation \(EU\)/); // plain language: no article references
  });

  it("one-person firms: Art. 13 and 14 don't apply", () => {
    const text = JSON.stringify(buildPolicy(input(["ACCOUNTANT"], true), 1, "x"));
    expect(text).toMatch(/one-person firm/);
    expect(text).not.toMatch(/Art\. 14/);
  });

  it("noArticles removes article references, nested brackets included", () => {
    expect(noArticles("Both sides (Art. 19(6), 23). Cash (Art. 80 and national law).")).toBe("Both sides. Cash.");
  });

  it("procedures are generated and cover the key situations", () => {
    const doc = buildProcedures(input(["ACCOUNTANT"]), 1, "x");
    for (const id of ["red-flags", "edd", "sanctions", "incomplete", "ending", "staff"]) expect(doc.sections.map((s) => s.id)).toContain(id);
    expect(JSON.stringify(doc)).not.toMatch(/Art\. \d/); // staff procedures: no law references
  });

  it("shows '(not yet appointed)' instead of a blank officer name", () => {
    const text = JSON.stringify(buildPolicy({ ...input(["ACCOUNTANT"]), officers: { complianceManager: "", complianceOfficer: "" } }, 1, "x"));
    expect(text).toMatch(/\(not yet appointed\) is the Compliance Officer/);
  });

  it("risk assessment actions are a list, not a run-on sentence", () => {
    const doc = buildPolicy({ ...input(["ACCOUNTANT"]), riskActions: ["Do A.", "Do B."] }, 1, "x");
    expect(doc.sections.find((s) => s.id === "risk-management")?.blocks).toContainEqual({ list: ["Do A.", "Do B."] });
  });
});
