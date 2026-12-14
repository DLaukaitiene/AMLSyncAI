import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { PDFDocument, rgb, type PDFFont, type PDFImage, type PDFPage } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";

/**
 * Training certificate: a designed, landscape A4 page with the firm's logo (or its name), the person's
 * name, the training, the result and the signed attestation [14 Dec 2026]. Plain language, no law references.
 */
export interface CertificateData {
  firmName: string;
  logo?: { data: Uint8Array; type: string } | null;
  name: string;
  module: string;
  completedAt: Date;
  score: number;
  passMark: number;
  attestation: string;
  signedBy: string;
  certificateNo: string;
  contentVersion: number;
  footer: string; // who exported it and when
}

const FONT_DIR = path.join(process.cwd(), "node_modules", "dejavu-fonts-ttf", "ttf");
const W = 841.89, H = 595.28;
const NAVY = rgb(5 / 255, 15 / 255, 34 / 255);
const BRAND = rgb(67 / 255, 198 / 255, 232 / 255);
const BRAND_SOFT = rgb(228 / 255, 246 / 255, 252 / 255);
const ACCENT = rgb(11 / 255, 110 / 255, 143 / 255);
const MUTED = rgb(91 / 255, 100 / 255, 114 / 255);

const day = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const stamp = (d: Date) => `${d.toISOString().slice(0, 16).replace("T", " ")} UTC`;

export async function renderCertificate(c: CertificateData): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  pdf.setTitle(`Training certificate · ${c.name} · ${c.module}`);
  pdf.setProducer("AMLSync App");
  const font = async (f: string) => pdf.embedFont(await readFile(path.join(FONT_DIR, f)), { subset: true });
  const sans = await font("DejaVuSans.ttf"), sansBold = await font("DejaVuSans-Bold.ttf"), light = await font("DejaVuSans-ExtraLight.ttf");
  const serifBold = await font("DejaVuSerif-Bold.ttf"), serifItalic = await font("DejaVuSerif-Italic.ttf");
  const page = pdf.addPage([W, H]);

  // Frame: navy outer line, thin brand line inside, soft brand corners.
  page.drawRectangle({ x: 0, y: 0, width: W, height: H, color: rgb(1, 1, 1) });
  // drawSvgPath measures y downwards from its anchor point.
  // Top-right and bottom-left, so a logo with a white background (top-left) doesn't cover them.
  page.drawSvgPath("M 0 0 L -170 0 L 0 170 Z", { x: W, y: H, color: BRAND_SOFT });
  page.drawSvgPath("M 0 0 L 140 0 L 0 -140 Z", { x: 0, y: 0, color: BRAND_SOFT });
  page.drawRectangle({ x: 22, y: 22, width: W - 44, height: H - 44, borderColor: NAVY, borderWidth: 2.5 });
  page.drawRectangle({ x: 30, y: 30, width: W - 60, height: H - 60, borderColor: BRAND, borderWidth: 0.8 });

  // Header: firm logo (or name) left, issuer right.
  let image: PDFImage | null = null;
  if (c.logo) {
    try { image = c.logo.type === "image/png" ? await pdf.embedPng(c.logo.data) : await pdf.embedJpg(c.logo.data); } catch { image = null; }
  }
  if (image) {
    const s = Math.min(170 / image.width, 58 / image.height);
    page.drawImage(image, { x: 58, y: H - 58 - image.height * s, width: image.width * s, height: image.height * s });
  } else {
    text(page, fit(c.firmName, sansBold, 16, 300), 58, H - 78, sansBold, 16, NAVY);
  }
  const issuer = "Issued with AMLSync App";
  text(page, issuer, W - 58 - light.widthOfTextAtSize(issuer, 9), H - 70, light, 9, MUTED);

  // Body, centred.
  let y = H - 160;
  centre(page, spaced("CERTIFICATE OF COMPLETION"), y, sansBold, 15, ACCENT); y -= 40;
  centre(page, "This certifies that", y, serifItalic, 13, MUTED); y -= 46;
  const nameSize = sizeToFit(c.name, serifBold, 34, 620);
  centre(page, c.name, y, serifBold, nameSize, NAVY); y -= 18;
  page.drawLine({ start: { x: W / 2 - 160, y }, end: { x: W / 2 + 160, y }, thickness: 1.2, color: BRAND }); y -= 30;
  centre(page, "has successfully completed the training", y, serifItalic, 13, MUTED); y -= 34;
  centre(page, c.module, y, sansBold, sizeToFit(c.module, sansBold, 22, 620), NAVY); y -= 22;
  centre(page, fit(`at ${c.firmName}`, sans, 11.5, 620), y, sans, 11.5, MUTED);

  // Details row.
  const cols: [string, string][] = [["Completed", day(c.completedAt)], ["Quiz score", `${c.score}% (pass mark ${c.passMark}%)`], ["Certificate no.", c.certificateNo]];
  const colW = 200, startX = W / 2 - (colW * cols.length) / 2;
  cols.forEach(([k, v], i) => {
    const cx = startX + colW * i + colW / 2;
    text(page, k.toUpperCase(), cx - sans.widthOfTextAtSize(k.toUpperCase(), 7.5) / 2, 186, sans, 7.5, MUTED);
    text(page, v, cx - sansBold.widthOfTextAtSize(v, 11) / 2, 170, sansBold, 11, NAVY);
  });

  // Signature (left) and seal (right).
  const sigX = 70, sigW = 330;
  wrap(`“${c.attestation}”`, serifItalic, 9, sigW).forEach((l, i) => text(page, l, sigX, 122 - i * 12, serifItalic, 9, NAVY));
  page.drawLine({ start: { x: sigX, y: 92 }, end: { x: sigX + sigW, y: 92 }, thickness: 0.8, color: NAVY });
  text(page, fit(`Signed electronically by ${c.signedBy}`, sansBold, 9, sigW), sigX, 79, sansBold, 9, NAVY);
  text(page, stamp(c.completedAt), sigX, 67, sans, 8, MUTED);

  const sx = W - 130, sy = 105;
  page.drawCircle({ x: sx, y: sy, size: 46, color: BRAND_SOFT, borderColor: BRAND, borderWidth: 3 });
  page.drawCircle({ x: sx, y: sy, size: 39, borderColor: ACCENT, borderWidth: 0.7 });
  text(page, "PASSED", sx - sansBold.widthOfTextAtSize("PASSED", 10) / 2, sy + 8, sansBold, 10, ACCENT);
  const sc = `${c.score}%`;
  text(page, sc, sx - sansBold.widthOfTextAtSize(sc, 18) / 2, sy - 14, sansBold, 18, NAVY);

  // Footer.
  const foot = `Content version ${c.contentVersion} · ${c.footer}`;
  text(page, fit(foot, light, 7, W - 120), W / 2 - light.widthOfTextAtSize(fit(foot, light, 7, W - 120), 7) / 2, 40, light, 7, MUTED);
  return pdf.save();
}

function text(page: PDFPage, s: string, x: number, y: number, font: PDFFont, size: number, color = NAVY) {
  page.drawText(s, { x, y, font, size, color });
}
function centre(page: PDFPage, s: string, y: number, font: PDFFont, size: number, color = NAVY) {
  text(page, s, W / 2 - font.widthOfTextAtSize(s, size) / 2, y, font, size, color);
}
function spaced(s: string) { return s.split("").join(" "); }
function sizeToFit(s: string, font: PDFFont, size: number, maxW: number) {
  let z = size;
  while (z > 12 && font.widthOfTextAtSize(s, z) > maxW) z -= 1;
  return z;
}
function fit(s: string, font: PDFFont, size: number, maxW: number) {
  if (font.widthOfTextAtSize(s, size) <= maxW) return s;
  let t = s;
  while (t.length > 1 && font.widthOfTextAtSize(`${t}…`, size) > maxW) t = t.slice(0, -1);
  return `${t}…`;
}
function wrap(s: string, font: PDFFont, size: number, maxW: number): string[] {
  const out: string[] = [];
  let line = "";
  for (const w of s.split(/\s+/)) {
    const t = line ? `${line} ${w}` : w;
    if (font.widthOfTextAtSize(t, size) <= maxW) line = t;
    else { if (line) out.push(line); line = w; }
  }
  if (line) out.push(line);
  return out;
}
