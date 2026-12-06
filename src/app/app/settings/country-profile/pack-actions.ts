"use server";

import { revalidatePath } from "next/cache";
import type { ActionState } from "@/components/form";
import { requireUser } from "@/lib/server/session";
import { adminDb, withTenant, type Tx } from "@/lib/server/db";
import { currentProfile } from "@/lib/server/country-profile";
import { audit } from "@/lib/server/audit";
import { flagProgramIfChanged } from "@/lib/server/program-changes";
import { upsertTask } from "@/lib/server/cdd";
import { EU_CORE_VERSION } from "@/lib/rules/eu-core";
import { addMonths, toIsoDate } from "@/lib/rules/dates";
import type { CountryProfile } from "@/lib/rules/country-profile";
import { PROFESSIONS, professionOf, resolvePack, type Profession } from "@/lib/country-pack";
import { OVERRIDABLE, isStricter, nraEdition, type OverrideKey } from "@/lib/country-pack/apply";

const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const done = () => { revalidatePath("/app", "layout"); };

/**
 * Saves a firm change to its Country Profile as a new version (decisions keep the version that applied).
 * Only firm inputs change here: overrides, NRA sign-off, extra situations, closure days.
 */
async function newVersion(tx: Tx, s: { firm: { id: string }; user: { id: string } }, officeId: string | null, mutate: (p: CountryProfile) => CountryProfile, fields: string[]) {
  const cur = await currentProfile(tx, s.firm.id, officeId);
  const version = cur.version + 1;
  const row = await tx.countryProfileVersion.create({
    data: { firmId: s.firm.id, officeId, memberState: cur.saved.memberState, version, enteredById: s.user.id, source: "Firm input", data: mutate(cur.saved) as object },
  });
  const approval = await tx.approval.create({
    data: { firmId: s.firm.id, objectType: "CountryProfileVersion", objectId: row.id, decision: "APPROVED", userId: s.user.id, role: "COMPLIANCE_OFFICER", euCoreVersion: EU_CORE_VERSION, countryProfileVersion: version },
  });
  await tx.countryProfileVersion.update({ where: { id: row.id }, data: { approvalId: approval.id } });
  await audit(tx, { firmId: s.firm.id, userId: s.user.id, action: "update", objectType: "CountryProfile", objectId: row.id, fields });
  await flagProgramIfChanged(tx, s.firm.id);
  return { cur, version };
}

const officeOf = (fd: FormData) => str(fd, "officeId") || null;

/** Change the firm's profession; the supervisor and report route follow from the Country Pack. */
export async function setProfessionAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const s = await requireUser("countryProfile.edit");
  const p = str(fd, "profession");
  if (!(p in PROFESSIONS)) return { error: "Choose your profession from the list." };
  await withTenant(s.firm.id, async (tx) => {
    await tx.firm.update({ where: { id: s.firm.id }, data: { profession: p, sectors: [PROFESSIONS[p as Profession].sector] } });
    await audit(tx, { firmId: s.firm.id, userId: s.user.id, action: "update", objectType: "Firm", objectId: s.firm.id, fields: ["profession", "sectors"] });
  });
  done();
  return { message: `Saved: ${PROFESSIONS[p as Profession].label}. Your supervisor and report route are updated.` };
}

/** A firm rule stricter than the Country Pack (never more relaxed), with a reason. */
export async function addOverrideAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const s = await requireUser("countryProfile.edit");
  const key = str(fd, "fieldKey") as OverrideKey;
  const value = Number(str(fd, "value"));
  const reason = str(fd, "reason");
  if (!(key in OVERRIDABLE)) return { error: "Choose what you want to make stricter." };
  if (!Number.isFinite(value) || value <= 0) return { error: "Enter a number.", fieldErrors: { value: ["Enter a number."] } };
  if (reason.length < 3) return { error: "Give a reason.", fieldErrors: { reason: ["Required."] } };
  return withTenant(s.firm.id, async (tx) => {
    const cur = await currentProfile(tx, s.firm.id, officeOf(fd));
    const firm = await tx.firm.findUniqueOrThrow({ where: { id: s.firm.id }, select: { profession: true, sectors: true } });
    const pack = resolvePack(cur.saved.memberState, professionOf(firm), toIsoDate(new Date()));
    const packValue = key === "cashReportThreshold" ? pack.get<{ thresholdEUR: number }>("cashReport").current?.value.thresholdEUR
      : key === "cashReportDays" ? pack.get<{ days: number }>("cashReport").current?.value.days
      : pack.get<number>(({ fiuRequestDays: "fiuRequestDays", cashCap: "cashCap", retentionYears: "retentionYears" } as const)[key]).current?.value;
    if (!isStricter(key, value, packValue)) {
      return { error: `Only a stricter rule is allowed: ${OVERRIDABLE[key].stricter === "lower" ? "lower" : "higher"} than ${packValue}.`, fieldErrors: { value: ["Not stricter."] } };
    }
    const user = await tx.user.findUniqueOrThrow({ where: { id: s.user.id }, select: { name: true } });
    const { version } = await newVersion(tx, s, officeOf(fd), (p) => ({ ...p, overrides: [...p.overrides.filter((o) => o.fieldKey !== key), { fieldKey: key, value, reason, createdBy: user.name, createdAt: new Date().toISOString() }] }), [`overrides.${key}`]);
    done();
    return { message: `Saved as version ${version}: your firm's stricter rule applies.` };
  });
}

export async function removeOverrideAction(fieldKey: string, officeId: string | null): Promise<ActionState> {
  const s = await requireUser("countryProfile.edit");
  await withTenant(s.firm.id, (tx) => newVersion(tx, s, officeId, (p) => ({ ...p, overrides: p.overrides.filter((o) => o.fieldKey !== fieldKey) }), [`overrides.${fieldKey}`]));
  done();
  return { message: "Removed: the Country Pack value applies again." };
}

/** Extra high-risk situations the firm adds (it can't untick AMLSync's), and the NRA review sign-off. */
export async function saveNraAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const s = await requireUser("countryProfile.edit");
  const extra = str(fd, "extra").split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(0, 30);
  const signOff = fd.get("signOff") === "on";
  return withTenant(s.firm.id, async (tx) => {
    const cur = await currentProfile(tx, s.firm.id, officeOf(fd));
    const firm = await tx.firm.findUniqueOrThrow({ where: { id: s.firm.id }, select: { profession: true, sectors: true } });
    const today = toIsoDate(new Date());
    const edition = nraEdition(resolvePack(cur.saved.memberState, professionOf(firm), today));
    const user = await tx.user.findUniqueOrThrow({ where: { id: s.user.id }, select: { name: true } });
    const dueOn = addMonths(today, 12);
    const { version } = await newVersion(tx, s, officeOf(fd), (p) => ({
      ...p,
      additionalEddCases: extra.map((d, i) => ({ id: `firm-${i + 1}`, description: d })),
      nraSignOff: signOff ? { edition, byName: user.name, at: new Date().toISOString(), dueOn } : p.nraSignOff,
    }), ["additionalEddCases", ...(signOff ? ["nraSignOff"] : [])]);
    if (signOff) await upsertTask(tx, { firmId: s.firm.id, kind: "nra-review", objectType: "Firm", objectId: s.firm.id, dueOn });
    done();
    return { message: signOff ? `Saved as version ${version}. Next review due ${dueOn}; it's in your Compliance Calendar.` : `Saved as version ${version}.` };
  });
}

/** The firm's own closure days (its calendar only; legal deadlines don't use them). */
export async function saveClosureDaysAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const s = await requireUser("countryProfile.edit");
  const days = str(fd, "days").split(/[\s,]+/).filter(Boolean);
  const bad = days.find((d) => !/^\d{4}-\d{2}-\d{2}$/.test(d));
  if (bad) return { error: `Use YYYY-MM-DD: "${bad}".`, fieldErrors: { days: ["Use YYYY-MM-DD, one per line."] } };
  const { version } = await withTenant(s.firm.id, (tx) => newVersion(tx, s, officeOf(fd), (p) => ({ ...p, firmClosureDays: [...new Set(days)].sort() }), ["firmClosureDays"]));
  done();
  return { message: `Saved as version ${version}.` };
}

/** "Report an error" on a Country Pack value: goes to AMLSync's Backoffice queue. */
export async function reportPackErrorAction(fieldKey: string, memberState: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const s = await requireUser();
  const message = str(fd, "message").slice(0, 2000);
  if (message.length < 5) return { error: "Tell us what's wrong.", fieldErrors: { message: ["Required."] } };
  await adminDb.countryPackErrorReport.create({ data: { firmId: s.firm.id, userId: s.user.id, memberState, fieldKey, message, source: str(fd, "source").slice(0, 500) || null } });
  return { message: "Thank you. AMLSync will check it and correct it for every firm if needed." };
}

/** For countries where the Country Pack doesn't have an authority yet: the firm's own entry is used meanwhile. */
export async function saveMissingAuthoritiesAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const s = await requireUser("countryProfile.edit");
  const pair = (k: string) => { const name = str(fd, `${k}.name`), channel = str(fd, `${k}.channel`); return name && channel ? { name, channel } : null; };
  const half = ["supervisor", "fiu", "sanctionsAuthority", "boRegister"].find((k) => !!str(fd, `${k}.name`) !== !!str(fd, `${k}.channel`));
  if (half) return { error: "Enter both the name and how to contact them." };
  const { version } = await withTenant(s.firm.id, (tx) => newVersion(tx, s, officeOf(fd), (p) => {
    const sup = pair("supervisor"), fiu = pair("fiu"), san = pair("sanctionsAuthority"), bo = pair("boRegister");
    return { ...p, supervisors: sup ? [{ ...sup, sector: "All sectors" }] : p.supervisors, fiu: fiu ?? p.fiu, sanctionsAuthority: san ?? p.sanctionsAuthority, boRegister: bo ?? p.boRegister };
  }, ["authorities"]));
  done();
  return { message: `Saved as version ${version}.` };
}

/** The firm confirms it checked the Country Profile (recorded with the Country Pack version it saw). */
export async function confirmProfileAction(officeId: string | null, packVersion: number): Promise<ActionState> {
  const s = await requireUser("countryProfile.edit");
  const { version } = await withTenant(s.firm.id, async (tx) => {
    const user = await tx.user.findUniqueOrThrow({ where: { id: s.user.id }, select: { name: true } });
    return newVersion(tx, s, officeId, (p) => ({ ...p, confirmation: { byName: user.name, at: new Date().toISOString(), packVersion } }), ["confirmation"]);
  });
  done();
  return { message: `Confirmed (version ${version}).` };
}
