import { describe, expect, it } from "vitest";
import { MODULES, type Ctx } from "./catalog";

const SECTORS = ["general", "estate", "accountants", "legal", "dealers", "metals"];
const ctx = (sector: string): Ctx => ({ country: "Testland", fiu: "the FIU", cashCap: 10000, retentionYears: 5, firmName: "Firm", coName: "Alex", firmRisk: "Medium", programVersion: 1, reportVia: null, programTrainingVersion: 1, sector });
const flat = (x: unknown): string => typeof x === "string" ? x : Array.isArray(x) ? x.map(flat).join(" ") : x && typeof x === "object" ? Object.values(x).map(flat).join(" ") : "";
const words = (t: string, min = 4) => t.toLowerCase().replace(/[^a-z0-9€ ]+/g, " ").split(/\s+/).filter((w) => w.length >= min);
const STOP = new Set(["with", "your", "that", "this", "they", "them", "their", "only", "from", "what", "when", "before", "until", "also", "into", "have"]);

// Every quiz answer must be taught in the module's own lesson, not in another module [14 Dec 2026].
describe("quiz answers are covered by their own lesson", () => {
  for (const sector of SECTORS) for (const m of MODULES) {
    const c = ctx(sector);
    const stem = (w: string) => (w.length >= 5 ? w.slice(0, 5) : w.replace(/s$/, ""));
    const lesson = new Set(words(flat(m.sections(c)), 3).map(stem));
    for (const q of m.quiz(c)) {
      it(`${m.key}/${sector}/${q.id}`, () => {
        const asked = new Set((q.q.match(/(?<=\s)[A-Z][a-z]+/g) ?? []).map((w) => stem(w.toLowerCase()))); // names from the question, e.g. "Maria"
        const missing = words(q.options[q.answer]).filter((w) => !STOP.has(w) && !lesson.has(stem(w)) && !asked.has(stem(w)));
        expect(missing, `${q.q} → ${q.options[q.answer]}`).toEqual([]);
      });
    }
  }
});
