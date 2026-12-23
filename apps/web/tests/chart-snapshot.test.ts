import { beforeEach, describe, expect, it } from "vitest";
import {
  buildCompactChartSnapshot,
  compressChartAnalysis,
  estimateSnapshotTokens,
  MAX_SNAPSHOT_TOKENS,
  registerChartExecutors,
  registerChartSnapshotProvider,
} from "@/lib/ai-chat/chart-snapshot";
import { executeChatAction, resetActionBusForTests } from "@/lib/ai-chat/action-bus";
import { useDrawingStore } from "@/lib/stores/drawing-store";
import { useMarketStore } from "@/lib/stores/market-store";
import { useAIStore } from "@/lib/stores/ai-store";
import type { SimpleBar } from "@/lib/ai/structural-engine";
import type { AIAnalysisPayload } from "@/lib/ai/types";

function makeSyntheticBars(count = 160): SimpleBar[] {
  const baseTs = 1730000000000;
  const stepMs = 4 * 60 * 60 * 1000;
  const bars: SimpleBar[] = [];
  let price = 2600;
  for (let i = 0; i < count; i++) {
    const wave = Math.sin(i / 6) * 18 + Math.cos(i / 13) * 10;
    const trend = i * 0.45;
    const open = price;
    const close = 2600 + trend + wave;
    const high = Math.max(open, close) + 6 + (i % 5);
    const low = Math.min(open, close) - 6 - (i % 4);
    bars.push({
      timestamp: baseTs + i * stepMs,
      open,
      high,
      low,
      close,
      volume: 1000 + (i % 10) * 150,
    });
    price = close;
  }
  return bars;
}

const dummyContext = {
  currentRoute: "/chart",
  locale: "en" as const,
  navigate: () => {},
  setTheme: () => {},
  setLocale: () => {},
  tx: (ar: string, en: string) => en || ar,
};

describe("chart-snapshot (Phase F2)", () => {
  beforeEach(() => {
    resetActionBusForTests();
    registerChartSnapshotProvider(null);
    useDrawingStore.getState().setDrawings([]);
    useMarketStore.getState().setSymbol("XAUUSD");
    useMarketStore.getState().setTimeframe("4h");
    useAIStore.getState().setAIAnalysisState(null);
  });

  it("compresses local 15-school analysis within <= 500 tokens without raw OHLCV arrays", () => {
    const bars = makeSyntheticBars(180);
    const { snapshot, payload } = buildCompactChartSnapshot(bars, "XAUUSD", "4h", {
      activeIndicators: ["rsi", "ema", "macd", "bb", "atr", "vwap", "extra-ignored"],
    });

    expect(snapshot.symbol).toBe("XAUUSD");
    expect(snapshot.timeframe).toBe("4h");
    expect(snapshot.lastPrice).toBeGreaterThan(0);
    expect(snapshot.topLevels.length).toBeLessThanOrEqual(6);
    expect(snapshot.liquidity.length).toBeLessThanOrEqual(4);
    expect(snapshot.activeIndicators.length).toBeLessThanOrEqual(6);
    expect(estimateSnapshotTokens(snapshot)).toBeLessThanOrEqual(MAX_SNAPSHOT_TOKENS);

    // Ensure no raw candle arrays leaked
    const serialized = JSON.stringify(snapshot);
    expect(serialized).not.toContain('"bars"');
    expect(serialized).not.toContain('"open"');
    expect(payload.symbol).toBe("XAUUSD");
  });

  it("trims oversized payloads to strictly respect the 500-token cap", () => {
    const oversized: AIAnalysisPayload = {
      id: "big-1",
      symbol: "BTCUSDT",
      timeframe: "1h",
      school: "confluence",
      bias: "bullish",
      confidence: 80,
      summaryAr: "ملخص طويل جداً",
      summaryEn: "Long summary",
      zones: Array.from({ length: 12 }, (_, idx) => ({
        id: `z-${idx}`,
        type: "OB",
        label: `Very Long Institutional Order Block Zone Label Number ${idx}`,
        price_high: 95000 + idx * 500,
        price_low: 94800 + idx * 500,
        time_start: 1730000000000 + idx * 3600000,
        time_end: 1730003600000 + idx * 3600000,
        color: "#22c55e",
      })),
      primaryWave: null,
      alternateWave: null,
      structureBreaks: [],
      fibLevels: [],
      tradeSetup: null,
      invalidationPrice: null,
      keyLevels: [95000, 96000, 97000, 98000, 99000, 100000],
      liquidity: {
        equalLevels: Array.from({ length: 8 }, (_, idx) => ({
          id: `eq-${idx}`,
          kind: "EQH",
          price: 96000 + idx * 100,
          timeStart: 1730000000000,
          timeEnd: 1730003600000,
          touchCount: 2,
          swept: false,
        })),
        sweeps: [],
        equilibrium: {
          high: 99000,
          low: 92000,
          eq50: 95500,
          zone: "equilibrium",
          timeStart: 1730000000000,
          timeEnd: 1730003600000,
        },
        zones: [],
        direction: "bullish",
        confidence: 70,
        summaryEn: "",
        summaryAr: "",
      },
      source: "local",
      createdAt: "2026-12-24T00:00:00Z",
    };

    const snap = compressChartAnalysis(oversized, {
      lastPrice: 95400,
      activeIndicators: ["ema-200", "rsi-14", "macd-12-26-9", "bb-20", "atr-14", "vwap"],
    });
    expect(estimateSnapshotTokens(snap)).toBeLessThanOrEqual(MAX_SNAPSHOT_TOKENS);
  });

  it("executes auto_draw_analysis with ai-promoted source and deduplicates on repeat calls", async () => {
    registerChartExecutors();
    const bars = makeSyntheticBars(160);
    registerChartSnapshotProvider(() => ({
      symbol: "XAUUSD",
      timeframe: "4h",
      bars,
    }));

    const firstRes = await executeChatAction(
      { type: "auto_draw_analysis", params: {} },
      dummyContext,
      { skipCursor: true }
    );
    expect(firstRes.ok).toBe(true);

    const afterFirst = useDrawingStore.getState().drawings;
    expect(afterFirst.length).toBeGreaterThan(0);
    expect(afterFirst.every((d) => d.source === "ai-promoted")).toBe(true);
    expect(afterFirst.every((d) => d.id.startsWith("draw-auto-"))).toBe(true);

    // Repeat execution must NOT add duplicate drawings
    const secondRes = await executeChatAction(
      { type: "auto_draw_analysis", params: {} },
      dummyContext,
      { skipCursor: true }
    );
    expect(secondRes.ok).toBe(true);
    const afterSecond = useDrawingStore.getState().drawings;
    expect(afterSecond.length).toBe(afterFirst.length);
  });
});
