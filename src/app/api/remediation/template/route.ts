import { NextResponse } from "next/server";
import ExcelJS from "exceljs";
import { getSession } from "@/lib/server/session";
import { CLIENT_COLUMNS, CLIENT_CSV_TEMPLATE, CLIENT_HEADERS, MAX_CLIENT_ROWS } from "@/lib/remediation/format";

/** Client import template: ?format=csv (UTF-8, comma) or ?format=xlsx (with an "Instructions" sheet). */
export async function GET(req: Request) {
  const s = await getSession();
  if (!s || s.stage !== "ACTIVE") return new NextResponse("Not found", { status: 404 });
  if (new URL(req.url).searchParams.get("format") !== "xlsx") {
    return new NextResponse("﻿" + CLIENT_CSV_TEMPLATE, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="amlsync-clients-template.csv"' } });
  }
  const wb = new ExcelJS.Workbook();
  wb.creator = "AMLSync App";
  const ws = wb.addWorksheet("Clients");
  ws.addRow(CLIENT_HEADERS);
  ws.addRow(CLIENT_COLUMNS.map((c) => c.example));
  ws.getRow(1).font = { bold: true };
  ws.columns.forEach((col, i) => { col.width = Math.max(14, CLIENT_HEADERS[i].length + 4); });
  // Dates and numbers as text, so Excel doesn't change them.
  for (const name of ["birth_date", "last_cdd_date", "registration_number"]) ws.getColumn(CLIENT_HEADERS.indexOf(name) + 1).numFmt = "@";
  const ins = wb.addWorksheet("Instructions");
  ins.addRow(["Column", "Required", "Format", "Example", "What it is"]).font = { bold: true };
  for (const c of CLIENT_COLUMNS) ins.addRow([c.name, c.required, c.format, c.example, c.en]);
  ins.addRow([]);
  ins.addRow(["Required", "person = needed for a person, company = needed for a company"]);
  ins.addRow(["Maximum", `${MAX_CLIENT_ROWS.toLocaleString("en")} rows and 5 MB per file`]);
  ins.addRow(["First sheet", "Fill in the \"Clients\" sheet; keep the header row exactly as it is."]);
  ins.columns = [{ width: 22 }, { width: 12 }, { width: 40 }, { width: 22 }, { width: 90 }];
  const buf = await wb.xlsx.writeBuffer();
  return new NextResponse(new Uint8Array(buf as ArrayBuffer), { headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": 'attachment; filename="amlsync-clients-template.xlsx"' } });
}
