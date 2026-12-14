/**
 * Search rules used across the app [14 Dec 2026]: from one letter, anywhere in the text,
 * ignoring capital letters and accents ("laukaitiene" finds "Laukaitienė").
 */
export const fold = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().trim();

export function matches(text: string | null | undefined, q: string): boolean {
  const f = fold(q);
  return !f || fold(text ?? "").includes(f);
}
