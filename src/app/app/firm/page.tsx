import { redirect } from "next/navigation";

/** The Compliance Hub overview moved: the Company Profile is on the Dashboard, firm-wide settings under Compliance Settings. */
export default function FirmOverviewRedirect() {
  redirect("/app#firm-profile");
}
