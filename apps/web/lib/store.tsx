"use client";

import * as React from "react";
import { INDICATOR_DEFS } from "@/lib/indicators";
import type { TickerView } from "@mersadx/shared";
import {
  getSupabaseClient,
  isSupabaseConfigured,
  ensureUserProfile,
  fetchDefaultWorkspace,
  saveDefaultWorkspace,
  type Profile,
  type AIAnalysis,
} from "@/lib/supabase";
import { LocaleContext } from "@/lib/locale";
import type { EvalResult } from "@/lib/scripting/mersadscript/evaluator";

export type Locale = "ar" | "en";
export type Theme = "dark" | "light";
export type ChartType = "candles" | "hollow-candles" | "ohlc" | "area" | "line" | "heikin-ashi";
export type Timeframe = "1m" | "3m" | "5m" | "15m" | "30m" | "1h" | "2h" | "4h" | "6h" | "8h" | "12h" | "1d" | "3d" | "1w" | "1M";
export type SplitLayout = "1x1" | "1x2" | "2x1" | "2x2";
export type AISchool = "smc" | "ict" | "sr" | "fibonacci";
export type PriceScaleMode = "normal" | "percentage" | "logarithm";

export const TIER_LIMITS: Record<
  string,
  { indicators: number; splitPanes: number; alerts: number; scripts: number }
> = {
  free: { indicators: 5, splitPanes: 1, alerts: 20, scripts: 2 },
  pro: { indicators: 15, splitPanes: 2, alerts: 200, scripts: 10 },
  premium: { indicators: 30, splitPanes: 4, alerts: 1000, scripts: Infinity },
};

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
  nameAr?: string;
  abbr: string;
  category: IndicatorCategory;
  description: string;
  descriptionEn?: string;
  formula?: string;
  native?: boolean;
  overlay?: boolean;
  params: IndicatorParam[];
}

export interface IndicatorParam {
  key: string;
  label: string;
  labelEn?: string;
  type: "number" | "select" | "boolean" | "color";
  default: number | string | boolean;
  options?: { label: string; labelEn?: string; value: string | number }[];
  min?: number;
  max?: number;
  step?: number;
}

export interface ActiveIndicator {
  id: string;
  defId: string;
  visible: boolean;
  panel: "price" | "separate";
  params: Record<string, number | string | boolean>;
  color?: string;
}

export interface CustomChartScript {
  id: string;
  title: string;
  overlay: boolean;
  visible: boolean;
  result: EvalResult;
}

export interface Drawing {
  id: string;
  tool: DrawingTool;
  points: Array<{ timestamp: number; value: number; dataIndex?: number }> | number[];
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

export interface AIZone {
  type: string;
  label: string;
  price_high: number;
  price_low: number;
  time_start: number;
  time_end: number;
  color: string;
}

export interface ChartControllerActions {
  zoomIn: () => void;
  zoomOut: () => void;
  scrollLeft: () => void;
  scrollRight: () => void;
  resetView: () => void;
  exportImage: () => void;
  clearOverlays: () => void;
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
  gridVisible: boolean;
  setGridVisible: (visible: boolean) => void;
  priceScaleMode: PriceScaleMode;
  setPriceScaleMode: (mode: PriceScaleMode) => void;

  // indicators
  indicatorDefs: IndicatorDef[];
  activeIndicators: ActiveIndicator[];
  favoriteIndicatorIds: string[];
  toggleFavoriteIndicator: (defId: string) => void;
  legendVisible: boolean;
  setLegendVisible: (visible: boolean) => void;
  addIndicator: (
    defId: string,
    initialParams?: Record<string, number | string | boolean>,
    panelOverride?: "price" | "separate"
  ) => void;
  removeIndicator: (instanceId: string) => void;
  toggleIndicator: (instanceId: string) => void;
  updateIndicatorParams: (instanceId: string, params: Partial<Record<string, number | string | boolean>>) => void;
  setIndicatorPanel: (instanceId: string, panel: "price" | "separate") => void;
  setIndicatorColor: (instanceId: string, color: string) => void;

  // custom scripts plotted on chart
  customScripts: CustomChartScript[];
  addCustomScriptToChart: (script: Omit<CustomChartScript, "id" | "visible">) => void;
  removeCustomScriptFromChart: (id: string) => void;
  toggleCustomScript: (id: string) => void;

  // drawings
  drawings: Drawing[];
  drawingsVisible: boolean;
  setDrawingsVisible: (visible: boolean) => void;
  magnetEnabled: boolean;
  setMagnetEnabled: (enabled: boolean) => void;
  selectedTool: DrawingTool | null;
  setSelectedTool: (tool: DrawingTool | null) => void;
  addDrawing: (drawing: Drawing) => void;
  updateDrawing: (id: string, partial: Partial<Drawing>) => void;
  removeDrawing: (id: string) => void;
  toggleDrawing: (id: string) => void;
  clearDrawings: () => void;
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;

  // replay mode
  replayMode: boolean;
  setReplayMode: (active: boolean) => void;
  replayVisibleCount: number;
  setReplayVisibleCount: React.Dispatch<React.SetStateAction<number>>;
  replayPlaying: boolean;
  setReplayPlaying: (playing: boolean) => void;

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

  // modals
  indicatorsModalOpen: boolean;
  setIndicatorsModalOpen: (open: boolean) => void;
  symbolSearchOpen: boolean;
  setSymbolSearchOpen: (open: boolean) => void;
  authModalOpen: boolean;
  setAuthModalOpen: (open: boolean) => void;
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

  // auth & profile
  profile: Profile | null;
  setProfile: (profile: Profile | null) => void;
  authLoading: boolean;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;

  // AI analysis
  aiZones: AIZone[];
  aiBias: string;
  aiSummaryAr: string;
  aiSummaryEn: string;
  aiSchool: AISchool;
  setAISchool: (school: AISchool) => void;
  aiAnalysisLoading: boolean;
  aiHistory: AIAnalysis[];
  refreshAIHistory: () => Promise<void>;
  setAIAnalysis: (zones: AIZone[], bias: string, summaryAr?: string, summaryEn?: string) => void;
  setAIAnalysisLoading: (loading: boolean) => void;

  addAlert: (alert: Omit<Alert, "id" | "createdAt" | "triggered">) => void;
  removeAlert: (id: string) => void;
  toggleAlert: (id: string) => void;
  updateAlert: (id: string, partial: Partial<Alert>) => void;
  checkAlerts: (tickers: Record<string, TickerView>) => void;

  // chart instance controller
  chartActionsRef: React.MutableRefObject<ChartControllerActions | null>;
}

const DEFAULT_TIMEFRAME: Timeframe = "1h";
const DEFAULT_SYMBOL = "BTCUSDT";

const ChartContext = React.createContext<ChartState | null>(null);

function conditionToDb(c: AlertCondition): { condition_type: string; message: string } {
  switch (c) {
    case "priceAbove":
      return { condition_type: "price_above", message: "priceAbove" };
    case "priceBelow":
      return { condition_type: "price_below", message: "priceBelow" };
    case "changeAbove":
      return { condition_type: "cross_up", message: "changeAbove" };
    case "changeBelow":
      return { condition_type: "cross_down", message: "changeBelow" };
  }
}

function conditionFromDb(conditionType: string, message?: string | null): AlertCondition {
  if (message === "changeAbove" || conditionType === "cross_up") return "changeAbove";
  if (message === "changeBelow" || conditionType === "cross_down") return "changeBelow";
  if (conditionType === "price_below") return "priceBelow";
  return "priceAbove";
}

export const ChartProvider = ({ children }: { children: React.ReactNode }) => {
  const localeCtx = React.useContext(LocaleContext);

  const [symbol, setSymbolState] = React.useState(DEFAULT_SYMBOL);
  const [timeframe, setTimeframeState] = React.useState<Timeframe>(DEFAULT_TIMEFRAME);
  const [chartType, setChartTypeState] = React.useState<ChartType>("candles");
  const [splitLayout, setSplitLayoutState] = React.useState<SplitLayout>("1x1");
  const [theme, setThemeState] = React.useState<Theme>("dark");
  const [fallbackLocale, setFallbackLocale] = React.useState<Locale>("ar");

  const locale = localeCtx?.locale ?? fallbackLocale;
  const setLocale = React.useCallback(
    (next: Locale) => {
      if (localeCtx) {
        localeCtx.setLocale(next);
      } else {
        setFallbackLocale(next);
      }
    },
    [localeCtx]
  );

  // indicators
  const [indicatorDefs] = React.useState<IndicatorDef[]>(INDICATOR_DEFS);
  const [activeIndicators, setActiveIndicators] = React.useState<ActiveIndicator[]>([]);
  const [favoriteIndicatorIds, setFavoriteIndicatorIds] = React.useState<string[]>([]);
  const [legendVisible, setLegendVisible] = React.useState(true);
  const [gridVisible, setGridVisible] = React.useState(true);
  const [priceScaleMode, setPriceScaleMode] = React.useState<PriceScaleMode>("normal");
  const [customScripts, setCustomScripts] = React.useState<CustomChartScript[]>([]);

  // drawings
  const [drawings, setDrawings] = React.useState<Drawing[]>([]);
  const [drawingsVisible, setDrawingsVisible] = React.useState(true);
  const [magnetEnabled, setMagnetEnabled] = React.useState(false);
  const [undoStack, setUndoStack] = React.useState<Drawing[][]>([]);
  const [redoStack, setRedoStack] = React.useState<Drawing[][]>([]);
  const [selectedTool, setSelectedToolState] = React.useState<DrawingTool | null>(null);

  // replay mode
  const [replayMode, setReplayMode] = React.useState(false);
  const [replayVisibleCount, setReplayVisibleCount] = React.useState(50);
  const [replayPlaying, setReplayPlaying] = React.useState(false);

  // watchlist
  const [watchlist, setWatchlist] = React.useState<WatchlistItem[]>([
    { symbol: "BTCUSDT", order: 0 },
    { symbol: "ETHUSDT", order: 1 },
    { symbol: "SOLUSDT", order: 2 },
    { symbol: "BNBUSDT", order: 3 },
  ]);

  // compare symbols
  const [compareSymbols, setCompareSymbolsState] = React.useState<string[]>([]);

  // alerts
  const [alerts, setAlerts] = React.useState<Alert[]>([]);
  const [alertsModalOpen, setAlertsModalOpenState] = React.useState(false);
  const [prefillSymbol, setPrefillSymbolState] = React.useState<string | null>(null);

  // auth & cloud workspace
  const [profile, setProfileState] = React.useState<Profile | null>(null);
  const [authLoading, setAuthLoading] = React.useState<boolean>(() => isSupabaseConfigured());
  const workspaceIdRef = React.useRef<string | null>(null);
  const cloudHydratedRef = React.useRef(false);

  // AI analysis
  const [aiZones, setAIZonesState] = React.useState<AIZone[]>([]);
  const [aiBias, setAIBiasState] = React.useState<string>("neutral");
  const [aiSummaryAr, setAISummaryAr] = React.useState("");
  const [aiSummaryEn, setAISummaryEn] = React.useState("");
  const [aiSchool, setAISchool] = React.useState<AISchool>("smc");
  const [aiAnalysisLoading, setAIAnalysisLoadingState] = React.useState(false);
  const [aiHistory, setAIHistory] = React.useState<AIAnalysis[]>([]);

  // modals
  const [indicatorsModalOpen, setIndicatorsModalOpenState] = React.useState(false);
  const [symbolSearchOpen, setSymbolSearchOpenState] = React.useState(false);
  const [authModalOpen, setAuthModalOpenState] = React.useState(false);
  const [indicatorView, setIndicatorViewState] = React.useState<IndicatorView>("all");
  const [indicatorSource, setIndicatorSourceState] = React.useState<IndicatorSource>("built-in");
  const [indicatorCategory, setIndicatorCategoryState] = React.useState<IndicatorCategory | null>(null);
  const [selectedIndicator, setSelectedIndicatorState] = React.useState<IndicatorDef | null>(null);

  const chartActionsRef = React.useRef<ChartControllerActions | null>(null);

  // Hydrate local settings from localStorage (client only)
  React.useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const raw = localStorage.getItem("mersadx:indicators");
      if (raw) setActiveIndicators(JSON.parse(raw));
    } catch {
      // ignore corrupt storage
    }
    try {
      const raw = localStorage.getItem("mersadx:favorites");
      if (raw) setFavoriteIndicatorIds(JSON.parse(raw));
    } catch {
      // ignore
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
    try {
      const raw = localStorage.getItem("mersadx:alerts");
      if (raw) setAlerts(JSON.parse(raw));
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
      localStorage.setItem("mersadx:favorites", JSON.stringify(favoriteIndicatorIds));
    } catch {
      // ignore
    }
  }, [favoriteIndicatorIds]);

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

  React.useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      localStorage.setItem("mersadx:alerts", JSON.stringify(alerts));
    } catch {
      // ignore
    }
  }, [alerts]);

  const refreshAIHistory = React.useCallback(async () => {
    const supabase = getSupabaseClient();
    if (!supabase || !profile) return;
    const { data, error } = await supabase
      .from("ai_analyses")
      .select("*")
      .eq("user_id", profile.id)
      .order("created_at", { ascending: false })
      .limit(20);
    if (!error && data) {
      setAIHistory(data as AIAnalysis[]);
    }
  }, [profile]);

  const refreshProfile = React.useCallback(async () => {
    const supabase = getSupabaseClient();
    if (!supabase) return;
    const { data } = await supabase.auth.getUser();
    if (data.user) {
      const prof = await ensureUserProfile(supabase, data.user);
      if (prof) setProfileState(prof);
    }
  }, []);

  // Restore Supabase session & load user's cloud workspace, alerts, and AI history
  React.useEffect(() => {
    const supabase = getSupabaseClient();
    if (!supabase) {
      setAuthLoading(false);
      return;
    }
    let active = true;

    const hydrateUserCloud = async (user: any) => {
      const prof = await ensureUserProfile(supabase, user);
      if (!active) return;
      if (prof) setProfileState(prof);

      // Load default workspace
      const ws = await fetchDefaultWorkspace(supabase, user.id);
      if (!active) return;
      if (ws) {
        workspaceIdRef.current = ws.id;
        if (Array.isArray(ws.watchlist_json) && ws.watchlist_json.length > 0) {
          setWatchlist(ws.watchlist_json.map((s, order) => ({ symbol: s, order })));
        }
        if (ws.layout_mode && ["1x1", "1x2", "2x1", "2x2"].includes(ws.layout_mode)) {
          setSplitLayoutState(ws.layout_mode as SplitLayout);
        }
        if (Array.isArray(ws.panes_json) && ws.panes_json.length > 0) {
          const p0 = ws.panes_json[0];
          if (p0?.symbol) setSymbolState(p0.symbol);
          if (p0?.timeframe) setTimeframeState(p0.timeframe);
          if (p0?.chartType) setChartTypeState(p0.chartType);
          if (Array.isArray(p0?.indicators)) setActiveIndicators(p0.indicators);
        }
      }

      // Load user alerts
      const { data: alertRows } = await supabase
        .from("alerts")
        .select("*")
        .eq("user_id", user.id)
        .order("created_at", { ascending: false });
      if (active && Array.isArray(alertRows)) {
        setAlerts(
          alertRows.map((row: any) => ({
            id: row.id,
            symbol: row.symbol,
            condition: conditionFromDb(row.condition_type, row.message),
            value: Number(row.target_value ?? 0),
            active: row.status === "active",
            triggered: row.status === "triggered",
            createdAt: new Date(row.created_at).getTime(),
          }))
        );
      }

      // Load AI history
      const { data: histRows } = await supabase
        .from("ai_analyses")
        .select("*")
        .eq("user_id", user.id)
        .order("created_at", { ascending: false })
        .limit(20);
      if (active && Array.isArray(histRows)) {
        setAIHistory(histRows as AIAnalysis[]);
      }

      cloudHydratedRef.current = true;
    };

    (async () => {
      try {
        const { data } = await supabase.auth.getSession();
        if (data.session?.user) {
          await hydrateUserCloud(data.session.user);
        }
      } finally {
        if (active) setAuthLoading(false);
      }
    })();

    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!active) return;
      if (session?.user) {
        void hydrateUserCloud(session.user);
      } else {
        workspaceIdRef.current = null;
        cloudHydratedRef.current = false;
        setProfileState(null);
        setAIHistory([]);
      }
    });

    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  // Load cloud drawings when user + symbol + timeframe changes
  React.useEffect(() => {
    const supabase = getSupabaseClient();
    if (!supabase || !profile) return;
    let active = true;
    (async () => {
      const { data, error } = await supabase
        .from("drawings")
        .select("*")
        .eq("user_id", profile.id)
        .eq("symbol", symbol)
        .eq("timeframe", timeframe)
        .order("created_at", { ascending: true });
      if (!active || error || !data) return;
      setDrawings(
        data.map((d: any) => ({
          id: d.id,
          tool: d.overlay_type as DrawingTool,
          points: Array.isArray(d.points_json) ? d.points_json : [],
          color: d.styles_json?.color || "#7c3aed",
          visible: d.styles_json?.visible !== false,
        }))
      );
    })();
    return () => {
      active = false;
    };
  }, [profile, symbol, timeframe]);

  // Debounced workspace persistence (1500ms) when authenticated
  React.useEffect(() => {
    const supabase = getSupabaseClient();
    if (!supabase || !profile || !cloudHydratedRef.current) return;
    const timer = setTimeout(() => {
      void saveDefaultWorkspace(
        supabase,
        profile.id,
        {
          layout_mode: splitLayout,
          panes_json: [
            {
              symbol,
              timeframe,
              chartType,
              indicators: activeIndicators,
            },
          ],
          watchlist_json: watchlist.map((w) => w.symbol),
        },
        workspaceIdRef.current
      ).then((ws) => {
        if (ws) workspaceIdRef.current = ws.id;
      });
    }, 1500);
    return () => clearTimeout(timer);
  }, [profile, splitLayout, symbol, timeframe, chartType, activeIndicators, watchlist]);

  const signOut = React.useCallback(async () => {
    const supabase = getSupabaseClient();
    if (supabase) {
      await supabase.auth.signOut();
    }
    workspaceIdRef.current = null;
    cloudHydratedRef.current = false;
    setProfileState(null);
    setAIHistory([]);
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
      setLocale,
      gridVisible,
      setGridVisible,
      priceScaleMode,
      setPriceScaleMode,
      activeIndicators,
      favoriteIndicatorIds,
      toggleFavoriteIndicator: (defId: string) => {
        setFavoriteIndicatorIds((prev) =>
          prev.includes(defId) ? prev.filter((id) => id !== defId) : [...prev, defId]
        );
      },
      legendVisible,
      setLegendVisible,
      addIndicator: (defId: string, initialParams, panelOverride) => {
        const def = indicatorDefs.find((d) => d.id === defId);
        if (!def) return;
        const cap = profile
          ? (TIER_LIMITS[profile.plan_tier]?.indicators ?? TIER_LIMITS.free.indicators)
          : TIER_LIMITS.premium.indicators;
        if (activeIndicators.length >= cap) return;
        const mergedParams = {
          ...(Object.fromEntries(def.params.map((p) => [p.key, p.default])) as Record<
            string,
            string | number | boolean
          >),
          ...(initialParams ?? {}),
        };
        const chosenColor =
          (typeof mergedParams.color === "string" ? mergedParams.color : undefined) ??
          (def.params.find((p) => p.type === "color")?.default as string | undefined) ??
          (def.category === "trend" ? "#7c3aed" : undefined);
        const instanceId = `${defId}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        setActiveIndicators((prev) => [
          ...prev,
          {
            id: instanceId,
            defId,
            visible: true,
            panel: panelOverride ?? (def.overlay ? "price" : "separate"),
            params: mergedParams,
            color: chosenColor,
          },
        ]);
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
      customScripts,
      addCustomScriptToChart: (script) => {
        const id = `script-${Date.now()}`;
        setCustomScripts((prev) => [...prev, { ...script, id, visible: true }]);
      },
      removeCustomScriptFromChart: (id) => {
        setCustomScripts((prev) => prev.filter((s) => s.id !== id));
      },
      toggleCustomScript: (id) => {
        setCustomScripts((prev) =>
          prev.map((s) => (s.id === id ? { ...s, visible: !s.visible } : s))
        );
      },
      drawings,
      drawingsVisible,
      setDrawingsVisible,
      magnetEnabled,
      setMagnetEnabled,
      selectedTool,
      setSelectedTool: (tool) => {
        if (tool === "magnet") {
          setMagnetEnabled((prev) => !prev);
          return;
        }
        setSelectedToolState(tool);
      },
      addDrawing: (drawing) => {
        setUndoStack((prev) => [...prev, drawings]);
        setRedoStack([]);
        setDrawings((prev) => [...prev, drawing]);
        const supabase = getSupabaseClient();
        if (supabase && profile) {
          void supabase.from("drawings").upsert({
            id: drawing.id,
            user_id: profile.id,
            symbol,
            timeframe,
            overlay_type: drawing.tool,
            points_json: drawing.points,
            styles_json: { color: drawing.color, visible: drawing.visible },
          });
        }
      },
      updateDrawing: (id, partial) => {
        setDrawings((prev) => prev.map((d) => (d.id === id ? { ...d, ...partial } : d)));
        const supabase = getSupabaseClient();
        if (supabase && profile) {
          const updatePayload: Record<string, any> = {};
          if (partial.points !== undefined) updatePayload.points_json = partial.points;
          if (partial.color !== undefined || partial.visible !== undefined) {
            updatePayload.styles_json = {
              color: partial.color ?? "#7c3aed",
              visible: partial.visible ?? true,
            };
          }
          if (Object.keys(updatePayload).length > 0) {
            void supabase
              .from("drawings")
              .update(updatePayload)
              .eq("id", id)
              .eq("user_id", profile.id);
          }
        }
      },
      removeDrawing: (id) => {
        setUndoStack((prev) => [...prev, drawings]);
        setRedoStack([]);
        setDrawings((prev) => prev.filter((d) => d.id !== id));
        const supabase = getSupabaseClient();
        if (supabase && profile) {
          void supabase.from("drawings").delete().eq("id", id).eq("user_id", profile.id);
        }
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
        chartActionsRef.current?.clearOverlays();
        const supabase = getSupabaseClient();
        if (supabase && profile) {
          void supabase
            .from("drawings")
            .delete()
            .eq("user_id", profile.id)
            .eq("symbol", symbol)
            .eq("timeframe", timeframe);
        }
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
      canUndo: undoStack.length > 0,
      canRedo: redoStack.length > 0,

      replayMode,
      setReplayMode: (active) => {
        setReplayMode(active);
        if (!active) setReplayPlaying(false);
      },
      replayVisibleCount,
      setReplayVisibleCount,
      replayPlaying,
      setReplayPlaying,

      watchlist,
      addToWatchlist: (sym) => {
        const clean = sym.trim().toUpperCase();
        if (!clean || watchlist.some((w) => w.symbol === clean)) return;
        setWatchlist((prev) => [...prev, { symbol: clean, order: prev.length }]);
      },
      removeFromWatchlist: (sym) => {
        setWatchlist((prev) =>
          prev.filter((w) => w.symbol !== sym).map((w, order) => ({ ...w, order }))
        );
      },
      reorderWatchlist: (symbols) => {
        setWatchlist(symbols.map((sym, order) => ({ symbol: sym, order })));
      },

      // compare symbols
      compareSymbols,
      addCompareSymbol: (sym) => {
        const clean = sym.trim().toUpperCase();
        if (!clean || compareSymbols.includes(clean)) return;
        if (compareSymbols.length >= 3) return;
        setCompareSymbolsState((prev) => [...prev, clean]);
      },
      removeCompareSymbol: (sym) => {
        setCompareSymbolsState((prev) => prev.filter((s) => s !== sym));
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

      // auth & profile
      profile,
      setProfile: setProfileState,
      authLoading,
      signOut,
      refreshProfile,

      // AI analysis
      aiZones,
      aiBias,
      aiSummaryAr,
      aiSummaryEn,
      aiSchool,
      setAISchool,
      aiAnalysisLoading,
      aiHistory,
      refreshAIHistory,
      setAIAnalysis: (zones, bias, summaryAr = "", summaryEn = "") => {
        setAIZonesState(zones);
        setAIBiasState(bias);
        setAISummaryAr(summaryAr);
        setAISummaryEn(summaryEn);
      },
      setAIAnalysisLoading: setAIAnalysisLoadingState,

      addAlert: (alert) => {
        const id =
          typeof crypto !== "undefined" && crypto.randomUUID
            ? crypto.randomUUID()
            : `alert-${Date.now()}`;
        const next: Alert = { ...alert, id, createdAt: Date.now(), triggered: false };
        setAlerts((prev) => [next, ...prev]);

        const supabase = getSupabaseClient();
        if (supabase && profile) {
          const mapped = conditionToDb(alert.condition);
          void supabase.from("alerts").insert({
            id,
            user_id: profile.id,
            symbol: alert.symbol,
            timeframe,
            condition_type: mapped.condition_type,
            target_value: alert.value,
            message: mapped.message,
            status: alert.active ? "active" : "paused",
          });
        }
      },
      removeAlert: (id) => {
        setAlerts((prev) => prev.filter((a) => a.id !== id));
        const supabase = getSupabaseClient();
        if (supabase && profile) {
          void supabase.from("alerts").delete().eq("id", id).eq("user_id", profile.id);
        }
      },
      toggleAlert: (id) => {
        let nextActive = true;
        setAlerts((prev) =>
          prev.map((a) => {
            if (a.id !== id) return a;
            nextActive = !a.active;
            return { ...a, active: nextActive };
          })
        );
        const supabase = getSupabaseClient();
        if (supabase && profile) {
          void supabase
            .from("alerts")
            .update({ status: nextActive ? "active" : "paused" })
            .eq("id", id)
            .eq("user_id", profile.id);
        }
      },
      updateAlert: (id, partial) => {
        const shouldResetTrigger =
          partial.condition !== undefined || partial.value !== undefined || partial.symbol !== undefined;
        let nextStatus: string | null = null;
        setAlerts((prev) =>
          prev.map((a) => {
            if (a.id !== id) return a;
            const nextTriggered =
              partial.triggered !== undefined
                ? partial.triggered
                : shouldResetTrigger
                  ? false
                  : a.triggered;
            const nextActive = partial.active !== undefined ? partial.active : a.active;
            nextStatus = nextTriggered ? "triggered" : nextActive ? "active" : "paused";
            return { ...a, ...partial, triggered: nextTriggered };
          })
        );
        const supabase = getSupabaseClient();
        if (supabase && profile) {
          const patch: Record<string, any> = {};
          if (partial.symbol !== undefined) patch.symbol = partial.symbol;
          if (partial.value !== undefined) patch.target_value = partial.value;
          if (partial.condition !== undefined) {
            const mapped = conditionToDb(partial.condition);
            patch.condition_type = mapped.condition_type;
            patch.message = mapped.message;
          }
          if (nextStatus && (partial.active !== undefined || partial.triggered !== undefined || shouldResetTrigger)) {
            patch.status = nextStatus;
          }
          if (Object.keys(patch).length > 0) {
            void supabase.from("alerts").update(patch).eq("id", id).eq("user_id", profile.id);
          }
        }
      },
      checkAlerts: (tickers) => {
        setAlerts((prev) => {
          let changed = false;
          const next = prev.map((a) => {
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
              changed = true;
              const supabase = getSupabaseClient();
              if (supabase && profile) {
                void supabase
                  .from("alerts")
                  .update({ status: "triggered", triggered_at: new Date().toISOString() })
                  .eq("id", a.id)
                  .eq("user_id", profile.id);
              }
              return { ...a, triggered: true };
            }
            return a;
          });
          return changed ? next : prev;
        });
      },
      indicatorsModalOpen,
      setIndicatorsModalOpen: setIndicatorsModalOpenState,
      symbolSearchOpen,
      setSymbolSearchOpen: setSymbolSearchOpenState,
      authModalOpen,
      setAuthModalOpen: setAuthModalOpenState,
      indicatorView,
      setIndicatorView: setIndicatorViewState,
      indicatorSource,
      setIndicatorSource: setIndicatorSourceState,
      indicatorCategory,
      setIndicatorCategory: setIndicatorCategoryState,
      selectedIndicator,
      setSelectedIndicator: setSelectedIndicatorState,
      chartActionsRef,
    }),
    [
      symbol,
      timeframe,
      chartType,
      splitLayout,
      theme,
      locale,
      setLocale,
      gridVisible,
      priceScaleMode,
      indicatorDefs,
      activeIndicators,
      favoriteIndicatorIds,
      legendVisible,
      customScripts,
      drawings,
      drawingsVisible,
      magnetEnabled,
      selectedTool,
      replayMode,
      replayVisibleCount,
      replayPlaying,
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
      authModalOpen,
      prefillSymbol,
      profile,
      authLoading,
      signOut,
      refreshProfile,
      aiZones,
      aiBias,
      aiSummaryAr,
      aiSummaryEn,
      aiSchool,
      aiAnalysisLoading,
      aiHistory,
      refreshAIHistory,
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
