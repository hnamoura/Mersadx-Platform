import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import * as React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import type { ScreenerBar } from "@/lib/screener-ta";

const mockFetchUnifiedKlines = vi.fn();

vi.mock("@/lib/market-data", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/market-data")>();
  return {
    ...actual,
    fetchUnifiedKlines: (...args: unknown[]) => mockFetchUnifiedKlines(...args),
  };
});

import {
  detectTechnicalRadarSignals,
  detectFundingRadarSignals,
  fetchBinanceFundingRates,
} from "@/lib/market-radar";
import { LocaleProvider } from "@/lib/locale";
import { RadarRailTab } from "@/components/layout/RadarRailTab";

function makeBars(count: number, opts?: { rvolSpike?: boolean; squeeze?: boolean; breakout?: boolean }): ScreenerBar[] {
  const bars: ScreenerBar[] = [];
  let price = 100;
  for (let i = 0; i < count; i += 1) {
    if (opts?.squeeze) {
      // Very tight flat compression around 100 after some initial volatility
      const wave = i < 20 ? (i % 2 === 0 ? 4 : -4) : (i % 2 === 0 ? 0.05 : -0.05);
      const close = 100 + wave;
      bars.push({
        open: close - 0.02,
        high: close + 0.04,
        low: close - 0.04,
        close,
        volume: 100,
        timestamp: 1_700_000_000_000 + i * 3_600_000,
      });
      continue;
    }

    const drift = i * 0.25;
    price = 100 + drift + (i % 2 === 0 ? 0.3 : -0.2);
    const isLast = i === count - 1;
    const close = isLast && opts?.breakout ? price + 15 : price;
    const high = isLast && opts?.breakout ? close + 0.5 : close + 0.6;
    const low = close - 0.6;
    const volume = isLast && opts?.rvolSpike ? 600 : 100;

    bars.push({
      open: price - 0.1,
      high,
      low,
      close,
      volume,
      timestamp: 1_700_000_000_000 + i * 3_600_000,
    });
  }
  return bars;
}

function makeNeutralBars(count: number): ScreenerBar[] {
  const bars: ScreenerBar[] = [];
  for (let i = 0; i < count; i += 1) {
    const isLast = i === count - 1;
    // Wide sinusoidal close swings with modest bar range so BB stays well outside Keltner
    // and last bar sits comfortably inside the prior 20-bar range with flat volume (RVOL=1.0).
    const close = isLast ? 100 : 100 + 8 * Math.sin(i * 0.7);
    const open = isLast ? 99.8 : 100 + 8 * Math.sin((i - 1) * 0.7);
    bars.push({
      open,
      high: Math.max(open, close) + 0.5,
      low: Math.min(open, close) - 0.5,
      close,
      volume: 100,
      timestamp: 1_700_000_000_000 + i * 3_600_000,
    });
  }
  return bars;
}

function renderRadar(setSymbol: (sym: string) => void) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <LocaleProvider defaultLocale="en">
        <RadarRailTab
          allTickers={[
            { symbol: "BTCUSDT", lastPrice: 95000, priceChangePercent: 3.2, quoteVolume: 2_000_000_000 },
          ]}
          activeSymbol="ETHUSDT"
          setSymbol={setSymbol}
        />
      </LocaleProvider>
    </QueryClientProvider>
  );
}

describe("Phase A — G-17 Unified Market Radar", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("detects RVOL spike and 20-bar breakout from OHLCV via computeScreenerTA", () => {
    const bars = makeBars(60, { rvolSpike: true, breakout: true });
    const signals = detectTechnicalRadarSignals("BTCUSDT", bars, {
      lastPrice: 130,
      priceChangePercent: 4.5,
    });
    expect(signals.some((s) => s.kind === "rvol" && s.severity === "high")).toBe(true);
    expect(signals.some((s) => s.kind === "breakout" && s.direction === "bull")).toBe(true);
    expect(signals.every((s) => !s.cryptoOnly)).toBe(true);
  });

  it("detects Bollinger / Keltner squeeze signals", () => {
    const bars = makeBars(60, { squeeze: true });
    const signals = detectTechnicalRadarSignals("ETHUSDT", bars, {
      lastPrice: 100,
      priceChangePercent: 0.1,
    });
    expect(signals.some((s) => s.kind === "squeeze")).toBe(true);
  });

  it("detects extreme funding rates and marks every funding signal as cryptoOnly", () => {
    const map = new Map([
      ["BTCUSDT", { symbol: "BTCUSDT", lastPrice: 95000, priceChangePercent: 2.1, quoteVolume: 1e9 }],
      ["SOLUSDT", { symbol: "SOLUSDT", lastPrice: 200, priceChangePercent: -1.4, quoteVolume: 5e8 }],
    ]);
    const signals = detectFundingRadarSignals(
      [
        { symbol: "BTCUSDT", lastFundingRate: "0.00085", markPrice: "95000" },
        { symbol: "SOLUSDT", lastFundingRate: "-0.0012", markPrice: "200" },
        { symbol: "ETHUSDT", lastFundingRate: "0.0001", markPrice: "3200" }, // below threshold
      ],
      map
    );
    expect(signals).toHaveLength(2);
    expect(signals.every((s) => s.kind === "funding" && s.cryptoOnly === true)).toBe(true);
    expect(signals.find((s) => s.symbol === "BTCUSDT")?.direction).toBe("bear");
    expect(signals.find((s) => s.symbol === "SOLUSDT")?.direction).toBe("bull");
    expect(signals.find((s) => s.symbol === "SOLUSDT")?.severity).toBe("high");
  });

  it("returns empty array cleanly when no thresholds trigger or funding fetch rejects", async () => {
    expect(detectTechnicalRadarSignals("BTCUSDT", makeNeutralBars(60))).toEqual([]);

    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new Error("Network down"))
    );
    const funding = await fetchBinanceFundingRates();
    expect(funding).toEqual([]);
  });

  it("renders Crypto-Only badge on funding items and invokes setSymbol on click", async () => {
    mockFetchUnifiedKlines.mockResolvedValue({
      klines: makeBars(60, { rvolSpike: true, breakout: true }).map((b) => ({
        openTime: b.timestamp ?? 0,
        open: b.open ?? b.close,
        high: b.high,
        low: b.low,
        close: b.close,
        volume: b.volume ?? 0,
      })),
      source: "binance_spot",
      delayed: false,
      supportsWs: true,
    });

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => [
          { symbol: "BTCUSDT", lastFundingRate: "0.0011", markPrice: "95000" },
        ],
      })
    );

    const setSymbol = vi.fn();
    renderRadar(setSymbol);

    await waitFor(() => {
      expect(screen.getByTestId("radar-signal-BTCUSDT:funding")).toBeTruthy();
    });

    expect(screen.getByTestId("radar-crypto-only-badge").textContent).toContain("Crypto-Only");
    fireEvent.click(screen.getByTestId("radar-signal-BTCUSDT:funding"));
    expect(setSymbol).toHaveBeenCalledWith("BTCUSDT");
  });

  it("shows empty state with zero mock alerts when no signals fire", async () => {
    mockFetchUnifiedKlines.mockResolvedValue({
      klines: makeNeutralBars(60).map((b) => ({
        openTime: b.timestamp ?? 0,
        open: b.open ?? b.close,
        high: b.high,
        low: b.low,
        close: b.close,
        volume: b.volume ?? 0,
      })),
      source: "binance_spot",
      delayed: false,
      supportsWs: true,
    });
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("Offline")));

    renderRadar(vi.fn());

    await waitFor(() => {
      expect(screen.getByTestId("radar-empty-state")).toBeTruthy();
    });
    expect(screen.queryByTestId("radar-crypto-only-badge")).toBeNull();
  });
});
