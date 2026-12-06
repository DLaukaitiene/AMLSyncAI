import { describe, expect, it } from "vitest";
import { nraCards, nraFor, nraReviewCurrent, ratingTone } from "./nra";

describe("national risk assessment content", () => {
  it("is scoped to the office's country, never borrowed from another", () => {
    expect(nraFor("LT")?.id).toBe("LT-NRA-2019-2022");
    expect(nraFor("LV")).toBeNull();
    expect(nraFor("DE")).toBeNull();
  });
  it("shows the firm's sector cards with related ones", () => {
    const lt = nraFor("LT")!;
    const acc = nraCards(lt, ["ACCOUNTANT"]);
    expect(acc.map((c) => c.key)).toEqual(["ACCOUNTANT"]);
    expect(acc[0].ml).toMatchObject({ overall: "high", score: 3.4 });
    expect(nraCards(lt, ["HVG_TRADER"]).map((c) => c.key)).toEqual(["HVG_TRADER", "PRECIOUS_METALS"]);
    expect(nraCards(lt, ["LEGAL"]).map((c) => c.key)).toEqual(["LEGAL"]);
    expect(nraCards(lt, ["LEGAL"], "notary office").map((c) => c.key)).toEqual(["LEGAL", "NOTARY"]);
  });
  it("a review counts only for the current edition and content version", () => {
    const lt = nraFor("LT")!;
    expect(nraReviewCurrent("LT", { edition: lt.id, contentVersion: lt.contentVersion })).toBe(true);
    expect(nraReviewCurrent("LT", { edition: lt.id, contentVersion: lt.contentVersion - 1 })).toBe(false);
    expect(nraReviewCurrent("LT", { edition: "own" })).toBe(false);
    expect(nraReviewCurrent("LV", { edition: "own" })).toBe(true);
  });
  it("colours ratings 1 green, 2 yellow, 2.6+ orange, 4 red", () => {
    expect([1, 2, 2.4, 2.6, 3.4, 4].map((s) => ratingTone(s))).toEqual(["green", "yellow", "yellow", "orange", "orange", "red"]);
  });
});

describe("stored NRA editions", () => {
  it("an uploaded edition replaces the bundled one for its country only", async () => {
    const { nraFor, setStoredNra, checkNraUpload } = await import("./nra");
    const base = nraFor("LT")!;
    const up = { ...base, contentVersion: base.contentVersion + 1 };
    const r = checkNraUpload(up);
    expect(r.ok).toBe(true);
    setStoredNra([up]);
    expect(nraFor("LT")!.contentVersion).toBe(base.contentVersion + 1);
    expect(nraFor("LV")).toBeNull();
    setStoredNra([]);
    expect(nraFor("LT")!.contentVersion).toBe(base.contentVersion);
  });
  it("rejects an upload with missing parts, in plain words", async () => {
    const { checkNraUpload } = await import("./nra");
    const r = checkNraUpload({ id: "X", memberState: "lt", sectorCards: {} });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.problems.join(" ")).toMatch(/memberState.*contentVersion/);
  });
});
