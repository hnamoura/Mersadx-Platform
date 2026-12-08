"use client";

import * as React from "react";
import { INDICATOR_DEFS } from "@/lib/indicators";
import { isDelayedSymbol, type TickerView } from "@mersadx/shared";
import {
  getSupabaseClient,
  isSupabaseConfigured,
  ensureUserProfile,
  fetchDefaultWorkspace,
  saveDefaultWorkspace,
  fetchUserPreferences,
  saveUserPreferences,
  type Profile,
  type AIAnalysis,
  type Script,
} from "@/lib/supabase";
import type {
  PaperOrder,
  PaperOrderSide,
  PaperOrderType,
  PaperAccount,
} from "@/lib/paper-trading";
import { LocaleContext } from "@/lib/locale";
import type { EvalResult } from "@/lib/scripting/mersadscript/evaluator";

export type Locale = "ar" | "en";
export type Theme = "dark" | "light";
export type TimeZoneOption =
  | "UTC"
  | "Africa/Cairo"
  | "America/New_York"
  | "Europe/London"
  | "Asia/Tokyo"
  | "Asia/Riyadh"
  | "local";
export const TIMEZONE_OPTIONS: Array<{ id: TimeZoneOption; ar: string; en: string }> = [
  { id: "UTC", ar: "التوقيت العالمي UTC", en: "UTC" },
  { id: "Africa/Cairo", ar: "القاهرة", en: "Cairo" },
  { id: "Asia/Riyadh", ar: "الرياض", en: "Riyadh" },
  { id: "Europe/London", ar: "لندن", en: "London" },
  { id: "America/New_York", ar: "نيويورك", en: "New York" },
  { id: "Asia/Tokyo", ar: "طوكيو", en: "Tokyo" },
  { id: "local", ar: "توقيت الجهاز", en: "Local" },
];
export type SyncStatus = "idle" | "syncing" | "saved" | "offline" | "error";
export type PaperTerminalTab = "order" | "open" | "pending" | "history" | "stats";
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
  | "line-break";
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
export type SplitLayout = "1x1" | "1x2" | "2x1" | "2x2";
export type AISchool = "smc" | "ict" | "sr" | "fibonacci";
export type PriceScaleMode = "normal" | "percentage" | "logarithm";
export type ConnectionStatus = "live" | "delayed" | "reconnecting";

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

export type AlertCondition = "priceAbove" | "priceBelow" | "cross" | "changeAbove" | "changeBelow";

export interface Alert {
  id: string;
  symbol: string;
  condition: AlertCondition;
  value: number;
  timeframe?: string;
  repeat?: boolean;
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

export interface ScriptInputDef {
  key: string;
  label: string;
  default: number | string | boolean;
  min?: number;
  max?: number;
}

export interface CustomChartScript {
  id: string;
  title: string;
  overlay: boolean;
  visible: boolean;
  result: EvalResult;
  source?: string;
  language?: "mersadscript" | "js_wasm";
  inputs?: Record<string, number | string | boolean>;
  inputDefs?: ScriptInputDef[];
  timestamps?: number[];
}

export interface DrawingTemplate {
  id: string;
  name: string;
  tool: DrawingTool;
  color: string;
  lineWidth?: number;
  lineStyle?: "solid" | "dashed";
  degree?: string;
}

export interface DrawingGroup {
  id: string;
  name: string;
  visible: boolean;
  locked: boolean;
}

export const ELLIOTT_DEGREES = [
  "Grand Supercycle",
  "Supercycle",
  "Cycle",
  "Primary",
  "Intermediate",
  "Minor",
  "Minute",
  "Minuette",
  "Subminuette",
  "Micro",
  "Submicro",
  "Miniscule",
  "Supermillennium",
  "Millennium",
  "Submillennium",
] as const;

export interface Drawing {
  id: string;
  tool: DrawingTool;
  points: Array<{ timestamp: number; value: number; dataIndex?: number }> | number[];
  color: string;
  visible: boolean;
  locked?: boolean;
  label?: string;
  lineWidth?: number;
  lineStyle?: "solid" | "dashed";
  timeframe?: string;
  visibilityTf?: "all" | "current";
  textAlign?: "start" | "center" | "end";
  extendLeft?: boolean;
  extendRight?: boolean;
  degree?: string;
  groupId?: string;
}

export type DrawingTool =
  | "crosshair"
  | "trendline"
  | "horizontal-line"
  | "vertical-line"
  | "horizontal-ray"
  | "vertical-ray"
  | "cross-line"
  | "extended-line"
  | "info-line"
  | "parallel-channel"
  | "price-channel"
  | "regression-channel"
  | "flat-channel"
  | "disjoint-channel"
  | "rectangle"
  | "circle"
  | "ellipse"
  | "triangle"
  | "arc"
  | "fib-retracement"
  | "fib-extension"
  | "fib-time"
  | "pitchfork"
  | "gann-box"
  | "elliott-wave"
  | "elliott-abc"
  | "elliott-wxy"
  | "xabcd"
  | "abcd"
  | "head-shoulders"
  | "brush"
  | "highlighter"
  | "text"
  | "callout"
  | "price-range"
  | "date-range"
  | "bars-pattern"
  | "ghost-feed"
  | "long-short"
  | "magnet";

export type SplitView = "1x1" | "1x2" | "2x1" | "2x2";

export interface WatchlistItem {
  symbol: string;
  order: number;
}

export interface NamedWatchlist {
  id: string;
  name: string;
  symbols: WatchlistItem[];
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

export interface WorkspaceLayout {
  id: string;
  name: string;
  symbol: string;
  timeframe: Timeframe;
  chartType: ChartType;
  splitLayout: SplitLayout;
  activeIndicators: ActiveIndicator[];
  compareSymbols: string[];
  updatedAt: number;
}

export interface ChartSnapshot {
  symbol: string;
  timeframe: string;
  bars: Array<{ time: number; open: number; high: number; low: number; close: number; volume: number }>;
  indicators: Array<{ id: string; name: string; latest: Record<string, number | undefined> }>;
}

export interface ChartControllerActions {
  zoomIn: () => void;
  zoomOut: () => void;
  scrollLeft: () => void;
  scrollRight: () => void;
  resetView: () => void;
  exportImage: () => void;
  clearOverlays: () => void;
  scrollToTimestamp?: (timestampMs: number) => void;
  zoomToRangeDays?: (days: number) => void;
  getReplayState?: () => { totalBars: number; currentPrice?: number };
  getSnapshot?: () => ChartSnapshot | null;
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
  candleUpColor: string | null;
  candleDownColor: string | null;
  setCandleColors: (up: string | null, down: string | null) => void;
  resetCandleColors: () => void;
  gridStyle: "solid" | "dashed";
  setGridStyle: (style: "solid" | "dashed") => void;
  gridOpacity: number;
  setGridOpacity: (opacity: number) => void;
  crosshairVisible: boolean;
  setCrosshairVisible: (visible: boolean) => void;
  watermarkVisible: boolean;
  setWatermarkVisible: (visible: boolean) => void;
  countdownVisible: boolean;
  setCountdownVisible: (visible: boolean) => void;
  prevCloseVisible: boolean;
  setPrevCloseVisible: (visible: boolean) => void;
  priceInverted: boolean;
  setPriceInverted: (inverted: boolean) => void;
  priceAxisPosition: "left" | "right";
  setPriceAxisPosition: (pos: "left" | "right") => void;
  scalePriceOnly: boolean;
  setScalePriceOnly: (only: boolean) => void;
  bidAskVisible: boolean;
  setBidAskVisible: (visible: boolean) => void;
  volumeOverlay: boolean;
  setVolumeOverlay: (overlay: boolean) => void;
  linkPaneTimeframe: boolean;
  setLinkPaneTimeframe: (linked: boolean) => void;
  simpleChartMode: boolean;
  setSimpleChartMode: (simple: boolean) => void;
  pinnedTimeframes: Timeframe[];
  togglePinnedTimeframe: (tf: Timeframe) => void;
  drawingRailCollapsed: boolean;
  setDrawingRailCollapsed: (collapsed: boolean) => void;
  stayInDrawingMode: boolean;
  setStayInDrawingMode: (stay: boolean) => void;
  zenMode: boolean;
  setZenMode: (zen: boolean) => void;
  savedLayouts: WorkspaceLayout[];
  saveWorkspaceLayout: (name: string) => void;
  loadWorkspaceLayout: (id: string) => void;
  deleteWorkspaceLayout: (id: string) => void;
  resetChartSettings: () => void;
  applyIndicatorTemplate: (items: Array<Omit<ActiveIndicator, "id">>) => void;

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
  updateCustomScriptInputs: (id: string, inputs: Record<string, number | string | boolean>) => void;
  updateCustomScriptResult: (id: string, result: EvalResult, timestamps?: number[]) => void;
  toggleCustomScriptOverlay: (id: string) => void;

  // drawings & favorites & groups
  drawings: Drawing[];
  drawingsVisible: boolean;
  setDrawingsVisible: (visible: boolean) => void;
  allDrawingsLocked: boolean;
  toggleLockAllDrawings: () => void;
  favoriteDrawingTools: DrawingTool[];
  toggleFavoriteDrawingTool: (tool: DrawingTool) => void;
  favoritesBarOpen: boolean;
  setFavoritesBarOpen: (open: boolean) => void;
  drawingTemplates: DrawingTemplate[];
  saveDrawingTemplate: (name: string, drawing: Drawing) => void;
  deleteDrawingTemplate: (id: string) => void;
  selectedDrawingIds: string[];
  toggleSelectDrawing: (id: string) => void;
  drawingGroups: DrawingGroup[];
  groupSelectedDrawings: (name: string) => void;
  magnetEnabled: boolean;
  setMagnetEnabled: (enabled: boolean) => void;
  selectedTool: DrawingTool | null;
  setSelectedTool: (tool: DrawingTool | null) => void;
  selectedDrawingId: string | null;
  setSelectedDrawingId: (id: string | null) => void;
  addDrawing: (drawing: Drawing) => void;
  cloneDrawing: (id: string) => string | null;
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
  replaySpeed: 1 | 2 | 5;
  setReplaySpeed: (speed: 1 | 2 | 5) => void;
  replayPickingBar: boolean;
  setReplayPickingBar: (picking: boolean) => void;

  // watchlist
  watchlist: WatchlistItem[];
  watchlists: NamedWatchlist[];
  activeWatchlistId: string;
  setActiveWatchlistId: (id: string) => void;
  createWatchlist: (name: string) => void;
  renameWatchlist: (id: string, name: string) => void;
  deleteWatchlist: (id: string) => void;
  importWatchlistSymbols: (symbols: string[]) => void;
  addToWatchlist: (symbol: string) => void;
  removeFromWatchlist: (symbol: string) => void;
  reorderWatchlist: (symbols: string[]) => void;
  symbolFlags: Record<string, string>;
  toggleSymbolFlag: (symbol: string, explicitColor?: string | null) => void;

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
  symbolSearchPrefill: string;
  setSymbolSearchPrefill: (q: string) => void;
  authModalOpen: boolean;
  setAuthModalOpen: (open: boolean) => void;
  shortcutsModalOpen: boolean;
  setShortcutsModalOpen: (open: boolean) => void;
  scriptEditorOpen: boolean;
  setScriptEditorOpen: (open: boolean) => void;
  scriptToEdit: Script | null;
  setScriptToEdit: (script: Script | null) => void;
  indicatorView: IndicatorView;
  setIndicatorView: (view: IndicatorView) => void;
  indicatorSource: IndicatorSource;
  setIndicatorSource: (source: IndicatorSource) => void;
  indicatorCategory: IndicatorCategory | null;
  setIndicatorCategory: (category: IndicatorCategory | null) => void;
  selectedIndicator: IndicatorDef | null;
  setSelectedIndicator: (def: IndicatorDef | null) => void;
  selectedIndicatorInstanceId: string | null;
  setSelectedIndicatorInstanceId: (id: string | null) => void;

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
  aiBannerVisible: boolean;
  setAIBannerVisible: (visible: boolean) => void;
  aiHistory: AIAnalysis[];
  refreshAIHistory: () => Promise<void>;
  setAIAnalysis: (zones: AIZone[], bias: string, summaryAr?: string, summaryEn?: string) => void;
  setAIAnalysisLoading: (loading: boolean) => void;

  addAlert: (alert: Omit<Alert, "id" | "createdAt" | "triggered">) => void;
  removeAlert: (id: string) => void;
  toggleAlert: (id: string) => void;
  updateAlert: (id: string, partial: Partial<Alert>) => void;
  checkAlerts: (tickers: Record<string, TickerView>) => void;

  // connection & sync state
  connectionStatus: ConnectionStatus;
  setConnectionStatus: (status: ConnectionStatus) => void;
  timeZone: TimeZoneOption;
  setTimeZone: (tz: TimeZoneOption) => void;
  workspaceName: string;
  setWorkspaceName: (name: string) => void;
  paneSymbols: string[];
  setPaneSymbols: React.Dispatch<React.SetStateAction<string[]>>;
  paneTimeframes: Timeframe[];
  setPaneTimeframes: React.Dispatch<React.SetStateAction<Timeframe[]>>;
  syncStatus: SyncStatus;
  lastSyncedAt: number | null;
  forceCloudSync: () => Promise<void>;

  // paper trading terminal
  paperTerminalOpen: boolean;
  setPaperTerminalOpen: (open: boolean) => void;
  paperTerminalTab: PaperTerminalTab;
  setPaperTerminalTab: (tab: PaperTerminalTab) => void;
  quickTradeVisible: boolean;
  setQuickTradeVisible: (visible: boolean) => void;
  paperAccount: PaperAccount;
  paperOrders: PaperOrder[];
  placePaperOrder: (params: {
    symbol: string;
    side: PaperOrderSide;
    orderType: PaperOrderType;
    qty: number;
    marketPrice: number;
    limitPrice?: number;
    sl?: number;
    tp?: number;
    trailingStop?: boolean;
    note?: string;
  }) => string | null;
  updatePaperOrder: (id: string, patch: Partial<Pick<PaperOrder, "sl" | "tp" | "entryPrice" | "limitPrice" | "note">>) => void;
  closePaperOrder: (id: string, exitPrice: number) => void;
  cancelPaperOrder: (id: string) => void;
  resetPaperAccount: (initialBalance?: number) => void;
  evaluatePaperTick: (symbol: string, lastPrice: number, high?: number, low?: number) => void;

  // chart instance controller
  chartActionsRef: React.MutableRefObject<ChartControllerActions | null>;
}

const DEFAULT_TIMEFRAME: Timeframe = "1h";
const DEFAULT_SYMBOL = "BTCUSDT";

const ChartContext = React.createContext<ChartState | null>(null);

function conditionToDb(
  c: AlertCondition,
  repeat = false
): { condition_type: string; message: string } {
  const suffix = repeat ? ":repeat" : "";
  switch (c) {
    case "priceAbove":
      return { condition_type: "price_above", message: `priceAbove${suffix}` };
    case "priceBelow":
      return { condition_type: "price_below", message: `priceBelow${suffix}` };
    case "cross":
      return { condition_type: "cross_up", message: `cross${suffix}` };
    case "changeAbove":
      return { condition_type: "cross_up", message: `changeAbove${suffix}` };
    case "changeBelow":
      return { condition_type: "cross_down", message: `changeBelow${suffix}` };
  }
}

function conditionFromDb(conditionType: string, message?: string | null): AlertCondition {
  const base = (message ?? "").split(":")[0];
  if (base === "cross") return "cross";
  if (base === "changeAbove" || conditionType === "cross_up") return "changeAbove";
  if (base === "changeBelow" || conditionType === "cross_down") return "changeBelow";
  if (conditionType === "price_below" || base === "priceBelow") return "priceBelow";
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
  const setLocaleRef = React.useRef(setLocale);
  setLocaleRef.current = setLocale;

  // indicators
  const [indicatorDefs] = React.useState<IndicatorDef[]>(INDICATOR_DEFS);
  const [activeIndicators, setActiveIndicators] = React.useState<ActiveIndicator[]>([]);
  const [favoriteIndicatorIds, setFavoriteIndicatorIds] = React.useState<string[]>([]);
  const [legendVisible, setLegendVisible] = React.useState(true);
  const [gridVisible, setGridVisible] = React.useState(true);
  const [priceScaleMode, setPriceScaleMode] = React.useState<PriceScaleMode>("normal");
  const [candleUpColor, setCandleUpColor] = React.useState<string | null>(null);
  const [candleDownColor, setCandleDownColor] = React.useState<string | null>(null);
  const [gridStyle, setGridStyle] = React.useState<"solid" | "dashed">("solid");
  const [gridOpacity, setGridOpacity] = React.useState<number>(1);
  const [crosshairVisible, setCrosshairVisible] = React.useState(true);
  const [watermarkVisible, setWatermarkVisible] = React.useState(true);
  const [countdownVisible, setCountdownVisible] = React.useState(true);
  const [prevCloseVisible, setPrevCloseVisible] = React.useState(true);
  const [priceInverted, setPriceInverted] = React.useState(false);
  const [priceAxisPosition, setPriceAxisPosition] = React.useState<"left" | "right">("right");
  const [scalePriceOnly, setScalePriceOnly] = React.useState(false);
  const [bidAskVisible, setBidAskVisible] = React.useState(false);
  const [volumeOverlay, setVolumeOverlay] = React.useState(false);
  const [linkPaneTimeframe, setLinkPaneTimeframe] = React.useState(true);
  const [simpleChartMode, setSimpleChartMode] = React.useState(false);
  const [pinnedTimeframes, setPinnedTimeframes] = React.useState<Timeframe[]>(["15m", "1h", "4h"]);
  const [drawingRailCollapsed, setDrawingRailCollapsed] = React.useState(false);
  const [stayInDrawingMode, setStayInDrawingMode] = React.useState(false);
  const [zenMode, setZenMode] = React.useState(false);
  const [savedLayouts, setSavedLayouts] = React.useState<WorkspaceLayout[]>([]);
  const prevAlertPriceRef = React.useRef<Record<string, number>>({});
  const [customScripts, setCustomScripts] = React.useState<CustomChartScript[]>([]);
  const [symbolFlags, setSymbolFlags] = React.useState<Record<string, string>>({});
  const sessionHydratedRef = React.useRef(false);

  // drawings
  const [drawings, setDrawings] = React.useState<Drawing[]>([]);
  const [drawingsVisible, setDrawingsVisible] = React.useState(true);
  const [allDrawingsLocked, setAllDrawingsLocked] = React.useState(false);
  const [favoriteDrawingTools, setFavoriteDrawingTools] = React.useState<DrawingTool[]>([
    "trendline",
    "horizontal-line",
    "parallel-channel",
    "fib-retracement",
    "rectangle",
    "long-short",
  ]);
  const [favoritesBarOpen, setFavoritesBarOpen] = React.useState(false);
  const [drawingTemplates, setDrawingTemplates] = React.useState<DrawingTemplate[]>([]);
  const [selectedDrawingIds, setSelectedDrawingIds] = React.useState<string[]>([]);
  const [drawingGroups, setDrawingGroups] = React.useState<DrawingGroup[]>([]);
  const [magnetEnabled, setMagnetEnabled] = React.useState(false);
  const [undoStack, setUndoStack] = React.useState<Drawing[][]>([]);
  const [redoStack, setRedoStack] = React.useState<Drawing[][]>([]);
  const [selectedTool, setSelectedToolState] = React.useState<DrawingTool | null>(null);
  const [selectedDrawingId, setSelectedDrawingId] = React.useState<string | null>(null);

  // replay mode
  const [replayMode, setReplayMode] = React.useState(false);
  const [replayVisibleCount, setReplayVisibleCount] = React.useState(50);
  const [replayPlaying, setReplayPlaying] = React.useState(false);
  const [replaySpeed, setReplaySpeed] = React.useState<1 | 2 | 5>(1);
  const [replayPickingBar, setReplayPickingBar] = React.useState(false);

  // watchlist
  const DEFAULT_WATCHLIST_ITEMS: WatchlistItem[] = [
    { symbol: "BTCUSDT", order: 0 },
    { symbol: "ETHUSDT", order: 1 },
    { symbol: "SOLUSDT", order: 2 },
    { symbol: "BNBUSDT", order: 3 },
  ];
  const [watchlists, setWatchlists] = React.useState<NamedWatchlist[]>([
    { id: "default", name: "Main", symbols: DEFAULT_WATCHLIST_ITEMS },
  ]);
  const [activeWatchlistId, setActiveWatchlistId] = React.useState("default");
  const watchlist = React.useMemo(
    () => watchlists.find((w) => w.id === activeWatchlistId)?.symbols ?? watchlists[0]?.symbols ?? [],
    [watchlists, activeWatchlistId]
  );
  const setWatchlist = React.useCallback(
    (updater: WatchlistItem[] | ((prev: WatchlistItem[]) => WatchlistItem[])) => {
      setWatchlists((prevLists) => {
        const targetId = prevLists.some((l) => l.id === activeWatchlistId)
          ? activeWatchlistId
          : prevLists[0]?.id ?? "default";
        return prevLists.map((l) => {
          if (l.id !== targetId) return l;
          const nextSyms = typeof updater === "function" ? updater(l.symbols) : updater;
          return { ...l, symbols: nextSyms };
        });
      });
    },
    [activeWatchlistId]
  );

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
  const [aiBannerVisible, setAIBannerVisible] = React.useState(true);
  const [aiHistory, setAIHistory] = React.useState<AIAnalysis[]>([]);
  const [connectionStatus, setConnectionStatus] = React.useState<ConnectionStatus>("live");
  const [timeZone, setTimeZoneState] = React.useState<TimeZoneOption>("UTC");
  const [workspaceName, setWorkspaceNameState] = React.useState("تحليلي الرئيسي");
  const [paneSymbols, setPaneSymbols] = React.useState<string[]>([
    "BTCUSDT",
    "ETHUSDT",
    "SOLUSDT",
    "BNBUSDT",
  ]);
  const [paneTimeframes, setPaneTimeframes] = React.useState<Timeframe[]>([
    "1h",
    "1h",
    "1h",
    "1h",
  ]);
  const [syncStatus, setSyncStatus] = React.useState<SyncStatus>("idle");
  const [lastSyncedAt, setLastSyncedAt] = React.useState<number | null>(null);

  // paper trading
  const [paperTerminalOpen, setPaperTerminalOpenState] = React.useState(false);
  const [paperTerminalTab, setPaperTerminalTab] = React.useState<PaperTerminalTab>("order");
  const [quickTradeVisible, setQuickTradeVisibleState] = React.useState(true);
  const [paperAccount, setPaperAccount] = React.useState<PaperAccount>({
    balance: 10000,
    initialBalance: 10000,
  });
  const [paperOrders, setPaperOrders] = React.useState<PaperOrder[]>([]);
  const paperHydratedRef = React.useRef(false);

  // modals
  const [indicatorsModalOpen, setIndicatorsModalOpenState] = React.useState(false);
  const [symbolSearchOpen, setSymbolSearchOpenState] = React.useState(false);
  const [symbolSearchPrefill, setSymbolSearchPrefill] = React.useState("");
  const [authModalOpen, setAuthModalOpenState] = React.useState(false);
  const [shortcutsModalOpen, setShortcutsModalOpenState] = React.useState(false);
  const [scriptEditorOpen, setScriptEditorOpenState] = React.useState(false);
  const [scriptToEdit, setScriptToEdit] = React.useState<Script | null>(null);
  const [indicatorView, setIndicatorViewState] = React.useState<IndicatorView>("all");
  const [indicatorSource, setIndicatorSourceState] = React.useState<IndicatorSource>("built-in");
  const [indicatorCategory, setIndicatorCategoryState] = React.useState<IndicatorCategory | null>(null);
  const [selectedIndicator, setSelectedIndicatorState] = React.useState<IndicatorDef | null>(null);
  const [selectedIndicatorInstanceId, setSelectedIndicatorInstanceId] = React.useState<string | null>(null);

  const chartActionsRef = React.useRef<ChartControllerActions | null>(null);

  const setWatchlistRef = React.useRef(setWatchlist);
  setWatchlistRef.current = setWatchlist;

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
      const raw = localStorage.getItem("mersadx:drawings:BTCUSDT:1h") ?? localStorage.getItem("mersadx:drawings");
      if (raw) setDrawings(JSON.parse(raw));
    } catch {
      // ignore
    }
    try {
      const raw = localStorage.getItem("mersadx:prefs");
      if (raw) {
        const p = JSON.parse(raw);
        if (typeof p.gridVisible === "boolean") setGridVisible(p.gridVisible);
        if (typeof p.legendVisible === "boolean") setLegendVisible(p.legendVisible);
        if (p.priceScaleMode === "normal" || p.priceScaleMode === "percentage" || p.priceScaleMode === "logarithm") {
          setPriceScaleMode(p.priceScaleMode);
        }
        if (p.replaySpeed === 1 || p.replaySpeed === 2 || p.replaySpeed === 5) {
          setReplaySpeed(p.replaySpeed);
        }
        if (typeof p.candleUpColor === "string") setCandleUpColor(p.candleUpColor);
        if (typeof p.candleDownColor === "string") setCandleDownColor(p.candleDownColor);
        if (p.gridStyle === "solid" || p.gridStyle === "dashed") setGridStyle(p.gridStyle);
        if (typeof p.gridOpacity === "number" && p.gridOpacity >= 0.1 && p.gridOpacity <= 1) {
          setGridOpacity(p.gridOpacity);
        }
        if (typeof p.crosshairVisible === "boolean") setCrosshairVisible(p.crosshairVisible);
        if (typeof p.watermarkVisible === "boolean") setWatermarkVisible(p.watermarkVisible);
        if (typeof p.countdownVisible === "boolean") setCountdownVisible(p.countdownVisible);
        if (typeof p.prevCloseVisible === "boolean") setPrevCloseVisible(p.prevCloseVisible);
        if (typeof p.priceInverted === "boolean") setPriceInverted(p.priceInverted);
        if (p.priceAxisPosition === "left" || p.priceAxisPosition === "right") setPriceAxisPosition(p.priceAxisPosition);
        if (typeof p.scalePriceOnly === "boolean") setScalePriceOnly(p.scalePriceOnly);
        if (typeof p.bidAskVisible === "boolean") setBidAskVisible(p.bidAskVisible);
        if (typeof p.volumeOverlay === "boolean") setVolumeOverlay(p.volumeOverlay);
        if (typeof p.linkPaneTimeframe === "boolean") setLinkPaneTimeframe(p.linkPaneTimeframe);
        if (typeof p.simpleChartMode === "boolean") setSimpleChartMode(p.simpleChartMode);
        if (typeof p.pinnedTimeframes !== "undefined" && Array.isArray(p.pinnedTimeframes)) {
          setPinnedTimeframes(p.pinnedTimeframes.slice(0, 3));
        }
        if (typeof p.drawingRailCollapsed === "boolean") setDrawingRailCollapsed(p.drawingRailCollapsed);
        if (typeof p.stayInDrawingMode === "boolean") setStayInDrawingMode(p.stayInDrawingMode);
        if (typeof p.timeZone === "string") setTimeZoneState(p.timeZone as TimeZoneOption);
        if (typeof p.quickTradeVisible === "boolean") setQuickTradeVisibleState(p.quickTradeVisible);
        if (typeof p.paperTerminalOpen === "boolean") setPaperTerminalOpenState(p.paperTerminalOpen);
        if (typeof p.favoritesBarOpen === "boolean") setFavoritesBarOpen(p.favoritesBarOpen);
      }
    } catch {
      // ignore
    }
    try {
      const rawFavTools = localStorage.getItem("mersadx:favTools");
      if (rawFavTools) {
        const parsed = JSON.parse(rawFavTools);
        if (Array.isArray(parsed) && parsed.length > 0) setFavoriteDrawingTools(parsed);
      }
      const rawTpl = localStorage.getItem("mersadx:drawTemplates");
      if (rawTpl) {
        const parsed = JSON.parse(rawTpl);
        if (Array.isArray(parsed)) setDrawingTemplates(parsed);
      }
    } catch {
      // ignore
    }
    try {
      const rawSession = localStorage.getItem("mersadx:session");
      const sp = new URLSearchParams(window.location.search);
      if (rawSession) {
        const s = JSON.parse(rawSession);
        if (!sp.get("symbol") && typeof s.symbol === "string" && s.symbol.trim()) {
          setSymbolState(s.symbol.trim());
        }
        if (!sp.get("interval") && typeof s.timeframe === "string") {
          setTimeframeState(s.timeframe as Timeframe);
        }
        if (typeof s.chartType === "string") {
          setChartTypeState(s.chartType as ChartType);
        }
        if (!sp.get("layout") && (s.splitLayout === "1x1" || s.splitLayout === "1x2" || s.splitLayout === "2x1" || s.splitLayout === "2x2")) {
          setSplitLayoutState(s.splitLayout);
        }
        if (Array.isArray(s.compareSymbols)) {
          setCompareSymbolsState(s.compareSymbols.slice(0, 3));
        }
        if (Array.isArray(s.paneSymbols) && s.paneSymbols.length >= 4) {
          setPaneSymbols(s.paneSymbols.slice(0, 4));
        }
        if (Array.isArray(s.paneTimeframes) && s.paneTimeframes.length >= 4) {
          setPaneTimeframes(s.paneTimeframes.slice(0, 4));
        }
        if (typeof s.workspaceName === "string" && s.workspaceName.trim()) {
          setWorkspaceNameState(s.workspaceName);
        }
      }
    } catch {
      // ignore
    }
    try {
      const rawPaper = localStorage.getItem("mersadx:paper");
      if (rawPaper) {
        const parsed = JSON.parse(rawPaper);
        if (parsed?.account && typeof parsed.account.balance === "number") {
          setPaperAccount({
            balance: parsed.account.balance,
            initialBalance: Number(parsed.account.initialBalance || 10000),
          });
        }
        if (Array.isArray(parsed?.orders)) {
          setPaperOrders(parsed.orders.slice(0, 200));
        }
      }
    } catch {
      // ignore
    }
    paperHydratedRef.current = true;
    sessionHydratedRef.current = true;
    try {
      const rawScripts = localStorage.getItem("mersadx:customScripts");
      if (rawScripts) {
        const parsed = JSON.parse(rawScripts);
        if (Array.isArray(parsed)) {
          setCustomScripts(
            parsed.map((scr: any) => ({
              id: String(scr.id || `scr-${Date.now()}`),
              title: String(scr.title || "Script"),
              overlay: scr.overlay !== false,
              visible: scr.visible !== false,
              source: typeof scr.source === "string" ? scr.source : undefined,
              language: scr.language === "js_wasm" ? "js_wasm" : "mersadscript",
              inputs: scr.inputs ?? {},
              inputDefs: Array.isArray(scr.inputDefs) ? scr.inputDefs : [],
              timestamps: [],
              result: { series: [], markers: [], alerts: [] },
            }))
          );
        }
      }
    } catch {
      // ignore
    }
    try {
      const rawFlags = localStorage.getItem("mersadx:flags");
      if (rawFlags) {
        const parsed = JSON.parse(rawFlags);
        if (parsed && typeof parsed === "object") setSymbolFlags(parsed);
      }
    } catch {
      // ignore
    }
    try {
      const raw = localStorage.getItem("mersadx:lastAI");
      if (raw) {
        const last = JSON.parse(raw);
        if (Array.isArray(last.zones)) setAIZonesState(last.zones);
        if (typeof last.bias === "string") setAIBiasState(last.bias);
        if (typeof last.summaryAr === "string") setAISummaryAr(last.summaryAr);
        if (typeof last.summaryEn === "string") setAISummaryEn(last.summaryEn);
        setAIBannerVisible(false);
      }
    } catch {
      // ignore
    }
    try {
      const rawLists = localStorage.getItem("mersadx:watchlists");
      if (rawLists) {
        const parsed = JSON.parse(rawLists);
        if (Array.isArray(parsed?.lists) && parsed.lists.length > 0) {
          setWatchlists(parsed.lists);
          if (typeof parsed.activeId === "string") setActiveWatchlistId(parsed.activeId);
        }
      } else {
        const raw = localStorage.getItem("mersadx:watchlist");
        if (raw) {
          const items = JSON.parse(raw);
          if (Array.isArray(items)) {
            setWatchlists([{ id: "default", name: "Main", symbols: items }]);
          }
        }
      }
    } catch {
      // ignore
    }
    try {
      const raw = localStorage.getItem("mersadx:alerts");
      if (raw) setAlerts(JSON.parse(raw));
    } catch {
      // ignore
    }
    try {
      const raw = localStorage.getItem("mersadx:layouts");
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) setSavedLayouts(parsed.slice(0, 20));
      }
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

  // Reload guest drawings per (symbol, timeframe) cleanly so drawings do not bleed across pairs
  const guestScopeHydratedRef = React.useRef(false);
  React.useEffect(() => {
    if (typeof window === "undefined" || profile) return;
    if (!guestScopeHydratedRef.current) {
      guestScopeHydratedRef.current = true;
      return;
    }
    try {
      const scopedKey = `mersadx:drawings:${symbol}:${timeframe}`;
      const raw = localStorage.getItem(scopedKey);
      setDrawings(raw ? JSON.parse(raw) : []);
      setSelectedDrawingId(null);
      setUndoStack([]);
      setRedoStack([]);
    } catch {
      setDrawings([]);
    }
  }, [symbol, timeframe, profile]);

  React.useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const scopedKey = `mersadx:drawings:${symbol}:${timeframe}`;
      localStorage.setItem(scopedKey, JSON.stringify(drawings));
      if (symbol === DEFAULT_SYMBOL && timeframe === DEFAULT_TIMEFRAME) {
        localStorage.setItem("mersadx:drawings", JSON.stringify(drawings));
      }
    } catch {
      // ignore
    }
  }, [drawings, symbol, timeframe]);

  React.useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      localStorage.setItem(
        "mersadx:prefs",
        JSON.stringify({
          gridVisible,
          legendVisible,
          priceScaleMode,
          replaySpeed,
          candleUpColor,
          candleDownColor,
          gridStyle,
          gridOpacity,
          crosshairVisible,
          watermarkVisible,
          countdownVisible,
          prevCloseVisible,
          priceInverted,
          priceAxisPosition,
          scalePriceOnly,
          bidAskVisible,
          volumeOverlay,
          linkPaneTimeframe,
          simpleChartMode,
          pinnedTimeframes,
          drawingRailCollapsed,
          stayInDrawingMode,
          timeZone,
          quickTradeVisible,
          paperTerminalOpen,
        })
      );
    } catch {
      // ignore
    }
  }, [
    gridVisible,
    legendVisible,
    priceScaleMode,
    replaySpeed,
    candleUpColor,
    candleDownColor,
    gridStyle,
    gridOpacity,
    crosshairVisible,
    watermarkVisible,
    countdownVisible,
    prevCloseVisible,
    priceInverted,
    priceAxisPosition,
    scalePriceOnly,
    bidAskVisible,
    volumeOverlay,
    linkPaneTimeframe,
    simpleChartMode,
    pinnedTimeframes,
    drawingRailCollapsed,
    stayInDrawingMode,
    timeZone,
    quickTradeVisible,
    paperTerminalOpen,
  ]);

  React.useEffect(() => {
    if (typeof window === "undefined" || !sessionHydratedRef.current) return;
    try {
      localStorage.setItem(
        "mersadx:session",
        JSON.stringify({
          symbol,
          timeframe,
          chartType,
          splitLayout,
          compareSymbols,
          paneSymbols,
          paneTimeframes,
          workspaceName,
        })
      );
    } catch {
      // ignore
    }
  }, [symbol, timeframe, chartType, splitLayout, compareSymbols, paneSymbols, paneTimeframes, workspaceName]);

  React.useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      localStorage.setItem("mersadx:favTools", JSON.stringify(favoriteDrawingTools));
      localStorage.setItem("mersadx:drawTemplates", JSON.stringify(drawingTemplates));
    } catch {
      // ignore
    }
  }, [favoriteDrawingTools, drawingTemplates]);

  React.useEffect(() => {
    if (typeof window === "undefined" || !paperHydratedRef.current) return;
    try {
      localStorage.setItem(
        "mersadx:paper",
        JSON.stringify({ account: paperAccount, orders: paperOrders.slice(0, 200) })
      );
    } catch {
      // ignore
    }
  }, [paperAccount, paperOrders]);

  React.useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const serializable = customScripts.map(({ result: _r, timestamps: _t, ...rest }) => rest);
      localStorage.setItem("mersadx:customScripts", JSON.stringify(serializable));
    } catch {
      // ignore
    }
  }, [customScripts]);

  React.useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      localStorage.setItem("mersadx:flags", JSON.stringify(symbolFlags));
    } catch {
      // ignore
    }
  }, [symbolFlags]);

  React.useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      localStorage.setItem("mersadx:watchlist", JSON.stringify(watchlist));
      localStorage.setItem(
        "mersadx:watchlists",
        JSON.stringify({ activeId: activeWatchlistId, lists: watchlists })
      );
    } catch {
      // ignore
    }
  }, [watchlist, watchlists, activeWatchlistId]);

  React.useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      localStorage.setItem("mersadx:layouts", JSON.stringify(savedLayouts));
    } catch {
      // ignore
    }
  }, [savedLayouts]);

  // Persist replay progress per (symbol, timeframe) for 30 days
  React.useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const raw = localStorage.getItem("mersadx:replay");
      const store = raw ? JSON.parse(raw) : {};
      const entry = store[`${symbol}:${timeframe}`];
      const maxAge = 30 * 86_400_000;
      if (entry && typeof entry.count === "number" && Date.now() - (entry.updatedAt ?? 0) <= maxAge) {
        setReplayVisibleCount(Math.max(10, entry.count));
      } else {
        setReplayVisibleCount(50);
      }
    } catch {
      // ignore
    }
  }, [symbol, timeframe]);

  React.useEffect(() => {
    if (typeof window === "undefined" || !replayMode) return;
    try {
      const raw = localStorage.getItem("mersadx:replay");
      const store = raw ? JSON.parse(raw) : {};
      const cutoff = Date.now() - 30 * 86_400_000;
      for (const k of Object.keys(store)) {
        if ((store[k]?.updatedAt ?? 0) < cutoff) delete store[k];
      }
      store[`${symbol}:${timeframe}`] = { count: replayVisibleCount, updatedAt: Date.now() };
      localStorage.setItem("mersadx:replay", JSON.stringify(store));
    } catch {
      // ignore
    }
  }, [replayMode, replayVisibleCount, symbol, timeframe]);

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
      if (prof) {
        setProfileState(prof);
        try {
          if (!localStorage.getItem("mersadx:theme") && (prof.theme === "dark" || prof.theme === "light")) {
            setThemeState(prof.theme);
          }
          if (!localStorage.getItem("mersadx:locale") && (prof.locale === "ar" || prof.locale === "en")) {
            setLocaleRef.current(prof.locale);
          }
        } catch {
          // ignore
        }
      }

      // Load default workspace (multi-pane aware)
      const ws = await fetchDefaultWorkspace(supabase, user.id);
      if (!active) return;
      if (ws) {
        workspaceIdRef.current = ws.id;
        if (ws.name) setWorkspaceNameState(ws.name);
        if (Array.isArray(ws.watchlist_json) && ws.watchlist_json.length > 0) {
          setWatchlistRef.current(ws.watchlist_json.map((s, order) => ({ symbol: s, order })));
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
          setPaneSymbols((prev) => [0, 1, 2, 3].map((idx) => ws.panes_json[idx]?.symbol || prev[idx] || p0?.symbol || "BTCUSDT"));
          setPaneTimeframes((prev) => [0, 1, 2, 3].map((idx) => ws.panes_json[idx]?.timeframe || prev[idx] || p0?.timeframe || "1h"));
        }
      }

      // Load extended cloud preferences, paper account & paper orders (graceful if migration pending)
      try {
        const prefs = await fetchUserPreferences(supabase, user.id);
        if (active && prefs) {
          if (Array.isArray(prefs.watchlists_json) && prefs.watchlists_json.length > 0) {
            setWatchlists(prefs.watchlists_json);
          }
          if (prefs.symbol_flags_json && typeof prefs.symbol_flags_json === "object") {
            setSymbolFlags(prefs.symbol_flags_json);
          }
          if (prefs.custom_colors_json) {
            if (prefs.custom_colors_json.candleUpColor !== undefined) setCandleUpColor(prefs.custom_colors_json.candleUpColor ?? null);
            if (prefs.custom_colors_json.candleDownColor !== undefined) setCandleDownColor(prefs.custom_colors_json.candleDownColor ?? null);
          }
          if (prefs.chart_settings_json?.timeZone) {
            setTimeZoneState(prefs.chart_settings_json.timeZone);
          }
          if (Array.isArray(prefs.favorite_tools_json) && prefs.favorite_tools_json.length > 0) {
            setFavoriteDrawingTools(prefs.favorite_tools_json as DrawingTool[]);
          }
          if (Array.isArray(prefs.drawing_templates_json)) {
            setDrawingTemplates(prefs.drawing_templates_json);
          }
        }
        const { data: pa } = await supabase.from("paper_accounts").select("*").eq("user_id", user.id).maybeSingle();
        if (active && pa) {
          setPaperAccount({ balance: Number(pa.balance), initialBalance: Number(pa.initial_balance) });
        }
        const { data: po } = await supabase
          .from("paper_orders")
          .select("*")
          .eq("user_id", user.id)
          .order("created_at", { ascending: false })
          .limit(150);
        if (active && Array.isArray(po) && po.length > 0) {
          setPaperOrders(
            po.map((r: any) => ({
              id: r.id,
              symbol: r.symbol,
              side: r.side,
              orderType: r.order_type,
              qty: Number(r.qty),
              entryPrice: Number(r.entry_price),
              limitPrice: r.limit_price ? Number(r.limit_price) : undefined,
              sl: r.sl ? Number(r.sl) : undefined,
              tp: r.tp ? Number(r.tp) : undefined,
              trailingStop: Boolean(r.trailing_stop),
              trailingDistance: r.trailing_distance ? Number(r.trailing_distance) : undefined,
              note: r.note ?? undefined,
              status: r.status,
              exitPrice: r.exit_price ? Number(r.exit_price) : undefined,
              realizedPnl: r.realized_pnl !== null && r.realized_pnl !== undefined ? Number(r.realized_pnl) : undefined,
              rMultiple: r.r_multiple !== null && r.r_multiple !== undefined ? Number(r.r_multiple) : undefined,
              createdAt: new Date(r.created_at).getTime(),
              closedAt: r.closed_at ? new Date(r.closed_at).getTime() : undefined,
            }))
          );
        }
      } catch {
        // tolerate environments prior to migration execution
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
            timeframe: row.timeframe ?? "1h",
            repeat: row.message?.endsWith(":repeat") ?? false,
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
          locked: Boolean(d.styles_json?.locked),
          label: typeof d.styles_json?.label === "string" ? d.styles_json.label : undefined,
          lineWidth: typeof d.styles_json?.lineWidth === "number" ? d.styles_json.lineWidth : undefined,
        }))
      );
    })();
    return () => {
      active = false;
    };
  }, [profile, symbol, timeframe]);

  const forceCloudSync = React.useCallback(async () => {
    const supabase = getSupabaseClient();
    if (!supabase || !profile) {
      setSyncStatus(typeof navigator !== "undefined" && !navigator.onLine ? "offline" : "idle");
      return;
    }
    setSyncStatus("syncing");
    try {
      const panesPayload = [0, 1, 2, 3].map((idx) => ({
        symbol: idx === 0 ? symbol : paneSymbols[idx] || symbol,
        timeframe: idx === 0 || linkPaneTimeframe ? timeframe : paneTimeframes[idx] || timeframe,
        chartType,
        indicators: idx === 0 ? activeIndicators : [],
      }));
      const ws = await saveDefaultWorkspace(
        supabase,
        profile.id,
        {
          layout_mode: splitLayout,
          panes_json: panesPayload,
          watchlist_json: watchlist.map((w) => w.symbol),
        },
        workspaceIdRef.current
      );
      if (ws) workspaceIdRef.current = ws.id;
      await saveUserPreferences(supabase, profile.id, {
        watchlists_json: watchlists,
        symbol_flags_json: symbolFlags,
        custom_colors_json: { candleUpColor, candleDownColor },
        chart_settings_json: { timeZone, workspaceName, gridVisible, gridStyle, gridOpacity, priceAxisPosition },
        favorite_tools_json: favoriteDrawingTools,
        drawing_templates_json: drawingTemplates,
      });
      setSyncStatus("saved");
      setLastSyncedAt(Date.now());
    } catch {
      setSyncStatus("error");
    }
  }, [
    profile,
    symbol,
    timeframe,
    chartType,
    activeIndicators,
    splitLayout,
    watchlist,
    paneSymbols,
    paneTimeframes,
    linkPaneTimeframe,
    watchlists,
    symbolFlags,
    candleUpColor,
    candleDownColor,
    timeZone,
    workspaceName,
    gridVisible,
    gridStyle,
    gridOpacity,
    priceAxisPosition,
    favoriteDrawingTools,
    drawingTemplates,
  ]);

  // Debounced workspace & preference persistence (1500ms) when authenticated
  React.useEffect(() => {
    if (!profile || !cloudHydratedRef.current) return;
    const timer = setTimeout(() => {
      void forceCloudSync();
    }, 1500);
    return () => clearTimeout(timer);
  }, [profile, forceCloudSync]);

  // Persist theme, locale & timezone changes to Supabase profile when signed in
  React.useEffect(() => {
    const supabase = getSupabaseClient();
    if (!supabase || !profile || !cloudHydratedRef.current) return;
    if (profile.theme === theme && profile.locale === locale && profile.timezone === timeZone) return;
    const timer = setTimeout(() => {
      void supabase
        .from("profiles")
        .update({ theme, locale, timezone: timeZone, updated_at: new Date().toISOString() })
        .eq("id", profile.id);
    }, 600);
    return () => clearTimeout(timer);
  }, [profile, theme, locale, timeZone]);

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
      candleUpColor,
      candleDownColor,
      setCandleColors: (up, down) => {
        setCandleUpColor(up);
        setCandleDownColor(down);
      },
      resetCandleColors: () => {
        setCandleUpColor(null);
        setCandleDownColor(null);
      },
      gridStyle,
      setGridStyle,
      gridOpacity,
      setGridOpacity,
      crosshairVisible,
      setCrosshairVisible,
      watermarkVisible,
      setWatermarkVisible,
      countdownVisible,
      setCountdownVisible,
      prevCloseVisible,
      setPrevCloseVisible,
      priceInverted,
      setPriceInverted,
      priceAxisPosition,
      setPriceAxisPosition,
      scalePriceOnly,
      setScalePriceOnly,
      bidAskVisible,
      setBidAskVisible,
      volumeOverlay,
      setVolumeOverlay,
      linkPaneTimeframe,
      setLinkPaneTimeframe,
      simpleChartMode,
      setSimpleChartMode,
      pinnedTimeframes,
      togglePinnedTimeframe: (tf) => {
        setPinnedTimeframes((prev) => {
          if (prev.includes(tf)) return prev.filter((item) => item !== tf);
          const next = [...prev, tf];
          return next.slice(-3);
        });
      },
      drawingRailCollapsed,
      setDrawingRailCollapsed,
      stayInDrawingMode,
      setStayInDrawingMode,
      zenMode,
      setZenMode,
      savedLayouts,
      saveWorkspaceLayout: (name) => {
        const clean = name.trim();
        if (!clean) return;
        const entry: WorkspaceLayout = {
          id: `lay-${Date.now()}`,
          name: clean,
          symbol,
          timeframe,
          chartType,
          splitLayout,
          activeIndicators,
          compareSymbols,
          updatedAt: Date.now(),
        };
        setSavedLayouts((prev) => [entry, ...prev.filter((l) => l.name !== clean)].slice(0, 20));
      },
      loadWorkspaceLayout: (id) => {
        const found = savedLayouts.find((l) => l.id === id);
        if (!found) return;
        setSymbolState(found.symbol);
        setTimeframeState(found.timeframe);
        setChartTypeState(found.chartType);
        setSplitLayoutState(found.splitLayout);
        setActiveIndicators(
          found.activeIndicators.map((ind, idx) => ({
            ...ind,
            id: `${ind.defId}-lay-${Date.now()}-${idx}`,
          }))
        );
        setCompareSymbolsState(found.compareSymbols.slice(0, 3));
      },
      deleteWorkspaceLayout: (id) => {
        setSavedLayouts((prev) => prev.filter((l) => l.id !== id));
      },
      resetChartSettings: () => {
        setCandleUpColor(null);
        setCandleDownColor(null);
        setGridVisible(true);
        setGridStyle("solid");
        setGridOpacity(1);
        setCrosshairVisible(true);
        setWatermarkVisible(true);
        setCountdownVisible(true);
        setPrevCloseVisible(true);
        setLegendVisible(true);
        setPriceScaleMode("normal");
        setPriceInverted(false);
        setPriceAxisPosition("right");
        setScalePriceOnly(false);
        setBidAskVisible(false);
        setVolumeOverlay(false);
      },
      applyIndicatorTemplate: (items) => {
        setActiveIndicators(
          items.map((item, idx) => ({
            ...item,
            id: `${item.defId}-tpl-${Date.now()}-${idx}`,
          }))
        );
      },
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
      updateCustomScriptInputs: (id, inputs) => {
        setCustomScripts((prev) =>
          prev.map((s) => (s.id === id ? { ...s, inputs: { ...(s.inputs ?? {}), ...inputs } } : s))
        );
      },
      updateCustomScriptResult: (id, result, timestamps) => {
        setCustomScripts((prev) =>
          prev.map((s) => (s.id === id ? { ...s, result, ...(timestamps ? { timestamps } : {}) } : s))
        );
      },
      toggleCustomScriptOverlay: (id) => {
        setCustomScripts((prev) =>
          prev.map((s) => (s.id === id ? { ...s, overlay: !s.overlay } : s))
        );
      },
      drawings,
      drawingsVisible,
      setDrawingsVisible,
      allDrawingsLocked,
      toggleLockAllDrawings: () => {
        const next = !allDrawingsLocked;
        setAllDrawingsLocked(next);
        setDrawings((prev) => prev.map((d) => ({ ...d, locked: next })));
      },
      favoriteDrawingTools,
      toggleFavoriteDrawingTool: (tool) => {
        setFavoriteDrawingTools((prev) =>
          prev.includes(tool) ? prev.filter((t) => t !== tool) : [...prev, tool]
        );
      },
      favoritesBarOpen,
      setFavoritesBarOpen,
      drawingTemplates,
      saveDrawingTemplate: (name, d) => {
        const clean = name.trim();
        if (!clean) return;
        const tpl: DrawingTemplate = {
          id: `dtpl-${Date.now()}`,
          name: clean,
          tool: d.tool,
          color: d.color,
          lineWidth: d.lineWidth,
          lineStyle: d.lineStyle,
          degree: d.degree,
        };
        setDrawingTemplates((prev) => [tpl, ...prev.slice(0, 19)]);
      },
      deleteDrawingTemplate: (id) => {
        setDrawingTemplates((prev) => prev.filter((t) => t.id !== id));
      },
      selectedDrawingIds,
      toggleSelectDrawing: (id) => {
        setSelectedDrawingIds((prev) =>
          prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
        );
      },
      drawingGroups,
      groupSelectedDrawings: (name) => {
        if (selectedDrawingIds.length < 2) return;
        const grpId = `grp-${Date.now()}`;
        setDrawingGroups((prev) => [...prev, { id: grpId, name: name.trim() || "Group", visible: true, locked: false }]);
        setDrawings((prev) =>
          prev.map((d) => (selectedDrawingIds.includes(d.id) ? { ...d, groupId: grpId } : d))
        );
        setSelectedDrawingIds([]);
      },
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
      selectedDrawingId,
      setSelectedDrawingId,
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
            styles_json: {
              color: drawing.color,
              visible: drawing.visible,
              locked: Boolean(drawing.locked),
              label: drawing.label,
              lineWidth: drawing.lineWidth,
            },
          });
        }
      },
      cloneDrawing: (id) => {
        const target = drawings.find((d) => d.id === id);
        if (!target) return null;
        const cloneId =
          typeof crypto !== "undefined" && crypto.randomUUID
            ? crypto.randomUUID()
            : `draw-${Date.now()}`;
        const clonedPoints: Drawing["points"] = Array.isArray(target.points)
          ? typeof target.points[0] === "number"
            ? (target.points as number[]).map((n) => Number((n * 1.005).toPrecision(8)))
            : (target.points as { timestamp: number; value: number; dataIndex?: number }[]).map(
                (pt) => ({ ...pt, value: Number((pt.value * 1.005).toPrecision(8)) })
              )
          : [];
        const cloned: Drawing = {
          ...target,
          id: cloneId,
          points: clonedPoints,
          locked: false,
        };
        setUndoStack((prev) => [...prev, drawings]);
        setRedoStack([]);
        setDrawings((prev) => [...prev, cloned]);
        setSelectedDrawingId(cloneId);
        const supabase = getSupabaseClient();
        if (supabase && profile) {
          void supabase.from("drawings").upsert({
            id: cloned.id,
            user_id: profile.id,
            symbol,
            timeframe,
            overlay_type: cloned.tool,
            points_json: cloned.points,
            styles_json: {
              color: cloned.color,
              visible: cloned.visible,
              locked: false,
              label: cloned.label,
              lineWidth: cloned.lineWidth,
            },
          });
        }
        return cloneId;
      },
      updateDrawing: (id, partial) => {
        if (
          partial.points !== undefined ||
          partial.color !== undefined ||
          partial.lineWidth !== undefined ||
          partial.lineStyle !== undefined ||
          partial.locked !== undefined ||
          partial.visibilityTf !== undefined ||
          partial.textAlign !== undefined
        ) {
          setUndoStack((prev) => [...prev.slice(-29), drawings]);
          setRedoStack([]);
        }
        let mergedStyles: Record<string, any> | null = null;
        setDrawings((prev) =>
          prev.map((d) => {
            if (d.id !== id) return d;
            const updated = { ...d, ...partial };
            mergedStyles = {
              color: updated.color,
              visible: updated.visible,
              locked: Boolean(updated.locked),
              label: updated.label,
              lineWidth: updated.lineWidth,
              lineStyle: updated.lineStyle,
              visibilityTf: updated.visibilityTf,
              textAlign: updated.textAlign,
            };
            return updated;
          })
        );
        const supabase = getSupabaseClient();
        if (supabase && profile) {
          const updatePayload: Record<string, any> = {};
          if (partial.points !== undefined) updatePayload.points_json = partial.points;
          if (
            mergedStyles &&
            (partial.color !== undefined ||
              partial.visible !== undefined ||
              partial.locked !== undefined ||
              partial.label !== undefined ||
              partial.lineWidth !== undefined ||
              partial.lineStyle !== undefined ||
              partial.visibilityTf !== undefined ||
              partial.textAlign !== undefined)
          ) {
            updatePayload.styles_json = mergedStyles;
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
        if (selectedDrawingId === id) setSelectedDrawingId(null);
        const supabase = getSupabaseClient();
        if (supabase && profile) {
          void supabase.from("drawings").delete().eq("id", id).eq("user_id", profile.id);
        }
      },
      toggleDrawing: (id) => {
        let nextStyles: Record<string, any> | null = null;
        setDrawings((prev) =>
          prev.map((d) => {
            if (d.id !== id) return d;
            const updated = { ...d, visible: !d.visible };
            nextStyles = {
              color: updated.color,
              visible: updated.visible,
              locked: Boolean(updated.locked),
              label: updated.label,
              lineWidth: updated.lineWidth,
            };
            return updated;
          })
        );
        const supabase = getSupabaseClient();
        if (supabase && profile && nextStyles) {
          void supabase
            .from("drawings")
            .update({ styles_json: nextStyles })
            .eq("id", id)
            .eq("user_id", profile.id);
        }
      },
      clearDrawings: () => {
        setUndoStack((prev) => [...prev, drawings]);
        setRedoStack([]);
        setDrawings([]);
        setSelectedDrawingId(null);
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
        const supabase = getSupabaseClient();
        if (supabase && profile) {
          const prevIds = new Set(previous.map((d) => d.id));
          const toDelete = drawings.filter((d) => !prevIds.has(d.id)).map((d) => d.id);
          if (toDelete.length > 0) {
            void supabase.from("drawings").delete().eq("user_id", profile.id).in("id", toDelete);
          }
          if (previous.length > 0) {
            void supabase.from("drawings").upsert(
              previous.map((d) => ({
                id: d.id,
                user_id: profile.id,
                symbol,
                timeframe,
                overlay_type: d.tool,
                points_json: d.points,
                styles_json: {
                  color: d.color,
                  visible: d.visible,
                  locked: Boolean(d.locked),
                  label: d.label,
                  lineWidth: d.lineWidth,
                },
              }))
            );
          }
        }
      },
      redo: () => {
        if (redoStack.length === 0) return;
        const next = redoStack[redoStack.length - 1];
        setUndoStack((prev) => [...prev, drawings]);
        setRedoStack((prev) => prev.slice(0, -1));
        setDrawings(next);
        const supabase = getSupabaseClient();
        if (supabase && profile) {
          const nextIds = new Set(next.map((d) => d.id));
          const toDelete = drawings.filter((d) => !nextIds.has(d.id)).map((d) => d.id);
          if (toDelete.length > 0) {
            void supabase.from("drawings").delete().eq("user_id", profile.id).in("id", toDelete);
          }
          if (next.length > 0) {
            void supabase.from("drawings").upsert(
              next.map((d) => ({
                id: d.id,
                user_id: profile.id,
                symbol,
                timeframe,
                overlay_type: d.tool,
                points_json: d.points,
                styles_json: {
                  color: d.color,
                  visible: d.visible,
                  locked: Boolean(d.locked),
                  label: d.label,
                  lineWidth: d.lineWidth,
                },
              }))
            );
          }
        }
      },
      canUndo: undoStack.length > 0,
      canRedo: redoStack.length > 0,

      replayMode,
      setReplayMode: (active) => {
        setReplayMode(active);
        if (!active) {
          setReplayPlaying(false);
          setReplayPickingBar(false);
          setConnectionStatus(isDelayedSymbol(symbol) ? "delayed" : "live");
        }
      },
      replayVisibleCount,
      setReplayVisibleCount,
      replayPlaying,
      setReplayPlaying,
      replaySpeed,
      setReplaySpeed,
      replayPickingBar,
      setReplayPickingBar,

      watchlist,
      watchlists,
      activeWatchlistId,
      setActiveWatchlistId: (id) => {
        if (watchlists.some((w) => w.id === id)) setActiveWatchlistId(id);
      },
      createWatchlist: (name) => {
        const clean = name.trim();
        if (!clean) return;
        const id = `wl-${Date.now()}`;
        setWatchlists((prev) => [
          ...prev,
          { id, name: clean, symbols: [{ symbol, order: 0 }] },
        ]);
        setActiveWatchlistId(id);
      },
      renameWatchlist: (id, name) => {
        const clean = name.trim();
        if (!clean) return;
        setWatchlists((prev) => prev.map((w) => (w.id === id ? { ...w, name: clean } : w)));
      },
      deleteWatchlist: (id) => {
        if (watchlists.length <= 1) return;
        const remaining = watchlists.filter((w) => w.id !== id);
        setWatchlists(remaining);
        if (activeWatchlistId === id && remaining[0]) {
          setActiveWatchlistId(remaining[0].id);
        }
      },
      importWatchlistSymbols: (symbols) => {
        const cleaned = Array.from(
          new Set(
            symbols
              .map((s) => s.trim().toUpperCase())
              .filter((s) => s.length > 0 && s.length <= 24)
          )
        );
        if (cleaned.length === 0) return;
        setWatchlist((prev) => {
          const existing = new Set(prev.map((w) => w.symbol));
          const merged = [...prev];
          for (const s of cleaned) {
            if (!existing.has(s)) merged.push({ symbol: s, order: merged.length });
          }
          return merged;
        });
      },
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
      symbolFlags,
      toggleSymbolFlag: (sym, explicitColor) => {
        const PALETTE = ["#ef4444", "#f97316", "#eab308", "#22c55e", "#06b6d4", "#3b82f6", "#a855f7"];
        const clean = sym.trim().toUpperCase();
        if (!clean) return;
        setSymbolFlags((prev) => {
          const next = { ...prev };
          if (explicitColor === null) {
            delete next[clean];
            return next;
          }
          if (typeof explicitColor === "string") {
            next[clean] = explicitColor;
            return next;
          }
          const cur = prev[clean];
          const idx = cur ? PALETTE.indexOf(cur) : -1;
          if (idx === PALETTE.length - 1) {
            delete next[clean];
          } else {
            next[clean] = PALETTE[idx + 1];
          }
          return next;
        });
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
      aiBannerVisible,
      setAIBannerVisible,
      aiHistory,
      refreshAIHistory,
      setAIAnalysis: (zones, bias, summaryAr = "", summaryEn = "") => {
        setAIZonesState(zones);
        setAIBiasState(bias);
        setAISummaryAr(summaryAr);
        setAISummaryEn(summaryEn);
        setAIBannerVisible(true);
        if (typeof window !== "undefined" && (zones.length > 0 || summaryAr || summaryEn)) {
          try {
            localStorage.setItem(
              "mersadx:lastAI",
              JSON.stringify({ zones, bias, summaryAr, summaryEn })
            );
          } catch {
            // ignore
          }
        }
      },
      setAIAnalysisLoading: setAIAnalysisLoadingState,

      addAlert: (alert) => {
        const id =
          typeof crypto !== "undefined" && crypto.randomUUID
            ? crypto.randomUUID()
            : `alert-${Date.now()}`;
        const alertTf = alert.timeframe ?? timeframe;
        const next: Alert = { ...alert, timeframe: alertTf, id, createdAt: Date.now(), triggered: false };
        setAlerts((prev) => [next, ...prev]);

        const supabase = getSupabaseClient();
        if (supabase && profile) {
          const mapped = conditionToDb(alert.condition, Boolean(alert.repeat));
          void supabase.from("alerts").insert({
            id,
            user_id: profile.id,
            symbol: alert.symbol,
            timeframe: alertTf,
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
          partial.condition !== undefined ||
          partial.value !== undefined ||
          partial.symbol !== undefined ||
          partial.repeat !== undefined;
        const existing = alerts.find((a) => a.id === id);
        const nextTriggered = existing
          ? partial.triggered !== undefined
            ? partial.triggered
            : shouldResetTrigger
              ? false
              : existing.triggered
          : false;
        const nextActive = existing
          ? partial.active !== undefined
            ? partial.active
            : existing.active
          : true;
        const nextStatus = nextTriggered ? "triggered" : nextActive ? "active" : "paused";

        setAlerts((prev) =>
          prev.map((a) => (a.id === id ? { ...a, ...partial, triggered: nextTriggered } : a))
        );
        const supabase = getSupabaseClient();
        if (supabase && profile) {
          const patch: Record<string, any> = {};
          if (partial.symbol !== undefined) patch.symbol = partial.symbol;
          if (partial.value !== undefined) patch.target_value = partial.value;
          if (partial.timeframe !== undefined) patch.timeframe = partial.timeframe;
          if (partial.condition !== undefined || partial.repeat !== undefined) {
            const cond = partial.condition ?? existing?.condition ?? "priceAbove";
            const rep = partial.repeat ?? Boolean(existing?.repeat);
            const mapped = conditionToDb(cond, rep);
            patch.condition_type = mapped.condition_type;
            patch.message = mapped.message;
          }
          if (partial.active !== undefined || partial.triggered !== undefined || shouldResetTrigger) {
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
            if (!a.active || (a.triggered && !a.repeat)) return a;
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
              case "cross": {
                const prevPrice = prevAlertPriceRef.current[a.symbol];
                fired =
                  (prevPrice !== undefined &&
                    ((prevPrice < a.value && t.lastPrice >= a.value) ||
                      (prevPrice > a.value && t.lastPrice <= a.value))) ||
                  t.lastPrice === a.value;
                break;
              }
              case "changeAbove":
                fired = t.priceChangePercent >= a.value;
                break;
              case "changeBelow":
                fired = t.priceChangePercent <= a.value;
                break;
            }
            if (fired && !a.triggered) {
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
            if (!fired && a.triggered && a.repeat) {
              changed = true;
              return { ...a, triggered: false };
            }
            return a;
          });
          return changed ? next : prev;
        });
        for (const [sym, tick] of Object.entries(tickers)) {
          prevAlertPriceRef.current[sym] = tick.lastPrice;
        }
      },
      indicatorsModalOpen,
      setIndicatorsModalOpen: setIndicatorsModalOpenState,
      symbolSearchOpen,
      setSymbolSearchOpen: setSymbolSearchOpenState,
      symbolSearchPrefill,
      setSymbolSearchPrefill,
      authModalOpen,
      setAuthModalOpen: setAuthModalOpenState,
      shortcutsModalOpen,
      setShortcutsModalOpen: setShortcutsModalOpenState,
      scriptEditorOpen,
      setScriptEditorOpen: setScriptEditorOpenState,
      scriptToEdit,
      setScriptToEdit,
      indicatorView,
      setIndicatorView: setIndicatorViewState,
      indicatorSource,
      setIndicatorSource: setIndicatorSourceState,
      indicatorCategory,
      setIndicatorCategory: setIndicatorCategoryState,
      selectedIndicator,
      setSelectedIndicator: setSelectedIndicatorState,
      selectedIndicatorInstanceId,
      setSelectedIndicatorInstanceId,
      connectionStatus,
      setConnectionStatus,
      timeZone,
      setTimeZone: setTimeZoneState,
      workspaceName,
      setWorkspaceName: setWorkspaceNameState,
      paneSymbols,
      setPaneSymbols,
      paneTimeframes,
      setPaneTimeframes,
      syncStatus,
      lastSyncedAt,
      forceCloudSync,

      paperTerminalOpen,
      setPaperTerminalOpen: setPaperTerminalOpenState,
      paperTerminalTab,
      setPaperTerminalTab,
      quickTradeVisible,
      setQuickTradeVisible: setQuickTradeVisibleState,
      paperAccount,
      paperOrders,
      placePaperOrder: ({ symbol: sym, side, orderType, qty, marketPrice, limitPrice, sl, tp, trailingStop, note }) => {
        if (!Number.isFinite(qty) || qty <= 0) return null;
        const cleanSym = sym.trim().toUpperCase();
        const isImmediate = orderType === "market";
        const execPrice = isImmediate ? marketPrice : Number(limitPrice || marketPrice);
        if (!Number.isFinite(execPrice) || execPrice <= 0) return null;
        const slDist = typeof sl === "number" && Number.isFinite(sl) && sl > 0 ? Math.abs(execPrice - sl) : undefined;
        const id = typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `po-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        const nextOrder: PaperOrder = {
          id,
          symbol: cleanSym,
          side,
          orderType,
          qty,
          entryPrice: execPrice,
          limitPrice: isImmediate ? undefined : execPrice,
          sl: typeof sl === "number" && Number.isFinite(sl) && sl > 0 ? sl : undefined,
          tp: typeof tp === "number" && Number.isFinite(tp) && tp > 0 ? tp : undefined,
          trailingStop: Boolean(trailingStop),
          trailingDistance: trailingStop && slDist ? slDist : undefined,
          note: note?.trim() || undefined,
          status: isImmediate ? "open" : "pending",
          createdAt: Date.now(),
        };
        setPaperOrders((prev) => [nextOrder, ...prev]);
        const supabase = getSupabaseClient();
        if (supabase && profile) {
          void supabase.from("paper_orders").insert({
            id,
            user_id: profile.id,
            symbol: cleanSym,
            side,
            order_type: orderType,
            qty,
            entry_price: execPrice,
            limit_price: nextOrder.limitPrice ?? null,
            sl: nextOrder.sl ?? null,
            tp: nextOrder.tp ?? null,
            trailing_stop: Boolean(nextOrder.trailingStop),
            trailing_distance: nextOrder.trailingDistance ?? null,
            note: nextOrder.note ?? null,
            status: nextOrder.status,
          });
        }
        return id;
      },
      updatePaperOrder: (id, patch) => {
        setPaperOrders((prev) =>
          prev.map((o) => {
            if (o.id !== id) return o;
            const nextSl = patch.sl !== undefined ? (patch.sl > 0 ? patch.sl : undefined) : o.sl;
            const nextTp = patch.tp !== undefined ? (patch.tp > 0 ? patch.tp : undefined) : o.tp;
            return {
              ...o,
              ...patch,
              sl: nextSl,
              tp: nextTp,
              trailingDistance:
                o.trailingStop && nextSl ? Math.abs((patch.entryPrice ?? o.entryPrice) - nextSl) : o.trailingDistance,
            };
          })
        );
        const supabase = getSupabaseClient();
        if (supabase && profile) {
          const dbPatch: Record<string, any> = {};
          if (patch.sl !== undefined) dbPatch.sl = patch.sl > 0 ? patch.sl : null;
          if (patch.tp !== undefined) dbPatch.tp = patch.tp > 0 ? patch.tp : null;
          if (patch.entryPrice !== undefined) dbPatch.entry_price = patch.entryPrice;
          if (patch.limitPrice !== undefined) dbPatch.limit_price = patch.limitPrice;
          if (patch.note !== undefined) dbPatch.note = patch.note;
          if (Object.keys(dbPatch).length > 0) {
            void supabase.from("paper_orders").update(dbPatch).eq("id", id).eq("user_id", profile.id);
          }
        }
      },
      closePaperOrder: (id, exitPrice) => {
        if (!Number.isFinite(exitPrice) || exitPrice <= 0) return;
        const target = paperOrders.find((o) => o.id === id && o.status === "open");
        if (!target) return;
        const pnl = (target.side === "buy" ? exitPrice - target.entryPrice : target.entryPrice - exitPrice) * target.qty;
        const slDist = target.sl ? Math.abs(target.entryPrice - target.sl) : 0;
        const rMult = slDist > 0 ? (target.side === "buy" ? exitPrice - target.entryPrice : target.entryPrice - exitPrice) / slDist : undefined;
        const closedAt = Date.now();
        const rRounded = rMult !== undefined ? Number(rMult.toFixed(2)) : undefined;

        setPaperOrders((prev) =>
          prev.map((o) =>
            o.id === id && o.status === "open"
              ? { ...o, status: "closed", exitPrice, realizedPnl: pnl, rMultiple: rRounded, closedAt }
              : o
          )
        );
        const nextBal = Math.max(0, paperAccount.balance + pnl);
        setPaperAccount((prev) => ({ ...prev, balance: Math.max(0, prev.balance + pnl) }));
        const supabase = getSupabaseClient();
        if (supabase && profile) {
          void supabase
            .from("paper_orders")
            .update({
              status: "closed",
              exit_price: exitPrice,
              realized_pnl: pnl,
              r_multiple: rRounded ?? null,
              closed_at: new Date(closedAt).toISOString(),
            })
            .eq("id", id)
            .eq("user_id", profile.id);
          void supabase
            .from("paper_accounts")
            .upsert(
              {
                user_id: profile.id,
                balance: nextBal,
                initial_balance: paperAccount.initialBalance,
                updated_at: new Date().toISOString(),
              },
              { onConflict: "user_id" }
            );
        }
      },
      cancelPaperOrder: (id) => {
        setPaperOrders((prev) =>
          prev.map((o) => (o.id === id && o.status === "pending" ? { ...o, status: "cancelled" } : o))
        );
        const supabase = getSupabaseClient();
        if (supabase && profile) {
          void supabase.from("paper_orders").update({ status: "cancelled" }).eq("id", id).eq("user_id", profile.id);
        }
      },
      resetPaperAccount: (initialBalance = 10000) => {
        const cap = Math.max(100, initialBalance);
        setPaperAccount({ balance: cap, initialBalance: cap });
        setPaperOrders([]);
        const supabase = getSupabaseClient();
        if (supabase && profile) {
          void supabase.from("paper_accounts").upsert({ user_id: profile.id, balance: cap, initial_balance: cap, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
          void supabase.from("paper_orders").delete().eq("user_id", profile.id);
        }
      },
      evaluatePaperTick: (sym, lastPrice, high, low) => {
        const clean = sym.trim().toUpperCase();
        if (!Number.isFinite(lastPrice) || lastPrice <= 0) return;
        const hi = high && Number.isFinite(high) ? Math.max(high, lastPrice) : lastPrice;
        const lo = low && Number.isFinite(low) ? Math.min(low, lastPrice) : lastPrice;
        let balanceDelta = 0;
        let mutated = false;
        setPaperOrders((prev) => {
          const next = prev.map((o) => {
            if (o.symbol !== clean) return o;
            if (o.status === "pending") {
              const trigger = o.limitPrice ?? o.entryPrice;
              const fillHit =
                o.orderType === "limit"
                  ? o.side === "buy" ? lo <= trigger : hi >= trigger
                  : o.side === "buy" ? hi >= trigger : lo <= trigger;
              if (fillHit) {
                mutated = true;
                return { ...o, status: "open" as const, entryPrice: trigger };
              }
              return o;
            }
            if (o.status === "open") {
              let nextSl = o.sl;
              if (o.trailingStop && o.trailingDistance && o.trailingDistance > 0) {
                if (o.side === "buy") {
                  const candidate = lastPrice - o.trailingDistance;
                  if (!nextSl || candidate > nextSl) {
                    nextSl = candidate;
                    mutated = true;
                  }
                } else {
                  const candidate = lastPrice + o.trailingDistance;
                  if (!nextSl || candidate < nextSl) {
                    nextSl = candidate;
                    mutated = true;
                  }
                }
              }
              const slHit = nextSl !== undefined && (o.side === "buy" ? lo <= nextSl : hi >= nextSl);
              const tpHit = o.tp !== undefined && (o.side === "buy" ? hi >= o.tp : lo <= o.tp);
              if (slHit || tpHit) {
                const exitP = slHit ? nextSl! : o.tp!;
                const pnl = (o.side === "buy" ? exitP - o.entryPrice : o.entryPrice - exitP) * o.qty;
                const slDist = o.sl ? Math.abs(o.entryPrice - o.sl) : 0;
                const rMult = slDist > 0 ? (o.side === "buy" ? exitP - o.entryPrice : o.entryPrice - exitP) / slDist : undefined;
                balanceDelta += pnl;
                mutated = true;
                return {
                  ...o,
                  sl: nextSl,
                  status: "closed" as const,
                  exitPrice: exitP,
                  realizedPnl: pnl,
                  rMultiple: rMult !== undefined ? Number(rMult.toFixed(2)) : undefined,
                  closedAt: Date.now(),
                };
              }
              if (nextSl !== o.sl) return { ...o, sl: nextSl };
            }
            return o;
          });
          return mutated ? next : prev;
        });
        if (balanceDelta !== 0) {
          setPaperAccount((prev) => ({ ...prev, balance: Math.max(0, prev.balance + balanceDelta) }));
        }
      },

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
      candleUpColor,
      candleDownColor,
      gridStyle,
      gridOpacity,
      crosshairVisible,
      watermarkVisible,
      countdownVisible,
      prevCloseVisible,
      priceInverted,
      priceAxisPosition,
      scalePriceOnly,
      bidAskVisible,
      volumeOverlay,
      linkPaneTimeframe,
      simpleChartMode,
      pinnedTimeframes,
      drawingRailCollapsed,
      stayInDrawingMode,
      zenMode,
      savedLayouts,
      customScripts,
      drawings,
      drawingsVisible,
      magnetEnabled,
      selectedTool,
      selectedDrawingId,
      replayMode,
      replayVisibleCount,
      replayPlaying,
      replaySpeed,
      replayPickingBar,
      watchlist,
      setWatchlist,
      watchlists,
      activeWatchlistId,
      symbolFlags,
      compareSymbols,
      indicatorsModalOpen,
      indicatorView,
      indicatorSource,
      indicatorCategory,
      selectedIndicator,
      selectedIndicatorInstanceId,
      alerts,
      alertsModalOpen,
      symbolSearchOpen,
      symbolSearchPrefill,
      authModalOpen,
      shortcutsModalOpen,
      scriptEditorOpen,
      scriptToEdit,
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
      aiBannerVisible,
      aiHistory,
      refreshAIHistory,
      undoStack,
      redoStack,
      connectionStatus,
      timeZone,
      workspaceName,
      paneSymbols,
      paneTimeframes,
      syncStatus,
      lastSyncedAt,
      forceCloudSync,
      paperTerminalOpen,
      paperTerminalTab,
      quickTradeVisible,
      paperAccount,
      paperOrders,
      allDrawingsLocked,
      favoriteDrawingTools,
      favoritesBarOpen,
      drawingTemplates,
      selectedDrawingIds,
      drawingGroups,
    ]
  );

  return <ChartContext.Provider value={value}>{children}</ChartContext.Provider>;
};

export const useChartStore = (): ChartState => {
  const ctx = React.useContext(ChartContext);
  if (!ctx) throw new Error("useChartStore must be used within ChartProvider");
  return ctx;
};
