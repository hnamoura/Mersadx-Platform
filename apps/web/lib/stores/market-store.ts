"use client";

import { create } from "zustand";

export type ChartType =
  | "candles"
  | "hollow-candles"
  | "hollow-up"
  | "hollow-down"
  | "ohlc"
  | "area"
  | "line"
  | "line-markers"
  | "hlc-area"
  | "columns"
  | "heikin-ashi"
  | "hollow-heikin"
  | "baseline"
  | "step-line"
  | "smooth-line"
  | "histogram-bar"
  | "range-bar"
  | "kagi-style"
  | "renko-style"
  | "line-break"
  | "volume-candles"
  | "point-figure";

export type Timeframe =
  | "1s"
  | "5s"
  | "10s"
  | "15s"
  | "30s"
  | "1m"
  | "3m"
  | "5m"
  | "15m"
  | "30m"
  | "1h"
  | "2h"
  | "4h"
  | "6h"
  | "8h"
  | "12h"
  | "1d"
  | "3d"
  | "1w"
  | "1M"
  | "1Y";

export type SplitLayout = "1x1" | "1x2" | "2x1" | "2x2" | "1x3" | "2x3" | "3x2" | "4x2";
export type SplitView = SplitLayout;
export type ConnectionStatus = "live" | "delayed" | "reconnecting";

export interface WatchlistItem {
  symbol: string;
  order: number;
}

export interface NamedWatchlist {
  id: string;
  name: string;
  symbols: WatchlistItem[];
}

export const DEFAULT_TIMEFRAME: Timeframe = "1h";
export const DEFAULT_SYMBOL = "BTCUSDT";

export const DEFAULT_WATCHLIST_ITEMS: WatchlistItem[] = [
  { symbol: "BTCUSDT", order: 0 },
  { symbol: "ETHUSDT", order: 1 },
  { symbol: "SOLUSDT", order: 2 },
  { symbol: "BNBUSDT", order: 3 },
];

export const DEFAULT_PANE_SYMBOLS: string[] = [
  "BTCUSDT",
  "ETHUSDT",
  "SOLUSDT",
  "BNBUSDT",
  "XRPUSDT",
  "ADAUSDT",
  "DOGEUSDT",
  "AVAXUSDT",
];

export const DEFAULT_PANE_TIMEFRAMES: Timeframe[] = [
  "1h",
  "1h",
  "1h",
  "1h",
  "1h",
  "1h",
  "1h",
  "1h",
];

export const DEFAULT_PANE_CHART_TYPES: ChartType[] = [
  "candles",
  "candles",
  "candles",
  "candles",
  "candles",
  "candles",
  "candles",
  "candles",
];

export const SYMBOL_FLAG_PALETTE = [
  "#ef4444",
  "#f97316",
  "#eab308",
  "#22c55e",
  "#06b6d4",
  "#3b82f6",
  "#a855f7",
];

type StateUpdater<T> = T | ((prev: T) => T);

function resolveUpdater<T>(next: StateUpdater<T>, prev: T): T {
  return typeof next === "function" ? (next as (p: T) => T)(prev) : next;
}

function getActiveListSymbols(watchlists: NamedWatchlist[], activeWatchlistId: string): WatchlistItem[] {
  return watchlists.find((w) => w.id === activeWatchlistId)?.symbols ?? watchlists[0]?.symbols ?? [];
}

function createDefaultWatchlists(): NamedWatchlist[] {
  return [
    {
      id: "default",
      name: "Main",
      symbols: DEFAULT_WATCHLIST_ITEMS.map((item) => ({ ...item })),
    },
  ];
}

function createInitialMarketState() {
  return {
    symbol: DEFAULT_SYMBOL,
    timeframe: DEFAULT_TIMEFRAME,
    chartType: "candles" as ChartType,
    splitLayout: "1x1" as SplitLayout,
    watchlists: createDefaultWatchlists(),
    activeWatchlistId: "default",
    symbolFlags: {} as Record<string, string>,
    compareSymbols: [] as string[],
    connectionStatus: "live" as ConnectionStatus,
    activePaneIndex: 0,
    syncSplitCrosshair: true,
    syncSplitRange: true,
    syncSplitDrawings: false,
    syncSplitSymbol: false,
    paneSymbols: [...DEFAULT_PANE_SYMBOLS],
    paneTimeframes: [...DEFAULT_PANE_TIMEFRAMES],
    paneChartTypes: [...DEFAULT_PANE_CHART_TYPES],
  };
}

function normalizeWatchlistSymbol(sym: string): string {
  const clean = sym.trim();
  if (clean.startsWith("---") || clean.startsWith("===")) return clean;
  if (
    clean.startsWith("CG:") ||
    clean.startsWith("GT:") ||
    clean.startsWith("cg:") ||
    clean.startsWith("gt:")
  ) {
    const colonIdx = clean.indexOf(":");
    return `${clean.slice(0, colonIdx + 1).toUpperCase()}${clean.slice(colonIdx + 1)}`;
  }
  return clean.toUpperCase();
}

export interface MarketStoreState {
  symbol: string;
  timeframe: Timeframe;
  chartType: ChartType;
  splitLayout: SplitLayout;
  watchlists: NamedWatchlist[];
  activeWatchlistId: string;
  symbolFlags: Record<string, string>;
  compareSymbols: string[];
  connectionStatus: ConnectionStatus;
  activePaneIndex: number;
  syncSplitCrosshair: boolean;
  syncSplitRange: boolean;
  syncSplitDrawings: boolean;
  syncSplitSymbol: boolean;
  paneSymbols: string[];
  paneTimeframes: Timeframe[];
  paneChartTypes: ChartType[];

  setSymbol: (symbol: string) => void;
  setTimeframe: (timeframe: Timeframe) => void;
  setChartType: (chartType: ChartType) => void;
  setSplitLayoutState: (splitLayout: SplitLayout) => void;

  setWatchlists: (next: StateUpdater<NamedWatchlist[]>) => void;
  setActiveWatchlistIdState: (id: string) => void;
  setActiveWatchlistId: (id: string) => void;
  setWatchlist: (updater: StateUpdater<WatchlistItem[]>) => void;
  createWatchlist: (name: string) => string | null;
  renameWatchlist: (id: string, name: string) => void;
  deleteWatchlist: (id: string) => void;
  importWatchlistSymbols: (symbols: string[]) => void;
  addToWatchlist: (symbol: string) => void;
  removeFromWatchlist: (symbol: string) => void;
  reorderWatchlist: (symbols: string[]) => void;
  resetWatchlists: () => void;

  setSymbolFlags: (next: StateUpdater<Record<string, string>>) => void;
  toggleSymbolFlag: (symbol: string, explicitColor?: string | null) => void;

  setCompareSymbolsState: (next: StateUpdater<string[]>) => void;
  addCompareSymbol: (symbol: string) => void;
  removeCompareSymbol: (symbol: string) => void;
  setCompareSymbols: (symbols: string[]) => void;

  setConnectionStatus: (status: ConnectionStatus) => void;
  setActivePaneIndex: (idx: number) => void;
  setSyncSplitCrosshair: (sync: boolean) => void;
  setSyncSplitRange: (sync: boolean) => void;
  setSyncSplitDrawings: (sync: boolean) => void;
  setSyncSplitSymbol: (sync: boolean) => void;
  setPaneSymbols: (next: StateUpdater<string[]>) => void;
  setPaneTimeframes: (next: StateUpdater<Timeframe[]>) => void;
  setPaneChartTypes: (next: StateUpdater<ChartType[]>) => void;

  resetMarket: () => void;
}

/**
 * Focused Zustand slice for market/symbol selection, watchlists, compare symbols,
 * split-pane configuration, and connection status extracted from
 * ChartStoreProvider (Phase 5.8).
 *
 * Components can subscribe granularly via `useMarketStore((s) => s.symbol)`
 * without subscribing to the monolithic ChartContext, while `useChartStore()`
 * continues to mirror every field and action for 100% backwards compatibility.
 */
export const useMarketStore = create<MarketStoreState>((set, get) => ({
  ...createInitialMarketState(),

  setSymbol: (symbol) => set({ symbol }),
  setTimeframe: (timeframe) => set({ timeframe }),
  setChartType: (chartType) => set({ chartType }),
  setSplitLayoutState: (splitLayout) => set({ splitLayout }),

  setWatchlists: (next) =>
    set((state) => ({ watchlists: resolveUpdater(next, state.watchlists) })),
  setActiveWatchlistIdState: (id) => set({ activeWatchlistId: id }),
  setActiveWatchlistId: (id) => {
    if (get().watchlists.some((w) => w.id === id)) {
      set({ activeWatchlistId: id });
    }
  },
  setWatchlist: (updater) =>
    set((state) => {
      const targetId = state.watchlists.some((l) => l.id === state.activeWatchlistId)
        ? state.activeWatchlistId
        : state.watchlists[0]?.id ?? "default";
      return {
        watchlists: state.watchlists.map((l) => {
          if (l.id !== targetId) return l;
          return { ...l, symbols: resolveUpdater(updater, l.symbols) };
        }),
      };
    }),
  createWatchlist: (name) => {
    const clean = name.trim();
    if (!clean) return null;
    const id = `wl-${Date.now()}`;
    const currentSymbol = get().symbol;
    set((state) => ({
      watchlists: [
        ...state.watchlists,
        { id, name: clean, symbols: [{ symbol: currentSymbol, order: 0 }] },
      ],
      activeWatchlistId: id,
    }));
    return id;
  },
  renameWatchlist: (id, name) => {
    const clean = name.trim();
    if (!clean) return;
    set((state) => ({
      watchlists: state.watchlists.map((w) => (w.id === id ? { ...w, name: clean } : w)),
    }));
  },
  deleteWatchlist: (id) =>
    set((state) => {
      if (state.watchlists.length <= 1) return state;
      const remaining = state.watchlists.filter((w) => w.id !== id);
      return {
        watchlists: remaining,
        activeWatchlistId:
          state.activeWatchlistId === id && remaining[0]
            ? remaining[0].id
            : state.activeWatchlistId,
      };
    }),
  importWatchlistSymbols: (symbols) => {
    const cleaned = Array.from(
      new Set(
        symbols
          .map((s) => s.trim())
          .filter((s) => s.length > 0 && s.length <= 48)
          .map((s) => (s.startsWith("---") || s.startsWith("===") ? s : s.toUpperCase()))
      )
    );
    if (cleaned.length === 0) return;
    get().setWatchlist((prev) => {
      const existing = new Set(prev.map((w) => w.symbol));
      const merged = [...prev];
      for (const s of cleaned) {
        if (!existing.has(s)) merged.push({ symbol: s, order: merged.length });
      }
      return merged;
    });
  },
  addToWatchlist: (sym) => {
    const clean = sym.trim();
    if (!clean || clean.length > 48) return;
    const normalized = normalizeWatchlistSymbol(clean);
    const currentList = getActiveListSymbols(get().watchlists, get().activeWatchlistId);
    if (currentList.some((w) => w.symbol === normalized)) return;
    get().setWatchlist((prev) => [...prev, { symbol: normalized, order: prev.length }]);
  },
  removeFromWatchlist: (sym) => {
    get().setWatchlist((prev) =>
      prev.filter((w) => w.symbol !== sym).map((w, order) => ({ ...w, order }))
    );
  },
  reorderWatchlist: (symbols) => {
    get().setWatchlist(symbols.map((sym, order) => ({ symbol: sym, order })));
  },
  resetWatchlists: () =>
    set({
      watchlists: createDefaultWatchlists(),
      activeWatchlistId: "default",
    }),

  setSymbolFlags: (next) =>
    set((state) => ({ symbolFlags: resolveUpdater(next, state.symbolFlags) })),
  toggleSymbolFlag: (sym, explicitColor) => {
    const clean = sym.trim().toUpperCase();
    if (!clean) return;
    set((state) => {
      const next = { ...state.symbolFlags };
      if (explicitColor === null) {
        delete next[clean];
        return { symbolFlags: next };
      }
      if (typeof explicitColor === "string") {
        next[clean] = explicitColor;
        return { symbolFlags: next };
      }
      const cur = state.symbolFlags[clean];
      const idx = cur ? SYMBOL_FLAG_PALETTE.indexOf(cur) : -1;
      if (idx === SYMBOL_FLAG_PALETTE.length - 1) {
        delete next[clean];
      } else {
        next[clean] = SYMBOL_FLAG_PALETTE[idx + 1];
      }
      return { symbolFlags: next };
    });
  },

  setCompareSymbolsState: (next) =>
    set((state) => ({ compareSymbols: resolveUpdater(next, state.compareSymbols) })),
  addCompareSymbol: (sym) => {
    const clean = sym.trim().toUpperCase();
    if (!clean) return;
    set((state) => {
      if (state.compareSymbols.includes(clean) || state.compareSymbols.length >= 3) {
        return state;
      }
      return { compareSymbols: [...state.compareSymbols, clean] };
    });
  },
  removeCompareSymbol: (sym) =>
    set((state) => ({
      compareSymbols: state.compareSymbols.filter((s) => s !== sym),
    })),
  setCompareSymbols: (symbols) => set({ compareSymbols: symbols.slice(0, 3) }),

  setConnectionStatus: (connectionStatus) => set({ connectionStatus }),
  setActivePaneIndex: (activePaneIndex) => set({ activePaneIndex }),
  setSyncSplitCrosshair: (syncSplitCrosshair) => set({ syncSplitCrosshair }),
  setSyncSplitRange: (syncSplitRange) => set({ syncSplitRange }),
  setSyncSplitDrawings: (syncSplitDrawings) => set({ syncSplitDrawings }),
  setSyncSplitSymbol: (syncSplitSymbol) => set({ syncSplitSymbol }),
  setPaneSymbols: (next) =>
    set((state) => ({ paneSymbols: resolveUpdater(next, state.paneSymbols) })),
  setPaneTimeframes: (next) =>
    set((state) => ({ paneTimeframes: resolveUpdater(next, state.paneTimeframes) })),
  setPaneChartTypes: (next) =>
    set((state) => ({ paneChartTypes: resolveUpdater(next, state.paneChartTypes) })),

  resetMarket: () => set(createInitialMarketState()),
}));
