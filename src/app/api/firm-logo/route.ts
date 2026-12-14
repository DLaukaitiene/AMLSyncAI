import { NextResponse } from "next/server";
import { getSession } from "@/lib/server/session";
import { withTenant } from "@/lib/server/db";

/** The signed-in firm's own logo (Company Profile preview). */
export async function GET() {
  const s = await getSession();
  if (!s || s.stage !== "ACTIVE") return new NextResponse("Not found", { status: 404 });
  const logo = await withTenant(s.firm.id, (tx) => tx.firmLogo.findUnique({ where: { firmId: s.firm.id } }));
  if (!logo) return new NextResponse("Not found", { status: 404 });
  return new NextResponse(new Uint8Array(logo.data), { headers: { "Content-Type": logo.type, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
}
