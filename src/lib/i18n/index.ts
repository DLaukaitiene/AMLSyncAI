/**
 * Minimal translations: labels are looked up by key so the page can be translated later (24 EU languages).
 * English only for now. Legal names stay in the local language with an English gloss in the data itself.
 */
import { en } from "./en";

export type MessageKey = keyof typeof en;
export function t(key: MessageKey, vars: Record<string, string | number> = {}): string {
  return en[key].replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? `{${k}}`));
}
