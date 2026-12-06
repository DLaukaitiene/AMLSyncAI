import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("./db", () => ({ adminDb: {} }));
vi.mock("./screening-lists", () => ({ importList: vi.fn() }));
import { looksComplete } from "./official-lists";

const e = (n: number) => Array.from({ length: n }, () => ({ entityType: "person" as const, names: ["x"], normalized: ["x"], birthDates: [], countries: [], reference: null }));

describe("official list download safety check", () => {
  it("accepts a normal list", () => expect(looksComplete(e(5000), 4900)).toBeNull());
  it("refuses an almost empty download", () => expect(looksComplete(e(3), 0)).toMatch(/only 3/));
  it("refuses a list less than half the size of the one in use", () => expect(looksComplete(e(1000), 5000)).toMatch(/1000 entries/));
});
