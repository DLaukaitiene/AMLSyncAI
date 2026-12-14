import { requireUser } from "@/lib/server/session";
import { withTenant } from "@/lib/server/db";
import { can } from "@/lib/auth/permissions";
import Link from "next/link";
import { FirmProfileForm } from "@/components/firm-profile-form";
import { ActionForm, CountryField, Field, Submit } from "@/components/form";
import { addOfficeAction } from "@/app/app/settings/country-profile/actions";
import { removeLogoAction, uploadLogoAction } from "@/app/app/firm/actions";
import { ActionButton } from "@/components/action-button";

/** Settings → Company Profile: what the firm gave at sign-up, changeable if it changes, plus offices in other countries. */
export default async function CompanyProfilePage() {
  const s = await requireUser();
  const { firm, offices, logo } = await withTenant(s.firm.id, async (tx) => ({
    firm: await tx.firm.findUniqueOrThrow({ where: { id: s.firm.id }, select: { name: true, homeState: true, sectors: true, sectorOther: true, size: true } }),
    logo: await tx.firmLogo.findUnique({ where: { firmId: s.firm.id }, select: { updatedAt: true } }),
    offices: await tx.office.findMany({ where: { isHome: false }, orderBy: { name: "asc" }, select: { id: true, name: true, memberState: true } }),
  }));
  const editOffices = can(s.user.roles, "countryProfile.edit");
  const edit = can(s.user.roles, "approve.compliance");
  return (
    <div className="max-w-3xl space-y-8">
      <div className="space-y-1">
        <h1 className="text-3xl">Company Profile</h1>
        <p className="text-muted">What you told us when you signed up.</p>
      </div>
      <section id="company-profile" className="space-y-2 rounded-2xl border border-border p-4" data-testid="company-profile">
        <h2 className="text-lg font-semibold">Your company</h2>
        <FirmProfileForm firm={firm} edit={edit} />
      </section>
      <section id="logo" className="space-y-3 rounded-2xl border border-border p-4 text-sm" data-testid="company-logo">
        <h2 className="text-lg font-semibold">Company logo</h2>
        <p className="text-muted">Shown on your team&apos;s training certificates. PNG or JPEG, up to 1 MB.</p>
        {logo
          ? <div className="inline-flex rounded-xl border border-border bg-white p-3">
              {/* eslint-disable-next-line @next/next/no-img-element -- a private, per-firm image served by our own route */}
              <img src={`/api/firm-logo?v=${logo.updatedAt.getTime()}`} alt="Your company logo" className="max-h-16 max-w-60 object-contain" /></div>
          : <p className="text-muted">No logo yet: certificates show your company name instead.</p>}
        {edit && (
          <div className="flex flex-wrap items-end gap-3">
            <ActionForm action={uploadLogoAction} className="flex flex-wrap items-end gap-3">
              <Field label={logo ? "Replace logo" : "Upload logo"} name="logo"><input type="file" name="logo" accept="image/png,image/jpeg" aria-label={logo ? "Replace logo" : "Upload logo"} className="text-sm" /></Field>
              <Submit variant="secondary">Save logo</Submit>
            </ActionForm>
            {logo && <ActionButton action={removeLogoAction}>Remove logo</ActionButton>}
          </div>
        )}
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
