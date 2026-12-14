/** Reads the deal fields shared by the Deals page and the Linked transactions card. */
export interface DealFields { details: string; priceEUR: number | null; expectedFrom: string | null; expectedTo: string | null; ongoing: boolean; goodsCategory: string | null }

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const GOODS = ["motor-vehicle", "aircraft", "watercraft"];

export function parseDealForm(fd: FormData, today: string): { error?: string; field?: string; d?: DealFields } {
  const details = String(fd.get("details") ?? "").trim().slice(0, 300);
  const priceRaw = String(fd.get("priceEUR") ?? "").trim().replace(",", ".");
  const priceEUR = priceRaw ? Number(priceRaw) : null;
  if (priceEUR !== null && !(priceEUR > 0)) return { error: "Enter the amount as a number, e.g. 250000.", field: "priceEUR" };
  const ongoing = fd.get("ongoing") === "on";
  let from = String(fd.get("expectedFrom") ?? "");
  const to = ongoing ? "" : String(fd.get("expectedTo") ?? "");
  if ((from && !DATE.test(from)) || (to && !DATE.test(to))) return { error: "Choose the dates again.", field: "expectedFrom" };
  if (ongoing && !from) from = today;
  if (!ongoing && ((from && !to) || (!from && to))) return { error: "Enter both dates, or tick Ongoing if there is no end date.", field: "expectedTo" };
  if (from && to && from > to) return { error: "The period ends before it starts.", field: "expectedTo" };
  const g = String(fd.get("goodsCategory") ?? "");
  return { d: { details, priceEUR, expectedFrom: from || null, expectedTo: to || null, ongoing, goodsCategory: GOODS.includes(g) ? g : null } };
}
