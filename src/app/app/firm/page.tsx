import { redirect } from "next/navigation";

/** The Compliance Hub overview moved: the Company Profile and firm-wide settings are under Settings → Company Profile. */
export default function FirmOverviewRedirect() {
  redirect("/app/settings/company-profile");
}
