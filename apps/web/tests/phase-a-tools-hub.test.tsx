import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import * as React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/tools",
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/lib/supabase", () => ({
  getSupabaseClient: () => null,
  isSupabaseConfigured: () => false,
  ensureUserProfile: vi.fn(async () => null),
  fetchDefaultWorkspace: vi.fn(async () => null),
  saveDefaultWorkspace: vi.fn(async () => {}),
  fetchUserPreferences: vi.fn(async () => null),
  saveUserPreferences: vi.fn(async () => {}),
}));

import {
  calculatePositionSize,
  calculateRiskReward,
  calculatePivotPoints,
  calculateCompoundGrowth,
  computeGlobalSessionsState,
  formatCountdownMs,
} from "@/lib/tools-calculators";
import { calcOrderSizing } from "@/lib/paper-trading";
import { computePivotLevels } from "@/lib/quant-indicators";
import { LocaleProvider } from "@/lib/locale";
import { ToastProvider } from "@/lib/toast";
import { ChartProvider } from "@/lib/store";
import ToolsHubPage from "@/app/tools/page";

function renderWithProviders(ui: React.ReactElement, locale: "ar" | "en" = "ar") {
  window.localStorage.setItem("mersadx:locale", locale);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <LocaleProvider defaultLocale={locale}>
        <ToastProvider>
          <ChartProvider>{ui}</ChartProvider>
        </ToastProvider>
      </LocaleProvider>
    </QueryClientProvider>
  );
}

describe("Phase A — G-16 Tools Calculators & Global Sessions Clock", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("matches calcOrderSizing for position size calculation", () => {
    const res = calculatePositionSize({
      balance: 10000,
      riskPct: 1,
      entryPrice: 100,
      stopLoss: 95,
      takeProfit: 115,
      side: "buy",
      leverage: 2,
    });
    const ref = calcOrderSizing({
      balance: 10000,
      entryPrice: 100,
      sl: 95,
      tp: 115,
      side: "buy",
      sizingMode: "risk_pct",
      riskPct: 1,
      fixedQty: 0,
    });

    expect(res.valid).toBe(true);
    expect(res.qty).toBeCloseTo(20, 6);
    expect(res.qty).toBeCloseTo(ref.qty, 6);
    expect(res.riskDollars).toBeCloseTo(100, 6);
    expect(res.orderValue).toBeCloseTo(2000, 6);
    expect(res.requiredMargin).toBeCloseTo(1000, 6);
    expect(res.rr).toBeCloseTo(3, 6);
  });

  it("returns invalid for misordered stop loss", () => {
    const res = calculatePositionSize({
      balance: 10000,
      riskPct: 1,
      entryPrice: 100,
      stopLoss: 105,
      side: "buy",
    });
    expect(res.valid).toBe(false);
    expect(res.qty).toBe(0);
  });

  it("computes exact risk-to-reward, break-even win rate, and expectancy", () => {
    const res = calculateRiskReward({
      side: "long",
      entry: 100,
      stopLoss: 95,
      takeProfit: 110,
      winRatePct: 50,
    });
    expect(res.valid).toBe(true);
    expect(res.rr).toBeCloseTo(2, 6);
    expect(res.breakevenWinRatePct).toBeCloseTo(33.3333, 3);
    expect(res.expectancyR).toBeCloseTo(0.5, 6);
  });

  it("delegates pivot points accurately across classic, fibonacci, camarilla, and woodie", () => {
    const methods = ["classic", "fibonacci", "camarilla", "woodie"] as const;
    for (const method of methods) {
      const calc = calculatePivotPoints({ high: 110, low: 90, close: 102, method });
      const ref = computePivotLevels(110, 90, 102, method, 102);
      expect(calc.valid).toBe(true);
      expect(calc.levels?.p).toBeCloseTo(ref.p, 6);
      expect(calc.levels?.r1).toBeCloseTo(ref.r1, 6);
      expect(calc.levels?.s1).toBeCloseTo(ref.s1, 6);
      expect(calc.rows.find((r) => r.label === "PP")?.price).toBeCloseTo(ref.p, 6);
    }
  });

  it("computes compound growth with and without periodic contributions", () => {
    const noContrib = calculateCompoundGrowth({
      startingCapital: 1000,
      ratePerPeriodPct: 10,
      periods: 3,
    });
    expect(noContrib.finalBalance).toBeCloseTo(1331, 4);
    expect(noContrib.totalProfit).toBeCloseTo(331, 4);
    expect(noContrib.multiplier).toBeCloseTo(1.331, 4);
    expect(noContrib.rows).toHaveLength(3);

    const withContrib = calculateCompoundGrowth({
      startingCapital: 1000,
      ratePerPeriodPct: 10,
      periods: 2,
      contributionPerPeriod: 100,
    });
    // p1: 1000 + 100 + 100 = 1200; p2: 1200 + 120 + 100 = 1420
    expect(withContrib.finalBalance).toBeCloseTo(1420, 4);
    expect(withContrib.totalContributions).toBeCloseTo(200, 4);
  });

  it("detects global sessions and overlaps across weekday and weekend UTC times", () => {
    // Wednesday 2026-01-07 14:00 UTC -> London + New York overlap active (peak)
    const wedPeak = computeGlobalSessionsState(new Date("2026-01-07T14:00:00Z"));
    expect(wedPeak.isWeekendClosed).toBe(false);
    expect(wedPeak.sessions.find((s) => s.code === "LDN")?.isOpen).toBe(true);
    expect(wedPeak.sessions.find((s) => s.code === "NYC")?.isOpen).toBe(true);
    expect(wedPeak.sessions.find((s) => s.code === "TYO")?.isOpen).toBe(false);
    expect(wedPeak.overlaps.find((o) => o.id === "ldn-nyc")?.active).toBe(true);
    expect(wedPeak.overlaps.find((o) => o.id === "tyo-ldn")?.active).toBe(false);

    // Wednesday 2026-01-07 08:30 UTC -> Tokyo-London overlap active
    const wedTyoLdn = computeGlobalSessionsState(new Date("2026-01-07T08:30:00Z"));
    expect(wedTyoLdn.overlaps.find((o) => o.id === "tyo-ldn")?.active).toBe(true);
    expect(wedTyoLdn.sessions.find((s) => s.code === "TYO")?.isOpen).toBe(true);
    expect(wedTyoLdn.sessions.find((s) => s.code === "LDN")?.isOpen).toBe(true);

    // Saturday 2026-01-10 12:00 UTC -> Weekend closed
    const sat = computeGlobalSessionsState(new Date("2026-01-10T12:00:00Z"));
    expect(sat.isWeekendClosed).toBe(true);
    expect(sat.sessions.every((s) => !s.isOpen)).toBe(true);
    expect(sat.overlaps.every((o) => !o.active)).toBe(true);

    expect(formatCountdownMs(3661_000)).toBe("01:01:01");
  });

  it("renders /tools page cleanly in AR (RTL) and EN (LTR) with tabular-nums", () => {
    const ar = renderWithProviders(<ToolsHubPage />, "ar");
    const rootAr = ar.container.firstElementChild as HTMLElement;
    expect(rootAr.getAttribute("dir")).toBe("rtl");
    expect(screen.getByTestId("global-sessions-clock")).toBeTruthy();
    expect(screen.getByTestId("calc-position-panel")).toBeTruthy();
    expect(ar.container.querySelector(".tabular-nums")).toBeTruthy();

    // Switch calculator tabs
    fireEvent.click(screen.getByRole("tab", { name: /العائد للمخاطرة/i }));
    expect(screen.getByTestId("calc-rr-panel")).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: /نقاط البيفوت/i }));
    expect(screen.getByTestId("calc-pivots-panel")).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: /النمو المركب/i }));
    expect(screen.getByTestId("calc-compound-panel")).toBeTruthy();
    ar.unmount();

    const en = renderWithProviders(<ToolsHubPage />, "en");
    const rootEn = en.container.firstElementChild as HTMLElement;
    expect(rootEn.getAttribute("dir")).toBe("ltr");
    expect(screen.getByText(/Trading Calculators Hub/i)).toBeTruthy();
    expect(en.container.querySelector(".tabular-nums")).toBeTruthy();
  });
});
