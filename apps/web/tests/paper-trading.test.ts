import { describe, it, expect } from "vitest";
import {
  calcOrderSizing,
  calcUnrealizedPnl,
  calcPaperStats,
  runMonteCarlo,
  runWhatIfGrid,
  type PaperOrder,
} from "@/lib/paper-trading";
import { findSimilarMoments } from "@/lib/similar-moments";

describe("Paper Trading & Pattern Finder Helpers", () => {
  it("sizes order accurately by account risk % and computes R:R", () => {
    const res = calcOrderSizing({
      balance: 10000,
      entryPrice: 100,
      sl: 98,
      tp: 106,
      side: "buy",
      sizingMode: "risk_pct",
      riskPct: 1,
      fixedQty: 1,
    });
    expect(res.qty).toBeCloseTo(50, 2);
    expect(res.riskDollars).toBeCloseTo(100, 2);
    expect(res.riskPct).toBeCloseTo(1, 2);
    expect(res.expectedProfit).toBeCloseTo(300, 2);
    expect(res.rr).toBeCloseTo(3, 2);
  });

  it("computes unrealized PnL, closed stats, Monte Carlo, and What-If grid", () => {
    const openPos: PaperOrder = {
      id: "1",
      symbol: "BTCUSDT",
      side: "buy",
      orderType: "market",
      qty: 2,
      entryPrice: 100,
      status: "open",
      createdAt: 1000,
    };
    expect(calcUnrealizedPnl(openPos, 110)).toBe(20);

    const closed: PaperOrder[] = [
      { id: "c1", symbol: "BTCUSDT", side: "buy", orderType: "market", qty: 1, entryPrice: 100, exitPrice: 106, realizedPnl: 200, rMultiple: 2, status: "closed", createdAt: 1000, closedAt: 2000 },
      { id: "c2", symbol: "BTCUSDT", side: "buy", orderType: "market", qty: 1, entryPrice: 100, exitPrice: 97, realizedPnl: -100, rMultiple: -1, status: "closed", createdAt: 3000, closedAt: 4000 },
      { id: "c3", symbol: "BTCUSDT", side: "sell", orderType: "market", qty: 1, entryPrice: 100, exitPrice: 94, realizedPnl: 200, rMultiple: 2, status: "closed", createdAt: 5000, closedAt: 6000 },
    ];
    const stats = calcPaperStats(closed, 10000);
    expect(stats.totalTrades).toBe(3);
    expect(stats.winRate).toBeCloseTo(66.67, 1);
    expect(stats.profitFactor).toBeCloseTo(4, 1);
    expect(stats.netPnl).toBe(300);

    const mc = runMonteCarlo(closed, 10000, 0.01, 200);
    expect(mc.runs).toBe(200);
    expect(mc.medianEquity).toBeGreaterThan(10000);
    expect(mc.samplePaths.length).toBeGreaterThan(0);

    const matrix = runWhatIfGrid(closed);
    expect(matrix.length).toBe(18);
    const row3x = matrix.find((c) => c.tpMult === 3.0 && c.slMult === 1.0);
    expect(row3x).toBeDefined();
    expect(row3x!.netPnl).toBeGreaterThan(0);
    const row5x = matrix.find((c) => c.tpMult === 5.0 && c.slMult === 1.0);
    expect(row5x).toBeDefined();
    expect(row5x!.netPnl).toBeGreaterThan(row3x!.netPnl);
  });

  it("finds correlated historical pattern matches with forward projections", () => {
    const bars = Array.from({ length: 120 }, (_, i) => {
      const wave = Math.sin(i * 0.3) * 10 + 100;
      return { time: (i + 1) * 3600_000, open: wave, high: wave + 2, low: wave - 2, close: wave, volume: 100 };
    });
    const matches = findSimilarMoments(bars, 20, 2);
    expect(matches.length).toBeGreaterThan(0);
    expect(matches[0].similarityPct).toBeGreaterThan(80);
  });
});
