import { requireUser } from "@/lib/server/session";
import { withTenant } from "@/lib/server/db";
import { can } from "@/lib/auth/permissions";
import Link from "next/link";
import { FirmProfileForm } from "@/components/firm-profile-form";
import { ActionForm, CountryField, Field, Submit } from "@/components/form";
import { addOfficeAction } from "@/app/app/settings/country-profile/actions";

/** Settings → Company Profile: what the firm gave at sign-up, changeable if it changes, plus offices in other countries. */
export default async function CompanyProfilePage() {
  const s = await requireUser();
  const { firm, offices } = await withTenant(s.firm.id, async (tx) => ({
    firm: await tx.firm.findUniqueOrThrow({ where: { id: s.firm.id }, select: { name: true, homeState: true, sectors: true, sectorOther: true, size: true } }),
    offices: await tx.office.findMany({ where: { isHome: false }, orderBy: { name: "asc" }, select: { id: true, name: true, memberState: true } }),
  }));
  const editOffices = can(s.user.roles, "countryProfile.edit");
  const edit = can(s.user.roles, "approve.compliance");
  return (
    <div className="max-w-3xl space-y-8">
      <div className="space-y-1">
        <h1 className="text-3xl">Company Profile</h1>
        <p className="text-muted">What you told us when you signed up. Change it here only if something changes.</p>
      </div>
      <section id="company-profile" className="space-y-2 rounded-2xl border border-border p-4" data-testid="company-profile">
        <h2 className="text-lg font-semibold">Your company</h2>
        <FirmProfileForm firm={firm} edit={edit} />
      </section>
      <section id="offices" className="space-y-2 rounded-2xl border border-border p-4 text-sm" data-testid="offices">
        <h2 className="text-lg font-semibold">Offices in other countries</h2>
        <p className="text-muted">A branch or work in another country follows that country&apos;s rules, with its own Country Profile.</p>
        {offices.length > 0 && (
          <ul className="divide-y divide-border">
            {offices.map((o) => <li key={o.id} className="flex justify-between gap-2 py-1.5"><span>{o.name} ({o.memberState})</span><Link href={`/app/settings/country-profile?office=${o.id}`} className="text-accent underline">Country Profile</Link></li>)}
          </ul>
        )}
        {editOffices && (
          <ActionForm action={addOfficeAction} className="grid gap-3 sm:grid-cols-3">
            <Field label="Office name" name="name" required />
            <CountryField label="Country of the office" name="memberState" required euFirst />
            <div className="flex items-end gap-2"><Submit variant="secondary">Add office</Submit></div>
          </ActionForm>
        )}
      </section>
    </div>
  );
}
