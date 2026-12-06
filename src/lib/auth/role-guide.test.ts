import { describe, expect, it } from "vitest";
import { CAPABILITIES, capabilitiesOf } from "./role-guide";

describe("role guide", () => {
  it("covers every capability exactly once per role", () => {
    const r = capabilitiesOf(["STAFF"]);
    expect(r.can.length + r.cannot.length).toBe(CAPABILITIES.length);
  });
  it("Staff can add clients but not see suspicion reports", () => {
    const r = capabilitiesOf(["STAFF"]);
    expect(r.can.map((c) => c.action)).toContain("client.edit");
    expect(r.cannot.map((c) => c.action)).toContain("case.view");
  });
  it("Owner and Compliance Officer together can do everything", () => {
    expect(capabilitiesOf(["OWNER", "COMPLIANCE_OFFICER"]).cannot).toEqual([]);
  });
  it("Read-only can only view", () => {
    expect(capabilitiesOf(["READ_ONLY"]).can.map((c) => c.action)).toEqual(["client.view"]);
  });
});
