/**
 * Risk-assessment answers suggested from what the firm has recorded: cash and crypto transactions,
 * and the goods in its cases [6 Dec 2026]. Pure, so it can be tested without a database.
 */
export type Suggested = { value: number; why: string };
export type PaymentRow = { method: string; amountEUR: number };
export type GoodsCase = { goodsCategory?: string | null };

const eur = (n: number) => `€${Math.round(n).toLocaleString("en")}`;
/** Goods most often caught by EU sanctions on Russia and Belarus (luxury goods, vehicles, aircraft, vessels). */
export const SANCTIONS_SENSITIVE_GOODS = ["jewellery-watches", "precious-metals-stones", "motor-vehicle", "aircraft", "watercraft"];

export function activitySuggestions(i: { usesCash: boolean; payments: PaymentRow[]; goodsCases: GoodsCase[] }): Record<string, Suggested> {
  const out: Record<string, Suggested> = {};
  const total = i.payments.length;

  // Cash: "No" / small under €3,000 / larger within the legal limit / often large.
  const cash = i.payments.filter((p) => p.method === "cash");
  if (!i.usesCash) out["p-cash"] = { value: 0, why: "Your Transaction Monitoring settings say you don't accept cash." };
  else if (!cash.length) out["p-cash"] = { value: 1, why: `You accept cash, but none of your ${total} recorded transaction${total === 1 ? "" : "s"} were in cash.` };
  else {
    const large = cash.filter((p) => p.amountEUR >= 3000).length;
    const max = Math.max(...cash.map((p) => p.amountEUR));
    const value = large === 0 ? 1 : large / cash.length <= 0.2 ? 2 : 3;
    out["p-cash"] = { value, why: `${cash.length} cash transaction${cash.length === 1 ? "" : "s"} recorded, ${large} of €3,000 or more; the largest was ${eur(max)}.` };
  }

  // Crypto: "No" / in exceptional cases / sometimes / regularly.
  if (total) {
    const crypto = i.payments.filter((p) => p.method === "crypto").length;
    const share = crypto / total;
    out["p-crypto"] = { value: crypto === 0 ? 0 : share < 0.05 ? 1 : share <= 0.2 ? 2 : 3, why: `${crypto} of ${total} recorded transaction${total === 1 ? "" : "s"} ${crypto === 1 ? "was" : "were"} in crypto.` };
  }

  // Goods that could end up in sanctioned countries: share of goods cases in sensitive categories.
  const goods = i.goodsCases.filter((c) => c.goodsCategory);
  if (goods.length) {
    const sensitive = goods.filter((c) => SANCTIONS_SENSITIVE_GOODS.includes(String(c.goodsCategory))).length;
    const share = sensitive / goods.length;
    out["p-goods"] = { value: sensitive === 0 ? 0 : share < 0.1 ? 1 : share <= 0.3 ? 2 : 3, why: `${sensitive} of ${goods.length} sales of goods involved jewellery, precious metals, vehicles, aircraft or boats.` };
  }
  return out;
}
