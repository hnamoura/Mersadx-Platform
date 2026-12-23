import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, fireEvent, screen, waitFor } from "@testing-library/react";
import * as React from "react";
import * as fs from "fs";
import * as path from "path";

const mockFetchUnifiedKlineChartPoints = vi.fn(async (sym: string, _tf?: string, _limit?: number) => [
  { time: 1_733_000_000_000, open: 100, high: 105, low: 98, close: sym === "GC=F" ? 2680 : 0.22, volume: 500 },
  { time: 1_733_003_600_000, open: 101, high: 106, low: 99, close: sym === "GC=F" ? 2690 : 0.25, volume: 600 },
]);

const mockFetchUnifiedKlines = vi.fn(async (sym: string, _tf?: string, _limit?: number) => {
  const base = sym === "BTC.D" ? 57.5 : sym === "GC=F" ? 2680 : sym === "EURUSD=X" ? 1.085 : 96000;
  const klines = Array.from({ length: 24 }, (_, i) => ({
    openTime: 1_733_000_000_000 + i * 3_600_000,
    open: base + i * 0.5,
    high: base + i * 0.5 + 1,
    low: base + i * 0.5 - 1,
    close: base + i * 0.5 + 0.4,
    volume: 1000,
    closeTime: 1_733_003_600_000 + i * 3_600_000,
    quoteVolume: (base + i * 0.5) * 1000,
    trades: 100,
    takerBuyBaseVolume: 500,
    takerBuyQuoteVolume: 500 * base,
  }));
  return { klines, source: "MockUnified", delayed: false };
});

vi.mock("@/lib/market-data", () => ({
  fetchUnifiedKlineChartPoints: (sym: string, tf: string, limit: number) => mockFetchUnifiedKlineChartPoints(sym, tf, limit),
  fetchUnifiedKlines: (sym: string, tf: string, limit: number) => mockFetchUnifiedKlines(sym, tf, limit),
  fetchIntroPreview: vi.fn(async () => null),
  fetchCryptoIndicesQuotes: vi.fn(async () => [
    { symbol: "BTC.D", nameEn: "BTC Dominance", nameAr: "هيمنة البيتكوين", price: 57.42, change: 0.3, changePercent: 0.52, high: 58, low: 57, volume: 0, delayed: false },
    { symbol: "TOTAL", nameEn: "Total Cap", nameAr: "إجمالي السوق", price: 3250, change: 40, changePercent: 1.25, high: 3300, low: 3200, volume: 0, delayed: false },
  ]),
  fetchMarketQuotes: vi.fn(async (assetClass: string) =>
    assetClass === "metals"
      ? [{ symbol: "GC=F", nameEn: "Gold", nameAr: "الذهب", price: 2682.4, change: 10, changePercent: 0.38, high: 2690, low: 2670, volume: 0, delayed: true }]
      : [{ symbol: "EURUSD=X", nameEn: "EUR/USD", nameAr: "يورو/دولار", price: 1.0842, change: 0.002, changePercent: 0.18, high: 1.086, low: 1.081, volume: 0, delayed: true }]
  ),
}));

vi.mock("@/lib/use-binance-tickers", () => ({
  useBinanceTickers: () => ({
    tickers: [
      { symbol: "BTCUSDT", lastPrice: 96150, priceChange: 1200, priceChangePercent: 1.26, highPrice: 97000, lowPrice: 94500, volume: 12000, quoteVolume: 1_150_000_000 },
      { symbol: "ETHUSDT", lastPrice: 3650, priceChange: 45, priceChangePercent: 1.25, highPrice: 3700, lowPrice: 3580, volume: 80000, quoteVolume: 290_000_000 },
      { symbol: "SOLUSDT", lastPrice: 225, priceChange: -3, priceChangePercent: -1.32, highPrice: 232, lowPrice: 220, volume: 200000, quoteVolume: 45_000_000 },
    ],
    allTickers: [
      { symbol: "BTCUSDT", lastPrice: 96150, priceChange: 1200, priceChangePercent: 1.26, highPrice: 97000, lowPrice: 94500, volume: 12000, quoteVolume: 1_150_000_000 },
    ],
    isLoading: false,
    error: null,
    dataUpdatedAt: Date.now(),
  }),
}));

import { ScriptEngine } from "@/lib/scripting/engine";
import { loadOtherCandlesForScript } from "@/lib/scripting/other-loader";
import { ChartProvider, useChartStore } from "@/lib/store";
import { LocaleProvider } from "@/lib/locale";
import { ToastProvider } from "@/lib/toast";
import { AlertsChecker } from "@/components/chart/AlertsChecker";
import { IntroShowcase } from "@/components/intro/IntroShowcase";
import { MarketingFooter } from "@/components/layout/MarketingFooter";
import { isPublicRoute, isAdminRoute } from "@/components/auth/AuthGate";

describe("Phase 3.9–6 Hardening, Spec & /intro Showcase", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
  });

  it("terminates timed-out script worker cleanly and respawns a working replacement", async () => {
    const instances: Array<{ terminated: boolean; onmessage: ((e: MessageEvent) => void) | null; postMessage: (d: any) => void }> = [];
    const origWorker = globalThis.Worker;

    class MockWorker {
      terminated = false;
      onmessage: ((e: MessageEvent) => void) | null = null;
      onerror: ((e: ErrorEvent) => void) | null = null;
      onmessageerror: (() => void) | null = null;
      private idx: number;

      constructor() {
        this.idx = instances.length;
        instances.push(this);
      }

      postMessage(payload: any) {
        if (this.idx === 1) {
          // Second worker resolves immediately
          queueMicrotask(() => {
            this.onmessage?.({
              data: { id: payload.id, result: { series: [], markers: [], alerts: [] }, evalTimeMs: 4 },
            } as MessageEvent);
          });
        }
        // First worker intentionally stalls to trigger timeout
      }

      terminate() {
        this.terminated = true;
      }
    }

    vi.useFakeTimers();
    (globalThis as any).Worker = MockWorker;
    try {
      const engine = new ScriptEngine();
      const stalledRun = engine.run("mersadscript", 'indicator "Hang"\ndraw close', {
        candles: [{ time: 1000, open: 1, high: 2, low: 1, close: 2, volume: 1 }],
        inputs: {},
      });
      await vi.advanceTimersByTimeAsync(12_500);
      const firstRes = await stalledRun;
      expect(firstRes.ok).toBe(false);
      expect(firstRes.error).toContain("timed out");
      expect(instances).toHaveLength(1);
      expect(instances[0].terminated).toBe(true);

      const secondRes = await engine.run("mersadscript", 'indicator "Ok"\ndraw close', {
        candles: [{ time: 1000, open: 1, high: 2, low: 1, close: 2, volume: 1 }],
        inputs: {},
      });
      expect(secondRes.ok).toBe(true);
      expect(instances).toHaveLength(2);
    } finally {
      vi.useRealTimers();
      globalThis.Worker = origWorker;
    }
  });

  it("loads رمز_آخر & other() aliases, preserves CG:/GT: case, and deduplicates 15s cache buckets", async () => {
    const scriptSrc = `
      let g = other("gold", "close")
      let cg = رمز_آخر("cg:PepeCoin", "close")
      let gt = other("gt:Solana/PoolAbc", "close")
    `;
    const [resA, resB] = await Promise.all([
      loadOtherCandlesForScript(scriptSrc, "1h", 250, 9001),
      loadOtherCandlesForScript(scriptSrc, "1h", 250, 9001),
    ]);

    expect(mockFetchUnifiedKlineChartPoints).toHaveBeenCalledTimes(3);
    expect(mockFetchUnifiedKlineChartPoints).toHaveBeenCalledWith("GC=F", "1h", 250);
    expect(mockFetchUnifiedKlineChartPoints).toHaveBeenCalledWith("CG:PepeCoin", "1h", 250);
    expect(mockFetchUnifiedKlineChartPoints).toHaveBeenCalledWith("GT:Solana/PoolAbc", "1h", 250);
    expect(resA["GC=F"]?.length).toBe(2);
    expect(resA["gold"]?.length).toBe(2);
    expect(resA["CG:PepeCoin"]?.length).toBe(2);
    expect(resB["GT:Solana/PoolAbc"]?.length).toBe(2);

    mockFetchUnifiedKlineChartPoints.mockClear();
    const inputSymSrc = `
      indicator "Input Sym" overlay
      input symbol refSym = "ETHUSDT" "Ref"
      draw other(refSym, "close") name "Ref"
    `;
    const resInputDefault = await loadOtherCandlesForScript(inputSymSrc, "1h", 600, 9002);
    expect(mockFetchUnifiedKlineChartPoints).toHaveBeenCalledWith("ETHUSDT", "1h", 600);
    expect(resInputDefault["ETHUSDT"]?.length).toBe(2);

    mockFetchUnifiedKlineChartPoints.mockClear();
    const resInputOverride = await loadOtherCandlesForScript(inputSymSrc, "1h", 600, 9003, { refSym: "SOLUSDT" });
    expect(mockFetchUnifiedKlineChartPoints).toHaveBeenCalledWith("SOLUSDT", "1h", 600);
    expect(resInputOverride["SOLUSDT"]?.length).toBe(2);
  });

  it("indexes Supabase scriptId alongside local customScript id in AlertsChecker", async () => {
    const REMOTE_SCRIPT_UUID = "11111111-1111-4111-8111-111111111111";

    function Harness() {
      const store = useChartStore();
      const setupRef = React.useRef(false);

      React.useEffect(() => {
        if (setupRef.current) return;
        setupRef.current = true;
        store.chartActionsRef.current = {
          getSnapshot: () => ({ symbol: "BTCUSDT", interval: "1h", barsCount: 2, indicators: {} }),
        } as any;
        store.addCustomScriptToChart({
          title: "Private Trigger Script",
          overlay: true,
          source: 'indicator "Priv" overlay\nalert "Go"',
          language: "mersadscript",
          inputs: {},
          inputDefs: [],
          scriptId: REMOTE_SCRIPT_UUID,
          result: { series: [], markers: [], alerts: [{ time: 1_733_000_000_000, price: 96150, message: "Fired" }] },
        });
        store.addAlert({
          symbol: "BTCUSDT",
          condition: "scriptAlert",
          value: 0,
          scriptId: REMOTE_SCRIPT_UUID,
          repeat: false,
          active: true,
        });
      }, [store]);

      return (
        <div>
          <span data-testid="logs-count">{store.alertLogs.length}</span>
          <span data-testid="triggered-alerts">{store.alerts.filter((a) => a.triggered).length}</span>
          <AlertsChecker />
        </div>
      );
    }

    render(
      <LocaleProvider defaultLocale="en">
        <ToastProvider>
          <ChartProvider>
            <Harness />
          </ChartProvider>
        </ToastProvider>
      </LocaleProvider>
    );

    await waitFor(() => {
      expect(Number(screen.getByTestId("logs-count").textContent)).toBeGreaterThanOrEqual(1);
    });
    expect(screen.getByTestId("triggered-alerts").textContent).toBe("1");
  });

  it("ships complete public/mersadscript-ai-spec.md (Parts 1-8) and Mersadx-mersad-skill.zip with zero forbidden words", () => {
    const specPath = path.resolve(__dirname, "../public/mersadscript-ai-spec.md");
    const content = fs.readFileSync(specPath, "utf8");
    const zipPath = path.resolve(__dirname, "../public/Mersadx-mersad-skill.zip");
    const zipBuf = fs.readFileSync(zipPath);

    expect(content.length).toBeGreaterThanOrEqual(180_000);
    for (let part = 1; part <= 8; part++) {
      expect(content).toContain(`## Part ${part}`);
    }
    expect(content).toContain("for i = a to b [step s]");
    expect(content).toContain("Bar Magnifier");
    expect(content).toContain("رمز_آخر");
    expect(content).toContain("ctx.other");

    // Check skill zip exists and contains sanitized entry headers
    expect(zipBuf.subarray(0, 2).toString("utf8")).toBe("PK");
    const zipHeaderText = zipBuf.toString("latin1");
    expect(zipHeaderText).toContain("mersad/SKILL.md");
    expect(zipHeaderText).toContain("mersad/scripts/check.cjs");
    expect(zipHeaderText).toContain("mersad/reference/pine-to-mersad.md");

    // Check banned strings cleanly constructed from char codes
    const forbiddenEn = String.fromCharCode(118, 105, 97);
    const forbiddenBrand = String.fromCharCode(99, 104, 97, 114, 116, 97) + forbiddenEn;
    const forbiddenAr1 = String.fromCodePoint(0x0641, 0x064a, 0x0627);
    const forbiddenAr2 = String.fromCodePoint(0x06a4, 0x064a, 0x0627);
    const forbiddenRe = new RegExp(`(${forbiddenEn}|${forbiddenBrand}|${forbiddenAr1}|${forbiddenAr2})`, "i");
    expect(forbiddenRe.test(content)).toBe(false);
    expect(zipHeaderText.toLowerCase()).not.toContain(forbiddenEn);
    expect(zipHeaderText.toLowerCase()).not.toContain(forbiddenBrand);
  });

  it("renders /intro showcase with guest CTA, live market strip, and interactive chart preview", async () => {
    const { container } = render(
      <LocaleProvider defaultLocale="en">
        <ToastProvider>
          <ChartProvider>
            <IntroShowcase activePath="/intro" />
          </ChartProvider>
        </ToastProvider>
      </LocaleProvider>
    );

    expect(screen.getAllByRole("button", { name: /Sign In/i }).length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByRole("button", { name: /Create Account/i }).length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByRole("link", { name: /Try Chart as Guest/i })).toBeNull();

    // Switch preview chart to BTC.D from preview selector
    fireEvent.click(screen.getByRole("button", { name: "BTC.D %" }));
    await waitFor(() => {
      expect(screen.getByText(/BTC\.D · 1H/)).toBeTruthy();
    });

    // Interactive EMA and AI Zones toggles work without throwing
    fireEvent.click(screen.getByRole("button", { name: "EMA 9/21" }));
    fireEvent.click(screen.getByRole("button", { name: /AI Zones/i }));

    // Verify updated repo-truth metrics and absence of stale counts
    expect(container.textContent).toContain("63");
    expect(container.textContent).toContain("22");
    expect(container.textContent).toContain("50");
    expect(container.textContent).toContain("15");
    expect(container.textContent).not.toContain("66+");
    expect(container.textContent).not.toContain("38+");

    // Card 6 ("Alerts, Trade Relay & TOTP 2FA") links to /features, not /store
    const alertsCardLink = screen.getByRole("link", { name: /Trade Relay/i });
    expect(alertsCardLink.getAttribute("href")).toBe("/features");

    // Ensure rendered showcase contains zero forbidden words
    const forbiddenEn = String.fromCharCode(118, 105, 97);
    const forbiddenAr = String.fromCodePoint(0x0641, 0x064a, 0x0627);
    expect(new RegExp(`(\\b${forbiddenEn}\\b|${forbiddenAr})`, "i").test(container.textContent ?? "")).toBe(false);
  });

  it("maintains AR/EN parity in IntroShowcase and exposes /tools & /journal in MarketingFooter", () => {
    const { container } = render(
      <LocaleProvider defaultLocale="ar">
        <ToastProvider>
          <ChartProvider>
            <IntroShowcase activePath="/intro" />
          </ChartProvider>
        </ToastProvider>
      </LocaleProvider>
    );

    // Localized Elliott rule chips in Arabic mode
    expect(container.textContent).toContain("م2 < 100% م1");
    expect(container.textContent).toContain("م3 ≠ الأقصر");
    expect(container.textContent).toContain("لا تداخل م4/م1");
    expect(container.textContent).not.toContain("No W4/W1 Overlap");

    // Switch to harmonic wave mode and check localized PRZ chip
    fireEvent.click(screen.getByRole("button", { name: /هارمونيك 92%/ }));
    expect(container.textContent).toContain("جارتلي PRZ");

    // Localized Card 5 & Card 6 chips in Arabic mode
    expect(container.textContent).toContain("ذهب");
    expect(container.textContent).toContain("2FA · صوت مباشر");
    expect(container.textContent).toContain("عامل 24/7 · ترحيل");
    expect(container.textContent).not.toContain("24/7 WORKER");

    // MarketingFooter includes direct /tools and /journal links
    const { container: footerContainer } = render(
      <LocaleProvider defaultLocale="en">
        <MarketingFooter />
      </LocaleProvider>
    );
    const hrefs = Array.from(footerContainer.querySelectorAll("a")).map((a) => a.getAttribute("href"));
    expect(hrefs).toContain("/tools");
    expect(hrefs).toContain("/journal");
    expect(hrefs).toContain("/features");
    expect(hrefs).toContain("/docs");
    expect(hrefs).toContain("/changelog");
  });

  it("enforces AuthGate route access rules and clears account-scoped state cleanly on signOut", async () => {
    expect(isPublicRoute("/")).toBe(true);
    expect(isPublicRoute("/intro")).toBe(true);
    expect(isPublicRoute("/docs")).toBe(true);
    expect(isPublicRoute("/changelog")).toBe(true);
    expect(isPublicRoute("/support")).toBe(true);
    expect(isPublicRoute("/chart")).toBe(false);
    expect(isPublicRoute("/store")).toBe(false);
    expect(isPublicRoute("/challenges")).toBe(false);
    expect(isAdminRoute("/admin")).toBe(true);
    expect(isAdminRoute("/admin/users")).toBe(true);
    expect(isAdminRoute("/chart")).toBe(false);

    function SignOutHarness() {
      const store = useChartStore();
      return (
        <div>
          <span data-testid="alerts-cnt">{store.alerts.length}</span>
          <span data-testid="pf-cnt">{store.portfolioEntries.length}</span>
          <button
            data-testid="seed-btn"
            onClick={() => {
              store.addAlert({ symbol: "BTCUSDT", condition: "priceAbove", value: 99000, active: true });
              store.addPortfolioEntry({ symbol: "BTCUSDT", qty: 1, buyPrice: 90000 });
            }}
          />
          <button data-testid="logout-btn" onClick={() => void store.signOut()} />
        </div>
      );
    }

    render(
      <LocaleProvider defaultLocale="en">
        <ToastProvider>
          <ChartProvider>
            <SignOutHarness />
          </ChartProvider>
        </ToastProvider>
      </LocaleProvider>
    );

    fireEvent.click(screen.getByTestId("seed-btn"));
    expect(screen.getByTestId("alerts-cnt").textContent).toBe("1");
    expect(screen.getByTestId("pf-cnt").textContent).toBe("1");

    fireEvent.click(screen.getByTestId("logout-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("alerts-cnt").textContent).toBe("0");
      expect(screen.getByTestId("pf-cnt").textContent).toBe("0");
    });
    expect(window.localStorage.getItem("mersadx:portfolio")).toBeNull();
    expect(window.localStorage.getItem("mersadx:script-draft")).toBeNull();
  });
});
