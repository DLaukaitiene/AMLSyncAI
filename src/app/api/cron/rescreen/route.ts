import { NextResponse } from "next/server";
import { adminDb } from "@/lib/server/db";
import { rescreenFirm } from "@/lib/server/screening-lists";
import { safeEqual } from "@/lib/server/crypto";

/**
 * Re-screens all firms now, whatever the list dates (e.g. right after loading a list).
 * The nightly job does the same only for firms whose lists changed (spec §4.4, §11.8).
 * Call from the scheduler with:  Authorization: Bearer $CRON_SECRET
 */
export async function POST(req: Request) {
  const secret = process.env.CRON_SECRET;
  const auth = req.headers.get("authorization") ?? "";
  if (!secret || !safeEqual(auth, `Bearer ${secret}`)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const firms = await adminDb.firm.findMany({ select: { id: true } });
  let hits = 0;
  for (const f of firms) { hits += (await rescreenFirm(f.id)).newHits; await adminDb.firm.update({ where: { id: f.id }, data: { listsRescreenedAt: new Date() } }); }
  return NextResponse.json({ firms: firms.length, newHits: hits });
}
