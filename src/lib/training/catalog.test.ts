import { describe, expect, it } from "vitest";
import { MODULES, drawQuiz, moduleTitle, requiredModules, variantFor } from "./catalog";

const ctx = { country: "Lithuania", fiu: "FNTT", cashCap: 5000, retentionYears: 8, firmName: "Test UAB", coName: "Ona", firmRisk: "Medium", programVersion: 2, reportVia: null, programTrainingVersion: 2, sector: "estate" };

describe("training catalogue", () => {
  it("assigns 2 required modules to someone who works with clients, 3 to the Compliance Officer", () => {
    expect(requiredModules("client_facing", "estate-agent")).toEqual(["essentials", "our_program"]);
    expect(requiredModules("compliance_officer", "accountant")).toEqual(["essentials", "our_program", "co_deep"]);
    expect(requiredModules("compliance_officer", "accountant")).toContain("co_deep");
    expect(requiredModules("back_office", "accountant")).toEqual(["our_program"]);
    expect(variantFor("hvg-trader")).toBe("dealers");
  });
  it("every module has a quiz of 5–8 questions drawn from a pool, and country-aware content", () => {
    for (const m of MODULES) {
      const pool = m.quiz(ctx);
      expect(pool.length).toBeGreaterThanOrEqual(2 * m.ask); // a retry gets a genuinely different mix
      expect(new Set(pool.map((q) => q.id)).size).toBe(pool.length);
      const q = drawQuiz(pool, 7, m.ask);
      expect(q.length).toBe(m.ask);
      expect(m.ask).toBeGreaterThanOrEqual(5);
      expect(m.ask).toBeLessThanOrEqual(8);
    }
    expect(JSON.stringify(MODULES[0].sections(ctx))).toContain("€5,000");
  });
  it("every quiz answer exists and every question explains the answer", () => {
    for (const m of MODULES) for (const q of m.quiz(ctx)) {
      expect(q.options[q.answer]).toBeDefined();
      expect(q.why.length).toBeGreaterThan(10);
    }
  });
  it("has no law references or country names in lesson text", () => {
    const text = JSON.stringify(MODULES.map((m) => [m.sections({ ...ctx, country: "your country" }), m.scenario(ctx), m.summary]));
    expect(text).not.toMatch(/Art\.|Article \d|Annex|2024\/1624|Lithuania/);
  });
  it("ends AML essentials with a lesson for the firm's sector", () => {
    const essentials = MODULES.find((m) => m.key === "essentials")!;
    expect(essentials.sections(ctx).at(-1)?.title).toBe("For estate agents");
    expect(essentials.sections({ ...ctx, sector: "general" }).at(-1)?.title).toBe("In your business");
    expect(essentials.quiz(ctx).some((q) => q.id === "q-est1")).toBe(true);
  });
  it("keeps the titles of merged modules for old records", () => {
    expect(moduleTitle("sanctions_pep")).toBe("Sanctions and politically exposed persons (PEPs)");
    expect(moduleTitle("suspicious:estate")).toBe("AML for estate agents");
    expect(MODULES.some((m) => m.key.startsWith("suspicious:"))).toBe(false);
  });
});
