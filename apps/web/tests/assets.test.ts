import { describe, it, expect } from "vitest";
import {
  ASSET_CLASSES,
  detectAssetClass,
  isDelayedSymbol,
  isCryptoSymbol,
  getCuratedAssets,
  CURATED_ASSETS,
  CRYPTO_INDEX_ASSETS,
  getCryptoSector,
  SECTOR_SYMBOLS,
  formatAssetPrice,
  formatCompactUsd,
  formatSignedPercent,
  squarifyTreemap,
  getAssetDisplayName,
  fetch24hTicker,
  isCryptoGlobalIndexSymbol,
  normalizeCryptoIndexSymbol,
  parseSymbolDescriptor,
  isSupportedBinanceQuote,
  filterSupportedBinanceTickers,
  splitBinanceSymbol,
} from "@mersadx/shared";

describe("asset directory", () => {
  it("exposes seven asset classes with a single delayed flag split", () => {
    expect(ASSET_CLASSES).toHaveLength(7);
    expect(ASSET_CLASSES.find((c) => c.value === "crypto")?.delayed).toBe(false);
    expect(ASSET_CLASSES.filter((c) => c.delayed)).toHaveLength(6);
    expect(ASSET_CLASSES.some((c) => c.value === "tadawul" && c.delayed)).toBe(true);
  });

  it("detects asset class from curated symbols", () => {
    expect(detectAssetClass("BTCUSDT")).toBe("crypto");
    expect(detectAssetClass("EURUSD=X")).toBe("forex");
    expect(detectAssetClass("AAPL")).toBe("us");
    expect(detectAssetClass("GC=F")).toBe("metals");
    expect(detectAssetClass("^GSPC")).toBe("indices");
    expect(detectAssetClass("COMI.CA")).toBe("egx");
    expect(detectAssetClass("2222.SR")).toBe("tadawul");
    expect(detectAssetClass("1120.SR")).toBe("tadawul");
  });

  it("falls back to suffix heuristics for unknown symbols", () => {
    expect(detectAssetClass("DOGEUSDT")).toBe("crypto");
    expect(detectAssetClass("USDCHF=X")).toBe("forex");
    expect(detectAssetClass("SI=F")).toBe("metals");
    expect(detectAssetClass("^VIX")).toBe("indices");
    expect(detectAssetClass("XYZ.CA")).toBe("egx");
    expect(detectAssetClass("9999.SR")).toBe("tadawul");
  });

  it("marks only non-crypto symbols as delayed", () => {
    expect(isDelayedSymbol("BTCUSDT")).toBe(false);
    expect(isCryptoSymbol("ETHUSDT")).toBe(true);
    expect(isDelayedSymbol("NVDA")).toBe(true);
    expect(isDelayedSymbol("TMGH.CA")).toBe(true);
    expect(isDelayedSymbol("2222.SR")).toBe(true);
    expect(isCryptoSymbol("2222.SR")).toBe(false);
  });

  it("provides curated lists for every class", () => {
    for (const def of ASSET_CLASSES) {
      expect(getCuratedAssets(def.value).length).toBeGreaterThan(0);
      expect(CURATED_ASSETS[def.value]).toBe(getCuratedAssets(def.value));
    }
  });

  it("exposes crypto sectors and common search aliases", () => {
    expect(getCryptoSector("BTCUSDT")).toBe("l1");
    expect(getCryptoSector("UNIUSDT")).toBe("defi");
    expect(getCryptoSector("TAOUSDT")).toBe("ai");
    expect(getCryptoSector("DOGEUSDT")).toBe("meme");
    expect(SECTOR_SYMBOLS.defi.has("AAVE")).toBe(true);
    const nasdaq = getCuratedAssets("indices").find((a) => a.symbol === "^IXIC");
    expect(nasdaq?.aliases).toContain("us100");
    const gold = getCuratedAssets("metals").find((a) => a.symbol === "GC=F");
    expect(gold?.aliases).toContain("xau");
    expect(getCryptoSector("BNBUSDT")).toBe("exchange");
    expect(getCryptoSector("ARBUSDT")).toBe("infra");
  });

  it("formats prices, volumes, percentages, names, and squarified treemaps accurately", () => {
    expect(formatAssetPrice(46337.73, "BTCUSDT")).toBe("46,337.73");
    expect(formatAssetPrice(1.08647, "EURUSD=X")).toBe("1.08647");
    expect(formatAssetPrice(0.000000363, "PEPEUSDT")).toBe("0.000000363");
    expect(formatCompactUsd(2210000000)).toBe("$2.21B");
    expect(formatCompactUsd(857730000)).toBe("$857.73M");
    expect(formatSignedPercent(1.224)).toBe("+1.22%");
    expect(formatSignedPercent(-0.18)).toBe("-0.18%");
    expect(getAssetDisplayName("PEPEUSDT", "en")).toBe("Pepe");

    const tiles = squarifyTreemap(
      [{ area: 100, sym: "BTC" }, { area: 50, sym: "ETH" }, { area: 25, sym: "SOL" }],
      0,
      0,
      400,
      200
    );
    expect(tiles).toHaveLength(3);
    const totalArea = tiles.reduce((s, t) => s + t.w * t.h, 0);
    expect(totalArea).toBeCloseTo(400 * 200, 1);
  });

  it("handles single-object JSON from fetch24hTicker(symbol) without throwing", async () => {
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async () => ({
      ok: true,
      json: async () => ({
        symbol: "BTCUSDT",
        priceChange: "500.00",
        priceChangePercent: "0.55",
        weightedAvgPrice: "95000",
        prevClosePrice: "94500",
        lastPrice: "95000.00",
        lastQty: "0.1",
        bidPrice: "94999",
        bidQty: "1",
        askPrice: "95001",
        askQty: "1",
        openPrice: "94500",
        highPrice: "95500",
        lowPrice: "94000",
        volume: "1234",
        quoteVolume: "100000000",
        openTime: 1000,
        closeTime: 2000,
        firstId: 1,
        lastId: 2,
        count: 10,
      }),
    })) as unknown as typeof fetch;
    try {
      const rows = await fetch24hTicker("BTCUSDT");
      expect(rows).toHaveLength(1);
      expect(rows[0].symbol).toBe("BTCUSDT");
      expect(rows[0].lastPrice).toBe("95000.00");
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it("recognizes BTC.D, ETH.D, USDT.D, TOTAL, TOTAL2, TOTAL3, OTHERS, OTHERS.D as live crypto global indices", () => {
    expect(CRYPTO_INDEX_ASSETS.length).toBeGreaterThanOrEqual(8);
    for (const sym of ["BTC.D", "ETH.D", "USDT.D", "TOTAL", "TOTAL2", "TOTAL3", "OTHERS", "OTHERS.D"]) {
      expect(isCryptoGlobalIndexSymbol(sym)).toBe(true);
      expect(detectAssetClass(sym)).toBe("indices");
      expect(isDelayedSymbol(sym)).toBe(false);
    }
    expect(normalizeCryptoIndexSymbol("btcd")).toBe("BTC.D");
    expect(normalizeCryptoIndexSymbol("CRYPTOCAP:TOTAL2")).toBe("TOTAL2");
    expect(isCryptoGlobalIndexSymbol("AAPL")).toBe(false);
  });

  it("parses multi-quote pairs, exchange prefixes, and workspace tags accurately", () => {
    expect(isCryptoSymbol("PEPEUSDC")).toBe(true);
    expect(isCryptoSymbol("ETHFDUSD")).toBe(true);
    expect(isCryptoSymbol("MEXC:KASUSDT")).toBe(true);
    expect(isCryptoSymbol("BYBIT:HYPEUSDT")).toBe(true);
    expect(isCryptoSymbol("OKX:PI-USDT")).toBe(true);
    expect(isCryptoSymbol("CG:kaspa")).toBe(true);
    expect(isCryptoSymbol("KAS")).toBe(true);
    expect(isDelayedSymbol("MEXC:KASUSDT")).toBe(false);

    const mexc = parseSymbolDescriptor("MEXC:KASUSDT#scalp");
    expect(mexc.exchange).toBe("MEXC");
    expect(mexc.symbolWithoutPrefix).toBe("KASUSDT");
    expect(mexc.base).toBe("KAS");
    expect(mexc.quote).toBe("USDT");
    expect(mexc.tag).toBe("scalp");
    expect(mexc.sourceKind).toBe("crypto_proxy");

    const usdc = parseSymbolDescriptor("PEPEUSDC");
    expect(usdc.base).toBe("PEPE");
    expect(usdc.quote).toBe("USDC");
    expect(usdc.sourceKind).toBe("binance_spot");

    const btcD = parseSymbolDescriptor("BTC.D#macro");
    expect(btcD.isCryptoIndex).toBe(true);
    expect(btcD.delayed).toBe(false);
    expect(btcD.sourceKind).toBe("crypto_index");

    expect(isSupportedBinanceQuote("BTCUSDC")).toBe(true);
    expect(isSupportedBinanceQuote("ETHFDUSD")).toBe(true);
    expect(isSupportedBinanceQuote("SOLBTC")).toBe(true);
    expect(splitBinanceSymbol("SOLBTC")).toEqual({ base: "SOL", quote: "BTC" });
    expect(
      filterSupportedBinanceTickers([{ symbol: "BTCUSDT" }, { symbol: "SOLUSDC" }, { symbol: "BTCDAI" }]).map(
        (t) => t.symbol
      )
    ).toEqual(["BTCUSDT", "SOLUSDC"]);
  });
});