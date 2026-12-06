import { ActionForm, Field, Submit } from "@/components/form";
import { SECTORS } from "@/lib/server/auth/flows";
import { saveFirmProfileAction } from "@/app/app/firm/actions";

/** The Company Profile: the firm's sector (chosen at sign-up) and number of staff [6 Dec 2026]. */
export function FirmProfileForm({ firm, edit }: { firm: { sectors: string[]; size: number | null }; edit: boolean }) {
  return (
    <ActionForm action={saveFirmProfileAction}>
      <fieldset disabled={!edit} className="grid gap-4 sm:grid-cols-2">
        <Field label="Sector" name="sectors">
          <select name="sectors" aria-label="Sector" defaultValue={firm.sectors[0] ?? ""} className="w-full rounded border border-border bg-background px-3 py-2 text-sm">
            {!firm.sectors.length && <option value="">Choose…</option>}
            {SECTORS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </Field>
        <Field label="Number of staff (including you)" name="size" type="number" defaultValue={firm.size ?? ""} hint="1 means a one-person firm: staff checks and an internal whistleblowing channel aren't needed." />
      </fieldset>
      {edit && <Submit>Save Company Profile</Submit>}
    </ActionForm>
  );
}
