import { requireUser } from "@/lib/server/session";
import { withTenant } from "@/lib/server/db";
import { can, ROLE_LABELS, type AppRole } from "@/lib/auth/permissions";
import { ActionForm, Field, Submit } from "@/components/form";
import { ActionButton } from "@/components/action-button";
import { changeRoleAction, inviteAction, removeUserAction, resetMfaAction, revokeInviteAction } from "./actions";
import { CAPABILITIES, ROLE_CHOICES, ROLE_ORDER } from "@/lib/auth/role-guide";
import { Help } from "@/components/help";

export default async function TeamPage() {
  const s = await requireUser();
  const manage = can(s.user.roles, "team.invite");
  const { users, invites } = await withTenant(s.firm.id, async (tx) => ({
    users: await tx.user.findMany({ where: { deactivatedAt: null }, orderBy: { createdAt: "asc" } }),
    invites: manage ? await tx.invitation.findMany({ where: { acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } }, orderBy: { createdAt: "desc" } }) : [],
  }));

  return (
    <div className="space-y-8">
      <h1 className="text-3xl">Team</h1>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">Users</h2>
        <ul className="divide-y divide-border rounded-xl border border-border text-sm">
          {users.map((u) => (
            <li key={u.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2">
              <span>
                <span className="font-medium">{u.name}</span> <span className="text-muted">{u.email}</span>
                {u.external && <span className="ml-2 rounded border border-border px-1 text-xs">external</span>}
                <span className="block text-muted">{u.roles.map((r) => ROLE_LABELS[r as AppRole]).join(", ")}{!u.mfaEnrolledAt && " · two-factor not set up yet"}</span>
              </span>
              {manage && u.id !== s.user.id && (
                <span className="flex flex-wrap items-start gap-2">
                  <ActionForm action={changeRoleAction.bind(null, u.id)} className="flex items-start gap-2">
                    <select name="role" aria-label={`Role of ${u.name}`} defaultValue={ROLE_CHOICES.find(([, r]) => r.length === u.roles.length && r.every((x) => u.roles.includes(x)))?.[0] ?? ""} className="rounded border border-border bg-background px-2 py-1 text-sm">
                      {ROLE_CHOICES.map(([k, r]) => <option key={k} value={k}>{r.map((x) => ROLE_LABELS[x]).join(" + ")}</option>)}
                    </select>
                    <Submit variant="secondary">Change role</Submit>
                  </ActionForm>
                  {u.mfaEnrolledAt && <ActionButton action={resetMfaAction.bind(null, u.id)}>Reset two-factor</ActionButton>}
                  <ActionButton action={removeUserAction.bind(null, u.id)} variant="danger">Remove</ActionButton>
                </span>
              )}
            </li>
          ))}
        </ul>
      </section>

      <section className="space-y-2" id="roles" data-testid="role-table">
        <h2 className="text-lg font-semibold">What each role can do</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-muted"><tr><th className="py-1 pr-3 font-normal"></th>{ROLE_ORDER.map((r) => <th key={r} className="px-2 py-1 font-normal">{ROLE_LABELS[r]}</th>)}</tr></thead>
            <tbody className="divide-y divide-border">
              {CAPABILITIES.map((c) => (
                <tr key={c.action}><td className="py-1.5 pr-3">{c.label}</td>{ROLE_ORDER.map((r) => <td key={r} className="px-2 py-1.5 text-center">{can([r], c.action) ? <span aria-label="yes">✓</span> : <span aria-label="no" className="text-muted">–</span>}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {manage && (
        <>
          {invites.length > 0 && (
            <section className="space-y-2">
              <h2 className="text-lg font-semibold">Pending invitations</h2>
              <ul className="divide-y divide-border rounded-xl border border-border text-sm">
                {invites.map((i) => (
                  <li key={i.id} className="flex items-center justify-between px-4 py-2">
                    <span>
                      {i.name} <span className="text-muted">{i.email} · expires {i.expiresAt.toISOString().slice(0, 16).replace("T", " ")} UTC</span>
                    </span>
                    <ActionButton action={revokeInviteAction.bind(null, i.id)}>Withdraw</ActionButton>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="max-w-md space-y-2">
            <h2 className="text-lg font-semibold">Invite a user</h2>
            <div className="flex items-start gap-2 text-sm text-muted"><p>People join only by invitation, with any email address.</p><Help>Choose the External Reviewer role for someone outside your firm (for example an AMLSync Expert reviewer); external users are labelled everywhere.</Help></div>
            <ActionForm action={inviteAction}>
              <Field label="Name" name="name" required />
              <Field label="Email" name="email" type="email" required />
              <Field label="Role" name="role" required>
                <select name="role" defaultValue="STAFF" aria-label="Role" className="w-full rounded border border-border bg-background px-3 py-2 text-sm">
                  {(Object.keys(ROLE_LABELS) as AppRole[]).map((r) => (
                    <option key={r} value={r}>{ROLE_LABELS[r]}</option>
                  ))}
                </select>
              </Field>
              <Submit>Send invitation</Submit>
            </ActionForm>
          </section>
        </>
      )}
    </div>
  );
}
