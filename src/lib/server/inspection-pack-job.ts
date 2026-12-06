import "server-only";
import { adminDb, withTenant } from "./db";
import { audit } from "./audit";
import { afterExport } from "./export-guard";
import { buildPack, periodLabel, type Period } from "./inspection-pack";
import { deleteBlob, storeGenerated } from "./storage";
import { appUrl, sendEmail } from "./email";
import type { CurrentSession } from "./session";

/** A prepared pack stays downloadable this long, then it is deleted. */
export const PACK_KEEP_DAYS = 7;
/** A pack still "building" after this long has failed (the job was stopped). */
const STUCK_MINUTES = 15;

/**
 * Builds the Inspection pack after the request has answered, stores it encrypted,
 * and emails the person who asked when it is ready. Large firms no longer wait
 * on an open page for the ZIP.
 */
export async function buildPackInBackground(s: CurrentSession, exportId: string, p: Period, watermark: string) {
  const firmId = s.firm.id;
  try {
    const bytes = await withTenant(firmId, (tx) => buildPack(tx, firmId, p, s.user.name, watermark), { timeoutMs: 280_000 });
    const key = await storeGenerated(firmId, bytes);
    await withTenant(firmId, async (tx) => {
      await tx.inspectionExport.update({ where: { id: exportId }, data: { status: "done", storageKey: key, fileSize: bytes.length, finishedAt: new Date() } });
      await audit(tx, { firmId, userId: s.user.id, action: "export", objectType: "Firm", objectId: firmId, fields: ["inspection-pack", periodLabel(p)] });
    });
    await afterExport(s, "the Inspection pack");
    await sendEmail(s.user.email, "AMLSync App: your Inspection pack is ready",
      `Your Inspection pack (${periodLabel(p)}) is ready to download for ${PACK_KEEP_DAYS} days: ${appUrl("/app/inspection-pack#download")}`);
  } catch (e) {
    console.error("inspection pack build failed", e);
    await withTenant(firmId, (tx) => tx.inspectionExport.update({ where: { id: exportId }, data: { status: "failed", finishedAt: new Date() } })).catch(() => {});
    await sendEmail(s.user.email, "AMLSync App: your Inspection pack could not be prepared",
      `Something went wrong while preparing your Inspection pack. Please try again: ${appUrl("/app/inspection-pack#download")}`).catch(() => {});
  }
}

/** Daily: delete prepared packs older than PACK_KEEP_DAYS, and mark stuck builds as failed. */
export async function cleanUpPreparedPacks() {
  const old = await adminDb.inspectionExport.findMany({ where: { storageKey: { not: null }, finishedAt: { lt: new Date(Date.now() - PACK_KEEP_DAYS * 86400000) } } });
  for (const r of old) {
    await deleteBlob(r.storageKey!);
    await adminDb.inspectionExport.update({ where: { id: r.id }, data: { storageKey: null, status: "expired" } });
  }
  const stuck = await adminDb.inspectionExport.updateMany({ where: { status: "building", createdAt: { lt: new Date(Date.now() - STUCK_MINUTES * 60000) } }, data: { status: "failed", finishedAt: new Date() } });
  return { deleted: old.length, stuck: stuck.count };
}
