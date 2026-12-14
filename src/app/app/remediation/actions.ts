"use server";

import { revalidatePath } from "next/cache";
import type { ActionState } from "@/components/form";
import { requireUser } from "@/lib/server/session";
import { importBackBook } from "@/lib/server/remediation";
import { readTable } from "@/lib/server/tx-import";
import { parseBackBookTable } from "@/lib/remediation/import";
import { MAX_CLIENT_ROWS } from "@/lib/remediation/format";

export async function importAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const s = await requireUser("client.edit");
  const file = fd.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "Choose a .csv or .xlsx file." };
  const table = await readTable(file.name, new Uint8Array(await file.arrayBuffer()));
  if ("error" in table) return { error: table.error };
  const { rows, errors } = parseBackBookTable(table, MAX_CLIENT_ROWS);
  if (errors.length && fd.get("skipErrors") !== "on") {
    return { error: `${errors.length} row(s) have problems. Fix them, or tick "Import the valid rows and skip the others".`, data: { errors: errors.slice(0, 50) } };
  }
  if (!rows.length) return { error: "No valid rows to import." };
  const t = Date.now();
  const n = await importBackBook(s.firm.id, s.user.id, rows);
  revalidatePath("/app/remediation");
  return { message: `Imported ${n} client(s) in ${Math.round((Date.now() - t) / 1000)} s${errors.length ? `; skipped ${errors.length} row(s)` : ""}. Each was screened and risk-scored; work through the list from the top.` };
}
