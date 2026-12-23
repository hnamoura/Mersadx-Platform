import * as React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";
import {
  BOTTOM_DOCK_DEFAULT_HEIGHT,
  BOTTOM_DOCK_MAX_HEIGHT,
  BOTTOM_DOCK_MIN_HEIGHT,
  DOCK_LAYOUT_STORAGE_KEY,
  RIGHT_RAIL_DEFAULT_WIDTH,
  RIGHT_RAIL_MAX_WIDTH,
  RIGHT_RAIL_MIN_WIDTH,
  clampBottomDockHeight,
  clampRightRailWidth,
  useUIStore,
} from "@/lib/stores/ui-store";
import { LocaleContext, type LocaleContextValue } from "@/lib/locale";
import { ChartProvider, useChartStore } from "@/lib/store";
import { ToastProvider } from "@/lib/toast";
import { OrderBookTape } from "@/components/chart/OrderBookTape";
import { Watchlist } from "@/components/layout/RightRail";
import { PaperTradingPanel } from "@/components/chart/PaperTradingPanel";

class MockWebSocket {
  static instances: MockWebSocket[] = [];
  url: string;
  onmessage: ((ev: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(url: string) {
    this.url = url;
    MockWebSocket.instances.push(this);
  }
  close() {
    // noop
  }
}

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/chart",
}));

vi.mock("@/lib/use-binance-tickers", () => ({
  useBinanceTickers: () => ({
    tickers: [],
    allTickers: [
      {
        symbol: "BTCUSDT",
        lastPrice: 65020,
        priceChangePercent: 1.5,
        highPrice: 66000,
        lowPrice: 64000,
        quoteVolume: 1_000_000,
      },
    ],
  }),
}));

function makeLocaleValue(locale: "ar" | "en"): LocaleContextValue {
  return {
    locale,
    setLocale: vi.fn(),
    dir: locale === "ar" ? "rtl" : "ltr",
    lang: locale,
    isAr: locale === "ar",
    tx: (ar, en) => (locale === "ar" ? ar : en),
  };
}

function UnlockRailsHelper({ children }: { children: React.ReactNode }) {
  const { setLockTerminalRails } = useChartStore();
  return (
    <>
      <button
        type="button"
        data-testid="test-unlock-rails"
        onClick={() => setLockTerminalRails(false)}
      />
      {children}
    </>
  );
}

function renderWithProviders(locale: "ar" | "en", node: React.ReactNode) {
  window.localStorage.setItem("mersadx:locale", locale);
  return render(
    <LocaleContext.Provider value={makeLocaleValue(locale)}>
      <ToastProvider>
        <ChartProvider>{node}</ChartProvider>
      </ToastProvider>
    </LocaleContext.Provider>
  );
}

describe("Phase P2 — G-12 Modular Panel Docking & OrderBookTape Whale-Badge Gap", () => {
  const originalFetch = globalThis.fetch;
  const originalWS = globalThis.WebSocket;

  beforeEach(() => {
    window.localStorage.clear();
    useUIStore.getState().resetUI();
    MockWebSocket.instances = [];
    globalThis.WebSocket = MockWebSocket as unknown as typeof WebSocket;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    globalThis.WebSocket = originalWS;
    vi.restoreAllMocks();
  });

  it("clamps dock dimensions and resets cleanly in useUIStore", () => {
    expect(clampRightRailWidth(100)).toBe(RIGHT_RAIL_MIN_WIDTH);
    expect(clampRightRailWidth(900)).toBe(RIGHT_RAIL_MAX_WIDTH);
    expect(clampRightRailWidth(340.6)).toBe(341);
    expect(clampRightRailWidth(Number.NaN)).toBe(RIGHT_RAIL_DEFAULT_WIDTH);

    expect(clampBottomDockHeight(80)).toBe(BOTTOM_DOCK_MIN_HEIGHT);
    expect(clampBottomDockHeight(900)).toBe(BOTTOM_DOCK_MAX_HEIGHT);
    expect(clampBottomDockHeight(310)).toBe(310);
    expect(clampBottomDockHeight(Number.POSITIVE_INFINITY)).toBe(BOTTOM_DOCK_DEFAULT_HEIGHT);

    const store = useUIStore.getState();
    act(() => {
      store.setRightRailWidth(380);
      store.setRightRailCollapsed(true);
      store.setRightRailSide("start");
      store.setBottomDockHeight(340);
    });
    expect(useUIStore.getState().rightRailWidth).toBe(380);
    expect(useUIStore.getState().rightRailCollapsed).toBe(true);
    expect(useUIStore.getState().rightRailSide).toBe("start");
    expect(useUIStore.getState().bottomDockHeight).toBe(340);

    act(() => {
      useUIStore.getState().resetDockLayout();
    });
    expect(useUIStore.getState().rightRailWidth).toBe(RIGHT_RAIL_DEFAULT_WIDTH);
    expect(useUIStore.getState().rightRailCollapsed).toBe(false);
    expect(useUIStore.getState().rightRailSide).toBe("end");
    expect(useUIStore.getState().bottomDockHeight).toBe(BOTTOM_DOCK_DEFAULT_HEIGHT);
  });

  it("hydrates and persists dock layout safely from localStorage (including malformed JSON)", () => {
    act(() => {
      const s = useUIStore.getState();
      s.setRightRailWidth(360);
      s.setRightRailCollapsed(false);
      s.setRightRailSide("start");
      s.setBottomDockHeight(320);
      s.persistDockLayout();
    });

    const raw = window.localStorage.getItem(DOCK_LAYOUT_STORAGE_KEY);
    expect(raw).not.toBeNull();

    act(() => {
      useUIStore.getState().resetUI();
    });
    expect(useUIStore.getState().rightRailWidth).toBe(RIGHT_RAIL_DEFAULT_WIDTH);

    act(() => {
      useUIStore.getState().hydrateDockLayout();
    });
    expect(useUIStore.getState().rightRailWidth).toBe(360);
    expect(useUIStore.getState().rightRailSide).toBe("start");
    expect(useUIStore.getState().bottomDockHeight).toBe(320);
    expect(useUIStore.getState().dockLayoutHydrated).toBe(true);

    // Malformed JSON falls back safely to defaults
    window.localStorage.setItem(DOCK_LAYOUT_STORAGE_KEY, "{broken-json");
    act(() => {
      useUIStore.getState().hydrateDockLayout();
    });
    expect(useUIStore.getState().rightRailWidth).toBe(RIGHT_RAIL_DEFAULT_WIDTH);
    expect(useUIStore.getState().rightRailSide).toBe("end");
    expect(useUIStore.getState().bottomDockHeight).toBe(BOTTOM_DOCK_DEFAULT_HEIGHT);
  });

  it("supports RTL/LTR-aware RightRail drag-resize, double-click reset, and dock-side swap", () => {
    // LTR, end (visually on right): dragging LEFT widens panel
    const ltr = renderWithProviders("en", <Watchlist />);
    const resizer = screen.getByTestId("right-rail-resizer");
    const dockToggle = screen.getByTestId("right-rail-dock-toggle");
    const aside = ltr.container.querySelector('aside[aria-label="Watchlist"]') as HTMLElement;
    expect(aside.style.width).toBe("276px");

    fireEvent.pointerDown(resizer, { pointerId: 1, button: 0, clientX: 800 });
    fireEvent.pointerMove(resizer, { pointerId: 1, clientX: 740 });
    fireEvent.pointerUp(resizer, { pointerId: 1, clientX: 740 });
    expect(useUIStore.getState().rightRailWidth).toBe(336);
    expect(aside.style.width).toBe("336px");

    // Double-click resets to 276px
    fireEvent.doubleClick(resizer);
    expect(useUIStore.getState().rightRailWidth).toBe(RIGHT_RAIL_DEFAULT_WIDTH);

    // Swap dock side end -> start
    fireEvent.click(dockToggle);
    expect(useUIStore.getState().rightRailSide).toBe("start");
    ltr.unmount();

    // Unlocked RTL, start (visually on right): dragging LEFT widens panel
    const rtl = renderWithProviders(
      "ar",
      <UnlockRailsHelper>
        <Watchlist />
      </UnlockRailsHelper>
    );
    fireEvent.click(screen.getByTestId("test-unlock-rails"));
    const rtlResizer = screen.getByTestId("right-rail-resizer");
    fireEvent.pointerDown(rtlResizer, { pointerId: 2, button: 0, clientX: 800 });
    fireEvent.pointerMove(rtlResizer, { pointerId: 2, clientX: 750 });
    fireEvent.pointerUp(rtlResizer, { pointerId: 2, clientX: 750 });
    expect(useUIStore.getState().rightRailWidth).toBe(326);

    // Swap back to end in unlocked RTL (visually on left): dragging RIGHT widens panel
    fireEvent.click(screen.getByTestId("right-rail-dock-toggle"));
    expect(useUIStore.getState().rightRailSide).toBe("end");
    const rtlEndResizer = screen.getByTestId("right-rail-resizer");
    fireEvent.pointerDown(rtlEndResizer, { pointerId: 3, button: 0, clientX: 300 });
    fireEvent.pointerMove(rtlEndResizer, { pointerId: 3, clientX: 340 });
    fireEvent.pointerUp(rtlEndResizer, { pointerId: 3, clientX: 340 });
    expect(useUIStore.getState().rightRailWidth).toBe(366);
    rtl.unmount();

    // Locked-rails RTL (default terminal layout stays LTR): end is visually on right
    window.localStorage.clear();
    useUIStore.getState().resetDockLayout();
    renderWithProviders("ar", <Watchlist />);
    const lockedResizer = screen.getByTestId("right-rail-resizer");
    fireEvent.pointerDown(lockedResizer, { pointerId: 4, button: 0, clientX: 800 });
    fireEvent.pointerMove(lockedResizer, { pointerId: 4, clientX: 760 });
    fireEvent.pointerUp(lockedResizer, { pointerId: 4, clientX: 760 });
    expect(useUIStore.getState().rightRailWidth).toBe(316);
  });

  it("binds PaperTradingPanel bottom dock resize and double-click reset to useUIStore", () => {
    renderWithProviders("en", <PaperTradingPanel livePriceHint={65000} />);
    const toggleBtn = screen.getByRole("button", { name: /Paper Trading/i });
    fireEvent.click(toggleBtn);

    const resizer = screen.getByTestId("bottom-dock-resizer");
    expect(useUIStore.getState().bottomDockHeight).toBe(BOTTOM_DOCK_DEFAULT_HEIGHT);

    // Dragging UP increases height
    fireEvent.pointerDown(resizer, { pointerId: 10, button: 0, clientY: 600 });
    fireEvent.pointerMove(resizer, { pointerId: 10, clientY: 540 });
    fireEvent.pointerUp(resizer, { pointerId: 10, clientY: 540 });
    expect(useUIStore.getState().bottomDockHeight).toBe(318);

    const persisted = JSON.parse(window.localStorage.getItem(DOCK_LAYOUT_STORAGE_KEY) || "{}");
    expect(persisted.bottomDockHeight).toBe(318);

    fireEvent.doubleClick(resizer);
    expect(useUIStore.getState().bottomDockHeight).toBe(BOTTOM_DOCK_DEFAULT_HEIGHT);
  });

  it("keeps whale-badge non-overlapping spacing in OrderBookTape across EN/AR", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        asks: [
          ["65000.00", "0.2000"],
          ["65010.00", "0.2000"],
          ["65020.00", "3.5066"], // ~$228k whale wall
        ],
        bids: [
          ["64990.00", "0.3000"],
          ["64980.00", "0.3000"],
          ["64970.00", "3.0500"], // ~$198k whale wall
        ],
      }),
    } as Response);

    for (const locale of ["en", "ar"] as const) {
      const view = renderWithProviders(locale, <OrderBookTape symbol="BTCUSDT" compact />);
      await waitFor(() => {
        expect(screen.getAllByTestId("dom-whale-badge").length).toBeGreaterThanOrEqual(2);
      });

      const badge = screen.getAllByTestId("dom-whale-badge")[0];
      expect(badge.className).toContain("shrink-0");
      expect(badge.className).toContain("whitespace-nowrap");
      expect(badge.className).toContain("tabular-nums");
      expect(badge.className).toContain("text-[9.5px]");
      expect(badge.className).toContain("px-1");
      expect(badge.textContent).toMatch(/^\$\d+(?:\.\d+)?[kM]?$/);
      expect(badge.getAttribute("aria-label")).toContain(badge.textContent!);

      const priceCell = badge.parentElement!;
      expect(priceCell.className).toContain("overflow-hidden");
      expect(priceCell.className).toContain("pe-1.5");

      const row = priceCell.parentElement!;
      expect(row.className).toContain("gap-x-2");
      expect(row.className).toContain("text-[11px]");
      expect(row.className).toContain("grid-cols-[minmax(0,1.75fr)_minmax(0,0.85fr)_minmax(0,0.85fr)]");

      const sizeCell = priceCell.nextElementSibling as HTMLElement;
      expect(sizeCell.className).toContain("shrink-0");
      expect(sizeCell.className).toContain("ps-1");
      expect(sizeCell.className).toContain("text-end");
      expect(sizeCell.className).toContain("tabular-nums");

      view.unmount();
    }
  });
});
