import { describe, expect, it } from "vitest";
import { detectCandlePatterns, TOTAL_CANDLE_PATTERNS } from "@/lib/candle-patterns";
import {
  computeFootprintSeries,
  computePivotLevels,
  computePivotSeries,
  computeTpoSeries,
  getSessionBucketKey,
  isDrawingVisibleForTimeframe,
} from "@/lib/quant-indicators";
import {
  detectAssetClass,
  isWatchlistSectionEntry,
  splitSymbolWorkspaceTag,
  stripSymbolWorkspaceTag,
} from "@mersadx/shared";

describe("Release 3: Quant Indicators, Drawings & Workspace Helpers", () => {
  it("detects core multi-candle & single-candle patterns out of 34", () => {
    expect(TOTAL_CANDLE_PATTERNS).toBe(34);

    // Bullish Engulfing
    const engulfRes = detectCandlePatterns([
      { open: 105, high: 106, low: 99, close: 100 },
      { open: 99, high: 108, low: 98, close: 107 },
    ]);
    expect(engulfRes[1]?.code).toBe("BE");
    expect(engulfRes[1]?.bull).toBe(true);

    // Morning Star
    const morningStarRes = detectCandlePatterns([
      { open: 120, high: 121, low: 108, close: 109 },
      { open: 107, high: 108.2, low: 106.8, close: 107.2 },
      { open: 108, high: 118, low: 107.5, close: 117 },
    ]);
    expect(["MS", "MDS"]).toContain(morningStarRes[2]?.code);
    expect(morningStarRes[2]?.bull).toBe(true);

    // Three White Soldiers
    const soldiers = detectCandlePatterns([
      { open: 100, high: 105.2, low: 99.8, close: 105 },
      { open: 103, high: 109.2, low: 102.8, close: 109 },
      { open: 107, high: 114.2, low: 106.8, close: 114 },
    ]);
    expect(soldiers[2]?.code).toBe("3WS");
    expect(soldiers[2]?.bull).toBe(true);

    // Dragonfly & Gravestone Doji + Hammer
    const singles = detectCandlePatterns([
      { open: 100, high: 100.1, low: 90, close: 100.05 }, // Dragonfly Doji
      { open: 100, high: 110, low: 99.9, close: 100.05 }, // Gravestone Doji
      { open: 108, high: 109, low: 90, close: 110 }, // Hammer (long lower wick)
    ]);
    expect(singles[0]?.code).toBe("DD");
    expect(singles[1]?.code).toBe("GD");
    expect(singles[2]?.code).toBe("H");
  });

  it("computes all 6 Pivot Point methodologies with R1-R5/S1-S5 & NY 5pm shift", () => {
    const classic = computePivotLevels(120, 100, 110, "classic");
    expect(classic.p).toBeCloseTo(110, 4);
    expect(classic.r1).toBeCloseTo(120, 4);
    expect(classic.s1).toBeCloseTo(100, 4);
    expect(classic.r5).toBeGreaterThan(classic.r3!);

    const fib = computePivotLevels(120, 100, 110, "fibonacci");
    expect(fib.r1).toBeCloseTo(110 + 0.382 * 20, 4);
    expect(fib.s2).toBeCloseTo(110 - 0.618 * 20, 4);
    expect(fib.r5).toBeCloseTo(110 + 1.618 * 20, 4);

    const cam = computePivotLevels(120, 100, 110, "camarilla");
    expect(cam.r4).toBeCloseTo(110 + (20 * 1.1) / 2, 4);

    const woodie = computePivotLevels(120, 100, 115, "woodie");
    expect(woodie.p).toBeCloseTo((120 + 100 + 230) / 4, 4);

    const trad = computePivotLevels(120, 100, 110, "traditional");
    expect(trad.r3).toBeCloseTo(150, 4);
    expect(trad.s3).toBeCloseTo(70, 4);

    const dm = computePivotLevels(120, 100, 105, "dm", 112);
    expect(dm.p).toBeCloseTo((120 + 200 + 105) / 4, 4);

    // NY 5pm shift flips 22:00 UTC into the next trading date
    const before5pm = Date.UTC(2026, 11, 10, 21, 30);
    const after5pm = Date.UTC(2026, 11, 10, 22, 15);
    expect(getSessionBucketKey(before5pm, "1D", true)).toBe("2026-12-10");
    expect(getSessionBucketKey(after5pm, "1D", true)).toBe("2026-12-11");

    const series = computePivotSeries(
      [
        { timestamp: before5pm, open: 100, high: 110, low: 95, close: 105 },
        { timestamp: after5pm, open: 105, high: 112, low: 102, close: 109 },
      ],
      "classic",
      "1D",
      true
    );
    expect(series[1].p).toBeCloseTo((110 + 95 + 105) / 3, 4);
  });

  it("computes letter-binned TPO sessions with 70% Value Area and POC", () => {
    const baseTs = Date.UTC(2026, 11, 10, 0, 0);
    const bars = Array.from({ length: 10 }, (_, idx) => ({
      timestamp: baseTs + idx * 30 * 60_000,
      open: 102,
      high: idx < 6 ? 105 : 112,
      low: idx < 6 ? 100 : 103,
      close: idx < 6 ? 104 : 106,
      volume: 100,
    }));
    const tpo = computeTpoSeries(bars, 16);
    expect(tpo).toHaveLength(10);
    expect(tpo[0].isSessionStart).toBe(true);
    expect(tpo[0].val).toBeLessThanOrEqual(tpo[0].poc);
    expect(tpo[0].poc).toBeLessThanOrEqual(tpo[0].vah);
    expect(tpo[0].lettersByBin?.some((b) => b.letters.includes("A"))).toBe(true);
  });

  it("computes Footprint price buckets with >= 3x imbalance & PoC detection", () => {
    const barTs = Date.UTC(2026, 11, 10, 1, 0);
    const mainBar = { timestamp: barTs, open: 100, high: 110, low: 100, close: 108, volume: 1000 };
    const ltf = [
      { timestamp: barTs, open: 100, high: 102, low: 100, close: 100.5, volume: 80, takerBuyBaseVolume: 10 },
      { timestamp: barTs + 60_000, open: 103, high: 105, low: 103, close: 104.8, volume: 700, takerBuyBaseVolume: 650 },
      { timestamp: barTs + 120_000, open: 106, high: 109, low: 106, close: 108.5, volume: 220, takerBuyBaseVolume: 200 },
    ];
    const fp = computeFootprintSeries([mainBar], 5, 3, ltf);
    expect(fp[0].buckets).toHaveLength(5);
    expect(fp[0].buckets.some((b) => b.isPoc)).toBe(true);
    expect(fp[0].buckets.some((b) => b.imbalance === "buy")).toBe(true);
  });

  it("evaluates timeframe visibility rules & #Workspace symbols cleanly", () => {
    expect(isDrawingVisibleForTimeframe("all", "1h", "1m")).toBe(true);
    expect(isDrawingVisibleForTimeframe("current", "1h", "1h")).toBe(true);
    expect(isDrawingVisibleForTimeframe("current", "1h", "4h")).toBe(false);
    expect(isDrawingVisibleForTimeframe("above", "1h", "4h")).toBe(true);
    expect(isDrawingVisibleForTimeframe("above", "1h", "15m")).toBe(false);
    expect(isDrawingVisibleForTimeframe("below", "1h", "15m")).toBe(true);
    expect(isDrawingVisibleForTimeframe("below", "1h", "1d")).toBe(false);

    expect(stripSymbolWorkspaceTag("BTCUSDT#SMC")).toBe("BTCUSDT");
    expect(splitSymbolWorkspaceTag("XAUUSD#ELLIOTT")).toEqual({ base: "XAUUSD", tag: "ELLIOTT" });
    expect(detectAssetClass("BTCUSDT#SMC")).toBe("crypto");
    expect(isWatchlistSectionEntry("--- CRYPTO DESK ---")).toBe(true);
    expect(isWatchlistSectionEntry("BTCUSDT")).toBe(false);
  });
});
