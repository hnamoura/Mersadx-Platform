"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useChartStore, TIMEZONE_OPTIONS, type AISchool, type RightRailTabId, type TimeZoneOption } from "@/lib/store";
import { getSupabaseClient } from "@/lib/supabase";
import { findSimilarMoments, type SimilarMomentMatch } from "@/lib/similar-moments";
import { useLocale } from "@/lib/locale";
import { useBinanceTickers } from "@/lib/use-binance-tickers";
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
import { WatchlistRailTab, getSymbolSourceLabel } from "@/components/layout/WatchlistRailTab";
import { AIHistoryRailTab } from "@/components/layout/AIHistoryRailTab";
import { QARailTab } from "@/components/layout/QARailTab";
import { DataWindowRailTab } from "@/components/layout/DataWindowRailTab";
import { NewsRailTab } from "@/components/layout/NewsRailTab";
import { CalendarRailTab } from "@/components/layout/CalendarRailTab";
import { AlertsRailTab } from "@/components/layout/AlertsRailTab";
import { ObjectsRailTab } from "@/components/layout/ObjectsRailTab";
import { ScreenerRailTab } from "@/components/layout/ScreenerRailTab";
import { PortfolioRailTab } from "@/components/layout/PortfolioRailTab";
import { MacroGaugesStrip } from "@/components/markets/MacroGaugesStrip";
import { useToast } from "@/lib/toast";
import { LiveRoomPanel, type LiveChatMessage } from "@/components/chart/LiveRoomPanel";
import { useLiveRoomVoice, type VoiceSignalPayload } from "@/lib/live-voice";
import { resolvePortfolioQuote } from "@/lib/portfolio-utils";
import {
  fetchMarketQuotes,
  fetchCryptoIndicesQuotes,
  fetchUnifiedQuote,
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
  Trash2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Star,
  PictureInPicture2,
  Bookmark,
  Maximize2,
  Minimize2,
  Newspaper,
  Pencil,
  Calendar,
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
  INTERVAL_MS_MAP,
  formatCountdown,
  stripSymbolWorkspaceTag,
  isWatchlistSectionEntry,
  parseSymbolDescriptor,
} from "@mersadx/shared";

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
                ? tx("محفوظ محلياً؛ فشلت المزامنة السحابية — اضغط لإعادة المحاولة", "Saved locally; cloud sync failed — click to retry")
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
    drawings,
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
    pinnedRightRailTabs,
    togglePinnedRightRailTab,
  } = useChartStore();
  const { dir, tx } = useLocale();
  const isMobileViewport = useIsMobileViewport();
  const { allTickers } = useBinanceTickers();
  const [tab, setTab] = React.useState<RightRailTabId>("watchlist");
  const [railMoreOpen, setRailMoreOpen] = React.useState(false);
  const railMoreRef = React.useRef<HTMLDivElement>(null);
  const [drawerOpen, setDrawerOpen] = React.useState(true);
  const [delayedQuotesMap, setDelayedQuotesMap] = React.useState<
    Record<string, { lastPrice: number; priceChangePercent: number }>
  >({});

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
        <WatchlistRailTab
          activeSymbol={activeSymbol}
          setSymbol={setSymbol}
          watchlist={watchlist}
          watchlists={watchlists}
          activeWatchlistId={activeWatchlistId}
          setActiveWatchlistId={setActiveWatchlistId}
          createWatchlist={createWatchlist}
          renameWatchlist={renameWatchlist}
          deleteWatchlist={deleteWatchlist}
          importWatchlistSymbols={importWatchlistSymbols}
          removeFromWatchlist={removeFromWatchlist}
          reorderWatchlist={reorderWatchlist}
          symbolFlags={symbolFlags}
          toggleSymbolFlag={toggleSymbolFlag}
          setSymbolSearchOpen={setSymbolSearchOpen}
          symbolNotes={symbolNotes}
          setSymbolNote={setSymbolNote}
          tickerMap={tickerMap}
          allTickers={allTickers}
          onCloseMobile={onCloseMobile}
        />
      )}

      {tab === "dom" && (
        <div className="flex-1 overflow-y-auto">
          <OrderBookTape symbol={activeSymbol} compact maxLevels={10} />
        </div>
      )}

      {tab === "alerts" && (
        <AlertsRailTab
          alerts={alerts}
          setSymbol={setSymbol}
          setAlertsModalOpen={setAlertsModalOpen}
          setPrefillAlertPrice={setPrefillAlertPrice}
          toggleAlert={toggleAlert}
          removeAlert={removeAlert}
          onCloseMobile={onCloseMobile}
        />
      )}

      {tab === "ai" && (
        <AIHistoryRailTab
          aiZones={aiZones}
          aiSummaryAr={aiSummaryAr}
          aiSummaryEn={aiSummaryEn}
          aiHistory={aiHistory}
          setSymbol={setSymbol}
          setAIAnalysis={setAIAnalysis}
          setAIAnalysisPayload={setAIAnalysisPayload}
          setAIBannerVisible={setAIBannerVisible}
          onCloseMobile={onCloseMobile}
        />
      )}
      {tab === "objects" && <ObjectsRailTab />}

      {tab === "screener" && (
        <ScreenerRailTab
          allTickers={allTickers}
          activeSymbol={activeSymbol}
          setSymbol={setSymbol}
          onCloseMobile={onCloseMobile}
        />
      )}

      {tab === "qa" && (
        <QARailTab activeSymbol={activeSymbol} chartActionsRef={chartActionsRef} />
      )}

      {tab === "data" && (
        <DataWindowRailTab
          activeSymbol={activeSymbol}
          hoveredCandle={hoveredCandle}
          chartActionsRef={chartActionsRef}
        />
      )}

      {tab === "news" && <NewsRailTab activeSymbol={activeSymbol} />}

      {tab === "calendar" && <CalendarRailTab />}

      {tab === "portfolio" && (
        <PortfolioRailTab activeSymbol={activeSymbol} getQuote={getRailQuote} />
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
    forceCloudSync,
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
        {syncStatus === "error" ? (
          <button
            type="button"
            onClick={() => void forceCloudSync()}
            data-testid="sync-error-retry-badge"
            className="hidden sm:inline-flex items-center gap-1 rounded-md border border-down/50 bg-down/10 px-1.5 py-0.5 text-[11px] font-medium text-down hover:bg-down/20 transition-colors"
            title={tx("محفوظ محلياً؛ اضغط لإعادة مزامنة الرسومات والإعدادات مع السحابة", "Saved locally; click to retry cloud sync for drawings & workspace")}
          >
            <RefreshCw className="w-3 h-3" />
            {tx("محفوظ محلياً — إعادة", "Saved locally — Retry")}
          </button>
        ) : (
          <span className="hidden sm:inline-flex items-center gap-1 text-xs text-muted">
            <Cloud className="w-3.5 h-3.5 text-accent" />
            {tx("محفوظ تلقائياً", "Auto-saved")}
          </span>
        )}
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
