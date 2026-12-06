"use server";

import { revalidatePath } from "next/cache";
import type { ActionState } from "@/components/form";
import { adminDb } from "@/lib/server/db";
import { adminAction, isActionError } from "@/lib/server/backoffice/access";
import { adminAudit } from "@/lib/server/backoffice/audit";
import { checkNraUpload } from "@/lib/country-pack/nra";
import { ensureNraLoaded } from "@/lib/server/nra-store";
import type { Prisma } from "@prisma/client";

const P = "/adminpage1&/content";

/** Uploads a national risk assessment edition (JSON). The newest per country is in force for every firm there. */
export async function uploadNraAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const a = await adminAction("content.edit", P); if (isActionError(a)) return a;
  const file = fd.get("file");
  const text = file instanceof File && file.size ? await file.text() : String(fd.get("json") ?? "");
  if (!text.trim()) return { error: "Choose the JSON file or paste its content." };
  if (text.length > 2_000_000) return { error: "The file is larger than 2 MB." };
  let parsed: unknown;
  try { parsed = JSON.parse(text); } catch { return { error: "This isn't valid JSON." }; }
  const r = checkNraUpload(parsed);
  if (!r.ok) return { error: `Not uploaded: ${r.problems.join(" ")}` };
  const n = r.nra;
  if (await adminDb.nraEdition.findUnique({ where: { editionId_contentVersion: { editionId: n.id, contentVersion: n.contentVersion } } })) {
    return { error: `${n.id} version ${n.contentVersion} is already uploaded. Raise contentVersion for a correction.` };
  }
  const row = await adminDb.nraEdition.create({ data: { editionId: n.id, memberState: n.memberState, contentVersion: n.contentVersion, content: n as unknown as Prisma.InputJsonValue, uploadedBy: a.email } });
  await adminAudit({ adminEmail: a.email, action: "content.nra-upload", targetType: "NraEdition", targetId: row.id, details: { edition: n.id, memberState: n.memberState, contentVersion: n.contentVersion } });
  await ensureNraLoaded(true);
  revalidatePath(P);
  return { message: `${n.id} version ${n.contentVersion} is now in force for firms in ${n.memberState}. Their sign-off of the earlier content no longer counts, so they'll be asked to review it again.` };
}
