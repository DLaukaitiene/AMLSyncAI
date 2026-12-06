import { describe, expect, it } from "vitest";
import { TASK_KIND, taskHref } from "./labels";

describe("appointment tasks", () => {
  it("have a name and open Roles and Duties", () => {
    for (const kind of ["appoint-compliance-officer", "appoint-compliance-manager"]) {
      expect(TASK_KIND[kind]).toMatch(/^Appoint your Compliance (Officer|Manager)$/);
      expect(taskHref({ objectType: "Firm", objectId: "f1", kind })).toBe("/app/firm/governance");
    }
  });
});
