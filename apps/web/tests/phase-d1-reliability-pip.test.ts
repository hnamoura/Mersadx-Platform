import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { Kline, TickerView } from "@mersadx/shared";
import {
  MAX_BACKFILL_LIMIT,
  MIN_BACKFILL_LIMIT,
  WAKE_GAP_THRESHOLD_MS,
  computeBackfillLimit,
  formatLiveTabTitle,
  mergeBackfilledKlines,
  shouldTriggerGapRecovery,
} from "@/lib/chart-gap-recovery";
import { marketFeedBus } from "@/lib/market-feed-bus";
import {
  ChartFloatingPip,
  FLOATING_PIP_POS_KEY,
  clampPipPosition,
  syncStylesAndThemeToPipWindow,
} from "@/components/chart/ChartFloatingPip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { LocaleProvider } from "@/lib/locale";
import { ToastProvider } from "@/lib/toast";
import { ChartProvider } from "@/lib/store";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/chart",
  useSearchParams: () => new URLSearchParams(),
}));

const mockFetchUnifiedKlines = vi.fn();
vi.mock("@/lib/market-data", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/market-data")>();
  return {
    ...actual,
    fetchUnifiedKlines: (...args: unknown[]) => mockFetchUnifiedKlines(...args),
    fetchMarketCalendar: vi.fn().mockResolvedValue([]),
  };
});

const mockChartInstance = {
  setLocale: vi.fn(),
  setTimezone: vi.fn(),
  setFormatter: vi.fn(),
  setDecimalFold: vi.fn(),
  setThousandsSeparator: vi.fn(),
  setBarSpace: vi.fn(),
  setSymbol: vi.fn(),
  setPeriod: vi.fn(),
  overrideYAxis: vi.fn(),
  setStyles: vi.fn(),
  setPriceVolumePrecision: vi.fn(),
  setDataLoader: vi.fn(),
  applyNewData: vi.fn(),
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
  getBarSpace: vi.fn(() => 8),
  getPaneOptions: vi.fn(() => ({})),
  setPaneOptions: vi.fn(),
  setLayoutOptions: vi.fn(),
  setScrollEnabled: vi.fn(),
  setZoomEnabled: vi.fn(),
  setOffsetRightDistance: vi.fn(),
  setLeftMinVisibleBarCount: vi.fn(),
  setRightMinVisibleBarCount: vi.fn(),
  scrollToRealTime: vi.fn(),
  zoomAtCoordinate: vi.fn(),
  scrollByDistance: vi.fn(),
  scrollToTimestamp: vi.fn(),
  convertToPixel: vi.fn(() => ({ x: 120, y: 180 })),
  convertFromPixel: vi.fn(() => ({ timestamp: 1700000000000, value: 64000 })),
  getConvertPictureUrl: vi.fn(() => "data:image/png;base64,abc"),
  getSize: vi.fn(() => ({ width: 400, height: 320 })),
  getChartStore: vi.fn(() => ({ getDataList: () => [] })),
};

let capturedDataLoader: any = null;
mockChartInstance.setDataLoader.mockImplementation((loader: any) => {
  capturedDataLoader = loader;
});

vi.mock("klinecharts", () => ({
  init: vi.fn(() => mockChartInstance),
  dispose: vi.fn(),
  registerLocale: vi.fn(),
  registerIndicator: vi.fn(),
  registerOverlay: vi.fn(),
  registerFigure: vi.fn(),
  registerStyles: vi.fn(),
  getSupportedIndicators: vi.fn(() => []),
  getSupportedOverlays: vi.fn(() => []),
  getSupportedFigures: vi.fn(() => []),
}));

const makeBar = (openTime: number, close: number, volume = 100): Kline => ({
  openTime,
  open: close - 1,
  high: close + 2,
  low: close - 2,
  close,
  volume,
  closeTime: openTime + 59_999,
  quoteVolume: close * volume,
  trades: 42,
  takerBuyBaseVolume: volume * 0.5,
  takerBuyQuoteVolume: close * volume * 0.5,
});

function TestWrapper({ children }: { children: React.ReactNode }) {
  const [queryClient] = React.useState(
    () => new QueryClient({ defaultOptions: { queries: { retry: false } } })
  );
  return React.createElement(
    QueryClientProvider,
    { client: queryClient },
    React.createElement(
      LocaleProvider,
      null,
      React.createElement(
        ToastProvider,
        null,
        React.createElement(ChartProvider, null, children)
      )
    )
  );
}

describe("Slice D1 — Pure Gap Recovery & Tab Title Helpers", () => {
  it("evaluates shouldTriggerGapRecovery thresholds accurately", () => {
    expect(shouldTriggerGapRecovery(0, "visibility")).toBe(false);
    expect(shouldTriggerGapRecovery(WAKE_GAP_THRESHOLD_MS - 1, "visibility")).toBe(false);
    expect(shouldTriggerGapRecovery(WAKE_GAP_THRESHOLD_MS, "visibility")).toBe(true);
    expect(shouldTriggerGapRecovery(60_000, "visibility")).toBe(true);
    expect(shouldTriggerGapRecovery(Number.NaN, "visibility")).toBe(false);
    expect(shouldTriggerGapRecovery(0, "online")).toBe(true);
  });

  it("computes clamped backfill limits with safety buffer", () => {
    expect(computeBackfillLimit(undefined, 100_000, 60_000)).toBe(MIN_BACKFILL_LIMIT);
    expect(computeBackfillLimit(100_000, 100_000, 60_000)).toBe(MIN_BACKFILL_LIMIT);
    expect(computeBackfillLimit(0, 10 * 60_000, 60_000)).toBe(14);
    expect(computeBackfillLimit(0, 999 * 60_000, 60_000)).toBe(MAX_BACKFILL_LIMIT);
    expect(computeBackfillLimit(100_000, 200_000, 0)).toBe(MIN_BACKFILL_LIMIT);
  });

  it("merges backfilled klines non-destructively and returns only appendedOrUpdated bars", () => {
    const existing = [makeBar(1000, 100), makeBar(2000, 101), makeBar(4000, 104)];
    const incoming = [
      makeBar(2000, 101), // unchanged
      makeBar(3000, 102), // filled gap
      makeBar(4000, 106), // updated tail
      makeBar(5000, 108), // new tail
      makeBar(Number.NaN, 110), // invalid ignored
    ];

    const { merged, appendedOrUpdated } = mergeBackfilledKlines(existing, incoming);
    expect(merged.map((b) => b.openTime)).toEqual([1000, 2000, 3000, 4000, 5000]);
    expect(merged.find((b) => b.openTime === 4000)?.close).toBe(106);
    expect(appendedOrUpdated.map((b) => b.openTime)).toEqual([3000, 4000, 5000]);
  });

  it("formats live tab title and strictly masks Blind Replay", () => {
    expect(
      formatLiveTabTitle({
        symbol: "BTCUSDT",
        price: 95420.5,
        changePct: 2.14,
        isBlindReplay: true,
      })
    ).toBe("Blind Replay | MersadX");

    expect(
      formatLiveTabTitle({
        symbol: "BTCUSDT",
        price: 95420.5,
        changePct: 2.14,
        isBlindReplay: false,
      })
    ).toBe("BTCUSDT · 95,420.50 (+2.14%) — MersadX");

    expect(
      formatLiveTabTitle({
        symbol: "ETHUSDT#swing",
        price: 3120.25,
        changePct: -1.5,
        isBlindReplay: false,
      })
    ).toBe("ETHUSDT · 3,120.25 (-1.50%) — MersadX");

    expect(
      formatLiveTabTitle({
        symbol: "BTCUSDT",
        price: null,
        changePct: null,
        isBlindReplay: false,
      })
    ).toBe("MersadX");

    expect(
      formatLiveTabTitle({
        symbol: "SOLUSDT",
        price: 185.1,
        changePct: null,
        isBlindReplay: false,
      })
    ).toBe("SOLUSDT · 185.10 — MersadX");
  });
});

describe("Slice D1 — MarketFeedBus Visibility & Online Recovery", () => {
  const originalVisState = Object.getOwnPropertyDescriptor(document, "visibilityState");

  afterEach(() => {
    vi.useRealTimers();
    if (originalVisState) {
      Object.defineProperty(document, "visibilityState", originalVisState);
    }
  });

  it("notifies recovery listeners on >=15s hidden wake and on online, ignoring short hides", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-23T12:00:00Z"));

    const setVis = (state: DocumentVisibilityState) => {
      Object.defineProperty(document, "visibilityState", {
        configurable: true,
        get: () => state,
      });
      document.dispatchEvent(new Event("visibilitychange"));
    };

    const calls: Array<{ reason: string; hiddenMs: number }> = [];
    const unsub = marketFeedBus.subscribeRecovery((reason, hiddenMs) => {
      calls.push({ reason, hiddenMs });
    });

    // Short hide (< 15s) should NOT trigger recovery
    setVis("hidden");
    vi.advanceTimersByTime(10_000);
    setVis("visible");
    expect(calls).toHaveLength(0);

    // Long hide (>= 15s) SHOULD trigger recovery
    setVis("hidden");
    vi.advanceTimersByTime(20_000);
    setVis("visible");
    expect(calls).toHaveLength(1);
    expect(calls[0].reason).toBe("visibility");
    expect(calls[0].hiddenMs).toBeGreaterThanOrEqual(20_000);

    // Online event triggers immediately
    window.dispatchEvent(new Event("online"));
    expect(calls).toHaveLength(2);
    expect(calls[1].reason).toBe("online");

    // Unsubscribe cleanly stops notifications
    unsub();
    window.dispatchEvent(new Event("online"));
    expect(calls).toHaveLength(2);
  });

  it("force-reconnects stale kline WebSocket channels on recovery", () => {
    const createdSockets: Array<{ close: ReturnType<typeof vi.fn>; onopen: any; onclose: any; onerror: any; onmessage: any }> = [];
    const origWS = globalThis.WebSocket;
    class FakeWebSocket {
      onopen: any = null;
      onclose: any = null;
      onerror: any = null;
      onmessage: any = null;
      close = vi.fn();
      constructor(public url: string) {
        createdSockets.push(this);
      }
    }
    globalThis.WebSocket = FakeWebSocket as unknown as typeof WebSocket;

    try {
      const statuses: string[] = [];
      const unsub = marketFeedBus.subscribeKlineStream(
        "wss://stream.binance.com:9443/ws/btcusdt@kline_1m",
        () => {},
        (s) => statuses.push(s)
      );
      expect(createdSockets).toHaveLength(1);

      window.dispatchEvent(new Event("online"));
      expect(createdSockets[0].close).toHaveBeenCalledTimes(1);
      expect(createdSockets).toHaveLength(2);
      expect(statuses).toContain("reconnecting");

      unsub();
      expect(createdSockets[1].close).toHaveBeenCalledTimes(1);
    } finally {
      globalThis.WebSocket = origWS;
    }
  });
});

describe("Slice D1 — ChartFloatingPip (Document PiP Portal & Draggable Fallback)", () => {
  const sampleTickers: TickerView[] = [
    {
      symbol: "BTCUSDT",
      lastPrice: 95420.5,
      priceChange: 1200,
      priceChangePercent: 1.27,
      highPrice: 96000,
      lowPrice: 93000,
      volume: 15000,
      quoteVolume: 1_400_000_000,
    },
    {
      symbol: "ETHUSDT",
      lastPrice: 3120.25,
      priceChange: -40,
      priceChangePercent: -1.26,
      highPrice: 3200,
      lowPrice: 3090,
      volume: 25000,
      quoteVolume: 78_000_000,
    },
  ];

  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    delete (window as any).documentPictureInPicture;
    vi.restoreAllMocks();
  });

  it("clamps floating PiP coordinates safely within viewport bounds", () => {
    expect(clampPipPosition({ x: -50, y: -20 }, { width: 256, height: 220 }, { width: 1000, height: 700 })).toEqual({
      x: 8,
      y: 8,
    });
    expect(clampPipPosition({ x: 9999, y: 9999 }, { width: 256, height: 220 }, { width: 1000, height: 700 })).toEqual({
      x: 736,
      y: 472,
    });
    expect(clampPipPosition({ x: Number.NaN, y: 50 }, { width: 256, height: 220 }, { width: 1000, height: 700 })).toEqual({
      x: 8,
      y: 50,
    });
  });

  it("copies theme/dir/class and falls back to <link> when cross-origin sheet.cssRules throws SecurityError", () => {
    const srcDoc = document.implementation.createHTMLDocument("src");
    srcDoc.documentElement.setAttribute("data-theme", "light");
    srcDoc.documentElement.setAttribute("dir", "rtl");
    srcDoc.documentElement.setAttribute("lang", "ar");
    srcDoc.documentElement.className = "font-sans custom-theme";

    const fakeSheets = [
      {
        cssRules: [{ cssText: ".pip-test { color: red; }" }],
        href: null,
        ownerNode: null,
      },
      {
        get cssRules() {
          throw new DOMException("Blocked cross-origin", "SecurityError");
        },
        href: "https://cdn.example.com/styles.css",
        ownerNode: { crossOrigin: "anonymous" },
      },
    ];
    Object.defineProperty(srcDoc, "styleSheets", {
      configurable: true,
      get: () => fakeSheets,
    });

    const targetDoc = document.implementation.createHTMLDocument("pip");
    syncStylesAndThemeToPipWindow(srcDoc, targetDoc);

    expect(targetDoc.documentElement.getAttribute("data-theme")).toBe("light");
    expect(targetDoc.documentElement.getAttribute("dir")).toBe("rtl");
    expect(targetDoc.documentElement.getAttribute("lang")).toBe("ar");
    expect(targetDoc.documentElement.className).toBe("font-sans custom-theme");

    const styles = targetDoc.head.querySelectorAll("style");
    expect(styles).toHaveLength(1);
    expect(styles[0].textContent).toContain(".pip-test");

    const links = targetDoc.head.querySelectorAll("link[rel='stylesheet']");
    expect(links).toHaveLength(1);
    expect(links[0].getAttribute("href")).toBe("https://cdn.example.com/styles.css");
    expect(links[0].getAttribute("crossorigin")).toBe("anonymous");
  });

  it("hydrates & persists mersadx.floating_pip.pos.v1 and clamps on viewport resize", () => {
    window.localStorage.setItem(FLOATING_PIP_POS_KEY, JSON.stringify({ x: 900, y: 600 }));
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 1024 });
    Object.defineProperty(window, "innerHeight", { configurable: true, value: 768 });

    render(
      React.createElement(
        TestWrapper,
        null,
        React.createElement(ChartFloatingPip, {
          pipSymbols: ["BTCUSDT", "ETHUSDT"],
          symbol: "BTCUSDT",
          liveFloatPrice: 95420.5,
          allTickers: sampleTickers,
          setSymbol: vi.fn(),
          addPipSymbol: vi.fn(),
          removePipSymbol: vi.fn(),
          onClose: vi.fn(),
        })
      )
    );

    const card = screen.getByTestId("floating-pip-card");
    // Clamped to 1024 - 256 - 8 = 760, 768 - 220 - 8 = 540
    expect(card.style.left).toBe("760px");
    expect(card.style.top).toBe("540px");

    // Shrink viewport -> card clamps & persists updated position
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 500 });
    Object.defineProperty(window, "innerHeight", { configurable: true, value: 400 });
    act(() => {
      window.dispatchEvent(new Event("resize"));
    });

    expect(card.style.left).toBe("236px");
    expect(card.style.top).toBe("172px");
    expect(JSON.parse(window.localStorage.getItem(FLOATING_PIP_POS_KEY)!)).toEqual({
      x: 236,
      y: 172,
    });
  });

  it("portals into documentPictureInPicture window, handles pagehide, and closes cleanly on unmount", async () => {
    const pipDoc = document.implementation.createHTMLDocument("pip");
    const listeners = new Map<string, Set<() => void>>();
    const pipWin = {
      document: pipDoc,
      closed: false,
      addEventListener: vi.fn((ev: string, fn: () => void) => {
        if (!listeners.has(ev)) listeners.set(ev, new Set());
        listeners.get(ev)!.add(fn);
      }),
      removeEventListener: vi.fn((ev: string, fn: () => void) => {
        listeners.get(ev)?.delete(fn);
      }),
      close: vi.fn(() => {
        pipWin.closed = true;
      }),
    };

    (window as any).documentPictureInPicture = {
      requestWindow: vi.fn().mockResolvedValue(pipWin),
    };

    const { unmount } = render(
      React.createElement(
        TestWrapper,
        null,
        React.createElement(ChartFloatingPip, {
          pipSymbols: ["BTCUSDT"],
          symbol: "BTCUSDT",
          liveFloatPrice: 95420.5,
          allTickers: sampleTickers,
          setSymbol: vi.fn(),
          addPipSymbol: vi.fn(),
          removePipSymbol: vi.fn(),
          onClose: vi.fn(),
        })
      )
    );

    const popOutLabel = /Pop out to floating window|فتح في نافذة عائمة خارجية/i;
    const popOutBtn = await screen.findByLabelText(popOutLabel);
    fireEvent.click(popOutBtn);

    await waitFor(() => {
      expect((window as any).documentPictureInPicture.requestWindow).toHaveBeenCalledWith({
        width: 290,
        height: 240,
      });
      const pipCard = pipDoc.body.querySelector("[data-testid='floating-pip-card']");
      expect(pipCard).not.toBeNull();
      expect(pipCard?.textContent).toContain("95,420.50");
    });

    // Simulate OS PiP window close via pagehide -> falls back cleanly to in-page card
    act(() => {
      pipWin.closed = true;
      listeners.get("pagehide")?.forEach((fn) => fn());
    });
    expect(screen.getByTestId("floating-pip-card")).toBeTruthy();

    // Pop out again and unmount -> closes PiP window with zero leaks
    pipWin.closed = false;
    fireEvent.click(screen.getByLabelText(popOutLabel));
    await waitFor(() => {
      expect(pipDoc.body.querySelector("[data-testid='floating-pip-card']")).not.toBeNull();
    });

    unmount();
    expect(pipWin.close).toHaveBeenCalledTimes(1);
    expect(pipWin.removeEventListener).toHaveBeenCalledWith("pagehide", expect.any(Function));
  });
});

describe("Slice D1 — KLineChartAdapter Gapless Recovery & Narrow/Split-Screen OHLC Fix", () => {
  const origResizeObserver = globalThis.ResizeObserver;
  let roCallbacks: Array<() => void> = [];
  let mockPaneWidth = 900;

  beforeEach(() => {
    vi.clearAllMocks();
    mockChartInstance.setDataLoader.mockImplementation((loader: any) => {
      capturedDataLoader = loader;
    });
    capturedDataLoader = null;
    mockPaneWidth = 900;
    roCallbacks = [];

    globalThis.ResizeObserver = class MockResizeObserver {
      constructor(cb: () => void) {
        roCallbacks.push(cb);
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;

    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(() => ({
      x: 0,
      y: 0,
      top: 0,
      left: 0,
      bottom: 520,
      right: mockPaneWidth,
      width: mockPaneWidth,
      height: 520,
      toJSON: () => {},
    }));
  });

  afterEach(() => {
    globalThis.ResizeObserver = origResizeObserver;
    vi.restoreAllMocks();
  });

  it("collapses OHLC in narrow/compact panes, allows toggle expand, and offsets legend below quick-trade-pill", async () => {
    const { KLineChartAdapter } = await import("@/components/chart/KLineChartAdapter");
    const { useChartStore } = await import("@/lib/store");
    const initBars = [makeBar(1700000000000, 64620), makeBar(1700000060000, 64650)];
    mockFetchUnifiedKlines.mockResolvedValue({ klines: initBars });

    function NarrowProbe() {
      const { activeIndicators, addIndicator, setQuickTradeVisible } = useChartStore();
      React.useEffect(() => {
        if (activeIndicators.length === 0) {
          addIndicator("ema");
        }
        setQuickTradeVisible(true);
      }, [activeIndicators.length, addIndicator, setQuickTradeVisible]);
      return React.createElement(KLineChartAdapter, {
        symbol: "BTCUSDT",
        interval: "1m",
        chartType: "candles",
        isPrimary: true,
      });
    }

    mockPaneWidth = 420;
    const { container } = render(
      React.createElement(
        TestWrapper,
        null,
        React.createElement(NarrowProbe)
      )
    );

    await waitFor(() => {
      expect(capturedDataLoader).not.toBeNull();
    });

    await act(async () => {
      await capturedDataLoader.getBars({
        type: "init",
        callback: () => {},
      });
    });

    const rootEl = container.querySelector("[data-narrow-pane]")!;
    expect(rootEl.getAttribute("data-narrow-pane")).toBe("true");
    expect(rootEl.getAttribute("data-compact-pane")).toBe("false");

    const statusLine = screen.getByTestId("ohlc-status-line");
    expect(statusLine.textContent).toContain("BTCUSDT");
    expect(statusLine.textContent).toContain("64,650.00");
    // Collapsed in narrow pane: no O/H/L labels initially
    expect(statusLine.textContent).not.toContain("64,649.00");

    // Expand toggle reveals full OHLC
    const expandBtn = screen.getByTestId("ohlc-expand-toggle");
    fireEvent.click(expandBtn);
    expect(statusLine.textContent).toContain("64,649.00");

    // Narrow pane offsets chart-legend-rows and mobile-legend-pill below quick-trade-pill (56px)
    const legendRows = screen.getByTestId("chart-legend-rows");
    const mobileLegend = screen.getByTestId("mobile-legend-pill");
    expect(legendRows.style.top).toBe("56px");
    expect(mobileLegend.style.top).toBe("56px");
    expect(mobileLegend.className).not.toContain("backdrop-blur");
    expect(mobileLegend.className).not.toContain("glass-floating");

    // Compact pane (< 360px) sets data-compact-pane="true"
    mockPaneWidth = 320;
    act(() => {
      for (const cb of roCallbacks) cb();
    });
    expect(rootEl.getAttribute("data-compact-pane")).toBe("true");

    // Chart canvas container & legend pill carry ZERO backdrop-blur / shadowBlur
    const chartEl = container.querySelector("#mersadx-chart");
    expect(chartEl?.className).not.toContain("backdrop-blur");
    expect(statusLine.className).not.toContain("min-w-fit");
  });

  it("recovers gap bars sequentially via callback without applyNewData and dedupes concurrent triggers", async () => {
    const { KLineChartAdapter } = await import("@/components/chart/KLineChartAdapter");
    const t0 = 1700000000000;
    const initBars = [makeBar(t0, 64000), makeBar(t0 + 60_000, 64100)];
    mockFetchUnifiedKlines.mockResolvedValueOnce({ klines: initBars });

    render(
      React.createElement(
        TestWrapper,
        null,
        React.createElement(KLineChartAdapter, {
          symbol: "BTCUSDT",
          interval: "1m",
          chartType: "candles",
          isPrimary: true,
        })
      )
    );

    await waitFor(() => {
      expect(capturedDataLoader).not.toBeNull();
    });

    const initCb = vi.fn();
    await act(async () => {
      await capturedDataLoader.getBars({ type: "init", callback: initCb });
    });

    const liveCb = vi.fn();
    act(() => {
      capturedDataLoader.subscribeBar({ callback: liveCb });
    });

    const recoveryBars = [
      makeBar(t0 + 60_000, 64120), // updated tail
      makeBar(t0 + 120_000, 64200), // missed bar 1
      makeBar(t0 + 180_000, 64300), // missed bar 2
    ];
    mockFetchUnifiedKlines.mockResolvedValueOnce({ klines: recoveryBars });
    mockChartInstance.applyNewData.mockClear();

    // Fire back-to-back online + visibilitychange -> deduped to ONE fetchUnifiedKlines call
    await act(async () => {
      window.dispatchEvent(new Event("online"));
      window.dispatchEvent(new Event("online"));
      await Promise.resolve();
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(liveCb).toHaveBeenCalledTimes(3);
    });
    // 1 initial load + 1 deduped recovery fetch
    expect(mockFetchUnifiedKlines).toHaveBeenCalledTimes(2);
    expect(mockChartInstance.applyNewData).not.toHaveBeenCalled();
    expect(liveCb.mock.calls.map((c: any[]) => c[0].timestamp)).toEqual([
      t0 + 60_000,
      t0 + 120_000,
      t0 + 180_000,
    ]);
  });

  it("skips gapless recovery when replayMode or delayed symbol is active", async () => {
    const { KLineChartAdapter } = await import("@/components/chart/KLineChartAdapter");
    const initBars = [makeBar(1700000000000, 200)];
    mockFetchUnifiedKlines.mockResolvedValue({ klines: initBars });

    const { unmount } = render(
      React.createElement(
        TestWrapper,
        null,
        React.createElement(KLineChartAdapter, {
          symbol: "AAPL",
          interval: "1d",
          chartType: "candles",
          isPrimary: true,
        })
      )
    );

    await waitFor(() => {
      expect(capturedDataLoader).not.toBeNull();
    });

    const liveCb = vi.fn();
    act(() => {
      capturedDataLoader.subscribeBar({ callback: liveCb });
    });

    const beforeCalls = mockFetchUnifiedKlines.mock.calls.length;
    await act(async () => {
      window.dispatchEvent(new Event("online"));
      await Promise.resolve();
    });
    expect(mockFetchUnifiedKlines.mock.calls.length).toBe(beforeCalls);
    expect(liveCb).not.toHaveBeenCalled();
    unmount();

    // Replay mode (via store) also skips recovery
    const { useChartStore } = await import("@/lib/store");
    capturedDataLoader = null;
    mockFetchUnifiedKlines.mockClear();

    function ReplayProbe() {
      const { replayMode, setReplayMode } = useChartStore();
      React.useEffect(() => {
        if (!replayMode) setReplayMode(true);
      }, [replayMode, setReplayMode]);
      return React.createElement(KLineChartAdapter, {
        symbol: "BTCUSDT",
        interval: "1m",
        chartType: "candles",
        isPrimary: true,
      });
    }

    render(
      React.createElement(
        TestWrapper,
        null,
        React.createElement(ReplayProbe)
      )
    );

    await waitFor(() => {
      expect(capturedDataLoader).not.toBeNull();
    });

    const replayCb = vi.fn();
    act(() => {
      capturedDataLoader.subscribeBar({ callback: replayCb });
    });

    const replayBefore = mockFetchUnifiedKlines.mock.calls.length;
    await act(async () => {
      window.dispatchEvent(new Event("online"));
      await Promise.resolve();
    });
    expect(mockFetchUnifiedKlines.mock.calls.length).toBe(replayBefore);
    expect(replayCb).not.toHaveBeenCalled();
  });
});
