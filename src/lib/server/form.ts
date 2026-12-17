import "server-only";
import type { z } from "zod";
import type { ActionState } from "@/components/form";

export function formToObject(fd: FormData): Record<string, string> {
  const o: Record<string, string> = {};
  for (const [k, v] of fd.entries()) if (typeof v === "string") o[k] = v;
  return o;
}

export function zodErrors(err: z.ZodError): ActionState {
  const fieldErrors: Record<string, string[]> = {};
  for (const i of err.issues) (fieldErrors[i.path.join(".")] ??= []).push(i.message);
  return { error: "Check the highlighted fields.", fieldErrors };
}

/** Bot heuristic: honeypot filled in. */
export const isBot = (fd: FormData) => typeof fd.get("website") === "string" && (fd.get("website") as string).length > 0;

/** Only allow redirects to paths inside the app. */
export function safeNext(next: unknown, fallback = "/app"): string {
  return typeof next === "string" && /^\/(app|adminpage1&)(\/[\w\-/?=&%.]*)?$/.test(next) ? next : fallback;
}

const TECHNICAL = /prisma|invalid `|\bat [\w.<>]+ \(|https?:\/\/|ECONN|ETIMEDOUT|EAUTH|ENOTFOUND|\d{3}[- ]\d\.\d\.\d|undefined|\bnull\b|cannot read|is not a function|unexpected token|is not defined|violates|constraint|relation "|column "|deadlock|timeout|fetch failed|NEXT_/i;
const GENERIC = "Something went wrong, so this wasn't saved. Please try again in a moment.";

/**
 * The message a person sees when an action fails [17 Dec 2026]: our own messages (written for people) pass
 * through; anything technical (database, email server, code errors) becomes one plain sentence, with a
 * reference the person can send us. The technical details go to the server log only.
 */
export function actionError(e: unknown): { error: string; data?: { reportRef: string } } {
  // Next.js redirects and not-found are thrown on purpose: let them through.
  if (typeof (e as { digest?: unknown })?.digest === "string" && (e as { digest: string }).digest.startsWith("NEXT_")) throw e;
  const msg = e instanceof Error ? e.message : "";
  const name = e instanceof Error ? e.constructor.name : "";
  if (name === "EmailDeliveryError") return { error: "We couldn't send the email just now, so this wasn't saved. Please try again in a few minutes.", data: { reportRef: logRef(e) } };
  const codeError = ["TypeError", "ReferenceError", "SyntaxError", "RangeError"].includes(name) || name.startsWith("Prisma");
  if (msg && !codeError && msg.length <= 220 && !msg.includes("\n") && !TECHNICAL.test(msg)) return { error: msg };
  return { error: GENERIC, data: { reportRef: logRef(e) } };
}

function logRef(e: unknown): string {
  const ref = Math.random().toString(36).slice(2, 8).toUpperCase();
  console.error(`action failed [ref ${ref}]:`, e instanceof Error ? `${e.constructor.name}: ${e.message.split("\n")[0].slice(0, 200)}` : String(e));
  return ref;
}
