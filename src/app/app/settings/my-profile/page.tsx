import Link from "next/link";
import { requireUser } from "@/lib/server/session";
import { ActionForm, Field, Submit } from "@/components/form";
import { ROLE_LABELS } from "@/lib/auth/permissions";
import { capabilitiesOf } from "@/lib/auth/role-guide";
import { changePasswordAction, saveMyNameAction } from "./actions";

export const metadata = { title: "My Profile" };

/** Settings → My Profile: your name, sign-in details, and what your role lets you do [6 Dec 2026]. */
export default async function MyProfilePage() {
  const s = await requireUser();
  const { can: yes, cannot } = capabilitiesOf(s.user.roles);
  return (
    <div className="max-w-3xl space-y-8">
      <div className="space-y-1">
        <h1 className="text-3xl">My Profile</h1>
        <p className="text-muted">Your own details and what your role lets you do.</p>
      </div>

      <section className="space-y-3 rounded-2xl border border-border p-4" data-testid="my-details">
        <h2 className="text-lg font-semibold">Your details</h2>
        <ActionForm action={saveMyNameAction} className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" name="name" defaultValue={s.user.name} required autoComplete="name" />
          <div className="space-y-1 text-sm">
            <p className="font-medium">Email</p>
            <p className="py-2">{s.user.email}</p>
            <p className="text-xs text-muted">Your sign-in. To use another email, ask an Owner or Compliance Officer to invite it.</p>
          </div>
          <div className="sm:col-span-2"><Submit variant="secondary">Save name</Submit></div>
        </ActionForm>
      </section>

      <section className="space-y-3 rounded-2xl border border-border p-4" data-testid="my-role">
        <h2 className="text-lg font-semibold">Your role: {s.user.roles.map((r) => ROLE_LABELS[r]).join(" + ")}</h2>
        <div className="grid gap-4 text-sm sm:grid-cols-2">
          <div>
            <p className="font-medium">You can</p>
            <ul className="mt-1 space-y-1">{yes.map((c) => <li key={c.action}>✓ {c.label}</li>)}</ul>
          </div>
          {cannot.length > 0 && (
            <div>
              <p className="font-medium">Ask an Owner or Compliance Officer to</p>
              <ul className="mt-1 space-y-1 text-muted">{cannot.map((c) => <li key={c.action}>– {c.label}</li>)}</ul>
            </div>
          )}
        </div>
        <p className="text-xs text-muted">Roles are changed in <Link href="/app/team#roles" className="text-accent underline">Team → Members</Link>.</p>
      </section>

      <section className="space-y-3 rounded-2xl border border-border p-4" data-testid="my-password">
        <h2 className="text-lg font-semibold">Password</h2>
        <ActionForm action={changePasswordAction} className="grid gap-4 sm:grid-cols-3">
          <Field label="Current password" name="currentPassword" type="password" autoComplete="current-password" required />
          <Field label="New password" name="newPassword" type="password" autoComplete="new-password" required />
          <Field label="New password again" name="repeatPassword" type="password" autoComplete="new-password" required />
          <div className="sm:col-span-3"><Submit variant="secondary">Change password</Submit></div>
        </ActionForm>
      </section>

      <section className="space-y-2 rounded-2xl border border-border p-4 text-sm" data-testid="my-2fa">
        <h2 className="text-lg font-semibold">Two-factor sign-in</h2>
        {s.user.mfaEnrolled
          ? <p>On. Lost your phone? Use a recovery code at sign-in, or ask an Owner or Compliance Officer to reset it.</p>
          : <p>Not set up yet. <Link href="/mfa/setup" className="text-accent underline">Set it up now</Link>.</p>}
        <p className="text-muted">Your sessions on other devices are listed under <Link href="/app/security" className="text-accent underline">Security</Link>.</p>
      </section>
    </div>
  );
}
