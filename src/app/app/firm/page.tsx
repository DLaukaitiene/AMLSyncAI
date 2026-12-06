import { redirect } from "next/navigation";

/** The Compliance Hub overview moved: the Company Profile and firm-wide settings are under Compliance Settings → Firm Settings. */
export default function FirmOverviewRedirect() {
  redirect("/app/settings/firm#company-profile");
}
