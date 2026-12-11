import { CONTROLS as BWRA_CONTROLS, QUESTIONS as BWRA_QUESTIONS, type Meta } from "@/lib/firm/bwra";
import "server-only";
import { currentSources } from "./bwra-drift";
import type { Prisma } from "@prisma/client";
import type { Tx } from "./db";
import { audit } from "./audit";
import { currentProfile } from "./country-profile";
import { upsertTask } from "./cdd";
import { flagProgramIfChanged } from "./program-changes";
import { assess, riskAssessmentDoc, type Answers } from "@/lib/firm/risk-assessment";
import { buildPolicy, buildProcedures } from "@/lib/firm/policy-builder";
import { dpiaDoc, privacyNoticeDoc } from "@/lib/firm/privacy";
import { aiEnabled } from "./ai";
import type { GeneratedDoc } from "@/lib/docs/model";
import { EU_CORE_VERSION } from "@/lib/rules/eu-core";
import { addCalendarDays, addYears, toIsoDate } from "@/lib/rules/dates";

type Ctx = { firmId: string; userId: string };

// ---------------------------------------------------------------------------
// Business Risk Assessment
// ---------------------------------------------------------------------------

export async function draftRiskAssessment(tx: Tx, ctx: Ctx) {
  const existing = await tx.firmRiskAssessment.findFirst({ where: { status: { in: ["DRAFT", "PENDING_APPROVAL"] } }, orderBy: { version: "desc" } });
  if (existing) return existing;
  const last = await tx.firmRiskAssessment.findFirst({ orderBy: { version: "desc" } });
  const { version } = await currentProfile(tx, ctx.firmId);
  const ra = await tx.firmRiskAssessment.create({
    data: { firmId: ctx.firmId, version: (last?.version ?? 0) + 1, answers: (last?.answers ?? {}) as Prisma.InputJsonValue, result: {}, euCoreVersion: EU_CORE_VERSION, countryProfileVersion: version },
  });
  await audit(tx, { firmId: ctx.firmId, userId: ctx.userId, action: "create", objectType: "FirmRiskAssessment", objectId: ra.id });
  return ra;
}

export async function saveRiskAnswers(tx: Tx, ctx: Ctx, id: string, answers: Answers) {
  const ra = await tx.firmRiskAssessment.findUniqueOrThrow({ where: { id } });
  if (ra.status !== "DRAFT") throw new Error("Only a draft can be changed.");
  const { profile, version } = await currentProfile(tx, ctx.firmId);
  const result = assess(answers, profile.nationalRiskAssessmentReviewed, profile.additionalEddCases.map((c) => c.description));
  await tx.firmRiskAssessment.update({ where: { id }, data: { answers, result: result as unknown as Prisma.InputJsonValue, countryProfileVersion: version } });
  await audit(tx, { firmId: ctx.firmId, userId: ctx.userId, action: "update", objectType: "FirmRiskAssessment", objectId: id, fields: ["answers"] });
  return result;
}

export async function riskAssessmentAsDoc(tx: Tx, firmId: string, id: string): Promise<GeneratedDoc> {
  const ra = await tx.firmRiskAssessment.findUniqueOrThrow({ where: { id } });
  const firm = await tx.firm.findUniqueOrThrow({ where: { id: firmId } });
  const { profile } = await currentProfile(tx, firmId);
  const answers = ra.answers as Answers;
  const approval = ra.approvalId ? await tx.approval.findUnique({ where: { id: ra.approvalId }, include: { user: true } }) : null;
  const doc = riskAssessmentDoc(
    { name: firm.name, sectors: firm.sectors, memberState: firm.homeState },
    answers,
    assess(answers, profile.nationalRiskAssessmentReviewed, profile.additionalEddCases.map((c) => c.description)),
    {
      version: ra.version, date: toIsoDate(ra.createdAt), euCoreVersion: ra.euCoreVersion, countryProfileVersion: ra.countryProfileVersion,
      status: ra.status === "IN_FORCE" ? "Approved, in force" : ra.status === "SUPERSEDED" ? "Superseded" : "Draft",
      approvedBy: approval ? `${approval.user.name} on ${toIsoDate(approval.createdAt)}` : undefined,
    },
  );
  // Audit record: data basis and where each answer came from (calculated, estimated, changed with a reason).
  const meta = (ra.answerMeta ?? {}) as unknown as Meta;
  const basis = ra.path === "A" && ra.dataSnapshotAt
    ? `Based on AMLSync data · ${(ra.dataBasis as { clients?: number } | null)?.clients ?? "?"} clients · as of ${toIsoDate(ra.dataSnapshotAt)}${ra.readiness === "PARTIAL" && ra.coveragePct ? ` · firm estimates ${ra.coveragePct}% of its clients are in AMLSync` : ""}`
    : ra.path === "B" ? "Based on the firm's estimates (best knowledge)" : null;
  if (basis) doc.meta.push(basis);
  if (Object.keys(meta).length) {
    const src: Record<string, string> = { CALCULATED: "Calculated from data", PREFILLED: "Suggested, confirmed", USER: "Firm's answer", NOT_APPLICABLE: "Not applicable to the firm's profession" };
    doc.sections.push({ id: "sources", heading: "Answer sources", blocks: [{ table: { head: ["Question", "Source", "Basis or reason"], rows: [...BWRA_QUESTIONS.map((q) => [q.label, q.key, meta[q.key]] as const), ...BWRA_CONTROLS.map((c) => [c.label, c.key, meta[c.key]] as const)].filter(([, , m]) => m).map(([label, , m]) => [label, m!.overrideReason ? "Calculated, changed by the firm" : src[m!.source] ?? m!.source, m!.overrideReason ? `${m!.overrideReason} (${m!.answeredBy ?? ""}; calculated: ${m!.calcBasis ?? ""})` : m!.calcBasis ?? (m!.answeredBy ? `${m!.answeredBy}, ${m!.answeredAt?.slice(0, 10) ?? ""}` : "")]) } }] });
  }
  return doc;
}

/** Management approval (Art. 10): makes the assessment final and schedules the yearly review. */
export async function approveRiskAssessment(tx: Tx, ctx: Ctx, id: string): Promise<{ ok: boolean; error?: string }> {
  const ra = await tx.firmRiskAssessment.findUniqueOrThrow({ where: { id } });
  if (ra.status !== "PENDING_APPROVAL" && ra.status !== "DRAFT") return { ok: false, error: "Only a draft can be approved." };
  if (ra.path && !ra.checkedAt) return { ok: false, error: "The Compliance Officer checks it first." };
  const result = ra.result as { unanswered?: string[] };
  if (!result.unanswered || result.unanswered.length) return { ok: false, error: "Answer every question before approval." };
  const approval = await tx.approval.create({
    data: { firmId: ctx.firmId, objectType: "FirmRiskAssessment", objectId: id, decision: "APPROVED", userId: ctx.userId, role: "OWNER", euCoreVersion: ra.euCoreVersion, countryProfileVersion: ra.countryProfileVersion },
  });
  await tx.firmRiskAssessment.updateMany({ where: { status: "IN_FORCE" }, data: { status: "SUPERSEDED" } });
  await tx.firmRiskAssessment.update({ where: { id }, data: { status: "IN_FORCE", approvalId: approval.id, sources: (await currentSources(tx, ctx.firmId)) as object } });
  await tx.task.updateMany({ where: { kind: "country-risk-review", status: "OPEN" }, data: { status: "DONE" } });
  await tx.task.updateMany({ where: { kind: { in: ["risk-assessment-review", "risk-assessment"] }, status: "OPEN" }, data: { status: "DONE" } });
  await upsertTask(tx, { firmId: ctx.firmId, kind: "risk-assessment-review", objectType: "FirmRiskAssessment", objectId: id, dueOn: addYears(toIsoDate(new Date()), 1), article: "Art. 10" });
  await audit(tx, { firmId: ctx.firmId, userId: ctx.userId, action: "approve", objectType: "FirmRiskAssessment", objectId: id, fields: ["status"] });
  await flagProgramIfChanged(tx, ctx.firmId);
  return { ok: true };
}

// ---------------------------------------------------------------------------
// AML Program
// ---------------------------------------------------------------------------

export async function generatePolicies(tx: Tx, ctx: Ctx) {
  const firm = await tx.firm.findUniqueOrThrow({ where: { id: ctx.firmId } });
  const { profile } = await currentProfile(tx, ctx.firmId);
  const users = await tx.user.findMany({ where: { deactivatedAt: null } });
  const ra = await tx.firmRiskAssessment.findFirst({ where: { status: "IN_FORCE" }, orderBy: { version: "desc" } });
  // Formal appointments (Governance page) first; the matching role is the fallback. Empty = not yet appointed.
  const appts = await tx.appointment.findMany({ where: { toDate: null } });
  const officer = (fn: string, role: string) => {
    const appointed = users.find((u) => appts.some((a) => a.function === fn && a.userId === u.id));
    return appointed?.name ?? users.filter((u) => u.roles.includes(role as (typeof u.roles)[number])).map((u) => u.name).join(", ");
  };
  const raResult = ra?.result as { overallResidual?: string; actions?: string[] } | undefined;
  const input = {
    firm: { name: firm.name, sectors: firm.sectors, memberState: firm.homeState, onePersonFirm: firm.size === 1 },
    officers: { complianceManager: officer("compliance-manager", "COMPLIANCE_MANAGER"), complianceOfficer: officer("compliance-officer", "COMPLIANCE_OFFICER") },
    riskLevel: raResult?.overallResidual,
    riskActions: raResult?.actions,
    profile,
  };
  const today = toIsoDate(new Date());
  const ids: string[] = [];
  for (const kind of ["policy", "procedure"] as const) {
    await tx.policyDocument.deleteMany({ where: { kind, status: "DRAFT" } }); // regenerate replaces an unapproved draft
    const last = await tx.policyDocument.findFirst({ where: { kind }, orderBy: { version: "desc" } });
    const version = (last?.version ?? 0) + 1;
    const doc = kind === "policy" ? buildPolicy(input, version, today) : buildProcedures(input, version, today);
    const row = await tx.policyDocument.create({ data: { firmId: ctx.firmId, kind, version, content: doc as unknown as Prisma.InputJsonValue, euCoreVersion: EU_CORE_VERSION } });
    await audit(tx, { firmId: ctx.firmId, userId: ctx.userId, action: "create", objectType: "PolicyDocument", objectId: row.id });
    ids.push(row.id);
  }
  return ids;
}

/** Edits one section of a draft. Text edits are allowed only on drafts; an in-force document is changed by generating a new version. */
export async function editPolicySection(tx: Tx, ctx: Ctx, id: string, sectionId: string, text: string) {
  const d = await tx.policyDocument.findUniqueOrThrow({ where: { id } });
  if (d.status !== "DRAFT") throw new Error("Only a draft can be edited.");
  const doc = d.content as unknown as GeneratedDoc;
  const sections = doc.sections.map((s) => (s.id === sectionId ? { ...s, blocks: text.split(/\n{2,}/).map((p) => ({ p: p.trim() })).filter((b) => b.p) } : s));
  await tx.policyDocument.update({ where: { id }, data: { content: { ...doc, sections } as unknown as Prisma.InputJsonValue } });
  await audit(tx, { firmId: ctx.firmId, userId: ctx.userId, action: "update", objectType: "PolicyDocument", objectId: id, fields: [sectionId] });
}

/** Policy: management approval. Procedures: Compliance Manager (Owner role). Staff must re-acknowledge. */
export async function approvePolicy(tx: Tx, ctx: Ctx, id: string) {
  const d = await tx.policyDocument.findUniqueOrThrow({ where: { id } });
  if (d.status !== "DRAFT") throw new Error("Only a draft can be approved.");
  const { version } = await currentProfile(tx, ctx.firmId);
  const approval = await tx.approval.create({
    data: { firmId: ctx.firmId, objectType: `PolicyDocument:${d.kind}`, objectId: id, decision: "APPROVED", userId: ctx.userId, role: "OWNER", euCoreVersion: d.euCoreVersion, countryProfileVersion: version },
  });
  const replaced = await tx.policyDocument.findMany({ where: { kind: d.kind, status: "IN_FORCE" }, select: { id: true } });
  await tx.policyDocument.updateMany({ where: { kind: d.kind, status: "IN_FORCE" }, data: { status: "SUPERSEDED" } });
  const approver = await tx.user.findUnique({ where: { id: ctx.userId }, select: { name: true } });
  const today = toIsoDate(new Date());
  const doc = d.content as unknown as GeneratedDoc;
  const content = { ...doc, meta: [...doc.meta.filter((m) => !m.startsWith("Approved by")), `Approved by ${approver?.name ?? "management"} on ${today}` + (d.kind === "annual-report" ? "" : ` · Next review by ${addYears(today, 1)}`)] };
  await tx.policyDocument.update({ where: { id }, data: { status: "IN_FORCE", approvalId: approval.id, content: content as unknown as Prisma.InputJsonValue } });
  // The review task of the version this one replaces is done.
  if (replaced.length) await tx.task.updateMany({ where: { kind: { in: ["policy-review", "annual-report"] }, objectId: { in: replaced.map((r) => r.id) }, status: "OPEN" }, data: { status: "DONE" } });
  await upsertTask(tx, {
    firmId: ctx.firmId, kind: d.kind === "annual-report" ? "annual-report" : "policy-review", objectType: "PolicyDocument", objectId: id,
    dueOn: addYears(toIsoDate(new Date()), 1), article: d.kind === "annual-report" ? "Art. 11" : "Art. 9",
  });
  // A new AML Program version: the approver decides whether staff redo "Our firm's AML Program" training.
  if (d.kind === "policy" && replaced.length) await upsertTask(tx, { firmId: ctx.firmId, kind: "program-training", objectType: "PolicyDocument", objectId: id, dueOn: addCalendarDays(today, 7), article: "Art. 12" });
  await audit(tx, { firmId: ctx.firmId, userId: ctx.userId, action: "approve", objectType: "PolicyDocument", objectId: id, fields: ["status"] });
}

export async function acknowledgePolicy(tx: Tx, ctx: Ctx, id: string) {
  const d = await tx.policyDocument.findUniqueOrThrow({ where: { id } });
  if (d.status !== "IN_FORCE") throw new Error("Only the policy in force can be acknowledged.");
  await tx.policyAcknowledgement.upsert({ where: { policyId_userId: { policyId: id, userId: ctx.userId } }, create: { firmId: ctx.firmId, policyId: id, userId: ctx.userId }, update: {} });
  await audit(tx, { firmId: ctx.firmId, userId: ctx.userId, action: "update", objectType: "PolicyDocument", objectId: id, fields: ["acknowledged"] });
}

/** Privacy notice / DPIA draft from the firm and its Country Profile. */
export async function generatePrivacyDoc(tx: Tx, ctx: Ctx, kind: "privacy-notice" | "dpia") {
  const firm = await tx.firm.findUniqueOrThrow({ where: { id: ctx.firmId } });
  const { profile } = await currentProfile(tx, ctx.firmId);
  await tx.policyDocument.deleteMany({ where: { kind, status: "DRAFT" } });
  const last = await tx.policyDocument.findFirst({ where: { kind }, orderBy: { version: "desc" } });
  const version = (last?.version ?? 0) + 1;
  const input = { firm: { name: firm.name, memberState: firm.homeState, emailDomain: firm.emailDomain }, profile, aiEnabled: aiEnabled() };
  const doc = kind === "privacy-notice" ? privacyNoticeDoc(input, version, toIsoDate(new Date())) : dpiaDoc(input, version, toIsoDate(new Date()));
  const row = await tx.policyDocument.create({ data: { firmId: ctx.firmId, kind, version, content: doc as unknown as Prisma.InputJsonValue, euCoreVersion: EU_CORE_VERSION } });
  await audit(tx, { firmId: ctx.firmId, userId: ctx.userId, action: "create", objectType: "PolicyDocument", objectId: row.id });
  return row.id;
}
