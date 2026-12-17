import { describe, expect, it } from "vitest";
import { clientPriceCents, DIDIT_USD, fixedPrices, marginCents, parseEcbXml, SERVICE_USD, walletIdvUsd, WALLET_USD } from "./pricing";

// The rule's worked example uses EUR_PER_USD = 0.86, i.e. USD per EUR = 1 / 0.86.
const R = 1 / 0.86;

describe("pricing rule", () => {
  it("margin tiers and boundaries", () => {
    expect(marginCents(0.49)).toBe(100);
    expect(marginCents(0.5)).toBe(200);
    expect(marginCents(2)).toBe(200);
    expect(marginCents(2.01)).toBe(300);
  });
  it("matches the worked example", () => {
    expect(clientPriceCents(0.33, R)).toBe(130); // Full KYC
    expect(clientPriceCents(1.85, R)).toBe(360); // UK lookup
    expect(clientPriceCents(4.3, R)).toBe(670); // Singapore lookup
    expect(clientPriceCents(0.33 + 0.2, R)).toBe(250); // KYC + AML package: one margin
  });
  it("fixed prices in euro", () => {
    const p = fixedPrices();
    expect(SERVICE_USD.idv).toBeCloseTo(0.68);
    expect([p.idv, p.idvWallet, p.screen, p.kybLite, p.searchPack]).toEqual([290, 150, 120, 390, 550]);
    expect([p.kybShareholders("DE"), p.kybShareholders("LT"), p.kybFull("LV"), p.kybFull("LT"), p.kybFull("US")]).toEqual([690, 790, 790, 1190, 1190]);
  });
  it("fixed prices stay above cost even if the euro falls to $0.90", () => {
    const p = fixedPrices();
    const cost = (usd: number) => (usd / 0.9) * 100;
    expect(walletIdvUsd("Smart-ID")).toBeCloseTo(0.41);
    expect(walletIdvUsd("mobile_id")).toBeCloseTo(0.41);
    expect(walletIdvUsd("something new")).toBeCloseTo(0.45);
    const pairs: [number, number][] = [
      [p.idv, SERVICE_USD.idv], [p.idvWallet, Math.max(...Object.values(WALLET_USD)) + DIDIT_USD.amlScreening], [p.screen, SERVICE_USD.screen],
      [p.kybLite, SERVICE_USD.kybLite], [p.searchPack, SERVICE_USD.searchPack],
      [p.kybShareholders("DE"), SERVICE_USD.kybShareholders("DE")], [p.kybShareholders("LT"), SERVICE_USD.kybShareholders("LT")],
      [p.kybFull("DE"), SERVICE_USD.kybFull("DE")], [p.kybFull("LT"), SERVICE_USD.kybFull("LT")],
    ];
    for (const [price, usd] of pairs) expect(price).toBeGreaterThan(cost(usd));
  });
  it("never runs without a rate", () => expect(() => clientPriceCents(1, 0)).toThrow());
  it("reads the ECB daily file", () => {
    expect(parseEcbXml(`<Cube><Cube time='2026-11-19'><Cube currency='USD' rate='1.0571'/><Cube currency='JPY' rate='163.1'/></Cube></Cube>`)).toEqual({ date: "2026-11-19", usdPerEur: 1.0571 });
    expect(parseEcbXml("<html>error</html>")).toBeNull();
  });
});
