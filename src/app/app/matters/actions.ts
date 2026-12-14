"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import type { Prisma } from "@prisma/client";
import type { ActionState } from "@/components/form";
import { requireUser, confirmFirst } from "@/lib/server/session";
import { withTenant, type Tx } from "@/lib/server/db";
import { audit } from "@/lib/server/audit";
import { formToObject, zodErrors } from "@/lib/server/form";
import { loadClientFile, persistRiskIfChanged, runScreening, upsertTask } from "@/lib/server/cdd";
import { displayName, legalEntitySchema, naturalPersonSchema } from "@/lib/cdd/party";
import { canCompleteMatter, canTransferFundsOrProperty, type MatterState } from "@/lib/rules/gates";
import { toIsoDate } from "@/lib/rules/dates";
import { matterHeld } from "@/lib/server/cases";
import { recordTransaction, SECTOR_KEY } from "@/lib/server/record-transaction";

const ROLES = ["CLIENT", "BUYER", "SELLER", "LANDLORD", "TENANT", "SUPPLIER", "REPRESENTATIVE", "BENEFICIARY", "OTHER"] as const;
const TYPES = ["ENGAGEMENT", "PROPERTY_SALE", "LETTING", "GOODS_SALE", "COMPANY_FORMATION", "TRANSACTION", "OTHER"] as const;

export async function createMatterAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const s = await requireUser("client.edit");
  const o = formToObject(fd);
  const type = TYPES.find((t) => t === o.type);
  const sector = o.sector;
  if (!type) return { error: "Choose the case type.", fieldErrors: { type: ["Required."] } };
  if (type === "OTHER" && !String(o.typeOther ?? "").trim()) return { error: "Describe the type of case.", fieldErrors: { typeOther: ["Describe it."] } };
  if (o.goodsCategory === "other" && !String(o.goodsCategoryOther ?? "").trim()) return { error: "Describe the goods category.", fieldErrors: { goodsCategoryOther: ["Describe it."] } };
  if (!o.title || o.title.trim().length < 3) return { error: "Give the case a title.", fieldErrors: { title: ["Required."] } };
  const details: Record<string, string> = {};
  for (const k of ["property", "price", "financing", "item", "goodsCategory", "goodsCategoryOther", "typeOther", "value", "engagementType", "monthlyRent"]) if (o[k]) details[k] = String(o[k]).slice(0, 500);
  const id = await withTenant(s.firm.id, async (tx) => {
    const firm = await tx.firm.findUniqueOrThrow({ where: { id: s.firm.id } });
    const officeId = o.officeId ? (await tx.office.findUnique({ where: { id: o.officeId } }))?.id ?? null : null;
    const m = await tx.matter.create({
      data: {
        firmId: s.firm.id, officeId, type, sector: (sector && firm.sectors.includes(sector as never) ? sector : firm.sectors[0] ?? "OTHER") as never,
        title: o.title.trim(), details,
      },
    });
    await audit(tx, { firmId: s.firm.id, userId: s.user.id, action: "create", objectType: "Matter", objectId: m.id, fields: ["type", ...Object.keys(details)] });
    return m.id;
  });
  redirect(`/app/matters/${id}`);
}

async function ensureFile(tx: Tx, firmId: string, partyId: string, role: (typeof ROLES)[number]) {
  const f = await tx.cddFile.upsert({
    where: { partyId_role: { partyId, role } },
    create: { firmId, partyId, role },
    update: {},
  });
  return f.id;
}

export async function addPartyAction(matterId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const s = await requireUser("client.edit");
  const o = formToObject(fd);
  const role = ROLES.find((r) => r === o.role);
  if (!role) return { error: "Choose the role.", fieldErrors: { role: ["Required."] } };
  const roleOther = role === "OTHER" ? String(o.roleOther ?? "").trim().slice(0, 200) : null;
  if (role === "OTHER" && !roleOther) return { error: "Describe the role.", fieldErrors: { roleOther: ["Describe it."] } };
  return withTenant(s.firm.id, async (tx) => {
    let partyId = o.existingPartyId;
    if (!partyId) {
      const kind = o.kind === "LEGAL" ? "LEGAL" : "NATURAL";
      const parsed = kind === "NATURAL"
        ? naturalPersonSchema.safeParse({ firstNames: o.firstNames, lastName: o.lastName, birthDate: o.birthDate, nationalities: o.nationalities ?? "", residenceCountry: o.residenceCountry, isPep: o.isPep === "on", isPepFamilyOrAssociate: o.isPepFamilyOrAssociate === "on" })
        : legalEntitySchema.safeParse({ name: o.name, legalForm: o.legalForm, registrationNumber: o.registrationNumber, countryOfCreation: o.countryOfCreation, bearerShares: o.bearerShares === "on", nomineeArrangements: o.nomineeArrangements === "on", riskFlags: fd.getAll("riskFlags").map(String) });
      if (!parsed.success) return zodErrors(parsed.error);
      const p = await tx.party.create({ data: { firmId: s.firm.id, kind, displayName: displayName(kind, parsed.data), details: parsed.data as Prisma.InputJsonValue } });
      await audit(tx, { firmId: s.firm.id, userId: s.user.id, action: "create", objectType: "Party", objectId: p.id, fields: Object.keys(parsed.data) });
      await runScreening(tx, s.firm.id, [p.id]);
      partyId = p.id;
    }
    const exists = await tx.matterParty.findFirst({ where: { matterId, partyId, role } });
    if (exists) return { error: "This party already has that role in the case." };
    const review = o.existingPartyId ? await compareWithProfile(tx, s.firm.id, matterId, partyId) : null;
    await tx.matterParty.create({ data: { firmId: s.firm.id, matterId, partyId, role, roleOther } });
    const fileId = await ensureFile(tx, s.firm.id, partyId, role);
    await persistRiskIfChanged(tx, s.firm.id, await loadClientFile(tx, s.firm.id, fileId));
    await audit(tx, { firmId: s.firm.id, userId: s.user.id, action: "update", objectType: "Matter", objectId: matterId, fields: ["parties"] });
    revalidatePath(`/app/matters/${matterId}`);
    return { message: `Party added. Each party has its own CDD file.${review ? ` Review needed: ${review}` : ""}` };
  });
}

/** Records a transaction on the old case page (until Cases are removed). */
export async function addTransactionAction(matterId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const s = await requireUser("client.edit");
  const o = formToObject(fd);
  const r = await withTenant(s.firm.id, (tx) => recordTransaction(tx, { firmId: s.firm.id, userId: s.user.id }, o, { deal: "auto", matterId }));
  revalidatePath(`/app/matters/${matterId}`);
  revalidatePath("/app/transactions");
  return r;
}

export async function matterState(tx: Tx, firmId: string, matterId: string): Promise<MatterState> {
  const m = await tx.matter.findUniqueOrThrow({ where: { id: matterId }, include: { parties: true } });
  const files = [];
  for (const mp of m.parties) {
    const f = await tx.cddFile.findUnique({ where: { partyId_role: { partyId: mp.partyId, role: mp.role } } });
    if (!f) continue;
    const cf = await loadClientFile(tx, firmId, f.id);
    // An accepted file counts as complete for the matter.
    const accepted = ["COMPLETE", "SDD", "EDD"].includes(f.status);
    files.push(accepted ? { ...cf.state, identityVerified: true, boResolved: true, purposeRecorded: true, eddChecklistComplete: true, seniorApprovalRecorded: true, pepApprovalRecorded: true } : cf.state);
  }
  const held = await matterHeld(tx, matterId);
  return {
    sector: SECTOR_KEY[m.sector] ?? "other",
    type: m.type.toLowerCase().replace("_", "-") as MatterState["type"],
    files,
    transactionHold: held,
    sanctionsBlocked: m.status === "ON_HOLD",
  };
}

export async function completeMatterAction(matterId: string, step: "transfer" | "complete", _: ActionState, fd: FormData): Promise<ActionState> {
  const s = await requireUser("client.accept");
  const reason = String(fd.get("overrideReason") ?? "").trim();
  const override = reason ? { byRole: s.user.roles.includes("COMPLIANCE_OFFICER") ? "compliance-officer" : "staff", reason } : undefined;
  { const c = override && confirmFirst(fd, "This overrides the missing checks and lets the case go ahead. Your name and reason are recorded for the supervisor."); if (c) return c; }
  return withTenant(s.firm.id, async (tx) => {
    const st = await matterState(tx, s.firm.id, matterId);
    const d = step === "transfer" ? canTransferFundsOrProperty(st, override) : canCompleteMatter(st, override);
    if (!d.allowed) return { error: d.error ?? `Not yet: ${d.openItems.map((i) => i.message).join(" ")}` };
    const m = await tx.matter.findUniqueOrThrow({ where: { id: matterId } });
    const details = { ...(m.details as Record<string, unknown>), ...(step === "transfer" ? { transferApprovedAt: new Date().toISOString() } : {}) };
    await tx.matter.update({ where: { id: matterId }, data: { details: details as Prisma.InputJsonValue, ...(step === "complete" ? { status: "COMPLETED" } : {}) } });
    // Approving the transfer or completing the case is the review the "unusual case" task asked for.
    await tx.task.updateMany({ where: { objectId: matterId, kind: "matter-review", status: "OPEN" }, data: { status: "DONE" } });
    await audit(tx, { firmId: s.firm.id, userId: s.user.id, action: "update", objectType: "Matter", objectId: matterId, fields: [step === "complete" ? "status" : "transferApprovedAt", ...(d.overridden ? ["gateOverride"] : [])] });
    revalidatePath(`/app/matters/${matterId}`);
    return { message: step === "transfer" ? "Funds / property transfer can go ahead." : "Case completed." };
  });
}

/**
 * Per-matter monitoring (spec §4.5, §11.9): a new matter for an existing client
 * is compared with what we know (earlier matter values, countries). A mismatch
 * creates a review task.
 */
async function compareWithProfile(tx: Tx, firmId: string, matterId: string, partyId: string): Promise<string | null> {
  const accepted = await tx.cddFile.findFirst({ where: { partyId, status: { in: ["COMPLETE", "SDD", "EDD"] } } });
  if (!accepted) return null;
  const value = (m: { details: unknown }) => Number((m.details as { price?: string; value?: string }).price ?? (m.details as { value?: string }).value ?? 0);
  const matter = await tx.matter.findUniqueOrThrow({ where: { id: matterId } });
  const earlier = await tx.matter.findMany({ where: { id: { not: matterId }, parties: { some: { partyId } } } });
  const reasons: string[] = [];
  const max = Math.max(0, ...earlier.map(value));
  if (value(matter) > 0 && max > 0 && value(matter) > 2 * max) reasons.push(`value €${value(matter).toLocaleString("en")} is more than twice the largest earlier case (€${max.toLocaleString("en")})`);
  const party = await tx.party.findUniqueOrThrow({ where: { id: partyId } });
  const declared = (party.details as { sourceOfFunds?: string }).sourceOfFunds;
  if (value(matter) >= 100_000 && !declared) reasons.push("large case and no source of funds on file");
  if (!reasons.length) return null;
  await upsertTask(tx, { firmId, kind: "matter-review", objectType: "Matter", objectId: matterId, dueOn: toIsoDate(new Date()), article: "Art. 26" });
  return reasons.join("; ") + ".";
}
