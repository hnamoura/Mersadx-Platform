import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, fireEvent, screen, waitFor } from "@testing-library/react";
import * as React from "react";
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
  getSize: vi.fn(() => ({ width: 900, height: 460 })),
  getDom: vi.fn(() => null),
  getConvertPictureUrl: vi.fn(() => "data:image/png;base64,abc"),
  convertToPixel: vi.fn((pts: Array<{ value?: number; timestamp?: number }>) => {
    const v = pts?.[0]?.value;
    if (typeof v === "number") return [{ x: 400, y: 185 }];
    return [{ x: 400, y: 185 }];
  }),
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
import { LocaleProvider } from "@/lib/locale";
import { ToastProvider } from "@/lib/toast";
import { ChartSettingsGear, ChartNav } from "@/components/chart/nav";
import { KLineChartAdapter, buildChartStyles } from "@/components/chart/KLineChartAdapter";
import { TopBar, Watchlist, Footer } from "@/components/layout/shell";
import { OrderBookTape } from "@/components/chart/OrderBookTape";
import { useMarketStore } from "@/lib/stores/market-store";
import { usePaperStore } from "@/lib/stores/paper-store";
import { useCustomScriptsStore } from "@/lib/stores/custom-scripts-store";
import { useIndicatorStore } from "@/lib/stores/indicator-store";
import { useDrawingStore } from "@/lib/stores/drawing-store";
import { OnboardingChecklist } from "@/components/chart/OnboardingChecklist";
import {
  clampContextMenuPosition,
  snapToNearestEdge,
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

describe("Phase 2C — Chart Controls, Grouped Chrome & Daily QoL", () => {
  beforeEach(() => {
    localStorage.clear();
    useMarketStore.getState().resetMarket();
    usePaperStore.getState().resetPaper();
    useCustomScriptsStore.getState().resetCustomScripts();
    useIndicatorStore.getState().resetIndicators();
    useDrawingStore.getState().resetDrawings();
    vi.clearAllMocks();
  });

  it("renders stacked Quick Refresh + 7-tab draggable Chart Settings modal with live preview, Glass Candles, and appearance templates", () => {
    function Probe() {
      const { glassCandles, appearanceTemplates, watermarkText, chartActionsRef } = useChartStore();
      React.useEffect(() => {
        chartActionsRef.current = {
          zoomIn: vi.fn(),
          zoomOut: vi.fn(),
          scrollLeft: vi.fn(),
          scrollRight: vi.fn(),
          resetView: vi.fn(),
          exportImage: vi.fn(),
          clearOverlays: vi.fn(),
          refreshChartData: vi.fn(),
        };
      }, [chartActionsRef]);
      return (
        <div>
          <span data-testid="glass-flag">{String(glassCandles)}</span>
          <span data-testid="tpl-count">{appearanceTemplates.length}</span>
          <span data-testid="wm-text">{watermarkText}</span>
          <ChartSettingsGear />
        </div>
      );
    }

    render(
      <Wrapper>
        <Probe />
      </Wrapper>
    );

    const stack = screen.getByTestId("chart-settings-stack");
    const refreshBtn = screen.getByLabelText("Quick Chart Refresh");
    const settingsBtn = screen.getByLabelText("Chart settings");
    expect(stack.contains(refreshBtn)).toBe(true);
    expect(stack.contains(settingsBtn)).toBe(true);

    fireEvent.click(settingsBtn);

    const modal = screen.getByTestId("chart-settings-modal");
    expect(modal).toBeTruthy();
    expect(screen.getByTestId("live-candle-preview")).toBeTruthy();

    // All 7 tabs exist
    for (const tabLabel of [
      "Candles/Symbol",
      "Info/Status Line",
      "Scales & Lines",
      "Canvas",
      "Trading",
      "Alerts",
      "Events",
    ]) {
      expect(screen.getByRole("tab", { name: tabLabel })).toBeTruthy();
    }

    // Glass Candles defaults to true (Liquid Glass) and toggles cleanly
    expect(screen.getByTestId("glass-flag").textContent).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: /Glass Candles/i }));
    expect(screen.getByTestId("glass-flag").textContent).toBe("false");
    fireEvent.click(screen.getByRole("button", { name: /Glass Candles/i }));
    expect(screen.getByTestId("glass-flag").textContent).toBe("true");
    const glassStyles = buildChartStyles(
      "candles",
      "dark",
      true,
      true,
      "#22c55e",
      "#ef4444",
      "solid",
      1,
      true,
      "comfortable",
      "default",
      "glass",
      true
    );
    expect(glassStyles.candle.bar.upColor).toContain("rgba(");

    // Canvas tab: custom watermark + save appearance template
    fireEvent.click(screen.getByRole("tab", { name: "Canvas" }));
    const wmInput = screen.getByLabelText("Custom watermark text");
    fireEvent.change(wmInput, { target: { value: "MersadX Desk" } });
    expect(screen.getByTestId("wm-text").textContent).toBe("MersadX Desk");

    const tplInput = screen.getByPlaceholderText("New template name…");
    fireEvent.change(tplInput, { target: { value: "Night Desk" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Template" }));
    expect(Number(screen.getByTestId("tpl-count").textContent)).toBeGreaterThan(4);
  });

  it("groups secondary TopBar tools into Live/AI/Replay dropdowns and closes safely on chart click-outside or Escape", () => {
    const chartClickSpy = vi.fn();
    render(
      <Wrapper>
        <TopBar />
        <div data-testid="chart-surface" onMouseDown={chartClickSpy} onClick={chartClickSpy} />
      </Wrapper>
    );

    const liveBtn = screen.getByLabelText("Live & Followers");
    const aiMenuBtn = screen.getByLabelText("AI & Analysis menu");
    const replayBtn = screen.getByLabelText("Replay & Backtest");
    expect(liveBtn).toBeTruthy();
    expect(aiMenuBtn).toBeTruthy();
    expect(replayBtn).toBeTruthy();

    fireEvent.click(liveBtn);
    expect(screen.getByText("Browse Live Rooms")).toBeTruthy();

    // Clicking backdrop closes dropdown without triggering underlying chart mouseDown
    const backdrop = document.querySelector('[data-popover-backdrop="true"]')!;
    expect(backdrop).toBeTruthy();
    fireEvent.mouseDown(backdrop);
    expect(screen.queryByText("Browse Live Rooms")).toBeNull();
    expect(chartClickSpy).not.toHaveBeenCalled();

    // Escape closes Replay dropdown
    fireEvent.click(replayBtn);
    expect(screen.getByText("Start Bar Replay")).toBeTruthy();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByText("Start Bar Replay")).toBeNull();
  });

  it("snaps Favorites Drawing Toolbar away from 1-Click Buy/Sell and clamps right-click context menu inside viewport", () => {
    const snapped = snapToNearestEdge(10, 10, 180, 36, 900, 500, {
      pad: 10,
      rightInset: 70,
      bottomInset: 34,
      avoidTopLeftBox: { width: 220, height: 52 },
    });
    // Must not overlap top-left [0..220, 0..52]
    expect(snapped.x >= 220 || snapped.y >= 52).toBe(true);

    const clamped = clampContextMenuPosition(
      850,
      460,
      { left: 100, top: 80, width: 900, height: 500 },
      220,
      340,
      1024,
      600
    );
    expect(clamped.x).toBeLessThanOrEqual(900 - 220 - 8);
    expect(clamped.y).toBeLessThanOrEqual(600 - 80 - 340 - 8);
  });

  it("renders icon-only Favorites toolbar, Y-axis countdown beneath last-price, inline legend & sub-pane hover controls, and SL/TP drag handles", async () => {
    function SetupProbe() {
      const {
        setFavoritesBarOpen,
        addIndicator,
        placePaperOrder,
        addCustomScriptToChart,
      } = useChartStore();
      const didInitRef = React.useRef(false);
      React.useEffect(() => {
        if (didInitRef.current) return;
        didInitRef.current = true;
        setFavoritesBarOpen(true);
        addIndicator("ma");
        addIndicator("rsi");
        addCustomScriptToChart({
          title: "My Script",
          overlay: false,
          source: 'study "My Script"\nplot close',
          language: "mersadscript",
          result: { series: [], markers: [], alerts: [] },
        });
        placePaperOrder({
          symbol: "BTCUSDT",
          side: "buy",
          orderType: "market",
          qty: 0.1,
          marketPrice: 64500,
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, []);

      return (
        <div className="h-[520px] w-[960px]">
          <KLineChartAdapter symbol="BTCUSDT" interval="1h" chartType="candles" isPrimary />
        </div>
      );
    }

    render(
      <Wrapper>
        <SetupProbe />
      </Wrapper>
    );

    const favBar = await screen.findByTestId("favorites-drawing-toolbar");
    expect(favBar).toBeTruthy();
    // Icon-only strip: buttons have aria-label but no visible text label
    const trendBtn = screen.getByLabelText(/Trend Line/i);
    expect(trendBtn.textContent).toBe("");

    await waitFor(() => {
      const cd = screen.getByTestId("yaxis-countdown");
      expect(cd).toBeTruthy();
      // Positioned directly beneath convertToPixel's y=185 (185 + 12 = 197px)
      expect((cd as HTMLElement).style.top).toBe("197px");
    });

    expect(screen.getByTestId("chart-legend-rows")).toBeTruthy();

    // Sub-pane collapse & maximize controls invoke KLineChart setPaneOptions
    const collapseBtn = screen.getAllByLabelText("Collapse pane")[0];
    fireEvent.click(collapseBtn);
    expect(mockChartInstance.setPaneOptions).toHaveBeenCalledWith(
      expect.objectContaining({ state: "minimize" })
    );

    const maxBtn = screen.getAllByLabelText("Maximize pane")[0];
    fireEvent.click(maxBtn);
    expect(mockChartInstance.setPaneOptions).toHaveBeenCalledWith(
      expect.objectContaining({ state: "maximize" })
    );

    // Custom script sub-pane has `{}` Edit source button
    expect(screen.getByLabelText("Edit script source")).toBeTruthy();

    // Position missing SL & TP exposes +TP / +SL drag handles
    const handles = await screen.findByTestId("position-bracket-handles");
    expect(handles).toBeTruthy();
    const tpHandle = screen.getByLabelText("Drag to create TP");
    fireEvent.mouseDown(tpHandle, { clientY: 120 });
    fireEvent.mouseUp(window, { clientY: 90 });
  });

  it("streamlines Right Rail with + overflow pin customization, renders inline watchlist sparklines, and displays dual local + UTC clocks", () => {
    render(
      <Wrapper>
        <Watchlist />
        <Footer />
      </Wrapper>
    );

    // Pinned tabs render + overflow customization button
    const moreBtn = screen.getByLabelText("More rail tabs & customize");
    expect(moreBtn).toBeTruthy();
    expect(screen.queryByLabelText("News")).toBeNull();

    fireEvent.click(moreBtn);
    expect(screen.getByTestId("rail-overflow-popover")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Pin News"));
    expect(screen.getByLabelText("News")).toBeTruthy();

    // Dual local + UTC clocks in footer
    expect(screen.getByTestId("footer-local-clock")).toBeTruthy();
    expect(screen.getByTestId("footer-utc-clock").textContent).toContain("UTC ");
  });

  it("supports draggable floating ChartNav hide/show, DOM-click limit order entry, 5-symbol PiP cap, and 6-step OnboardingChecklist", async () => {
    const origWs = globalThis.WebSocket;
    (globalThis as any).WebSocket = undefined;
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({
        asks: [["65000.00", "0.5"]],
        bids: [["64000.00", "0.5"]],
      }),
    } as Response);

    function QoLProbe() {
      const { paperOrders, pipSymbols, addPipSymbol } = useChartStore();
      return (
        <div>
          <span data-testid="orders-count">{paperOrders.length}</span>
          <span data-testid="pip-count">{pipSymbols.length}</span>
          <button
            type="button"
            onClick={() => {
              ["ETHUSDT", "SOLUSDT", "BNBUSDT", "XRPUSDT", "ADAUSDT"].forEach((s) => addPipSymbol(s));
            }}
          >
            Fill PiP
          </button>
          <ChartNav floating />
          <OrderBookTape symbol="BTCUSDT" compact />
          <OnboardingChecklist />
        </div>
      );
    }

    render(
      <Wrapper>
        <QoLProbe />
      </Wrapper>
    );

    // Floating ChartNav hide & restore
    expect(screen.getByTestId("floating-chart-nav")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Hide chart navigation"));
    expect(screen.queryByTestId("floating-chart-nav")).toBeNull();
    fireEvent.click(screen.getByLabelText("Show chart navigation"));
    expect(screen.getByTestId("floating-chart-nav")).toBeTruthy();

    // PiP capped at 5 symbols
    fireEvent.click(screen.getByText("Fill PiP"));
    expect(screen.getByTestId("pip-count").textContent).toBe("5");

    // DOM-click limit order entry
    await waitFor(() => {
      expect(screen.getByText("64,000.00")).toBeTruthy();
    });
    fireEvent.click(screen.getByText("64,000.00").closest("button")!);
    expect(screen.getByTestId("orders-count").textContent).toBe("1");

    // 6-step onboarding checklist & dismiss
    const checklist = screen.getByTestId("onboarding-checklist");
    expect(checklist.textContent).toContain("0/6");
    fireEvent.click(screen.getByLabelText("Dismiss onboarding checklist"));
    expect(screen.queryByTestId("onboarding-checklist")).toBeNull();

    fetchSpy.mockRestore();
    (globalThis as any).WebSocket = origWs;
  });
});
