"use server";

import { programTrainingQuestion, syncAssignments } from "@/lib/server/training";
import { revalidatePath } from "next/cache";
import type { Sector } from "@prisma/client";
import type { ActionState } from "@/components/form";
import { requireUser, confirmFirst } from "@/lib/server/session";
import { withTenant } from "@/lib/server/db";
import { audit, changedFields } from "@/lib/server/audit";
import { flagProgramIfChanged } from "@/lib/server/program-changes";
import { upsertTask } from "@/lib/server/cdd";
import { SECTORS } from "@/lib/server/auth/flows";
import { acknowledgePolicy, approvePolicy, approveRiskAssessment, draftRiskAssessment, editPolicySection, generatePolicies, generatePrivacyDoc, saveRiskAnswers } from "@/lib/server/firm-docs";
import { CONTROL_QUESTIONS, RISK_QUESTIONS } from "@/lib/firm/risk-assessment";
import { toIsoDate } from "@/lib/rules/dates";
import { draftText } from "@/lib/server/ai";
import type { GeneratedDoc } from "@/lib/docs/model";
import type { Prisma } from "@prisma/client";


/** Company Profile: sector and number of staff. A new sector triggers a risk-assessment review. */
export async function saveFirmProfileAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const s = await requireUser("approve.compliance");
  const name = String(fd.get("name") ?? "").trim().slice(0, 200);
  if (name.length < 2) return { error: "Enter the company name.", fieldErrors: { name: ["Enter the company name."] } };
  // One sector per firm [6 Dec 2026].
  const sectors = fd.getAll("sectors").map(String).filter((x) => SECTORS.some(([v]) => v === x)).slice(0, 1) as Sector[];
  if (!sectors.length) return { error: "Choose your sector." };
  const sectorOther = sectors[0] === "OTHER" ? String(fd.get("sectorsOther") ?? "").trim().slice(0, 200) : "";
  if (sectors[0] === "OTHER" && !sectorOther) return { error: "Describe your activity.", fieldErrors: { sectorsOther: ["Describe your activity."] } };
  const size = Number(fd.get("size") || 0) || null;
  if (size !== null && !(Number.isInteger(size) && size >= 1)) return { error: "Number of staff: a whole number, at least 1 (you).", fieldErrors: { size: ["At least 1"] } };
  return withTenant(s.firm.id, async (tx) => {
    const before = await tx.firm.findUniqueOrThrow({ where: { id: s.firm.id } });
    const data = { name, sectors, sectorOther: sectorOther || null, size };
    const fields = changedFields({ name: before.name, sectors: before.sectors, sectorOther: before.sectorOther, size: before.size }, data);
    if (!fields.length) return { message: "Saved. Nothing changed." };
    await tx.firm.update({ where: { id: s.firm.id }, data });
    await audit(tx, { firmId: s.firm.id, userId: s.user.id, action: "update", objectType: "Firm", objectId: s.firm.id, fields });
    if (fields.includes("sectors")) await flagProgramIfChanged(tx, s.firm.id);
    const added = sectors.some((x) => !before.sectors.includes(x));
    if (added && before.sectors.length) {
      await upsertTask(tx, { firmId: s.firm.id, kind: "risk-assessment-review", objectType: "Firm", objectId: s.firm.id, dueOn: toIsoDate(new Date()), article: "Art. 10" });
    }
    revalidatePath("/app", "layout");
    return { message: added && before.sectors.length ? "Saved. Your sector changed: review your Business Risk Assessment." : "Saved." };
  });
}

export async function startRiskAssessmentAction(): Promise<ActionState> {
  const s = await requireUser("approve.compliance");
  await withTenant(s.firm.id, (tx) => draftRiskAssessment(tx, { firmId: s.firm.id, userId: s.user.id }));
  revalidatePath("/app/firm/risk-assessment");
  return { message: "Draft started." };
}

export async function saveAnswersAction(id: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const s = await requireUser("approve.compliance");
  const answers: Record<string, number> = {};
  for (const q of [...RISK_QUESTIONS, ...CONTROL_QUESTIONS]) {
    const v = fd.get(q.id);
    if (v !== null && v !== "") answers[q.id] = Number(v);
  }
  const r = await withTenant(s.firm.id, (tx) => saveRiskAnswers(tx, { firmId: s.firm.id, userId: s.user.id }, id, answers));
  revalidatePath("/app/firm/risk-assessment");
  return { message: r.unanswered.length ? `Saved. ${r.unanswered.length} question(s) still open.` : `Saved. Residual risk: ${r.overallResidual}. Ready for management approval.` };
}

export async function approveRiskAssessmentAction(id: string, fd?: FormData): Promise<ActionState> {
  const s = await requireUser("approve.management");
  { const c = confirmFirst(fd, "This approves the risk assessment on behalf of management and puts it in force. It replaces the current version."); if (c) return c; }
  const r = await withTenant(s.firm.id, (tx) => approveRiskAssessment(tx, { firmId: s.firm.id, userId: s.user.id }, id));
  if (!r.ok) return { error: r.error };
  revalidatePath("/app/firm/risk-assessment");
  return { message: "Approved. A review is scheduled in 12 months." };
}

export async function generatePoliciesAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const s = await requireUser("approve.compliance");
  if (!["firm", "ra", "country"].every((k) => fd.get(`ok-${k}`) === "on")) return { error: "Confirm that your Company Profile, risk assessment and Country Profile are up to date, or update them first." };
  await withTenant(s.firm.id, (tx) => generatePolicies(tx, { firmId: s.firm.id, userId: s.user.id }));
  revalidatePath("/app/firm/policies");
  return { message: "New drafts generated from your Company Profile, risk assessment and Country Profile." };
}

export async function editSectionAction(id: string, sectionId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const s = await requireUser("approve.compliance");
  await withTenant(s.firm.id, (tx) => editPolicySection(tx, { firmId: s.firm.id, userId: s.user.id }, id, sectionId, String(fd.get("text") ?? "")));
  revalidatePath("/app/firm/policies");
  return { message: "Section saved." };
}

export async function approvePolicyAction(id: string, fd?: FormData): Promise<ActionState> {
  const s = await requireUser("approve.management");
  { const c = confirmFirst(fd, "This approves the document on behalf of management and puts it in force. Staff will be asked to read and acknowledge it."); if (c) return c; }
  // A new approved AML Program version asks the approver whether staff redo "Our firm's AML Program" training.
  const newVersion = await withTenant(s.firm.id, async (tx) => { await approvePolicy(tx, { firmId: s.firm.id, userId: s.user.id }, id); await syncAssignments(tx, s.firm.id); return !!(await programTrainingQuestion(tx, s.firm.id)); });
  revalidatePath("/app/firm/policies");
  return { message: "Approved and in force. Staff are asked to read and acknowledge it." + (newVersion ? " Next: decide whether staff redo the AML Program training (above)." : "") };
}

export async function acknowledgeAction(id: string): Promise<ActionState> {
  const s = await requireUser();
  await withTenant(s.firm.id, (tx) => acknowledgePolicy(tx, { firmId: s.firm.id, userId: s.user.id }, id));
  revalidatePath("/app/firm/policies");
  return { message: "Thank you — acknowledgement recorded." };
}

/** AI rewrite of one draft section; marked AI-drafted, the original kept for the record (spec §11.12). */
export async function aiSectionAction(id: string, sectionId: string, back: string): Promise<ActionState> {
  const s = await requireUser("approve.compliance");
  return withTenant(s.firm.id, async (tx) => {
    const d = await tx.policyDocument.findUniqueOrThrow({ where: { id } });
    if (d.status !== "DRAFT") return { error: "Only a draft can be changed." };
    const doc = d.content as unknown as GeneratedDoc;
    const sec = doc.sections.find((x) => x.id === sectionId);
    if (!sec) return { error: "Section not found." };
    const firm = await tx.firm.findUniqueOrThrow({ where: { id: s.firm.id } });
    const current = sec.blocks.map((b) => ("p" in b ? b.p : "list" in b ? b.list.join("\n") : "")).join("\n\n");
    const r = await draftText(tx, { firmId: s.firm.id, userId: s.user.id }, "policy-section", id, { document: doc.title, section: sec.heading, sectors: firm.sectors, memberState: firm.homeState, currentText: current });
    if (!r.ok) return { error: r.error };
    const history = ((doc as unknown as { aiHistory?: unknown[] }).aiHistory ?? []).concat([{ sectionId, before: current, ai: r.text, at: new Date().toISOString(), by: s.user.id }]);
    const sections = doc.sections.map((x) => (x.id === sectionId ? { ...x, aiDrafted: true, blocks: r.text.split(/\n{2,}/).map((p) => ({ p: p.trim() })).filter((b) => b.p) } : x));
    await tx.policyDocument.update({ where: { id }, data: { content: { ...doc, sections, aiHistory: history } as unknown as Prisma.InputJsonValue } });
    await audit(tx, { firmId: s.firm.id, userId: s.user.id, action: "update", objectType: "PolicyDocument", objectId: id, fields: [sectionId, "aiDrafted"] });
    revalidatePath(back);
    return { message: "Section redrafted with AI and marked for review." };
  });
}

export async function generatePrivacyAction(kind: "privacy-notice" | "dpia"): Promise<ActionState> {
  const s = await requireUser("approve.compliance");
  await withTenant(s.firm.id, (tx) => generatePrivacyDoc(tx, { firmId: s.firm.id, userId: s.user.id }, kind));
  revalidatePath("/app/firm/privacy");
  return { message: "Draft generated." };
}

export async function setAiDraftingAction(on: boolean): Promise<ActionState> {
  const s = await requireUser("approve.compliance");
  await withTenant(s.firm.id, async (tx) => {
    await tx.firm.update({ where: { id: s.firm.id }, data: { aiDrafting: on } });
    await audit(tx, { firmId: s.firm.id, userId: s.user.id, action: "update", objectType: "Firm", objectId: s.firm.id, fields: ["aiDrafting"] });
  });
  revalidatePath("/app", "layout");
  return { message: on ? "AI drafting switched on." : "AI drafting switched off." };
}

const LOGO_MAX = 1024 * 1024;
/** PNG or JPEG, judged by the file's first bytes, not its name. */
function logoType(b: Buffer): "image/png" | "image/jpeg" | null {
  if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  return null;
}

/** Company logo for training certificates (Company Profile) [14 Dec 2026]. */
export async function uploadLogoAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const s = await requireUser("approve.compliance");
  const f = fd.get("logo");
  if (!(f instanceof File) || f.size === 0) return { error: "Choose an image.", fieldErrors: { logo: ["Choose an image."] } };
  if (f.size > LOGO_MAX) return { error: "The logo must be 1 MB or smaller.", fieldErrors: { logo: ["Too large."] } };
  const data = Buffer.from(await f.arrayBuffer());
  const type = logoType(data);
  if (!type) return { error: "Use a PNG or JPEG image.", fieldErrors: { logo: ["PNG or JPEG only."] } };
  await withTenant(s.firm.id, async (tx) => {
    await tx.firmLogo.upsert({ where: { firmId: s.firm.id }, create: { firmId: s.firm.id, data, type }, update: { data, type } });
    await audit(tx, { firmId: s.firm.id, userId: s.user.id, action: "update", objectType: "Firm", objectId: s.firm.id, fields: ["logo"] });
  });
  revalidatePath("/app/settings/company-profile");
  return { message: "Logo saved. It appears on training certificates." };
}

export async function removeLogoAction(): Promise<ActionState> {
  const s = await requireUser("approve.compliance");
  await withTenant(s.firm.id, async (tx) => {
    await tx.firmLogo.deleteMany({ where: { firmId: s.firm.id } });
    await audit(tx, { firmId: s.firm.id, userId: s.user.id, action: "delete", objectType: "Firm", objectId: s.firm.id, fields: ["logo"] });
  });
  revalidatePath("/app/settings/company-profile");
  return { message: "Logo removed." };
}
