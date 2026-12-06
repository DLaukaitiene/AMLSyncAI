import { NextResponse } from "next/server";
import { getSession } from "@/lib/server/session";
import { withTenant } from "@/lib/server/db";
import { audit } from "@/lib/server/audit";
import { readBlob } from "@/lib/server/storage";
import { can } from "@/lib/auth/permissions";

/** Downloads a prepared Inspection pack. Confirmed when it was prepared, so no second Confirm step. Logged. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const s = await getSession();
  if (!s || s.stage !== "ACTIVE" || !can(s.user.roles, "approve.compliance")) return new NextResponse("Not found", { status: 404 });
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new NextResponse("Not found", { status: 404 });
  const row = await withTenant(s.firm.id, async (tx) => {
    const r = await tx.inspectionExport.findFirst({ where: { id, type: "PACK", status: "done", storageKey: { not: null } } });
    if (r) await audit(tx, { firmId: s.firm.id, userId: s.user.id, action: "export", objectType: "Firm", objectId: s.firm.id, fields: ["inspection-pack-download"] });
    return r;
  });
  if (!row) return new NextResponse("Not found", { status: 404 });
  const body = await readBlob(s.firm.id, row.storageKey!);
  return new NextResponse(new Uint8Array(body), {
    headers: { "Content-Type": "application/zip", "Content-Disposition": `attachment; filename="inspection-pack-${(row.finishedAt ?? row.createdAt).toISOString().slice(0, 10)}.zip"`, "Cache-Control": "private, no-store" },
  });
}
