import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import * as React from "react";
import {
  CHARTABLE_DOMINANCE_SYMBOLS,
  computeTop125Dominance,
  formatDominanceDelta,
  formatDominancePct,
  isExcludedConstituent,
  isStablecoinRow,
  normalizeCoinPaprikaTickers,
  type MarketCapCoinRow,
} from "@/lib/crypto-dominance";
import { classifyGoldRegime } from "@/lib/gold-correlations";
import { LocaleProvider } from "@/lib/locale";
import { CryptoDominanceCard } from "@/components/markets/CryptoDominanceCard";

function buildMockTop130(): MarketCapCoinRow[] {
  const top: MarketCapCoinRow[] = [
    { id: "bitcoin", symbol: "btc", market_cap: 950_000_000_000, market_cap_rank: 1, market_cap_change_percentage_24h: 2.5 },
    { id: "ethereum", symbol: "eth", market_cap: 185_000_000_000, market_cap_rank: 2, market_cap_change_percentage_24h: 1.0 },
    { id: "tether", symbol: "usdt", market_cap: 170_000_000_000, market_cap_rank: 3, market_cap_change_percentage_24h: -0.1 },
    { id: "usd-coin", symbol: "usdc", market_cap: 69_000_000_000, market_cap_rank: 4, market_cap_change_percentage_24h: 0.05 },
    { id: "binancecoin", symbol: "bnb", market_cap: 59_000_000_000, market_cap_rank: 5, market_cap_change_percentage_24h: 0.8 },
    { id: "ripple", symbol: "xrp", market_cap: 49_000_000_000, market_cap_rank: 6, market_cap_change_percentage_24h: 1.2 },
    { id: "solana", symbol: "sol", market_cap: 35_000_000_000, market_cap_rank: 7, market_cap_change_percentage_24h: 3.1 },
    { id: "tron", symbol: "trx", market_cap: 27_000_000_000, market_cap_rank: 8, market_cap_change_percentage_24h: 1.5 },
    { id: "dogecoin", symbol: "doge", market_cap: 16_000_000_000, market_cap_rank: 9, market_cap_change_percentage_24h: -1.2 },
    { id: "cardano", symbol: "ada", market_cap: 14_000_000_000, market_cap_rank: 10, market_cap_change_percentage_24h: 0.4 },
    // Ranks 11+ (included in OTHERS)
    { id: "dai", symbol: "dai", market_cap: 4_500_000_000, market_cap_rank: 11, market_cap_change_percentage_24h: 0.0 },
    { id: "ethena-usde", symbol: "usde", market_cap: 4_800_000_000, market_cap_rank: 12, market_cap_change_percentage_24h: 0.2 },
    { id: "tether-gold", symbol: "xaut", market_cap: 2_900_000_000, market_cap_rank: 13, market_cap_change_percentage_24h: 0.6 },
    { id: "first-digital-usd", symbol: "fdusd", market_cap: 1_200_000_000, market_cap_rank: 14, market_cap_change_percentage_24h: -0.3 },
    { id: "chainlink", symbol: "link", market_cap: 9_000_000_000, market_cap_rank: 15, market_cap_change_percentage_24h: 2.0 },
  ];

  // Fill ranks 16..130 (126..130 must be truncated by Top-125 basis)
  for (let i = 16; i <= 130; i++) {
    top.push({
      id: `alt-${i}`,
      symbol: `alt${i}`,
      market_cap: 1_000_000_000 - i * 1_000_000,
      market_cap_rank: i,
      market_cap_change_percentage_24h: 0.5,
    });
  }
  return top;
}

describe("TradingView-aligned Top-125 crypto dominance engine", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("computes exact TOTAL, TOTAL2, TOTAL3, OTHERS, and STABLE.C identities across Top-125 only", () => {
    const rows = buildMockTop130();
    const snap = computeTop125Dominance(rows, { source: "coingecko_top125", updatedAt: 1_700_000_000_000 });
    expect(snap).not.toBeNull();
    const s = snap!;

    expect(s.basis).toBe("tv-top-125");
    expect(s.coinCount).toBe(125);

    const sortedTop125 = [...rows].sort((a, b) => (b.market_cap ?? 0) - (a.market_cap ?? 0)).slice(0, 125);
    const expectedTotal = sortedTop125.reduce((sum, r) => sum + (r.market_cap ?? 0), 0);
    const btcCap = 950_000_000_000;
    const ethCap = 185_000_000_000;
    const expectedOthers = sortedTop125.slice(10).reduce((sum, r) => sum + (r.market_cap ?? 0), 0);
    // Stablecoins: USDT + USDC + DAI + USDE + FDUSD (XAUT MUST be excluded!)
    const expectedStable = 170e9 + 69e9 + 4.5e9 + 4.8e9 + 1.2e9;

    expect(s.totalUsd).toBe(expectedTotal);
    expect(s.total2Usd).toBe(expectedTotal - btcCap);
    expect(s.total3Usd).toBe(expectedTotal - btcCap - ethCap);
    expect(s.othersUsd).toBe(expectedOthers);
    expect(s.stableCapUsd).toBe(expectedStable);

    // Individual dominance identities
    expect(s.dominance["BTC.D"]?.value).toBeCloseTo((btcCap / expectedTotal) * 100, 1);
    expect(s.dominance["ETH.D"]?.value).toBeGreaterThan(10); // Explicitly non-zero ETH.D
    expect(s.dominance["ETH.D"]?.value).toBeCloseTo((ethCap / expectedTotal) * 100, 1);
    expect(s.dominance["SOL.D"]?.value).toBeCloseTo((35e9 / expectedTotal) * 100, 1);
    expect(s.dominance["USDT.D"]?.value).toBeCloseTo((170e9 / expectedTotal) * 100, 1);
    expect(s.dominance["USDC.D"]?.value).toBeCloseTo((69e9 / expectedTotal) * 100, 1);
    expect(s.dominance["BNB.D"]?.value).toBeCloseTo((59e9 / expectedTotal) * 100, 1);
    expect(s.dominance["XRP.D"]?.value).toBeCloseTo((49e9 / expectedTotal) * 100, 1);
    expect(s.dominance["DOGE.D"]?.value).toBeCloseTo((16e9 / expectedTotal) * 100, 1);
    expect(s.dominance["ADA.D"]?.value).toBeCloseTo((14e9 / expectedTotal) * 100, 1);
    expect(s.dominance["TRX.D"]?.value).toBeCloseTo((27e9 / expectedTotal) * 100, 1);
    expect(s.dominance["STABLE.D"]?.value).toBeCloseTo((expectedStable / expectedTotal) * 100, 1);
    expect(s.dominance["OTHERS.D"]?.value).toBeCloseTo((expectedOthers / expectedTotal) * 100, 1);

    // BTC.D + ETH.D + SOL.D + USDT.D + USDC.D + BNB.D + XRP.D + DOGE.D + ADA.D + TRX.D + OTHERS.D ≈ 100%
    // (because top 10 in our mock are exactly those 10 coins)
    const sumTop10AndOthers = [
      "BTC.D",
      "ETH.D",
      "SOL.D",
      "USDT.D",
      "USDC.D",
      "BNB.D",
      "XRP.D",
      "DOGE.D",
      "ADA.D",
      "TRX.D",
      "OTHERS.D",
    ].reduce((acc, k) => acc + (s.dominance[k as keyof typeof s.dominance]?.value ?? 0), 0);
    expect(sumTop10AndOthers).toBeCloseTo(100, 0);

    // Real 24h deltas are populated (both TradingView relative % and pp)
    expect(s.dominance["BTC.D"]?.change24hRelPct).not.toBeNull();
    expect(s.dominance["BTC.D"]?.change24hPp).not.toBeNull();
    expect(s.totalChange24hPct).not.toBeNull();
    expect(s.total2Change24hPct).not.toBeNull();
    expect(s.total3Change24hPct).not.toBeNull();
    expect(s.othersChange24hPct).not.toBeNull();
  });

  it("excludes wrapped, liquid-staked, staked-stable & private-credit RWA tokens before selecting Top 125", () => {
    expect(isExcludedConstituent({ id: "staked-ether", symbol: "steth", market_cap: 1 })).toBe(true);
    expect(isExcludedConstituent({ id: "wrapped-steth", symbol: "wsteth", market_cap: 1 })).toBe(true);
    expect(isExcludedConstituent({ id: "wrapped-bitcoin", symbol: "wbtc", market_cap: 1 })).toBe(true);
    expect(isExcludedConstituent({ id: "figure-heloc", symbol: "figr_heloc", market_cap: 1 })).toBe(true);
    expect(isExcludedConstituent({ id: "ethena-staked-usde", symbol: "susde", market_cap: 1 })).toBe(true);
    expect(isExcludedConstituent({ id: "blackrock-usd-institutional-digital-liquidity-fund", symbol: "buidl", market_cap: 1 })).toBe(true);
    expect(isExcludedConstituent({ id: "bitcoin", symbol: "btc", market_cap: 1 })).toBe(false);
    // Dynamic CoinGecko category exclusion support
    expect(
      isExcludedConstituent({ id: "custom-lsd", symbol: "clsd", market_cap: 1 }, new Set(["custom-lsd"]))
    ).toBe(true);

    const rows: MarketCapCoinRow[] = [
      ...buildMockTop130(),
      { id: "staked-ether", symbol: "steth", market_cap: 30_000_000_000, market_cap_change_percentage_24h: 1.0 },
      { id: "wrapped-bitcoin", symbol: "wbtc", market_cap: 14_000_000_000, market_cap_change_percentage_24h: 2.5 },
      { id: "figure-heloc", symbol: "figr_heloc", market_cap: 12_000_000_000, market_cap_change_percentage_24h: 0.0 },
      { id: "ethena-staked-usde", symbol: "susde", market_cap: 5_000_000_000, market_cap_change_percentage_24h: 0.1 },
    ];
    const snap = computeTop125Dominance(rows, { source: "coingecko_top125" });
    expect(snap).not.toBeNull();
    expect(snap!.coinCount).toBe(125);
    expect(snap!.excludedCount).toBe(4);
    // Total matches the clean native Top-125 sum without double-counting derivatives
    const cleanSnap = computeTop125Dominance(buildMockTop130(), { source: "coingecko_top125" });
    expect(snap!.totalUsd).toBe(cleanSnap!.totalUsd);
    expect(snap!.dominance["BTC.D"]?.value).toBe(cleanSnap!.dominance["BTC.D"]?.value);
  });

  it("computes TradingView exact relative 24h % change for dominance metrics", () => {
    const snap = computeTop125Dominance([
      { id: "bitcoin", symbol: "btc", market_cap: 600, market_cap_change_percentage_24h: 20 }, // prev 500
      { id: "ethereum", symbol: "eth", market_cap: 400, market_cap_change_percentage_24h: 0 }, // prev 400
    ]);
    expect(snap).not.toBeNull();
    // curr BTC.D = 60%, prev BTC.D = 500/900 = 55.5556%, rel = +8.00%, pp = +4.4444
    expect(snap!.dominance["BTC.D"]?.value).toBe(60);
    expect(snap!.dominance["BTC.D"]?.change24hRelPct).toBeCloseTo(8.0, 2);
    expect(snap!.dominance["BTC.D"]?.change24hPp).toBeCloseTo(4.4444, 3);
  });

  it("excludes gold-backed & staked-stable wrappers from STABLE.D and handles ticker collisions cleanly", () => {
    expect(isStablecoinRow({ id: "tether-gold", symbol: "xaut", market_cap: 1 })).toBe(false);
    expect(isStablecoinRow({ id: "pax-gold", symbol: "paxg", market_cap: 1 })).toBe(false);
    expect(isStablecoinRow({ id: "ethena-staked-usde", symbol: "susde", market_cap: 1 })).toBe(false);
    expect(isStablecoinRow({ id: "susds", symbol: "susds", market_cap: 1 })).toBe(false);
    expect(isStablecoinRow({ id: "savings-dai", symbol: "sdai", market_cap: 1 })).toBe(false);
    expect(isStablecoinRow({ id: "blackrock-usd-institutional-digital-liquidity-fund", symbol: "buidl", market_cap: 1 })).toBe(false);
    expect(isStablecoinRow({ id: "tether", symbol: "usdt", market_cap: 1 })).toBe(true);
    expect(isStablecoinRow({ id: "usdt-tether", symbol: "USDT", market_cap: 1 })).toBe(true);
    expect(isStablecoinRow({ id: "ripple-usd", symbol: "rlusd", market_cap: 1 })).toBe(true);
    expect(isStablecoinRow({ id: "ethena-usde", symbol: "usde", market_cap: 1 })).toBe(true);
    expect(isStablecoinRow({ id: "gho", symbol: "gho", market_cap: 1 })).toBe(true);
    expect(isStablecoinRow({ id: "global-dollar", symbol: "usdg", market_cap: 1 })).toBe(true);
  });

  it("returns null gracefully on empty or invalid inputs (never fake 0.00%)", () => {
    expect(computeTop125Dominance([])).toBeNull();
    expect(
      computeTop125Dominance([
        { id: "bad", symbol: "bad", market_cap: null },
        { id: "zero", symbol: "z", market_cap: 0 },
        { id: "neg", symbol: "n", market_cap: -100 },
      ])
    ).toBeNull();

    expect(formatDominancePct(null)).toBe("—");
    expect(formatDominancePct(undefined)).toBe("—");
    expect(formatDominancePct(Number.NaN)).toBe("—");
    expect(formatDominancePct(53.412)).toBe("53.41%");
    expect(formatDominanceDelta(null)).toBeNull();
    expect(formatDominanceDelta(0.256)).toBe("+0.26%");
    expect(formatDominanceDelta(-0.144)).toBe("-0.14%");
  });

  it("normalizes CoinPaprika tickers accurately as a real fallback provider", () => {
    const normalized = normalizeCoinPaprikaTickers([
      { id: "btc-bitcoin", symbol: "BTC", name: "Bitcoin", rank: 1, quotes: { USD: { market_cap: 900e9, market_cap_change_24h: 2.1 } } },
      { id: "eth-ethereum", symbol: "ETH", name: "Ethereum", rank: 2, quotes: { USD: { market_cap: 180e9, market_cap_change_24h: 0.9 } } },
      { id: "usdt-tether", symbol: "USDT", name: "Tether", rank: 3, quotes: { USD: { market_cap: 165e9, market_cap_change_24h: -0.05 } } },
      { id: "invalid", symbol: "BAD", quotes: { USD: { market_cap: 0 } } },
    ]);
    expect(normalized).toHaveLength(3);
    const snap = computeTop125Dominance(normalized, { source: "coinpaprika_top125" });
    expect(snap).not.toBeNull();
    expect(snap!.dominance["ETH.D"]?.value).toBeGreaterThan(10);
    expect(snap!.dominance["USDT.D"]?.value).toBeGreaterThan(10);
  });

  it("computes realistic XAU/XAG spot/futures ratio and rejects missing silver", () => {
    // Realistic Gold ($3,614.60) vs Silver futures SI=F ($41.42) => ~87.3x (NOT broken ~150.5x)
    const realRatio = classifyGoldRegime({
      dxyCorr: -0.6,
      us10yCorr: -0.3,
      btcCorr: 0.1,
      spxCorr: 0.0,
      eurusdCorr: 0.5,
      silverCorr: 0.85,
      goldPrice: 3614.6,
      silverPrice: 41.415,
    });
    expect(realRatio.goldSilverRatio).not.toBeNull();
    expect(realRatio.goldSilverRatio!).toBeCloseTo(87.28, 1);
    expect(realRatio.goldSilverRatio!).toBeLessThan(120);

    const missing = classifyGoldRegime({
      dxyCorr: null,
      us10yCorr: null,
      btcCorr: null,
      spxCorr: null,
      eurusdCorr: null,
      silverCorr: null,
      goldPrice: 3614.6,
      silverPrice: 0,
    });
    expect(missing.goldSilverRatio).toBeNull();
  });

  it("renders CryptoDominanceCard with full TradingView breakdown, basis toggle, and selective chart clicks", () => {
    window.localStorage.setItem("mersadx:locale", "en");
    const snap = computeTop125Dominance(buildMockTop130(), { source: "coingecko_top125" });
    const onOpenChart = vi.fn();

    render(
      React.createElement(
        LocaleProvider,
        null,
        React.createElement(CryptoDominanceCard, { snapshot: snap, onOpenChart })
      )
    );

    // Required sidebar tickers
    for (const ticker of ["BTC.D", "ETH.D", "SOL.D", "USDT.D", "USDC.D", "BNB.D", "XRP.D", "STABLE.D", "OTHERS.D"]) {
      expect(screen.getByTestId(`dom-row-${ticker}`)).toBeTruthy();
    }
    for (const cap of ["TOTAL", "TOTAL2", "TOTAL3", "OTHERS"]) {
      expect(screen.getByTestId(`dom-cap-${cap}`)).toBeTruthy();
    }

    // Basis toggle expands explanation
    expect(screen.queryByTestId("dominance-basis-info")).toBeNull();
    fireEvent.click(screen.getByTestId("dominance-basis-toggle"));
    expect(screen.getByTestId("dominance-basis-info").textContent).toContain("TV Top-125 Basis");

    // Chartable ticker opens chart; non-chartable ticker is NOT a button
    expect(CHARTABLE_DOMINANCE_SYMBOLS.has("ETH.D")).toBe(true);
    expect(CHARTABLE_DOMINANCE_SYMBOLS.has("SOL.D")).toBe(false);
    fireEvent.click(screen.getByTestId("dom-row-ETH.D"));
    expect(onOpenChart).toHaveBeenCalledWith("ETH.D");
    expect(screen.getByTestId("dom-row-SOL.D").tagName.toLowerCase()).toBe("div");
    fireEvent.click(screen.getByTestId("dom-cap-TOTAL3"));
    expect(onOpenChart).toHaveBeenCalledWith("TOTAL3");
  });

  it("renders full untruncated TOTAL, TOTAL2, TOTAL3, OTHERS labels with dir='ltr' in Arabic RTL", () => {
    window.localStorage.setItem("mersadx:locale", "ar");
    const snap = computeTop125Dominance(buildMockTop130(), { source: "coingecko_top125" });

    render(
      React.createElement(
        LocaleProvider,
        null,
        React.createElement(CryptoDominanceCard, { snapshot: snap })
      )
    );

    for (const capTicker of ["TOTAL", "TOTAL2", "TOTAL3", "OTHERS"] as const) {
      const card = screen.getByTestId(`dom-cap-${capTicker}`);
      expect(card.textContent).toContain(capTicker);
      const labelEl = Array.from(card.querySelectorAll("span[dir='ltr']")).find(
        (el) => el.textContent?.trim() === capTicker
      );
      expect(labelEl).toBeTruthy();
      expect(labelEl?.getAttribute("dir")).toBe("ltr");
      expect(labelEl?.className).toContain("whitespace-nowrap");
      expect(labelEl?.className).not.toContain("truncate");
    }
  });

  it("renders unavailable state (—) rather than fake 0.00% when snapshot is null", () => {
    window.localStorage.setItem("mersadx:locale", "ar");
    render(
      React.createElement(
        LocaleProvider,
        null,
        React.createElement(CryptoDominanceCard, { snapshot: null })
      )
    );
    const card = screen.getByTestId("crypto-dominance-card");
    expect(card.textContent).toContain("—");
    expect(card.textContent).not.toContain("0.00%");
    expect(card.textContent).toContain("أفضل 125");
  });
});
