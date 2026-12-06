import Link from "next/link";
import { redirect } from "next/navigation";
import { ActionForm, Field, Submit } from "@/components/form";
import { getSession } from "@/lib/server/session";
import { mfaAction } from "../../actions";

export default async function MfaPage({ searchParams }: { searchParams: Promise<{ next?: string; recovery?: string }> }) {
  const { next, recovery } = await searchParams;
  const q = (r: boolean) => { const u = new URLSearchParams(); if (next) u.set("next", next); if (r) u.set("recovery", "1"); const t = u.toString(); return `/login/mfa${t ? `?${t}` : ""}`; };
  const s = await getSession();
  if (!s || s.stage !== "MFA_PENDING") redirect("/login");
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Two-factor authentication</h1>
      <ActionForm action={mfaAction}>
        {next && <input type="hidden" name="next" value={next} />}
        {recovery ? (
          <Field key="recovery" label="Recovery code" name="code" autoComplete="off" required hint={<>Use one of the recovery codes you saved when you set up two-factor authentication. Each works once. <Link href={q(false)} className="text-accent underline">Use your authenticator app instead</Link></>} />
        ) : (
          <Field key="totp" label="6-digit code from your authenticator app" name="code" inputMode="numeric" autoComplete="one-time-code" required hint={<>Lost your phone? <Link href={q(true)} className="text-accent underline">Use a recovery code</Link></>} />
        )}
        <Submit>Sign in</Submit>
      </ActionForm>
    </div>
  );
}
