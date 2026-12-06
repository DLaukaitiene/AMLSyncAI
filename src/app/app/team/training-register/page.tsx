import { redirect } from "next/navigation";

/** Training outside the app is now a section of Team Training [6 Dec 2026]. */
export default function TrainingRegisterPage() {
  redirect("/app/team/training#external");
}
