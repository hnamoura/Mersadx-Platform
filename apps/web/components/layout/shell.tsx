"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useChartStore, TIMEZONE_OPTIONS, type AlertCondition, type AISchool, type ChartSnapshot, type RightRailTabId, type TimeZoneOption } from "@/lib/store";
import { getSupabaseClient } from "@/lib/supabase";
import { findSimilarMoments, type SimilarMomentMatch } from "@/lib/similar-moments";
import { useLocale } from "@/lib/locale";
import { useBinanceTickers } from "@/lib/use-binance-tickers";
import { fetchPerpFuturesInfo, type PerpFuturesInfo } from "@/lib/futures";
import type { TickerView } from "@mersadx/shared";
const IndicatorsModal = dynamic(
  () => import("@/components/indicators/IndicatorsModal").then((m) => m.IndicatorsModal),
  { ssr: false }
);
const AlertsModal = dynamic(
  () => import("@/components/indicators/AlertsModal").then((m) => m.AlertsModal),
  { ssr: false }
);
import { DrawingRail } from "@/components/chart/DrawingRail";
import { OrderBookTape } from "@/components/chart/OrderBookTape";
const ScriptEditor = dynamic(
  () => import("@/components/scripting/ScriptEditor").then((m) => m.ScriptEditor),
  { ssr: false }
);
const ShortcutsModal = dynamic(
  () => import("@/components/chart/ShortcutsModal").then((m) => m.ShortcutsModal),
  { ssr: false }
);
import { AssetIcon } from "@/components/ui/AssetIcon";
import { BrandLogo } from "@/components/ui/BrandLogo";
import { MobileBottomSheet } from "@/components/ui/MobileBottomSheet";
import { useIsMobileViewport, useIsMobileLandscape } from "@/lib/mobile-chart-ux";
import { Sparkline } from "@/components/markets/Sparkline";
import { MacroGaugesStrip } from "@/components/markets/MacroGaugesStrip";
import { useToast } from "@/lib/toast";
import { LiveRoomPanel, type LiveChatMessage } from "@/components/chart/LiveRoomPanel";
import { useLiveRoomVoice, type VoiceSignalPayload } from "@/lib/live-voice";
import { computePortfolioSummary, formatPortfolioCsv, resolvePortfolioQuote } from "@/lib/portfolio-utils";
import {
  fetchMarketQuotes,
  fetchMarketNewsPayload,
  fetchMarketFundamentals,
  fetchMarketCalendar,
  fetchCryptoIndicesQuotes,
  fetchUnifiedQuote,
  type MarketNewsArticle,
  type MarketFundamentals,
  type LiveMacroEvent,
} from "@/lib/market-data";
import {
  Sun,
  Moon,
  Search,
  Play,
  Square,
  Undo,
  Redo,
  Plus,
  Cpu,
  Lock,
  Sparkles,
  Camera,
  Check,
  Shield,
  Bell,
  X,
  List,
  BookOpen,
  Keyboard,
  Eye,
  EyeOff,
  Trash2,
  Unlock,
  ChevronDown,
  ChevronUp,
  ChevronLeft,
  ChevronRight,
  Download,
  Star,
  PictureInPicture2,
  Bookmark,
  Maximize2,
  Minimize2,
  Upload,
  Newspaper,
  Pencil,
  Calendar,
  Flag,
  Wallet,
  RefreshCw,
  Clock,
  Cloud,
  Radio,
  History,
  Filter,
  Table2,
  Briefcase,
  Layers,
  HelpCircle,
  User,
  MoreHorizontal,
  Activity,
  Settings,
  Code2,
  Pin,
} from "lucide-react";
import { BINANCE_INTERVALS } from "@mersadx/shared/binance";
import {
  isDelayedSymbol,
  getAssetClassDef,
  detectAssetClass,
  formatAssetPrice,
  formatSignedPercent,
  formatCompactUsd,
  INTERVAL_MS_MAP,
  formatCountdown,
  stripSymbolWorkspaceTag,
  splitSymbolWorkspaceTag,
  isWatchlistSectionEntry,
  parseSymbolDescriptor,
} from "@mersadx/shared";

function getSymbolSourceLabel(
  sym: string,
  tx: (ar: string, en: string) => string
): string {
  const desc = parseSymbolDescriptor(sym);
  if (desc.isCryptoIndex) return tx("مؤشر مباشر", "Crypto Index");
  const exLabels: Record<string, string> = {
    BINANCE: "Binance",
    BINANCEF: "Binance Fut",
    MEXC: "MEXC",
    MEXCF: "MEXC Perp",
    BYBIT: "Bybit",
    OKX: "OKX",
    GATE: "Gate.io",
    CG: "CoinGecko",
    GT: "GeckoTerminal",
  };
  if (desc.exchange && exLabels[desc.exchange]) return exLabels[desc.exchange];
  if (desc.assetClass === "crypto") {
    return desc.sourceKind === "binance_spot" ? "Binance" : tx("كريبتو", "Crypto");
  }
  return tx("متأخر", "Delayed");
}

interface TopBarProps {
  onAIAnalysis?: () => void;
  onExportImage?: () => void;
  onFloatingPrice?: () => void;
  watchlistMobileOpen?: boolean;
  onToggleMobileWatchlist?: () => void;
}

export const CHART_TYPE_LABELS: Record<string, { ar: string; en: string }> = {
  candles: { ar: "شموع يابانية", en: "Candles" },
  "hollow-candles": { ar: "شموع مجوفة (الكل)", en: "Hollow All" },
  "hollow-up": { ar: "مجوفة صاعد", en: "Hollow Up" },
  "hollow-down": { ar: "مجوفة هابط", en: "Hollow Down" },
  ohlc: { ar: "أعمدة OHLC", en: "OHLC Bars" },
  area: { ar: "مساحة", en: "Area" },
  line: { ar: "خط", en: "Line" },
  "line-markers": { ar: "خط بنقاط", en: "Line with Markers" },
  "hlc-area": { ar: "مساحة HLC", en: "HLC Area" },
  columns: { ar: "أعمدة", en: "Columns" },
  "heikin-ashi": { ar: "هايكن آشي", en: "Heikin Ashi" },
  "hollow-heikin": { ar: "هايكن آشي مجوف", en: "Hollow Heikin Ashi" },
  baseline: { ar: "خط الأساس", en: "Baseline" },
  "step-line": { ar: "خط متدرج", en: "Step Line" },
  "smooth-line": { ar: "خط انسيابي", en: "Smooth Line" },
  "histogram-bar": { ar: "هيستوجرام", en: "Histogram" },
  "range-bar": { ar: "أعمدة المدى", en: "Range Bars" },
  "kagi-style": { ar: "كاجي", en: "Kagi" },
  "renko-style": { ar: "رينكو", en: "Renko" },
  "line-break": { ar: "فاصل الخطوط", en: "Line Break" },
  "volume-candles": { ar: "شموع الحجم", en: "Volume Candles" },
  "point-figure": { ar: "النقطة والشكل", en: "Point & Figure" },
};

const CONDITION_SHORT_LABELS: Record<AlertCondition, { ar: string; en: string }> = {
  priceAbove: { ar: "السعر >", en: "Price >" },
  priceBelow: { ar: "السعر <", en: "Price <" },
  cross: { ar: "اختراق", en: "Cross" },
  changeAbove: { ar: "التغيير >", en: "Change >" },
  changeBelow: { ar: "التغيير <", en: "Change <" },
  channelEnter: { ar: "دخول القناة", en: "Enter Channel" },
  channelExit: { ar: "خروج القناة", en: "Exit Channel" },
  drawingTouch: { ar: "ملامسة خط", en: "Drawing Touch" },
  indicatorCross: { ar: "تقاطع مؤشر", en: "Indicator Cross" },
  scriptAlert: { ar: "تنبيه سكربت", en: "Script Alert" },
};

const PLAN_DAILY_QUOTA: Record<string, string> = {
  free: "10",
  pro: "50",
  premium: "∞",
};

export const TopBar: React.FC<TopBarProps> = ({
  onAIAnalysis,
  onExportImage,
  onFloatingPrice,
  watchlistMobileOpen,
  onToggleMobileWatchlist,
}) => {
  const {
    symbol,
    theme,
    setTheme,
    uiDensity,
    setUiDensity,
    timeframe,
    setTimeframe,
    pinnedTimeframes,
    togglePinnedTimeframe,
    chartType,
    setChartType,
    splitLayout,
    setSplitLayout,
    activeIndicators,
    drawings,
    indicatorsModalOpen,
    setIndicatorsModalOpen,
    alertsModalOpen,
    setAlertsModalOpen,
    alerts,
    profile,
    setProfileModalOpen,
    setAuthModalOpen,
    limitNotice,
    clearLimitNotice,
    setSymbolSearchOpen,
    addCustomScriptToChart,
    updateCustomScriptSource,
    editingChartScriptId,
    setEditingChartScriptId,
    aiSchool,
    setAISchool,
    aiZones,
    aiSummaryAr,
    aiSummaryEn,
    aiBannerVisible,
    setAIBannerVisible,
    shortcutsModalOpen,
    setShortcutsModalOpen,
    replayMode,
    setReplayMode,
    replaySpeed,
    setReplaySpeed,
    scriptEditorOpen,
    setScriptEditorOpen,
    setScriptToEdit,
    undo,
    redo,
    canUndo,
    canRedo,
    zenMode,
    setZenMode,
    savedLayouts,
    saveWorkspaceLayout,
    loadWorkspaceLayout,
    deleteWorkspaceLayout,
    simpleChartMode,
    setSimpleChartMode,
    mobileSimpleMode,
    setMobileSimpleMode,
    setMobileDateRangeOpen,
    syncStatus,
    lastSyncedAt,
    forceCloudSync,
    paperTerminalOpen,
    setPaperTerminalOpen,
    chartActionsRef,
  } = useChartStore();
  const { locale, setLocale, dir, tx } = useLocale();
  const { add: addToast } = useToast();

  React.useEffect(() => {
    if (!limitNotice) return;
    const [kind, max] = limitNotice.split(":");
    addToast({
      title: tx("تم الوصول لحد الباقة الحالية", "Plan Limit Reached"),
      description:
        kind === "split"
          ? tx(`الحد الأقصى للشارتات المقسمة هو ${max}. يمكنك الترقية من /plans.`, `Max split panes for your plan is ${max}. Upgrade on /plans.`)
          : tx(`الحد الأقصى للتنبيهات هو ${max}. يمكنك الترقية من /plans.`, `Max alerts for your plan is ${max}. Upgrade on /plans.`),
      type: "error",
      duration: 4500,
    });
    clearLimitNotice();
  }, [limitNotice, clearLimitNotice, addToast, tx]);
  const { allTickers } = useBinanceTickers();
  const [delayedQuote, setDelayedQuote] = React.useState<{ price: number; pct: number } | null>(null);
  const [layoutsOpen, setLayoutsOpen] = React.useState(false);
  const [layoutsPos, setLayoutsPos] = React.useState<{ top: number; left: number }>({ top: 48, left: 16 });
  const [moreTopOpen, setMoreTopOpen] = React.useState(false);
  const [morePos, setMorePos] = React.useState<{ top: number; left: number }>({ top: 48, left: 16 });
  const [liveMenuOpen, setLiveMenuOpen] = React.useState(false);
  const [liveMenuPos, setLiveMenuPos] = React.useState<{ top: number; left: number }>({ top: 48, left: 16 });
  const [aiMenuOpen, setAiMenuOpen] = React.useState(false);
  const [aiMenuPos, setAiMenuPos] = React.useState<{ top: number; left: number }>({ top: 48, left: 16 });
  const [replayMenuOpen, setReplayMenuOpen] = React.useState(false);
  const [replayMenuPos, setReplayMenuPos] = React.useState<{ top: number; left: number }>({ top: 48, left: 16 });
  const [joinRoomInput, setJoinRoomInput] = React.useState("");
  const [layoutName, setLayoutName] = React.useState("");
  const layoutsRef = React.useRef<HTMLDivElement>(null);
  const layoutsMenuRef = React.useRef<HTMLDivElement>(null);
  const moreTopRef = React.useRef<HTMLDivElement>(null);
  const moreMenuRef = React.useRef<HTMLDivElement>(null);
  const liveMenuTriggerRef = React.useRef<HTMLDivElement>(null);
  const liveMenuRef = React.useRef<HTMLDivElement>(null);
  const aiMenuTriggerRef = React.useRef<HTMLDivElement>(null);
  const aiMenuRef = React.useRef<HTMLDivElement>(null);
  const replayMenuTriggerRef = React.useRef<HTMLDivElement>(null);
  const replayMenuRef = React.useRef<HTMLDivElement>(null);
  const headerScrollRef = React.useRef<HTMLDivElement>(null);
  const [hasOverflow, setHasOverflow] = React.useState(false);
  const [similarOpen, setSimilarOpen] = React.useState(false);
  const [similarMatches, setSimilarMatches] = React.useState<SimilarMomentMatch[]>([]);
  const [liveRoomId, setLiveRoomId] = React.useState<string | null>(null);
  const [liveRoomTitle, setLiveRoomTitle] = React.useState<string>("");
  const [liveChatMessages, setLiveChatMessages] = React.useState<LiveChatMessage[]>([]);
  const liveChannelRef = React.useRef<any>(null);
  const [liveChannelObj, setLiveChannelObj] = React.useState<any>(null);
  const liveVoice = useLiveRoomVoice({
    roomId: liveRoomId,
    isHost: true,
    channel: liveChannelObj,
  });
  const liveVoiceRef = React.useRef(liveVoice);
  liveVoiceRef.current = liveVoice;
  const router = useRouter();
  const isMobileLandscape = useIsMobileLandscape();
  const [mobileTfOpen, setMobileTfOpen] = React.useState(false);
  const [mobileOverflowOpen, setMobileOverflowOpen] = React.useState(false);
  const [landscapeChromeRevealed, setLandscapeChromeRevealed] = React.useState(false);

  const handleFindSimilarMoments = () => {
    const snap = chartActionsRef.current?.getSnapshot?.();
    const bars = snap?.bars ?? [];
    const found = findSimilarMoments(bars, 20, 3);
    setSimilarMatches(found);
    setSimilarOpen(true);
  };

  React.useEffect(() => {
    if (!liveRoomId || !liveChannelRef.current) return;
    const sendState = () => {
      try {
        void liveChannelRef.current?.send({
          type: "broadcast",
          event: "state",
          payload: {
            symbol,
            timeframe,
            chartType,
            activeIndicators,
            drawings: drawings.slice(0, 80),
            title: liveRoomTitle || `${symbol} · ${timeframe}`,
            room: liveRoomId,
            updatedAt: Date.now(),
          },
        });
      } catch {
        // ignore offline
      }
    };
    sendState();
    const hb = setInterval(() => {
      sendState();
      const sb = getSupabaseClient();
      if (sb && profile) {
        void sb
          .from("live_rooms")
          .update({ symbol, timeframe, updated_at: new Date().toISOString() })
          .eq("id", liveRoomId)
          .eq("host_id", profile.id);
      }
    }, 10_000);
    return () => clearInterval(hb);
  }, [liveRoomId, liveRoomTitle, symbol, timeframe, chartType, activeIndicators, drawings, profile]);

  React.useEffect(() => {
    return () => {
      const sb = getSupabaseClient();
      if (sb && liveChannelRef.current) {
        liveVoiceRef.current.stopVoice();
        void sb.removeChannel(liveChannelRef.current);
        liveChannelRef.current = null;
        setLiveChannelObj(null);
      }
    };
  }, []);

  const sendLiveChatMessage = (text: string) => {
    if (!liveRoomId || !liveChannelRef.current) return;
    const msg: LiveChatMessage = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      author: profile?.display_name || profile?.username || "Host",
      text,
      at: Date.now(),
      isHost: true,
    };
    setLiveChatMessages((prev) => [...prev.slice(-49), msg]);
    void liveChannelRef.current.send({ type: "broadcast", event: "chat", payload: msg });
  };

  const updateLiveRoomTitle = (nextTitle: string) => {
    setLiveRoomTitle(nextTitle);
    if (!liveRoomId) return;
    const sb = getSupabaseClient();
    if (sb && profile) {
      void sb
        .from("live_rooms")
        .update({ title: nextTitle, updated_at: new Date().toISOString() })
        .eq("id", liveRoomId)
        .eq("host_id", profile.id);
    }
  };

  const handleToggleBroadcast = () => {
    const sb = getSupabaseClient();
    if (liveRoomId) {
      if (sb && liveChannelRef.current) {
        liveVoiceRef.current.stopVoice();
        void sb.removeChannel(liveChannelRef.current);
        liveChannelRef.current = null;
        setLiveChannelObj(null);
      }
      if (sb && profile) {
        void sb
          .from("live_rooms")
          .update({ is_active: false, viewer_count: 0 })
          .eq("id", liveRoomId)
          .eq("host_id", profile.id);
      }
      setLiveRoomId(null);
      setLiveChatMessages([]);
      return;
    }
    const id = Math.random().toString(36).slice(2, 8).toUpperCase();
    const initialTitle = `${symbol} · ${timeframe}`;
    setLiveRoomId(id);
    setLiveRoomTitle(initialTitle);
    setLiveChatMessages([]);
    try {
      const url = `${window.location.origin}/chart?symbol=${encodeURIComponent(symbol)}&interval=${timeframe}&live=${id}`;
      void navigator.clipboard?.writeText(url);
      if (sb && profile) {
        void sb.from("live_rooms").upsert(
          {
            id,
            host_id: profile.id,
            host_name: profile.display_name || profile.username || "Analyst",
            title: initialTitle,
            symbol,
            timeframe,
            is_active: true,
            viewer_count: 1,
          },
          { onConflict: "id" }
        );
      }
      if (sb) {
        const ch = sb.channel(`mersadx-live-${id}`);
        liveChannelRef.current = ch;
        setLiveChannelObj(ch);
        const sendCurrentSnapshot = () => {
          void ch.send({
            type: "broadcast",
            event: "state",
            payload: {
              symbol,
              timeframe,
              chartType,
              activeIndicators,
              drawings: drawings.slice(0, 80),
              title: initialTitle,
              room: id,
              updatedAt: Date.now(),
            },
          });
        };
        ch.on("broadcast", { event: "sync-request" }, () => {
          sendCurrentSnapshot();
          liveVoiceRef.current.announceStatus();
        });
        ch.on("broadcast", { event: "voice-signal" }, ({ payload }: any) => {
          if (payload) liveVoiceRef.current.handleSignal(payload as VoiceSignalPayload);
        });
        ch.on("broadcast", { event: "chat" }, ({ payload }: any) => {
          if (payload?.text && payload?.id) {
            setLiveChatMessages((prev) =>
              prev.some((m) => m.id === payload.id) ? prev : [...prev.slice(-49), payload as LiveChatMessage]
            );
          }
        });
        ch.on("presence", { event: "sync" }, () => {
          if (!sb || !profile) return;
          const presenceMap = ch.presenceState();
          const count = Math.max(1, Object.keys(presenceMap).length);
          void sb
            .from("live_rooms")
            .update({ viewer_count: count, symbol, timeframe })
            .eq("id", id)
            .eq("host_id", profile.id);
        });
        ch.subscribe((st) => {
          if (st === "SUBSCRIBED") {
            sendCurrentSnapshot();
            void ch.track({ host: true, symbol, timeframe });
          }
        });
      }
    } catch {
      // ignore offline broadcast setup
    }
  };

  React.useEffect(() => {
    const el = headerScrollRef.current;
    if (!el) return;
    const check = () => {
      setHasOverflow(el.scrollWidth > el.clientWidth + 4);
    };
    check();
    const obs = typeof ResizeObserver !== "undefined" ? new ResizeObserver(check) : null;
    obs?.observe(el);
    window.addEventListener("resize", check);
    return () => {
      obs?.disconnect();
      window.removeEventListener("resize", check);
    };
  }, [locale, symbol, profile, replayMode, aiZones.length]);

  const closeAllTopPopovers = React.useCallback(() => {
    setLayoutsOpen(false);
    setMoreTopOpen(false);
    setLiveMenuOpen(false);
    setAiMenuOpen(false);
    setReplayMenuOpen(false);
  }, []);

  React.useEffect(() => {
    if (!layoutsOpen && !moreTopOpen && !liveMenuOpen && !aiMenuOpen && !replayMenuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        closeAllTopPopovers();
      }
    };
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        layoutsRef.current &&
        !layoutsRef.current.contains(target) &&
        !layoutsMenuRef.current?.contains(target)
      ) {
        setLayoutsOpen(false);
      }
      if (
        moreTopRef.current &&
        !moreTopRef.current.contains(target) &&
        !moreMenuRef.current?.contains(target)
      ) {
        setMoreTopOpen(false);
      }
      if (
        liveMenuTriggerRef.current &&
        !liveMenuTriggerRef.current.contains(target) &&
        !liveMenuRef.current?.contains(target)
      ) {
        setLiveMenuOpen(false);
      }
      if (
        aiMenuTriggerRef.current &&
        !aiMenuTriggerRef.current.contains(target) &&
        !aiMenuRef.current?.contains(target)
      ) {
        setAiMenuOpen(false);
      }
      if (
        replayMenuTriggerRef.current &&
        !replayMenuTriggerRef.current.contains(target) &&
        !replayMenuRef.current?.contains(target)
      ) {
        setReplayMenuOpen(false);
      }
    };
    const scrollEl = headerScrollRef.current;
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", closeAllTopPopovers);
    scrollEl?.addEventListener("scroll", closeAllTopPopovers, { passive: true });
    document.addEventListener("mousedown", onMouseDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", closeAllTopPopovers);
      scrollEl?.removeEventListener("scroll", closeAllTopPopovers);
      document.removeEventListener("mousedown", onMouseDown);
    };
  }, [layoutsOpen, moreTopOpen, liveMenuOpen, aiMenuOpen, replayMenuOpen, closeAllTopPopovers]);

  const topBarTickerMatch = React.useMemo(() => {
    const base = stripSymbolWorkspaceTag(symbol).toUpperCase();
    return allTickers.find((x) => x.symbol === symbol || x.symbol === base);
  }, [allTickers, symbol]);

  React.useEffect(() => {
    if (topBarTickerMatch) {
      setDelayedQuote(null);
      return;
    }
    let active = true;
    const delayed = isDelayedSymbol(symbol);
    const load = async () => {
      try {
        const q = await fetchUnifiedQuote(symbol);
        if (active && q) setDelayedQuote(q);
      } catch {
        // ignore offline proxy
      }
    };
    void load();
    const id = setInterval(() => void load(), delayed ? 60000 : 20000);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, [symbol, topBarTickerMatch]);

  const headerQuote = React.useMemo(() => {
    if (topBarTickerMatch) {
      return { price: topBarTickerMatch.lastPrice, pct: topBarTickerMatch.priceChangePercent };
    }
    return delayedQuote;
  }, [topBarTickerMatch, delayedQuote]);

  const isAdmin = profile?.role === "admin";
  const activeAlertsCount = alerts.filter((a) => a.active).length;
  const quotaLimit = PLAN_DAILY_QUOTA[profile?.plan_tier ?? "free"] ?? "10";
  const quotaUsed = profile?.ai_daily_used ?? 0;

  return (
    <>
      {indicatorsModalOpen && <IndicatorsModal />}
      {alertsModalOpen && <AlertsModal />}
      {scriptEditorOpen && (
        <ScriptEditor
          open={scriptEditorOpen}
          onClose={() => {
            setScriptEditorOpen(false);
            setScriptToEdit(null);
            setEditingChartScriptId(null);
          }}
          onAddToChart={(payload) => {
            if (editingChartScriptId) {
              updateCustomScriptSource(editingChartScriptId, payload);
              setEditingChartScriptId(null);
            } else {
              addCustomScriptToChart(payload);
            }
          }}
        />
      )}
      {shortcutsModalOpen && <ShortcutsModal />}
      {liveRoomId && (
        <div className="fixed top-14 left-1/2 -translate-x-1/2 z-40 pointer-events-none">
          <LiveRoomPanel
            roomId={liveRoomId}
            isHost
            roomTitle={liveRoomTitle}
            onTitleChange={updateLiveRoomTitle}
            messages={liveChatMessages}
            onSendMessage={sendLiveChatMessage}
            onCloseOrStop={handleToggleBroadcast}
            voice={liveVoice}
          />
        </div>
      )}

      {/* Compact 1-Row Mobile Header (< md) with landscape auto-hide */}
      {isMobileLandscape && !landscapeChromeRevealed ? (
        <button
          type="button"
          data-testid="mobile-landscape-reveal"
          onClick={() => setLandscapeChromeRevealed(true)}
          className="md:hidden fixed top-2 end-2 z-40 min-h-9 px-2.5 rounded-full border border-border bg-surface/90 backdrop-blur text-xs font-mono text-text shadow-md"
          aria-label={tx("إظهار الشريط العلوي", "Show chart controls")}
        >
          {stripSymbolWorkspaceTag(symbol)} · {timeframe} ▾
        </button>
      ) : (
        <div
          data-testid="mobile-topbar"
          className="flex md:hidden min-h-11 pt-[env(safe-area-inset-top)] border-b border-border liquid-glass items-center justify-between gap-1.5 px-2 shrink-0 no-select z-30"
        >
          <button
            type="button"
            data-testid="mobile-symbol-pill"
            onClick={() => setSymbolSearchOpen(true)}
            className="min-h-9 max-w-[46%] flex items-center gap-1.5 rounded-lg border border-border bg-surface-2 px-2 text-xs text-text hover:border-accent transition-colors min-w-0"
            aria-label={tx("بحث عن رمز", "Symbol search")}
          >
            <AssetIcon symbol={symbol} size={16} />
            <span className="font-mono font-semibold truncate">{stripSymbolWorkspaceTag(symbol)}</span>
            {headerQuote && (
              <span
                dir="ltr"
                className={`text-[11px] font-mono tabular-nums shrink-0 ${
                  headerQuote.pct >= 0 ? "text-up" : "text-down"
                }`}
              >
                {formatSignedPercent(headerQuote.pct)}
              </span>
            )}
          </button>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              data-testid="mobile-tf-chip"
              onClick={() => setMobileTfOpen(true)}
              className="min-h-9 min-w-11 px-2.5 rounded-lg border border-border bg-surface-2 font-mono text-xs font-semibold text-text hover:border-accent transition-colors"
              aria-label={tx("الإطار الزمني", "Timeframe")}
            >
              {timeframe}
            </button>

            <button
              type="button"
              data-testid="mobile-ai-btn"
              onClick={() => onAIAnalysis?.()}
              className="min-h-9 px-2.5 rounded-lg border border-accent/40 bg-accent/10 text-accent flex items-center gap-1 text-xs font-semibold hover:bg-accent/20 transition-colors"
              aria-label={tx("تحليل الذكاء الاصطناعي", "AI Analysis")}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>AI</span>
            </button>

            <button
              type="button"
              data-testid="mobile-overflow-btn"
              onClick={() => setMobileOverflowOpen(true)}
              className="min-h-9 min-w-9 rounded-lg border border-border bg-surface-2 text-muted hover:text-text flex items-center justify-center transition-colors"
              aria-label={tx("خيارات الشارت", "More chart actions")}
            >
              <MoreHorizontal className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Mobile Timeframe Picker Bottom Sheet */}
      <MobileBottomSheet
        open={mobileTfOpen}
        onClose={() => setMobileTfOpen(false)}
        title={tx("الإطار الزمني", "Timeframe")}
        testId="mobile-timeframe-sheet"
        dir={dir}
      >
        <div className="p-4 grid grid-cols-4 gap-2 text-xs">
          {(mobileSimpleMode
            ? BINANCE_INTERVALS.filter((iv) => !iv.value.endsWith("s"))
            : BINANCE_INTERVALS
          ).map((iv) => (
            <button
              key={iv.value}
              type="button"
              onClick={() => {
                setTimeframe(iv.value as any);
                setMobileTfOpen(false);
              }}
              className={`min-h-11 rounded-xl border font-mono font-semibold transition-colors ${
                timeframe === iv.value
                  ? "border-accent bg-accent text-white"
                  : "border-border bg-surface-2 text-text hover:border-accent"
              }`}
            >
              {iv.label}
            </button>
          ))}
        </div>
      </MobileBottomSheet>

      {/* Mobile Overflow Menu (⋯) Bottom Sheet */}
      <MobileBottomSheet
        open={mobileOverflowOpen}
        onClose={() => setMobileOverflowOpen(false)}
        title={tx("أدوات الشارت", "Chart Menu")}
        testId="mobile-overflow-sheet"
        dir={dir}
        headerRight={
          isMobileLandscape ? (
            <button
              type="button"
              onClick={() => {
                setMobileOverflowOpen(false);
                setLandscapeChromeRevealed(false);
              }}
              className="min-h-9 px-2.5 rounded-lg border border-border bg-surface-2 text-xs text-muted"
            >
              {tx("إخفاء الشريط", "Hide bar")}
            </button>
          ) : undefined
        }
      >
        <div className="p-4 space-y-3 text-xs">
          {/* 1-Tap Simple vs Advanced Mode */}
          <div className="flex items-center justify-between gap-2 p-3 rounded-xl border border-border bg-surface-2/70">
            <div>
              <div className="font-semibold text-text">
                {mobileSimpleMode ? tx("الوضع البسيط", "Simple Mobile Mode") : tx("الوضع المتقدم", "Advanced Mobile Mode")}
              </div>
              <div className="text-[11px] text-muted">
                {mobileSimpleMode
                  ? tx("واجهة سريعة وهادئة", "Calm, fast chart experience")
                  : tx("كامل أدوات التحليل والسكربت", "Full analytics & tools")}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setMobileSimpleMode(!mobileSimpleMode)}
              className={`min-h-10 px-3 rounded-lg border font-semibold ${
                mobileSimpleMode ? "border-border bg-surface text-text" : "border-accent bg-accent text-white"
              }`}
            >
              {mobileSimpleMode ? tx("متقدم", "Advanced") : tx("بسيط", "Simple")}
            </button>
          </div>

          {/* Chart Type */}
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted font-medium">{tx("نوع الشموع", "Chart Type")}</span>
            <select
              value={chartType}
              onChange={(e) => setChartType(e.target.value as any)}
              className="min-h-10 rounded-lg border border-border bg-surface-2 px-2.5 text-xs text-text outline-none"
              aria-label="Mobile chart type"
            >
              {Object.entries(CHART_TYPE_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label[locale]}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                setMobileOverflowOpen(false);
                setMobileDateRangeOpen(true);
              }}
              className="min-h-11 px-3 rounded-xl border border-border bg-surface text-text flex items-center gap-2"
            >
              <Calendar className="w-4 h-4 text-accent" />
              <span>{tx("نطاق التاريخ", "Date Range")}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMobileOverflowOpen(false);
                setReplayMode(!replayMode);
              }}
              className={`min-h-11 px-3 rounded-xl border flex items-center gap-2 ${
                replayMode ? "border-accent bg-accent/15 text-accent" : "border-border bg-surface text-text"
              }`}
            >
              <Play className="w-4 h-4" />
              <span>{replayMode ? tx("إيقاف الإعادة", "Exit Replay") : tx("وضع الإعادة", "Bar Replay")}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMobileOverflowOpen(false);
                setAlertsModalOpen(true);
              }}
              className="min-h-11 px-3 rounded-xl border border-border bg-surface text-text flex items-center gap-2"
            >
              <Bell className="w-4 h-4 text-accent" />
              <span>{tx("التنبيهات", "Alerts")}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMobileOverflowOpen(false);
                setScriptEditorOpen(true);
              }}
              className="min-h-11 px-3 rounded-xl border border-border bg-surface text-text flex items-center gap-2"
            >
              <Cpu className="w-4 h-4 text-accent" />
              <span>{tx("محرر السكربت", "MersadScript")}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMobileOverflowOpen(false);
                if (onExportImage) onExportImage();
                else chartActionsRef.current?.exportImage();
              }}
              className="min-h-11 px-3 rounded-xl border border-border bg-surface text-text flex items-center gap-2"
            >
              <Camera className="w-4 h-4 text-muted" />
              <span>{tx("لقطة الشارت", "Snapshot")}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMobileOverflowOpen(false);
                setZenMode(!zenMode);
              }}
              className="min-h-11 px-3 rounded-xl border border-border bg-surface text-text flex items-center gap-2"
            >
              {zenMode ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
              <span>{tx("ملء الشاشة", "Fullscreen")}</span>
            </button>
            <button
              type="button"
              onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
              className="min-h-11 px-3 rounded-xl border border-border bg-surface text-text flex items-center gap-2"
            >
              {theme === "dark" ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              <span>{theme === "dark" ? tx("وضع فاتح", "Light") : tx("وضع داكن", "Dark")}</span>
            </button>
            <button
              type="button"
              onClick={() => setLocale(locale === "ar" ? "en" : "ar")}
              className="min-h-11 px-3 rounded-xl border border-border bg-surface text-text flex items-center gap-2 font-mono"
            >
              <span>{locale === "ar" ? "English (EN)" : "العربية (AR)"}</span>
            </button>
          </div>

          {!mobileSimpleMode && (
            <div className="grid grid-cols-2 gap-2 pt-1 border-t border-border/70">
              <button
                type="button"
                onClick={() => {
                  setMobileOverflowOpen(false);
                  setPaperTerminalOpen(!paperTerminalOpen);
                }}
                className="min-h-11 px-3 rounded-xl border border-border bg-surface text-text flex items-center gap-2"
              >
                <Wallet className="w-4 h-4 text-accent" />
                <span>{tx("التداول الورقي", "Paper Trade")}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  void forceCloudSync();
                }}
                className="min-h-11 px-3 rounded-xl border border-border bg-surface text-text flex items-center gap-2"
              >
                <Cloud className="w-4 h-4 text-accent" />
                <span>{tx("مزامنة السحابة", "Cloud Sync")}</span>
              </button>
            </div>
          )}
        </div>
      </MobileBottomSheet>

      <div className="hidden md:flex relative h-10 border-b border-border liquid-glass items-center shrink-0 no-select z-30">
        {hasOverflow && (
          <button
            type="button"
            onClick={() => headerScrollRef.current?.scrollBy({ left: locale === "ar" ? 180 : -180, behavior: "smooth" })}
            className="hidden sm:flex w-6 h-full items-center justify-center border-e border-border bg-surface/95 text-muted hover:text-text shrink-0 z-10"
            aria-label={tx("تمرير الشريط", "Scroll bar")}
            title={tx("تمرير الشريط", "Scroll bar")}
          >
            <ChevronRight className="w-3.5 h-3.5 ltr:rotate-180" />
          </button>
        )}
        <header
          ref={headerScrollRef}
          onWheel={(e) => {
            if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && headerScrollRef.current) {
              headerScrollRef.current.scrollLeft += locale === "ar" ? -e.deltaY : e.deltaY;
            }
          }}
          className="flex-1 min-w-0 h-10 flex items-center justify-between px-2.5 gap-1.5 overflow-x-auto overflow-y-hidden no-scrollbar"
        >
        <div className="flex items-center gap-1.5 shrink-0">
          <Link
            href="/"
            className="flex items-center me-1"
            title={tx("الرئيسية", "Home")}
          >
            <BrandLogo compact className="sm:hidden" />
            <BrandLogo className="hidden sm:inline-flex" />
          </Link>

          <button
            className="flex items-center gap-1.5 rounded-lg border border-border bg-surface-2 px-2 h-7 text-xs text-text hover:border-accent transition-colors"
            aria-label="Symbol search"
            onClick={() => setSymbolSearchOpen(true)}
            title={tx("بحث عن رمز (Ctrl+K)", "Symbol Search (Ctrl+K)")}
          >
            <AssetIcon symbol={symbol} size={16} />
            <span className="font-mono font-semibold">{symbol}</span>
            <Search className="w-3.5 h-3.5 text-muted" />
          </button>

          {headerQuote && (
            <div
              dir="ltr"
              className="hidden md:flex items-center gap-1.5 rounded-lg border border-border bg-surface-2/80 px-2 h-7 font-mono tabular-nums text-xs shrink-0"
            >
              <span className="text-text font-semibold tabular-nums">
                {formatAssetPrice(headerQuote.price, symbol)}
              </span>
              <span
                className={`px-1.5 py-0.5 rounded text-xs font-semibold tabular-nums ${
                  headerQuote.pct >= 0
                    ? "bg-up/15 text-up"
                    : "bg-down/15 text-down"
                }`}
              >
                {formatSignedPercent(headerQuote.pct)}
              </span>
            </div>
          )}

          {isDelayedSymbol(symbol) && (
            <span
              className="hidden lg:flex items-center gap-1 rounded-lg border border-amber-500/60 bg-amber-500/10 px-2 h-7 text-xs font-medium text-amber-500"
              title={`${
                locale === "ar"
                  ? getAssetClassDef(detectAssetClass(symbol)).labelAr
                  : getAssetClassDef(detectAssetClass(symbol)).labelEn
              } — ${tx("بيانات متأخرة", "Delayed Data")}`}
              aria-label={tx("بيانات متأخرة", "Delayed Data")}
            >
              <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
              {tx("متأخر", "Delayed")}
            </span>
          )}

          <div className="hidden xl:flex items-center gap-0.5 shrink-0">
            {pinnedTimeframes.map((tf) => (
              <button
                key={tf}
                type="button"
                onClick={() => setTimeframe(tf)}
                className={`px-2 h-7 rounded-lg border text-xs font-mono tabular-nums transition-colors ${
                  timeframe === tf
                    ? "border-accent bg-accent text-white"
                    : "border-border bg-surface-2 text-muted hover:text-text"
                }`}
                title={tx(`تبديل إلى ${tf}`, `Switch to ${tf}`)}
              >
                {tf}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-0.5 shrink-0">
            <select
              className="rounded-lg border border-border bg-surface-2 px-2 h-7 text-xs text-text outline-none"
              value={timeframe}
              onChange={(e) => setTimeframe(e.target.value as any)}
              aria-label="Timeframe"
            >
              {BINANCE_INTERVALS.map((iv) => (
                <option key={iv.value} value={iv.value}>
                  {iv.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => togglePinnedTimeframe(timeframe)}
              className={`hidden xl:flex w-7 h-7 rounded-lg border items-center justify-center transition-colors ${
                pinnedTimeframes.includes(timeframe)
                  ? "border-amber-500/50 bg-amber-500/10 text-amber-400"
                  : "border-border bg-surface-2 text-muted hover:text-text"
              }`}
              title={
                pinnedTimeframes.includes(timeframe)
                  ? tx("إلغاء تثبيت الإطار الزمني", "Unpin timeframe")
                  : tx("تثبيت الإطار الزمني (حتى 3)", "Pin timeframe (up to 3)")
              }
              aria-label={tx("تثبيت الإطار الزمني", "Pin timeframe")}
            >
              <Star
                className="w-3.5 h-3.5"
                fill={pinnedTimeframes.includes(timeframe) ? "currentColor" : "none"}
              />
            </button>
          </div>

          <select
            className="hidden sm:block rounded-lg border border-border bg-surface-2 px-2 h-7 text-xs text-text outline-none"
            value={chartType}
            onChange={(e) => setChartType(e.target.value as any)}
            aria-label="Chart type"
          >
            {Object.entries(CHART_TYPE_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label[locale]}
              </option>
            ))}
          </select>

          <button
            className="flex items-center gap-1.5 rounded-lg border border-border bg-surface-2 px-2 h-7 text-xs text-muted hover:text-text transition-colors"
            onClick={() => setIndicatorsModalOpen(true)}
            aria-label={`${tx("المؤشرات", "Indicators")} (${activeIndicators.length})`}
            title={`${tx("المؤشرات", "Indicators")} (${activeIndicators.length})`}
          >
            <Plus className="w-3.5 h-3.5" />
            <span className="hidden md:inline">{tx("المؤشرات", "Indicators")}</span>
            {activeIndicators.length > 0 && (
              <span className="px-1.5 rounded-full bg-accent text-white text-xs font-mono tabular-nums">
                {activeIndicators.length}
              </span>
            )}
          </button>

          <button
            className="flex items-center gap-1.5 rounded-lg border border-border bg-surface-2 px-2 h-7 text-xs text-muted hover:text-text transition-colors"
            onClick={() => setScriptEditorOpen(true)}
            aria-label={tx("فتح محرر السكربت", "Open Script Editor")}
            title={tx("محرر السكربت", "Script Editor")}
          >
            <Cpu className="w-3.5 h-3.5" />
            <span className="hidden md:inline">{tx("سكريبت", "Script")}</span>
          </button>

          <select
            className="hidden lg:block rounded-lg border border-border bg-surface-2 px-2 h-7 text-xs text-muted outline-none"
            value={splitLayout}
            onChange={(e) => setSplitLayout(e.target.value as any)}
            aria-label="Split layout"
            title={tx("تقسيم الشاشة", "Split layout")}
          >
            <option value="1x1">1x1</option>
            <option value="1x2">1x2</option>
            <option value="2x1">2x1</option>
            <option value="2x2">2x2</option>
            <option value="1x3">1x3</option>
            <option value="2x3">2x3</option>
            <option value="3x2">3x2</option>
            <option value="4x2">4x2 (8)</option>
          </select>

          <div ref={layoutsRef} className="relative hidden md:block">
            <button
              type="button"
              onClick={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                const left = Math.min(window.innerWidth - 268, Math.max(8, rect.left));
                setLayoutsPos({ top: rect.bottom + 6, left });
                setLayoutsOpen((p) => !p);
                setMoreTopOpen(false);
              }}
              className="flex items-center gap-1 rounded-lg border border-border bg-surface-2 px-2 h-7 text-xs text-muted hover:text-text transition-colors"
              title={tx("المساحات المحفوظة", "Saved Layouts")}
              aria-label={tx("المساحات المحفوظة", "Saved Layouts")}
            >
              <Bookmark className="w-3.5 h-3.5" />
              <span className="hidden 2xl:inline">{tx("تخطيطات", "Layouts")}</span>
              {savedLayouts.length > 0 && (
                <span className="font-mono text-xs text-accent">{savedLayouts.length}</span>
              )}
            </button>
            {layoutsOpen &&
              typeof document !== "undefined" &&
              createPortal(
                <div
                  ref={layoutsMenuRef}
                  dir={dir}
                  style={{ top: layoutsPos.top, left: layoutsPos.left }}
                  className="fixed z-[90] w-64 max-h-[70vh] overflow-y-auto rounded-xl liquid-panel p-2.5 space-y-2 text-xs shadow-2xl"
                >
                  <div className="flex items-center justify-between font-semibold text-text">
                    <span>{tx("تخطيطات مساحة العمل", "Workspace Layouts")}</span>
                    <button
                      type="button"
                      onClick={() => setLayoutsOpen(false)}
                      className="min-w-7 min-h-7 flex items-center justify-center rounded text-muted hover:text-text"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!layoutName.trim()) return;
                      saveWorkspaceLayout(layoutName);
                      setLayoutName("");
                    }}
                    className="flex items-center gap-1"
                  >
                    <input
                      type="text"
                      value={layoutName}
                      onChange={(e) => setLayoutName(e.target.value)}
                      placeholder={tx("اسم التخطيط…", "Layout name…")}
                      className="flex-1 min-w-0 rounded border border-border bg-surface-2 px-2 py-1 text-xs text-text outline-none focus:border-accent"
                    />
                    <button
                      type="submit"
                      className="px-2.5 py-1 rounded bg-accent text-white text-xs font-medium hover:bg-accent-hover"
                    >
                      {tx("حفظ", "Save")}
                    </button>
                  </form>
                  <div className="max-h-44 overflow-y-auto space-y-1">
                    {savedLayouts.length === 0 ? (
                      <div className="text-xs text-muted py-2 text-center">
                        {tx("لا توجد تخطيطات محفوظة", "No saved layouts yet")}
                      </div>
                    ) : (
                      savedLayouts.map((lay) => (
                        <div
                          key={lay.id}
                          className="flex items-center justify-between gap-1 rounded border border-border bg-surface-2 px-2 py-1"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              loadWorkspaceLayout(lay.id);
                              setLayoutsOpen(false);
                            }}
                            className="flex-1 min-w-0 text-start hover:text-accent"
                          >
                            <div className="font-medium text-text truncate">{lay.name}</div>
                            <div dir="ltr" className="text-xs font-mono text-muted">
                              {lay.symbol} · {lay.timeframe} · {lay.activeIndicators.length} ind
                            </div>
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteWorkspaceLayout(lay.id)}
                            className="min-w-7 min-h-7 flex items-center justify-center text-muted hover:text-down"
                            aria-label={tx("حذف التخطيط", "Delete layout")}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                </div>,
                document.body
              )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {(layoutsOpen || moreTopOpen || liveMenuOpen || aiMenuOpen || replayMenuOpen) &&
            typeof document !== "undefined" &&
            createPortal(
              <div
                data-popover-backdrop="true"
                className="fixed inset-0 z-[85] bg-transparent"
                onMouseDown={(e) => {
                  e.stopPropagation();
                  closeAllTopPopovers();
                }}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
              />,
              document.body
            )}

          <button
            type="button"
            onClick={() => setSimpleChartMode(!simpleChartMode)}
            className={`hidden md:flex items-center gap-1 rounded-lg border px-2 h-7 text-xs font-medium transition-colors ${
              simpleChartMode
                ? "border-accent bg-accent/15 text-accent"
                : "border-border bg-surface-2 text-muted hover:text-text"
            }`}
            title={tx("التبديل بين الوضع البسيط والمتقدم", "Toggle Simple / Advanced Mode")}
          >
            <span>{simpleChartMode ? tx("بسيط", "Simple") : tx("متقدم", "Pro")}</span>
          </button>

          {/* Grouped Dropdown 1: Live & Followers */}
          {!simpleChartMode && (
            <div ref={liveMenuTriggerRef} className="relative hidden md:block">
              <button
                type="button"
                onClick={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  const left = Math.min(window.innerWidth - 256, Math.max(8, rect.left));
                  setLiveMenuPos({ top: rect.bottom + 6, left });
                  const next = !liveMenuOpen;
                  closeAllTopPopovers();
                  setLiveMenuOpen(next);
                }}
                aria-expanded={liveMenuOpen}
                aria-label={tx("البث والمتابعون", "Live & Followers")}
                className={`flex items-center gap-1 rounded-lg border px-2 h-7 text-xs font-medium transition-colors ${
                  liveRoomId || liveMenuOpen
                    ? "border-accent bg-accent/15 text-accent"
                    : "border-border bg-surface-2 text-muted hover:text-text"
                }`}
              >
                <Radio className={`w-3.5 h-3.5 ${liveRoomId ? "text-down animate-pulse" : ""}`} />
                <span>{tx("بث", "Live")}</span>
                <ChevronDown className={`w-3 h-3 transition-transform ${liveMenuOpen ? "rotate-180" : ""}`} />
              </button>
              {liveMenuOpen &&
                typeof document !== "undefined" &&
                createPortal(
                  <div
                    ref={liveMenuRef}
                    dir={dir}
                    style={{ top: liveMenuPos.top, left: liveMenuPos.left }}
                    className="fixed z-[90] w-60 rounded-xl border border-border liquid-panel p-2 space-y-1.5 text-xs shadow-2xl"
                  >
                    <div className="font-semibold text-text px-1.5 pb-1 border-b border-border/60">
                      {tx("البث المباشر والمتابعون", "Live & Followers")}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setLiveMenuOpen(false);
                        handleToggleBroadcast();
                      }}
                      className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-surface-2 text-text"
                    >
                      <Radio className={`w-3.5 h-3.5 ${liveRoomId ? "text-down animate-pulse" : "text-accent"}`} />
                      <span>{liveRoomId ? `${tx("إيقاف البث", "Stop Live")} (${liveRoomId})` : tx("بدء بث مباشر", "Go Live Broadcast")}</span>
                    </button>
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const code = joinRoomInput.trim().toUpperCase();
                        if (!code) return;
                        setLiveMenuOpen(false);
                        setJoinRoomInput("");
                        router.push(`/chart?live=${encodeURIComponent(code)}`);
                      }}
                      className="flex items-center gap-1 px-1"
                    >
                      <input
                        type="text"
                        value={joinRoomInput}
                        onChange={(e) => setJoinRoomInput(e.target.value)}
                        placeholder={tx("رمز غرفة البث…", "Join room code…")}
                        className="flex-1 min-w-0 rounded border border-border bg-surface-2 px-2 py-1 text-xs font-mono text-text outline-none focus:border-accent"
                      />
                      <button type="submit" className="px-2 py-1 rounded bg-accent text-white text-xs">
                        {tx("انضمام", "Join")}
                      </button>
                    </form>
                    <Link
                      href="/live"
                      onClick={() => setLiveMenuOpen(false)}
                      className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-surface-2 text-muted hover:text-text"
                    >
                      <Activity className="w-3.5 h-3.5" />
                      <span>{tx("غرف البث المباشر", "Browse Live Rooms")}</span>
                    </Link>
                    <Link
                      href="/ideas"
                      onClick={() => setLiveMenuOpen(false)}
                      className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-surface-2 text-muted hover:text-text"
                    >
                      <BookOpen className="w-3.5 h-3.5" />
                      <span>{tx("أفكار المتداولين", "Community Ideas")}</span>
                    </Link>
                  </div>,
                  document.body
                )}
            </div>
          )}

          {/* Grouped Dropdown 2: AI & Analysis */}
          <div ref={aiMenuTriggerRef} className="relative">
            <div className="flex items-center">
              <button
                type="button"
                onClick={() => onAIAnalysis?.()}
                className="flex items-center gap-1.5 rounded-s-lg border border-accent/40 bg-accent/10 px-2 h-7 text-xs font-medium text-accent hover:bg-accent/20 transition-colors"
                aria-label={tx("تحليل الذكاء الاصطناعي", "AI Analysis")}
                title={tx("تحليل الذكاء الاصطناعي", "AI Analysis")}
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">AI</span>
                <span className="hidden lg:inline font-mono text-xs uppercase opacity-80">· {aiSchool}</span>
                <span className="hidden xl:inline text-xs font-mono tabular-nums text-muted">
                  {quotaUsed}/{quotaLimit}
                </span>
              </button>
              <button
                type="button"
                onClick={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  const left = Math.min(window.innerWidth - 256, Math.max(8, rect.left - 160));
                  setAiMenuPos({ top: rect.bottom + 6, left });
                  const next = !aiMenuOpen;
                  closeAllTopPopovers();
                  setAiMenuOpen(next);
                }}
                aria-expanded={aiMenuOpen}
                aria-label={tx("قائمة الذكاء والتحليل", "AI & Analysis menu")}
                className="flex items-center justify-center rounded-e-lg border border-s-0 border-accent/40 bg-accent/10 px-1.5 h-7 text-accent hover:bg-accent/20 transition-colors"
              >
                <ChevronDown className={`w-3 h-3 transition-transform ${aiMenuOpen ? "rotate-180" : ""}`} />
              </button>
            </div>
            {aiMenuOpen &&
              typeof document !== "undefined" &&
              createPortal(
                <div
                  ref={aiMenuRef}
                  dir={dir}
                  style={{ top: aiMenuPos.top, left: aiMenuPos.left }}
                  className="fixed z-[90] w-72 rounded-xl border border-border liquid-panel p-2 space-y-1.5 text-xs shadow-2xl"
                >
                  <div className="font-semibold text-text px-1.5 pb-1 border-b border-border/60">
                    {tx("الذكاء الاصطناعي والتحليل", "AI & Analysis")}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setAiMenuOpen(false);
                      onAIAnalysis?.();
                    }}
                    className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg bg-accent/10 hover:bg-accent/20 text-accent font-medium"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>{tx("تشغيل التحليل الآن", "Run Chart AI Scan")}</span>
                  </button>
                  <div className="px-1.5 py-1 space-y-1">
                    <div className="text-[11px] text-muted">{tx("المدرسة التحليلية", "Analysis School")}</div>
                    <div className="grid grid-cols-3 gap-1">
                      {(
                        [
                          "confluence",
                          "elliott",
                          "harmonic",
                          "wyckoff",
                          "patterns",
                          "price_action",
                          "liquidity",
                          "divergence",
                          "volume_profile",
                          "mtf",
                          "regime",
                          "gann_cycles",
                          "smc",
                          "ict",
                          "fibonacci",
                          "sr",
                        ] as AISchool[]
                      ).map((sc) => (
                        <button
                          key={sc}
                          type="button"
                          onClick={() => setAISchool(sc)}
                          title={sc}
                          className={`px-1.5 py-0.5 rounded border text-[10px] font-mono uppercase truncate ${
                            aiSchool === sc
                              ? "border-accent bg-accent text-white"
                              : "border-border bg-surface-2 text-muted hover:text-text"
                          }`}
                        >
                          {sc}
                        </button>
                      ))}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setAiMenuOpen(false);
                      handleFindSimilarMoments();
                    }}
                    className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-surface-2 text-text"
                  >
                    <History className="w-3.5 h-3.5 text-accent" />
                    <span>{tx("لحظات تاريخية مشابهة", "Similar Moments")}</span>
                  </button>
                  {(aiZones.length > 0 || aiSummaryAr || aiSummaryEn) && (
                    <button
                      type="button"
                      onClick={() => {
                        setAiMenuOpen(false);
                        setAIBannerVisible(!aiBannerVisible);
                      }}
                      className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-surface-2 text-text"
                    >
                      <BookOpen className="w-3.5 h-3.5 text-accent" />
                      <span>{aiBannerVisible ? tx("إخفاء لوحة AI", "Hide AI Inspector") : tx("عرض آخر تحليل AI", "Show Last AI")}</span>
                    </button>
                  )}
                  <Link
                    href="/ai"
                    onClick={() => setAiMenuOpen(false)}
                    className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-surface-2 text-muted hover:text-text"
                  >
                    <Cpu className="w-3.5 h-3.5" />
                    <span>{tx("مركز التحليل الشامل", "Open AI Hub")}</span>
                  </Link>
                </div>,
                document.body
              )}
          </div>

          {/* Grouped Dropdown 3: Replay & Backtest */}
          <div ref={replayMenuTriggerRef} className="relative hidden sm:block">
            <button
              type="button"
              onClick={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                const left = Math.min(window.innerWidth - 256, Math.max(8, rect.left - 110));
                setReplayMenuPos({ top: rect.bottom + 6, left });
                const next = !replayMenuOpen;
                closeAllTopPopovers();
                setReplayMenuOpen(next);
              }}
              aria-expanded={replayMenuOpen}
              aria-label={tx("الإعادة والاختبار الخلفي", "Replay & Backtest")}
              className={`flex items-center gap-1 rounded-lg border px-2 h-7 text-xs font-medium transition-colors ${
                replayMode || replayMenuOpen
                  ? "border-accent bg-accent/15 text-accent"
                  : "border-border bg-surface-2 text-muted hover:text-text"
              }`}
            >
              {replayMode ? <Square className="w-3 h-3" /> : <Play className="w-3 h-3" />}
              <span className="hidden lg:inline">{tx("إعادة", "Replay")}</span>
              <ChevronDown className={`w-3 h-3 transition-transform ${replayMenuOpen ? "rotate-180" : ""}`} />
            </button>
            {replayMenuOpen &&
              typeof document !== "undefined" &&
              createPortal(
                <div
                  ref={replayMenuRef}
                  dir={dir}
                  style={{ top: replayMenuPos.top, left: replayMenuPos.left }}
                  className="fixed z-[90] w-60 rounded-xl border border-border liquid-panel p-2 space-y-1.5 text-xs shadow-2xl"
                >
                  <div className="font-semibold text-text px-1.5 pb-1 border-b border-border/60">
                    {tx("الإعادة والاختبار الخلفي", "Replay & Backtest")}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setReplayMode(!replayMode);
                      setReplayMenuOpen(false);
                    }}
                    className="w-full flex items-center justify-between px-2 py-1.5 rounded-lg hover:bg-surface-2 text-text"
                  >
                    <span className="flex items-center gap-2">
                      {replayMode ? <Square className="w-3.5 h-3.5 text-down" /> : <Play className="w-3.5 h-3.5 text-accent" />}
                      <span>{replayMode ? tx("إيقاف الإعادة", "Exit Replay Mode") : tx("تشغيل وضع الإعادة", "Start Bar Replay")}</span>
                    </span>
                  </button>
                  <div className="flex items-center justify-between px-2 py-1">
                    <span className="text-muted">{tx("السرعة", "Speed")}</span>
                    <div className="flex items-center gap-1">
                      {([1, 5, 10, 25] as const).map((sp) => (
                        <button
                          key={sp}
                          type="button"
                          onClick={() => setReplaySpeed(sp)}
                          className={`px-1.5 py-0.5 rounded font-mono text-[11px] ${
                            replaySpeed === sp ? "bg-accent text-white" : "bg-surface-2 text-muted hover:text-text"
                          }`}
                        >
                          {sp}x
                        </button>
                      ))}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setPaperTerminalOpen(!paperTerminalOpen);
                      setReplayMenuOpen(false);
                    }}
                    className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-surface-2 text-text"
                  >
                    <Wallet className="w-3.5 h-3.5 text-accent" />
                    <span>{paperTerminalOpen ? tx("إخفاء منصة التداول الورقي", "Hide Paper Terminal") : tx("فتح منصة التداول الورقي", "Open Paper Terminal")}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setScriptEditorOpen(true);
                      setReplayMenuOpen(false);
                    }}
                    className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-surface-2 text-text"
                  >
                    <Code2 className="w-3.5 h-3.5 text-accent" />
                    <span>{tx("مختبر الاستراتيجيات والسكربت", "Strategy Tester & Scripts")}</span>
                  </button>
                </div>,
                document.body
              )}
          </div>

          <div ref={moreTopRef} className="relative hidden md:block">
            <button
              type="button"
              onClick={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                const left = Math.min(window.innerWidth - 240, Math.max(8, rect.left));
                setMorePos({ top: rect.bottom + 6, left });
                const next = !moreTopOpen;
                closeAllTopPopovers();
                setMoreTopOpen(next);
              }}
              className="h-7 px-1.5 rounded-lg border border-border bg-surface-2 text-muted hover:text-text flex items-center gap-0.5 text-xs transition-colors"
              title={tx("أدوات إضافية", "More Workspace Tools")}
              aria-label={tx("أدوات إضافية", "More Workspace Tools")}
            >
              <MoreHorizontal className="w-4 h-4" />
              <ChevronDown className={`w-3 h-3 transition-transform ${moreTopOpen ? "rotate-180" : ""}`} />
            </button>
            {moreTopOpen &&
              typeof document !== "undefined" &&
              createPortal(
                <div
                  ref={moreMenuRef}
                  dir={dir}
                  style={{ top: morePos.top, left: morePos.left }}
                  className="fixed z-[90] w-60 rounded-xl border border-border liquid-panel p-1.5 space-y-1 text-xs shadow-2xl"
                >
                  <div className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg bg-surface-2/60">
                    <span className="text-muted font-medium">{tx("راحة الخط", "Text Comfort")}</span>
                    <div className="flex items-center gap-1" role="group" aria-label={tx("كثافة وحجم الخط", "Text comfort density")}>
                      {(
                        [
                          { id: "compact", label: "A-" },
                          { id: "comfortable", label: "A" },
                          { id: "large", label: "A+" },
                        ] as const
                      ).map((d) => (
                        <button
                          key={d.id}
                          type="button"
                          onClick={() => setUiDensity(d.id)}
                          aria-pressed={uiDensity === d.id}
                          className={`min-w-7 min-h-7 px-2 rounded border text-xs font-semibold transition-colors ${
                            uiDensity === d.id
                              ? "bg-accent border-accent text-white"
                              : "border-border bg-surface text-muted hover:text-text"
                          }`}
                        >
                          {d.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  {!simpleChartMode && (
                    <button
                      type="button"
                      onClick={() => {
                        setMoreTopOpen(false);
                        handleFindSimilarMoments();
                      }}
                      className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-surface-2 text-text"
                    >
                      <History className="w-3.5 h-3.5 text-accent" />
                      <span>{tx("لحظات تاريخية مشابهة", "Similar Moments")}</span>
                    </button>
                  )}
                  {!simpleChartMode && (
                    <button
                      type="button"
                      onClick={() => {
                        setMoreTopOpen(false);
                        handleToggleBroadcast();
                      }}
                      className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-surface-2 text-text"
                    >
                      <Radio className={`w-3.5 h-3.5 ${liveRoomId ? "text-down animate-pulse" : "text-muted"}`} />
                      <span>{liveRoomId ? `${tx("إيقاف البث", "Stop Live")} (${liveRoomId})` : tx("بث مباشر للشارت", "Go Live Broadcast")}</span>
                    </button>
                  )}
                  {onFloatingPrice && (
                    <button
                      type="button"
                      onClick={() => {
                        setMoreTopOpen(false);
                        onFloatingPrice();
                      }}
                      className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-surface-2 text-text"
                    >
                      <PictureInPicture2 className="w-3.5 h-3.5 text-muted" />
                      <span>{tx("نافذة السعر العائم", "Floating Price")}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setMoreTopOpen(false);
                      setZenMode(!zenMode);
                    }}
                    className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-surface-2 text-text"
                  >
                    {zenMode ? <Minimize2 className="w-3.5 h-3.5 text-muted" /> : <Maximize2 className="w-3.5 h-3.5 text-muted" />}
                    <span>{tx("وضع التركيز / ملء الشاشة", "Fullscreen / Zen")}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMoreTopOpen(false);
                      setShortcutsModalOpen(true);
                    }}
                    className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-surface-2 text-text"
                  >
                    <Keyboard className="w-3.5 h-3.5 text-muted" />
                    <span>{tx("اختصارات لوحة المفاتيح", "Shortcuts (?)")}</span>
                  </button>
                </div>,
                document.body
              )}
          </div>

          <div className="w-px h-4 bg-border/60 mx-0.5 hidden sm:block" />

          <button
            onClick={() => setReplayMode(!replayMode)}
            className={`h-7 w-7 rounded-lg border flex items-center justify-center transition-colors ${
              replayMode
                ? "border-accent bg-accent/15 text-accent"
                : "border-transparent text-muted hover:text-text hover:bg-surface-2"
            }`}
            aria-label="Replay mode"
            title={replayMode ? tx("إيقاف الإعادة", "Exit Replay") : tx("وضع الإعادة", "Replay Mode")}
          >
            {replayMode ? <Square className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
          </button>

          <button
            onClick={() => setAlertsModalOpen(true)}
            className="relative h-7 w-7 rounded-lg flex items-center justify-center text-muted hover:text-text hover:bg-surface-2 transition-colors"
            aria-label="Open alerts"
            title={tx("تنبيهات السعر", "Price Alerts")}
          >
            <Bell className="w-3.5 h-3.5" />
            {activeAlertsCount > 0 && (
              <span className="absolute -top-1 -end-1 min-w-[16px] h-[16px] px-1 rounded-full bg-accent text-white text-[10px] flex items-center justify-center font-mono tabular-nums leading-none">
                {activeAlertsCount}
              </span>
            )}
          </button>

          <button
            onClick={undo}
            disabled={!canUndo}
            className="hidden sm:flex h-7 w-7 rounded-lg items-center justify-center text-muted hover:text-text hover:bg-surface-2 disabled:opacity-40 transition-colors"
            aria-label="Undo"
            title={tx("تراجع", "Undo")}
          >
            <Undo className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={redo}
            disabled={!canRedo}
            className="hidden sm:flex h-7 w-7 rounded-lg items-center justify-center text-muted hover:text-text hover:bg-surface-2 disabled:opacity-40 transition-colors"
            aria-label="Redo"
            title={tx("إعادة", "Redo")}
          >
            <Redo className="w-3.5 h-3.5" />
          </button>

          <button
            onClick={() => setPaperTerminalOpen(!paperTerminalOpen)}
            className={`hidden sm:flex items-center justify-center rounded-lg border h-7 w-7 text-xs transition-colors ${
              paperTerminalOpen
                ? "border-accent bg-accent/15 text-accent"
                : "border-border bg-surface-2 text-muted hover:text-text"
            }`}
            aria-label={tx("التداول التجريبي", "Toggle Paper Trading")}
            title={tx("منصة التداول التجريبي", "Paper Trading Terminal")}
          >
            <Wallet className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => void forceCloudSync()}
            className={`hidden sm:flex items-center gap-1 rounded-lg border px-2 h-7 text-xs transition-colors ${
              syncStatus === "error"
                ? "border-down bg-down/15 text-down"
                : syncStatus === "saved"
                ? "border-border bg-surface-2 text-up hover:border-accent"
                : "border-border bg-surface-2 text-muted hover:text-text"
            }`}
            aria-label={tx("مزامنة السحابة", "Cloud Sync")}
            title={
              syncStatus === "error"
                ? tx("فشلت المزامنة — اضغط لإعادة المحاولة", "Sync failed — click to retry")
                : lastSyncedAt
                ? `${tx("آخر مزامنة:", "Last synced:")} ${new Date(lastSyncedAt).toLocaleTimeString()}`
                : tx("مزامنة الإعدادات مع السحابة", "Sync workspace & preferences to cloud")
            }
          >
            {syncStatus === "syncing" ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin text-accent" />
            ) : syncStatus === "error" ? (
              <RefreshCw className="w-3.5 h-3.5 text-down" />
            ) : (
              <Cloud className="w-3.5 h-3.5" />
            )}
            <span className="hidden lg:inline">
              {syncStatus === "error"
                ? tx("إعادة", "Retry")
                : syncStatus === "saved"
                ? tx("مُزامَن", "Synced")
                : tx("مزامنة", "Sync Now")}
            </span>
          </button>

          <button
            onClick={() => (onExportImage ? onExportImage() : chartActionsRef.current?.exportImage())}
            className="rounded-lg border border-border bg-surface-2 h-7 w-7 flex items-center justify-center text-muted hover:text-text transition-colors"
            aria-label={tx("تصدير الصورة", "Export image")}
            title={tx("تصدير الصورة", "Export chart image")}
          >
            <Camera className="w-3.5 h-3.5" />
          </button>

          {onToggleMobileWatchlist && (
            <button
              onClick={onToggleMobileWatchlist}
              className={`md:hidden rounded-lg border h-7 w-7 flex items-center justify-center transition-colors ${
                watchlistMobileOpen
                  ? "border-accent bg-accent/15 text-accent"
                  : "border-border bg-surface-2 text-muted hover:text-text"
              }`}
              aria-label={tx("عرض قائمة المراقبة", "Toggle Watchlist drawer")}
              title={tx("قائمة المراقبة", "Watchlist")}
            >
              <List className="w-3.5 h-3.5" />
            </button>
          )}

          <button
            onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
            className="rounded-lg border border-border bg-surface-2 h-7 w-7 flex items-center justify-center text-muted hover:text-text transition-colors"
            aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
            title={theme === "dark" ? tx("الوضع الفاتح", "Light mode") : tx("الوضع الداكن", "Dark mode")}
          >
            {theme === "dark" ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
          </button>

          <button
            onClick={() => setLocale(locale === "ar" ? "en" : "ar")}
            className="rounded-lg border border-border bg-surface-2 px-2 h-7 text-xs font-medium text-muted hover:text-text transition-colors"
            aria-label={locale === "ar" ? "Switch to English" : "Switch to Arabic"}
            title={locale === "ar" ? "English" : "العربية"}
          >
            {locale === "ar" ? "EN" : "AR"}
          </button>

          {isAdmin && (
            <button
              onClick={() => router.push("/admin")}
              className="rounded-lg border border-accent/60 bg-accent/10 h-7 w-7 flex items-center justify-center text-accent hover:bg-accent/20 transition-colors"
              aria-label={tx("لوحة الإدارة", "Admin")}
              title={tx("لوحة الإدارة", "Admin")}
            >
              <Shield className="w-3.5 h-3.5" />
            </button>
          )}

          {profile ? (
            <button
              onClick={() => setProfileModalOpen(true)}
              className="flex items-center gap-1 rounded-lg border border-border bg-surface-2 px-2 h-7 text-xs text-muted hover:text-text hover:border-accent transition-colors"
              aria-label={tx("ملف الحساب والإعدادات", "Profile & Settings")}
              title={tx("ملف الحساب والإعدادات", "Profile & Settings")}
            >
              <span className="hidden md:inline max-w-20 truncate text-text">
                {profile.display_name || profile.username || tx("الحساب", "Account")}
              </span>
              <User className="w-3.5 h-3.5 text-accent" />
            </button>
          ) : (
            <button
              onClick={() => setAuthModalOpen(true)}
              className="flex items-center gap-1 rounded-lg border border-accent/50 bg-accent/10 px-2 h-7 text-xs text-accent hover:bg-accent/20 transition-colors"
              aria-label={tx("تسجيل الدخول", "Sign In")}
              title={tx("تسجيل الدخول", "Sign In")}
            >
              <Lock className="w-3.5 h-3.5" />
              <span className="hidden md:inline">{tx("دخول", "Sign In")}</span>
            </button>
          )}
        </div>
      </header>
        {hasOverflow && (
          <button
            type="button"
            onClick={() => headerScrollRef.current?.scrollBy({ left: locale === "ar" ? -180 : 180, behavior: "smooth" })}
            className="hidden sm:flex w-6 h-full items-center justify-center border-s border-border bg-surface/95 text-muted hover:text-text shrink-0 z-10"
            aria-label={tx("تمرير الشريط للنهاية", "Scroll bar forward")}
            title={tx("تمرير الشريط", "Scroll bar")}
          >
            <ChevronLeft className="w-3.5 h-3.5 ltr:rotate-180" />
          </button>
        )}
      </div>

      {similarOpen && (
        <div className="fixed inset-0 z-[115] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm" onClick={() => setSimilarOpen(false)}>
          <div
            className="w-full max-w-md rounded-xl border border-border bg-surface p-4 shadow-2xl space-y-3 text-xs"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-border pb-2">
              <div className="flex items-center gap-2 font-bold text-sm text-text">
                <History className="w-4 h-4 text-accent" />
                <span>{tx(`لحظات مشابهة — ${symbol} (${timeframe})`, `Similar Moments — ${symbol} (${timeframe})`)}</span>
              </div>
              <button type="button" onClick={() => setSimilarOpen(false)} className="text-muted hover:text-text">
                <X className="w-4 h-4" />
              </button>
            </div>
            {similarMatches.length === 0 ? (
              <div className="py-6 text-center text-muted">
                {tx(
                  "لم يتم العثور على تطابقات تاريخية قوية ضمن الشموع المحملة.",
                  "No strong fractal shape matches found in loaded candle history."
                )}
              </div>
            ) : (
              <div className="space-y-2">
                {similarMatches.map((m, idx) => (
                  <div key={idx} className="p-2.5 rounded-lg border border-border bg-surface-2 flex items-center justify-between gap-2">
                    <div className="space-y-0.5">
                      <div dir="ltr" className="font-mono font-semibold text-text">
                        #{idx + 1} · {new Date(m.startTime).toLocaleDateString()} → {new Date(m.endTime).toLocaleDateString()}
                      </div>
                      <div className="text-xs font-mono text-muted flex items-center gap-2">
                        <span className="text-accent font-bold">
                          {m.similarityPct.toFixed(1)}% {tx("تطابق", "match")}
                        </span>
                        <span dir="ltr" className={m.forwardReturn5Pct >= 0 ? "text-up" : "text-down"}>
                          +5b: {m.forwardReturn5Pct >= 0 ? "+" : ""}{m.forwardReturn5Pct.toFixed(2)}%
                        </span>
                        <span dir="ltr" className={m.forwardReturn12Pct >= 0 ? "text-up" : "text-down"}>
                          +12b: {m.forwardReturn12Pct >= 0 ? "+" : ""}{m.forwardReturn12Pct.toFixed(2)}%
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        chartActionsRef.current?.scrollToTimestamp?.(m.startTime);
                        setSimilarOpen(false);
                      }}
                      className="px-2.5 py-1 rounded bg-accent text-white text-xs font-medium hover:bg-accent-hover shrink-0"
                    >
                      {tx("الانتقال", "Jump")}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
};

export { DrawingRail };

export const ChartImageExport: React.FC = () => {
  const { tx } = useLocale();
  const [isCopied, setIsCopied] = React.useState(false);

  const handleExport = async () => {
    const chartEl = document.getElementById("mersadx-chart");
    if (!chartEl) return;

    const chartInstance = (chartEl as any).__chartInstance;
    if (!chartInstance?.getConvertPictureUrl) return;

    try {
      const dataUrl = chartInstance.getConvertPictureUrl(true, "png");
      if (!dataUrl) return;

      const link = document.createElement("a");
      link.download = `mersadx-chart-${Date.now()}.png`;
      link.href = dataUrl;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);

      try {
        const blob = await (await fetch(dataUrl)).blob();
        await navigator.clipboard.write([new ClipboardItem({ [blob.type]: blob })]);
        setIsCopied(true);
        setTimeout(() => setIsCopied(false), 2000);
      } catch {
        // clipboard optional
      }
    } catch {
      // ignore export errors
    }
  };

  return (
    <button
      onClick={handleExport}
      className="rounded border border-border bg-surface-2 px-2 text-muted hover:text-text transition-colors"
      aria-label={tx("تصدير الصورة", "Export image")}
      title={isCopied ? tx("تم النسخ", "Copied to clipboard") : tx("تصدير الصورة", "Export chart image")}
    >
      {isCopied ? <Check className="w-4 h-4" /> : <Camera className="w-4 h-4" />}
    </button>
  );
};

function formatNewsTimeAgo(
  raw: string | undefined,
  tx: (ar: string, en: string) => string
): string | null {
  if (!raw) return null;
  let ts = Date.parse(raw);
  if (!Number.isFinite(ts)) {
    const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(raw.trim());
    if (m) {
      ts = Date.UTC(
        Number(m[1]),
        Number(m[2]) - 1,
        Number(m[3]),
        Number(m[4]),
        Number(m[5]),
        Number(m[6])
      );
    }
  }
  if (!Number.isFinite(ts)) return null;
  const diffMin = Math.max(0, Math.floor((Date.now() - ts) / 60000));
  if (diffMin < 1) return tx("الآن", "just now");
  if (diffMin < 60) return tx(`منذ ${diffMin} د`, `${diffMin}m ago`);
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return tx(`منذ ${diffHr} س`, `${diffHr}h ago`);
  const diffDay = Math.floor(diffHr / 24);
  return tx(`منذ ${diffDay} ي`, `${diffDay}d ago`);
}

function formatMacroCountdown(
  targetMs: number,
  nowMs: number,
  tx: (ar: string, en: string) => string
): string | null {
  const diff = targetMs - nowMs;
  if (!Number.isFinite(diff) || diff <= 0) return null;
  const mins = Math.floor(diff / 60000);
  if (mins < 60) return tx(`بعد ${mins} د`, `in ${mins}m`);
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  if (hrs < 48) return tx(`بعد ${hrs} س ${remMins} د`, `in ${hrs}h ${remMins}m`);
  const days = Math.floor(hrs / 24);
  return tx(`بعد ${days} يوم`, `in ${days}d`);
}

interface WatchlistProps {
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
}

export const Watchlist: React.FC<WatchlistProps> = ({ mobileOpen = false, onCloseMobile }) => {
  const {
    symbol: activeSymbol,
    setSymbol,
    watchlist,
    watchlists,
    activeWatchlistId,
    setActiveWatchlistId,
    createWatchlist,
    renameWatchlist,
    deleteWatchlist,
    importWatchlistSymbols,
    removeFromWatchlist,
    reorderWatchlist,
    symbolFlags,
    toggleSymbolFlag,
    setSymbolSearchOpen,
    alerts,
    toggleAlert,
    removeAlert,
    setAlertsModalOpen,
    setPrefillAlertPrice,
    hoveredCandle,
    activeIndicators,
    toggleIndicator,
    removeIndicator,
    reorderIndicator,
    customScripts,
    toggleCustomScript,
    removeCustomScriptFromChart,
    reorderCustomScripts,
    setSelectedCustomScriptId,
    openCustomScriptEditor,
    setSelectedIndicator,
    setIndicatorsModalOpen,
    compareSymbols,
    removeCompareSymbol,
    drawings,
    selectedDrawingId,
    setSelectedDrawingId,
    selectedDrawingIds,
    toggleSelectDrawing,
    drawingGroups,
    groupSelectedDrawings,
    toggleDrawingGroupVisibility,
    toggleDrawingGroupLock,
    renameDrawingGroup,
    ungroupDrawingGroup,
    deleteDrawingGroup,
    reorderDrawing,
    toggleDrawing,
    updateDrawing,
    removeDrawing,
    aiZones,
    aiSummaryAr,
    aiSummaryEn,
    aiHistory,
    setAIAnalysis,
    setAIAnalysisPayload,
    setAIBannerVisible,
    chartActionsRef,
    symbolNotes,
    setSymbolNote,
    portfolioEntries: portfolio,
    addPortfolioEntry,
    removePortfolioEntry,
    pinnedRightRailTabs,
    togglePinnedRightRailTab,
  } = useChartStore();
  const { locale, dir, tx } = useLocale();
  const isMobileViewport = useIsMobileViewport();
  const { allTickers } = useBinanceTickers();
  const [tab, setTab] = React.useState<RightRailTabId>("watchlist");
  const [railMoreOpen, setRailMoreOpen] = React.useState(false);
  const railMoreRef = React.useRef<HTMLDivElement>(null);
  const [drawerOpen, setDrawerOpen] = React.useState(true);
  const [alertsFilter, setAlertsFilter] = React.useState<"all" | "active" | "triggered" | "paused">("all");
  const [editingGroupId, setEditingGroupId] = React.useState<string | null>(null);
  const [editingGroupName, setEditingGroupName] = React.useState("");
  const [newsRefreshTick, setNewsRefreshTick] = React.useState(0);
  const [calendarImpactFilter, setCalendarImpactFilter] = React.useState<"all" | "high" | "medium" | "low">("all");
  const [calendarCurrencyFilter, setCalendarCurrencyFilter] = React.useState<"all" | "USD" | "EUR" | "GBP" | "JPY" | "AUD">("all");
  const [calendarNowMs, setCalendarNowMs] = React.useState<number>(() => Date.now());
  const [screenerFilter, setScreenerFilter] = React.useState<"all" | "gainers" | "losers">("all");
  const [screenerQuery, setScreenerQuery] = React.useState("");
  const [qaOutput, setQaOutput] = React.useState<string>("");
  const [dragIndex, setDragIndex] = React.useState<number | null>(null);
  const [detailsOpen, setDetailsOpen] = React.useState(true);
  const [futuresInfo, setFuturesInfo] = React.useState<PerpFuturesInfo | null>(null);
  const [snapshot, setSnapshot] = React.useState<ChartSnapshot | null>(null);
  const [newListPrompt, setNewListPrompt] = React.useState(false);
  const [newListName, setNewListName] = React.useState("");
  const [renamePrompt, setRenamePrompt] = React.useState(false);
  const [renameName, setRenameName] = React.useState("");
  const [sectionPrompt, setSectionPrompt] = React.useState(false);
  const [sectionInput, setSectionInput] = React.useState("");
  const [collapsedSections, setCollapsedSections] = React.useState<Record<string, boolean>>({});
  const symbolNote = symbolNotes[activeSymbol] ?? "";
  const handleNoteChange = (val: string) => setSymbolNote(activeSymbol, val);
  const importInputRef = React.useRef<HTMLInputElement>(null);
  const [newsArticles, setNewsArticles] = React.useState<MarketNewsArticle[]>([]);
  const [newsLoading, setNewsLoading] = React.useState(false);
  const [newsLang, setNewsLang] = React.useState<"en" | "ar">("en");
  const [newsTransNote, setNewsTransNote] = React.useState<string | null>(null);
  const [pfSymbol, setPfSymbol] = React.useState("");
  const [pfQty, setPfQty] = React.useState("");
  const [pfBuy, setPfBuy] = React.useState("");
  const [delayedQuotesMap, setDelayedQuotesMap] = React.useState<
    Record<string, { lastPrice: number; priceChangePercent: number }>
  >({});
  const [screenerDelayedRows, setScreenerDelayedRows] = React.useState<
    Array<{ symbol: string; lastPrice: number; priceChangePercent: number; quoteVolume: number; delayed?: boolean }>
  >([]);
  const [symbolFundamentals, setSymbolFundamentals] = React.useState<MarketFundamentals | null>(null);
  const [liveCalendarEvents, setLiveCalendarEvents] = React.useState<LiveMacroEvent[]>([]);
  const [calendarLoaded, setCalendarLoaded] = React.useState(false);
  const [groupInputName, setGroupInputName] = React.useState("");
  const [watchlistMenuOpen, setWatchlistMenuOpen] = React.useState(false);
  const [wlQuery, setWlQuery] = React.useState("");
  const [wlSort, setWlSort] = React.useState<"custom" | "symbol" | "price" | "change">("custom");
  const [wlSortDir, setWlSortDir] = React.useState<"asc" | "desc">("desc");
  const [wlFlagFilter, setWlFlagFilter] = React.useState<string | null>(null);
  const watchlistMenuRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    if (!watchlistMenuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setWatchlistMenuOpen(false);
    };
    const onDown = (e: MouseEvent) => {
      if (watchlistMenuRef.current && !watchlistMenuRef.current.contains(e.target as Node)) {
        setWatchlistMenuOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onDown);
    };
  }, [watchlistMenuOpen]);

  React.useEffect(() => {
    if (tab !== "screener") return;
    let active = true;
    void (async () => {
      const classes = ["forex", "us", "metals", "indices", "egx", "tadawul"] as const;
      const merged: Array<{ symbol: string; lastPrice: number; priceChangePercent: number; quoteVolume: number; delayed: boolean }> = [];
      for (const cls of classes) {
        try {
          const rows = await fetchMarketQuotes(cls);
          for (const q of rows) {
            merged.push({
              symbol: q.symbol,
              lastPrice: q.price,
              priceChangePercent: q.changePercent,
              quoteVolume: q.volume,
              delayed: true,
            });
          }
        } catch {
          // ignore offline API
        }
      }
      if (active) setScreenerDelayedRows(merged);
    })();
    return () => {
      active = false;
    };
  }, [tab]);

  React.useEffect(() => {
    if (!isDelayedSymbol(activeSymbol)) {
      setSymbolFundamentals(null);
      return;
    }
    const cls = detectAssetClass(activeSymbol);
    if (cls !== "us") {
      setSymbolFundamentals(null);
      return;
    }
    let active = true;
    void fetchMarketFundamentals(activeSymbol).then((f) => {
      if (active) setSymbolFundamentals(f);
    });
    return () => {
      active = false;
    };
  }, [activeSymbol]);

  React.useEffect(() => {
    if (tab !== "calendar" || calendarLoaded) return;
    let active = true;
    void fetchMarketCalendar()
      .then((evs) => {
        if (active) setLiveCalendarEvents(evs);
      })
      .finally(() => {
        if (active) setCalendarLoaded(true);
      });
    return () => {
      active = false;
    };
  }, [tab, calendarLoaded]);

  React.useEffect(() => {
    if (tab !== "data") return;
    const pull = () => setSnapshot(chartActionsRef.current?.getSnapshot?.() ?? null);
    pull();
    const id = setInterval(pull, 2000);
    return () => clearInterval(id);
  }, [tab, activeSymbol, chartActionsRef]);

  React.useEffect(() => {
    if (tab !== "calendar") return;
    setCalendarNowMs(Date.now());
    const timer = setInterval(() => setCalendarNowMs(Date.now()), 30000);
    return () => clearInterval(timer);
  }, [tab]);

  React.useEffect(() => {
    if (tab !== "news") return;
    let active = true;
    setNewsLoading(true);
    setNewsTransNote(null);
    const cleanTopic = activeSymbol || "BTCUSDT";
    void fetchMarketNewsPayload(cleanTopic, newsLang)
      .then((res) => {
        if (!active) return;
        setNewsArticles(res.articles);
        if (newsLang === "ar" && res.translationUnavailable) {
          setNewsTransNote(res.translationUnavailable);
        }
      })
      .catch(() => {
        if (active) setNewsArticles([]);
      })
      .finally(() => {
        if (active) setNewsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [tab, activeSymbol, newsRefreshTick, newsLang]);

  React.useEffect(() => {
    if (isDelayedSymbol(activeSymbol) || !activeSymbol) {
      setFuturesInfo(null);
      return;
    }
    const ctrl = new AbortController();
    let active = true;
    setFuturesInfo(null);
    void fetchPerpFuturesInfo(activeSymbol, ctrl.signal).then((info) => {
      if (active) setFuturesInfo(info);
    });
    return () => {
      active = false;
      ctrl.abort();
    };
  }, [activeSymbol]);

  React.useEffect(() => {
    const activeItems = [
      ...watchlist.filter((w) => !isWatchlistSectionEntry(w.symbol)),
      ...portfolio.map((p) => ({ symbol: p.symbol, order: 0 })),
    ];
    if (activeItems.length === 0) return;

    const binanceSet = new Set(allTickers.map((t) => t.symbol));
    const delayedClasses = Array.from(
      new Set(
        activeItems
          .filter((w) => isDelayedSymbol(w.symbol))
          .map((w) => detectAssetClass(w.symbol))
          .filter((cls): cls is Exclude<ReturnType<typeof detectAssetClass>, "crypto"> => cls !== "crypto")
      )
    );
    const hasCryptoIndices = activeItems.some((w) => parseSymbolDescriptor(w.symbol).isCryptoIndex);
    const missingForSingleQuote = activeItems
      .filter((w) => {
        const desc = parseSymbolDescriptor(w.symbol);
        if (desc.isCryptoIndex) return false;
        if (desc.sourceKind === "binance_spot" && binanceSet.has(desc.symbolWithoutPrefix.toUpperCase())) {
          return false;
        }
        return !binanceSet.has(stripSymbolWorkspaceTag(w.symbol).toUpperCase());
      })
      .map((w) => w.symbol)
      .slice(0, 16);

    if (delayedClasses.length === 0 && !hasCryptoIndices && missingForSingleQuote.length === 0) return;
    let active = true;
    const loadExtraQuotes = async () => {
      const next: Record<string, { lastPrice: number; priceChangePercent: number }> = {};
      for (const cls of delayedClasses) {
        try {
          const rows = await fetchMarketQuotes(cls);
          for (const q of rows) {
            next[q.symbol] = { lastPrice: q.price, priceChangePercent: q.changePercent };
          }
        } catch {
          // ignore offline API cleanly
        }
      }
      if (hasCryptoIndices) {
        try {
          const idxRows = await fetchCryptoIndicesQuotes();
          for (const q of idxRows) {
            next[q.symbol] = { lastPrice: q.price, priceChangePercent: q.changePercent };
          }
        } catch {
          // ignore
        }
      }
      const uncurated = missingForSingleQuote.filter((sym) => {
        const clean = stripSymbolWorkspaceTag(sym).toUpperCase();
        return !next[clean] && !next[sym];
      });
      await Promise.all(
        uncurated.map(async (sym) => {
          try {
            const q = await fetchUnifiedQuote(sym);
            if (q) {
              const clean = stripSymbolWorkspaceTag(sym);
              next[sym] = { lastPrice: q.price, priceChangePercent: q.pct };
              next[clean] = { lastPrice: q.price, priceChangePercent: q.pct };
              next[clean.toUpperCase()] = { lastPrice: q.price, priceChangePercent: q.pct };
            }
          } catch {
            // ignore
          }
        })
      );
      if (active && Object.keys(next).length > 0) {
        setDelayedQuotesMap((prev) => ({ ...prev, ...next }));
      }
    };
    void loadExtraQuotes();
    const id = setInterval(() => void loadExtraQuotes(), 30000);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, [watchlist, portfolio, allTickers]);

  const tickerMap = React.useMemo(() => {
    const m = new Map<string, { lastPrice: number; priceChangePercent: number }>();
    for (const t of allTickers) m.set(t.symbol, t);
    for (const [sym, q] of Object.entries(delayedQuotesMap)) {
      if (!m.has(sym)) m.set(sym, q);
    }
    return m;
  }, [allTickers, delayedQuotesMap]);

  const getRailQuote = React.useCallback(
    (sym: string) => resolvePortfolioQuote(sym, tickerMap),
    [tickerMap]
  );

  const fullTickerMap = React.useMemo(() => {
    const m = new Map<string, TickerView>();
    for (const t of allTickers) m.set(t.symbol, t);
    return m;
  }, [allTickers]);
  const activeFullTicker = fullTickerMap.get(stripSymbolWorkspaceTag(activeSymbol).toUpperCase()) ?? fullTickerMap.get(activeSymbol);

  const navWatchlist = React.useMemo(
    () => watchlist.filter((w) => !isWatchlistSectionEntry(w.symbol)),
    [watchlist]
  );

  React.useEffect(() => {
    if (tab !== "watchlist" || (!drawerOpen && !mobileOpen) || navWatchlist.length === 0) return;
    const onDocKey = (e: KeyboardEvent) => {
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable ||
          target.closest('[role="dialog"]'))
      ) {
        return;
      }
      e.preventDefault();
      const idx = navWatchlist.findIndex((w) => w.symbol === activeSymbol);
      const safeIdx = idx < 0 ? 0 : idx;
      if (e.key === "ArrowDown") {
        const next = navWatchlist[(safeIdx + 1) % navWatchlist.length];
        if (next) setSymbol(next.symbol);
      } else {
        const prev = navWatchlist[(safeIdx - 1 + navWatchlist.length) % navWatchlist.length];
        if (prev) setSymbol(prev.symbol);
      }
    };
    window.addEventListener("keydown", onDocKey);
    return () => window.removeEventListener("keydown", onDocKey);
  }, [tab, drawerOpen, mobileOpen, navWatchlist, activeSymbol, setSymbol]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (tab !== "watchlist" || navWatchlist.length === 0) return;
    const idx = navWatchlist.findIndex((w) => w.symbol === activeSymbol);
    const safeIdx = idx < 0 ? 0 : idx;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      const next = navWatchlist[(safeIdx + 1) % navWatchlist.length];
      if (next) setSymbol(next.symbol);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      const prev = navWatchlist[(safeIdx - 1 + navWatchlist.length) % navWatchlist.length];
      if (prev) setSymbol(prev.symbol);
    }
  };

  const RAIL_BUTTONS: Array<{
    id: typeof tab;
    icon: React.ElementType;
    ar: string;
    en: string;
    badge?: number;
  }> = [
    { id: "watchlist", icon: List, ar: "قائمة المراقبة", en: "Watchlist" },
    { id: "dom", icon: Activity, ar: "دفتر الأوامر والصفقات", en: "Order Book & Tape" },
    { id: "screener", icon: Filter, ar: "فرز السوق المباشر", en: "In-Chart Screener" },
    { id: "qa", icon: HelpCircle, ar: "اسأل الشارت", en: "Ask the Chart" },
    { id: "objects", icon: Layers, ar: "شجرة الرسومات", en: "Object Tree", badge: drawings.length },
    { id: "alerts", icon: Bell, ar: "التنبيهات", en: "Alerts", badge: alerts.length },
    { id: "data", icon: Table2, ar: "نافذة البيانات", en: "Data Window" },
    { id: "portfolio", icon: Briefcase, ar: "محفظتي", en: "Portfolio" },
    { id: "calendar", icon: Calendar, ar: "المفكرة الاقتصادية", en: "Macro Calendar" },
    { id: "news", icon: Newspaper, ar: "الأخبار", en: "News" },
    { id: "ai", icon: Sparkles, ar: "سجل AI", en: "AI History" },
  ];

  const runInChartQA = (mode: "trend" | "sr" | "rsi" | "plan") => {
    const snap = chartActionsRef.current?.getSnapshot?.();
    const bars = snap?.bars ?? [];
    if (bars.length < 15) {
      setQaOutput(tx("يتم تحميل الشموع الكافية للقراءة...", "Waiting for enough bars to read..."));
      return;
    }
    const last = bars[bars.length - 1];
    const closes = bars.map((b) => b.close);
    const sma20 = closes.slice(-20).reduce((s, v) => s + v, 0) / Math.min(20, closes.length);
    const sma50 = closes.slice(-50).reduce((s, v) => s + v, 0) / Math.min(50, closes.length);
    const recent = bars.slice(-30);
    const sup = Math.min(...recent.map((b) => b.low));
    const res = Math.max(...recent.map((b) => b.high));
    let gains = 0;
    let losses = 0;
    for (let i = Math.max(1, bars.length - 14); i < bars.length; i++) {
      const d = bars[i].close - bars[i - 1].close;
      if (d > 0) gains += d;
      else losses -= d;
    }
    const rsi = losses === 0 ? 100 : 100 - 100 / (1 + gains / losses);
    if (mode === "trend") {
      const st = last.close >= sma20 && sma20 >= sma50 ? tx("صاعد", "Bullish") : last.close < sma20 && sma20 < sma50 ? tx("هابط", "Bearish") : tx("عرضي", "Range");
      setQaOutput(
        tx(
          `الاتجاه (${activeSymbol}): ${st} | الإغلاق ${formatAssetPrice(last.close, activeSymbol)} | SMA20 ${formatAssetPrice(sma20, activeSymbol)} | SMA50 ${formatAssetPrice(sma50, activeSymbol)}`,
          `Trend (${activeSymbol}): ${st} | Close ${formatAssetPrice(last.close, activeSymbol)} | SMA20 ${formatAssetPrice(sma20, activeSymbol)} | SMA50 ${formatAssetPrice(sma50, activeSymbol)}`
        )
      );
    } else if (mode === "sr") {
      setQaOutput(
        tx(
          `الدعم (30 شمعة): ${formatAssetPrice(sup, activeSymbol)} | المقاومة: ${formatAssetPrice(res, activeSymbol)}`,
          `30-bar Support: ${formatAssetPrice(sup, activeSymbol)} | Resistance: ${formatAssetPrice(res, activeSymbol)}`
        )
      );
    } else if (mode === "rsi") {
      setQaOutput(`RSI(14) = ${rsi.toFixed(1)} (${rsi >= 70 ? tx("تشبع شرائي", "Overbought") : rsi <= 30 ? tx("تشبع بيعي", "Oversold") : tx("متوازن", "Neutral")})`);
    } else {
      const sl = sup;
      const tp = res + (res - last.close) * 0.5;
      const risk = Math.max(0.0001, Math.abs(last.close - sl));
      const rew = Math.abs(tp - last.close);
      setQaOutput(
        tx(
          `خطة دخول: سعر ${formatAssetPrice(last.close, activeSymbol)} | وقف مقترح ${formatAssetPrice(sl, activeSymbol)} | هدف ${formatAssetPrice(tp, activeSymbol)} (R:R ${(rew / risk).toFixed(2)}:1)`,
          `Entry Idea: ${formatAssetPrice(last.close, activeSymbol)} | Stop ${formatAssetPrice(sl, activeSymbol)} | Target ${formatAssetPrice(tp, activeSymbol)} (${(rew / risk).toFixed(2)}:1 R:R)`
        )
      );
    }
  };

  const asideElement = (drawerOpen || mobileOpen) ? (
        <aside
          dir={dir}
          className={
            isMobileViewport && mobileOpen
              ? "w-full flex-1 flex flex-col p-3 overflow-hidden"
              : "w-[260px] lg:w-[276px] border-s border-border liquid-glass shrink-0 flex flex-col p-2 overflow-hidden"
          }
          aria-label="Watchlist"
          tabIndex={0}
          onKeyDown={handleKeyDown}
        >
          <div className={isMobileViewport && mobileOpen ? "hidden" : "flex items-center justify-between gap-2 mb-2 border-b border-border pb-1.5 text-xs"}>
            <span className="font-semibold text-text">
              {tx(
                RAIL_BUTTONS.find((b) => b.id === tab)?.ar ?? "",
                RAIL_BUTTONS.find((b) => b.id === tab)?.en ?? ""
              )}
            </span>
            <button
              type="button"
              onClick={() => {
                if (mobileOpen && onCloseMobile) onCloseMobile();
                else setDrawerOpen(false);
              }}
              className="w-7 h-7 rounded border border-border bg-surface-2 text-muted hover:text-text flex items-center justify-center shrink-0"
              aria-label={tx("إغلاق", "Close")}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

      {tab === "watchlist" && (
        <>
          <div ref={watchlistMenuRef} className="relative flex items-center justify-between gap-1 mb-2 px-1">
            <select
              value={activeWatchlistId}
              onChange={(e) => setActiveWatchlistId(e.target.value)}
              aria-label={tx("قائمة المراقبة", "Select Watchlist")}
              className="flex-1 min-w-0 rounded-md border border-border bg-surface-2 px-2 py-1 text-xs font-medium text-text outline-none"
            >
              {watchlists.map((wl) => (
                <option key={wl.id} value={wl.id}>
                  {wl.name} ({wl.symbols.length})
                </option>
              ))}
            </select>
            <button
              className="w-7 h-7 rounded-md border border-border bg-surface-2 text-text hover:border-accent hover:text-accent flex items-center justify-center shrink-0 transition-colors"
              title={tx("إضافة رمز", "Add symbol")}
              aria-label="Add symbol to watchlist"
              onClick={() => setSymbolSearchOpen(true)}
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setWatchlistMenuOpen((p) => !p)}
              className={`w-7 h-7 rounded-md flex items-center justify-center shrink-0 transition-colors ${
                watchlistMenuOpen ? "bg-surface-2 text-text" : "text-muted hover:text-text hover:bg-surface-2"
              }`}
              title={tx("خيارات القائمة", "Watchlist options")}
              aria-label={tx("خيارات القائمة", "Watchlist options")}
            >
              <MoreHorizontal className="w-3.5 h-3.5" />
            </button>
            <input
              ref={importInputRef}
              type="file"
              accept=".txt,.csv"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                void file.text().then((content) => {
                  const items = content.split(/[\s,;]+/).filter(Boolean);
                  importWatchlistSymbols(items);
                });
                e.target.value = "";
              }}
            />
            {watchlistMenuOpen && (
              <div className="absolute top-8 end-1 z-30 w-48 rounded-xl border border-border liquid-panel p-1 shadow-2xl text-xs space-y-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setWatchlistMenuOpen(false);
                    setNewListPrompt((p) => !p);
                    setRenamePrompt(false);
                  }}
                  className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-surface-2 text-text"
                >
                  <Bookmark className="w-3 h-3 text-accent" />
                  <span>{tx("قائمة جديدة", "New Watchlist")}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setWatchlistMenuOpen(false);
                    const cur = watchlists.find((w) => w.id === activeWatchlistId);
                    setRenameName(cur?.name ?? "");
                    setRenamePrompt((p) => !p);
                    setNewListPrompt(false);
                  }}
                  className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-surface-2 text-text"
                >
                  <Pencil className="w-3 h-3 text-muted" />
                  <span>{tx("إعادة تسمية", "Rename List")}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setWatchlistMenuOpen(false);
                    setSectionPrompt((p) => !p);
                  }}
                  className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-surface-2 text-text"
                >
                  <Layers className="w-3 h-3 text-muted" />
                  <span>{tx("إضافة قسم / #وسم", "Add Section / #Tag")}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setWatchlistMenuOpen(false);
                    const txt = watchlist.map((w) => w.symbol).join("\n");
                    const blob = new Blob([txt], { type: "text/plain;charset=utf-8;" });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement("a");
                    a.href = url;
                    a.download = `mersadx-watchlist-${activeWatchlistId}.txt`;
                    a.click();
                    URL.revokeObjectURL(url);
                  }}
                  className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-surface-2 text-text"
                >
                  <Download className="w-3 h-3 text-muted" />
                  <span>{tx("تصدير TXT", "Export TXT")}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setWatchlistMenuOpen(false);
                    importInputRef.current?.click();
                  }}
                  className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-surface-2 text-text"
                >
                  <Upload className="w-3 h-3 text-muted" />
                  <span>{tx("استيراد TXT/CSV", "Import TXT/CSV")}</span>
                </button>
                {watchlists.length > 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      setWatchlistMenuOpen(false);
                      deleteWatchlist(activeWatchlistId);
                    }}
                    className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-down/10 text-down"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>{tx("حذف القائمة", "Delete List")}</span>
                  </button>
                )}
              </div>
            )}
          </div>
          {sectionPrompt && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const raw = sectionInput.trim();
                if (!raw) return;
                const entry = raw.includes("#") || isWatchlistSectionEntry(raw)
                  ? raw
                  : `--- ${raw.toUpperCase()} ---`;
                importWatchlistSymbols([entry]);
                setSectionInput("");
                setSectionPrompt(false);
              }}
              className="flex items-center gap-1 mb-2 px-1"
            >
              <input
                type="text"
                value={sectionInput}
                onChange={(e) => setSectionInput(e.target.value)}
                placeholder={tx("قسم أو BTCUSDT#SMC…", "Section or BTCUSDT#SMC…")}
                className="flex-1 min-w-0 rounded border border-border bg-surface-2 px-2 py-1 text-xs text-text outline-none focus:border-accent"
                autoFocus
              />
              <button
                type="submit"
                className="px-2.5 py-1 rounded bg-accent text-white text-xs font-medium"
              >
                {tx("إضافة", "Add")}
              </button>
            </form>
          )}
          {newListPrompt && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!newListName.trim()) return;
                createWatchlist(newListName);
                setNewListName("");
                setNewListPrompt(false);
              }}
              className="flex items-center gap-1 mb-2 px-1"
            >
              <input
                type="text"
                value={newListName}
                onChange={(e) => setNewListName(e.target.value)}
                placeholder={tx("اسم القائمة…", "Watchlist name…")}
                className="flex-1 min-w-0 rounded border border-border bg-surface-2 px-2 py-1 text-xs text-text outline-none focus:border-accent"
                autoFocus
              />
              <button
                type="submit"
                className="px-2.5 py-1 rounded bg-accent text-white text-xs font-medium"
              >
                {tx("إنشاء", "Add")}
              </button>
            </form>
          )}
          {renamePrompt && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!renameName.trim()) return;
                renameWatchlist(activeWatchlistId, renameName);
                setRenameName("");
                setRenamePrompt(false);
              }}
              className="flex items-center gap-1 mb-2 px-1"
            >
              <input
                type="text"
                value={renameName}
                onChange={(e) => setRenameName(e.target.value)}
                placeholder={tx("الاسم الجديد…", "New name…")}
                className="flex-1 min-w-0 rounded border border-border bg-surface-2 px-2 py-1 text-xs text-text outline-none focus:border-accent"
                autoFocus
              />
              <button
                type="submit"
                className="px-2.5 py-1 rounded bg-accent text-white text-xs font-medium"
              >
                {tx("حفظ", "Save")}
              </button>
            </form>
          )}
          <div className="mb-2 px-1 space-y-1.5">
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute start-2 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
              <input
                type="text"
                value={wlQuery}
                onChange={(e) => setWlQuery(e.target.value)}
                placeholder={tx("تصفية الرموز…", "Filter symbols…")}
                aria-label={tx("تصفية قائمة المراقبة", "Filter watchlist")}
                className="w-full rounded border border-border bg-surface-2 ps-7 pe-2 py-1 text-xs text-text outline-none focus:border-accent"
              />
            </div>
            <div className="flex flex-wrap items-center gap-1">
              {([
                ["custom", tx("مخصص", "Custom")],
                ["symbol", tx("الرمز", "Symbol")],
                ["price", tx("السعر", "Price")],
                ["change", "%"],
              ] as const).map(([key, label]) => {
                const active = wlSort === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => {
                      if (active && key !== "custom") {
                        setWlSortDir((d) => (d === "asc" ? "desc" : "asc"));
                      } else {
                        setWlSort(key);
                        setWlSortDir(key === "symbol" ? "asc" : "desc");
                      }
                    }}
                    className={`px-2 py-0.5 rounded text-xs border transition-colors ${
                      active ? "border-accent text-accent bg-accent/10" : "border-border text-muted hover:text-text"
                    }`}
                  >
                    {label}
                    {active && key !== "custom" ? (wlSortDir === "asc" ? " ↑" : " ↓") : ""}
                  </button>
                );
              })}
              {Array.from(
                new Set(
                  watchlist
                    .map((w) => symbolFlags[w.symbol])
                    .filter((c): c is string => typeof c === "string" && c.length > 0)
                )
              ).map((color) => (
                <button
                  key={color}
                  type="button"
                  onClick={() => setWlFlagFilter((prev) => (prev === color ? null : color))}
                  title={tx("تصفية حسب اللون", "Filter by flag")}
                  aria-label={tx("تصفية حسب اللون", "Filter by flag")}
                  aria-pressed={wlFlagFilter === color}
                  className={`w-6 h-6 rounded flex items-center justify-center border ${
                    wlFlagFilter === color ? "border-accent bg-accent/10" : "border-border"
                  }`}
                >
                  <Flag className="w-3 h-3" style={{ color, fill: color }} />
                </button>
              ))}
            </div>
          </div>
          <div
            className="flex-1 overflow-y-auto space-y-1"
            role="grid"
            aria-label="Watchlist symbols"
          >
            {(() => {
              let currentSectionCollapsed = false;
              const wlProActive = wlSort !== "custom" || wlQuery.trim() !== "" || wlFlagFilter !== null;
              const indexed = watchlist.map((item, idx) => ({ item, idx }));
              const q = wlQuery.trim().toUpperCase();
              const rows = !wlProActive
                ? indexed
                : indexed
                    .filter(({ item }) => !isWatchlistSectionEntry(item.symbol))
                    .filter(({ item }) => !q || item.symbol.toUpperCase().includes(q))
                    .filter(({ item }) => !wlFlagFilter || symbolFlags[item.symbol] === wlFlagFilter)
                    .sort((a, b) => {
                      if (wlSort === "custom") return a.idx - b.idx;
                      const dir = wlSortDir === "asc" ? 1 : -1;
                      if (wlSort === "symbol") return a.item.symbol.localeCompare(b.item.symbol) * dir;
                      const qa = resolvePortfolioQuote(a.item.symbol, tickerMap);
                      const qb = resolvePortfolioQuote(b.item.symbol, tickerMap);
                      const va = wlSort === "price" ? qa?.price : qa?.pct;
                      const vb = wlSort === "price" ? qb?.price : qb?.pct;
                      if (va === undefined && vb === undefined) return 0;
                      if (va === undefined) return 1;
                      if (vb === undefined) return -1;
                      return (va - vb) * dir;
                    });
              if (wlProActive && rows.length === 0) {
                return (
                  <div className="py-6 text-center text-xs text-muted">
                    {tx("لا توجد رموز مطابقة", "No matching symbols")}
                  </div>
                );
              }
              return rows.map(({ item, idx }) => {
                if (isWatchlistSectionEntry(item.symbol)) {
                  const secKey = `${activeWatchlistId}:${item.symbol}:${idx}`;
                  const isCollapsed = Boolean(collapsedSections[secKey]);
                  currentSectionCollapsed = isCollapsed;
                  const cleanTitle = item.symbol.replace(/^[-=\s]+|[-=\s]+$/g, "");
                  return (
                    <div
                      key={`${item.symbol}-${idx}`}
                      className="flex items-center justify-between px-2 py-1 mt-1 rounded bg-surface-2/80 border border-border/60 text-xs font-bold text-muted cursor-pointer"
                      onClick={() =>
                        setCollapsedSections((prev) => ({ ...prev, [secKey]: !prev[secKey] }))
                      }
                    >
                      <span className="inline-flex items-center gap-1 truncate">
                        {isCollapsed ? (
                          <ChevronRight className="w-3.5 h-3.5 shrink-0 rtl:rotate-180" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                        )}
                        {cleanTitle || tx("قسم", "Section")}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          removeFromWatchlist(item.symbol);
                        }}
                        className="min-w-7 min-h-7 flex items-center justify-center text-muted hover:text-down"
                        aria-label={`Remove section ${cleanTitle}`}
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  );
                }
                if (currentSectionCollapsed) return null;
                const { base: baseSym, tag: wsTag } = splitSymbolWorkspaceTag(item.symbol);
                const t = tickerMap.get(baseSym) ?? tickerMap.get(item.symbol) ?? (() => {
                  const rq = resolvePortfolioQuote(item.symbol, tickerMap);
                  return rq ? { lastPrice: rq.price, priceChangePercent: rq.pct } : undefined;
                })();
                const isSelected = item.symbol === activeSymbol;
                const up = (t?.priceChangePercent ?? 0) >= 0;
                return (
                  <div
                    key={item.symbol}
                    draggable={!wlProActive}
                    role="gridcell"
                    onDragStart={() => setDragIndex(idx)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => {
                      if (wlProActive || dragIndex === null || dragIndex === idx) return;
                      const next = watchlist.map((w) => w.symbol);
                      const [moved] = next.splice(dragIndex, 1);
                      next.splice(idx, 0, moved);
                      reorderWatchlist(next);
                      setDragIndex(null);
                    }}
                    onClick={() => {
                      setSymbol(item.symbol);
                      onCloseMobile?.();
                    }}
                    className={`relative flex items-center justify-between gap-2 px-2 py-1.5 rounded border cursor-pointer text-xs group select-none overflow-hidden transition-colors ${
                      isSelected
                        ? "border-accent/60 bg-accent/10"
                        : "border-transparent hover:border-border hover:bg-surface-2"
                    }`}
                  >
                    <div className="flex items-center gap-1.5 min-w-0 flex-1">
                      <div className="relative shrink-0 w-5 h-5">
                        <AssetIcon symbol={item.symbol} size={20} />
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleSymbolFlag(item.symbol);
                          }}
                          title={tx("تمييز الرمز بلون", "Toggle color flag")}
                          aria-label={tx(`تمييز ${item.symbol}`, `Flag ${item.symbol}`)}
                          className={`absolute -top-1 -start-1 w-4 h-4 rounded-full bg-surface border border-border/80 flex items-center justify-center shadow-sm text-muted hover:text-text transition-opacity ${
                            symbolFlags[item.symbol]
                              ? "opacity-100"
                              : "opacity-0 group-hover:opacity-100 focus:opacity-100"
                          }`}
                        >
                          <Flag
                            className="w-2.5 h-2.5"
                            style={
                              symbolFlags[item.symbol]
                                ? { color: symbolFlags[item.symbol], fill: symbolFlags[item.symbol] }
                                : undefined
                            }
                          />
                        </button>
                      </div>
                      <div className="flex flex-col min-w-0 flex-1 overflow-hidden">
                        <span className="text-text font-mono font-semibold flex items-center gap-1 min-w-0">
                          <span className="truncate" dir="ltr">
                            {baseSym}
                          </span>
                          {wsTag && (
                            <span className="px-1 py-0 rounded bg-accent/15 text-accent text-xs font-bold shrink-0">
                              {wsTag}
                            </span>
                          )}
                        </span>
                        <span className="text-xs text-muted truncate">
                          {getSymbolSourceLabel(item.symbol, tx)}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <Sparkline symbol={item.symbol} compact trendHint={t?.priceChangePercent} />
                      {t ? (
                        <div className="flex flex-col items-end shrink-0 font-mono tabular-nums min-w-[52px]" dir="ltr">
                          <span className="text-text tabular-nums whitespace-nowrap">
                            {formatAssetPrice(t.lastPrice, item.symbol)}
                          </span>
                          <span className={`text-xs tabular-nums whitespace-nowrap ${up ? "text-up" : "text-down"}`}>
                            {formatSignedPercent(t.priceChangePercent)}
                          </span>
                        </div>
                      ) : (
                        <span className="text-muted font-mono shrink-0 min-w-[52px] text-end">--</span>
                      )}
                      {watchlist.length > 1 && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            removeFromWatchlist(item.symbol);
                          }}
                          className="opacity-70 md:absolute md:end-1 md:top-1/2 md:-translate-y-1/2 md:opacity-0 md:pointer-events-none md:group-hover:opacity-100 md:group-hover:pointer-events-auto md:group-focus-within:opacity-100 md:group-focus-within:pointer-events-auto md:bg-surface-2/95 md:border md:border-border/60 md:shadow-sm w-7 h-7 rounded flex items-center justify-center shrink-0 text-muted hover:text-down transition-opacity"
                          aria-label={`Remove ${item.symbol}`}
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              });
            })()}
          </div>
          {(activeFullTicker || tickerMap.get(stripSymbolWorkspaceTag(activeSymbol)) || tickerMap.get(activeSymbol)) && (
            <div className="mt-2 pt-2 border-t border-border shrink-0 text-xs">
              <button
                type="button"
                onClick={() => setDetailsOpen((p) => !p)}
                className="w-full flex items-center justify-between px-1 py-1 text-muted hover:text-text"
              >
                <span className="font-semibold text-xs font-mono text-text">
                  {activeSymbol} · {tx("تفاصيل الرمز", "Details")}
                </span>
                {detailsOpen ? (
                  <ChevronDown className="w-3.5 h-3.5" />
                ) : (
                  <ChevronUp className="w-3.5 h-3.5" />
                )}
              </button>
              {detailsOpen && (
                <div className="mt-1 p-2 rounded border border-border bg-surface-2/60 space-y-2 text-xs">
                  {activeFullTicker ? (
                    <>
                      <div dir="ltr">
                        <div className="flex justify-between font-mono text-xs text-muted mb-1">
                          <span>
                            {tx("أدنى 24س:", "L:")} {formatAssetPrice(activeFullTicker.lowPrice, activeSymbol)}
                          </span>
                          <span>
                            {tx("أعلى 24س:", "H:")} {formatAssetPrice(activeFullTicker.highPrice, activeSymbol)}
                          </span>
                        </div>
                        <div className="h-1.5 rounded-full bg-surface border border-border overflow-hidden relative">
                          <div
                            className="h-full bg-accent rounded-full"
                            style={{
                              width: `${Math.min(
                                100,
                                Math.max(
                                  4,
                                  ((activeFullTicker.lastPrice - activeFullTicker.lowPrice) /
                                    Math.max(
                                      1e-9,
                                      activeFullTicker.highPrice - activeFullTicker.lowPrice
                                    )) *
                                    100
                                )
                              )}%`,
                            }}
                          />
                        </div>
                      </div>
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-muted">{tx("حجم 24س", "24h Vol")}</span>
                        <span dir="ltr" className="font-mono text-text">
                          {formatCompactUsd(activeFullTicker.quoteVolume)}
                        </span>
                      </div>
                    </>
                  ) : (
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-muted">{tx("آخر سعر", "Last Price")}</span>
                      <span dir="ltr" className="font-mono text-text">
                        {formatAssetPrice(
                          (
                            tickerMap.get(stripSymbolWorkspaceTag(activeSymbol)) ??
                            tickerMap.get(activeSymbol)
                          )?.lastPrice ?? 0,
                          activeSymbol
                        )}
                      </span>
                    </div>
                  )}
                  {symbolFundamentals?.marketCap && (
                    <div className="grid grid-cols-2 gap-1.5 pt-1 border-t border-border/60 font-mono text-xs">
                      <div className="text-muted">
                        {tx("القيمة:", "MCap:")}{" "}
                        <span dir="ltr" className="text-text">{formatCompactUsd(symbolFundamentals.marketCap)}</span>
                      </div>
                      {symbolFundamentals.trailingPE != null && (
                        <div className="text-muted">
                          {tx("مكرر:", "P/E:")}{" "}
                          <span dir="ltr" className="text-text">{symbolFundamentals.trailingPE.toFixed(1)}</span>
                        </div>
                      )}
                      {symbolFundamentals.trailingEps != null && (
                        <div className="text-muted">
                          {tx("ربحية:", "EPS:")}{" "}
                          <span dir="ltr" className="text-text">${symbolFundamentals.trailingEps.toFixed(2)}</span>
                        </div>
                      )}
                      {symbolFundamentals.nextEarningsDate && (
                        <div className="text-muted">
                          {tx("الأرباح:", "Earn:")}{" "}
                          <span dir="ltr" className="text-text">{symbolFundamentals.nextEarningsDate}</span>
                        </div>
                      )}
                    </div>
                  )}
                  {futuresInfo?.fundingRate !== null && futuresInfo?.fundingRate !== undefined && (
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-muted">{tx("معدل التمويل", "Funding Rate")}</span>
                      <span
                        dir="ltr"
                        className={`font-mono ${
                          futuresInfo.fundingRate >= 0 ? "text-up" : "text-down"
                        }`}
                      >
                        {futuresInfo.fundingRate >= 0 ? "+" : ""}
                        {(futuresInfo.fundingRate * 100).toFixed(4)}%
                      </span>
                    </div>
                  )}
                  {futuresInfo?.openInterest !== null && futuresInfo?.openInterest !== undefined && (
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-muted">{tx("العقود المفتوحة", "Open Interest")}</span>
                      <span className="font-mono text-text" dir="ltr">
                        {formatCompactUsd(futuresInfo.openInterest)}
                      </span>
                    </div>
                  )}
                  <div className="pt-1 border-t border-border/60">
                    <label className="block text-xs text-muted mb-1">
                      {tx("ملاحظاتي على الرمز", "My Notes")}
                    </label>
                    <textarea
                      rows={2}
                      value={symbolNote}
                      onChange={(e) => handleNoteChange(e.target.value)}
                      placeholder={tx("أضف ملاحظة خاصة…", "Private note for this symbol…")}
                      className="w-full rounded border border-border bg-surface px-1.5 py-1 text-xs text-text placeholder:text-muted outline-none focus:border-accent resize-none"
                    />
                  </div>
                </div>
              )}
            </div>
          )}
        </>
      )}

      {tab === "dom" && (
        <div className="flex-1 overflow-y-auto">
          <OrderBookTape symbol={activeSymbol} compact maxLevels={10} />
        </div>
      )}

      {tab === "alerts" && (
        <div className="flex-1 flex flex-col overflow-hidden">
          <div className="flex items-center justify-between mb-2 px-1">
            <span className="text-xs font-semibold text-muted">{tx("التنبيهات", "Alerts")}</span>
            <div className="flex items-center gap-1">
              {alerts.some((a) => a.triggered) && (
                <button
                  type="button"
                  onClick={() => {
                    for (const a of alerts) {
                      if (a.triggered) removeAlert(a.id);
                    }
                  }}
                  className="px-2 py-1 rounded border border-border bg-surface-2 text-xs text-muted hover:text-down"
                  title={tx("مسح المفعّلة", "Clear triggered")}
                >
                  {tx("مسح", "Clear")}
                </button>
              )}
              <button
                onClick={() => setAlertsModalOpen(true)}
                className="w-7 h-7 rounded border border-border bg-surface-2 text-muted hover:text-text flex items-center justify-center"
                title={tx("تنبيه جديد", "New Alert")}
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
          {alerts.length > 0 && (
            <div className="flex items-center gap-1 mb-2 px-1">
              {(
                [
                  { id: "all", ar: "الكل", en: "All" },
                  { id: "active", ar: "نشط", en: "Active" },
                  { id: "triggered", ar: "مفعّل", en: "Triggered" },
                  { id: "paused", ar: "متوقف", en: "Paused" },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setAlertsFilter(f.id)}
                  className={`flex-1 py-1 rounded border text-xs transition-colors ${
                    alertsFilter === f.id
                      ? "border-accent bg-accent/15 text-accent font-semibold"
                      : "border-border bg-surface-2 text-muted hover:text-text"
                  }`}
                >
                  {tx(f.ar, f.en)}
                </button>
              ))}
            </div>
          )}
          <div className="flex-1 overflow-y-auto space-y-1">
            {(() => {
              const filteredAlerts = alerts.filter((a) => {
                if (alertsFilter === "active") return a.active && !a.triggered;
                if (alertsFilter === "triggered") return Boolean(a.triggered);
                if (alertsFilter === "paused") return !a.active && !a.triggered;
                return true;
              });
              if (filteredAlerts.length === 0) {
                return (
                  <div className="py-8 text-center text-xs text-muted space-y-2">
                    <div>
                      {alerts.length === 0
                        ? tx("لا توجد تنبيهات", "No alerts")
                        : tx("لا توجد تنبيهات مطابقة لهذا الفلتر", "No alerts match this filter")}
                    </div>
                    {alerts.length === 0 && (
                      <button
                        type="button"
                        onClick={() => setAlertsModalOpen(true)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-accent text-white text-xs font-medium hover:bg-accent-hover transition-colors"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>{tx("إنشاء تنبيه", "Create Alert")}</span>
                      </button>
                    )}
                  </div>
                );
              }
              return filteredAlerts.map((a) => (
                <div
                  key={a.id}
                  className="flex items-center justify-between p-2 rounded border border-border/50 bg-surface-2 text-xs gap-1.5"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setSymbol(a.symbol);
                      onCloseMobile?.();
                    }}
                    className="min-w-0 text-start hover:text-accent transition-colors"
                    title={tx("انتقال للرمز", "Jump to symbol")}
                  >
                    <div className="font-mono text-text font-semibold truncate">{a.symbol}</div>
                    <div className="text-xs text-muted">
                      {CONDITION_SHORT_LABELS[a.condition][locale]} <span dir="ltr">{a.value}</span>
                    </div>
                    {a.expiresAt && (
                      <div dir="ltr" className="text-xs text-muted font-mono">
                        ⏳ {new Date(a.expiresAt).toLocaleDateString()}
                      </div>
                    )}
                  </button>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setSymbol(a.symbol);
                        setPrefillAlertPrice(a.value);
                        setAlertsModalOpen(true);
                      }}
                      className="min-w-7 min-h-7 flex items-center justify-center text-muted hover:text-accent"
                      title={tx("تعديل السعر / نسخ", "Edit / Duplicate")}
                      aria-label={tx("تعديل", "Edit")}
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => toggleAlert(a.id)}
                      className={`min-h-7 px-2 py-0.5 rounded text-xs ${
                        a.triggered
                          ? "bg-accent/20 text-accent"
                          : a.active
                            ? "bg-up/15 text-up"
                            : "bg-surface text-muted"
                      }`}
                    >
                      {a.triggered ? tx("مفعّل", "Triggered") : a.active ? tx("نشط", "On") : tx("متوقف", "Off")}
                    </button>
                    <button
                      onClick={() => removeAlert(a.id)}
                      className="min-w-7 min-h-7 flex items-center justify-center text-muted hover:text-down"
                      aria-label={tx("حذف", "Delete")}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ));
            })()}
          </div>
        </div>
      )}

      {tab === "ai" && (
        <div className="flex-1 overflow-y-auto space-y-1.5">
          {aiZones.length > 0 || aiSummaryAr || aiSummaryEn ? (
            <button
              type="button"
              onClick={() => {
                setAIBannerVisible(true);
                onCloseMobile?.();
              }}
              className="w-full py-1.5 px-2.5 rounded-lg border border-accent/40 bg-accent/10 text-accent text-xs font-semibold hover:bg-accent/20 transition-colors flex items-center justify-center gap-1.5"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>{tx("فتح المحلل التفاعلي الحالي", "Open Live Chart AI Inspector")}</span>
            </button>
          ) : null}
          {aiHistory.length === 0 ? (
            <div className="py-8 text-center text-xs text-muted px-2">
              {tx("لا يوجد سجل تحليلات بعد", "No AI analysis history yet")}
            </div>
          ) : (
            aiHistory.map((item) => (
              <button
                key={item.id}
                onClick={() => {
                  setSymbol(item.symbol);
                  const rawMeta = item.zones_json;
                  const isWrapped = rawMeta && !Array.isArray(rawMeta) && typeof rawMeta === "object";
                  const zonesList = Array.isArray(rawMeta) ? rawMeta : Array.isArray(rawMeta?.zones) ? rawMeta.zones : [];
                  const savedBias = (isWrapped && typeof rawMeta.bias === "string" ? rawMeta.bias : "neutral") as "bullish" | "bearish" | "neutral";
                  if (isWrapped) {
                    setAIAnalysisPayload({
                      id: item.id,
                      symbol: item.symbol,
                      timeframe: item.timeframe,
                      school: (item.school as AISchool) || "confluence",
                      bias: savedBias,
                      confidence: rawMeta.confidence ?? 72,
                      summaryAr: item.summary_ar ?? "",
                      summaryEn: item.summary_en ?? "",
                      zones: zonesList,
                      primaryWave: rawMeta.primaryWave ?? null,
                      alternateWave: rawMeta.alternateWave ?? null,
                      primaryHarmonic: rawMeta.primaryHarmonic ?? null,
                      alternateHarmonic: rawMeta.alternateHarmonic ?? null,
                      harmonicPatterns: Array.isArray(rawMeta.harmonicPatterns) ? rawMeta.harmonicPatterns : undefined,
                      wyckoff: rawMeta.wyckoff ?? null,
                      priceAction: rawMeta.priceAction ?? null,
                      liquidity: rawMeta.liquidity ?? null,
                      divergences: Array.isArray(rawMeta.divergences) ? rawMeta.divergences : undefined,
                      volumeProfile: rawMeta.volumeProfile ?? null,
                      regime: rawMeta.regime ?? null,
                      gannCycles: rawMeta.gannCycles ?? null,
                      mtfSignals: Array.isArray(rawMeta.mtfSignals) ? rawMeta.mtfSignals : undefined,
                      structureBreaks: Array.isArray(rawMeta.structureBreaks) ? rawMeta.structureBreaks : [],
                      fibLevels: Array.isArray(rawMeta.fibLevels) ? rawMeta.fibLevels : [],
                      tradeSetup: rawMeta.tradeSetup ?? null,
                      invalidationPrice: rawMeta.invalidationPrice ?? null,
                      source: "cloud",
                      createdAt: item.created_at,
                    });
                  } else {
                    setAIAnalysis(
                      zonesList,
                      savedBias,
                      item.summary_ar ?? "",
                      item.summary_en ?? ""
                    );
                  }
                  onCloseMobile?.();
                }}
                className="w-full text-start p-2 rounded border border-border/50 bg-surface-2 hover:border-accent/50 text-xs space-y-1"
              >
                <div className="flex items-center justify-between font-mono">
                  <span className="text-text font-semibold">
                    {item.symbol} · {item.timeframe}
                  </span>
                  <span className="text-xs uppercase text-accent">{item.school}</span>
                </div>
                <p className="text-[13px] text-muted line-clamp-2 leading-relaxed">
                  {locale === "ar"
                    ? item.summary_ar || item.summary_en
                    : item.summary_en || item.summary_ar}
                </p>
              </button>
            ))
          )}
        </div>
      )}
      {tab === "objects" && (
        <div className="flex-1 overflow-y-auto space-y-1.5">
          {selectedDrawingIds.length >= 2 && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                groupSelectedDrawings(groupInputName || tx("مجموعة", "Group"));
                setGroupInputName("");
              }}
              className="flex items-center gap-1 p-1.5 rounded border border-accent/50 bg-accent/10"
            >
              <input
                type="text"
                value={groupInputName}
                onChange={(e) => setGroupInputName(e.target.value)}
                placeholder={tx("اسم المجموعة…", "Group name…")}
                className="flex-1 min-w-0 rounded border border-border bg-surface px-2 py-1 text-xs text-text outline-none"
              />
              <button
                type="submit"
                className="px-2.5 py-1 rounded bg-accent text-white text-xs font-semibold"
              >
                {tx("تجميع", "Group")} ({selectedDrawingIds.length})
              </button>
            </form>
          )}
          {drawings.length === 0 &&
          activeIndicators.length === 0 &&
          customScripts.length === 0 &&
          compareSymbols.length === 0 ? (
            <div className="py-8 text-center text-xs text-muted px-2">
              {tx("لا توجد عناصر أو رسومات على هذا الشارت", "No drawings or indicators on this chart")}
            </div>
          ) : (
            <>
              {activeIndicators.length > 0 && (
                <div className="space-y-1 pb-1.5 border-b border-border/50">
                  <div className="text-xs font-semibold text-muted px-1">
                    {tx("المؤشرات", "Indicators")} ({activeIndicators.length})
                  </div>
                  {activeIndicators.map((ind, idx) => (
                    <div
                      key={ind.id}
                      className="flex items-center justify-between p-1.5 rounded border border-border/50 bg-surface-2 text-xs gap-1"
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: ind.color || "#38bdf8" }}
                        />
                        <span className="truncate font-mono text-text">{ind.defId}</span>
                      </div>
                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => reorderIndicator(idx, idx - 1)}
                          className="p-1 text-muted hover:text-text disabled:opacity-30"
                          title={tx("تحريك للأعلى", "Move up")}
                        >
                          <ChevronUp className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === activeIndicators.length - 1}
                          onClick={() => reorderIndicator(idx, idx + 1)}
                          className="p-1 text-muted hover:text-text disabled:opacity-30"
                          title={tx("تحريك للأسفل", "Move down")}
                        >
                          <ChevronDown className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleIndicator(ind.id)}
                          className="p-1 text-muted hover:text-text"
                          aria-label={ind.visible ? tx("إخفاء", "Hide") : tx("إظهار", "Show")}
                        >
                          {ind.visible ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => removeIndicator(ind.id)}
                          className="p-1 text-muted hover:text-down"
                          aria-label={tx("حذف", "Delete")}
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {customScripts.length > 0 && (
                <div className="space-y-1 pb-1.5 border-b border-border/50">
                  <div className="text-xs font-semibold text-muted px-1">
                    {tx("سكربتات مرصاد", "MersadScript")} ({customScripts.length})
                  </div>
                  {customScripts.map((cs, idx) => {
                    const canEditSource = !cs.isPrivateRuntime && Boolean(cs.source?.trim());
                    return (
                      <div
                        key={cs.id}
                        className="flex items-center justify-between p-1.5 rounded border border-border/50 bg-surface-2 text-xs gap-1"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedIndicator(null);
                            setSelectedCustomScriptId(cs.id);
                            setIndicatorsModalOpen(true);
                          }}
                          className="truncate font-mono text-accent hover:underline text-start flex-1 min-w-0"
                          title={tx("إعدادات السكربت", "Script settings")}
                        >
                          {cs.title}
                        </button>
                        <div className="flex items-center gap-0.5 shrink-0">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => reorderCustomScripts(idx, idx - 1)}
                            className="p-1 text-muted hover:text-text disabled:opacity-30"
                            title={tx("تحريك للأعلى", "Move up")}
                          >
                            <ChevronUp className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === customScripts.length - 1}
                            onClick={() => reorderCustomScripts(idx, idx + 1)}
                            className="p-1 text-muted hover:text-text disabled:opacity-30"
                            title={tx("تحريك للأسفل", "Move down")}
                          >
                            <ChevronDown className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedIndicator(null);
                              setSelectedCustomScriptId(cs.id);
                              setIndicatorsModalOpen(true);
                            }}
                            className="p-1 text-muted hover:text-accent"
                            title={tx("إعدادات السكربت", "Script settings")}
                            aria-label={tx("إعدادات السكربت", "Script settings")}
                          >
                            <Settings className="w-3 h-3" />
                          </button>
                          {canEditSource && (
                            <button
                              type="button"
                              onClick={() => openCustomScriptEditor(cs.id)}
                              className="p-1 text-muted hover:text-accent"
                              title={tx("تعديل الكود", "Edit source")}
                              aria-label={tx("تعديل الكود", "Edit source")}
                            >
                              <Code2 className="w-3 h-3" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => toggleCustomScript(cs.id)}
                            className="p-1 text-muted hover:text-text"
                            aria-label={cs.visible ? tx("إخفاء", "Hide") : tx("إظهار", "Show")}
                          >
                            {cs.visible ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                          </button>
                          <button
                            type="button"
                            onClick={() => removeCustomScriptFromChart(cs.id)}
                            className="p-1 text-muted hover:text-down"
                            aria-label={tx("حذف", "Delete")}
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {compareSymbols.length > 0 && (
                <div className="space-y-1 pb-1.5 border-b border-border/50">
                  <div className="text-xs font-semibold text-muted px-1">
                    {tx("رموز المقارنة", "Compare Symbols")} ({compareSymbols.length})
                  </div>
                  {compareSymbols.map((sym) => (
                    <div
                      key={sym}
                      className="flex items-center justify-between p-1.5 rounded border border-border/50 bg-surface-2 text-xs gap-1"
                    >
                      <span className="truncate font-mono text-text">{sym}</span>
                      <button
                        type="button"
                        onClick={() => removeCompareSymbol(sym)}
                        className="p-1 text-muted hover:text-down"
                        aria-label={tx("حذف", "Delete")}
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {drawings.length > 0 && (
                <div className="text-xs font-semibold text-muted px-1">
                  {tx("الرسومات", "Drawings")} ({drawings.length})
                </div>
              )}

              {drawingGroups.map((grp) => {
                const grpMembers = drawings.filter((d) => d.groupId === grp.id);
                if (grpMembers.length === 0) return null;
                return (
                  <div key={grp.id} className="rounded border border-border/60 bg-surface-2/60 p-1.5 space-y-1">
                    <div className="flex items-center justify-between text-xs font-semibold text-text gap-1">
                      {editingGroupId === grp.id ? (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            renameDrawingGroup(grp.id, editingGroupName);
                            setEditingGroupId(null);
                          }}
                          className="flex-1 flex items-center gap-1 min-w-0"
                        >
                          <input
                            type="text"
                            value={editingGroupName}
                            onChange={(e) => setEditingGroupName(e.target.value)}
                            onBlur={() => {
                              renameDrawingGroup(grp.id, editingGroupName);
                              setEditingGroupId(null);
                            }}
                            autoFocus
                            className="flex-1 min-w-0 rounded border border-accent bg-surface px-1.5 py-0.5 text-xs text-text outline-none"
                          />
                        </form>
                      ) : (
                        <span className="truncate">
                          {grp.name} ({grpMembers.length})
                        </span>
                      )}
                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingGroupId(grp.id);
                            setEditingGroupName(grp.name);
                          }}
                          className="p-0.5 text-muted hover:text-text"
                          title={tx("إعادة تسمية المجموعة", "Rename group")}
                        >
                          <Pencil className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleDrawingGroupLock(grp.id)}
                          className="p-0.5 text-muted hover:text-text"
                          title={grp.locked ? tx("فتح قفل المجموعة", "Unlock group") : tx("قفل المجموعة", "Lock group")}
                        >
                          {grp.locked ? <Lock className="w-3 h-3 text-accent" /> : <Unlock className="w-3 h-3" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleDrawingGroupVisibility(grp.id)}
                          className="p-0.5 text-muted hover:text-text"
                          title={grp.visible ? tx("إخفاء المجموعة", "Hide group") : tx("إظهار المجموعة", "Show group")}
                        >
                          {grp.visible ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => ungroupDrawingGroup(grp.id)}
                          className="p-0.5 text-muted hover:text-accent"
                          title={tx("فك التجميع", "Ungroup")}
                        >
                          <Layers className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteDrawingGroup(grp.id)}
                          className="p-0.5 text-muted hover:text-down"
                          title={tx("حذف المجموعة", "Delete group")}
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                    {grpMembers.map((d) => {
                      const isSelected = selectedDrawingId === d.id;
                      const isChecked = selectedDrawingIds.includes(d.id);
                      return (
                        <div
                          key={d.id}
                          onClick={() => {
                            setSelectedDrawingId(d.id);
                            const firstPt = d.points?.[0];
                            if (firstPt && typeof firstPt === "object" && Number.isFinite(firstPt.timestamp)) {
                              chartActionsRef.current?.scrollToTimestamp?.(firstPt.timestamp);
                            }
                          }}
                          className={`flex items-center justify-between ps-2 p-1.5 rounded border text-xs cursor-pointer ${
                            isSelected ? "border-accent bg-accent/10" : "border-border/40 bg-surface hover:border-border"
                          }`}
                        >
                          <div className="flex items-center gap-1.5 min-w-0">
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onClick={(e) => e.stopPropagation()}
                              onChange={() => toggleSelectDrawing(d.id)}
                              className="accent-accent w-3 h-3 shrink-0"
                            />
                            <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: d.color || "#7c3aed" }} />
                            <span className="truncate font-mono text-text">{d.label || d.tool}</span>
                          </div>
                          <div className="flex items-center gap-0.5 shrink-0">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                reorderDrawing(d.id, "up");
                              }}
                              className="p-1 text-muted hover:text-text"
                              title={tx("للأعلى", "Move up")}
                            >
                              <ChevronUp className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                reorderDrawing(d.id, "down");
                              }}
                              className="p-1 text-muted hover:text-text"
                              title={tx("للأسفل", "Move down")}
                            >
                              <ChevronDown className="w-3 h-3" />
                            </button>
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleDrawing(d.id);
                              }}
                              className="p-1 text-muted hover:text-text"
                              aria-label={d.visible ? tx("إخفاء", "Hide") : tx("إظهار", "Show")}
                            >
                              {d.visible ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                            </button>
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                removeDrawing(d.id);
                              }}
                              className="p-1 text-muted hover:text-down"
                              aria-label={tx("حذف", "Delete")}
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })}

              {drawings
                .filter((d) => !d.groupId || !drawingGroups.some((g) => g.id === d.groupId))
                .map((d) => {
                  const isSelected = selectedDrawingId === d.id;
                  const isChecked = selectedDrawingIds.includes(d.id);
                  return (
                    <div
                      key={d.id}
                      onClick={() => {
                        setSelectedDrawingId(d.id);
                        const firstPt = d.points?.[0];
                        if (firstPt && typeof firstPt === "object" && Number.isFinite(firstPt.timestamp)) {
                          chartActionsRef.current?.scrollToTimestamp?.(firstPt.timestamp);
                        }
                      }}
                      className={`flex items-center justify-between p-2 rounded border text-xs cursor-pointer ${
                        isSelected
                          ? "border-accent bg-accent/10"
                          : "border-border/50 bg-surface-2 hover:border-border"
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onClick={(e) => e.stopPropagation()}
                          onChange={() => toggleSelectDrawing(d.id)}
                          className="accent-accent w-3 h-3 shrink-0"
                        />
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: d.color || "#7c3aed" }}
                        />
                        <span className="truncate font-mono text-text">
                          {d.label || d.tool}
                        </span>
                      </div>
                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            reorderDrawing(d.id, "up");
                          }}
                          className="p-1 text-muted hover:text-text"
                          title={tx("للأعلى", "Move up")}
                        >
                          <ChevronUp className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            reorderDrawing(d.id, "down");
                          }}
                          className="p-1 text-muted hover:text-text"
                          title={tx("للأسفل", "Move down")}
                        >
                          <ChevronDown className="w-3 h-3" />
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            updateDrawing(d.id, { locked: !d.locked });
                          }}
                          className="p-1 text-muted hover:text-text"
                          aria-label={d.locked ? tx("فتح القفل", "Unlock") : tx("قفل", "Lock")}
                        >
                          {d.locked ? <Lock className="w-3 h-3 text-accent" /> : <Unlock className="w-3 h-3" />}
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleDrawing(d.id);
                          }}
                          className="p-1 text-muted hover:text-text"
                          aria-label={d.visible ? tx("إخفاء", "Hide") : tx("إظهار", "Show")}
                        >
                          {d.visible ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            removeDrawing(d.id);
                          }}
                          className="p-1 text-muted hover:text-down"
                          aria-label={tx("حذف", "Delete")}
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  );
                })}
            </>
          )}
        </div>
      )}

      {tab === "screener" && (
        <div className="flex-1 flex flex-col overflow-hidden text-xs space-y-2">
          <div className="flex items-center gap-1">
            {(
              [
                { id: "all", ar: "الأكثر تداولاً", en: "Volume" },
                { id: "gainers", ar: "رابحون", en: "Gainers" },
                { id: "losers", ar: "خاسرون", en: "Losers" },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setScreenerFilter(f.id)}
                className={`flex-1 py-1 rounded border text-xs ${
                  screenerFilter === f.id
                    ? "border-accent bg-accent/15 text-accent font-medium"
                    : "border-border bg-surface-2 text-muted hover:text-text"
                }`}
              >
                {tx(f.ar, f.en)}
              </button>
            ))}
          </div>
          <input
            type="text"
            value={screenerQuery}
            onChange={(e) => setScreenerQuery(e.target.value)}
            placeholder={tx("تصفية الرمز…", "Filter symbol…")}
            className="w-full rounded border border-border bg-surface-2 px-2 py-1 text-xs outline-none focus:border-accent"
          />
          <div className="flex-1 overflow-y-auto divide-y divide-border/50">
            {[...allTickers, ...screenerDelayedRows]
              .filter((t) => !screenerQuery || t.symbol.toLowerCase().includes(screenerQuery.toLowerCase()))
              .filter((t) =>
                screenerFilter === "gainers"
                  ? t.priceChangePercent > 0
                  : screenerFilter === "losers"
                  ? t.priceChangePercent < 0
                  : true
              )
              .sort((a, b) =>
                screenerFilter === "gainers"
                  ? b.priceChangePercent - a.priceChangePercent
                  : screenerFilter === "losers"
                  ? a.priceChangePercent - b.priceChangePercent
                  : b.quoteVolume - a.quoteVolume
              )
              .slice(0, 50)
              .map((t) => (
                <button
                  key={t.symbol}
                  type="button"
                  onClick={() => {
                    setSymbol(t.symbol);
                    onCloseMobile?.();
                  }}
                  className={`w-full py-1.5 px-1.5 flex items-center justify-between hover:bg-surface-2 text-xs font-mono ${
                    t.symbol === activeSymbol ? "bg-accent/10 text-accent" : "text-text"
                  }`}
                >
                  <span className="flex items-center gap-1.5 min-w-0 max-w-[105px]">
                    <AssetIcon symbol={t.symbol} size={16} />
                    <span className="font-semibold truncate">{t.symbol}</span>
                  </span>
                  <span dir="ltr" className="text-muted">{formatAssetPrice(t.lastPrice, t.symbol)}</span>
                  <span dir="ltr" className={t.priceChangePercent >= 0 ? "text-up" : "text-down"}>
                    {formatSignedPercent(t.priceChangePercent)}
                  </span>
                </button>
              ))}
          </div>
        </div>
      )}

      {tab === "qa" && (
        <div className="flex-1 overflow-y-auto space-y-2 text-xs">
          <div className="p-2 rounded border border-border bg-surface-2 space-y-1.5">
            <div className="font-semibold text-text">{tx("اسأل الشارت مجاناً", "Ask the Chart Q&A")}</div>
            <p className="text-xs text-muted">
              {tx("تحليل فوري مباشر من الشموع المعروضة على الشارت.", "Instant technical read directly from visible bars.")}
            </p>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => runInChartQA("trend")}
                className="p-1.5 rounded border border-border bg-surface hover:border-accent text-xs"
              >
                {tx("ما هو الاتجاه؟", "Trend Direction?")}
              </button>
              <button
                type="button"
                onClick={() => runInChartQA("sr")}
                className="p-1.5 rounded border border-border bg-surface hover:border-accent text-xs"
              >
                {tx("الدعوم والمقاومات", "Key S/R Levels")}
              </button>
              <button
                type="button"
                onClick={() => runInChartQA("rsi")}
                className="p-1.5 rounded border border-border bg-surface hover:border-accent text-xs"
              >
                {tx("قراءة الزخم RSI", "RSI Momentum")}
              </button>
              <button
                type="button"
                onClick={() => runInChartQA("plan")}
                className="p-1.5 rounded border border-border bg-surface hover:border-accent text-xs"
              >
                {tx("خطة الدخول والهدف", "Entry Plan (R:R)")}
              </button>
            </div>
          </div>
          {qaOutput && (
            <div className="p-2.5 rounded border border-accent/40 bg-accent/10 font-mono text-[13px] text-text leading-relaxed">
              {qaOutput}
            </div>
          )}
        </div>
      )}

      {tab === "data" && (
        <div className="flex-1 flex flex-col overflow-hidden text-xs">
          <div className="flex items-center justify-between mb-2 px-1">
            <span className="font-semibold text-muted">
              {snapshot ? `${snapshot.symbol} (${snapshot.timeframe})` : tx("بيانات الشموع", "Candle Data")}
            </span>
            <button
              type="button"
              disabled={!snapshot || snapshot.bars.length === 0}
              onClick={() => {
                if (!snapshot) return;
                const indKeysPerInd = snapshot.indicators.map((ind) => Object.keys(ind.latest));
                const indHeaders = snapshot.indicators.flatMap((ind, i) =>
                  indKeysPerInd[i].map((k) => `${ind.name}_${k}`)
                );
                const rows = [
                  ["time", "open", "high", "low", "close", "volume", ...indHeaders].join(","),
                  ...snapshot.bars.map((b, idx) => {
                    const rowVals = snapshot.indicators.flatMap((ind, i) => {
                      const rowObj = ind.history?.[idx] ?? (idx === snapshot.bars.length - 1 ? ind.latest : {});
                      return indKeysPerInd[i].map((k) =>
                        rowObj[k] !== undefined ? String(rowObj[k]) : ""
                      );
                    });
                    return [
                      new Date(b.time).toISOString(),
                      b.open,
                      b.high,
                      b.low,
                      b.close,
                      b.volume,
                      ...rowVals,
                    ].join(",");
                  }),
                ];
                const blob = new Blob([rows.join("\n")], { type: "text/csv;charset=utf-8;" });
                const url = URL.createObjectURL(blob);
                const a = document.createElement("a");
                a.href = url;
                a.download = `mersadx-${snapshot.symbol}-${snapshot.timeframe}.csv`;
                a.click();
                URL.revokeObjectURL(url);
              }}
              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-border bg-surface-2 text-xs text-accent hover:border-accent disabled:opacity-40"
            >
              <Download className="w-3.5 h-3.5" />
              <span>CSV</span>
            </button>
          </div>
          {!snapshot || snapshot.bars.length === 0 ? (
            <div className="py-8 text-center text-muted">
              {tx("يتم تحميل بيانات الشموع…", "Loading candle data…")}
            </div>
          ) : (
            <div className="flex-1 overflow-y-auto space-y-2">
              {(() => {
                const latestBar = snapshot.bars[snapshot.bars.length - 1];
                const bar = hoveredCandle
                  ? hoveredCandle
                  : latestBar
                    ? {
                        timestamp: latestBar.time,
                        open: latestBar.open,
                        high: latestBar.high,
                        low: latestBar.low,
                        close: latestBar.close,
                        volume: latestBar.volume,
                        changePct:
                          latestBar.open > 0
                            ? ((latestBar.close - latestBar.open) / latestBar.open) * 100
                            : 0,
                      }
                    : null;
                if (!bar) return null;
                const rng = bar.high - bar.low;
                return (
                  <div className="p-2 rounded border border-accent/30 bg-surface-2 space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-accent">
                        {hoveredCandle
                          ? tx("الشمعة عند المؤشر", "Cursor Bar")
                          : tx("آخر شمعة", "Latest Bar")}
                      </span>
                      <span dir="ltr" className="font-mono text-muted">
                        {new Date(bar.timestamp).toLocaleTimeString([], {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-x-3 gap-y-1 font-mono text-xs" dir="ltr">
                      <div className="flex justify-between">
                        <span className="text-muted">O</span>
                        <span className="text-text">{formatAssetPrice(bar.open, snapshot.symbol)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-muted">H</span>
                        <span className="text-up">{formatAssetPrice(bar.high, snapshot.symbol)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-muted">L</span>
                        <span className="text-down">{formatAssetPrice(bar.low, snapshot.symbol)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-muted">C</span>
                        <span className={bar.close >= bar.open ? "text-up" : "text-down"}>
                          {formatAssetPrice(bar.close, snapshot.symbol)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-muted">Chg</span>
                        <span className={bar.changePct >= 0 ? "text-up" : "text-down"}>
                          {bar.changePct >= 0 ? "+" : ""}
                          {bar.changePct.toFixed(2)}%
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-muted">Rng</span>
                        <span className="text-text">{formatAssetPrice(rng, snapshot.symbol)}</span>
                      </div>
                      <div className="col-span-2 flex justify-between border-t border-border/40 pt-1">
                        <span className="text-muted">Vol</span>
                        <span className="text-text">{Math.round(bar.volume).toLocaleString()}</span>
                      </div>
                    </div>
                  </div>
                );
              })()}
              {snapshot.indicators.length > 0 && (
                <div className="p-2 rounded border border-border bg-surface-2 space-y-1">
                  <div className="text-xs font-semibold text-muted">
                    {tx("المؤشرات الحالية", "Active Indicators")}
                  </div>
                  {snapshot.indicators.map((ind) => (
                    <div key={ind.id} className="flex items-center justify-between gap-2 font-mono text-xs">
                      <span className="text-accent font-semibold">{ind.name}</span>
                      <span className="text-text truncate">
                        {Object.entries(ind.latest)
                          .map(([k, v]) => `${k}:${v?.toFixed(2)}`)
                          .join(" ") || "--"}
                      </span>
                    </div>
                  ))}
                </div>
              )}
              <div className="border border-border rounded overflow-auto max-h-72">
                <table className="w-full text-xs font-mono">
                  <thead className="sticky top-0 z-10 bg-surface-2 text-muted border-b border-border">
                    <tr>
                      <th className="p-1 text-start">{tx("وقت", "Time")}</th>
                      <th className="p-1 text-end">O</th>
                      <th className="p-1 text-end">C</th>
                      <th className="p-1 text-end">V</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/50">
                    {snapshot.bars
                      .slice(-30)
                      .reverse()
                      .map((b) => (
                        <tr key={b.time}>
                          <td dir="ltr" className="p-1 text-muted">
                            {new Date(b.time).toLocaleTimeString([], {
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </td>
                          <td dir="ltr" className="p-1 text-end">{formatAssetPrice(b.open, snapshot.symbol)}</td>
                          <td
                            dir="ltr"
                            className={`p-1 text-end ${
                              b.close >= b.open ? "text-up" : "text-down"
                            }`}
                          >
                            {formatAssetPrice(b.close, snapshot.symbol)}
                          </td>
                          <td dir="ltr" className="p-1 text-end text-muted">{Math.round(b.volume)}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {tab === "news" && (
        <div className="flex-1 overflow-y-auto space-y-1.5 text-xs">
          <div className="flex items-center justify-between gap-1 px-1 pb-1">
            <span className="font-semibold text-muted flex items-center gap-1 min-w-0 truncate">
              <Newspaper className="w-3.5 h-3.5 text-accent shrink-0" />
              {tx("أخبار السوق", "Market News")}
            </span>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                data-testid="news-lang-toggle"
                aria-pressed={newsLang === "ar"}
                onClick={() => setNewsLang((l) => (l === "ar" ? "en" : "ar"))}
                disabled={newsLoading}
                className={`px-2 py-1 rounded border text-[11px] font-medium transition-colors disabled:opacity-50 ${
                  newsLang === "ar"
                    ? "border-accent bg-accent/15 text-accent"
                    : "border-border bg-surface-2 text-muted hover:text-text"
                }`}
                title={tx("ترجمة عربية اختيارية للأخبار", "Toggle optional Arabic translation")}
              >
                {newsLang === "ar" ? tx("عربي", "AR") : "EN→ع"}
              </button>
              <button
                type="button"
                onClick={() => setNewsRefreshTick((t) => t + 1)}
                disabled={newsLoading}
                className="inline-flex items-center gap-1 px-2 py-1 rounded border border-border bg-surface-2 text-xs text-muted hover:text-text disabled:opacity-50"
                title={tx("تحديث الأخبار", "Refresh news")}
              >
                <RefreshCw className={`w-3 h-3 ${newsLoading ? "animate-spin" : ""}`} />
                <span>{tx("تحديث", "Refresh")}</span>
              </button>
            </div>
          </div>
          {newsLang === "ar" && newsTransNote && (
            <div className="mx-1 px-2 py-1 rounded border border-amber-500/30 bg-amber-500/10 text-[11px] text-amber-400">
              {tx(
                "الترجمة الآلية غير متاحة حالياً — تم عرض العناوين الأصلية.",
                "Arabic translation currently unavailable — showing original headlines."
              )}
            </div>
          )}
          {newsLoading ? (
            <div className="py-8 text-center text-muted">{tx("جاري تحميل الأخبار…", "Loading news…")}</div>
          ) : newsArticles.length === 0 ? (
            <div className="py-8 text-center text-muted px-2">
              {tx("لا توجد أخبار حالياً لهذا الرمز.", "No headlines currently available.")}
            </div>
          ) : (
            newsArticles.map((art, idx) => {
              const relTime = formatNewsTimeAgo(art.seendate, tx);
              const displayTitle = newsLang === "ar" && art.titleAr ? art.titleAr : art.title;
              return (
                <a
                  key={`${art.url}-${idx}`}
                  href={art.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block p-2 rounded border border-border/50 bg-surface-2 hover:border-accent/50 transition-colors space-y-1"
                >
                  <div className="flex items-center justify-between gap-2 text-xs text-muted font-mono">
                    <span className="inline-flex items-center gap-1 text-accent truncate">
                      <Newspaper className="w-3.5 h-3.5 shrink-0" />
                      {art.source}
                    </span>
                    {relTime && <span className="shrink-0 text-muted">{relTime}</span>}
                  </div>
                  <p
                    dir={newsLang === "ar" && art.titleAr ? "rtl" : undefined}
                    className="text-[13px] text-text line-clamp-3 leading-relaxed"
                  >
                    {displayTitle}
                  </p>
                </a>
              );
            })
          )}
        </div>
      )}

      {tab === "calendar" && (
        <div className="flex-1 overflow-y-auto space-y-1.5 text-xs">
          <div className="flex items-center justify-between px-1 pb-1">
            <span className="font-semibold text-muted flex items-center gap-1">
              <Calendar className="w-3.5 h-3.5 text-accent" />
              {tx("المفكرة الاقتصادية", "Economic Calendar")}
            </span>
            <span className="text-xs font-mono text-muted">
              {Intl.DateTimeFormat().resolvedOptions().timeZone}
            </span>
          </div>
          {calendarLoaded &&
            (() => {
              const nextHigh = liveCalendarEvents
                .filter((ev) => ev.impact === "high" && ev.dateMs > calendarNowMs)
                .sort((a, b) => a.dateMs - b.dateMs)[0];
              const cd = nextHigh ? formatMacroCountdown(nextHigh.dateMs, calendarNowMs, tx) : null;
              if (!nextHigh || !cd) return null;
              return (
                <div className="p-2 rounded border border-rose-500/35 bg-rose-500/10 text-xs space-y-0.5">
                  <div className="flex items-center justify-between font-mono text-rose-400">
                    <span>{tx("الحدث المهم القادم", "Next High-Impact")}</span>
                    <span>{cd}</span>
                  </div>
                  <div className="font-medium text-text truncate">
                    {nextHigh.currency} · {locale === "ar" ? nextHigh.titleAr : nextHigh.titleEn}
                  </div>
                </div>
              );
            })()}
          <div className="flex items-center gap-1 flex-wrap px-0.5">
            {(
              [
                { id: "all", ar: "الكل", en: "All", cls: "" },
                { id: "high", ar: "مرتفع", en: "High", cls: "text-rose-400" },
                { id: "medium", ar: "متوسط", en: "Med", cls: "text-amber-400" },
                { id: "low", ar: "منخفض", en: "Low", cls: "text-slate-400" },
              ] as const
            ).map((imp) => (
              <button
                key={imp.id}
                type="button"
                onClick={() => setCalendarImpactFilter(imp.id)}
                className={`px-2 py-1 rounded border text-xs ${
                  calendarImpactFilter === imp.id
                    ? "border-accent bg-accent/15 text-accent font-semibold"
                    : `border-border bg-surface-2 ${imp.cls || "text-muted"} hover:text-text`
                }`}
              >
                {tx(imp.ar, imp.en)}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1 flex-wrap px-0.5">
            {(["all", "USD", "EUR", "GBP", "JPY", "AUD"] as const).map((cur) => (
              <button
                key={cur}
                type="button"
                onClick={() => setCalendarCurrencyFilter(cur)}
                className={`px-2 py-0.5 rounded border text-xs font-mono ${
                  calendarCurrencyFilter === cur
                    ? "border-accent bg-accent/15 text-accent font-semibold"
                    : "border-border bg-surface-2 text-muted hover:text-text"
                }`}
              >
                {cur === "all" ? tx("كل العملات", "All CCY") : cur}
              </button>
            ))}
          </div>
          {!calendarLoaded ? (
            <div className="py-8 text-center text-muted">
              {tx("جاري تحميل المفكرة الحية…", "Loading live calendar…")}
            </div>
          ) : (
            (() => {
              const filteredEvents = liveCalendarEvents.filter((ev) => {
                if (calendarImpactFilter !== "all" && ev.impact !== calendarImpactFilter) return false;
                if (calendarCurrencyFilter !== "all" && ev.currency !== calendarCurrencyFilter) return false;
                return true;
              });
              if (filteredEvents.length === 0) {
                return (
                  <div className="py-8 text-center text-muted">
                    {liveCalendarEvents.length === 0
                      ? tx("لا توجد أحداث اقتصادية مجدولة متاحة حالياً من المزوّد.", "No verified macro calendar events available right now.")
                      : tx("لا توجد أحداث مطابقة لهذا الفلتر.", "No events match current filters.")}
                  </div>
                );
              }
              return filteredEvents.map((ev) => {
                const dt = new Date(ev.dateMs);
                const dateStr = dt.toLocaleDateString(locale === "ar" ? "ar-EG" : "en-US", {
                  month: "short",
                  day: "numeric",
                });
                const timeStr = dt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
                const impactBadgeCls =
                  ev.impact === "high"
                    ? "bg-rose-500/15 text-rose-400"
                    : ev.impact === "medium"
                      ? "bg-amber-500/15 text-amber-400"
                      : "bg-slate-500/15 text-slate-400";
                return (
                  <div
                    key={ev.id}
                    className="p-2 rounded border border-border/60 bg-surface-2/80 space-y-1"
                  >
                    <div className="flex items-center justify-between text-xs font-mono">
                      <span className="px-1.5 py-0.5 rounded bg-surface border border-border text-text font-semibold">
                        {ev.currency}
                      </span>
                      <span className={`px-1.5 py-0.5 rounded font-semibold ${impactBadgeCls}`}>
                        {ev.impact === "high" ? tx("تأثير مرتفع", "High") : ev.impact === "medium" ? tx("متوسط", "Medium") : tx("منخفض", "Low")}
                      </span>
                    </div>
                    <div className="font-medium text-text text-[13px]">
                      {locale === "ar" ? ev.titleAr : ev.titleEn}
                    </div>
                    {(ev.forecast || ev.previous || ev.actual) && (
                      <div className="text-xs font-mono text-muted flex gap-2" dir="ltr">
                        {ev.actual && <span>Act: {ev.actual}</span>}
                        {ev.forecast && <span>Fcst: {ev.forecast}</span>}
                        {ev.previous && <span>Prev: {ev.previous}</span>}
                      </div>
                    )}
                    <div className="text-xs font-mono text-muted" dir="ltr">
                      {dateStr} · {timeStr}
                    </div>
                  </div>
                );
              });
            })()
          )}
        </div>
      )}

      {tab === "portfolio" && (
        <div className="flex-1 flex flex-col overflow-hidden text-xs space-y-2">
          <div className="flex items-center justify-between px-1">
            <span className="font-semibold text-muted">{tx("محفظتي", "My Portfolio")}</span>
            <div className="flex items-center gap-1">
              <Link
                href="/portfolio"
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-border bg-surface-2 text-xs text-accent hover:border-accent"
              >
                {tx("لوحة المحفظة", "Full view")}
              </Link>
              {portfolio.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    const csv = formatPortfolioCsv(portfolio, getRailQuote);
                    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement("a");
                    a.href = url;
                    a.download = "mersadx-portfolio.csv";
                    a.click();
                    URL.revokeObjectURL(url);
                  }}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-border bg-surface-2 text-xs text-accent hover:border-accent"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>CSV</span>
                </button>
              )}
            </div>
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const sym = (pfSymbol || activeSymbol).trim().toUpperCase();
              const qty = Number(pfQty);
              const buyPrice = Number(pfBuy);
              if (!sym || !Number.isFinite(qty) || qty <= 0 || !Number.isFinite(buyPrice) || buyPrice <= 0) {
                return;
              }
              addPortfolioEntry({ symbol: sym, qty, buyPrice });
              setPfQty("");
              setPfBuy("");
            }}
            className="grid grid-cols-3 gap-1 p-1.5 rounded border border-border bg-surface-2"
          >
            <input
              value={pfSymbol}
              onChange={(e) => setPfSymbol(e.target.value)}
              placeholder={activeSymbol}
              className="rounded border border-border bg-surface px-1.5 py-1 text-xs font-mono outline-none"
            />
            <input
              type="number"
              step="any"
              value={pfQty}
              onChange={(e) => setPfQty(e.target.value)}
              placeholder={tx("الكمية", "Qty")}
              className="rounded border border-border bg-surface px-1.5 py-1 text-xs font-mono outline-none"
            />
            <div className="flex gap-1">
              <input
                type="number"
                step="any"
                value={pfBuy}
                onChange={(e) => setPfBuy(e.target.value)}
                placeholder={tx("سعر", "Buy")}
                className="w-full min-w-0 rounded border border-border bg-surface px-1.5 py-1 text-xs font-mono outline-none"
              />
              <button
                type="submit"
                className="px-2 rounded bg-accent text-white text-xs shrink-0"
              >
                +
              </button>
            </div>
          </form>

          {(() => {
            const railSummary = computePortfolioSummary(portfolio, getRailQuote);
            const openPortfolio = railSummary.openLots;
            const totalVal = railSummary.totalValue;
            const totalPnl = railSummary.unrealizedPnl;
            const totalPct = railSummary.unrealizedPnlPct;
            const realizedPnl = railSummary.realizedPnl;
            // Compute weighted-average summary per symbol when multiple buy lots exist
            const bySymbol = new Map<string, { qty: number; cost: number; lots: typeof portfolio }>();
            for (const lot of openPortfolio) {
              const prev = bySymbol.get(lot.symbol) ?? { qty: 0, cost: 0, lots: [] };
              prev.qty += lot.qty;
              prev.cost += lot.qty * lot.buyPrice;
              prev.lots.push(lot);
              bySymbol.set(lot.symbol, prev);
            }
            const multiLotSymbols = Array.from(bySymbol.entries()).filter(([, g]) => g.lots.length > 1);
            return (
              <div className="flex-1 overflow-y-auto space-y-1.5">
                {portfolio.length > 0 && (
                  <div dir="ltr" className="p-2 rounded border border-border bg-surface-2 space-y-0.5 font-mono text-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-text font-semibold">${totalVal.toFixed(2)}</span>
                      <span className={totalPnl >= 0 ? "text-up" : "text-down"}>
                        {totalPnl >= 0 ? "+" : ""}${totalPnl.toFixed(2)} ({totalPct.toFixed(2)}%)
                      </span>
                    </div>
                    {railSummary.closedLots.length > 0 && (
                      <div className="flex items-center justify-between text-muted">
                        <span>{tx("محقق", "Realized")}</span>
                        <span className={realizedPnl >= 0 ? "text-up" : "text-down"}>
                          {realizedPnl >= 0 ? "+" : ""}${realizedPnl.toFixed(2)}
                        </span>
                      </div>
                    )}
                  </div>
                )}
                {multiLotSymbols.length > 0 && (
                  <div className="space-y-1">
                    {multiLotSymbols.map(([sym, grp]) => {
                      const avgBuy = grp.qty > 0 ? grp.cost / grp.qty : 0;
                      const cur = getRailQuote(sym)?.price ?? avgBuy;
                      const val = cur * grp.qty;
                      const pnlPct = avgBuy > 0 ? ((cur - avgBuy) / avgBuy) * 100 : 0;
                      return (
                        <div
                          key={`avg-${sym}`}
                          className="px-2 py-1 rounded border border-accent/30 bg-accent/5 flex items-center justify-between text-xs font-mono"
                        >
                          <span className="text-text font-semibold">
                            {sym} ({grp.lots.length}× {tx("متوسط", "avg")} @ {formatAssetPrice(avgBuy, sym)})
                          </span>
                          <span dir="ltr" className={pnlPct >= 0 ? "text-up" : "text-down"}>
                            ${val.toFixed(2)} ({pnlPct >= 0 ? "+" : ""}
                            {pnlPct.toFixed(2)}%)
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
                {openPortfolio.length === 0 ? (
                  <div className="py-6 text-center text-muted">
                    {tx("أضف ممتلكاتك لمتابعة الربح والخسارة الحية", "Add holdings to track live PnL")}
                  </div>
                ) : (
                  openPortfolio.map((h) => {
                    const cur = getRailQuote(h.symbol)?.price ?? h.buyPrice;
                    const val = cur * h.qty;
                    const pnl = (cur - h.buyPrice) * h.qty;
                    const pnlPct = h.buyPrice > 0 ? ((cur - h.buyPrice) / h.buyPrice) * 100 : 0;
                    const sharePct = totalVal > 0 ? (val / totalVal) * 100 : 0;
                    return (
                      <div
                        key={h.id}
                        className="p-2 rounded border border-border/60 bg-surface-2/60 flex items-center justify-between gap-2"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <AssetIcon symbol={h.symbol} size={20} />
                          <div className="min-w-0">
                            <div className="font-mono font-semibold text-text">
                              {h.symbol} · {sharePct.toFixed(0)}%
                            </div>
                            <div dir="ltr" className="text-xs font-mono text-muted">
                              {h.qty} @ {h.buyPrice} → {formatAssetPrice(cur, h.symbol)}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <div dir="ltr" className="text-end font-mono">
                            <div className="text-text">${val.toFixed(2)}</div>
                            <div className={`text-xs ${pnl >= 0 ? "text-up" : "text-down"}`}>
                              {pnl >= 0 ? "+" : ""}
                              {pnlPct.toFixed(2)}%
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => removePortfolioEntry(h.id)}
                            className="min-w-7 min-h-7 flex items-center justify-center text-muted hover:text-down"
                            aria-label={tx("حذف", "Delete")}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            );
          })()}
        </div>
      )}
        </aside>
  ) : null;

  if (isMobileViewport && mobileOpen) {
    return (
      <MobileBottomSheet
        open={mobileOpen}
        onClose={() => onCloseMobile?.()}
        title={tx(
          RAIL_BUTTONS.find((b) => b.id === tab)?.ar ?? "قائمة المراقبة",
          RAIL_BUTTONS.find((b) => b.id === tab)?.en ?? "Watchlist"
        )}
        fullHeight
        testId="mobile-watchlist-sheet"
        dir={dir}
      >
        {asideElement}
      </MobileBottomSheet>
    );
  }

  return (
    <div className="hidden md:flex shrink-0 h-full bg-surface">
      {asideElement}

      {/* Right Vertical Pinned Edge Rail (44px-48px) + "+" Overflow Customization */}
      <nav
        className="relative w-11 md:w-12 border-s border-border liquid-glass shrink-0 flex flex-col items-center py-1.5 gap-1 no-select overflow-y-auto overflow-x-hidden no-scrollbar"
        aria-label={tx("شريط الأدوات الجانبي", "Right Icon Rail")}
      >
        {RAIL_BUTTONS.filter((btn) => pinnedRightRailTabs.includes(btn.id)).map((btn) => {
          const Icon = btn.icon;
          const active = drawerOpen && tab === btn.id;
          return (
            <button
              key={btn.id}
              type="button"
              onClick={() => {
                setRailMoreOpen(false);
                if (tab === btn.id) {
                  setDrawerOpen((o) => !o);
                } else {
                  setTab(btn.id);
                  setDrawerOpen(true);
                }
              }}
              className={`relative w-8 h-8 rounded-md flex items-center justify-center transition-colors shrink-0 ${
                active
                  ? "bg-accent/15 text-accent border border-accent/40"
                  : "text-muted hover:text-text hover:bg-surface-2"
              }`}
              title={tx(btn.ar, btn.en)}
              aria-label={tx(btn.ar, btn.en)}
            >
              <Icon className="w-4 h-4" />
              {typeof btn.badge === "number" && btn.badge > 0 && (
                <span className="absolute -top-1 -end-1 min-w-[18px] h-[18px] px-1 rounded-full bg-accent text-white text-xs leading-none font-mono flex items-center justify-center">
                  {btn.badge > 99 ? "99+" : btn.badge}
                </span>
              )}
            </button>
          );
        })}

        {!pinnedRightRailTabs.includes(tab) && (() => {
          const activeExtra = RAIL_BUTTONS.find((b) => b.id === tab);
          if (!activeExtra) return null;
          const Icon = activeExtra.icon;
          return (
            <button
              key={activeExtra.id}
              type="button"
              onClick={() => setDrawerOpen((o) => !o)}
              className={`relative w-8 h-8 rounded-md flex items-center justify-center transition-colors shrink-0 ${
                drawerOpen
                  ? "bg-accent/15 text-accent border border-accent/40"
                  : "text-muted hover:text-text hover:bg-surface-2"
              }`}
              title={tx(activeExtra.ar, activeExtra.en)}
              aria-label={tx(activeExtra.ar, activeExtra.en)}
            >
              <Icon className="w-4 h-4" />
            </button>
          );
        })()}

        <div ref={railMoreRef} className="mt-1 pt-1 border-t border-border/60">
          <button
            type="button"
            onClick={() => setRailMoreOpen((p) => !p)}
            aria-expanded={railMoreOpen}
            aria-label={tx("المزيد وتخصيص الشريط", "More rail tabs & customize")}
            title={tx("المزيد وتخصيص الشريط", "More rail tabs & customize")}
            className={`w-8 h-8 rounded-md flex items-center justify-center transition-colors ${
              railMoreOpen
                ? "bg-accent text-white"
                : "text-muted hover:text-text hover:bg-surface-2"
            }`}
          >
            <Plus className="w-4 h-4" />
          </button>
        </div>

        {railMoreOpen &&
          typeof document !== "undefined" &&
          createPortal(
            <>
              <div
                data-popover-backdrop="true"
                className="fixed inset-0 z-[88] bg-transparent"
                onMouseDown={(e) => {
                  e.stopPropagation();
                  setRailMoreOpen(false);
                }}
                onClick={(e) => e.stopPropagation()}
              />
              <div
                dir={dir}
                data-testid="rail-overflow-popover"
                className="fixed end-14 top-14 z-[90] w-64 max-h-[75vh] overflow-y-auto rounded-xl border border-border liquid-panel p-2 space-y-1 text-xs shadow-2xl"
                onMouseDown={(e) => e.stopPropagation()}
              >
                <div className="flex items-center justify-between px-1.5 pb-1 border-b border-border/60">
                  <span className="font-semibold text-text">{tx("تخصيص الأدوات الجانبية", "Right Rail & Overflow")}</span>
                  <button
                    type="button"
                    onClick={() => setRailMoreOpen(false)}
                    className="text-muted hover:text-text"
                    aria-label={tx("إغلاق", "Close")}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                {RAIL_BUTTONS.map((btn) => {
                  const Icon = btn.icon;
                  const isPinned = pinnedRightRailTabs.includes(btn.id);
                  const isCurrent = drawerOpen && tab === btn.id;
                  return (
                    <div
                      key={`more-${btn.id}`}
                      className={`flex items-center justify-between gap-1 rounded-lg px-1.5 py-1 ${
                        isCurrent ? "bg-accent/10 text-accent" : "hover:bg-surface-2 text-text"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setTab(btn.id);
                          setDrawerOpen(true);
                          setRailMoreOpen(false);
                        }}
                        className="flex-1 flex items-center gap-2 text-start min-w-0"
                      >
                        <Icon className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">{tx(btn.ar, btn.en)}</span>
                        {typeof btn.badge === "number" && btn.badge > 0 && (
                          <span className="px-1 rounded-full bg-accent/20 text-accent font-mono text-[10px]">
                            {btn.badge}
                          </span>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => togglePinnedRightRailTab(btn.id)}
                        aria-pressed={isPinned}
                        aria-label={
                          isPinned
                            ? tx(`إلغاء تثبيت ${btn.ar}`, `Unpin ${btn.en}`)
                            : tx(`تثبيت ${btn.ar}`, `Pin ${btn.en}`)
                        }
                        title={isPinned ? tx("مثبت في الأعلى", "Pinned") : tx("تثبيت في الأعلى", "Pin to top")}
                        className={`w-6 h-6 rounded flex items-center justify-center shrink-0 transition-colors ${
                          isPinned ? "text-accent bg-accent/15" : "text-muted hover:text-text"
                        }`}
                      >
                        <Pin className="w-3 h-3" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </>,
            document.body
          )}
      </nav>
    </div>
  );
};

export const Footer: React.FC = () => {
  const {
    symbol,
    timeframe,
    countdownVisible,
    connectionStatus,
    timeZone,
    setTimeZone,
    workspaceName,
    setWorkspaceName,
    syncStatus,
  } = useChartStore();
  const { locale, tx } = useLocale();
  const [countdown, setCountdown] = React.useState("");
  const [sessions, setSessions] = React.useState<Array<{ key: string; open: boolean }>>([]);
  const [sessionStatusText, setSessionStatusText] = React.useState("");
  const [clockText, setClockText] = React.useState("");
  const [utcClockText, setUtcClockText] = React.useState("");
  const [editingWs, setEditingWs] = React.useState(false);

  const delayed = isDelayedSymbol(symbol);
  const symDesc = parseSymbolDescriptor(symbol);
  const assetClassDef = getAssetClassDef(detectAssetClass(symbol));
  const sourceLabel = symDesc.isCryptoIndex
    ? tx("مؤشرات الكريبتو المباشرة", "Crypto Indices")
    : delayed
      ? `${locale === "ar" ? assetClassDef.labelAr : assetClassDef.labelEn} · Yahoo`
      : symDesc.exchange
        ? getSymbolSourceLabel(symbol, tx)
        : "Binance Vision";

  const connLabel =
    connectionStatus === "delayed"
      ? tx("● متأخر", "● Delayed")
      : connectionStatus === "reconnecting"
      ? tx("◌ إعادة الاتصال", "◌ Reconnecting")
      : tx("● مباشر", "● Live");

  const connClass =
    connectionStatus === "delayed"
      ? "text-amber-500"
      : connectionStatus === "reconnecting"
      ? "text-down"
      : "text-up";

  React.useEffect(() => {
    const stepMs = INTERVAL_MS_MAP[timeframe];
    const computeSessions = () => {
      const now = new Date();
      const day = now.getUTCDay();
      const hr = now.getUTCHours() + now.getUTCMinutes() / 60;
      const isWeekendClosed = day === 6 || (day === 5 && hr >= 22) || (day === 0 && hr < 22);
      const inRange = (start: number, end: number) =>
        !isWeekendClosed && (start < end ? hr >= start && hr < end : hr >= start || hr < end);
      setSessions([
        { key: "SYD", open: inRange(22, 7) },
        { key: "TYO", open: inRange(0, 9) },
        { key: "LDN", open: inRange(8, 17) },
        { key: "NYC", open: inRange(13, 22) },
      ]);
      const secNow = now.getUTCHours() * 3600 + now.getUTCMinutes() * 60 + now.getUTCSeconds();
      if (!isWeekendClosed && inRange(8, 17)) {
        const rem = 17 * 3600 - secNow;
        setSessionStatusText(
          `${tx("لندن تغلق بعد", "LDN closes in")} ${formatCountdown(rem * 1000)}`
        );
      } else if (!isWeekendClosed && inRange(13, 22)) {
        const rem = 22 * 3600 - secNow;
        setSessionStatusText(
          `${tx("نيويورك تغلق بعد", "NYC closes in")} ${formatCountdown(rem * 1000)}`
        );
      } else {
        setSessionStatusText(
          delayed ? tx("السوق العالمي", "Global Session") : tx("العملات الرقمية مفتوح 24/7", "Crypto Open 24/7")
        );
      }
      try {
        const targetTz =
          timeZone === "local" ? Intl.DateTimeFormat().resolvedOptions().timeZone : timeZone;
        const formatted = now.toLocaleTimeString("en-GB", {
          timeZone: targetTz,
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
          hour12: false,
        });
        setClockText(formatted);
        setUtcClockText(now.toISOString().slice(11, 19));
      } catch {
        const isoTime = now.toISOString().slice(11, 19);
        setClockText(isoTime);
        setUtcClockText(isoTime);
      }
    };
    const tick = () => {
      if (stepMs) {
        const now = Date.now();
        const rem = stepMs - (now % stepMs);
        setCountdown(formatCountdown(rem));
      } else {
        setCountdown("");
      }
      computeSessions();
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [timeframe, timeZone, delayed, tx]);

  return (
    <footer className="hidden md:flex h-8 border-t border-border liquid-glass shrink-0 items-center justify-between px-3 text-xs text-muted overflow-x-auto no-scrollbar">
      <div className="flex items-center gap-2.5 shrink-0">
        <span id="mersadx-connection" className={`font-medium ${connClass}`}>
          {connLabel}
        </span>
        <span className="hidden sm:inline-flex items-center gap-1 text-xs text-muted">
          <Cloud className="w-3.5 h-3.5 text-accent" />
          {syncStatus === "error"
            ? tx("فشل المزامنة", "Sync error")
            : tx("محفوظ تلقائياً", "Auto-saved")}
        </span>
        {editingWs ? (
          <input
            type="text"
            value={workspaceName}
            onChange={(e) => setWorkspaceName(e.target.value)}
            onBlur={() => setEditingWs(false)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === "Escape") setEditingWs(false);
            }}
            className="w-28 rounded border border-accent bg-surface-2 px-1.5 py-0.5 text-xs text-text outline-none"
            autoFocus
          />
        ) : (
          <button
            type="button"
            onClick={() => setEditingWs(true)}
            className="hidden md:inline-flex items-center gap-1 hover:text-text transition-colors"
            title={tx("تغيير اسم مساحة العمل", "Rename workspace")}
          >
            <Pencil className="w-3 h-3" />
            <span>{workspaceName}</span>
          </button>
        )}
        <span dir="ltr" className="hidden lg:inline font-mono">
          {sourceLabel} · {symbol} ({timeframe})
        </span>
        {countdown && countdownVisible && (
          <span
            className="font-mono tabular-nums text-xs text-accent"
            title={tx("إغلاق الشمعة", "Bar close")}
          >
            ⏱ {countdown}
          </span>
        )}
        <MacroGaugesStrip compact className="hidden xl:flex border-s border-border ps-2" />
      </div>

      <div className="flex items-center gap-2.5 shrink-0">
        <div className="hidden lg:flex items-center gap-2 text-xs font-mono">
          <span className="text-muted">{sessionStatusText}</span>
          {sessions.map((s) => (
            <span key={s.key} className="inline-flex items-center gap-1">
              <span className={`w-1.5 h-1.5 rounded-full ${s.open ? "bg-up" : "bg-border"}`} />
              <span className={s.open ? "text-text" : "text-muted"}>{s.key}</span>
            </span>
          ))}
        </div>
        <Link href="/intro" className="hover:text-text hidden xl:inline">
          {tx("الجولة", "Intro")}
        </Link>
        <Link href="/features" className="hover:text-text hidden xl:inline">
          {tx("الميزات", "Features")}
        </Link>
        <Link href="/changelog" className="hover:text-text hidden xl:inline">
          {tx("الجديد", "New")}
        </Link>
        <div className="flex items-center gap-1 border-s border-border ps-2 font-mono text-xs text-text">
          <Clock className="w-3.5 h-3.5 text-muted" />
          <select
            value={timeZone}
            onChange={(e) => setTimeZone(e.target.value as TimeZoneOption)}
            className="bg-transparent text-text outline-none cursor-pointer text-xs"
            aria-label={tx("اختيار المنطقة الزمنية", "Select timezone")}
          >
            {TIMEZONE_OPTIONS.map((tz) => (
              <option key={tz.id} value={tz.id} className="bg-surface text-text">
                {locale === "ar" ? tz.ar : tz.en}
              </option>
            ))}
          </select>
          <span dir="ltr" className="text-text tabular-nums" data-testid="footer-local-clock">
            {clockText}
          </span>
          <span dir="ltr" className="text-muted tabular-nums border-s border-border ps-1.5" data-testid="footer-utc-clock">
            UTC {utcClockText}
          </span>
        </div>
      </div>
    </footer>
  );
};

export { MobileNav } from "@/components/layout/MobileNav";
