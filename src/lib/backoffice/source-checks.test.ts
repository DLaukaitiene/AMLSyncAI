import { describe, expect, it } from "vitest";
import { countrySources, isDue, nextDue } from "./source-checks";

describe("source checks", () => {
  it("never checked is due now", () => expect(isDue(null)).toBe(true));
  it("due 6 months after the last check", () => {
    expect(nextDue(new Date("2026-01-15T00:00:00Z")).toISOString().slice(0, 10)).toBe("2026-07-15");
    expect(isDue(new Date("2026-01-15T00:00:00Z"), new Date("2026-07-14T00:00:00Z"))).toBe(false);
    expect(isDue(new Date("2026-01-15T00:00:00Z"), new Date("2026-07-15T00:00:00Z"))).toBe(true);
  });
  it("FATF sources are also due after each plenary", () => {
    expect(nextDue(new Date("2026-01-15T00:00:00Z"), "fatf").toISOString().slice(0, 10)).toBe("2026-03-01");
    expect(nextDue(new Date("2026-03-02T00:00:00Z"), "eu-high-risk").toISOString().slice(0, 10)).toBe("2026-07-01");
    expect(nextDue(new Date("2026-11-05T00:00:00Z"), "fatf").toISOString().slice(0, 10)).toBe("2027-03-01");
    expect(nextDue(new Date("2026-01-15T00:00:00Z"), "eu-rules").toISOString().slice(0, 10)).toBe("2026-07-15");
  });
  it("two sources per country, once each", () => {
    expect(countrySources(["LT", "LV", "LT"]).map((s) => s.key)).toEqual(["nra:LT", "pack:LT", "nra:LV", "pack:LV"]);
  });
});
