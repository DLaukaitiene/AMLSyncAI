import "server-only";
import { adminDb } from "./db";
import { setStoredNra, type Nra } from "@/lib/country-pack/nra";

const TTL_MS = 5 * 60_000;
let loadedAt = 0;

/** Loads the newest stored edition per country into the NRA lookup (cached for 5 minutes per server). */
export async function ensureNraLoaded(force = false): Promise<void> {
  if (!force && Date.now() - loadedAt < TTL_MS) return;
  try {
    const rows = await adminDb.nraEdition.findMany({ orderBy: { createdAt: "desc" }, select: { memberState: true, content: true } });
    const newest = new Map<string, Nra>();
    for (const r of rows) if (!newest.has(r.memberState)) newest.set(r.memberState, r.content as unknown as Nra);
    setStoredNra([...newest.values()]);
    loadedAt = Date.now();
  } catch {
    // Table not there yet (or the database is unreachable): the bundled content keeps working.
  }
}
