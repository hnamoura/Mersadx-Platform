import { describe, it, expect, beforeEach } from "vitest";
import { act, renderHook } from "@testing-library/react";
import {
  DEFAULT_PANE_CHART_TYPES,
  DEFAULT_PANE_SYMBOLS,
  DEFAULT_PANE_TIMEFRAMES,
  DEFAULT_SYMBOL,
  DEFAULT_TIMEFRAME,
  DEFAULT_WATCHLIST_ITEMS,
  SYMBOL_FLAG_PALETTE,
  useMarketStore,
} from "@/lib/stores/market-store";

describe("useMarketStore (Zustand slice)", () => {
  beforeEach(() => {
    useMarketStore.getState().resetMarket();
  });

  it("initializes with expected defaults and cloned arrays", () => {
    const s = useMarketStore.getState();
    expect(s.symbol).toBe(DEFAULT_SYMBOL);
    expect(s.timeframe).toBe(DEFAULT_TIMEFRAME);
    expect(s.chartType).toBe("candles");
    expect(s.splitLayout).toBe("1x1");
    expect(s.connectionStatus).toBe("live");
    expect(s.activePaneIndex).toBe(0);
    expect(s.syncSplitCrosshair).toBe(true);
    expect(s.syncSplitRange).toBe(true);
    expect(s.syncSplitDrawings).toBe(false);
    expect(s.syncSplitSymbol).toBe(false);
    expect(s.compareSymbols).toEqual([]);
    expect(s.symbolFlags).toEqual({});
    expect(s.activeWatchlistId).toBe("default");
    expect(s.watchlists).toHaveLength(1);
    expect(s.watchlists[0].symbols).toEqual(DEFAULT_WATCHLIST_ITEMS);
    expect(s.watchlists[0].symbols).not.toBe(DEFAULT_WATCHLIST_ITEMS);
    expect(s.paneSymbols).toEqual(DEFAULT_PANE_SYMBOLS);
    expect(s.paneSymbols).not.toBe(DEFAULT_PANE_SYMBOLS);
    expect(s.paneTimeframes).toEqual(DEFAULT_PANE_TIMEFRAMES);
    expect(s.paneChartTypes).toEqual(DEFAULT_PANE_CHART_TYPES);
  });

  it("updates core symbol, timeframe, chartType, splitLayout, connection, and panes", () => {
    const { result } = renderHook(() => useMarketStore());

    act(() => {
      result.current.setSymbol("ETHUSDT");
      result.current.setTimeframe("4h");
      result.current.setChartType("heikin-ashi");
      result.current.setSplitLayoutState("2x2");
      result.current.setConnectionStatus("delayed");
      result.current.setActivePaneIndex(2);
      result.current.setSyncSplitCrosshair(false);
      result.current.setSyncSplitRange(false);
      result.current.setSyncSplitDrawings(true);
      result.current.setSyncSplitSymbol(true);
      result.current.setPaneSymbols((prev) => prev.map((sym, i) => (i === 0 ? "SOLUSDT" : sym)));
      result.current.setPaneTimeframes((prev) => prev.map((tf, i) => (i === 1 ? "15m" : tf)));
      result.current.setPaneChartTypes((prev) => prev.map((ct, i) => (i === 2 ? "line" : ct)));
    });

    expect(result.current.symbol).toBe("ETHUSDT");
    expect(result.current.timeframe).toBe("4h");
    expect(result.current.chartType).toBe("heikin-ashi");
    expect(result.current.splitLayout).toBe("2x2");
    expect(result.current.connectionStatus).toBe("delayed");
    expect(result.current.activePaneIndex).toBe(2);
    expect(result.current.syncSplitCrosshair).toBe(false);
    expect(result.current.syncSplitRange).toBe(false);
    expect(result.current.syncSplitDrawings).toBe(true);
    expect(result.current.syncSplitSymbol).toBe(true);
    expect(result.current.paneSymbols[0]).toBe("SOLUSDT");
    expect(result.current.paneTimeframes[1]).toBe("15m");
    expect(result.current.paneChartTypes[2]).toBe("line");
  });

  it("manages named watchlists: create, guard switch, rename, delete, and prevent deleting last list", () => {
    const store = useMarketStore.getState();

    // Blank name ignored
    expect(store.createWatchlist("   ")).toBeNull();
    expect(useMarketStore.getState().watchlists).toHaveLength(1);

    // Cannot delete the only watchlist
    store.deleteWatchlist("default");
    expect(useMarketStore.getState().watchlists).toHaveLength(1);

    // Creating a watchlist seeds it with current symbol and activates it
    store.setSymbol("XRPUSDT");
    const newId = useMarketStore.getState().createWatchlist("  DeFi  ");
    expect(newId).toBeTruthy();
    expect(useMarketStore.getState().activeWatchlistId).toBe(newId);
    const created = useMarketStore.getState().watchlists.find((w) => w.id === newId);
    expect(created?.name).toBe("DeFi");
    expect(created?.symbols).toEqual([{ symbol: "XRPUSDT", order: 0 }]);

    // Guarded switch ignores unknown ids
    useMarketStore.getState().setActiveWatchlistId("nonexistent");
    expect(useMarketStore.getState().activeWatchlistId).toBe(newId);

    // Rename updates matching list and ignores empty
    useMarketStore.getState().renameWatchlist(newId!, "  Alts  ");
    useMarketStore.getState().renameWatchlist(newId!, "   ");
    expect(useMarketStore.getState().watchlists.find((w) => w.id === newId)?.name).toBe("Alts");

    // Delete falls back to first remaining list
    useMarketStore.getState().deleteWatchlist(newId!);
    expect(useMarketStore.getState().watchlists).toHaveLength(1);
    expect(useMarketStore.getState().activeWatchlistId).toBe("default");
  });

  it("normalizes, deduplicates, imports, reorders, and removes watchlist symbols", () => {
    const s = useMarketStore.getState();

    s.addToWatchlist("  adausdt ");
    s.addToWatchlist("ADAUSDT"); // duplicate ignored
    s.addToWatchlist("cg:bitcoin"); // preserves lowercase id after CG:
    s.addToWatchlist("gt:eth_0xabc");
    s.addToWatchlist("--- Section ---");
    s.addToWatchlist("   "); // ignored
    s.addToWatchlist("X".repeat(49)); // >48 chars ignored

    const syms = useMarketStore.getState().watchlists[0].symbols.map((w) => w.symbol);
    expect(syms).toEqual([
      "BTCUSDT",
      "ETHUSDT",
      "SOLUSDT",
      "BNBUSDT",
      "ADAUSDT",
      "CG:bitcoin",
      "GT:eth_0xabc",
      "--- Section ---",
    ]);

    s.importWatchlistSymbols(["dotusdt", "BTCUSDT", "=== Group ===", "  ", "avaxusdt"]);
    const afterImport = useMarketStore.getState().watchlists[0].symbols.map((w) => w.symbol);
    expect(afterImport).toContain("DOTUSDT");
    expect(afterImport).toContain("=== Group ===");
    expect(afterImport).toContain("AVAXUSDT");
    expect(afterImport.filter((x) => x === "BTCUSDT")).toHaveLength(1);

    s.removeFromWatchlist("SOLUSDT");
    const afterRemove = useMarketStore.getState().watchlists[0].symbols;
    expect(afterRemove.some((w) => w.symbol === "SOLUSDT")).toBe(false);
    expect(afterRemove.every((w, idx) => w.order === idx)).toBe(true);

    s.reorderWatchlist(["ETHUSDT", "BTCUSDT"]);
    expect(useMarketStore.getState().watchlists[0].symbols).toEqual([
      { symbol: "ETHUSDT", order: 0 },
      { symbol: "BTCUSDT", order: 1 },
    ]);

    s.resetWatchlists();
    expect(useMarketStore.getState().watchlists[0].symbols).toEqual(DEFAULT_WATCHLIST_ITEMS);
  });

  it("cycles symbol flags and manages explicit flag colors", () => {
    const s = useMarketStore.getState();

    // Empty symbol ignored
    s.toggleSymbolFlag("   ");
    expect(useMarketStore.getState().symbolFlags).toEqual({});

    // Cycle through full palette then clear
    for (let i = 0; i < SYMBOL_FLAG_PALETTE.length; i++) {
      s.toggleSymbolFlag("btcusdt");
      expect(useMarketStore.getState().symbolFlags.BTCUSDT).toBe(SYMBOL_FLAG_PALETTE[i]);
    }
    s.toggleSymbolFlag("btcusdt");
    expect(useMarketStore.getState().symbolFlags.BTCUSDT).toBeUndefined();

    // Explicit color & explicit null clear
    s.toggleSymbolFlag("ethusdt", "#123456");
    expect(useMarketStore.getState().symbolFlags.ETHUSDT).toBe("#123456");
    s.toggleSymbolFlag("ethusdt", null);
    expect(useMarketStore.getState().symbolFlags.ETHUSDT).toBeUndefined();
  });

  it("caps compare symbols at 3, deduplicates, removes, and resets cleanly", () => {
    const s = useMarketStore.getState();

    s.addCompareSymbol("ethusdt");
    s.addCompareSymbol("ETHUSDT"); // duplicate ignored
    s.addCompareSymbol("solusdt");
    s.addCompareSymbol("bnbusdt");
    s.addCompareSymbol("xrpusdt"); // capped at 3
    expect(useMarketStore.getState().compareSymbols).toEqual(["ETHUSDT", "SOLUSDT", "BNBUSDT"]);

    s.removeCompareSymbol("SOLUSDT");
    expect(useMarketStore.getState().compareSymbols).toEqual(["ETHUSDT", "BNBUSDT"]);

    s.setCompareSymbols(["A", "B", "C", "D"]);
    expect(useMarketStore.getState().compareSymbols).toEqual(["A", "B", "C"]);

    s.resetMarket();
    expect(useMarketStore.getState().compareSymbols).toEqual([]);
    expect(useMarketStore.getState().symbol).toBe(DEFAULT_SYMBOL);
    expect(useMarketStore.getState().paneSymbols).toEqual(DEFAULT_PANE_SYMBOLS);
  });
});
