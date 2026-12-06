import { describe, expect, it } from "vitest";
import { MODULES, drawQuiz, moduleTitle, requiredModules, variantFor } from "./catalog";

const ctx = { country: "Lithuania", fiu: "FNTT", cashCap: 5000, retentionYears: 8, firmName: "Test UAB", coName: "Ona", firmRisk: "Medium", programVersion: 2, reportVia: null };

describe("training catalogue", () => {
  it("assigns 3 required modules to someone who works with clients: essentials, their sector's module and our AML Program", () => {
    expect(requiredModules("client_facing", "estate-agent")).toEqual(["essentials", "suspicious:estate", "our_program"]);
    expect(requiredModules("compliance_officer", "accountant")).toContain("co_deep");
    expect(requiredModules("back_office", "accountant")).toEqual(["our_program"]);
    expect(variantFor("hvg-trader")).toBe("dealers");
  });
  it("every module has a quiz of 5–8 questions drawn from a pool, and country-aware content", () => {
    for (const m of MODULES) {
      const pool = m.quiz(ctx);
      expect(pool.length).toBeGreaterThanOrEqual(5);
      const q = drawQuiz(pool, 7);
      expect(q.length).toBeGreaterThanOrEqual(5);
      expect(q.length).toBeLessThanOrEqual(8);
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
  it("keeps the titles of merged modules for old records", () => {
    expect(moduleTitle("sanctions_pep")).toBe("Sanctions and politically exposed persons (PEPs)");
  });
});
