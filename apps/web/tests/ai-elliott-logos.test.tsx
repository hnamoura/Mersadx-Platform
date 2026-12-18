import { describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { LocaleProvider } from "@/lib/locale";
import { ToastProvider } from "@/lib/toast";
import { ChartProvider, useChartStore } from "@/lib/store";
import { getAssetIconSpec } from "@mersadx/shared";
import {
  detectElliottWaves,
  validateImpulseRules,
  type SimpleBar,
  type ZigZagPivot,
} from "@/lib/ai/elliott-engine";
import { analyzeChartLocally, answerLocalQuestion } from "@/lib/ai/structural-engine";
import { ChartAIInspector } from "@/components/ai/ChartAIInspector";

vi.mock("@/lib/market-data", async () => {
  const actual = await vi.importActual<typeof import("@/lib/market-data")>("@/lib/market-data");
  return {
    ...actual,
    fetchUnifiedKlines: vi.fn().mockResolvedValue({ klines: [], source: "mock", delayed: false, supportsWs: false }),
    fetchMarketQuotes: vi.fn().mockResolvedValue([]),
  };
});

function buildImpulseBars(): SimpleBar[] {
  // Build deterministic 5-wave bullish trajectory:
  // W0(100) -> W1(120) -> W2(108) -> W3(156) -> W4(142) -> W5(172)
  const anchors = [
    { idx: 0, price: 100 },
    { idx: 12, price: 120 },
    { idx: 20, price: 108 },
    { idx: 42, price: 156 },
    { idx: 54, price: 142 },
    { idx: 70, price: 172 },
  ];
  const out: SimpleBar[] = [];
  for (let s = 0; s < anchors.length - 1; s++) {
    const a = anchors[s];
    const b = anchors[s + 1];
    const span = b.idx - a.idx;
    for (let k = 0; k < span; k++) {
      const i = a.idx + k;
      const t = k / span;
      const close = a.price + (b.price - a.price) * t;
      out.push({
        timestamp: 1_733_000_000_000 + i * 3_600_000,
        open: close - 0.5,
        high: close + 1.2,
        low: close - 1.2,
        close,
        volume: 1000 + i * 15,
      });
    }
  }
  out.push({
    timestamp: 1_733_000_000_000 + 70 * 3_600_000,
    open: 170,
    high: 172,
    low: 169,
    close: 172,
    volume: 2100,
  });
  return out;
}

describe("Phase 2 & 3 — Elliott Wave Engine, Real Asset Logos & Interactive Chart AI", () => {
  it("enforces all 3 cardinal Elliott rules and detects valid 0-5 impulses + targets", () => {
    // Reject invalid impulse where W4 overlaps W1 territory
    const badOverlap: ZigZagPivot[] = [
      { barIndex: 0, timestamp: 1, price: 100, kind: "low" },
      { barIndex: 5, timestamp: 2, price: 120, kind: "high" },
      { barIndex: 10, timestamp: 3, price: 110, kind: "low" },
      { barIndex: 18, timestamp: 4, price: 150, kind: "high" },
      { barIndex: 24, timestamp: 5, price: 115, kind: "low" }, // < W1 (120) -> INVALID!
    ];
    expect(validateImpulseRules(badOverlap, "bullish").valid).toBe(false);

    // Reject invalid impulse where W2 breaks below W0 origin
    const badW2: ZigZagPivot[] = [
      { barIndex: 0, timestamp: 1, price: 100, kind: "low" },
      { barIndex: 5, timestamp: 2, price: 120, kind: "high" },
      { barIndex: 10, timestamp: 3, price: 98, kind: "low" }, // < W0 -> INVALID!
      { barIndex: 18, timestamp: 4, price: 150, kind: "high" },
    ];
    expect(validateImpulseRules(badW2, "bullish").valid).toBe(false);

    const bars = buildImpulseBars();
    const res = detectElliottWaves(bars);
    expect(res.primary).not.toBeNull();
    expect(res.primary!.cardinalRules.every((r) => r.passed)).toBe(true);
    expect(res.primary!.invalidationPrice).toBeGreaterThan(0);

    const ell = analyzeChartLocally(bars, "elliott", "BTCUSDT", "1h");
    expect(ell.primaryWave).not.toBeNull();
    expect(ell.tradeSetup).not.toBeNull();
    expect(ell.zones.length).toBe(0);
    expect(ell.structureBreaks.length).toBe(0);
    expect(ell.fibLevels.length).toBe(0);
    expect(ell.primaryWave!.invalidationPrice).toBe(ell.invalidationPrice);

    const fib = analyzeChartLocally(bars, "fibonacci", "BTCUSDT", "1h");
    expect(fib.primaryWave).toBeNull();
    expect(fib.zones.length).toBe(0);
    expect(fib.fibLevels.length).toBe(7);

    const ict = analyzeChartLocally(bars, "ict", "BTCUSDT", "1h");
    expect(ict.primaryWave).toBeNull();
    expect(ict.fibLevels.length).toBe(7);

    const smc = analyzeChartLocally(bars, "smc", "BTCUSDT", "1h");
    expect(smc.primaryWave).toBeNull();
    expect(smc.fibLevels.length).toBe(0);

    const conf = analyzeChartLocally(bars, "confluence", "BTCUSDT", "1h");
    expect(conf.primaryWave).not.toBeNull();
    expect(conf.fibLevels.length).toBe(7);

    const invAnswer = answerLocalQuestion("Where is invalidation?", ell, bars, "en");
    expect(invAnswer).toContain("Structural invalidation sits at");
  });

  it("builds real zero-cost CDN logo specs across crypto, stocks, Tadawul, EGX, forex, commodities & dominance", () => {
    const btc = getAssetIconSpec("BTCUSDT");
    expect(btc.kind).toBe("crypto");
    expect(btc.urls.some((u) => u.includes("assets.coincap.io/assets/icons/btc@2x.png"))).toBe(true);

    const cg = getAssetIconSpec("CG:sui", "https://coin-images.coingecko.com/sui.png");
    expect(cg.urls[0]).toBe("https://coin-images.coingecko.com/sui.png");

    const aapl = getAssetIconSpec("AAPL");
    expect(aapl.kind).toBe("stock");
    expect(aapl.urls[0]).toContain("assets.parqet.com/logos/symbol/AAPL");
    expect(aapl.urls.some((u) => u.includes("domain=apple.com"))).toBe(true);

    const egx = getAssetIconSpec("COMI.CA");
    expect(egx.urls.some((u) => u.includes("domain=cibeg.com"))).toBe(true);

    const tadawul = getAssetIconSpec("2222.SR");
    expect(tadawul.kind).toBe("stock");
    expect(tadawul.countryIso2).toBe("sa");
    expect(tadawul.urls.some((u) => u.includes("domain=aramco.com"))).toBe(true);

    const fx = getAssetIconSpec("EURUSD=X");
    expect(fx.kind).toBe("forex");
    expect(fx.urls).toEqual([
      "https://flagcdn.com/w40/eu.png",
      "https://flagcdn.com/w40/us.png",
    ]);

    const gold = getAssetIconSpec("GC=F");
    expect(gold.kind).toBe("commodity");

    const btcd = getAssetIconSpec("BTC.D");
    expect(btcd.kind).toBe("crypto-index");
    expect(btcd.urls[0]).toContain("btc@2x.png");
  });

  it("renders interactive ChartAIInspector with Elliott card, layer toggles, and instant grounded Q&A", () => {
    const bars = buildImpulseBars();
    const initial = analyzeChartLocally(bars, "confluence", "BTCUSDT", "1h");

    function InspectorHarness() {
      return (
        <LocaleProvider defaultLocale="en">
          <ToastProvider>
            <ChartProvider>
              <HarnessInner />
            </ChartProvider>
          </ToastProvider>
        </LocaleProvider>
      );
    }

    function HarnessInner() {
      const { setAIAnalysisPayload, aiAnalysis } = useChartStore();
      return (
        <div>
          <button data-testid="load-ai" onClick={() => setAIAnalysisPayload(initial)} />
          <ChartAIInspector embedded bars={bars} onRunLocalScan={() => setAIAnalysisPayload(initial)} />
          <span data-testid="loaded-flag">{aiAnalysis ? "yes" : "no"}</span>
        </div>
      );
    }

    render(<InspectorHarness />);
    fireEvent.click(screen.getByTestId("load-ai"));
    expect(screen.getByTestId("loaded-flag").textContent).toBe("yes");
    expect(screen.getByText(/Elliott Cardinal Rules/i)).toBeTruthy();
    expect(screen.getByText(/Send to Paper Trade/i)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Where is invalidation\?/i }));
    expect(screen.getByText(/Structural invalidation sits at/i)).toBeTruthy();
  });
});
