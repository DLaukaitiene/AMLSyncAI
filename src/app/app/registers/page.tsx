import { redirect } from "next/navigation";

/** Registers & Exports became the Inspection pack. */
export default function RegistersRedirect() {
  redirect("/app/inspection-pack");
}
