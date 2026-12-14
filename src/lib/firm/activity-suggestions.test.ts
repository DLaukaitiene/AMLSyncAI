import { describe, expect, it } from "vitest";
import { activitySuggestions } from "./activity-suggestions";

describe("activitySuggestions", () => {
  it("no cash when the firm doesn't accept it", () => {
    expect(activitySuggestions({ usesCash: false, payments: [], goodsCases: [] })["p-cash"].value).toBe(0);
  });
  it("cash level from recorded cash transactions", () => {
    const small = activitySuggestions({ usesCash: true, payments: [{ method: "cash", amountEUR: 500 }], goodsCases: [] });
    expect(small["p-cash"].value).toBe(1);
    const often = activitySuggestions({ usesCash: true, payments: [{ method: "cash", amountEUR: 4000 }, { method: "cash", amountEUR: 5000 }], goodsCases: [] });
    expect(often["p-cash"].value).toBe(3);
    expect(often["p-cash"].why).toContain("€5,000");
  });
  it("crypto share of transactions", () => {
    const p = [...Array(9).fill({ method: "bank-transfer", amountEUR: 100 }), { method: "crypto", amountEUR: 100 }];
    expect(activitySuggestions({ usesCash: false, payments: p, goodsCases: [] })["p-crypto"].value).toBe(2);
    expect(activitySuggestions({ usesCash: false, payments: [], goodsCases: [] })["p-crypto"]).toBeUndefined();
  });
  it("sensitive goods share of goods cases", () => {
    const r = activitySuggestions({ usesCash: false, payments: [], goodsCases: [{ goodsCategory: "art" }, { goodsCategory: "motor-vehicle" }] });
    expect(r["p-goods"].value).toBe(3);
    expect(activitySuggestions({ usesCash: false, payments: [], goodsCases: [{ goodsCategory: "art" }] })["p-goods"].value).toBe(0);
  });
});
