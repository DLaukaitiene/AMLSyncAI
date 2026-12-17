import { requireUser } from "@/lib/server/session";
import { ActionForm, Submit } from "@/components/form";
import { can } from "@/lib/auth/permissions";
import { PartyFields } from "@/components/party-fields";
import { createClientAction } from "../actions";
import { EU_CORE } from "@/lib/rules/eu-core";

/** Traders who mostly sell one-off: checks only start when a deal reaches the limit [17 Dec 2026]. */
const ONE_OFF_SECTORS: string[] = ["HVG_TRADER", "PRECIOUS_METALS", "ART_TRADER"];

export default async function NewClientPage() {
  const s = await requireUser("client.edit");
  return (
    <div className="max-w-3xl space-y-6">
      <h1 className="text-3xl">Add Client</h1>
      <ActionForm action={createClientAction}>
        <PartyFields chooser askLink canOverrideRisk={can(s.user.roles, "risk.override")} oneOffLimit={s.firm.sectors?.some((x) => ONE_OFF_SECTORS.includes(x)) ? EU_CORE.cdd.occasionalTransactionEUR : undefined} />
        <Submit>Create client</Submit>
      </ActionForm>
    </div>
  );
}
