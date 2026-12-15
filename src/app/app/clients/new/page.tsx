import { requireUser } from "@/lib/server/session";
import { ActionForm, Submit } from "@/components/form";
import { can } from "@/lib/auth/permissions";
import { PartyFields } from "@/components/party-fields";
import { createClientAction } from "../actions";

export default async function NewClientPage() {
  const s = await requireUser("client.edit");
  return (
    <div className="max-w-3xl space-y-6">
      <h1 className="text-3xl">Add Client</h1>
      <ActionForm action={createClientAction}>
        <PartyFields chooser askLink canOverrideRisk={can(s.user.roles, "risk.override")} />
        <Submit>Create client</Submit>
      </ActionForm>
    </div>
  );
}
