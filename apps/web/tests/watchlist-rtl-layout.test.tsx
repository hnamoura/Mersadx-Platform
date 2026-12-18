import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render } from "@testing-library/react";

const mockStore = {
  locale: "ar" as "ar" | "en",
  dir: "rtl" as "rtl" | "ltr",
  symbol: "BTCUSDT",
  setSymbol: vi.fn(),
  watchlist: [{ symbol: "BTCUSDT" }, { symbol: "ETHUSDT" }],
  watchlists: [{ id: "default", name: "Main", symbols: ["BTCUSDT", "ETHUSDT"] }],
  activeWatchlistId: "default",
  setActiveWatchlistId: vi.fn(),
  createWatchlist: vi.fn(),
  renameWatchlist: vi.fn(),
  deleteWatchlist: vi.fn(),
  addToWatchlist: vi.fn(),
  removeFromWatchlist: vi.fn(),
  reorderWatchlist: vi.fn(),
  setWatchlistItems: vi.fn(),
  symbolFlags: {} as Record<string, string>,
  toggleSymbolFlag: vi.fn(),
  setSymbolSearchOpen: vi.fn(),
  alerts: [],
  alertLogs: [],
  removeAlert: vi.fn(),
  toggleAlert: vi.fn(),
  addAlert: vi.fn(),
  symbolNotes: {},
  setSymbolNote: vi.fn(),
  portfolioEntries: [],
  addPortfolioEntry: vi.fn(),
  removePortfolioEntry: vi.fn(),
  activeIndicators: [],
  customScripts: [],
  compareSymbols: [],
  selectedDrawingIds: [],
  drawingGroups: [],
  pinnedRightRailTabs: ["watchlist"],
  togglePinnedRightRailTab: vi.fn(),
  timeframe: "1h",
  setTimeframe: vi.fn(),
  aiZones: [],
  aiBias: "neutral",
  aiSummaryAr: "",
  aiSummaryEn: "",
  aiSchool: "confluence",
  setAISchool: vi.fn(),
  aiAnalysisLoading: false,
  aiBannerVisible: false,
  setAIBannerVisible: vi.fn(),
  aiHistory: [],
  refreshAIHistory: vi.fn(),
  deleteAIHistoryItem: vi.fn(),
  aiAnalysis: null,
  aiLayerVisibility: {},
  setAILayerVisibility: vi.fn(),
  selectedAIOverlayId: null,
  setSelectedAIOverlayId: vi.fn(),
  aiShowAlternateWave: false,
  setAIShowAlternateWave: vi.fn(),
  aiShowAlternateHarmonic: false,
  setAIShowAlternateHarmonic: vi.fn(),
  toggleAIZoneVisibility: vi.fn(),
  setAIAnalysisPayload: vi.fn(),
  setAIAnalysis: vi.fn(),
  setAIAnalysisLoading: vi.fn(),
  paperOrders: [],
  paperAccount: { balance: 10000, initialBalance: 10000 },
  placePaperOrder: vi.fn(),
  closePaperOrder: vi.fn(),
  cancelPaperOrder: vi.fn(),
  resetPaperAccount: vi.fn(),
  drawings: [],
  selectedDrawingId: null,
  setSelectedDrawingId: vi.fn(),
  removeDrawing: vi.fn(),
  updateDrawing: vi.fn(),
  toggleDrawingVisibility: vi.fn(),
  toggleDrawingLock: vi.fn(),
  reorderDrawings: vi.fn(),
  clearDrawings: vi.fn(),
  indicators: [],
  removeIndicator: vi.fn(),
  toggleIndicatorVisibility: vi.fn(),
  updateIndicator: vi.fn(),
  profile: null,
  setAuthModalOpen: vi.fn(),
  activePaneIndex: 0,
  paneSymbols: ["BTCUSDT"],
  isMobileViewport: false,
  mobileMode: false,
  mobileWatchlistOpen: false,
  setMobileWatchlistOpen: vi.fn(),
};

vi.mock("@/lib/store", () => ({
  useChartStore: () => mockStore,
  TIMEZONE_OPTIONS: [{ id: "UTC", label: "UTC" }],
}));

vi.mock("@/lib/market-data", () => ({
  fetchUnifiedKlines: vi.fn(async () => ({ klines: [] })),
  fetchMarketTickers: vi.fn(async () => []),
  subscribeTickerStream: vi.fn(() => () => {}),
  fetchFullTicker: vi.fn(async () => null),
}));

vi.mock("@/lib/supabase", () => ({
  getSupabaseClient: () => null,
  isSupabaseConfigured: () => false,
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/chart",
}));

vi.mock("@/lib/use-binance-tickers", () => ({
  useBinanceTickers: () => ({
    allTickers: [
      {
        symbol: "BTCUSDT",
        lastPrice: 96420.5,
        priceChangePercent: 2.34,
        highPrice: 97000,
        lowPrice: 94000,
        quoteVolume: 1200000000,
      },
      {
        symbol: "ETHUSDT",
        lastPrice: 3420.1,
        priceChangePercent: -1.12,
        highPrice: 3500,
        lowPrice: 3380,
        quoteVolume: 650000000,
      },
    ],
  }),
}));

import { Watchlist } from "@/components/layout/shell";
import { LocaleContext, type LocaleContextValue } from "@/lib/locale";

function renderWatchlist(locale: "ar" | "en") {
  mockStore.locale = locale;
  mockStore.dir = locale === "ar" ? "rtl" : "ltr";
  const value: LocaleContextValue = {
    locale,
    setLocale: vi.fn(),
    dir: locale === "ar" ? "rtl" : "ltr",
    lang: locale,
    isAr: locale === "ar",
    tx: (ar, en) => (locale === "ar" ? ar : en),
  };
  return render(
    <LocaleContext.Provider value={value}>
      <Watchlist />
    </LocaleContext.Provider>
  );
}

describe("Watchlist RTL/LTR row layout regression", () => {
  beforeEach(() => {
    mockStore.locale = "ar";
    mockStore.dir = "rtl";
  });

  it("isolates symbol text as LTR with truncation and keeps sparkline non-overlapping in RTL", () => {
    const { container } = renderWatchlist("ar");
    const aside = container.querySelector('aside[aria-label="Watchlist"]');
    expect(aside?.getAttribute("dir")).toBe("rtl");

    const row = container.querySelector('[role="gridcell"]');
    expect(row).not.toBeNull();
    expect(row?.className).toContain("gap-2");
    expect(row?.className).toContain("overflow-hidden");
    expect(row?.className).toContain("relative");

    // Symbol ticker must render with dir="ltr" and truncate so RTL never clips BTCUSDT to "DT"
    const btcSpan = Array.from(row!.querySelectorAll('span[dir="ltr"]')).find(
      (el) => el.textContent === "BTCUSDT"
    );
    expect(btcSpan).not.toBeUndefined();
    expect(btcSpan?.getAttribute("dir")).toBe("ltr");
    expect(btcSpan?.className).toContain("truncate");

    // Exchange label must truncate inside a flex-1 min-w-0 container
    const sourceSpan = Array.from(row!.querySelectorAll("span")).find(
      (el) => el.textContent === "Binance"
    );
    expect(sourceSpan).not.toBeUndefined();
    expect(sourceSpan?.className).toContain("truncate");

    const textCol = btcSpan?.closest("div.flex.flex-col");
    expect(textCol?.className).toContain("min-w-0");
    expect(textCol?.className).toContain("flex-1");
    expect(textCol?.className).toContain("overflow-hidden");

    // Compact sparkline wrapper must be shrink-0 and overflow-hidden
    const sparklineHost = row!.querySelector('div[aria-hidden="true"] > svg')?.parentElement;
    expect(sparklineHost?.className).toContain("shrink-0");
    expect(sparklineHost?.className).toContain("overflow-hidden");

    // Flag and desktop Remove buttons must not steal inline row width
    const flagBtn = row!.querySelector('button[aria-label="تمييز BTCUSDT"]');
    expect(flagBtn?.className).toContain("absolute");

    const removeBtn = row!.querySelector('button[aria-label="Remove BTCUSDT"]');
    expect(removeBtn?.className).toContain("md:absolute");
  });

  it("keeps identical non-overlapping layout in LTR", () => {
    const { container } = renderWatchlist("en");
    const aside = container.querySelector('aside[aria-label="Watchlist"]');
    expect(aside?.getAttribute("dir")).toBe("ltr");

    const row = container.querySelector('[role="gridcell"]');
    expect(row?.className).toContain("gap-2");
    expect(row?.className).toContain("overflow-hidden");

    const btcSpan = Array.from(row!.querySelectorAll('span[dir="ltr"]')).find(
      (el) => el.textContent === "BTCUSDT"
    );
    expect(btcSpan).not.toBeUndefined();
    expect(btcSpan?.getAttribute("dir")).toBe("ltr");
    expect(btcSpan?.className).toContain("truncate");
  });
});
