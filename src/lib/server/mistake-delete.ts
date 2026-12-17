import "server-only";
import type { Tx } from "./db";
import { audit } from "./audit";
import { deleteBlob } from "./storage";
import { deleteDiditSessions } from "./didit";

type Ctx = { firmId: string; userId: string };

/**
 * "Added by mistake" deletes [17 Dec 2026]. Records must otherwise be kept for the retention period,
 * so this only works before anything that counts as a record exists: no decision on the client,
 * no transactions, deals, reports or shares. The audit log keeps who, when and the reason (no client data).
 */
export function cleanReason(raw: unknown): string | null {
  const r = String(raw ?? "").trim().replace(/\s+/g, " ").slice(0, 200);
  return r ? r : null;
}

/** Why the client can't be deleted as a mistake, or null when it can. */
export async function clientDeleteBlocker(tx: Tx, fileId: string): Promise<string | null> {
  const file = await tx.cddFile.findUnique({ where: { id: fileId }, select: { status: true, partyId: true } });
  if (!file) return "This client no longer exists.";
  if (file.status !== "OPEN") return "A decision was recorded on this client, so the file must be kept. End the relationship instead.";
  const p = file.partyId;
  if (await tx.transaction.count({ where: { customerId: p } })) return "This client has transactions, so the file must be kept. Refuse the client or end the relationship instead.";
  if (await tx.deal.count({ where: { clientId: p } })) return "This client has deals, so the file must be kept.";
  if (await tx.case.count({ where: { partyIds: { has: p } } })) return "This client is part of a report to the Compliance Officer, so the file must be kept.";
  if (await tx.clientShare.count({ where: { OR: [{ sourceFileId: fileId }, { importedFileId: fileId }] } })) return "This client file was shared with or from another firm, so it must be kept.";
  if (await tx.cddFile.count({ where: { partyId: p, id: { not: fileId } } })) return "This person or company has another client file, so it can't be deleted here.";
  if (await tx.ownershipLink.count({ where: { ownerId: p } })) return "This person or company is also listed as an owner or director of another client. Remove them there first.";
  return null;
}

/** Deletes a client added by mistake, with its people that belong to no one else. */
export async function deleteClientByMistake(tx: Tx, ctx: Ctx, fileId: string, reason: string): Promise<{ error?: string; blobKeys?: string[]; diditIds?: string[] }> {
  const blocker = await clientDeleteBlocker(tx, fileId);
  if (blocker) return { error: blocker };
  const file = await tx.cddFile.findUniqueOrThrow({ where: { id: fileId }, select: { partyId: true } });
  // The company's directors and owners that are linked to nothing else go too.
  const people = (await tx.ownershipLink.findMany({ where: { ownedId: file.partyId }, select: { ownerId: true } })).map((l) => l.ownerId);
  const lonely: string[] = [];
  for (const id of new Set(people)) {
    const elsewhere = await tx.ownershipLink.count({ where: { OR: [{ ownerId: id, ownedId: { not: file.partyId } }, { ownedId: id }] } });
    const own = (await tx.cddFile.count({ where: { partyId: id } })) + (await tx.transaction.count({ where: { customerId: id } })) + (await tx.case.count({ where: { partyIds: { has: id } } }));
    if (!elsewhere && !own) lonely.push(id);
  }
  const ids = [file.partyId, ...lonely];
  await tx.$executeRaw`SELECT set_config('app.retention_purge', 'on', true)`; // approvals of this file may be removed
  const riskIds = (await tx.clientRiskAssessment.findMany({ where: { cddFileId: fileId }, select: { id: true } })).map((r) => r.id);
  const objectIds = [...ids, fileId, ...riskIds];
  await tx.approval.deleteMany({ where: { objectId: { in: objectIds } } });
  await tx.task.deleteMany({ where: { objectId: { in: objectIds } } });
  const blobKeys = (await tx.document.findMany({ where: { partyId: { in: ids } }, select: { storageKey: true } })).map((d) => d.storageKey);
  await tx.document.deleteMany({ where: { partyId: { in: ids } } });
  await tx.portalLink.deleteMany({ where: { partyId: { in: ids } } });
  const diditIds = (await tx.diditSession.findMany({ where: { partyId: { in: ids } }, select: { diditSessionId: true } })).map((d) => d.diditSessionId);
  await tx.diditSession.deleteMany({ where: { partyId: { in: ids } } });
  await tx.party.deleteMany({ where: { id: { in: ids } } }); // cascades: CDD file, risk, screening, extracts, ownership links
  await audit(tx, { firmId: ctx.firmId, userId: ctx.userId, action: "delete", objectType: "CddFile", objectId: fileId, fields: ["added-by-mistake", `reason: ${reason}`] });
  return { blobKeys, diditIds };
}

/** After the database transaction: remove stored files and the identity-check sessions at the provider. */
export async function finishClientDelete(r: { blobKeys?: string[]; diditIds?: string[] }) {
  for (const k of r.blobKeys ?? []) await deleteBlob(k).catch(() => {});
  if (r.diditIds?.length) await deleteDiditSessions(r.diditIds).catch(() => []);
}

/** Why the transaction can't be deleted as a mistake, or null when it can. */
export function transactionDeleteBlocker(t: { monitorStatus: string; caseId: string | null; reviewedAt: Date | null }): string | null {
  if (t.caseId || t.monitorStatus === "investigated") return "This transaction is part of a report to the Compliance Officer, so it must be kept.";
  if (t.reviewedAt || t.monitorStatus === "cleared") return "This transaction was reviewed, so it must be kept with the review.";
  return null;
}

export async function deleteTransactionByMistake(tx: Tx, ctx: Ctx, id: string, reason: string): Promise<{ error?: string }> {
  const t = await tx.transaction.findUnique({ where: { id }, select: { monitorStatus: true, caseId: true, reviewedAt: true } });
  if (!t) return { error: "This transaction no longer exists." };
  const blocker = transactionDeleteBlocker(t);
  if (blocker) return { error: blocker };
  await tx.task.deleteMany({ where: { objectId: id } });
  await tx.transaction.delete({ where: { id } });
  await audit(tx, { firmId: ctx.firmId, userId: ctx.userId, action: "delete", objectType: "Transaction", objectId: id, fields: ["recorded-by-mistake", `reason: ${reason}`] });
  return {};
}
