import { describe, expect, it } from "vitest";
import { matches } from "./search";

describe("search", () => {
  it("matches one letter, a whole word, any case and without accents", () => {
    expect(matches("Deimena Laukaitienė", "l")).toBe(true);
    expect(matches("Deimena Laukaitienė", "laukaitiene")).toBe(true);
    expect(matches("Šarūnas Žemaitis", "sarunas zem")).toBe(true);
    expect(matches("Example Ltd", "EXAMPLE")).toBe(true);
    expect(matches("Example Ltd", "x")).toBe(true);
    expect(matches("Example Ltd", "q")).toBe(false);
    expect(matches("Example Ltd", "")).toBe(true);
  });
});
