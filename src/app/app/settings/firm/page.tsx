import { requireUser } from "@/lib/server/session";
import { withTenant } from "@/lib/server/db";
import { aiEnabled, aiProviderLabel, aiUsageThisMonth } from "@/lib/server/ai";
import { can } from "@/lib/auth/permissions";
import { ActionForm, Field, Submit } from "@/components/form";
import { Help } from "@/components/help";
import { setAiDraftingAction } from "@/app/app/firm/actions";
import { setDefaultScopeAction } from "@/app/app/clients/actions";
import { FirmProfileForm } from "@/components/firm-profile-form";

/** Firm-wide settings: Company Profile (sector, staff), AI drafting and how new client files start. */
export default async function FirmSettingsPage() {
  const s = await requireUser();
  const { firm, aiUsage } = await withTenant(s.firm.id, async (tx) => ({
    firm: await tx.firm.findUniqueOrThrow({ where: { id: s.firm.id }, select: { aiDrafting: true, defaultCddScope: true, sectors: true, size: true } }),
    aiUsage: await aiUsageThisMonth(tx, s.firm.id),
  }));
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
      {/* Shown only once AI drafting is available on this server [6 Dec 2026]. */}
      {aiEnabled() && (
        <section className="space-y-2 rounded-2xl border border-border p-4" data-testid="ai-drafting">
          <h2 className="text-lg font-semibold">AI drafting</h2>
          <div className="flex items-start gap-2 text-sm text-muted"><p>Drafts of report narratives, policy sections and owners from documents. A person always reviews them. This month: {aiUsage.str} of {aiUsage.strCap} report drafts.</p><Help>AI never decides anything: a person reviews and approves every text. What you ask it to draft is sent to the AI provider ({aiProviderLabel()}) and is not used to train AI models. Ownership drafts from documents: {Math.round((aiUsage.ownershipCents / aiUsage.ownershipCapCents) * 100)}% of this month&apos;s allowance used.</Help></div>
          {edit ? (
            <ActionForm action={setAiDraftingAction.bind(null, !firm.aiDrafting)}>
              <p className="text-sm">AI drafting is <strong>{firm.aiDrafting ? "on" : "off"}</strong> for your firm.</p>
              <Submit variant="secondary">{firm.aiDrafting ? "Switch AI drafting off" : "Switch AI drafting on"}</Submit>
            </ActionForm>
          ) : (
            <p className="text-sm">AI drafting is <strong>{firm.aiDrafting ? "on" : "off"}</strong> for your firm. The Owner or Compliance Officer can change this.</p>
          )}
        </section>
      )}
      <section className="space-y-2">
        <h2 className="text-lg font-semibold">Due diligence for new clients</h2>
        <div className="flex items-start gap-2 text-sm text-muted"><p>How new client files start.</p><Help>If most of your clients only receive services outside the scope of the AML rules, new client files can start as identification only (identification and sanctions screening). Switch a client to full due diligence as soon as an AMLR service starts.</Help></div>
        <ActionForm action={setDefaultScopeAction}>
          <fieldset disabled={!can(s.user.roles, "gate.override")} className="space-y-3">
            <Field label="New client files start with" name="defaultCddScope">
              <select name="defaultCddScope" defaultValue={firm.defaultCddScope} className="w-full rounded border border-border bg-background px-3 py-2 text-sm" aria-label="Default scope">
                <option value="full">Full due diligence</option>
                <option value="identification-only">Identification only</option>
              </select>
            </Field>
            <Submit variant="secondary">Save default</Submit>
          </fieldset>
        </ActionForm>
      </section>
    </div>
  );
}
