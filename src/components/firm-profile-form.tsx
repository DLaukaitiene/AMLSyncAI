import { ActionForm, Field, SelectWithOther, Submit } from "@/components/form";
import { SECTORS } from "@/lib/server/auth/flows";
import { saveFirmProfileAction } from "@/app/app/firm/actions";
import { countryName } from "@/lib/geo/countries";
import Link from "next/link";

/**
 * The Company Profile: what the firm gave at sign-up (name, country, sector, number of staff),
 * prefilled and changeable here if it ever changes. Nothing prompts the firm to revisit it [6 Dec 2026].
 */
export function FirmProfileForm({ firm, edit }: { firm: { name: string; homeState: string; sectors: string[]; sectorOther: string | null; size: number | null }; edit: boolean }) {
  return (
    <ActionForm action={saveFirmProfileAction}>
      <fieldset disabled={!edit} className="grid gap-4 sm:grid-cols-2">
        <Field label="Company name" name="name" defaultValue={firm.name} required />
        <div className="space-y-1 text-sm">
          <p className="font-medium">Country</p>
          <p className="py-2">{countryName(firm.homeState)}</p>
          <p className="text-xs text-muted">Moved your company to another country? <Link href="/app/support" className="text-accent underline">Contact us</Link>: the rules that apply change with it.</p>
        </div>
        <SelectWithOther label="Sector" name="sectors" options={SECTORS} otherValue="OTHER" otherLabel="Other gatekeeper (describe)" defaultValue={firm.sectors[0] ?? ""} defaultOther={firm.sectorOther ?? ""} placeholder={firm.sectors.length ? undefined : "Choose…"} />
        <Field label="Number of staff (including you)" name="size" type="number" defaultValue={firm.size ?? ""} hint="1 means a one-person firm: staff checks and an internal whistleblowing channel aren't needed." />
      </fieldset>
      {edit && <Submit>Save Company Profile</Submit>}
    </ActionForm>
  );
}
