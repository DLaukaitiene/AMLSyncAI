import "server-only";
import type { Tx } from "./db";
import { currentProfile } from "./country-profile";
import { contactOf, professionOf, resolvePack } from "@/lib/country-pack";
import { toIsoDate } from "@/lib/rules/dates";

/** The firm's supervisor (from the Country Pack and its profession) and the deadline to report a Compliance Officer change. */
export async function supervisorContact(tx: Tx, firmId: string) {
  const { profile } = await currentProfile(tx, firmId);
  const firm = await tx.firm.findUniqueOrThrow({ where: { id: firmId }, select: { profession: true, sectors: true } });
  const pack = resolvePack(profile.memberState, professionOf(firm), toIsoDate(new Date()));
  const sup = contactOf(pack.get("supervisor"));
  return { name: sup?.name ?? profile.supervisors[0]?.name ?? null, email: sup?.email ?? null, coChangeDays: pack.get<number>("coChangeDays").current?.value ?? null };
}
