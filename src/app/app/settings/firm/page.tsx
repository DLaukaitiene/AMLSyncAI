import { redirect } from "next/navigation";

/** Firm Settings became Settings → Company Profile [6 Dec 2026]. */
export default function FirmSettingsMoved() {
  redirect("/app/settings/company-profile");
}
