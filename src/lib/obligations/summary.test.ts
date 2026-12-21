import { describe, expect, it } from "vitest";
import { summaryLines } from "./summary";
import type { ObligationStatus } from "./evaluate";

describe("summary email", () => {
  it("short bullets, most urgent first, no long explanations", () => {
    const st: ObligationStatus[] = [
      { id: "deals", state: "overdue", detail: "4 flagged transactions to review." },
      { id: "risk-assessment", state: "todo", detail: "Not approved yet.." },
      { id: "client-checks", state: "todo", detail: "3 clients not yet fully checked. Don't start work until they are." },
      { id: "training", state: "todo", detail: "1 person without AML training in the last 12 months." },
      { id: "records", state: "done", detail: "Everything is recorded automatically." },
    ];
    const { subject, text } = summaryLines("MyCompany", st, "https://app.example/app");
    expect(subject).toBe("AMLSync App: 1 thing needs action now");
    expect(text).toContain("Act now:\n- Transactions: 4 flagged, to review");
    expect(text).toContain("- Firm risk assessment: not done yet");
    expect(text).toContain("- Client checks: 3 clients not fully checked");
    expect(text).toContain("- Training: 1 person not trained this year");
    expect(text).not.toMatch(/minutes|Don't start/);
  });
});
