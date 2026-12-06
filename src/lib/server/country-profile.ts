import "server-only";
import type { Tx } from "./db";
import { countryProfileSchema, type CountryProfile } from "@/lib/rules/country-profile";
import { professionOf, resolvePack } from "@/lib/country-pack";
import { applyPack } from "@/lib/country-pack/apply";
import { toIsoDate } from "@/lib/rules/dates";
import { ensureNraLoaded } from "./nra-store";

/** Latest home-state Country Profile version for the firm (spec §3A). */
export async function currentProfile(tx: Tx, firmId: string, officeId: string | null = null): Promise<{ version: number; profile: CountryProfile; saved: CountryProfile; createdAt: Date; source: string | null }> {
  const v = await tx.countryProfileVersion.findFirst({
    where: { firmId, officeId },
    orderBy: { version: "desc" },
  });
  if (!v) throw new Error("Firm has no Country Profile");
  await ensureNraLoaded();
  const firm = await tx.firm.findUnique({ where: { id: firmId }, select: { sectors: true, profession: true } });
  const saved = countryProfileSchema.parse(v.data);
  const today = toIsoDate(new Date());
  // Country Pack facts applied on every read: AMLSync's corrections reach every firm at once.
  return { version: v.version, profile: applyPack(saved, resolvePack(saved.memberState, professionOf({ profession: firm?.profession, sectors: firm?.sectors ?? [] }), today), today), saved, createdAt: v.createdAt, source: v.source };
}
