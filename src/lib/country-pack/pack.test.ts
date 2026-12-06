import { describe, expect, it } from "vitest";
import { resolvePack, validLtPersonalCode, contactOf } from ".";

describe("Country Pack", () => {
  it("chooses the supervisor and report route from the profession (Lithuania)", () => {
    const acc = resolvePack("LT", "accountant", "2026-11-28");
    expect(contactOf(acc.get("supervisor"))!.name).toMatch(/FNTT/);
    expect(acc.get<{ via: string | null }>("strRoute").current!.value.via).toBeNull();
    const adv = resolvePack("LT", "advocate", "2026-11-28");
    expect(contactOf(adv.get("supervisor"))!.name).toMatch(/Lietuvos advokatūra/);
    expect(adv.get<{ via: string | null }>("strRoute").current!.value.via).toMatch(/Bar/);
  });
  it("switches record retention on 10 Jul 2027 and shows the change beforehand", () => {
    const before = resolvePack("LT", "accountant", "2027-07-09").get<number>("retentionYears");
    expect(before.current!.value).toBe(8);
    expect(before.upcoming!.value).toBe(5);
    expect(before.upcoming!.effectiveFrom).toBe("2027-07-10");
    expect(resolvePack("LT", "accountant", "2027-07-10").get<number>("retentionYears").current!.value).toBe(5);
  });
  it("falls back to EU rules, and keeps unconfirmed values flagged", () => {
    const de = resolvePack("DE", "accountant", "2026-11-28");
    expect(de.get<number>("fiuRequestDays").current!.sourceType).toBe("EU");
    expect(de.get("fiu").current!.sourceType).toBe("TBC");
    expect(resolvePack("LT", "accountant", "2026-11-28").get("cashCap").current!.sourceType).toBe("TBC");
  });
  it("validates a Lithuanian personal code", () => {
    expect(validLtPersonalCode("38703181745")).toBe(true);
    expect(validLtPersonalCode("38703181746")).toBe(false);
  });
});
