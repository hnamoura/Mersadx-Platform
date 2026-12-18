"use client";

import * as React from "react";
import { INDICATOR_DEFS } from "@/lib/indicators";
import { useUIStore } from "@/lib/stores/ui-store";
import { getApiBaseUrl } from "@/lib/api";
import { isDelayedSymbol, parseSymbolDescriptor, type TickerView } from "@mersadx/shared";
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
import {
  applyPaperSpreadSlippage,
  calcOpenMarginUsed,
  calcPaperLiquidationPrice,
  calcPaperMarginRequired,
  type PaperOrder,
  type PaperOrderSide,
  type PaperOrderType,
  type PaperAccount,
} from "@/lib/paper-trading";
import { LocaleContext } from "@/lib/locale";
import type { EvalResult } from "@/lib/scripting/mersadscript/evaluator";
import { isDrawingVisibleForTimeframe, type FibLevelConfig } from "@/lib/quant-indicators";
import {
  getDefaultLayersForSchool,
  type AIAnalysisPayload,
  type AIHarmonicPattern,
  type AILayerVisibility,
  type AISchool,
  type AIZone,
} from "@/lib/ai/types";
import {
  readStoredMobileMode,
  writeStoredMobileMode,
  resolveDefaultMobileMode,
  MOBILE_BREAKPOINT_PX,
} from "@/lib/mobile-chart-ux";
export type { AISchool, AIZone, AIHarmonicPattern, AIAnalysisPayload, AILayerVisibility };

export type Locale = "ar" | "en";
export type Theme = "dark" | "light";
export type SurfaceStyle = "glass" | "solid" | "oled";
export type UiDensity = "compact" | "comfortable" | "large";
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
export type PaperTerminalTab = "order" | "open" | "pending" | "history" | "stats" | "strategy";
export type ChartThemePreset = "default" | "oled" | "midnight" | "paper";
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
export type PriceScaleMode = "normal" | "percentage" | "logarithm";
export type ConnectionStatus = "live" | "delayed" | "reconnecting";

export const TIER_LIMITS: Record<
  string,
  { indicators: number; splitPanes: number; alerts: number; scripts: number }
> = {
  free: { indicators: 5, splitPanes: 1, alerts: 20, scripts: 2 },
  pro: { indicators: 15, splitPanes: 2, alerts: 200, scripts: 10 },
  premium: { indicators: 30, splitPanes: 8, alerts: 1000, scripts: Infinity },
};

export type IndicatorCategory =
  | "trend"
  | "momentum"
  | "volatility"
  | "volume"
  | "profile"
  | "patterns";

export type IndicatorSource = "built-in" | "my-scripts" | "store";

export type AlertCondition =
  | "priceAbove"
  | "priceBelow"
  | "cross"
  | "changeAbove"
  | "changeBelow"
  | "channelEnter"
  | "channelExit"
  | "drawingTouch"
  | "indicatorCross"
  | "scriptAlert";

export interface Alert {
  id: string;
  symbol: string;
  condition: AlertCondition;
  value: number;
  timeframe?: string;
  repeat?: boolean;
  webhookUrl?: string;
  scriptId?: string;
  drawingId?: string;
  indicatorConfig?: Record<string, any>;
  rulesJson?: {
    mode: "all" | "any";
    rules: Array<{ condition: AlertCondition; value: number }>;
  };
  watchlistWide?: boolean;
  customMessage?: string;
  expiresAt?: number;
  active: boolean;
  triggered: boolean;
  createdAt: number;
}

export interface AlertLogEntry {
  id: string;
  alertId: string | null;
  symbol: string;
  triggerPrice: number | null;
  message: string;
  webhookStatus: number | null;
  deliveryChannel?: "in_app" | "push" | "webhook";
  deliveryStatus?: "delivered" | "pending" | "failed" | "skipped";
  deliveryError?: string | null;
  retryCount?: number;
  triggeredAt: number;
}

export interface PortfolioEntry {
  id: string;
  symbol: string;
  qty: number;
  buyPrice: number;
  boughtAt?: string;
  fee?: number;
  sellPrice?: number;
  closedAt?: string;
  note?: string;
}

export interface IndicatorTemplate {
  id: string;
  name: string;
  items: Array<{
    defId: string;
    visible: boolean;
    panel: "price" | "separate";
    params: Record<string, number | string | boolean>;
    color?: string;
  }>;
}

export type RightRailTabId =
  | "watchlist"
  | "dom"
  | "screener"
  | "qa"
  | "alerts"
  | "ai"
  | "objects"
  | "data"
  | "portfolio"
  | "news"
  | "calendar";

export const DEFAULT_PINNED_RIGHT_RAIL_TABS: RightRailTabId[] = [
  "watchlist",
  "dom",
  "qa",
  "objects",
  "alerts",
];

export interface AppearanceTemplate {
  id: string;
  name: string;
  theme: Theme;
  surfaceStyle: SurfaceStyle;
  chartThemePreset: ChartThemePreset;
  candleUpColor: string | null;
  candleDownColor: string | null;
  glassCandles: boolean;
  gridVisible: boolean;
  gridStyle: "solid" | "dashed";
  gridOpacity: number;
  watermarkVisible: boolean;
  watermarkText: string;
  watermarkOpacity: number;
  watermarkLogo?: string;
  builtIn?: boolean;
}

export const DEFAULT_APPEARANCE_TEMPLATES: AppearanceTemplate[] = [
  {
    id: "tpl-mersadx-glass",
    name: "MersadX Glass",
    theme: "dark",
    surfaceStyle: "glass",
    chartThemePreset: "default",
    candleUpColor: "#22c55e",
    candleDownColor: "#ef4444",
    glassCandles: true,
    gridVisible: true,
    gridStyle: "solid",
    gridOpacity: 0.5,
    watermarkVisible: true,
    watermarkText: "",
    watermarkOpacity: 0.04,
    builtIn: true,
  },
  {
    id: "tpl-classic-flat",
    name: "Classic Flat",
    theme: "dark",
    surfaceStyle: "solid",
    chartThemePreset: "default",
    candleUpColor: "#22c55e",
    candleDownColor: "#ef4444",
    glassCandles: false,
    gridVisible: true,
    gridStyle: "solid",
    gridOpacity: 1,
    watermarkVisible: true,
    watermarkText: "",
    watermarkOpacity: 0.04,
    builtIn: true,
  },
  {
    id: "tpl-oled-pro",
    name: "OLED Pro",
    theme: "dark",
    surfaceStyle: "oled",
    chartThemePreset: "oled",
    candleUpColor: "#10b981",
    candleDownColor: "#f43f5e",
    glassCandles: false,
    gridVisible: true,
    gridStyle: "dashed",
    gridOpacity: 0.5,
    watermarkVisible: true,
    watermarkText: "",
    watermarkOpacity: 0.05,
    builtIn: true,
  },
  {
    id: "tpl-paper-desk",
    name: "Paper Desk",
    theme: "light",
    surfaceStyle: "solid",
    chartThemePreset: "paper",
    candleUpColor: "#15803d",
    candleDownColor: "#b91c1c",
    glassCandles: false,
    gridVisible: true,
    gridStyle: "solid",
    gridOpacity: 0.5,
    watermarkVisible: true,
    watermarkText: "",
    watermarkOpacity: 0.05,
    builtIn: true,
  },
];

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
  kind?: "number" | "bool" | "color" | "options" | "symbol" | "time" | "point";
  options?: string[];
  group?: string;
  pointPrice?: number;
}

export interface CustomChartScript {
  id: string;
  title: string;
  overlay: boolean;
  visible: boolean;
  result: EvalResult;
  source?: string;
  language?: "mersadscript" | "js_wasm";
  scriptId?: string;
  scriptKind?: "indicator" | "strategy" | "expert" | "tool";
  isPrivateRuntime?: boolean;
  otherNeeds?: string[];
  deepBacktest?: boolean;
  barMagnifier?: boolean;
  autoForwardPaper?: boolean;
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
  lineStyle?: "solid" | "dashed" | "dotted";
  fillColor?: string;
  fillOpacity?: number;
  fontSize?: number;
  arrowHead?: "none" | "end" | "both";
  degree?: string;
  showPriceOnYAxis?: boolean;
  showStats?: boolean;
  showMidline?: boolean;
  fibReverse?: boolean;
  fibLogScale?: boolean;
  textVAlign?: "top" | "middle" | "bottom";
  riskPct?: number;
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
  symbol?: string;
  points: Array<{ timestamp: number; value: number; dataIndex?: number }> | number[];
  color: string;
  visible: boolean;
  locked?: boolean;
  label?: string;
  lineWidth?: number;
  lineStyle?: "solid" | "dashed" | "dotted";
  fillColor?: string;
  fillOpacity?: number;
  fontSize?: number;
  arrowHead?: "none" | "end" | "both";
  timeframe?: string;
  visibilityTf?: "all" | "current" | "above" | "below";
  textAlign?: "start" | "center" | "end";
  extendLeft?: boolean;
  extendRight?: boolean;
  degree?: string;
  fibLevels?: FibLevelConfig[];
  groupId?: string;
  vwapSource?: "hlc3" | "close" | "hl2" | "ohlc4";
  vwapBands?: number;
  ghostSeed?: number;
  showPriceOnYAxis?: boolean;
  showStats?: boolean;
  showMidline?: boolean;
  fibReverse?: boolean;
  fibLogScale?: boolean;
  textVAlign?: "top" | "middle" | "bottom";
  riskPct?: number;
  accountSize?: number;
}

export type DrawingDefaultStyle = Partial<
  Pick<
    Drawing,
    | "color"
    | "lineWidth"
    | "lineStyle"
    | "fillColor"
    | "fillOpacity"
    | "fontSize"
    | "arrowHead"
    | "degree"
    | "fibLevels"
    | "showPriceOnYAxis"
    | "showStats"
    | "showMidline"
    | "fibReverse"
    | "fibLogScale"
    | "textVAlign"
    | "riskPct"
  >
>;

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
  | "date-price-range"
  | "bars-pattern"
  | "ghost-feed"
  | "long-short"
  | "anchored-vwap"
  | "fixed-vp"
  | "gann-star"
  | "polyline"
  | "rotated-rect"
  | "pin"
  | "emoji"
  | "table-note"
  | "image-overlay"
  | "eraser"
  | "spotlight"
  | "magnet";

export type MagnetMode = "off" | "weak" | "strong";

export interface HoveredCandleSnapshot {
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  changePct: number;
}

export type SplitView = SplitLayout;

export interface WatchlistItem {
  symbol: string;
  order: number;
}

export interface NamedWatchlist {
  id: string;
  name: string;
  symbols: WatchlistItem[];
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
  visibleTimeRange?: { startTime: number; endTime: number; barCount: number } | null;
  indicators: Array<{
    id: string;
    name: string;
    latest: Record<string, number | undefined>;
    history?: Array<Record<string, number | undefined>>;
  }>;
}

export interface ChartControllerActions {
  zoomIn: () => void;
  zoomOut: () => void;
  scrollLeft: () => void;
  scrollRight: () => void;
  resetView: () => void;
  exportImage: () => void;
  getChartPictureUrl?: () => string | null;
  clearOverlays: () => void;
  scrollToTimestamp?: (timestampMs: number) => void;
  zoomToRangeDays?: (days: number) => void;
  getReplayState?: () => { totalBars: number; currentPrice?: number; currentTimestamp?: number };
  getReplayBars?: () => Array<{ time: number; open: number; high: number; low: number; close: number; volume: number }>;
  jumpToReplayDate?: (timestampMs: number) => void;
  jumpToExtremeReplay?: (kind: "ath" | "crash") => void;
  getSnapshot?: () => ChartSnapshot | null;
  refreshChartData?: () => void;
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
  surfaceStyle: SurfaceStyle;
  setSurfaceStyle: (style: SurfaceStyle) => void;
  uiDensity: UiDensity;
  setUiDensity: (density: UiDensity) => void;
  locale: Locale;
  setLocale: (locale: Locale) => void;
  gridVisible: boolean;
  setGridVisible: (visible: boolean) => void;
  sessionBreaksVisible: boolean;
  setSessionBreaksVisible: (visible: boolean) => void;
  killzonesVisible: boolean;
  setKillzonesVisible: (visible: boolean) => void;
  hoveredCandle: HoveredCandleSnapshot | null;
  setHoveredCandle: (snap: HoveredCandleSnapshot | null) => void;
  priceScaleMode: PriceScaleMode;
  setPriceScaleMode: (mode: PriceScaleMode) => void;
  candleUpColor: string | null;
  candleDownColor: string | null;
  setCandleColors: (up: string | null, down: string | null) => void;
  resetCandleColors: () => void;
  glassCandles: boolean;
  setGlassCandles: (glass: boolean) => void;
  gridStyle: "solid" | "dashed";
  setGridStyle: (style: "solid" | "dashed") => void;
  gridOpacity: number;
  setGridOpacity: (opacity: number) => void;
  crosshairVisible: boolean;
  setCrosshairVisible: (visible: boolean) => void;
  watermarkVisible: boolean;
  setWatermarkVisible: (visible: boolean) => void;
  watermarkText: string;
  setWatermarkText: (text: string) => void;
  watermarkOpacity: number;
  setWatermarkOpacity: (opacity: number) => void;
  watermarkLogo: string;
  setWatermarkLogo: (logo: string) => void;
  countdownVisible: boolean;
  setCountdownVisible: (visible: boolean) => void;
  prevCloseVisible: boolean;
  setPrevCloseVisible: (visible: boolean) => void;
  extendedHoursVisible: boolean;
  setExtendedHoursVisible: (visible: boolean) => void;
  macroEventsVisible: boolean;
  setMacroEventsVisible: (visible: boolean) => void;
  alertLinesVisible: boolean;
  setAlertLinesVisible: (visible: boolean) => void;
  alertSoundEnabled: boolean;
  setAlertSoundEnabled: (enabled: boolean) => void;
  appearanceTemplates: AppearanceTemplate[];
  saveAppearanceTemplate: (name: string) => void;
  applyAppearanceTemplate: (id: string) => void;
  deleteAppearanceTemplate: (id: string) => void;
  pinnedRightRailTabs: RightRailTabId[];
  togglePinnedRightRailTab: (tab: RightRailTabId) => void;
  pipSymbols: string[];
  addPipSymbol: (sym: string) => void;
  removePipSymbol: (sym: string) => void;
  onboardingDismissed: boolean;
  setOnboardingDismissed: (dismissed: boolean) => void;
  onboardingStepsDone: string[];
  markOnboardingStep: (stepId: string) => void;
  priceInverted: boolean;
  setPriceInverted: (inverted: boolean) => void;
  priceToBarLocked: boolean;
  setPriceToBarLocked: (locked: boolean) => void;
  priceAxisPosition: "left" | "right";
  setPriceAxisPosition: (pos: "left" | "right") => void;
  scalePriceOnly: boolean;
  setScalePriceOnly: (only: boolean) => void;
  renkoBoxSize: number;
  setRenkoBoxSize: (size: number) => void;
  chartThemePreset: ChartThemePreset;
  setChartThemePreset: (preset: ChartThemePreset) => void;
  bidAskVisible: boolean;
  setBidAskVisible: (visible: boolean) => void;
  volumeOverlay: boolean;
  setVolumeOverlay: (overlay: boolean) => void;
  linkPaneTimeframe: boolean;
  setLinkPaneTimeframe: (linked: boolean) => void;
  lockTerminalRails: boolean;
  setLockTerminalRails: (locked: boolean) => void;
  simpleChartMode: boolean;
  setSimpleChartMode: (simple: boolean) => void;
  mobileSimpleMode: boolean;
  setMobileSimpleMode: (simple: boolean) => void;
  mobileWatchlistOpen: boolean;
  setMobileWatchlistOpen: (open: boolean) => void;
  mobileDrawSheetOpen: boolean;
  setMobileDrawSheetOpen: (open: boolean) => void;
  mobileDateRangeOpen: boolean;
  setMobileDateRangeOpen: (open: boolean) => void;
  mobileAngleLock: boolean;
  setMobileAngleLock: (locked: boolean) => void;
  pinnedTimeframes: Timeframe[];
  togglePinnedTimeframe: (tf: Timeframe) => void;
  drawingRailCollapsed: boolean;
  setDrawingRailCollapsed: (collapsed: boolean) => void;
  stayInDrawingMode: boolean;
  setStayInDrawingMode: (stay: boolean) => void;
  showDrawingPriceOnYAxis: boolean;
  setShowDrawingPriceOnYAxis: (show: boolean) => void;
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
  reorderIndicator: (fromIndex: number, toIndex: number) => void;
  toggleIndicator: (instanceId: string) => void;
  updateIndicatorParams: (instanceId: string, params: Partial<Record<string, number | string | boolean>>) => void;
  setIndicatorPanel: (instanceId: string, panel: "price" | "separate") => void;
  setIndicatorColor: (instanceId: string, color: string) => void;

  // custom scripts plotted on chart
  customScripts: CustomChartScript[];
  addCustomScriptToChart: (script: Omit<CustomChartScript, "id" | "visible">) => string;
  duplicateCustomScript: (id: string) => string | null;
  removeCustomScriptFromChart: (id: string) => void;
  toggleCustomScript: (id: string) => void;
  updateCustomScriptInputs: (id: string, inputs: Record<string, number | string | boolean>) => void;
  updateCustomScriptResult: (id: string, result: EvalResult, timestamps?: number[]) => void;
  updateCustomScriptSource: (
    id: string,
    patch: Partial<Omit<CustomChartScript, "id">>
  ) => void;
  reorderCustomScripts: (fromIndex: number, toIndex: number) => void;
  toggleCustomScriptOverlay: (id: string) => void;
  toggleScriptAutoPaper: (id: string) => void;
  selectedCustomScriptId: string | null;
  setSelectedCustomScriptId: (id: string | null) => void;
  editingChartScriptId: string | null;
  setEditingChartScriptId: (id: string | null) => void;
  openCustomScriptEditor: (id: string) => void;
  strategyMarkersVisible: boolean;
  setStrategyMarkersVisible: (visible: boolean) => void;
  strategyEquityDocked: boolean;
  setStrategyEquityDocked: (docked: boolean) => void;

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
  updateDrawingTemplate: (id: string, patch: { name?: string; drawing?: Drawing }) => void;
  deleteDrawingTemplate: (id: string) => void;
  defaultDrawingStyles: Partial<Record<DrawingTool, DrawingDefaultStyle>>;
  saveDrawingAsDefault: (drawing: Drawing) => void;
  selectedDrawingIds: string[];
  toggleSelectDrawing: (id: string) => void;
  drawingGroups: DrawingGroup[];
  groupSelectedDrawings: (name: string) => void;
  toggleDrawingGroupVisibility: (groupId: string) => void;
  toggleDrawingGroupLock: (groupId: string) => void;
  renameDrawingGroup: (groupId: string, name: string) => void;
  ungroupDrawingGroup: (groupId: string) => void;
  deleteDrawingGroup: (groupId: string) => void;
  reorderDrawing: (id: string, direction: "up" | "down" | "front" | "back") => void;
  magnetEnabled: boolean;
  setMagnetEnabled: (enabled: boolean) => void;
  magnetMode: MagnetMode;
  setMagnetMode: (mode: MagnetMode) => void;
  cycleMagnetMode: () => void;
  selectedTool: DrawingTool | null;
  setSelectedTool: (tool: DrawingTool | null) => void;
  activeScriptToolId: string | null;
  activeScriptPointKey: string | null;
  setActiveScriptToolId: (id: string | null, pointKey?: string | null) => void;
  selectedDrawingId: string | null;
  setSelectedDrawingId: (id: string | null) => void;
  drawingPropertiesModalOpen: boolean;
  setDrawingPropertiesModalOpen: (open: boolean) => void;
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
  replaySpeed: 1 | 2 | 5 | 10 | 25 | 50 | 100;
  setReplaySpeed: (speed: 1 | 2 | 5 | 10 | 25 | 50 | 100) => void;
  replayCutoffTs: number | null;
  setReplayCutoffTs: (ts: number | null) => void;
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
  authModalMode: "signin" | "signup";
  setAuthModalOpen: (open: boolean, mode?: "signin" | "signup") => void;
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
  alertLogs: AlertLogEntry[];
  alertsModalOpen: boolean;
  setAlertsModalOpen: (open: boolean) => void;
  prefillSymbol: string | null;
  setPrefillSymbol: (symbol: string | null) => void;
  prefillAlertPrice: number | null;
  setPrefillAlertPrice: (price: number | null) => void;
  prefillDrawingId: string | null;
  setPrefillDrawingId: (id: string | null) => void;

  // auth & profile
  profile: Profile | null;
  setProfile: (profile: Profile | null) => void;
  profileModalOpen: boolean;
  setProfileModalOpen: (open: boolean) => void;
  authLoading: boolean;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  limitNotice: string | null;
  clearLimitNotice: () => void;

  // synced indicator templates, notes & portfolio
  indicatorTemplates: IndicatorTemplate[];
  saveIndicatorTemplate: (name: string) => void;
  deleteIndicatorTemplate: (id: string) => void;
  symbolNotes: Record<string, string>;
  setSymbolNote: (symbol: string, note: string) => void;
  portfolioEntries: PortfolioEntry[];
  addPortfolioEntry: (entry: Omit<PortfolioEntry, "id">) => void;
  closePortfolioEntry: (id: string, sellPrice: number, closedAt?: string) => void;
  importPortfolioEntries: (entries: Array<Omit<PortfolioEntry, "id">>) => number;
  removePortfolioEntry: (id: string) => void;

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
  deleteAIHistoryItem: (id: string) => Promise<boolean>;
  setAIAnalysis: (zones: AIZone[], bias: string, summaryAr?: string, summaryEn?: string) => void;
  setAIAnalysisLoading: (loading: boolean) => void;
  aiAnalysis: AIAnalysisPayload | null;
  setAIAnalysisPayload: (payload: AIAnalysisPayload | null) => void;
  aiLayerVisibility: AILayerVisibility;
  setAILayerVisibility: (partial: Partial<AILayerVisibility>) => void;
  selectedAIOverlayId: string | null;
  setSelectedAIOverlayId: (id: string | null) => void;
  aiShowAlternateWave: boolean;
  setAIShowAlternateWave: (show: boolean) => void;
  aiShowAlternateHarmonic: boolean;
  setAIShowAlternateHarmonic: (show: boolean) => void;
  toggleAIZoneVisibility: (zoneId: string) => void;

  addAlert: (alert: Omit<Alert, "id" | "createdAt" | "triggered">) => void;
  removeAlert: (id: string) => void;
  toggleAlert: (id: string) => void;
  updateAlert: (id: string, partial: Partial<Alert>) => void;
  checkAlerts: (
    tickers: Record<string, TickerView>,
    context?: {
      indicatorsBySymbol?: Record<string, ChartSnapshot["indicators"]>;
      scriptAlertsBySymbol?: Record<string, Set<string>>;
    }
  ) => void;
  recordAlertTrigger: (entry: Omit<AlertLogEntry, "id" | "triggeredAt">) => void;
  clearAlertLogs: () => void;

  // connection & sync state
  connectionStatus: ConnectionStatus;
  setConnectionStatus: (status: ConnectionStatus) => void;
  timeZone: TimeZoneOption;
  setTimeZone: (tz: TimeZoneOption) => void;
  workspaceName: string;
  setWorkspaceName: (name: string) => void;
  activePaneIndex: number;
  setActivePaneIndex: (idx: number) => void;
  syncSplitCrosshair: boolean;
  setSyncSplitCrosshair: (sync: boolean) => void;
  syncSplitRange: boolean;
  setSyncSplitRange: (sync: boolean) => void;
  syncSplitDrawings: boolean;
  setSyncSplitDrawings: (sync: boolean) => void;
  syncSplitSymbol: boolean;
  setSyncSplitSymbol: (sync: boolean) => void;
  paneSymbols: string[];
  setPaneSymbols: React.Dispatch<React.SetStateAction<string[]>>;
  paneTimeframes: Timeframe[];
  setPaneTimeframes: React.Dispatch<React.SetStateAction<Timeframe[]>>;
  paneChartTypes: ChartType[];
  setPaneChartTypes: React.Dispatch<React.SetStateAction<ChartType[]>>;
  paneIndicators: ActiveIndicator[][];
  setPaneIndicators: React.Dispatch<React.SetStateAction<ActiveIndicator[][]>>;
  syncStatus: SyncStatus;
  lastSyncedAt: number | null;
  forceCloudSync: () => Promise<void>;
  applyLiveChartSnapshot: (snap: { activeIndicators?: ActiveIndicator[]; drawings?: Drawing[] }) => void;

  // paper trading terminal
  paperTerminalOpen: boolean;
  setPaperTerminalOpen: (open: boolean) => void;
  paperTerminalTab: PaperTerminalTab;
  setPaperTerminalTab: (tab: PaperTerminalTab) => void;
  quickTradeVisible: boolean;
  setQuickTradeVisible: (visible: boolean) => void;
  paperAccount: PaperAccount;
  paperOrders: PaperOrder[];
  paperLeverage: number;
  setPaperLeverage: (lev: number) => void;
  paperCommissionPct: number;
  setPaperCommissionPct: (pct: number) => void;
  paperSpreadBps: number;
  setPaperSpreadBps: (bps: number) => void;
  paperSlippageBps: number;
  setPaperSlippageBps: (bps: number) => void;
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
    setupTag?: string;
    mistakeTag?: string;
    leverage?: number;
    commissionPct?: number;
    spreadBps?: number;
    slippageBps?: number;
  }) => string | null;
  updatePaperOrder: (id: string, patch: Partial<Pick<PaperOrder, "sl" | "tp" | "entryPrice" | "limitPrice" | "note" | "setupTag" | "mistakeTag">>) => void;
  closePaperOrder: (id: string, exitPrice: number) => void;
  partialClosePaperOrder: (id: string, fraction: number, exitPrice: number) => void;
  reversePaperOrder: (id: string, exitPrice: number) => void;
  closeAllPaperOrders: (pricesBySymbol: Record<string, number>) => void;
  cancelPaperOrder: (id: string) => void;
  resetPaperAccount: (initialBalance?: number) => void;
  evaluatePaperTick: (symbol: string, lastPrice: number, high?: number, low?: number) => void;

  // chart instance controller
  chartActionsRef: React.MutableRefObject<ChartControllerActions | null>;
}

const DEFAULT_TIMEFRAME: Timeframe = "1h";
const DEFAULT_SYMBOL = "BTCUSDT";

const ChartContext = React.createContext<ChartState | null>(null);

function serializeDrawingStyles(d: Drawing): Record<string, any> {
  return {
    symbol: d.symbol,
    color: d.color,
    visible: d.visible,
    locked: Boolean(d.locked),
    label: d.label,
    lineWidth: d.lineWidth,
    lineStyle: d.lineStyle,
    fillColor: d.fillColor,
    fillOpacity: d.fillOpacity,
    fontSize: d.fontSize,
    arrowHead: d.arrowHead,
    visibilityTf: d.visibilityTf,
    textAlign: d.textAlign,
    degree: d.degree,
    extendLeft: d.extendLeft,
    extendRight: d.extendRight,
    fibLevels: d.fibLevels,
    groupId: d.groupId,
    vwapSource: d.vwapSource,
    vwapBands: d.vwapBands,
    ghostSeed: d.ghostSeed,
    showPriceOnYAxis: d.showPriceOnYAxis,
    showStats: d.showStats,
    showMidline: d.showMidline,
    fibReverse: d.fibReverse,
    fibLogScale: d.fibLogScale,
    textVAlign: d.textVAlign,
    riskPct: d.riskPct,
    accountSize: d.accountSize,
  };
}

function hydrateDrawingRow(d: any): Drawing {
  const s = d?.styles_json ?? {};
  return {
    id: d.id,
    tool: d.overlay_type as DrawingTool,
    symbol: typeof d?.symbol === "string" ? d.symbol : typeof s?.symbol === "string" ? s.symbol : undefined,
    points: Array.isArray(d.points_json) ? d.points_json : [],
    color: s.color || "#7c3aed",
    visible: s.visible !== false,
    locked: Boolean(s.locked),
    label: typeof s.label === "string" ? s.label : undefined,
    lineWidth: typeof s.lineWidth === "number" ? s.lineWidth : undefined,
    lineStyle:
      s.lineStyle === "dashed" || s.lineStyle === "dotted" || s.lineStyle === "solid"
        ? s.lineStyle
        : undefined,
    fillColor: typeof s.fillColor === "string" ? s.fillColor : undefined,
    fillOpacity: typeof s.fillOpacity === "number" ? s.fillOpacity : undefined,
    fontSize: typeof s.fontSize === "number" ? s.fontSize : undefined,
    arrowHead:
      s.arrowHead === "none" || s.arrowHead === "end" || s.arrowHead === "both"
        ? s.arrowHead
        : undefined,
    timeframe: typeof d.timeframe === "string" ? d.timeframe : undefined,
    visibilityTf:
      s.visibilityTf === "current" ||
      s.visibilityTf === "all" ||
      s.visibilityTf === "above" ||
      s.visibilityTf === "below"
        ? s.visibilityTf
        : undefined,
    textAlign: s.textAlign === "start" || s.textAlign === "center" || s.textAlign === "end" ? s.textAlign : undefined,
    extendLeft: typeof s.extendLeft === "boolean" ? s.extendLeft : undefined,
    extendRight: typeof s.extendRight === "boolean" ? s.extendRight : undefined,
    degree: typeof s.degree === "string" ? s.degree : undefined,
    fibLevels: Array.isArray(s.fibLevels) ? s.fibLevels : undefined,
    groupId: typeof s.groupId === "string" ? s.groupId : undefined,
    vwapSource:
      s.vwapSource === "close" || s.vwapSource === "hl2" || s.vwapSource === "ohlc4" || s.vwapSource === "hlc3"
        ? s.vwapSource
        : undefined,
    vwapBands: typeof s.vwapBands === "number" ? s.vwapBands : undefined,
    ghostSeed: typeof s.ghostSeed === "number" ? s.ghostSeed : undefined,
    showPriceOnYAxis: typeof s.showPriceOnYAxis === "boolean" ? s.showPriceOnYAxis : undefined,
    showStats: typeof s.showStats === "boolean" ? s.showStats : undefined,
    showMidline: typeof s.showMidline === "boolean" ? s.showMidline : undefined,
    fibReverse: typeof s.fibReverse === "boolean" ? s.fibReverse : undefined,
    fibLogScale: typeof s.fibLogScale === "boolean" ? s.fibLogScale : undefined,
    textVAlign:
      s.textVAlign === "top" || s.textVAlign === "middle" || s.textVAlign === "bottom"
        ? s.textVAlign
        : undefined,
    riskPct: typeof s.riskPct === "number" ? s.riskPct : undefined,
    accountSize: typeof s.accountSize === "number" ? s.accountSize : undefined,
  };
}

function hydrateCustomScript(scr: any): CustomChartScript {
  const kind =
    scr?.scriptKind === "indicator" ||
    scr?.scriptKind === "strategy" ||
    scr?.scriptKind === "expert" ||
    scr?.scriptKind === "tool"
      ? scr.scriptKind
      : undefined;
  return {
    id: String(scr?.id || `scr-${Date.now()}`),
    title: String(scr?.title || "Script"),
    overlay: scr?.overlay !== false,
    visible: scr?.visible !== false,
    source: typeof scr?.source === "string" ? scr.source : undefined,
    language: scr?.language === "js_wasm" ? "js_wasm" : "mersadscript",
    scriptId: typeof scr?.scriptId === "string" ? scr.scriptId : undefined,
    scriptKind: kind,
    isPrivateRuntime: typeof scr?.isPrivateRuntime === "boolean" ? scr.isPrivateRuntime : undefined,
    otherNeeds: Array.isArray(scr?.otherNeeds)
      ? scr.otherNeeds.filter((x: unknown): x is string => typeof x === "string" && x.trim().length > 0)
      : undefined,
    deepBacktest: typeof scr?.deepBacktest === "boolean" ? scr.deepBacktest : undefined,
    barMagnifier: typeof scr?.barMagnifier === "boolean" ? scr.barMagnifier : undefined,
    autoForwardPaper: typeof scr?.autoForwardPaper === "boolean" ? scr.autoForwardPaper : undefined,
    inputs: scr?.inputs ?? {},
    inputDefs: Array.isArray(scr?.inputDefs) ? scr.inputDefs : [],
    timestamps: [],
    result: { series: [], markers: [], alerts: [] },
  };
}

function computePaperRMultiple(
  order: Pick<PaperOrder, "entryPrice" | "sl" | "initialSl" | "trailingDistance" | "side">,
  exitPrice: number
): number | undefined {
  const slRef = order.initialSl ?? order.sl;
  const slDist = slRef ? Math.abs(order.entryPrice - slRef) : (order.trailingDistance ?? 0);
  if (!(slDist > 0)) return undefined;
  const rMult = (order.side === "buy" ? exitPrice - order.entryPrice : order.entryPrice - exitPrice) / slDist;
  return Number(rMult.toFixed(2));
}

function syncPaperAccountToSupabase(
  supabase: ReturnType<typeof getSupabaseClient>,
  userId: string | undefined,
  account: PaperAccount
) {
  if (!supabase || !userId) return;
  const fullPayload = {
    user_id: userId,
    balance: account.balance,
    initial_balance: account.initialBalance,
    spread_bps: account.spreadBps ?? 0,
    slippage_bps: account.slippageBps ?? 0,
    commission_pct: account.commissionPct ?? 0,
    leverage: account.leverage ?? 1,
    updated_at: new Date().toISOString(),
  };
  void Promise.resolve(
    supabase.from("paper_accounts").upsert(fullPayload, { onConflict: "user_id" })
  )
    .then((res: any) => {
      if (res?.error) {
        return supabase.from("paper_accounts").upsert(
          {
            user_id: userId,
            balance: account.balance,
            initial_balance: account.initialBalance,
            updated_at: fullPayload.updated_at,
          },
          { onConflict: "user_id" }
        );
      }
    })
    .catch(() => {});
}

function insertPaperOrderToSupabase(
  supabase: ReturnType<typeof getSupabaseClient>,
  userId: string | undefined,
  order: PaperOrder
) {
  if (!supabase || !userId) return;
  const baseRow = {
    id: order.id,
    user_id: userId,
    symbol: order.symbol,
    side: order.side,
    order_type: order.orderType,
    qty: order.qty,
    entry_price: order.entryPrice,
    limit_price: order.limitPrice ?? null,
    sl: order.sl ?? null,
    tp: order.tp ?? null,
    trailing_stop: Boolean(order.trailingStop),
    trailing_distance: order.trailingDistance ?? null,
    note: order.note ?? null,
    status: order.status,
  };
  const extRow = {
    ...baseRow,
    leverage: order.leverage ?? 1,
    commission_paid: order.commissionPaid ?? 0,
    spread_bps: order.spreadBps ?? 0,
    slippage_bps: order.slippageBps ?? 0,
    liquidation_price: order.liquidationPrice ?? null,
    setup_tag: order.setupTag ?? null,
    mistake_tag: order.mistakeTag ?? null,
  };
  void Promise.resolve(supabase.from("paper_orders").insert(extRow))
    .then((res: any) => {
      if (res?.error) {
        return supabase.from("paper_orders").insert(baseRow);
      }
    })
    .catch(() => {});
}

function conditionToDb(
  c: AlertCondition,
  repeat = false
): { condition_type: string; message: string; repeat: boolean } {
  switch (c) {
    case "priceAbove":
      return { condition_type: "price_above", message: "priceAbove", repeat };
    case "priceBelow":
      return { condition_type: "price_below", message: "priceBelow", repeat };
    case "cross":
      return { condition_type: "cross_up", message: "cross", repeat };
    case "changeAbove":
      return { condition_type: "change_above", message: "changeAbove", repeat };
    case "changeBelow":
      return { condition_type: "change_below", message: "changeBelow", repeat };
    case "channelEnter":
      return { condition_type: "channel_enter", message: "channelEnter", repeat };
    case "channelExit":
      return { condition_type: "channel_exit", message: "channelExit", repeat };
    case "drawingTouch":
      return { condition_type: "drawing_touch", message: "drawingTouch", repeat };
    case "indicatorCross":
      return { condition_type: "indicator_cross", message: "indicatorCross", repeat };
    case "scriptAlert":
      return { condition_type: "script_alert", message: "scriptAlert", repeat };
  }
}

function conditionFromDb(conditionType: string, message?: string | null): AlertCondition {
  const base = (message ?? "").split(":")[0];
  if (base === "cross") return "cross";
  if (conditionType === "drawing_touch" || base === "drawingTouch") return "drawingTouch";
  if (conditionType === "channel_enter" || base === "channelEnter") return "channelEnter";
  if (conditionType === "channel_exit" || base === "channelExit") return "channelExit";
  if (conditionType === "indicator_cross" || base === "indicatorCross") return "indicatorCross";
  if (conditionType === "script_alert" || base === "scriptAlert") return "scriptAlert";
  if (conditionType === "change_above" || base === "changeAbove") return "changeAbove";
  if (conditionType === "change_below" || base === "changeBelow") return "changeBelow";
  if (conditionType === "cross_up" || conditionType === "cross_down") return "cross";
  if (conditionType === "price_below" || base === "priceBelow") return "priceBelow";
  return "priceAbove";
}

function computeWilderRsiLastTwo(closes: number[], period = 14): [number, number] | null {
  const n = Math.max(2, Math.min(100, Math.round(period)));
  if (closes.length <= n + 1) return null;
  let ag = 0;
  let al = 0;
  for (let i = 1; i <= n; i++) {
    const d = closes[i] - closes[i - 1];
    ag += (d > 0 ? d : 0) / n;
    al += (d < 0 ? -d : 0) / n;
  }
  let prevRsi = al === 0 ? 100 : 100 - 100 / (1 + ag / al);
  let curRsi = prevRsi;
  for (let i = n + 1; i < closes.length; i++) {
    prevRsi = curRsi;
    const d = closes[i] - closes[i - 1];
    ag = (ag * (n - 1) + (d > 0 ? d : 0)) / n;
    al = (al * (n - 1) + (d < 0 ? -d : 0)) / n;
    curRsi = al === 0 ? 100 : 100 - 100 / (1 + ag / al);
  }
  return [prevRsi, curRsi];
}

function computeMaLastTwo(closes: number[], kind: "SMA" | "EMA", period = 20): [number, number] | null {
  const n = Math.max(2, Math.min(250, Math.round(period)));
  if (closes.length < n + 1) return null;
  if (kind === "SMA") {
    const curSlice = closes.slice(-n);
    const prevSlice = closes.slice(-n - 1, -1);
    return [
      prevSlice.reduce((s, v) => s + v, 0) / n,
      curSlice.reduce((s, v) => s + v, 0) / n,
    ];
  }
  const k = 2 / (n + 1);
  let ema = closes[0];
  let prev = ema;
  for (let i = 1; i < closes.length; i++) {
    prev = ema;
    ema = closes[i] * k + ema * (1 - k);
  }
  return [prev, ema];
}

export const ChartProvider = ({ children }: { children: React.ReactNode }) => {
  const localeCtx = React.useContext(LocaleContext);

  const [symbol, setSymbolState] = React.useState(DEFAULT_SYMBOL);
  const [timeframe, setTimeframeState] = React.useState<Timeframe>(DEFAULT_TIMEFRAME);
  const [chartType, setChartTypeState] = React.useState<ChartType>("candles");
  const [splitLayout, setSplitLayoutState] = React.useState<SplitLayout>("1x1");
  const [theme, setThemeState] = React.useState<Theme>("dark");
  const [surfaceStyle, setSurfaceStyleState] = React.useState<SurfaceStyle>("glass");
  const [uiDensity, setUiDensityState] = React.useState<UiDensity>("comfortable");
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
  const [sessionBreaksVisible, setSessionBreaksVisible] = React.useState(false);
  const [killzonesVisible, setKillzonesVisible] = React.useState(false);
  const [hoveredCandle, setHoveredCandle] = React.useState<HoveredCandleSnapshot | null>(null);
  const [priceScaleMode, setPriceScaleMode] = React.useState<PriceScaleMode>("normal");
  const [candleUpColor, setCandleUpColor] = React.useState<string | null>(null);
  const [candleDownColor, setCandleDownColor] = React.useState<string | null>(null);
  const [glassCandles, setGlassCandles] = React.useState(false);
  const [gridStyle, setGridStyle] = React.useState<"solid" | "dashed">("solid");
  const [gridOpacity, setGridOpacity] = React.useState<number>(1);
  const [crosshairVisible, setCrosshairVisible] = React.useState(true);
  const [watermarkVisible, setWatermarkVisible] = React.useState(true);
  const [watermarkText, setWatermarkText] = React.useState("");
  const [watermarkOpacity, setWatermarkOpacity] = React.useState<number>(0.04);
  const [watermarkLogo, setWatermarkLogo] = React.useState("");
  const [countdownVisible, setCountdownVisible] = React.useState(true);
  const [prevCloseVisible, setPrevCloseVisible] = React.useState(true);
  const [extendedHoursVisible, setExtendedHoursVisible] = React.useState(false);
  const [macroEventsVisible, setMacroEventsVisible] = React.useState(true);
  const [alertLinesVisible, setAlertLinesVisible] = React.useState(true);
  const [alertSoundEnabled, setAlertSoundEnabled] = React.useState(true);
  const [appearanceTemplates, setAppearanceTemplates] = React.useState<AppearanceTemplate[]>(DEFAULT_APPEARANCE_TEMPLATES);
  const [pinnedRightRailTabs, setPinnedRightRailTabs] = React.useState<RightRailTabId[]>(DEFAULT_PINNED_RIGHT_RAIL_TABS);
  const [pipSymbols, setPipSymbols] = React.useState<string[]>([DEFAULT_SYMBOL]);
  const [onboardingDismissed, setOnboardingDismissed] = React.useState(false);
  const [onboardingStepsDone, setOnboardingStepsDone] = React.useState<string[]>([]);
  const [priceInverted, setPriceInverted] = React.useState(false);
  const [priceToBarLocked, setPriceToBarLocked] = React.useState(false);
  const [priceAxisPosition, setPriceAxisPosition] = React.useState<"left" | "right">("right");
  const [scalePriceOnly, setScalePriceOnly] = React.useState(false);
  const [renkoBoxSize, setRenkoBoxSize] = React.useState<number>(0);
  const [chartThemePreset, setChartThemePreset] = React.useState<ChartThemePreset>("default");
  const [bidAskVisible, setBidAskVisible] = React.useState(false);
  const [volumeOverlay, setVolumeOverlay] = React.useState(true);
  const [linkPaneTimeframe, setLinkPaneTimeframe] = React.useState(true);
  const [lockTerminalRails, setLockTerminalRails] = React.useState(true);
  const [simpleChartMode, setSimpleChartMode] = React.useState(false);
  const [mobileSimpleMode, setMobileSimpleModeState] = React.useState(true);
  const mobileWatchlistOpen = useUIStore((s) => s.mobileWatchlistOpen);
  const setMobileWatchlistOpen = useUIStore((s) => s.setMobileWatchlistOpen);
  const mobileDrawSheetOpen = useUIStore((s) => s.mobileDrawSheetOpen);
  const setMobileDrawSheetOpen = useUIStore((s) => s.setMobileDrawSheetOpen);
  const mobileDateRangeOpen = useUIStore((s) => s.mobileDateRangeOpen);
  const setMobileDateRangeOpen = useUIStore((s) => s.setMobileDateRangeOpen);
  const [mobileAngleLock, setMobileAngleLock] = React.useState(false);
  const [pinnedTimeframes, setPinnedTimeframes] = React.useState<Timeframe[]>(["15m", "1h", "4h"]);
  const [drawingRailCollapsed, setDrawingRailCollapsed] = React.useState(false);
  const [stayInDrawingMode, setStayInDrawingMode] = React.useState(false);
  const [showDrawingPriceOnYAxis, setShowDrawingPriceOnYAxis] = React.useState(true);
  const [zenMode, setZenMode] = React.useState(false);
  const [savedLayouts, setSavedLayouts] = React.useState<WorkspaceLayout[]>([]);
  const prevAlertPriceRef = React.useRef<Record<string, number>>({});
  const [customScripts, setCustomScripts] = React.useState<CustomChartScript[]>([]);
  const customScriptsRef = React.useRef<CustomChartScript[]>([]);
  customScriptsRef.current = customScripts;
  const [strategyMarkersVisible, setStrategyMarkersVisible] = React.useState(true);
  const [strategyEquityDocked, setStrategyEquityDocked] = React.useState(false);
  const [symbolFlags, setSymbolFlags] = React.useState<Record<string, string>>({});
  const [localHydrated, setLocalHydrated] = React.useState(false);
  const sessionHydratedRef = React.useRef(false);

  // drawings
  const [drawings, setDrawings] = React.useState<Drawing[]>([]);
  const drawingsRef = React.useRef<Drawing[]>([]);
  drawingsRef.current = drawings;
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
  const [defaultDrawingStyles, setDefaultDrawingStyles] = React.useState<
    Partial<Record<DrawingTool, DrawingDefaultStyle>>
  >({});
  const [selectedDrawingIds, setSelectedDrawingIds] = React.useState<string[]>([]);
  const [drawingGroups, setDrawingGroups] = React.useState<DrawingGroup[]>([]);
  const [magnetMode, setMagnetMode] = React.useState<MagnetMode>("off");
  const magnetEnabled = magnetMode !== "off";
  const setMagnetEnabled = React.useCallback((enabled: boolean) => {
    setMagnetMode(enabled ? "weak" : "off");
  }, []);
  const cycleMagnetMode = React.useCallback(() => {
    setMagnetMode((prev) => (prev === "off" ? "weak" : prev === "weak" ? "strong" : "off"));
  }, []);
  const [undoStack, setUndoStack] = React.useState<Drawing[][]>([]);
  const [redoStack, setRedoStack] = React.useState<Drawing[][]>([]);
  const [selectedTool, setSelectedToolState] = React.useState<DrawingTool | null>(null);
  const [activeScriptToolId, setActiveScriptToolIdState] = React.useState<string | null>(null);
  const [activeScriptPointKey, setActiveScriptPointKeyState] = React.useState<string | null>(null);
  const [selectedDrawingId, setSelectedDrawingId] = React.useState<string | null>(null);
  const drawingPropertiesModalOpen = useUIStore((s) => s.drawingPropertiesModalOpen);
  const setDrawingPropertiesModalOpen = useUIStore((s) => s.setDrawingPropertiesModalOpen);

  // replay mode
  const [replayMode, setReplayMode] = React.useState(false);
  const [replayVisibleCount, setReplayVisibleCount] = React.useState(50);
  const [replayPlaying, setReplayPlaying] = React.useState(false);
  const [replaySpeed, setReplaySpeed] = React.useState<1 | 2 | 5 | 10 | 25 | 50 | 100>(1);
  const [replayCutoffTs, setReplayCutoffTs] = React.useState<number | null>(null);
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
  const [alertLogs, setAlertLogs] = React.useState<AlertLogEntry[]>([]);
  const alertsModalOpen = useUIStore((s) => s.alertsModalOpen);
  const setAlertsModalOpenState = useUIStore((s) => s.setAlertsModalOpen);
  const [prefillSymbol, setPrefillSymbolState] = React.useState<string | null>(null);
  const [prefillAlertPrice, setPrefillAlertPrice] = React.useState<number | null>(null);
  const [prefillDrawingId, setPrefillDrawingId] = React.useState<string | null>(null);

  // auth & cloud workspace
  const [profile, setProfileState] = React.useState<Profile | null>(null);
  const profileModalOpen = useUIStore((s) => s.profileModalOpen);
  const setProfileModalOpen = useUIStore((s) => s.setProfileModalOpen);
  const [limitNotice, setLimitNotice] = React.useState<string | null>(null);
  const [authLoading, setAuthLoading] = React.useState<boolean>(() => isSupabaseConfigured());
  const workspaceIdRef = React.useRef<string | null>(null);
  const cloudHydratedRef = React.useRef(false);
  const lastHydratedUserIdRef = React.useRef<string | null>(null);
  const suppressAccountPersistRef = React.useRef(false);
  const [persistResetTick, setPersistResetTick] = React.useState(0);

  // cloud-synced templates, notes & portfolio
  const [indicatorTemplates, setIndicatorTemplates] = React.useState<IndicatorTemplate[]>([]);
  const [symbolNotes, setSymbolNotesState] = React.useState<Record<string, string>>({});
  const [portfolioEntries, setPortfolioEntries] = React.useState<PortfolioEntry[]>([]);
  const [replayProgressMap, setReplayProgressMap] = React.useState<
    Record<string, { count: number; updatedAt: number }>
  >({});

  // AI analysis
  const [aiZones, setAIZonesState] = React.useState<AIZone[]>([]);
  const [aiBias, setAIBiasState] = React.useState<string>("neutral");
  const [aiSummaryAr, setAISummaryAr] = React.useState("");
  const [aiSummaryEn, setAISummaryEn] = React.useState("");
  const [aiSchool, setAISchoolState] = React.useState<AISchool>("confluence");
  const setAISchool = React.useCallback((next: AISchool) => {
    setAISchoolState(next);
    setAILayerVisibilityState(getDefaultLayersForSchool(next));
  }, []);
  const [aiAnalysisLoading, setAIAnalysisLoadingState] = React.useState(false);
  const [aiBannerVisible, setAIBannerVisible] = React.useState(true);
  const [aiHistory, setAIHistory] = React.useState<AIAnalysis[]>([]);
  const [aiAnalysis, setAIAnalysisState] = React.useState<AIAnalysisPayload | null>(null);
  const [aiLayerVisibility, setAILayerVisibilityState] = React.useState<AILayerVisibility>(() => getDefaultLayersForSchool("confluence"));
  const [selectedAIOverlayId, setSelectedAIOverlayId] = React.useState<string | null>(null);
  const [aiShowAlternateWave, setAIShowAlternateWave] = React.useState(false);
  const [aiShowAlternateHarmonic, setAIShowAlternateHarmonic] = React.useState(false);
  const [connectionStatus, setConnectionStatus] = React.useState<ConnectionStatus>("live");
  const [timeZone, setTimeZoneState] = React.useState<TimeZoneOption>("UTC");
  const [activePaneIndex, setActivePaneIndex] = React.useState(0);
  const [syncSplitCrosshair, setSyncSplitCrosshair] = React.useState(true);
  const [syncSplitRange, setSyncSplitRange] = React.useState(true);
  const [syncSplitDrawings, setSyncSplitDrawings] = React.useState(false);
  const [syncSplitSymbol, setSyncSplitSymbol] = React.useState(false);
  const [workspaceName, setWorkspaceNameState] = React.useState("تحليلي الرئيسي");
  const [paneSymbols, setPaneSymbols] = React.useState<string[]>([
    "BTCUSDT",
    "ETHUSDT",
    "SOLUSDT",
    "BNBUSDT",
    "XRPUSDT",
    "ADAUSDT",
    "DOGEUSDT",
    "AVAXUSDT",
  ]);
  const [paneTimeframes, setPaneTimeframes] = React.useState<Timeframe[]>([
    "1h",
    "1h",
    "1h",
    "1h",
    "1h",
    "1h",
    "1h",
    "1h",
  ]);
  const [paneChartTypes, setPaneChartTypes] = React.useState<ChartType[]>([
    "candles",
    "candles",
    "candles",
    "candles",
    "candles",
    "candles",
    "candles",
    "candles",
  ]);
  const [paneIndicators, setPaneIndicators] = React.useState<ActiveIndicator[][]>([
    [],
    [],
    [],
    [],
    [],
    [],
    [],
    [],
  ]);
  const [syncStatus, setSyncStatus] = React.useState<SyncStatus>("idle");
  const [lastSyncedAt, setLastSyncedAt] = React.useState<number | null>(null);

  // paper trading
  const [paperTerminalOpen, setPaperTerminalOpenState] = React.useState(false);
  const [paperTerminalTab, setPaperTerminalTab] = React.useState<PaperTerminalTab>("order");
  const [quickTradeVisible, setQuickTradeVisibleState] = React.useState(false);
  const [paperAccount, setPaperAccount] = React.useState<PaperAccount>({
    balance: 10000,
    initialBalance: 10000,
  });
  const [paperOrders, setPaperOrders] = React.useState<PaperOrder[]>([]);
  const [paperLeverage, setPaperLeverageState] = React.useState<number>(1);
  const [paperCommissionPct, setPaperCommissionPctState] = React.useState<number>(0);
  const [paperSpreadBps, setPaperSpreadBpsState] = React.useState<number>(0);
  const [paperSlippageBps, setPaperSlippageBpsState] = React.useState<number>(0);
  const paperLeverageRef = React.useRef<number>(1);
  const paperCommissionPctRef = React.useRef<number>(0);
  const paperSpreadBpsRef = React.useRef<number>(0);
  const paperSlippageBpsRef = React.useRef<number>(0);
  const setPaperLeverage = React.useCallback((lev: number) => {
    const clean = Math.max(1, Math.min(20, Math.round(lev)));
    paperLeverageRef.current = clean;
    setPaperLeverageState(clean);
    const nextAcct = { ...paperAccountRef.current, leverage: clean };
    paperAccountRef.current = nextAcct;
    setPaperAccount(nextAcct);
    syncPaperAccountToSupabase(getSupabaseClient(), profile?.id, nextAcct);
  }, [profile?.id]);
  const setPaperCommissionPct = React.useCallback((pct: number) => {
    const clean = Math.max(0, Math.min(0.5, Number(pct)));
    paperCommissionPctRef.current = Number.isFinite(clean) ? clean : 0;
    setPaperCommissionPctState(paperCommissionPctRef.current);
    const nextAcct = { ...paperAccountRef.current, commissionPct: paperCommissionPctRef.current };
    paperAccountRef.current = nextAcct;
    setPaperAccount(nextAcct);
    syncPaperAccountToSupabase(getSupabaseClient(), profile?.id, nextAcct);
  }, [profile?.id]);
  const setPaperSpreadBps = React.useCallback((bps: number) => {
    const clean = Math.max(0, Math.min(100, Number(bps)));
    paperSpreadBpsRef.current = Number.isFinite(clean) ? clean : 0;
    setPaperSpreadBpsState(paperSpreadBpsRef.current);
    const nextAcct = { ...paperAccountRef.current, spreadBps: paperSpreadBpsRef.current };
    paperAccountRef.current = nextAcct;
    setPaperAccount(nextAcct);
    syncPaperAccountToSupabase(getSupabaseClient(), profile?.id, nextAcct);
  }, [profile?.id]);
  const setPaperSlippageBps = React.useCallback((bps: number) => {
    const clean = Math.max(0, Math.min(100, Number(bps)));
    paperSlippageBpsRef.current = Number.isFinite(clean) ? clean : 0;
    setPaperSlippageBpsState(paperSlippageBpsRef.current);
    const nextAcct = { ...paperAccountRef.current, slippageBps: paperSlippageBpsRef.current };
    paperAccountRef.current = nextAcct;
    setPaperAccount(nextAcct);
    syncPaperAccountToSupabase(getSupabaseClient(), profile?.id, nextAcct);
  }, [profile?.id]);
  const paperAccountRef = React.useRef<PaperAccount>(paperAccount);
  paperAccountRef.current = paperAccount;
  const paperOrdersRef = React.useRef<PaperOrder[]>(paperOrders);
  paperOrdersRef.current = paperOrders;
  paperLeverageRef.current = paperLeverage;
  paperCommissionPctRef.current = paperCommissionPct;
  paperSpreadBpsRef.current = paperSpreadBps;
  paperSlippageBpsRef.current = paperSlippageBps;
  const paperHydratedRef = React.useRef(false);

  // modals (backed by Zustand useUIStore slice)
  const indicatorsModalOpen = useUIStore((s) => s.indicatorsModalOpen);
  const setIndicatorsModalOpenState = useUIStore((s) => s.setIndicatorsModalOpen);
  const symbolSearchOpen = useUIStore((s) => s.symbolSearchOpen);
  const setSymbolSearchOpenState = useUIStore((s) => s.setSymbolSearchOpen);
  const symbolSearchPrefill = useUIStore((s) => s.symbolSearchPrefill);
  const setSymbolSearchPrefill = useUIStore((s) => s.setSymbolSearchPrefill);
  const authModalOpen = useUIStore((s) => s.authModalOpen);
  const authModalMode = useUIStore((s) => s.authModalMode);
  const setAuthModalOpen = useUIStore((s) => s.setAuthModalOpen);
  const shortcutsModalOpen = useUIStore((s) => s.shortcutsModalOpen);
  const setShortcutsModalOpenState = useUIStore((s) => s.setShortcutsModalOpen);
  const scriptEditorOpen = useUIStore((s) => s.scriptEditorOpen);
  const setScriptEditorOpenState = useUIStore((s) => s.setScriptEditorOpen);
  const [scriptToEdit, setScriptToEdit] = React.useState<Script | null>(null);
  const [selectedCustomScriptId, setSelectedCustomScriptId] = React.useState<string | null>(null);
  const [editingChartScriptId, setEditingChartScriptId] = React.useState<string | null>(null);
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
      const rawScoped = localStorage.getItem("mersadx:drawings:BTCUSDT:1h") ?? localStorage.getItem("mersadx:drawings");
      const rawShared = localStorage.getItem("mersadx:drawings:BTCUSDT:all");
      const listScoped: Drawing[] = rawScoped ? JSON.parse(rawScoped) : [];
      const listShared: Drawing[] = rawShared ? JSON.parse(rawShared) : [];
      const byId = new Map<string, Drawing>();
      for (const d of [...listShared, ...listScoped]) {
        if (d?.id) byId.set(d.id, d);
      }
      if (byId.size > 0) setDrawings(Array.from(byId.values()));
    } catch {
      // ignore
    }
    try {
      const savedDensity = localStorage.getItem("mersadx:ui-density");
      if (savedDensity === "compact" || savedDensity === "comfortable" || savedDensity === "large") {
        setUiDensityState(savedDensity);
        document.documentElement.setAttribute("data-ui-density", savedDensity);
      }
      const savedSurface = localStorage.getItem("mersadx:surface-style");
      if (savedSurface === "glass" || savedSurface === "solid" || savedSurface === "oled") {
        setSurfaceStyleState(savedSurface);
        document.documentElement.setAttribute("data-surface-style", savedSurface);
      }
    } catch {
      // ignore
    }
    try {
      const raw = localStorage.getItem("mersadx:prefs");
      if (raw) {
        const p = JSON.parse(raw);
        if (p.uiDensity === "compact" || p.uiDensity === "comfortable" || p.uiDensity === "large") {
          setUiDensityState(p.uiDensity);
          document.documentElement.setAttribute("data-ui-density", p.uiDensity);
        }
        if (
          !localStorage.getItem("mersadx:surface-style") &&
          (p.surfaceStyle === "glass" || p.surfaceStyle === "solid" || p.surfaceStyle === "oled")
        ) {
          setSurfaceStyleState(p.surfaceStyle);
          document.documentElement.setAttribute("data-surface-style", p.surfaceStyle);
        }
        if (typeof p.gridVisible === "boolean") setGridVisible(p.gridVisible);
        if (typeof p.sessionBreaksVisible === "boolean") setSessionBreaksVisible(p.sessionBreaksVisible);
        if (typeof p.killzonesVisible === "boolean") setKillzonesVisible(p.killzonesVisible);
        if (typeof p.paperLeverage === "number" && p.paperLeverage >= 1 && p.paperLeverage <= 20) {
          setPaperLeverageState(Math.round(p.paperLeverage));
        }
        if (typeof p.paperCommissionPct === "number" && p.paperCommissionPct >= 0 && p.paperCommissionPct <= 0.5) {
          setPaperCommissionPctState(p.paperCommissionPct);
        }
        if (typeof p.paperSpreadBps === "number" && p.paperSpreadBps >= 0 && p.paperSpreadBps <= 100) {
          setPaperSpreadBpsState(p.paperSpreadBps);
        }
        if (typeof p.paperSlippageBps === "number" && p.paperSlippageBps >= 0 && p.paperSlippageBps <= 100) {
          setPaperSlippageBpsState(p.paperSlippageBps);
        }
        if (typeof p.legendVisible === "boolean") setLegendVisible(p.legendVisible);
        if (p.priceScaleMode === "normal" || p.priceScaleMode === "percentage" || p.priceScaleMode === "logarithm") {
          setPriceScaleMode(p.priceScaleMode);
        }
        if (p.replaySpeed === 1 || p.replaySpeed === 2 || p.replaySpeed === 5 || p.replaySpeed === 10 || p.replaySpeed === 25 || p.replaySpeed === 50 || p.replaySpeed === 100) {
          setReplaySpeed(p.replaySpeed);
        }
        if (typeof p.candleUpColor === "string") setCandleUpColor(p.candleUpColor);
        if (typeof p.candleDownColor === "string") setCandleDownColor(p.candleDownColor);
        if (typeof p.glassCandles === "boolean") setGlassCandles(p.glassCandles);
        if (p.gridStyle === "solid" || p.gridStyle === "dashed") setGridStyle(p.gridStyle);
        if (typeof p.gridOpacity === "number" && p.gridOpacity >= 0.1 && p.gridOpacity <= 1) {
          setGridOpacity(p.gridOpacity);
        }
        if (typeof p.crosshairVisible === "boolean") setCrosshairVisible(p.crosshairVisible);
        if (typeof p.watermarkVisible === "boolean") setWatermarkVisible(p.watermarkVisible);
        if (typeof p.watermarkText === "string") setWatermarkText(p.watermarkText);
        if (typeof p.watermarkOpacity === "number" && p.watermarkOpacity >= 0.01 && p.watermarkOpacity <= 0.25) {
          setWatermarkOpacity(p.watermarkOpacity);
        }
        if (typeof p.watermarkLogo === "string") setWatermarkLogo(p.watermarkLogo);
        if (typeof p.countdownVisible === "boolean") setCountdownVisible(p.countdownVisible);
        if (typeof p.prevCloseVisible === "boolean") setPrevCloseVisible(p.prevCloseVisible);
        if (typeof p.extendedHoursVisible === "boolean") setExtendedHoursVisible(p.extendedHoursVisible);
        if (typeof p.macroEventsVisible === "boolean") setMacroEventsVisible(p.macroEventsVisible);
        if (typeof p.alertLinesVisible === "boolean") setAlertLinesVisible(p.alertLinesVisible);
        if (typeof p.alertSoundEnabled === "boolean") setAlertSoundEnabled(p.alertSoundEnabled);
        if (Array.isArray(p.pinnedRightRailTabs) && p.pinnedRightRailTabs.length > 0) {
          setPinnedRightRailTabs(p.pinnedRightRailTabs.slice(0, 8));
        }
        if (Array.isArray(p.pipSymbols) && p.pipSymbols.length > 0) {
          setPipSymbols(p.pipSymbols.slice(0, 5));
        }
        if (typeof p.priceInverted === "boolean") setPriceInverted(p.priceInverted);
        if (typeof p.priceToBarLocked === "boolean") setPriceToBarLocked(p.priceToBarLocked);
        if (p.priceAxisPosition === "left" || p.priceAxisPosition === "right") setPriceAxisPosition(p.priceAxisPosition);
        if (typeof p.scalePriceOnly === "boolean") setScalePriceOnly(p.scalePriceOnly);
        if (typeof p.renkoBoxSize === "number" && p.renkoBoxSize >= 0) setRenkoBoxSize(p.renkoBoxSize);
        if (
          p.chartThemePreset === "default" ||
          p.chartThemePreset === "oled" ||
          p.chartThemePreset === "midnight" ||
          p.chartThemePreset === "paper"
        ) {
          setChartThemePreset(p.chartThemePreset);
        }
        if (typeof p.bidAskVisible === "boolean") setBidAskVisible(p.bidAskVisible);
        if (typeof p.volumeOverlay === "boolean") setVolumeOverlay(p.volumeOverlay);
        if (typeof p.linkPaneTimeframe === "boolean") setLinkPaneTimeframe(p.linkPaneTimeframe);
        if (typeof p.lockTerminalRails === "boolean") setLockTerminalRails(p.lockTerminalRails);
        if (typeof p.simpleChartMode === "boolean") setSimpleChartMode(p.simpleChartMode);
        if (typeof p.pinnedTimeframes !== "undefined" && Array.isArray(p.pinnedTimeframes)) {
          setPinnedTimeframes(p.pinnedTimeframes.slice(0, 3));
        }
        if (typeof p.drawingRailCollapsed === "boolean") {
          setDrawingRailCollapsed(p.drawingRailCollapsed);
        } else if (typeof window !== "undefined" && window.innerWidth < MOBILE_BREAKPOINT_PX) {
          setDrawingRailCollapsed(true);
        }
        if (typeof p.stayInDrawingMode === "boolean") setStayInDrawingMode(p.stayInDrawingMode);
        if (typeof p.showDrawingPriceOnYAxis === "boolean") setShowDrawingPriceOnYAxis(p.showDrawingPriceOnYAxis);
        if (typeof p.timeZone === "string") setTimeZoneState(p.timeZone as TimeZoneOption);
        if (typeof p.quickTradeVisible === "boolean") setQuickTradeVisibleState(p.quickTradeVisible);
        if (typeof p.paperTerminalOpen === "boolean") setPaperTerminalOpenState(p.paperTerminalOpen);
        if (typeof p.favoritesBarOpen === "boolean") setFavoritesBarOpen(p.favoritesBarOpen);
        if (typeof p.allDrawingsLocked === "boolean") setAllDrawingsLocked(p.allDrawingsLocked);
        if (Array.isArray(p.drawingGroups)) setDrawingGroups(p.drawingGroups);
      }
    } catch {
      // ignore
    }
    try {
      const vw = typeof window !== "undefined" ? window.innerWidth : 1024;
      const storedMobileMode = readStoredMobileMode();
      const resolvedMobile = resolveDefaultMobileMode(vw, storedMobileMode);
      setMobileSimpleModeState(resolvedMobile === "simple");
      if (vw < MOBILE_BREAKPOINT_PX && !localStorage.getItem("mersadx:preferences")) {
        setDrawingRailCollapsed(true);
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
      const rawDef = localStorage.getItem("mersadx:drawDefaults");
      if (rawDef) {
        const parsedDef = JSON.parse(rawDef);
        if (parsedDef && typeof parsedDef === "object") setDefaultDrawingStyles(parsedDef);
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
        if (!sp.get("layout") && ["1x1", "1x2", "2x1", "2x2", "1x3", "2x3", "3x2", "4x2"].includes(s.splitLayout)) {
          setSplitLayoutState(s.splitLayout);
        }
        if (Array.isArray(s.compareSymbols)) {
          setCompareSymbolsState(s.compareSymbols.slice(0, 3));
        }
        if (Array.isArray(s.paneSymbols) && s.paneSymbols.length >= 4) {
          setPaneSymbols((prev) => Array.from({ length: 8 }, (_, i) => s.paneSymbols[i] || prev[i] || "BTCUSDT"));
        }
        if (Array.isArray(s.paneTimeframes) && s.paneTimeframes.length >= 4) {
          setPaneTimeframes((prev) => Array.from({ length: 8 }, (_, i) => s.paneTimeframes[i] || prev[i] || "1h"));
        }
        if (Array.isArray(s.paneChartTypes) && s.paneChartTypes.length >= 4) {
          setPaneChartTypes((prev) => Array.from({ length: 8 }, (_, i) => s.paneChartTypes[i] || prev[i] || "candles"));
        }
        if (typeof s.workspaceName === "string" && s.workspaceName.trim()) {
          setWorkspaceNameState(s.workspaceName);
        }
      }
    } catch {
      // ignore
    }
    try {
      const rawIndTpl = localStorage.getItem("mersadx:ind-templates");
      if (rawIndTpl) {
        const parsed = JSON.parse(rawIndTpl);
        if (Array.isArray(parsed)) setIndicatorTemplates(parsed.slice(0, 20));
      }
      const rawNotes = localStorage.getItem("mersadx:notes");
      if (rawNotes) {
        const parsed = JSON.parse(rawNotes);
        if (parsed && typeof parsed === "object") setSymbolNotesState(parsed);
      }
      const rawPf = localStorage.getItem("mersadx:portfolio");
      if (rawPf) {
        const parsed = JSON.parse(rawPf);
        if (Array.isArray(parsed)) setPortfolioEntries(parsed);
      }
      const rawLogs = localStorage.getItem("mersadx:alertLogs");
      if (rawLogs) {
        const parsed = JSON.parse(rawLogs);
        if (Array.isArray(parsed)) setAlertLogs(parsed.slice(0, 100));
      }
      const rawReplay = localStorage.getItem("mersadx:replay");
      if (rawReplay) {
        const parsed = JSON.parse(rawReplay);
        if (parsed && typeof parsed === "object") setReplayProgressMap(parsed);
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
          setCustomScripts(parsed.map(hydrateCustomScript));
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
        if (last.payload && typeof last.payload === "object") {
          const restored = last.payload as AIAnalysisPayload;
          setAIAnalysisState(restored);
          if (restored.school) {
            setAISchoolState(restored.school);
            const layers = getDefaultLayersForSchool(restored.school);
            if (restored.school === "fibonacci" && Array.isArray(restored.zones) && restored.zones.length > 0) {
              layers.zones = true;
            }
            setAILayerVisibilityState(layers);
          }
          setAIZonesState(Array.isArray(restored.zones) ? restored.zones : []);
        } else if (Array.isArray(last.zones)) {
          setAIZonesState(last.zones);
        }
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
      const rawAppTpl = localStorage.getItem("mersadx:appearance-templates");
      if (rawAppTpl) {
        const parsedTpl = JSON.parse(rawAppTpl);
        if (Array.isArray(parsedTpl)) {
          const customOnly = parsedTpl.filter((t: AppearanceTemplate) => t && !t.builtIn);
          setAppearanceTemplates([...DEFAULT_APPEARANCE_TEMPLATES, ...customOnly]);
        }
      }
      const rawOnb = localStorage.getItem("mersadx:onboarding");
      if (rawOnb) {
        const parsedOnb = JSON.parse(rawOnb);
        if (typeof parsedOnb?.dismissed === "boolean") setOnboardingDismissed(parsedOnb.dismissed);
        if (Array.isArray(parsedOnb?.stepsDone)) setOnboardingStepsDone(parsedOnb.stepsDone);
      }
    } catch {
      // ignore
    } finally {
      setLocalHydrated(true);
    }
  }, []);

  // Persist to localStorage on change (guarded against StrictMode initial unhydrated write)
  React.useEffect(() => {
    if (typeof window === "undefined" || !localHydrated) return;
    try {
      localStorage.setItem("mersadx:indicators", JSON.stringify(activeIndicators));
    } catch {
      // ignore
    }
  }, [activeIndicators, localHydrated]);

  React.useEffect(() => {
    if (typeof window === "undefined" || !localHydrated) return;
    try {
      localStorage.setItem("mersadx:favorites", JSON.stringify(favoriteIndicatorIds));
    } catch {
      // ignore
    }
  }, [favoriteIndicatorIds, localHydrated]);

  // Reload guest drawings per (symbol, timeframe) + explicit all-TF drawings cleanly
  const scopeResetHydratedRef = React.useRef(false);
  React.useEffect(() => {
    if (!scopeResetHydratedRef.current) {
      scopeResetHydratedRef.current = true;
      return;
    }
    setSelectedDrawingId(null);
    setUndoStack([]);
    setRedoStack([]);
  }, [symbol, timeframe]);

  const initialScopeKeyRef = React.useRef(`${DEFAULT_SYMBOL}:${DEFAULT_TIMEFRAME}`);
  const firstGuestLoadSkippedRef = React.useRef(false);
  React.useEffect(() => {
    if (typeof window === "undefined" || !localHydrated || profile) return;
    const scopeKey = `${symbol}:${timeframe}`;
    if (!firstGuestLoadSkippedRef.current && scopeKey === initialScopeKeyRef.current) {
      firstGuestLoadSkippedRef.current = true;
      return;
    }
    firstGuestLoadSkippedRef.current = true;
    try {
      const scopedKey = `mersadx:drawings:${symbol}:${timeframe}`;
      const sharedKey = `mersadx:drawings:${symbol}:all`;
      const rawScoped = localStorage.getItem(scopedKey);
      const rawShared = localStorage.getItem(sharedKey);
      const listScoped: Drawing[] = rawScoped ? JSON.parse(rawScoped) : [];
      const listShared: Drawing[] = rawShared ? JSON.parse(rawShared) : [];
      const byId = new Map<string, Drawing>();
      for (const d of [...listShared, ...listScoped]) {
        if (d?.id) byId.set(d.id, d);
      }
      setDrawings(Array.from(byId.values()));
    } catch {
      setDrawings([]);
    }
  }, [symbol, timeframe, profile, localHydrated]);

  React.useEffect(() => {
    if (typeof window === "undefined" || !localHydrated) return;
    try {
      const scopedKey = `mersadx:drawings:${symbol}:${timeframe}`;
      const sharedKey = `mersadx:drawings:${symbol}:all`;
      const shared = drawings.filter(
        (d) => d.visibilityTf === "all" || d.visibilityTf === "above" || d.visibilityTf === "below"
      );
      const localOnly = drawings.filter(
        (d) => d.visibilityTf !== "all" && d.visibilityTf !== "above" && d.visibilityTf !== "below"
      );
      localStorage.setItem(scopedKey, JSON.stringify(localOnly));
      if (shared.length > 0) {
        localStorage.setItem(sharedKey, JSON.stringify(shared));
      } else {
        localStorage.removeItem(sharedKey);
      }
      if (symbol === DEFAULT_SYMBOL && timeframe === DEFAULT_TIMEFRAME) {
        localStorage.setItem("mersadx:drawings", JSON.stringify(drawings));
      }
    } catch {
      // ignore
    }
  }, [drawings, symbol, timeframe, localHydrated]);

  React.useEffect(() => {
    if (typeof window === "undefined" || !localHydrated) return;
    try {
      localStorage.setItem(
        "mersadx:prefs",
        JSON.stringify({
          gridVisible,
          sessionBreaksVisible,
          killzonesVisible,
          paperLeverage,
          paperCommissionPct,
          paperSpreadBps,
          paperSlippageBps,
          surfaceStyle,
          uiDensity,
          legendVisible,
          priceScaleMode,
          replaySpeed,
          candleUpColor,
          candleDownColor,
          glassCandles,
          gridStyle,
          gridOpacity,
          crosshairVisible,
          watermarkVisible,
          watermarkText,
          watermarkOpacity,
          watermarkLogo,
          countdownVisible,
          prevCloseVisible,
          extendedHoursVisible,
          macroEventsVisible,
          alertLinesVisible,
          alertSoundEnabled,
          pinnedRightRailTabs,
          pipSymbols,
          priceInverted,
          priceToBarLocked,
          priceAxisPosition,
          scalePriceOnly,
          renkoBoxSize,
          chartThemePreset,
          bidAskVisible,
          volumeOverlay,
          linkPaneTimeframe,
          lockTerminalRails,
          simpleChartMode,
          pinnedTimeframes,
          drawingRailCollapsed,
          stayInDrawingMode,
          showDrawingPriceOnYAxis,
          timeZone,
          quickTradeVisible,
          paperTerminalOpen,
          favoritesBarOpen,
          allDrawingsLocked,
          drawingGroups,
        })
      );
      localStorage.setItem(
        "mersadx:appearance-templates",
        JSON.stringify(appearanceTemplates.filter((t) => !t.builtIn))
      );
      localStorage.setItem(
        "mersadx:onboarding",
        JSON.stringify({ dismissed: onboardingDismissed, stepsDone: onboardingStepsDone })
      );
    } catch {
      // ignore
    }
  }, [
    localHydrated,
    surfaceStyle,
    uiDensity,
    gridVisible,
    sessionBreaksVisible,
    killzonesVisible,
    paperLeverage,
    paperCommissionPct,
    paperSpreadBps,
    paperSlippageBps,
    legendVisible,
    priceScaleMode,
    replaySpeed,
    candleUpColor,
    candleDownColor,
    glassCandles,
    gridStyle,
    gridOpacity,
    crosshairVisible,
    watermarkVisible,
    watermarkText,
    watermarkOpacity,
    watermarkLogo,
    countdownVisible,
    prevCloseVisible,
    extendedHoursVisible,
    macroEventsVisible,
    alertLinesVisible,
    alertSoundEnabled,
    pinnedRightRailTabs,
    pipSymbols,
    appearanceTemplates,
    onboardingDismissed,
    onboardingStepsDone,
    priceInverted,
    priceToBarLocked,
    priceAxisPosition,
    scalePriceOnly,
    renkoBoxSize,
    chartThemePreset,
    bidAskVisible,
    volumeOverlay,
    linkPaneTimeframe,
    lockTerminalRails,
    simpleChartMode,
    pinnedTimeframes,
    drawingRailCollapsed,
    stayInDrawingMode,
    showDrawingPriceOnYAxis,
    timeZone,
    quickTradeVisible,
    paperTerminalOpen,
    favoritesBarOpen,
    allDrawingsLocked,
    drawingGroups,
  ]);

  React.useEffect(() => {
    if (typeof window === "undefined" || !localHydrated || !sessionHydratedRef.current) return;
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
          paneChartTypes,
          workspaceName,
        })
      );
    } catch {
      // ignore
    }
  }, [localHydrated, symbol, timeframe, chartType, splitLayout, compareSymbols, paneSymbols, paneTimeframes, paneChartTypes, workspaceName]);

  React.useEffect(() => {
    if (typeof window === "undefined" || !localHydrated) return;
    try {
      localStorage.setItem("mersadx:ind-templates", JSON.stringify(indicatorTemplates));
    } catch {
      // ignore
    }
  }, [indicatorTemplates, localHydrated]);

  React.useEffect(() => {
    if (typeof window === "undefined" || !localHydrated || suppressAccountPersistRef.current) return;
    try {
      localStorage.setItem("mersadx:notes", JSON.stringify(symbolNotes));
    } catch {
      // ignore
    }
  }, [symbolNotes, localHydrated]);

  React.useEffect(() => {
    if (typeof window === "undefined" || !localHydrated || suppressAccountPersistRef.current) return;
    try {
      localStorage.setItem("mersadx:portfolio", JSON.stringify(portfolioEntries));
    } catch {
      // ignore
    }
  }, [portfolioEntries, localHydrated]);

  React.useEffect(() => {
    if (typeof window === "undefined" || !localHydrated || suppressAccountPersistRef.current) return;
    try {
      localStorage.setItem("mersadx:alertLogs", JSON.stringify(alertLogs.slice(0, 100)));
    } catch {
      // ignore
    }
  }, [alertLogs, localHydrated]);

  React.useEffect(() => {
    if (typeof window === "undefined" || !localHydrated) return;
    try {
      localStorage.setItem("mersadx:favTools", JSON.stringify(favoriteDrawingTools));
      localStorage.setItem("mersadx:drawTemplates", JSON.stringify(drawingTemplates));
      localStorage.setItem("mersadx:drawDefaults", JSON.stringify(defaultDrawingStyles));
    } catch {
      // ignore
    }
  }, [favoriteDrawingTools, drawingTemplates, defaultDrawingStyles, localHydrated]);

  React.useEffect(() => {
    if (
      typeof window === "undefined" ||
      !localHydrated ||
      !paperHydratedRef.current ||
      suppressAccountPersistRef.current
    ) {
      return;
    }
    try {
      localStorage.setItem(
        "mersadx:paper",
        JSON.stringify({ account: paperAccount, orders: paperOrders.slice(0, 200) })
      );
    } catch {
      // ignore
    }
  }, [paperAccount, paperOrders, localHydrated]);

  React.useEffect(() => {
    if (typeof window === "undefined" || !localHydrated || suppressAccountPersistRef.current) return;
    try {
      const serializable = customScripts.map(({ result: _r, timestamps: _t, ...rest }) => rest);
      localStorage.setItem("mersadx:customScripts", JSON.stringify(serializable));
    } catch {
      // ignore
    }
  }, [customScripts, localHydrated]);

  React.useEffect(() => {
    if (typeof window === "undefined" || !localHydrated) return;
    try {
      localStorage.setItem("mersadx:flags", JSON.stringify(symbolFlags));
    } catch {
      // ignore
    }
  }, [symbolFlags, localHydrated]);

  React.useEffect(() => {
    if (typeof window === "undefined" || !localHydrated || suppressAccountPersistRef.current) return;
    try {
      localStorage.setItem("mersadx:watchlist", JSON.stringify(watchlist));
      localStorage.setItem(
        "mersadx:watchlists",
        JSON.stringify({ activeId: activeWatchlistId, lists: watchlists })
      );
    } catch {
      // ignore
    }
  }, [watchlist, watchlists, activeWatchlistId, localHydrated]);

  React.useEffect(() => {
    if (typeof window === "undefined" || !localHydrated || suppressAccountPersistRef.current) return;
    try {
      localStorage.setItem("mersadx:layouts", JSON.stringify(savedLayouts));
    } catch {
      // ignore
    }
  }, [savedLayouts, localHydrated]);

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
    if (typeof window === "undefined" || !localHydrated || !replayMode) return;
    try {
      const raw = localStorage.getItem("mersadx:replay");
      const store = raw ? JSON.parse(raw) : {};
      const cutoff = Date.now() - 30 * 86_400_000;
      for (const k of Object.keys(store)) {
        if ((store[k]?.updatedAt ?? 0) < cutoff) delete store[k];
      }
      store[`${symbol}:${timeframe}`] = { count: replayVisibleCount, updatedAt: Date.now() };
      setReplayProgressMap(store);
      localStorage.setItem("mersadx:replay", JSON.stringify(store));
    } catch {
      // ignore
    }
  }, [replayMode, replayVisibleCount, symbol, timeframe, localHydrated]);

  React.useEffect(() => {
    if (typeof window === "undefined" || !localHydrated || suppressAccountPersistRef.current) return;
    try {
      localStorage.setItem("mersadx:alerts", JSON.stringify(alerts));
    } catch {
      // ignore
    }
  }, [alerts, localHydrated]);

  React.useEffect(() => {
    if (persistResetTick > 0) {
      suppressAccountPersistRef.current = false;
    }
  }, [persistResetTick]);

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

  const deleteAIHistoryItem = React.useCallback(
    async (id: string): Promise<boolean> => {
      const cleanId = (id || "").trim();
      if (!cleanId) return false;
      const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      const supabase = getSupabaseClient();
      if (supabase && profile && UUID_RE.test(cleanId)) {
        try {
          const { data: sessionData } = await supabase.auth.getSession();
          const token = sessionData.session?.access_token;
          if (token) {
            const resp = await fetch(`${getApiBaseUrl()}/api/v1/ai/history/${encodeURIComponent(cleanId)}`, {
              method: "DELETE",
              headers: { Authorization: `Bearer ${token}` },
            });
            if (!resp.ok && resp.status !== 404) {
              return false;
            }
          } else {
            const { error } = await supabase.from("ai_analyses").delete().eq("id", cleanId).eq("user_id", profile.id);
            if (error) return false;
          }
        } catch {
          return false;
        }
      }
      setAIHistory((prev) => prev.filter((item) => item.id !== cleanId));
      return true;
    },
    [profile]
  );

  const refreshProfile = React.useCallback(async () => {
    const supabase = getSupabaseClient();
    if (!supabase) return;
    const { data } = await supabase.auth.getUser();
    if (data.user) {
      const prof = await ensureUserProfile(supabase, data.user);
      if (prof) setProfileState(prof);
    }
  }, []);

  const resetAccountScopedState = React.useCallback((clearStorage: boolean) => {
    workspaceIdRef.current = null;
    cloudHydratedRef.current = false;
    lastHydratedUserIdRef.current = null;
    setProfileState(null);
    setAIHistory([]);
    setAIAnalysisState(null);
    setAIZonesState([]);
    setAIBiasState("neutral");
    setAISummaryAr("");
    setAISummaryEn("");
    setSelectedAIOverlayId(null);
    setAlerts([]);
    setAlertLogs([]);
    setCustomScripts([]);
    setPortfolioEntries([]);
    paperOrdersRef.current = [];
    setPaperOrders([]);
    setPaperAccount({ balance: 10000, initialBalance: 10000 });
    paperAccountRef.current = { balance: 10000, initialBalance: 10000 };
    setDrawings([]);
    setSymbolNotesState({});
    setActiveIndicators([]);
    setSavedLayouts([]);
    setReplayProgressMap({});
    setWatchlists([{ id: "default", name: "Main", symbols: [
      { symbol: "BTCUSDT", order: 0 },
      { symbol: "ETHUSDT", order: 1 },
      { symbol: "SOLUSDT", order: 2 },
      { symbol: "BNBUSDT", order: 3 },
    ] }]);
    setActiveWatchlistId("default");
    if (clearStorage && typeof window !== "undefined") {
      suppressAccountPersistRef.current = true;
      setPersistResetTick((n) => n + 1);
      try {
        for (const k of [
          "mersadx:portfolio",
          "mersadx:notes",
          "mersadx:replay",
          "mersadx:paper",
          "mersadx:lastAI",
          "mersadx:script-draft",
          "mersadx:pendingLibraryScript",
          "mersadx:storeClaims",
          "mersadx:firstWeek",
          "mersadx:alerts",
          "mersadx:alertLogs",
          "mersadx:customScripts",
          "mersadx:layouts",
          "mersadx:watchlist",
          "mersadx:watchlists",
        ]) {
          localStorage.removeItem(k);
        }
      } catch {
        // ignore storage errors
      }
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
      if (lastHydratedUserIdRef.current && lastHydratedUserIdRef.current !== user.id) {
        resetAccountScopedState(true);
      }
      lastHydratedUserIdRef.current = user.id;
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
          if (prof.timezone) setTimeZoneState(prof.timezone as TimeZoneOption);
          if (prof.default_chart_type) setChartTypeState(prof.default_chart_type as ChartType);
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
        if (ws.layout_mode && ["1x1", "1x2", "2x1", "2x2", "1x3", "2x3", "3x2", "4x2"].includes(ws.layout_mode)) {
          setSplitLayoutState(ws.layout_mode as SplitLayout);
        }
        if (Array.isArray(ws.panes_json) && ws.panes_json.length > 0) {
          const p0 = ws.panes_json[0];
          if (p0?.symbol) setSymbolState(p0.symbol);
          if (p0?.timeframe) setTimeframeState(p0.timeframe);
          if (p0?.chartType) setChartTypeState(p0.chartType);
          if (Array.isArray(p0?.indicators)) setActiveIndicators(p0.indicators);
          setPaneSymbols((prev) => Array.from({ length: 8 }, (_, idx) => ws.panes_json[idx]?.symbol || prev[idx] || p0?.symbol || "BTCUSDT"));
          setPaneTimeframes((prev) => Array.from({ length: 8 }, (_, idx) => ws.panes_json[idx]?.timeframe || prev[idx] || p0?.timeframe || "1h"));
          setPaneChartTypes((prev) => Array.from({ length: 8 }, (_, idx) => ws.panes_json[idx]?.chartType || prev[idx] || p0?.chartType || "candles"));
          setPaneIndicators((prev) => Array.from({ length: 8 }, (_, idx) => (Array.isArray(ws.panes_json[idx]?.indicators) ? ws.panes_json[idx].indicators : prev[idx] ?? [])));
        }
      }

      // Load extended cloud preferences, notes, portfolio, alert logs, paper account & orders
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
          const cs = prefs.chart_settings_json ?? {};
          if (cs.surfaceStyle === "glass" || cs.surfaceStyle === "solid" || cs.surfaceStyle === "oled") {
            setSurfaceStyleState(cs.surfaceStyle);
            if (typeof document !== "undefined") {
              document.documentElement.setAttribute("data-surface-style", cs.surfaceStyle);
            }
          }
          if (cs.uiDensity === "compact" || cs.uiDensity === "comfortable" || cs.uiDensity === "large") {
            setUiDensityState(cs.uiDensity);
            if (typeof document !== "undefined") {
              document.documentElement.setAttribute("data-ui-density", cs.uiDensity);
            }
          }
          if (cs.timeZone) setTimeZoneState(cs.timeZone);
          if (typeof cs.workspaceName === "string") setWorkspaceNameState(cs.workspaceName);
          if (typeof cs.gridVisible === "boolean") setGridVisible(cs.gridVisible);
          if (typeof cs.sessionBreaksVisible === "boolean") setSessionBreaksVisible(cs.sessionBreaksVisible);
          if (typeof cs.killzonesVisible === "boolean") setKillzonesVisible(cs.killzonesVisible);
          if (cs.gridStyle === "solid" || cs.gridStyle === "dashed") setGridStyle(cs.gridStyle);
          if (typeof cs.gridOpacity === "number") setGridOpacity(cs.gridOpacity);
          if (cs.priceAxisPosition === "left" || cs.priceAxisPosition === "right") setPriceAxisPosition(cs.priceAxisPosition);
          if (typeof cs.legendVisible === "boolean") setLegendVisible(cs.legendVisible);
          if (typeof cs.crosshairVisible === "boolean") setCrosshairVisible(cs.crosshairVisible);
          if (typeof cs.watermarkVisible === "boolean") setWatermarkVisible(cs.watermarkVisible);
          if (typeof cs.watermarkText === "string") setWatermarkText(cs.watermarkText);
          if (typeof cs.watermarkOpacity === "number" && cs.watermarkOpacity >= 0.01 && cs.watermarkOpacity <= 0.25) {
            setWatermarkOpacity(cs.watermarkOpacity);
          }
          if (typeof cs.countdownVisible === "boolean") setCountdownVisible(cs.countdownVisible);
          if (typeof cs.prevCloseVisible === "boolean") setPrevCloseVisible(cs.prevCloseVisible);
          if (typeof cs.extendedHoursVisible === "boolean") setExtendedHoursVisible(cs.extendedHoursVisible);
          if (cs.priceScaleMode === "normal" || cs.priceScaleMode === "percentage" || cs.priceScaleMode === "logarithm") setPriceScaleMode(cs.priceScaleMode);
          if (typeof cs.priceInverted === "boolean") setPriceInverted(cs.priceInverted);
          if (typeof cs.priceToBarLocked === "boolean") setPriceToBarLocked(cs.priceToBarLocked);
          if (typeof cs.scalePriceOnly === "boolean") setScalePriceOnly(cs.scalePriceOnly);
          if (typeof cs.renkoBoxSize === "number" && cs.renkoBoxSize >= 0) setRenkoBoxSize(cs.renkoBoxSize);
          if (
            cs.chartThemePreset === "default" ||
            cs.chartThemePreset === "oled" ||
            cs.chartThemePreset === "midnight" ||
            cs.chartThemePreset === "paper"
          ) {
            setChartThemePreset(cs.chartThemePreset);
          }
          if (typeof cs.bidAskVisible === "boolean") setBidAskVisible(cs.bidAskVisible);
          if (typeof cs.volumeOverlay === "boolean") setVolumeOverlay(cs.volumeOverlay);
          if (typeof cs.linkPaneTimeframe === "boolean") setLinkPaneTimeframe(cs.linkPaneTimeframe);
          if (typeof cs.lockTerminalRails === "boolean") setLockTerminalRails(cs.lockTerminalRails);
          if (typeof cs.simpleChartMode === "boolean") setSimpleChartMode(cs.simpleChartMode);
          if (Array.isArray(cs.pinnedTimeframes)) setPinnedTimeframes(cs.pinnedTimeframes.slice(0, 3));
          if (typeof cs.stayInDrawingMode === "boolean") setStayInDrawingMode(cs.stayInDrawingMode);
          if (typeof cs.showDrawingPriceOnYAxis === "boolean") setShowDrawingPriceOnYAxis(cs.showDrawingPriceOnYAxis);
          if (typeof cs.drawingRailCollapsed === "boolean") setDrawingRailCollapsed(cs.drawingRailCollapsed);
          if (Array.isArray(cs.favoriteIndicatorIds)) setFavoriteIndicatorIds(cs.favoriteIndicatorIds);
          if (Array.isArray(cs.savedLayouts)) setSavedLayouts(cs.savedLayouts.slice(0, 20));
          if (typeof cs.favoritesBarOpen === "boolean") setFavoritesBarOpen(cs.favoritesBarOpen);
          if (Array.isArray(cs.drawingGroups)) setDrawingGroups(cs.drawingGroups);
          if (Array.isArray(prefs.favorite_tools_json) && prefs.favorite_tools_json.length > 0) {
            setFavoriteDrawingTools(prefs.favorite_tools_json as DrawingTool[]);
          }
          if (Array.isArray(prefs.drawing_templates_json)) {
            setDrawingTemplates(prefs.drawing_templates_json);
          }
          if (Array.isArray(prefs.indicator_templates_json)) {
            setIndicatorTemplates(prefs.indicator_templates_json.slice(0, 20));
          }
          if (prefs.replay_progress_json && typeof prefs.replay_progress_json === "object") {
            setReplayProgressMap(prefs.replay_progress_json);
            try {
              localStorage.setItem("mersadx:replay", JSON.stringify(prefs.replay_progress_json));
            } catch {
              // ignore storage quota errors
            }
          }
          if (Array.isArray(prefs.custom_scripts_json)) {
            setCustomScripts(prefs.custom_scripts_json.map(hydrateCustomScript));
          }
        }
        const [{ data: notesRows }, { data: lotsRes, error: lotsErr }, { data: logRows }] = await Promise.all([
          supabase.from("symbol_notes").select("*").eq("user_id", user.id),
          supabase.from("portfolio_lots").select("*").eq("user_id", user.id).order("created_at", { ascending: false }),
          supabase.from("alert_logs").select("*").eq("user_id", user.id).order("triggered_at", { ascending: false }).limit(80),
        ]);
        let pfRows: any[] | null = lotsRes as any[] | null;
        if (lotsErr || (!pfRows?.length)) {
          const { data: legacyRows } = await supabase
            .from("portfolio_entries")
            .select("*")
            .eq("user_id", user.id)
            .order("created_at", { ascending: false });
          if (Array.isArray(legacyRows) && legacyRows.length > 0 && (!pfRows || pfRows.length === 0)) {
            pfRows = legacyRows;
          }
        }
        if (active && Array.isArray(notesRows) && notesRows.length > 0) {
          const merged: Record<string, string> = {};
          for (const nr of notesRows as any[]) {
            if (nr.symbol && typeof nr.note === "string") merged[nr.symbol] = nr.note;
          }
          setSymbolNotesState((prev) => ({ ...prev, ...merged }));
        }
        if (active && Array.isArray(pfRows)) {
          setPortfolioEntries(
            (pfRows as any[]).map((r) => ({
              id: r.id,
              symbol: r.symbol,
              qty: Number(r.qty ?? r.amount ?? 0),
              buyPrice: Number(r.buy_price ?? r.avg_buy_price ?? 0),
              boughtAt: typeof r.bought_at === "string" ? r.bought_at : typeof r.created_at === "string" ? r.created_at : undefined,
              fee: r.fee !== null && r.fee !== undefined ? Number(r.fee) : undefined,
              sellPrice: r.sell_price !== null && r.sell_price !== undefined ? Number(r.sell_price) : undefined,
              closedAt: typeof r.closed_at === "string" ? r.closed_at : undefined,
              note: typeof r.note === "string" ? r.note : undefined,
            }))
          );
        }
        if (active && Array.isArray(logRows)) {
          setAlertLogs(
            (logRows as any[]).map((l) => ({
              id: l.id,
              alertId: l.alert_id ?? null,
              symbol: l.symbol,
              triggerPrice: l.trigger_price !== null && l.trigger_price !== undefined ? Number(l.trigger_price) : null,
              message: l.message ?? "",
              webhookStatus: l.webhook_status !== null && l.webhook_status !== undefined ? Number(l.webhook_status) : null,
              deliveryChannel:
                l.delivery_channel === "push" || l.delivery_channel === "webhook" || l.delivery_channel === "in_app"
                  ? l.delivery_channel
                  : undefined,
              deliveryStatus:
                l.delivery_status === "delivered" ||
                l.delivery_status === "pending" ||
                l.delivery_status === "failed" ||
                l.delivery_status === "skipped"
                  ? l.delivery_status
                  : undefined,
              deliveryError: typeof l.delivery_error === "string" ? l.delivery_error : null,
              retryCount: typeof l.retry_count === "number" ? l.retry_count : undefined,
              triggeredAt: new Date(l.triggered_at).getTime(),
            }))
          );
        }
        const { data: pa } = await supabase.from("paper_accounts").select("*").eq("user_id", user.id).maybeSingle();
        if (active && pa) {
          setPaperAccount({
            balance: Number(pa.balance),
            initialBalance: Number(pa.initial_balance),
            spreadBps: typeof pa.spread_bps === "number" ? Number(pa.spread_bps) : undefined,
            slippageBps: typeof pa.slippage_bps === "number" ? Number(pa.slippage_bps) : undefined,
            commissionPct: typeof pa.commission_pct === "number" ? Number(pa.commission_pct) : undefined,
            leverage: typeof pa.leverage === "number" ? Number(pa.leverage) : undefined,
          });
          if (typeof pa.spread_bps === "number") setPaperSpreadBpsState(Number(pa.spread_bps));
          if (typeof pa.slippage_bps === "number") setPaperSlippageBpsState(Number(pa.slippage_bps));
          if (typeof pa.commission_pct === "number") setPaperCommissionPctState(Number(pa.commission_pct));
          if (typeof pa.leverage === "number" && pa.leverage >= 1) setPaperLeverageState(Math.round(Number(pa.leverage)));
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
              initialSl: r.sl ? Number(r.sl) : undefined,
              tp: r.tp ? Number(r.tp) : undefined,
              trailingStop: Boolean(r.trailing_stop),
              trailingDistance: r.trailing_distance ? Number(r.trailing_distance) : undefined,
              note: r.note ?? undefined,
              setupTag: typeof r.setup_tag === "string" ? r.setup_tag : undefined,
              mistakeTag: typeof r.mistake_tag === "string" ? r.mistake_tag : undefined,
              leverage: typeof r.leverage === "number" ? Number(r.leverage) : undefined,
              commissionPaid:
                r.commission_paid !== null && r.commission_paid !== undefined ? Number(r.commission_paid) : undefined,
              spreadBps: typeof r.spread_bps === "number" ? Number(r.spread_bps) : undefined,
              slippageBps: typeof r.slippage_bps === "number" ? Number(r.slippage_bps) : undefined,
              liquidationPrice:
                r.liquidation_price !== null && r.liquidation_price !== undefined
                  ? Number(r.liquidation_price)
                  : undefined,
              closeReason: typeof r.close_reason === "string" ? (r.close_reason as PaperOrder["closeReason"]) : undefined,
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
            repeat: typeof row.repeat === "boolean" ? row.repeat : (row.message?.endsWith(":repeat") ?? false),
            webhookUrl: typeof row.webhook_url === "string" ? row.webhook_url : undefined,
            scriptId: typeof row.script_id === "string" ? row.script_id : undefined,
            drawingId: typeof row.drawing_id === "string" ? row.drawing_id : undefined,
            indicatorConfig: row.indicator_config && typeof row.indicator_config === "object" ? row.indicator_config : undefined,
            rulesJson:
              row.rules_json && typeof row.rules_json === "object" && Array.isArray(row.rules_json.rules)
                ? {
                    mode: row.rules_json.mode === "any" ? "any" : "all",
                    rules: row.rules_json.rules.slice(0, 4).map((r: any) => ({
                      condition:
                        r.condition ??
                        conditionFromDb(String(r.condition_type || "price_above"), undefined),
                      value: Number(r.value ?? r.target_value ?? 0),
                    })),
                  }
                : undefined,
            watchlistWide: Boolean(row.watchlist_wide),
            expiresAt:
              row.indicator_config && typeof row.indicator_config._expiresAt === "number"
                ? row.indicator_config._expiresAt
                : undefined,
            customMessage: (() => {
              if (typeof row.message !== "string") return undefined;
              const trimmed = row.message.trim();
              if (!trimmed) return undefined;
              const mappedCond = conditionFromDb(
                String(row.condition_type || "price_above"),
                row.message
              );
              const autoDefault = conditionToDb(mappedCond, Boolean(row.repeat)).message;
              return trimmed !== autoDefault ? trimmed : undefined;
            })(),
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
        resetAccountScopedState(true);
      }
    });

    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, [resetAccountScopedState]);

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
        .order("created_at", { ascending: true });
      if (!active || error || !data) return;
      const filtered = data
        .map((d: any) => hydrateDrawingRow(d))
        .filter((d) => isDrawingVisibleForTimeframe(d.visibilityTf, d.timeframe, timeframe));
      setDrawings(filtered);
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
      const panesPayload = Array.from({ length: 8 }, (_, idx) => ({
        symbol: idx === 0 ? symbol : paneSymbols[idx] || symbol,
        timeframe: idx === 0 || linkPaneTimeframe ? timeframe : paneTimeframes[idx] || timeframe,
        chartType: idx === 0 ? chartType : paneChartTypes[idx] || chartType,
        indicators: idx === 0 ? activeIndicators : paneIndicators[idx] ?? [],
      }));
      const ws = await saveDefaultWorkspace(
        supabase,
        profile.id,
        {
          name: workspaceName,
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
        chart_settings_json: {
          surfaceStyle,
          uiDensity,
          timeZone,
          workspaceName,
          gridVisible,
          sessionBreaksVisible,
          killzonesVisible,
          gridStyle,
          gridOpacity,
          priceAxisPosition,
          legendVisible,
          crosshairVisible,
          watermarkVisible,
          watermarkText,
          watermarkOpacity,
          countdownVisible,
          prevCloseVisible,
          extendedHoursVisible,
          priceScaleMode,
          priceInverted,
          priceToBarLocked,
          scalePriceOnly,
          renkoBoxSize,
          chartThemePreset,
          bidAskVisible,
          volumeOverlay,
          linkPaneTimeframe,
          lockTerminalRails,
          simpleChartMode,
          pinnedTimeframes,
          stayInDrawingMode,
          showDrawingPriceOnYAxis,
          drawingRailCollapsed,
          favoriteIndicatorIds,
          savedLayouts,
          favoritesBarOpen,
          drawingGroups,
        },
        favorite_tools_json: favoriteDrawingTools,
        drawing_templates_json: drawingTemplates,
        indicator_templates_json: indicatorTemplates,
        replay_progress_json: replayProgressMap,
        custom_scripts_json: customScripts.map(({ result: _r, timestamps: _t, ...rest }) => rest),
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
    paneChartTypes,
    paneIndicators,
    linkPaneTimeframe,
    lockTerminalRails,
    watchlists,
    symbolFlags,
    candleUpColor,
    candleDownColor,
    timeZone,
    surfaceStyle,
    uiDensity,
    workspaceName,
    gridVisible,
    sessionBreaksVisible,
    killzonesVisible,
    gridStyle,
    gridOpacity,
    priceAxisPosition,
    legendVisible,
    crosshairVisible,
    watermarkVisible,
    watermarkText,
    watermarkOpacity,
    countdownVisible,
    prevCloseVisible,
    extendedHoursVisible,
    priceScaleMode,
    priceInverted,
    priceToBarLocked,
    scalePriceOnly,
    renkoBoxSize,
    chartThemePreset,
    bidAskVisible,
    volumeOverlay,
    simpleChartMode,
    pinnedTimeframes,
    stayInDrawingMode,
    showDrawingPriceOnYAxis,
    drawingRailCollapsed,
    favoriteIndicatorIds,
    savedLayouts,
    favoritesBarOpen,
    drawingGroups,
    favoriteDrawingTools,
    drawingTemplates,
    indicatorTemplates,
    replayProgressMap,
    customScripts,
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
    resetAccountScopedState(true);
  }, [resetAccountScopedState]);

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
      setSplitLayout: (nextLayout) => {
        const [c, r] = nextLayout.split("x").map(Number);
        const neededPanes = (c || 1) * (r || 1);
        const maxPanes = profile
          ? (TIER_LIMITS[profile.plan_tier]?.splitPanes ?? TIER_LIMITS.free.splitPanes)
          : TIER_LIMITS.free.splitPanes;
        if (neededPanes > maxPanes) {
          setLimitNotice(`split:${maxPanes}`);
          return;
        }
        setSplitLayoutState(nextLayout);
      },
      theme,
      setTheme: (next) => {
        setThemeState(next);
        try {
          if (typeof window !== "undefined") localStorage.setItem("mersadx:theme", next);
        } catch {
          // ignore
        }
        const sb = getSupabaseClient();
        if (sb && profile) {
          void sb.from("profiles").update({ theme: next }).eq("id", profile.id);
        }
      },
      surfaceStyle,
      setSurfaceStyle: (next) => {
        setSurfaceStyleState(next);
        if (typeof document !== "undefined") {
          document.documentElement.setAttribute("data-surface-style", next);
          document.documentElement.style.colorScheme = next === "oled" ? "dark" : theme;
        }
        try {
          if (typeof window !== "undefined") localStorage.setItem("mersadx:surface-style", next);
        } catch {
          // ignore
        }
      },
      uiDensity,
      setUiDensity: (next) => {
        setUiDensityState(next);
        if (typeof document !== "undefined") {
          document.documentElement.setAttribute("data-ui-density", next);
        }
        try {
          if (typeof window !== "undefined") localStorage.setItem("mersadx:ui-density", next);
        } catch {
          // ignore
        }
      },
      locale,
      setLocale: (next) => {
        setLocale(next);
        const sb = getSupabaseClient();
        if (sb && profile) {
          void sb.from("profiles").update({ locale: next }).eq("id", profile.id);
        }
      },
      gridVisible,
      setGridVisible,
      sessionBreaksVisible,
      setSessionBreaksVisible,
      killzonesVisible,
      setKillzonesVisible,
      hoveredCandle,
      setHoveredCandle,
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
      glassCandles,
      setGlassCandles,
      gridStyle,
      setGridStyle,
      gridOpacity,
      setGridOpacity,
      crosshairVisible,
      setCrosshairVisible,
      watermarkVisible,
      setWatermarkVisible,
      watermarkText,
      setWatermarkText,
      watermarkOpacity,
      setWatermarkOpacity,
      watermarkLogo,
      setWatermarkLogo,
      countdownVisible,
      setCountdownVisible,
      prevCloseVisible,
      setPrevCloseVisible,
      extendedHoursVisible,
      setExtendedHoursVisible,
      macroEventsVisible,
      setMacroEventsVisible,
      alertLinesVisible,
      setAlertLinesVisible,
      alertSoundEnabled,
      setAlertSoundEnabled,
      appearanceTemplates,
      saveAppearanceTemplate: (name) => {
        const clean = name.trim();
        if (!clean) return;
        const tpl: AppearanceTemplate = {
          id: `tpl-${Date.now()}`,
          name: clean,
          theme,
          surfaceStyle,
          chartThemePreset,
          candleUpColor,
          candleDownColor,
          glassCandles,
          gridVisible,
          gridStyle,
          gridOpacity,
          watermarkVisible,
          watermarkText,
          watermarkOpacity,
          watermarkLogo,
        };
        setAppearanceTemplates((prev) => [
          ...prev.filter((t) => t.builtIn),
          tpl,
          ...prev.filter((t) => !t.builtIn && t.name !== clean).slice(0, 14),
        ]);
      },
      applyAppearanceTemplate: (id) => {
        const tpl = appearanceTemplates.find((t) => t.id === id);
        if (!tpl) return;
        setThemeState(tpl.theme);
        setSurfaceStyleState(tpl.surfaceStyle);
        if (typeof document !== "undefined") {
          document.documentElement.setAttribute("data-surface-style", tpl.surfaceStyle);
        }
        try {
          if (typeof window !== "undefined") {
            localStorage.setItem("mersadx:theme", tpl.theme);
            localStorage.setItem("mersadx:surface-style", tpl.surfaceStyle);
          }
        } catch {
          // ignore
        }
        setChartThemePreset(tpl.chartThemePreset);
        setCandleUpColor(tpl.candleUpColor);
        setCandleDownColor(tpl.candleDownColor);
        setGlassCandles(tpl.glassCandles);
        setGridVisible(tpl.gridVisible);
        setGridStyle(tpl.gridStyle);
        setGridOpacity(tpl.gridOpacity);
        setWatermarkVisible(tpl.watermarkVisible);
        setWatermarkText(tpl.watermarkText);
        setWatermarkOpacity(tpl.watermarkOpacity);
        if (typeof tpl.watermarkLogo === "string") setWatermarkLogo(tpl.watermarkLogo);
      },
      deleteAppearanceTemplate: (id) => {
        setAppearanceTemplates((prev) => prev.filter((t) => t.builtIn || t.id !== id));
      },
      pinnedRightRailTabs,
      togglePinnedRightRailTab: (tabId) => {
        setPinnedRightRailTabs((prev) => {
          if (prev.includes(tabId)) {
            if (prev.length <= 3) return prev;
            return prev.filter((t) => t !== tabId);
          }
          if (prev.length >= 8) return [...prev.slice(1), tabId];
          return [...prev, tabId];
        });
      },
      pipSymbols,
      addPipSymbol: (sym) => {
        const clean = parseSymbolDescriptor(sym).canonical;
        if (!clean) return;
        setPipSymbols((prev) => {
          if (prev.includes(clean)) return prev;
          if (prev.length >= 5) return [...prev.slice(0, 4), clean];
          return [...prev, clean];
        });
      },
      removePipSymbol: (sym) => {
        setPipSymbols((prev) => {
          const next = prev.filter((s) => s !== sym);
          return next.length > 0 ? next : [symbol];
        });
      },
      onboardingDismissed,
      setOnboardingDismissed,
      onboardingStepsDone,
      markOnboardingStep: (stepId) => {
        setOnboardingStepsDone((prev) => (prev.includes(stepId) ? prev : [...prev, stepId]));
      },
      priceInverted,
      setPriceInverted,
      priceToBarLocked,
      setPriceToBarLocked,
      priceAxisPosition,
      setPriceAxisPosition,
      scalePriceOnly,
      setScalePriceOnly,
      renkoBoxSize,
      setRenkoBoxSize,
      chartThemePreset,
      setChartThemePreset,
      bidAskVisible,
      setBidAskVisible,
      volumeOverlay,
      setVolumeOverlay,
      linkPaneTimeframe,
      setLinkPaneTimeframe,
      lockTerminalRails,
      setLockTerminalRails,
      simpleChartMode,
      setSimpleChartMode,
      mobileSimpleMode,
      setMobileSimpleMode: (simple: boolean) => {
        setMobileSimpleModeState(simple);
        writeStoredMobileMode(simple ? "simple" : "advanced");
      },
      mobileWatchlistOpen,
      setMobileWatchlistOpen,
      mobileDrawSheetOpen,
      setMobileDrawSheetOpen,
      mobileDateRangeOpen,
      setMobileDateRangeOpen,
      mobileAngleLock,
      setMobileAngleLock,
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
      showDrawingPriceOnYAxis,
      setShowDrawingPriceOnYAxis,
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
        setGlassCandles(false);
        setGridVisible(true);
        setGridStyle("solid");
        setGridOpacity(1);
        setCrosshairVisible(true);
        setWatermarkVisible(true);
        setWatermarkText("");
        setWatermarkOpacity(0.04);
        setWatermarkLogo("");
        setCountdownVisible(true);
        setPrevCloseVisible(true);
        setExtendedHoursVisible(false);
        setMacroEventsVisible(true);
        setAlertLinesVisible(true);
        setAlertSoundEnabled(true);
        setLegendVisible(true);
        setPriceScaleMode("normal");
        setPriceInverted(false);
        setPriceToBarLocked(false);
        setPriceAxisPosition("right");
        setScalePriceOnly(false);
        setRenkoBoxSize(0);
        setSurfaceStyleState("glass");
        if (typeof document !== "undefined") {
          document.documentElement.setAttribute("data-surface-style", "glass");
        }
        try {
          if (typeof window !== "undefined") localStorage.setItem("mersadx:surface-style", "glass");
        } catch {
          // ignore
        }
        setChartThemePreset("default");
        setBidAskVisible(false);
        setVolumeOverlay(true);
        setLockTerminalRails(true);
        setShowDrawingPriceOnYAxis(true);
      },
      applyIndicatorTemplate: (items) => {
        const cap = profile
          ? (TIER_LIMITS[profile.plan_tier]?.indicators ?? TIER_LIMITS.free.indicators)
          : TIER_LIMITS.free.indicators;
        if (items.length > cap) {
          setLimitNotice(`indicators:${cap}`);
        }
        setActiveIndicators(
          items.slice(0, cap).map((item, idx) => ({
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
          : TIER_LIMITS.free.indicators;
        if (activeIndicators.length >= cap) {
          setLimitNotice(`indicators:${cap}`);
          return;
        }
        const mergedParams = {
          ...(Object.fromEntries(def.params.map((p) => [p.key, p.default])) as Record<
            string,
            string | number | boolean
          >),
          ...(initialParams ?? {}),
        };
        const dupPalette = ["#7c3aed", "#f59e0b", "#06b6d4", "#ec4899", "#22c55e", "#ef4444"];
        const sameDefCount = activeIndicators.filter((i) => i.defId === defId).length;
        const explicitColor = typeof initialParams?.color === "string" ? initialParams.color : undefined;
        const chosenColor =
          explicitColor ??
          (sameDefCount > 0
            ? dupPalette[sameDefCount % dupPalette.length]
            : (typeof mergedParams.color === "string" ? mergedParams.color : undefined) ??
              (def.params.find((p) => p.type === "color")?.default as string | undefined) ??
              (def.category === "trend" ? "#7c3aed" : undefined));
        const instanceId = `${defId}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        setActiveIndicators((prev) => [
          ...prev,
          {
            id: instanceId,
            defId,
            visible: true,
            panel: panelOverride ?? (def.overlay ? "price" : "separate"),
            params: chosenColor ? { ...mergedParams, color: chosenColor } : mergedParams,
            color: chosenColor,
          },
        ]);
      },
      removeIndicator: (instanceId: string) => {
        setActiveIndicators((prev) => prev.filter((i) => i.id !== instanceId));
      },
      reorderIndicator: (fromIndex: number, toIndex: number) => {
        setActiveIndicators((prev) => {
          if (
            fromIndex < 0 ||
            toIndex < 0 ||
            fromIndex >= prev.length ||
            toIndex >= prev.length ||
            fromIndex === toIndex
          ) {
            return prev;
          }
          const next = [...prev];
          const [moved] = next.splice(fromIndex, 1);
          if (!moved) return prev;
          next.splice(toIndex, 0, moved);
          return next;
        });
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
        const id = `script-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        const trimmedSrc = (script.source ?? "").trim();
        const inferredKind =
          script.scriptKind ??
          (/^(?:tool|أداة|اداة)(?=\s|"|'|“|$)/im.test(trimmedSrc)
            ? "tool"
            : /^(?:expert|خبير|strategy|استراتيجية)(?=\s|"|'|“|$)/im.test(trimmedSrc)
              ? "strategy"
              : "indicator");
        const nextOverlay = inferredKind === "tool" ? true : script.overlay;
        setCustomScripts((prev) => [
          ...prev,
          { ...script, id, overlay: nextOverlay, scriptKind: inferredKind, visible: true },
        ]);
        const ptDefs = (script.inputDefs ?? []).filter((d) => d.kind === "point");
        const hasUnsetPoint = ptDefs.some((d) => !script.inputs?.[d.key]);
        if ((inferredKind === "tool" || hasUnsetPoint) && ptDefs.length > 0) {
          setSelectedToolState(null);
          setActiveScriptPointKeyState(null);
          setActiveScriptToolIdState(id);
        }
        return id;
      },
      removeCustomScriptFromChart: (id) => {
        setCustomScripts((prev) => prev.filter((s) => s.id !== id));
        setSelectedCustomScriptId((cur) => (cur === id ? null : cur));
        setEditingChartScriptId((cur) => (cur === id ? null : cur));
        setActiveScriptToolIdState((cur) => {
          if (cur === id) setActiveScriptPointKeyState(null);
          return cur === id ? null : cur;
        });
      },
      duplicateCustomScript: (id) => {
        const orig = customScriptsRef.current.find((s) => s.id === id);
        if (!orig) return null;
        const newId = `script-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        const baseTitle = orig.title.replace(/\s+\(\d+\)$/, "");
        const copyCount = customScriptsRef.current.filter(
          (s) => s.title.replace(/\s+\(\d+\)$/, "") === baseTitle
        ).length;
        const clone: CustomChartScript = {
          ...orig,
          id: newId,
          title: `${baseTitle} (${copyCount + 1})`,
          inputs: orig.inputs ? { ...orig.inputs } : undefined,
          inputDefs: orig.inputDefs ? orig.inputDefs.map((d) => ({ ...d })) : undefined,
          timestamps: orig.timestamps ? [...orig.timestamps] : undefined,
          visible: true,
        };
        setCustomScripts((prev) => [...prev, clone]);
        return newId;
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
      updateCustomScriptSource: (id, patch) => {
        setCustomScripts((prev) =>
          prev.map((s) => {
            if (s.id !== id) return s;
            const nextKind = patch.scriptKind ?? s.scriptKind;
            const nextOverlay =
              nextKind === "tool" ? true : patch.overlay !== undefined ? patch.overlay : s.overlay;
            return {
              ...s,
              ...patch,
              scriptKind: nextKind,
              overlay: nextOverlay,
            };
          })
        );
      },
      reorderCustomScripts: (fromIndex, toIndex) => {
        setCustomScripts((prev) => {
          if (
            fromIndex < 0 ||
            toIndex < 0 ||
            fromIndex >= prev.length ||
            toIndex >= prev.length ||
            fromIndex === toIndex
          ) {
            return prev;
          }
          const next = [...prev];
          const [moved] = next.splice(fromIndex, 1);
          if (!moved) return prev;
          next.splice(toIndex, 0, moved);
          return next;
        });
      },
      toggleCustomScriptOverlay: (id) => {
        setCustomScripts((prev) =>
          prev.map((s) => (s.id === id ? { ...s, overlay: !s.overlay } : s))
        );
      },
      toggleScriptAutoPaper: (id) => {
        setCustomScripts((prev) =>
          prev.map((s) => (s.id === id ? { ...s, autoForwardPaper: !s.autoForwardPaper } : s))
        );
      },
      selectedCustomScriptId,
      setSelectedCustomScriptId,
      editingChartScriptId,
      setEditingChartScriptId,
      openCustomScriptEditor: (id) => {
        const scr = customScriptsRef.current.find((s) => s.id === id);
        if (!scr || scr.isPrivateRuntime || !scr.source?.trim()) return;
        const kind =
          scr.scriptKind === "strategy" || scr.scriptKind === "expert"
            ? "strategy"
            : scr.scriptKind === "tool"
              ? "tool"
              : "indicator";
        setEditingChartScriptId(scr.id);
        setScriptToEdit({
          id: scr.scriptId ?? "",
          owner_id: profile?.id ?? "",
          title: scr.title,
          kind,
          language: scr.language ?? "mersadscript",
          source_code: scr.source,
          is_overlay: scr.overlay,
          is_public: false,
          is_private_runtime: false,
          inputs_json: scr.inputs ?? {},
          description: null,
          version: 1,
          created_at: "",
          updated_at: "",
        });
        setScriptEditorOpenState(true);
      },
      strategyMarkersVisible,
      setStrategyMarkersVisible,
      strategyEquityDocked,
      setStrategyEquityDocked,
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
          fillColor: d.fillColor,
          fillOpacity: d.fillOpacity,
          fontSize: d.fontSize,
          arrowHead: d.arrowHead,
          degree: d.degree,
          showPriceOnYAxis: d.showPriceOnYAxis,
          showStats: d.showStats,
          showMidline: d.showMidline,
          fibReverse: d.fibReverse,
          fibLogScale: d.fibLogScale,
          textVAlign: d.textVAlign,
          riskPct: d.riskPct,
        };
        setDrawingTemplates((prev) => [tpl, ...prev.slice(0, 19)]);
      },
      updateDrawingTemplate: (id, patch) => {
        setDrawingTemplates((prev) =>
          prev.map((t) => {
            if (t.id !== id) return t;
            const d = patch.drawing;
            return {
              ...t,
              name: patch.name?.trim() ? patch.name.trim() : t.name,
              ...(d
                ? {
                    tool: d.tool,
                    color: d.color,
                    lineWidth: d.lineWidth,
                    lineStyle: d.lineStyle,
                    fillColor: d.fillColor,
                    fillOpacity: d.fillOpacity,
                    fontSize: d.fontSize,
                    arrowHead: d.arrowHead,
                    degree: d.degree,
                    showPriceOnYAxis: d.showPriceOnYAxis,
                    showStats: d.showStats,
                    showMidline: d.showMidline,
                    fibReverse: d.fibReverse,
                    fibLogScale: d.fibLogScale,
                    textVAlign: d.textVAlign,
                    riskPct: d.riskPct,
                  }
                : {}),
            };
          })
        );
      },
      deleteDrawingTemplate: (id) => {
        setDrawingTemplates((prev) => prev.filter((t) => t.id !== id));
      },
      defaultDrawingStyles,
      saveDrawingAsDefault: (d) => {
        setDefaultDrawingStyles((prev) => ({
          ...prev,
          [d.tool]: {
            color: d.color,
            lineWidth: d.lineWidth,
            lineStyle: d.lineStyle,
            fillColor: d.fillColor,
            fillOpacity: d.fillOpacity,
            fontSize: d.fontSize,
            arrowHead: d.arrowHead,
            degree: d.degree,
            fibLevels: d.fibLevels,
            showPriceOnYAxis: d.showPriceOnYAxis,
            showStats: d.showStats,
            showMidline: d.showMidline,
            fibReverse: d.fibReverse,
            fibLogScale: d.fibLogScale,
            textVAlign: d.textVAlign,
            riskPct: d.riskPct,
          },
        }));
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
        const updatedRows: Drawing[] = [];
        setDrawings((prev) =>
          prev.map((d) => {
            if (!selectedDrawingIds.includes(d.id)) return d;
            const next = { ...d, groupId: grpId };
            updatedRows.push(next);
            return next;
          })
        );
        setSelectedDrawingIds([]);
        const supabase = getSupabaseClient();
        if (supabase && profile && updatedRows.length > 0) {
          for (const d of updatedRows) {
            void supabase
              .from("drawings")
              .update({ styles_json: serializeDrawingStyles(d) })
              .eq("id", d.id)
              .eq("user_id", profile.id);
          }
        }
      },
      toggleDrawingGroupVisibility: (groupId) => {
        setDrawingGroups((prev) =>
          prev.map((g) => (g.id === groupId ? { ...g, visible: !g.visible } : g))
        );
      },
      toggleDrawingGroupLock: (groupId) => {
        setDrawingGroups((prev) =>
          prev.map((g) => (g.id === groupId ? { ...g, locked: !g.locked } : g))
        );
      },
      renameDrawingGroup: (groupId, name) => {
        const trimmed = name.trim();
        if (!trimmed) return;
        setDrawingGroups((prev) =>
          prev.map((g) => (g.id === groupId ? { ...g, name: trimmed } : g))
        );
      },
      ungroupDrawingGroup: (groupId) => {
        setDrawings((prev) => prev.map((d) => (d.groupId === groupId ? { ...d, groupId: undefined } : d)));
        setDrawingGroups((prev) => prev.filter((g) => g.id !== groupId));
      },
      deleteDrawingGroup: (groupId) => {
        setDrawings((prev) => {
          const toDelete = prev.filter((d) => d.groupId === groupId).map((d) => d.id);
          const supabase = getSupabaseClient();
          if (supabase && profile && toDelete.length > 0) {
            for (const did of toDelete) {
              void supabase.from("drawings").delete().eq("id", did).eq("user_id", profile.id);
            }
          }
          return prev.filter((d) => d.groupId !== groupId);
        });
        setDrawingGroups((prev) => prev.filter((g) => g.id !== groupId));
      },
      reorderDrawing: (id, direction) => {
        setDrawings((prev) => {
          const idx = prev.findIndex((d) => d.id === id);
          if (idx < 0) return prev;
          const next = [...prev];
          const [item] = next.splice(idx, 1);
          if (direction === "front") next.push(item);
          else if (direction === "back") next.unshift(item);
          else if (direction === "up") next.splice(Math.min(next.length, idx + 1), 0, item);
          else next.splice(Math.max(0, idx - 1), 0, item);
          return next;
        });
      },
      magnetEnabled,
      setMagnetEnabled,
      magnetMode,
      setMagnetMode,
      cycleMagnetMode,
      selectedTool,
      setSelectedTool: (tool) => {
        if (tool === "magnet") {
          cycleMagnetMode();
          return;
        }
        if (tool) {
          setActiveScriptToolIdState(null);
          setActiveScriptPointKeyState(null);
        }
        setSelectedToolState(tool);
      },
      activeScriptToolId,
      activeScriptPointKey,
      setActiveScriptToolId: (id, pointKey = null) => {
        if (id) setSelectedToolState(null);
        setActiveScriptToolIdState(id);
        setActiveScriptPointKeyState(id ? pointKey : null);
      },
      selectedDrawingId,
      setSelectedDrawingId,
      drawingPropertiesModalOpen,
      setDrawingPropertiesModalOpen,
      addDrawing: (drawing) => {
        const defStyle = defaultDrawingStyles[drawing.tool];
        const baseDrawing: Drawing = {
          ...drawing,
          symbol: drawing.symbol ?? symbol,
        };
        const styledDrawing: Drawing = defStyle
          ? {
              ...baseDrawing,
              color: defStyle.color ?? baseDrawing.color,
              lineWidth: defStyle.lineWidth ?? baseDrawing.lineWidth,
              lineStyle: defStyle.lineStyle ?? baseDrawing.lineStyle,
              fillColor: defStyle.fillColor ?? baseDrawing.fillColor,
              fillOpacity: defStyle.fillOpacity ?? baseDrawing.fillOpacity,
              fontSize: defStyle.fontSize ?? baseDrawing.fontSize,
              arrowHead: defStyle.arrowHead ?? baseDrawing.arrowHead,
              degree: defStyle.degree ?? baseDrawing.degree,
              fibLevels: defStyle.fibLevels ?? baseDrawing.fibLevels,
              showPriceOnYAxis: defStyle.showPriceOnYAxis ?? baseDrawing.showPriceOnYAxis,
              showStats: defStyle.showStats ?? baseDrawing.showStats,
              showMidline: defStyle.showMidline ?? baseDrawing.showMidline,
              fibReverse: defStyle.fibReverse ?? baseDrawing.fibReverse,
              fibLogScale: defStyle.fibLogScale ?? baseDrawing.fibLogScale,
              textVAlign: defStyle.textVAlign ?? baseDrawing.textVAlign,
              riskPct: defStyle.riskPct ?? baseDrawing.riskPct,
            }
          : baseDrawing;
        setUndoStack((prev) => [...prev, drawings]);
        setRedoStack([]);
        setDrawings((prev) => [...prev, styledDrawing]);
        const supabase = getSupabaseClient();
        if (supabase && profile) {
          void supabase.from("drawings").upsert({
            id: styledDrawing.id,
            user_id: profile.id,
            symbol: styledDrawing.symbol ?? symbol,
            timeframe,
            overlay_type: styledDrawing.tool,
            points_json: styledDrawing.points,
            styles_json: serializeDrawingStyles(styledDrawing),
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
            styles_json: serializeDrawingStyles(cloned),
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
          partial.textAlign !== undefined ||
          partial.degree !== undefined ||
          partial.extendLeft !== undefined ||
          partial.extendRight !== undefined ||
          partial.fibLevels !== undefined ||
          partial.groupId !== undefined ||
          partial.showPriceOnYAxis !== undefined ||
          partial.showStats !== undefined ||
          partial.showMidline !== undefined ||
          partial.fibReverse !== undefined ||
          partial.fibLogScale !== undefined ||
          partial.textVAlign !== undefined ||
          partial.riskPct !== undefined ||
          partial.accountSize !== undefined ||
          partial.fillColor !== undefined ||
          partial.fillOpacity !== undefined ||
          partial.fontSize !== undefined ||
          partial.arrowHead !== undefined
        ) {
          setUndoStack((prev) => [...prev.slice(-29), drawings]);
          setRedoStack([]);
        }
        let mergedStyles: Record<string, any> | null = null;
        setDrawings((prev) =>
          prev.map((d) => {
            if (d.id !== id) return d;
            const updated = { ...d, ...partial };
            mergedStyles = serializeDrawingStyles(updated);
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
              partial.textAlign !== undefined ||
              partial.degree !== undefined ||
              partial.extendLeft !== undefined ||
              partial.extendRight !== undefined ||
              partial.groupId !== undefined ||
              partial.showPriceOnYAxis !== undefined ||
              partial.showStats !== undefined ||
              partial.showMidline !== undefined ||
              partial.fibReverse !== undefined ||
              partial.fibLogScale !== undefined ||
              partial.textVAlign !== undefined ||
              partial.riskPct !== undefined ||
              partial.accountSize !== undefined ||
              partial.fillColor !== undefined ||
              partial.fillOpacity !== undefined ||
              partial.fontSize !== undefined ||
              partial.arrowHead !== undefined)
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
            nextStyles = serializeDrawingStyles(updated);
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
            .in("timeframe", [timeframe, "all"]);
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
                styles_json: serializeDrawingStyles(d),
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
                styles_json: serializeDrawingStyles(d),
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
      replayCutoffTs,
      setReplayCutoffTs,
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
              .map((s) => s.trim())
              .filter((s) => s.length > 0 && s.length <= 48)
              .map((s) => (s.startsWith("---") || s.startsWith("===") ? s : s.toUpperCase()))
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
        const clean = sym.trim();
        if (!clean || clean.length > 48) return;
        const normalized = clean.startsWith("---") || clean.startsWith("===")
          ? clean
          : clean.startsWith("CG:") || clean.startsWith("GT:") || clean.startsWith("cg:") || clean.startsWith("gt:")
            ? `${clean.slice(0, clean.indexOf(":") + 1).toUpperCase()}${clean.slice(clean.indexOf(":") + 1)}`
            : clean.toUpperCase();
        if (watchlist.some((w) => w.symbol === normalized)) return;
        setWatchlist((prev) => [...prev, { symbol: normalized, order: prev.length }]);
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
      alertLogs,
      alertsModalOpen,
      setAlertsModalOpen: setAlertsModalOpenState,
      prefillSymbol,
      setPrefillSymbol: setPrefillSymbolState,
      prefillAlertPrice,
      setPrefillAlertPrice,
      prefillDrawingId,
      setPrefillDrawingId,

      // auth & profile
      profile,
      setProfile: setProfileState,
      profileModalOpen,
      setProfileModalOpen,
      authLoading,
      signOut,
      refreshProfile,
      limitNotice,
      clearLimitNotice: () => setLimitNotice(null),

      // synced templates, notes & portfolio
      indicatorTemplates,
      saveIndicatorTemplate: (name) => {
        const clean = name.trim();
        if (!clean || activeIndicators.length === 0) return;
        const entry: IndicatorTemplate = {
          id: `tpl-${Date.now()}`,
          name: clean,
          items: activeIndicators.map((i) => ({
            defId: i.defId,
            visible: i.visible,
            panel: i.panel,
            params: i.params,
            color: i.color,
          })),
        };
        setIndicatorTemplates((prev) => [entry, ...prev.slice(0, 19)]);
      },
      deleteIndicatorTemplate: (id) => {
        setIndicatorTemplates((prev) => prev.filter((t) => t.id !== id));
      },
      symbolNotes,
      setSymbolNote: (sym, text) => {
        const clean = sym.trim().toUpperCase();
        if (!clean) return;
        setSymbolNotesState((prev) => ({ ...prev, [clean]: text }));
        const sb = getSupabaseClient();
        if (sb && profile) {
          void sb.from("symbol_notes").upsert(
            {
              user_id: profile.id,
              symbol: clean,
              note: text,
              updated_at: new Date().toISOString(),
            },
            { onConflict: "user_id,symbol" }
          );
        }
      },
      portfolioEntries,
      addPortfolioEntry: (entry) => {
        const cleanSym = entry.symbol.trim().toUpperCase();
        if (!cleanSym || !(entry.qty > 0) || !(entry.buyPrice > 0)) return;
        const id =
          typeof crypto !== "undefined" && crypto.randomUUID
            ? crypto.randomUUID()
            : `pf-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        const boughtAt = entry.boughtAt || new Date().toISOString();
        const fee = entry.fee !== undefined && Number.isFinite(entry.fee) && entry.fee >= 0 ? entry.fee : 0;
        const nextItem: PortfolioEntry = {
          id,
          symbol: cleanSym,
          qty: entry.qty,
          buyPrice: entry.buyPrice,
          boughtAt,
          fee: fee > 0 ? fee : undefined,
          sellPrice: entry.sellPrice && entry.sellPrice > 0 ? entry.sellPrice : undefined,
          closedAt: entry.closedAt || undefined,
          note: entry.note?.trim() || undefined,
        };
        setPortfolioEntries((prev) => [nextItem, ...prev]);
        const sb = getSupabaseClient();
        if (sb && profile) {
          void (async () => {
            const { error } = await sb.from("portfolio_lots").insert({
              id,
              user_id: profile.id,
              symbol: cleanSym,
              qty: entry.qty,
              buy_price: entry.buyPrice,
              bought_at: boughtAt,
              fee,
              sell_price: nextItem.sellPrice ?? null,
              closed_at: nextItem.closedAt ?? null,
              note: nextItem.note ?? null,
            });
            if (error) {
              // Fallback for pre-migration schemas without extended portfolio_lots columns
              await sb.from("portfolio_lots").insert({
                id,
                user_id: profile.id,
                symbol: cleanSym,
                qty: entry.qty,
                buy_price: entry.buyPrice,
              });
            }
          })();
        }
      },
      closePortfolioEntry: (id, sellPrice, closedAt) => {
        if (!Number.isFinite(sellPrice) || sellPrice <= 0) return;
        const closedIso = closedAt || new Date().toISOString();
        setPortfolioEntries((prev) =>
          prev.map((p) => (p.id === id ? { ...p, sellPrice, closedAt: closedIso } : p))
        );
        const sb = getSupabaseClient();
        if (sb && profile) {
          void sb
            .from("portfolio_lots")
            .update({ sell_price: sellPrice, closed_at: closedIso })
            .eq("id", id)
            .eq("user_id", profile.id);
        }
      },
      importPortfolioEntries: (entries) => {
        const items: PortfolioEntry[] = [];
        for (const entry of entries) {
          const cleanSym = (entry.symbol || "").trim().toUpperCase();
          if (!cleanSym || !(entry.qty > 0) || !(entry.buyPrice > 0)) continue;
          const id =
            typeof crypto !== "undefined" && crypto.randomUUID
              ? crypto.randomUUID()
              : `pf-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
          items.push({
            id,
            symbol: cleanSym,
            qty: entry.qty,
            buyPrice: entry.buyPrice,
            boughtAt: entry.boughtAt || new Date().toISOString(),
            fee: entry.fee && entry.fee > 0 ? entry.fee : undefined,
            sellPrice: entry.sellPrice && entry.sellPrice > 0 ? entry.sellPrice : undefined,
            closedAt: entry.closedAt || undefined,
            note: entry.note?.trim() || undefined,
          });
        }
        if (items.length === 0) return 0;
        setPortfolioEntries((prev) => [...items, ...prev]);
        const sb = getSupabaseClient();
        if (sb && profile) {
          void (async () => {
            const { error } = await sb.from("portfolio_lots").insert(
              items.map((it) => ({
                id: it.id,
                user_id: profile.id,
                symbol: it.symbol,
                qty: it.qty,
                buy_price: it.buyPrice,
                bought_at: it.boughtAt ?? null,
                fee: it.fee ?? 0,
                sell_price: it.sellPrice ?? null,
                closed_at: it.closedAt ?? null,
                note: it.note ?? null,
              }))
            );
            if (error) {
              await sb.from("portfolio_lots").insert(
                items.map((it) => ({
                  id: it.id,
                  user_id: profile.id,
                  symbol: it.symbol,
                  qty: it.qty,
                  buy_price: it.buyPrice,
                }))
              );
            }
          })();
        }
        return items.length;
      },
      removePortfolioEntry: (id) => {
        setPortfolioEntries((prev) => prev.filter((p) => p.id !== id));
        const sb = getSupabaseClient();
        if (sb && profile) {
          void sb
            .from("portfolio_lots")
            .delete()
            .eq("id", id)
            .eq("user_id", profile.id);
        }
      },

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
      deleteAIHistoryItem,
      aiAnalysis,
      aiLayerVisibility,
      setAILayerVisibility: (partial) => {
        setAILayerVisibilityState((prev) => ({ ...prev, ...partial }));
      },
      selectedAIOverlayId,
      setSelectedAIOverlayId,
      aiShowAlternateWave,
      setAIShowAlternateWave,
      aiShowAlternateHarmonic,
      setAIShowAlternateHarmonic,
      toggleAIZoneVisibility: (zoneId) => {
        setAIZonesState((prev) =>
          prev.map((z, idx) => ((z.id || `z-${idx}`) === zoneId ? { ...z, visible: z.visible === false } : z))
        );
        setAIAnalysisState((prev) =>
          prev
            ? {
                ...prev,
                zones: prev.zones.map((z, idx) =>
                  (z.id || `z-${idx}`) === zoneId ? { ...z, visible: z.visible === false } : z
                ),
              }
            : null
        );
      },
      setAIAnalysisPayload: (payload) => {
        setAIAnalysisState(payload);
        setSelectedAIOverlayId(null);
        setAIShowAlternateWave(false);
        setAIShowAlternateHarmonic(false);
        if (!payload) {
          setAIZonesState([]);
          setAIBiasState("neutral");
          setAISummaryAr("");
          setAISummaryEn("");
          setAIBannerVisible(false);
          if (typeof window !== "undefined") {
            try {
              localStorage.removeItem("mersadx:lastAI");
            } catch {
              // ignore
            }
          }
          return;
        }
        setAISchoolState(payload.school);
        const nextLayers = getDefaultLayersForSchool(payload.school);
        if (payload.school === "fibonacci" && payload.zones.length > 0) {
          nextLayers.zones = true;
        }
        setAILayerVisibilityState(nextLayers);
        setAIZonesState(payload.zones);
        setAIBiasState(payload.bias);
        setAISummaryAr(payload.summaryAr);
        setAISummaryEn(payload.summaryEn);
        setAIBannerVisible(true);
        if (typeof window !== "undefined") {
          try {
            localStorage.setItem(
              "mersadx:lastAI",
              JSON.stringify({
                zones: payload.zones,
                bias: payload.bias,
                summaryAr: payload.summaryAr,
                summaryEn: payload.summaryEn,
                payload,
              })
            );
          } catch {
            // ignore
          }
        }
      },
      setAIAnalysis: (zones, bias, summaryAr = "", summaryEn = "") => {
        setAIAnalysisState(null);
        setSelectedAIOverlayId(null);
        setAIZonesState(zones);
        setAIBiasState(bias);
        setAISummaryAr(summaryAr);
        setAISummaryEn(summaryEn);
        setAIBannerVisible(zones.length > 0 || Boolean(summaryAr || summaryEn));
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
        const cap = profile
          ? (TIER_LIMITS[profile.plan_tier]?.alerts ?? TIER_LIMITS.free.alerts)
          : TIER_LIMITS.free.alerts;
        if (alerts.length >= cap) {
          setLimitNotice(`alerts:${cap}`);
          return;
        }
        const id =
          typeof crypto !== "undefined" && crypto.randomUUID
            ? crypto.randomUUID()
            : `alert-${Date.now()}`;
        const alertTf = alert.timeframe ?? timeframe;
        const next: Alert = { ...alert, timeframe: alertTf, id, createdAt: Date.now(), triggered: false };
        setAlerts((prev) => [next, ...prev]);

        const supabase = getSupabaseClient();
        if (supabase && profile) {
          const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
          const dbScriptId = alert.scriptId && UUID_RE.test(alert.scriptId) ? alert.scriptId : null;
          const dbDrawingId = alert.drawingId && UUID_RE.test(alert.drawingId) ? alert.drawingId : null;
          const baseCfg =
            alert.scriptId && !dbScriptId
              ? { ...(alert.indicatorConfig ?? {}), localScriptId: alert.scriptId }
              : alert.indicatorConfig ?? null;
          const indCfg =
            typeof alert.expiresAt === "number" && Number.isFinite(alert.expiresAt)
              ? { ...(baseCfg ?? {}), _expiresAt: alert.expiresAt }
              : baseCfg;
          const mapped = conditionToDb(alert.condition, Boolean(alert.repeat));
          const serializedRules = alert.rulesJson?.rules?.length
            ? {
                mode: alert.rulesJson.mode,
                rules: alert.rulesJson.rules.slice(0, 4).map((r) => ({
                  condition: r.condition,
                  condition_type: conditionToDb(r.condition, false).condition_type,
                  target_value: r.value,
                  value: r.value,
                })),
              }
            : null;
          void supabase.from("alerts").insert({
            id,
            user_id: profile.id,
            symbol: alert.symbol,
            timeframe: alertTf,
            condition_type: mapped.condition_type,
            target_value: alert.value,
            repeat: mapped.repeat,
            webhook_url: alert.webhookUrl?.trim() || null,
            script_id: dbScriptId,
            drawing_id: dbDrawingId,
            indicator_config: indCfg,
            rules_json: serializedRules,
            watchlist_wide: Boolean(alert.watchlistWide),
            message: alert.customMessage?.trim() || mapped.message,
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
          const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
          const patch: Record<string, any> = {};
          if (partial.symbol !== undefined) patch.symbol = partial.symbol;
          if (partial.value !== undefined) patch.target_value = partial.value;
          if (partial.timeframe !== undefined) patch.timeframe = partial.timeframe;
          if (partial.webhookUrl !== undefined) patch.webhook_url = partial.webhookUrl.trim() || null;
          if (partial.drawingId !== undefined) {
            patch.drawing_id = partial.drawingId && UUID_RE.test(partial.drawingId) ? partial.drawingId : null;
          }
          if (partial.indicatorConfig !== undefined || partial.expiresAt !== undefined) {
            const baseCfg = partial.indicatorConfig ?? existing?.indicatorConfig ?? {};
            const merged = { ...baseCfg };
            if (partial.expiresAt !== undefined) {
              if (partial.expiresAt > 0) merged._expiresAt = partial.expiresAt;
              else delete merged._expiresAt;
            }
            patch.indicator_config = Object.keys(merged).length > 0 ? merged : null;
          }
          if (partial.scriptId !== undefined) {
            const dbSid = partial.scriptId && UUID_RE.test(partial.scriptId) ? partial.scriptId : null;
            patch.script_id = dbSid;
            if (partial.scriptId && !dbSid) {
              patch.indicator_config = {
                ...(patch.indicator_config ?? existing?.indicatorConfig ?? {}),
                localScriptId: partial.scriptId,
              };
            }
          }
          if (partial.watchlistWide !== undefined) patch.watchlist_wide = Boolean(partial.watchlistWide);
          if (partial.rulesJson !== undefined) {
            patch.rules_json = partial.rulesJson?.rules?.length
              ? {
                  mode: partial.rulesJson.mode,
                  rules: partial.rulesJson.rules.slice(0, 4).map((r) => ({
                    condition: r.condition,
                    condition_type: conditionToDb(r.condition, false).condition_type,
                    target_value: r.value,
                    value: r.value,
                  })),
                }
              : null;
          }
          const resolvedCustom =
            partial.customMessage !== undefined
              ? partial.customMessage.trim()
              : existing?.customMessage?.trim() ?? "";
          if (partial.condition !== undefined || partial.repeat !== undefined) {
            const cond = partial.condition ?? existing?.condition ?? "priceAbove";
            const rep = partial.repeat ?? Boolean(existing?.repeat);
            const mapped = conditionToDb(cond, rep);
            patch.condition_type = mapped.condition_type;
            patch.repeat = mapped.repeat;
            patch.message = resolvedCustom || mapped.message;
          } else if (partial.customMessage !== undefined) {
            patch.message =
              resolvedCustom ||
              conditionToDb(
                existing?.condition ?? "priceAbove",
                Boolean(existing?.repeat)
              ).message;
          }
          if (partial.active !== undefined || partial.triggered !== undefined || shouldResetTrigger) {
            patch.status = nextStatus;
          }
          if (Object.keys(patch).length > 0) {
            void supabase.from("alerts").update(patch).eq("id", id).eq("user_id", profile.id);
          }
        }
      },
      checkAlerts: (tickers, context) => {
        setAlerts((prev) => {
          let changed = false;
          const nowMs = Date.now();
          const next = prev.map((a) => {
            if (a.active && a.expiresAt && nowMs > a.expiresAt) {
              changed = true;
              const sbExp = getSupabaseClient();
              if (sbExp && profile) {
                void sbExp.from("alerts").update({ status: "paused" }).eq("id", a.id).eq("user_id", profile.id);
              }
              return { ...a, active: false };
            }
            if (!a.active || (a.triggered && !a.repeat)) return a;
            const candidateSymbols = a.watchlistWide
              ? Object.keys(tickers)
              : [a.symbol];

            const evaluateRuleForTicker = (tk: TickerView, cond: AlertCondition, val: number): boolean => {
              const prevP = prevAlertPriceRef.current[tk.symbol];
              if (cond === "priceAbove") return tk.lastPrice >= val;
              if (cond === "priceBelow") return tk.lastPrice <= val;
              if (cond === "cross") {
                return (
                  (prevP !== undefined &&
                    ((prevP < val && tk.lastPrice >= val) || (prevP > val && tk.lastPrice <= val))) ||
                  tk.lastPrice === val
                );
              }
              if (cond === "changeAbove") return tk.priceChangePercent >= val;
              if (cond === "changeBelow") return tk.priceChangePercent <= val;
              if (cond === "channelEnter" || cond === "channelExit") {
                let loBound = val * 0.99;
                let hiBound = val * 1.01;
                if (a.drawingId) {
                  const found = drawingsRef.current.find((d) => d.id === a.drawingId);
                  const pts = found?.points?.filter(
                    (p): p is { timestamp: number; value: number } =>
                      typeof p === "object" && p !== null && Number.isFinite(p.value)
                  );
                  if (pts && pts.length >= 2) {
                    loBound = Math.min(...pts.map((p) => p.value));
                    hiBound = Math.max(...pts.map((p) => p.value));
                  } else if (pts && pts.length === 1) {
                    loBound = pts[0].value * 0.995;
                    hiBound = pts[0].value * 1.005;
                  }
                }
                const nowInside = tk.lastPrice >= loBound && tk.lastPrice <= hiBound;
                const prevInside = prevP !== undefined ? prevP >= loBound && prevP <= hiBound : !nowInside;
                return cond === "channelEnter" ? !prevInside && nowInside : prevInside && !nowInside;
              }
              if (cond === "drawingTouch") {
                let targetPrice = val;
                if (a.drawingId) {
                  const found = drawingsRef.current.find((d) => d.id === a.drawingId);
                  const pts = found?.points?.filter(
                    (p): p is { timestamp: number; value: number } =>
                      typeof p === "object" && p !== null && Number.isFinite(p.value)
                  );
                  if (pts && pts.length >= 2 && pts[1].timestamp !== pts[0].timestamp) {
                    const slope = (pts[1].value - pts[0].value) / (pts[1].timestamp - pts[0].timestamp);
                    targetPrice = pts[0].value + slope * (nowMs - pts[0].timestamp);
                  } else if (pts && pts.length >= 1) {
                    targetPrice = pts[0].value;
                  }
                }
                const tol = Math.abs(targetPrice) * 0.0005;
                return (
                  (prevP !== undefined &&
                    ((prevP < targetPrice && tk.lastPrice >= targetPrice) ||
                      (prevP > targetPrice && tk.lastPrice <= targetPrice))) ||
                  Math.abs(tk.lastPrice - targetPrice) <= tol
                );
              }
              if (cond === "indicatorCross") {
                const cfg = a.indicatorConfig ?? {};
                const dir = String(cfg.direction || "both");
                const wantUp = dir === "up" || dir === "both";
                const wantDown = dir === "down" || dir === "both";
                const wantedName = String(cfg.indicatorName || "").toUpperCase();
                const period = Number(cfg.period) || (wantedName.includes("RSI") ? 14 : 20);
                const snap = chartActionsRef.current?.getSnapshot?.();
                if (snap && snap.symbol === tk.symbol && snap.bars.length >= 20 && wantedName) {
                  const closes = snap.bars.map((b) => b.close);
                  let pair: [number, number] | null = null;
                  if (wantedName.includes("RSI")) pair = computeWilderRsiLastTwo(closes, period);
                  else if (wantedName.includes("EMA")) pair = computeMaLastTwo(closes, "EMA", period);
                  else if (wantedName.includes("SMA") || wantedName === "MA") pair = computeMaLastTwo(closes, "SMA", period);
                  if (pair) {
                    const [vPrev, vCur] = pair;
                    const hitVal = wantedName.includes("EMA") || wantedName.includes("SMA") || wantedName === "MA" ? closes[closes.length - 1] : val;
                    if (wantedName.includes("RSI")) {
                      return (wantUp && vPrev < val && vCur >= val) || (wantDown && vPrev > val && vCur <= val);
                    }
                    const cPrev = closes[closes.length - 2];
                    return (
                      (wantUp && cPrev < vPrev && hitVal >= vCur) ||
                      (wantDown && cPrev > vPrev && hitVal <= vCur)
                    );
                  }
                }
                const indList = context?.indicatorsBySymbol?.[tk.symbol];
                const matchedInd = wantedName
                  ? indList?.find((x) => x.name.toUpperCase().includes(wantedName) || x.id.toUpperCase().includes(wantedName))
                  : indList?.[0];
                if (matchedInd?.history && matchedInd.history.length >= 2) {
                  const lastRow = matchedInd.history[matchedInd.history.length - 1] ?? {};
                  const prevRow = matchedInd.history[matchedInd.history.length - 2] ?? {};
                  const firstKey = Object.keys(lastRow).find(
                    (k) => typeof lastRow[k] === "number" && typeof prevRow[k] === "number"
                  );
                  if (firstKey) {
                    const vPrev = Number(prevRow[firstKey]);
                    const vCur = Number(lastRow[firstKey]);
                    return (wantUp && vPrev < val && vCur >= val) || (wantDown && vPrev > val && vCur <= val);
                  }
                }
                return (
                  prevP !== undefined &&
                  ((wantUp && prevP < val && tk.lastPrice >= val) ||
                    (wantDown && prevP > val && tk.lastPrice <= val))
                );
              }
              if (cond === "scriptAlert") {
                const setForSym = context?.scriptAlertsBySymbol?.[tk.symbol];
                if (setForSym) {
                  return a.scriptId ? setForSym.has(a.scriptId) : setForSym.size > 0;
                }
                if (a.scriptId || a.indicatorConfig?.localScriptId) {
                  const targetSid = a.scriptId || String(a.indicatorConfig?.localScriptId);
                  const found = customScriptsRef.current.find(
                    (s) => s.id === targetSid || s.scriptId === targetSid
                  );
                  return Boolean(found && (found.result.alerts?.length ?? 0) > 0);
                }
              }
              return false;
            };

            let matchedTicker: TickerView | undefined;
            for (const candSym of candidateSymbols) {
              const tk = tickers[candSym.split("#")[0]];
              if (!tk) continue;
              if (a.rulesJson?.rules?.length) {
                const subOk = a.rulesJson.rules.map((r) => evaluateRuleForTicker(tk, r.condition, r.value));
                if (a.rulesJson.mode === "any" ? subOk.some(Boolean) : subOk.every(Boolean)) {
                  matchedTicker = tk;
                  break;
                }
              } else if (evaluateRuleForTicker(tk, a.condition, a.value)) {
                matchedTicker = tk;
                break;
              }
            }
            const t = tickers[a.symbol.split("#")[0]];
            if (!t && !matchedTicker) return a;
            const fired = Boolean(matchedTicker);
            if (fired && !a.triggered) {
              changed = true;
              const supabase = getSupabaseClient();
              if (supabase && profile) {
                const nowIso = new Date().toISOString();
                void supabase
                  .from("alerts")
                  .update(
                    a.repeat
                      ? { triggered_at: nowIso, last_triggered_at: nowIso }
                      : { status: "triggered", triggered_at: nowIso, last_triggered_at: nowIso }
                  )
                  .eq("id", a.id)
                  .eq("user_id", profile.id);
              }
              return { ...a, triggered: true };
            }
            if (!fired && a.triggered && a.repeat) {
              changed = true;
              const supabase = getSupabaseClient();
              if (supabase && profile) {
                void supabase
                  .from("alerts")
                  .update({ status: "active" })
                  .eq("id", a.id)
                  .eq("user_id", profile.id);
              }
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
      recordAlertTrigger: (entry) => {
        const id =
          typeof crypto !== "undefined" && crypto.randomUUID
            ? crypto.randomUUID()
            : `alog-${Date.now()}`;
        const item: AlertLogEntry = {
          id,
          alertId: entry.alertId,
          symbol: entry.symbol,
          triggerPrice: entry.triggerPrice,
          message: entry.message,
          webhookStatus: entry.webhookStatus,
          deliveryChannel: entry.deliveryChannel ?? (entry.webhookStatus !== null ? "webhook" : "in_app"),
          deliveryStatus:
            entry.deliveryStatus ??
            (entry.webhookStatus === null
              ? "delivered"
              : entry.webhookStatus >= 200 && entry.webhookStatus < 400
                ? "delivered"
                : "failed"),
          deliveryError: entry.deliveryError ?? null,
          retryCount: entry.retryCount ?? 0,
          triggeredAt: Date.now(),
        };
        setAlertLogs((prev) => [item, ...prev.slice(0, 99)]);
        const supabase = getSupabaseClient();
        if (supabase && profile) {
          void supabase.from("alert_logs").insert({
            id,
            alert_id: entry.alertId,
            user_id: profile.id,
            symbol: entry.symbol,
            trigger_price: entry.triggerPrice,
            message: entry.message,
            webhook_status: entry.webhookStatus,
            delivery_channel: item.deliveryChannel,
            delivery_status: item.deliveryStatus,
            delivery_error: item.deliveryError,
            retry_count: item.retryCount,
          });
        }
      },
      clearAlertLogs: () => {
        setAlertLogs([]);
        try {
          localStorage.removeItem("mersadx:alertLogs");
        } catch {
          // ignore
        }
        const supabase = getSupabaseClient();
        if (supabase && profile) {
          void supabase.from("alert_logs").delete().eq("user_id", profile.id);
        }
      },
      indicatorsModalOpen,
      setIndicatorsModalOpen: setIndicatorsModalOpenState,
      symbolSearchOpen,
      setSymbolSearchOpen: setSymbolSearchOpenState,
      symbolSearchPrefill,
      setSymbolSearchPrefill,
      authModalOpen,
      authModalMode,
      setAuthModalOpen,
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
      activePaneIndex,
      setActivePaneIndex,
      syncSplitCrosshair,
      setSyncSplitCrosshair,
      syncSplitRange,
      setSyncSplitRange,
      syncSplitDrawings,
      setSyncSplitDrawings,
      syncSplitSymbol,
      setSyncSplitSymbol,
      paneSymbols,
      setPaneSymbols,
      paneTimeframes,
      setPaneTimeframes,
      paneChartTypes,
      setPaneChartTypes,
      paneIndicators,
      setPaneIndicators,
      syncStatus,
      lastSyncedAt,
      forceCloudSync,
      applyLiveChartSnapshot: (snap) => {
        if (Array.isArray(snap.activeIndicators)) setActiveIndicators(snap.activeIndicators);
        if (Array.isArray(snap.drawings)) setDrawings(snap.drawings);
      },

      paperTerminalOpen,
      setPaperTerminalOpen: setPaperTerminalOpenState,
      paperTerminalTab,
      setPaperTerminalTab,
      quickTradeVisible,
      setQuickTradeVisible: setQuickTradeVisibleState,
      paperAccount,
      paperOrders,
      paperLeverage,
      setPaperLeverage,
      paperCommissionPct,
      setPaperCommissionPct,
      paperSpreadBps,
      setPaperSpreadBps,
      paperSlippageBps,
      setPaperSlippageBps,
      placePaperOrder: ({
        symbol: sym,
        side,
        orderType,
        qty,
        marketPrice,
        limitPrice,
        sl,
        tp,
        trailingStop,
        note,
        setupTag,
        mistakeTag,
        leverage,
        commissionPct,
        spreadBps,
        slippageBps,
      }) => {
        if (!Number.isFinite(qty) || qty <= 0) return null;
        const cleanSym = sym.trim().toUpperCase();
        const isImmediate = orderType === "market";
        const effLev = Math.max(1, Math.min(20, Math.round(leverage ?? paperLeverageRef.current)));
        const effCommPct = Math.max(0, Math.min(0.5, commissionPct ?? paperCommissionPctRef.current));
        const effSpreadBps = Math.max(0, Math.min(100, spreadBps ?? paperSpreadBpsRef.current));
        const effSlippageBps = Math.max(0, Math.min(100, slippageBps ?? paperSlippageBpsRef.current));
        const rawPrice = isImmediate ? marketPrice : Number(limitPrice || marketPrice);
        if (!Number.isFinite(rawPrice) || rawPrice <= 0) return null;
        const execPrice = isImmediate
          ? applyPaperSpreadSlippage(rawPrice, side, true, effSpreadBps, effSlippageBps)
          : rawPrice;
        const reqMargin = calcPaperMarginRequired(execPrice, qty, effLev);
        const usedMargin = calcOpenMarginUsed(paperOrdersRef.current);
        const freeMargin = Math.max(0, paperAccountRef.current.balance - usedMargin);
        if (isImmediate && reqMargin > freeMargin + 1e-6) {
          return null;
        }
        const validSl = typeof sl === "number" && Number.isFinite(sl) && sl > 0 ? sl : undefined;
        const slDist = validSl
          ? Math.abs(execPrice - validSl)
          : trailingStop
            ? execPrice * 0.01
            : undefined;
        const effSl = validSl ?? (trailingStop && slDist ? (side === "buy" ? execPrice - slDist : execPrice + slDist) : undefined);
        const openFee = isImmediate ? execPrice * qty * (effCommPct / 100) : 0;
        const liqPrice = calcPaperLiquidationPrice(execPrice, side, effLev);
        const id = typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `po-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        const nextOrder: PaperOrder = {
          id,
          symbol: cleanSym,
          side,
          orderType,
          qty,
          entryPrice: execPrice,
          limitPrice: isImmediate ? undefined : execPrice,
          sl: effSl,
          initialSl: effSl,
          tp: typeof tp === "number" && Number.isFinite(tp) && tp > 0 ? tp : undefined,
          trailingStop: Boolean(trailingStop),
          trailingDistance: trailingStop && slDist ? slDist : undefined,
          note: note?.trim() || undefined,
          setupTag: setupTag?.trim() || undefined,
          mistakeTag: mistakeTag?.trim() || undefined,
          leverage: effLev,
          commissionPaid: openFee > 0 ? Number(openFee.toFixed(4)) : 0,
          spreadBps: effSpreadBps,
          slippageBps: effSlippageBps,
          liquidationPrice: liqPrice,
          status: isImmediate ? "open" : "pending",
          createdAt: Date.now(),
        };
        const nextOrders = [nextOrder, ...paperOrdersRef.current];
        paperOrdersRef.current = nextOrders;
        setPaperOrders(nextOrders);
        const supabase = getSupabaseClient();
        if (openFee > 0) {
          const nextBal = Math.max(0, paperAccountRef.current.balance - openFee);
          const nextAcct = { ...paperAccountRef.current, balance: nextBal };
          paperAccountRef.current = nextAcct;
          setPaperAccount(nextAcct);
          syncPaperAccountToSupabase(supabase, profile?.id, nextAcct);
        }
        if (supabase && profile) {
          insertPaperOrderToSupabase(supabase, profile.id, nextOrder);
        }
        return id;
      },
      updatePaperOrder: (id, patch) => {
        const nextOrders = paperOrdersRef.current.map((o) => {
          if (o.id !== id) return o;
          const nextSl = patch.sl !== undefined ? (patch.sl > 0 ? patch.sl : undefined) : o.sl;
          const nextTp = patch.tp !== undefined ? (patch.tp > 0 ? patch.tp : undefined) : o.tp;
          return {
            ...o,
            ...patch,
            sl: nextSl,
            initialSl: o.initialSl ?? nextSl,
            tp: nextTp,
            trailingDistance:
              o.trailingStop && nextSl ? Math.abs((patch.entryPrice ?? o.entryPrice) - nextSl) : o.trailingDistance,
          };
        });
        paperOrdersRef.current = nextOrders;
        setPaperOrders(nextOrders);
        const supabase = getSupabaseClient();
        const targetOrder = paperOrdersRef.current.find((o) => o.id === id);
        if (supabase && profile) {
          const dbPatch: Record<string, any> = {};
          if (patch.sl !== undefined) dbPatch.sl = patch.sl > 0 ? patch.sl : null;
          if (patch.tp !== undefined) dbPatch.tp = patch.tp > 0 ? patch.tp : null;
          if (patch.entryPrice !== undefined) dbPatch.entry_price = patch.entryPrice;
          if (patch.limitPrice !== undefined) dbPatch.limit_price = patch.limitPrice;
          if (patch.note !== undefined) dbPatch.note = patch.note;
          const nextSlVal = patch.sl !== undefined ? (patch.sl > 0 ? patch.sl : undefined) : targetOrder?.sl;
          if (targetOrder?.trailingStop && nextSlVal && nextSlVal > 0) {
            dbPatch.trailing_distance = Math.abs((patch.entryPrice ?? targetOrder.entryPrice) - nextSlVal);
          }
          if (Object.keys(dbPatch).length > 0) {
            void supabase.from("paper_orders").update(dbPatch).eq("id", id).eq("user_id", profile.id);
          }
        }
      },
      closePaperOrder: (id, exitPrice) => {
        if (!Number.isFinite(exitPrice) || exitPrice <= 0) return;
        const target = paperOrdersRef.current.find((o) => o.id === id && o.status === "open");
        if (!target) return;
        const rawPnl = (target.side === "buy" ? exitPrice - target.entryPrice : target.entryPrice - exitPrice) * target.qty;
        const exitFee = exitPrice * target.qty * (paperCommissionPctRef.current / 100);
        const totalComm = Number(((target.commissionPaid ?? 0) + exitFee).toFixed(4));
        const pnl = rawPnl - exitFee;
        const closedAt = Date.now();
        const rRounded = computePaperRMultiple(target, exitPrice);

        const nextOrders = paperOrdersRef.current.map((o) =>
          o.id === id && o.status === "open"
            ? { ...o, status: "closed" as const, exitPrice, realizedPnl: pnl, commissionPaid: totalComm, rMultiple: rRounded, closedAt }
            : o
        );
        paperOrdersRef.current = nextOrders;
        setPaperOrders(nextOrders);

        const nextBal = Math.max(0, paperAccountRef.current.balance + pnl);
        const nextAcct = { ...paperAccountRef.current, balance: nextBal };
        paperAccountRef.current = nextAcct;
        setPaperAccount(nextAcct);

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
          syncPaperAccountToSupabase(supabase, profile.id, nextAcct);
        }
      },
      reversePaperOrder: (id, exitPrice) => {
        if (!Number.isFinite(exitPrice) || exitPrice <= 0) return;
        const target = paperOrdersRef.current.find((o) => o.id === id && o.status === "open");
        if (!target) return;
        const rawPnl = (target.side === "buy" ? exitPrice - target.entryPrice : target.entryPrice - exitPrice) * target.qty;
        const exitFee = exitPrice * target.qty * (paperCommissionPctRef.current / 100);
        const totalComm = Number(((target.commissionPaid ?? 0) + exitFee).toFixed(4));
        const pnl = rawPnl - exitFee;
        const closedAt = Date.now();
        const rRounded = computePaperRMultiple(target, exitPrice);
        const nextSide: PaperOrderSide = target.side === "buy" ? "sell" : "buy";
        const revId = typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `po-rev-${closedAt}`;
        const reversedOrder: PaperOrder = {
          id: revId,
          symbol: target.symbol,
          side: nextSide,
          orderType: "market",
          qty: target.qty,
          entryPrice: exitPrice,
          sl: target.tp,
          initialSl: target.tp,
          tp: target.sl,
          leverage: target.leverage ?? paperLeverageRef.current,
          commissionPaid: Number((exitPrice * target.qty * (paperCommissionPctRef.current / 100)).toFixed(4)),
          note: target.note ? `${target.note} [Reversed]` : "Reversed position",
          setupTag: target.setupTag,
          status: "open",
          createdAt: closedAt,
        };
        const nextOrders = [
          reversedOrder,
          ...paperOrdersRef.current.map((o) =>
            o.id === id && o.status === "open"
              ? { ...o, status: "closed" as const, exitPrice, realizedPnl: pnl, commissionPaid: totalComm, rMultiple: rRounded, closedAt }
              : o
          ),
        ];
        paperOrdersRef.current = nextOrders;
        setPaperOrders(nextOrders);
        const revOpenFee = reversedOrder.commissionPaid ?? 0;
        const nextBal = Math.max(0, paperAccountRef.current.balance + pnl - revOpenFee);
        const nextAcct = { ...paperAccountRef.current, balance: nextBal };
        paperAccountRef.current = nextAcct;
        setPaperAccount(nextAcct);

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
          void supabase.from("paper_orders").insert({
            id: revId,
            user_id: profile.id,
            symbol: reversedOrder.symbol,
            side: reversedOrder.side,
            order_type: "market",
            qty: reversedOrder.qty,
            entry_price: exitPrice,
            limit_price: null,
            sl: reversedOrder.sl ?? null,
            tp: reversedOrder.tp ?? null,
            trailing_stop: false,
            trailing_distance: null,
            note: reversedOrder.note ?? null,
            status: "open",
          });
          syncPaperAccountToSupabase(supabase, profile.id, nextAcct);
        }
      },
      closeAllPaperOrders: (pricesBySymbol) => {
        const openList = paperOrdersRef.current.filter((o) => o.status === "open");
        if (openList.length === 0) return;
        const closedAt = Date.now();
        let balDelta = 0;
        const supabase = getSupabaseClient();
        const nextOrders = paperOrdersRef.current.map((o) => {
          if (o.status !== "open") return o;
          const exitPrice = pricesBySymbol[o.symbol] || o.entryPrice;
          const rawPnl = (o.side === "buy" ? exitPrice - o.entryPrice : o.entryPrice - exitPrice) * o.qty;
          const exitFee = exitPrice * o.qty * (paperCommissionPctRef.current / 100);
          const totalComm = Number(((o.commissionPaid ?? 0) + exitFee).toFixed(4));
          const pnl = rawPnl - exitFee;
          balDelta += pnl;
          const rRounded = computePaperRMultiple(o, exitPrice);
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
              .eq("id", o.id)
              .eq("user_id", profile.id);
          }
          return { ...o, status: "closed" as const, exitPrice, realizedPnl: pnl, commissionPaid: totalComm, rMultiple: rRounded, closedAt };
        });
        paperOrdersRef.current = nextOrders;
        setPaperOrders(nextOrders);
        const nextBal = Math.max(0, paperAccountRef.current.balance + balDelta);
        const nextAcct = { ...paperAccountRef.current, balance: nextBal };
        paperAccountRef.current = nextAcct;
        setPaperAccount(nextAcct);
        syncPaperAccountToSupabase(supabase, profile?.id, nextAcct);
      },
      partialClosePaperOrder: (id, fraction, exitPrice) => {
        if (!Number.isFinite(exitPrice) || exitPrice <= 0 || fraction <= 0 || fraction >= 1) return;
        const target = paperOrdersRef.current.find((o) => o.id === id && o.status === "open");
        if (!target) return;
        const closeQty = Number((target.qty * fraction).toFixed(8));
        const remQty = Number((target.qty - closeQty).toFixed(8));
        if (closeQty <= 0 || remQty <= 0) return;

        const pnl = (target.side === "buy" ? exitPrice - target.entryPrice : target.entryPrice - exitPrice) * closeQty;
        const slRef = target.initialSl ?? target.sl;
        const slDist = slRef ? Math.abs(target.entryPrice - slRef) : (target.trailingDistance ?? 0);
        const rMult = slDist > 0 ? (target.side === "buy" ? exitPrice - target.entryPrice : target.entryPrice - exitPrice) / slDist : undefined;
        const rRounded = rMult !== undefined ? Number(rMult.toFixed(2)) : undefined;
        const closedAt = Date.now();
        const childId = typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `po-pc-${closedAt}`;
        const closedPiece: PaperOrder = {
          ...target,
          id: childId,
          qty: closeQty,
          status: "closed",
          exitPrice,
          realizedPnl: pnl,
          rMultiple: rRounded,
          note: target.note ? `${target.note} (${Math.round(fraction * 100)}%)` : `${Math.round(fraction * 100)}% Partial`,
          closedAt,
        };

        const nextOrders = [
          closedPiece,
          ...paperOrdersRef.current.map((o) => (o.id === id ? { ...o, qty: remQty } : o)),
        ];
        paperOrdersRef.current = nextOrders;
        setPaperOrders(nextOrders);

        const nextBal = Math.max(0, paperAccountRef.current.balance + pnl);
        const nextAcct = { ...paperAccountRef.current, balance: nextBal };
        paperAccountRef.current = nextAcct;
        setPaperAccount(nextAcct);

        const supabase = getSupabaseClient();
        if (supabase && profile) {
          void supabase.from("paper_orders").update({ qty: remQty }).eq("id", id).eq("user_id", profile.id);
          void supabase.from("paper_orders").insert({
            id: childId,
            user_id: profile.id,
            symbol: closedPiece.symbol,
            side: closedPiece.side,
            order_type: closedPiece.orderType,
            qty: closeQty,
            entry_price: closedPiece.entryPrice,
            sl: closedPiece.sl ?? null,
            tp: closedPiece.tp ?? null,
            status: "closed",
            exit_price: exitPrice,
            realized_pnl: pnl,
            r_multiple: rRounded ?? null,
            note: closedPiece.note ?? null,
            closed_at: new Date(closedAt).toISOString(),
          });
          void supabase.from("paper_accounts").upsert({
            user_id: profile.id,
            balance: nextBal,
            initial_balance: nextAcct.initialBalance,
            updated_at: new Date().toISOString(),
          }, { onConflict: "user_id" });
        }
      },
      cancelPaperOrder: (id) => {
        const nextOrders = paperOrdersRef.current.map((o) =>
          o.id === id && o.status === "pending" ? { ...o, status: "cancelled" as const } : o
        );
        paperOrdersRef.current = nextOrders;
        setPaperOrders(nextOrders);
        const supabase = getSupabaseClient();
        if (supabase && profile) {
          void supabase.from("paper_orders").update({ status: "cancelled" }).eq("id", id).eq("user_id", profile.id);
        }
      },
      resetPaperAccount: (initialBalance = 10000) => {
        const cap = Math.max(100, initialBalance);
        const nextAcct = { balance: cap, initialBalance: cap };
        paperAccountRef.current = nextAcct;
        paperOrdersRef.current = [];
        setPaperAccount(nextAcct);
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
        let runningUsedMargin = calcOpenMarginUsed(paperOrdersRef.current);
        const dbOrderPatches: Array<{ id: string; patch: Record<string, any> }> = [];
        const nextOrders = paperOrdersRef.current.map((o) => {
          if (o.symbol !== clean) return o;
          const lev = Math.max(1, Math.min(20, Math.round(o.leverage ?? paperLeverageRef.current)));
          const spreadBps = o.spreadBps ?? paperSpreadBpsRef.current;
          const slippageBps = o.slippageBps ?? paperSlippageBpsRef.current;
          if (o.status === "pending") {
            const trigger = o.limitPrice ?? o.entryPrice;
            const fillHit =
              o.orderType === "limit"
                ? o.side === "buy" ? lo <= trigger : hi >= trigger
                : o.side === "buy" ? hi >= trigger : lo <= trigger;
            if (fillHit) {
              const fillPrice =
                o.orderType === "stop"
                  ? applyPaperSpreadSlippage(trigger, o.side, true, spreadBps, slippageBps)
                  : trigger;
              const reqMargin = calcPaperMarginRequired(fillPrice, o.qty, lev);
              const freeMargin = Math.max(0, paperAccountRef.current.balance + balanceDelta - runningUsedMargin);
              if (reqMargin > freeMargin + 1e-6) {
                mutated = true;
                dbOrderPatches.push({ id: o.id, patch: { status: "cancelled", close_reason: "insufficient_margin" } });
                return { ...o, status: "cancelled" as const, closeReason: "insufficient_margin" as const };
              }
              runningUsedMargin += reqMargin;
              const openFee = fillPrice * o.qty * (paperCommissionPctRef.current / 100);
              if (openFee > 0) balanceDelta -= openFee;
              const liqPrice = calcPaperLiquidationPrice(fillPrice, o.side, lev);
              mutated = true;
              dbOrderPatches.push({
                id: o.id,
                patch: {
                  status: "open",
                  entry_price: fillPrice,
                  leverage: lev,
                  liquidation_price: liqPrice ?? null,
                  commission_paid: Number(((o.commissionPaid ?? 0) + openFee).toFixed(4)),
                },
              });
              return {
                ...o,
                status: "open" as const,
                entryPrice: fillPrice,
                leverage: lev,
                liquidationPrice: liqPrice,
                commissionPaid: Number(((o.commissionPaid ?? 0) + openFee).toFixed(4)),
              };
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
            const liqPrice = o.liquidationPrice ?? calcPaperLiquidationPrice(o.entryPrice, o.side, lev);
            const liqHit = liqPrice !== undefined && (o.side === "buy" ? lo <= liqPrice : hi >= liqPrice);
            const slHit = nextSl !== undefined && (o.side === "buy" ? lo <= nextSl : hi >= nextSl);
            const tpHit = o.tp !== undefined && (o.side === "buy" ? hi >= o.tp : lo <= o.tp);
            if (liqHit || slHit || tpHit) {
              const closeReason = liqHit ? ("liquidation" as const) : slHit ? ("sl" as const) : ("tp" as const);
              const baseExit = liqHit ? liqPrice! : slHit ? nextSl! : o.tp!;
              const exitP = liqHit
                ? baseExit
                : applyPaperSpreadSlippage(baseExit, o.side, false, spreadBps, slippageBps);
              const rawPnl = (o.side === "buy" ? exitP - o.entryPrice : o.entryPrice - exitP) * o.qty;
              const exitFee = exitP * o.qty * (paperCommissionPctRef.current / 100);
              const pnl = rawPnl - exitFee;
              const totalComm = Number(((o.commissionPaid ?? 0) + exitFee).toFixed(4));
              const slRef = o.initialSl ?? o.sl;
              const slDist = slRef ? Math.abs(o.entryPrice - slRef) : (o.trailingDistance ?? 0);
              const rMult = slDist > 0 ? (o.side === "buy" ? exitP - o.entryPrice : o.entryPrice - exitP) / slDist : undefined;
              const rRounded = rMult !== undefined ? Number(rMult.toFixed(2)) : undefined;
              const closedAt = Date.now();
              balanceDelta += pnl;
              runningUsedMargin = Math.max(0, runningUsedMargin - calcPaperMarginRequired(o.entryPrice, o.qty, lev));
              mutated = true;
              dbOrderPatches.push({
                id: o.id,
                patch: {
                  sl: nextSl ?? null,
                  status: "closed",
                  exit_price: exitP,
                  realized_pnl: pnl,
                  commission_paid: totalComm,
                  r_multiple: rRounded ?? null,
                  close_reason: closeReason,
                  closed_at: new Date(closedAt).toISOString(),
                },
              });
              return {
                ...o,
                sl: nextSl,
                status: "closed" as const,
                exitPrice: exitP,
                realizedPnl: pnl,
                commissionPaid: totalComm,
                rMultiple: rRounded,
                closeReason,
                closedAt,
              };
            }
            if (nextSl !== o.sl) {
              dbOrderPatches.push({ id: o.id, patch: { sl: nextSl ?? null } });
              return { ...o, sl: nextSl };
            }
          }
          return o;
        });

        if (!mutated) return;
        paperOrdersRef.current = nextOrders;
        setPaperOrders(nextOrders);

        if (balanceDelta !== 0) {
          const nextBal = Math.max(0, paperAccountRef.current.balance + balanceDelta);
          const nextAcct = { ...paperAccountRef.current, balance: nextBal };
          paperAccountRef.current = nextAcct;
          setPaperAccount(nextAcct);
          syncPaperAccountToSupabase(getSupabaseClient(), profile?.id, nextAcct);
        }
        if (dbOrderPatches.length > 0) {
          const sb = getSupabaseClient();
          if (sb && profile) {
            for (const item of dbOrderPatches) {
              void sb
                .from("paper_orders")
                .update(item.patch)
                .eq("id", item.id)
                .eq("user_id", profile.id);
            }
          }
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
      surfaceStyle,
      uiDensity,
      locale,
      setLocale,
      gridVisible,
      sessionBreaksVisible,
      killzonesVisible,
      hoveredCandle,
      priceScaleMode,
      indicatorDefs,
      activeIndicators,
      favoriteIndicatorIds,
      legendVisible,
      candleUpColor,
      candleDownColor,
      glassCandles,
      gridStyle,
      gridOpacity,
      crosshairVisible,
      watermarkVisible,
      watermarkText,
      watermarkOpacity,
      watermarkLogo,
      countdownVisible,
      prevCloseVisible,
      extendedHoursVisible,
      macroEventsVisible,
      alertLinesVisible,
      alertSoundEnabled,
      appearanceTemplates,
      pinnedRightRailTabs,
      pipSymbols,
      onboardingDismissed,
      onboardingStepsDone,
      priceInverted,
      priceToBarLocked,
      priceAxisPosition,
      scalePriceOnly,
      renkoBoxSize,
      chartThemePreset,
      bidAskVisible,
      volumeOverlay,
      linkPaneTimeframe,
      simpleChartMode,
      mobileSimpleMode,
      mobileWatchlistOpen,
      setMobileWatchlistOpen,
      mobileDrawSheetOpen,
      setMobileDrawSheetOpen,
      mobileDateRangeOpen,
      setMobileDateRangeOpen,
      mobileAngleLock,
      pinnedTimeframes,
      drawingRailCollapsed,
      stayInDrawingMode,
      showDrawingPriceOnYAxis,
      zenMode,
      savedLayouts,
      customScripts,
      drawings,
      drawingsVisible,
      magnetEnabled,
      setMagnetEnabled,
      magnetMode,
      cycleMagnetMode,
      selectedTool,
      activeScriptToolId,
      activeScriptPointKey,
      selectedDrawingId,
      drawingPropertiesModalOpen,
      setDrawingPropertiesModalOpen,
      replayMode,
      replayVisibleCount,
      replayPlaying,
      replaySpeed,
      replayCutoffTs,
      replayPickingBar,
      watchlist,
      setWatchlist,
      watchlists,
      activeWatchlistId,
      symbolFlags,
      compareSymbols,
      indicatorsModalOpen,
      setIndicatorsModalOpenState,
      indicatorView,
      indicatorSource,
      indicatorCategory,
      selectedIndicator,
      selectedIndicatorInstanceId,
      selectedCustomScriptId,
      editingChartScriptId,
      strategyMarkersVisible,
      strategyEquityDocked,
      alerts,
      alertLogs,
      alertsModalOpen,
      setAlertsModalOpenState,
      symbolSearchOpen,
      setSymbolSearchOpenState,
      symbolSearchPrefill,
      setSymbolSearchPrefill,
      authModalOpen,
      authModalMode,
      setAuthModalOpen,
      shortcutsModalOpen,
      setShortcutsModalOpenState,
      scriptEditorOpen,
      setScriptEditorOpenState,
      scriptToEdit,
      prefillSymbol,
      profile,
      profileModalOpen,
      setProfileModalOpen,
      limitNotice,
      indicatorTemplates,
      symbolNotes,
      portfolioEntries,
      authLoading,
      signOut,
      refreshProfile,
      aiZones,
      aiBias,
      aiSummaryAr,
      aiSummaryEn,
      aiSchool,
      setAISchool,
      aiAnalysisLoading,
      aiBannerVisible,
      aiAnalysis,
      aiLayerVisibility,
      selectedAIOverlayId,
      aiShowAlternateWave,
      aiShowAlternateHarmonic,
      aiHistory,
      refreshAIHistory,
      deleteAIHistoryItem,
      undoStack,
      redoStack,
      connectionStatus,
      timeZone,
      workspaceName,
      paneSymbols,
      paneTimeframes,
      paneChartTypes,
      paneIndicators,
      activePaneIndex,
      syncSplitCrosshair,
      syncSplitRange,
      syncSplitDrawings,
      syncSplitSymbol,
      syncStatus,
      lastSyncedAt,
      forceCloudSync,
      paperTerminalOpen,
      paperTerminalTab,
      quickTradeVisible,
      paperAccount,
      paperOrders,
      paperLeverage,
      paperCommissionPct,
      paperSpreadBps,
      paperSlippageBps,
      setPaperLeverage,
      setPaperCommissionPct,
      setPaperSpreadBps,
      setPaperSlippageBps,
      prefillAlertPrice,
      setPrefillAlertPrice,
      prefillDrawingId,
      setPrefillDrawingId,
      allDrawingsLocked,
      favoriteDrawingTools,
      favoritesBarOpen,
      drawingTemplates,
      defaultDrawingStyles,
      selectedDrawingIds,
      drawingGroups,
      lockTerminalRails,
    ]
  );

  return <ChartContext.Provider value={value}>{children}</ChartContext.Provider>;
};

export const useChartStore = (): ChartState => {
  const ctx = React.useContext(ChartContext);
  if (!ctx) throw new Error("useChartStore must be used within ChartProvider");
  return ctx;
};
