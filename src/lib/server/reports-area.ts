import "server-only";
import type { Tx } from "./db";
import { NEEDS_REVIEW_WHERE } from "@/lib/monitoring/rules";

/** Counts for the Reports & authorities tabs and the dashboard card. */
export async function tabCounts(tx: Tx) {
  const [flagged, toDecide, send, requests] = await Promise.all([
    tx.transaction.count({ where: NEEDS_REVIEW_WHERE }),
    tx.case.count({ where: { type: { not: "FIU_REQUEST" }, status: "open" } }),
    tx.report.count({ where: { status: "DRAFT" } }),
    tx.case.count({ where: { type: "FIU_REQUEST", status: "open" } }),
  ]);
  return { flagged, toDecide, suspicions: flagged + toDecide, send, requests };
}
