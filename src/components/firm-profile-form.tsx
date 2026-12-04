import { ActionForm, Field, Submit } from "@/components/form";
import { SECTORS } from "@/lib/server/auth/flows";
import { saveFirmProfileAction } from "@/app/app/firm/actions";

const CLIENT_TYPES = ["Individuals", "Companies", "Trusts and arrangements", "Non-profit organisations", "Non-EU clients"];

/** The Company Profile: what it does and for whom. The risk assessment and AML Program are built from it. */
export function FirmProfileForm({ firm, edit }: { firm: { sectors: string[]; services: string[]; clientTypes: string[]; size: number | null; crossBorderPct: number | null; usesCash: boolean }; edit: boolean }) {
  return (
        <ActionForm action={saveFirmProfileAction}>
          <fieldset disabled={!edit} className="space-y-4">
            <fieldset className="space-y-1 text-sm">
              <legend className="font-medium">Sectors</legend>
              <div className="grid gap-1 sm:grid-cols-2">
                {SECTORS.map(([v, l]) => <label key={v} className="flex items-center gap-2"><input type="checkbox" name="sectors" value={v} defaultChecked={firm.sectors.includes(v)} /> {l}</label>)}
              </div>
            </fieldset>
            <Field label="Services (one per line)" name="services">
              <textarea name="services" rows={3} aria-label="Services" defaultValue={firm.services.join("\n")} className="w-full rounded border border-border bg-transparent px-3 py-2 text-sm" />
            </Field>
            <fieldset className="space-y-1 text-sm">
              <legend className="font-medium">Client types</legend>
              <div className="flex flex-wrap gap-4">{CLIENT_TYPES.map((t) => <label key={t} className="flex items-center gap-2"><input type="checkbox" name="clientTypes" value={t} defaultChecked={firm.clientTypes.includes(t)} /> {t}</label>)}</div>
            </fieldset>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Number of staff (including you)" name="size" type="number" defaultValue={firm.size ?? ""} hint="1 means a one-person firm: staff checks and an internal whistleblowing channel aren't needed." />
              <Field label="Cross-border business (%)" name="crossBorderPct" type="number" defaultValue={firm.crossBorderPct ?? ""} />
            </div>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="usesCash" defaultChecked={firm.usesCash} /> We accept cash</label>
          </fieldset>
          {edit && <Submit>Save Company Profile</Submit>}
        </ActionForm>
  );
}
