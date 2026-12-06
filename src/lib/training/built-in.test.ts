import { describe, expect, it } from "vitest";
import { BUILT_IN_TRAINING, builtInByTitle, modulesForFirm } from "./built-in";

describe("built-in training", () => {
  it("every module has lessons, a knowledge check with valid answers, and a plain-text copy", () => {
    for (const m of BUILT_IN_TRAINING) {
      expect(m.lessons.length).toBeGreaterThan(0);
      expect(m.quiz.length).toBeGreaterThanOrEqual(3);
      for (const q of m.quiz) expect(q.options[q.answer]).toBeDefined();
      expect(m.content).toContain(m.lessons[0].title);
    }
  });

  it("finds a module by an earlier title", () => {
    expect(builtInByTitle("AML essentials under the EU AML Regulation")?.key).toBe("essentials");
  });

  it("gives core modules to everyone and sector modules only to that sector", () => {
    expect(modulesForFirm([]).map((m) => m.key)).toEqual(["essentials", "suspicion", "sanctions"]);
    expect(modulesForFirm(["ESTATE_AGENT"]).map((m) => m.key)).toContain("real-estate");
  });

  it("uses no law references or country names in the lessons", () => {
    const text = BUILT_IN_TRAINING.map((m) => m.content).join("\n");
    expect(text).not.toMatch(/Art\.|Article \d|Annex|2024\/1624|Lithuania/);
  });
});
