import { requireUser } from "@/lib/server/session";
import { withTenant } from "@/lib/server/db";
import { can } from "@/lib/auth/permissions";
import { ActionForm, Field, Submit } from "@/components/form";
import { RULES, RULE_IDS } from "@/lib/monitoring/rules";
import { monitoringSettingsAction } from "./actions";
import Link from "next/link";
import { PageTitle, Help } from "@/components/help";
import { cashLimitFor } from "@/lib/server/transactions";

export const metadata = { title: "Transaction Monitoring settings" };

export default async function TransactionMonitoringSettings() {
  const s = await requireUser("client.view");
  const { firm, cashLimit } = await withTenant(s.firm.id, async (tx) => ({
    firm: await tx.firm.findUniqueOrThrow({ where: { id: s.firm.id }, select: { usesCash: true, txCashThresholdEUR: true, txHighValueThresholdEUR: true, txRulesOff: true } }),
    cashLimit: await cashLimitFor(tx, s.firm.id),
  }));
  const edit = can(s.user.roles, "approve.compliance");
  const off = new Set(firm.txRulesOff ?? []);
  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <PageTitle className="text-3xl" help={<>The amounts and rules used to check every payment you record or import. {edit ? "" : "Only the Owner or Compliance Officer can change them."}</>}>Transaction Monitoring settings</PageTitle>
      </div>
      <ActionForm action={monitoringSettingsAction} className="space-y-6">
        <fieldset className="space-y-4 rounded-2xl border border-border p-4" disabled={!edit}>
          <legend className="px-1 font-semibold">Amounts</legend>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="usesCash" defaultChecked={firm.usesCash} /> Our firm accepts or pays cash</label>
          {firm.usesCash && (
            <>
              <Field label="Cash: identify and verify the customer from (EUR)" name="cash" type="number" defaultValue={String(Math.min(firm.txCashThresholdEUR, 3000))}
                hint="The EU rule is €3,000 or more, in one payment or linked payments. You can only set a lower amount." />
              <p className="text-sm" data-testid="cash-limit">Cash limit: <span className="font-semibold">€{cashLimit.toLocaleString("en")}</span>. Cash above it is flagged. <Link href="/app/settings/country-profile" className="text-accent underline">Change in Country Profile</Link></p>
            </>
          )}
          <Field label="High-value transaction review from (EUR)" name="high" type="number" defaultValue={String(firm.txHighValueThresholdEUR)}
            hint="Your own internal review level for any payment method. Default €50,000. Not a legal limit." />
        </fieldset>
        <fieldset className="space-y-2 rounded-2xl border border-border p-4" disabled={!edit} data-testid="rule-toggles">
          <legend className="px-1 font-semibold">Rules</legend>
          <div className="flex items-start gap-2 text-sm text-muted"><p>All rules are on by default.</p><Help>Switch a rule off only if it doesn&apos;t fit your business, and record why in your risk assessment. Flags never close by themselves: a person reviews each one with a written note.</Help></div>
          {RULE_IDS.map((id) => (
            <label key={id} className="flex items-start gap-2 text-sm">
              <input type="checkbox" name={`rule_${id}`} defaultChecked={!off.has(id)} className="mt-1" />
              <span><span className="font-semibold">{id}</span> {RULES[id].label} <span className="text-muted">({RULES[id].severity})</span></span>
            </label>
          ))}
        </fieldset>
        {edit && <Submit>Save settings</Submit>}
      </ActionForm>
    </div>
  );
}
