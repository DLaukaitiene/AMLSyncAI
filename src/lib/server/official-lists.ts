import "server-only";
import { createHash } from "node:crypto";
import { adminDb } from "./db";
import { importList } from "./screening-lists";
import { parseEuFsfCsv, type ParsedEntry } from "@/lib/screening/csv";
import { parseUnXml, unListDate } from "@/lib/screening/un-xml";

/**
 * Weekly download of the official sanctions lists shared by all firms [6 Dec 2026].
 * A list is loaded only when its content changed; the nightly re-screen then runs for every firm.
 * A download that fails, or looks too small next to the list in use, is not loaded: the list in
 * use stays active and the daily job's problem email tells AMLSync operations.
 */
export const OFFICIAL_LISTS = [
  {
    name: "EU consolidated financial sanctions",
    url: "https://webgate.ec.europa.eu/fsd/fsf/public/files/csvFullSanctionsList_1_1/content?token=dG9rZW4tMjAxNw",
    parse: (t: string) => ({ entries: parseEuFsfCsv(t), date: null as string | null }),
  },
  {
    name: "UN Security Council consolidated list",
    url: "https://scsanctions.un.org/resources/xml/en/consolidated.xml",
    parse: (t: string) => ({ entries: parseUnXml(t), date: unListDate(t) }),
  },
] as const;

/** Refuses a new version with under half the entries of the one in use, or almost none: likely a broken download. */
export function looksComplete(entries: ParsedEntry[], current: number): string | null {
  if (entries.length < 100) return `only ${entries.length} entries`;
  if (current && entries.length < current / 2) return `${entries.length} entries, the list in use has ${current}`;
  return null;
}

export async function refreshOfficialLists() {
  const out: Record<string, string> = {};
  const problems: string[] = [];
  for (const l of OFFICIAL_LISTS) {
    try {
      const res = await fetch(l.url, { signal: AbortSignal.timeout(120_000), headers: { "User-Agent": "AMLSync-list-loader" } });
      if (!res.ok) throw new Error(`download failed (HTTP ${res.status})`);
      const text = await res.text();
      const hash = createHash("sha256").update(text).digest("hex").slice(0, 12);
      const active = await adminDb.screeningList.findFirst({ where: { firmId: null, name: l.name, active: true }, select: { version: true, _count: { select: { entries: true } } } });
      if (active?.version.endsWith(hash)) { out[l.name] = "no change"; continue; }
      const { entries, date } = l.parse(text);
      const bad = looksComplete(entries, active?._count.entries ?? 0);
      if (bad) throw new Error(`not loaded: ${bad}`);
      const version = `${date ?? new Date().toISOString().slice(0, 10)} ${hash}`;
      await adminDb.$transaction((tx) => importList(tx, { firmId: null, kind: "SANCTIONS", name: l.name, version, entries }), { timeout: 240_000 });
      out[l.name] = `loaded ${entries.length} entries (${version})`;
    } catch (e) {
      problems.push(`${l.name}: ${(e as Error).message}`);
    }
  }
  if (problems.length) throw new Error(`${problems.join("; ")}. The lists in use stay active.${Object.keys(out).length ? ` Others: ${JSON.stringify(out)}` : ""}`);
  return out;
}
