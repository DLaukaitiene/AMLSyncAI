import { requireUser } from "@/lib/server/session";
import { withTenant } from "@/lib/server/db";
import { can } from "@/lib/auth/permissions";
import { FirmProfileForm } from "@/components/firm-profile-form";

/** Firm Settings: the Company Profile (sector, number of staff). AI drafting is under Security. */
export default async function FirmSettingsPage() {
  const s = await requireUser();
  const firm = await withTenant(s.firm.id, (tx) => tx.firm.findUniqueOrThrow({ where: { id: s.firm.id }, select: { sectors: true, size: true } }));
  const edit = can(s.user.roles, "approve.compliance");
  return (
    <div className="max-w-3xl space-y-8">
      <div className="space-y-1">
        <h1 className="text-3xl">Firm Settings</h1>
        <p className="text-muted">Settings that apply to everyone in your firm.</p>
      </div>
      <section id="company-profile" className="space-y-2 rounded-2xl border border-border p-4" data-testid="company-profile">
        <h2 className="text-lg font-semibold">Company Profile</h2>
        <FirmProfileForm firm={firm} edit={edit} />
      </section>
    </div>
  );
}
