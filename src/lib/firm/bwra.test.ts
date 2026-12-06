import { describe, expect, it } from "vitest";
import { QUESTIONS, geoToScores, openQuestions, toScoringAnswers, visible } from "./bwra";

describe("business risk assessment flow", () => {
  it("shows only sector-relevant questions (an estate agent never sees nominee or goods-export questions)", () => {
    const shown = QUESTIONS.filter((q) => visible(q, "estate-agent")).map((q) => q.key);
    expect(shown).not.toContain("p-corporate");
    expect(shown).not.toContain("p-goods");
    expect(QUESTIONS.filter((q) => visible(q, "hvg-trader")).map((q) => q.key)).toContain("p-goods");
    expect(QUESTIONS.filter((q) => visible(q, "tcsp")).map((q) => q.key)).toContain("p-corporate");
  });
  it("a firm with complete data answers at most 6 questions", () => {
    const always = QUESTIONS.filter((q) => visible(q, "accountant") && !q.calculable && q.key !== "p-cash").length + 1 /* independent review */;
    expect(always).toBeLessThanOrEqual(6);
  });
  it("maps the combined countries question and merged cross-border onto the unchanged scoring", () => {
    expect(geoToScores([0, 3])).toEqual({ "g-highrisk": 1, "g-ru-by": 2 });
    const a = toScoringAnswers({ geo: { source: "USER", value: [] }, "c-nonresident": { source: "CALCULATED", value: 2 } }, "estate-agent");
    expect(a["g-highrisk"]).toBe(0);
    expect(a["g-crossborder"]).toBe(2);
    expect(a["p-corporate"]).toBe(0); // not applicable to estate agents
  });
  it("counts what's still open", () => {
    expect(openQuestions({}, "estate-agent").length).toBeGreaterThan(10);
  });
});
