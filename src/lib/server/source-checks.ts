import "server-only";
import { adminDb } from "./db";
import { EU_SOURCES, countrySources, isDue, nextDue, type Source } from "@/lib/backoffice/source-checks";

export type SourceRow = Source & { lastCheckedAt: Date | null; lastBy: string | null; lastOutcome: string | null; lastNote: string | null; due: Date; overdue: boolean };

/** Every source AMLSync checks, with its last check. Countries: where active firms are based. */
export async function sourceRows(): Promise<SourceRow[]> {
  const states = (await adminDb.firm.findMany({ where: { status: "active" }, select: { homeState: true } })).map((f) => f.homeState.toUpperCase());
  const sources = [...EU_SOURCES, ...countrySources(states)];
  const checks = await adminDb.sourceCheck.findMany({ where: { sourceKey: { in: sources.map((s) => s.key) } }, orderBy: { checkedAt: "desc" } });
  return sources.map((s) => {
    const last = checks.find((c) => c.sourceKey === s.key) ?? null;
    return { ...s, lastCheckedAt: last?.checkedAt ?? null, lastBy: last?.checkedBy ?? null, lastOutcome: last?.outcome ?? null, lastNote: last?.note ?? null, due: nextDue(last?.checkedAt ?? null, s.key), overdue: isDue(last?.checkedAt ?? null, new Date(), s.key) };
  });
}

/** When AMLSync last checked the sources a firm's Business Risk Assessment relies on (EU list, FATF, its national risk assessment). */
export async function lastSourceCheck(memberState: string): Promise<Date | null> {
  const keys = ["eu-high-risk", "fatf", `nra:${memberState.toUpperCase()}`];
  const rows = await Promise.all(keys.map((k) => adminDb.sourceCheck.findFirst({ where: { sourceKey: k }, orderBy: { checkedAt: "desc" }, select: { checkedAt: true } })));
  if (rows.some((r) => !r)) return null;
  return rows.reduce<Date>((min, r) => (r!.checkedAt < min ? r!.checkedAt : min), rows[0]!.checkedAt);
}
