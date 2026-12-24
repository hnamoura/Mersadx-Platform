"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import {
  useChartStore,
  computeReplayTickParams,
  type ChartType,
  type Timeframe,
  type SplitLayout,
  type AISchool,
} from "@/lib/store";
import { analyzeChartLocally } from "@/lib/ai/structural-engine";
import { SELECTABLE_SCHOOLS } from "@/lib/ai/types";
import type { SimpleBar } from "@/lib/ai/elliott-engine";
import { useLocale } from "@/lib/locale";
import { useIsMobileViewport, useIsMobileLandscape } from "@/lib/mobile-chart-ux";
import { KLineChartAdapter } from "@/components/chart/KLineChartAdapter";
import { BAR_STATS_STRIP_HEIGHT, BAR_STATS_UNSUPPORTED_HEIGHT } from "@/components/chart/BarStatsStrip";
import { isCryptoOrderflowSymbol } from "@/components/chart/chart-adapter-utils";
import { useUIStore } from "@/lib/stores/ui-store";
import {
  registerChartSnapshotProvider,
  runPendingChartAnalysis,
} from "@/lib/ai-chat/chart-snapshot";
import { useAIChatStore } from "@/lib/stores/ai-chat-store";
import { TopBar, DrawingRail, Watchlist, Footer, MobileNav, CHART_TYPE_LABELS } from "@/components/layout/shell";
import { ChartNav, FoldChip, CompareBar, ChartSettingsGear, DateRangeBar, ScaleControlsStrip } from "@/components/chart/nav";
import { ChartReplayBar } from "@/components/chart/ChartReplayBar";
import { RadialToolWheel } from "@/components/chart/RadialToolWheel";
import { ChartFloatingPip } from "@/components/chart/ChartFloatingPip";
import { PaneSymbolModal, GoToDateModal } from "@/components/chart/ChartQuickModals";
import type { LiveChatMessage } from "@/components/chart/LiveRoomPanel";
import { useLiveRoomVoice, type VoiceSignalPayload } from "@/lib/live-voice";
const SnapshotModal = dynamic(
  () => import("@/components/chart/SnapshotModal").then((m) => m.SnapshotModal),
  { ssr: false }
);
const AIAnalysisBanner = dynamic(
  () => import("@/components/chart/AIOverlay").then((m) => m.AIAnalysisBanner),
  { ssr: false }
);
const DrawingPropertiesBar = dynamic(
  () => import("@/components/chart/DrawingPropertiesBar").then((m) => m.DrawingPropertiesBar),
  { ssr: false }
);
const DrawingPropertiesModal = dynamic(
  () => import("@/components/chart/DrawingPropertiesModal").then((m) => m.DrawingPropertiesModal),
  { ssr: false }
);
const LiveRoomPanel = dynamic(
  () => import("@/components/chart/LiveRoomPanel").then((m) => m.LiveRoomPanel),
  { ssr: false }
);
const PaperTradingPanel = dynamic(
  () => import("@/components/chart/PaperTradingPanel").then((m) => m.PaperTradingPanel),
  { ssr: false }
);
const StrategyEquityDock = dynamic(
  () => import("@/components/chart/StrategyEquityDock").then((m) => m.StrategyEquityDock),
  { ssr: false }
);
const DerivativesSubPanes = dynamic(
  () => import("@/components/chart/DerivativesSubPanes").then((m) => m.DerivativesSubPanes),
  { ssr: false }
);
const ReplayIndicatorTester = dynamic(
  () => import("@/components/chart/ReplayIndicatorTester").then((m) => m.ReplayIndicatorTester),
  { ssr: false }
);
const OnboardingChecklist = dynamic(
  () => import("@/components/chart/OnboardingChecklist").then((m) => m.OnboardingChecklist),
  { ssr: false }
);
import { getSupabaseClient, isSupabaseConfigured } from "@/lib/supabase";
import { getApiBaseUrl } from "@/lib/api";
import { fetchUnifiedKlines } from "@/lib/market-data";
import { formatLiveTabTitle } from "@/lib/chart-gap-recovery";
import { useBinanceTickers } from "@/lib/use-binance-tickers";
import { parseScriptInputDefs, resolveScriptInputValues } from "@/lib/scripting/inputs";
import { useToast } from "@/lib/toast";
import {
  CRYPTO_ASSETS,
  CRYPTO_INDEX_ASSETS,
} from "@mersadx/shared";
import { Minimize2, Link2, Unlink } from "lucide-react";
import { BINANCE_INTERVALS } from "@mersadx/shared/binance";

const SPAN_MAP: Record<string, { cols: number; rows: number }> = {
  "1x1": { cols: 1, rows: 1 },
  "1x2": { cols: 2, rows: 1 },
  "2x1": { cols: 1, rows: 2 },
  "2x2": { cols: 2, rows: 2 },
  "1x3": { cols: 3, rows: 1 },
  "2x3": { cols: 3, rows: 2 },
  "3x2": { cols: 2, rows: 3 },
  "4x2": { cols: 4, rows: 2 },
};

function paneCount(splitLayout: string): number {
  const [cols, rows] = splitLayout.split("x").map(Number);
  return (cols || 1) * (rows || 1);
}

export default function ChartPage() {
  const {
    symbol,
    setSymbol,
    timeframe,
    setTimeframe,
    chartType,
    setChartType,
    splitLayout,
    setSplitLayout,
    compareSymbols,
    addCompareSymbol,
    removeCompareSymbol,
    aiSchool,
    selectedSchools,
    aiBias,
    aiZones,
    aiAnalysis,
    aiBannerVisible,
    setAIBannerVisible,
    aiAnalysisLoading,
    setAIAnalysisLoading,
    setAIAnalysisPayload,
    setAuthModalOpen,
    setIndicatorsModalOpen,
    setSymbolSearchOpen,
    setSymbolSearchPrefill,
    setAlertsModalOpen,
    setShortcutsModalOpen,
    setScriptEditorOpen,
    setSelectedTool,
    priceScaleMode,
    setPriceScaleMode,
    drawingsVisible,
    setDrawingsVisible,
    addToWatchlist,
    selectedDrawingId,
    selectedDrawingIds,
    setSelectedDrawingId,
    removeDrawings,
    priceInverted,
    setPriceInverted,
    addIndicator,
    linkPaneTimeframe,
    setLinkPaneTimeframe,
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
    lockTerminalRails,
    undo,
    redo,
    watchlist,
    refreshProfile,
    refreshAIHistory,
    replayMode,
    setReplayMode,
    replayVisibleCount,
    setReplayVisibleCount,
    replayPlaying,
    setReplayPlaying,
    replaySpeed,
    setReplaySpeed,
    replayPickingBar,
    setReplayPickingBar,
    replayBlindMode,
    setReplayBlindMode,
    zenMode,
    setZenMode,
    paneSymbols,
    setPaneSymbols,
    paneTimeframes,
    setPaneTimeframes,
    paneChartTypes,
    setPaneChartTypes,
    paneIndicators,
    setPaneIndicators,
    activeIndicators,
    applyLiveChartSnapshot,
    simpleChartMode,
    mobileSimpleMode,
    mobileWatchlistOpen,
    setMobileWatchlistOpen,
    setMobileDrawSheetOpen,
    drawingPropertiesModalOpen,
    onboardingDismissed,
    paperAccount,
    paperOrders,
    paperTerminalOpen,
    placePaperOrder,
    closePaperOrder,
    setPaperTerminalOpen,
    addCustomScriptToChart,
    pipSymbols,
    addPipSymbol,
    removePipSymbol,
    chartActionsRef,
    profile,
  } = useChartStore();
  const { allTickers } = useBinanceTickers();
  const barStatsVisible = useUIStore((s) => s.barStatsVisible);
  const rightRailSide = useUIStore((s) => s.rightRailSide);
  const dockLayoutHydrated = useUIStore((s) => s.dockLayoutHydrated);
  const hydrateDockLayout = useUIStore((s) => s.hydrateDockLayout);

  React.useEffect(() => {
    if (!dockLayoutHydrated) hydrateDockLayout();
  }, [dockLayoutHydrated, hydrateDockLayout]);

  React.useEffect(() => {
    registerChartSnapshotProvider(() => chartActionsRef.current?.getSnapshot?.() ?? null);
    return () => {
      registerChartSnapshotProvider(null);
    };
  }, [chartActionsRef]);

  const pendingChartAnalysis = useAIChatStore((s) => s.pendingChartAnalysis);
  const pendingAnalysisAbortRef = React.useRef<AbortController | null>(null);
  React.useEffect(() => {
    if (!pendingChartAnalysis) return;
    const consumed = useAIChatStore.getState().consumePendingChartAnalysis();
    if (!consumed) return;
    // Only abort a previous pending analysis when superseded by a newer request —
    // NOT when consumePendingChartAnalysis() clears the store slot back to null.
    pendingAnalysisAbortRef.current?.abort();
    const ac = new AbortController();
    pendingAnalysisAbortRef.current = ac;
    void runPendingChartAnalysis(consumed, { signal: ac.signal }).finally(() => {
      if (pendingAnalysisAbortRef.current === ac) {
        pendingAnalysisAbortRef.current = null;
      }
    });
  }, [pendingChartAnalysis]);

  React.useEffect(() => {
    return () => {
      pendingAnalysisAbortRef.current?.abort();
      pendingAnalysisAbortRef.current = null;
    };
  }, []);
  const barStatsOffsetPx = barStatsVisible
    ? isCryptoOrderflowSymbol(symbol)
      ? BAR_STATS_STRIP_HEIGHT
      : BAR_STATS_UNSUPPORTED_HEIGHT
    : 0;
  const { locale, dir, tx } = useLocale();
  const { add } = useToast();
  const isMobileViewport = useIsMobileViewport();
  const isMobileLandscape = useIsMobileLandscape();
  const [colWeights, setColWeights] = React.useState<number[]>([1]);
  const [rowWeights, setRowWeights] = React.useState<number[]>([1]);
  const [replayDateInput, setReplayDateInput] = React.useState(() =>
    new Date(Date.now() - 7 * 86_400_000).toISOString().slice(0, 10)
  );
  const splitContainerRef = React.useRef<HTMLDivElement>(null);
  const [aiBarsLimit, setAiBarsLimit] = React.useState<30 | 60 | 120 | 200>(120);
  const [aiRegionMode, setAiRegionMode] = React.useState<"bars" | "visible" | "custom">("bars");
  const [customBarRange, setCustomBarRange] = React.useState<{ startIdx: number; endIdx: number }>({
    startIdx: 0,
    endIdx: 120,
  });
  const [totalAvailableBars, setTotalAvailableBars] = React.useState<number>(220);
  const [goToDateOpen, setGoToDateOpen] = React.useState(false);
  const [goToDateVal, setGoToDateVal] = React.useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [justTypeTf, setJustTypeTf] = React.useState("");
  const [floatingCardOpen, setFloatingCardOpen] = React.useState(false);
  const [liveFloatPrice, setLiveFloatPrice] = React.useState<number | null>(null);
  const [paneSymbolTargetIdx, setPaneSymbolTargetIdx] = React.useState<number | null>(null);
  const [paneSymbolDraft, setPaneSymbolDraft] = React.useState("");
  const [paperOpen, setPaperOpen] = React.useState(false);
  const [replayTesterOpen, setReplayTesterOpen] = React.useState(false);
  const [liveViewerRoom, setLiveViewerRoom] = React.useState<string | null>(null);
  const [liveLatencyMs, setLiveLatencyMs] = React.useState<number | null>(null);
  const [liveHostTitle, setLiveHostTitle] = React.useState<string | undefined>(undefined);
  const liveLastPingRef = React.useRef<number>(0);
  const [liveStale, setLiveStale] = React.useState(false);
  const [liveViewerMessages, setLiveViewerMessages] = React.useState<LiveChatMessage[]>([]);
  const liveViewerChRef = React.useRef<any>(null);
  const [liveViewerChannelObj, setLiveViewerChannelObj] = React.useState<any>(null);
  const viewerVoice = useLiveRoomVoice({
    roomId: liveViewerRoom,
    isHost: false,
    channel: liveViewerChannelObj,
  });
  const viewerVoiceRef = React.useRef(viewerVoice);
  viewerVoiceRef.current = viewerVoice;
  const [aiCandles, setAICandles] = React.useState<SimpleBar[]>([]);
  const [snapshotOpen, setSnapshotOpen] = React.useState(false);
  const [snapshotRawUrl, setSnapshotRawUrl] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (typeof window === "undefined") return;
    const sp = new URLSearchParams(window.location.search);
    const qSym = sp.get("symbol");
    const qInt = sp.get("interval");
    const qLay = sp.get("layout");
    const qLive = sp.get("live");
    if (qSym && qSym !== symbol) setSymbol(qSym);
    if (
      qInt &&
      [
        "1s",
        "5s",
        "10s",
        "30s",
        "1m",
        "3m",
        "5m",
        "15m",
        "30m",
        "1h",
        "2h",
        "4h",
        "6h",
        "8h",
        "12h",
        "1d",
        "3d",
        "1w",
        "1M",
        "1Y",
      ].includes(qInt)
    ) {
      setTimeframe(qInt as Timeframe);
    }
    if (qLay && ["1x1", "1x2", "2x1", "2x2", "1x3", "2x3", "3x2", "4x2"].includes(qLay)) {
      setSplitLayout(qLay as SplitLayout);
    }
    const qChartType = sp.get("chartType");
    if (qChartType && qChartType in CHART_TYPE_LABELS) {
      setChartType(qChartType as ChartType);
    }
    const qScale = sp.get("scale");
    if (qScale) {
      const [modePart, invPart] = qScale.split(":");
      if (modePart === "normal" || modePart === "logarithm" || modePart === "percentage") {
        setPriceScaleMode(modePart);
      }
      if (invPart === "inv") setPriceInverted(true);
    }
    const qInd = sp.get("ind");
    if (qInd) {
      qInd
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 8)
        .forEach((id) => addIndicator(id));
    }
    if (qLive && qLive.trim()) {
      setLiveViewerRoom(qLive.trim().toUpperCase());
    }
    const qOpen = sp.get("open");
    const qPanel = sp.get("panel");
    if (qPanel === "watchlist") setMobileWatchlistOpen(true);
    if (qOpen === "indicators") setIndicatorsModalOpen(true);
    else if (qOpen === "draw") setMobileDrawSheetOpen(true);
    else if (qOpen === "alerts") setAlertsModalOpen(true);
    const qLib = sp.get("addLibrary");
    if (qLib) {
      try {
        const raw = localStorage.getItem("mersadx:pendingLibraryScript");
        if (raw) {
          localStorage.removeItem("mersadx:pendingLibraryScript");
          const parsed = JSON.parse(raw);
          if (parsed?.source) {
            const lang = parsed.language === "js_wasm" ? "js_wasm" : "mersadscript";
            const inputDefs = parseScriptInputDefs(lang, String(parsed.source));
            const inputs = resolveScriptInputValues(inputDefs, {});
            addCustomScriptToChart({
              title: String(parsed.title || qLib),
              overlay: parsed.overlay !== false,
              source: String(parsed.source),
              language: lang,
              inputs,
              inputDefs,
              result: { series: [], markers: [], alerts: [] },
            });
          }
        }
        sp.delete("addLibrary");
        const nextUrl = `${window.location.pathname}${sp.toString() ? `?${sp.toString()}` : ""}`;
        window.history.replaceState(null, "", nextUrl);
      } catch {
        // ignore storage/parse failure
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  React.useEffect(() => {
    if (!liveViewerRoom) return;
    const sb = getSupabaseClient();
    if (!sb) return;
    const ch = sb.channel(`mersadx-live-${liveViewerRoom}`);
    liveViewerChRef.current = ch;
    setLiveViewerChannelObj(ch);
    setLiveViewerMessages([]);
    liveLastPingRef.current = Date.now();
    setLiveStale(false);
    ch.on("broadcast", { event: "state" }, ({ payload }: any) => {
      const now = Date.now();
      liveLastPingRef.current = now;
      setLiveStale(false);
      if (typeof payload?.updatedAt === "number") {
        setLiveLatencyMs(Math.max(1, Math.min(9999, now - payload.updatedAt)));
      }
      if (typeof payload?.title === "string") setLiveHostTitle(payload.title);
      if (payload?.symbol) setSymbol(String(payload.symbol));
      if (payload?.timeframe) setTimeframe(payload.timeframe as Timeframe);
      if (payload?.chartType) setChartType(payload.chartType);
      if (Array.isArray(payload?.activeIndicators) || Array.isArray(payload?.drawings)) {
        applyLiveChartSnapshot({
          ...(Array.isArray(payload.activeIndicators) ? { activeIndicators: payload.activeIndicators } : {}),
          ...(Array.isArray(payload.drawings) ? { drawings: payload.drawings } : {}),
        });
      }
    });
    ch.on("broadcast", { event: "chat" }, ({ payload }: any) => {
      if (payload?.text && payload?.id) {
        setLiveViewerMessages((prev) =>
          prev.some((m) => m.id === payload.id) ? prev : [...prev.slice(-49), payload as LiveChatMessage]
        );
      }
    });
    ch.on("broadcast", { event: "voice-signal" }, ({ payload }: any) => {
      if (payload) viewerVoiceRef.current.handleSignal(payload as VoiceSignalPayload);
    });
    ch.subscribe((st) => {
      if (st === "SUBSCRIBED") {
        void ch.track({ viewer: true, joinedAt: Date.now() });
        void ch.send({ type: "broadcast", event: "sync-request", payload: { room: liveViewerRoom } });
      }
    });
    const staleTimer = setInterval(() => {
      const elapsed = Date.now() - liveLastPingRef.current;
      if (liveLastPingRef.current > 0 && elapsed > 25_000) {
        setLiveStale(true);
      }
    }, 5_000);
    return () => {
      clearInterval(staleTimer);
      viewerVoiceRef.current.leaveVoice();
      liveViewerChRef.current = null;
      setLiveViewerChannelObj(null);
      void sb.removeChannel(ch);
    };
  }, [liveViewerRoom, setSymbol, setTimeframe, setChartType, applyLiveChartSnapshot]);

  // Global keyboard shortcuts (/, Ctrl+K, ?, Ctrl+Z/Y, Delete, Escape)
  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toUpperCase() ?? "";
      const isEditing =
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        target?.isContentEditable;

      if (e.key === "Escape") {
        setSelectedTool(null);
        setSelectedDrawingId(null);
        setReplayPickingBar(false);
        setIndicatorsModalOpen(false);
        setSymbolSearchOpen(false);
        setAlertsModalOpen(false);
        setShortcutsModalOpen(false);
        setScriptEditorOpen(false);
        setAuthModalOpen(false);
        setGoToDateOpen(false);
        setJustTypeTf("");
        return;
      }

      if (isEditing) return;

      const lowKey = e.key.toLowerCase();

      // Just-type timeframe buffer (digits -> switch timeframe on Enter)
      if (!e.ctrlKey && !e.metaKey && !e.altKey) {
        if (justTypeTf && e.key === "Enter") {
          e.preventDefault();
          const normalized = justTypeTf.toLowerCase();
          const map: Record<string, Timeframe> = {
            "1s": "1s",
            "5s": "5s",
            "10s": "10s",
            "15s": "15s",
            "30s": "30s",
            "1": "1m",
            "3": "3m",
            "5": "5m",
            "15": "15m",
            "30": "30m",
            "60": "1h",
            "120": "2h",
            "240": "4h",
            "1m": "1m",
            "3m": "3m",
            "5m": "5m",
            "15m": "15m",
            "30m": "30m",
            "1h": "1h",
            "2h": "2h",
            "4h": "4h",
            "6h": "6h",
            "8h": "8h",
            "12h": "12h",
            "1d": "1d",
            "2d": "3d",
            "3d": "3d",
            "1w": "1w",
            "1y": "1Y",
          };
          const matched = justTypeTf === "1M" ? "1M" : justTypeTf === "1Y" ? "1Y" : map[normalized];
          if (matched) setTimeframe(matched);
          setJustTypeTf("");
          return;
        }
        if (/^[0-9]$/.test(e.key) || (justTypeTf && /^[smhdwySMHDWY]$/.test(e.key))) {
          e.preventDefault();
          setJustTypeTf((prev) => `${prev}${e.key}`.slice(0, 4));
          return;
        }
        if (justTypeTf && e.key === "Backspace") {
          e.preventDefault();
          setJustTypeTf((prev) => prev.slice(0, -1));
          return;
        }
        if (!justTypeTf && /^[a-zA-Z]$/.test(e.key)) {
          e.preventDefault();
          setSymbolSearchPrefill(e.key.toUpperCase());
          setSymbolSearchOpen(true);
          return;
        }
      }

      if ((e.ctrlKey || e.metaKey) && e.altKey && lowKey === "h") {
        e.preventDefault();
        setDrawingsVisible(!drawingsVisible);
        return;
      }

      if (e.altKey && !e.ctrlKey && !e.metaKey) {
        if (e.shiftKey && lowKey === "r") {
          e.preventDefault();
          setSelectedTool("rectangle");
          return;
        }
        if (e.shiftKey && lowKey === "m") {
          e.preventDefault();
          setSelectedTool("price-range");
          return;
        }
        const altToolMap: Record<string, Parameters<typeof setSelectedTool>[0]> = {
          t: "trendline",
          h: "horizontal-line",
          j: "horizontal-ray",
          v: "vertical-line",
          c: "cross-line",
          f: "fib-retracement",
          e: "eraser",
        };
        if (altToolMap[lowKey]) {
          e.preventDefault();
          setSelectedTool(altToolMap[lowKey]);
          return;
        }
        if (lowKey === "a") {
          e.preventDefault();
          setAlertsModalOpen(true);
          return;
        }
        if (lowKey === "l") {
          e.preventDefault();
          setPriceScaleMode(priceScaleMode === "logarithm" ? "normal" : "logarithm");
          return;
        }
        if (lowKey === "p") {
          e.preventDefault();
          setPriceScaleMode(priceScaleMode === "percentage" ? "normal" : "percentage");
          return;
        }
        if (lowKey === "i") {
          e.preventDefault();
          setPriceInverted(!priceInverted);
          return;
        }
        if (lowKey === "w") {
          e.preventDefault();
          addToWatchlist(symbol);
          add({
            title: tx("تمت الإضافة لقائمة المراقبة", "Added to Watchlist"),
            description: symbol,
            type: "success",
            duration: 2000,
          });
          return;
        }
        if (lowKey === "s") {
          e.preventDefault();
          chartActionsRef.current?.exportImage();
          return;
        }
        if (lowKey === "g") {
          e.preventDefault();
          setGoToDateOpen(true);
          return;
        }
      }

      if (e.key === "/") {
        e.preventDefault();
        setIndicatorsModalOpen(true);
      } else if (e.key === "?") {
        e.preventDefault();
        setShortcutsModalOpen(true);
      } else if ((e.ctrlKey || e.metaKey) && lowKey === "k") {
        e.preventDefault();
        setSymbolSearchOpen(true);
      } else if ((e.ctrlKey || e.metaKey) && lowKey === "z" && !e.shiftKey) {
        e.preventDefault();
        undo();
      } else if (
        (e.ctrlKey || e.metaKey) &&
        (lowKey === "y" || (lowKey === "z" && e.shiftKey))
      ) {
        e.preventDefault();
        redo();
      } else if (e.key === "Delete" || e.key === "Backspace") {
        const idsToDelete =
          selectedDrawingIds.length > 0
            ? selectedDrawingIds
            : selectedDrawingId
              ? [selectedDrawingId]
              : [];
        if (idsToDelete.length > 0) {
          e.preventDefault();
          const { deletedIds, skippedLockedCount } = removeDrawings(idsToDelete);
          if (deletedIds.length > 0) {
            add({
              title: tx(
                `تم حذف ${deletedIds.length} ${deletedIds.length === 1 ? "رسم" : "رسومات"}`,
                `Deleted ${deletedIds.length} drawing${deletedIds.length === 1 ? "" : "s"}`
              ),
              description:
                skippedLockedCount > 0
                  ? tx(
                      `تم تخطي ${skippedLockedCount} مقفلة`,
                      `Skipped ${skippedLockedCount} locked`
                    )
                  : undefined,
              type: "info",
              duration: 5000,
              action: { label: tx("تراجع", "Undo"), onClick: () => undo() },
            });
          } else if (skippedLockedCount > 0) {
            add({
              title: tx("الرسم مقفل", "Drawing is locked"),
              description: tx("قم بإلغاء القفل قبل الحذف.", "Unlock it before deleting."),
              type: "warning",
              duration: 2600,
            });
          }
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    setIndicatorsModalOpen,
    setSymbolSearchOpen,
    setSymbolSearchPrefill,
    setAlertsModalOpen,
    setShortcutsModalOpen,
    setScriptEditorOpen,
    setAuthModalOpen,
    setSelectedTool,
    setSelectedDrawingId,
    setReplayPickingBar,
    priceScaleMode,
    setPriceScaleMode,
    priceInverted,
    setPriceInverted,
    drawingsVisible,
    setDrawingsVisible,
    addToWatchlist,
    symbol,
    setTimeframe,
    justTypeTf,
    add,
    tx,
    chartActionsRef,
    undo,
    redo,
    selectedDrawingId,
    selectedDrawingIds,
    removeDrawings,
  ]);

  // Auto-advance replay bar timer scaled by speed & auto-stop at end
  React.useEffect(() => {
    if (!replayMode || !replayPlaying) return;
    const { stepBars, intervalMs: ms } = computeReplayTickParams(replaySpeed);
    const timer = setInterval(() => {
      const total = chartActionsRef.current?.getReplayState?.().totalBars;
      setReplayVisibleCount((n) => {
        const next = n + stepBars;
        if (typeof total === "number" && total > 0 && next >= total) {
          setReplayPlaying(false);
          return total;
        }
        return next;
      });
    }, ms);
    return () => clearInterval(timer);
  }, [replayMode, replayPlaying, replaySpeed, setReplayVisibleCount, setReplayPlaying, chartActionsRef]);

  // Mask browser URL & document title while Blind Replay is active (G-14)
  // and update document.title with live price on a throttled ~1500ms cadence.
  const baseTitleRef = React.useRef<string | null>(null);
  const blindSavedMetaRef = React.useRef<{ url: string; title: string } | null>(null);
  const lastTabTitleUpdateRef = React.useRef<number>(0);
  const activeTickerForTitle = React.useMemo(() => {
    return allTickers.find((t) => t.symbol === symbol) ?? null;
  }, [allTickers, symbol]);
  const liveTitleRef = React.useRef({
    symbol,
    replayMode,
    isBlind: replayMode && replayBlindMode,
    price: liveFloatPrice ?? activeTickerForTitle?.lastPrice ?? null,
    changePct:
      typeof activeTickerForTitle?.priceChangePercent === "number"
        ? activeTickerForTitle.priceChangePercent
        : null,
  });
  liveTitleRef.current = {
    symbol,
    replayMode,
    isBlind: replayMode && replayBlindMode,
    price: liveFloatPrice ?? activeTickerForTitle?.lastPrice ?? null,
    changePct:
      typeof activeTickerForTitle?.priceChangePercent === "number"
        ? activeTickerForTitle.priceChangePercent
        : null,
  };

  React.useEffect(() => {
    if (typeof window === "undefined") return;
    if (baseTitleRef.current === null) {
      baseTitleRef.current = document.title || "MersadX";
    }
    const isBlind = replayMode && replayBlindMode;
    if (isBlind) {
      if (!blindSavedMetaRef.current) {
        blindSavedMetaRef.current = {
          url: `${window.location.pathname}${window.location.search}${window.location.hash}`,
          title: baseTitleRef.current || document.title || "MersadX",
        };
      }
      window.history.replaceState(null, "", "/chart?mode=blind");
      document.title = formatLiveTabTitle({
        symbol,
        price: null,
        changePct: null,
        isBlindReplay: true,
      });
      lastTabTitleUpdateRef.current = Date.now();
      return;
    }
    if (blindSavedMetaRef.current) {
      const saved = blindSavedMetaRef.current;
      blindSavedMetaRef.current = null;
      window.history.replaceState(null, "", saved.url);
      document.title = saved.title;
    }
  }, [replayMode, replayBlindMode, symbol]);

  React.useEffect(() => {
    if (typeof window === "undefined") return;
    if (baseTitleRef.current === null) {
      baseTitleRef.current = document.title || "MersadX";
    }
    const applyLiveTitle = (force = false) => {
      const info = liveTitleRef.current;
      if (info.isBlind) {
        const blindTitle = formatLiveTabTitle({
          symbol: info.symbol,
          price: null,
          changePct: null,
          isBlindReplay: true,
        });
        if (document.title !== blindTitle) document.title = blindTitle;
        return;
      }
      const now = Date.now();
      if (!force && now - lastTabTitleUpdateRef.current < 1500) return;
      lastTabTitleUpdateRef.current = now;
      const chartPrice = info.replayMode
        ? chartActionsRef.current?.getReplayState?.().currentPrice
        : chartActionsRef.current?.getSnapshot?.()?.bars?.slice(-1)[0]?.close;
      const effectivePrice =
        typeof chartPrice === "number" && Number.isFinite(chartPrice)
          ? chartPrice
          : info.price;
      const nextTitle = formatLiveTabTitle({
        symbol: info.symbol,
        price: typeof effectivePrice === "number" && Number.isFinite(effectivePrice) ? effectivePrice : null,
        changePct: info.changePct,
        isBlindReplay: false,
      });
      if (document.title !== nextTitle) document.title = nextTitle;
    };

    applyLiveTitle(true);
    const titleTimer = setInterval(() => applyLiveTitle(false), 1500);
    return () => clearInterval(titleTimer);
  }, [symbol, replayMode, replayBlindMode, chartActionsRef]);

  React.useEffect(() => {
    return () => {
      if (typeof window === "undefined") return;
      if (blindSavedMetaRef.current) {
        const saved = blindSavedMetaRef.current;
        blindSavedMetaRef.current = null;
        window.history.replaceState(null, "", saved.url);
        document.title = baseTitleRef.current ?? saved.title;
        return;
      }
      if (baseTitleRef.current !== null) {
        document.title = baseTitleRef.current;
      }
    };
  }, []);

  // Keep floating price card (and Document PiP React portal) updated live
  React.useEffect(() => {
    const syncPrice = () => {
      const px = replayMode
        ? chartActionsRef.current?.getReplayState?.().currentPrice
        : chartActionsRef.current?.getSnapshot?.()?.bars?.slice(-1)[0]?.close;
      if (typeof px === "number" && Number.isFinite(px)) {
        setLiveFloatPrice(px);
      }
    };
    syncPrice();
    const timer = setInterval(syncPrice, 750);
    return () => clearInterval(timer);
  }, [symbol, timeframe, replayMode, floatingCardOpen, replayVisibleCount, chartActionsRef]);

  const supabase = getSupabaseClient();
  const configured = isSupabaseConfigured();

  const loadAICandles = async (limitOverride?: 30 | 60 | 120 | 200): Promise<SimpleBar[]> => {
    const effLimit = limitOverride ?? aiBarsLimit;
    const effMode = limitOverride ? "bars" : aiRegionMode;
    const snap = chartActionsRef.current?.getSnapshot?.();
    let pool: SimpleBar[] = [];
    if (replayMode && snap?.bars?.length) {
      pool = snap.bars.map((b) => ({
        timestamp: b.time,
        open: b.open,
        high: b.high,
        low: b.low,
        close: b.close,
        volume: b.volume,
      }));
    } else if (effMode === "visible" && snap?.bars?.length) {
      pool = snap.bars.map((b) => ({
        timestamp: b.time,
        open: b.open,
        high: b.high,
        low: b.low,
        close: b.close,
        volume: b.volume,
      }));
    } else {
      const fetchLimit = effMode === "custom" ? 220 : effLimit;
      const { klines } = await fetchUnifiedKlines(symbol, timeframe, fetchLimit);
      pool = klines.map((k) => ({
        timestamp: k.openTime,
        open: k.open,
        high: k.high,
        low: k.low,
        close: k.close,
        volume: k.volume,
      }));
    }
    setTotalAvailableBars(Math.max(20, pool.length));

    let sliced = pool;
    if (effMode === "visible" && snap?.visibleTimeRange) {
      const { startTime, endTime } = snap.visibleTimeRange;
      const inRange = pool.filter((b) => b.timestamp >= startTime && b.timestamp <= endTime);
      sliced = inRange.length >= 20 ? inRange : pool.slice(-effLimit);
    } else if (effMode === "custom") {
      const s = Math.max(0, Math.min(customBarRange.startIdx, Math.max(0, pool.length - 20)));
      const e = Math.min(pool.length, Math.max(s + 20, customBarRange.endIdx));
      sliced = pool.slice(s, e);
    } else {
      sliced = pool.slice(-effLimit);
    }
    setAICandles(sliced);
    return sliced;
  };

  const runLocalAIScan = async (
    schoolOverride?: AISchool | readonly AISchool[],
    limitOverride?: 30 | 60 | 120 | 200
  ) => {
    const targetSchool = schoolOverride ?? selectedSchools;
    try {
      const candles = await loadAICandles(limitOverride);
      if (!candles.length) {
        throw new Error(tx("لا توجد بيانات شموع متاحة للتحليل.", "No candle data available for analysis."));
      }
      const localPayload = analyzeChartLocally(candles, targetSchool, symbol, timeframe);
      localPayload.analysisRange = {
        mode: limitOverride ? "bars" : aiRegionMode,
        startTime: candles[0]?.timestamp,
        endTime: candles[candles.length - 1]?.timestamp,
        barCount: candles.length,
      };
      setAIAnalysisPayload(localPayload);
      return { candles, localPayload };
    } catch (err: any) {
      add({
        title: tx("تعذر التحليل الهيكلي", "Local Scan Failed"),
        description: err?.message || tx("فشل جلب الشموع", "Failed to load candles"),
        type: "error",
      });
      return null;
    }
  };

  const runCloudEnhancement = async () => {
    const scanned = await runLocalAIScan();
    if (!scanned) return;
    const { candles, localPayload } = scanned;

    if (!configured || !supabase) return;
    const { data: session } = await supabase.auth.getSession();
    const token = session?.session?.access_token;
    if (!token) {
      add({
        title: tx("تم التحليل الفوري مجاناً", "Instant Local Analysis Ready"),
        description: tx(
          "سجّل الدخول للتعميق السحابي بالذكاء الاصطناعي وحفظ السجل.",
          "Sign in anytime to enhance with Cloud AI thesis & history sync."
        ),
        type: "info",
      });
      return;
    }

    setAIAnalysisLoading(true);
    try {
      const apiResp = await fetch(`${getApiBaseUrl()}/api/v1/ai/chart-analyze`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          symbol,
          timeframe,
          school: aiSchool,
          selected_schools: selectedSchools,
          locale,
          candles,
          structural_context: {
            confidence: localPayload.confidence,
            invalidationPrice: localPayload.invalidationPrice,
            ...(localPayload.primaryWave ? { primaryWave: localPayload.primaryWave } : {}),
            ...(localPayload.alternateWave ? { alternateWave: localPayload.alternateWave } : {}),
            ...(localPayload.primaryHarmonic ? { primaryHarmonic: localPayload.primaryHarmonic } : {}),
            ...(localPayload.alternateHarmonic ? { alternateHarmonic: localPayload.alternateHarmonic } : {}),
            ...(localPayload.tradeSetup ? { tradeSetup: localPayload.tradeSetup } : {}),
            ...(localPayload.structureBreaks.length ? { structureBreaks: localPayload.structureBreaks } : {}),
            ...(localPayload.fibLevels.length ? { fibLevels: localPayload.fibLevels } : {}),
          },
        }),
      });

      if (!apiResp.ok) {
        const errData = await apiResp.json().catch(() => ({}));
        throw new Error(errData.detail || `AI API error (${apiResp.status})`);
      }

      const data = await apiResp.json();
      const cloudZones = (data.zones ?? []).map((z: any, idx: number) => ({
        id: z.id || `cloud-z-${idx}`,
        type: z.type,
        label: z.label,
        price_high: z.price_high,
        price_low: z.price_low,
        time_start: z.time_start,
        time_end: z.time_end,
        color: z.color,
        status: z.status || "fresh",
        confidence: z.confidence,
        rationale: z.rationale,
      }));
      const cloudBias = (data.bias || localPayload.bias) as "bullish" | "bearish" | "neutral";
      const setupBias = localPayload.tradeSetup
        ? localPayload.tradeSetup.direction === "long"
          ? "bullish"
          : "bearish"
        : null;
      const keepSetup = Boolean(localPayload.tradeSetup && (cloudBias === "neutral" || cloudBias === setupBias));
      setAIAnalysisPayload({
        ...localPayload,
        id: data.analysis_id || localPayload.id,
        bias: cloudBias,
        confidence: data.confidence ?? localPayload.confidence,
        invalidationPrice: data.invalidation_price ?? localPayload.invalidationPrice,
        summaryAr: data.summary_ar || localPayload.summaryAr,
        summaryEn: data.summary_en || localPayload.summaryEn,
        zones: cloudZones.length > 0 ? cloudZones : localPayload.zones,
        tradeSetup: keepSetup ? localPayload.tradeSetup : null,
        bullScenario: data.bull_scenario ?? localPayload.bullScenario,
        bearScenario: data.bear_scenario ?? localPayload.bearScenario,
        keyLevels: Array.isArray(data.key_levels) ? data.key_levels : localPayload.keyLevels,
        riskScore: typeof data.risk_score === "number" ? data.risk_score : localPayload.riskScore,
        source: "cloud",
      });

      add({
        title: tx("اكتمل تحليل الذكاء الاصطناعي", "AI Analysis Complete"),
        description: `${symbol} (${aiSchool.toUpperCase()}) · ${data.bias} · ${tx("الحصة المتبقية", "Quota left")}: ${data.quota_remaining}`,
        type: "success",
      });
      void refreshProfile();
      void refreshAIHistory();
    } catch (err: any) {
      add({
        title: tx("تعذر التعميق السحابي", "Cloud AI Unavailable"),
        description: err?.message || tx("تم عرض التحليل الهيكلي المحلي بنجاح.", "Local Elliott & SMC scan remains active on chart."),
        type: "warning",
      });
    } finally {
      setAIAnalysisLoading(false);
    }
  };

  const runAIAnalysis = async () => {
    await runCloudEnhancement();
  };

  const rawCount = paneCount(splitLayout);
  const rawSpan = SPAN_MAP[splitLayout] ?? SPAN_MAP["1x1"];
  const cols = isMobileViewport ? 1 : rawSpan.cols;
  const rows = isMobileViewport ? (mobileSimpleMode ? 1 : Math.min(2, rawCount)) : rawSpan.rows;
  const count = isMobileViewport ? (mobileSimpleMode ? 1 : Math.min(2, rawCount)) : rawCount;

  React.useEffect(() => {
    setColWeights(Array.from({ length: cols }, () => 1));
    setRowWeights(Array.from({ length: rows }, () => 1));
  }, [cols, rows]);

  const startColDrag = (colBoundaryIdx: number, e: React.MouseEvent) => {
    e.preventDefault();
    const box = splitContainerRef.current?.getBoundingClientRect();
    if (!box || box.width <= 0) return;
    const startX = e.clientX;
    const isRtl = splitContainerRef.current
      ? getComputedStyle(splitContainerRef.current).direction === "rtl"
      : false;
    const dirSign = isRtl ? -1 : 1;
    const baseWeights = [...colWeights];
    const pairSum = (baseWeights[colBoundaryIdx] ?? 1) + (baseWeights[colBoundaryIdx + 1] ?? 1);
    const totalW = baseWeights.reduce((a, b) => a + b, 0);
    const onMove = (ev: MouseEvent) => {
      const dxFrac = (((ev.clientX - startX) * dirSign) / box.width) * totalW;
      const wA = Math.max(0.3, Math.min(pairSum - 0.3, (baseWeights[colBoundaryIdx] ?? 1) + dxFrac));
      const wB = pairSum - wA;
      setColWeights((prev) => prev.map((w, idx) => (idx === colBoundaryIdx ? wA : idx === colBoundaryIdx + 1 ? wB : w)));
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const startRowDrag = (rowBoundaryIdx: number, e: React.MouseEvent) => {
    e.preventDefault();
    const box = splitContainerRef.current?.getBoundingClientRect();
    if (!box || box.height <= 0) return;
    const startY = e.clientY;
    const baseWeights = [...rowWeights];
    const pairSum = (baseWeights[rowBoundaryIdx] ?? 1) + (baseWeights[rowBoundaryIdx + 1] ?? 1);
    const totalH = baseWeights.reduce((a, b) => a + b, 0);
    const onMove = (ev: MouseEvent) => {
      const dyFrac = ((ev.clientY - startY) / box.height) * totalH;
      const hA = Math.max(0.3, Math.min(pairSum - 0.3, (baseWeights[rowBoundaryIdx] ?? 1) + dyFrac));
      const hB = pairSum - hA;
      setRowWeights((prev) => prev.map((w, idx) => (idx === rowBoundaryIdx ? hA : idx === rowBoundaryIdx + 1 ? hB : w)));
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const handleExportImage = () => {
    const raw = chartActionsRef.current?.getChartPictureUrl?.() ?? null;
    if (raw) {
      setSnapshotRawUrl(raw);
      setSnapshotOpen(true);
    } else {
      chartActionsRef.current?.exportImage();
    }
  };

  const handleOpenFloatingPrice = () => {
    setFloatingCardOpen((p) => !p);
  };

  const replayPrice = replayMode
    ? chartActionsRef.current?.getReplayState?.().currentPrice
    : undefined;
  const openUnifiedOrder = React.useMemo(
    () => paperOrders.find((o) => o.symbol === symbol && o.status === "open") ?? null,
    [paperOrders, symbol]
  );
  const openPaperPnl =
    openUnifiedOrder && replayPrice
      ? (openUnifiedOrder.side === "buy"
          ? replayPrice - openUnifiedOrder.entryPrice
          : openUnifiedOrder.entryPrice - replayPrice) * openUnifiedOrder.qty
      : 0;
  const closedOrders = paperOrders.filter((o) => o.status === "closed");
  const wonTrades = closedOrders.filter((o) => (o.realizedPnl ?? 0) > 0).length;

  const openPaperTrade = (side: "long" | "short") => {
    const price = chartActionsRef.current?.getReplayState?.().currentPrice;
    if (!price || price <= 0) return;
    if (openUnifiedOrder) closePaperOrder(openUnifiedOrder.id, price);
    placePaperOrder({
      symbol,
      side: side === "long" ? "buy" : "sell",
      orderType: "market",
      qty: Number((1000 / price).toFixed(6)),
      marketPrice: price,
      note: "Replay",
    });
  };

  const closePaperTrade = () => {
    if (!openUnifiedOrder) return;
    const price = chartActionsRef.current?.getReplayState?.().currentPrice ?? openUnifiedOrder.entryPrice;
    closePaperOrder(openUnifiedOrder.id, price);
  };

  return (
    <div className="flex h-dvh flex-col overflow-x-clip bg-surface text-text ps-[env(safe-area-inset-left)] pe-[env(safe-area-inset-right)]">
      {!zenMode && (
        <TopBar
          onAIAnalysis={() => void runAIAnalysis()}
          onExportImage={handleExportImage}
          onFloatingPrice={handleOpenFloatingPrice}
          watchlistMobileOpen={mobileWatchlistOpen}
          onToggleMobileWatchlist={() => setMobileWatchlistOpen(!mobileWatchlistOpen)}
        />
      )}
      <div className="flex-1 flex overflow-hidden relative" dir={lockTerminalRails ? "ltr" : dir}>
        {!zenMode && <div className="order-0 flex shrink-0"><DrawingRail /></div>}
        <main
          className={`flex-1 min-w-0 relative bg-surface overflow-hidden flex flex-col ${rightRailSide === "start" ? "order-2" : "order-1"}`}
          dir={dir}
        >
          {/* Shared split toolbar only when multi-pane is active; in 1x1 mode these live in the single-row canvas header */}
          {count > 1 && (
          <div className="relative shrink-0 z-20">
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 border-b border-border glass-bar" />
            <div className="relative flex items-center justify-between gap-2 px-2 py-1 text-xs">
            <FoldChip inline />
            {!simpleChartMode && (
            <div className="hidden xl:flex items-center gap-1 px-2 py-0.5 rounded-full border border-border bg-surface text-xs text-muted shrink-0">
              <span>{tx("نطاق AI:", "AI Region:")}</span>
              {([30, 60, 120, 200] as const).map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => {
                    setAiBarsLimit(n);
                    if (aiAnalysis) void runLocalAIScan(undefined, n);
                  }}
                  className={`px-1.5 py-0.5 rounded font-mono tabular-nums ${
                    aiBarsLimit === n ? "bg-accent text-white" : "hover:text-text"
                  }`}
                >
                  {n}
                </button>
              ))}
            </div>
            )}
            <CompareBar
              inline
              symbols={compareSymbols}
              onAdd={(s) => addCompareSymbol(s)}
              onRemove={(s) => removeCompareSymbol(s)}
              maxSymbols={3}
            />
            <div className="hidden md:flex items-center gap-1 rounded-full border border-border bg-surface px-2 py-0.5 text-xs text-muted shrink-0">
                <button
                  type="button"
                  onClick={() => setSyncSplitCrosshair(!syncSplitCrosshair)}
                  className={`px-1.5 py-0.5 rounded font-mono ${syncSplitCrosshair ? "bg-accent/15 text-accent" : "hover:text-text"}`}
                  title={tx("مزامنة المؤشر المتقاطع", "Sync crosshair across panes")}
                >
                  ⊕
                </button>
                <button
                  type="button"
                  onClick={() => setSyncSplitRange(!syncSplitRange)}
                  className={`px-1.5 py-0.5 rounded font-mono ${syncSplitRange ? "bg-accent/15 text-accent" : "hover:text-text"}`}
                  title={tx("مزامنة النطاق الزمني", "Sync time & scroll range")}
                >
                  ↔
                </button>
                <button
                  type="button"
                  onClick={() => setSyncSplitDrawings(!syncSplitDrawings)}
                  className={`px-1.5 py-0.5 rounded font-mono ${syncSplitDrawings ? "bg-accent/15 text-accent" : "hover:text-text"}`}
                  title={tx("مزامنة الرسومات بين اللوحات", "Sync drawings across panes")}
                >
                  ✏
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const next = !syncSplitSymbol;
                    setSyncSplitSymbol(next);
                    if (next) setPaneSymbols((prev) => prev.map(() => symbol));
                  }}
                  className={`px-1.5 py-0.5 rounded font-mono ${syncSplitSymbol ? "bg-accent/15 text-accent" : "hover:text-text"}`}
                  title={tx("مزامنة الرمز عبر اللوحات", "Sync symbol across panes")}
                >
                  ⇄
                </button>
              </div>
            {!aiBannerVisible && (aiAnalysis || aiZones.length > 0) && (
              <button
                type="button"
                onClick={() => setAIBannerVisible(true)}
                className="flex items-center gap-1.5 rounded-full border border-accent/40 bg-accent/10 px-2.5 py-0.5 text-xs font-medium text-accent hover:bg-accent/20 transition-colors shrink-0"
                title={tx("فتح لوحة التحليل الذكي", "Open Chart AI Inspector")}
              >
                <span className="font-mono uppercase">
                  {selectedSchools.length >= SELECTABLE_SCHOOLS.length
                    ? "all"
                    : selectedSchools.length === 1
                      ? aiSchool
                      : `${selectedSchools.length}/${SELECTABLE_SCHOOLS.length}`}
                </span>
                <span>·</span>
                <span className={`font-mono uppercase ${aiAnalysis?.verdictStatus === "mixed" ? "text-amber-400" : ""}`}>
                  {aiAnalysis?.verdictStatus === "mixed" ? tx("متباين", "MIXED") : aiBias}
                </span>
                {aiAnalysis?.confidence ? <span className="font-mono tabular-nums">{aiAnalysis.confidence}%</span> : null}
              </button>
            )}
            </div>
          </div>
          )}

          <div className="flex-1 min-h-0 flex overflow-hidden">
          <div ref={splitContainerRef} dir="ltr" className="flex-1 min-w-0 min-h-0 relative overflow-hidden">
          <RadialToolWheel containerRef={splitContainerRef} />
          {zenMode && (
            <button
              type="button"
              onClick={() => setZenMode(false)}
              className="absolute top-3 start-2 z-40 flex items-center gap-1 rounded-lg border border-accent/40 glass-floating px-2.5 py-1 text-xs text-accent hover:bg-accent hover:text-white transition-colors"
            >
              <Minimize2 className="w-3.5 h-3.5" />
              <span>{tx("خروج من ملء الشاشة", "Exit Fullscreen")}</span>
            </button>
          )}
          <div
            className="absolute inset-0"
            style={{
              display: "grid",
              gridTemplateColumns:
                colWeights.length === cols
                  ? colWeights.map((w) => `minmax(0, ${w.toFixed(3)}fr)`).join(" ")
                  : `repeat(${cols}, minmax(0, 1fr))`,
              gridTemplateRows:
                rowWeights.length === rows
                  ? rowWeights.map((w) => `minmax(0, ${w.toFixed(3)}fr)`).join(" ")
                  : `repeat(${rows}, minmax(0, 1fr))`,
              gap: "1px",
              backgroundColor: "var(--border)",
            }}
          >
            {Array.from({ length: count }).map((_, i) => {
              const paneSym = i === 0 || syncSplitSymbol ? symbol : paneSymbols[i] || symbol;
              const paneTf = i === 0 || linkPaneTimeframe ? timeframe : paneTimeframes[i] || timeframe;
              const isPaneFocused = count === 1 ? i === 0 : i === Math.min(activePaneIndex, count - 1);
              return (
                <div
                  key={i}
                  onMouseDown={() => {
                    if (count > 1 && activePaneIndex !== i) setActivePaneIndex(i);
                  }}
                  className={`relative bg-surface min-w-0 min-h-0 overflow-hidden ${
                    count > 1 && isPaneFocused ? "ring-1 ring-inset ring-accent/70" : ""
                  }`}
                >
                  <KLineChartAdapter
                    paneId={i === 0 ? "mersadx-chart" : `mersadx-chart-${i}`}
                    paneIndex={i}
                    isPrimary={i === 0}
                    isFocusedPane={isPaneFocused}
                    symbol={paneSym}
                    interval={paneTf}
                    chartType={i === 0 ? chartType : paneChartTypes[i] || chartType}
                    headerRight={
                      count === 1 && i === 0 ? (
                        <>
                          <div className="md:hidden">
                            <FoldChip inline />
                          </div>
                          {!simpleChartMode && (
                            <div className="hidden xl:flex items-center gap-1 px-2 py-0.5 rounded-full border border-border bg-surface text-xs text-muted shrink-0">
                              <span>{tx("نطاق AI:", "AI Region:")}</span>
                              {([30, 60, 120, 200] as const).map((n) => (
                                <button
                                  key={n}
                                  type="button"
                                  onClick={() => {
                                    setAiBarsLimit(n);
                                    if (aiAnalysis) void runLocalAIScan(undefined, n);
                                  }}
                                  className={`px-1.5 py-0.5 rounded font-mono tabular-nums ${
                                    aiBarsLimit === n ? "bg-accent text-white" : "hover:text-text"
                                  }`}
                                >
                                  {n}
                                </button>
                              ))}
                            </div>
                          )}
                          <CompareBar
                            inline
                            symbols={compareSymbols}
                            onAdd={(s) => addCompareSymbol(s)}
                            onRemove={(s) => removeCompareSymbol(s)}
                            maxSymbols={3}
                          />
                          {!aiBannerVisible && (aiAnalysis || aiZones.length > 0) && (
                            <button
                              type="button"
                              onClick={() => setAIBannerVisible(true)}
                              className="flex items-center gap-1.5 rounded-full border border-accent/40 bg-accent/10 px-2.5 py-0.5 text-xs font-medium text-accent hover:bg-accent/20 transition-colors shrink-0"
                              title={tx("فتح لوحة التحليل الذكي", "Open Chart AI Inspector")}
                            >
                              <span className="font-mono uppercase">
                                {selectedSchools.length >= SELECTABLE_SCHOOLS.length
                                  ? "all"
                                  : selectedSchools.length === 1
                                    ? aiSchool
                                    : `${selectedSchools.length}/${SELECTABLE_SCHOOLS.length}`}
                              </span>
                              <span>·</span>
                              <span className={`font-mono uppercase ${aiAnalysis?.verdictStatus === "mixed" ? "text-amber-400" : ""}`}>
                                {aiAnalysis?.verdictStatus === "mixed" ? tx("متباين", "MIXED") : aiBias}
                              </span>
                              {aiAnalysis?.confidence ? <span className="font-mono tabular-nums">{aiAnalysis.confidence}%</span> : null}
                            </button>
                          )}
                        </>
                      ) : undefined
                    }
                    paneControls={
                      count > 1 && i > 0 ? (
                        <div className="flex items-center gap-1 liquid-pill rounded-full px-2 py-0.5 text-xs shrink-0">
                          <select
                            value={paneSym}
                            onChange={(e) => {
                              const val = e.target.value;
                              if (syncSplitSymbol) {
                                setSymbol(val);
                                setPaneSymbols((prev) => prev.map(() => val));
                              } else {
                                setPaneSymbols((prev) => prev.map((s, idx) => (idx === i ? val : s)));
                              }
                            }}
                            className="bg-transparent text-text outline-none font-mono"
                            aria-label={`Pane ${i + 1} symbol`}
                          >
                            {Array.from(
                              new Set([
                                paneSym,
                                ...watchlist
                                  .filter((w) => !w.symbol.startsWith("---") && !w.symbol.startsWith("==="))
                                  .map((w) => w.symbol),
                                ...CRYPTO_INDEX_ASSETS.map((a) => a.symbol),
                                ...CRYPTO_ASSETS.map((a) => a.symbol),
                              ])
                            )
                              .slice(0, 48)
                              .map((s) => (
                                <option key={s} value={s}>
                                  {s}
                                </option>
                              ))}
                          </select>
                          <button
                            type="button"
                            onClick={() => {
                              setPaneSymbolTargetIdx(i);
                              setPaneSymbolDraft(paneSym);
                            }}
                            className="px-1 text-xs text-muted hover:text-accent"
                            title={tx("رمز مخصص لهذه اللوحة", "Custom symbol for this pane")}
                            aria-label={tx(`رمز مخصص للوحة ${i + 1}`, `Custom symbol for pane ${i + 1}`)}
                          >
                            ✎
                          </button>
                          {!linkPaneTimeframe && (
                            <select
                              value={paneTf}
                              onChange={(e) => {
                                const val = e.target.value as Timeframe;
                                setPaneTimeframes((prev) => prev.map((tf, idx) => (idx === i ? val : tf)));
                              }}
                              className="bg-transparent text-muted outline-none font-mono border-s border-border ps-1"
                              aria-label={`Pane ${i + 1} timeframe`}
                            >
                              {BINANCE_INTERVALS.map((iv) => (
                                <option key={iv.value} value={iv.value}>
                                  {iv.label}
                                </option>
                              ))}
                            </select>
                          )}
                          <select
                            value={paneChartTypes[i] || chartType}
                            onChange={(e) => {
                              const val = e.target.value as ChartType;
                              setPaneChartTypes((prev) => prev.map((ct, idx) => (idx === i ? val : ct)));
                            }}
                            className="bg-transparent text-muted outline-none border-s border-border ps-1 max-w-[78px]"
                            aria-label={`Pane ${i + 1} chart type`}
                          >
                            {Object.entries(CHART_TYPE_LABELS).map(([v, lbl]) => (
                              <option key={v} value={v}>
                                {lbl[locale]}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            onClick={() => {
                              setPaneIndicators((prev) =>
                                prev.map((arr, idx) =>
                                  idx === i
                                    ? activeIndicators.map((ind) => ({
                                        ...ind,
                                        id: `${ind.id}-p${i}`,
                                      }))
                                    : arr
                                )
                              );
                            }}
                            className="px-1 rounded text-xs text-muted hover:text-accent border-s border-border ps-1"
                            title={tx("مزامنة المؤشرات لهذه اللوحة", "Sync indicators to this pane")}
                          >
                            {tx("مؤشرات", "Ind")} ({paneIndicators[i]?.length ?? activeIndicators.length})
                          </button>
                          <button
                            type="button"
                            onClick={() => setLinkPaneTimeframe(!linkPaneTimeframe)}
                            className={`p-0.5 rounded ${
                              linkPaneTimeframe ? "text-accent" : "text-muted hover:text-text"
                            }`}
                            title={
                              linkPaneTimeframe
                                ? tx("الإطار الزمني مربوط بالرئيسي", "Timeframe linked")
                                : tx("إطار زمني مستقل", "Independent timeframe")
                            }
                            aria-label={tx("ربط الإطار الزمني", "Link timeframe")}
                          >
                            {linkPaneTimeframe ? <Link2 className="w-3 h-3" /> : <Unlink className="w-3 h-3" />}
                          </button>
                        </div>
                      ) : undefined
                    }
                  />
                </div>
              );
            })}
          </div>

          {/* Draggable Grid Column & Row Splitters */}
          {!isMobileViewport && cols > 1 && colWeights.length === cols && (() => {
            const totalW = colWeights.reduce((a, b) => a + b, 0) || cols;
            let acc = 0;
            return Array.from({ length: cols - 1 }).map((_, bIdx) => {
              acc += colWeights[bIdx];
              const pct = (acc / totalW) * 100;
              return (
                <div
                  key={`col-split-${bIdx}`}
                  onMouseDown={(e) => startColDrag(bIdx, e)}
                  className="absolute top-0 bottom-0 w-1.5 -translate-x-1/2 z-30 cursor-col-resize glass-resizer"
                  style={{ left: `${pct}%` }}
                  aria-label="Resize columns"
                />
              );
            });
          })()}
          {!isMobileViewport && rows > 1 && rowWeights.length === rows && (() => {
            const totalH = rowWeights.reduce((a, b) => a + b, 0) || rows;
            let acc = 0;
            return Array.from({ length: rows - 1 }).map((_, bIdx) => {
              acc += rowWeights[bIdx];
              const pct = (acc / totalH) * 100;
              return (
                <div
                  key={`row-split-${bIdx}`}
                  onMouseDown={(e) => startRowDrag(bIdx, e)}
                  className="absolute left-0 right-0 h-1.5 -translate-y-1/2 z-30 cursor-row-resize glass-resizer"
                  style={{ top: `${pct}%` }}
                  aria-label="Resize rows"
                />
              );
            });
          })()}

          <div className="pointer-events-none absolute top-[58px] left-1/2 -translate-x-1/2 z-30 flex flex-col items-center gap-1.5 max-w-[calc(100%-1rem)]">
            {liveViewerRoom && (
              <LiveRoomPanel
                roomId={liveViewerRoom}
                isHost={false}
                roomTitle={liveHostTitle}
                latencyMs={liveLatencyMs}
                isStale={liveStale}
                messages={liveViewerMessages}
                onSendMessage={(text) => {
                  const msg: LiveChatMessage = {
                    id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                    author: profile?.display_name || profile?.username || tx("مشاهد", "Viewer"),
                    text,
                    at: Date.now(),
                    isHost: false,
                  };
                  setLiveViewerMessages((prev) => [...prev.slice(-49), msg]);
                  void liveViewerChRef.current?.send({ type: "broadcast", event: "chat", payload: msg });
                }}
                onCloseOrStop={() => {
                  viewerVoice.leaveVoice();
                  setLiveViewerRoom(null);
                }}
                voice={viewerVoice}
              />
            )}
            {aiAnalysisLoading && (
              <div className="pointer-events-auto flex flex-wrap items-center gap-2 px-3 py-1.5 rounded-lg border border-accent/40 glass-floating text-accent text-xs">
                <span className="animate-spin w-3.5 h-3.5 border-2 border-accent rounded-full border-t-transparent" />
                <span>{tx("تحليل الذكاء الاصطناعي…", "AI Analyzing…")}</span>
              </div>
            )}

            {replayMode && (
              <ChartReplayBar
                replayVisibleCount={replayVisibleCount}
                setReplayVisibleCount={setReplayVisibleCount}
                replayPlaying={replayPlaying}
                setReplayPlaying={setReplayPlaying}
                replaySpeed={replaySpeed}
                setReplaySpeed={setReplaySpeed}
                replayDateInput={replayDateInput}
                setReplayDateInput={setReplayDateInput}
                replayPickingBar={replayPickingBar}
                setReplayPickingBar={setReplayPickingBar}
                replayBlindMode={replayBlindMode}
                setReplayBlindMode={setReplayBlindMode}
                paperOpen={paperOpen}
                setPaperOpen={setPaperOpen}
                replayTesterOpen={replayTesterOpen}
                setReplayTesterOpen={setReplayTesterOpen}
                setReplayMode={setReplayMode}
                chartActionsRef={chartActionsRef}
              />
            )}

            {replayMode && replayTesterOpen && (
              <ReplayIndicatorTester
                open={replayTesterOpen}
                onClose={() => setReplayTesterOpen(false)}
                candles={chartActionsRef.current?.getReplayBars?.() ?? []}
                symbol={symbol}
                speed={replaySpeed}
                onSyncChartBarCount={(countInAll) => {
                  setReplayPlaying(false);
                  setReplayVisibleCount(countInAll);
                }}
              />
            )}

            {replayMode && paperOpen && (
              <div className="pointer-events-auto flex flex-wrap items-center gap-2 px-3 py-1.5 rounded-lg glass-floating text-xs font-mono tabular-nums">
                <span className="text-muted">
                  {tx("الرصيد:", "Bal:")}{" "}
                  <strong className="text-text">${(paperAccount.balance + openPaperPnl).toFixed(2)}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => openPaperTrade("long")}
                  className="px-2 py-0.5 rounded bg-up text-white font-semibold hover:opacity-90"
                >
                  {tx("شراء $1k", "Buy $1k")}
                </button>
                <button
                  type="button"
                  onClick={() => openPaperTrade("short")}
                  className="px-2 py-0.5 rounded bg-down text-white font-semibold hover:opacity-90"
                >
                  {tx("بيع $1k", "Sell $1k")}
                </button>
                {openUnifiedOrder && (
                  <>
                    <span className={openPaperPnl >= 0 ? "text-up" : "text-down"}>
                      {openUnifiedOrder.side.toUpperCase()} {openPaperPnl >= 0 ? "+" : ""}
                      ${openPaperPnl.toFixed(2)}
                    </span>
                    <button
                      type="button"
                      onClick={closePaperTrade}
                      className="px-2 py-0.5 rounded border border-border bg-surface-2 text-text hover:border-accent"
                    >
                      {tx("إغلاق", "Close")}
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => setPaperTerminalOpen(true)}
                  className="text-muted hover:text-accent underline decoration-dotted"
                >
                  {tx("صفقات:", "Trades:")} {closedOrders.length} ·{" "}
                  {closedOrders.length > 0
                    ? `${Math.round((wonTrades / closedOrders.length) * 100)}%`
                    : "0%"}
                </button>
              </div>
            )}

            {selectedDrawingId && (
              <div className="pointer-events-auto">
                <DrawingPropertiesBar inline />
              </div>
            )}
          </div>
          {drawingPropertiesModalOpen && <DrawingPropertiesModal />}
          {justTypeTf && (
            <div
              className="absolute left-1/2 -translate-x-1/2 z-30 rounded-lg border border-accent/40 glass-floating px-3 py-1.5 text-xs flex items-center gap-2"
              style={{ bottom: 48 + barStatsOffsetPx }}
            >
              <span className="text-muted">{tx("الإطار الزمني:", "Timeframe:")}</span>
              <span className="font-mono font-bold text-accent">{justTypeTf}</span>
              <span className="text-xs text-muted">{tx("Enter للتأكيد", "Enter to switch")}</span>
            </div>
          )}

          {floatingCardOpen && (
            <ChartFloatingPip
              pipSymbols={pipSymbols}
              symbol={symbol}
              liveFloatPrice={liveFloatPrice}
              allTickers={allTickers}
              setSymbol={setSymbol}
              addPipSymbol={addPipSymbol}
              removePipSymbol={removePipSymbol}
              onClose={() => setFloatingCardOpen(false)}
            />
          )}

          {paneSymbolTargetIdx !== null && (
            <PaneSymbolModal
              paneIndex={paneSymbolTargetIdx}
              value={paneSymbolDraft}
              onChange={setPaneSymbolDraft}
              onApply={(nextSym) =>
                setPaneSymbols((prev) =>
                  prev.map((s, idx) => (idx === paneSymbolTargetIdx ? nextSym : s))
                )
              }
              onClose={() => setPaneSymbolTargetIdx(null)}
            />
          )}

          {goToDateOpen && (
            <GoToDateModal
              value={goToDateVal}
              onChange={setGoToDateVal}
              onJump={(ts) => chartActionsRef.current?.scrollToTimestamp?.(ts)}
              onClose={() => setGoToDateOpen(false)}
            />
          )}
          {!zenMode && !(isMobileViewport && isMobileLandscape) && (
            <div
              data-testid="chart-floating-overlay"
              className="pointer-events-none absolute inset-x-0 top-0 z-20"
              style={{ bottom: barStatsOffsetPx }}
            >
              <ChartNav floating onOpenGoToDate={() => setGoToDateOpen(true)} />
              <div className="pointer-events-auto absolute bottom-3 md:bottom-9 end-2 md:end-[76px]">
                <ChartSettingsGear />
              </div>
            </div>
          )}
          </div>
          {(aiBannerVisible || aiAnalysis || aiZones.length > 0) && (
            <AIAnalysisBanner
              docked
              bars={aiCandles}
              aiBarsLimit={aiBarsLimit}
              onChangeBarsLimit={setAiBarsLimit}
              aiRegionMode={aiRegionMode}
              onChangeRegionMode={setAiRegionMode}
              customBarRange={customBarRange}
              onChangeCustomBarRange={setCustomBarRange}
              totalAvailableBars={totalAvailableBars}
              onRunLocalScan={(s, l) => void runLocalAIScan(s, l)}
              onEnhanceCloud={() => void runCloudEnhancement()}
            />
          )}
          </div>
          {!zenMode && <StrategyEquityDock />}
          {!zenMode && <DerivativesSubPanes symbol={symbol} timeframe={timeframe} />}
          {!zenMode && (
            <div className="relative shrink-0 z-20 hidden md:block">
              <div aria-hidden="true" className="pointer-events-none absolute inset-0 border-t border-border glass-bar" />
              <div className="relative flex items-center justify-between gap-2 px-2 py-1">
                <DateRangeBar onOpenGoToDate={() => setGoToDateOpen(true)} />
                <ScaleControlsStrip />
              </div>
            </div>
          )}
          {!zenMode && isMobileViewport && (
            <div className="hidden">
              <DateRangeBar onOpenGoToDate={() => setGoToDateOpen(true)} />
            </div>
          )}
          {!zenMode && !onboardingDismissed && !(isMobileViewport && mobileSimpleMode) && (
            <OnboardingChecklist onAIAnalysis={() => void runAIAnalysis()} />
          )}
          {!zenMode && paperTerminalOpen && <PaperTradingPanel livePriceHint={replayPrice} />}
          {snapshotOpen && (
            <SnapshotModal
              open={snapshotOpen}
              rawDataUrl={snapshotRawUrl}
              onClose={() => setSnapshotOpen(false)}
            />
          )}
        </main>
        {!zenMode && (
          <div className={`${rightRailSide === "start" ? "order-1" : "order-2"} flex shrink-0 h-full`}>
            <Watchlist
              mobileOpen={mobileWatchlistOpen}
              onCloseMobile={() => setMobileWatchlistOpen(false)}
            />
          </div>
        )}
      </div>
      {!zenMode && <Footer />}
      <MobileNav />
    </div>
  );
}
