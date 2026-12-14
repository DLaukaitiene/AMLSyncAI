import { describe, expect, it } from "vitest";
import { parseDealForm } from "./form";

const fd = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };

describe("deal form", () => {
  it("ongoing: no end date, starts today when no start is given", () => {
    expect(parseDealForm(fd({ details: "Monthly bookkeeping", ongoing: "on", expectedTo: "2027-01-01" }), "2026-12-14").d).toMatchObject({ ongoing: true, expectedFrom: "2026-12-14", expectedTo: null });
  });
  it("a fixed period needs both dates", () => {
    expect(parseDealForm(fd({ expectedFrom: "2026-12-01" }), "2026-12-14").error).toMatch(/both dates/);
    expect(parseDealForm(fd({ expectedFrom: "2026-12-01", expectedTo: "2026-11-01" }), "2026-12-14").error).toMatch(/ends before/);
  });
  it("price must be a positive number", () => {
    expect(parseDealForm(fd({ priceEUR: "abc" }), "2026-12-14").field).toBe("priceEUR");
    expect(parseDealForm(fd({ priceEUR: "185000" }), "2026-12-14").d?.priceEUR).toBe(185000);
  });
});
