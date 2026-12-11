import { ActionForm, Field, Submit } from "@/components/form";
import { INTEGRITY_QUESTIONS } from "@/lib/server/governance";
import { integrityAction } from "@/app/app/firm/records-actions";

/** The integrity declaration: on Staff Checks, and on Roles and duties when someone accepts a role [11 Dec 2026]. */
export function IntegrityForm({ name }: { name: string }) {
  const s = { user: { name } };
  return (
    <ActionForm action={integrityAction} className="space-y-4">
        <h2 className="text-lg font-semibold" data-testid="declaration-for">Your declaration: {s.user.name}</h2>
        <p className="text-sm text-muted">These questions are about you personally.</p>
        {INTEGRITY_QUESTIONS.map((q) => (
          <fieldset key={q.id} className="space-y-1 text-sm">
            <legend className="font-medium">{q.text.replace("{name}", s.user.name)}</legend>
            <div className="flex gap-6">
              <label className="flex items-center gap-2"><input type="radio" name={q.id} value="yes" /> Yes</label>
              <label className="flex items-center gap-2"><input type="radio" name={q.id} value="no" /> No</label>
            </div>
          </fieldset>
        ))}
        <Field label={`Your conflicts of interest, ${s.user.name} (clients, family, financial interests)`} name="conflicts" hint="Leave empty if none. Conflicted staff are excluded from that client." />
        <Submit>Make declaration</Submit>
      </ActionForm>
  );
}
