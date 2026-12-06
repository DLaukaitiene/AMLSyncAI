import { requireUser } from "@/lib/server/session";
import { BoCalculator } from "./calculator";
import { PageTitle } from "@/components/help";

export const metadata = { title: "Ownership calculator" };

export default async function Page() {
  await requireUser("client.view");
  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <PageTitle className="text-3xl" help={<>Anyone with 25% or more, through every chain, or control by other means, is a beneficial owner.</>}>Ownership calculator</PageTitle>
        <p className="text-sm text-muted">Nothing you enter here is saved.</p>
      </div>
      <BoCalculator />
    </div>
  );
}
