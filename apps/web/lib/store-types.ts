"use client";

import type * as React from "react";
import type { TickerView } from "@mersadx/shared";
import type { ChartType, Timeframe, SplitLayout, ConnectionStatus, WatchlistItem, NamedWatchlist } from "@/lib/stores/market-store";
import type { PaperTerminalTab } from "@/lib/stores/paper-store";
import type { CustomChartScript, ScriptRuntimeMeta } from "@/lib/stores/custom-scripts-store";
import type { ActiveIndicator, IndicatorCategory, IndicatorDef, IndicatorSource, IndicatorTemplate, IndicatorView } from "@/lib/stores/indicator-store";
import type { Drawing, DrawingDefaultStyle, DrawingGroup, DrawingTemplate, DrawingTool, MagnetMode } from "@/lib/stores/drawing-store";
import type { Profile, AIAnalysis, Script } from "@/lib/supabase";
import type { PaperOrder, PaperOrderSide, PaperOrderType, PaperAccount } from "@/lib/paper-trading";
import type { EvalResult } from "@/lib/scripting/mersadscript/evaluator";
import type { AIAnalysisPayload, AILayerVisibility, AISchool, AIZone } from "@/lib/ai/types";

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
export type { PaperTerminalTab };
export type ChartThemePreset = "default" | "oled" | "midnight" | "paper";
export type PriceScaleMode = "normal" | "percentage" | "logarithm";

export const REPLAY_SPEEDS = [0.1, 0.25, 0.5, 1, 2, 5, 10, 25, 50, 100] as const;
export type ReplaySpeed = (typeof REPLAY_SPEEDS)[number];

export function computeReplayTickParams(speed: ReplaySpeed): {
  stepBars: number;
  intervalMs: number;
} {
  const stepBars = speed >= 50 ? Math.floor(speed / 12) : speed >= 25 ? 2 : 1;
  // 1x = 600ms/bar; 0.5x = 1200ms/bar; 0.25x = 2400ms/bar; 0.1x = 6000ms/bar
  const intervalMs = Math.max(40, Math.round(600 / speed));
  return { stepBars, intervalMs };
}

export const TIER_LIMITS: Record<
  string,
  { indicators: number; splitPanes: number; alerts: number; scripts: number }
> = {
  free: { indicators: 5, splitPanes: 1, alerts: 20, scripts: 2 },
  pro: { indicators: 15, splitPanes: 2, alerts: 200, scripts: 10 },
  premium: { indicators: 30, splitPanes: 8, alerts: 1000, scripts: Infinity },
};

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

export interface AlertPaperRelayConfig {
  enabled: boolean;
  side: "buy" | "sell";
  sizingMode: "fixed_qty" | "risk_pct";
  qty?: number;          // when sizingMode === "fixed_qty"
  riskPct?: number;      // when sizingMode === "risk_pct" (e.g. 1 = 1% equity)
  slPct?: number;        // optional SL distance % from trigger price
  tpPct?: number;        // optional TP distance % from trigger price
  cooldownSec?: number;  // default 60s idempotency guard
}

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
  paperRelay?: AlertPaperRelayConfig;
  webhookPayloadTemplate?: string;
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

export type RightRailTabId =
  | "watchlist"
  | "dom"
  | "screener"
  | "radar"
  | "qa"
  | "alerts"
  | "ai"
  | "objects"
  | "drawings"
  | "data"
  | "portfolio"
  | "news"
  | "calendar";

export const DEFAULT_PINNED_RIGHT_RAIL_TABS: RightRailTabId[] = [
  "watchlist",
  "dom",
  "radar",
  "qa",
  "drawings",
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

export interface HoveredCandleSnapshot {
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  changePct: number;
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
  updateCustomScriptResult: (
    id: string,
    result: EvalResult,
    timestamps?: number[],
    meta?: ScriptRuntimeMeta
  ) => void;
  setCustomScriptRuntimeError: (
    id: string,
    error: string | null,
    meta?: Omit<ScriptRuntimeMeta, "error">
  ) => void;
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
  setSelectedDrawingIds: (next: string[] | ((prev: string[]) => string[])) => void;
  toggleSelectDrawing: (id: string) => void;
  clearDrawingSelection: () => void;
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
  bulkUpdateDrawings: (ids: string[], partial: Partial<Drawing>) => number;
  removeDrawing: (id: string) => void;
  removeDrawings: (
    ids: string[],
    opts?: { includeLocked?: boolean }
  ) => { deletedIds: string[]; skippedLockedCount: number };
  deleteAllDrawingsOnSymbol: (opts?: { includeLocked?: boolean }) => {
    deletedIds: string[];
    skippedLockedCount: number;
  };
  deleteDrawingsOfType: (tool: DrawingTool, opts?: { includeLocked?: boolean }) => {
    deletedIds: string[];
    skippedLockedCount: number;
  };
  deleteAiPromotedDrawings: (
    targetSymbol?: string,
    opts?: { includeLocked?: boolean }
  ) => { deletedIds: string[]; skippedLockedCount: number };
  clearDrawingsAndAI: (opts?: { includeLocked?: boolean }) => {
    deletedIds: string[];
    skippedLockedCount: number;
  };
  toggleDrawing: (id: string) => void;
  clearDrawings: (opts?: { includeLocked?: boolean }) => {
    deletedIds: string[];
    skippedLockedCount: number;
  };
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
  replaySpeed: ReplaySpeed;
  setReplaySpeed: (speed: ReplaySpeed) => void;
  replayCutoffTs: number | null;
  setReplayCutoffTs: (ts: number | null) => void;
  replayPickingBar: boolean;
  setReplayPickingBar: (picking: boolean) => void;
  replayBlindMode: boolean;
  setReplayBlindMode: (blind: boolean) => void;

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
  selectedSchools: AISchool[];
  setSelectedSchools: (schools: readonly AISchool[]) => void;
  toggleSchool: (school: AISchool) => void;
  selectAllSchools: () => void;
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
