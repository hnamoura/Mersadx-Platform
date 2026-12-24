"use client";

import * as React from "react";
import { getAllowedLayerKeysForSchools } from "@/lib/ai/types";
import {
  klineWsUrl,
  isDelayedSymbol,
  formatAssetPrice,
  INTERVAL_MS_MAP,
  formatCountdown,
  stripSymbolWorkspaceTag,
  parseSymbolDescriptor,
  type Kline,
} from "@mersadx/shared";
import {
  fetchMarketCalendar,
  fetchUnifiedKlines,
  computePricePrecision,
  toEpochMs,
} from "@/lib/market-data";
import { getSupabaseClient } from "@/lib/supabase";
import { getApiBaseUrl } from "@/lib/api";
import { useChartStore, type ChartType, type ChartThemePreset, type DrawingTool, type SurfaceStyle } from "@/lib/store";
import {
  clusterMacroEventPins,
  clampContextMenuPosition,
  formatCompactVolume,
  getMarketStatusMeta,
  resolveCanvasPalette,
  snapToNearestEdge,
} from "@/lib/chart-visual";
import {
  canMoveToBreakEven,
  computeBracketDragPreview,
  validateBracketPrice,
  type BracketDragPreview,
} from "@/lib/chart-order-brackets";
import { getIndicatorName } from "@/lib/indicators";
import {
  Activity,
  ArrowRight,
  Brush,
  ChevronDown,
  ChevronUp,
  Circle,
  Code2,
  Columns2,
  Crosshair,
  Eye,
  EyeOff,
  GripVertical,
  Maximize2,
  Minimize2,
  Minus,
  Pencil,
  Ruler,
  Settings,
  SlidersHorizontal,
  Square,
  Star,
  TrendingUp,
  Triangle,
  Type,
  Undo2,
  Check,
  Compass,
  X,
} from "lucide-react";
import { solvePixelYCollisions } from "@/lib/ai/format";
import { getDrawingToolMeta } from "@/lib/drawing-catalog";
import { MobileBottomSheet } from "@/components/ui/MobileBottomSheet";
import {
  useIsMobileViewport,
  computeCandleInspectionMetrics,
  computeTapInspectCardPosition,
  computeInitialOffsetCrosshair,
  computeOffsetCrosshairPoint,
  computeMagnifierLoupePosition,
  type CandleInspectionMetrics,
} from "@/lib/mobile-chart-ux";
import type { MacroChartEvent } from "@/lib/paper-trading";
import { useLocale } from "@/lib/locale";
import { useUIStore } from "@/lib/stores/ui-store";
import { BarStatsStrip } from "@/components/chart/BarStatsStrip";
import {
  ensureCustomChartRegistrations,
  resolveIndicatorRegistration,
  resolveCalcParams,
} from "@/lib/chart-indicators";
import { findNearestMagnetTarget, snapAngle45Px } from "@/lib/drawing-pro";
import { isDrawingVisibleForTimeframe } from "@/lib/quant-indicators";
import {
  orderflowStreamManager,
  type OrderflowStreamSnapshot,
} from "@/lib/orderflow-stream-manager";
import { scriptEngine } from "@/lib/scripting/engine";
import { marketFeedBus } from "@/lib/market-feed-bus";
import {
  RECOVERY_COOLDOWN_MS,
  computeBackfillLimit,
  mergeBackfilledKlines,
  type GapRecoveryReason,
} from "@/lib/chart-gap-recovery";
import { loadOtherCandlesByRefs, loadOtherCandlesForScript } from "@/lib/scripting/other-loader";
import type { EvalResult, ScriptPanelOutput } from "@/lib/scripting/mersadscript/evaluator";
import { useToast } from "@/lib/toast";

import {
  PRIMARY_CHART_ID,
  fnv1aHash,
  hexToRgbaAlpha,
  isGlassCandleChartType,
  TOOL_TO_OVERLAY,
  TWO_STEP_DRAG_TOOLS,
  normalizeDrawingPoints,
  roundAssetValue,
  transformChartKlines,
  stepTransformedTick,
  toChartData,
  isCryptoOrderflowSymbol,
  connectWithBackoff,
  buildChartStyles,
  type KLineChartAdapterProps,
} from "@/components/chart/chart-adapter-utils";
export { buildChartStyles };

let kcLocaleRegistered = false;

export const KLineChartAdapter: React.FC<KLineChartAdapterProps> = ({
  symbol,
  interval,
  chartType,
  height = "100%",
  width = "100%",
  paneId = PRIMARY_CHART_ID,
  paneIndex = 0,
  isPrimary = true,
  isFocusedPane = true,
  headerRight,
  paneControls,
  onChartReady,
}) => {
  const containerRef = React.useRef<HTMLDivElement>(null);
  const chartRef = React.useRef<any>(null);
  const disposeRef = React.useRef<(() => void) | null>(null);
  const [chartReadyTick, setChartReadyTick] = React.useState(0);
  const [scriptEvalTick, setScriptEvalTick] = React.useState(0);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const allKlinesRef = React.useRef<Kline[]>([]);
  const loadedBarsMetaRef = React.useRef<{ symbol: string; interval: string } | null>(null);
  const loadKlinesRef = React.useRef<((endTime?: number) => Promise<Kline[]>) | null>(null);
  const activeDrawIdRef = React.useRef<string | null>(null);
  const renderedIndMapRef = React.useRef<
    Map<string, { kcId: string; paneId: string; selectKey: string }>
  >(new Map());
  const renderedScriptMapRef = React.useRef<
    Map<string, { kcId: string; overlay: boolean; seriesSig: string }>
  >(new Map());
  const renderedCompareMapRef = React.useRef<Map<string, string>>(new Map());
  const wsSubscribeRef = React.useRef<{
    subscribeBar: (params: any) => void;
    unsubscribeBar: () => void;
  } | null>(null);
  const renderedEvalSigRef = React.useRef<Map<string, string>>(new Map());
  const inflightEvalSigRef = React.useRef<Map<string, string>>(new Map());
  const scriptRunGenRef = React.useRef<Map<string, number>>(new Map());
  const notifiedScriptErrsRef = React.useRef<Map<string, string>>(new Map());
  const barsLoadSeqRef = React.useRef<number>(0);
  const replayVisibleCountRef = React.useRef<number>(50);
  const notifiedScriptAlertsRef = React.useRef<Set<string>>(new Set());
  const [paneScriptResults, setPaneScriptResults] = React.useState<
    Record<string, { result: EvalResult; timestamps: number[] }>
  >({});

  const {
    symbol: storeSymbol,
    theme,
    surfaceStyle,
    uiDensity,
    legendVisible,
    gridVisible,
    sessionBreaksVisible,
    killzonesVisible,
    setHoveredCandle,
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
    priceScaleMode,
    setPriceScaleMode,
    priceInverted,
    priceToBarLocked,
    priceAxisPosition,
    scalePriceOnly,
    renkoBoxSize,
    chartThemePreset,
    bidAskVisible,
    volumeOverlay,
    candleUpColor,
    candleDownColor,
    glassCandles,
    stayInDrawingMode,
    timeZone,
    favoriteDrawingTools,
    favoritesBarOpen,
    paperOrders,
    paperAccount,
    placePaperOrder,
    updatePaperOrder,
    closePaperOrder,
    reversePaperOrder,
    cancelPaperOrder,
    quickTradeVisible,
    setQuickTradeVisible,
    evaluatePaperTick,
    activeIndicators,
    paneIndicators,
    indicatorDefs,
    toggleIndicator,
    removeIndicator,
    reorderIndicator,
    setSelectedIndicator,
    setSelectedIndicatorInstanceId,
    setIndicatorsModalOpen,
    customScripts,
    toggleCustomScript,
    removeCustomScriptFromChart,
    reorderCustomScripts,
    updateCustomScriptInputs,
    updateCustomScriptResult,
    setCustomScriptRuntimeError,
    updateCustomScriptSource,
    setSelectedCustomScriptId,
    openCustomScriptEditor,
    strategyMarkersVisible,
    activeScriptToolId,
    activeScriptPointKey,
    setActiveScriptToolId,
    compareSymbols,
    aiZones,
    aiAnalysis,
    aiLayerVisibility: aiLayerVisibilityRaw,
    selectedSchools,
    selectedAIOverlayId,
    setSelectedAIOverlayId,
    aiShowAlternateWave,
    aiShowAlternateHarmonic,
    alerts,
    addAlert,
    updateAlert,
    setPrefillSymbol,
    setPrefillAlertPrice,
    setPrefillDrawingId,
    setAlertsModalOpen,
    drawings,
    drawingsVisible,
    allDrawingsLocked,
    drawingGroups,
    setDrawingsVisible,
    showDrawingPriceOnYAxis,
    selectedTool,
    setSelectedTool,
    selectedDrawingId,
    selectedDrawingIds,
    setSelectedDrawingId,
    setSelectedDrawingIds,
    clearDrawingSelection,
    setDrawingPropertiesModalOpen,
    addDrawing,
    cloneDrawing,
    updateDrawing,
    removeDrawing,
    deleteDrawingsOfType,
    deleteAllDrawingsOnSymbol,
    toggleSelectDrawing,
    magnetEnabled,
    magnetMode,
    replayMode,
    replayVisibleCount,
    setReplayVisibleCount,
    replayCutoffTs,
    setReplayCutoffTs,
    replayPickingBar,
    setReplayPickingBar,
    replayBlindMode,
    syncSplitCrosshair,
    syncSplitRange,
    syncSplitDrawings,
    connectionStatus,
    setConnectionStatus,
    undo,
    mobileAngleLock,
    setMobileAngleLock,
    chartActionsRef,
  } = useChartStore();

  // Overlay scoping: a layer only renders when its toggle is on AND an active school owns it
  const aiLayerVisibility = React.useMemo(() => {
    const allowed = getAllowedLayerKeysForSchools(selectedSchools);
    const scoped = { ...aiLayerVisibilityRaw } as Record<string, boolean | undefined>;
    for (const key of Object.keys(scoped)) {
      if (!allowed.has(key as keyof typeof aiLayerVisibilityRaw)) scoped[key] = false;
    }
    return scoped as unknown as typeof aiLayerVisibilityRaw;
  }, [aiLayerVisibilityRaw, selectedSchools]);
  const isMatchingPrimary = isPrimary || symbol === storeSymbol;
  const { locale, dir, tx } = useLocale();
  const barStatsVisible = useUIStore((s) => s.barStatsVisible);
  const setBarStatsVisible = useUIStore((s) => s.setBarStatsVisible);
  const isCryptoOrderflow = React.useMemo(() => isCryptoOrderflowSymbol(symbol), [symbol]);

  // Hydrate barStatsVisible from localStorage strictly inside useEffect (zero SSR mismatch)
  React.useEffect(() => {
    try {
      const saved = window.localStorage.getItem("mersadx:barStatsVisible");
      if (saved === "1" || saved === "true") {
        setBarStatsVisible(true);
      } else if (saved === "0" || saved === "false") {
        setBarStatsVisible(false);
      }
    } catch {
      // ignore storage errors
    }
  }, [setBarStatsVisible]);

  const toggleBarStats = React.useCallback(() => {
    const next = !useUIStore.getState().barStatsVisible;
    setBarStatsVisible(next);
    try {
      window.localStorage.setItem("mersadx:barStatsVisible", next ? "1" : "0");
    } catch {
      // ignore storage errors
    }
  }, [setBarStatsVisible]);
  const isMobileViewport = useIsMobileViewport();
  const localeRef = React.useRef(locale);
  localeRef.current = locale;
  const { add: addToast } = useToast();
  const [contextMenu, setContextMenu] = React.useState<{
    x: number;
    y: number;
    price?: number;
    drawingId?: string;
  } | null>(null);
  const contextMenuRef = React.useRef<HTMLDivElement>(null);
  const paneRootRef = React.useRef<HTMLDivElement>(null);
  const headerRef = React.useRef<HTMLDivElement>(null);
  const stageRef = React.useRef<HTMLDivElement>(null);
  const recoveryStateRef = React.useRef<Map<string, { inFlight: boolean; lastStartedAt: number }>>(new Map());
  const [paneWidth, setPaneWidth] = React.useState<number>(960);
  const [headerHeight, setHeaderHeight] = React.useState<number>(36);
  const [ohlcExpanded, setOhlcExpanded] = React.useState(false);
  const [drawCycle, setDrawCycle] = React.useState(0);
  const [liveLastPrice, setLiveLastPrice] = React.useState<number | null>(null);
  const [lastPricePixelY, setLastPricePixelY] = React.useState<number | null>(null);
  const [candlePaneHeight, setCandlePaneHeight] = React.useState<number>(380);
  const [legendCollapsed, setLegendCollapsed] = React.useState(false);
  const [mobileLegendOpen, setMobileLegendOpen] = React.useState(false);
  const [legendDragIdx, setLegendDragIdx] = React.useState<number | null>(null);
  const [tapInspectCard, setTapInspectCard] = React.useState<{
    metrics: CandleInspectionMetrics;
    left: number;
    top: number;
  } | null>(null);
  const [offsetCrosshair, setOffsetCrosshair] = React.useState<{
    crossX: number;
    crossY: number;
    price: number | null;
    metrics: CandleInspectionMetrics | null;
    cardLeft: number;
    cardTop: number;
  } | null>(null);
  const [loupeTouch, setLoupeTouch] = React.useState<{
    x: number;
    y: number;
    containerW: number;
    containerH: number;
  } | null>(null);
  const loupeCanvasRef = React.useRef<HTMLCanvasElement>(null);
  const longPressTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const touchGestureRef = React.useRef<{
    startX: number;
    startY: number;
    startTime: number;
    moved: boolean;
    wasScrollEnabled: boolean;
    offsetActive: boolean;
    startCrossX: number;
    startCrossY: number;
    containerW: number;
    containerH: number;
  } | null>(null);
  const [collapsedPanes, setCollapsedPanes] = React.useState<Record<string, boolean>>({});
  const [maximizedPaneId, setMaximizedPaneId] = React.useState<string | null>(null);
  const [subPaneOffsets, setSubPaneOffsets] = React.useState<Record<string, number>>({});
  const [favBarPos, setFavBarPos] = React.useState<{ x: number; y: number; edge?: string }>({ x: 12, y: 58, edge: "left" });
  const favBarRef = React.useRef<HTMLDivElement>(null);
  const [bracketDrag, setBracketDrag] = React.useState<{
    orderId: string;
    kind: "sl" | "tp";
    entryPrice: number;
    side: "buy" | "sell";
    qty: number;
    existingSl?: number;
    pointerId?: number;
    currentY: number;
    targetPrice: number;
    preview: BracketDragPreview;
  } | null>(null);
  const activeBracketDragRef = React.useRef<{ cleanup: () => void } | null>(null);
  React.useEffect(() => {
    return () => {
      activeBracketDragRef.current?.cleanup();
    };
  }, []);
  const [paperOverlayTick, setPaperOverlayTick] = React.useState(0);
  const [orderEntryPixels, setOrderEntryPixels] = React.useState<Record<string, number>>({});
  const [latestBarSnap, setLatestBarSnap] = React.useState<{
    timestamp: number;
    open: number;
    high: number;
    low: number;
    close: number;
    volume: number;
    changePct: number;
  } | null>(null);
  const [paneHoveredBar, setPaneHoveredBar] = React.useState<{
    timestamp: number;
    open: number;
    high: number;
    low: number;
    close: number;
    volume: number;
    changePct: number;
  } | null>(null);
  const [barCountdownText, setBarCountdownText] = React.useState("");
  const [hoverAxis, setHoverAxis] = React.useState<{ y: number; price: number } | null>(null);
  const [magnetSnapDot, setMagnetSnapDot] = React.useState<{
    x: number;
    y: number;
    value: number;
    source: string;
  } | null>(null);
  const [spotlightPos, setSpotlightPos] = React.useState<{ x: number; y: number } | null>(null);
  const [shiftMeasure, setShiftMeasure] = React.useState<{
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    v1: number;
    v2: number;
    ts1: number;
    ts2: number;
    bars: number;
    vol: number;
  } | null>(null);
  const [marqueeBox, setMarqueeBox] = React.useState<{
    x1: number;
    y1: number;
    x2: number;
    y2: number;
  } | null>(null);
  const marqueeStartRef = React.useRef<{ x: number; y: number } | null>(null);
  const lastDrawingClickTsRef = React.useRef<number>(0);
  const shiftDragStartRef = React.useRef<{ x: number; y: number; value: number; timestamp: number } | null>(null);
  const [mobileHudExpanded, setMobileHudExpanded] = React.useState(false);
  const [syncedCrosshairX, setSyncedCrosshairX] = React.useState<{ x: number; label: string } | null>(null);
  const isFocusedPaneRef = React.useRef(isFocusedPane);
  isFocusedPaneRef.current = isFocusedPane;
  const shiftKeyRef = React.useRef(false);
  const angleLockRef = React.useRef(mobileAngleLock);
  angleLockRef.current = mobileAngleLock;
  const ctrlKeyRef = React.useRef(false);
  const ctrlCloneRef = React.useRef<{ drawing: any; initialPoints: any[] } | null>(null);
  const lastRightClickDrawingRef = React.useRef<{ drawingId: string; ts: number } | null>(null);
  const stepClickDownRef = React.useRef<{
    x: number;
    y: number;
    tool: DrawingTool;
    draftId: string;
    startStep: number;
  } | null>(null);
  const drawDragRef = React.useRef<{
    x: number;
    y: number;
    pt: { timestamp: number; value: number; dataIndex?: number };
    tool: DrawingTool;
    moved: boolean;
    wasScrollEnabled: boolean;
  } | null>(null);
  const lastHoveredSnapRef = React.useRef<{ ts: number; close: number } | null>(null);
  const selectedToolRef = React.useRef<DrawingTool | null>(selectedTool);
  selectedToolRef.current = selectedTool;
  const [scriptPointIdx, setScriptPointIdx] = React.useState(0);

  const activeToolScript = React.useMemo(
    () => (activeScriptToolId ? customScripts.find((s) => s.id === activeScriptToolId) ?? null : null),
    [activeScriptToolId, customScripts]
  );
  const activeToolPoints = React.useMemo(
    () => (activeToolScript?.inputDefs ?? []).filter((d) => d.kind === "point"),
    [activeToolScript]
  );

  React.useEffect(() => {
    setScriptPointIdx(0);
  }, [activeScriptToolId]);

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      shiftKeyRef.current = e.shiftKey;
      ctrlKeyRef.current = e.ctrlKey || e.metaKey;
      if (e.key === "Escape") {
        setShiftMeasure(null);
        setMarqueeBox(null);
        marqueeStartRef.current = null;
        setContextMenu(null);
        clearDrawingSelection();
        if (activeScriptToolId) {
          setActiveScriptToolId(null);
          setScriptPointIdx(0);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKey);
    };
  }, [activeScriptToolId, setActiveScriptToolId, clearDrawingSelection]);
  const [hoverMenuOpen, setHoverMenuOpen] = React.useState(false);
  const [macroPins, setMacroPins] = React.useState<Array<MacroChartEvent & { x: number }>>([]);
  const [hoveredMacroId, setHoveredMacroId] = React.useState<string | null>(null);
  const [pinnedMacroId, setPinnedMacroId] = React.useState<string | null>(null);
  const macroListRef = React.useRef<MacroChartEvent[]>([]);
  const orderflowSnapshotRef = React.useRef<OrderflowStreamSnapshot | null>(null);
  const orderflowRafRef = React.useRef<number | null>(null);
  const [orderflowMeta, setOrderflowMeta] = React.useState<{ barCount: number; backfilled: boolean }>({
    barCount: 0,
    backfilled: false,
  });
  const isMatchingPrimaryFlag = isMatchingPrimary;
  void isMatchingPrimaryFlag;
  const replayCutoffRef = React.useRef<number | null>(null);
  replayCutoffRef.current = replayCutoffTs;
  const syncCrosshairRef = React.useRef(syncSplitCrosshair);
  syncCrosshairRef.current = syncSplitCrosshair;
  const syncRangeRef = React.useRef(syncSplitRange);
  syncRangeRef.current = syncSplitRange;
  const suppressSyncBroadcastRef = React.useRef(false);

  const resolvedTz = React.useMemo(() => {
    if (timeZone === "local") {
      try {
        return Intl.DateTimeFormat().resolvedOptions().timeZone || "Etc/UTC";
      } catch {
        return "Etc/UTC";
      }
    }
    return timeZone === "UTC" ? "Etc/UTC" : timeZone;
  }, [timeZone]);

  React.useEffect(() => {
    if (!isPrimary || !countdownVisible) {
      setBarCountdownText("");
      return;
    }
    const step = INTERVAL_MS_MAP[interval];
    if (!step) {
      setBarCountdownText("");
      return;
    }
    const tick = () => {
      const rem = step - (Date.now() % step);
      setBarCountdownText(formatCountdown(rem));
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [isPrimary, countdownVisible, interval]);
  const chartTypeRef = React.useRef<ChartType>(chartType);
  chartTypeRef.current = chartType;
  const renkoBoxSizeRef = React.useRef<number>(renkoBoxSize);
  renkoBoxSizeRef.current = renkoBoxSize;
  const chartThemePresetRef = React.useRef<ChartThemePreset>(chartThemePreset);
  chartThemePresetRef.current = chartThemePreset;
  const surfaceStyleRef = React.useRef<SurfaceStyle>(surfaceStyle);
  surfaceStyleRef.current = surfaceStyle;
  const transformedTailRef = React.useRef<Kline[]>([]);
  const lockedPricePerBarRef = React.useRef<number | null>(null);
  const replayModeRef = React.useRef(replayMode);
  replayModeRef.current = replayMode;
  replayVisibleCountRef.current = replayVisibleCount;
  const stayInDrawingModeRef = React.useRef(stayInDrawingMode);
  stayInDrawingModeRef.current = stayInDrawingMode;
  const customScriptsRef = React.useRef(customScripts);
  customScriptsRef.current = customScripts;
  const symbolRef = React.useRef(symbol);
  symbolRef.current = symbol;
  const intervalRef = React.useRef(interval);
  intervalRef.current = interval;
  const lastWsScriptEvalRef = React.useRef<number>(0);
  const delayed = isDelayedSymbol(symbol);

  React.useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    let chart: any = null;
    let disposed = false;
    let resizeObs: ResizeObserver | null = null;
    const indMap = renderedIndMapRef.current;
    const scriptMap = renderedScriptMapRef.current;
    const cmpMap = renderedCompareMapRef.current;
    const evalSigMap = renderedEvalSigRef.current;
    setLoadError(null);

    (async () => {
      await ensureCustomChartRegistrations();
      const { init, dispose, registerLocale } = await import("klinecharts");
      if (disposed) return;

      if (!kcLocaleRegistered) {
        kcLocaleRegistered = true;
        registerLocale("ar", {
          time: "الوقت:",
          open: "فتح:",
          high: "أعلى:",
          low: "أدنى:",
          close: "إغلاق:",
          volume: "الحجم:",
          change: "التغير:",
          turnover: "السيولة:",
          second: "ث",
          minute: "د",
          hour: "س",
          day: "ي",
          week: "أ",
          month: "ش",
          year: "ع",
        });
      }

      disposeRef.current = () => {
        try {
          dispose(el);
        } catch {
          // ignore
        }
      };

      chart = init(el, {
        locale: locale === "ar" ? "ar" : "en-US",
        timezone: resolvedTz,
        layout: {
          yAxis: {
            position: priceAxisPosition,
          },
        },
        styles: buildChartStyles(
          chartType,
          theme,
          legendVisible,
          gridVisible,
          candleUpColor,
          candleDownColor,
          gridStyle,
          gridOpacity,
          crosshairVisible,
          uiDensity,
          chartThemePreset,
          surfaceStyle,
          glassCandles
        ) as any,
      });
      if (!chart) return;

      (el as any).__chartInstance = chart;
      chartRef.current = chart;
      indMap.clear();
      scriptMap.clear();
      cmpMap.clear();

      if (isPrimary) {
        chartActionsRef.current = {
          zoomIn: () => chart.zoomAtCoordinate(1.2),
          zoomOut: () => chart.zoomAtCoordinate(0.8),
          scrollLeft: () => chart.scrollByDistance(120),
          scrollRight: () => chart.scrollByDistance(-120),
          resetView: () => chart.scrollToRealTime(200),
          clearOverlays: () => chart.removeOverlay({ groupId: "user-drawings" }),
          scrollToTimestamp: (timestampMs: number) => {
            chart.scrollToTimestamp(timestampMs, 200);
          },
          refreshChartData: () => {
            allKlinesRef.current = [];
            loadedBarsMetaRef.current = null;
            macroListRef.current = [];
            try {
              const prevCleanup = (chart as any).__wsCleanup;
              if (prevCleanup) {
                prevCleanup();
                (chart as any).__wsCleanup = null;
              }
            } catch {
              // ignore
            }
            if (typeof chart.resetData === "function") {
              chart.resetData();
            } else if (loadKlinesRef.current) {
              void loadKlinesRef.current().then((klines) => {
                if (disposed || !klines.length) return;
                allKlinesRef.current = klines;
                barsLoadSeqRef.current += 1;
                setChartReadyTick((n) => n + 1);
              });
            }
          },
          zoomToRangeDays: (days: number) => {
            const raw = allKlinesRef.current;
            if (!raw.length) return;
            const lastTs = raw[raw.length - 1].openTime;
            let targetBars = raw.length;
            if (days > 0) {
              const cutoff = lastTs - days * 86_400_000;
              const count = raw.filter((k) => k.openTime >= cutoff).length;
              targetBars = Math.max(12, count);
            }
            const mainWidth = chart.getSize?.("candle_pane", "main")?.width ?? 760;
            const space = Math.min(42, Math.max(2.5, mainWidth / Math.max(12, targetBars)));
            chart.setBarSpace?.(space);
            chart.scrollToRealTime(150);
          },
          getReplayState: () => {
            const raw = allKlinesRef.current;
            const totalBars = raw.length;
            const idx = replayModeRef.current
              ? Math.min(totalBars - 1, Math.max(0, replayVisibleCountRef.current - 1))
              : totalBars - 1;
            const bar = idx >= 0 ? raw[idx] : undefined;
            return { totalBars, currentPrice: bar?.close, currentTimestamp: bar?.openTime };
          },
          getReplayBars: () =>
            allKlinesRef.current.map((k) => ({
              time: k.openTime,
              open: k.open,
              high: k.high,
              low: k.low,
              close: k.close,
              volume: k.volume,
            })),
          jumpToReplayDate: (timestampMs: number) => {
            const raw = allKlinesRef.current;
            if (!raw.length) return;
            const idx = raw.findIndex((k) => k.openTime >= timestampMs);
            if (idx >= 0) setReplayVisibleCount(Math.max(10, idx + 1));
          },
          jumpToExtremeReplay: (kind: "ath" | "crash") => {
            const raw = allKlinesRef.current;
            if (raw.length < 15) return;
            let targetIdx = 15;
            if (kind === "ath") {
              let maxHi = -Infinity;
              for (let i = 10; i < raw.length; i++) {
                if (raw[i].high > maxHi) {
                  maxHi = raw[i].high;
                  targetIdx = i;
                }
              }
            } else {
              let worstDrop = 0;
              for (let i = 10; i < raw.length; i++) {
                const drop = (raw[i].close - raw[i].open) / Math.max(1e-9, raw[i].open);
                if (drop < worstDrop) {
                  worstDrop = drop;
                  targetIdx = i;
                }
              }
            }
            setReplayVisibleCount(Math.max(10, targetIdx - 5));
          },
          getSnapshot: () => {
            const bars = allKlinesRef.current.slice(-500).map((k) => ({
              time: k.openTime,
              open: k.open,
              high: k.high,
              low: k.low,
              close: k.close,
              volume: k.volume,
            }));
            const vr = chart?.getVisibleRange?.();
            const kcBars = chart?.getDataList?.() ?? [];
            let visibleTimeRange: { startTime: number; endTime: number; barCount: number } | null = null;
            if (vr && kcBars.length > 0) {
              const fromIdx = Math.max(0, Math.floor(vr.from));
              const toIdx = Math.min(kcBars.length - 1, Math.ceil(vr.to));
              const startTime = kcBars[fromIdx]?.timestamp;
              const endTime = kcBars[toIdx]?.timestamp;
              if (typeof startTime === "number" && typeof endTime === "number" && endTime >= startTime) {
                visibleTimeRange = {
                  startTime,
                  endTime,
                  barCount: Math.max(1, toIdx - fromIdx + 1),
                };
              }
            }
            const kcInds = chart?.getIndicators?.() ?? [];
            const indicators = kcInds.map((ind: any) => {
              const res = ind.result ?? [];
              const startIdx = Math.max(0, res.length - bars.length);
              const history: Array<Record<string, number | undefined>> = bars.map((_, bi) => {
                const row = res[startIdx + bi] ?? {};
                const numeric: Record<string, number | undefined> = {};
                for (const [k, v] of Object.entries(row)) {
                  if (!k.startsWith("_") && typeof v === "number" && Number.isFinite(v)) {
                    numeric[k] = v;
                  }
                }
                return numeric;
              });
              const latest = history[history.length - 1] ?? {};
              return {
                id: ind.id ?? ind.name,
                name: ind.shortName || ind.name,
                latest,
                history,
              };
            });
            const meta = loadedBarsMetaRef.current;
            const snapSymbol = meta?.symbol ?? symbol;
            const snapTimeframe = meta?.interval ?? interval;
            return { symbol: snapSymbol, timeframe: snapTimeframe, bars, visibleTimeRange, indicators };
          },
          getChartPictureUrl: () => {
            try {
              const bg = resolveCanvasPalette({
                theme,
                preset: chartThemePresetRef.current,
                surfaceStyle: surfaceStyleRef.current,
              }).bgSurface;
              return chart.getConvertPictureUrl(true, "png", bg) || null;
            } catch {
              return null;
            }
          },
          exportImage: () => {
            try {
              const bg = resolveCanvasPalette({
                theme,
                preset: chartThemePresetRef.current,
                surfaceStyle: surfaceStyleRef.current,
              }).bgSurface;
              const url = chart.getConvertPictureUrl(true, "png", bg);
              if (!url) return;
              const link = document.createElement("a");
              link.download = `mersadx-${symbol}-${interval}-${Date.now()}.png`;
              link.href = url;
              document.body.appendChild(link);
              link.click();
              document.body.removeChild(link);
            } catch {
              // ignore
            }
          },
        };
      }

      const periodMap: Record<
        string,
        { type: "second" | "minute" | "hour" | "day" | "week" | "month" | "year"; span: number }
      > = {
        "1s": { type: "second", span: 1 },
        "5s": { type: "second", span: 5 },
        "10s": { type: "second", span: 10 },
        "15s": { type: "second", span: 15 },
        "30s": { type: "second", span: 30 },
        "1m": { type: "minute", span: 1 },
        "3m": { type: "minute", span: 3 },
        "5m": { type: "minute", span: 5 },
        "15m": { type: "minute", span: 15 },
        "30m": { type: "minute", span: 30 },
        "1h": { type: "hour", span: 1 },
        "2h": { type: "hour", span: 2 },
        "4h": { type: "hour", span: 4 },
        "6h": { type: "hour", span: 6 },
        "8h": { type: "hour", span: 8 },
        "12h": { type: "hour", span: 12 },
        "1d": { type: "day", span: 1 },
        "3d": { type: "day", span: 3 },
        "1w": { type: "week", span: 1 },
        "1M": { type: "month", span: 1 },
        "1Y": { type: "year", span: 1 },
      };
      const period = periodMap[interval] ?? { type: "hour", span: 1 };

      const desc = parseSymbolDescriptor(symbol);
      let wsEligible = desc.sourceKind === "binance_spot";
      let appliedPrecision = computePricePrecision(undefined, symbol);

      const loadKlines = async (endTime?: number): Promise<Kline[]> => {
        const res = await fetchUnifiedKlines(symbol, interval, 500, endTime);
        if (!endTime) {
          wsEligible = res.supportsWs;
        }
        return res.klines;
      };
      loadKlinesRef.current = loadKlines;

      chart.setSymbol({ ticker: symbol, pricePrecision: appliedPrecision, volumePrecision: 4 } as any);
      chart.setPeriod(period);
      chart.overrideYAxis({ paneId: "candle_pane", name: priceScaleMode });

      setConnectionStatus(delayed ? "delayed" : "live");

      const dataHandlers = {
        getBars: async (params: any) => {
          const { type, timestamp, callback } = params;
          try {
            if (type === "init") {
              const hadCached = allKlinesRef.current.length > 0;
              const klines = hadCached ? allKlinesRef.current : await loadKlines();
              if (disposed) return;
              setLoadError(null);
              if (!hadCached) {
                allKlinesRef.current = klines;
                loadedBarsMetaRef.current = klines.length > 0 ? { symbol, interval } : null;
                barsLoadSeqRef.current += 1;
              }
              const slice = replayModeRef.current
                ? isPrimary
                  ? klines.slice(0, Math.min(klines.length, Math.max(10, replayVisibleCountRef.current)))
                  : replayCutoffRef.current
                    ? klines.filter((k) => k.openTime <= replayCutoffRef.current!)
                    : klines.slice(0, Math.min(klines.length, Math.max(10, replayVisibleCountRef.current)))
                : klines;
              if (replayModeRef.current && isPrimary && slice.length > 0) {
                setReplayCutoffTs(slice[slice.length - 1].openTime);
              }
              if (slice.length > 0 && !disposed) {
                const lastBar = slice[slice.length - 1];
                const nextPrecision = computePricePrecision(lastBar.close, symbol);
                if (nextPrecision !== appliedPrecision) {
                  appliedPrecision = nextPrecision;
                  chart.setSymbol({ ticker: symbol, pricePrecision: nextPrecision, volumePrecision: 4 } as any);
                }
                setLiveLastPrice(lastBar.close);
                setLatestBarSnap({
                  timestamp: lastBar.openTime,
                  open: lastBar.open,
                  high: lastBar.high,
                  low: lastBar.low,
                  close: lastBar.close,
                  volume: lastBar.volume,
                  changePct: lastBar.open > 0 ? ((lastBar.close - lastBar.open) / lastBar.open) * 100 : 0,
                });
                if (isPrimary) {
                  evaluatePaperTick(symbol, lastBar.close, lastBar.high, lastBar.low);
                  const minT = slice[0].openTime;
                  const maxT = lastBar.openTime;
                  if (macroListRef.current.length === 0) {
                    void fetchMarketCalendar().then((events) => {
                      if (disposed) return;
                      macroListRef.current = events
                        .filter((ev) => ev.dateMs >= minT && ev.dateMs <= maxT)
                        .slice(0, 12)
                        .map((ev) => ({
                          id: ev.id,
                          code: ev.titleEn.slice(0, 6).toUpperCase(),
                          titleAr: ev.titleAr,
                          titleEn: ev.titleEn,
                          country: ev.currency === "EUR" ? "EUR" : "USD",
                          impact: ev.impact === "high" ? "high" : "medium",
                          timestamp: ev.dateMs,
                          forecast: ev.forecast,
                          previous: ev.previous,
                        }));
                      recomputeMacroPins();
                    });
                  }
                }
              }
              const transformed = transformChartKlines(slice, chartTypeRef.current, renkoBoxSizeRef.current);
              transformedTailRef.current = transformed.slice(-4);
              const formatted = toChartData(transformed, !delayed && wsEligible && isCryptoOrderflowSymbol(symbol));
              callback(formatted, {
                forward: !delayed && wsEligible && !replayModeRef.current && klines.length >= 500,
                backward: false,
              });
              setChartReadyTick((n) => n + 1);
            } else if (type === "forward") {
              if (delayed || !wsEligible || replayModeRef.current) {
                callback([], { forward: false });
                return;
              }
              const endTime = timestamp ? timestamp - 1 : undefined;
              const klines = await loadKlines(endTime);
              if (disposed) return;
              if (klines.length > 0) {
                allKlinesRef.current = [...klines, ...allKlinesRef.current];
                barsLoadSeqRef.current += 1;
                setScriptEvalTick((t) => t + 1);
              }
              const formatted = toChartData(
                transformChartKlines(klines, chartTypeRef.current, renkoBoxSizeRef.current),
                !delayed && wsEligible && isCryptoOrderflowSymbol(symbol)
              );
              callback(formatted, { forward: klines.length >= 500 });
            } else {
              callback([], { backward: false });
            }
          } catch (err: any) {
            if (!disposed && type === "init") {
              setLoadError(
                delayed
                  ? tx(
                    "تعذر تحميل بيانات الأصل من خادم الأسواق (mersadx-api).",
                    "Failed to load delayed market data from API server."
                  )
                  : err?.message || tx("فشل تحميل الشموع", "Failed to load candles")
              );
            }
            callback([], { forward: false, backward: false });
          }
        },
        subscribeBar: (params: any) => {
          if (disposed || delayed || replayModeRef.current) return;
          const prevCleanup = (chart as any).__wsCleanup;
          if (prevCleanup) prevCleanup();
          const { callback } = params;

          const feedLiveTick = (bar: Kline) => {
            const ct = chartTypeRef.current;
            if (
              ct === "heikin-ashi" ||
              ct === "hollow-heikin" ||
              ct === "renko-style" ||
              ct === "range-bar" ||
              ct === "line-break" ||
              ct === "point-figure"
            ) {
              const tTick = stepTransformedTick(
                allKlinesRef.current,
                transformedTailRef.current,
                bar,
                ct,
                renkoBoxSizeRef.current
              );
              if (tTick) {
                callback({
                  timestamp: tTick.openTime,
                  open: tTick.open,
                  high: tTick.high,
                  low: tTick.low,
                  close: tTick.close,
                  volume: tTick.volume,
                  takerBuyBaseVolume: bar.takerBuyBaseVolume,
                  takerBuyVolume: bar.takerBuyBaseVolume,
                  tradesCount: bar.trades,
                });
              }
              return;
            }
            callback({
              timestamp: bar.openTime,
              open: bar.open,
              high: bar.high,
              low: bar.low,
              close: bar.close,
              volume: bar.volume,
              takerBuyBaseVolume: bar.takerBuyBaseVolume,
              takerBuyVolume: bar.takerBuyBaseVolume,
              tradesCount: bar.trades,
            });
          };

          const runGapRecovery = (_reason: GapRecoveryReason, _hiddenMs: number) => {
            if (disposed || delayed || replayModeRef.current) return;
            const key = `${symbol}::${interval}`;
            const nowMs = Date.now();
            const state = recoveryStateRef.current.get(key) ?? { inFlight: false, lastStartedAt: 0 };
            if (state.inFlight) return;
            if (state.lastStartedAt > 0 && nowMs - state.lastStartedAt < RECOVERY_COOLDOWN_MS) return;

            state.inFlight = true;
            state.lastStartedAt = nowMs;
            recoveryStateRef.current.set(key, state);

            const existingBefore = allKlinesRef.current;
            const lastExisting = existingBefore[existingBefore.length - 1];
            const intervalMs = INTERVAL_MS_MAP[interval] ?? 60_000;
            const limit = computeBackfillLimit(lastExisting?.openTime, nowMs, intervalMs);

            void fetchUnifiedKlines(symbol, interval, limit)
              .then(({ klines }) => {
                if (disposed || delayed || replayModeRef.current || klines.length === 0) return;
                const currentExisting = allKlinesRef.current;
                const prevLastTs = currentExisting[currentExisting.length - 1]?.openTime;
                const { merged, appendedOrUpdated } = mergeBackfilledKlines(currentExisting, klines);
                allKlinesRef.current = merged;

                const toFeed =
                  prevLastTs !== undefined
                    ? appendedOrUpdated.filter((b) => b.openTime >= prevLastTs)
                    : appendedOrUpdated;

                if (toFeed.length === 0) return;
                for (const bar of toFeed) {
                  feedLiveTick(bar);
                }

                const latest = merged[merged.length - 1];
                if (latest && !disposed) {
                  setLiveLastPrice(latest.close);
                  setLatestBarSnap({
                    timestamp: latest.openTime,
                    open: latest.open,
                    high: latest.high,
                    low: latest.low,
                    close: latest.close,
                    volume: latest.volume,
                    changePct: latest.open > 0 ? ((latest.close - latest.open) / latest.open) * 100 : 0,
                  });
                  if (isPrimary) {
                    evaluatePaperTick(symbol, latest.close, latest.high, latest.low);
                  }
                  if (customScriptsRef.current.length > 0) {
                    lastWsScriptEvalRef.current = Date.now();
                    setScriptEvalTick((n) => n + 1);
                  }
                }
              })
              .catch(() => {
                // Keep existing candles intact on transient recovery fetch errors
              })
              .finally(() => {
                const cur = recoveryStateRef.current.get(key);
                if (cur) cur.inFlight = false;
              });
          };

          const unsubRecovery = marketFeedBus.subscribeRecovery(runGapRecovery);

          // Live non-Binance symbols (MEXC/Bybit/OKX/Gate/CoinGecko/Crypto Indices) poll proxy smoothly
          if (!wsEligible) {
            setConnectionStatus("live");
            const pollId = setInterval(() => {
              if (disposed || replayModeRef.current) return;
              void fetchUnifiedKlines(symbol, interval, 120)
                .then(({ klines }) => {
                  if (disposed || replayModeRef.current || klines.length === 0) return;
                  const latest = klines[klines.length - 1];
                  const existing = allKlinesRef.current;
                  const last = existing[existing.length - 1];
                  if (last && last.openTime === latest.openTime) {
                    existing[existing.length - 1] = latest;
                  } else if (!last || latest.openTime > last.openTime) {
                    existing.push(latest);
                  }
                  setLiveLastPrice(latest.close);
                  setLatestBarSnap({
                    timestamp: latest.openTime,
                    open: latest.open,
                    high: latest.high,
                    low: latest.low,
                    close: latest.close,
                    volume: latest.volume,
                    changePct: latest.open > 0 ? ((latest.close - latest.open) / latest.open) * 100 : 0,
                  });
                  if (isPrimary) {
                    evaluatePaperTick(symbol, latest.close, latest.high, latest.low);
                  }
                  if (customScriptsRef.current.length > 0) {
                    lastWsScriptEvalRef.current = Date.now();
                    setScriptEvalTick((n) => n + 1);
                  }
                  feedLiveTick(latest);
                })
                .catch(() => { });
            }, 15000);
            (chart as any).__wsCleanup = () => {
              unsubRecovery();
              clearInterval(pollId);
            };
            return;
          }

          const wsUrl = klineWsUrl(desc.symbolWithoutPrefix, interval);

          const cleanup = connectWithBackoff(
            wsUrl,
            (msg: any) => {
              const k = msg?.k;
              if (!k) return;
              const rawBar: Kline = {
                openTime: Number(k.t),
                open: Number(k.o),
                high: Number(k.h),
                low: Number(k.l),
                close: Number(k.c),
                volume: Number(k.v),
                closeTime: Number(k.T ?? k.t),
                quoteVolume: Number(k.q ?? 0),
                trades: Number(k.n ?? 0),
                takerBuyBaseVolume: Number(k.V ?? 0),
                takerBuyQuoteVolume: Number(k.Q ?? 0),
              };
              const subSecMs: Record<string, number> = {
                "5s": 5_000,
                "10s": 10_000,
                "15s": 15_000,
                "30s": 30_000,
              };
              const existing = allKlinesRef.current;
              const stepMs = subSecMs[interval];
              const bucketTime = stepMs
                ? Math.floor(rawBar.openTime / stepMs) * stepMs
                : interval === "1Y"
                  ? Date.UTC(new Date(rawBar.openTime).getUTCFullYear(), 0, 1)
                  : rawBar.openTime;
              const last = existing[existing.length - 1];
              const barOpened = !last || last.openTime !== bucketTime;
              let mergedBar: Kline = { ...rawBar, openTime: bucketTime };
              if (last && last.openTime === bucketTime) {
                if (stepMs || interval === "1Y") {
                  mergedBar = {
                    ...last,
                    high: Math.max(last.high, rawBar.high),
                    low: Math.min(last.low, rawBar.low),
                    close: rawBar.close,
                    volume: last.volume + rawBar.volume * 0.05,
                  };
                }
                existing[existing.length - 1] = mergedBar;
              } else {
                existing.push(mergedBar);
              }
              if (!disposed) {
                setLiveLastPrice(mergedBar.close);
                setLatestBarSnap({
                  timestamp: mergedBar.openTime,
                  open: mergedBar.open,
                  high: mergedBar.high,
                  low: mergedBar.low,
                  close: mergedBar.close,
                  volume: mergedBar.volume,
                  changePct: mergedBar.open > 0 ? ((mergedBar.close - mergedBar.open) / mergedBar.open) * 100 : 0,
                });
                if (isPrimary) {
                  evaluatePaperTick(symbol, mergedBar.close, mergedBar.high, mergedBar.low);
                }
                if (customScriptsRef.current.length > 0) {
                  const nowMs = Date.now();
                  if (barOpened || nowMs - lastWsScriptEvalRef.current >= 2000) {
                    lastWsScriptEvalRef.current = nowMs;
                    setScriptEvalTick((n) => n + 1);
                  }
                }
              }
              feedLiveTick(mergedBar);
            },
            (status) => {
              if (disposed || replayModeRef.current) return;
              setConnectionStatus(
                delayed ? "delayed" : status === "connected" ? "live" : "reconnecting"
              );
            }
          );

          (chart as any).__wsCleanup = () => {
            unsubRecovery();
            cleanup();
          };
        },
        unsubscribeBar: () => {
          const cleanup = (chart as any).__wsCleanup;
          if (cleanup) {
            cleanup();
            (chart as any).__wsCleanup = null;
          }
        },
      };

      wsSubscribeRef.current = {
        subscribeBar: dataHandlers.subscribeBar,
        unsubscribeBar: dataHandlers.unsubscribeBar,
      };
      allKlinesRef.current = [];
      chart.setDataLoader(dataHandlers);

      if (typeof ResizeObserver !== "undefined") {
        resizeObs = new ResizeObserver(() => {
          chartRef.current?.resize();
        });
        resizeObs.observe(el);
      }

      chart.resize();
      chart.subscribeAction?.("onCrosshairChange", (ev: any) => {
        const kd = ev?.kLineData;
        if (kd && typeof kd.timestamp === "number" && Number.isFinite(kd.close)) {
          const prev = lastHoveredSnapRef.current;
          if (!prev || prev.ts !== kd.timestamp || prev.close !== kd.close) {
            lastHoveredSnapRef.current = { ts: kd.timestamp, close: kd.close };
            const chPct = kd.open > 0 ? ((kd.close - kd.open) / kd.open) * 100 : 0;
            const snap = {
              timestamp: kd.timestamp,
              open: Number(kd.open),
              high: Number(kd.high),
              low: Number(kd.low),
              close: Number(kd.close),
              volume: Number(kd.volume || 0),
              changePct: chPct,
            };
            setPaneHoveredBar(snap);
            if (isPrimary) setHoveredCandle(snap);
          }
        } else if (lastHoveredSnapRef.current !== null) {
          lastHoveredSnapRef.current = null;
          setPaneHoveredBar(null);
          if (isPrimary) setHoveredCandle(null);
        }
        if (syncedCrosshairX) setSyncedCrosshairX(null);
        if (!syncCrosshairRef.current || suppressSyncBroadcastRef.current) return;
        const ts = ev?.kLineData?.timestamp;
        if (typeof ts === "number" && Number.isFinite(ts)) {
          window.dispatchEvent(new CustomEvent("mersadx:pane-crosshair", { detail: { source: paneId, timestamp: ts } }));
        }
      });
      chart.subscribeAction?.("onVisibleRangeChange", () => {
        if (!syncRangeRef.current || suppressSyncBroadcastRef.current) return;
        const vr = chart.getVisibleRange?.();
        const bars = chart.getDataList?.() ?? [];
        const rightBar = vr && bars[Math.min(bars.length - 1, Math.floor(vr.to))];
        const rawSpace = chart.getBarSpace?.();
        const barSpaceVal = typeof rawSpace === "number" ? rawSpace : rawSpace?.bar;
        if (rightBar?.timestamp) {
          window.dispatchEvent(
            new CustomEvent("mersadx:pane-range", {
              detail: {
                source: paneId,
                timestamp: rightBar.timestamp,
                ...(typeof barSpaceVal === "number" && Number.isFinite(barSpaceVal) ? { barSpace: barSpaceVal } : {}),
              },
            })
          );
        }
      });
      chart.subscribeAction?.("onIndicatorTooltipFeatureClick", (ev: any) => {
        const featureId = ev?.feature?.id;
        const kcIndId: string | undefined = ev?.indicator?.id;
        if (!featureId || !kcIndId) return;
        const actions = tooltipActionRefs.current;
        if (kcIndId.startsWith("scr_")) {
          const scrId = kcIndId.slice(4);
          if (featureId === "settings") {
            actions.setSelectedIndicator(null);
            actions.setSelectedCustomScriptId(scrId);
            actions.setIndicatorsModalOpen(true);
          } else if (featureId === "edit") {
            actions.openCustomScriptEditor(scrId);
          } else if (featureId === "toggle") {
            actions.toggleCustomScript(scrId);
          } else if (featureId === "remove") {
            actions.removeCustomScriptFromChart(scrId);
          }
          return;
        }
        if (kcIndId.startsWith("ind_")) {
          const instId = kcIndId.slice(4);
          if (featureId === "settings") {
            const inst = actions.effectiveIndicators.find((i) => i.id === instId);
            const def = inst ? actions.indicatorDefs.find((d) => d.id === inst.defId) : undefined;
            if (inst && def) {
              actions.setSelectedCustomScriptId(null);
              actions.setSelectedIndicator(def);
              actions.setSelectedIndicatorInstanceId(inst.id);
              actions.setIndicatorsModalOpen(true);
            }
          } else if (featureId === "toggle") {
            actions.toggleIndicator(instId);
          } else if (featureId === "remove") {
            actions.removeIndicator(instId);
          }
        }
      });
      onChartReady?.(chart);
      setChartReadyTick((n) => n + 1);
    })();

    return () => {
      disposed = true;
      resizeObs?.disconnect();
      if (isPrimary) chartActionsRef.current = null;
      if (chart) {
        try {
          (chart as any)?.__wsCleanup?.();
          (chart as any).__wsCleanup = null;
        } catch {
          // ignore
        }
        try {
          disposeRef.current?.();
        } catch {
          // ignore
        }
      }
      loadKlinesRef.current = null;
      allKlinesRef.current = [];
      loadedBarsMetaRef.current = null;
      evalSigMap.clear();
      inflightEvalSigRef.current.clear();
      notifiedScriptErrsRef.current.clear();
      for (const [sid, gen] of scriptRunGenRef.current.entries()) {
        scriptRunGenRef.current.set(sid, gen + 1);
      }
      if (!isPrimary) setPaneScriptResults({});
      chartRef.current = null;
      indMap.clear();
      scriptMap.clear();
      cmpMap.clear();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [symbol, interval, replayMode, isPrimary]);

  // Update chart locale & timezone dynamically
  React.useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    chart.setLocale(locale === "ar" ? "ar" : "en-US");
  }, [locale, chartReadyTick]);

  React.useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    try {
      chart.setTimezone?.(resolvedTz);
    } catch {
      // ignore unsupported timezone
    }
  }, [resolvedTz, chartReadyTick]);

  // Mask / restore KLineCharts v10 X-axis, crosshair, and tooltip date formatter in Blind Replay (G-14)
  React.useEffect(() => {
    const chart = chartRef.current;
    if (!chart || typeof chart.setFormatter !== "function") return;
    const isBlind = replayMode && replayBlindMode;
    if (isBlind) {
      chart.setFormatter({
        formatDate: ({ type }: { type: "tooltip" | "crosshair" | "xAxis" }) =>
          type === "xAxis" ? "••••" : "••/•• ••:••",
      });
      return;
    }
    let cancelled = false;
    void import("klinecharts")
      .then((mod) => {
        if (cancelled) return;
        const defaultFormatDate = mod.utils?.formatDate;
        if (typeof defaultFormatDate !== "function") return;
        chart.setFormatter({
          formatDate: (params: import("klinecharts").FormatDateParams) =>
            defaultFormatDate(params.dateTimeFormat, params.timestamp, params.template),
        });
      })
      .catch(() => {
        // ignore dynamic import failure in test mocks
      });
    return () => {
      cancelled = true;
    };
  }, [replayMode, replayBlindMode, chartReadyTick]);

  // Compute screen coordinates for Macro Calendar timeline markers on zoom/scroll
  const recomputeMacroPins = React.useCallback(() => {
    const chart = chartRef.current;
    if (!chart || !isPrimary || macroListRef.current.length === 0) {
      setMacroPins([]);
      return;
    }
    const next: Array<MacroChartEvent & { x: number }> = [];
    for (const ev of macroListRef.current) {
      try {
        const res = chart.convertToPixel?.([{ timestamp: ev.timestamp }], { paneId: "candle_pane" });
        const pt = Array.isArray(res) ? res[0] : res;
        if (typeof pt?.x === "number" && Number.isFinite(pt.x) && pt.x >= 20) {
          next.push({ ...ev, x: pt.x });
        }
      } catch {
        // ignore offscreen timestamps
      }
    }
    setMacroPins(next);
  }, [isPrimary]);

  React.useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const syncOverlayCoordinates = () => {
      recomputeMacroPins();
      try {
        const cSize = chart.getSize?.("candle_pane", "main");
        if (cSize?.height && Number.isFinite(cSize.height)) {
          setCandlePaneHeight(cSize.height);
        }
      } catch {
        // ignore
      }
      if (liveLastPrice !== null && Number.isFinite(liveLastPrice)) {
        try {
          const pts = chart.convertToPixel?.([{ value: liveLastPrice }], { paneId: "candle_pane" });
          const pt = Array.isArray(pts) ? pts[0] : pts;
          if (typeof pt?.y === "number" && Number.isFinite(pt.y)) {
            setLastPricePixelY(pt.y);
          }
        } catch {
          // ignore
        }
      }
      const nextOrdPx: Record<string, number> = {};
      for (const ord of paperOrders) {
        if (ord.symbol !== symbol || (ord.status !== "open" && ord.status !== "pending")) continue;
        const ep = ord.status === "pending" ? ord.limitPrice ?? ord.entryPrice : ord.entryPrice;
        try {
          const pts = chart.convertToPixel?.([{ value: ep }], { paneId: "candle_pane" });
          const pt = Array.isArray(pts) ? pts[0] : pts;
          if (typeof pt?.y === "number" && Number.isFinite(pt.y)) {
            nextOrdPx[ord.id] = pt.y;
          }
        } catch {
          // ignore
        }
      }
      setOrderEntryPixels(nextOrdPx);

      const stageRect = stageRef.current?.getBoundingClientRect();
      if (stageRect) {
        const nextPaneTops: Record<string, number> = {};
        for (const inst of activeIndicators) {
          if (inst.panel !== "separate" || !inst.visible) continue;
          const pId = `pane_${inst.id}`;
          const dom = chart.getDom?.(pId, "main") as HTMLElement | null | undefined;
          if (dom) {
            nextPaneTops[pId] = Math.max(4, dom.getBoundingClientRect().top - stageRect.top);
          }
        }
        for (const scr of customScripts) {
          if (scr.overlay || scr.scriptKind === "tool" || !scr.visible) continue;
          const pId = `pane_scr_${scr.id}`;
          const dom = chart.getDom?.(pId, "main") as HTMLElement | null | undefined;
          if (dom) {
            nextPaneTops[pId] = Math.max(4, dom.getBoundingClientRect().top - stageRect.top);
          }
        }
        setSubPaneOffsets(nextPaneTops);
      }
    };
    syncOverlayCoordinates();
    chart.subscribeAction?.("onZoom", syncOverlayCoordinates);
    chart.subscribeAction?.("onScroll", syncOverlayCoordinates);
    return () => {
      chart.unsubscribeAction?.("onZoom", syncOverlayCoordinates);
      chart.unsubscribeAction?.("onScroll", syncOverlayCoordinates);
    };
  }, [chartReadyTick, isPrimary, recomputeMacroPins, liveLastPrice, paperOrders, symbol, activeIndicators, customScripts]);

  React.useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const raw = localStorage.getItem("mersadx:fav-toolbar-pos");
      if (raw) {
        const p = JSON.parse(raw);
        if (typeof p?.x === "number" && typeof p?.y === "number") {
          setFavBarPos(p);
        }
      }
    } catch {
      // ignore
    }
  }, []);

  React.useLayoutEffect(() => {
    if (!contextMenu || !contextMenuRef.current || !stageRef.current || typeof window === "undefined") return;
    const menuEl = contextMenuRef.current;
    const stageRect = stageRef.current.getBoundingClientRect();
    const clamped = clampContextMenuPosition(
      contextMenu.x,
      contextMenu.y,
      stageRect,
      menuEl.offsetWidth || 220,
      menuEl.offsetHeight || 340,
      window.innerWidth,
      window.innerHeight
    );
    if (clamped.x !== contextMenu.x || clamped.y !== contextMenu.y) {
      setContextMenu((prev) => (prev ? { ...prev, x: clamped.x, y: clamped.y } : null));
    }
  }, [contextMenu]);

  // Update price scale mode, inversion, axis side, price-to-bar lock, and price-only scaling
  React.useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    if (!priceToBarLocked) {
      lockedPricePerBarRef.current = null;
    }
    chart.setLayoutOptions?.({ yAxis: { position: priceAxisPosition } });
    chart.overrideYAxis({
      paneId: "candle_pane",
      name: priceScaleMode,
      reverse: priceInverted,
      position: priceAxisPosition,
      createRange: ({ chart: kc, defaultRange }: any) => {
        const vr = kc.getVisibleRange?.();
        const bars = kc.getDataList?.() ?? [];
        if (priceToBarLocked && vr && bars.length > 0 && defaultRange?.range > 0) {
          const visBars = Math.max(4, vr.to - vr.from);
          if (lockedPricePerBarRef.current === null) {
            lockedPricePerBarRef.current = defaultRange.range / visBars;
          }
          const span = Math.max(1e-9, lockedPricePerBarRef.current * visBars);
          const mid = (defaultRange.from + defaultRange.to) / 2;
          const lo = mid - span / 2;
          const hi = mid + span / 2;
          return {
            ...defaultRange,
            from: lo,
            to: hi,
            range: span,
            realFrom: lo,
            realTo: hi,
            realRange: span,
            displayFrom: lo,
            displayTo: hi,
            displayRange: span,
          };
        }
        if (!scalePriceOnly) return defaultRange;
        if (!vr || bars.length === 0) return defaultRange;
        const from = Math.max(0, Math.floor(vr.from));
        const to = Math.min(bars.length - 1, Math.ceil(vr.to));
        let minP = Infinity;
        let maxP = -Infinity;
        for (let i = from; i <= to; i++) {
          const b = bars[i];
          if (!b) continue;
          if (b.low < minP) minP = b.low;
          if (b.high > maxP) maxP = b.high;
        }
        if (!Number.isFinite(minP) || !Number.isFinite(maxP) || maxP <= minP) {
          return defaultRange;
        }
        const span = maxP - minP;
        const lo = minP - span * 0.06;
        const hi = maxP + span * 0.06;
        return {
          ...defaultRange,
          from: lo,
          to: hi,
          range: hi - lo,
          realFrom: lo,
          realTo: hi,
          realRange: hi - lo,
          displayFrom: lo,
          displayTo: hi,
          displayRange: hi - lo,
        };
      },
    });
  }, [priceScaleMode, priceInverted, priceToBarLocked, priceAxisPosition, scalePriceOnly, chartReadyTick]);

  // Transform bars live when switching chartType (e.g. Heikin-Ashi / Renko), Renko box, or Replay steps without tearing down dataLoader
  React.useEffect(() => {
    const chart = chartRef.current;
    if (!chart || allKlinesRef.current.length === 0) return;
    if (typeof chart.resetData === "function") {
      chart.resetData();
      return;
    }
    const raw = allKlinesRef.current;
    const slice = replayMode
      ? isPrimary
        ? raw.slice(0, Math.min(raw.length, Math.max(10, replayVisibleCount)))
        : replayCutoffTs
          ? raw.filter((k) => k.openTime <= replayCutoffTs)
          : raw.slice(0, Math.min(raw.length, Math.max(10, replayVisibleCount)))
      : raw;
    if (replayMode && isPrimary && slice.length > 0) {
      setReplayCutoffTs(slice[slice.length - 1].openTime);
    }
    const transformed = transformChartKlines(slice, chartType, renkoBoxSize);
    transformedTailRef.current = transformed.slice(-4);
    const formatted = toChartData(transformed, !delayed && isCryptoOrderflow);
    chart.setDataLoader({
      getBars: async ({ type, timestamp, callback }: any) => {
        if (type === "init") {
          callback(formatted, {
            forward: !delayed && !replayMode && raw.length >= 500,
            backward: false,
          });
        } else if (type === "forward" && !delayed && !replayMode && loadKlinesRef.current) {
          try {
            const older = await loadKlinesRef.current(timestamp ? timestamp - 1 : undefined);
            if (older.length > 0) {
              allKlinesRef.current = [...older, ...allKlinesRef.current];
              barsLoadSeqRef.current += 1;
              setScriptEvalTick((t) => t + 1);
            }
            const olderFmt = toChartData(
              transformChartKlines(older, chartType, renkoBoxSize),
              !delayed && isCryptoOrderflow
            );
            callback(olderFmt, { forward: older.length >= 500 });
          } catch {
            callback([], { forward: false });
          }
        } else {
          callback([], { forward: false, backward: false });
        }
      },
      subscribeBar: wsSubscribeRef.current?.subscribeBar,
      unsubscribeBar: wsSubscribeRef.current?.unsubscribeBar,
    });
  }, [chartType, renkoBoxSize, replayMode, replayVisibleCount, replayCutoffTs, isPrimary, delayed, setReplayCutoffTs]);

  // Listen to sibling split pane crosshair & range sync broadcasts
  React.useEffect(() => {
    const onCrosshair = (e: Event) => {
      const detail = (e as CustomEvent<{ source: string; timestamp: number }>).detail;
      if (!syncSplitCrosshair || !chartRef.current || !detail) return;
      if (detail.source === paneId) {
        setSyncedCrosshairX(null);
        return;
      }
      try {
        const px = chartRef.current.convertToPixel?.([{ timestamp: detail.timestamp }], { paneId: "candle_pane" });
        const pt = Array.isArray(px) ? px[0] : px;
        if (typeof pt?.x === "number" && Number.isFinite(pt.x) && pt.x >= 0) {
          const dt = new Date(detail.timestamp);
          const lbl = Number.isNaN(dt.getTime())
            ? ""
            : `${String(dt.getHours()).padStart(2, "0")}:${String(dt.getMinutes()).padStart(2, "0")}`;
          setSyncedCrosshairX({ x: Math.round(pt.x), label: lbl });
        } else {
          setSyncedCrosshairX(null);
        }
      } catch {
        setSyncedCrosshairX(null);
      }
    };
    const onRange = (e: Event) => {
      const detail = (e as CustomEvent<{ source: string; timestamp: number; barSpace?: number }>).detail;
      if (!syncSplitRange || !chartRef.current || !detail || detail.source === paneId) return;
      suppressSyncBroadcastRef.current = true;
      try {
        if (typeof detail.barSpace === "number" && Number.isFinite(detail.barSpace) && detail.barSpace > 0) {
          chartRef.current.setBarSpace?.(detail.barSpace);
        }
        chartRef.current.scrollToTimestamp?.(detail.timestamp, 0);
      } finally {
        setTimeout(() => {
          suppressSyncBroadcastRef.current = false;
        }, 40);
      }
    };
    window.addEventListener("mersadx:pane-crosshair", onCrosshair);
    window.addEventListener("mersadx:pane-range", onRange);
    return () => {
      window.removeEventListener("mersadx:pane-crosshair", onCrosshair);
      window.removeEventListener("mersadx:pane-range", onRange);
    };
  }, [paneId, syncSplitCrosshair, syncSplitRange]);

  // Update chart styles when chartType, theme, legendVisible, grid, crosshair, or candle colors change
  React.useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    chart.setStyles(
      buildChartStyles(
        chartType,
        theme,
        legendVisible,
        gridVisible,
        candleUpColor,
        candleDownColor,
        gridStyle,
        gridOpacity,
        crosshairVisible,
        uiDensity,
        chartThemePreset,
        surfaceStyle,
        glassCandles
      ) as any
    );
    chart.removeIndicator({ id: "chart_custom_series" });
    const customChartSeriesMap: Partial<Record<ChartType, string>> = {
      baseline: "MX_CHART_BASELINE",
      "step-line": "MX_CHART_STEPLINE",
      "hlc-area": "MX_CHART_HLC_AREA",
      columns: "MX_CHART_COLUMNS",
      "histogram-bar": "MX_CHART_HISTOGRAM",
      "kagi-style": "MX_CHART_KAGI",
      "volume-candles": "MX_CHART_VOLCANDLES",
    };
    const customSeriesInd =
      customChartSeriesMap[chartType] ??
      (glassCandles && isGlassCandleChartType(chartType) ? "MX_GLASS_CANDLES" : undefined);
    if (customSeriesInd) {
      const palette = resolveCanvasPalette({ theme, preset: chartThemePreset, surfaceStyle });
      const mergedPaintBars =
        customSeriesInd === "MX_GLASS_CANDLES"
          ? customScripts
              .filter((s) => s.visible && (s.overlay || s.scriptKind === "tool"))
              .flatMap((s) => {
                const res = isPrimary ? s.result : (paneScriptResults[s.id]?.result ?? s.result);
                return res?.paintBars ?? [];
              })
          : undefined;
      chart.createIndicator(
        {
          id: "chart_custom_series",
          name: customSeriesInd,
          paneId: "candle_pane",
          extendData: {
            theme: palette.isDark ? "dark" : "light",
            upColor: candleUpColor || (customSeriesInd === "MX_GLASS_CANDLES" ? null : palette.upColor),
            downColor: candleDownColor || (customSeriesInd === "MX_GLASS_CANDLES" ? null : palette.downColor),
            accentColor: palette.accentColor,
            ...(mergedPaintBars ? { paintBars: mergedPaintBars } : {}),
          },
        },
        true
      );
    }
  }, [
    chartType,
    theme,
    surfaceStyle,
    chartThemePreset,
    uiDensity,
    legendVisible,
    gridVisible,
    candleUpColor,
    candleDownColor,
    gridStyle,
    gridOpacity,
    crosshairVisible,
    glassCandles,
    customScripts,
    paneScriptResults,
    isPrimary,
    chartReadyTick,
  ]);

  // Sync active indicators onto the chart (recreate cleanly when panel or select params change)
  const effectiveIndicators =
    paneIndex > 0 && paneIndicators[paneIndex]?.length
      ? paneIndicators[paneIndex]
      : activeIndicators;

  const tooltipActionRefs = React.useRef({
    effectiveIndicators,
    indicatorDefs,
    setSelectedIndicator,
    setSelectedIndicatorInstanceId,
    setSelectedCustomScriptId,
    setIndicatorsModalOpen,
    openCustomScriptEditor,
    toggleCustomScript,
    removeCustomScriptFromChart,
    toggleIndicator,
    removeIndicator,
  });
  tooltipActionRefs.current = {
    effectiveIndicators,
    indicatorDefs,
    setSelectedIndicator,
    setSelectedIndicatorInstanceId,
    setSelectedCustomScriptId,
    setIndicatorsModalOpen,
    openCustomScriptEditor,
    toggleCustomScript,
    removeCustomScriptFromChart,
    toggleIndicator,
    removeIndicator,
  };

  const activeFootprintInst = React.useMemo(
    () => effectiveIndicators.find((i) => i.visible && i.defId === "footprint"),
    [effectiveIndicators]
  );
  const activeBubblesInst = React.useMemo(
    () => effectiveIndicators.find((i) => i.visible && i.defId === "volume-bubbles"),
    [effectiveIndicators]
  );
  const hasFootprintActive = Boolean(activeFootprintInst);
  const hasOrderflowStreamActive = Boolean(activeFootprintInst || activeBubblesInst);
  const fpTickGroupMultiplier = Number(activeFootprintInst?.params?.tickGroupMultiplier ?? 1) || 1;
  const fpImbalanceRatio = Number(activeFootprintInst?.params?.imbalanceRatio ?? 3) || 3;
  const fpStackCount = Number(activeFootprintInst?.params?.stackCount ?? 3) || 3;
  const fpBackfillRecent = Boolean(activeFootprintInst?.params?.backfillRecent);

  // Ref-counted shared @aggTrade stream (1 WS for Footprint + Volume Bubbles).
  // Zero per-tick React setState: flushes directly to chart.overrideIndicator on rAF.
  React.useEffect(() => {
    if (!hasOrderflowStreamActive || !isCryptoOrderflow || delayed) {
      orderflowSnapshotRef.current = null;
      if (orderflowRafRef.current !== null && typeof window !== "undefined") {
        window.cancelAnimationFrame(orderflowRafRef.current);
        orderflowRafRef.current = null;
      }
      setOrderflowMeta((prev) =>
        prev.barCount === 0 && !prev.backfilled ? prev : { barCount: 0, backfilled: false }
      );
      return;
    }

    const intervalMs = INTERVAL_MS_MAP[interval] ?? 60_000;
    const pushToChart = (snap: OrderflowStreamSnapshot) => {
      const chart = chartRef.current;
      if (!chart) return;
      for (const inst of tooltipActionRefs.current.effectiveIndicators) {
        if (!inst.visible) continue;
        if (inst.defId !== "footprint" && inst.defId !== "volume-bubbles") continue;
        const meta = renderedIndMapRef.current.get(inst.id);
        if (!meta) continue;
        if (inst.defId === "footprint") {
          chart.overrideIndicator({
            id: meta.kcId,
            name: "MX_FOOTPRINT",
            zLevel: 10,
            extendData: {
              displayMode: (inst.params?.displayMode as "bid_ask" | "delta" | "total") ?? "bid_ask",
              getRealBars: () => orderflowSnapshotRef.current?.footprintBars,
              intervalMs,
              streamVersion: snap.version,
              isCryptoRealFeed: true,
              isArabic: locale === "ar",
              theme,
            },
          });
        } else {
          chart.overrideIndicator({
            id: meta.kcId,
            name: "MX_VOL_BUBBLES",
            zLevel: 12,
            extendData: {
              getClusters: () => orderflowSnapshotRef.current?.bubbleClusters,
              intervalMs,
              streamVersion: snap.version,
              isCryptoRealFeed: true,
              isArabic: locale === "ar",
              theme,
            },
          });
        }
      }
    };

    const unsubscribe = orderflowStreamManager.subscribe(
      symbol,
      {
        intervalMs,
        tickGroupMultiplier: fpTickGroupMultiplier,
        imbalanceRatio: fpImbalanceRatio,
        stackCount: fpStackCount,
        backfillRecent: fpBackfillRecent,
      },
      (snap) => {
        orderflowSnapshotRef.current = snap;
        // Only update small badge state when barCount or backfilled flag changes
        setOrderflowMeta((prev) =>
          prev.barCount === snap.barCount && prev.backfilled === snap.backfilled
            ? prev
            : { barCount: snap.barCount, backfilled: snap.backfilled }
        );
        if (typeof window !== "undefined" && typeof window.requestAnimationFrame === "function") {
          if (orderflowRafRef.current === null) {
            orderflowRafRef.current = window.requestAnimationFrame(() => {
              orderflowRafRef.current = null;
              if (orderflowSnapshotRef.current) {
                pushToChart(orderflowSnapshotRef.current);
              }
            });
          }
        } else {
          pushToChart(snap);
        }
      }
    );

    return () => {
      unsubscribe();
      orderflowSnapshotRef.current = null;
      if (orderflowRafRef.current !== null && typeof window !== "undefined") {
        window.cancelAnimationFrame(orderflowRafRef.current);
        orderflowRafRef.current = null;
      }
    };
  }, [
    hasOrderflowStreamActive,
    isCryptoOrderflow,
    delayed,
    symbol,
    interval,
    fpTickGroupMultiplier,
    fpImbalanceRatio,
    fpStackCount,
    fpBackfillRecent,
    locale,
    theme,
  ]);

  React.useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;

    const visibleActive = effectiveIndicators.filter((i) => i.visible);
    const wantedIds = new Set(visibleActive.map((i) => i.id));

    for (const [storeId, meta] of renderedIndMapRef.current.entries()) {
      if (!wantedIds.has(storeId)) {
        chart.removeIndicator({ id: meta.kcId });
        renderedIndMapRef.current.delete(storeId);
      }
    }

    for (const inst of visibleActive) {
      const def = indicatorDefs.find((d) => d.id === inst.defId);
      const reg = resolveIndicatorRegistration(inst.defId);
      const targetPaneId =
        inst.panel === "price" || (inst.defId === "vol" && volumeOverlay)
          ? "candle_pane"
          : `pane_${inst.id}`;
      const rawNumericParams = (def?.params ?? [])
        .filter((p) => p.type === "number")
        .map((p) => Number(inst.params[p.key] ?? p.default));
      const calcParams = resolveCalcParams(inst.defId, rawNumericParams, inst.params);

      const selectEntries = (def?.params ?? [])
        .filter((p) => p.type === "select" || p.type === "boolean")
        .map((p) => [p.key, inst.params[p.key] ?? p.default] as const);
      const baseExt = selectEntries.length > 0 ? Object.fromEntries(selectEntries) : undefined;
      const orderflowIntervalMs = INTERVAL_MS_MAP[interval] ?? 60_000;
      const extendData =
        inst.defId === "footprint"
          ? {
              ...(baseExt ?? {}),
              getRealBars: () => orderflowSnapshotRef.current?.footprintBars,
              intervalMs: orderflowIntervalMs,
              streamVersion: orderflowSnapshotRef.current?.version ?? 0,
              isCryptoRealFeed: !delayed && isCryptoOrderflow,
              isArabic: locale === "ar",
              theme,
            }
          : inst.defId === "volume-bubbles"
            ? {
                ...(baseExt ?? {}),
                getClusters: () => orderflowSnapshotRef.current?.bubbleClusters,
                intervalMs: orderflowIntervalMs,
                streamVersion: orderflowSnapshotRef.current?.version ?? 0,
                isCryptoRealFeed: !delayed && isCryptoOrderflow,
                isArabic: locale === "ar",
                theme,
              }
            : inst.defId === "cvd"
              ? {
                  ...(baseExt ?? {}),
                  isCryptoRealFeed: !delayed && isCryptoOrderflow,
                  isArabic: locale === "ar",
                  theme,
                  visibleFromIdx:
                    baseExt?.resetMode === "visible_range"
                      ? chart.getVisibleRange?.()?.from ?? 0
                      : undefined,
                }
              : inst.defId === "tpo-profile"
                ? { ...(baseExt ?? {}), theme }
                : baseExt;
      const selectKey =
        inst.defId === "footprint" || inst.defId === "volume-bubbles"
          ? JSON.stringify({
              ...(baseExt ?? {}),
              crypto: !delayed && isCryptoOrderflow,
              locale,
              theme,
            })
          : inst.defId === "cvd"
            ? JSON.stringify({
                ...(baseExt ?? {}),
                crypto: !delayed && isCryptoOrderflow,
                locale,
                theme,
              })
            : inst.defId === "tpo-profile"
              ? JSON.stringify({ ...(baseExt ?? {}), theme })
              : JSON.stringify(baseExt ?? {});

      const styles = inst.color
        ? {
          lines: [
            { color: inst.color },
            { color: inst.color },
            { color: inst.color },
            { color: inst.color },
          ],
          bars: [{ upColor: inst.color, downColor: inst.color, noChangeColor: inst.color }],
          circles: [
            {
              color: inst.color,
              upColor: inst.color,
              downColor: inst.color,
              noChangeColor: inst.color,
            },
          ],
        }
        : undefined;

      const existing = renderedIndMapRef.current.get(inst.id);
      if (existing && (existing.paneId !== targetPaneId || existing.selectKey !== selectKey)) {
        chart.removeIndicator({ id: existing.kcId });
        renderedIndMapRef.current.delete(inst.id);
      }

      const zLevel =
        inst.defId === "footprint"
          ? 10
          : inst.defId === "volume-bubbles"
            ? 12
            : undefined;
      const current = renderedIndMapRef.current.get(inst.id);
      if (current) {
        chart.overrideIndicator({
          id: current.kcId,
          name: reg.kcName,
          calcParams,
          ...(zLevel !== undefined ? { zLevel } : {}),
          ...(extendData ? { extendData } : {}),
          ...(styles ? { styles } : {}),
        });
      } else {
        const createdId = chart.createIndicator(
          {
            id: `ind_${inst.id}`,
            name: reg.kcName,
            paneId: targetPaneId,
            calcParams,
            ...(zLevel !== undefined ? { zLevel } : {}),
            ...(extendData ? { extendData } : {}),
            ...(styles ? { styles } : {}),
          },
          true
        );
        if (createdId) {
          renderedIndMapRef.current.set(inst.id, {
            kcId: createdId,
            paneId: targetPaneId,
            selectKey,
          });
        }
      }
    }
  }, [effectiveIndicators, indicatorDefs, volumeOverlay, chartReadyTick, delayed, isCryptoOrderflow, locale, theme, interval]);

  // Auto main-pane Volume overlay when enabled without explicit VOL indicator
  React.useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const hasExplicitVol = effectiveIndicators.some((i) => i.defId === "vol" && i.visible);
    chart.removeIndicator({ id: "auto_vol_overlay" });
    if (volumeOverlay && !hasExplicitVol) {
      chart.createIndicator(
        {
          id: "auto_vol_overlay",
          name: "MX_VOL_OVERLAY",
          calcParams: [5, 10, 20],
          paneId: "candle_pane",
        },
        true
      );
    }
  }, [volumeOverlay, effectiveIndicators, chartReadyTick]);

  // Live best Bid/Ask price lines for Binance Spot symbols only
  React.useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    chart.removeOverlay({ groupId: "bid-ask" });
    const symDesc = parseSymbolDescriptor(symbol);
    if (!bidAskVisible || delayed || !isFocusedPane || symDesc.sourceKind !== "binance_spot" || symDesc.isCryptoIndex) return;

    let active = true;
    const fetchBook = async () => {
      try {
        const res = await fetch(
          `https://data-api.binance.vision/api/v3/ticker/bookTicker?symbol=${encodeURIComponent(
            symbol.toUpperCase()
          )}`
        );
        if (!res.ok || !active) return;
        const data = await res.json();
        const bid = Number(data?.bidPrice);
        const ask = Number(data?.askPrice);
        const ts = allKlinesRef.current[0]?.openTime ?? Date.now();
        if (!active || !chartRef.current) return;
        chartRef.current.removeOverlay({ groupId: "bid-ask" });
        if (Number.isFinite(bid) && bid > 0) {
          chartRef.current.createOverlay({
            name: "priceLine",
            groupId: "bid-ask",
            lock: true,
            points: [{ timestamp: ts, value: bid }],
            extendData: "Bid",
            styles: {
              line: { color: "rgba(34, 197, 94, 0.65)", style: "dashed", dashedValue: [3, 3], size: 1 },
              text: { color: "#ffffff", backgroundColor: "#15803d" },
            },
          });
        }
        if (Number.isFinite(ask) && ask > 0) {
          chartRef.current.createOverlay({
            name: "priceLine",
            groupId: "bid-ask",
            lock: true,
            points: [{ timestamp: ts, value: ask }],
            extendData: "Ask",
            styles: {
              line: { color: "rgba(239, 68, 68, 0.65)", style: "dashed", dashedValue: [3, 3], size: 1 },
              text: { color: "#ffffff", backgroundColor: "#b91c1c" },
            },
          });
        }
      } catch {
        // ignore offline bookTicker failure
      }
    };
    void fetchBook();
    const id = setInterval(() => void fetchBook(), 5000);
    return () => {
      active = false;
      clearInterval(id);
      chartRef.current?.removeOverlay({ groupId: "bid-ask" });
    };
  }, [bidAskVisible, delayed, isFocusedPane, symbol, chartReadyTick]);

  // Re-evaluate custom scripts automatically when candles reload, replay moves, OR script inputs change
  React.useEffect(() => {
    if (allKlinesRef.current.length === 0 || customScripts.length === 0) return;

    const visibleRaw = replayMode
      ? isPrimary
        ? allKlinesRef.current.slice(0, Math.min(allKlinesRef.current.length, Math.max(10, replayVisibleCount)))
        : replayCutoffTs
          ? allKlinesRef.current.filter((k) => k.openTime <= replayCutoffTs)
          : allKlinesRef.current.slice(0, Math.min(allKlinesRef.current.length, Math.max(10, replayVisibleCount)))
      : allKlinesRef.current;
    const toCandleSlice = (bars: Kline[]) =>
      bars.map((k) => ({
        time: k.openTime,
        open: k.open,
        high: k.high,
        low: k.low,
        close: k.close,
        volume: k.volume,
      }));
    const candleSliceStd = toCandleSlice(visibleRaw.slice(-500));
    const candleSliceDeep = customScripts.some((s) => s.deepBacktest) ? toCandleSlice(visibleRaw) : candleSliceStd;
    const replaySig = replayMode ? `r:${visibleRaw.length}:${replayCutoffTs ?? 0}` : "live";
    const timestampsStd = candleSliceStd.map((c) => c.time);
    const timestampsDeep = candleSliceDeep.map((c) => c.time);
    const reqSymbol = symbol;
    const reqInterval = interval;
    const reqBarsSeq = barsLoadSeqRef.current;

    const evalTheme: "dark" | "light" = theme === "light" ? "light" : "dark";
    const evalLocale: "ar" | "en" = localeRef.current === "ar" ? "ar" : "en";
    for (const scr of customScripts) {
      const candleSlice = scr.deepBacktest ? candleSliceDeep : candleSliceStd;
      const timestamps = scr.deepBacktest ? timestampsDeep : timestampsStd;
      if (scr.isPrivateRuntime && scr.scriptId) {
        const lastBarTime = candleSlice[candleSlice.length - 1]?.time ?? 0;
        const evalSig = `${reqSymbol}:${reqInterval}:${evalTheme}:${reqBarsSeq}:${lastBarTime}:${replaySig}:${scr.deepBacktest ? "deep" : "std"}:private:${scr.scriptId}:${JSON.stringify(scr.otherNeeds ?? [])}:${JSON.stringify(scr.inputs ?? {})}`;
        if (
          renderedEvalSigRef.current.get(scr.id) === evalSig ||
          inflightEvalSigRef.current.get(scr.id) === evalSig
        ) {
          continue;
        }
        const runGen = (scriptRunGenRef.current.get(scr.id) ?? 0) + 1;
        scriptRunGenRef.current.set(scr.id, runGen);
        inflightEvalSigRef.current.set(scr.id, evalSig);
        const isStaleRun = () =>
          symbolRef.current !== reqSymbol ||
          intervalRef.current !== reqInterval ||
          barsLoadSeqRef.current !== reqBarsSeq ||
          scriptRunGenRef.current.get(scr.id) !== runGen;

        void (async () => {
          try {
            const sb = getSupabaseClient();
            const token = (await sb?.auth.getSession())?.data.session?.access_token;
            if (isStaleRun()) return;
            if (!token) {
              const msg = tx("سجّل الدخول لتشغيل السكربتات الخاصة.", "Sign in to execute private scripts.");
              if (isPrimary) {
                setCustomScriptRuntimeError(scr.id, msg, { symbol: reqSymbol, timeframe: reqInterval });
              }
              if (notifiedScriptErrsRef.current.get(scr.id) !== msg) {
                notifiedScriptErrsRef.current.set(scr.id, msg);
                addToast({ title: scr.title, description: msg, type: "warning", duration: 4000 });
              }
              return;
            }
            const otherMap = scr.source
              ? await loadOtherCandlesForScript(scr.source, reqInterval, candleSlice.length, undefined, scr.inputs)
              : scr.otherNeeds && scr.otherNeeds.length > 0
                ? await loadOtherCandlesByRefs(scr.otherNeeds, reqInterval, candleSlice.length, undefined, scr.inputs)
                : {};
            if (isStaleRun()) return;
            const serializedOther: Record<string, Array<{ timestamp: number; open: number; high: number; low: number; close: number; volume: number }>> = {};
            for (const [kSym, bars] of Object.entries(otherMap)) {
              serializedOther[kSym] = bars.map((b) => ({
                timestamp: b.time,
                open: b.open,
                high: b.high,
                low: b.low,
                close: b.close,
                volume: b.volume,
              }));
            }
            const resp = await fetch(`${getApiBaseUrl()}/api/v1/scripts/execute-private`, {
              method: "POST",
              headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
              body: JSON.stringify({
                script_id: scr.scriptId,
                symbol: reqSymbol,
                timeframe: reqInterval,
                inputs: scr.inputs ?? {},
                other_candles: serializedOther,
                candles: candleSlice.map((c) => ({
                  timestamp: c.time,
                  open: c.open,
                  high: c.high,
                  low: c.low,
                  close: c.close,
                  volume: c.volume,
                })),
              }),
            });
            if (isStaleRun()) return;
            if (!resp.ok) {
              const errJson = await resp.json().catch(() => ({}));
              const errMsg = errJson.detail || `Server error (${resp.status})`;
              if (isPrimary) {
                setCustomScriptRuntimeError(scr.id, errMsg, { symbol: reqSymbol, timeframe: reqInterval });
              }
              if (notifiedScriptErrsRef.current.get(scr.id) !== errMsg) {
                notifiedScriptErrsRef.current.set(scr.id, errMsg);
                addToast({ title: scr.title, description: errMsg, type: "error", duration: 4000 });
              }
              return;
            }
            const result = await resp.json();
            if (isStaleRun()) return;
            renderedEvalSigRef.current.set(scr.id, evalSig);
            notifiedScriptErrsRef.current.delete(scr.id);
            if (isPrimary) {
              if (
                Array.isArray(result.otherNeeds) &&
                result.otherNeeds.length > 0 &&
                JSON.stringify(result.otherNeeds) !== JSON.stringify(scr.otherNeeds ?? [])
              ) {
                updateCustomScriptSource(scr.id, { otherNeeds: result.otherNeeds });
              }
              updateCustomScriptResult(scr.id, result, timestamps, {
                symbol: reqSymbol,
                timeframe: reqInterval,
                error: null,
                logs: result.logs ?? [],
              });
            } else {
              setPaneScriptResults((prev) => ({ ...prev, [scr.id]: { result, timestamps } }));
            }
          } catch (err: any) {
            if (isStaleRun() || !isPrimary) return;
            const errMsg = err?.message || tx("فشل تشغيل السكربت الخاص.", "Private script request failed.");
            setCustomScriptRuntimeError(scr.id, errMsg, { symbol: reqSymbol, timeframe: reqInterval });
            if (notifiedScriptErrsRef.current.get(scr.id) !== errMsg) {
              notifiedScriptErrsRef.current.set(scr.id, errMsg);
              addToast({ title: scr.title, description: errMsg, type: "error", duration: 4000 });
            }
          } finally {
            if (inflightEvalSigRef.current.get(scr.id) === evalSig) {
              inflightEvalSigRef.current.delete(scr.id);
            }
          }
        })();
        continue;
      }
      if (!scr.source || !scr.language) continue;
      const evalSig = `${reqSymbol}:${reqInterval}:${evalTheme}:${reqBarsSeq}:${scriptEvalTick}:${replaySig}:${scr.barMagnifier ? "bm" : "nobm"}:${scr.deepBacktest ? "deep" : "std"}:${scr.language}:${fnv1aHash(scr.source)}:${JSON.stringify(scr.inputs ?? {})}`;
      if (
        renderedEvalSigRef.current.get(scr.id) === evalSig ||
        inflightEvalSigRef.current.get(scr.id) === evalSig
      ) {
        continue;
      }
      const runGen = (scriptRunGenRef.current.get(scr.id) ?? 0) + 1;
      scriptRunGenRef.current.set(scr.id, runGen);
      inflightEvalSigRef.current.set(scr.id, evalSig);
      const isStaleRun = () =>
        symbolRef.current !== reqSymbol ||
        intervalRef.current !== reqInterval ||
        barsLoadSeqRef.current !== reqBarsSeq ||
        scriptRunGenRef.current.get(scr.id) !== runGen;

      void (async () => {
        try {
          const otherCandles = await loadOtherCandlesForScript(
            scr.source!,
            reqInterval,
            candleSlice.length,
            undefined,
            scr.inputs
          );
          if (isStaleRun()) return;
          let subCandles: Array<{ time: number; open: number; high: number; low: number; close: number; volume: number }> | undefined;
          if (scr.barMagnifier && scr.language === "mersadscript") {
            const ltfMap: Record<string, string> = { "15m": "1m", "30m": "1m", "1h": "5m", "4h": "15m", "1d": "1h" };
            const ltf = ltfMap[reqInterval];
            if (ltf) {
              try {
                const { klines: subRaw } = await fetchUnifiedKlines(reqSymbol, ltf, 1000);
                const clippedSub = replayMode && replayCutoffTs ? subRaw.filter((k) => k.openTime <= replayCutoffTs) : subRaw;
                subCandles = clippedSub.map((k) => ({
                  time: k.openTime,
                  open: k.open,
                  high: k.high,
                  low: k.low,
                  close: k.close,
                  volume: k.volume,
                }));
              } catch {
                // fallback gracefully without lower-TF bars
              }
            }
          }
          if (isStaleRun()) return;
          const res = await scriptEngine.run(scr.language!, scr.source!, {
            candles: candleSlice,
            inputs: scr.inputs ?? {},
            symbol: reqSymbol,
            otherCandles,
            subCandles,
            theme: evalTheme,
            locale: evalLocale,
          });
          if (isStaleRun()) return;
          if (res.ok && res.result) {
            renderedEvalSigRef.current.set(scr.id, evalSig);
            notifiedScriptErrsRef.current.delete(scr.id);
            if (isPrimary) {
              updateCustomScriptResult(scr.id, res.result, timestamps, {
                symbol: reqSymbol,
                timeframe: reqInterval,
                evalTimeMs: res.evalTimeMs,
                error: null,
                logs: res.result.logs ?? [],
              });
            } else {
              setPaneScriptResults((prev) => ({ ...prev, [scr.id]: { result: res.result!, timestamps } }));
            }
          } else if (res.error && isPrimary) {
            renderedEvalSigRef.current.set(scr.id, evalSig);
            setCustomScriptRuntimeError(scr.id, res.error, {
              symbol: reqSymbol,
              timeframe: reqInterval,
              evalTimeMs: res.evalTimeMs,
            });
            const prevErr = notifiedScriptErrsRef.current.get(scr.id);
            if (prevErr !== res.error) {
              notifiedScriptErrsRef.current.set(scr.id, res.error);
              addToast({
                title: scr.title || tx("خطأ في السكربت", "Script Error"),
                description: res.error,
                type: "error",
                duration: 4000,
              });
            }
          }
        } catch (err: any) {
          if (isStaleRun() || !isPrimary) return;
          const msg = err?.message || tx("تعذر تشغيل السكربت", "Script evaluation failed");
          setCustomScriptRuntimeError(scr.id, msg, { symbol: reqSymbol, timeframe: reqInterval });
          const prevErr = notifiedScriptErrsRef.current.get(scr.id);
          if (prevErr !== msg) {
            notifiedScriptErrsRef.current.set(scr.id, msg);
            addToast({
              title: scr.title || tx("خطأ في السكربت", "Script Error"),
              description: msg,
              type: "error",
              duration: 4000,
            });
          }
        } finally {
          if (inflightEvalSigRef.current.get(scr.id) === evalSig) {
            inflightEvalSigRef.current.delete(scr.id);
          }
        }
      })();
    }
  }, [isPrimary, symbol, interval, theme, chartReadyTick, scriptEvalTick, replayMode, replayVisibleCount, replayCutoffTs, customScripts, updateCustomScriptResult, setCustomScriptRuntimeError, updateCustomScriptSource, addToast, tx]);

  const paperForwardRef = React.useRef({
    liveLastPrice,
    balance: paperAccount.balance,
    placePaperOrder,
  });
  paperForwardRef.current = {
    liveLastPrice,
    balance: paperAccount.balance,
    placePaperOrder,
  };

  // Sync Custom Scripts onto the chart (primary & secondary split panes)
  React.useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;

    const visibleScripts = customScripts.filter((s) => {
      if (!s.visible) return false;
      if (!isPrimary) return Boolean(paneScriptResults[s.id]);
      if (s.lastEvalSymbol && s.lastEvalSymbol !== symbol) return false;
      if (s.lastEvalTimeframe && s.lastEvalTimeframe !== interval) return false;
      return true;
    });
    const wanted = new Set(visibleScripts.map((s) => s.id));

    for (const [sId, meta] of renderedScriptMapRef.current.entries()) {
      if (!wanted.has(sId)) {
        chart.removeIndicator({ id: meta.kcId });
        renderedScriptMapRef.current.delete(sId);
      }
    }

    chart.removeOverlay({ groupId: "script-markers" });
    chart.removeOverlay({ groupId: "script-tool-anchors" });

    const renderTheme: "dark" | "light" = theme === "light" ? "light" : "dark";
    for (const s of visibleScripts) {
      const scrResult = isPrimary ? s.result : (paneScriptResults[s.id]?.result ?? s.result);
      const scrTimestamps = isPrimary ? s.timestamps : (paneScriptResults[s.id]?.timestamps ?? s.timestamps);
      const canEditScript = !s.isPrivateRuntime && Boolean(s.source?.trim());
      const isOverlayScript = Boolean(s.overlay || s.scriptKind === "tool");
      const seriesSig = fnv1aHash(
        JSON.stringify([
          renderTheme,
          canEditScript,
          glassCandles,
          scrTimestamps?.length ?? 0,
          scrTimestamps?.[scrTimestamps.length - 1] ?? 0,
          scrResult.paintBars ?? [],
          scrResult.levels ?? [],
          scrResult.drawings ?? [],
          scrResult.series ?? [],
        ])
      );
      const existing = renderedScriptMapRef.current.get(s.id);
      if (existing && (existing.overlay !== isOverlayScript || existing.seriesSig !== seriesSig)) {
        chart.removeIndicator({ id: existing.kcId });
        renderedScriptMapRef.current.delete(s.id);
      }

      if (!renderedScriptMapRef.current.has(s.id)) {
        const createdId = chart.createIndicator(
          {
            id: `scr_${s.id}`,
            name: "MX_CUSTOM_SCRIPT",
            shortName: s.title || "SCRIPT",
            paneId: isOverlayScript ? "candle_pane" : `pane_scr_${s.id}`,
            extendData: {
              series: scrResult.series,
              timestamps: scrTimestamps,
              paintBars: scrResult.paintBars,
              levels: scrResult.levels,
              drawings: scrResult.drawings,
              theme: renderTheme,
              canEdit: canEditScript,
              glassCandles: Boolean(glassCandles && isGlassCandleChartType(chartType)),
            },
          },
          true
        );
        if (createdId) {
          renderedScriptMapRef.current.set(s.id, {
            kcId: createdId,
            overlay: isOverlayScript,
            seriesSig,
          });
        }
      }

      for (const m of scrResult.markers ?? []) {
        chart.createOverlay({
          name: "mxScriptMarker",
          groupId: "script-markers",
          lock: true,
          points: [{ timestamp: m.time, value: m.price }],
          extendData: { symbol: m.symbol, color: m.color, position: m.position },
        });
      }

      if (strategyMarkersVisible && scrResult.strategy?.trades?.length) {
        for (const tr of scrResult.strategy.trades) {
          chart.createOverlay({
            name: "mxScriptMarker",
            groupId: "script-markers",
            lock: true,
            points: [{ timestamp: tr.entryTime, value: tr.entryPrice }],
            extendData: {
              symbol: tr.side === "buy" ? "▲ BUY" : "▼ SELL",
              color: tr.side === "buy" ? "#22c55e" : "#ef4444",
              position: tr.side === "buy" ? "below" : "above",
            },
          });
          chart.createOverlay({
            name: "mxScriptMarker",
            groupId: "script-markers",
            lock: true,
            points: [{ timestamp: tr.exitTime, value: tr.exitPrice }],
            extendData: {
              symbol: tr.reason === "stop" ? "SL" : tr.reason === "target" ? "TP" : tr.pnl >= 0 ? "✓ EXIT" : "✕ EXIT",
              color: tr.pnl >= 0 ? "#3b82f6" : "#f59e0b",
              position: tr.side === "buy" ? "above" : "below",
            },
          });
        }
      }

      if (isPrimary) {
        const ptDefs = (s.inputDefs ?? []).filter((d) => d.kind === "point");
        for (const ptDef of ptDefs) {
          const tsVal = Number(s.inputs?.[ptDef.key] ?? ptDef.default ?? 0);
          const pxVal = Number(s.inputs?.[`${ptDef.key}_price`] ?? ptDef.pointPrice ?? 0);
          if (tsVal > 0 && pxVal > 0) {
            chart.createOverlay({
              id: `tool-pt-${s.id}-${ptDef.key}`,
              name: "mxToolAnchor",
              groupId: "script-tool-anchors",
              lock: false,
              points: [{ timestamp: tsVal, value: pxVal }],
              extendData: { label: ptDef.label || ptDef.key, color: "#f59e0b" },
              onPressedMoveEnd: (ev: any) => {
                const mvPt = ev?.overlay?.points?.[0];
                const nextVal = mvPt?.value;
                let nextTs = Number(mvPt?.timestamp ?? 0);
                if (!nextTs && typeof mvPt?.dataIndex === "number" && allKlinesRef.current.length >= 2) {
                  const bars = allKlinesRef.current;
                  const stepMs = Math.max(1000, bars[bars.length - 1].openTime - bars[bars.length - 2].openTime);
                  const idx = Math.round(mvPt.dataIndex);
                  nextTs =
                    idx >= 0 && idx < bars.length
                      ? bars[idx].openTime
                      : idx < 0
                        ? bars[0].openTime + idx * stepMs
                        : bars[bars.length - 1].openTime + (idx - (bars.length - 1)) * stepMs;
                }
                if (nextTs > 0 && typeof nextVal === "number" && Number.isFinite(nextVal)) {
                  updateCustomScriptInputs(s.id, {
                    [ptDef.key]: nextTs,
                    [`${ptDef.key}_price`]: roundAssetValue(nextVal, symbol),
                  });
                }
              },
            });
          }
        }
      }

      if (isPrimary) {
        const strat = s.result.strategy;
        if (strat && strat.totalTrades > 0) {
          const stratKey = `strat:${s.id}:${symbol}:${strat.totalTrades}:${strat.netProfitPct.toFixed(2)}`;
          if (!notifiedScriptAlertsRef.current.has(stratKey)) {
            notifiedScriptAlertsRef.current.add(stratKey);
            addToast({
              title: `${s.title || "Strategy"} · ${symbol}`,
              description: `${strat.totalTrades} trades · ${strat.netProfitPct >= 0 ? "+" : ""}${strat.netProfitPct.toFixed(2)}% · WR ${strat.winRate.toFixed(1)}%`,
              type: strat.netProfitPct >= 0 ? "success" : "warning",
              duration: 5000,
            });
          }
          if (s.autoForwardPaper) {
            const lastTr = strat.trades[strat.trades.length - 1];
            const prevBarTs = s.timestamps?.[Math.max(0, (s.timestamps?.length ?? 1) - 2)] ?? 0;
            if (lastTr && lastTr.entryTime >= prevBarTs) {
              const fwdKey = `fwd:${s.id}:${symbol}:${lastTr.entryTime}:${lastTr.side}`;
              if (!notifiedScriptAlertsRef.current.has(fwdKey)) {
                notifiedScriptAlertsRef.current.add(fwdKey);
                const fwd = paperForwardRef.current;
                const px = fwd.liveLastPrice ?? lastTr.entryPrice;
                const riskAmt = Math.max(10, fwd.balance * 0.01);
                const qty = Number((riskAmt / Math.max(1e-8, px * 0.01)).toFixed(px > 100 ? 4 : 2));
                fwd.placePaperOrder({
                  symbol,
                  side: lastTr.side,
                  orderType: "market",
                  qty,
                  marketPrice: px,
                  note: `Auto: ${s.title}`,
                });
              }
            }
          }
        }
        for (const a of (s.result.alerts ?? []).slice(0, 2)) {
          const barTs = a.time ?? s.timestamps?.[s.timestamps.length - 1] ?? 0;
          const alertKey = `${s.id}:${symbol}:${barTs}:${a.message}`;
          if (!notifiedScriptAlertsRef.current.has(alertKey)) {
            notifiedScriptAlertsRef.current.add(alertKey);
            addToast({
              title: s.title || tx("تنبيه سكربت", "Script Alert"),
              description: a.message,
              type: "info",
              duration: 4000,
            });
          }
        }
      }
    }
  }, [customScripts, paneScriptResults, isPrimary, symbol, interval, theme, glassCandles, chartType, chartReadyTick, strategyMarkersVisible, updateCustomScriptInputs, addToast, tx]);

  // Sync Compare Symbols onto the chart
  React.useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;

    const wanted = isMatchingPrimary ? new Set(compareSymbols) : new Set<string>();
    for (const [sym, kcId] of renderedCompareMapRef.current.entries()) {
      if (!wanted.has(sym)) {
        chart.removeIndicator({ id: kcId });
        renderedCompareMapRef.current.delete(sym);
      }
    }

    let cancelled = false;
    const palette = ["#f59e0b", "#06b6d4", "#ec4899"];
    compareSymbols.forEach((cmpSym, idx) => {
      if (renderedCompareMapRef.current.has(cmpSym)) return;
      (async () => {
        try {
          const { klines } = await fetchUnifiedKlines(cmpSym, interval, 500);
          if (cancelled || !chartRef.current || renderedCompareMapRef.current.has(cmpSym)) return;
          const pointsByTime: Record<number, number> = {};
          const seriesPoints: Array<{ ts: number; close: number }> = [];
          for (const k of klines) {
            const ts = toEpochMs(k.openTime);
            pointsByTime[ts] = k.close;
            seriesPoints.push({ ts, close: k.close });
          }
          seriesPoints.sort((a, b) => a.ts - b.ts);
          const createdId = chartRef.current.createIndicator(
            {
              id: `cmp_${cmpSym}`,
              name: "MX_COMPARE",
              shortName: `${cmpSym} %`,
              paneId: "pane_compare",
              extendData: {
                symbol: cmpSym,
                color: palette[idx % palette.length],
                pointsByTime,
                seriesPoints,
              },
              styles: { lines: [{ color: palette[idx % palette.length] }] },
            },
            true
          );
          if (createdId) {
            renderedCompareMapRef.current.set(cmpSym, createdId);
          }
        } catch {
          // ignore compare failure
        }
      })();
    });

    return () => {
      cancelled = true;
    };
  }, [compareSymbols, interval, isMatchingPrimary, chartReadyTick]);

  // Sync Draggable Paper Positions & Pending Order Brackets onto KLineChart
  React.useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    chart.removeOverlay({ groupId: "paper-positions" });
    if (!isMatchingPrimary) return;
    const raw = allKlinesRef.current;
    const lastBar = raw[raw.length - 1];
    if (!lastBar) return;

    const activeOrders = paperOrders.filter(
      (o) => o.symbol === symbol && (o.status === "open" || o.status === "pending")
    );
    for (const o of activeOrders) {
      const entryP = o.status === "pending" ? o.limitPrice ?? o.entryPrice : o.entryPrice;
      const entryColor = o.side === "buy" ? "#16a34a" : "#dc2626";
      chart.createOverlay({
        name: "mxOrderLine",
        groupId: "paper-positions",
        lock: o.status === "open",
        points: [{ timestamp: lastBar.openTime, value: entryP }],
        extendData: {
          label: `${o.side === "buy" ? "LONG" : "SHORT"} ${o.qty}`,
          color: o.status === "pending" ? "#f59e0b" : entryColor,
          dashed: o.status === "pending",
        },
        onPressedMoveEnd: (ev: any) => {
          const val = ev?.overlay?.points?.[0]?.value;
          if (o.status === "pending" && typeof val === "number" && Number.isFinite(val)) {
            const p = roundAssetValue(val, symbol);
            updatePaperOrder(o.id, { limitPrice: p, entryPrice: p });
          }
        },
      });
      if (o.tp && o.tp > 0) {
        const expProfit = Math.abs(o.tp - entryP) * o.qty;
        const slDist = o.sl ? Math.abs(entryP - o.sl) : 0;
        const rrStr = slDist > 0 ? ` ${(Math.abs(o.tp - entryP) / slDist).toFixed(2)}R` : "";
        chart.createOverlay({
          name: "mxOrderLine",
          groupId: "paper-positions",
          lock: false,
          points: [{ timestamp: lastBar.openTime, value: o.tp }],
          extendData: {
            label: `TP +$${expProfit.toFixed(2)}${rrStr}`,
            color: "#3b82f6",
            dashed: true,
          },
          onPressedMoveEnd: (ev: any) => {
            const val = ev?.overlay?.points?.[0]?.value;
            if (typeof val === "number" && Number.isFinite(val)) {
              const rounded = roundAssetValue(val, symbol);
              const check = validateBracketPrice(o.side, "tp", entryP, rounded);
              if (!check.valid) {
                addToast({
                  title: tx("تم رفض موضع الهدف", "Invalid Take Profit"),
                  description: tx(check.reasonAr ?? "", check.reasonEn ?? ""),
                  type: "warning",
                  duration: 2800,
                });
                setPaperOverlayTick((t) => t + 1);
                return;
              }
              updatePaperOrder(o.id, { tp: rounded });
            }
          },
        });
      }
      if (o.sl && o.sl > 0) {
        const expRisk = Math.abs(entryP - o.sl) * o.qty;
        chart.createOverlay({
          name: "mxOrderLine",
          groupId: "paper-positions",
          lock: false,
          points: [{ timestamp: lastBar.openTime, value: o.sl }],
          extendData: {
            label: `SL -$${expRisk.toFixed(2)}`,
            color: "#ef4444",
            dashed: true,
          },
          onPressedMoveEnd: (ev: any) => {
            const val = ev?.overlay?.points?.[0]?.value;
            if (typeof val === "number" && Number.isFinite(val)) {
              const rounded = roundAssetValue(val, symbol);
              const check = validateBracketPrice(o.side, "sl", entryP, rounded);
              if (!check.valid) {
                addToast({
                  title: tx("تم رفض موضع الوقف", "Invalid Stop Loss"),
                  description: tx(check.reasonAr ?? "", check.reasonEn ?? ""),
                  type: "warning",
                  duration: 2800,
                });
                setPaperOverlayTick((t) => t + 1);
                return;
              }
              updatePaperOrder(o.id, { sl: rounded });
            }
          },
        });
      }
    }
  }, [paperOrders, symbol, isMatchingPrimary, chartReadyTick, paperOverlayTick, updatePaperOrder, addToast, tx]);

  // Sync Active Price Alert Lines onto KLineChart
  React.useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    chart.removeOverlay({ groupId: "alert-lines" });
    if (!alertLinesVisible) return;
    const symAlerts = alerts.filter(
      (a) =>
        a.active &&
        a.symbol === symbol &&
        (a.condition === "priceAbove" || a.condition === "priceBelow" || a.condition === "cross")
    );
    const lastBar = allKlinesRef.current[allKlinesRef.current.length - 1];
    if (!lastBar || symAlerts.length === 0) return;

    for (const a of symAlerts) {
      const color =
        a.condition === "priceAbove"
          ? "#22c55e"
          : a.condition === "priceBelow"
            ? "#ef4444"
            : "#7c3aed";
      chart.createOverlay({
        id: `alert-line-${a.id}`,
        name: "priceLine",
        groupId: "alert-lines",
        lock: false,
        points: [{ timestamp: lastBar.openTime, value: a.value }],
        extendData: a.customMessage?.trim() || `${tx("تنبيه", "Alert")} @ ${a.value}`,
        styles: {
          line: { color, style: "dashed", dashedValue: [6, 4], size: 1.2 },
          text: { color: "#ffffff", backgroundColor: color },
        },
        onPressedMoveEnd: (ev: any) => {
          const val = ev?.overlay?.points?.[0]?.value;
          if (typeof val === "number" && Number.isFinite(val) && val > 0) {
            updateAlert(a.id, { value: roundAssetValue(val, symbol) });
          }
        },
      });
    }
  }, [alerts, alertLinesVisible, symbol, chartReadyTick, updateAlert, tx]);

  // UTC Session Breaks, ICT Killzones & Extended Hours (US ET Pre/After-Hours) Shading
  React.useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    chart.removeOverlay({ groupId: "session-killzones" });
    const raw = allKlinesRef.current;
    if (raw.length < 3 || (!sessionBreaksVisible && !killzonesVisible && !extendedHoursVisible)) return;

    const isDark = chartThemePreset === "paper" ? false : chartThemePreset === "oled" || chartThemePreset === "midnight" ? true : theme === "dark";
    if (sessionBreaksVisible) {
      let prevDay = Math.floor(raw[0].openTime / 86_400_000);
      const breakTimes: number[] = [];
      for (let i = 1; i < raw.length; i++) {
        const day = Math.floor(raw[i].openTime / 86_400_000);
        if (day !== prevDay) {
          prevDay = day;
          breakTimes.push(raw[i].openTime);
        }
      }
      for (const ts of breakTimes.slice(-24)) {
        chart.createOverlay({
          name: "verticalStraightLine",
          groupId: "session-killzones",
          lock: true,
          points: [{ timestamp: ts, value: raw[raw.length - 1].close }],
          styles: {
            line: {
              color: isDark ? "rgba(148, 163, 184, 0.25)" : "rgba(100, 116, 139, 0.28)",
              style: "dashed",
              dashedValue: [4, 4],
              size: 1,
            },
          },
        });
      }
    }

    if (killzonesVisible) {
      const SESSIONS = [
        { key: "ASIA", startH: 0, endH: 5, color: "#06b6d4" },
        { key: "LDN", startH: 7, endH: 10, color: "#f59e0b" },
        { key: "NY", startH: 13, endH: 16, color: "#7c3aed" },
      ];
      const recentCutoff = raw[raw.length - 1].openTime - 5 * 86_400_000;
      const recentBars = raw.filter((b) => b.openTime >= recentCutoff);
      const buckets = new Map<string, { label: string; color: string; startTs: number; endTs: number; hi: number; lo: number }>();
      for (const b of recentBars) {
        const dt = new Date(b.openTime);
        const h = dt.getUTCHours();
        const dayKey = Math.floor(b.openTime / 86_400_000);
        const matched = SESSIONS.find((s) => h >= s.startH && h < s.endH);
        if (!matched) continue;
        const mapKey = `${dayKey}-${matched.key}`;
        const cur = buckets.get(mapKey);
        if (!cur) {
          buckets.set(mapKey, {
            label: matched.key,
            color: matched.color,
            startTs: b.openTime,
            endTs: b.openTime,
            hi: b.high,
            lo: b.low,
          });
        } else {
          cur.endTs = b.openTime;
          cur.hi = Math.max(cur.hi, b.high);
          cur.lo = Math.min(cur.lo, b.low);
        }
      }
      for (const kz of buckets.values()) {
        if (kz.endTs <= kz.startTs) continue;
        chart.createOverlay({
          name: "rectZone",
          groupId: "session-killzones",
          lock: true,
          points: [
            { timestamp: kz.startTs, value: kz.hi },
            { timestamp: kz.endTs, value: kz.lo },
          ],
          extendData: { label: `${kz.label} KZ` },
          styles: {
            line: { color: hexToRgbaAlpha(kz.color, 0.35), size: 1, style: "dashed", dashedValue: [3, 3] },
            polygon: { style: "fill", color: hexToRgbaAlpha(kz.color, 0.08) },
            rect: { style: "stroke_fill", color: hexToRgbaAlpha(kz.color, 0.08), borderColor: hexToRgbaAlpha(kz.color, 0.35), borderSize: 1 },
          },
        });
      }
    }

    if (extendedHoursVisible) {
      const etFmt = new Intl.DateTimeFormat("en-US", {
        timeZone: "America/New_York",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "numeric",
        minute: "numeric",
        hour12: false,
      });
      const recentCutoff = raw[raw.length - 1].openTime - 7 * 86_400_000;
      const recentBars = raw.filter((b) => b.openTime >= recentCutoff);
      const extBuckets = new Map<string, { kind: "PRE" | "POST"; startTs: number; endTs: number; hi: number; lo: number }>();
      for (const b of recentBars) {
        const parts = etFmt.formatToParts(b.openTime);
        let yr = "", mo = "", dy = "", hr = 0, mn = 0;
        for (const p of parts) {
          if (p.type === "year") yr = p.value;
          else if (p.type === "month") mo = p.value;
          else if (p.type === "day") dy = p.value;
          else if (p.type === "hour") hr = Number(p.value) % 24;
          else if (p.type === "minute") mn = Number(p.value);
        }
        const mins = hr * 60 + mn;
        const kind: "PRE" | "POST" | null =
          mins >= 240 && mins < 570 ? "PRE" : mins >= 960 && mins < 1200 ? "POST" : null;
        if (!kind) continue;
        const key = `${yr}-${mo}-${dy}-${kind}`;
        const cur = extBuckets.get(key);
        if (!cur) {
          extBuckets.set(key, { kind, startTs: b.openTime, endTs: b.openTime, hi: b.high, lo: b.low });
        } else {
          cur.endTs = b.openTime;
          cur.hi = Math.max(cur.hi, b.high);
          cur.lo = Math.min(cur.lo, b.low);
        }
      }
      for (const ex of extBuckets.values()) {
        if (ex.endTs <= ex.startTs) continue;
        const col = ex.kind === "PRE" ? "#3b82f6" : "#a855f7";
        chart.createOverlay({
          name: "rectZone",
          groupId: "session-killzones",
          lock: true,
          points: [
            { timestamp: ex.startTs, value: ex.hi },
            { timestamp: ex.endTs, value: ex.lo },
          ],
          extendData: { label: ex.kind === "PRE" ? "Pre-Mkt" : "Post-Mkt" },
          styles: {
            line: { color: hexToRgbaAlpha(col, 0.28), size: 1, style: "dashed", dashedValue: [2, 3] },
            polygon: { style: "fill", color: hexToRgbaAlpha(col, 0.06) },
            rect: { style: "stroke_fill", color: hexToRgbaAlpha(col, 0.06), borderColor: hexToRgbaAlpha(col, 0.28), borderSize: 1 },
          },
        });
      }
    }
  }, [sessionBreaksVisible, killzonesVisible, extendedHoursVisible, theme, chartThemePreset, symbol, interval, chartReadyTick]);

  // Previous UTC day close reference line
  React.useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    chart.removeOverlay({ groupId: "prev-close" });
    if (!prevCloseVisible) return;
    const raw = allKlinesRef.current;
    if (raw.length < 2) return;
    const latestDay = new Date(raw[raw.length - 1].openTime).toISOString().slice(0, 10);
    let prevBar = null as Kline | null;
    for (let i = raw.length - 2; i >= 0; i--) {
      if (new Date(raw[i].openTime).toISOString().slice(0, 10) !== latestDay) {
        prevBar = raw[i];
        break;
      }
    }
    if (!prevBar) return;
    const isDark = theme === "dark";
    chart.createOverlay({
      name: "priceLine",
      groupId: "prev-close",
      lock: true,
      points: [{ timestamp: raw[0].openTime, value: prevBar.close }],
      styles: {
        line: {
          color: isDark ? "rgba(148, 163, 184, 0.45)" : "rgba(100, 116, 139, 0.45)",
          style: "dashed",
          dashedValue: [4, 4],
          size: 1,
        },
        text: {
          color: isDark ? "#cbd5e1" : "#334155",
          backgroundColor: isDark ? "rgba(30, 41, 59, 0.85)" : "rgba(241, 245, 249, 0.92)",
        },
      },
    });
  }, [prevCloseVisible, theme, symbol, interval, isPrimary, chartReadyTick]);

  // Sync Interactive AI Overlays (Zones, Elliott Waves, Invalidation, Structure BOS/CHoCH, Fibs, Trade Setup)
  React.useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    for (const grp of [
      "ai-zones",
      "ai-waves",
      "ai-harmonics",
      "ai-invalidation",
      "ai-structure",
      "ai-fib",
      "ai-setup",
      "ai-wyckoff",
      "ai-patterns",
      "ai-liquidity",
      "ai-divergence",
      "ai-volume-profile",
      "ai-gann-cycles",
    ]) {
      chart.removeOverlay({ groupId: grp });
    }
    if (!isMatchingPrimary) return;
    if (aiAnalysis?.symbol && aiAnalysis.symbol !== symbol) return;

    const bars = chart.getDataList?.() ?? [];
    const fallbackStartTs = bars[0]?.timestamp ?? Date.now() - 86_400_000;
    const fallbackEndTs = bars[bars.length - 1]?.timestamp ?? Date.now();

    // Helper: convert price level to pixel Y for true pixel-space anti-collision
    const priceMin = bars.length > 0 ? Math.min(...bars.map((b: any) => Number(b.low ?? b.close ?? 0))) : 0;
    const priceMax = bars.length > 0 ? Math.max(...bars.map((b: any) => Number(b.high ?? b.close ?? 0))) : 1;
    const priceSpan = Math.max(1e-9, priceMax - priceMin);
    const chartHeight = Math.max(180, containerRef.current?.clientHeight ?? 420);
    const toPixelY = (px: number): number => {
      try {
        const res = chart.convertToPixel?.([{ value: px }], { paneId: "candle_pane" });
        const pt = Array.isArray(res) ? res[0] : res;
        if (typeof pt?.y === "number" && Number.isFinite(pt.y)) return pt.y;
      } catch {
        // fallback below
      }
      return chartHeight * (1 - (px - priceMin) / priceSpan);
    };

    const collisionItems: Array<{ id: string; y: number }> = [];
    if (aiLayerVisibility.harmonics && aiAnalysis?.primaryHarmonic && aiAnalysis.primaryHarmonic.points.length >= 4) {
      const ph = aiAnalysis.primaryHarmonic;
      chart.createOverlay({
        id: `ai-harmonic-${ph.id}`,
        name: "aiHarmonicPattern",
        groupId: "ai-harmonics",
        lock: true,
        points: [
          { timestamp: ph.points[0].timestamp, value: ph.points[0].price },
          {
            timestamp: ph.points[ph.points.length - 1].timestamp,
            value: ph.points[ph.points.length - 1].price,
          },
        ],
        extendData: {
          ...ph,
          isAlternate: false,
          showInvalidation: aiLayerVisibility.invalidation,
          hideInvalidationLabel: Boolean(aiLayerVisibility.invalidation && aiAnalysis.invalidationPrice && aiAnalysis.invalidationPrice > 0),
          symbol,
          theme,
          selected: selectedAIOverlayId === ph.id,
        },
        onClick: () => {
          setSelectedAIOverlayId(selectedAIOverlayId === ph.id ? null : ph.id);
          return true;
        },
      });

      if (aiShowAlternateHarmonic && aiAnalysis.alternateHarmonic && aiAnalysis.alternateHarmonic.points.length >= 4) {
        const ah = aiAnalysis.alternateHarmonic;
        chart.createOverlay({
          id: `ai-harmonic-${ah.id}`,
          name: "aiHarmonicPattern",
          groupId: "ai-harmonics",
          lock: true,
          points: [
            { timestamp: ah.points[0].timestamp, value: ah.points[0].price },
            {
              timestamp: ah.points[ah.points.length - 1].timestamp,
              value: ah.points[ah.points.length - 1].price,
            },
          ],
          extendData: {
            ...ah,
            isAlternate: true,
            showInvalidation: false,
            symbol,
            theme,
            selected: selectedAIOverlayId === ah.id,
          },
          onClick: () => {
            setSelectedAIOverlayId(selectedAIOverlayId === ah.id ? null : ah.id);
            return true;
          },
        });
      }
    }

    if (aiLayerVisibility.invalidation && aiAnalysis?.invalidationPrice && aiAnalysis.invalidationPrice > 0) {
      collisionItems.push({ id: "inv", y: toPixelY(aiAnalysis.invalidationPrice) });
    }
    if (aiLayerVisibility.setup && aiAnalysis?.tradeSetup) {
      collisionItems.push(
        { id: "entry", y: toPixelY(aiAnalysis.tradeSetup.entry) },
        { id: "tp1", y: toPixelY(aiAnalysis.tradeSetup.tp1) },
        { id: "tp2", y: toPixelY(aiAnalysis.tradeSetup.tp2) },
        { id: "sl", y: toPixelY(aiAnalysis.tradeSetup.stopLoss) }
      );
    }
    if (aiLayerVisibility.zones && aiZones.length > 0) {
      aiZones.forEach((z, idx) => {
        if (z.visible === false) return;
        const zId = z.id || `z-${idx}`;
        collisionItems.push({ id: `zone-${zId}`, y: toPixelY(z.price_high) });
      });
    }
    const labelOffsets = solvePixelYCollisions(collisionItems, 18);

    if (aiLayerVisibility.zones && aiZones.length > 0) {
      aiZones.forEach((z, idx) => {
        if (z.visible === false) return;
        const zId = z.id || `z-${idx}`;
        chart.createOverlay({
          id: `ai-zone-${zId}`,
          name: "aiZone",
          groupId: "ai-zones",
          lock: true,
          points: [
            { timestamp: z.time_start, value: z.price_high },
            { timestamp: z.time_end, value: z.price_low },
          ],
          extendData: {
            ...z,
            id: zId,
            theme,
            selected: selectedAIOverlayId === zId,
            labelOffsetY: labelOffsets[`zone-${zId}`] ?? 0,
          },
          onClick: () => {
            setSelectedAIOverlayId(selectedAIOverlayId === zId ? null : zId);
            return true;
          },
        });
      });
    }

    if (aiLayerVisibility.waves && aiAnalysis?.primaryWave && aiAnalysis.primaryWave.points.length >= 2) {
      const pw = aiAnalysis.primaryWave;
      chart.createOverlay({
        id: `ai-wave-${pw.id}`,
        name: "aiElliottWave",
        groupId: "ai-waves",
        lock: true,
        points: [
          { timestamp: pw.points[0].timestamp, value: pw.points[0].price },
          {
            timestamp: pw.points[pw.points.length - 1].timestamp,
            value: pw.points[pw.points.length - 1].price,
          },
        ],
        extendData: {
          points: pw.points,
          projectedPoints: pw.projectedPoints,
          subWaves: pw.subWaves,
          channel: pw.channel,
          direction: pw.direction,
          degree: pw.degree,
          isAlternate: false,
          theme,
          selected: selectedAIOverlayId === pw.id,
        },
        onClick: () => {
          setSelectedAIOverlayId(selectedAIOverlayId === pw.id ? null : pw.id);
          return true;
        },
      });

      if (aiShowAlternateWave && aiAnalysis.alternateWave && aiAnalysis.alternateWave.points.length >= 2) {
        const aw = aiAnalysis.alternateWave;
        chart.createOverlay({
          id: `ai-wave-${aw.id}`,
          name: "aiElliottWave",
          groupId: "ai-waves",
          lock: true,
          points: [
            { timestamp: aw.points[0].timestamp, value: aw.points[0].price },
            {
              timestamp: aw.points[aw.points.length - 1].timestamp,
              value: aw.points[aw.points.length - 1].price,
            },
          ],
          extendData: {
            points: aw.points,
            projectedPoints: aw.projectedPoints,
            subWaves: aw.subWaves,
            channel: aw.channel,
            direction: aw.direction,
            degree: aw.degree,
            isAlternate: true,
            theme,
            selected: selectedAIOverlayId === aw.id,
          },
          onClick: () => {
            setSelectedAIOverlayId(selectedAIOverlayId === aw.id ? null : aw.id);
            return true;
          },
        });
      }
    }

    if (aiLayerVisibility.invalidation && aiAnalysis?.invalidationPrice && aiAnalysis.invalidationPrice > 0) {
      chart.createOverlay({
        id: "ai-invalidation-line",
        name: "aiInvalidationLine",
        groupId: "ai-invalidation",
        lock: true,
        points: [{ timestamp: fallbackEndTs, value: aiAnalysis.invalidationPrice }],
        extendData: { labelOffsetY: labelOffsets.inv ?? 0, symbol, theme },
      });
    }

    if (aiLayerVisibility.structure && aiAnalysis?.structureBreaks?.length) {
      const hideSwingTag = Boolean(aiLayerVisibility.waves && aiAnalysis?.primaryWave);
      aiAnalysis.structureBreaks.forEach((brk) => {
        chart.createOverlay({
          id: `ai-brk-${brk.id}`,
          name: "aiStructureBreak",
          groupId: "ai-structure",
          lock: true,
          points: [
            { timestamp: brk.fromTime, value: brk.price },
            { timestamp: brk.toTime, value: brk.price },
          ],
          extendData: { ...brk, hideSwingTag, theme },
          onClick: () => {
            setSelectedAIOverlayId(selectedAIOverlayId === brk.id ? null : brk.id);
            return true;
          },
        });
      });
    }

    if (aiLayerVisibility.fib && aiAnalysis?.fibLevels?.length) {
      const levels = aiAnalysis.fibLevels;
      const firstLv = levels[0];
      const lastLv = levels[levels.length - 1];
      chart.createOverlay({
        id: "ai-fib-ladder",
        name: "aiFibLevels",
        groupId: "ai-fib",
        lock: true,
        points: [
          { timestamp: firstLv.fromTime || fallbackStartTs, value: firstLv.price },
          { timestamp: firstLv.toTime || fallbackEndTs, value: lastLv.price },
        ],
        extendData: { levels, symbol, theme },
      });
    }

    if (aiLayerVisibility.setup && aiAnalysis?.tradeSetup) {
      const setup = aiAnalysis.tradeSetup;
      chart.createOverlay({
        id: `ai-setup-${setup.id}`,
        name: "aiTradeSetup",
        groupId: "ai-setup",
        lock: true,
        points: [
          { timestamp: setup.timeStart || fallbackEndTs, value: setup.entry },
          { timestamp: setup.timeEnd || fallbackEndTs, value: setup.tp1 },
        ],
        extendData: {
          ...setup,
          symbol,
          theme,
          labelOffsets: {
            entry: labelOffsets.entry ?? 0,
            tp1: labelOffsets.tp1 ?? 0,
            tp2: labelOffsets.tp2 ?? 0,
            sl: labelOffsets.sl ?? 0,
          },
        },
        onClick: () => {
          setSelectedAIOverlayId(selectedAIOverlayId === setup.id ? null : setup.id);
          return true;
        },
      });
    }

    if (aiLayerVisibility.wyckoff && aiAnalysis?.wyckoff) {
      const wy = aiAnalysis.wyckoff;
      chart.createOverlay({
        id: `ai-wyckoff-${wy.timeStart}`,
        name: "aiWyckoff",
        groupId: "ai-wyckoff",
        lock: true,
        points: [
          { timestamp: wy.timeStart || fallbackStartTs, value: wy.rangeHigh },
          { timestamp: wy.timeEnd || fallbackEndTs, value: wy.rangeLow },
        ],
        extendData: { ...wy, symbol, theme },
      });
    }

    if (aiLayerVisibility.patterns && aiAnalysis?.chartPatterns?.length) {
      aiAnalysis.chartPatterns.slice(0, 3).forEach((pat) => {
        const pStart = pat.points?.[0] ?? pat.upperTrendline?.[0] ?? pat.necklineLine?.[0];
        const pEnd = pat.points?.[pat.points.length - 1] ?? pat.lowerTrendline?.[1] ?? pat.necklineLine?.[1];
        chart.createOverlay({
          id: `ai-pattern-${pat.id}`,
          name: "aiChartPattern",
          groupId: "ai-patterns",
          lock: true,
          points: [
            { timestamp: pStart?.timestamp || fallbackStartTs, value: pStart?.price ?? bars[0]?.close ?? 0 },
            { timestamp: pEnd?.timestamp || fallbackEndTs, value: pEnd?.price ?? bars[bars.length - 1]?.close ?? 0 },
          ],
          extendData: { ...pat, symbol, theme },
        });
      });
    }

    if (aiLayerVisibility.liquidity && aiAnalysis?.liquidity) {
      const liq = aiAnalysis.liquidity;
      chart.createOverlay({
        id: "ai-liquidity-map",
        name: "aiLiquidity",
        groupId: "ai-liquidity",
        lock: true,
        points: [
          { timestamp: liq.equilibrium.timeStart || fallbackStartTs, value: liq.equilibrium.high },
          { timestamp: liq.equilibrium.timeEnd || fallbackEndTs, value: liq.equilibrium.low },
        ],
        extendData: { ...liq, symbol, theme },
      });
    }

    if (aiLayerVisibility.divergences && aiAnalysis?.divergences?.length) {
      aiAnalysis.divergences.slice(0, 4).forEach((div) => {
        chart.createOverlay({
          id: `ai-div-${div.id}`,
          name: "aiDivergence",
          groupId: "ai-divergence",
          lock: true,
          points: [
            { timestamp: div.p1.timestamp, value: div.p1.price },
            { timestamp: div.p2.timestamp, value: div.p2.price },
          ],
          extendData: { ...div, symbol, theme },
        });
      });
    }

    if (aiLayerVisibility.volumeProfile && aiAnalysis?.volumeProfile) {
      const vp = aiAnalysis.volumeProfile;
      chart.createOverlay({
        id: "ai-volume-profile-map",
        name: "aiVolumeProfile",
        groupId: "ai-volume-profile",
        lock: true,
        points: [
          { timestamp: vp.timeStart || fallbackStartTs, value: vp.vah },
          { timestamp: vp.timeEnd || fallbackEndTs, value: vp.val },
        ],
        extendData: { ...vp, symbol, theme },
      });
    }

    if (aiLayerVisibility.cycles && aiAnalysis?.gannCycles) {
      const gc = aiAnalysis.gannCycles;
      chart.createOverlay({
        id: "ai-gann-cycles-map",
        name: "aiGannCycles",
        groupId: "ai-gann-cycles",
        lock: true,
        points: [
          { timestamp: gc.anchorTime || fallbackStartTs, value: gc.anchorPrice },
          { timestamp: gc.nextCycleTurnTime || fallbackEndTs, value: gc.anchorPrice },
        ],
        extendData: { ...gc, symbol, theme },
      });
    }
  }, [
    aiZones,
    aiAnalysis,
    aiLayerVisibility,
    selectedAIOverlayId,
    aiShowAlternateWave,
    aiShowAlternateHarmonic,
    setSelectedAIOverlayId,
    isMatchingPrimary,
    symbol,
    theme,
    chartReadyTick,
  ]);

  const applyProDrawingSnaps = React.useCallback(
    (
      rawPts: Array<{ timestamp: number; value: number; dataIndex?: number }>,
      toolName: DrawingTool | null | undefined,
      opts?: { updatePreviewDot?: boolean; commitAngle?: boolean }
    ) => {
      const chart = chartRef.current;
      if (!chart || rawPts.length === 0) return rawPts;
      let pts = rawPts.map((p) => ({ ...p }));
      let lastDot: { x: number; y: number; value: number; source: string } | null = null;
      if (magnetMode !== "off") {
        const kcInds = chart.getIndicators?.() ?? [];
        const barList = allKlinesRef.current;
        pts = pts.map((pt) => {
          if (typeof pt.dataIndex !== "number") return pt;
          const target = findNearestMagnetTarget({
            rawValue: pt.value,
            dataIndex: pt.dataIndex,
            bars: barList,
            indicators: kcInds,
            mode: magnetMode,
          });
          if (!target) return pt;
          if (opts?.updatePreviewDot) {
            try {
              const px = chart.convertToPixel?.([{ dataIndex: pt.dataIndex, value: target.value }], { paneId: "candle_pane" });
              const c = Array.isArray(px) ? px[0] : px;
              if (typeof c?.x === "number" && typeof c?.y === "number") {
                lastDot = { x: c.x, y: c.y, value: target.value, source: target.source };
              }
            } catch {
              // ignore
            }
          }
          return { ...pt, value: target.value };
        });
      }
      if (opts?.updatePreviewDot) {
        setMagnetSnapDot(lastDot);
      }
      if (
        opts?.commitAngle !== false &&
        (shiftKeyRef.current || angleLockRef.current) &&
        pts.length >= 2 &&
        toolName &&
        ["trendline", "extended-line", "info-line", "horizontal-ray", "rotated-rect"].includes(toolName)
      ) {
        const px = chart.convertToPixel?.(pts.slice(0, 2), { paneId: "candle_pane" });
        if (Array.isArray(px) && px.length >= 2) {
          const snappedPx = snapAngle45Px(px[0], px[1]);
          const back = chart.convertFromPixel?.([snappedPx], { paneId: "candle_pane" });
          const pt1 = Array.isArray(back) ? back[0] : back;
          if (typeof pt1?.value === "number" && Number.isFinite(pt1.value)) {
            pts[1] = {
              ...pts[1],
              value: pt1.value,
              ...(typeof pt1.timestamp === "number" ? { timestamp: pt1.timestamp } : {}),
              ...(typeof pt1.dataIndex === "number" ? { dataIndex: pt1.dataIndex } : {}),
            };
          }
        }
      }
      return pts;
    },
    [magnetMode]
  );

  const paperBalanceRef = React.useRef(paperAccount.balance);
  paperBalanceRef.current = paperAccount.balance;
  const addDrawingRef = React.useRef(addDrawing);
  addDrawingRef.current = addDrawing;
  const updateDrawingRef = React.useRef(updateDrawing);
  updateDrawingRef.current = updateDrawing;
  const removeDrawingRef = React.useRef(removeDrawing);
  removeDrawingRef.current = removeDrawing;
  const toggleSelectDrawingRef = React.useRef(toggleSelectDrawing);
  toggleSelectDrawingRef.current = toggleSelectDrawing;
  const setSelectedToolRef = React.useRef(setSelectedTool);
  setSelectedToolRef.current = setSelectedTool;
  const setSelectedDrawingIdRef = React.useRef(setSelectedDrawingId);
  setSelectedDrawingIdRef.current = setSelectedDrawingId;
  const setDrawingPropertiesModalOpenRef = React.useRef(setDrawingPropertiesModalOpen);
  setDrawingPropertiesModalOpenRef.current = setDrawingPropertiesModalOpen;
  const applyProDrawingSnapsRef = React.useRef(applyProDrawingSnaps);
  applyProDrawingSnapsRef.current = applyProDrawingSnaps;

  const removeDraftOverlay = React.useCallback((chart: any, id?: string | null) => {
    if (!chart) return;
    const filter = id ? { id } : { groupId: "draft-drawing" };
    try {
      // First pass: removes finished overlays from `paneOverlays`, or active drafts from `_progressOverlayInfo`.
      chart.removeOverlay(filter);
      // Second pass: KLineChart v10 ignores `currentStep` inside `overrideOverlay` and sets
      // `currentStep = -1` when `points` are overridden. If a draft is STILL returned after
      // pass 1, it is trapped inside `_progressOverlayInfo` with `currentStep === -1`.
      const remaining = chart.getOverlays?.(filter);
      if (Array.isArray(remaining) && remaining.length > 0) {
        for (const ov of remaining) {
          if (ov && ov.groupId === "draft-drawing" && ov.currentStep === -1) {
            ov.currentStep = 1;
          }
        }
        chart.removeOverlay(filter);
      }
    } catch {
      // ignore
    }
  }, []);

  // Sync persisted Drawings (scoped to symbol or split-synced across panes)
  React.useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    chart.removeOverlay({ groupId: "user-drawings" });
    if (!drawingsVisible || (!isMatchingPrimary && !syncSplitDrawings && !isFocusedPane)) return;

    const hiddenGroups = new Set(drawingGroups.filter((g) => !g.visible).map((g) => g.id));
    const lockedGroups = new Set(drawingGroups.filter((g) => g.locked).map((g) => g.id));

    for (const d of drawings) {
      if (!d.visible) continue;
      const drawSym = d.symbol || storeSymbol;
      if (!syncSplitDrawings && drawSym !== symbol) continue;
      if (d.groupId && hiddenGroups.has(d.groupId)) continue;
      if (!isDrawingVisibleForTimeframe(d.visibilityTf, d.timeframe, interval)) continue;
      const overlayName = TOOL_TO_OVERLAY[d.tool];
      if (!overlayName || !Array.isArray(d.points) || d.points.length === 0) continue;
      if (typeof d.points[0] === "number") continue;
      const effectiveShowYAxis = d.showPriceOnYAxis ?? showDrawingPriceOnYAxis;
      const isSelected = selectedDrawingId === d.id || selectedDrawingIds.includes(d.id);
      const baseExt: Record<string, any> = {
        label: d.label,
        symbol: drawSym,
        showPriceOnYAxis: effectiveShowYAxis,
        showStats: d.showStats,
        showMidline: d.showMidline,
        fibReverse: d.fibReverse,
        fibLogScale: d.fibLogScale,
        textAlign: d.textAlign,
        textVAlign: d.textVAlign,
        fontSize: d.fontSize,
        extendLeft: d.extendLeft,
        extendRight: d.extendRight,
        arrowHead: d.arrowHead,
        degree: d.degree,
        fibLevels: d.fibLevels,
        vwapSource: d.vwapSource,
        vwapBands: d.vwapBands,
        ghostSeed: d.ghostSeed,
        riskPct: d.riskPct,
        accountBalance: d.accountSize ?? paperBalanceRef.current,
        isSelected,
        isHovered: false,
      };
      if (d.tool === "horizontal-ray" || d.tool === "vertical-ray") {
        baseExt.axis = d.tool === "vertical-ray" ? "vertical" : "horizontal";
      } else if (d.tool === "regression-channel") {
        baseExt.bars = allKlinesRef.current.slice(-600).map((k) => ({ time: k.openTime, close: k.close }));
      } else if (d.tool === "bars-pattern") {
        baseExt.bars = allKlinesRef.current.slice(-500);
      }
      const extendDataVal =
        typeof d.label === "string" &&
          ["text", "callout", "pin", "emoji", "table-note", "image-overlay"].includes(d.tool)
          ? d.label
          : baseExt;
      chart.createOverlay({
        id: d.id,
        name: overlayName,
        groupId: "user-drawings",
        lock: Boolean(allDrawingsLocked || d.locked || (d.groupId && lockedGroups.has(d.groupId))),
        points: normalizeDrawingPoints(d.points as Array<{ timestamp: number; value: number; dataIndex?: number }>),
        extendData: extendDataVal,
        styles: {
          line: {
            color: d.color || "#7c3aed",
            size: d.lineWidth || 1.5,
            style: d.lineStyle === "dashed" || d.lineStyle === "dotted" ? "dashed" : "solid",
            dashedValue: d.lineStyle === "dotted" ? [2, 3] : [6, 4],
          },
          polygon: {
            style: "fill",
            color: hexToRgbaAlpha(d.fillColor || d.color || "#7c3aed", d.fillOpacity ?? 0.14),
          },
          rect: {
            style: "stroke_fill",
            color: hexToRgbaAlpha(d.fillColor || d.color || "#7c3aed", d.fillOpacity ?? 0.14),
            borderColor: d.color || "#7c3aed",
            borderSize: d.lineWidth || 1.5,
          },
          text: {
            color: d.color || "#7c3aed",
            size: d.fontSize ?? 12,
          },
        },
        onClick: (ev: any) => {
          lastDrawingClickTsRef.current = Date.now();
          if (selectedToolRef.current === "eraser") {
            removeDrawingRef.current(d.id);
            return;
          }
          if (ev?.ctrlKey || ev?.metaKey || ev?.shiftKey || ctrlKeyRef.current || shiftKeyRef.current) {
            toggleSelectDrawingRef.current(d.id);
          } else {
            setSelectedDrawingIdRef.current(d.id);
          }
        },
        onDoubleClick: () => {
          setSelectedDrawingIdRef.current(d.id);
          setDrawingPropertiesModalOpenRef.current(true);
        },
        onRightClick: (ev: any) => {
          ev?.preventDefault?.();
          setSelectedDrawingIdRef.current(d.id);
          const rect = containerRef.current?.getBoundingClientRect();
          const relX =
            rect && typeof ev?.pageX === "number"
              ? ev.pageX - (rect.left + (typeof window !== "undefined" ? window.scrollX : 0))
              : typeof ev?.x === "number"
                ? ev.x
                : 120;
          const relY =
            rect && typeof ev?.pageY === "number"
              ? ev.pageY - (rect.top + (typeof window !== "undefined" ? window.scrollY : 0))
              : typeof ev?.y === "number"
                ? ev.y
                : 120;
          let linePrice: number | undefined;
          if (Array.isArray(d.points) && d.points[0] && typeof d.points[0] === "object") {
            linePrice = Number(d.points[0].value);
          }
          try {
            const conv = chart.convertFromPixel?.([{ x: typeof ev?.x === "number" ? ev.x : relX, y: typeof ev?.y === "number" ? ev.y : relY }], {
              paneId: "candle_pane",
            });
            const pt = Array.isArray(conv) ? conv[0] : conv;
            if (typeof pt?.value === "number" && Number.isFinite(pt.value)) {
              linePrice = roundAssetValue(pt.value, symbol);
            }
          } catch {
            // ignore
          }
          const maxW = rect ? rect.width - 220 : 400;
          const maxH = rect ? rect.height - 280 : 300;
          lastRightClickDrawingRef.current = { drawingId: d.id, ts: Date.now() };
          setContextMenu({
            x: Math.min(maxW, Math.max(8, relX)),
            y: Math.min(maxH, Math.max(8, relY)),
            price: linePrice,
            drawingId: d.id,
          });
        },
        onMouseEnter: () => {
          if (typeof extendDataVal === "object" && extendDataVal !== null) {
            chart.overrideOverlay({ id: d.id, extendData: { ...extendDataVal, isHovered: true } });
          }
        },
        onMouseLeave: () => {
          if (typeof extendDataVal === "object" && extendDataVal !== null) {
            chart.overrideOverlay({ id: d.id, extendData: { ...extendDataVal, isHovered: false } });
          }
        },
        onPressedMoveStart: () => {
          if (ctrlKeyRef.current) {
            ctrlCloneRef.current = {
              drawing: d,
              initialPoints: JSON.parse(JSON.stringify(d.points)),
            };
          } else {
            ctrlCloneRef.current = null;
          }
        },
        onPressedMoving: (event: any) => {
          const rawPts = (event?.overlay?.points ?? []).map((p: any) => ({
            timestamp: Number(p.timestamp),
            value: Number(p.value),
            dataIndex: p.dataIndex,
          }));
          const snapped = applyProDrawingSnapsRef.current(rawPts, d.tool, { updatePreviewDot: true });
          if (snapped.length > 0 && (magnetMode !== "off" || shiftKeyRef.current || angleLockRef.current)) {
            chart.overrideOverlay({ id: d.id, points: snapped });
          }
        },
        onPressedMoveEnd: (event: any) => {
          setMagnetSnapDot(null);
          const rawPts = (event?.overlay?.points ?? []).map((p: any) => ({
            timestamp: Number(p.timestamp),
            value: Number(p.value),
            dataIndex: p.dataIndex,
          }));
          const pts = normalizeDrawingPoints(
            applyProDrawingSnapsRef.current(rawPts, d.tool, { updatePreviewDot: false })
          );
          if (ctrlCloneRef.current?.drawing?.id === d.id && pts.length > 0) {
            const orig = ctrlCloneRef.current.drawing;
            const initPts = ctrlCloneRef.current.initialPoints;
            ctrlCloneRef.current = null;
            chart.overrideOverlay({ id: orig.id, points: initPts });
            const cloneId =
              typeof crypto !== "undefined" && crypto.randomUUID
                ? crypto.randomUUID()
                : `draw-${Date.now()}`;
            addDrawingRef.current({
              ...orig,
              id: cloneId,
              points: pts,
              locked: false,
            });
            setSelectedDrawingIdRef.current(cloneId);
            return;
          }
          ctrlCloneRef.current = null;
          if (pts.length > 0) {
            updateDrawingRef.current(d.id, { points: pts });
          }
        },
      });
      if (
        d.label &&
        d.label.trim() &&
        ![
          "text",
          "callout",
          "rectangle",
          "flat-channel",
          "elliott-wave",
          "price-range",
          "long-short",
          "horizontal-line",
          "vertical-line",
          "horizontal-ray",
          "vertical-ray",
          "cross-line",
          "pin",
          "emoji",
          "table-note",
          "image-overlay",
        ].includes(d.tool)
      ) {
        chart.createOverlay({
          id: `${d.id}-lbl`,
          name: "mxTextBadge",
          groupId: "user-drawings",
          lock: true,
          points: [d.points[0] as { timestamp: number; value: number }],
          extendData: d.label.trim(),
          styles: { line: { color: d.color || "#7c3aed" } },
        });
      }
    }
  }, [
    drawings,
    drawingGroups,
    allDrawingsLocked,
    drawingsVisible,
    showDrawingPriceOnYAxis,
    selectedDrawingId,
    selectedDrawingIds,
    interval,
    symbol,
    storeSymbol,
    isMatchingPrimary,
    isFocusedPane,
    syncSplitDrawings,
    chartReadyTick,
    magnetMode,
  ]);

  // Interactive drawing
  React.useEffect(() => {
    const chart = chartRef.current;
    if (!chart || !isFocusedPane) return;

    if (activeDrawIdRef.current) {
      removeDraftOverlay(chart, activeDrawIdRef.current);
      activeDrawIdRef.current = null;
    } else {
      removeDraftOverlay(chart, null);
    }

    if (!selectedTool || selectedTool === "crosshair" || selectedTool === "magnet" || selectedTool === "eraser" || selectedTool === "spotlight") {
      setMagnetSnapDot(null);
      return;
    }

    const overlayName = TOOL_TO_OVERLAY[selectedTool];
    if (!overlayName) return;

    const draftId = `draft-${Date.now()}`;
    const draftExt: Record<string, any> = {
      symbol,
      showPriceOnYAxis: showDrawingPriceOnYAxis,
      showStats: selectedTool === "info-line",
      showMidline: true,
      riskPct: 1,
      accountBalance: paperBalanceRef.current,
      ...(selectedTool === "horizontal-ray" || selectedTool === "vertical-ray"
        ? { axis: selectedTool === "vertical-ray" ? "vertical" : "horizontal" }
        : {}),
    };
    const created = chart.createOverlay({
      name: overlayName,
      id: draftId,
      groupId: "draft-drawing",
      mode: magnetMode === "strong" ? "strong_magnet" : magnetMode === "weak" ? "weak_magnet" : "normal",
      extendData: draftExt,
      onDrawing: (event: any) => {
        const rawPts = (event?.overlay?.points ?? [])
          .map((p: any) => ({
            timestamp: Number.isFinite(Number(p.timestamp)) ? Number(p.timestamp) : 0,
            value: Number(p.value),
            dataIndex: p.dataIndex,
          }))
          .filter((p: any) => Number.isFinite(p.value));
        const snapped = applyProDrawingSnapsRef.current(rawPts, selectedTool, { updatePreviewDot: true });
        if (snapped.length > 0 && (magnetMode !== "off" || shiftKeyRef.current || angleLockRef.current)) {
          const ov = chart.getOverlays?.({ id: draftId })?.[0];
          const prevStep = ov?.currentStep;
          chart.overrideOverlay({ id: draftId, points: snapped });
          if (ov && typeof prevStep === "number" && prevStep !== -1) {
            ov.currentStep = prevStep;
          }
        }
      },
      onDrawEnd: (event: any) => {
        activeDrawIdRef.current = null;
        setMagnetSnapDot(null);
        const rawPts = (event?.overlay?.points ?? [])
          .map((p: any) => ({
            timestamp: Number.isFinite(Number(p.timestamp)) ? Number(p.timestamp) : 0,
            value: Number(p.value),
            dataIndex: p.dataIndex,
          }))
          .filter((p: any) => Number.isFinite(p.value));
        const pts = normalizeDrawingPoints(
          applyProDrawingSnapsRef.current(rawPts, selectedTool, { updatePreviewDot: false })
        );
        removeDraftOverlay(chart, draftId);
        const minPts = selectedTool === "brush" ? 2 : 1;
        if (pts.length >= minPts) {
          const newId =
            typeof crypto !== "undefined" && crypto.randomUUID
              ? crypto.randomUUID()
              : `draw-${Date.now()}`;
          addDrawingRef.current({
            id: newId,
            tool: selectedTool,
            symbol,
            points: pts,
            color: "#7c3aed",
            visible: true,
            timeframe: interval,
            ...(selectedTool === "text" || selectedTool === "callout"
              ? { label: localeRef.current === "ar" ? "ملاحظة" : "Note" }
              : {}),
          });
          setSelectedDrawingIdRef.current(newId);
        }
        if (stayInDrawingModeRef.current) {
          setDrawCycle((c) => c + 1);
        } else {
          setSelectedToolRef.current(null);
        }
      },
    });
    if (typeof created === "string") {
      activeDrawIdRef.current = created;
    }
  }, [
    selectedTool,
    magnetMode,
    showDrawingPriceOnYAxis,
    isFocusedPane,
    drawCycle,
    interval,
    symbol,
    removeDraftOverlay,
  ]);

  const canvasPalette = resolveCanvasPalette({
    theme,
    preset: chartThemePreset,
    surfaceStyle,
    uiDensity,
    candleUpColor,
    candleDownColor,
  });

  const resolveBarAtPixel = React.useCallback((relX: number, relY: number) => {
    const chart = chartRef.current;
    const bars = allKlinesRef.current;
    if (!chart || !bars.length) return null;
    try {
      const conv = chart.convertFromPixel?.([{ x: relX, y: relY }], { paneId: "candle_pane" });
      const pt = Array.isArray(conv) ? conv[0] : conv;
      let bar: Kline | undefined;
      if (typeof pt?.dataIndex === "number" && Number.isFinite(pt.dataIndex)) {
        const idx = Math.max(0, Math.min(bars.length - 1, Math.round(pt.dataIndex)));
        bar = bars[idx];
      } else if (typeof pt?.timestamp === "number" && Number.isFinite(pt.timestamp)) {
        let best = bars[0];
        let bestDiff = Math.abs(bars[0].openTime - pt.timestamp);
        for (let i = 1; i < bars.length; i++) {
          const diff = Math.abs(bars[i].openTime - pt.timestamp);
          if (diff < bestDiff) {
            bestDiff = diff;
            best = bars[i];
          }
        }
        bar = best;
      }
      if (!bar) return null;
      return {
        bar: {
          timestamp: bar.openTime,
          open: bar.open,
          high: bar.high,
          low: bar.low,
          close: bar.close,
          volume: bar.volume,
        },
        price: typeof pt?.value === "number" && Number.isFinite(pt.value) ? pt.value : bar.close,
      };
    } catch {
      return null;
    }
  }, []);

  React.useEffect(() => {
    const canvas = loupeCanvasRef.current;
    const stage = stageRef.current;
    if (!canvas || !stage || !loupeTouch) return;
    let ctx: CanvasRenderingContext2D | null = null;
    try {
      ctx = canvas.getContext("2d");
    } catch {
      ctx = null;
    }
    if (!ctx) return;
    const size = 96;
    const zoom = 2;
    const srcSize = size / zoom;
    ctx.clearRect(0, 0, size, size);
    ctx.fillStyle = canvasPalette.bgSurface;
    ctx.fillRect(0, 0, size, size);
    const stageRect = stage.getBoundingClientRect();
    stage.querySelectorAll("canvas").forEach((src) => {
      if (src === canvas) return;
      try {
        const r = src.getBoundingClientRect();
        const dprX = src.width / Math.max(1, r.width);
        const dprY = src.height / Math.max(1, r.height);
        const localX = loupeTouch.x - (r.left - stageRect.left);
        const localY = loupeTouch.y - (r.top - stageRect.top);
        const sx = (localX - srcSize / 2) * dprX;
        const sy = (localY - srcSize / 2) * dprY;
        const sw = srcSize * dprX;
        const sh = srcSize * dprY;
        if (sw > 0 && sh > 0) {
          ctx!.drawImage(src, sx, sy, sw, sh, 0, 0, size, size);
        }
      } catch {
        // ignore canvas security/empty errors
      }
    });
  }, [loupeTouch, canvasPalette.bgSurface]);

  React.useEffect(() => {
    return () => {
      if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
    };
  }, []);
  React.useEffect(() => {
    const rootEl = paneRootRef.current;
    const hdrEl = headerRef.current;
    if (!rootEl) return;

    const measure = () => {
      const rw = rootEl.getBoundingClientRect().width;
      if (rw > 0) setPaneWidth(Math.round(rw));
      if (hdrEl) {
        const hh = hdrEl.getBoundingClientRect().height;
        if (hh > 0) setHeaderHeight(Math.round(hh));
      }
    };
    measure();

    if (typeof ResizeObserver === "undefined") return;
    const obs = new ResizeObserver(() => measure());
    obs.observe(rootEl);
    if (hdrEl) obs.observe(hdrEl);
    return () => obs.disconnect();
  }, []);
  const activeOhlcBar = paneHoveredBar ?? latestBarSnap;
  const marketStatusMeta = getMarketStatusMeta(symbol, connectionStatus);
  const clusteredMacroPins = React.useMemo(
    () => clusterMacroEventPins(macroPins, 28),
    [macroPins]
  );
  const activeMacroClusterId = pinnedMacroId ?? hoveredMacroId;
  const activeMacroCluster = React.useMemo(
    () =>
      activeMacroClusterId
        ? clusteredMacroPins.find((c) => c.id === activeMacroClusterId) ?? null
        : null,
    [clusteredMacroPins, activeMacroClusterId]
  );
  const cleanDisplaySymbol = stripSymbolWorkspaceTag(symbol);
  const isBlindReplay = replayMode && replayBlindMode;
  const isNarrowPane = paneWidth > 0 && paneWidth < 520;
  const isCompactPane = paneWidth > 0 && paneWidth < 360;
  const showQuickTradePill = isPrimary && quickTradeVisible && liveLastPrice !== null && liveLastPrice > 0;
  const showFullOhlc = !isNarrowPane || ohlcExpanded;
  const showOhlcVolume = ohlcExpanded || paneWidth === 0 || paneWidth >= 680;
  const legendTopOffsetPx = isNarrowPane && showQuickTradePill ? 56 : 8;
  const desktopLegendMaxWidthPx =
    showQuickTradePill && !isNarrowPane
      ? Math.min(230, Math.max(120, paneWidth - canvasPalette.yAxisWidth - 220))
      : isCompactPane
        ? Math.max(120, paneWidth - canvasPalette.yAxisWidth - 24)
        : 230;
  const legendItemCount = activeIndicators.length + customScripts.length;
  const hasDesktopLegend = isFocusedPane && legendItemCount > 0;
  const legendAvoidWidth = (priceAxisPosition === "left" ? canvasPalette.yAxisWidth + 8 : 8) + desktopLegendMaxWidthPx;
  const legendClearTopPx = hasDesktopLegend
    ? legendCollapsed
      ? legendTopOffsetPx + 32
      : Math.min(296, legendTopOffsetPx + 32 + legendItemCount * 24)
    : 12;

  return (
    <div
      ref={paneRootRef}
      data-narrow-pane={isNarrowPane ? "true" : "false"}
      data-compact-pane={isCompactPane ? "true" : "false"}
      className="relative w-full h-full min-h-[280px] flex flex-col overflow-hidden"
      style={{ backgroundColor: canvasPalette.bgSurface }}
    >
      {/* Unified Single-Row Canvas Header with Translucent OHLC Status Pill */}
      <div
        ref={headerRef}
        data-header-height={headerHeight}
        className="relative shrink-0 z-20 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 px-2 py-1 border-b text-xs min-w-0"
        style={{
          backgroundColor: canvasPalette.bgSurface,
          borderColor: canvasPalette.lineColor,
          color: canvasPalette.strongText,
        }}
      >
        <div className="flex flex-wrap items-center gap-1.5 min-w-0 flex-auto max-w-full">
          <div
            data-testid="ohlc-status-line"
            className={`liquid-pill rounded-full px-2 py-0.5 flex items-center gap-x-1.5 gap-y-0.5 min-w-0 max-w-full overflow-hidden ${
              isNarrowPane ? "flex-wrap rounded-xl" : "flex-nowrap"
            } text-[11px] sm:text-xs`}
          >
            <span className="font-mono font-semibold shrink-0 truncate max-w-[110px]">
              {isBlindReplay ? tx("مخفي", "BLIND") : cleanDisplaySymbol}
            </span>
            <span className="font-mono tabular-nums text-muted shrink-0">{interval}</span>
            <span
              className={`inline-flex items-center gap-1 px-1.5 py-0 rounded-full text-[11px] font-medium shrink-0 ${marketStatusMeta.tone === "green"
                  ? "glass-badge-live"
                  : marketStatusMeta.tone === "amber"
                    ? "glass-badge-warn"
                    : "glass-badge-neutral"
                }`}
              title={tx(marketStatusMeta.ar, marketStatusMeta.en)}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${marketStatusMeta.tone === "green"
                    ? "glass-live-dot"
                    : marketStatusMeta.tone === "amber"
                      ? "bg-amber-400"
                      : "bg-muted"
                  }`}
              />
              {!isCompactPane && <span>{tx(marketStatusMeta.ar, marketStatusMeta.en)}</span>}
            </span>
            {legendVisible && activeOhlcBar && (
              <div
                dir="ltr"
                className={`flex items-center gap-x-1.5 gap-y-0.5 font-mono tabular-nums text-[11px] min-w-0 ${
                  isNarrowPane && ohlcExpanded ? "flex-wrap" : "whitespace-nowrap overflow-hidden"
                }`}
              >
                {showFullOhlc && (
                  <>
                    <span>
                      <span className="text-muted">O</span>{" "}
                      <span className={activeOhlcBar.close >= activeOhlcBar.open ? "text-up" : "text-down"}>
                        {formatAssetPrice(activeOhlcBar.open, symbol)}
                      </span>
                    </span>
                    <span>
                      <span className="text-muted">H</span>{" "}
                      <span className={activeOhlcBar.close >= activeOhlcBar.open ? "text-up" : "text-down"}>
                        {formatAssetPrice(activeOhlcBar.high, symbol)}
                      </span>
                    </span>
                    <span>
                      <span className="text-muted">L</span>{" "}
                      <span className={activeOhlcBar.close >= activeOhlcBar.open ? "text-up" : "text-down"}>
                        {formatAssetPrice(activeOhlcBar.low, symbol)}
                      </span>
                    </span>
                  </>
                )}
                <span>
                  <span className="text-muted">C</span>{" "}
                  <span className={activeOhlcBar.close >= activeOhlcBar.open ? "text-up" : "text-down"}>
                    {formatAssetPrice(activeOhlcBar.close, symbol)}
                  </span>
                </span>
                {showFullOhlc && showOhlcVolume && (
                  <span className={ohlcExpanded ? "inline" : "hidden sm:inline"}>
                    <span className="text-muted">V</span>{" "}
                    <span className="text-text">{formatCompactVolume(activeOhlcBar.volume)}</span>
                  </span>
                )}
                <span
                  className={`font-semibold ${activeOhlcBar.changePct >= 0 ? "text-up" : "text-down"
                    }`}
                >
                  {activeOhlcBar.changePct >= 0 ? "+" : ""}
                  {activeOhlcBar.changePct.toFixed(2)}%
                </span>
                {isNarrowPane && (
                  <button
                    type="button"
                    data-testid="ohlc-expand-toggle"
                    onClick={() => setOhlcExpanded((prev) => !prev)}
                    aria-expanded={ohlcExpanded}
                    aria-label={
                      ohlcExpanded
                        ? tx("طي تفاصيل OHLC", "Collapse OHLC details")
                        : tx("عرض تفاصيل OHLC", "Expand OHLC details")
                    }
                    className="ms-0.5 inline-flex items-center justify-center rounded-full p-0.5 text-muted hover:text-text"
                  >
                    {ohlcExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                  </button>
                )}
              </div>
            )}
          </div>
          {isPrimary && (
            <button
              type="button"
              data-testid="toggle-bar-stats"
              aria-pressed={barStatsVisible}
              onClick={toggleBarStats}
              title={tx("صف إحصائيات الشموع (الحجم / الدلتا / الصفقات)", "Toggle Bar Stats Strip (Vol / Delta / Trades)")}
              className={`hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold shrink-0 transition-colors ${
                barStatsVisible ? "glass-chip-active" : "glass-chip text-muted hover:text-text"
              }`}
            >
              <span>{tx("إحصائيات", "Stats")}</span>
            </button>
          )}
          {hasFootprintActive && isCryptoOrderflow && !delayed && (
            <div
              data-testid="orderflow-live-pill"
              className="glass-surface inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[10px] font-medium text-text tabular-nums shrink-0"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 shrink-0" aria-hidden="true" />
              <span className="whitespace-nowrap">
                {tx(
                  `صفقات حية: ${orderflowMeta.barCount} شمعة`,
                  `Live Ticks: ${orderflowMeta.barCount} bars`
                )}
              </span>
              {!orderflowMeta.backfilled && !orderflowStreamManager.hasBackfilled(symbol) && (
                <button
                  type="button"
                  onClick={() => {
                    void orderflowStreamManager.backfillRecent(symbol);
                  }}
                  className="ms-0.5 rounded-full glass-badge-warn px-1.5 py-0 text-[10px] font-semibold hover:brightness-110 transition-all whitespace-nowrap"
                >
                  {tx("تحميل آخر 1000 صفقة", "Backfill 1000 ticks")}
                </button>
              )}
            </div>
          )}
          {paneControls}
        </div>
        {headerRight && (
          <div className="flex flex-wrap items-center gap-1.5 shrink-0 max-w-full">{headerRight}</div>
        )}
      </div>

      {/* 100% Opaque Chart Canvas Stage */}
      <div
        ref={stageRef}
        className={`relative flex-1 min-h-0 w-full ${(replayMode && replayPickingBar && isPrimary) ||
            (activeToolScript && activeToolPoints.length > 0 && isPrimary)
            ? "cursor-crosshair"
            : selectedTool === "eraser"
              ? "cursor-cell"
              : selectedTool === "spotlight"
                ? "cursor-none"
                : ""
          }`}
        style={{ backgroundColor: canvasPalette.bgSurface }}
        onMouseDown={(e) => {
          if (!isFocusedPane || !chartRef.current) return;
          const rect = e.currentTarget.getBoundingClientRect();
          const relX = e.clientX - rect.left;
          const relY = e.clientY - rect.top;
          if (
            e.button === 0 &&
            selectedTool &&
            selectedTool !== "crosshair" &&
            selectedTool !== "magnet" &&
            selectedTool !== "eraser" &&
            selectedTool !== "spotlight" &&
            selectedTool !== "brush" &&
            activeDrawIdRef.current
          ) {
            const ov = chartRef.current.getOverlays?.({ id: activeDrawIdRef.current })?.[0];
            stepClickDownRef.current = {
              x: relX,
              y: relY,
              tool: selectedTool,
              draftId: activeDrawIdRef.current,
              startStep: typeof ov?.currentStep === "number" ? ov.currentStep : 1,
            };
          } else {
            stepClickDownRef.current = null;
          }
          if (
            e.button === 0 &&
            selectedTool &&
            selectedTool !== "crosshair" &&
            selectedTool !== "magnet" &&
            selectedTool !== "eraser" &&
            selectedTool !== "spotlight" &&
            selectedTool !== "brush" &&
            TWO_STEP_DRAG_TOOLS.has(selectedTool) &&
            activeDrawIdRef.current
          ) {
            try {
              const converted = chartRef.current.convertFromPixel?.(
                [{ x: relX, y: relY }],
                { paneId: "candle_pane" }
              );
              const pt = Array.isArray(converted) ? converted[0] : converted;
              if (typeof pt?.value === "number" && Number.isFinite(pt.value)) {
                const snapped = applyProDrawingSnaps(
                  [{ timestamp: Number(pt.timestamp ?? 0), value: pt.value, dataIndex: pt.dataIndex }],
                  selectedTool,
                  { updatePreviewDot: true, commitAngle: false }
                )[0];
                const wasScroll = chartRef.current.isScrollEnabled?.() ?? true;
                chartRef.current.setScrollEnabled?.(false);
                drawDragRef.current = {
                  x: relX,
                  y: relY,
                  pt: snapped,
                  tool: selectedTool,
                  moved: false,
                  wasScrollEnabled: wasScroll,
                };
              }
            } catch {
              // ignore
            }
            return;
          }
          if ((selectedTool === "select-box" || (e.shiftKey && !selectedTool)) && e.button === 0) {
            marqueeStartRef.current = { x: relX, y: relY };
            setMarqueeBox({ x1: relX, y1: relY, x2: relX, y2: relY });
            setShiftMeasure(null);
            chartRef.current.setScrollEnabled?.(false);
            return;
          }
          if (e.shiftKey && !selectedTool && e.button === 0) {
            try {
              const converted = chartRef.current.convertFromPixel?.(
                [{ x: relX, y: relY }],
                { paneId: "candle_pane" }
              );
              const pt = Array.isArray(converted) ? converted[0] : converted;
              if (typeof pt?.value === "number" && Number.isFinite(pt.value)) {
                shiftDragStartRef.current = {
                  x: relX,
                  y: relY,
                  value: pt.value,
                  timestamp: Number(pt.timestamp ?? 0),
                };
                setShiftMeasure(null);
              }
            } catch {
              // ignore
            }
          }
        }}
        onMouseUp={(e) => {
          if (marqueeStartRef.current && chartRef.current) {
            const start = marqueeStartRef.current;
            marqueeStartRef.current = null;
            chartRef.current.setScrollEnabled?.(true);
            const rect = e.currentTarget.getBoundingClientRect();
            const relX = e.clientX - rect.left;
            const relY = e.clientY - rect.top;
            const minX = Math.min(start.x, relX);
            const maxX = Math.max(start.x, relX);
            const minY = Math.min(start.y, relY);
            const maxY = Math.max(start.y, relY);
            setMarqueeBox(null);
            if (maxX - minX > 6 || maxY - minY > 6) {
              const matchedIds: string[] = [];
              const chart = chartRef.current;
              for (const d of drawings) {
                if (!d.visible || d.locked) continue;
                if ((d.symbol ?? storeSymbol) !== symbol) continue;
                if (!Array.isArray(d.points) || d.points.length === 0) continue;
                const inside = d.points.some((rawPt) => {
                  if (typeof rawPt !== "object" || rawPt === null) return false;
                  try {
                    const conv = chart.convertToPixel?.(
                      [{ timestamp: rawPt.timestamp, value: rawPt.value }],
                      { paneId: "candle_pane" }
                    );
                    const px = Array.isArray(conv) ? conv[0] : conv;
                    if (!px || typeof px.x !== "number" || typeof px.y !== "number") return false;
                    // For full-width horizontal lines, match if Y falls within marquee box
                    if (d.tool === "horizontal-line") {
                      return px.y >= minY && px.y <= maxY;
                    }
                    if (d.tool === "vertical-line") {
                      return px.x >= minX && px.x <= maxX;
                    }
                    return px.x >= minX && px.x <= maxX && px.y >= minY && px.y <= maxY;
                  } catch {
                    return false;
                  }
                });
                if (inside) matchedIds.push(d.id);
              }
              if (matchedIds.length > 0) {
                lastDrawingClickTsRef.current = Date.now();
                setSelectedDrawingIds(matchedIds);
              }
            }
          }
          shiftDragStartRef.current = null;
          const stepDown = stepClickDownRef.current;
          stepClickDownRef.current = null;
          let handledDragCommit = false;
          if (drawDragRef.current && chartRef.current) {
            const drag = drawDragRef.current;
            drawDragRef.current = null;
            chartRef.current.setScrollEnabled?.(drag.wasScrollEnabled);
            if (drag.moved && activeDrawIdRef.current) {
              handledDragCommit = true;
              const rect = e.currentTarget.getBoundingClientRect();
              const relX = e.clientX - rect.left;
              const relY = e.clientY - rect.top;
              try {
                const converted = chartRef.current.convertFromPixel?.(
                  [{ x: relX, y: relY }],
                  { paneId: "candle_pane" }
                );
                const pt = Array.isArray(converted) ? converted[0] : converted;
                if (typeof pt?.value === "number" && Number.isFinite(pt.value)) {
                  const rawPts = [
                    drag.pt,
                    { timestamp: Number(pt.timestamp ?? 0), value: pt.value, dataIndex: pt.dataIndex },
                  ];
                  const finalPts = normalizeDrawingPoints(
                    applyProDrawingSnaps(rawPts, drag.tool, { updatePreviewDot: false })
                  );
                  const draftId = activeDrawIdRef.current;
                  activeDrawIdRef.current = null;
                  removeDraftOverlay(chartRef.current, draftId);
                  setMagnetSnapDot(null);
                  const newId =
                    typeof crypto !== "undefined" && crypto.randomUUID
                      ? crypto.randomUUID()
                      : `draw-${Date.now()}`;
                  addDrawing({
                    id: newId,
                    tool: drag.tool,
                    symbol,
                    points: finalPts,
                    color: "#7c3aed",
                    visible: true,
                    timeframe: interval,
                  });
                  setSelectedDrawingId(newId);
                  if (stayInDrawingModeRef.current) {
                    setDrawCycle((c) => c + 1);
                  } else {
                    setSelectedTool(null);
                  }
                }
              } catch {
                // ignore
              }
            }
          }
          // Recover human micro-drag clicks (5px..18px Manhattan distance) that KLineChart v10
          // silently cancels via `ManhattanDistance.CancelClick = 5` during multi-step drawing.
          if (!handledDragCommit && stepDown && chartRef.current && activeDrawIdRef.current === stepDown.draftId) {
            const rect = e.currentTarget.getBoundingClientRect();
            const relX = e.clientX - rect.left;
            const relY = e.clientY - rect.top;
            const manhattan = Math.abs(relX - stepDown.x) + Math.abs(relY - stepDown.y);
            if (manhattan >= 5 && manhattan <= 18) {
              const chart = chartRef.current;
              const draftId = stepDown.draftId;
              setTimeout(() => {
                if (activeDrawIdRef.current !== draftId || !chartRef.current) return;
                const ov = chart.getOverlays?.({ id: draftId })?.[0];
                // Only advance if KLineChart swallowed the click (currentStep didn't move)
                if (!ov || ov.currentStep === -1 || ov.currentStep !== stepDown.startStep) return;
                try {
                  const converted = chart.convertFromPixel?.([{ x: relX, y: relY }], { paneId: "candle_pane" });
                  const pt = Array.isArray(converted) ? converted[0] : converted;
                  if (typeof pt?.value !== "number" || !Number.isFinite(pt.value)) return;
                  const committedCount = Math.max(0, stepDown.startStep - 1);
                  const existing = (Array.isArray(ov.points) ? ov.points : []).slice(0, committedCount).map((p: any) => ({
                    timestamp: Number.isFinite(Number(p.timestamp)) ? Number(p.timestamp) : 0,
                    value: Number(p.value),
                    dataIndex: p.dataIndex,
                  }));
                  const rawPts = [
                    ...existing,
                    { timestamp: Number(pt.timestamp ?? 0), value: pt.value, dataIndex: pt.dataIndex },
                  ];
                  const snapped = applyProDrawingSnapsRef.current(rawPts, stepDown.tool, { updatePreviewDot: false });
                  const totalPtsNeeded = Math.max(1, (ov.totalStep || 2) - 1);
                  if (snapped.length >= totalPtsNeeded) {
                    const finalPts = normalizeDrawingPoints(snapped);
                    activeDrawIdRef.current = null;
                    removeDraftOverlay(chart, draftId);
                    setMagnetSnapDot(null);
                    const newId =
                      typeof crypto !== "undefined" && crypto.randomUUID
                        ? crypto.randomUUID()
                        : `draw-${Date.now()}`;
                    addDrawingRef.current({
                      id: newId,
                      tool: stepDown.tool,
                      symbol,
                      points: finalPts,
                      color: "#7c3aed",
                      visible: true,
                      timeframe: interval,
                      ...(stepDown.tool === "text" || stepDown.tool === "callout"
                        ? { label: localeRef.current === "ar" ? "ملاحظة" : "Note" }
                        : {}),
                    });
                    setSelectedDrawingIdRef.current(newId);
                    if (stayInDrawingModeRef.current) {
                      setDrawCycle((c) => c + 1);
                    } else {
                      setSelectedToolRef.current(null);
                    }
                  } else {
                    chart.overrideOverlay({ id: draftId, points: snapped });
                    ov.currentStep = snapped.length + 1;
                  }
                } catch {
                  // ignore
                }
              }, 0);
            }
          }
        }}
        onMouseMove={(e) => {
          if (!isFocusedPane || !chartRef.current) return;
          const rect = e.currentTarget.getBoundingClientRect();
          const relY = e.clientY - rect.top;
          const relX = e.clientX - rect.left;
          if (drawDragRef.current && e.buttons === 1 && activeDrawIdRef.current) {
            const dist = Math.hypot(relX - drawDragRef.current.x, relY - drawDragRef.current.y);
            if (dist >= 8) {
              drawDragRef.current.moved = true;
              try {
                const converted = chartRef.current.convertFromPixel?.(
                  [{ x: relX, y: relY }],
                  { paneId: "candle_pane" }
                );
                const pt = Array.isArray(converted) ? converted[0] : converted;
                if (typeof pt?.value === "number" && Number.isFinite(pt.value)) {
                  const previewPts = applyProDrawingSnaps(
                    [
                      drawDragRef.current.pt,
                      { timestamp: Number(pt.timestamp ?? 0), value: pt.value, dataIndex: pt.dataIndex },
                    ],
                    drawDragRef.current.tool,
                    { updatePreviewDot: true }
                  );
                  const ov = chartRef.current.getOverlays?.({ id: activeDrawIdRef.current })?.[0];
                const prevStep = ov?.currentStep;
                chartRef.current.overrideOverlay({ id: activeDrawIdRef.current, points: previewPts });
                if (ov && typeof prevStep === "number" && prevStep !== -1) {
                  ov.currentStep = prevStep;
                }
                }
              } catch {
                // ignore
              }
            }
          }
          if (
            magnetMode !== "off" &&
            selectedTool &&
            selectedTool !== "crosshair" &&
            selectedTool !== "magnet" &&
            selectedTool !== "eraser" &&
            selectedTool !== "spotlight" &&
            !drawDragRef.current
          ) {
            try {
              const conv = chartRef.current.convertFromPixel?.([{ x: relX, y: relY }], { paneId: "candle_pane" });
              const pt = Array.isArray(conv) ? conv[0] : conv;
              if (typeof pt?.value === "number" && typeof pt?.dataIndex === "number") {
                applyProDrawingSnaps(
                  [{ timestamp: Number(pt.timestamp ?? 0), value: pt.value, dataIndex: pt.dataIndex }],
                  selectedTool,
                  { updatePreviewDot: true, commitAngle: false }
                );
              }
            } catch {
              // ignore
            }
          } else if (magnetMode === "off" && magnetSnapDot) {
            setMagnetSnapDot(null);
          }
          if (marqueeStartRef.current && e.buttons === 1) {
            setMarqueeBox({
              x1: marqueeStartRef.current.x,
              y1: marqueeStartRef.current.y,
              x2: relX,
              y2: relY,
            });
            return;
          }
          if (shiftDragStartRef.current && e.buttons === 1) {
            try {
              const converted = chartRef.current.convertFromPixel?.(
                [{ x: relX, y: relY }],
                { paneId: "candle_pane" }
              );
              const pt = Array.isArray(converted) ? converted[0] : converted;
              if (typeof pt?.value === "number" && Number.isFinite(pt.value)) {
                const s = shiftDragStartRef.current;
                const ts2 = Number(pt.timestamp ?? s.timestamp);
                const loTs = Math.min(s.timestamp, ts2);
                const hiTs = Math.max(s.timestamp, ts2);
                let barsCount = 0;
                let volSum = 0;
                for (const k of allKlinesRef.current) {
                  if (k.openTime >= loTs && k.openTime <= hiTs) {
                    barsCount++;
                    volSum += k.volume || 0;
                  }
                }
                setShiftMeasure({
                  x1: s.x,
                  y1: s.y,
                  x2: relX,
                  y2: relY,
                  v1: s.value,
                  v2: pt.value,
                  ts1: s.timestamp,
                  ts2,
                  bars: barsCount,
                  vol: volSum,
                });
              }
            } catch {
              // ignore
            }
          }
          if (selectedTool === "spotlight") {
            setSpotlightPos({ x: relX, y: relY });
          }
          if (hoverMenuOpen) return;
          if (relY < 32 || relY > rect.height - 34) {
            if (hoverAxis) setHoverAxis(null);
            return;
          }
          try {
            const converted = chartRef.current.convertFromPixel?.(
              [{ x: relX, y: relY }],
              { paneId: "candle_pane" }
            );
            const pt = Array.isArray(converted) ? converted[0] : converted;
            if (typeof pt?.value === "number" && Number.isFinite(pt.value)) {
              const dec = delayed || symbol.endsWith("=X") ? 4 : pt.value < 2 ? 4 : 2;
              setHoverAxis({ y: relY, price: Number(pt.value.toFixed(dec)) });
            }
          } catch {
            // ignore
          }
        }}
        onMouseLeave={() => {
          shiftDragStartRef.current = null;
          if (marqueeStartRef.current) {
            marqueeStartRef.current = null;
            setMarqueeBox(null);
            chartRef.current?.setScrollEnabled?.(true);
          }
          if (drawDragRef.current && chartRef.current) {
            chartRef.current.setScrollEnabled?.(drawDragRef.current.wasScrollEnabled);
            drawDragRef.current = null;
          }
          setMagnetSnapDot(null);
          if (!hoverMenuOpen) setHoverAxis(null);
        }}
        onClick={(e) => {
          if (shiftMeasure && !e.shiftKey) setShiftMeasure(null);
          if (contextMenu) setContextMenu(null);
          if (
            !selectedTool &&
            !activeToolScript &&
            !e.shiftKey &&
            !e.ctrlKey &&
            !e.metaKey &&
            Date.now() - lastDrawingClickTsRef.current > 180
          ) {
            if (selectedDrawingIds.length > 0 || selectedDrawingId) {
              clearDrawingSelection();
            }
          }
          if (activeToolScript && activeToolPoints.length > 0 && isPrimary && chartRef.current) {
            const rect = e.currentTarget.getBoundingClientRect();
            const relX = e.clientX - rect.left;
            const relY = e.clientY - rect.top;
            try {
              const converted = chartRef.current.convertFromPixel?.(
                [{ x: relX, y: relY }],
                { paneId: "candle_pane" }
              );
              const pt = Array.isArray(converted) ? converted[0] : converted;
              const bars = allKlinesRef.current;
              let pickedTs =
                typeof pt?.timestamp === "number" && Number.isFinite(pt.timestamp) && pt.timestamp > 0
                  ? pt.timestamp
                  : 0;
              if (!pickedTs && typeof pt?.dataIndex === "number" && Number.isFinite(pt.dataIndex) && bars.length >= 2) {
                const stepMs = Math.max(
                  1000,
                  bars[bars.length - 1].openTime - bars[bars.length - 2].openTime
                );
                const idx = Math.round(pt.dataIndex);
                pickedTs =
                  idx >= 0 && idx < bars.length
                    ? bars[idx].openTime
                    : idx < 0
                      ? bars[0].openTime + idx * stepMs
                      : bars[bars.length - 1].openTime + (idx - (bars.length - 1)) * stepMs;
              }
              let pickedPrice =
                typeof pt?.value === "number" && Number.isFinite(pt.value)
                  ? pt.value
                  : bars[bars.length - 1]?.close ?? 0;
              if (magnetEnabled && typeof pt?.dataIndex === "number") {
                const bar = bars[Math.round(pt.dataIndex)];
                if (bar) {
                  const ohlc = [bar.open, bar.high, bar.low, bar.close];
                  pickedPrice = ohlc.reduce((best, v) =>
                    Math.abs(v - pickedPrice) < Math.abs(best - pickedPrice) ? v : best
                  );
                }
              }
              const targetPtDef = activeScriptPointKey
                ? activeToolPoints.find((p) => p.key === activeScriptPointKey) ?? activeToolPoints[scriptPointIdx]
                : activeToolPoints[scriptPointIdx];
              if (targetPtDef && pickedTs > 0) {
                updateCustomScriptInputs(activeToolScript.id, {
                  [targetPtDef.key]: pickedTs,
                  [`${targetPtDef.key}_price`]: roundAssetValue(pickedPrice, symbol),
                });
                if (activeScriptPointKey || scriptPointIdx + 1 >= activeToolPoints.length) {
                  setActiveScriptToolId(null, null);
                  setScriptPointIdx(0);
                  addToast({
                    title: activeToolScript.title,
                    description: tx("تم تثبيت نقاط الأداة على الشارت.", "Tool points placed on chart."),
                    type: "success",
                    duration: 2400,
                  });
                } else {
                  setScriptPointIdx(scriptPointIdx + 1);
                }
              }
            } catch {
              // ignore point pick miss
            }
            return;
          }
          if (replayMode && replayPickingBar && isPrimary && chartRef.current) {
            const rect = e.currentTarget.getBoundingClientRect();
            const relX = e.clientX - rect.left;
            const relY = e.clientY - rect.top;
            try {
              const converted = chartRef.current.convertFromPixel?.(
                [{ x: relX, y: relY }],
                { paneId: "candle_pane" }
              );
              const pt = Array.isArray(converted) ? converted[0] : converted;
              const total = allKlinesRef.current.length;
              if (typeof pt?.dataIndex === "number" && Number.isFinite(pt.dataIndex) && total > 0) {
                const targetIdx = Math.min(total - 1, Math.max(9, Math.round(pt.dataIndex)));
                setReplayVisibleCount(targetIdx + 1);
                setReplayPickingBar(false);
              }
            } catch {
              // ignore bar-pick conversion miss
            }
          }
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          const rect = e.currentTarget.getBoundingClientRect();
          const relX = e.clientX - rect.left;
          const relY = e.clientY - rect.top;
          let cursorPrice: number | undefined;
          try {
            const converted = chartRef.current?.convertFromPixel?.(
              [{ x: relX, y: relY }],
              { paneId: "candle_pane" }
            );
            const pt = Array.isArray(converted) ? converted[0] : converted;
            if (typeof pt?.value === "number" && Number.isFinite(pt.value)) {
              const dec = delayed || symbol.endsWith("=X") ? 4 : pt.value >= 100 ? 2 : pt.value >= 1 ? 4 : 6;
              cursorPrice = Number(pt.value.toFixed(dec));
            }
          } catch {
            // ignore coordinate conversion failure
          }
          const recentDrawing =
            lastRightClickDrawingRef.current && Date.now() - lastRightClickDrawingRef.current.ts < 150
              ? lastRightClickDrawingRef.current.drawingId
              : undefined;
          const clamped = clampContextMenuPosition(
            relX,
            relY,
            rect,
            220,
            360,
            typeof window !== "undefined" ? window.innerWidth : 1280,
            typeof window !== "undefined" ? window.innerHeight : 800
          );
          setContextMenu({
            x: clamped.x,
            y: clamped.y,
            price: cursorPrice,
            ...(recentDrawing ? { drawingId: recentDrawing } : {}),
          });
        }}
        onTouchStart={(e) => {
          if (!isFocusedPane || e.touches.length !== 1) {
            if (longPressTimerRef.current) {
              clearTimeout(longPressTimerRef.current);
              longPressTimerRef.current = null;
            }
            setLoupeTouch(null);
            return;
          }
          const rect = e.currentTarget.getBoundingClientRect();
          const t = e.touches[0];
          const relX = t.clientX - rect.left;
          const relY = t.clientY - rect.top;
          const isDrawingActive =
            Boolean(
              selectedTool &&
              selectedTool !== "crosshair" &&
              selectedTool !== "magnet" &&
              selectedTool !== "eraser" &&
              selectedTool !== "spotlight"
            ) || Boolean(activeToolScript && activeToolPoints.length > 0);
          if (isDrawingActive) {
            setLoupeTouch({ x: relX, y: relY, containerW: rect.width, containerH: rect.height });
            return;
          }
          const wasScroll = chartRef.current?.isScrollEnabled?.() ?? true;
          touchGestureRef.current = {
            startX: relX,
            startY: relY,
            startTime: Date.now(),
            moved: false,
            wasScrollEnabled: wasScroll,
            offsetActive: false,
            startCrossX: relX,
            startCrossY: relY,
            containerW: rect.width,
            containerH: rect.height,
          };
          if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
          longPressTimerRef.current = setTimeout(() => {
            const g = touchGestureRef.current;
            if (!g || g.moved) return;
            const init = computeInitialOffsetCrosshair(g.startX, g.startY, g.containerW, g.containerH, 48);
            g.offsetActive = true;
            g.startCrossX = init.x;
            g.startCrossY = init.y;
            chartRef.current?.setScrollEnabled?.(false);
            const resolved = resolveBarAtPixel(init.x, init.y);
            const metrics = resolved ? computeCandleInspectionMetrics(resolved.bar) : null;
            const cardPos = computeTapInspectCardPosition(g.startX, g.startY, g.containerW, g.containerH);
            setTapInspectCard(null);
            setOffsetCrosshair({
              crossX: init.x,
              crossY: init.y,
              price: resolved?.price ?? null,
              metrics,
              cardLeft: cardPos.left,
              cardTop: cardPos.top,
            });
            if (metrics && isPrimary) {
              setHoveredCandle({
                timestamp: metrics.timestamp,
                open: metrics.open,
                high: metrics.high,
                low: metrics.low,
                close: metrics.close,
                volume: metrics.volume,
                changePct: metrics.deltaPct,
              });
            }
            try {
              navigator.vibrate?.(10);
            } catch {
              // ignore
            }
          }, 380);
        }}
        onTouchMove={(e) => {
          if (!isFocusedPane || e.touches.length !== 1) return;
          const rect = e.currentTarget.getBoundingClientRect();
          const t = e.touches[0];
          const relX = t.clientX - rect.left;
          const relY = t.clientY - rect.top;
          const isDrawingActive =
            Boolean(
              selectedTool &&
              selectedTool !== "crosshair" &&
              selectedTool !== "magnet" &&
              selectedTool !== "eraser" &&
              selectedTool !== "spotlight"
            ) || Boolean(activeToolScript && activeToolPoints.length > 0);
          if (isDrawingActive) {
            setLoupeTouch({ x: relX, y: relY, containerW: rect.width, containerH: rect.height });
            return;
          }
          const g = touchGestureRef.current;
          if (!g) return;
          if (!g.offsetActive) {
            if (Math.hypot(relX - g.startX, relY - g.startY) >= 10) {
              g.moved = true;
              if (longPressTimerRef.current) {
                clearTimeout(longPressTimerRef.current);
                longPressTimerRef.current = null;
              }
            }
            return;
          }
          e.preventDefault();
          const next = computeOffsetCrosshairPoint(
            g.startX,
            g.startY,
            relX,
            relY,
            g.startCrossX,
            g.startCrossY,
            g.containerW,
            g.containerH
          );
          const resolved = resolveBarAtPixel(next.x, next.y);
          const metrics = resolved ? computeCandleInspectionMetrics(resolved.bar) : null;
          const cardPos = computeTapInspectCardPosition(relX, relY, g.containerW, g.containerH);
          setOffsetCrosshair({
            crossX: next.x,
            crossY: next.y,
            price: resolved?.price ?? null,
            metrics,
            cardLeft: cardPos.left,
            cardTop: cardPos.top,
          });
          if (metrics && isPrimary) {
            setHoveredCandle({
              timestamp: metrics.timestamp,
              open: metrics.open,
              high: metrics.high,
              low: metrics.low,
              close: metrics.close,
              volume: metrics.volume,
              changePct: metrics.deltaPct,
            });
          }
        }}
        onTouchEnd={(e) => {
          if (longPressTimerRef.current) {
            clearTimeout(longPressTimerRef.current);
            longPressTimerRef.current = null;
          }
          setLoupeTouch(null);
          const g = touchGestureRef.current;
          touchGestureRef.current = null;
          if (!g) return;
          if (g.offsetActive) {
            chartRef.current?.setScrollEnabled?.(g.wasScrollEnabled);
            setOffsetCrosshair((prev) => {
              if (prev?.metrics) {
                setTapInspectCard({
                  metrics: prev.metrics,
                  left: prev.cardLeft,
                  top: prev.cardTop,
                });
              }
              return null;
            });
            return;
          }
          const elapsed = Date.now() - g.startTime;
          const touch = e.changedTouches[0];
          const rect = e.currentTarget.getBoundingClientRect();
          const endX = touch ? touch.clientX - rect.left : g.startX;
          const endY = touch ? touch.clientY - rect.top : g.startY;
          const drift = Math.hypot(endX - g.startX, endY - g.startY);
          if (!g.moved && drift < 10 && elapsed < 320 && !selectedTool) {
            const resolved = resolveBarAtPixel(endX, endY);
            if (resolved) {
              const metrics = computeCandleInspectionMetrics(resolved.bar);
              const pos = computeTapInspectCardPosition(endX, endY, rect.width, rect.height);
              setTapInspectCard({ metrics, left: pos.left, top: pos.top });
            } else {
              setTapInspectCard(null);
            }
          }
        }}
        onTouchCancel={() => {
          if (longPressTimerRef.current) {
            clearTimeout(longPressTimerRef.current);
            longPressTimerRef.current = null;
          }
          setLoupeTouch(null);
          const g = touchGestureRef.current;
          touchGestureRef.current = null;
          if (g?.offsetActive) {
            chartRef.current?.setScrollEnabled?.(g.wasScrollEnabled);
          }
          setOffsetCrosshair(null);
        }}
      >
        {watermarkVisible && (isFocusedPane || isPrimary) && (
          <div
            className="pointer-events-none select-none absolute inset-0 flex flex-col items-center justify-center gap-2 z-0 overflow-hidden"
            aria-hidden="true"
          >
            {!isBlindReplay && watermarkLogo && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={watermarkLogo}
                alt=""
                className="max-h-28 max-w-48 object-contain"
                style={{ opacity: Math.min(0.4, Math.max(0.03, watermarkOpacity * 2.5)) }}
              />
            )}
            <span
              className="font-mono font-bold text-3xl sm:text-5xl tracking-wider text-text"
              style={{ opacity: watermarkOpacity }}
            >
              {isBlindReplay
                ? tx("وضع الإعادة العمياء", "BLIND REPLAY")
                : watermarkText?.trim()
                  ? watermarkText.trim()
                  : `${stripSymbolWorkspaceTag(symbol)} · ${interval}`}
            </span>
          </div>
        )}
        {syncedCrosshairX && (
          <div
            className="pointer-events-none absolute top-0 bottom-7 z-20 border-l border-dashed border-accent/70"
            style={{ left: syncedCrosshairX.x }}
            aria-hidden="true"
          >
            {syncedCrosshairX.label && (
              <span className="absolute bottom-0 -translate-x-1/2 rounded bg-accent/90 px-1 py-0.5 font-mono text-xs text-white shadow">
                {isBlindReplay ? "••••" : syncedCrosshairX.label}
              </span>
            )}
          </div>
        )}
        {marqueeBox &&
          (() => {
            const x = Math.min(marqueeBox.x1, marqueeBox.x2);
            const y = Math.min(marqueeBox.y1, marqueeBox.y2);
            const w = Math.max(2, Math.abs(marqueeBox.x2 - marqueeBox.x1));
            const h = Math.max(2, Math.abs(marqueeBox.y2 - marqueeBox.y1));
            return (
              <div
                data-testid="drawing-marquee-rect"
                className="pointer-events-none absolute z-30 rounded-sm border border-accent/80 bg-accent/15 shadow-sm"
                style={{ left: x, top: y, width: w, height: h }}
                aria-hidden="true"
              />
            );
          })()}
        {shiftMeasure &&
          (() => {
            const x = Math.min(shiftMeasure.x1, shiftMeasure.x2);
            const y = Math.min(shiftMeasure.y1, shiftMeasure.y2);
            const w = Math.max(4, Math.abs(shiftMeasure.x2 - shiftMeasure.x1));
            const h = Math.max(4, Math.abs(shiftMeasure.y2 - shiftMeasure.y1));
            const diff = shiftMeasure.v2 - shiftMeasure.v1;
            const pct = shiftMeasure.v1 !== 0 ? (diff / Math.abs(shiftMeasure.v1)) * 100 : 0;
            const isUp = diff >= 0;
            const durMs = Math.abs(shiftMeasure.ts2 - shiftMeasure.ts1);
            const durMin = Math.round(durMs / 60000);
            const durStr =
              durMin < 60
                ? `${durMin}m`
                : durMin < 1440
                  ? `${Math.floor(durMin / 60)}h ${durMin % 60}m`
                  : `${Math.floor(durMin / 1440)}d ${Math.floor((durMin % 1440) / 60)}h`;
            const volStr =
              shiftMeasure.vol >= 1e6
                ? `${(shiftMeasure.vol / 1e6).toFixed(2)}M`
                : shiftMeasure.vol >= 1e3
                  ? `${(shiftMeasure.vol / 1e3).toFixed(1)}K`
                  : `${Math.round(shiftMeasure.vol)}`;
            return (
              <div
                className={`pointer-events-none absolute z-30 border border-dashed ${isUp ? "border-up bg-up/15" : "border-down bg-down/15"
                  }`}
                style={{ left: x, top: y, width: w, height: h }}
                aria-hidden="true"
              >
                <div
                  className={`absolute left-1/2 -translate-x-1/2 ${isUp ? "-top-8" : "-bottom-8"
                    } whitespace-nowrap rounded px-2 py-0.5 font-mono text-xs text-white shadow-lg ${isUp ? "bg-up" : "bg-down"
                    }`}
                >
                  {diff >= 0 ? "+" : "-"}
                  {formatAssetPrice(Math.abs(diff), symbol)} ({pct >= 0 ? "+" : ""}
                  {pct.toFixed(2)}%) · {shiftMeasure.bars}b · {durStr} · Vol {volStr}
                </div>
              </div>
            );
          })()}
        {selectedTool === "spotlight" && spotlightPos && isFocusedPane && (
          <div
            className="pointer-events-none absolute inset-0 z-20 transition-opacity"
            style={{
              background: `radial-gradient(circle 110px at ${spotlightPos.x}px ${spotlightPos.y}px, transparent 0%, rgba(0, 0, 0, 0.45) 100%)`,
            }}
            aria-hidden="true"
          />
        )}
        {magnetSnapDot && isFocusedPane && magnetMode !== "off" && (
          <div
            className="pointer-events-none absolute z-30 -translate-x-1/2 -translate-y-1/2"
            style={{ left: magnetSnapDot.x, top: magnetSnapDot.y }}
            aria-hidden="true"
          >
            <span className="block w-3.5 h-3.5 rounded-full border-2 border-accent bg-accent/35 shadow-[0_0_8px_rgba(124,58,237,0.8)]" />
            <span className="absolute left-3 -top-5 whitespace-nowrap rounded bg-accent px-1.5 py-0.5 font-mono text-[10px] font-bold text-white shadow">
              {magnetSnapDot.source} · {formatAssetPrice(magnetSnapDot.value, symbol)}
            </span>
          </div>
        )}
        {isPrimary && activeToolScript && activeToolPoints.length > 0 && (
          <div className="pointer-events-auto absolute top-11 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2 rounded-full border border-amber-500/45 glass-floating px-3 py-1 text-xs">
            <span className="font-semibold text-amber-400">{activeToolScript.title}</span>
            <span className="text-text">
              {activeScriptPointKey ? (
                <>
                  {tx("انقر لتحديث النقطة:", "Click to move point:")}{" "}
                  <strong className="font-mono text-amber-700 dark:text-amber-300">
                    {activeToolPoints.find((p) => p.key === activeScriptPointKey)?.label || activeScriptPointKey}
                  </strong>
                </>
              ) : (
                <>
                  {tx("انقر لتحديد النقطة", "Click point")} {scriptPointIdx + 1}/{activeToolPoints.length}:{" "}
                  <strong className="font-mono text-amber-700 dark:text-amber-300">
                    {activeToolPoints[scriptPointIdx]?.label || activeToolPoints[scriptPointIdx]?.key}
                  </strong>
                </>
              )}
            </span>
            <button
              type="button"
              onClick={() => {
                setActiveScriptToolId(null, null);
                setScriptPointIdx(0);
              }}
              className="px-2 py-0.5 rounded border border-border bg-surface-2 text-muted hover:text-text text-xs"
            >
              {tx("إلغاء", "Cancel")}
            </button>
          </div>
        )}
        {(() => {
          const panelCorners: Record<string, string> = {
            top_left: "top-12 start-3 items-start",
            top_center: "top-16 left-1/2 -translate-x-1/2 items-center",
            top_right: "top-12 end-16 items-end",
            middle_left: "top-1/2 -translate-y-1/2 start-3 items-start",
            middle_center: "top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 items-center",
            middle_right: "top-1/2 -translate-y-1/2 end-16 items-end",
            bottom_left: "bottom-10 start-3 items-start",
            bottom_center: "bottom-10 left-1/2 -translate-x-1/2 items-center",
            bottom_right: "bottom-10 end-16 items-end",
          };
          const getRes = (scr: (typeof customScripts)[number]) => {
            if (!isPrimary) return paneScriptResults[scr.id]?.result ?? null;
            if (scr.lastEvalSymbol && scr.lastEvalSymbol !== symbol) return null;
            if (scr.lastEvalTimeframe && scr.lastEvalTimeframe !== interval) return null;
            return scr.result;
          };
          const groupedPanels = new Map<string, Array<{ title: string; panel: ScriptPanelOutput }>>();
          for (const scr of customScripts) {
            const scrRes = getRes(scr);
            if (!scr.visible || !scrRes?.panels?.length) continue;
            for (const p of scrRes.panels) {
              if (!p.cells?.length) continue;
              const anchor = panelCorners[p.where] ? p.where : "top_right";
              const list = groupedPanels.get(anchor) ?? [];
              list.push({ title: scr.title, panel: p });
              groupedPanels.set(anchor, list);
            }
          }
          const sizeClass = (sz?: string) => {
            if (sz === "tiny") return "text-xs";
            if (sz === "small") return "text-xs";
            if (sz === "large") return "text-sm";
            if (sz === "huge") return "text-base";
            return "text-xs";
          };
          const tableScripts = customScripts
            .map((s) => ({ scr: s, res: getRes(s) }))
            .filter(({ scr, res }) => scr.visible && (res?.tables?.length ?? 0) > 0)
            .slice(0, 2);
          const bottomLeftPanels = groupedPanels.get("bottom_left") ?? [];
          const otherCorners = Array.from(groupedPanels.entries()).filter(([w]) => w !== "bottom_left");
          const hudPanelCount =
            tableScripts.length +
            Array.from(groupedPanels.values()).reduce((acc, arr) => acc + arr.length, 0);

          const renderHudPanel = (scrTitle: string, panel: ScriptPanelOutput, idx: number) => {
            const maxCol = Math.max(
              1,
              ...panel.cells.map((c) => c.col + Math.max(1, c.cols ?? 1))
            );
            const frameStyle: React.CSSProperties | undefined = panel.frame
              ? {
                borderColor: panel.frame.color || undefined,
                borderWidth: panel.frame.width ? `${panel.frame.width}px` : undefined,
              }
              : undefined;
            return (
              <div
                key={`vp-${panel.where}-${panel.id}-${idx}`}
                className="rounded-lg glass-floating px-2 py-1.5 overflow-hidden"
                style={frameStyle}
              >
                <div
                  className="grid gap-1 font-mono"
                  style={{ gridTemplateColumns: `repeat(${maxCol}, minmax(0, auto))` }}
                  title={scrTitle}
                >
                  {panel.cells.map((cell, cIdx) => {
                    const alignCls =
                      cell.align === "center"
                        ? "text-center"
                        : cell.align === "right"
                          ? "text-end"
                          : "text-start";
                    const borderStyle: React.CSSProperties = {};
                    if (panel.border && panel.border.width > 0) {
                      borderStyle.border = `${panel.border.width}px solid ${panel.border.color || "rgba(148,163,184,0.35)"}`;
                    }
                    return (
                      <div
                        key={`${cell.row}-${cell.col}-${cIdx}`}
                        className={`px-1.5 py-0.5 rounded-sm ${sizeClass(cell.size || panel.size)} ${cell.bold ? "font-bold" : ""
                          } ${alignCls}`}
                        style={{
                          gridRow: `${cell.row + 1} / span ${Math.max(1, cell.rows ?? 1)}`,
                          gridColumn: `${cell.col + 1} / span ${Math.max(1, cell.cols ?? 1)}`,
                          color: cell.color || undefined,
                          backgroundColor: cell.bg || undefined,
                          ...borderStyle,
                        }}
                      >
                        {cell.text}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          };

          return (
            <>
              {hudPanelCount > 0 && (
                <button
                  type="button"
                  onClick={() => setMobileHudExpanded((v) => !v)}
                  className="pointer-events-auto sm:hidden absolute bottom-2 end-16 z-30 rounded-full glass-floating px-2.5 py-1 text-xs font-mono tabular-nums font-semibold text-text"
                >
                  {mobileHudExpanded
                    ? tx("إخفاء اللوحات", "Hide HUD")
                    : `${tx("اللوحات", "HUD")} (${hudPanelCount})`}
                </button>
              )}
              {(tableScripts.length > 0 || bottomLeftPanels.length > 0) && (
                <div
                  className={`pointer-events-none absolute bottom-10 start-3 z-20 flex-col gap-1.5 items-start ${mobileHudExpanded ? "flex" : "hidden sm:flex"
                    }`}
                >
                  {bottomLeftPanels.map(({ title: scrTitle, panel }, idx) =>
                    renderHudPanel(scrTitle, panel, idx)
                  )}
                  {tableScripts.map(({ scr, res }) => (
                    <div
                      key={`tbl-${scr.id}`}
                      className="rounded-lg glass-floating px-2.5 py-1.5 text-xs min-w-[140px]"
                    >
                      <div className="font-semibold text-accent mb-1 truncate">{scr.title}</div>
                      <div className="space-y-0.5 font-mono">
                        {(res?.tables ?? []).slice(0, 5).map((row, rIdx) => (
                          <div key={rIdx} className="flex items-center justify-between gap-3">
                            <span className="text-muted">{row.name}</span>
                            <span className="font-bold" style={{ color: row.color }}>
                              {row.value}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
              {otherCorners.map(([where, items]) => (
                <div
                  key={`hud-corner-${where}`}
                  style={
                    where === "top_left" && hasDesktopLegend
                      ? {
                          top: legendClearTopPx,
                          left: priceAxisPosition === "left" ? canvasPalette.yAxisWidth + 8 : 12,
                        }
                      : undefined
                  }
                  className={`pointer-events-none absolute z-20 flex-col gap-1.5 ${panelCorners[where]} ${mobileHudExpanded ? "flex" : "hidden sm:flex"
                    }`}
                >
                  {items.map(({ title: scrTitle, panel }, idx) => renderHudPanel(scrTitle, panel, idx))}
                </div>
              ))}
            </>
          );
        })()}
        <div
          ref={containerRef}
          id={paneId}
          className="w-full h-full relative z-[1]"
          style={{ width, height }}
          dir="ltr"
        />

        {/* Floating One-Click Market Buy / Sell Buttons (top-right clear of VOL/indicator legend and Y-axis) */}
        {isPrimary && quickTradeVisible && liveLastPrice !== null && liveLastPrice > 0 && (
          <div
            data-testid="quick-trade-pill"
            className="pointer-events-auto absolute top-2 z-20 hidden sm:flex items-center gap-1 rounded-xl glass-floating p-1 text-xs font-mono tabular-nums"
            style={{
              right: priceAxisPosition === "right" ? canvasPalette.yAxisWidth + 8 : 8,
            }}
            dir="ltr"
          >
            <button
              type="button"
              onClick={() => {
                const riskAmt = Math.max(10, paperAccount.balance * 0.01);
                const qty = Number((riskAmt / Math.max(1e-8, liveLastPrice * 0.01)).toFixed(liveLastPrice > 100 ? 4 : 2));
                placePaperOrder({
                  symbol,
                  side: "sell",
                  orderType: "market",
                  qty,
                  marketPrice: liveLastPrice,
                  sl: roundAssetValue(liveLastPrice * 1.01, symbol),
                  tp: roundAssetValue(liveLastPrice * 0.98, symbol),
                  note: "1-Click Chart Sell",
                });
                addToast({
                  title: tx("صفقة بيع تجريبية", "Paper Sell Executed"),
                  description: `${symbol} @ ${formatAssetPrice(liveLastPrice, symbol)}`,
                  type: "info",
                  duration: 2500,
                });
              }}
              className="px-2.5 py-1 rounded-lg glass-trade-sell flex flex-col items-center leading-tight"
              title={tx("بيع فوري بالماركت", "One-Click Market Sell")}
            >
              <span className="text-[10px] font-sans opacity-90">{tx("بيع", "SELL")}</span>
              <span className="font-bold tabular-nums">{formatAssetPrice(liveLastPrice, symbol)}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                const riskAmt = Math.max(10, paperAccount.balance * 0.01);
                const qty = Number((riskAmt / Math.max(1e-8, liveLastPrice * 0.01)).toFixed(liveLastPrice > 100 ? 4 : 2));
                placePaperOrder({
                  symbol,
                  side: "buy",
                  orderType: "market",
                  qty,
                  marketPrice: liveLastPrice,
                  sl: roundAssetValue(liveLastPrice * 0.99, symbol),
                  tp: roundAssetValue(liveLastPrice * 1.02, symbol),
                  note: "1-Click Chart Buy",
                });
                addToast({
                  title: tx("صفقة شراء تجريبية", "Paper Buy Executed"),
                  description: `${symbol} @ ${formatAssetPrice(liveLastPrice, symbol)}`,
                  type: "success",
                  duration: 2500,
                });
              }}
              className="px-2.5 py-1 rounded-lg glass-trade-buy flex flex-col items-center leading-tight"
              title={tx("شراء فوري بالماركت", "One-Click Market Buy")}
            >
              <span className="text-[10px] font-sans opacity-90">{tx("شراء", "BUY")}</span>
              <span className="font-bold tabular-nums">{formatAssetPrice(liveLastPrice, symbol)}</span>
            </button>
            <button
              type="button"
              onClick={() => setQuickTradeVisible(false)}
              className="px-1.5 py-2 rounded-md text-muted hover:text-text hover:bg-white/5 transition-colors"
              title={tx("إخفاء أزرار الشراء/البيع السريعة", "Hide 1-Click Trade Bar")}
              aria-label={tx("إخفاء", "Hide 1-click trade")}
            >
              ✕
            </button>
          </div>
        )}

        {/* Y-Axis Hover Crosshair Quick-Action (+) Button */}
        {isFocusedPane && hoverAxis && (
          <div
            className="pointer-events-auto absolute z-20 flex items-center gap-1"
            style={{
              top: Math.max(12, hoverAxis.y - 11),
              ...(priceAxisPosition === "left"
                ? { left: canvasPalette.yAxisWidth + 2 }
                : { right: canvasPalette.yAxisWidth + 2 }),
            }}
          >
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setHoverMenuOpen((p) => !p);
              }}
              className="h-7 px-2 rounded bg-accent text-white font-mono text-xs font-bold shadow flex items-center gap-1 hover:bg-accent-hover transition-colors"
              title={tx(`إجراء سريع عند ${hoverAxis.price}`, `Quick action @ ${hoverAxis.price}`)}
            >
              <span>+</span>
              <span>{hoverAxis.price}</span>
            </button>
            {hoverMenuOpen && (
              <div
                className={`absolute top-6 w-48 rounded-xl glass-floating py-1 text-xs ${
                  priceAxisPosition === "left" ? "left-0" : "right-0"
                }`}
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  onClick={() => {
                    const lastClose = liveLastPrice ?? hoverAxis.price;
                    addAlert({
                      symbol,
                      condition: hoverAxis.price >= lastClose ? "priceAbove" : "priceBelow",
                      value: hoverAxis.price,
                      timeframe: interval,
                      active: true,
                    });
                    addToast({
                      title: tx("تمت إضافة التنبيه", "Alert Added"),
                      description: `${symbol} @ ${hoverAxis.price}`,
                      type: "success",
                      duration: 2500,
                    });
                    setHoverMenuOpen(false);
                  }}
                  className="w-full text-start px-3 py-1.5 hover:bg-surface-2 text-text"
                >
                  {tx(`تنبيه عند ${hoverAxis.price}`, `Alert @ ${hoverAxis.price}`)}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const lastClose = liveLastPrice ?? hoverAxis.price;
                    const side = hoverAxis.price <= lastClose ? "buy" : "sell";
                    const riskAmt = Math.max(10, paperAccount.balance * 0.01);
                    const qty = Number((riskAmt / Math.max(1e-8, hoverAxis.price * 0.01)).toFixed(hoverAxis.price > 100 ? 4 : 2));
                    placePaperOrder({
                      symbol,
                      side,
                      orderType: "limit",
                      qty,
                      marketPrice: lastClose,
                      limitPrice: hoverAxis.price,
                      sl: side === "buy" ? roundAssetValue(hoverAxis.price * 0.99, symbol) : roundAssetValue(hoverAxis.price * 1.01, symbol),
                      tp: side === "buy" ? roundAssetValue(hoverAxis.price * 1.02, symbol) : roundAssetValue(hoverAxis.price * 0.98, symbol),
                    });
                    setHoverMenuOpen(false);
                  }}
                  className="w-full text-start px-3 py-1.5 hover:bg-surface-2 text-up font-medium"
                >
                  {liveLastPrice && hoverAxis.price <= liveLastPrice
                    ? tx(`أمر شراء معلق @ ${hoverAxis.price}`, `Limit Buy @ ${hoverAxis.price}`)
                    : tx(`أمر بيع معلق @ ${hoverAxis.price}`, `Limit Sell @ ${hoverAxis.price}`)}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const lastTs = allKlinesRef.current[allKlinesRef.current.length - 1]?.openTime ?? Date.now();
                    addDrawing({
                      id: typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `draw-${Date.now()}`,
                      tool: "horizontal-line",
                      symbol,
                      points: [{ timestamp: lastTs, value: hoverAxis.price }],
                      color: "#7c3aed",
                      visible: true,
                      timeframe: interval,
                    });
                    setHoverMenuOpen(false);
                  }}
                  className="w-full text-start px-3 py-1.5 hover:bg-surface-2 text-text"
                >
                  {tx(`رسم خط أفقي @ ${hoverAxis.price}`, `Horizontal Line @ ${hoverAxis.price}`)}
                </button>
              </div>
            )}
          </div>
        )}

        {/* Y-Axis Countdown Timer directly beneath the live last-price label */}
        {isPrimary && countdownVisible && barCountdownText && (
          <div
            data-testid="yaxis-countdown"
            className={`pointer-events-none absolute z-20 px-1.5 py-0.5 rounded bg-surface-2/95 border border-border/80 text-[11px] font-mono tabular-nums text-accent shadow-sm ${priceAxisPosition === "left" ? "left-1" : "right-1"
              }`}
            style={{
              top:
                lastPricePixelY !== null
                  ? Math.max(6, Math.min(Math.max(40, candlePaneHeight - 24), Math.round(lastPricePixelY + 12)))
                  : 30,
            }}
            title={tx("الوقت المتبقي لإغلاق الشمعة", "Time left until candle close")}
          >
            {barCountdownText}
          </div>
        )}

        {/* Subtle Mobile Legend Pill (< md) -> opens clean bottom sheet */}
        {isFocusedPane && (activeIndicators.length > 0 || customScripts.length > 0) && (
          <>
            <button
              type="button"
              data-testid="mobile-legend-pill"
              onClick={() => setMobileLegendOpen(true)}
              style={{
                top: legendTopOffsetPx,
                backgroundColor: hexToRgbaAlpha(canvasPalette.bgSurface, 0.92),
              }}
              className={`md:hidden pointer-events-auto absolute start-2 z-20 flex items-center gap-1.5 px-2.5 py-1 rounded-full glass-chip text-[11px] font-mono tabular-nums text-text shadow-sm ${
                showQuickTradePill && !isNarrowPane
                  ? "max-w-[calc(100%-15rem)]"
                  : "max-w-[calc(100%-5rem)]"
              }`}
              aria-label={tx("عرض دليل المؤشرات", "Open indicators legend")}
            >
              <span className="w-2 h-2 rounded-full bg-accent shrink-0" />
              <span className="truncate">
                {activeIndicators
                  .slice(0, 2)
                  .map((i) => indicatorDefs.find((d) => d.id === i.defId)?.abbr ?? i.defId)
                  .concat(customScripts.slice(0, 1).map((s) => s.title))
                  .join(" · ")}
              </span>
              <span className="text-muted shrink-0">({activeIndicators.length + customScripts.length})</span>
              <ChevronDown className="w-3 h-3 text-muted shrink-0" />
            </button>

            <MobileBottomSheet
              open={mobileLegendOpen}
              onClose={() => setMobileLegendOpen(false)}
              title={`${tx("المؤشرات والسكربتات النشطة", "Active Indicators & Scripts")} (${activeIndicators.length + customScripts.length})`}
              testId="mobile-legend-sheet"
              dir={dir}
            >
              <div className="p-4 space-y-2 text-xs">
                {activeIndicators.map((inst, idx) => {
                  const def = indicatorDefs.find((d) => d.id === inst.defId);
                  const label = def ? getIndicatorName(def, locale) : inst.defId;
                  return (
                    <div
                      key={`mob-leg-ind-${inst.id}`}
                      className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border ${inst.visible
                          ? "border-border bg-surface-2 text-text"
                          : "border-border/50 bg-surface text-muted opacity-65"
                        }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        {inst.color && (
                          <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: inst.color }} />
                        )}
                        <span className="font-mono font-semibold truncate">{def?.abbr ?? label}</span>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => toggleIndicator(inst.id)}
                          className="min-w-10 min-h-10 rounded-lg border border-border bg-surface flex items-center justify-center text-muted hover:text-text"
                          aria-label={tx("إخفاء/إظهار", "Toggle visibility")}
                        >
                          {inst.visible ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (def) {
                              setSelectedCustomScriptId(null);
                              setSelectedIndicator(def);
                              setSelectedIndicatorInstanceId(inst.id);
                              setMobileLegendOpen(false);
                              setIndicatorsModalOpen(true);
                            }
                          }}
                          className="min-w-10 min-h-10 rounded-lg border border-border bg-surface flex items-center justify-center text-muted hover:text-accent"
                          aria-label={tx("إعدادات", "Settings")}
                        >
                          <Settings className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => reorderIndicator(idx, idx - 1)}
                          className="min-w-9 min-h-10 rounded-lg border border-border bg-surface flex items-center justify-center text-muted disabled:opacity-30"
                          aria-label={tx("تحريك للأعلى", "Move Up")}
                        >
                          <ChevronUp className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeIndicator(inst.id)}
                          className="min-w-10 min-h-10 rounded-lg border border-border bg-surface flex items-center justify-center text-down"
                          aria-label={tx("إزالة", "Remove")}
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
                {customScripts.map((scr) => {
                  const canEdit = !scr.isPrivateRuntime && Boolean(scr.source?.trim());
                  return (
                    <div
                      key={`mob-leg-scr-${scr.id}`}
                      className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border ${scr.visible
                          ? "border-accent/40 bg-surface-2 text-text"
                          : "border-border/50 bg-surface text-muted opacity-65"
                        }`}
                    >
                      <span className="font-mono font-semibold text-accent truncate">{scr.title}</span>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => toggleCustomScript(scr.id)}
                          className="min-w-10 min-h-10 rounded-lg border border-border bg-surface flex items-center justify-center text-muted"
                          aria-label={tx("إخفاء/إظهار السكربت", "Toggle script visibility")}
                        >
                          {scr.visible ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedIndicator(null);
                            setSelectedCustomScriptId(scr.id);
                            setMobileLegendOpen(false);
                            setIndicatorsModalOpen(true);
                          }}
                          className="min-w-10 min-h-10 rounded-lg border border-border bg-surface flex items-center justify-center text-muted"
                          aria-label={tx("إعدادات السكربت", "Script settings")}
                        >
                          <Settings className="w-4 h-4" />
                        </button>
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => {
                              setMobileLegendOpen(false);
                              openCustomScriptEditor(scr.id);
                            }}
                            className="min-w-10 min-h-10 rounded-lg border border-border bg-surface flex items-center justify-center text-muted"
                            aria-label={tx("تعديل الكود", "Edit source")}
                          >
                            <Code2 className="w-4 h-4" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => removeCustomScriptFromChart(scr.id)}
                          className="min-w-10 min-h-10 rounded-lg border border-border bg-surface flex items-center justify-center text-down"
                          aria-label={tx("إزالة السكربت", "Remove script")}
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </MobileBottomSheet>
          </>
        )}

        {/* Offset Long-Press Crosshair Overlay */}
        {offsetCrosshair && (
          <div
            data-testid="mobile-offset-crosshair"
            className="pointer-events-none absolute inset-0 z-30"
            aria-hidden="true"
          >
            <div
              className="absolute top-0 bottom-0 border-s border-dashed border-accent/85"
              style={{ left: offsetCrosshair.crossX }}
            />
            <div
              className="absolute start-0 end-0 border-t border-dashed border-accent/85"
              style={{ top: offsetCrosshair.crossY }}
            />
            <div
              className="absolute -translate-x-1/2 -translate-y-1/2 w-3 h-3 rounded-full border-2 border-accent bg-accent/25"
              style={{ left: offsetCrosshair.crossX, top: offsetCrosshair.crossY }}
            />
            {offsetCrosshair.price !== null && (
              <div
                className={`absolute -translate-y-1/2 px-1.5 py-0.5 rounded bg-accent text-white font-mono text-[10px] font-bold shadow ${priceAxisPosition === "left" ? "left-1" : "right-1"
                  }`}
                style={{ top: offsetCrosshair.crossY }}
              >
                {formatAssetPrice(offsetCrosshair.price, symbol)}
              </div>
            )}
            {offsetCrosshair.metrics && (
              <div
                dir="ltr"
                style={{ left: offsetCrosshair.cardLeft, top: offsetCrosshair.cardTop, width: 214 }}
                className="absolute rounded-xl border border-accent/45 glass-floating p-2.5 text-[11px] font-mono tabular-nums space-y-1"
              >
                <div className="flex items-center justify-between text-[10px] text-muted">
                  <span>
                    {isBlindReplay
                      ? "••••"
                      : new Date(offsetCrosshair.metrics.timestamp).toISOString().slice(0, 16).replace("T", " ")}
                  </span>
                  <span className={offsetCrosshair.metrics.isUp ? "text-up font-bold" : "text-down font-bold"}>
                    {offsetCrosshair.metrics.deltaPct >= 0 ? "+" : ""}
                    {offsetCrosshair.metrics.deltaPct.toFixed(2)}%
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-x-2 gap-y-0.5">
                  <span><span className="text-muted">O </span>{formatAssetPrice(offsetCrosshair.metrics.open, symbol)}</span>
                  <span><span className="text-muted">H </span>{formatAssetPrice(offsetCrosshair.metrics.high, symbol)}</span>
                  <span><span className="text-muted">L </span>{formatAssetPrice(offsetCrosshair.metrics.low, symbol)}</span>
                  <span><span className="text-muted">C </span>{formatAssetPrice(offsetCrosshair.metrics.close, symbol)}</span>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Tap-to-Inspect Candle Card (positioned away from finger) */}
        {tapInspectCard && !offsetCrosshair && (
          <div
            data-testid="mobile-candle-inspect-card"
            dir="ltr"
            style={{ left: tapInspectCard.left, top: tapInspectCard.top, width: 214 }}
            className="pointer-events-auto absolute z-30 rounded-xl glass-floating p-2.5 text-[11px] font-mono tabular-nums space-y-1"
          >
            <div className="flex items-center justify-between gap-2 border-b border-border/70 pb-1">
              <span className="text-[10px] text-muted truncate">
                {isBlindReplay
                  ? "••••"
                  : new Date(tapInspectCard.metrics.timestamp).toISOString().slice(0, 16).replace("T", " ")}
              </span>
              <button
                type="button"
                onClick={() => setTapInspectCard(null)}
                className="w-6 h-6 rounded flex items-center justify-center text-muted hover:text-text"
                aria-label={tx("إغلاق بطاقة الشمعة", "Close candle card")}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-x-2 gap-y-0.5">
              <span><span className="text-muted">O </span>{formatAssetPrice(tapInspectCard.metrics.open, symbol)}</span>
              <span><span className="text-muted">H </span>{formatAssetPrice(tapInspectCard.metrics.high, symbol)}</span>
              <span><span className="text-muted">L </span>{formatAssetPrice(tapInspectCard.metrics.low, symbol)}</span>
              <span><span className="text-muted">C </span>{formatAssetPrice(tapInspectCard.metrics.close, symbol)}</span>
            </div>
            <div className="flex items-center justify-between text-[10px] pt-0.5 border-t border-border/60">
              <span className={tapInspectCard.metrics.isUp ? "text-up font-semibold" : "text-down font-semibold"}>
                Δ {tapInspectCard.metrics.delta >= 0 ? "+" : "-"}
                {formatAssetPrice(Math.abs(tapInspectCard.metrics.delta), symbol)} (
                {tapInspectCard.metrics.deltaPct >= 0 ? "+" : ""}
                {tapInspectCard.metrics.deltaPct.toFixed(2)}%)
              </span>
            </div>
            <div className="flex items-center justify-between text-[10px] text-muted">
              <span>R: {formatAssetPrice(tapInspectCard.metrics.range, symbol)}</span>
              <span>V: {formatCompactVolume(tapInspectCard.metrics.volume)}</span>
            </div>
          </div>
        )}

        {/* Circular Canvas Magnifier Loupe while placing drawing points */}
        {loupeTouch && (() => {
          const lp = computeMagnifierLoupePosition(
            loupeTouch.x,
            loupeTouch.y,
            loupeTouch.containerW,
            loupeTouch.containerH,
            96
          );
          return (
            <div
              data-testid="mobile-magnifier-loupe"
              style={{ left: lp.left, top: lp.top, width: 96, height: 96 }}
              className="pointer-events-none absolute z-40 rounded-full border-2 border-accent bg-surface shadow-2xl overflow-hidden"
              aria-hidden="true"
            >
              <canvas ref={loupeCanvasRef} width={96} height={96} className="w-full h-full block" />
              <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                <div className="w-5 h-px bg-accent/90" />
                <div className="absolute h-5 w-px bg-accent/90" />
              </div>
            </div>
          );
        })()}

        {/* Mobile Sticky Drawing Pill: Angle-Lock + Undo · Cancel · Done */}
        {isFocusedPane &&
          (isMobileViewport || loupeTouch) &&
          ((selectedTool &&
            selectedTool !== "crosshair" &&
            selectedTool !== "magnet" &&
            selectedTool !== "eraser" &&
            selectedTool !== "spotlight") ||
            (activeToolScript && activeToolPoints.length > 0)) && (
            <div
              data-testid="mobile-drawing-pill"
              className="pointer-events-auto absolute bottom-3 left-1/2 -translate-x-1/2 z-30 flex items-center gap-1 px-2 py-1 rounded-full border border-accent/45 glass-floating text-xs"
            >
              <button
                type="button"
                onClick={() => setMobileAngleLock(!mobileAngleLock)}
                aria-pressed={mobileAngleLock}
                className={`min-h-10 px-2.5 rounded-full border flex items-center gap-1 font-mono font-semibold transition-colors ${mobileAngleLock
                    ? "border-accent bg-accent text-white"
                    : "border-border bg-surface-2 text-muted"
                  }`}
                title={tx("قفل الزاوية 45°", "Angle Lock 45°")}
              >
                <Compass className="w-3.5 h-3.5" />
                <span>45°</span>
              </button>
              <button
                type="button"
                onClick={undo}
                className="min-h-10 px-2.5 rounded-full border border-border bg-surface-2 text-text flex items-center gap-1"
              >
                <Undo2 className="w-3.5 h-3.5" />
                <span>{tx("تراجع", "Undo")}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (activeDrawIdRef.current && chartRef.current) {
                    removeDraftOverlay(chartRef.current, activeDrawIdRef.current);
                    activeDrawIdRef.current = null;
                  } else if (chartRef.current) {
                    removeDraftOverlay(chartRef.current, null);
                  }
                  setMagnetSnapDot(null);
                  setMobileAngleLock(false);
                  setSelectedTool(null);
                  setActiveScriptToolId(null, null);
                }}
                className="min-h-10 px-2.5 rounded-full border border-border bg-surface-2 text-down flex items-center gap-1"
              >
                <X className="w-3.5 h-3.5" />
                <span>{tx("إلغاء", "Cancel")}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (activeDrawIdRef.current && chartRef.current) {
                    removeDraftOverlay(chartRef.current, activeDrawIdRef.current);
                    activeDrawIdRef.current = null;
                  } else if (chartRef.current) {
                    removeDraftOverlay(chartRef.current, null);
                  }
                  setMagnetSnapDot(null);
                  setMobileAngleLock(false);
                  setSelectedTool(null);
                  setActiveScriptToolId(null, null);
                }}
                className="min-h-10 px-3 rounded-full bg-accent text-white font-semibold flex items-center gap-1"
              >
                <Check className="w-3.5 h-3.5" />
                <span>{tx("تم", "Done")}</span>
              </button>
            </div>
          )}

        {/* Inline Hover Controls on Indicator/Script Legend Rows (always opposite 1-Click Buy/Sell pill) */}
        {isFocusedPane && (activeIndicators.length > 0 || customScripts.length > 0) && (
          <div
            data-testid="chart-legend-rows"
            className="pointer-events-auto absolute z-[25] hidden md:flex flex-col gap-1 max-h-[calc(100%-2.75rem)]"
            style={{
              top: legendTopOffsetPx,
              left: priceAxisPosition === "left" ? canvasPalette.yAxisWidth + 8 : 8,
              maxWidth: desktopLegendMaxWidthPx,
            }}
            dir={dir}
          >
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => setLegendCollapsed((p) => !p)}
                style={{ backgroundColor: hexToRgbaAlpha(canvasPalette.bgSurface, 0.92) }}
                className="px-2 py-0.5 rounded-md glass-chip text-[10px] font-mono text-muted hover:text-text flex items-center gap-1 shadow-sm"
                aria-label={legendCollapsed ? tx("توسيع دليل المؤشرات", "Expand legend rows") : tx("طي دليل المؤشرات", "Collapse legend rows")}
              >
                <span>{tx("المؤشرات", "Indicators")} ({activeIndicators.length + customScripts.length})</span>
                {legendCollapsed ? <ChevronDown className="w-3 h-3" /> : <ChevronUp className="w-3 h-3" />}
              </button>
            </div>
            {!legendCollapsed && (
              <div className="flex flex-col gap-0.5 min-h-0 max-h-[260px] overflow-y-auto overscroll-contain pe-0.5">
                {activeIndicators.map((inst, idx) => {
                  const def = indicatorDefs.find((d) => d.id === inst.defId);
                  const label = def ? getIndicatorName(def, locale) : inst.defId;
                  return (
                    <div
                      key={`leg-ind-${inst.id}`}
                      draggable
                      onDragStart={() => setLegendDragIdx(idx)}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={() => {
                        if (legendDragIdx !== null && legendDragIdx !== idx) {
                          reorderIndicator(legendDragIdx, idx);
                        }
                        setLegendDragIdx(null);
                      }}
                      onDragEnd={() => setLegendDragIdx(null)}
                      style={{ backgroundColor: hexToRgbaAlpha(canvasPalette.bgSurface, 0.92) }}
                      className={`group flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] shrink-0 transition-colors ${inst.visible
                          ? "glass-chip text-text"
                          : "glass-surface text-muted opacity-55"
                        }`}
                    >
                      {inst.color && (
                        <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: inst.color }} />
                      )}
                      <span className={`font-mono truncate max-w-[130px] ${inst.visible ? "" : "line-through"}`}>{def?.abbr ?? label}</span>
                      <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity ms-1">
                        <button
                          type="button"
                          onClick={() => toggleIndicator(inst.id)}
                          className="p-0.5 text-muted hover:text-text"
                          aria-label={tx("إخفاء/إظهار", "Toggle visibility")}
                        >
                          {inst.visible ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (def) {
                              setSelectedCustomScriptId(null);
                              setSelectedIndicator(def);
                              setSelectedIndicatorInstanceId(inst.id);
                              setIndicatorsModalOpen(true);
                            }
                          }}
                          className="p-0.5 text-muted hover:text-accent"
                          aria-label={tx("إعدادات", "Settings")}
                        >
                          <Settings className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => reorderIndicator(idx, idx - 1)}
                          className="p-0.5 text-muted hover:text-accent disabled:opacity-30"
                          aria-label={tx("تحريك للأعلى", "Move Up")}
                        >
                          <ChevronUp className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === activeIndicators.length - 1}
                          onClick={() => reorderIndicator(idx, idx + 1)}
                          className="p-0.5 text-muted hover:text-accent disabled:opacity-30"
                          aria-label={tx("تحريك للأسفل", "Move Down")}
                        >
                          <ChevronDown className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeIndicator(inst.id)}
                          className="p-0.5 text-muted hover:text-down"
                          aria-label={tx("إزالة", "Remove")}
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  );
                })}
                {customScripts.map((scr, idx) => {
                  const canEdit = !scr.isPrivateRuntime && Boolean(scr.source?.trim());
                  return (
                    <div
                      key={`leg-scr-${scr.id}`}
                      style={{ backgroundColor: hexToRgbaAlpha(canvasPalette.bgSurface, 0.92) }}
                      className={`group flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] shrink-0 transition-colors ${scr.visible
                          ? "glass-chip-active"
                          : "glass-surface text-muted opacity-55"
                        }`}
                    >
                      <span className={`font-mono truncate max-w-[130px] ${scr.visible ? "text-accent" : "text-muted line-through"}`}>{scr.title}</span>
                      <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity ms-1">
                        <button
                          type="button"
                          onClick={() => toggleCustomScript(scr.id)}
                          className="p-0.5 text-muted hover:text-text"
                          aria-label={tx("إخفاء/إظهار السكربت", "Toggle script visibility")}
                        >
                          {scr.visible ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedIndicator(null);
                            setSelectedCustomScriptId(scr.id);
                            setIndicatorsModalOpen(true);
                          }}
                          className="p-0.5 text-muted hover:text-accent"
                          aria-label={tx("إعدادات السكربت", "Script settings")}
                        >
                          <Settings className="w-3 h-3" />
                        </button>
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => openCustomScriptEditor(scr.id)}
                            className="p-0.5 text-muted hover:text-accent"
                            aria-label={tx("تعديل الكود", "Edit source")}
                          >
                            <Code2 className="w-3 h-3" />
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => reorderCustomScripts(idx, idx - 1)}
                          className="p-0.5 text-muted hover:text-accent disabled:opacity-30"
                          aria-label={tx("تحريك السكربت للأعلى", "Move script up")}
                        >
                          <ChevronUp className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === customScripts.length - 1}
                          onClick={() => reorderCustomScripts(idx, idx + 1)}
                          className="p-0.5 text-muted hover:text-accent disabled:opacity-30"
                          aria-label={tx("تحريك السكربت للأسفل", "Move script down")}
                        >
                          <ChevronDown className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeCustomScriptFromChart(scr.id)}
                          className="p-0.5 text-muted hover:text-down"
                          aria-label={tx("إزالة السكربت", "Remove script")}
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Sub-Pane Header Hover Controls (Collapse/Expand, Maximize/Restore, Move Up/Down, Gear, {}, Eye, Remove) */}
        {isFocusedPane && (
          <>
            {activeIndicators
              .filter((i) => i.panel === "separate" && i.visible)
              .map((inst, sIdx) => {
                const pId = `pane_${inst.id}`;
                const def = indicatorDefs.find((d) => d.id === inst.defId);
                const isCollapsed = Boolean(collapsedPanes[pId]);
                const isMax = maximizedPaneId === pId;
                const topY = subPaneOffsets[pId] ?? candlePaneHeight + 6 + sIdx * 96;
                const fullIdx = activeIndicators.findIndex((x) => x.id === inst.id);
                return (
                  <div
                    key={`subhdr-${inst.id}`}
                    data-testid={`subpane-header-${inst.id}`}
                    style={{ top: Math.max(8, topY) }}
                    className="group pointer-events-auto absolute start-2 z-20 flex items-center gap-1 px-2 py-0.5 rounded bg-surface/90 border border-border/70 text-[11px] shadow-sm"
                  >
                    <span className="font-mono font-semibold text-text">{def?.abbr ?? inst.defId}</span>
                    <div className="flex items-center gap-0.5 opacity-60 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                      <button
                        type="button"
                        onClick={() => toggleIndicator(inst.id)}
                        className="p-0.5 text-muted hover:text-text"
                        aria-label={tx("إخفاء اللوحة", "Hide sub-pane")}
                      >
                        <Eye className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (def) {
                            setSelectedCustomScriptId(null);
                            setSelectedIndicator(def);
                            setSelectedIndicatorInstanceId(inst.id);
                            setIndicatorsModalOpen(true);
                          }
                        }}
                        className="p-0.5 text-muted hover:text-accent"
                        aria-label={tx("إعدادات اللوحة", "Sub-pane settings")}
                      >
                        <Settings className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const next = !isCollapsed;
                          setCollapsedPanes((prev) => ({ ...prev, [pId]: next }));
                          chartRef.current?.setPaneOptions?.({ id: pId, state: next ? "minimize" : "normal" });
                        }}
                        className="p-0.5 text-muted hover:text-accent"
                        title={isCollapsed ? tx("توسيع اللوحة", "Expand pane") : tx("طي اللوحة", "Collapse pane")}
                        aria-label={isCollapsed ? tx("توسيع اللوحة", "Expand pane") : tx("طي اللوحة", "Collapse pane")}
                      >
                        {isCollapsed ? <ChevronDown className="w-3 h-3" /> : <ChevronUp className="w-3 h-3" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const nextMax = isMax ? null : pId;
                          setMaximizedPaneId(nextMax);
                          chartRef.current?.setPaneOptions?.({ id: pId, state: nextMax ? "maximize" : "normal" });
                        }}
                        className="p-0.5 text-muted hover:text-accent"
                        title={isMax ? tx("استعادة اللوحة", "Restore pane") : tx("تكبير اللوحة", "Maximize pane")}
                        aria-label={isMax ? tx("استعادة اللوحة", "Restore pane") : tx("تكبير اللوحة", "Maximize pane")}
                      >
                        {isMax ? <Minimize2 className="w-3 h-3" /> : <Maximize2 className="w-3 h-3" />}
                      </button>
                      <button
                        type="button"
                        disabled={fullIdx <= 0}
                        onClick={() => {
                          if (fullIdx > 0) reorderIndicator(fullIdx, fullIdx - 1);
                        }}
                        className="p-0.5 text-muted hover:text-accent disabled:opacity-30"
                        aria-label={tx("تحريك اللوحة للأعلى", "Move pane up")}
                      >
                        <ChevronUp className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        disabled={fullIdx < 0 || fullIdx >= activeIndicators.length - 1}
                        onClick={() => {
                          if (fullIdx >= 0 && fullIdx < activeIndicators.length - 1) {
                            reorderIndicator(fullIdx, fullIdx + 1);
                          }
                        }}
                        className="p-0.5 text-muted hover:text-accent disabled:opacity-30"
                        aria-label={tx("تحريك اللوحة للأسفل", "Move pane down")}
                      >
                        <ChevronDown className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => removeIndicator(inst.id)}
                        className="p-0.5 text-muted hover:text-down"
                        aria-label={tx("حذف اللوحة", "Remove sub-pane")}
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                );
              })}
            {customScripts
              .filter((s) => !s.overlay && s.scriptKind !== "tool" && s.visible)
              .map((scr, sIdx) => {
                const pId = `pane_scr_${scr.id}`;
                const isCollapsed = Boolean(collapsedPanes[pId]);
                const isMax = maximizedPaneId === pId;
                const canEdit = !scr.isPrivateRuntime && Boolean(scr.source?.trim());
                const topY = subPaneOffsets[pId] ?? candlePaneHeight + 6 + (sIdx + 1) * 96;
                const fullIdx = customScripts.findIndex((x) => x.id === scr.id);
                return (
                  <div
                    key={`subhdr-scr-${scr.id}`}
                    data-testid={`subpane-header-scr-${scr.id}`}
                    style={{ top: Math.max(8, topY) }}
                    className="group pointer-events-auto absolute start-2 z-20 flex items-center gap-1 px-2 py-0.5 rounded bg-surface/90 border border-accent/40 text-[11px] shadow-sm"
                  >
                    <span className="font-mono font-semibold text-accent">{scr.title}</span>
                    <div className="flex items-center gap-0.5 opacity-60 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                      <button
                        type="button"
                        onClick={() => toggleCustomScript(scr.id)}
                        className="p-0.5 text-muted hover:text-text"
                        aria-label={tx("إخفاء لوحة السكربت", "Hide script sub-pane")}
                      >
                        <Eye className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedIndicator(null);
                          setSelectedCustomScriptId(scr.id);
                          setIndicatorsModalOpen(true);
                        }}
                        className="p-0.5 text-muted hover:text-accent"
                        aria-label={tx("إعدادات السكربت", "Script settings")}
                      >
                        <Settings className="w-3 h-3" />
                      </button>
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => openCustomScriptEditor(scr.id)}
                          className="p-0.5 text-muted hover:text-accent"
                          aria-label={tx("تعديل كود السكربت", "Edit script source")}
                        >
                          <Code2 className="w-3 h-3" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          const next = !isCollapsed;
                          setCollapsedPanes((prev) => ({ ...prev, [pId]: next }));
                          chartRef.current?.setPaneOptions?.({ id: pId, state: next ? "minimize" : "normal" });
                        }}
                        className="p-0.5 text-muted hover:text-accent"
                        aria-label={isCollapsed ? tx("توسيع اللوحة", "Expand pane") : tx("طي اللوحة", "Collapse pane")}
                      >
                        {isCollapsed ? <ChevronDown className="w-3 h-3" /> : <ChevronUp className="w-3 h-3" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const nextMax = isMax ? null : pId;
                          setMaximizedPaneId(nextMax);
                          chartRef.current?.setPaneOptions?.({ id: pId, state: nextMax ? "maximize" : "normal" });
                        }}
                        className="p-0.5 text-muted hover:text-accent"
                        aria-label={isMax ? tx("استعادة اللوحة", "Restore pane") : tx("تكبير اللوحة", "Maximize pane")}
                      >
                        {isMax ? <Minimize2 className="w-3 h-3" /> : <Maximize2 className="w-3 h-3" />}
                      </button>
                      <button
                        type="button"
                        disabled={fullIdx <= 0}
                        onClick={() => {
                          if (fullIdx > 0) reorderCustomScripts(fullIdx, fullIdx - 1);
                        }}
                        className="p-0.5 text-muted hover:text-accent disabled:opacity-30"
                        aria-label={tx("تحريك للأعلى", "Move Up")}
                      >
                        <ChevronUp className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        disabled={fullIdx < 0 || fullIdx >= customScripts.length - 1}
                        onClick={() => {
                          if (fullIdx >= 0 && fullIdx < customScripts.length - 1) {
                            reorderCustomScripts(fullIdx, fullIdx + 1);
                          }
                        }}
                        className="p-0.5 text-muted hover:text-accent disabled:opacity-30"
                        aria-label={tx("تحريك للأسفل", "Move Down")}
                      >
                        <ChevronDown className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => removeCustomScriptFromChart(scr.id)}
                        className="p-0.5 text-muted hover:text-down"
                        aria-label={tx("حذف السكربت", "Remove script")}
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                );
              })}
          </>
        )}

        {/* Drag-from-Position SL / TP Bracket Handles & Inline [BE] / [Rev] / [×] Pills (Zero backdrop-filter over canvas) */}
        {isMatchingPrimary &&
          paperOrders
            .filter((o) => o.symbol === symbol && (o.status === "open" || o.status === "pending"))
            .map((ord) => {
              const ep = ord.status === "pending" ? ord.limitPrice ?? ord.entryPrice : ord.entryPrice;
              const yPx = orderEntryPixels[ord.id];
              if (typeof yPx !== "number" || !Number.isFinite(yPx)) return null;
              const missingSl = !ord.sl || ord.sl <= 0;
              const missingTp = !ord.tp || ord.tp <= 0;
              const liveMarkPrice =
                (latestBarSnap && Number.isFinite(latestBarSnap.close) && latestBarSnap.close > 0
                  ? latestBarSnap.close
                  : undefined) ??
                (allKlinesRef.current.length > 0
                  ? allKlinesRef.current[allKlinesRef.current.length - 1]?.close
                  : undefined) ??
                ep;
              const beCheck = canMoveToBreakEven(ord, liveMarkPrice);

              const startBracketSession = (
                kind: "sl" | "tp",
                clientY: number,
                mode: "pointer" | "mouse",
                captureEl?: HTMLElement | null,
                pointerId?: number
              ) => {
                if (activeBracketDragRef.current) return;
                const stage = stageRef.current;
                if (!stage) return;
                const rect = stage.getBoundingClientRect();
                const paneMaxY = Math.max(40, candlePaneHeight - 8);
                const computeFromClientY = (cy: number) => {
                  const relY = Math.max(8, Math.min(paneMaxY, cy - rect.top));
                  let targetPrice = ep;
                  try {
                    const conv = chartRef.current?.convertFromPixel?.(
                      [{ x: rect.width / 2, y: relY }],
                      { paneId: "candle_pane" }
                    );
                    const pt = Array.isArray(conv) ? conv[0] : conv;
                    if (typeof pt?.value === "number" && Number.isFinite(pt.value)) {
                      targetPrice = roundAssetValue(pt.value, symbol);
                    }
                  } catch {
                    // ignore
                  }
                  const preview = computeBracketDragPreview({
                    side: ord.side,
                    kind,
                    entryPrice: ep,
                    targetPrice,
                    qty: ord.qty,
                    existingSl: ord.sl,
                  });
                  return { relY, targetPrice, preview };
                };

                const initial = computeFromClientY(clientY);
                if (mode === "pointer" && captureEl && typeof pointerId === "number") {
                  try {
                    captureEl.setPointerCapture?.(pointerId);
                  } catch {
                    // ignore in jsdom
                  }
                }
                setBracketDrag({
                  orderId: ord.id,
                  kind,
                  entryPrice: ep,
                  side: ord.side,
                  qty: ord.qty,
                  existingSl: ord.sl,
                  pointerId,
                  currentY: initial.relY,
                  targetPrice: initial.targetPrice,
                  preview: initial.preview,
                });

                const cleanup = () => {
                  if (mode === "pointer") {
                    window.removeEventListener("pointermove", onPointerMove);
                    window.removeEventListener("pointerup", onPointerUp);
                    window.removeEventListener("pointercancel", onCancel);
                    if (captureEl && typeof pointerId === "number") {
                      try {
                        captureEl.releasePointerCapture?.(pointerId);
                      } catch {
                        // ignore
                      }
                    }
                  } else {
                    window.removeEventListener("mousemove", onMouseMove);
                    window.removeEventListener("mouseup", onMouseUp);
                  }
                  window.removeEventListener("keydown", onKeyDown);
                  activeBracketDragRef.current = null;
                };

                const commitAtY = (cy: number) => {
                  const { targetPrice: finalPrice, preview } = computeFromClientY(cy);
                  cleanup();
                  setBracketDrag(null);
                  if (finalPrice === ep) return;
                  if (preview.valid && finalPrice > 0) {
                    updatePaperOrder(ord.id, kind === "sl" ? { sl: finalPrice } : { tp: finalPrice });
                    addToast({
                      title:
                        kind === "sl"
                          ? tx("تم تحديد وقف الخسارة", "Stop Loss Created")
                          : tx("تم تحديد جني الأرباح", "Take Profit Created"),
                      description: `${symbol} @ ${formatAssetPrice(finalPrice, symbol)}`,
                      type: "success",
                      duration: 2400,
                    });
                  } else {
                    addToast({
                      title:
                        kind === "sl"
                          ? tx("تم رفض موضع الوقف", "Invalid Stop Loss")
                          : tx("تم رفض موضع الهدف", "Invalid Take Profit"),
                      description: tx(
                        preview.reasonAr ?? "السعر في الاتجاه غير الصحيح",
                        preview.reasonEn ?? "Price is on the wrong side of entry"
                      ),
                      type: "warning",
                      duration: 2800,
                    });
                  }
                };

                const onCancel = () => {
                  cleanup();
                  setBracketDrag(null);
                };

                const onKeyDown = (ev: KeyboardEvent) => {
                  if (ev.key === "Escape") {
                    ev.preventDefault();
                    onCancel();
                  }
                };

                const updateAtY = (cy: number) => {
                  const next = computeFromClientY(cy);
                  setBracketDrag({
                    orderId: ord.id,
                    kind,
                    entryPrice: ep,
                    side: ord.side,
                    qty: ord.qty,
                    existingSl: ord.sl,
                    pointerId,
                    currentY: next.relY,
                    targetPrice: next.targetPrice,
                    preview: next.preview,
                  });
                };

                const onPointerMove = (ev: PointerEvent) => {
                  if (typeof pointerId === "number" && ev.pointerId !== pointerId) return;
                  ev.stopPropagation();
                  updateAtY(ev.clientY);
                };
                const onPointerUp = (ev: PointerEvent) => {
                  if (typeof pointerId === "number" && ev.pointerId !== pointerId) return;
                  ev.stopPropagation();
                  commitAtY(ev.clientY);
                };
                const onMouseMove = (ev: MouseEvent) => {
                  ev.stopPropagation();
                  updateAtY(ev.clientY);
                };
                const onMouseUp = (ev: MouseEvent) => {
                  ev.stopPropagation();
                  commitAtY(ev.clientY);
                };

                activeBracketDragRef.current = { cleanup };
                if (mode === "pointer") {
                  window.addEventListener("pointermove", onPointerMove);
                  window.addEventListener("pointerup", onPointerUp);
                  window.addEventListener("pointercancel", onCancel);
                } else {
                  window.addEventListener("mousemove", onMouseMove);
                  window.addEventListener("mouseup", onMouseUp);
                }
                window.addEventListener("keydown", onKeyDown);
              };

              const handlePointerDown = (kind: "sl" | "tp", e: React.PointerEvent<HTMLButtonElement>) => {
                if (e.button !== 0 && e.pointerType === "mouse") return;
                e.preventDefault();
                e.stopPropagation();
                startBracketSession(kind, e.clientY, "pointer", e.currentTarget, e.pointerId);
              };

              const handleMouseDown = (kind: "sl" | "tp", e: React.MouseEvent<HTMLButtonElement>) => {
                e.preventDefault();
                e.stopPropagation();
                startBracketSession(kind, e.clientY, "mouse");
              };

              const handleMoveToBe = (e: React.MouseEvent) => {
                e.preventDefault();
                e.stopPropagation();
                if (!beCheck.enabled) return;
                updatePaperOrder(ord.id, { sl: ord.entryPrice });
                addToast({
                  title: tx("تم نقل الوقف لنقطة الدخول", "Moved SL to Break-Even"),
                  description: `${symbol} @ ${formatAssetPrice(ord.entryPrice, symbol)}`,
                  type: "success",
                  duration: 2200,
                });
              };

              const handleReverse = (e: React.MouseEvent) => {
                e.preventDefault();
                e.stopPropagation();
                if (!Number.isFinite(liveMarkPrice) || liveMarkPrice <= 0) return;
                reversePaperOrder(ord.id, liveMarkPrice);
                addToast({
                  title: tx("تم عكس الصفقة", "Position Reversed"),
                  description: `${symbol} @ ${formatAssetPrice(liveMarkPrice, symbol)}`,
                  type: "info",
                  duration: 2200,
                });
              };

              const handleCloseOrCancel = (e: React.MouseEvent) => {
                e.preventDefault();
                e.stopPropagation();
                if (ord.status === "open") {
                  if (!Number.isFinite(liveMarkPrice) || liveMarkPrice <= 0) return;
                  closePaperOrder(ord.id, liveMarkPrice);
                  addToast({
                    title: tx("تم إغلاق الصفقة", "Position Closed"),
                    description: `${symbol} @ ${formatAssetPrice(liveMarkPrice, symbol)}`,
                    type: "info",
                    duration: 2200,
                  });
                } else {
                  cancelPaperOrder(ord.id);
                  addToast({
                    title: tx("تم إلغاء الأمر المعلق", "Order Cancelled"),
                    description: symbol,
                    type: "info",
                    duration: 2200,
                  });
                }
              };

              return (
                <div
                  key={`bkt-${ord.id}`}
                  data-testid="position-bracket-handles"
                  style={{
                    top: Math.max(8, Math.min(Math.max(40, candlePaneHeight - 28), Math.round(yPx - 12))),
                    ...(priceAxisPosition === "left"
                      ? { left: canvasPalette.yAxisWidth + 8 }
                      : { right: canvasPalette.yAxisWidth + 8 }),
                  }}
                  className="pointer-events-auto absolute z-20 flex items-center gap-1 rounded bg-surface border border-border px-1 py-0.5 shadow-md"
                >
                  {missingTp && (
                    <button
                      type="button"
                      onPointerDown={(e) => handlePointerDown("tp", e)}
                      onMouseDown={(e) => handleMouseDown("tp", e)}
                      className="px-1.5 py-0.5 rounded bg-blue-600 text-white font-mono text-[10px] font-bold cursor-ns-resize hover:bg-blue-500 touch-none"
                      title={tx("اسحب لإنشاء هدف TP", "Drag from position to set TP")}
                      aria-label={tx("سحب لإنشاء هدف TP", "Drag to create TP")}
                    >
                      +TP
                    </button>
                  )}
                  {missingSl && (
                    <button
                      type="button"
                      onPointerDown={(e) => handlePointerDown("sl", e)}
                      onMouseDown={(e) => handleMouseDown("sl", e)}
                      className="px-1.5 py-0.5 rounded bg-down text-white font-mono text-[10px] font-bold cursor-ns-resize hover:opacity-90 touch-none"
                      title={tx("اسحب لإنشاء وقف خسارة SL", "Drag from position to set SL")}
                      aria-label={tx("سحب لإنشاء وقف خسارة SL", "Drag to create SL")}
                    >
                      +SL
                    </button>
                  )}
                  {ord.status === "open" && (
                    <>
                      <button
                        type="button"
                        data-testid={`order-pill-be-${ord.id}`}
                        disabled={!beCheck.enabled}
                        onClick={handleMoveToBe}
                        onPointerDown={(e) => e.stopPropagation()}
                        onMouseDown={(e) => e.stopPropagation()}
                        className="px-1.5 py-0.5 rounded border border-border bg-surface-2 font-mono text-[10px] font-bold text-text hover:border-accent disabled:opacity-40 disabled:cursor-not-allowed"
                        title={
                          beCheck.enabled
                            ? tx("نقل الوقف لنقطة الدخول", "Move SL to Break-Even")
                            : tx(beCheck.reasonAr ?? "غير متاح", beCheck.reasonEn ?? "Unavailable")
                        }
                        aria-label={tx("نقل الوقف لنقطة الدخول", "Move SL to Break-Even")}
                      >
                        BE
                      </button>
                      <button
                        type="button"
                        data-testid={`order-pill-rev-${ord.id}`}
                        onClick={handleReverse}
                        onPointerDown={(e) => e.stopPropagation()}
                        onMouseDown={(e) => e.stopPropagation()}
                        className="px-1.5 py-0.5 rounded border border-accent/50 bg-accent/15 font-mono text-[10px] font-bold text-accent hover:bg-accent hover:text-white"
                        title={tx("عكس الصفقة فوراً", "Reverse position")}
                        aria-label={tx("عكس الصفقة", "Reverse position")}
                      >
                        Rev
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    data-testid={`order-pill-close-${ord.id}`}
                    onClick={handleCloseOrCancel}
                    onPointerDown={(e) => e.stopPropagation()}
                    onMouseDown={(e) => e.stopPropagation()}
                    className="px-1.5 py-0.5 rounded bg-down/15 border border-down/50 font-mono text-[10px] font-bold text-down hover:bg-down hover:text-white"
                    title={ord.status === "open" ? tx("إغلاق الصفقة", "Close position") : tx("إلغاء الأمر", "Cancel order")}
                    aria-label={ord.status === "open" ? tx("إغلاق الصفقة", "Close position") : tx("إلغاء الأمر", "Cancel order")}
                  >
                    ×
                  </button>
                </div>
              );
            })}
        {bracketDrag && (
          <div
            data-testid="bracket-drag-preview"
            className={`pointer-events-none absolute inset-x-0 z-30 border-t-2 border-dashed ${
              !bracketDrag.preview.valid
                ? "border-amber-500"
                : bracketDrag.kind === "tp"
                ? "border-blue-500"
                : "border-down"
            }`}
            style={{ top: bracketDrag.currentY }}
            aria-hidden="true"
          >
            <span
              dir="ltr"
              className={`absolute end-20 -top-6 px-2 py-0.5 rounded text-[11px] font-mono font-bold text-white shadow tabular-nums whitespace-nowrap ${
                !bracketDrag.preview.valid
                  ? "bg-amber-600"
                  : bracketDrag.kind === "tp"
                  ? "bg-blue-600"
                  : "bg-down"
              }`}
            >
              {!bracketDrag.preview.valid
                ? `⚠ ${tx(bracketDrag.preview.reasonAr ?? "موضع غير صالح", bracketDrag.preview.reasonEn ?? "Invalid price")}`
                : `${bracketDrag.kind.toUpperCase()} @ ${formatAssetPrice(bracketDrag.targetPrice, symbol)} · ${
                    bracketDrag.preview.projectedPnlDollars >= 0 ? "+" : "-"
                  }$${Math.abs(bracketDrag.preview.projectedPnlDollars).toFixed(2)} (${
                    bracketDrag.preview.projectedPnlPct >= 0 ? "+" : ""
                  }${bracketDrag.preview.projectedPnlPct.toFixed(2)}%)${
                    bracketDrag.preview.projectedR !== null
                      ? ` · ${bracketDrag.preview.projectedR >= 0 ? "+" : ""}${bracketDrag.preview.projectedR.toFixed(2)}R`
                      : ""
                  }`}
            </span>
          </div>
        )}

        {/* X-Axis Stacked Economic Calendar Event Pins (non-colliding clusters + hover-only tooltip above X-axis) */}
        {isPrimary && macroEventsVisible && clusteredMacroPins.length > 0 && (
          <div className="pointer-events-none absolute inset-x-0 bottom-[28px] z-20 h-7 overflow-visible">
            {clusteredMacroPins.map((cluster) => {
              const lead = cluster.events[0];
              const isCluster = cluster.events.length > 1;
              const isActive = activeMacroClusterId === cluster.id;
              return (
                <button
                  key={cluster.id}
                  type="button"
                  onMouseEnter={() => setHoveredMacroId(cluster.id)}
                  onMouseLeave={() => setHoveredMacroId((cur) => (cur === cluster.id ? null : cur))}
                  onFocus={() => setHoveredMacroId(cluster.id)}
                  onBlur={() => setHoveredMacroId((cur) => (cur === cluster.id ? null : cur))}
                  onClick={(e) => {
                    e.stopPropagation();
                    setPinnedMacroId((cur) => (cur === cluster.id ? null : cluster.id));
                  }}
                  style={{ left: Math.max(12, cluster.x - 12) }}
                  className={`pointer-events-auto absolute top-0.5 w-6 h-6 rounded-full border text-[10px] font-mono tabular-nums font-bold flex items-center justify-center shadow transition-transform hover:scale-110 ${cluster.highestImpact === "high"
                      ? "bg-amber-500/95 border-amber-200 text-black"
                      : "bg-blue-500/95 border-blue-200 text-white"
                    } ${isCluster ? "ring-2 ring-surface" : ""} ${isActive ? "scale-110 ring-2 ring-accent" : ""}`}
                  aria-label={
                    isCluster
                      ? `${cluster.events.length} ${tx("أحداث اقتصادية", "economic events")}`
                      : tx(lead.titleAr, lead.titleEn)
                  }
                >
                  <span>{lead.code.slice(0, 2)}</span>
                  {isCluster && (
                    <span className="absolute -top-1.5 -end-1.5 min-w-[15px] h-[15px] px-1 rounded-full bg-accent text-white text-[9px] font-mono tabular-nums leading-none flex items-center justify-center border border-surface">
                      {cluster.events.length}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}

        {activeMacroCluster && (
          <div
            className="pointer-events-auto absolute bottom-[62px] z-30 w-72 max-w-[calc(100%-1.5rem)] rounded-xl glass-floating p-2.5 text-xs space-y-2"
            style={{
              left: `clamp(12px, ${Math.round(activeMacroCluster.x - 144)}px, calc(100% - 300px))`,
            }}
            onMouseEnter={() => setHoveredMacroId(activeMacroCluster.id)}
            onMouseLeave={() => setHoveredMacroId((cur) => (cur === activeMacroCluster.id ? null : cur))}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-border/70 pb-1">
              <span className="font-mono font-bold text-amber-400">
                {activeMacroCluster.events.length > 1
                  ? tx(`${activeMacroCluster.events.length} أحداث اقتصادية`, `${activeMacroCluster.events.length} Economic Events`)
                  : `${activeMacroCluster.events[0].country} · ${activeMacroCluster.events[0].code}`}
              </span>
              {pinnedMacroId === activeMacroCluster.id && (
                <button
                  type="button"
                  onClick={() => {
                    setPinnedMacroId(null);
                    setHoveredMacroId(null);
                  }}
                  className="text-muted hover:text-text"
                  aria-label={tx("إغلاق", "Close")}
                >
                  ✕
                </button>
              )}
            </div>
            <div className="space-y-2 max-h-44 overflow-y-auto">
              {activeMacroCluster.events.map((ev) => (
                <div key={ev.id} className="space-y-0.5 pb-1.5 last:pb-0 border-b last:border-b-0 border-border/50">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-text truncate">{tx(ev.titleAr, ev.titleEn)}</span>
                    <span className="font-mono text-[10px] text-amber-400 shrink-0">
                      {ev.country} · {ev.code}
                    </span>
                  </div>
                  <div className="text-[11px] font-mono tabular-nums text-muted">
                    {new Date(ev.timestamp).toLocaleString(locale === "ar" ? "ar-EG" : "en-US", {
                      timeZone: resolvedTz,
                      month: "short",
                      day: "numeric",
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </div>
                  {(ev.forecast || ev.previous) && (
                    <div className="flex items-center gap-3 text-[11px] font-mono tabular-nums text-muted">
                      <span>{tx("المتوقع:", "Forecast:")} {ev.forecast ?? "--"}</span>
                      <span>{tx("السابق:", "Prev:")} {ev.previous ?? "--"}</span>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
        {/* Draggable Icon-Only Favorites Drawing Toolbar (Snap-to-Edge, Never Collides with 1-Click Buy/Sell) */}
        {isFocusedPane && favoritesBarOpen && favoriteDrawingTools.length > 0 && (() => {
          const FAV_TOOL_ICONS: Partial<Record<DrawingTool, React.ElementType>> = {
            trendline: TrendingUp,
            "horizontal-line": Minus,
            "horizontal-ray": ArrowRight,
            "vertical-line": Minus,
            "cross-line": Crosshair,
            "parallel-channel": Columns2,
            "fib-retracement": SlidersHorizontal,
            rectangle: Square,
            circle: Circle,
            triangle: Triangle,
            "long-short": Ruler,
            "price-range": Ruler,
            text: Type,
            brush: Brush,
            "elliott-wave": Activity,
          };
          const safePos =
            hasDesktopLegend && favBarPos.x < legendAvoidWidth && favBarPos.y < legendClearTopPx
              ? {
                  ...favBarPos,
                  x: priceAxisPosition === "left" ? Math.max(favBarPos.x, canvasPalette.yAxisWidth + 8) : favBarPos.x,
                  y: Math.max(favBarPos.y, legendClearTopPx),
                }
              : favBarPos;
          const startFavDrag = (e: React.MouseEvent) => {
            e.preventDefault();
            e.stopPropagation();
            const barEl = favBarRef.current;
            const stage = stageRef.current;
            if (!barEl || !stage) return;
            const sRect = stage.getBoundingClientRect();
            const bRect = barEl.getBoundingClientRect();
            const startX = e.clientX;
            const startY = e.clientY;
            const origX = bRect.left - sRect.left;
            const origY = bRect.top - sRect.top;
            let latest = { x: origX, y: origY };
            const onMove = (ev: MouseEvent) => {
              const rawX = origX + (ev.clientX - startX);
              const rawY = origY + (ev.clientY - startY);
              latest = {
                x: Math.max(8, Math.min(Math.max(8, sRect.width - bRect.width - 8), rawX)),
                y: Math.max(8, Math.min(Math.max(8, sRect.height - bRect.height - 8), rawY)),
              };
              setFavBarPos((prev) => ({ ...prev, x: latest.x, y: latest.y }));
            };
            const onUp = () => {
              window.removeEventListener("mousemove", onMove);
              window.removeEventListener("mouseup", onUp);
              const snapped = snapToNearestEdge(
                latest.x,
                latest.y,
                bRect.width,
                bRect.height,
                sRect.width,
                sRect.height,
                {
                  pad: 10,
                  rightInset: priceAxisPosition === "right" ? canvasPalette.yAxisWidth + 8 : 8,
                  bottomInset: 34,
                  avoidTopLeftBox: hasDesktopLegend
                    ? { width: legendAvoidWidth, height: legendClearTopPx }
                    : null,
                }
              );
              setFavBarPos(snapped);
              try {
                localStorage.setItem("mersadx:fav-toolbar-pos", JSON.stringify(snapped));
              } catch {
                // ignore
              }
            };
            window.addEventListener("mousemove", onMove);
            window.addEventListener("mouseup", onUp);
          };
          return (
            <div
              ref={favBarRef}
              data-testid="favorites-drawing-toolbar"
              style={{ left: safePos.x, top: safePos.y }}
              className="pointer-events-auto absolute z-20 flex items-center gap-0.5 rounded-full liquid-pill px-1.5 py-1 shadow-xl text-xs"
            >
              <button
                type="button"
                onMouseDown={startFavDrag}
                className="w-5 h-7 flex items-center justify-center text-amber-400 hover:text-text cursor-grab active:cursor-grabbing"
                title={tx("اسحب لتحريك شريط المفضلة", "Drag favorites toolbar (snaps to edge)")}
                aria-label={tx("سحب شريط المفضلة", "Drag favorites toolbar")}
              >
                <GripVertical className="w-3.5 h-3.5" />
              </button>
              <Star className="w-3 h-3 text-amber-400 fill-amber-400 shrink-0 me-0.5" aria-hidden="true" />
              {favoriteDrawingTools.map((t) => {
                const meta = getDrawingToolMeta(t);
                const active = selectedTool === t;
                const Icon = FAV_TOOL_ICONS[t] ?? Pencil;
                const label = `${tx(meta.ar, meta.en)}${meta.shortcut ? ` (${meta.shortcut})` : ""}`;
                return (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setSelectedTool(active ? null : t)}
                    className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors ${active
                        ? "bg-accent text-white shadow-sm"
                        : "text-muted hover:text-text hover:bg-surface-2"
                      }`}
                    title={label}
                    aria-label={label}
                  >
                    <Icon className="w-3.5 h-3.5" />
                  </button>
                );
              })}
            </div>
          );
        })()}

        {contextMenu && (
          <div
            ref={contextMenuRef}
            data-testid="chart-context-menu"
            className="absolute z-30 w-52 rounded-xl glass-floating py-1 text-xs"
            style={{ left: contextMenu.x, top: contextMenu.y }}
            onClick={(e) => e.stopPropagation()}
          >
            {(contextMenu.drawingId || (selectedDrawingId && drawings.some((d) => d.id === selectedDrawingId))) && (() => {
              const targetDrawingId = contextMenu.drawingId || selectedDrawingId!;
              const targetDrawing = drawings.find((d) => d.id === targetDrawingId);
              if (!targetDrawing) return null;
              return (
                <div className="border-b border-border pb-1 mb-1">
                  <button
                    className="w-full text-start px-3 py-1.5 hover:bg-surface-2 text-accent font-semibold"
                    onClick={() => {
                      setPrefillSymbol(targetDrawing.symbol || symbol);
                      setPrefillDrawingId(targetDrawing.id);
                      const p0 =
                        Array.isArray(targetDrawing.points) && typeof targetDrawing.points[0] === "object"
                          ? targetDrawing.points[0].value
                          : contextMenu.price;
                      if (typeof p0 === "number" && Number.isFinite(p0)) {
                        setPrefillAlertPrice(p0);
                      }
                      setAlertsModalOpen(true);
                      setContextMenu(null);
                    }}
                  >
                    {tx("إضافة تنبيه على الخط", "Add Alert on Line")}
                  </button>
                  <button
                    className="w-full text-start px-3 py-1.5 hover:bg-surface-2 text-text font-medium"
                    onClick={() => {
                      setSelectedDrawingId(targetDrawing.id);
                      setDrawingPropertiesModalOpen(true);
                      setContextMenu(null);
                    }}
                  >
                    {tx("خصائص الرسم…", "Drawing Properties…")}
                  </button>
                  <button
                    className="w-full text-start px-3 py-1.5 hover:bg-surface-2 text-text"
                    onClick={() => {
                      cloneDrawing(targetDrawing.id);
                      setContextMenu(null);
                    }}
                  >
                    {tx("تكرار", "Duplicate")}
                  </button>
                  <button
                    className="w-full text-start px-3 py-1.5 hover:bg-surface-2 text-text"
                    onClick={() => {
                      updateDrawing(targetDrawing.id, { locked: !targetDrawing.locked });
                      setContextMenu(null);
                    }}
                  >
                    {targetDrawing.locked ? tx("إلغاء القفل", "Unlock") : tx("قفل", "Lock")}
                  </button>
                  <button
                    className="w-full text-start px-3 py-1.5 hover:bg-surface-2 text-text"
                    onClick={() => {
                      updateDrawing(targetDrawing.id, { visible: false });
                      setContextMenu(null);
                    }}
                  >
                    {tx("إخفاء", "Hide")}
                  </button>
                  <button
                    className="w-full text-start px-3 py-1.5 hover:bg-surface-2 text-down"
                    onClick={() => {
                      removeDrawing(targetDrawing.id);
                      setContextMenu(null);
                    }}
                  >
                    {tx("حذف", "Delete")}
                  </button>
                  <button
                    className="w-full text-start px-3 py-1.5 hover:bg-surface-2 text-rose-400"
                    onClick={() => {
                      const res = deleteDrawingsOfType(targetDrawing.tool);
                      if (res.deletedIds.length > 0) {
                        addToast({
                          title: tx(
                            `تم حذف ${res.deletedIds.length} من هذا النوع`,
                            `Deleted ${res.deletedIds.length} of this type`
                          ),
                          type: "info",
                          duration: 5000,
                          action: { label: tx("تراجع", "Undo"), onClick: () => undo() },
                        });
                      }
                      setContextMenu(null);
                    }}
                  >
                    {tx("حذف كل رسومات هذا النوع", "Delete all of this type")}
                  </button>
                  <button
                    className="w-full text-start px-3 py-1.5 hover:bg-surface-2 text-rose-400"
                    onClick={() => {
                      const res = deleteAllDrawingsOnSymbol();
                      if (res.deletedIds.length > 0) {
                        addToast({
                          title: tx(
                            `تم حذف ${res.deletedIds.length} رسومات من الرمز`,
                            `Deleted ${res.deletedIds.length} drawings on symbol`
                          ),
                          type: "info",
                          duration: 5000,
                          action: { label: tx("تراجع", "Undo"), onClick: () => undo() },
                        });
                      }
                      setContextMenu(null);
                    }}
                  >
                    {tx("حذف جميع رسومات الرمز", "Delete all drawings on symbol")}
                  </button>
                </div>
              );
            })()}
            {contextMenu.price !== undefined && (
              <>
                <button
                  className="w-full text-start px-3 py-1.5 hover:bg-surface-2 text-text font-mono"
                  onClick={() => {
                    const lastClose = allKlinesRef.current[allKlinesRef.current.length - 1]?.close ?? contextMenu.price!;
                    addAlert({
                      symbol,
                      condition: contextMenu.price! >= lastClose ? "priceAbove" : "priceBelow",
                      value: contextMenu.price!,
                      timeframe: interval,
                      active: true,
                    });
                    addToast({
                      title: tx("تمت إضافة التنبيه", "Alert Added"),
                      description: `${symbol} @ ${contextMenu.price}`,
                      type: "success",
                      duration: 2500,
                    });
                    setContextMenu(null);
                  }}
                >
                  {tx(`تنبيه عند ${contextMenu.price}`, `Alert @ ${contextMenu.price}`)}
                </button>
                <button
                  className="w-full text-start px-3 py-1.5 hover:bg-surface-2 text-up font-mono"
                  onClick={() => {
                    const px = contextMenu.price!;
                    const lastClose = allKlinesRef.current[allKlinesRef.current.length - 1]?.close ?? px;
                    const riskAmt = Math.max(10, paperAccount.balance * 0.01);
                    const qty = Number((riskAmt / Math.max(1e-8, px * 0.01)).toFixed(px >= 100 ? 4 : 2));
                    placePaperOrder({
                      symbol,
                      side: "buy",
                      orderType: "limit",
                      qty,
                      marketPrice: lastClose,
                      limitPrice: px,
                      sl: roundAssetValue(px * 0.99, symbol),
                      tp: roundAssetValue(px * 1.02, symbol),
                      note: "Context Menu Limit Buy",
                    });
                    addToast({ title: tx("أمر شراء معلق", "Limit Buy Placed"), description: `${symbol} @ ${px}`, type: "success", duration: 2500 });
                    setContextMenu(null);
                  }}
                >
                  {tx(`شراء معلق @ ${contextMenu.price}`, `Limit Buy @ ${contextMenu.price}`)}
                </button>
                <button
                  className="w-full text-start px-3 py-1.5 hover:bg-surface-2 text-down font-mono"
                  onClick={() => {
                    const px = contextMenu.price!;
                    const lastClose = allKlinesRef.current[allKlinesRef.current.length - 1]?.close ?? px;
                    const riskAmt = Math.max(10, paperAccount.balance * 0.01);
                    const qty = Number((riskAmt / Math.max(1e-8, px * 0.01)).toFixed(px >= 100 ? 4 : 2));
                    placePaperOrder({
                      symbol,
                      side: "sell",
                      orderType: "limit",
                      qty,
                      marketPrice: lastClose,
                      limitPrice: px,
                      sl: roundAssetValue(px * 1.01, symbol),
                      tp: roundAssetValue(px * 0.98, symbol),
                      note: "Context Menu Limit Sell",
                    });
                    addToast({ title: tx("أمر بيع معلق", "Limit Sell Placed"), description: `${symbol} @ ${px}`, type: "success", duration: 2500 });
                    setContextMenu(null);
                  }}
                >
                  {tx(`بيع معلق @ ${contextMenu.price}`, `Limit Sell @ ${contextMenu.price}`)}
                </button>
                <button
                  className="w-full text-start px-3 py-1.5 hover:bg-surface-2 text-text font-mono"
                  onClick={() => {
                    const lastTs =
                      allKlinesRef.current[allKlinesRef.current.length - 1]?.openTime ?? Date.now();
                    const id =
                      typeof crypto !== "undefined" && crypto.randomUUID
                        ? crypto.randomUUID()
                        : `draw-${Date.now()}`;
                    addDrawing({
                      id,
                      tool: "horizontal-line",
                      symbol,
                      points: [{ timestamp: lastTs, value: contextMenu.price! }],
                      color: "#7c3aed",
                      visible: true,
                      timeframe: interval,
                    });
                    setContextMenu(null);
                  }}
                >
                  {tx(`خط أفقي @ ${contextMenu.price}`, `H-Line @ ${contextMenu.price}`)}
                </button>
              </>
            )}
            <button
              className="w-full text-start px-3 py-1.5 hover:bg-surface-2 text-text"
              onClick={() => {
                setPrefillSymbol(symbol);
                if (contextMenu.price !== undefined) {
                  setPrefillAlertPrice(contextMenu.price);
                }
                setAlertsModalOpen(true);
                setContextMenu(null);
              }}
            >
              {contextMenu.price !== undefined
                ? tx(`إنشاء تنبيه @ ${contextMenu.price}`, `Add Alert @ ${contextMenu.price}`)
                : tx(`نافذة التنبيهات (${symbol})`, `Open Alerts (${symbol})`)}
            </button>
            <button
              className="w-full text-start px-3 py-1.5 hover:bg-surface-2 text-text"
              onClick={() => {
                const targetPrice =
                  contextMenu.price ?? allKlinesRef.current[allKlinesRef.current.length - 1]?.close;
                if (targetPrice !== undefined && navigator.clipboard) {
                  void navigator.clipboard.writeText(String(targetPrice));
                  addToast({ title: tx("تم نسخ السعر", "Price copied"), description: String(targetPrice), type: "info", duration: 2000 });
                }
                setContextMenu(null);
              }}
            >
              {contextMenu.price !== undefined
                ? tx(`نسخ السعر (${contextMenu.price})`, `Copy Price (${contextMenu.price})`)
                : tx("نسخ آخر سعر", "Copy Last Price")}
            </button>
            <button
              className="w-full text-start px-3 py-1.5 hover:bg-surface-2 text-text border-t border-border mt-1 pt-1.5"
              onClick={() => {
                setPriceScaleMode(priceScaleMode === "logarithm" ? "normal" : "logarithm");
                setContextMenu(null);
              }}
            >
              {priceScaleMode === "logarithm"
                ? tx("مقياس عادي", "Normal Scale")
                : tx("مقياس لوغاريتمي", "Logarithmic Scale")}
            </button>
            <button
              className="w-full text-start px-3 py-1.5 hover:bg-surface-2 text-text"
              onClick={() => {
                setPriceScaleMode(priceScaleMode === "percentage" ? "normal" : "percentage");
                setContextMenu(null);
              }}
            >
              {priceScaleMode === "percentage"
                ? tx("مقياس عادي", "Normal Scale")
                : tx("مقياس النسبة %", "Percent Scale")}
            </button>
            <button
              className="w-full text-start px-3 py-1.5 hover:bg-surface-2 text-text"
              onClick={() => {
                setDrawingsVisible(!drawingsVisible);
                setContextMenu(null);
              }}
            >
              {drawingsVisible ? tx("إخفاء الرسومات", "Hide Drawings") : tx("إظهار الرسومات", "Show Drawings")}
            </button>
            <button
              className="w-full text-start px-3 py-1.5 hover:bg-surface-2 text-text"
              onClick={() => {
                chartRef.current?.scrollToRealTime(200);
                setContextMenu(null);
              }}
            >
              {tx("إعادة ضبط العرض", "Reset Chart View")}
            </button>
          </div>
        )}
        {loadError && (
          <div className="absolute inset-0 flex items-center justify-center p-4 pointer-events-none">
            <div className="pointer-events-auto max-w-sm rounded-xl border border-rose-500/35 glass-floating px-4 py-3 text-center text-xs text-rose-400">
              {loadError}
            </div>
          </div>
        )}
      </div>
      {isPrimary && barStatsVisible && (
        <BarStatsStrip
          chart={chartRef.current}
          symbol={symbol}
          theme={theme}
          visible={barStatsVisible}
          barsTick={chartReadyTick}
        />
      )}
    </div>
  );
};
