import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, fireEvent, screen } from "@testing-library/react";
import * as React from "react";

import type { Candle, StrategyReport, StrategyTrade } from "@/lib/scripting/mersadscript/evaluator";
import {
  computeBuyAndHoldBenchmark,
  computeLongShortBreakdown,
  computeTradeDistributionHistogram,
} from "@/lib/strategy-analytics";
import { StrategyTesterView } from "@/components/scripting/StrategyTesterView";
import { StrategyEquityDock } from "@/components/chart/StrategyEquityDock";
import { LocaleProvider } from "@/lib/locale";
import { ChartProvider, useChartStore } from "@/lib/store";

const BASE_TIME = Date.UTC(2026, 0, 1, 0, 0, 0);

const SAMPLE_TRADES: StrategyTrade[] = [
  { side: "buy", entryTime: BASE_TIME, entryPrice: 100, exitTime: BASE_TIME + 3_600_000, exitPrice: 106, pnl: 600, pnlPct: 6, barsHeld: 4, reason: "target" },
  { side: "buy", entryTime: BASE_TIME + 7_200_000, entryPrice: 105, exitTime: BASE_TIME + 10_800_000, exitPrice: 102, pnl: -300, pnlPct: -2.86, barsHeld: 3, reason: "stop" },
  { side: "sell", entryTime: BASE_TIME + 14_400_000, entryPrice: 102, exitTime: BASE_TIME + 18_000_000, exitPrice: 97, pnl: 500, pnlPct: 4.9, barsHeld: 5, reason: "target" },
  { side: "sell", entryTime: BASE_TIME + 21_600_000, entryPrice: 98, exitTime: BASE_TIME + 25_200_000, exitPrice: 100, pnl: -200, pnlPct: -2.04, barsHeld: 2, reason: "stop" },
  { side: "buy", entryTime: BASE_TIME + 28_800_000, entryPrice: 100, exitTime: BASE_TIME + 32_400_000, exitPrice: 104, pnl: 400, pnlPct: 4, barsHeld: 3, reason: "signal" },
  { side: "sell", entryTime: BASE_TIME + 36_000_000, entryPrice: 104, exitTime: BASE_TIME + 39_600_000, exitPrice: 101, pnl: 300, pnlPct: 2.88, barsHeld: 2, reason: "signal" },
];

const SAMPLE_CANDLES: Candle[] = Array.from({ length: 12 }, (_, i) => ({
  time: BASE_TIME + i * 3_600_000,
  open: 100 + i * 0.5,
  high: 102 + i * 0.5,
  low: 98 + i * 0.5,
  close: i === 5 ? 95 : 100 + i * 1.0, // includes a dip to verify B&H drawdown
  volume: 1000,
}));

const SAMPLE_REPORT: StrategyReport = {
  trades: SAMPLE_TRADES,
  totalTrades: SAMPLE_TRADES.length,
  winRate: 66.67,
  profitFactor: 3.6,
  netProfit: 1300,
  netProfitPct: 13,
  maxDrawdownPct: 2.83,
  equityCurve: [10000, 10600, 10300, 10800, 10600, 11000, 11300],
  sharpeRatio: 1.85,
  sortinoRatio: 2.4,
  calmarRatio: 4.59,
  maxConsecutiveWins: 2,
  maxConsecutiveLosses: 1,
  avgBarsInTrade: 3.17,
  buyHoldReturnPct: 11,
  monthlyReturns: [{ month: "2026-01", pnl: 1300, pnlPct: 13 }],
  expectancy: 216.67,
  avgWin: 450,
  avgLoss: -250,
  longTrades: 3,
  longWinRate: 66.67,
  shortTrades: 3,
  shortWinRate: 66.67,
  totalFees: 0,
};

const localStorageMock = (() => {
  let store: Record<string, string> = {};
  return {
    getItem: vi.fn((k: string): string | null => store[k] ?? null),
    setItem: vi.fn((k: string, v: string) => {
      store[k] = v;
    }),
    removeItem: vi.fn((k: string) => {
      delete store[k];
    }),
    clear: vi.fn(() => {
      store = {};
    }),
  };
})();

Object.defineProperty(window, "localStorage", { value: localStorageMock });

function SeedDockHarness() {
  const { addCustomScriptToChart, setStrategyEquityDocked } = useChartStore();
  const seededRef = React.useRef(false);
  React.useEffect(() => {
    if (seededRef.current) return;
    seededRef.current = true;
    addCustomScriptToChart({
      title: "B2 Dock Strategy",
      overlay: true,
      scriptKind: "strategy",
      result: {
        series: [],
        markers: [],
        alerts: [],
        strategy: SAMPLE_REPORT,
      },
    });
    setStrategyEquityDocked(true);
  }, [addCustomScriptToChart, setStrategyEquityDocked]);
  return <StrategyEquityDock />;
}

describe("Phase B2 (G-13): Strategy Tester Analytics & UI", () => {
  beforeEach(() => {
    localStorageMock.clear();
  });

  it("computes exact All / Long / Short breakdown metrics", () => {
    const ls = computeLongShortBreakdown(SAMPLE_REPORT, 10000);

    expect(ls.all.trades).toBe(6);
    expect(ls.all.netProfit).toBe(1300);
    expect(ls.all.maxDrawdownPct).toBeCloseTo(2.83, 2);

    // Longs: +600, -300, +400 => net +700, grossProfit 1000, grossLoss 300, PF 3.33
    expect(ls.long.trades).toBe(3);
    expect(ls.long.wins).toBe(2);
    expect(ls.long.losses).toBe(1);
    expect(ls.long.netProfit).toBe(700);
    expect(ls.long.profitFactor).toBeCloseTo(3.33, 2);
    expect(ls.long.avgWin).toBe(500);
    expect(ls.long.avgLoss).toBe(-300);
    expect(ls.long.maxDrawdownPct).toBeCloseTo((300 / 10600) * 100, 1);

    // Shorts: +500, -200, +300 => net +600, grossProfit 800, grossLoss 200, PF 4.0
    expect(ls.short.trades).toBe(3);
    expect(ls.short.wins).toBe(2);
    expect(ls.short.losses).toBe(1);
    expect(ls.short.netProfit).toBe(600);
    expect(ls.short.profitFactor).toBeCloseTo(4, 2);
    expect(ls.short.maxDrawdownPct).toBeCloseTo((200 / 10500) * 100, 1);
  });

  it("handles Long-only strategies without NaN or Infinity", () => {
    const longOnlyTrades = SAMPLE_TRADES.filter((t) => t.side === "buy");
    const longOnlyReport: StrategyReport = {
      ...SAMPLE_REPORT,
      trades: longOnlyTrades,
      totalTrades: longOnlyTrades.length,
      shortTrades: 0,
      shortWinRate: 0,
    };
    const ls = computeLongShortBreakdown(longOnlyReport, 10000);
    expect(ls.short.trades).toBe(0);
    expect(ls.short.winRate).toBe(0);
    expect(ls.short.profitFactor).toBe(0);
    expect(ls.short.expectancy).toBe(0);
    expect(Number.isFinite(ls.short.maxDrawdownPct)).toBe(true);
  });

  it("buckets trade distribution histogram in both pnlPct and rMultiple modes and handles edge cases", () => {
    const empty = computeTradeDistributionHistogram([], "pnlPct");
    expect(empty.totalTrades).toBe(0);
    expect(empty.bins.length).toBe(0);

    const identical: StrategyTrade[] = [
      { ...SAMPLE_TRADES[0], pnl: 100, pnlPct: 2 },
      { ...SAMPLE_TRADES[0], pnl: 100, pnlPct: 2 },
    ];
    const single = computeTradeDistributionHistogram(identical, "pnlPct");
    expect(single.bins.length).toBe(1);
    expect(single.bins[0].count).toBe(2);
    expect(single.stdDev).toBe(0);
    expect(single.rUnitBasis).toBe("fallback1Pct");

    const pnlHist = computeTradeDistributionHistogram(SAMPLE_TRADES, "pnlPct");
    expect(pnlHist.totalTrades).toBe(6);
    expect(pnlHist.bins.reduce((s, b) => s + b.count, 0)).toBe(6);
    const mappedIndices = pnlHist.bins.flatMap((b) => b.tradeIndices).sort((a, b) => a - b);
    expect(mappedIndices).toEqual([0, 1, 2, 3, 4, 5]);

    const rHist = computeTradeDistributionHistogram(SAMPLE_TRADES, "rMultiple");
    expect(rHist.rUnitBasis).toBe("avgLoss");
    expect(rHist.bins.reduce((s, b) => s + b.count, 0)).toBe(6);
  });

  it("computes exact candle-backed Buy & Hold benchmark and falls back cleanly when omitted", () => {
    const exact = computeBuyAndHoldBenchmark(SAMPLE_REPORT, SAMPLE_CANDLES);
    expect(exact.isExactCurve).toBe(true);
    expect(exact.buyHoldCurve.length).toBe(SAMPLE_REPORT.equityCurve.length);
    expect(exact.buyHoldReturnPct).toBeCloseTo(11, 2);
    expect(exact.alphaPct).toBeCloseTo(2, 2);
    expect(exact.outperforms).toBe(true);
    expect(exact.buyHoldMaxDrawdownPct).toBeGreaterThan(5);

    const fallback = computeBuyAndHoldBenchmark(SAMPLE_REPORT);
    expect(fallback.isExactCurve).toBe(false);
    expect(fallback.buyHoldCurve.length).toBe(SAMPLE_REPORT.equityCurve.length);
    expect(fallback.alphaPct).toBeCloseTo(2, 2);
  });

  it("renders StrategyTesterView L/S breakdown, toggles histogram mode, filters trades, and preserves onJumpToTime", () => {
    const onJump = vi.fn();
    render(
      <LocaleProvider>
        <StrategyTesterView
          strategy={SAMPLE_REPORT}
          candles={SAMPLE_CANDLES}
          onJumpToTime={onJump}
        />
      </LocaleProvider>
    );

    expect(screen.getByTestId("strategy-ls-breakdown")).toBeTruthy();
    expect(screen.getByTestId("strategy-trade-histogram")).toBeTruthy();

    fireEvent.click(screen.getByTestId("histogram-mode-r"));
    expect(screen.getByTestId("histogram-mode-r").getAttribute("aria-pressed")).toBe("true");

    // Click the first non-empty bin to jump into filtered trades tab.
    const bins = screen.getAllByTestId(/^histogram-bin-/);
    let clicked = false;
    for (const binEl of bins) {
      if (binEl.getAttribute("class")?.includes("cursor-pointer")) {
        fireEvent.click(binEl);
        clicked = true;
        break;
      }
    }
    expect(clicked).toBe(true);
    expect(screen.getByTestId("clear-histogram-filter")).toBeTruthy();

    const firstRow = screen.getByTestId("strategy-trade-row-0");
    fireEvent.click(firstRow);
    expect(onJump).toHaveBeenCalledTimes(1);

    // Clear filter and switch to equity tab to verify Alpha badge + B&H curve.
    fireEvent.click(screen.getByTestId("clear-histogram-filter"));
    fireEvent.click(screen.getByTestId("strategy-tab-equity"));
    expect(screen.getByTestId("strategy-alpha-badge")).toBeTruthy();
    expect(screen.getByTestId("strategy-bh-curve")).toBeTruthy();
  });

  it("preserves StrategyEquityDock testids and displays L/S summary and B&H Alpha", () => {
    render(
      <LocaleProvider>
        <ChartProvider>
          <SeedDockHarness />
        </ChartProvider>
      </LocaleProvider>
    );

    expect(screen.getByTestId("chart-strategy-bar")).toBeTruthy();
    expect(screen.getByTestId("toggle-strategy-markers")).toBeTruthy();
    expect(screen.getByTestId("toggle-strategy-equity")).toBeTruthy();
    expect(screen.getByTestId("chart-strategy-equity-dock")).toBeTruthy();
    expect(screen.getByTestId("strategy-dock-ls-pill").textContent).toContain("L:3");
    expect(screen.getByTestId("strategy-dock-ls-pill").textContent).toContain("S:3");
    expect(screen.getByTestId("strategy-dock-alpha-badge").textContent).toContain("vs B&H");
    expect(screen.getByTestId("strategy-dock-bh-line")).toBeTruthy();
  });
});
