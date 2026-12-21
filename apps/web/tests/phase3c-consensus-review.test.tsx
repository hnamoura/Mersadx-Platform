import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import * as React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { LocaleProvider } from "@/lib/locale";
import { ToastProvider } from "@/lib/toast";
import { ChartProvider, useChartStore, type Drawing } from "@/lib/store";
import { useDrawingStore } from "@/lib/stores/drawing-store";
import {
  CONSENSUS_SCHOOLS,
  runMultiSchoolConsensus,
} from "@/lib/ai/consensus-engine";
import {
  extractSetupCandidates,
  reviewTradeSetup,
} from "@/lib/ai/setup-review-engine";
import { evaluateAIHistoryOutcomes } from "@/lib/ai/outcome-tracker";
import { detectElliottWaves, type SimpleBar } from "@/lib/ai/elliott-engine";
import { analyzeChartLocally } from "@/lib/ai/structural-engine";
import { ChartAIInspector } from "@/components/ai/ChartAIInspector";
import type { AIAnalysis } from "@/lib/supabase";
import type { LiveMacroEvent } from "@/lib/market-data";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/chart",
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/lib/market-data", async () => {
  const actual = await vi.importActual<typeof import("@/lib/market-data")>(
    "@/lib/market-data"
  );
  return {
    ...actual,
    fetchUnifiedKlines: vi.fn().mockResolvedValue({
      klines: [],
      source: "mock",
      delayed: false,
      supportsWs: false,
    }),
    fetchMarketCalendar: vi.fn().mockResolvedValue([]),
  };
});

function buildBarsFromAnchors(
  anchors: Array<{ idx: number; price: number }>
): SimpleBar[] {
  const out: SimpleBar[] = [];
  const baseTs = 1_733_000_000_000;
  for (let s = 0; s < anchors.length - 1; s++) {
    const a = anchors[s];
    const b = anchors[s + 1];
    const span = Math.max(1, b.idx - a.idx);
    for (let k = 0; k < span; k++) {
      const i = a.idx + k;
      const t = k / span;
      const close = a.price + (b.price - a.price) * t;
      const prev = out.length > 0 ? out[out.length - 1].close : close;
      out.push({
        timestamp: baseTs + i * 3_600_000,
        open: prev,
        high: Math.max(prev, close) + 0.5,
        low: Math.min(prev, close) - 0.5,
        close,
        volume: 1200 + (i % 7) * 200,
      });
    }
  }
  const last = anchors[anchors.length - 1];
  const prevClose = out.length > 0 ? out[out.length - 1].close : last.price;
  out.push({
    timestamp: baseTs + last.idx * 3_600_000,
    open: prevClose,
    high: Math.max(prevClose, last.price) + 0.5,
    low: Math.min(prevClose, last.price) - 0.5,
    close: last.price,
    volume: 1500,
  });
  return out;
}

describe("Phase 3C — Consensus Scorecard, Setup Review, Outcome Tracker & UX Polish", () => {
  beforeEach(() => {
    useDrawingStore.getState().resetDrawings();
  });
  it("runs all 15 schools locally in <100ms and surfaces opposing-school conflicts", () => {
    const bars = buildBarsFromAnchors([
      { idx: 0, price: 100 },
      { idx: 18, price: 130 },
      { idx: 32, price: 112 },
      { idx: 56, price: 156 },
      { idx: 70, price: 138 },
      { idx: 92, price: 168 },
      { idx: 112, price: 142 },
      { idx: 130, price: 152 },
    ]);

    const report = runMultiSchoolConsensus(bars, "BTCUSDT", "1h");
    expect(report.votes).toHaveLength(15);
    expect(report.votes.map((v) => v.school).sort()).toEqual([...CONSENSUS_SCHOOLS].sort());
    expect(report.elapsedMs).toBeLessThan(100);
    expect(
      report.bullishCount + report.bearishCount + report.neutralCount
    ).toBe(15);
    expect(
      report.bullishWeightPct +
        report.bearishWeightPct +
        report.neutralWeightPct
    ).toBe(100);
    expect(["bullish", "bearish", "neutral"]).toContain(report.overallBias);

    // Filtered school subset
    const subset = runMultiSchoolConsensus(bars, "BTCUSDT", "1h", [
      "elliott",
      "smc",
      "harmonic",
    ]);
    expect(subset.votes).toHaveLength(3);
  });

  it("extracts setups from drawings & paper orders and grades A–F with 1xATR, EQH/EQL & calendar checks", () => {
    // Build bars with clear Equal Lows (EQL) around 100.0
    const bars = buildBarsFromAnchors([
      { idx: 0, price: 120 },
      { idx: 12, price: 100 },
      { idx: 24, price: 118 },
      { idx: 36, price: 100.1 },
      { idx: 48, price: 126 },
      { idx: 60, price: 112 },
      { idx: 72, price: 128 },
    ]);
    const ts = bars[bars.length - 1].timestamp;

    const drawings: Drawing[] = [
      {
        id: "draw-ls-1",
        tool: "long-short",
        symbol: "BTCUSDT",
        points: [
          { timestamp: ts - 3_600_000, value: 112 }, // entry
          { timestamp: ts, value: 116 }, // tp1 (tiny R:R)
          { timestamp: ts, value: 111.5 }, // SL right inside 1xATR noise!
        ],
        color: "#22c55e",
        visible: true,
      },
    ];

    const candidates = extractSetupCandidates({
      symbol: "BTCUSDT",
      drawings,
      paperOrders: [],
      bars,
    });
    expect(candidates.length).toBeGreaterThanOrEqual(1);

    // 1. Tight SL inside 1xATR noise -> penalized & warned
    const noisyReview = reviewTradeSetup({
      candidate: candidates[0],
      bars,
      symbol: "BTCUSDT",
      timeframe: "1h",
    });
    expect(["A", "B", "C", "D", "F"]).toContain(noisyReview.grade);
    expect(noisyReview.slAtrMultiple).toBeLessThan(1.0);
    const rrCheck = noisyReview.checks.find((c) => c.id === "rr-sl-safety");
    expect(rrCheck?.detailEn).toContain("1×ATR");
    const skippedCal = noisyReview.checks.find((c) => c.id === "calendar-risk");
    expect(skippedCal?.status).toBe("skipped");

    // 2. SL placed directly on EQL liquidity pool @ 100.0 + upcoming High-Impact calendar risk
    const nowMs = Date.now();
    const events: LiveMacroEvent[] = [
      {
        id: "ev-cpi",
        currency: "USD",
        titleEn: "US CPI YoY",
        titleAr: "مؤشر أسعار المستهلكين الأمريكي",
        impact: "high",
        dateMs: nowMs + 2 * 3_600_000,
      },
    ];
    const poolReview = reviewTradeSetup({
      candidate: {
        id: "pool-test",
        source: "drawing-long-short",
        label: "Long at pullback",
        direction: "long",
        entry: 112,
        stopLoss: 100.05,
        tp1: 136,
      },
      bars,
      symbol: "BTCUSDT",
      timeframe: "1h",
      calendarEvents: events,
      nowMs,
    });
    const poolSafety = poolReview.checks.find((c) => c.id === "rr-sl-safety");
    expect(poolSafety?.detailEn).toContain("EQL");
    const calCheck = poolReview.checks.find((c) => c.id === "calendar-risk");
    expect(calCheck?.status).toBe("warn");
    expect(calCheck?.detailEn).toContain("US CPI YoY");
    expect(poolReview.checklistAr.length).toBeGreaterThan(0);
  });

  it("auto-grades saved ai_analyses history rows (Hit TP1, Hit TP2, Invalidated, Pending) with per-school stats", () => {
    const baseTs = 1_734_000_000_000;
    const futureBars: SimpleBar[] = [
      { timestamp: baseTs + 3_600_000, open: 100, high: 104, low: 99, close: 103 },
      { timestamp: baseTs + 7_200_000, open: 103, high: 112, low: 102, close: 111 }, // hits TP1 (106) & TP2 (110)
      { timestamp: baseTs + 10_800_000, open: 111, high: 113, low: 109, close: 110 },
    ];

    const history: AIAnalysis[] = [
      {
        id: "h1",
        user_id: "u1",
        symbol: "BTCUSDT",
        timeframe: "4h",
        school: "harmonic",
        summary_ar: null,
        summary_en: "Bullish Crab",
        created_at: new Date(baseTs).toISOString(),
        zones_json: {
          bias: "bullish",
          tradeSetup: { direction: "long", entry: 100, stopLoss: 96, tp1: 106, tp2: 110 },
        },
      },
      {
        id: "h2",
        user_id: "u1",
        symbol: "BTCUSDT",
        timeframe: "4h",
        school: "harmonic",
        summary_ar: null,
        summary_en: "Bearish Bat",
        created_at: new Date(baseTs).toISOString(),
        zones_json: {
          bias: "bearish",
          tradeSetup: { direction: "short", entry: 100, stopLoss: 103, tp1: 94, tp2: 90 },
        },
      },
      {
        id: "h3",
        user_id: "u1",
        symbol: "ETHUSDT",
        timeframe: "1h",
        school: "elliott",
        summary_ar: null,
        summary_en: "Pending Wave",
        created_at: new Date(baseTs).toISOString(),
        zones_json: {
          bias: "bullish",
          tradeSetup: { direction: "long", entry: 2000, stopLoss: 1950, tp1: 2100, tp2: 2200 },
        },
      },
    ];

    const summary = evaluateAIHistoryOutcomes(history, { BTCUSDT: futureBars });
    expect(summary.outcomes.find((o) => o.id === "h1")?.status).toBe("Hit TP2");
    expect(summary.outcomes.find((o) => o.id === "h2")?.status).toBe("Invalidated");
    expect(summary.outcomes.find((o) => o.id === "h3")?.status).toBe("Pending");
    expect(summary.resolvedCount).toBe(2);
    expect(summary.overallHitRatePct).toBe(50);

    const harmStat = summary.bySchoolTimeframe.find(
      (s) => s.school === "harmonic" && s.timeframe === "4h"
    );
    expect(harmStat?.hitRatePct).toBe(50);
    expect(harmStat?.hitTp2).toBe(1);
    expect(harmStat?.invalidated).toBe(1);
  });

  it("computes multi-degree Elliott Wave sub-waves and parallel trend channel", () => {
    const bars = buildBarsFromAnchors([
      { idx: 0, price: 100 },
      { idx: 18, price: 120 },
      { idx: 30, price: 108 },
      { idx: 58, price: 152 },
      { idx: 72, price: 136 },
      { idx: 92, price: 170 },
    ]);
    const { primary } = detectElliottWaves(bars, "BTCUSDT");
    expect(primary).not.toBeNull();
    expect(primary!.channel).not.toBeNull();
    expect(Array.isArray(primary!.subWaves)).toBe(true);
  });

  it("renders Consensus Scorecard, Review My Setup, Visible/Custom range & Promote All Overlays in ChartAIInspector", () => {
    const bars = buildBarsFromAnchors([
      { idx: 0, price: 100 },
      { idx: 16, price: 125 },
      { idx: 28, price: 110 },
      { idx: 52, price: 148 },
      { idx: 66, price: 130 },
      { idx: 88, price: 162 },
    ]);
    const payload = analyzeChartLocally(bars, "confluence", "BTCUSDT", "1h");

    const qc = new QueryClient();
    let latestDrawingsCount = 0;
    const regionSpy = vi.fn();

    function Harness() {
      const store = useChartStore();
      latestDrawingsCount = store.drawings.length;
      React.useEffect(() => {
        store.setAIAnalysisPayload(payload);
        store.addDrawing({
          id: "test-ls",
          tool: "long-short",
          symbol: "BTCUSDT",
          points: [
            { timestamp: bars[70].timestamp, value: 140 },
            { timestamp: bars[88].timestamp, value: 165 },
            { timestamp: bars[88].timestamp, value: 132 },
          ],
          color: "#22c55e",
          visible: true,
          label: "My Long Setup",
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, []);
      return (
        <ChartAIInspector
          embedded
          bars={bars}
          aiBarsLimit={120}
          onChangeBarsLimit={vi.fn()}
          aiRegionMode="bars"
          onChangeRegionMode={regionSpy}
          customBarRange={{ startIdx: 10, endIdx: 80 }}
          onChangeCustomBarRange={vi.fn()}
          totalAvailableBars={bars.length}
          onRunLocalScan={vi.fn()}
        />
      );
    }

    render(
      <QueryClientProvider client={qc}>
        <LocaleProvider>
          <ToastProvider>
            <ChartProvider>
              <Harness />
            </ChartProvider>
          </ToastProvider>
        </LocaleProvider>
      </QueryClientProvider>
    );

    expect(screen.getByTestId("consensus-scorecard-card")).toBeTruthy();
    expect(screen.getByTestId("setup-review-card")).toBeTruthy();

    // Grade the drawn setup A-F
    fireEvent.click(screen.getByRole("button", { name: /Grade Setup|قيّم الصفقة/i }));
    const gradeEl = screen.getByTestId("setup-review-grade");
    expect(["A", "B", "C", "D", "F"]).toContain(gradeEl.textContent?.trim());

    // Switch to Visible range mode
    fireEvent.click(screen.getByRole("button", { name: /Visible|المرئي/i }));
    expect(regionSpy).toHaveBeenCalledWith("visible");

    // Save all active AI overlays as editable user drawings
    const before = latestDrawingsCount;
    fireEvent.click(screen.getByRole("button", { name: /Save as Drawings|حفظ كرسومات/i }));
    expect(latestDrawingsCount).toBeGreaterThan(before);
  });
});
