import { describe, it, expect, beforeEach, vi, afterEach } from "vitest";
import { render, fireEvent, screen, waitFor, act, within } from "@testing-library/react";
import * as React from "react";
import fs from "node:fs";
import path from "node:path";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const mockNowMs = Date.UTC(2026, 11, 18, 12, 0, 0);
const mockRouterPush = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockRouterPush, replace: vi.fn(), prefetch: vi.fn() }),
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
      supportsWs: false,
    })),
    fetchUnifiedQuote: vi.fn(async () => null),
    fetchMarketCalendar: vi.fn(async () => []),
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
  setPaneOptions: vi.fn(),
  setScrollEnabled: vi.fn(),
  isScrollEnabled: vi.fn(() => true),
  resetData: vi.fn(),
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
  overrideIndicator: vi.fn(),
  removeIndicator: vi.fn(),
  createOverlay: vi.fn(() => "ov-1"),
  overrideOverlay: vi.fn(),
  removeOverlay: vi.fn(),
  getDataList: vi.fn(() => []),
  getVisibleRange: vi.fn(() => ({ from: 0, to: 10 })),
  getBarSpace: vi.fn(() => 10),
  getSize: vi.fn(() => ({ width: 375, height: 520 })),
  getDom: vi.fn(() => null),
  getConvertPictureUrl: vi.fn(() => "data:image/png;base64,abc"),
  convertToPixel: vi.fn(() => [{ x: 180, y: 200 }]),
  convertFromPixel: vi.fn((pts: Array<{ x?: number; y?: number }>) => {
    const py = pts?.[0]?.y ?? 200;
    return [{ value: 65000 - py * 10, timestamp: mockNowMs, dataIndex: 1 }];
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
import { useDrawingStore } from "@/lib/stores/drawing-store";
import { LocaleProvider } from "@/lib/locale";
import { ToastProvider } from "@/lib/toast";
import { TopBar, MobileNav } from "@/components/layout/shell";
import { DrawingRail } from "@/components/chart/DrawingRail";
import { ChartSettingsGear, DateRangeBar, FoldChip } from "@/components/chart/nav";
import { DrawingPropertiesBar } from "@/components/chart/DrawingPropertiesBar";
import { SymbolSearchModal } from "@/components/chart/SymbolSearchModal";
import { IndicatorsModal } from "@/components/indicators/IndicatorsModal";
import { KLineChartAdapter } from "@/components/chart/KLineChartAdapter";
import { MobileBottomSheet } from "@/components/ui/MobileBottomSheet";
import {
  MOBILE_MODE_STORAGE_KEY,
  resolveDefaultMobileMode,
  computeCandleInspectionMetrics,
  computeTapInspectCardPosition,
  computeInitialOffsetCrosshair,
  computeOffsetCrosshairPoint,
  computeMagnifierLoupePosition,
} from "@/lib/mobile-chart-ux";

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

function setViewport(width: number, height: number) {
  Object.defineProperty(window, "innerWidth", { writable: true, configurable: true, value: width });
  Object.defineProperty(window, "innerHeight", { writable: true, configurable: true, value: height });
  window.dispatchEvent(new Event("resize"));
}

describe("Phase 2D — Dedicated Mobile-First Experience", () => {
  beforeEach(() => {
    localStorage.clear();
    useDrawingStore.getState().resetDrawings();
    vi.clearAllMocks();
    setViewport(375, 812);
  });

  afterEach(() => {
    setViewport(1024, 768);
  });

  it("defaults phones (< md) to Simple mobile mode, remembers per device, and toggles via More", async () => {
    expect(resolveDefaultMobileMode(375, null)).toBe("simple");
    expect(resolveDefaultMobileMode(375, "advanced")).toBe("advanced");
    expect(resolveDefaultMobileMode(1280, null)).toBe("advanced");

    function Probe() {
      const { mobileSimpleMode, drawingRailCollapsed } = useChartStore();
      return (
        <>
          <span data-testid="mobile-simple">{String(mobileSimpleMode)}</span>
          <span data-testid="rail-collapsed">{String(drawingRailCollapsed)}</span>
          <MobileNav />
          <DrawingRail />
        </>
      );
    }

    render(
      <Wrapper>
        <Probe />
      </Wrapper>
    );

    await waitFor(() => {
      expect(screen.getByTestId("mobile-simple").textContent).toBe("true");
      expect(screen.getByTestId("rail-collapsed").textContent).toBe("true");
    });

    // Open More bottom sheet and toggle Simple -> Advanced
    fireEvent.click(screen.getByRole("button", { name: "More" }));
    const toggleBtn = await screen.findByTestId("mobile-mode-toggle");
    expect(toggleBtn.textContent).toContain("Advanced");
    fireEvent.click(toggleBtn);

    expect(screen.getByTestId("mobile-simple").textContent).toBe("false");
    expect(localStorage.getItem(MOBILE_MODE_STORAGE_KEY)).toBe("advanced");
  });

  it("renders compact 1-row mobile header with Symbol pill, timeframe chip, AI button, and overflow menu", async () => {
    const aiSpy = vi.fn();
    render(
      <Wrapper>
        <TopBar onAIAnalysis={aiSpy} />
        <SymbolSearchModal />
      </Wrapper>
    );

    const mobileHeader = screen.getByTestId("mobile-topbar");
    expect(mobileHeader).toBeTruthy();

    const symPill = screen.getByTestId("mobile-symbol-pill");
    const tfChip = screen.getByTestId("mobile-tf-chip");
    const aiBtn = screen.getByTestId("mobile-ai-btn");
    const overflowBtn = screen.getByTestId("mobile-overflow-btn");

    // AI quick button triggers callback
    fireEvent.click(aiBtn);
    expect(aiSpy).toHaveBeenCalledTimes(1);

    // Timeframe quick-chip opens swipeable bottom sheet
    fireEvent.click(tfChip);
    expect(await screen.findByTestId("mobile-timeframe-sheet")).toBeTruthy();

    // Overflow button opens overflow sheet
    fireEvent.click(overflowBtn);
    expect(await screen.findByTestId("mobile-overflow-sheet")).toBeTruthy();

    // Symbol pill opens SymbolSearchModal as mobile bottom sheet
    fireEvent.click(symPill);
    expect(await screen.findByTestId("mobile-symbol-search-sheet")).toBeTruthy();
  });

  it("renders native 5-button MobileNav with 44px+ touch targets and quick access to Chart/AI", async () => {
    render(
      <Wrapper>
        <MobileNav />
      </Wrapper>
    );

    const nav = screen.getByTestId("mobile-bottom-nav");
    const buttons = nav.querySelectorAll("button");
    expect(buttons.length).toBe(5);
    const labels = Array.from(buttons).map((b) => b.getAttribute("aria-label"));
    expect(labels).toEqual(["Watchlist", "Indicators", "Draw", "Alerts", "More"]);
    buttons.forEach((btn) => {
      expect(btn.className).toContain("min-h-[44px]");
      expect(btn.className).toContain("min-w-[44px]");
    });

    // More sheet contains quick access links to Chart and AI Copilot
    fireEvent.click(screen.getByRole("button", { name: "More" }));
    const sheet = await screen.findByTestId("mobile-more-sheet");
    expect(sheet.querySelector('a[href="/chart"]')).toBeTruthy();
    expect(sheet.querySelector('a[href="/ai"]')).toBeTruthy();

    // Draw button lazy-loads MobileDrawToolsSheet
    fireEvent.click(screen.getByRole("button", { name: "Draw" }));
    expect(await screen.findByTestId("mobile-draw-tools-sheet")).toBeTruthy();
  });

  it("supports swipe-to-close on MobileBottomSheet and renders ChartSettings, DateRangeBar, DrawingPropertiesBar, FoldChip, and IndicatorsModal as bottom sheets on < md", async () => {
    const onCloseSpy = vi.fn();
    render(
      <MobileBottomSheet open onClose={onCloseSpy} title="Test Sheet" testId="swipe-sheet">
        <div>Body</div>
      </MobileBottomSheet>
    );

    const handle = screen.getByTestId("swipe-sheet-handle");
    fireEvent.touchStart(handle, { touches: [{ clientY: 100 }] });
    fireEvent.touchMove(handle, { touches: [{ clientY: 210 }] });
    fireEvent.touchEnd(handle);
    expect(onCloseSpy).toHaveBeenCalledTimes(1);

    function SheetProbe() {
      const {
        addDrawing,
        setSelectedDrawingId,
        setMobileDateRangeOpen,
        setIndicatorsModalOpen,
        addCustomScriptToChart,
      } = useChartStore();
      const didInit = React.useRef(false);
      React.useEffect(() => {
        if (didInit.current) return;
        didInit.current = true;
        addDrawing({
          id: "d-mob-1",
          tool: "trendline",
          symbol: "BTCUSDT",
          points: [
            { timestamp: mockNowMs - 3_600_000, value: 64000 },
            { timestamp: mockNowMs, value: 64500 },
          ],
          color: "#7c3aed",
          visible: true,
        });
        setSelectedDrawingId("d-mob-1");
        addCustomScriptToChart({
          title: "MobTool",
          overlay: true,
          scriptKind: "indicator",
          source: 'let len = input int "Len" = 14\nplot(close)',
          language: "mersadscript",
          inputs: { len: 14 },
          inputDefs: [{ key: "len", label: "Len", kind: "number", default: 14 }],
          result: { series: [], markers: [], alerts: [] },
        });
      }, [addDrawing, setSelectedDrawingId, addCustomScriptToChart]);

      return (
        <>
          <ChartSettingsGear />
          <DateRangeBar onOpenGoToDate={vi.fn()} />
          <DrawingPropertiesBar inline />
          <FoldChip inline />
          <IndicatorsModal />
          <button type="button" data-testid="open-range" onClick={() => setMobileDateRangeOpen(true)}>
            range
          </button>
          <button type="button" data-testid="open-ind" onClick={() => setIndicatorsModalOpen(true)}>
            ind
          </button>
        </>
      );
    }

    render(
      <Wrapper>
        <SheetProbe />
      </Wrapper>
    );

    // ChartSettings -> bottom sheet
    fireEvent.click(screen.getByRole("button", { name: "Chart settings" }));
    expect(await screen.findByTestId("mobile-chart-settings-sheet")).toBeTruthy();

    // DateRangeBar -> bottom sheet
    fireEvent.click(screen.getByTestId("open-range"));
    expect(await screen.findByTestId("mobile-date-range-sheet")).toBeTruthy();

    // DrawingPropertiesBar -> compact pill -> bottom sheet
    fireEvent.click(screen.getByText("Style"));
    expect(await screen.findByTestId("mobile-drawing-properties-sheet")).toBeTruthy();

    // IndicatorsModal -> bottom sheet
    fireEvent.click(screen.getByTestId("open-ind"));
    expect(await screen.findByTestId("mobile-indicators-sheet")).toBeTruthy();

    // FoldChip expanded -> bottom sheet, then ScriptInputsForm -> bottom sheet
    fireEvent.click(screen.getByRole("button", { name: /Indicators/i }));
    const foldSheet = await screen.findByTestId("mobile-foldchip-sheet");
    expect(foldSheet).toBeTruthy();

    fireEvent.click(within(foldSheet).getByRole("button", { name: "Script settings" }));
    expect(await screen.findByTestId("mobile-script-inputs-sheet")).toBeTruthy();
  });

  it("computes Tap-to-Inspect candle metrics, opposite-finger placement, offset crosshair delta, and magnifier loupe coords accurately", () => {
    const metrics = computeCandleInspectionMetrics({
      timestamp: mockNowMs,
      open: 100,
      high: 112,
      low: 96,
      close: 108,
      volume: 54000,
    });
    expect(metrics.delta).toBe(8);
    expect(metrics.deltaPct).toBeCloseTo(8, 4);
    expect(metrics.range).toBe(16);
    expect(metrics.isUp).toBe(true);

    // Tap on left half -> card placed on right side away from finger
    const posRight = computeTapInspectCardPosition(60, 200, 375, 520);
    expect(posRight.side).toBe("right");
    expect(posRight.left).toBeGreaterThan(140);

    // Tap on right half -> card placed on left side away from finger
    const posLeft = computeTapInspectCardPosition(320, 200, 375, 520);
    expect(posLeft.side).toBe("left");
    expect(posLeft.left).toBeLessThan(30);

    // Initial offset crosshair is 48px above finger
    const init = computeInitialOffsetCrosshair(180, 260, 375, 520, 48);
    expect(init.x).toBe(180);
    expect(init.y).toBe(212);

    // Dragging shifts crosshair by exact delta without panning
    const shifted = computeOffsetCrosshairPoint(180, 260, 210, 230, init.x, init.y, 375, 520);
    expect(shifted.x).toBe(210);
    expect(shifted.y).toBe(182);

    // Magnifier loupe floats above finger inside bounds
    const loupe = computeMagnifierLoupePosition(190, 280, 375, 520, 96);
    expect(loupe.top).toBeLessThan(280 - 96);
    expect(loupe.left).toBeGreaterThanOrEqual(10);
  });

  it("renders mobile legend pill/sheet, Tap-to-Inspect candle card, Offset Crosshair, Loupe, Angle-Lock, and Undo·Cancel·Done pill in KLineChartAdapter", async () => {
    function AdapterProbe() {
      const { addIndicator, setSelectedTool } = useChartStore();
      const didInit = React.useRef(false);
      React.useEffect(() => {
        if (didInit.current) return;
        didInit.current = true;
        addIndicator("ema");
      }, [addIndicator]);
      return (
        <>
          <button type="button" data-testid="pick-trend" onClick={() => setSelectedTool("trendline")}>
            trend
          </button>
          <div style={{ width: 375, height: 520 }}>
            <KLineChartAdapter
              paneId="mersadx-chart"
              paneIndex={0}
              isPrimary
              isFocusedPane
              symbol="BTCUSDT"
              interval="1h"
              chartType="candles"
            />
          </div>
        </>
      );
    }

    render(
      <Wrapper>
        <AdapterProbe />
      </Wrapper>
    );

    // Wait for klines to load and mobile legend pill to render
    const legPill = await screen.findByTestId("mobile-legend-pill");
    fireEvent.click(legPill);
    expect(await screen.findByTestId("mobile-legend-sheet")).toBeTruthy();
    fireEvent.keyDown(window, { key: "Escape" });

    const stage = screen.getByTestId("mobile-legend-pill").parentElement!;
    Object.defineProperty(stage, "getBoundingClientRect", {
      value: () => ({ left: 0, top: 0, width: 375, height: 520, right: 375, bottom: 520 }),
    });

    // Quick tap triggers Tap-to-Inspect candle card away from finger
    fireEvent.touchStart(stage, { touches: [{ clientX: 70, clientY: 240 }] });
    fireEvent.touchEnd(stage, { changedTouches: [{ clientX: 70, clientY: 240 }] });
    expect(await screen.findByTestId("mobile-candle-inspect-card")).toBeTruthy();

    // Long press (>= 380ms) activates Offset Crosshair & disables chart scroll during drag
    vi.useFakeTimers();
    fireEvent.touchStart(stage, { touches: [{ clientX: 160, clientY: 260 }] });
    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(screen.getByTestId("mobile-offset-crosshair")).toBeTruthy();
    expect(mockChartInstance.setScrollEnabled).toHaveBeenCalledWith(false);

    fireEvent.touchMove(stage, { touches: [{ clientX: 195, clientY: 230 }] });
    fireEvent.touchEnd(stage, { changedTouches: [{ clientX: 195, clientY: 230 }] });
    expect(mockChartInstance.setScrollEnabled).toHaveBeenCalledWith(true);
    vi.useRealTimers();

    // Drawing mode shows sticky Angle-Lock + Undo · Cancel · Done pill & touch shows circular loupe
    fireEvent.click(screen.getByTestId("pick-trend"));
    const drawPill = await screen.findByTestId("mobile-drawing-pill");
    expect(drawPill.textContent).toContain("45°");
    expect(drawPill.textContent).toContain("Undo");
    expect(drawPill.textContent).toContain("Cancel");
    expect(drawPill.textContent).toContain("Done");

    fireEvent.touchStart(stage, { touches: [{ clientX: 180, clientY: 280 }] });
    expect(screen.getByTestId("mobile-magnifier-loupe")).toBeTruthy();
    fireEvent.touchEnd(stage, { changedTouches: [{ clientX: 180, clientY: 280 }] });

    // Angle-Lock toggle works
    const angleBtn = screen.getByRole("button", { name: /45°/ });
    fireEvent.click(angleBtn);
    expect(angleBtn.getAttribute("aria-pressed")).toBe("true");
  });

  it("auto-hides MobileNav chrome in mobile landscape and exposes upgraded PWA manifest.webmanifest", () => {
    setViewport(780, 390);
    render(
      <Wrapper>
        <TopBar />
        <MobileNav />
      </Wrapper>
    );

    expect(screen.queryByTestId("mobile-bottom-nav")).toBeNull();
    expect(screen.getByTestId("mobile-landscape-reveal")).toBeTruthy();

    const manifestPath = path.resolve(__dirname, "../app/manifest.webmanifest");
    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    expect(manifest.start_url).toBe("/chart?source=app");
    expect(manifest.icons).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ sizes: "192x192", purpose: "maskable" }),
        expect.objectContaining({ sizes: "512x512", purpose: "maskable" }),
      ])
    );
    expect(manifest.shortcuts).toHaveLength(3);
    expect(manifest.shortcuts.map((s: any) => s.short_name)).toEqual(["Chart", "Markets", "Screener"]);
  });
});
