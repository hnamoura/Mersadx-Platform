import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import * as React from "react";
import { computeSymbolAnalytics, formatFundingCountdown } from "@/lib/symbol-analytics";
import { LocaleProvider } from "@/lib/locale";

const fetchDerivativesHistoryMock = vi.fn();
const fetchMarketMacroMock = vi.fn();

vi.mock("@/lib/market-data", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/market-data")>();
  return {
    ...actual,
    fetchDerivativesHistory: (...args: unknown[]) => fetchDerivativesHistoryMock(...args),
    fetchMarketMacro: (...args: unknown[]) => fetchMarketMacroMock(...args),
  };
});

import { DerivativesSubPanes } from "@/components/chart/DerivativesSubPanes";
import { MacroGaugesStrip } from "@/components/markets/MacroGaugesStrip";

describe("symbol-analytics helpers", () => {
  it("computes 52w high/low, ATH distance, 30d volatility and multi-period returns", () => {
    const now = Date.UTC(2026, 11, 19); // Dec 19, 2026
    const day = 86_400_000;
    const bars = Array.from({ length: 380 }, (_, idx) => {
      const openTime = now - (379 - idx) * day;
      const close = 100 + idx * 0.2;
      return {
        openTime,
        high: close + (idx === 200 ? 60 : 2), // ATH spike at bar 200
        low: close - 2,
        close,
      };
    });
    const res = computeSymbolAnalytics(bars, 180, true, now);
    expect(res.high52w).toBeGreaterThanOrEqual(200);
    expect(res.low52w).toBeLessThan(120);
    expect(res.ath).toBeCloseTo(200, 1);
    expect(res.distFromAthPct).not.toBeNull();
    expect(res.distFromAthPct!).toBeLessThan(0);
    expect(res.volatility30dPct).not.toBeNull();
    expect(res.performance.map((p) => p.id)).toEqual(["1D", "1W", "1M", "3M", "6M", "YTD", "1Y"]);
    expect(res.performance.every((p) => p.pct !== null && p.pct > 0)).toBe(true);
  });

  it("handles empty bars and funding countdown safely", () => {
    const empty = computeSymbolAnalytics([], undefined, false);
    expect(empty.high52w).toBeNull();
    expect(empty.ath).toBeNull();
    expect(empty.performance.every((p) => p.pct === null)).toBe(true);

    const now = 1_000_000;
    expect(formatFundingCountdown(now + 3661_000, now)).toBe("01:01:01");
    expect(formatFundingCountdown(now - 5000, now)).toBe("00:00:00");
    expect(formatFundingCountdown(null, now)).toBeNull();
  });
});

describe("Wave 5B UI components", () => {
  beforeEach(() => {
    fetchDerivativesHistoryMock.mockReset();
    fetchMarketMacroMock.mockReset();
  });

  it("renders MacroGaugesStrip with DXY, BTC.D and TOTAL and ignores null gauges", async () => {
    fetchMarketMacroMock.mockResolvedValue({
      gauges: {
        DXY: { value: 104.25, changePct: -0.35 },
        "BTC.D": { value: 57.4, changePct: null },
        TOTAL: { value: 3.15e12, changePct: 1.8 },
      },
      updatedAt: Date.now(),
    });
    render(<MacroGaugesStrip />);
    await waitFor(() => {
      expect(screen.getByTestId("macro-gauges-strip")).toBeTruthy();
    });
    expect(screen.getByText("104.25")).toBeTruthy();
    expect(screen.getByText("57.4%")).toBeTruthy();
    expect(screen.getByText("TOTAL")).toBeTruthy();
  });

  it("hides DerivativesSubPanes for non-USDT delayed symbols and loads OI/Funding/LS for BTCUSDT", async () => {
    fetchDerivativesHistoryMock.mockResolvedValue({
      symbol: "BTCUSDT",
      metric: "oi",
      period: "1h",
      points: [
        { time: 1, value: 10_000_000_000 },
        { time: 2, value: 10_500_000_000 },
      ],
    });

    const { rerender } = render(
      <LocaleProvider>
        <DerivativesSubPanes symbol="AAPL" timeframe="1h" />
      </LocaleProvider>
    );
    expect(screen.queryByTestId("derivatives-subpanes")).toBeNull();

    rerender(
      <LocaleProvider>
        <DerivativesSubPanes symbol="BTCUSDT" timeframe="1h" />
      </LocaleProvider>
    );
    expect(screen.getByTestId("derivatives-subpanes")).toBeTruthy();
    fireEvent.click(screen.getByTestId("deriv-toggle-oi"));
    await waitFor(() => {
      expect(fetchDerivativesHistoryMock).toHaveBeenCalledWith(
        "BTCUSDT",
        "oi",
        "1h",
        120,
        expect.anything()
      );
      expect(screen.getByTestId("deriv-pane-oi")).toBeTruthy();
    });
  });
});
