import * as React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, fireEvent, screen } from "@testing-library/react";
import {
  computeEdgeStats,
  fromJournalEntries,
  fromStrategyTrades,
  simulateWhatIf,
  type NormalizedAnalyticsTrade,
} from "@/lib/edge-whatif-analytics";
import { parseTradingViewWatchlistText } from "@/lib/tv-watchlist-parser";
import { autoRepairMersadScript } from "@/lib/scripting/script-auto-repair";
import { parse as parseMersadScript } from "@/lib/scripting/mersadscript/parser";
import { check as checkMersadScript } from "@/lib/scripting/mersadscript/check";
import { buildAutoDrawingsFromAI } from "@/lib/ai/auto-draw";
import type { AIAnalysisPayload, AIZone } from "@/lib/ai/types";
import type { Drawing } from "@/lib/stores/drawing-store";
import { useDrawingStore } from "@/lib/stores/drawing-store";
import { useAIStore } from "@/lib/stores/ai-store";
import { LocaleProvider } from "@/lib/locale";
import { ToastProvider } from "@/lib/toast";
import { ChartProvider } from "@/lib/store";
import { ChartAIInspector } from "@/components/ai/ChartAIInspector";

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
const MIN_MS = 60_000;

function utcMs(y: number, m: number, d: number, h = 0, min = 0): number {
  return Date.UTC(y, m - 1, d, h, min);
}

describe("Phase D4 — Edge Stats & What-If Simulator", () => {
  it("returns maeMfe: null when trades lack real excursion fields (no fabricated values)", () => {
    const trades: NormalizedAnalyticsTrade[] = [
      { id: "1", pnl: 150, rMultiple: 1.5, openedAt: utcMs(2026, 1, 5, 9, 0), closedAt: utcMs(2026, 1, 5, 9, 45) },
      { id: "2", pnl: -100, rMultiple: -1, openedAt: utcMs(2026, 1, 5, 14, 0), closedAt: utcMs(2026, 1, 5, 14, 10) },
    ];
    const stats = computeEdgeStats(trades);
    expect(stats.maeMfe).toBeNull();
    expect(stats.totalTrades).toBe(2);
    expect(stats.hasRMultiples).toBe(true);
    expect(stats.dayHourMatrix).toHaveLength(7 * 24);
  });

  it("computes real MAE/MFE, capture ratio, 7x24 matrix, and all 5 hold-time buckets", () => {
    const base = utcMs(2026, 1, 5, 10, 0); // Monday 10:00 UTC
    const trades: NormalizedAnalyticsTrade[] = [
      { id: "b1", pnl: 100, rMultiple: 1.0, maeR: 0.4, mfeR: 2.0, openedAt: base, closedAt: base + 10 * MIN_MS }, // <15m
      { id: "b2", pnl: 200, rMultiple: 2.0, maeR: 0.2, mfeR: 2.5, openedAt: base, closedAt: base + 30 * MIN_MS }, // 15m–1h
      { id: "b3", pnl: -100, rMultiple: -1.0, openedAt: base + HOUR_MS, closedAt: base + 3 * HOUR_MS }, // 1h–4h
      { id: "b4", pnl: 50, rMultiple: 0.5, openedAt: base + 4 * HOUR_MS, closedAt: base + 12 * HOUR_MS }, // 4h–1d
      { id: "b5", pnl: 300, rMultiple: 3.0, openedAt: base, closedAt: base + 2 * DAY_MS }, // >1d
      { id: "bad", pnl: Number.NaN, openedAt: Number.NaN, closedAt: -1 },
    ];
    const stats = computeEdgeStats(trades);
    expect(stats.maeMfe).not.toBeNull();
    expect(stats.maeMfe!.sampleCount).toBe(2);
    expect(stats.maeMfe!.avgMaeR).toBeCloseTo(0.3, 5);
    expect(stats.maeMfe!.avgMfeR).toBeCloseTo(2.25, 5);
    expect(stats.maeMfe!.captureRatio).toBeCloseTo(3.0 / 4.5, 5);

    const byBucket = new Map(stats.holdTimeBuckets.map((b) => [b.bucket, b]));
    expect(byBucket.get("<15m")?.trades).toBe(1);
    expect(byBucket.get("15m–1h")?.trades).toBe(1);
    expect(byBucket.get("1h–4h")?.trades).toBe(1);
    expect(byBucket.get("4h–1d")?.trades).toBe(1);
    expect(byBucket.get(">1d")?.trades).toBe(1);

    // Monday = UTC day 1, 10:00 UTC => 3 trades (b1, b2, b5)
    const mon10 = stats.dayHourMatrix[1 * 24 + 10];
    expect(mon10.trades).toBe(3);
    expect(mon10.wins).toBe(3);
    expect(mon10.winRate).toBe(100);
    expect(mon10.netPnl).toBe(600);
  });

  it("guards simulateWhatIf against empty lists, startingEquity <= 0, and zero-variance runs", () => {
    const empty = simulateWhatIf([], { skipWeekdays: [1], removeWorstPct: 10 }, 10_000);
    expect(empty.baselineEquity).toEqual([10_000]);
    expect(empty.simulatedEquity).toEqual([10_000]);
    expect(empty.removedCount).toBe(0);
    expect(empty.deltaPnl).toBe(0);

    const trades: NormalizedAnalyticsTrade[] = [
      { id: "1", pnl: 0, openedAt: utcMs(2026, 1, 5, 9), closedAt: utcMs(2026, 1, 5, 10) },
      { id: "2", pnl: 0, openedAt: utcMs(2026, 1, 5, 11), closedAt: utcMs(2026, 1, 5, 12) },
    ];
    const zeroEq = simulateWhatIf(trades, {}, 0);
    expect(zeroEq.baselineEquity).toEqual([0]);
    expect(zeroEq.simulatedMaxDdPct).toBe(0);

    const zeroVar = simulateWhatIf(trades, { removeWorstPct: 20 }, 5_000);
    expect(zeroVar.baselineNetPnl).toBe(0);
    expect(zeroVar.simulatedMaxDdPct).toBe(0);
    expect(zeroVar.removedCount).toBe(0);
  });

  it("applies skipWeekdays, session, removeWorstPct, and dailyLossCapR filters accurately", () => {
    const trades: NormalizedAnalyticsTrade[] = [
      // Monday Asia (-1R, -$100)
      { id: "t1", pnl: -100, rMultiple: -1, openedAt: utcMs(2026, 1, 5, 3, 0), closedAt: utcMs(2026, 1, 5, 3, 30) },
      // Monday London (-1R, -$100) -> triggers -2R cap for Monday
      { id: "t2", pnl: -100, rMultiple: -1, openedAt: utcMs(2026, 1, 5, 9, 0), closedAt: utcMs(2026, 1, 5, 9, 30) },
      // Monday NY (-2R, -$200) -> should be skipped by dailyLossCapR=2
      { id: "t3", pnl: -200, rMultiple: -2, openedAt: utcMs(2026, 1, 5, 15, 0), closedAt: utcMs(2026, 1, 5, 15, 30) },
      // Tuesday NY (+3R, +$300)
      { id: "t4", pnl: 300, rMultiple: 3, openedAt: utcMs(2026, 1, 6, 15, 0), closedAt: utcMs(2026, 1, 6, 16, 0) },
      // Wednesday London (+1R, +$100)
      { id: "t5", pnl: 100, rMultiple: 1, openedAt: utcMs(2026, 1, 7, 10, 0), closedAt: utcMs(2026, 1, 7, 11, 0) },
    ];

    const byWeekday = simulateWhatIf(trades, { skipWeekdays: [1] }, 10_000);
    expect(byWeekday.removedCount).toBe(3);
    expect(byWeekday.simulatedNetPnl).toBe(400);
    expect(byWeekday.deltaPnl).toBe(400);

    const bySession = simulateWhatIf(trades, { session: "new_york" }, 10_000);
    expect(bySession.simulatedTrades).toBe(2);
    expect(bySession.simulatedNetPnl).toBe(100);

    const byCap = simulateWhatIf(trades, { dailyLossCapR: 2 }, 10_000);
    expect(byCap.removedCount).toBe(1);
    expect(byCap.simulatedNetPnl).toBe(200);

    const byWorst = simulateWhatIf(trades, { removeWorstPct: 20 }, 10_000);
    expect(byWorst.removedCount).toBe(1); // drops t3 (-$200)
    expect(byWorst.simulatedNetPnl).toBe(200);
  });

  it("adapts JournalTradeEntry and StrategyTrade arrays cleanly", () => {
    const j = fromJournalEntries([
      {
        id: "j1",
        source: "manual",
        symbol: "BTCUSDT",
        side: "buy",
        qty: 1,
        entryPrice: 100,
        exitPrice: 110,
        realizedPnl: 10,
        rMultiple: 1,
        openedAt: 1000,
        closedAt: 2000,
        setupTags: [],
        emotionTags: [],
        mistakeTags: [],
        notes: "",
      },
    ]);
    expect(j[0].pnl).toBe(10);
    expect(j[0].rMultiple).toBe(1);

    const s = fromStrategyTrades([
      {
        side: "sell",
        entryTime: 1000,
        entryPrice: 100,
        exitTime: 5000,
        exitPrice: 95,
        pnl: 50,
        pnlPct: 5,
      },
    ]);
    expect(s[0].pnl).toBe(50);
    expect(s[0].side).toBe("sell");
  });
});

describe("Phase D4 — TradingView .txt Watchlist Importer", () => {
  it("parses ###SECTION headers, strips .P and exchange prefixes, maps FX aliases, and deduplicates", () => {
    const raw = [
      "###CRYPTO MAJORS,BINANCE:BTCUSDT.P,BYBIT:BTCUSDT,BINANCE:ETHUSDT,CRYPTOCAP:BTC.D",
      "// ignore comment",
      "###STOCKS & FX",
      "NASDAQ:AAPL",
      "OANDA:XAUUSD",
      "FX:EURUSD",
      "FX_IDC:GBPUSD",
      "NASDAQ:AAPL",
      "BTCUSDT#SMC",
      "Symbol",
    ].join("\n");

    const parsed = parseTradingViewWatchlistText(raw);
    expect(parsed.sectionsCount).toBe(2);
    expect(parsed.items).toEqual([
      "=== CRYPTO MAJORS ===",
      "BTCUSDT",
      "ETHUSDT",
      "BTC.D",
      "=== STOCKS & FX ===",
      "AAPL",
      "XAUUSD",
      "EURUSD=X",
      "GBPUSD=X",
      "BTCUSDT#SMC",
    ]);
    expect(parsed.symbolsCount).toBe(8);
  });

  it("handles empty input gracefully", () => {
    expect(parseTradingViewWatchlistText("")).toEqual({
      items: [],
      sectionsCount: 0,
      symbolsCount: 0,
    });
  });
});

describe("Phase D4 — MersadScript Auto-Repair (Native Syntax Verified)", () => {
  it("preserves valid := reassignments and repairs Pine/JS leftovers cleanly", () => {
    const broken = [
      "// Pine header missing",
      'let url = "https://example.com/a//b; && ||"',
      "var count = 0;",
      "const fast = 9;",
      "let x = close;",
      "let x = high;",
      "keep state = 0",
      "state := state + 1",
      "if close > open && high > low || volume > 0 then",
      "  let localVal = 1",
      "else",
      "  let localVal = 2",
      "end",
      'draw close name "Bad" as Anchor color blue',
      'draw (close - open) name "Hist" as hist color green',
      "let avgVal = ema(close, fast",
    ].join("\n");

    const res = autoRepairMersadScript(
      broken,
      '[no_header] line 1, col 1: missing header\n[redefined] line 6, col 1: "x" is already defined',
      "mersadscript"
    );

    expect(res.changed).toBe(true);
    expect(res.repairedCode.startsWith('indicator "Untitled" overlay')).toBe(true);
    // // comment -> # comment, while URL/string content untouched
    expect(res.repairedCode).toContain("# Pine header missing");
    expect(res.repairedCode).toContain('let url = "https://example.com/a//b; && ||"');
    // var -> keep, const -> let
    expect(res.repairedCode).toContain("keep count = 0");
    expect(res.repairedCode).toContain("let fast = 9");
    // Redefined let x -> x := (MUST NOT become x =!)
    expect(res.repairedCode).toContain("x := high");
    // Pre-existing valid := MUST be preserved verbatim
    expect(res.repairedCode).toContain("state := state + 1");
    // Logical operators converted outside strings
    expect(res.repairedCode).toContain("if close > open and high > low or volume > 0 then");
    // Sibling if/else locals stay `let` (not falsely turned into :=)
    expect(res.repairedCode).toContain("  let localVal = 1");
    expect(res.repairedCode).toContain("  let localVal = 2");
    // Invalid draw styles normalized
    expect(res.repairedCode).toContain('draw close name "Bad" as line color blue');
    expect(res.repairedCode).toContain('draw (close - open) name "Hist" as columns color green');
    // Unclosed paren balanced
    expect(res.repairedCode).toContain("let avgVal = ema(close, fast)");

    // Real parser + checker must accept the repaired script with ZERO errors!
    const ast = parseMersadScript(res.repairedCode);
    const diags = checkMersadScript(ast);
    expect(diags).toEqual([]);
  });

  it("never mutates Pro JS (js_wasm) code", () => {
    const js = `// JS comment\nconst x = 1;\nif (a && b || c) { return x; }`;
    const res = autoRepairMersadScript(js, "SyntaxError", "js_wasm");
    expect(res.changed).toBe(false);
    expect(res.skippedReason).toBe("js_mode");
    expect(res.repairedCode).toBe(js);
    expect(res.fixesApplied).toEqual([]);
  });
});

describe("Phase D4 — 1-Click AI Auto-Draw", () => {
  const sampleZones: AIZone[] = [
    {
      type: "SR",
      label: "Resistance 100",
      price_high: 101,
      price_low: 99,
      time_start: 1_700_000_000_000,
      time_end: 1_700_010_000_000,
      color: "#ef4444",
    },
    {
      type: "OB",
      label: "Bullish OB",
      price_high: 92,
      price_low: 90,
      time_start: 1_700_000_000_000,
      time_end: 1_700_010_000_000,
      color: "#22c55e",
    },
  ];

  const samplePayload: AIAnalysisPayload = {
    id: "ai-1",
    symbol: "BTCUSDT",
    timeframe: "1h",
    school: "confluence",
    bias: "bullish",
    confidence: 78,
    summaryAr: "ملخص",
    summaryEn: "Summary",
    zones: sampleZones,
    primaryWave: {
      id: "ew-1",
      pattern: "impulse",
      direction: "bullish",
      degree: "Minor",
      activeWave: "Wave 3",
      confidence: 80,
      invalidationPrice: 88,
      targetZone: { low: 108, high: 112, label: "Target" },
      points: [],
      projectedPoints: [],
      channel: {
        baseStart: { timestamp: 1_700_000_000_000, price: 90 },
        baseEnd: { timestamp: 1_700_020_000_000, price: 98 },
        parallelStart: { timestamp: 1_700_005_000_000, price: 95 },
        parallelEnd: { timestamp: 1_700_025_000_000, price: 103 },
        label: "Wave Channel",
      },
      cardinalRules: [],
      guidelines: [],
      summaryEn: "",
      summaryAr: "",
    },
    alternateWave: null,
    structureBreaks: [
      {
        id: "brk-1",
        kind: "BOS",
        direction: "bullish",
        price: 97,
        fromTime: 1_700_000_000_000,
        toTime: 1_700_015_000_000,
      },
    ],
    chartPatterns: [
      {
        id: "pat-1",
        name: "Ascending Triangle",
        nameAr: "مثلث صاعد",
        bias: "bullish",
        confidence: 72,
        targetPrice: 110,
        necklinePrice: 100,
        upperTrendline: [
          { timestamp: 1_700_000_000_000, price: 100 },
          { timestamp: 1_700_018_000_000, price: 100 },
        ],
      },
    ],
    fibLevels: [],
    tradeSetup: null,
    invalidationPrice: 88,
    keyLevels: [Number.NaN, 105],
    source: "local",
    createdAt: new Date().toISOString(),
  };

  beforeEach(() => {
    useDrawingStore.setState({ drawings: [] });
  });

  it("converts AI S/R, zones, trendlines, and channels into deduplicated editable drawings", () => {
    const first = buildAutoDrawingsFromAI(samplePayload, sampleZones, [], "BTCUSDT");
    expect(first.length).toBeGreaterThanOrEqual(5);
    expect(first.some((d) => d.tool === "horizontal-line" && d.label === "Resistance 100")).toBe(true);
    expect(first.some((d) => d.tool === "rectangle" && d.label === "Bullish OB")).toBe(true);
    expect(first.some((d) => d.tool === "trendline" && d.label === "BOS")).toBe(true);
    expect(first.some((d) => d.tool === "trendline" && d.label === "Ascending Triangle Upper")).toBe(true);
    expect(first.some((d) => d.tool === "parallel-channel" && d.label === "Wave Channel")).toBe(true);
    expect(first.every((d) => d.source === "ai-promoted" && d.visible === true)).toBe(true);

    // Second pass with existing drawings must return ZERO duplicates
    const existing: Drawing[] = first.map((d, idx) => ({ ...d, id: `d-${idx}` }));
    const second = buildAutoDrawingsFromAI(samplePayload, sampleZones, existing, "BTCUSDT");
    expect(second).toEqual([]);
  });

  it("exposes data-testid='ai-auto-draw-btn' in ChartAIInspector and deduplicates repeated clicks", () => {
    const addSpy = vi.spyOn(useDrawingStore.getState(), "addDrawing");
    const wrapper = React.createElement(
      LocaleProvider,
      null,
      React.createElement(
        ToastProvider,
        null,
        React.createElement(
          ChartProvider,
          null,
          React.createElement(ChartAIInspector, { embedded: true })
        )
      )
    );

    // Seed AI state inside store before rendering inspector
    useAIStore.getState().applyAIAnalysisPayload(samplePayload);

    render(wrapper);
    const btn = screen.getByTestId("ai-auto-draw-btn");
    expect(btn).toBeTruthy();

    fireEvent.click(btn);
    const countAfterFirst = useDrawingStore.getState().drawings.length;
    expect(countAfterFirst).toBeGreaterThanOrEqual(5);

    // Second click must NOT add duplicates
    fireEvent.click(btn);
    expect(useDrawingStore.getState().drawings.length).toBe(countAfterFirst);
    addSpy.mockRestore();
  });
});
