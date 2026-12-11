import Link from "next/link";
import { requireUser } from "@/lib/server/session";
import { withTenant } from "@/lib/server/db";
import { can } from "@/lib/auth/permissions";
import { appointeeName, ensureAppointments, isOnePersonFirm } from "@/lib/server/governance";
import { ActionForm, Submit } from "@/components/form";
import { acceptAppointmentAction, reassignDutyAction, saveAppointmentsAction } from "./actions";
import { ActionButton } from "@/components/action-button";
import { IntegrityForm } from "@/components/integrity-form";
import { AppointmentsForm } from "@/components/appointments-form";
import { resolveDuties, withoutArticles, type DutyRole, type Holder } from "@/lib/firm/responsibilities";
import { Help, PageTitle } from "@/components/help";
import { ROLE_HELP } from "@/components/role-help";
import { supervisorContact } from "@/lib/server/supervisor-contact";

const FN = { "compliance-manager": "Compliance Manager", "compliance-officer": "Compliance Officer" } as const;
const day = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const small = "rounded border border-border bg-background px-2 py-1 text-sm";

export default async function GovernancePage() {
  const s = await requireUser();
  const data = await withTenant(s.firm.id, async (tx) => {
    await ensureAppointments(tx, s.firm.id);
    return {
      appts: await tx.appointment.findMany({ orderBy: { fromDate: "desc" } }),
      users: await tx.user.findMany({ where: { deactivatedAt: null, external: false }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
      allUsers: new Map((await tx.user.findMany()).map((u) => [u.id, u.name])),
      duties: ((await tx.firm.findUniqueOrThrow({ where: { id: s.firm.id }, select: { responsibilities: true } })).responsibilities ?? {}) as Record<string, unknown>,
      onePerson: await isOnePersonFirm(tx, s.firm.id),
      sup: await supervisorContact(tx, s.firm.id),
      myDeclaration: await tx.integrityDeclaration.findFirst({ where: { userId: s.user.id }, orderBy: { declaredAt: "desc" }, select: { declaredAt: true } }),
    };
  });
  const mgmt = can(s.user.roles, "approve.management");
  const manageDuties = can(s.user.roles, "approve.compliance");
  const current = { "compliance-manager": data.appts.find((a) => a.function === "compliance-manager" && !a.toDate), "compliance-officer": data.appts.find((a) => a.function === "compliance-officer" && !a.toDate) };
  const cm = current["compliance-manager"], co = current["compliance-officer"];
  const samePerson = !!cm && !!co && (cm.userId ? cm.userId === co.userId : !!cm.email && cm.email === co.email);
  const holder = (fn: DutyRole): Holder | null => { const a = current[fn]; return a ? { userId: a.userId, name: appointeeName(a, data.allUsers) } : null; };
  const active = new Map(data.users.map((u) => [u.id, u.name]));
  const rows = resolveDuties(data.duties, { "compliance-manager": holder("compliance-manager"), "compliance-officer": holder("compliance-officer") }, active);
  const uncovered = rows.filter((r) => r.source === "none").length;
  // A new appointment is confirmed once the appointee has made their integrity declaration and accepted it [11 Dec 2026].
  const notAccepted = (fn: DutyRole) => !!current[fn] && !current[fn]!.acceptedAt;
  const mine = (["compliance-manager", "compliance-officer"] as const).filter((fn) => notAccepted(fn) && current[fn]!.userId === s.user.id);
  const declaredFor = mine.length > 0 && (data.onePerson || (!!data.myDeclaration && data.myDeclaration.declaredAt.getTime() >= Math.min(...mine.map((fn) => current[fn]!.createdAt.getTime())) - 30 * 86_400_000));
  const waiting = (fn: DutyRole) => notAccepted(fn) ? <span className="text-amber-800 dark:text-amber-300" data-testid={`not-accepted-${fn}`}> · not accepted yet</span> : null;
  const pendingNotice = (["compliance-manager", "compliance-officer"] as const).filter((fn) => current[fn]?.needsNotice && !current[fn]?.notifiedAt && !notAccepted(fn));
  const informed = (["compliance-manager", "compliance-officer"] as const).filter((fn) => current[fn]?.needsNotice && current[fn]?.notifiedAt);
  const history = data.appts.filter((a) => a.toDate);
  const roleName = (fn: DutyRole) => (samePerson ? "Compliance Manager & Compliance Officer" : FN[fn]);

  // One table per role, side by side (Compliance Manager | Compliance Officer).
  const tables = (editable: boolean) => (
    <div className="grid items-start gap-4 lg:grid-cols-2">
      {(["compliance-officer", "compliance-manager"] as const).map((fn) => (
        <div key={fn} className="space-y-2" data-testid={`duties-${fn}`}>
          <h3 className="flex flex-wrap items-center gap-1.5 font-semibold">{FN[fn]}<Help label={`What does the ${FN[fn]} do?`}>{ROLE_HELP[fn]}</Help><span className="font-normal text-muted">· {holder(fn)?.name ?? "not appointed"}</span></h3>
          {table(editable, rows.filter((r) => r.role === fn))}
        </div>
      ))}
    </div>
  );
  const table = (editable: boolean, list: typeof rows) => (
    <div className="overflow-x-auto rounded-2xl border border-border">
      <table className="w-full text-sm">
        <thead className="bg-surface text-left text-muted">
          <tr><th className="px-3 py-2 font-medium">Duty</th><th className="px-3 py-2 font-medium">Who</th>{editable && <th className="px-3 py-2"><span className="sr-only">Change</span></th>}</tr>
        </thead>
        <tbody className="divide-y divide-border">
          {list.map((r) => (
            <tr key={r.key} data-testid="responsibility" className="align-top">
              <td className="px-3 py-2.5"><span className="block font-medium">{withoutArticles(r.label)}</span><span className="block text-xs text-muted">{withoutArticles(r.hint)}</span></td>
              <td className="px-3 py-2.5">
                {r.source === "outsourced" ? <>Outside provider · <Link href="/app/firm/outsourcing" className="text-accent underline">Outsourcing</Link></>
                  : r.source === "none" ? <span className="text-amber-800 dark:text-amber-300">Nobody yet: appoint the {FN[r.role]}</span>
                  : <>{r.owners.join(", ")}<span className="block text-xs text-muted">{r.source === "role" ? roleName(r.role) : "Reassigned"}</span></>}
              </td>
              {editable && (
                <td className="px-3 py-2.5 text-right">
                  {r.locked ? (
                    <span className="text-xs text-muted">Stays with the {FN[r.role]}</span>
                  ) : (
                    <details className="relative inline-block text-left">
                      <summary className="cursor-pointer list-none text-accent underline [&::-webkit-details-marker]:hidden">Reassign</summary>
                      <ActionForm action={reassignDutyAction.bind(null, r.key)} className="absolute right-0 top-full z-20 mt-1 flex w-72 flex-wrap items-center gap-2 rounded-xl border border-border bg-background p-3 shadow-[var(--shadow)]">
                        <select name="to" defaultValue={r.source === "outsourced" ? "outsourced" : r.to[0] ?? "role"} className={small} aria-label={`Reassign: ${withoutArticles(r.label)}`}>
                          <option value="role">{FN[r.role]}{holder(r.role) ? ` (${holder(r.role)!.name})` : ""}</option>
                          {data.users.filter((u) => u.id !== holder(r.role)?.userId).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                          <option value="outsourced">An outside provider</option>
                        </select>
                        <Submit variant="secondary">Save</Submit>
                      </ActionForm>
                    </details>
                  )}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  return (
    <div className="max-w-5xl space-y-8">
      <div>
        <PageTitle className="text-3xl">Roles and duties</PageTitle>
      </div>

      <section className="space-y-3 rounded-2xl border border-border p-4 text-sm" id="appointments" data-testid="appointments">
        <h2 className="text-xl font-semibold">Appointments</h2>
        {samePerson ? (
          <p className="flex flex-wrap items-center gap-1.5" data-testid="appointment-same">
            <strong className="inline-flex items-center gap-1">Compliance Manager<Help label="What does the Compliance Manager do?">{ROLE_HELP["compliance-manager"]}</Help></strong>
            <strong className="inline-flex items-center gap-1">&amp; Compliance Officer<Help label="What does the Compliance Officer do?">{ROLE_HELP["compliance-officer"]}</Help>:</strong>
            {appointeeName(cm!, data.allUsers)} since {day(cm!.fromDate > co!.fromDate ? cm!.fromDate : co!.fromDate)}{waiting("compliance-officer") ?? waiting("compliance-manager")}
          </p>
        ) : (
          (["compliance-manager", "compliance-officer"] as const).map((fn) => (
            <p key={fn} className="flex flex-wrap items-center gap-1.5" data-testid={`appointment-${fn}`}>
              <strong className="inline-flex items-center gap-1">{FN[fn]}<Help label={`What does the ${FN[fn]} do?`}>{ROLE_HELP[fn]}</Help>:</strong>
              {current[fn] ? <>{appointeeName(current[fn]!, data.allUsers)} since {day(current[fn]!.fromDate)}{waiting(fn)}</> : <span className="text-amber-800 dark:text-amber-300">not appointed</span>}
            </p>
          ))
        )}

        {mine.length > 0 && (
          <div className="space-y-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-950 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100" data-testid="accept-role">
            <p className="font-semibold">You&apos;ve been appointed {mine.length === 2 ? "Compliance Manager & Compliance Officer" : FN[mine[0]]}. Accept the role to confirm it.</p>
            {!data.onePerson && (
              <div className="space-y-2">
                <p><strong>1. Integrity declaration</strong>{declaredFor ? <> · done on {day(data.myDeclaration!.declaredAt)} ✓</> : null}</p>
                {!declaredFor && <div className="rounded-lg bg-background p-3 text-foreground"><IntegrityForm name={s.user.name} /></div>}
              </div>
            )}
            <div className="flex flex-wrap items-center gap-3">
              {!data.onePerson && <strong>2.</strong>}
              {declaredFor
                ? <ActionButton action={acceptAppointmentAction} variant="primary">Accept the role</ActionButton>
                : <button type="button" disabled className="cursor-not-allowed rounded-full bg-brand px-4 py-2 text-sm font-semibold text-brand-ink opacity-50">Accept the role</button>}
            </div>
          </div>
        )}
        {(["compliance-manager", "compliance-officer"] as const).some((fn) => notAccepted(fn) && current[fn]!.userId !== s.user.id) && (
          <p className="text-muted">Not confirmed until the appointed person makes their integrity declaration and accepts the role.</p>
        )}

        {pendingNotice.length > 0 && manageDuties && (
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 dark:border-amber-800 dark:bg-amber-950">
            <span>Change saved. Inform your supervisor{data.sup.coChangeDays ? <> within <strong>{data.sup.coChangeDays} working days</strong></> : ""}:</span>
            {pendingNotice.map((fn) => (
              <Link key={fn} href={`/app/firm/governance/notify/${current[fn]!.id}`} className="inline-flex rounded-full bg-brand px-4 py-1.5 font-semibold text-brand-ink hover:brightness-105" data-testid={`inform-regulator-${fn}`}>
                Inform your supervisor{pendingNotice.length > 1 ? ` (${FN[fn]})` : ""}
              </Link>
            ))}
          </div>
        )}
        {informed.map((fn) => (
          <p key={fn} className="text-muted">{FN[fn]}: regulator informed on {day(current[fn]!.notifiedAt!)} · <Link href={`/app/firm/governance/notify/${current[fn]!.id}`} className="text-accent underline">View the email</Link></p>
        ))}

        {mgmt && (
          <details className="group">
            <summary className="inline-flex cursor-pointer list-none rounded-full border border-border px-4 py-1.5 font-semibold hover:border-accent [&::-webkit-details-marker]:hidden" data-testid="appointments-change">Change</summary>
            <div className="mt-3 space-y-3">
              <AppointmentsForm action={saveAppointmentsAction} users={data.users} managerId={cm?.userId ?? null} officerId={co?.userId ?? null} />
            </div>
          </details>
        )}

        {history.length > 0 && (
          <details className="text-muted">
            <summary className="cursor-pointer">Earlier appointments</summary>
            <ul className="mt-1 space-y-0.5">
              {history.map((a) => <li key={a.id}>{FN[a.function as DutyRole]}: {appointeeName(a, data.allUsers)}, {day(a.fromDate)} – {day(a.toDate!)}{a.reason ? ` (${a.reason})` : ""}</li>)}
            </ul>
          </details>
        )}
      </section>

      <section className="space-y-3" id="duties">
        <h2 className="text-xl font-semibold">Who does each duty</h2>
        {uncovered ? (
          <p className="text-sm font-semibold text-amber-800 dark:text-amber-300">{uncovered} of {rows.length} duties have nobody: appoint both roles above.</p>
        ) : (
          <p className="text-sm font-semibold text-green-800 dark:text-green-300" data-testid="duties-covered">All {rows.length} duties covered ✓</p>
        )}
        {data.onePerson && !uncovered ? (
          <>
            <p className="text-sm text-muted">They&apos;re all with you as Compliance Manager &amp; Compliance Officer. Nothing to do here.</p>
            <details className="text-sm"><summary className="cursor-pointer text-accent underline">See the list</summary><div className="mt-2">{tables(false)}</div></details>
          </>
        ) : (
          <>
            {tables(manageDuties)}
          </>
        )}
      </section>

    </div>
  );
}
