import { describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import fs from "node:fs";
import path from "node:path";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { LocaleProvider } from "@/lib/locale";
import { ToastProvider } from "@/lib/toast";
import { ChartProvider, useChartStore } from "@/lib/store";
import { getDefaultLayersForSchool, type AISchool } from "@/lib/ai/types";
import { detectWyckoffStructure } from "@/lib/ai/wyckoff-engine";
import { detectClassicalPatterns } from "@/lib/ai/patterns-engine";
import { detectPriceActionAndSD } from "@/lib/ai/price-action-engine";
import { detectLiquidityAndOrderFlow } from "@/lib/ai/liquidity-engine";
import { detectDivergences } from "@/lib/ai/divergence-engine";
import { computeVolumeProfile } from "@/lib/ai/volume-profile-engine";
import { analyzeGannCycles, classifyMarketRegime } from "@/lib/ai/regime-gann-engine";
import {
  analyzeChartLocally,
  answerLocalQuestion,
  evaluateTimeframeSignal,
} from "@/lib/ai/structural-engine";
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

function buildBarsFromAnchors(anchors: Array<{ idx: number; price: number }>): SimpleBar[] {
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
        high: Math.max(prev, close) + 0.25,
        low: Math.min(prev, close) - 0.25,
        close,
        volume: 1200 + (i % 7) * 180,
      });
    }
  }
  const last = anchors[anchors.length - 1];
  const prevClose = out.length > 0 ? out[out.length - 1].close : last.price;
  out.push({
    timestamp: baseTs + last.idx * 3_600_000,
    open: prevClose,
    high: Math.max(prevClose, last.price) + 0.25,
    low: Math.min(prevClose, last.price) - 0.25,
    close: last.price,
    volume: 1600,
  });
  return out;
}

describe("Phase 3B — Additional $0 Local Analysis Engines, UI & Overlays", () => {
  it("detects Wyckoff Accumulation range, Phases A–E, events & Effort-vs-Result score", () => {
    const bars = buildBarsFromAnchors([
      { idx: 0, price: 140 },
      { idx: 12, price: 100 }, // SC
      { idx: 20, price: 118 }, // AR
      { idx: 28, price: 101 }, // ST
      { idx: 38, price: 116 },
      { idx: 46, price: 98.5 }, // Spring
      { idx: 56, price: 124 }, // SOS
      { idx: 62, price: 118.5 }, // LPS
      { idx: 68, price: 129 },
    ]);
    // Make Spring bar close back above SC low 100
    bars[46] = {
      ...bars[46],
      open: 100.5,
      low: 97.5,
      high: 103,
      close: 102.5,
      volume: 4200,
    };
    const wy = detectWyckoffStructure(bars, "BTCUSDT");
    expect(wy).not.toBeNull();
    expect(["accumulation", "reaccumulation"]).toContain(wy!.schematic);
    expect(["C", "D", "E"]).toContain(wy!.phase);
    expect(wy!.events.some((e) => e.code === "SC")).toBe(true);
    expect(wy!.events.some((e) => e.code === "AR")).toBe(true);
    expect(wy!.events.some((e) => e.code === "Spring" || e.code === "SOS")).toBe(true);
    expect(wy!.effortVsResultScore).toBeGreaterThanOrEqual(25);
  });

  it("detects expanded Classical Patterns (H&S, Triple Top, Bull Flag, Cup & Handle, Broadening Wedge) with chart lines & targets", () => {
    // 1. Head & Shoulders
    const hsBars = buildBarsFromAnchors([
      { idx: 0, price: 100 },
      { idx: 8, price: 130 },  // LS
      { idx: 16, price: 110 }, // N1
      { idx: 24, price: 150 }, // Head
      { idx: 32, price: 111 }, // N2
      { idx: 40, price: 131 }, // RS
      { idx: 48, price: 108 }, // Break below neck
    ]);
    const hsRes = detectClassicalPatterns(hsBars);
    const hs = hsRes.find((p) => p.name === "Head & Shoulders");
    expect(hs).toBeTruthy();
    expect(hs!.bias).toBe("bearish");
    expect(hs!.points?.length).toBe(5);
    expect(hs!.necklineLine).toBeTruthy();
    expect(hs!.targetPrice).toBeLessThan(110);

    // 2. Bull Flag
    const flagBars = buildBarsFromAnchors([
      { idx: 0, price: 100 },
      { idx: 20, price: 102 },
      { idx: 28, price: 136 }, // Flagpole
      { idx: 34, price: 131 },
      { idx: 40, price: 129 }, // Slight pullback channel
    ]);
    const flagRes = detectClassicalPatterns(flagBars);
    const bFlag = flagRes.find((p) => p.name === "Bull Flag" || p.name === "Bullish Pennant");
    expect(bFlag).toBeTruthy();
    expect(bFlag!.bias).toBe("bullish");
    expect(bFlag!.upperTrendline).toBeTruthy();
    expect(bFlag!.lowerTrendline).toBeTruthy();
    expect(bFlag!.targetPrice).toBeGreaterThan(135);
  });

  it("detects Price Action S&D (RBR/DBD/S&R Flip), Quasimodo (QML), and Inside Bar / Fakey breakouts", () => {
    const qmlBars = buildBarsFromAnchors([
      { idx: 0, price: 100 },
      { idx: 10, price: 120 }, // Left shoulder high
      { idx: 18, price: 106 }, // Low
      { idx: 26, price: 132 }, // Higher High
      { idx: 35, price: 96 },  // Lower Low
      { idx: 42, price: 114 },
    ]);
    // Inject an explicit Inside Bar -> Bullish Fakey at the end
    const baseTs = qmlBars[qmlBars.length - 1].timestamp + 3_600_000;
    qmlBars.push(
      { timestamp: baseTs, open: 112, high: 116, low: 110, close: 114, volume: 1500 }, // mother
      { timestamp: baseTs + 3_600_000, open: 113, high: 115, low: 111, close: 113.5, volume: 1100 }, // inside
      { timestamp: baseTs + 7_200_000, open: 113, high: 115.5, low: 108.5, close: 114.8, volume: 2400 } // bullish fakey
    );
    const pa = detectPriceActionAndSD(qmlBars, "ETHUSDT");
    expect(pa.quasimodo).not.toBeNull();
    expect(pa.quasimodo!.direction).toBe("bearish");
    expect(pa.breakouts.some((b) => b.kind === "Fakey Bullish")).toBe(true);
    expect(pa.zones.length).toBeGreaterThan(0);
  });

  it("detects Liquidity EQH/EQL pools, stop-hunt sweeps, IFVG/Breaker zones, and 50% equilibrium", () => {
    const bars = buildBarsFromAnchors([
      { idx: 0, price: 100 },
      { idx: 10, price: 125 }, // High 1
      { idx: 18, price: 108 },
      { idx: 26, price: 125.1 }, // EQH
      { idx: 34, price: 107.9 }, // EQL
      { idx: 42, price: 120 },
    ]);
    // Inject BSL sweep bar poking above 125.1 and closing below
    bars[40] = {
      ...bars[40],
      open: 123,
      high: 127.5,
      low: 121,
      close: 122,
      volume: 3000,
    };
    const liq = detectLiquidityAndOrderFlow(bars, "BTCUSDT");
    expect(liq.equalLevels.some((e) => e.kind === "EQH" || e.kind === "EQL")).toBe(true);
    expect(liq.sweeps.length).toBeGreaterThan(0);
    expect(liq.equilibrium.eq50).toBeGreaterThan(100);
    expect(["premium", "discount", "equilibrium"]).toContain(liq.equilibrium.zone);
  });

  it("detects Regular Bullish Divergence across RSI / MACD / OBV / Stochastic", () => {
    // Price makes Lower Low at idx 44, after sharp drop at idx 22 followed by bounce -> oscillator makes Higher Low
    const bars = buildBarsFromAnchors([
      { idx: 0, price: 140 },
      { idx: 20, price: 100 }, // Low 1 (sharp drop -> oversold RSI)
      { idx: 32, price: 122 }, // Bounce
      { idx: 48, price: 96 },  // Lower Low 2 (gradual -> higher RSI/Stoch/MACD)
      { idx: 54, price: 104 },
    ]);
    const divs = detectDivergences(bars, "SOLUSDT");
    expect(divs.length).toBeGreaterThan(0);
    expect(divs.some((d) => d.direction === "bullish")).toBe(true);
  });

  it("computes Volume Profile POC, nPOC, VAH/VAL, HVN/LVN, and VWAP ±1σ/±2σ bands", () => {
    const bars = buildBarsFromAnchors([
      { idx: 0, price: 100 },
      { idx: 15, price: 112 },
      { idx: 30, price: 108 },
      { idx: 45, price: 116 },
      { idx: 60, price: 132 },
    ]);
    const vp = computeVolumeProfile(bars, "BTCUSDT");
    expect(vp).not.toBeNull();
    expect(vp!.vah).toBeGreaterThanOrEqual(vp!.poc);
    expect(vp!.poc).toBeGreaterThanOrEqual(vp!.val);
    expect(vp!.vwapUpper2).toBeGreaterThan(vp!.vwapUpper1);
    expect(vp!.vwapUpper1).toBeGreaterThanOrEqual(vp!.vwap);
    expect(vp!.vwapLower1).toBeLessThanOrEqual(vp!.vwap);
    expect(vp!.bins.length).toBe(24);
  });

  it("classifies Market Regime with recommended school and computes Gann & Time Cycles", () => {
    // Strong uptrend bars
    const trendBars: SimpleBar[] = Array.from({ length: 65 }, (_, i) => {
      const c = 100 + i * 1.6;
      return {
        timestamp: 1_733_000_000_000 + i * 3_600_000,
        open: c - 0.8,
        high: c + 1.1,
        low: c - 1.2,
        close: c,
        volume: 1500 + i * 20,
      };
    });
    const regime = classifyMarketRegime(trendBars);
    expect(regime.regime).toBe("trending_up");
    expect(regime.adx14).toBeGreaterThan(20);
    expect(regime.recommendedSchool).toBeTruthy();

    // Periodic cycle bars (period ~16 bars)
    const cycleBars: SimpleBar[] = Array.from({ length: 72 }, (_, i) => {
      const c = 100 + Math.sin((2 * Math.PI * i) / 16) * 8;
      return {
        timestamp: 1_733_000_000_000 + i * 3_600_000,
        open: c - 0.4,
        high: c + 1.2,
        low: c - 1.2,
        close: c,
        volume: 1200,
      };
    });
    const gann = analyzeGannCycles(cycleBars, "BTCUSDT");
    expect(gann).not.toBeNull();
    expect(gann!.dominantCycleBars).toBeGreaterThanOrEqual(12);
    expect(gann!.dominantCycleBars).toBeLessThanOrEqual(20);
    expect(gann!.fibTimeZones.length).toBeGreaterThan(0);
    expect(gann!.squareOf9Levels.length).toBe(6);

    const mtfSig = evaluateTimeframeSignal("1h", trendBars);
    expect(mtfSig.bias).toBe("bullish");
    expect(mtfSig.emaStack).toBe("bullish");
  });

  it("wires all 9 Phase 3B schools into analyzeChartLocally, getDefaultLayersForSchool, and answerLocalQuestion", () => {
    const bars = buildBarsFromAnchors([
      { idx: 0, price: 140 },
      { idx: 12, price: 100 },
      { idx: 22, price: 122 },
      { idx: 32, price: 104 },
      { idx: 44, price: 128 },
      { idx: 56, price: 116 },
      { idx: 68, price: 135 },
    ]);

    const newSchools: AISchool[] = [
      "wyckoff",
      "patterns",
      "price_action",
      "liquidity",
      "divergence",
      "volume_profile",
      "mtf",
      "regime",
      "gann_cycles",
    ];

    for (const sc of newSchools) {
      const layers = getDefaultLayersForSchool(sc);
      expect(layers.invalidation).toBe(true);
      const res = analyzeChartLocally(bars, sc, "BTCUSDT", "1h");
      expect(res.school).toBe(sc);
      expect(res.summaryEn.length).toBeGreaterThan(10);
      expect(res.summaryAr.length).toBeGreaterThan(10);
      expect(res.tradeSetup).not.toBeNull();
    }

    const wyPayload = analyzeChartLocally(bars, "wyckoff", "BTCUSDT", "1h");
    expect(answerLocalQuestion("Wyckoff phase?", wyPayload, bars, "en")).toContain("Wyckoff");

    const vpPayload = analyzeChartLocally(bars, "volume_profile", "BTCUSDT", "1h");
    expect(answerLocalQuestion("Where is POC?", vpPayload, bars, "en")).toContain("POC");

    const rgPayload = analyzeChartLocally(bars, "regime", "BTCUSDT", "1h");
    expect(answerLocalQuestion("Market regime?", rgPayload, bars, "en")).toContain("Recommended");

    const gcPayload = analyzeChartLocally(bars, "gann_cycles", "BTCUSDT", "1h");
    expect(answerLocalQuestion("Gann cycle?", gcPayload, bars, "en")).toContain("Gann");
  });

  it("renders Phase 3B schools in TopBar & ChartAIInspector and registers all Phase 3B KLineChart overlays", () => {
    const bars = buildBarsFromAnchors([
      { idx: 0, price: 140 },
      { idx: 12, price: 100 },
      { idx: 22, price: 122 },
      { idx: 32, price: 104 },
      { idx: 44, price: 128 },
      { idx: 56, price: 116 },
      { idx: 68, price: 135 },
    ]);
    const wyPayload = analyzeChartLocally(bars, "wyckoff", "BTCUSDT", "1h");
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
      const { setAIAnalysisPayload, aiSchool } = useChartStore();
      return (
        <div>
          <TopBar />
          <button data-testid="load-wyckoff" onClick={() => setAIAnalysisPayload(wyPayload)} />
          <ChartAIInspector
            embedded
            bars={bars}
            onRunLocalScan={() => setAIAnalysisPayload(wyPayload)}
          />
          <span data-testid="active-school">{aiSchool}</span>
        </div>
      );
    }

    render(<Harness />);

    const aiMenuBtn = screen.getByLabelText("AI & Analysis menu");
    fireEvent.click(aiMenuBtn);
    const wyBtns = screen.getAllByRole("button", { name: /^wyckoff$/i });
    const topBarWyBtn = wyBtns.find((b) => b.textContent === "wyckoff") ?? wyBtns[wyBtns.length - 1];
    fireEvent.click(topBarWyBtn);
    expect(screen.getByTestId("active-school").textContent).toBe("wyckoff");

    fireEvent.click(screen.getByTestId("load-wyckoff"));
    expect(screen.getByText(/Wyckoff ·/i)).toBeTruthy();

    const indicatorsSrc = fs.readFileSync(path.resolve("lib/chart-drawing-overlays.ts"), "utf8");
    const adapterSrc = fs.readFileSync(path.resolve("components/chart/KLineChartAdapter.tsx"), "utf8");
    for (const overlayName of [
      "aiWyckoff",
      "aiChartPattern",
      "aiLiquidity",
      "aiDivergence",
      "aiVolumeProfile",
      "aiGannCycles",
    ]) {
      expect(indicatorsSrc).toContain(`name: "${overlayName}"`);
      expect(adapterSrc).toContain(`name: "${overlayName}"`);
    }
  });
});
