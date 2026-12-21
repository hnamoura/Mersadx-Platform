import { describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { LocaleProvider } from "@/lib/locale";
import { parse } from "@/lib/scripting/mersadscript/parser";
import { evaluate, type Candle } from "@/lib/scripting/mersadscript/evaluator";
import { computeScreenerTA } from "@/lib/screener-ta";
import { computeVolumeProfileBins } from "@/lib/chart-indicators";
import {
  computePortfolioSummary,
  escapeCsvField,
  formatPortfolioCsv,
  parsePortfolioCsv,
} from "@/lib/portfolio-utils";
import { computeAnalystStats, type AnalystPrediction } from "@/lib/ideas-utils";
import { TechnicalGauge } from "@/components/markets/TechnicalGauge";

vi.mock("@/lib/market-data", () => ({
  fetchUnifiedKlines: vi.fn(async () => ({
    klines: Array.from({ length: 80 }, (_, i) => {
      const close = 100 + i * 0.9;
      return {
        openTime: 1_733_000_000_000 + i * 3_600_000,
        open: close - 0.5,
        high: close + 1.0,
        low: close - 1.0,
        close,
        volume: 1000 + i * 35,
        closeTime: 1_733_000_000_000 + i * 3_600_000 + 3_599_000,
      };
    }),
    source: "binance_spot",
    delayed: false,
    supportsWs: true,
  })),
}));

function makeBars(count: number, trend: "up" | "down" = "up", base = 100): Candle[] {
  return Array.from({ length: count }, (_, i) => {
    const close = trend === "up" ? base + i * 0.9 + Math.sin(i * 0.4) * 1.4 : base - i * 0.6;
    const open = close - (trend === "up" ? 0.4 : -0.4);
    return {
      time: 1_733_000_000_000 + i * 3_600_000,
      open,
      high: Math.max(open, close) + 1.1,
      low: Math.min(open, close) - 1.1,
      close,
      volume: 1000 + i * 35,
    };
  });
}

describe("v1.7.0 — Strategy Tester Exit Markers & Metrics", () => {
  it("computes closed trades, Sortino/Calmar, and exit markers cleanly", () => {
    const bars = makeBars(80, "up", 100);
    // Alternates up and down strongly to force entries and exits
    const cyclicBars: Candle[] = bars.map((b, i) => {
      const wave = 100 + Math.sin(i * 0.32) * 12;
      return { ...b, open: wave - 0.5, high: wave + 1.5, low: wave - 1.5, close: wave };
    });
    const src = `
expert "MA Cross v17" overlay
let f = ema(close, 4)
let s = ema(close, 12)
if crossup(f, s) then buy
if crossdown(f, s) then exit
`;
    const res = evaluate(parse(src), cyclicBars);
    expect(res.strategy).toBeDefined();
    expect(res.strategy!.totalTrades).toBeGreaterThan(0);
    expect(typeof res.strategy!.sortinoRatio).toBe("number");
    expect(typeof res.strategy!.calmarRatio).toBe("number");
    expect(typeof res.strategy!.buyHoldReturnPct).toBe("number");
    expect(res.lastBarEnv).toBeDefined();
    expect(res.markers.some((m) => m.symbol.includes("TP") || m.symbol.includes("SL") || m.symbol.includes("×"))).toBe(true);
  });
});

describe("v1.7.0 — Expanded Screener TA & Volume Profile Binning", () => {
  it("computes Stoch %K, ADX, Williams %R, CCI, BB Squeeze and vote breakdown", () => {
    const taBars = makeBars(120, "up", 100).map((b) => ({
      open: b.open,
      high: b.high,
      low: b.low,
      close: b.close,
      volume: b.volume,
    }));
    const ta = computeScreenerTA(taBars);
    expect(ta.stochK).not.toBeNull();
    expect(ta.adx14).not.toBeNull();
    expect(ta.willR).not.toBeNull();
    expect(ta.cci20).not.toBeNull();
    expect(ta.signalBreakdown.length).toBeGreaterThanOrEqual(8);
  });

  it("bins Volume Profile cleanly across High-Low range with 70% Value Area", () => {
    const vp = computeVolumeProfileBins(
      [
        { high: 110, low: 100, close: 108, volume: 1000 },
        { high: 112, low: 102, close: 103, volume: 1200 },
        { high: 106, low: 101, close: 105, volume: 800 },
      ],
      12
    );
    expect(vp).not.toBeNull();
    expect(vp!.bins.length).toBe(12);
    expect(vp!.vah).toBeGreaterThanOrEqual(vp!.poc);
    expect(vp!.poc).toBeGreaterThanOrEqual(vp!.val);
  });
});

describe("v1.7.0 — Technical Gauge Component & Portfolio/Ideas Helpers", () => {
  it("renders MTF TechnicalGauge speedometer and breakdown without errors", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <LocaleProvider defaultLocale="en">
          <TechnicalGauge symbol="BTCUSDT" />
        </LocaleProvider>
      </QueryClientProvider>
    );
    await waitFor(() => {
      expect(screen.getByText(/Show Indicator Table/i)).toBeTruthy();
    });
    expect(screen.getAllByText(/Buy/i).length).toBeGreaterThanOrEqual(1);
  });

  it("calculates Portfolio unrealized, realized, fees and RFC-4180 CSV roundtrip", () => {
    const lots = [
      { id: "1", symbol: "BTCUSDT", qty: 1, buyPrice: 80000, fee: 50, note: 'Spot, "cold" wallet' },
      { id: "2", symbol: "NVDA", qty: 10, buyPrice: 100, sellPrice: 120, fee: 10 },
    ];
    const summary = computePortfolioSummary(lots, (sym) =>
      sym === "BTCUSDT" ? { price: 90000, pct: 2.5 } : null
    );
    expect(summary.totalValue).toBeCloseTo(90000);
    expect(summary.unrealizedPnl).toBeCloseTo(9950);
    expect(summary.realizedPnl).toBeCloseTo(190);
    expect(summary.totalFees).toBeCloseTo(60);

    expect(escapeCsvField('a,"b"')).toBe('"a,""b"""');
    const csv = formatPortfolioCsv(lots, (sym) =>
      sym === "BTCUSDT" ? { price: 90000, pct: 2.5 } : null
    );
    const parsed = parsePortfolioCsv(csv);
    expect(parsed.length).toBe(2);
    expect(parsed[0].note).toBe('Spot, "cold" wallet');
    expect(parsed[1].sellPrice).toBe(120);
  });

  it("computes Analyst win rate, avg R, ELO and R-curve consistently", () => {
    const calls: AnalystPrediction[] = [
      {
        id: "p1",
        user_id: "u1",
        author_name: "Hamed",
        symbol: "BTCUSDT",
        timeframe: "4h",
        direction: "long",
        entry_price: 100,
        stop_price: 95,
        target_price: 115,
        status: "hit_target",
        pnl_pct: 15,
        created_at: "2026-12-10T00:00:00Z",
      },
      {
        id: "p2",
        user_id: "u1",
        author_name: "Hamed",
        symbol: "ETHUSDT",
        timeframe: "1h",
        direction: "long",
        entry_price: 100,
        stop_price: 95,
        target_price: 110,
        status: "stopped",
        pnl_pct: -5,
        created_at: "2026-12-11T00:00:00Z",
      },
    ];
    const stats = computeAnalystStats(calls);
    expect(stats.length).toBe(1);
    expect(stats[0].winRatePct).toBe(50);
    expect(stats[0].avgR).toBe(1);
    expect(stats[0].rCurve).toEqual([0, 3, 2]);
  });
});
