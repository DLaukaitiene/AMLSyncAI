import Link from "next/link";
import { getSession } from "@/lib/server/session";
import { can } from "@/lib/auth/permissions";
import { inspectionHref } from "@/lib/inspection-anchors";

/** Small link on pages whose records go into the Inspection pack (only for people who can download it). */
export async function InPack({ anchor, className = "" }: { anchor?: string; className?: string }) {
  const s = await getSession();
  if (!s || !can(s.user.roles, "approve.compliance")) return null;
  return (
    <p className={`text-xs text-muted ${className}`} data-testid="in-pack">
      Included in your Inspection pack · <Link href={inspectionHref(anchor)} className="text-accent underline">Download →</Link>
    </p>
  );
}
