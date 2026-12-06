import { describe, expect, it } from "vitest";
import { MODULES, drawQuiz, requiredModules, variantFor } from "./catalog";

const ctx = { country: "Lithuania", fiu: "FNTT", cashCap: 5000, retentionYears: 8, firmName: "Test UAB", coName: "Ona", firmRisk: "Medium", programVersion: 2, reportVia: null };

describe("training catalogue", () => {
  it("assigns the 5 required modules to someone who works with clients, with the sector's suspicious-activity version", () => {
    expect(requiredModules("client_facing", "estate-agent")).toEqual(["essentials", "suspicious:estate", "sanctions_pep", "our_program", "data_tipping"]);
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
    expect(MODULES[0].sections(ctx).map((s) => s.body).join(" ")).toContain("€5,000");
  });
});
