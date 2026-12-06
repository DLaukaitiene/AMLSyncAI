import { describe, expect, it } from "vitest";
import { bwraDrift, needsEarlyReview, type BwraSources } from "./bwra-drift";

const src = (c: string[], nra: BwraSources["nra"] = { id: "LT-2023", contentVersion: 1 }): BwraSources => ({ highRiskListDate: "2026-01-29", highRiskCountries: c, nra });

describe("Business Risk Assessment drift", () => {
  it("nothing changed: no items", () => {
    expect(bwraDrift({ approved: { "c-pep": 1 }, now: { "c-pep": { value: 1, why: "1 PEP" } }, controlsNow: {}, sourcesThen: src(["IR"]), sourcesNow: src(["IR"]) })).toEqual([]);
  });
  it("higher risk in the data is flagged, lower is not", () => {
    const r = bwraDrift({ approved: { "c-pep": 1, "c-npo": 2 }, now: { "c-pep": { value: 3, why: "8 PEP clients." }, "c-npo": { value: 0, why: "" } }, controlsNow: {}, sourcesThen: null, sourcesNow: src([]) });
    expect(r).toHaveLength(1);
    expect(r[0].text).toMatch(/^PEP clients: higher.*8 PEP clients/);
  });
  it("a weaker control is flagged", () => {
    const r = bwraDrift({ approved: { "k-training": 2 }, now: {}, controlsNow: { "k-training": { value: 1, basis: "2 of 5 staff trained" } }, sourcesThen: null, sourcesNow: src([]) });
    expect(r[0].kind).toBe("control");
  });
  it("a country added to the list, with linked clients", () => {
    const r = bwraDrift({ approved: {}, now: {}, controlsNow: {}, sourcesThen: src(["IR"]), sourcesNow: src(["IR", "KE"]), clientsByCountry: { KE: 3 } });
    expect(r[0].text).toBe("Added to the EU high-risk country list: Kenya. 3 of your clients are linked to it.");
    expect(needsEarlyReview(r)).toBe(true);
  });
  it("a country removed alone doesn't bring the review forward", () => {
    const r = bwraDrift({ approved: {}, now: {}, controlsNow: {}, sourcesThen: src(["IR", "KE"]), sourcesNow: src(["IR"]) });
    expect(r[0].text).toMatch(/^Removed/);
    expect(needsEarlyReview(r)).toBe(false);
  });
  it("a new national risk assessment edition", () => {
    const r = bwraDrift({ approved: {}, now: {}, controlsNow: {}, sourcesThen: src([]), sourcesNow: src([], { id: "LT-2026", contentVersion: 1, periodCovered: "2026" }) });
    expect(r[0]).toMatchObject({ kind: "nra", text: "A new national risk assessment is available (2026)." });
  });
  it("NOT SURE answers are skipped", () => {
    expect(bwraDrift({ approved: { "c-pep": -1 }, now: { "c-pep": { value: 3, why: "" } }, controlsNow: {}, sourcesThen: null, sourcesNow: src([]) })).toEqual([]);
  });
});
