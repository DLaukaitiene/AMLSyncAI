"use server";

import { can } from "@/lib/auth/permissions";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import type { ActionState } from "@/components/form";
import { requireUser, confirmFirst } from "@/lib/server/session";
import { withTenant } from "@/lib/server/db";
import { audit } from "@/lib/server/audit";
import { encryptField } from "@/lib/server/crypto";
import { formToObject, zodErrors, actionError } from "@/lib/server/form";
import { acceptClient, closeIdentityTasks, endRelationship, reopenRefusedClient, loadClientFile, persistRiskIfChanged, runScreening } from "@/lib/server/cdd";
import { currentProfile } from "@/lib/server/country-profile";
import { displayName, legalEntitySchema, naturalPersonSchema } from "@/lib/cdd/party";
import { EDD_CHECKLIST } from "@/lib/rules/risk-scoring";
import { EU_CORE_VERSION } from "@/lib/rules/eu-core";
import { validateSmoFallback } from "@/lib/rules/beneficial-ownership";
import type { Prisma } from "@prisma/client";
import { createPortalLink, renewIfClean, revokePortalLink } from "@/lib/server/portal";
import { ensureSanctionsNotice, openDiscrepancy } from "@/lib/server/cases";
import { createIdvSession, DiditError, refreshDiditSession, screenWithDidit } from "@/lib/server/didit";
import { SCOPE_REASONS, scopeReasonsFor } from "@/lib/rules/cdd-scope";
import { formatEur } from "@/lib/didit/map";
import { currentPricesOrNull } from "@/lib/server/prices";
import { LOOK_THROUGH_REASONS } from "@/lib/rules/ownership-branches";
import { addPersonFromRegister, buySearchPack, refreshCompanyCheck, retrieveCompany, searchCompanyRegister } from "@/lib/server/kyb";
import { EMAIL_FAILED, EmailDeliveryError, sendEmail } from "@/lib/server/email";
import { cleanReason, deleteClientByMistake, finishClientDelete } from "@/lib/server/mistake-delete";
import { draftOwnershipFromDocument } from "@/lib/server/ai";
import { DOCUMENT_KINDS, storeDocument } from "@/lib/server/storage";


function readParty(fd: FormData, prefix = "") {
  const o = formToObject(fd);
  const get = (k: string) => o[prefix + k] ?? "";
  const kind = get("kind") === "LEGAL" ? "LEGAL" : "NATURAL";
  if (kind === "NATURAL") {
    return {
      kind,
      parsed: naturalPersonSchema.safeParse({
        firstNames: get("firstNames"), lastName: get("lastName"), birthDate: get("birthDate"), placeOfBirth: get("placeOfBirth"), otherNames: get("otherNames"),
        nationalities: get("nationalities"), residenceCountry: get("residenceCountry"), address: get("address"),
        occupation: get("occupation"), email: get("email"), phone: get("phone"), isPep: o[prefix + "isPep"] === "on",
        pepFunction: get("pepFunction"), pepLeftOfficeOn: get("pepLeftOfficeOn"), isPepFamilyOrAssociate: o[prefix + "isPepFamilyOrAssociate"] === "on",
        riskFlags: fd.getAll(prefix + "riskFlags").map(String), notes: get("notes"),
      }),
    } as const;
  }
  return {
    kind,
    parsed: legalEntitySchema.safeParse({
      name: get("name"), legalForm: get("legalForm"), otherNames: get("otherNames"), registrationNumber: get("registrationNumber"), lei: get("lei"),
      registeredOffice: get("registeredOffice"), principalPlaceOfBusiness: get("principalPlaceOfBusiness"), countryOfCreation: get("countryOfCreation"),
      principalPlaceOfBusinessCountry: get("principalPlaceOfBusinessCountry"),
      natureOfBusiness: get("natureOfBusiness"), bearerShares: o[prefix + "bearerShares"] === "on", nomineeArrangements: o[prefix + "nomineeArrangements"] === "on",
      riskFlags: fd.getAll(prefix + "riskFlags").map(String), notes: get("notes"),
    }),
  } as const;
}

async function refresh(tx: Parameters<Parameters<typeof withTenant>[1]>[0], firmId: string, fileId: string) {
  const cf = await loadClientFile(tx, firmId, fileId);
  await persistRiskIfChanged(tx, firmId, cf);
}

// ---------------------------------------------------------------------------

export async function createClientAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const s = await requireUser("client.edit");
  if (!["yes", "no", "oneoff"].includes(String(fd.get("viaLink")))) return { error: "Answer the first question: how do you get the client's details?" };
  const oneOff = fd.get("viaLink") === "oneoff";
  if (fd.get("kind") !== "NATURAL" && fd.get("kind") !== "LEGAL") return { error: "Choose: individual or company." };
  const { kind, parsed } = readParty(fd);
  if (!parsed.success) return zodErrors(parsed.error);
  const purpose = String(fd.get("purpose") ?? "").trim() || (oneOff ? "One-off sale" : "");
  if (!purpose) return { error: "Describe the purpose of the relationship.", fieldErrors: { purpose: ["Required."] } };
  const nationalId = String(fd.get("nationalId") ?? "").trim();
  // "I'll fill in the details myself" for a person means you checked their ID: record it now [17 Dec 2026].
  const idMethod = fd.get("idMethod") === "EID" ? "EID" : "IN_PERSON";
  const idDocType = String(fd.get("idDocType") ?? "").trim();
  const idDocNumber = String(fd.get("idDocNumber") ?? "").trim();
  const recordId = fd.get("viaLink") === "no" && kind === "NATURAL";
  if (recordId && !idDocNumber) return { error: "Enter the ID document number you checked.", fieldErrors: { idDocNumber: ["Required."] } };
  const taxId = String(fd.get("taxId") ?? "").trim();
  const viaLink = fd.get("viaLink");
  if (viaLink !== "yes" && viaLink !== "no" && viaLink !== "oneoff") return { error: "Answer the first question: how do you get the client's details?" };
  const linkEmail = String(fd.get("email") ?? "").trim().toLowerCase();
  if (viaLink === "yes" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(linkEmail)) return { error: "Enter the email the verification link goes to.", fieldErrors: { email: ["Required for the verification link."] } };
  const manualLevel = String(fd.get("manualRiskLevel") ?? "");
  const manualReason = String(fd.get("manualRiskReason") ?? "").trim();
  const manual = ["LOW", "MEDIUM", "HIGH"].includes(manualLevel) ? (manualLevel as RiskLevelDb) : null;
  if (manual && !can(s.user.roles, "risk.override")) return { error: "Only a Compliance Officer can set the risk rating by hand." };
  if (manual && !manualReason) return { error: "Give a written reason for the manual risk rating.", fieldErrors: { manualRiskReason: ["Required."] } };

  let fileId: string;
  let mailFailed = false;
  try {
  fileId = await withTenant(s.firm.id, async (tx) => {
    const party = await tx.party.create({
      data: {
        // One-off sale under the limit: no checks until a deal reaches it (record-transaction clears the flag) [17 Dec 2026].
        firmId: s.firm.id, kind, displayName: displayName(kind, parsed.data), details: (oneOff ? { ...parsed.data, oneOffBelowLimit: true } : parsed.data) as Prisma.InputJsonValue,
        bearerShares: kind === "LEGAL" && "bearerShares" in parsed.data ? parsed.data.bearerShares : false,
        nationalIdEnc: nationalId ? encryptField(s.firm.id, nationalId) : recordId && idDocNumber ? encryptField(s.firm.id, idDocNumber) : null,
        taxIdEnc: taxId ? encryptField(s.firm.id, taxId) : null,
      },
    });
    // New client files always start with full due diligence; identification only is chosen per file [6 Dec 2026].
    const file = await tx.cddFile.create({
      data: { firmId: s.firm.id, partyId: party.id, role: "CLIENT", purpose: purpose || null },
    });
    await audit(tx, { firmId: s.firm.id, userId: s.user.id, action: "create", objectType: "Party", objectId: party.id, fields: Object.keys(parsed.data) });
    if (recordId) {
      const v = await tx.identityVerification.create({
        data: {
          firmId: s.firm.id, partyId: party.id, method: idMethod, providerRef: idDocType || null,
          fallbackReason: idMethod === "EID" ? null : "Met in person: ID document seen", details: { documentType: idDocType }, verifiedAt: new Date(),
        },
      });
      await audit(tx, { firmId: s.firm.id, userId: s.user.id, action: "create", objectType: "IdentityVerification", objectId: v.id, fields: ["method"] });
    }
    await runScreening(tx, s.firm.id, [party.id]);
    // Register mismatch ticked: open the Art. 24 discrepancy case now so the 14-day deadline starts.
    if (parsed.data.riskFlags.includes("bo-register-mismatch")) {
      const { profile } = await currentProfile(tx, s.firm.id);
      await openDiscrepancy(tx, { firmId: s.firm.id, userId: s.user.id }, party.id, profile.boRegister?.name ?? "Central BO register", "Flagged when the client was added: what was found doesn't match the beneficial-owner register. Add the details.");
    }
    await refresh(tx, s.firm.id, file.id);
    if (manual) await recordRiskOverride(tx, s, file.id, manual, manualReason); // throws ManualRiskError → nothing is saved
    // Quickest path (market practice): send the client their verification link straight away.
    const email = (parsed.data as { email?: string }).email ?? (linkEmail || undefined);
    if (viaLink === "yes" && email) {
      try {
        await createPortalLink(tx, { firmId: s.firm.id, userId: s.user.id }, file.id, email);
      } catch (e) {
        if (!(e instanceof EmailDeliveryError)) throw e;
        // Keep the client; the link that never reached them is withdrawn so the page doesn't say "waiting".
        await tx.portalLink.updateMany({ where: { cddFileId: file.id, status: { in: ["SENT", "OPENED"] } }, data: { status: "REVOKED" } });
        mailFailed = true;
      }
    }
    return file.id;
  });
  } catch (e) {
    if (e instanceof ManualRiskError) return { error: e.message, fieldErrors: { manualRiskReason: [e.message] } };
    throw e;
  }
  redirect(`/app/clients/${fileId}${mailFailed ? "?mail=failed" : ""}`);
}

type RiskLevelDb = "LOW" | "MEDIUM" | "HIGH";
class ManualRiskError extends Error {}

/** Records a manual risk level next to the calculated one (spec §11.7). Both are kept. */
async function recordRiskOverride(tx: Parameters<Parameters<typeof withTenant>[1]>[0], s: Awaited<ReturnType<typeof requireUser>>, fileId: string, level: RiskLevelDb, reason: string) {
  const cf = await loadClientFile(tx, s.firm.id, fileId);
  if (cf.risk.factors.some((f) => f.forcesHigh) && level !== "HIGH") {
    throw new ManualRiskError("This client has a factor that legally requires enhanced checks; the level can't be lowered below High.");
  }
  const last = await persistRiskIfChanged(tx, s.firm.id, cf);
  await tx.clientRiskAssessment.create({
    data: {
      firmId: s.firm.id, cddFileId: fileId, calculated: last.calculated, final: level, score: last.score, factors: last.factors as Prisma.InputJsonValue,
      overrideReason: reason, overrideById: s.user.id, rulesetVersion: last.rulesetVersion, euCoreVersion: EU_CORE_VERSION, countryProfileVersion: cf.profileVersion,
    },
  });
  await audit(tx, { firmId: s.firm.id, userId: s.user.id, action: "update", objectType: "ClientRiskAssessment", objectId: fileId, fields: ["final", "overrideReason"] });
}

export async function updatePurposeAction(fileId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const s = await requireUser("client.edit");
  const purpose = String(fd.get("purpose") ?? "").trim();
  if (!purpose) return { fieldErrors: { purpose: ["Describe the purpose and intended nature (AMLR Art. 25)."] }, error: "Describe the purpose." };
  await withTenant(s.firm.id, async (tx) => {
    await tx.cddFile.update({ where: { id: fileId }, data: { purpose } });
    await audit(tx, { firmId: s.firm.id, userId: s.user.id, action: "update", objectType: "CddFile", objectId: fileId, fields: ["purpose"] });
  });
  revalidatePath(`/app/clients/${fileId}`);
  return { message: "Saved." };
}

/** One-off client under the limit: start the checks anyway (or the firm decides it's an ongoing relationship). */
export async function startChecksAction(fileId: string): Promise<ActionState> {
  const s = await requireUser("client.edit");
  await withTenant(s.firm.id, async (tx) => {
    const file = await tx.cddFile.findUniqueOrThrow({ where: { id: fileId }, include: { party: true } });
    const details = { ...((file.party.details as Record<string, unknown>) ?? {}), oneOffBelowLimit: false };
    await tx.party.update({ where: { id: file.partyId }, data: { details } });
    await audit(tx, { firmId: s.firm.id, userId: s.user.id, action: "update", objectType: "Party", objectId: file.partyId, fields: ["details.oneOffBelowLimit"] });
  });
  revalidatePath(`/app/clients/${fileId}`);
  return { message: "Checks started." };
}

/** Companies: the person acting for the company (signs or pays) has their ID and authority checked [17 Dec 2026]. */
export async function representativeCheckAction(fileId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const s = await requireUser("client.edit");
  const name = String(fd.get("repName") ?? "").trim();
  const how = String(fd.get("repHow") ?? "");
  if (!name) return { error: "Enter the person's name.", fieldErrors: { repName: ["Required."] } };
  if (!["IN_PERSON", "EID", "VERIFIED_OWNER"].includes(how)) return { error: "Choose how you checked their ID." };
  if (!fd.get("repAuthority")) return { error: "Confirm they may act for the company.", fieldErrors: { repAuthority: ["Required."] } };
  await withTenant(s.firm.id, async (tx) => {
    const file = await tx.cddFile.findUniqueOrThrow({ where: { id: fileId }, include: { party: true } });
    const details = { ...((file.party.details as Record<string, unknown>) ?? {}), representativeCheck: { name, how, at: new Date().toISOString(), byUserId: s.user.id } };
    await tx.party.update({ where: { id: file.partyId }, data: { details } });
    await audit(tx, { firmId: s.firm.id, userId: s.user.id, action: "update", objectType: "Party", objectId: file.partyId, fields: ["details.representativeCheck"] });
  });
  revalidatePath(`/app/clients/${fileId}`);
  return { message: "Recorded." };
}

export async function recordVerificationAction(fileId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const s = await requireUser("client.edit");
  const method = String(fd.get("method"));
  if (!["EID", "IN_PERSON", "DOCUMENT_NFC_LIVENESS"].includes(method)) return { error: "Choose how identity was verified." };
  const documentType = String(fd.get("documentType") ?? "").trim();
  const documentNumber = String(fd.get("documentNumber") ?? "").trim();
  const fallbackReason = String(fd.get("fallbackReason") ?? "").trim();
  if (method !== "EID" && !fallbackReason) {
    return { error: "Explain why national eID wasn't used.", fieldErrors: { fallbackReason: ["Required when eID isn't used (AMLA CDD RTS order of preference)."] } };
  }
  if (method !== "EID" && (!documentType || !documentNumber)) return { error: "Enter the ID document type and number.", fieldErrors: { documentNumber: ["Required."] } };
  await withTenant(s.firm.id, async (tx) => {
    const file = await tx.cddFile.findUniqueOrThrow({ where: { id: fileId } });
    const v = await tx.identityVerification.create({
      data: {
        firmId: s.firm.id, partyId: file.partyId, method: method as "EID" | "IN_PERSON" | "DOCUMENT_NFC_LIVENESS",
        assuranceLevel: String(fd.get("assuranceLevel") ?? "") || null, provider: String(fd.get("provider") ?? "") || null,
        providerRef: documentType ? `${documentType}` : null, fallbackReason: method === "EID" ? null : fallbackReason, verifiedAt: new Date(),
      },
    });
    if (documentNumber) {
      await tx.party.update({ where: { id: file.partyId }, data: { nationalIdEnc: encryptField(s.firm.id, documentNumber) } });
    }
    await closeIdentityTasks(tx, file.partyId);
    await audit(tx, { firmId: s.firm.id, userId: s.user.id, action: "create", objectType: "IdentityVerification", objectId: v.id, fields: ["method"] });
    await refresh(tx, s.firm.id, fileId);
  });
  revalidatePath(`/app/clients/${fileId}`);
  return { message: "ID check recorded." };
}

export async function recordExtractAction(fileId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const s = await requireUser("client.edit");
  const register = String(fd.get("register") ?? "").trim();
  const extractDate = String(fd.get("extractDate") ?? "").trim();
  const notes = String(fd.get("notes") ?? "").trim();
  if (!register) return { error: "Enter which register the extract is from.", fieldErrors: { register: ["Required."] } };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(extractDate)) return { error: "Enter the extract date.", fieldErrors: { extractDate: ["Use YYYY-MM-DD."] } };
  await withTenant(s.firm.id, async (tx) => {
    const file = await tx.cddFile.findUniqueOrThrow({ where: { id: fileId } });
    const x = await tx.registryExtract.create({
      data: { firmId: s.firm.id, partyId: file.partyId, register, source: "UPLOADED_EXTRACT", data: { extractDate, notes }, retrievedAt: new Date() },
    });
    await audit(tx, { firmId: s.firm.id, userId: s.user.id, action: "create", objectType: "RegistryExtract", objectId: x.id, fields: ["register"] });
    await refresh(tx, s.firm.id, fileId);
  });
  revalidatePath(`/app/clients/${fileId}`);
  return { message: "Register extract recorded. Compare it with the client's declaration; a mismatch opens a discrepancy." };
}

/** Adds a shareholder or controller to any entity in the tree (spec §4.2 BO tree). */
export async function addOwnerAction(fileId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const s = await requireUser("client.edit");
  const ownedId = String(fd.get("ownedId"));
  const lt = fd.get("linkType");
  const linkType = lt === "CONTROL" ? "CONTROL" : lt === "DIRECTOR" ? "DIRECTOR" : "SHAREHOLDING";
  const pctRaw = String(fd.get("pct") ?? "").trim();
  const pct = pctRaw === "" ? null : Number(pctRaw);
  if (linkType === "SHAREHOLDING" && (pct === null || !(pct > 0 && pct <= 100))) {
    return { error: "Enter the percentage held (more than 0, at most 100).", fieldErrors: { pct: ["0–100"] } };
  }
  const controlDescription = String(fd.get("controlDescription") ?? "").trim();
  if (linkType === "CONTROL" && !controlDescription) {
    return { error: "Describe how control is exercised.", fieldErrors: { controlDescription: ["e.g. appoints the majority of the board"] } };
  }
  const { kind, parsed } = readParty(fd, "owner.");
  if (!parsed.success) return zodErrors(parsed.error);
  if (linkType === "CONTROL" && kind !== "NATURAL") return { error: "Control by other means is held by a natural person." };
  if (linkType === "DIRECTOR" && kind !== "NATURAL") return { error: "A director is a person." };

  try {
   await withTenant(s.firm.id, async (tx) => {
    const tree = await loadClientFile(tx, s.firm.id, fileId).then((cf) => cf.tree);
    if (!tree.parties.has(ownedId)) throw new Error("Not in this client's structure");
    const existing = tree.links.filter((l) => l.ownedId === ownedId && l.type === "SHAREHOLDING").reduce((a, l) => a + Number(l.pct ?? 0), 0);
    if (pct !== null && existing + pct > 100.0001) throw new Error(`Shareholdings would add up to ${existing + pct}%.`);
    const owner = await tx.party.create({
      data: { firmId: s.firm.id, kind, displayName: displayName(kind, parsed.data), details: parsed.data as Prisma.InputJsonValue, bearerShares: kind === "LEGAL" && "bearerShares" in parsed.data ? parsed.data.bearerShares : false },
    });
    const link = await tx.ownershipLink.create({
      data: { firmId: s.firm.id, ownerId: owner.id, ownedId, type: linkType, pct: linkType === "DIRECTOR" ? null : pct, controlDescription: controlDescription || null, source: "DECLARATION" },
    });
    await audit(tx, { firmId: s.firm.id, userId: s.user.id, action: "create", objectType: "OwnershipLink", objectId: link.id, fields: ["type", "pct"] });
    await runScreening(tx, s.firm.id, [owner.id]);
    await refresh(tx, s.firm.id, fileId);
   });
  } catch (e) {
    return actionError(e);
  }
  revalidatePath(`/app/clients/${fileId}`);
  return { message: linkType === "DIRECTOR" ? "Director added and screened." : "Added. Beneficial owners and screening were updated." };
}

export async function removeLinkAction(fileId: string, linkId: string): Promise<ActionState> {
  const s = await requireUser("client.edit");
  await withTenant(s.firm.id, async (tx) => {
    await tx.ownershipLink.delete({ where: { id: linkId } });
    await audit(tx, { firmId: s.firm.id, userId: s.user.id, action: "delete", objectType: "OwnershipLink", objectId: linkId });
    await refresh(tx, s.firm.id, fileId);
  });
  revalidatePath(`/app/clients/${fileId}`);
  return { message: "Removed." };
}

export async function saveSmoAction(fileId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const s = await requireUser("client.edit");
  const officials = String(fd.get("officials") ?? "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l, i) => {
      const [name, ...pos] = l.split(",");
      return { personId: `smo-${i}`, name: name.trim(), position: pos.join(",").trim() || "Senior managing official" };
    });
  const stepsTaken = String(fd.get("stepsTaken") ?? "").trim();
  const errors = validateSmoFallback({ seniorManagingOfficials: officials, stepsTaken });
  if (errors.length) return { error: errors.join(" ") };
  await withTenant(s.firm.id, async (tx) => {
    await tx.cddFile.update({ where: { id: fileId }, data: { smoFallback: { officials, stepsTaken } } });
    await audit(tx, { firmId: s.firm.id, userId: s.user.id, action: "update", objectType: "CddFile", objectId: fileId, fields: ["smoFallback"] });
  });
  revalidatePath(`/app/clients/${fileId}`);
  return { message: "Recorded: no beneficial owner — senior managing officials identified." };
}

export async function rescreenAction(fileId: string): Promise<ActionState> {
  const s = await requireUser("client.edit");
  const r = await withTenant(s.firm.id, async (tx) => {
    const cf = await loadClientFile(tx, s.firm.id, fileId);
    const res = await runScreening(tx, s.firm.id, [...cf.tree.parties.keys()]);
    await refresh(tx, s.firm.id, fileId);
    return res;
  });
  revalidatePath(`/app/clients/${fileId}`);
  if (r.capped) return { error: `${r.capped} person(s) or companies were not screened. ${r.limitMessage ?? ""}`.trim() };
  return { message: `Screened against ${r.listsChecked} list(s). ${r.newHits} new possible match(es).` };
}

export async function decideMatchAction(fileId: string, resultId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const s = await requireUser("client.edit");
  const decision = fd.get("decision") === "TRUE_MATCH" ? "TRUE_MATCH" : "FALSE_POSITIVE";
  const comment = String(fd.get("comment") ?? "").trim();
  if (!comment) return { error: "Explain your decision (this is what supervisors look for).", fieldErrors: { comment: ["Required."] } };
  await withTenant(s.firm.id, async (tx) => {
    const r = await tx.screeningResult.findUniqueOrThrow({ where: { id: resultId } });
    if (r.decision !== "PENDING") throw new Error("Already decided");
    await tx.screeningResult.update({ where: { id: resultId }, data: { decision, comment, reviewerId: s.user.id, decidedAt: new Date() } });
    await audit(tx, { firmId: s.firm.id, userId: s.user.id, action: "update", objectType: "ScreeningResult", objectId: resultId, fields: ["decision", "comment"] });
    if (decision === "TRUE_MATCH" && r.listKind === "SANCTIONS") {
      // Sanctions hit workflow (§4.4): stop, freeze, notify the sanctions authority. Separate from STR.
      const c = await tx.case.create({
        data: {
          firmId: s.firm.id, type: "SANCTIONS_HIT", partyIds: [r.partyId], matterIds: [], createdById: s.user.id,
          contentEnc: encryptField(s.firm.id, JSON.stringify({ screeningResultId: r.id, list: r.listName, listVersion: r.listVersion, comment })),
        },
      });
      await audit(tx, { firmId: s.firm.id, userId: s.user.id, action: "create", objectType: "Case", objectId: c.id });
      await ensureSanctionsNotice(tx, s.firm.id, c.id);
    }
    await refresh(tx, s.firm.id, fileId);
  });
  revalidatePath(`/app/clients/${fileId}`);
  return { message: decision === "TRUE_MATCH" ? "Recorded as a true match." : "Recorded as a false positive." };
}

export async function eddChecklistAction(fileId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const s = await requireUser("client.edit");
  const done = EDD_CHECKLIST.map((i) => i.id).filter((id) => fd.get(`edd.${id}`) === "on");
  await withTenant(s.firm.id, async (tx) => {
    await tx.cddFile.update({ where: { id: fileId }, data: { eddChecklist: done } });
    await audit(tx, { firmId: s.firm.id, userId: s.user.id, action: "update", objectType: "CddFile", objectId: fileId, fields: ["eddChecklist"] });
  });
  revalidatePath(`/app/clients/${fileId}`);
  return { message: `Enhanced checks saved (${done.length}/${EDD_CHECKLIST.length}).` };
}

/** Senior management approval (Owner = member of the management body) for EDD or a PEP relationship. */
export async function seniorApprovalAction(fileId: string, kind: "edd" | "pep", _: ActionState, fd: FormData): Promise<ActionState> {
  const s = await requireUser("approve.management");
  const reason = String(fd.get("reason") ?? "").trim();
  if (!reason) return { error: "Record the reasons for approving.", fieldErrors: { reason: ["Required."] } };
  await withTenant(s.firm.id, async (tx) => {
    const { version } = await currentProfile(tx, s.firm.id);
    await tx.approval.create({
      data: { firmId: s.firm.id, objectType: `CddFile:${kind}`, objectId: fileId, decision: "APPROVED", reason, userId: s.user.id, role: "OWNER", euCoreVersion: EU_CORE_VERSION, countryProfileVersion: version },
    });
    await audit(tx, { firmId: s.firm.id, userId: s.user.id, action: "approve", objectType: "CddFile", objectId: fileId, fields: [kind] });
    if (kind === "edd") await tx.task.updateMany({ where: { kind: "risk-raised", objectId: fileId, status: "OPEN" }, data: { status: "DONE" } });
  });
  revalidatePath(`/app/clients/${fileId}`);
  return { message: kind === "pep" ? "PEP relationship approved." : "Approved by a manager." };
}

export async function riskOverrideAction(fileId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const s = await requireUser("risk.override");
  const level = String(fd.get("level"));
  const reason = String(fd.get("reason") ?? "").trim();
  if (!["LOW", "MEDIUM", "HIGH"].includes(level)) return { error: "Choose a level." };
  if (!reason) return { error: "Give a written reason for the override.", fieldErrors: { reason: ["Required."] } };
  try {
    await withTenant(s.firm.id, (tx) => recordRiskOverride(tx, s, fileId, level as RiskLevelDb, reason));
  } catch (e) {
    if (e instanceof ManualRiskError) return { error: e.message };
    throw e;
  }
  revalidatePath(`/app/clients/${fileId}`);
  return { message: "Override recorded. Both the calculated and the final level are kept." };
}

export async function acceptAction(fileId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const s = await requireUser("client.accept");
  const overrideReason = String(fd.get("overrideReason") ?? "").trim();
  const override = overrideReason ? { byRole: s.user.roles.includes("COMPLIANCE_OFFICER") ? "compliance-officer" : "staff", reason: overrideReason } : undefined;
  const r = await withTenant(s.firm.id, (tx) =>
    acceptClient(tx, { firmId: s.firm.id, userId: s.user.id, roles: s.user.roles }, fileId, { sdd: fd.get("sdd") === "on", override }),
  );
  if (!r.allowed) return { error: r.error ?? `Can't accept yet: ${r.openItems.map((i) => i.message).join(" ")}` };
  revalidatePath(`/app/clients/${fileId}`);
  // Close the pop-up: the page shows a green "Client accepted" banner next to the name.
  redirect(`/app/clients/${fileId}`);
}

export async function endAction(fileId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const s = await requireUser("client.accept");
  const kind = fd.get("kind") === "TERMINATED" ? "TERMINATED" : "REFUSED";
  const reason = String(fd.get("reason") ?? "").trim();
  const suspicion = String(fd.get("suspicion") ?? "");
  if (!reason) return { error: "Record the reason.", fieldErrors: { reason: ["Required."] } };
  if (!["none", "raise"].includes(suspicion)) {
    return { error: "Assess whether there is a suspicion (AMLR Art. 21).", fieldErrors: { suspicion: ["Choose one."] } };
  }
  await withTenant(s.firm.id, (tx) =>
    endRelationship(tx, { firmId: s.firm.id, userId: s.user.id, roles: s.user.roles }, fileId, kind, reason, suspicion === "raise"),
  );
  revalidatePath(`/app/clients/${fileId}`);
  if (kind === "REFUSED") redirect(`/app/clients/${fileId}`); // closes the pop-up; the page shows the red "Client refused" banner
  return { message: `Termination recorded. The 5-year retention clock has started.${suspicion === "raise" ? " An internal suspicion report was sent to the Compliance Officer." : ""}` };
}

export async function reopenAction(fileId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const s = await requireUser("client.accept");
  const reason = String(fd.get("reason") ?? "").trim();
  if (!reason) return { error: "Give a reason.", fieldErrors: { reason: ["Required."] } };
  const r = await withTenant(s.firm.id, (tx) => reopenRefusedClient(tx, { firmId: s.firm.id, userId: s.user.id, roles: s.user.roles }, fileId, reason));
  if (!r.ok) return { error: r.error };
  revalidatePath(`/app/clients/${fileId}`);
  redirect(`/app/clients/${fileId}`);
}

/** "Added by mistake": only while nothing that must be kept exists yet. Logged with the reason. */
export async function deleteClientByMistakeAction(fileId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const s = await requireUser("client.accept");
  const reason = cleanReason(fd.get("reason"));
  if (!reason) return { error: "Give a reason.", fieldErrors: { reason: ["Required."] } };
  const r = await withTenant(s.firm.id, (tx) => deleteClientByMistake(tx, { firmId: s.firm.id, userId: s.user.id }, fileId, reason));
  if (r.error) return { error: r.error };
  await finishClientDelete(r);
  revalidatePath("/app/clients");
  redirect("/app/clients?deleted=1");
}

// ---------------------------------------------------------------------------
// Client portal and documents
// ---------------------------------------------------------------------------

export async function sendPortalLinkAction(fileId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const s = await requireUser("client.edit");
  const email = String(fd.get("email") ?? "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: "Enter the client's email address.", fieldErrors: { email: ["Valid email required."] } };
  try {
    await withTenant(s.firm.id, (tx) => createPortalLink(tx, { firmId: s.firm.id, userId: s.user.id }, fileId, email));
  } catch (e) {
    if (e instanceof EmailDeliveryError) return { error: EMAIL_FAILED };
    throw e;
  }
  revalidatePath(`/app/clients/${fileId}`);
  return { message: `Verification link sent to ${email}. Reminders go out on day 1, 3 and 7.` };
}

export async function revokePortalLinkAction(fileId: string, linkId: string): Promise<ActionState> {
  const s = await requireUser("client.edit");
  await withTenant(s.firm.id, (tx) => revokePortalLink(tx, { firmId: s.firm.id, userId: s.user.id }, linkId));
  revalidatePath(`/app/clients/${fileId}`);
  return { message: "Link revoked." };
}

export async function staffUploadAction(fileId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const s = await requireUser("client.edit");
  const kind = String(fd.get("kind"));
  const file = fd.get("file");
  if (!(kind in DOCUMENT_KINDS)) return { error: "Choose the document type." };
  if (!(file instanceof File) || file.size === 0) return { error: "Choose a file." };
  const bytes = new Uint8Array(await file.arrayBuffer());
  const r = await withTenant(s.firm.id, async (tx) => {
    const cdd = await tx.cddFile.findUniqueOrThrow({ where: { id: fileId } });
    const res = await storeDocument(tx, { firmId: s.firm.id, partyId: cdd.partyId, kind, fileName: file.name, bytes, uploadedBy: `staff:${s.user.id}` });
    if (res.ok) await audit(tx, { firmId: s.firm.id, userId: s.user.id, action: "create", objectType: "Document", objectId: res.documentId, fields: ["kind"] });
    return res;
  });
  if (!r.ok) return { error: r.error };
  revalidatePath(`/app/clients/${fileId}`);
  return { message: r.scan === "clean" ? "Uploaded." : "Uploaded. The file can be opened once the malware scan has finished." };
}

export async function openDiscrepancyAction(fileId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const s = await requireUser("client.edit");
  const description = String(fd.get("description") ?? "").trim();
  if (!description) return { error: "Describe the difference between the register and what the client declared.", fieldErrors: { description: ["Required."] } };
  await withTenant(s.firm.id, async (tx) => {
    const f = await tx.cddFile.findUniqueOrThrow({ where: { id: fileId } });
    const { profile } = await currentProfile(tx, s.firm.id);
    await openDiscrepancy(tx, { firmId: s.firm.id, userId: s.user.id }, f.partyId, profile.boRegister?.name ?? "Central BO register", description);
  });
  revalidatePath(`/app/clients/${fileId}`);
  return { message: "Discrepancy opened. Ask the client to correct the register; otherwise report it within 14 days (Art. 24). The Compliance Officer has the case." };
}

/** Staff completes a periodic refresh (Art. 26): renews the date if nothing is open. */
export async function markRefreshedAction(fileId: string): Promise<ActionState> {
  const s = await requireUser("client.accept");
  const r = await withTenant(s.firm.id, async (tx) => {
    const res = await renewIfClean(tx, s.firm.id, fileId, "refreshed by staff");
    if (res.renewed) await audit(tx, { firmId: s.firm.id, userId: s.user.id, action: "approve", objectType: "CddFile", objectId: fileId, fields: ["nextRefreshOn"] });
    return res;
  });
  revalidatePath(`/app/clients/${fileId}`);
  return r.renewed ? { message: "Reviewed. Next review date updated." } : { error: `Not yet: ${r.reasons.join(" ")} If the risk level changed, review it and accept the client again.` };
}

// ---------------------------------------------------------------------------
// Didit: identity checks and provider screening (paid per check; prices from src/lib/didit/pricing.ts)
// ---------------------------------------------------------------------------

export async function diditIdvAction(fileId: string, personId?: string): Promise<ActionState> {
  const s = await requireUser("client.edit");
  try {
    const r = await withTenant(s.firm.id, async (tx) => {
      const created = await createIdvSession(tx, { firmId: s.firm.id, userId: s.user.id }, fileId, "staff", `/app/clients/${fileId}`, personId);
      const f = await tx.cddFile.findUniqueOrThrow({ where: { id: fileId }, include: { party: true } });
      const who = personId ? await tx.party.findUniqueOrThrow({ where: { id: personId } }) : f.party;
      const email = (who.details as { email?: string }).email;
      if (email) {
        await sendEmail(email, `${s.firm.name}: please verify your identity`, `${s.firm.name} asks you to verify your identity. It takes about 3 minutes on your phone with your national eID or ID document and a short selfie video. The check is run by our partner Didit in the EU.\n\n${created.url}`);
      }
      return { ...created, email };
    }, { timeoutMs: 90_000 });
    revalidatePath(`/app/clients/${fileId}`);
    const idv = (await currentPricesOrNull())?.idv;
    const cost = idv ? ` (${formatEur(idv)})` : "";
    return { message: r.email ? `ID check sent to ${r.email}${cost}.` : `ID check created${cost}. Send the client this link: ${r.url}` };
  } catch (e) {
    if (!(e instanceof DiditError)) console.error("didit idv create failed:", e instanceof Error ? e.message : e);
    return { error: e instanceof DiditError ? e.userMessage : "The ID check couldn't be created." };
  }
}

export async function diditRefreshAction(fileId: string, diditSessionId: string): Promise<ActionState> {
  const s = await requireUser("client.edit");
  try {
    const r = await refreshDiditSession(s.firm.id, diditSessionId);
    revalidatePath(`/app/clients/${fileId}`);
    return { message: r.imported ? `Result imported (${r.status}): verification, extracted data, images and video saved.` : `Status: ${r.status}.` };
  } catch (e) {
    return { error: e instanceof DiditError ? e.userMessage : "Couldn't fetch the result." };
  }
}

export async function diditScreenAction(fileId: string, partyId: string): Promise<ActionState> {
  const s = await requireUser("client.edit");
  try {
    const r = await withTenant(s.firm.id, async (tx) => {
      const res = await screenWithDidit(tx, { firmId: s.firm.id, userId: s.user.id }, partyId, fileId);
      await persistRiskIfChanged(tx, s.firm.id, await loadClientFile(tx, s.firm.id, fileId));
      return res;
    }, { timeoutMs: 90_000 });
    revalidatePath(`/app/clients/${fileId}`);
    const sc = (await currentPricesOrNull())?.screen;
    return { message: `Full screening done${sc ? ` (${formatEur(sc)})` : ""}: ${r.hits} possible match(es).` };
  } catch (e) {
    return { error: e instanceof DiditError ? e.userMessage : "Screening failed." };
  }
}

// ---------------------------------------------------------------------------
// Company register check (Didit KYB registry)
// ---------------------------------------------------------------------------

export async function kybSearchAction(fileId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const s = await requireUser("client.edit");
  try {
    const level = fd.get("level") === "lite" ? "lite" : "full";
    const candidates = await searchCompanyRegister({ firmId: s.firm.id, userId: s.user.id }, {
      country: String(fd.get("country") ?? ""), name: String(fd.get("name") ?? ""), registrationNumber: String(fd.get("registrationNumber") ?? ""), level,
    });
    if (!candidates.length) return { error: "No company found. Check the name, number and country, or record the register extract by hand below." };
    return { message: `${candidates.length} compan${candidates.length === 1 ? "y" : "ies"} found. Choose the right one.`, data: { candidates, fileId, level } };
  } catch (e) {
    return { error: e instanceof DiditError ? e.userMessage : "The register search failed." };
  }
}

export async function buySearchPackAction(fileId: string): Promise<ActionState> {
  const s = await requireUser("client.edit");
  try {
    const cents = await buySearchPack({ firmId: s.firm.id, userId: s.user.id });
    revalidatePath(`/app/clients/${fileId}`);
    return { message: `5 more searches added (${formatEur(cents)}). They appear on your next invoice.` };
  } catch (e) {
    return { error: e instanceof DiditError ? e.userMessage : "Couldn't add the searches." };
  }
}

export async function kybRetrieveAction(fileId: string, kybResponseId: string, level: "lite" | "full" = "full"): Promise<ActionState> {
  const s = await requireUser("client.edit");
  try {
    const r = await retrieveCompany({ firmId: s.firm.id, userId: s.user.id }, fileId, kybResponseId, level);
    revalidatePath(`/app/clients/${fileId}`);
    const price = formatEur(r.chargedCents);
    if (r.status !== "imported") return { message: "The register is preparing the ownership data. It usually arrives within a few minutes and is imported automatically: use “Refresh” to check. Don't run the check again (each one is charged)." };
    if (r.refundedCents) return { message: `Register data imported. The register had no full ownership data for this company, so ${formatEur(r.refundedCents)} was refunded.` };
    return { message: level === "full" ? `Register data imported (${price}). Review the owners below and add them to the structure.` : `Company and status imported (${price}).` };
  } catch (e) {
    return { error: e instanceof DiditError ? e.userMessage : "The register check failed." };
  }
}

export async function kybRefreshAction(fileId: string, requestId: string): Promise<ActionState> {
  const s = await requireUser("client.edit");
  try {
    const r = await refreshCompanyCheck(s.firm.id, requestId);
    revalidatePath(`/app/clients/${fileId}`);
    return { message: r.imported ? "Register data imported." : "Still being prepared by the register. Try again in a few minutes." };
  } catch (e) {
    return { error: e instanceof DiditError ? e.userMessage : "Couldn't refresh the register check." };
  }
}

/** Takes over a value the client gave in the portal that differs from the file. */
export async function useClientValueAction(fileId: string, field: string): Promise<ActionState> {
  const s = await requireUser("client.edit");
  await withTenant(s.firm.id, async (tx) => {
    const file = await tx.cddFile.findUniqueOrThrow({ where: { id: fileId }, include: { party: true } });
    const d = { ...(file.party.details as Record<string, unknown>) };
    const proposed = { ...((d.clientProposed ?? {}) as Record<string, unknown>) };
    if (!(field in proposed)) return;
    d[field] = proposed[field];
    delete proposed[field];
    d.clientProposed = Object.keys(proposed).length ? proposed : undefined;
    await tx.party.update({ where: { id: file.partyId }, data: { details: d as Prisma.InputJsonValue, ...(field === "name" ? { displayName: String(d.name) } : {}) } });
    await audit(tx, { firmId: s.firm.id, userId: s.user.id, action: "update", objectType: "Party", objectId: file.partyId, fields: [field, "source:client-declaration"] });
    await persistRiskIfChanged(tx, s.firm.id, await loadClientFile(tx, s.firm.id, fileId));
  });
  revalidatePath(`/app/clients/${fileId}`);
  return { message: "Updated with the client's value." };
}

export async function aiOwnershipDraftAction(fileId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const s = await requireUser("client.edit");
  const documentId = String(fd.get("documentId") ?? "");
  if (!documentId) return { error: "Choose a document.", fieldErrors: { documentId: ["Required."] } };
  const r = await withTenant(s.firm.id, async (tx) => {
    const file = await tx.cddFile.findUniqueOrThrow({ where: { id: fileId } });
    const out = await draftOwnershipFromDocument(tx, { firmId: s.firm.id, userId: s.user.id }, file.partyId, documentId);
    if (out.ok) await audit(tx, { firmId: s.firm.id, userId: s.user.id, action: "create", objectType: "RegistryExtract", objectId: out.extractId, fields: ["source:ai-draft"] });
    return out;
  }, { timeoutMs: 150_000 });
  if (!r.ok) return { error: r.error };
  revalidatePath(`/app/clients/${fileId}`);
  return { message: `The AI found ${r.people} ${r.people === 1 ? "person or company" : "people and companies"}. Check each one against the document, then add the owners to the structure.${r.warnings.length ? " Read the AI's warnings first." : ""}` };
}

export async function kybAddPersonAction(fileId: string, extractId: string, index: number): Promise<ActionState> {
  const s = await requireUser("client.edit");
  try {
    const name = await addPersonFromRegister({ firmId: s.firm.id, userId: s.user.id }, fileId, extractId, index);
    revalidatePath(`/app/clients/${fileId}`);
    return { message: `${name} added to the ownership structure and screened.` };
  } catch (e) {
    return actionError(e);
  }
}

/** Which listed people can go into the ownership structure (same rule as the per-person button). */
async function addablePeople(people: { addedPartyId?: string | null; ownershipPct?: number | null; entityType?: string; roles: string[] }[]): Promise<number[]> {
  return people.flatMap((p, i) => (!p.addedPartyId && ((p.ownershipPct ?? 0) > 0 || (p.entityType === "person" && (p.roles.includes("ubo") || p.roles.includes("director"))) || p.roles.some((r) => ["trustee", "settlor", "protector", "beneficiary", "nominee"].includes(r))) ? [i] : []));
}

/** Adds every listed person at once, after the user confirms they checked them. */
export async function kybAddAllAction(fileId: string, extractId: string, fd?: FormData): Promise<ActionState> {
  const s = await requireUser("client.edit");
  { const c = confirmFirst(fd, "Add everyone on this list to the ownership structure? Check each person against the register and their documents first. Each person is screened."); if (c) return c; }
  const x = await withTenant(s.firm.id, (tx) => tx.registryExtract.findFirstOrThrow({ where: { id: extractId }, select: { data: true } }));
  const idx = await addablePeople(((x.data as { people?: { addedPartyId?: string | null; ownershipPct?: number | null; entityType?: string; roles: string[] }[] }).people ?? []));
  try {
    for (const i of idx) await addPersonFromRegister({ firmId: s.firm.id, userId: s.user.id }, fileId, extractId, i);
  } catch (e) {
    revalidatePath(`/app/clients/${fileId}`);
    return actionError(e);
  }
  revalidatePath(`/app/clients/${fileId}`);
  return { message: `${idx.length} added to the ownership structure and screened.` };
}

// ---------------------------------------------------------------------------
// CDD scope: full / identification only (service outside AMLR scope)
// ---------------------------------------------------------------------------

export async function setScopeAction(fileId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const scope = String(fd.get("scope") ?? "full") === "identification-only" ? "identification-only" : "full";
  // Narrowing due diligence is a Compliance Officer decision; widening it back is open to staff.
  const s = await requireUser(scope === "full" ? "client.edit" : "gate.override");
  const reason = String(fd.get("scopeReason") ?? "");
  const note = String(fd.get("scopeNote") ?? "").trim().slice(0, 1000);
  if (scope === "identification-only") {
    if (!scopeReasonsFor(s.firm.sectors ?? []).some(([k]) => k === reason)) return { error: "Choose why the service is outside the AML rules.", fieldErrors: { scopeReason: ["Required."] } };
    if (reason === "other" && !note) return { error: "Describe why the service is outside the AML rules.", fieldErrors: { scopeNote: ["Describe it."] } };
    if (SCOPE_REASONS[reason].oneOffOnly && fd.get("oneOff") !== "on") return { error: "This reason is only for a one-off occasional transaction. Confirm there is no ongoing relationship with this client, or choose full due diligence.", fieldErrors: { scopeReason: ["Not for an ongoing client."] } };
  }
  let reopened = false;
  await withTenant(s.firm.id, async (tx) => {
    const cur = await tx.cddFile.findUniqueOrThrow({ where: { id: fileId } });
    // An accepted identification-only client moving to full due diligence: the file reopens until full CDD is done.
    reopened = scope === "full" && cur.scope === "identification-only" && ["COMPLETE", "SDD", "EDD"].includes(cur.status);
    await tx.cddFile.update({
      where: { id: fileId },
      data: scope === "full"
        ? { scope: "full", scopeReason: null, scopeNote: null, scopeSetById: s.user.id, scopeSetAt: new Date(), ...(reopened ? { status: "OPEN", decidedAt: null } : {}) }
        : { scope, scopeReason: reason, scopeNote: note || null, scopeSetById: s.user.id, scopeSetAt: new Date() },
    });
    await audit(tx, { firmId: s.firm.id, userId: s.user.id, action: "update", objectType: "CddFile", objectId: fileId, fields: reopened ? ["scope", "status"] : ["scope"] });
  });
  revalidatePath(`/app/clients/${fileId}`);
  return { message: scope === "full" ? (reopened ? "Identification only stopped: the normal checks apply, and the file is open again until they are done." : "Identification only stopped: the normal checks apply to this client.") : "Recorded as identification only. Identification and sanctions screening still apply." };
}


// ---------------------------------------------------------------------------
// Ownership tracing per branch: "no further look-through" declarations
// ---------------------------------------------------------------------------

export async function declareLookThroughAction(fileId: string, entityId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const s = await requireUser("client.edit");
  const reason = String(fd.get("reason") ?? "");
  const note = String(fd.get("note") ?? "").trim().slice(0, 1000);
  if (!LOOK_THROUGH_REASONS[reason]) return { error: "Choose why no further look-through is needed.", fieldErrors: { reason: ["Required."] } };
  if ((reason === "steps-exhausted" || reason === "dispersed") && !note) return { error: "Describe the basis (source or steps taken).", fieldErrors: { note: ["Describe it."] } };
  try {
    await withTenant(s.firm.id, async (tx) => {
      const cf = await loadClientFile(tx, s.firm.id, fileId);
      if (!cf.tree.parties.has(entityId)) throw new Error("Not in this client's structure.");
      const p = await tx.party.findUniqueOrThrow({ where: { id: entityId } });
      const d = (p.details ?? {}) as Record<string, unknown>;
      await tx.party.update({ where: { id: entityId }, data: { details: { ...d, lookThrough: { reason, note: note || null, byUserId: s.user.id, at: new Date().toISOString() } } as Prisma.InputJsonValue } });
      await audit(tx, { firmId: s.firm.id, userId: s.user.id, action: "update", objectType: "Party", objectId: entityId, fields: ["lookThrough"] });
      await refresh(tx, s.firm.id, fileId);
    });
  } catch (e) {
    return actionError(e);
  }
  revalidatePath(`/app/clients/${fileId}`);
  return { message: "Branch closed. The reason is recorded in the file." };
}

export async function reopenLookThroughAction(fileId: string, entityId: string): Promise<ActionState> {
  const s = await requireUser("client.edit");
  await withTenant(s.firm.id, async (tx) => {
    const p = await tx.party.findUniqueOrThrow({ where: { id: entityId } });
    const rest = { ...((p.details ?? {}) as Record<string, unknown>) };
    delete rest.lookThrough;
    await tx.party.update({ where: { id: entityId }, data: { details: rest as Prisma.InputJsonValue } });
    await audit(tx, { firmId: s.firm.id, userId: s.user.id, action: "update", objectType: "Party", objectId: entityId, fields: ["lookThrough"] });
    await refresh(tx, s.firm.id, fileId);
  });
  revalidatePath(`/app/clients/${fileId}`);
  return { message: "Branch reopened." };
}
