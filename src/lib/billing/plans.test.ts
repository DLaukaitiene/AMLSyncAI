import { describe, expect, it } from "vitest";
import { spendLimitFor, spendLimitRaisable } from "./plans";

describe("paid-check limit per plan", () => {
  it("Solo has a fixed €150 cap; other plans use the firm's limit", () => {
    expect(spendLimitFor("solo", 90000)).toBe(15000);
    expect(spendLimitRaisable("solo")).toBe(false);
    expect(spendLimitFor("starter", 30000)).toBe(30000);
    expect(spendLimitFor("custom", 90000)).toBe(90000);
  });
});
