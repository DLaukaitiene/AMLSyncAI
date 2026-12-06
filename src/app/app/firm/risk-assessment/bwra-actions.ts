"use server";

import { loadActivitySuggestions } from "@/lib/server/risk-suggestions";
import { revalidatePath } from "next/cache";
import type { Prisma } from "@prisma/client";
import type { ActionState } from "@/components/form";
import { requireUser, confirmFirst } from "@/lib/server/session";
import { withTenant, type Tx } from "@/lib/server/db";
import { audit } from "@/lib/server/audit";
import { saveRiskAnswers } from "@/lib/server/firm-docs";
import { calculate, dataSummary, deriveControls } from "@/lib/server/bwra-calc";
import { CONTROLS, QUESTIONS, openQuestions, toScoringAnswers, visible, type Meta } from "@/lib/firm/bwra";
import { PROFESSIONS, professionOf, type Profession } from "@/lib/country-pack/professions";

type S = Awaited<ReturnType<typeof requireUser>>;
const ctx = (s: S) => ({ firmId: s.firm.id, userId: s.user.id });
const done = () => revalidatePath("/app/firm/risk-assessment");

async function profession(tx: Tx, firmId: string): Promise<Profession> {
  return professionOf(await tx.firm.findUniqueOrThrow({ where: { id: firmId }, select: { profession: true, sectors: true } }));
}

async function store(tx: Tx, s: S, id: string, meta: Meta, prof: Profession, extra: Prisma.FirmRiskAssessmentUpdateInput = {}) {
  const ra = await tx.firmRiskAssessment.findUniqueOrThrow({ where: { id } });
  if (ra.status === "IN_FORCE" || ra.status === "SUPERSEDED") throw new Error("This version is approved and can't be changed. Start a new version.");
  // Any change after the Compliance Officer's check sends it back for checking.
  await tx.firmRiskAssessment.update({ where: { id }, data: { ...extra, answerMeta: meta as unknown as Prisma.InputJsonValue, status: "DRAFT", checkedById: null, checkedAt: null } });
  await saveRiskAnswers(tx, ctx(s), id, toScoringAnswers(meta, prof));
}

/**
 * Step 0: is the firm's data in AMLSync complete? Path A fills in what AMLSync can calculate;
 * Path B asks everything (filtered by profession) with sector suggestions.
 */
export async function setReadinessAction(id: string, readiness: "COMPLETE" | "PARTIAL" | "NONE", coveragePct: number | null, path: "A" | "B"): Promise<ActionState> {
  const s = await requireUser("approve.compliance");
  await withTenant(s.firm.id, async (tx) => {
    const prof = await profession(tx, s.firm.id);
    const ra = await tx.firmRiskAssessment.findUniqueOrThrow({ where: { id } });
    const old = (ra.answerMeta ?? {}) as unknown as Meta;
    const summary = await dataSummary(tx);
    const calcs = path === "A" ? await calculate(tx) : {};
    const controls = await deriveControls(tx, s.firm.id);
    const activity = await loadActivitySuggestions(tx, s.firm.id);
    const meta: Meta = {};
    for (const q of QUESTIONS) {
      if (!visible(q, prof)) { meta[q.key] = { source: "NOT_APPLICABLE", value: q.key === "geo" ? [] : 0 }; continue; }
      const c = calcs[q.key];
      const kept = old[q.key]?.source === "USER" ? old[q.key] : undefined; // the firm's own answers stay
      if (c?.sufficient) meta[q.key] = kept?.overrideReason ? { ...kept, calcValue: c.value, calcBasis: c.basis } : { source: "CALCULATED", value: c.value, calcValue: c.value, calcBasis: c.basis };
      else if (kept) meta[q.key] = kept;
      else if (activity[q.key]) meta[q.key] = { source: "PREFILLED", suggested: activity[q.key].value, suggestedWhy: activity[q.key].why };
      else if (path === "B" && q.defaults?.[prof] !== undefined) meta[q.key] = { source: "PREFILLED", suggested: q.defaults[prof], suggestedWhy: `Suggested for ${PROFESSIONS[prof].label.toLowerCase()}s` };
    }
    for (const k of CONTROLS) {
      const d = controls[k.key];
      if (d) meta[k.key] = { source: "CALCULATED", value: d.value, calcValue: d.value, calcBasis: d.basis };
      else if (old[k.key]?.source === "USER") meta[k.key] = old[k.key];
    }
    await store(tx, s, id, meta, prof, { readiness, coveragePct: readiness === "PARTIAL" ? coveragePct : null, path, dataSnapshotAt: new Date(), dataBasis: summary as unknown as Prisma.InputJsonValue });
    await audit(tx, { firmId: s.firm.id, userId: s.user.id, action: "update", objectType: "FirmRiskAssessment", objectId: id, fields: ["readiness", "path"] });
  });
  done();
  return { message: "Saved." };
}

/** Autosave one answer. Changing a calculated answer needs a reason (logged). */
export async function saveAnswerAction(id: string, key: string, value: number | number[], reason?: string): Promise<ActionState> {
  const s = await requireUser("approve.compliance");
  return withTenant(s.firm.id, async (tx) => {
    const prof = await profession(tx, s.firm.id);
    const ra = await tx.firmRiskAssessment.findUniqueOrThrow({ where: { id } });
    const meta = { ...((ra.answerMeta ?? {}) as unknown as Meta) };
    const m = meta[key];
    const user = await tx.user.findUniqueOrThrow({ where: { id: s.user.id }, select: { name: true } });
    const stamp = { answeredBy: user.name, answeredAt: new Date().toISOString() };
    const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
    if (m?.calcValue !== undefined && m.source !== "PREFILLED") {
      if (same(value, m.calcValue)) meta[key] = { source: "CALCULATED", value, calcValue: m.calcValue, calcBasis: m.calcBasis };
      else {
        if (!reason || reason.trim().length < 3) return { error: "Tell us why the calculated answer isn't right." };
        meta[key] = { ...m, source: "USER", value, overrideReason: reason.trim(), ...stamp };
        await audit(tx, { firmId: s.firm.id, userId: s.user.id, action: "update", objectType: "FirmRiskAssessment", objectId: id, fields: [`override.${key}`] });
      }
    } else meta[key] = { ...m, source: "USER", value, ...stamp };
    await store(tx, s, id, meta, prof);
    done();
    return { message: "Saved", data: { open: openQuestions(meta, prof).length } };
  });
}

/** The Compliance Officer checks the assessment before management approves it. */
export async function checkAction(id: string, fd?: FormData): Promise<ActionState> {
  const s = await requireUser("approve.compliance");
  { const c = confirmFirst(fd, "This marks the risk assessment as checked by you, the Compliance Officer, and sends it to the Compliance Manager for approval."); if (c) return c; }
  return withTenant(s.firm.id, async (tx) => {
    const ra = await tx.firmRiskAssessment.findUniqueOrThrow({ where: { id } });
    const prof = await profession(tx, s.firm.id);
    if (openQuestions((ra.answerMeta ?? {}) as unknown as Meta, prof).length) return { error: "Answer every question first." };
    await tx.firmRiskAssessment.update({ where: { id }, data: { status: "PENDING_APPROVAL", checkedById: s.user.id, checkedAt: new Date() } });
    await audit(tx, { firmId: s.firm.id, userId: s.user.id, action: "update", objectType: "FirmRiskAssessment", objectId: id, fields: ["checked"] });
    done();
    return { message: "Checked. The Compliance Manager can now approve it." };
  });
}

/** Annual review shortcut: the data situation is unchanged since the last approved assessment. */
export async function unchangedSinceLastAction(id: string): Promise<ActionState> {
  const s = await requireUser("approve.compliance");
  const last = await withTenant(s.firm.id, (tx) => tx.firmRiskAssessment.findFirst({ where: { status: "IN_FORCE" }, orderBy: { version: "desc" }, select: { readiness: true, coveragePct: true, path: true } }));
  if (!last?.readiness) return { error: "There's no earlier assessment with a data check to reuse." };
  return setReadinessAction(id, last.readiness as "COMPLETE" | "PARTIAL" | "NONE", last.coveragePct, (last.path as "A" | "B") ?? "B");
}
