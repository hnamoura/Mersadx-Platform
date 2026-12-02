"use client";

import * as React from "react";
import { INDICATOR_DEFS } from "@/lib/indicators";
import { TickerView } from "@mersadx/shared";
import type { Profile } from "@/lib/supabase";

export type Locale = "ar" | "en";
export type Theme = "dark" | "light";
export type ChartType = "candles" | "hollow-candles" | "ohlc" | "area" | "line" | "heikin-ashi";
export type Timeframe = "1m" | "3m" | "5m" | "15m" | "30m" | "1h" | "2h" | "4h" | "6h" | "8h" | "12h" | "1d" | "3d" | "1w" | "1M";
export type SplitLayout = "1x1" | "1x2" | "2x1" | "2x2";

export type IndicatorCategory =
  | "trend"
  | "momentum"
  | "volatility"
  | "volume"
  | "profile"
  | "patterns";

export type IndicatorSource = "built-in" | "my-scripts" | "store";

export type AlertCondition = "priceAbove" | "priceBelow" | "changeAbove" | "changeBelow";

export interface Alert {
  id: string;
  symbol: string;
  condition: AlertCondition;
  value: number;
  active: boolean;
  triggered: boolean;
  createdAt: number;
}

export type IndicatorView = "all" | "on-chart" | "favorites";

export interface IndicatorDef {
  id: string;
  name: string;
  abbr: string;
  category: IndicatorCategory;
  description: string;
  formula?: string;
  native?: boolean; // true = native KLineChart indicator
  overlay?: boolean; // true = draws on price pane, false = separate pane
  params: IndicatorParam[];
}

export interface IndicatorParam {
  key: string;
  label: string;
  type: "number" | "select" | "boolean" | "color";
  default: number | string | boolean;
  options?: { label: string; value: string | number }[];
  min?: number;
  max?: number;
  step?: number;
}

export interface ActiveIndicator {
  id: string; // unique instance id (uuid-ish)
  defId: string;
  visible: boolean;
  panel: "price" | "separate";
  params: Record<string, number | string | boolean>;
  color?: string;
}

export interface Drawing {
  id: string;
  tool: DrawingTool;
  points: number[]; // flattened [x1,y1,x2,y2,...]
  color: string;
  visible: boolean;
}

export type DrawingTool =
  | "crosshair"
  | "trendline"
  | "horizontal-ray"
  | "vertical-ray"
  | "parallel-channel"
  | "fib-retracement"
  | "elliott-wave"
  | "brush"
  | "text"
  | "price-range"
  | "long-short"
  | "magnet";

export type SplitView = "1x1" | "1x2" | "2x1" | "2x2";

export interface WatchlistItem {
  symbol: string;
  order: number;
}

export interface ChartState {
  // core
  symbol: string;
  setSymbol: (symbol: string) => void;
  timeframe: Timeframe;
  setTimeframe: (timeframe: Timeframe) => void;
  chartType: ChartType;
  setChartType: (chartType: ChartType) => void;
  splitLayout: SplitLayout;
  setSplitLayout: (splitLayout: SplitLayout) => void;
  theme: Theme;
  setTheme: (theme: Theme) => void;
  locale: Locale;
  setLocale: (locale: Locale) => void;

  // indicators
  indicatorDefs: IndicatorDef[];
  activeIndicators: ActiveIndicator[];
  addIndicator: (defId: string) => void;
  removeIndicator: (instanceId: string) => void;
  toggleIndicator: (instanceId: string) => void;
  updateIndicatorParams: (instanceId: string, params: Partial<Record<string, number | string | boolean>>) => void;
  setIndicatorPanel: (instanceId: string, panel: "price" | "separate") => void;
  setIndicatorColor: (instanceId: string, color: string) => void;

  // drawings
  drawings: Drawing[];
  selectedTool: DrawingTool | null;
  setSelectedTool: (tool: DrawingTool | null) => void;
  addDrawing: (drawing: Drawing) => void;
  updateDrawing: (id: string, partial: Partial<Drawing>) => void;
  removeDrawing: (id: string) => void;
  toggleDrawing: (id: string) => void;
  clearDrawings: () => void;
  undo: () => void;
  redo: () => void;

  // watchlist
  watchlist: WatchlistItem[];
  addToWatchlist: (symbol: string) => void;
  removeFromWatchlist: (symbol: string) => void;
  reorderWatchlist: (symbols: string[]) => void;

  // compare symbols
  compareSymbols: string[];
  addCompareSymbol: (symbol: string) => void;
  removeCompareSymbol: (symbol: string) => void;
  setCompareSymbols: (symbols: string[]) => void;

  // modal
  indicatorsModalOpen: boolean;
  setIndicatorsModalOpen: (open: boolean) => void;
  symbolSearchOpen: boolean;
  setSymbolSearchOpen: (open: boolean) => void;
  indicatorView: IndicatorView;
  setIndicatorView: (view: IndicatorView) => void;
  indicatorSource: IndicatorSource;
  setIndicatorSource: (source: IndicatorSource) => void;
  indicatorCategory: IndicatorCategory | null;
  setIndicatorCategory: (category: IndicatorCategory | null) => void;
  selectedIndicator: IndicatorDef | null;
  setSelectedIndicator: (def: IndicatorDef | null) => void;

  // alerts
  alerts: Alert[];
  alertsModalOpen: boolean;
  setAlertsModalOpen: (open: boolean) => void;
  prefillSymbol: string | null;
  setPrefillSymbol: (symbol: string | null) => void;

  // auth
  profile: Profile | null;
  setProfile: (profile: Profile | null) => void;

  // AI analysis
  aiZones: Array<{ type: string; label: string; price_high: number; price_low: number; time_start: number; time_end: number; color: string }>;
  aiBias: string;
  aiAnalysisLoading: boolean;
  setAIAnalysis: (zones: any[], bias: string) => void;
  setAIAnalysisLoading: (loading: boolean) => void;

  addAlert: (alert: Omit<Alert, "id" | "createdAt" | "triggered">) => void;
  removeAlert: (id: string) => void;
  toggleAlert: (id: string) => void;
  updateAlert: (id: string, partial: Partial<Alert>) => void;
  checkAlerts: (tickers: Record<string, TickerView>) => void;
}

const DEFAULT_TIMEFRAME: Timeframe = "1h";
const DEFAULT_SYMBOL = "BTCUSDT";

const ChartContext = React.createContext<ChartState | null>(null);

export const ChartProvider = ({ children }: { children: React.ReactNode }) => {
  const [symbol, setSymbolState] = React.useState(DEFAULT_SYMBOL);
  const [timeframe, setTimeframeState] = React.useState<Timeframe>(DEFAULT_TIMEFRAME);
  const [chartType, setChartTypeState] = React.useState<ChartType>("candles");
  const [splitLayout, setSplitLayoutState] = React.useState<SplitLayout>("1x1");
  const [theme, setThemeState] = React.useState<Theme>("dark");
  const [locale, setLocaleState] = React.useState<Locale>("ar");

  // indicators
  const [indicatorDefs] = React.useState<IndicatorDef[]>(INDICATOR_DEFS);
  const [activeIndicators, setActiveIndicators] = React.useState<ActiveIndicator[]>([]);

  // drawings
  const [drawings, setDrawings] = React.useState<Drawing[]>([]);
  const [undoStack, setUndoStack] = React.useState<Drawing[][]>([]);
  const [redoStack, setRedoStack] = React.useState<Drawing[][]>([]);
  const [selectedTool, setSelectedToolState] = React.useState<DrawingTool | null>(null);

  // watchlist
  const [watchlist, setWatchlist] = React.useState<WatchlistItem[]>([
    { symbol: "BTCUSDT", order: 0 },
    { symbol: "ETHUSDT", order: 1 },
    { symbol: "SOLUSDT", order: 2 },
    { symbol: "BNBUSDT", order: 3 },
  ]);

  // compare symbols (max 3, normalized % change overlay)
  const [compareSymbols, setCompareSymbolsState] = React.useState<string[]>([]);

  // Hydrate from localStorage (client only)
  React.useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const raw = localStorage.getItem("mersadx:indicators");
      if (raw) setActiveIndicators(JSON.parse(raw));
    } catch {
      // ignore corrupt storage
    }
    try {
      const raw = localStorage.getItem("mersadx:drawings");
      if (raw) setDrawings(JSON.parse(raw));
    } catch {
      // ignore
    }
    try {
      const raw = localStorage.getItem("mersadx:watchlist");
      if (raw) setWatchlist(JSON.parse(raw));
    } catch {
      // ignore
    }
  }, []);

  // Persist to localStorage on change
  React.useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      localStorage.setItem("mersadx:indicators", JSON.stringify(activeIndicators));
    } catch {
      // ignore
    }
  }, [activeIndicators]);

  React.useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      localStorage.setItem("mersadx:drawings", JSON.stringify(drawings));
    } catch {
      // ignore
    }
  }, [drawings]);

  React.useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      localStorage.setItem("mersadx:watchlist", JSON.stringify(watchlist));
    } catch {
      // ignore
    }
  }, [watchlist]);

  // alerts
  const [alerts, setAlerts] = React.useState<Alert[]>([]);
  const [alertsModalOpen, setAlertsModalOpenState] = React.useState(false);
  const [prefillSymbol, setPrefillSymbolState] = React.useState<string | null>(null);

  // auth
  const [profile, setProfileState] = React.useState<Profile | null>(null);

  // AI analysis
  const [aiZones, setAIZonesState] = React.useState<Array<{ type: string; label: string; price_high: number; price_low: number; time_start: number; time_end: number; color: string }>>([]);
  const [aiBias, setAIBiasState] = React.useState<string>("neutral");
  const [aiAnalysisLoading, setAIAnalysisLoadingState] = React.useState<boolean>(false);

  React.useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      localStorage.setItem("mersadx:alerts", JSON.stringify(alerts));
    } catch {
      // ignore
    }
  }, [alerts]);

  // modal
  const [indicatorsModalOpen, setIndicatorsModalOpenState] = React.useState(false);
  const [symbolSearchOpen, setSymbolSearchOpenState] = React.useState(false);
  const [indicatorView, setIndicatorViewState] = React.useState<IndicatorView>("all");
  const [indicatorSource, setIndicatorSourceState] = React.useState<IndicatorSource>("built-in");
  const [indicatorCategory, setIndicatorCategoryState] = React.useState<IndicatorCategory | null>(null);
  const [selectedIndicator, setSelectedIndicatorState] = React.useState<IndicatorDef | null>(null);

  // Hydrate alerts from localStorage
  React.useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const raw = localStorage.getItem("mersadx:alerts");
      if (raw) setAlerts(JSON.parse(raw));
    } catch {
      // ignore corrupt storage
    }
  }, []);

  const value = React.useMemo<ChartState>(
    () => ({
      symbol,
      indicatorDefs,
      setSymbol: setSymbolState,
      timeframe,
      setTimeframe: setTimeframeState,
      chartType,
      setChartType: setChartTypeState,
      splitLayout,
      setSplitLayout: setSplitLayoutState,
      theme,
      setTheme: setThemeState,
      locale,
      setLocale: setLocaleState,
      activeIndicators,
      addIndicator: (defId: string) => {
        const def = indicatorDefs.find((d) => d.id === defId);
        if (!def) return;
        const instanceId = `${defId}-${Date.now()}`;
        setActiveIndicators((prev) => [
          ...prev,
          {
            id: instanceId,
            defId,
            visible: true,
            panel: def.overlay ? "price" : "separate",
            params: Object.fromEntries(def.params.map((p) => [p.key, p.default])) as Record<string, string | number | boolean>,
            color: def.category === "trend" ? "#7c3aed" : undefined,
          },
        ]);
        // push to undo stack
        setUndoStack((prev) => [...prev, drawings]);
        setRedoStack([]);
      },
      removeIndicator: (instanceId: string) => {
        setActiveIndicators((prev) => prev.filter((i) => i.id !== instanceId));
      },
      toggleIndicator: (instanceId: string) => {
        setActiveIndicators((prev) =>
          prev.map((i) => (i.id === instanceId ? { ...i, visible: !i.visible } : i))
        );
      },
      updateIndicatorParams: (instanceId, params) => {
        setActiveIndicators((prev) =>
          prev.map((i) => {
            if (i.id !== instanceId) return i;
            const next: Record<string, string | number | boolean> = { ...i.params };
            for (const [key, val] of Object.entries(params)) {
              if (val !== undefined) next[key] = val;
            }
            return { ...i, params: next };
          })
        );
      },
      setIndicatorPanel: (instanceId, panel) => {
        setActiveIndicators((prev) =>
          prev.map((i) => (i.id === instanceId ? { ...i, panel } : i))
        );
      },
      setIndicatorColor: (instanceId, color) => {
        setActiveIndicators((prev) =>
          prev.map((i) => (i.id === instanceId ? { ...i, color } : i))
        );
      },
      drawings,
      selectedTool,
      setSelectedTool: setSelectedToolState,
      addDrawing: (drawing) => {
        setUndoStack((prev) => [...prev, drawings]);
        setRedoStack([]);
        setDrawings((prev) => [...prev, drawing]);
      },
      updateDrawing: (id, partial) => {
        setDrawings((prev) => prev.map((d) => (d.id === id ? { ...d, ...partial } : d)));
      },
      removeDrawing: (id) => {
        setUndoStack((prev) => [...prev, drawings]);
        setRedoStack([]);
        setDrawings((prev) => prev.filter((d) => d.id !== id));
      },
      toggleDrawing: (id) => {
        setDrawings((prev) =>
          prev.map((d) => (d.id === id ? { ...d, visible: !d.visible } : d))
        );
      },
      clearDrawings: () => {
        setUndoStack((prev) => [...prev, drawings]);
        setRedoStack([]);
        setDrawings([]);
      },
      undo: () => {
        if (undoStack.length === 0) return;
        const previous = undoStack[undoStack.length - 1];
        setRedoStack((prev) => [...prev, drawings]);
        setUndoStack((prev) => prev.slice(0, -1));
        setDrawings(previous);
      },
      redo: () => {
        if (redoStack.length === 0) return;
        const next = redoStack[redoStack.length - 1];
        setUndoStack((prev) => [...prev, drawings]);
        setRedoStack((prev) => prev.slice(0, -1));
        setDrawings(next);
      },
      watchlist,
      addToWatchlist: (symbol) => {
        if (watchlist.some((w) => w.symbol === symbol)) return;
        setWatchlist((prev) => [...prev, { symbol, order: prev.length }]);
      },
      removeFromWatchlist: (symbol) => {
        setWatchlist((prev) => prev.filter((w) => w.symbol !== symbol));
      },
      reorderWatchlist: (symbols) => {
        setWatchlist(() =>
          symbols.map((sym, order) => ({ symbol: sym, order }))
        );
      },

      // compare symbols
      compareSymbols,
      addCompareSymbol: (symbol) => {
        if (compareSymbols.includes(symbol)) return;
        if (compareSymbols.length >= 3) return;
        setCompareSymbolsState((prev) => [...prev, symbol]);
      },
      removeCompareSymbol: (symbol) => {
        setCompareSymbolsState((prev) => prev.filter((s) => s !== symbol));
      },
      setCompareSymbols: (symbols) => {
        setCompareSymbolsState(symbols.slice(0, 3));
      },

      // alerts
      alerts,
      alertsModalOpen,
      setAlertsModalOpen: setAlertsModalOpenState,
      prefillSymbol,
      setPrefillSymbol: setPrefillSymbolState,

      // auth
      profile,
      setProfile: setProfileState,

      // AI analysis
      aiZones,
      aiBias,
      aiAnalysisLoading,
      setAIAnalysis: (zones, bias) => {
        setAIZonesState(zones);
        setAIBiasState(bias);
      },
      setAIAnalysisLoading: setAIAnalysisLoadingState,

      addAlert: (alert) => {
        const id = `alert-${Date.now()}`;
        setAlerts((prev) => [
          ...prev,
          { ...alert, id, createdAt: Date.now(), triggered: false },
        ]);
      },
      removeAlert: (id) => {
        setAlerts((prev) => prev.filter((a) => a.id !== id));
      },
      toggleAlert: (id) => {
        setAlerts((prev) =>
          prev.map((a) => (a.id === id ? { ...a, active: !a.active } : a))
        );
      },
      updateAlert: (id, partial) => {
        setAlerts((prev) =>
          prev.map((a) => (a.id === id ? { ...a, ...partial } : a))
        );
      },
      checkAlerts: (tickers) => {
        setAlerts((prev) =>
          prev.map((a) => {
            if (!a.active || a.triggered) return a;
            const t = tickers[a.symbol];
            if (!t) return a;
            let fired = false;
            switch (a.condition) {
              case "priceAbove":
                fired = t.lastPrice >= a.value;
                break;
              case "priceBelow":
                fired = t.lastPrice <= a.value;
                break;
              case "changeAbove":
                fired = t.priceChangePercent >= a.value;
                break;
              case "changeBelow":
                fired = t.priceChangePercent <= a.value;
                break;
            }
            if (fired) {
              return { ...a, triggered: true };
            }
            return a;
          })
        );
      },
      indicatorsModalOpen,
      setIndicatorsModalOpen: setIndicatorsModalOpenState,
      symbolSearchOpen,
      setSymbolSearchOpen: setSymbolSearchOpenState,
      indicatorView,
      setIndicatorView: setIndicatorViewState,
      indicatorSource,
      setIndicatorSource: setIndicatorSourceState,
      indicatorCategory,
      setIndicatorCategory: setIndicatorCategoryState,
      selectedIndicator,
      setSelectedIndicator: setSelectedIndicatorState,
    }),
    [
      symbol,
      timeframe,
      chartType,
      splitLayout,
      theme,
      locale,
      indicatorDefs,
      activeIndicators,
      drawings,
      selectedTool,
      watchlist,
      compareSymbols,
      indicatorsModalOpen,
      indicatorView,
      indicatorSource,
      indicatorCategory,
      selectedIndicator,
      alerts,
      alertsModalOpen,
      symbolSearchOpen,
      prefillSymbol,
      profile,
      aiZones,
      aiBias,
      aiAnalysisLoading,
      undoStack,
      redoStack,
    ]
  );

  return <ChartContext.Provider value={value}>{children}</ChartContext.Provider>;
};

export const useChartStore = (): ChartState => {
  const ctx = React.useContext(ChartContext);
  if (!ctx) throw new Error("useChartStore must be used within ChartProvider");
  return ctx;
};
