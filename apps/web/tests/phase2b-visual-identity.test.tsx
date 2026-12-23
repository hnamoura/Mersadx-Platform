import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, fireEvent, screen, waitFor } from "@testing-library/react";
import * as React from "react";
import fs from "node:fs";
import path from "node:path";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const mockNowMs = Date.UTC(2026, 11, 18, 12, 0, 0);

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/chart",
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/lib/market-data", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/market-data")>();
  return {
    ...actual,
    fetchUnifiedKlines: vi.fn(async () => ({
      klines: [
        {
          openTime: mockNowMs - 3_600_000,
          open: 64000,
          high: 64500,
          low: 63800,
          close: 64250,
          volume: 1250000,
        },
        {
          openTime: mockNowMs,
          open: 64250,
          high: 64800,
          low: 64100,
          close: 64620,
          volume: 980000,
        },
      ],
      source: "Mock",
      delayed: false,
    })),
    fetchUnifiedQuote: vi.fn(async () => null),
    fetchMarketCalendar: vi.fn(async () => [
      {
        id: "ev-cpi",
        titleAr: "مؤشر أسعار المستهلك",
        titleEn: "US CPI YoY",
        country: "USD",
        impact: "high",
        dateMs: mockNowMs - 1_800_000,
        forecast: "2.9%",
        previous: "3.0%",
      },
      {
        id: "ev-core",
        titleAr: "التضخم الأساسي",
        titleEn: "Core CPI MoM",
        country: "USD",
        impact: "medium",
        dateMs: mockNowMs - 1_200_000,
        forecast: "0.3%",
        previous: "0.3%",
      },
      {
        id: "ev-fomc",
        titleAr: "قرار الفائدة",
        titleEn: "FOMC Rate Decision",
        country: "USD",
        impact: "high",
        dateMs: mockNowMs,
        forecast: "4.50%",
        previous: "4.50%",
      },
    ]),
  };
});

vi.mock("@/lib/supabase", () => ({
  getSupabaseClient: () => null,
  isSupabaseConfigured: () => false,
  ensureUserProfile: vi.fn(async () => null),
  fetchDefaultWorkspace: vi.fn(async () => null),
  saveDefaultWorkspace: vi.fn(async () => {}),
  fetchUserPreferences: vi.fn(async () => null),
  saveUserPreferences: vi.fn(async () => {}),
}));

const mockChartInstance = {
  setLocale: vi.fn(),
  setTimezone: vi.fn(),
  setStyles: vi.fn(),
  setSymbol: vi.fn(),
  setPeriod: vi.fn(),
  setFormatter: vi.fn(),
  setDecimalFold: vi.fn(),
  setThousandsSeparator: vi.fn(),
  setBarSpace: vi.fn(),
  setDataLoader: vi.fn((loader: { getBars?: (params: any) => void }) => {
    void Promise.resolve().then(() => {
      loader?.getBars?.({
        type: "init",
        callback: () => {},
      });
    });
  }),
  setLayoutOptions: vi.fn(),
  overrideYAxis: vi.fn(),
  resize: vi.fn(),
  subscribeAction: vi.fn(),
  unsubscribeAction: vi.fn(),
  createIndicator: vi.fn(() => "ind-1"),
  removeIndicator: vi.fn(),
  createOverlay: vi.fn(() => "ov-1"),
  removeOverlay: vi.fn(),
  getDataList: vi.fn(() => []),
  getVisibleRange: vi.fn(() => ({ from: 0, to: 10 })),
  getBarSpace: vi.fn(() => 10),
  getSize: vi.fn(() => ({ width: 800, height: 480 })),
  getConvertPictureUrl: vi.fn(() => "data:image/png;base64,abc"),
  convertToPixel: vi.fn((pts: Array<{ timestamp?: number }>) => {
    const ts = pts?.[0]?.timestamp ?? 0;
    if (ts === mockNowMs) return [{ x: 420, y: 120 }];
    // Two closely spaced events within 28px so they stack into one cluster
    if (ts === mockNowMs - 1_800_000) return [{ x: 180, y: 120 }];
    return [{ x: 192, y: 120 }];
  }),
  scrollToRealTime: vi.fn(),
  zoomAtCoordinate: vi.fn(),
  scrollByDistance: vi.fn(),
  scrollToTimestamp: vi.fn(),
  setOffsetRightDistance: vi.fn(),
  setLeftMinVisibleBarCount: vi.fn(),
  setRightMinVisibleBarCount: vi.fn(),
};

vi.mock("klinecharts", () => ({
  init: vi.fn(() => mockChartInstance),
  dispose: vi.fn(),
  registerLocale: vi.fn(),
  registerIndicator: vi.fn(),
  registerOverlay: vi.fn(),
  registerFigure: vi.fn(),
}));

import { ChartProvider, useChartStore } from "@/lib/store";
import { LocaleProvider } from "@/lib/locale";
import { ToastProvider } from "@/lib/toast";
import { ChartSettingsGear } from "@/components/chart/nav";
import { KLineChartAdapter, buildChartStyles } from "@/components/chart/KLineChartAdapter";
import { TopBar, Watchlist } from "@/components/layout/shell";
import { DrawingRail } from "@/components/chart/DrawingRail";
import {
  clusterMacroEventPins,
  getMarketStatusMeta,
  resolveCanvasPalette,
} from "@/lib/chart-visual";

function Wrapper({ children }: { children: React.ReactNode }) {
  const [queryClient] = React.useState(
    () => new QueryClient({ defaultOptions: { queries: { retry: false } } })
  );
  return (
    <QueryClientProvider client={queryClient}>
      <LocaleProvider defaultLocale="en">
        <ToastProvider>
          <ChartProvider>{children}</ChartProvider>
        </ToastProvider>
      </LocaleProvider>
    </QueryClientProvider>
  );
}

describe("Phase 2B — Visual Identity & Adaptive 60fps Liquid Glass UI", () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute("data-surface-style");
    vi.clearAllMocks();
  });

  it("enforces canonical Obsidian Liquid Glass CSS, no blur-on-blur rule, reduced-transparency fallbacks, and IBM Plex font pairing", () => {
    const css = fs.readFileSync(path.resolve(__dirname, "../app/globals.css"), "utf8");
    expect(css).toContain(".glass-app-bg");
    expect(css).toContain(".glass-bar");
    expect(css).toContain(".glass-panel");
    expect(css).toContain(".glass-floating");
    expect(css).toContain(".glass-surface");
    expect(css).toContain(".glass-surface-elevated");
    expect(css).toContain(".glass-chip");
    expect(css).toContain(".glass-chip-active");
    expect(css).toContain(".glass-input");
    expect(css).toContain("backdrop-filter: blur(18px) saturate(150%);");
    expect(css).toContain("backdrop-filter: blur(20px) saturate(145%);");
    expect(css).toContain("backdrop-filter: blur(28px) saturate(160%);");
    expect(css).toContain("@supports not (backdrop-filter: blur(1px))");
    expect(css).toContain("@media (prefers-reduced-transparency: reduce)");
    expect(css).toContain('[data-surface-style="solid"]');
    expect(css).toContain('[data-surface-style="oled"]');
    expect(css).toContain("--font-ibm-plex-mono");
    expect(css).toContain("--font-readex");

    const layout = fs.readFileSync(path.resolve(__dirname, "../app/layout.tsx"), "utf8");
    expect(layout).not.toContain("next/font/google");
    expect(layout).toContain("@fontsource-variable/inter");
    expect(layout).toContain("@fontsource/ibm-plex-sans-arabic");
    expect(layout).toContain("@fontsource/readex-pro");
    expect(layout).toContain("@fontsource/ibm-plex-mono");
    expect(layout).toContain("mersadx:surface-style");
    expect(layout).toContain("data-surface-style");
  });

  it("persists Surface Style (Liquid Glass / Solid Crisp / OLED Pure Black) in store & Chart Settings and resets cleanly", () => {
    function SurfaceProbe() {
      const { surfaceStyle, chartThemePreset } = useChartStore();
      return (
        <div>
          <span data-testid="surface-val">{surfaceStyle}</span>
          <span data-testid="preset-val">{chartThemePreset}</span>
          <ChartSettingsGear />
        </div>
      );
    }

    const { unmount } = render(
      <Wrapper>
        <SurfaceProbe />
      </Wrapper>
    );

    expect(screen.getByTestId("surface-val").textContent).toBe("glass");

    fireEvent.click(screen.getByLabelText("Chart settings"));
    const solidBtn = screen.getByRole("button", { name: "Solid Crisp" });
    fireEvent.click(solidBtn);

    expect(screen.getByTestId("surface-val").textContent).toBe("solid");
    expect(localStorage.getItem("mersadx:surface-style")).toBe("solid");
    expect(document.documentElement.getAttribute("data-surface-style")).toBe("solid");

    const oledBtn = screen.getByRole("button", { name: "OLED Black" });
    fireEvent.click(oledBtn);
    expect(screen.getByTestId("surface-val").textContent).toBe("oled");
    expect(localStorage.getItem("mersadx:surface-style")).toBe("oled");
    expect(document.documentElement.getAttribute("data-surface-style")).toBe("oled");

    // Remount and confirm persisted hydration
    unmount();
    render(
      <Wrapper>
        <SurfaceProbe />
      </Wrapper>
    );
    expect(screen.getByTestId("surface-val").textContent).toBe("oled");

    // Reset defaults restores Liquid Glass & Auto canvas preset
    fireEvent.click(screen.getByLabelText("Chart settings"));
    fireEvent.click(screen.getByRole("button", { name: "Reset Defaults" }));
    expect(screen.getByTestId("surface-val").textContent).toBe("glass");
    expect(screen.getByTestId("preset-val").textContent).toBe("default");
  });

  it("synchronizes Auto/OLED/Navy/Paper canvas palettes, constrains Y-axis to 58px-72px, and disables overlapping canvas OHLC tooltip", () => {
    const autoOled = resolveCanvasPalette({ theme: "dark", preset: "default", surfaceStyle: "oled" });
    expect(autoOled.bgSurface).toBe("#000000");
    expect(autoOled.yAxisWidth).toBeGreaterThanOrEqual(58);
    expect(autoOled.yAxisWidth).toBeLessThanOrEqual(72);

    const navy = resolveCanvasPalette({ theme: "dark", preset: "midnight", surfaceStyle: "glass" });
    expect(navy.bgSurface).toBe("#0a1020");

    const paper = resolveCanvasPalette({ theme: "dark", preset: "paper", surfaceStyle: "glass" });
    expect(paper.bgSurface).toBe("#fbf7ee");
    expect(paper.isDark).toBe(false);

    for (const density of ["compact", "comfortable", "large"] as const) {
      const styles = buildChartStyles(
        "candles",
        "dark",
        true,
        true,
        null,
        null,
        "solid",
        1,
        true,
        density,
        "default",
        "glass"
      );
      expect(styles.yAxis.size).toBeGreaterThanOrEqual(58);
      expect(styles.yAxis.size).toBeLessThanOrEqual(72);
      expect(styles.candle.tooltip.showRule).toBe("none");
      expect(styles.yAxis.tickText.family).toContain("IBM Plex Mono");
    }
  });

  it("computes market status pills and clusters adjacent economic-event pins without overlap", () => {
    expect(getMarketStatusMeta("BTCUSDT", "live").tone).toBe("green");
    expect(getMarketStatusMeta("AAPL", "delayed", Date.UTC(2026, 11, 16, 15, 0)).key).toBe("delayed");
    expect(getMarketStatusMeta("AAPL", "delayed", Date.UTC(2026, 11, 19, 15, 0)).key).toBe("closed");
    expect(getMarketStatusMeta("BTCUSDT", "reconnecting").key).toBe("reconnecting");

    const clusters = clusterMacroEventPins(
      [
        {
          id: "1",
          code: "US CPI",
          titleAr: "تضخم",
          titleEn: "US CPI",
          country: "USD",
          impact: "medium",
          timestamp: 1,
          x: 100,
        },
        {
          id: "2",
          code: "CORE",
          titleAr: "أساسي",
          titleEn: "Core CPI",
          country: "USD",
          impact: "high",
          timestamp: 2,
          x: 112,
        },
        {
          id: "3",
          code: "FOMC",
          titleAr: "فائدة",
          titleEn: "FOMC",
          country: "USD",
          impact: "high",
          timestamp: 3,
          x: 240,
        },
      ],
      28
    );
    expect(clusters).toHaveLength(2);
    expect(clusters[0].events).toHaveLength(2);
    expect(clusters[0].highestImpact).toBe("high");
    expect(clusters[1].events).toHaveLength(1);
  });

  it("renders unified translucent OHLC status line above opaque chart canvas and hover-only stacked macro tooltips", async () => {
    const { container } = render(
      <Wrapper>
        <div className="h-[520px] w-[900px]">
          <KLineChartAdapter symbol="BTCUSDT" interval="1h" chartType="candles" isPrimary />
        </div>
      </Wrapper>
    );

    const statusLine = screen.getByTestId("ohlc-status-line");
    expect(statusLine.className).toContain("liquid-pill");
    expect(statusLine.textContent).toContain("BTCUSDT");
    expect(statusLine.textContent).toContain("1h");
    expect(statusLine.textContent).toContain("Live");

    // Chart canvas container itself remains 100% opaque (no liquid-glass / backdrop-blur)
    const chartEl = container.querySelector("#mersadx-chart");
    expect(chartEl).toBeTruthy();
    expect(chartEl?.className).not.toContain("liquid-glass");
    expect(chartEl?.className).not.toContain("backdrop-blur");

    // Wait for candles + calendar macro pins to load & cluster into 1 stacked cluster (2 events)
    await waitFor(() => {
      expect(statusLine.textContent).toContain("64,620.00");
      expect(screen.getByLabelText("2 economic events")).toBeTruthy();
    });

    const stackedBtn = screen.getByLabelText("2 economic events");
    expect(screen.queryByText("US CPI YoY")).toBeNull();

    fireEvent.mouseEnter(stackedBtn);
    expect(screen.getByText("US CPI YoY")).toBeTruthy();
    expect(screen.getByText("Core CPI MoM")).toBeTruthy();

    fireEvent.mouseLeave(stackedBtn);
    expect(screen.queryByText("US CPI YoY")).toBeNull();
  });

  it("uses compact 40px TopBar and 44px-48px overflow-x-hidden left/right rails", () => {
    const { container } = render(
      <Wrapper>
        <TopBar />
        <DrawingRail />
        <Watchlist />
      </Wrapper>
    );

    const topHeader = container.querySelector("header");
    expect(topHeader?.className).toContain("h-10");
    expect(topHeader?.className).toContain("no-scrollbar");

    const drawingRail = screen.getByLabelText("Drawing tools");
    expect(drawingRail.className).toContain("w-11");
    expect(drawingRail.className).toContain("overflow-x-hidden");

    const rightRail = screen.getByLabelText("Right Icon Rail");
    expect(rightRail.className).toContain("w-11");
    expect(rightRail.className).toContain("overflow-x-hidden");
    expect(rightRail.className).toContain("no-scrollbar");
  });
});
