import * as React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  classifyGoldRegime,
  computeGoldCorrelationMatrix,
  computePairwiseReturnCorrelation,
  computePearsonCorrelation,
  formatSignedCorr,
  normalizeDailyCloses,
  type DailyClosePoint,
} from "@/lib/gold-correlations";
import { LocaleProvider } from "@/lib/locale";

const mockFetchUnifiedKlines = vi.fn();

vi.mock("@/lib/market-data", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/market-data")>();
  return {
    ...actual,
    fetchUnifiedKlines: (...args: unknown[]) => mockFetchUnifiedKlines(...args),
  };
});

import { GoldMapPanel } from "@/components/markets/GoldMapPanel";

function makeDailySeries(
  startUtcMs: number,
  closes: number[],
  skipWeekends = false
): DailyClosePoint[] {
  const out: DailyClosePoint[] = [];
  let cursor = startUtcMs;
  let idx = 0;
  while (idx < closes.length) {
    const d = new Date(cursor);
    const day = d.getUTCDay();
    if (!skipWeekends || (day !== 0 && day !== 6)) {
      out.push({ timestamp: cursor, close: closes[idx] });
      idx++;
    }
    cursor += 86_400_000;
  }
  return out;
}

function makePricePath(len: number, returns: number[], startPrice = 100): number[] {
  const out = [startPrice];
  for (let i = 0; i < len - 1; i++) {
    const r = returns[i % returns.length];
    out.push(out[out.length - 1] * (1 + r));
  }
  return out;
}

function renderPanel(locale: "ar" | "en", onOpenChart = vi.fn()) {
  window.localStorage.setItem("mersadx:locale", locale);
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });
  return {
    onOpenChart,
    ...render(
      <QueryClientProvider client={queryClient}>
        <LocaleProvider>
          <GoldMapPanel onOpenChart={onOpenChart} />
        </LocaleProvider>
      </QueryClientProvider>
    ),
  };
}

describe("Phase P2 — G-18 Gold Map & Macro Correlations", () => {
  beforeEach(() => {
    window.localStorage.clear();
    mockFetchUnifiedKlines.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("computes exact Pearson correlation (+1.0, -1.0) and returns null for constant series", () => {
    const base = [0.01, -0.02, 0.03, -0.01, 0.025, -0.015, 0.005, 0.02, -0.03, 0.012, -0.008, 0.018];
    const pos = computePearsonCorrelation(base, base.map((v) => v * 2));
    const neg = computePearsonCorrelation(base, base.map((v) => -v * 1.5));
    const constant = computePearsonCorrelation(base, base.map(() => 0));

    expect(pos).not.toBeNull();
    expect(pos!).toBeCloseTo(1.0, 6);
    expect(neg).not.toBeNull();
    expect(neg!).toBeCloseTo(-1.0, 6);
    expect(constant).toBeNull();
    expect(Number.isNaN(constant)).toBe(false);
    expect(formatSignedCorr(0.624)).toBe("+0.62");
    expect(formatSignedCorr(-0.842)).toBe("-0.84");
    expect(formatSignedCorr(null)).toBe("—");
  });

  it("aligns 7-day crypto bars against 5-day gold bars cleanly by UTC date without weekend drift", () => {
    const start = Date.UTC(2026, 0, 5, 0, 0, 0); // Monday
    const weekdayPattern = [0.01, -0.015, 0.02, -0.005, 0.012, -0.02, 0.018, -0.01, 0.008, 0.015, -0.012, 0.009, 0.014, -0.007, 0.021];
    const goldPrices = makePricePath(25, weekdayPattern, 2600);
    const goldPoints = makeDailySeries(start, goldPrices, true);

    // Build BTC series that mirrors Gold returns on weekdays and injects wild weekend moves
    const btcPoints: DailyClosePoint[] = [];
    const goldByDay = normalizeDailyCloses(goldPoints);
    let btcPrice = 90000;
    let prevGold: number | null = null;
    for (let i = 0; i < 40; i++) {
      const ts = start + i * 86_400_000;
      const dayKey = new Date(ts).toISOString().slice(0, 10);
      const goldClose = goldByDay.get(dayKey);
      if (goldClose !== undefined) {
        if (prevGold !== null) {
          const r = (goldClose - prevGold) / prevGold;
          btcPrice = btcPrice * (1 + r * 1.3);
        }
        prevGold = goldClose;
      } else {
        // Weekend noise should be completely ignored by inner-join
        btcPrice = btcPrice * (i % 2 === 0 ? 1.15 : 0.87);
      }
      btcPoints.push({ timestamp: ts, close: btcPrice });
    }

    const res = computePairwiseReturnCorrelation(
      normalizeDailyCloses(goldPoints),
      normalizeDailyCloses(btcPoints),
      30
    );
    expect(res.sampleCount).toBe(24);
    expect(res.corr).not.toBeNull();
    // On aligned weekday dates, returns match closely despite weekend spikes
    expect(res.corr!).toBeGreaterThan(0.95);
  });

  it("returns null (never fake fallback numbers) when overlapping return bars < 10", () => {
    const start = Date.UTC(2026, 2, 1, 0, 0, 0);
    const shortA = makeDailySeries(start, makePricePath(8, [0.01, -0.02, 0.015], 2500));
    const shortB = makeDailySeries(start, makePricePath(8, [-0.01, 0.02, -0.015], 104));
    const matrix = computeGoldCorrelationMatrix({ "GC=F": shortA, "DX-Y.NYB": shortB }, 30);

    const gIdx = matrix.symbols.indexOf("GC=F");
    const dIdx = matrix.symbols.indexOf("DX-Y.NYB");
    expect(matrix.matrix[gIdx][dIdx]).toBeNull();
    expect(matrix.sampleCounts[gIdx][dIdx]).toBe(7);
    expect(matrix.regime.dxyRegimeTone).toBe("insufficient");
  });

  it("computes Gold/Silver ratio and bilingual AR/EN macro regime classifications accurately", () => {
    const strongInv = classifyGoldRegime({
      dxyCorr: -0.72,
      us10yCorr: -0.4,
      btcCorr: 0.25,
      spxCorr: 0.1,
      eurusdCorr: 0.68,
      silverCorr: 0.85,
      goldPrice: 2700,
      silverPrice: 30,
    });
    expect(strongInv.goldSilverRatio).toBeCloseTo(90, 4);
    expect(strongInv.dxyRegimeTone).toBe("strong-inverse");
    expect(strongInv.dxyRegimeEn).toContain("Strong Inverse");
    expect(strongInv.dxyRegimeAr).toContain("عكسي قوي");
    expect(strongInv.gsrLabelEn).toContain(">80");

    const moderateInv = classifyGoldRegime({
      dxyCorr: -0.35,
      us10yCorr: null,
      btcCorr: null,
      spxCorr: null,
      eurusdCorr: null,
      silverCorr: null,
      goldPrice: 2400,
      silverPrice: 40,
    });
    expect(moderateInv.dxyRegimeTone).toBe("moderate-inverse");
    expect(moderateInv.goldSilverRatio).toBeCloseTo(60, 4);
    expect(moderateInv.gsrLabelEn).toContain("<65");

    const decoupled = classifyGoldRegime({
      dxyCorr: 0.05,
      us10yCorr: null,
      btcCorr: null,
      spxCorr: null,
      eurusdCorr: null,
      silverCorr: null,
      goldPrice: 2600,
      silverPrice: 35,
    });
    expect(decoupled.dxyRegimeTone).toBe("neutral");
    expect(decoupled.gsrLabelEn).toContain("Balance");

    const positive = classifyGoldRegime({
      dxyCorr: 0.55,
      us10yCorr: null,
      btcCorr: null,
      spxCorr: null,
      eurusdCorr: null,
      silverCorr: null,
      goldPrice: 2600,
      silverPrice: null,
    });
    expect(positive.dxyRegimeTone).toBe("positive");
    expect(positive.goldSilverRatio).toBeNull();
  });

  it("renders GoldMapPanel, switches 30/60/90 windows without re-fetching, and degrades gracefully on rejected feed", async () => {
    const start = Date.UTC(2026, 0, 1, 0, 0, 0);
    const pattern = [0.012, -0.008, 0.015, -0.011, 0.006, 0.019, -0.014, 0.009, -0.004, 0.011];
    const makeKlines = (mult: number, base: number) =>
      makeDailySeries(start, makePricePath(110, pattern.map((r) => r * mult), base)).map((p) => ({
        openTime: p.timestamp,
        open: p.close,
        high: p.close * 1.01,
        low: p.close * 0.99,
        close: p.close,
        volume: 1000,
      }));

    mockFetchUnifiedKlines.mockImplementation(async (sym: string) => {
      if (sym === "^TNX") throw new Error("Feed offline");
      if (sym === "GC=F") return { klines: makeKlines(1, 2600) };
      if (sym === "DX-Y.NYB") return { klines: makeKlines(-1, 104) };
      if (sym === "SI=F") return { klines: makeKlines(1.2, 31) };
      return { klines: makeKlines(0.5, 100) };
    });

    const onOpenChart = vi.fn();
    const { unmount } = renderPanel("en", onOpenChart);

    await waitFor(() => {
      expect(screen.getByTestId("gold-map-matrix")).toBeTruthy();
    });

    // Fetched all 7 assets exactly once
    expect(mockFetchUnifiedKlines).toHaveBeenCalledTimes(7);

    const badgeText = screen.getByTestId("gold-map-regime-badge").textContent ?? "";
    expect(badgeText).toContain("Strong Inverse DXY");
    expect(badgeText).toContain("XAU/XAG");

    // Matrix contains "—" for rejected ^TNX feed (never fake 0.00)
    const matrixText = screen.getByTestId("gold-map-matrix").textContent ?? "";
    expect(matrixText).toContain("—");

    // Switching 30 -> 60 -> 90 recalculates instantly with ZERO extra network calls
    fireEvent.click(screen.getByTestId("gold-map-window-60"));
    fireEvent.click(screen.getByTestId("gold-map-window-90"));
    expect(mockFetchUnifiedKlines).toHaveBeenCalledTimes(7);

    unmount();

    // Verify Arabic RTL parity
    renderPanel("ar");
    await waitFor(() => {
      expect(screen.getByTestId("gold-map-regime-badge").textContent).toContain("ارتباط عكسي قوي");
    });
  });
});
