import { describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import fs from "node:fs";
import path from "node:path";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { LocaleProvider } from "@/lib/locale";
import { ToastProvider } from "@/lib/toast";
import { ChartProvider, useChartStore } from "@/lib/store";
import { detectHarmonicPatterns, type HarmonicDetectionOptions } from "@/lib/ai/harmonic-engine";
import { analyzeChartLocally, answerLocalQuestion } from "@/lib/ai/structural-engine";
import { getDefaultLayersForSchool } from "@/lib/ai/types";
import type { SimpleBar } from "@/lib/ai/elliott-engine";
import { ChartAIInspector } from "@/components/ai/ChartAIInspector";
import { TopBar } from "@/components/layout/shell";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/chart",
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/lib/market-data", async () => {
  const actual = await vi.importActual<typeof import("@/lib/market-data")>("@/lib/market-data");
  return {
    ...actual,
    fetchUnifiedKlines: vi.fn().mockResolvedValue({ klines: [], source: "mock", delayed: false, supportsWs: false }),
    fetchMarketQuotes: vi.fn().mockResolvedValue([]),
  };
});

/**
 * Build deterministic OHLC bars interpolating between swing anchors so ZigZag
 * pivot extraction recovers exact turning points.
 */
function buildBarsFromAnchors(
  anchors: Array<{ idx: number; price: number }>,
  options?: { addReversalHammerAtLast?: boolean }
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
      const isAnchor = k === 0;
      const wick = isAnchor ? 0.02 : 0.12;
      out.push({
        timestamp: baseTs + i * 3_600_000,
        open: prev,
        high: Math.max(prev, close) + wick,
        low: Math.min(prev, close) - wick,
        close,
        volume: 1000 + i * 10,
      });
    }
  }
  const last = anchors[anchors.length - 1];
  const prevClose = out.length > 0 ? out[out.length - 1].close : last.price;
  if (options?.addReversalHammerAtLast) {
    // Bullish Hammer / reversal candle at D
    out.push({
      timestamp: baseTs + last.idx * 3_600_000,
      open: last.price + 0.9,
      high: last.price + 1.1,
      low: last.price,
      close: last.price + 1.05,
      volume: 2500,
    });
  } else {
    out.push({
      timestamp: baseTs + last.idx * 3_600_000,
      open: prevClose,
      high: Math.max(prevClose, last.price) + 0.02,
      low: Math.min(prevClose, last.price) - 0.02,
      close: last.price,
      volume: 1800,
    });
  }
  return out;
}

describe("Phase 3A — Automatic Harmonic Analysis Engine, UI & Overlays", () => {
  it("detects completed bullish & bearish harmonic patterns across all 11 supported patterns", () => {
    const cases: Array<{
      label: string;
      expectedPattern: string;
      expectedDir: "bullish" | "bearish";
      anchors: Array<{ idx: number; price: number }>;
      opts?: HarmonicDetectionOptions;
    }> = [
      {
        label: "Bullish Gartley",
        expectedPattern: "Gartley",
        expectedDir: "bullish",
        // X=100, A=200 (XA=100), B=138.2 (0.618), C=176.4 (0.618 AB), D=121.4 (0.786 XA, CD/BC=1.44)
        anchors: [
          { idx: 0, price: 100 },
          { idx: 14, price: 200 },
          { idx: 26, price: 138.2 },
          { idx: 36, price: 176.4 },
          { idx: 48, price: 121.4 },
          { idx: 54, price: 136 },
        ],
      },
      {
        label: "Bearish Bat",
        expectedPattern: "Bat",
        expectedDir: "bearish",
        // X=200, A=100 (XA=100), B=144 (0.44), C=117 (0.614), D=188.6 (0.886 XA, CD/BC=2.65)
        anchors: [
          { idx: 0, price: 200 },
          { idx: 14, price: 100 },
          { idx: 26, price: 144 },
          { idx: 36, price: 117 },
          { idx: 48, price: 188.6 },
          { idx: 54, price: 172 },
        ],
      },
      {
        label: "Bullish Alt Bat",
        expectedPattern: "Alt Bat",
        expectedDir: "bullish",
        // X=100, A=200, B=161.8 (0.382), C=185.4 (0.618 AB), D=87 (1.13 XA, CD/BC=4.17 -> check CD/BC=3.4 -> C=190.8 -> BC=29, CD=103.8 -> 3.58)
        anchors: [
          { idx: 0, price: 100 },
          { idx: 14, price: 200 },
          { idx: 26, price: 161.8 },
          { idx: 36, price: 190.8 },
          { idx: 48, price: 87 },
          { idx: 54, price: 105 },
        ],
      },
      {
        label: "Bullish Butterfly",
        expectedPattern: "Butterfly",
        expectedDir: "bullish",
        // X=100, A=200, B=121.4 (0.786), C=170 (0.618), D=72.8 (1.272 XA, CD/BC=2.0)
        anchors: [
          { idx: 0, price: 100 },
          { idx: 14, price: 200 },
          { idx: 26, price: 121.4 },
          { idx: 36, price: 170 },
          { idx: 48, price: 72.8 },
          { idx: 54, price: 95 },
        ],
      },
      {
        label: "Bullish Crab",
        expectedPattern: "Crab",
        expectedDir: "bullish",
        // X=100, A=200, B=150 (0.50), C=180.9 (0.618 AB), D=38.2 (1.618 XA, CD/BC=4.6 -> C=188 -> BC=38, CD=149.8 -> 3.94? Make C=194 -> BC=44 -> CD=155.8/44=3.54!)
        anchors: [
          { idx: 0, price: 100 },
          { idx: 14, price: 200 },
          { idx: 26, price: 150 },
          { idx: 36, price: 194 },
          { idx: 48, price: 38.2 },
          { idx: 54, price: 65 },
        ],
      },
      {
        label: "Bullish Deep Crab",
        expectedPattern: "Deep Crab",
        expectedDir: "bullish",
        // X=100, A=200, B=111.4 (0.886), C=170 (0.66), D=38.2 (1.618 XA, CD/BC=2.25)
        anchors: [
          { idx: 0, price: 100 },
          { idx: 14, price: 200 },
          { idx: 26, price: 111.4 },
          { idx: 36, price: 170 },
          { idx: 48, price: 38.2 },
          { idx: 54, price: 65 },
        ],
      },
      {
        label: "Bullish Cypher",
        expectedPattern: "Cypher",
        expectedDir: "bullish",
        // X=100, A=200, B=150 (0.50), C=230 (XC/XA=1.30), D=127.8 (CD/XC=0.786 -> 230 - 0.786*130 = 127.8)
        anchors: [
          { idx: 0, price: 100 },
          { idx: 14, price: 200 },
          { idx: 26, price: 150 },
          { idx: 36, price: 230 },
          { idx: 48, price: 127.8 },
          { idx: 54, price: 148 },
        ],
      },
      {
        label: "Bullish Shark",
        expectedPattern: "Shark",
        expectedDir: "bullish",
        // X=100, A=200, B=150 (0.50), C=219 (BC=69, BC/AB=1.38), D=95 (CD=124, CD/BC=1.797, AD/XA=1.05)
        anchors: [
          { idx: 0, price: 100 },
          { idx: 14, price: 200 },
          { idx: 26, price: 150 },
          { idx: 36, price: 219 },
          { idx: 48, price: 95 },
          { idx: 54, price: 120 },
        ],
      },
      {
        label: "Bullish 5-0",
        expectedPattern: "5-0",
        expectedDir: "bullish",
        // X=100, A=150 (XA=50), B=80 (AB=70, AB/XA=1.40), C=213 (BC=133, BC/AB=1.90), D=146.5 (CD/BC=0.50)
        anchors: [
          { idx: 0, price: 100 },
          { idx: 14, price: 150 },
          { idx: 26, price: 80 },
          { idx: 38, price: 213 },
          { idx: 50, price: 146.5 },
          { idx: 56, price: 165 },
        ],
      },
      {
        label: "Bullish AB=CD",
        expectedPattern: "AB=CD",
        expectedDir: "bullish",
        // A=200, B=100 (AB=100), C=161.8 (0.618), D=61.8 (CD=100 -> CD/AB=1.0, CD/BC=1.618)
        anchors: [
          { idx: 0, price: 200 },
          { idx: 14, price: 100 },
          { idx: 26, price: 161.8 },
          { idx: 40, price: 61.8 },
          { idx: 48, price: 86 },
        ],
      },
      {
        label: "Bullish 3-Drives",
        expectedPattern: "3-Drives",
        expectedDir: "bullish",
        // 0=200, 1=150 (50), A=180.9 (R1=0.618), 2=141.6 (D2=1.272*30.9=39.3), B=165.9 (R2=0.618), 3=135 (D3=1.272*24.3=30.9)
        anchors: [
          { idx: 0, price: 200 },
          { idx: 10, price: 150 },
          { idx: 18, price: 180.9 },
          { idx: 28, price: 141.6 },
          { idx: 36, price: 165.9 },
          { idx: 46, price: 135 },
          { idx: 52, price: 149 },
        ],
      },
    ];

    for (const c of cases) {
      const bars = buildBarsFromAnchors(c.anchors);
      const res = detectHarmonicPatterns(bars, "BTCUSDT", c.opts);
      const matched = res.patterns.find(
        (p) => p.pattern === c.expectedPattern && p.direction === c.expectedDir && p.status === "completed"
      );
      expect(matched, `Expected ${c.label} to be detected`).toBeTruthy();
      expect(matched!.accuracyScore).toBeGreaterThanOrEqual(55);
      expect(matched!.accuracyScore).toBeLessThanOrEqual(100);
      expect(matched!.ratios.every((r) => r.passed)).toBe(true);
      expect(matched!.prz.low).toBeLessThanOrEqual(matched!.prz.high);
      expect(matched!.tp1).toBeGreaterThan(0);
      expect(matched!.tp2).toBeGreaterThan(0);
      expect(matched!.invalidationPrice).toBeGreaterThan(0);
    }
  });

  it("detects forming (emerging) harmonic patterns with D-zone target before completion", () => {
    // Bullish Gartley X-A-B-C with price descending from C toward PRZ (~121.4)
    const bars = buildBarsFromAnchors([
      { idx: 0, price: 100 },
      { idx: 14, price: 200 },
      { idx: 26, price: 138.2 },
      { idx: 38, price: 176.4 },
      { idx: 44, price: 152 },
    ]);
    const res = detectHarmonicPatterns(bars, "ETHUSDT");
    const forming = res.patterns.find(
      (p) => p.pattern === "Gartley" && p.direction === "bullish" && p.status === "forming"
    );
    expect(forming).toBeTruthy();
    expect(forming!.direction).toBe("bullish");
    expect(forming!.formingDTarget).toBeTruthy();
    expect(forming!.points[forming!.points.length - 1].projected).toBe(true);
    expect(forming!.formingDTarget!.projectedPrice).toBeGreaterThan(110);
    expect(forming!.formingDTarget!.projectedPrice).toBeLessThan(135);
  });

  it("enforces configurable Fibonacci tolerance and rejects post-D invalidated patterns", () => {
    // Slightly off-ratio Gartley (AB/XA = 0.515, outside [0.55..0.68] unless tolerance >= 0.04)
    const offBars = buildBarsFromAnchors([
      { idx: 0, price: 100 },
      { idx: 14, price: 200 },
      { idx: 26, price: 148.5 }, // 0.515 XA
      { idx: 36, price: 189 },   // BC/AB = 0.786
      { idx: 48, price: 121.4 }, // AD/XA = 0.786, CD/BC = 1.669 (within 1.618 + 0.08)
      { idx: 54, price: 135 },
    ]);
    const strictRes = detectHarmonicPatterns(offBars, "BTCUSDT", { tolerance: 0.01, includeForming: false });
    expect(strictRes.patterns.some((p) => p.pattern === "Gartley")).toBe(false);

    const looseRes = detectHarmonicPatterns(offBars, "BTCUSDT", { tolerance: 0.08, includeForming: false });
    expect(looseRes.patterns.some((p) => p.pattern === "Gartley")).toBe(true);

    // Invalidated Gartley: price crashes well below X (100) after D
    const invalidatedBars = buildBarsFromAnchors([
      { idx: 0, price: 100 },
      { idx: 14, price: 200 },
      { idx: 26, price: 138.2 },
      { idx: 36, price: 176.4 },
      { idx: 48, price: 121.4 },
      { idx: 56, price: 82 },
    ]);
    const invRes = detectHarmonicPatterns(invalidatedBars, "BTCUSDT", { includeForming: false });
    expect(invRes.patterns.some((p) => p.pattern === "Gartley")).toBe(false);
  });

  it("checks RSI divergence, MACD divergence, and reversal candlestick confirmation at point D", () => {
    const bars = buildBarsFromAnchors(
      [
        { idx: 0, price: 100 },
        { idx: 14, price: 200 },
        { idx: 26, price: 138.2 },
        { idx: 36, price: 176.4 },
        { idx: 48, price: 121.4 },
      ],
      { addReversalHammerAtLast: true }
    );
    const res = detectHarmonicPatterns(bars, "BTCUSDT");
    const gartley = res.patterns.find((p) => p.pattern === "Gartley" && p.status === "completed");
    expect(gartley).toBeTruthy();
    expect(typeof gartley!.confirmation.rsiDivergence).toBe("boolean");
    expect(typeof gartley!.confirmation.macdDivergence).toBe("boolean");
    expect(gartley!.confirmation.reversalCandle).toBeTruthy();
  });

  it("wires harmonic school cleanly into structural-engine, layer defaults, and local Q&A", () => {
    const layers = getDefaultLayersForSchool("harmonic");
    expect(layers).toEqual({
      waves: false,
      harmonics: true,
      zones: false,
      fib: false,
      structure: false,
      setup: false,
      invalidation: true,
    });

    const bars = buildBarsFromAnchors([
      { idx: 0, price: 100 },
      { idx: 14, price: 200 },
      { idx: 26, price: 138.2 },
      { idx: 36, price: 176.4 },
      { idx: 48, price: 121.4 },
      { idx: 54, price: 136 },
    ]);
    const analysis = analyzeChartLocally(bars, "harmonic", "BTCUSDT", "1h");
    expect(analysis.school).toBe("harmonic");
    expect(analysis.primaryHarmonic).toBeTruthy();
    expect(analysis.primaryHarmonic!.pattern).toBe("Gartley");
    expect(analysis.zones).toHaveLength(0);
    expect(analysis.structureBreaks).toHaveLength(0);
    expect(analysis.fibLevels).toHaveLength(0);
    expect(analysis.tradeSetup).toBeTruthy();

    const przAnswer = answerLocalQuestion("Where is the PRZ?", analysis, bars, "en");
    expect(przAnswer).toContain("Gartley");
    expect(przAnswer).toContain("PRZ");
    expect(przAnswer).toContain("0.382 AD");
  });

  it("renders Harmonic school in TopBar & ChartAIInspector with HarmonicPatternCard and drawing promotion", () => {
    const bars = buildBarsFromAnchors([
      { idx: 0, price: 100 },
      { idx: 14, price: 200 },
      { idx: 26, price: 138.2 },
      { idx: 36, price: 176.4 },
      { idx: 48, price: 121.4 },
      { idx: 54, price: 136 },
    ]);
    const harmonicPayload = analyzeChartLocally(bars, "harmonic", "BTCUSDT", "1h");

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    function Harness() {
      return (
        <QueryClientProvider client={queryClient}>
          <LocaleProvider defaultLocale="en">
            <ToastProvider>
              <ChartProvider>
                <HarnessInner />
              </ChartProvider>
            </ToastProvider>
          </LocaleProvider>
        </QueryClientProvider>
      );
    }

    function HarnessInner() {
      const { setAIAnalysisPayload, drawings, aiSchool } = useChartStore();
      return (
        <div>
          <TopBar />
          <button data-testid="load-harmonic" onClick={() => setAIAnalysisPayload(harmonicPayload)} />
          <ChartAIInspector
            embedded
            bars={bars}
            onRunLocalScan={() => setAIAnalysisPayload(harmonicPayload)}
          />
          <span data-testid="drawings-count">{drawings.length}</span>
          <span data-testid="active-school">{aiSchool}</span>
        </div>
      );
    }

    render(<Harness />);

    // TopBar AI dropdown exposes "harmonic" school
    const aiMenuBtn = screen.getByLabelText("AI & Analysis menu");
    fireEvent.click(aiMenuBtn);
    const harmonicBtns = screen.getAllByRole("button", { name: /^harmonic$/i });
    const topBarHarmonicBtn = harmonicBtns.find((b) => b.textContent === "harmonic") ?? harmonicBtns[harmonicBtns.length - 1];
    fireEvent.click(topBarHarmonicBtn);
    expect(screen.getByTestId("active-school").textContent).toBe("harmonic");

    // Load harmonic scan into ChartAIInspector
    fireEvent.click(screen.getByTestId("load-harmonic"));
    expect(screen.getByText(/Harmonic Fib Ratios/i)).toBeTruthy();
    expect(screen.getByText(/TP1 \(0\.382 AD\)/i)).toBeTruthy();
    expect(screen.getByText(/TP2 \(0\.618 AD\)/i)).toBeTruthy();
    expect(screen.getByText(/RSI Div/i)).toBeTruthy();
    expect(screen.getByText(/MACD Div/i)).toBeTruthy();

    // Promote harmonic pattern to XABCD drawing
    fireEvent.click(screen.getByRole("button", { name: /Promote to Drawing/i }));
    expect(Number(screen.getByTestId("drawings-count").textContent)).toBeGreaterThan(0);

    // Click harmonic Q&A chip
    fireEvent.click(screen.getByRole("button", { name: /Where is the PRZ\?/i }));
    expect(screen.getByText(/Confirmation:/i)).toBeTruthy();
  });

  it("registers aiHarmonicPattern overlay and wires ai-harmonics group into KLineChartAdapter", () => {
    const indicatorsSrc = fs.readFileSync(path.resolve("lib/chart-drawing-overlays.ts"), "utf8");
    const adapterSrc = fs.readFileSync(path.resolve("components/chart/KLineChartAdapter.tsx"), "utf8");

    expect(indicatorsSrc).toContain('name: "aiHarmonicPattern"');
    expect(indicatorsSrc).toContain("TP1 0.382 AD");
    expect(indicatorsSrc).toContain("TP2 0.618 AD");
    expect(indicatorsSrc).toContain("D-TARGET");
    expect(adapterSrc).toContain('"ai-harmonics"');
    expect(adapterSrc).toContain('name: "aiHarmonicPattern"');
  });
});
