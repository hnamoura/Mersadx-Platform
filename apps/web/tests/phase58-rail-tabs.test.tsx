import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { LocaleProvider } from "@/lib/locale";
import type { TickerView } from "@mersadx/shared";
import type { ChartControllerActions, ChartSnapshot } from "@/lib/store";
import type { AIAnalysis } from "@/lib/supabase";
import { QARailTab } from "@/components/layout/QARailTab";
import { DataWindowRailTab } from "@/components/layout/DataWindowRailTab";
import { AIHistoryRailTab } from "@/components/layout/AIHistoryRailTab";
import { WatchlistRailTab, getSymbolSourceLabel } from "@/components/layout/WatchlistRailTab";

vi.mock("@/lib/futures", () => ({
  fetchPerpFuturesInfo: vi.fn().mockResolvedValue(null),
}));

vi.mock("@/lib/market-data", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/market-data")>();
  return {
    ...actual,
    fetchMarketFundamentals: vi.fn().mockResolvedValue(null),
  };
});

function renderWithLocale(ui: React.ReactElement, locale: "ar" | "en" = "en") {
  return render(<LocaleProvider defaultLocale={locale}>{ui}</LocaleProvider>);
}

function makeBars(count = 55) {
  const base = 1700000000000;
  return Array.from({ length: count }, (_, i) => {
    const close = 100 + i;
    return {
      time: base + i * 3600_000,
      open: close - 0.5,
      high: close + 1,
      low: close - 1,
      close,
      volume: 1000 + i * 10,
    };
  });
}

function makeSnapshot(bars = makeBars()): ChartSnapshot {
  return {
    symbol: "BTCUSDT",
    timeframe: "1h",
    bars,
    indicators: [
      {
        id: "ind-sma",
        name: "SMA",
        latest: { value: 145.25 },
      },
    ],
  };
}

function makeRef(snapshot: ChartSnapshot | null): React.MutableRefObject<ChartControllerActions | null> {
  return {
    current: {
      getSnapshot: () => snapshot,
    } as unknown as ChartControllerActions,
  };
}

describe("QARailTab", () => {
  it("shows waiting message when fewer than 15 bars exist", () => {
    const ref = makeRef(makeSnapshot(makeBars(5)));
    renderWithLocale(<QARailTab activeSymbol="BTCUSDT" chartActionsRef={ref} />, "en");
    fireEvent.click(screen.getByRole("button", { name: "Trend Direction?" }));
    expect(screen.getByText("Waiting for enough bars to read...")).toBeTruthy();
  });

  it("computes trend, S/R, RSI, and entry plan from snapshot bars", () => {
    const ref = makeRef(makeSnapshot());
    renderWithLocale(<QARailTab activeSymbol="BTCUSDT" chartActionsRef={ref} />, "en");

    fireEvent.click(screen.getByRole("button", { name: "Trend Direction?" }));
    expect(screen.getByText(/Trend \(BTCUSDT\): Bullish/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Key S/R Levels" }));
    expect(screen.getByText(/30-bar Support:/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "RSI Momentum" }));
    expect(screen.getByText(/RSI\(14\) = 100\.0 \(Overbought\)/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Entry Plan (R:R)" }));
    expect(screen.getByText(/Entry Idea:/)).toBeTruthy();
  });

  it("renders Arabic labels in RTL locale", () => {
    const ref = makeRef(makeSnapshot());
    renderWithLocale(<QARailTab activeSymbol="BTCUSDT" chartActionsRef={ref} />, "ar");
    fireEvent.click(screen.getByRole("button", { name: "ما هو الاتجاه؟" }));
    expect(screen.getByText(/الاتجاه \(BTCUSDT\): صاعد/)).toBeTruthy();
  });
});

describe("DataWindowRailTab", () => {
  it("shows loading state when snapshot has no bars", () => {
    const ref = makeRef(null);
    renderWithLocale(
      <DataWindowRailTab activeSymbol="BTCUSDT" hoveredCandle={null} chartActionsRef={ref} />,
      "en"
    );
    expect(screen.getByText("Loading candle data…")).toBeTruthy();
    expect((screen.getByRole("button", { name: /CSV/i }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("renders latest bar, active indicators, and recent bars table", () => {
    const ref = makeRef(makeSnapshot());
    renderWithLocale(
      <DataWindowRailTab activeSymbol="BTCUSDT" hoveredCandle={null} chartActionsRef={ref} />,
      "en"
    );
    expect(screen.getByText("BTCUSDT (1h)")).toBeTruthy();
    expect(screen.getByText("Latest Bar")).toBeTruthy();
    expect(screen.getByText("Active Indicators")).toBeTruthy();
    expect(screen.getByText("SMA")).toBeTruthy();
    expect(screen.getByText(/value:145\.25/)).toBeTruthy();
    expect((screen.getByRole("button", { name: /CSV/i }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("prefers hoveredCandle over latest bar", () => {
    const ref = makeRef(makeSnapshot());
    renderWithLocale(
      <DataWindowRailTab
        activeSymbol="BTCUSDT"
        hoveredCandle={{
          timestamp: 1700000000000,
          open: 120,
          high: 125,
          low: 118,
          close: 124,
          volume: 9999,
          changePct: 3.33,
        }}
        chartActionsRef={ref}
      />,
      "en"
    );
    expect(screen.getByText("Cursor Bar")).toBeTruthy();
    expect(screen.getByText("+3.33%")).toBeTruthy();
  });
});

describe("AIHistoryRailTab", () => {
  it("shows empty state when no history and no live AI zones", () => {
    renderWithLocale(
      <AIHistoryRailTab
        aiZones={[]}
        aiSummaryAr=""
        aiSummaryEn=""
        aiHistory={[]}
        setSymbol={vi.fn()}
        setAIAnalysis={vi.fn()}
        setAIAnalysisPayload={vi.fn()}
        setAIBannerVisible={vi.fn()}
      />,
      "en"
    );
    expect(screen.getByText("No AI analysis history yet")).toBeTruthy();
  });

  it("opens live inspector and dispatches wrapped payload on history click", () => {
    const setSymbol = vi.fn();
    const setAIAnalysis = vi.fn();
    const setAIAnalysisPayload = vi.fn();
    const setAIBannerVisible = vi.fn();
    const onCloseMobile = vi.fn();

    const wrappedItem = {
      id: "ai-1",
      symbol: "ETHUSDT",
      timeframe: "4h",
      school: "smc",
      summary_ar: "ملخص عربي",
      summary_en: "English summary",
      created_at: "2026-12-01T00:00:00Z",
      zones_json: {
        bias: "bullish",
        confidence: 84,
        zones: [],
        structureBreaks: [],
        fibLevels: [],
      },
    } as unknown as AIAnalysis;

    renderWithLocale(
      <AIHistoryRailTab
        aiZones={[]}
        aiSummaryAr=""
        aiSummaryEn="Live summary"
        aiHistory={[wrappedItem]}
        setSymbol={setSymbol}
        setAIAnalysis={setAIAnalysis}
        setAIAnalysisPayload={setAIAnalysisPayload}
        setAIBannerVisible={setAIBannerVisible}
        onCloseMobile={onCloseMobile}
      />,
      "en"
    );

    fireEvent.click(screen.getByRole("button", { name: "Open Live Chart AI Inspector" }));
    expect(setAIBannerVisible).toHaveBeenCalledWith(true);
    expect(onCloseMobile).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByText("ETHUSDT · 4h").closest("button")!);
    expect(setSymbol).toHaveBeenCalledWith("ETHUSDT");
    expect(setAIAnalysisPayload).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "ai-1",
        symbol: "ETHUSDT",
        timeframe: "4h",
        school: "smc",
        bias: "bullish",
        confidence: 84,
      })
    );
    expect(setAIAnalysis).not.toHaveBeenCalled();
  });

  it("dispatches legacy array zones_json via setAIAnalysis", () => {
    const setAIAnalysis = vi.fn();
    const setAIAnalysisPayload = vi.fn();
    const legacyItem = {
      id: "ai-2",
      symbol: "BTCUSDT",
      timeframe: "1h",
      school: "confluence",
      summary_ar: "تحليل قديم",
      summary_en: "Legacy analysis",
      created_at: "2026-12-01T00:00:00Z",
      zones_json: [],
    } as unknown as AIAnalysis;

    renderWithLocale(
      <AIHistoryRailTab
        aiZones={[]}
        aiSummaryAr=""
        aiSummaryEn=""
        aiHistory={[legacyItem]}
        setSymbol={vi.fn()}
        setAIAnalysis={setAIAnalysis}
        setAIAnalysisPayload={setAIAnalysisPayload}
        setAIBannerVisible={vi.fn()}
      />,
      "ar"
    );

    fireEvent.click(screen.getByText("تحليل قديم").closest("button")!);
    expect(setAIAnalysis).toHaveBeenCalledWith([], "neutral", "تحليل قديم", "Legacy analysis");
    expect(setAIAnalysisPayload).not.toHaveBeenCalled();
  });
});

describe("WatchlistRailTab", () => {
  const tickers: TickerView[] = [
    {
      symbol: "BTCUSDT",
      lastPrice: 95000,
      priceChange: 1000,
      priceChangePercent: 1.06,
      highPrice: 96000,
      lowPrice: 93000,
      volume: 1000,
      quoteVolume: 95_000_000,
    },
    {
      symbol: "ETHUSDT",
      lastPrice: 3500,
      priceChange: -50,
      priceChangePercent: -1.41,
      highPrice: 3600,
      lowPrice: 3400,
      volume: 5000,
      quoteVolume: 17_500_000,
    },
  ];

  const tickerMap = new Map(
    tickers.map((t) => [t.symbol, { lastPrice: t.lastPrice, priceChangePercent: t.priceChangePercent }])
  );

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("filters symbols, switches sort, opens options menu, and edits notes", async () => {
    const setSymbolNote = vi.fn();
    const createWatchlist = vi.fn();
    const setSymbol = vi.fn();

    renderWithLocale(
      <WatchlistRailTab
        activeSymbol="BTCUSDT"
        setSymbol={setSymbol}
        watchlist={[
          { symbol: "--- CRYPTO ---", order: 0 },
          { symbol: "BTCUSDT", order: 1 },
          { symbol: "ETHUSDT", order: 2 },
        ]}
        watchlists={[
          {
            id: "wl-1",
            name: "Main",
            symbols: [
              { symbol: "BTCUSDT", order: 0 },
              { symbol: "ETHUSDT", order: 1 },
            ],
          },
        ]}
        activeWatchlistId="wl-1"
        setActiveWatchlistId={vi.fn()}
        createWatchlist={createWatchlist}
        renameWatchlist={vi.fn()}
        deleteWatchlist={vi.fn()}
        importWatchlistSymbols={vi.fn()}
        removeFromWatchlist={vi.fn()}
        reorderWatchlist={vi.fn()}
        symbolFlags={{ BTCUSDT: "#22c55e" }}
        toggleSymbolFlag={vi.fn()}
        setSymbolSearchOpen={vi.fn()}
        symbolNotes={{ BTCUSDT: "Breakout watch" }}
        setSymbolNote={setSymbolNote}
        tickerMap={tickerMap}
        allTickers={tickers}
      />,
      "en"
    );

    expect(screen.getByText("CRYPTO")).toBeTruthy();
    expect(screen.getByText("BTCUSDT")).toBeTruthy();
    expect(screen.getByText("ETHUSDT")).toBeTruthy();

    // Filter hides non-matching symbols and section headers
    const filter = screen.getByLabelText("Filter watchlist");
    fireEvent.change(filter, { target: { value: "ETH" } });
    expect(screen.queryByText("BTCUSDT")).toBeNull();
    expect(screen.getByText("ETHUSDT")).toBeTruthy();

    // Clear filter and test New Watchlist prompt
    fireEvent.change(filter, { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Watchlist options" }));
    fireEvent.click(screen.getByRole("button", { name: "New Watchlist" }));
    const nameInput = screen.getByPlaceholderText("Watchlist name…");
    fireEvent.change(nameInput, { target: { value: "Swing List" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(createWatchlist).toHaveBeenCalledWith("Swing List");

    // Edit note
    const noteArea = screen.getByPlaceholderText("Private note for this symbol…");
    fireEvent.change(noteArea, { target: { value: "Updated note" } });
    expect(setSymbolNote).toHaveBeenCalledWith("BTCUSDT", "Updated note");

    // Collapse section header
    fireEvent.click(screen.getByText("CRYPTO"));
    await waitFor(() => {
      expect(screen.queryByText("ETHUSDT")).toBeNull();
    });
  });

  it("formats source labels cleanly for Binance, exchanges, and delayed symbols", () => {
    const tx = (_ar: string, en: string) => en;
    expect(getSymbolSourceLabel("BTCUSDT", tx)).toBe("Binance");
    expect(getSymbolSourceLabel("MEXC:BTCUSDT", tx)).toBe("MEXC");
    expect(getSymbolSourceLabel("AAPL", tx)).toBe("Delayed");
  });
});
