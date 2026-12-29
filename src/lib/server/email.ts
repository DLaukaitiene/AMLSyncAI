import "server-only";
import nodemailer from "nodemailer";
import { adminDb } from "./db";
import { renderEmailHtml } from "@/lib/email/template";
import { OPS_ALERT_EMAIL } from "@/lib/billing/plans";

/**
 * Outbound email. EMAIL_TRANSPORT=dev stores messages in DevEmail (shown at
 * /dev/mailbox) — never in production. Otherwise SMTP_URL is used.
 */
export async function sendEmail(to: string, subject: string, text: string, attachments?: { filename: string; content: Buffer; contentType?: string }[]): Promise<void> {
  // OPS_ALERTS=off (e.g. on the test app): operator alerts and backups to the operations address are not sent [29 Dec 2026].
  if (process.env.OPS_ALERTS === "off" && to.toLowerCase() === OPS_ALERT_EMAIL.toLowerCase()) return;
  const transport = process.env.EMAIL_TRANSPORT ?? (process.env.NODE_ENV === "production" ? "smtp" : "dev");
  if (transport === "dev") {
    if (process.env.NODE_ENV === "production" && process.env.ALLOW_DEV_EMAIL !== "1") {
      throw new Error("Dev email transport is not allowed in production");
    }
    await adminDb.devEmail.create({ data: { to, subject, text: attachments?.length ? `${text}\n\n[attachments: ${attachments.map((a) => `${a.filename} (${a.content.length} bytes)`).join(", ")}]` : text } });
    return;
  }
  const url = process.env.SMTP_URL;
  if (!url) throw new EmailDeliveryError("SMTP_URL is not set");
  try {
    await nodemailer.createTransport(url).sendMail({
      from: process.env.EMAIL_FROM ?? "AMLSync App <no-reply@amlsync.com>",
      to,
      subject,
      text,
      html: renderEmailHtml(subject, text),
      ...(attachments?.length ? { attachments } : {}),
    });
  } catch (e) {
    // Never log the recipient or the message (personal data); the provider's error code is enough.
    // Shape of SMTP_URL only (never the password itself) to help fix configuration mistakes.
    let shape = "unparseable SMTP_URL";
    try {
      const u = new URL(url);
      shape = `${u.protocol}//${decodeURIComponent(u.username)}@${u.hostname}:${u.port} password length ${decodeURIComponent(u.password).length}${/\s/.test(decodeURIComponent(u.password)) ? " (contains spaces)" : ""}`;
    } catch {}
    console.error("email delivery failed:", (e as { code?: string }).code ?? "", String((e as Error).message).split("\n")[0].slice(0, 120), "|", shape);
    // Count for the Backoffice vendor health page (no recipient, no content).
    await adminDb.securityEvent.create({ data: { kind: "email-failed", details: { code: String((e as { code?: string }).code ?? "unknown").slice(0, 40) } } }).catch(() => {});
    throw new EmailDeliveryError((e as Error).message);
  }
}

export class EmailDeliveryError extends Error {}

export const EMAIL_FAILED = "We couldn't send the email just now. Please try again in a few minutes. If it keeps happening, contact contact@amlsync.com.";

/** For notifications that must not block the action that triggered them (sign-in alerts, team notices). */
export async function notify(to: string, subject: string, text: string): Promise<void> {
  try {
    await sendEmail(to, subject, text);
  } catch (e) {
    if (!(e instanceof EmailDeliveryError)) throw e;
  }
}

export function appUrl(path: string): string {
  return new URL(path, process.env.APP_URL ?? "http://localhost:3000").toString();
}
