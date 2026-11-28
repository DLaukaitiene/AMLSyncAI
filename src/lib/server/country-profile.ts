import "server-only";
import type { Tx } from "./db";
import { countryProfileSchema, type CountryProfile } from "@/lib/rules/country-profile";
import { withCountryPack } from "@/lib/rules/national-suggestions";

/** Latest home-state Country Profile version for the firm (spec §3A). */
export async function currentProfile(tx: Tx, firmId: string, officeId: string | null = null): Promise<{ version: number; profile: CountryProfile; createdAt: Date; source: string | null }> {
  const v = await tx.countryProfileVersion.findFirst({
    where: { firmId, officeId },
    orderBy: { version: "desc" },
  });
  if (!v) throw new Error("Firm has no Country Profile");
  const firm = await tx.firm.findUnique({ where: { id: firmId }, select: { sectors: true } });
  return { version: v.version, profile: withCountryPack(countryProfileSchema.parse(v.data), firm?.sectors ?? []), createdAt: v.createdAt, source: v.source };
}
