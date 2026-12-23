import * as React from "react";
import { describe, it, expect, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import type { Kline } from "@mersadx/shared";
import { LocaleProvider } from "@/lib/locale";
import { marketCandleToKline } from "@/lib/market-data";
import {
  isCryptoOrderflowSymbol,
  toChartData,
} from "@/components/chart/chart-adapter-utils";
import {
  computeCvdSeries,
  computeTpoSeries,
  type OhlcBarInput,
} from "@/lib/quant-indicators";
import {
  CRYPTO_ONLY_BADGE_AR,
  CRYPTO_ONLY_BADGE_EN,
} from "@/lib/orderflow-types";
import { BarStatsStrip } from "@/components/chart/BarStatsStrip";
import { useUIStore } from "@/lib/stores/ui-store";
import { INDICATOR_DEFS } from "@/lib/indicators";
import { resolveIndicatorRegistration, resolveCalcParams } from "@/lib/chart-indicators";

function makeFakeChart(bars: Array<Record<string, unknown>>) {
  return {
    getDataList: () => bars,
    getVisibleRange: () => ({ from: 0, to: Math.max(0, bars.length - 1) }),
    convertToPixel: (pts: Array<{ dataIndex?: number }>) => {
      const idx = pts[0]?.dataIndex ?? 0;
      return [{ x: 110 + idx * 44, y: 0 }];
    },
    subscribeAction: () => {},
    unsubscribeAction: () => {},
  };
}

describe("Phase C Slice C1 — Historical Telemetry, CVD, TPO Upgrades & BarStatsStrip", () => {
  beforeEach(() => {
    window.localStorage.clear();
    useUIStore.getState().resetUI();
  });

  it("classifies crypto orderflow symbols strictly via binance_spot", () => {
    expect(isCryptoOrderflowSymbol("BTCUSDT")).toBe(true);
    expect(isCryptoOrderflowSymbol("BINANCE:ETHUSDT")).toBe(true);
    expect(isCryptoOrderflowSymbol("BTCUSDT#SMC")).toBe(true);
    expect(isCryptoOrderflowSymbol("AAPL")).toBe(false);
    expect(isCryptoOrderflowSymbol("EURUSD=X")).toBe(false);
    expect(isCryptoOrderflowSymbol("XAUUSD")).toBe(false);
    expect(isCryptoOrderflowSymbol("BTC.D")).toBe(false);
    expect(isCryptoOrderflowSymbol("TOTAL3")).toBe(false);
  });

  it("toChartData propagates takerBuyVolume & tradesCount on crypto and leaves non-crypto undefined", () => {
    const cryptoKline: Kline = {
      openTime: 1700000000000,
      open: 100,
      high: 110,
      low: 95,
      close: 108,
      volume: 500,
      closeTime: 1700003599999,
      quoteVolume: 52000,
      trades: 1234,
      takerBuyBaseVolume: 320,
      takerBuyQuoteVolume: 33000,
    };

    const cryptoBars = toChartData([cryptoKline], true);
    expect(cryptoBars[0].takerBuyVolume).toBe(320);
    expect(cryptoBars[0].takerBuyBaseVolume).toBe(320);
    expect(cryptoBars[0].tradesCount).toBe(1234);

    // Non-crypto via marketCandleToKline must NOT masquerade as 0 sell-only volume
    const proxyKline = marketCandleToKline({
      timestamp: 1700000000000,
      open: 1.08,
      high: 1.09,
      low: 1.07,
      close: 1.085,
      volume: 900,
    });
    expect(proxyKline.hasRealOrderflow).toBe(false);

    const nonCryptoBars = toChartData([proxyKline], true);
    expect(nonCryptoBars[0].takerBuyVolume).toBeUndefined();
    expect(nonCryptoBars[0].takerBuyBaseVolume).toBeUndefined();
    expect(nonCryptoBars[0].tradesCount).toBeUndefined();

    const forcedNonCrypto = toChartData([cryptoKline], false);
    expect(forcedNonCrypto[0].takerBuyVolume).toBeUndefined();
    expect(forcedNonCrypto[0].tradesCount).toBeUndefined();
  });

  it("computeCvdSeries computes exact delta, UTC-day reset, visible_range reset, and non-crypto guard", () => {
    const day1 = Date.UTC(2026, 11, 20, 22, 0);
    const day2 = Date.UTC(2026, 11, 21, 1, 0);

    const bars: OhlcBarInput[] = [
      { timestamp: day1, open: 100, high: 105, low: 99, close: 104, volume: 100, takerBuyVolume: 70 }, // +40
      { timestamp: day1 + 3_600_000, open: 104, high: 106, low: 101, close: 102, volume: 100, takerBuyVolume: 30 }, // -40 => 0
      { timestamp: day2, open: 102, high: 108, low: 102, close: 107, volume: 200, takerBuyVolume: 150 }, // +100 (reset!)
      { timestamp: day2 + 3_600_000, open: 107, high: 112, low: 106, close: 110, volume: 50, takerBuyVolume: 40 }, // +30 => 130
    ];

    const utc = computeCvdSeries(bars, { resetMode: "utc_day", showDivergence: false });
    expect(utc.isRealTakerData).toBe(true);
    expect(utc.points[0].barDelta).toBeCloseTo(40);
    expect(utc.points[0].cvdClose).toBeCloseTo(40);
    expect(utc.points[1].barDelta).toBeCloseTo(-40);
    expect(utc.points[1].cvdClose).toBeCloseTo(0);
    expect(utc.points[2].sessionReset).toBe(true);
    expect(utc.points[2].cvdOpen).toBeCloseTo(0);
    expect(utc.points[2].cvdClose).toBeCloseTo(100);
    expect(utc.points[3].cvdClose).toBeCloseTo(130);

    const vis = computeCvdSeries(bars, { resetMode: "visible_range", visibleFromIdx: 2, showDivergence: false });
    expect(vis.points[2].sessionReset).toBe(true);
    expect(vis.points[2].cvdOpen).toBeCloseTo(0);
    expect(vis.points[2].cvdClose).toBeCloseTo(100);
    expect(vis.points[1].cvdClose).toBeCloseTo(0);

    const cont = computeCvdSeries(bars, { resetMode: "none", showDivergence: false });
    expect(cont.points[2].sessionReset).toBe(false);
    expect(cont.points[2].cvdClose).toBeCloseTo(100);

    const missing = computeCvdSeries(
      bars.map(({ takerBuyVolume: _t, ...rest }) => rest),
      { resetMode: "utc_day" }
    );
    expect(missing.isRealTakerData).toBe(false);
    expect(missing.points).toHaveLength(0);

    const nonCrypto = computeCvdSeries(bars, { isRealFeed: false });
    expect(nonCrypto.isRealTakerData).toBe(false);
    expect(nonCrypto.points).toHaveLength(0);
  });

  it("computeCvdSeries detects bearish and bullish price-vs-CVD divergences", () => {
    const base = Date.UTC(2026, 11, 1, 0, 0);
    // Construct 25 bars with:
    // - swing high at idx 4 (high=110, cumulative delta strong +200)
    // - swing high at idx 12 (high=120 > 110, cumulative delta weaker +120 < +200) => bearish
    // - swing low at idx 8 (low=90, cumulative delta -100)
    // - swing low at idx 18 (low=80 < 90, cumulative delta +20 > -100) => bullish
    const bars: OhlcBarInput[] = Array.from({ length: 24 }, (_, i) => ({
      timestamp: base + i * 3_600_000,
      open: 100,
      high: 102,
      low: 98,
      close: 100,
      volume: 100,
      takerBuyVolume: 50,
    }));

    // Bearish peak 1 at idx 4
    bars[4] = { ...bars[4], high: 110, low: 100, volume: 200, takerBuyVolume: 200 }; // delta +200 => cvd 200
    // Valley 1 at idx 8
    bars[8] = { ...bars[8], high: 99, low: 90, volume: 300, takerBuyVolume: 0 }; // delta -300 => cvd -100
    // Bearish peak 2 at idx 12 (higher high 120, lower cvd +120)
    bars[12] = { ...bars[12], high: 120, low: 100, volume: 220, takerBuyVolume: 220 }; // delta +220 => cvd +120
    // Valley 2 at idx 18 (lower low 80, higher cvd +20)
    bars[18] = { ...bars[18], high: 99, low: 80, volume: 100, takerBuyVolume: 0 }; // delta -100 => cvd +20

    const res = computeCvdSeries(bars, {
      resetMode: "none",
      showDivergence: true,
      pivotLookback: 2,
    });
    expect(res.points[12].divergence).toBe("bearish");
    expect(res.points[18].divergence).toBe("bullish");
  });

  it("computeTpoSeries computes IB, interior Single Prints, Poor H/L, and Split vs Merged sessions", () => {
    const day1 = Date.UTC(2026, 11, 10, 0, 0);
    const barsDay1: OhlcBarInput[] = [
      // Slot A (00:00) & B (00:30): IB = [100, 104], creates Poor Low at bottom (2 letters)
      { timestamp: day1, open: 101, high: 104, low: 100, close: 103, volume: 10 },
      { timestamp: day1 + 30 * 60_000, open: 102, high: 104, low: 100, close: 103, volume: 10 },
      // Slot C (01:00): breakout sweep through [105..109] => interior Single Print!
      { timestamp: day1 + 60 * 60_000, open: 104, high: 112, low: 104, close: 111, volume: 10 },
      // Slot D (01:30): rotates at top [110..112] => Poor High at top (2 letters: C, D)
      { timestamp: day1 + 90 * 60_000, open: 111, high: 112, low: 110, close: 111, volume: 10 },
    ];

    const split = computeTpoSeries(barsDay1, 12, { sessionMode: "split" });
    expect(split[0].ibLow).toBe(100);
    expect(split[0].ibHigh).toBe(104);
    expect(split[0].poorHigh).toBe(true);
    expect(split[0].poorLow).toBe(true);
    expect(split[0].singlePrints.length).toBeGreaterThan(0);
    expect(split[0].mergedCount).toBe(1);

    // Ensure Single Prints strictly exclude top & bottom extreme bins
    const letters = split[0].lettersByBin ?? [];
    expect(letters[0].isSinglePrint).toBe(false);
    expect(letters[letters.length - 1].isSinglePrint).toBe(false);

    // Two overlapping sessions should merge in sessionMode: "merged"
    const day2 = Date.UTC(2026, 11, 11, 0, 0);
    const barsDay2: OhlcBarInput[] = barsDay1.map((b, idx) => ({
      ...b,
      timestamp: day2 + idx * 30 * 60_000,
    }));
    const merged = computeTpoSeries([...barsDay1, ...barsDay2], 12, {
      sessionMode: "merged",
      mergeDays: 2,
    });
    expect(merged[0].mergedCount).toBe(2);
    expect(merged[0].sessionEndIdx).toBe(barsDay1.length + barsDay2.length - 1);
  });

  it("registers cvd & upgraded tpo-profile indicator metadata cleanly", () => {
    const cvdDef = INDICATOR_DEFS.find((d) => d.id === "cvd");
    expect(cvdDef).toBeDefined();
    expect(cvdDef?.isNew).toBe(true);
    expect(cvdDef?.overlay).toBe(false);
    expect(resolveIndicatorRegistration("cvd").kcName).toBe("MX_CVD");
    expect(resolveCalcParams("cvd", [5], { pivotLookback: 7 })).toEqual([7]);

    const tpoDef = INDICATOR_DEFS.find((d) => d.id === "tpo-profile");
    expect(tpoDef?.params.some((p) => p.key === "sessionMode")).toBe(true);
    expect(tpoDef?.params.some((p) => p.key === "showIB")).toBe(true);
    expect(tpoDef?.params.some((p) => p.key === "showSinglePrints")).toBe(true);
    expect(tpoDef?.params.some((p) => p.key === "showPoorExtremes")).toBe(true);
  });

  it("BarStatsStrip renders bilingual metric labels on crypto and Crypto-Only badge on non-crypto", () => {
    const fakeChart = makeFakeChart([
      { timestamp: 1700000000000, volume: 1000, takerBuyVolume: 650, tradesCount: 420 },
      { timestamp: 1700003600000, volume: 800, takerBuyVolume: 300, tradesCount: 280 },
    ]);

    // EN (LTR) Crypto
    window.localStorage.setItem("mersadx:locale", "en");
    const { unmount } = render(
      <LocaleProvider defaultLocale="en">
        <BarStatsStrip chart={fakeChart} symbol="BTCUSDT" theme="dark" visible />
      </LocaleProvider>
    );
    expect(screen.getByTestId("bar-stats-strip")).toBeTruthy();
    expect(screen.getByText("Volume")).toBeTruthy();
    expect(screen.getByText("Delta")).toBeTruthy();
    expect(screen.getByText("Buy")).toBeTruthy();
    expect(screen.getByText("Sell")).toBeTruthy();
    expect(screen.getByText("Trades")).toBeTruthy();
    unmount();

    // AR (RTL) Crypto
    window.localStorage.setItem("mersadx:locale", "ar");
    const arCrypto = render(
      <LocaleProvider defaultLocale="ar">
        <BarStatsStrip chart={fakeChart} symbol="BTCUSDT" theme="dark" visible />
      </LocaleProvider>
    );
    expect(screen.getByText("الحجم")).toBeTruthy();
    expect(screen.getByText("الدلتا")).toBeTruthy();
    expect(screen.getByText("شراء")).toBeTruthy();
    expect(screen.getByText("بيع")).toBeTruthy();
    expect(screen.getByText("الصفقات")).toBeTruthy();
    arCrypto.unmount();

    // Non-crypto EN
    window.localStorage.setItem("mersadx:locale", "en");
    const enNonCrypto = render(
      <LocaleProvider defaultLocale="en">
        <BarStatsStrip chart={fakeChart} symbol="AAPL" theme="light" visible />
      </LocaleProvider>
    );
    expect(screen.getByTestId("bar-stats-crypto-only-badge").textContent).toBe(
      CRYPTO_ONLY_BADGE_EN
    );
    enNonCrypto.unmount();

    // Non-crypto AR
    window.localStorage.setItem("mersadx:locale", "ar");
    render(
      <LocaleProvider defaultLocale="ar">
        <BarStatsStrip chart={fakeChart} symbol="EURUSD=X" theme="dark" visible />
      </LocaleProvider>
    );
    expect(screen.getByTestId("bar-stats-crypto-only-badge").textContent).toBe(
      CRYPTO_ONLY_BADGE_AR
    );
  });

  it("useUIStore manages barStatsVisible defaulting to false and resetting cleanly", () => {
    expect(useUIStore.getState().barStatsVisible).toBe(false);
    useUIStore.getState().setBarStatsVisible(true);
    expect(useUIStore.getState().barStatsVisible).toBe(true);
    useUIStore.getState().resetUI();
    expect(useUIStore.getState().barStatsVisible).toBe(false);
  });
});
