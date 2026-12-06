"use server";

import { revalidatePath } from "next/cache";
import type { ActionState } from "@/components/form";
import { requireUser } from "@/lib/server/session";
import { withTenant } from "@/lib/server/db";
import { audit } from "@/lib/server/audit";
import { TRAINING_TYPES } from "@/lib/firm/responsibilities";
import { storeDocument } from "@/lib/server/storage";
import type { Tx } from "@/lib/server/db";

/** Stores the certificate files sent with the form; returns their ids, or the first problem. */
async function storeCertificates(tx: Tx, firmId: string, userId: string, fd: FormData): Promise<{ ids: string[]; error?: string }> {
  const ids: string[] = [];
  for (const f of fd.getAll("certificates")) {
    if (!(f instanceof File) || f.size === 0) continue;
    const r = await storeDocument(tx, { firmId, partyId: null, kind: "training-certificate", fileName: f.name, bytes: new Uint8Array(await f.arrayBuffer()), uploadedBy: `staff:${userId}` });
    if (!r.ok) return { ids, error: `${f.name}: ${r.error}` };
    ids.push(r.documentId);
  }
  return { ids };
}


export async function addExternalTrainingAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const s = await requireUser("approve.compliance");
  const title = String(fd.get("title") ?? "").trim();
  const date = String(fd.get("date") ?? "");
  const minutes = Math.round(Number(fd.get("durationMinutes")));
  const typeRaw = String(fd.get("type") ?? "other");
  const type = TRAINING_TYPES.some(([k]) => k === typeRaw) ? typeRaw : `other: ${typeRaw.replace(/^other:?\s*/, "").slice(0, 60)}`;
  if (title.length < 3) return { error: "Enter the training title.", fieldErrors: { title: ["Required."] } };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { error: "Enter the date.", fieldErrors: { date: ["Required."] } };
  if (!(minutes > 0 && minutes <= 60 * 24 * 10)) return { error: "Enter the duration in minutes.", fieldErrors: { durationMinutes: ["Minutes."] } };
  const attendees = fd.getAll("attendees").map(String);
  if (!attendees.length) return { error: "Tick who attended." };
  const r = await withTenant(s.firm.id, async (tx) => {
    const certs = await storeCertificates(tx, s.firm.id, s.user.id, fd);
    if (certs.error) return certs.error;
    const ids = new Set((await tx.user.findMany({ select: { id: true } })).map((u) => u.id));
    const row = await tx.externalTraining.create({
      data: {
        firmId: s.firm.id, title: title.slice(0, 200), provider: String(fd.get("provider") ?? "").trim().slice(0, 200) || null, type,
        date: new Date(date), durationMinutes: minutes, attendeeIds: attendees.filter((a) => ids.has(a)), notes: String(fd.get("notes") ?? "").trim().slice(0, 1000) || null, createdById: s.user.id, certificateIds: certs.ids,
      },
    });
    await audit(tx, { firmId: s.firm.id, userId: s.user.id, action: "create", objectType: "ExternalTraining", objectId: row.id, fields: certs.ids.length ? ["certificates"] : undefined });
    return null;
  });
  if (r) return { error: r };
  revalidatePath("/app/team/training");
  return { message: "Training recorded." };
}

/** Adds certificates to training already recorded. */
export async function addCertificatesAction(trainingId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const s = await requireUser("approve.compliance");
  const r = await withTenant(s.firm.id, async (tx) => {
    const t = await tx.externalTraining.findUniqueOrThrow({ where: { id: trainingId } });
    const certs = await storeCertificates(tx, s.firm.id, s.user.id, fd);
    if (certs.error) return certs.error;
    if (!certs.ids.length) return "Choose a file.";
    await tx.externalTraining.update({ where: { id: t.id }, data: { certificateIds: [...t.certificateIds, ...certs.ids] } });
    await audit(tx, { firmId: s.firm.id, userId: s.user.id, action: "update", objectType: "ExternalTraining", objectId: t.id, fields: ["certificates"] });
    return null;
  });
  if (r) return { error: r };
  revalidatePath("/app/team/training");
  return { message: "Certificate added." };
}
