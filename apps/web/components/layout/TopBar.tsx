"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useChartStore, type AISchool } from "@/lib/store";
import { SELECTABLE_SCHOOLS } from "@/lib/ai/types";
import { getSupabaseClient } from "@/lib/supabase";
import { findSimilarMoments, type SimilarMomentMatch } from "@/lib/similar-moments";
import { useLocale } from "@/lib/locale";
import { usePwaInstall } from "@/lib/pwa-install";
import { useBinanceTickers } from "@/lib/use-binance-tickers";
const IndicatorsModal = dynamic(
  () => import("@/components/indicators/IndicatorsModal").then((m) => m.IndicatorsModal),
  { ssr: false }
);
const AlertsModal = dynamic(
  () => import("@/components/indicators/AlertsModal").then((m) => m.AlertsModal),
  { ssr: false }
);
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
import { useIsMobileLandscape } from "@/lib/mobile-chart-ux";
import { fetchUnifiedQuote, isDocumentHidden } from "@/lib/market-data";
import { useToast } from "@/lib/toast";
import { LiveRoomPanel, type LiveChatMessage } from "@/components/chart/LiveRoomPanel";
import { useLiveRoomVoice, type VoiceSignalPayload } from "@/lib/live-voice";
import {
  Activity, Sun, Moon, Search, Play, Square, Undo, Redo, Plus, Cpu, Lock, Sparkles, Camera,
  Calendar, Cloud, RefreshCw,
  Shield, Bell, X, List, BookOpen, Keyboard, Trash2, ChevronDown, ChevronLeft, ChevronRight,
  Star, PictureInPicture2, Bookmark, Maximize2, Minimize2, Wallet, Radio, History,
  User, MoreHorizontal, Code2, EyeOff, Calculator, Download,
} from "lucide-react";
import { BINANCE_INTERVALS } from "@mersadx/shared/binance";
import {
  isDelayedSymbol,
  getAssetClassDef,
  detectAssetClass,
  formatAssetPrice,
  formatSignedPercent,
  stripSymbolWorkspaceTag,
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

const SCHOOL_TOOLTIP_LABELS: Record<string, { ar: string; en: string }> = {
  confluence: { ar: "التحليل الشامل (كل المدارس)", en: "All Schools Confluence" },
  elliott: { ar: "موجات إليوت", en: "Elliott Wave" },
  harmonic: { ar: "نماذج الهارمونيك", en: "Harmonic Patterns" },
  wyckoff: { ar: "منهجية وايكوف", en: "Wyckoff Method" },
  patterns: { ar: "النماذج السعرية", en: "Chart Patterns" },
  price_action: { ar: "حركة السعر والعرض والطلب", en: "Price Action / S&D" },
  liquidity: { ar: "السيولة ومصائد السعر", en: "Liquidity" },
  divergence: { ar: "الدايفرجنس", en: "Divergence" },
  volume_profile: { ar: "بروفايل الحجم", en: "Volume Profile" },
  mtf: { ar: "تحليل الأطر المتعددة", en: "Multi-Timeframe (MTF)" },
  regime: { ar: "نظام السوق والتذبذب", en: "Market Regime" },
  gann_cycles: { ar: "زوايا جان والدورات الزمنية", en: "Gann & Cycles" },
  smc: { ar: "المال الذكي (SMC)", en: "Smart Money Concepts (SMC)" },
  ict: { ar: "منهجية ICT", en: "ICT Methodology" },
  fibonacci: { ar: "فيبوناتشي", en: "Fibonacci" },
  sr: { ar: "الدعم والمقاومة", en: "Support & Resistance" },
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
    glassCandles,
    setGlassCandles,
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
    selectedSchools,
    toggleSchool,
    selectAllSchools,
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
    replayBlindMode,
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
  const { canPromptInstall, isInstalled, promptInstall } = usePwaInstall();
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

  const computeMenuPos = React.useCallback(
    (rect: DOMRect, menuWidth: number) => {
      const margin = 8;
      const rawLeft = dir === "rtl" ? rect.right - menuWidth : rect.left;
      const maxLeft = Math.max(margin, window.innerWidth - menuWidth - margin);
      return {
        top: rect.bottom + 6,
        left: Math.min(maxLeft, Math.max(margin, rawLeft)),
      };
    },
    [dir]
  );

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
      if (isDocumentHidden()) return;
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

  const isBlindReplay = replayMode && replayBlindMode;
  const isAdmin = profile?.role === "admin";
  const uniquePinnedTimeframes = React.useMemo(
    () => Array.from(new Set(pinnedTimeframes)).slice(0, 3),
    [pinnedTimeframes]
  );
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
          className="md:hidden fixed top-2 end-2 z-40 min-h-9 px-2.5 rounded-full glass-floating text-xs font-mono tabular-nums text-text"
          aria-label={tx("إظهار الشريط العلوي", "Show chart controls")}
        >
          {isBlindReplay ? `${tx("مخفي", "HIDDEN")} · ${timeframe} ▾` : `${stripSymbolWorkspaceTag(symbol)} · ${timeframe} ▾`}
        </button>
      ) : (
        <div
          data-testid="mobile-topbar"
          className="flex md:hidden min-h-11 pt-[env(safe-area-inset-top)] border-b border-border glass-bar items-center justify-between gap-1.5 px-2 shrink-0 no-select z-30"
        >
          <button
            type="button"
            data-testid="mobile-symbol-pill"
            onClick={() => setSymbolSearchOpen(true)}
            className="min-h-9 max-w-[46%] flex items-center gap-1.5 rounded-lg border border-border bg-surface-2 px-2 text-xs text-text hover:border-accent transition-colors min-w-0"
            aria-label={tx("بحث عن رمز", "Symbol search")}
          >
            {isBlindReplay ? (
              <>
                <EyeOff className="w-3.5 h-3.5 text-accent shrink-0" />
                <span className="font-mono font-semibold truncate">{tx("رمز مخفي", "HIDDEN")}</span>
              </>
            ) : (
              <>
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
              </>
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
              value={chartType === "candles" && glassCandles ? "liquid-glass" : chartType}
              onChange={(e) => {
                if (e.target.value === "liquid-glass") {
                  setChartType("candles");
                  setGlassCandles(true);
                } else {
                  setGlassCandles(false);
                  setChartType(e.target.value as any);
                }
              }}
              className="min-h-10 rounded-lg border border-border bg-surface-2 px-2.5 text-xs text-text outline-none"
              aria-label="Mobile chart type"
            >
              <option value="liquid-glass">{tx("شموع زجاجية", "Liquid Glass")}</option>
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

      <div className="hidden md:flex relative h-10 border-b border-border glass-bar items-center shrink-0 no-select z-30">
        {hasOverflow && (
          <button
            type="button"
            onClick={() => headerScrollRef.current?.scrollBy({ left: locale === "ar" ? 180 : -180, behavior: "smooth" })}
            className="hidden sm:flex w-6 h-full items-center justify-center border-e border-border bg-surface/60 text-muted hover:text-text shrink-0 z-10 transition-colors"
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
          className="flex-1 min-w-0 h-10 flex items-center justify-between px-2 gap-1 overflow-x-auto overflow-y-hidden no-scrollbar"
        >
        <div className="flex items-center gap-1 shrink-0">
          <Link
            href="/"
            className="flex items-center me-0.5 shrink-0"
            title={tx("الرئيسية", "Home")}
          >
            <BrandLogo compact className="lg:hidden" />
            <BrandLogo className="hidden lg:inline-flex" />
          </Link>

          <button
            data-testid="topbar-symbol-btn"
            className="flex items-center gap-1 rounded-md glass-chip px-2 h-7 text-xs text-text transition-colors shrink-0"
            aria-label="Symbol search"
            onClick={() => setSymbolSearchOpen(true)}
            title={tx("بحث عن رمز (Ctrl+K)", "Symbol Search (Ctrl+K)")}
          >
            {isBlindReplay ? (
              <span
                data-testid="blind-symbol-mask"
                className="flex items-center gap-1 font-mono font-semibold whitespace-nowrap text-accent"
              >
                <EyeOff className="w-3.5 h-3.5 shrink-0" />
                <span>{tx("رمز مخفي", "HIDDEN")}</span>
              </span>
            ) : (
              <>
                <AssetIcon symbol={symbol} size={16} />
                <span className="font-mono font-semibold whitespace-nowrap">{symbol}</span>
              </>
            )}
            <Search className="w-3.5 h-3.5 text-muted shrink-0" />
          </button>

          {!isBlindReplay && headerQuote && (
            <div
              dir="ltr"
              className="hidden 2xl:flex items-center gap-1.5 rounded-md glass-surface px-2 h-7 font-mono tabular-nums text-xs shrink-0"
            >
              <span className="text-text font-semibold tabular-nums">
                {formatAssetPrice(headerQuote.price, symbol)}
              </span>
              <span
                className={`px-1.5 py-0.5 rounded text-xs font-semibold tabular-nums ${
                  headerQuote.pct >= 0
                    ? "glass-badge-bull"
                    : "glass-badge-bear"
                }`}
              >
                {formatSignedPercent(headerQuote.pct)}
              </span>
            </div>
          )}

          {!isBlindReplay && isDelayedSymbol(symbol) && (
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
            {uniquePinnedTimeframes.map((tf) => (
              <button
                key={tf}
                type="button"
                onClick={() => setTimeframe(tf)}
                className={`px-1.5 h-7 rounded-md text-xs font-mono tabular-nums transition-colors whitespace-nowrap shrink-0 ${
                  timeframe === tf
                    ? "glass-chip-active"
                    : "border border-transparent text-muted hover:text-text hover:bg-white/[0.06]"
                }`}
                title={tx(`تبديل إلى ${tf}`, `Switch to ${tf}`)}
              >
                {tf}
              </button>
            ))}
          </div>

          <div data-testid="topbar-tf-bar" className="flex items-center gap-0.5 shrink-0">
            {uniquePinnedTimeframes.includes(timeframe) ? (
              <div className="relative flex items-center shrink-0">
                <select
                  className="xl:w-8 xl:px-1 xl:text-transparent xl:appearance-none rounded-md glass-input px-2 h-7 text-xs text-text outline-none cursor-pointer"
                  value={timeframe}
                  onChange={(e) => setTimeframe(e.target.value as any)}
                  aria-label="Timeframe"
                  title={tx(`كل الأطر الزمنية (${timeframe})`, `All timeframes (${timeframe})`)}
                >
                  {BINANCE_INTERVALS.map((iv) => (
                    <option key={iv.value} value={iv.value} className="text-text bg-surface">
                      {iv.label}
                    </option>
                  ))}
                </select>
                <ChevronDown className="hidden xl:block w-3.5 h-3.5 text-muted pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2" />
              </div>
            ) : (
              <select
                className="rounded-md glass-input px-2 h-7 text-xs text-text outline-none"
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
            )}
            <button
              type="button"
              onClick={() => togglePinnedTimeframe(timeframe)}
              className={`hidden xl:flex w-7 h-7 rounded-md items-center justify-center transition-colors ${
                pinnedTimeframes.includes(timeframe)
                  ? "glass-badge-warn"
                  : "border border-transparent text-muted hover:text-text hover:bg-white/[0.06]"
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

          <div className="w-px h-4 bg-border/70 mx-0.5 hidden sm:block shrink-0" aria-hidden="true" />

          <select
            className="hidden sm:block rounded-md glass-input px-1.5 h-7 text-xs text-text outline-none shrink-0"
            value={chartType === "candles" && glassCandles ? "liquid-glass" : chartType}
            onChange={(e) => {
              if (e.target.value === "liquid-glass") {
                setChartType("candles");
                setGlassCandles(true);
              } else {
                setGlassCandles(false);
                setChartType(e.target.value as any);
              }
            }}
            aria-label="Chart type"
          >
            <option value="liquid-glass">{tx("شموع زجاجية", "Liquid Glass")}</option>
            {Object.entries(CHART_TYPE_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label[locale]}
              </option>
            ))}
          </select>

          <button
            data-testid="topbar-indicators-btn"
            className="flex items-center gap-1.5 rounded-md px-2 h-7 text-xs text-muted hover:text-text hover:bg-white/[0.06] transition-colors"
            onClick={() => setIndicatorsModalOpen(true)}
            aria-label={`${tx("المؤشرات", "Indicators")} (${activeIndicators.length})`}
            title={`${tx("المؤشرات", "Indicators")} (${activeIndicators.length})`}
          >
            <Plus className="w-3.5 h-3.5" />
            <span className="hidden md:inline">{tx("المؤشرات", "Indicators")}</span>
            {activeIndicators.length > 0 && (
              <span className="px-1.5 rounded-full glass-chip-active text-[11px] font-mono tabular-nums">
                {activeIndicators.length}
              </span>
            )}
          </button>

          <button
            data-testid="topbar-script-editor-btn"
            className="flex items-center gap-1.5 rounded-md px-2 h-7 text-xs text-muted hover:text-text hover:bg-white/[0.06] transition-colors"
            onClick={() => setScriptEditorOpen(true)}
            aria-label={tx("فتح محرر السكربت", "Open Script Editor")}
            title={tx("محرر السكربت", "Script Editor")}
          >
            <Cpu className="w-3.5 h-3.5" />
            <span className="hidden md:inline">{tx("سكريبت", "Script")}</span>
          </button>

          <div className="w-px h-4 bg-border/70 mx-0.5 hidden lg:block shrink-0" aria-hidden="true" />

          <select
            className="hidden lg:block rounded-md glass-input px-2 h-7 text-xs text-muted outline-none"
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
                setLayoutsPos(computeMenuPos(rect, 256));
                setLayoutsOpen((p) => !p);
                setMoreTopOpen(false);
              }}
              className="flex items-center gap-1 rounded-md px-2 h-7 text-xs text-muted hover:text-text hover:bg-white/[0.06] transition-colors"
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
                  className="fixed z-[90] w-64 max-h-[70vh] overflow-y-auto rounded-xl glass-floating p-2.5 space-y-2 text-xs"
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
            className={`hidden md:flex items-center gap-1 rounded-md px-2 h-7 text-xs font-medium transition-colors ${
              simpleChartMode
                ? "glass-chip-active"
                : "border border-transparent text-muted hover:text-text hover:bg-white/[0.06]"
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
                  setLiveMenuPos(computeMenuPos(rect, 240));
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
                    className="fixed z-[90] w-60 rounded-xl glass-floating p-2 space-y-1.5 text-xs"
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
                data-testid="topbar-ai-btn"
                onClick={() => onAIAnalysis?.()}
                className="flex items-center gap-1.5 rounded-s-md glass-chip-active px-2 h-7 text-xs font-medium transition-colors"
                aria-label={tx("تحليل الذكاء الاصطناعي", "AI Analysis")}
                title={tx("تحليل الذكاء الاصطناعي", "AI Analysis")}
              >
                <Sparkles className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline whitespace-nowrap shrink-0">AI</span>
                <span className="hidden lg:inline opacity-60 shrink-0">·</span>
                <span
                  dir={selectedSchools.length >= SELECTABLE_SCHOOLS.length ? undefined : "ltr"}
                  className="hidden lg:inline font-mono text-xs whitespace-nowrap shrink-0 opacity-95"
                >
                  {selectedSchools.length >= SELECTABLE_SCHOOLS.length
                    ? tx(`الشامل (${SELECTABLE_SCHOOLS.length})`, `ALL (${SELECTABLE_SCHOOLS.length})`)
                    : selectedSchools.length === 1
                      ? `${
                          SCHOOL_TOOLTIP_LABELS[selectedSchools[0]]
                            ? tx(
                                SCHOOL_TOOLTIP_LABELS[selectedSchools[0]].ar,
                                SCHOOL_TOOLTIP_LABELS[selectedSchools[0]].en
                              )
                            : selectedSchools[0]
                        } (1)`
                      : `${selectedSchools.length}/${SELECTABLE_SCHOOLS.length}`}
                </span>
                <span dir="ltr" className="hidden 2xl:inline text-xs font-mono tabular-nums text-muted whitespace-nowrap shrink-0">
                  {quotaUsed}/{quotaLimit}
                </span>
              </button>
              <button
                type="button"
                onClick={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  setAiMenuPos(computeMenuPos(rect, 288));
                  const next = !aiMenuOpen;
                  closeAllTopPopovers();
                  setAiMenuOpen(next);
                }}
                aria-expanded={aiMenuOpen}
                aria-label={tx("قائمة الذكاء والتحليل", "AI & Analysis menu")}
                className="flex items-center justify-center rounded-e-md glass-chip-active border-s-0 px-1.5 h-7 transition-colors"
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
                  className="fixed z-[90] w-72 rounded-xl glass-floating p-2 space-y-1.5 text-xs"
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
                    <div className="text-[11px] text-muted">
                      {tx("المدارس التحليلية", "Analysis Schools")}
                      {selectedSchools.length < SELECTABLE_SCHOOLS.length && (
                        <span className="ms-1 font-mono">
                          {selectedSchools.length}/{SELECTABLE_SCHOOLS.length}
                        </span>
                      )}
                    </div>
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
                      ).map((sc) => {
                        const isAllChip = sc === "confluence";
                        const allActive = selectedSchools.length >= SELECTABLE_SCHOOLS.length;
                        const active = isAllChip ? allActive : !allActive && selectedSchools.includes(sc);
                        return (
                          <button
                            key={sc}
                            type="button"
                            aria-pressed={active}
                            onClick={() => (isAllChip ? selectAllSchools() : toggleSchool(sc))}
                            title={
                              SCHOOL_TOOLTIP_LABELS[sc]
                                ? tx(SCHOOL_TOOLTIP_LABELS[sc].ar, SCHOOL_TOOLTIP_LABELS[sc].en)
                                : sc
                            }
                            className={`px-1.5 py-0.5 rounded border text-[10px] font-mono uppercase truncate ${
                              active
                                ? "border-accent bg-accent text-white"
                                : "border-border bg-surface-2 text-muted hover:text-text"
                            }`}
                          >
                            {sc}
                          </button>
                        );
                      })}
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
                setReplayMenuPos(computeMenuPos(rect, 240));
                const next = !replayMenuOpen;
                closeAllTopPopovers();
                setReplayMenuOpen(next);
              }}
              aria-expanded={replayMenuOpen}
              aria-label={tx("الإعادة والاختبار الخلفي", "Replay & Backtest")}
              className={`flex items-center gap-1 rounded-md px-2 h-7 text-xs font-medium transition-colors ${
                replayMode || replayMenuOpen
                  ? "glass-chip-active"
                  : "border border-transparent text-muted hover:text-text hover:bg-white/[0.06]"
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
                  className="fixed z-[90] w-60 rounded-xl glass-floating p-2 space-y-1.5 text-xs"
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
                    <div className="flex items-center flex-wrap gap-1 justify-end">
                      {([0.25, 0.5, 1, 5, 10, 25] as const).map((sp) => (
                        <button
                          key={sp}
                          type="button"
                          onClick={() => setReplaySpeed(sp)}
                          className={`px-1.5 py-0.5 rounded font-mono text-[11px] tabular-nums ${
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
                setMorePos(computeMenuPos(rect, 240));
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
                  className="fixed z-[90] w-60 rounded-xl glass-floating p-1.5 space-y-1 text-xs"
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
                  <Link
                    href="/tools"
                    onClick={() => setMoreTopOpen(false)}
                    className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-surface-2 text-text"
                  >
                    <Calculator className="w-3.5 h-3.5 text-accent" />
                    <span>{tx("الأدوات والحاسبات", "Trading Calculators")}</span>
                  </Link>
                  <Link
                    href="/journal"
                    onClick={() => setMoreTopOpen(false)}
                    className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-surface-2 text-text"
                  >
                    <BookOpen className="w-3.5 h-3.5 text-accent" />
                    <span>{tx("سجل الصفقات", "Trade Journal")}</span>
                  </Link>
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
            data-testid="topbar-alerts-btn"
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

          {canPromptInstall && !isInstalled && (
            <button
              type="button"
              data-testid="topbar-pwa-install"
              onClick={() => void promptInstall()}
              className="hidden sm:flex items-center justify-center rounded-md glass-chip h-7 w-7 text-accent hover:text-text transition-colors"
              aria-label={tx("تثبيت التطبيق", "Install App")}
              title={tx("تثبيت تطبيق مرصاد X", "Install MersadX App")}
            >
              <Download className="w-3.5 h-3.5" />
            </button>
          )}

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
            data-testid="topbar-theme-btn"
            onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
            className="rounded-lg border border-border bg-surface-2 h-7 w-7 flex items-center justify-center text-muted hover:text-text transition-colors"
            aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
            title={theme === "dark" ? tx("الوضع الفاتح", "Light mode") : tx("الوضع الداكن", "Dark mode")}
          >
            {theme === "dark" ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
          </button>

          <button
            data-testid="topbar-locale-btn"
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
            className="hidden sm:flex w-6 h-full items-center justify-center border-s border-border bg-surface/60 text-muted hover:text-text shrink-0 z-10 transition-colors"
            aria-label={tx("تمرير الشريط للنهاية", "Scroll bar forward")}
            title={tx("تمرير الشريط", "Scroll bar")}
          >
            <ChevronLeft className="w-3.5 h-3.5 ltr:rotate-180" />
          </button>
        )}
      </div>

      {similarOpen && (
        <div className="fixed inset-0 z-[115] flex items-center justify-center p-4 glass-backdrop" onClick={() => setSimilarOpen(false)}>
          <div
            className="w-full max-w-md rounded-2xl glass-floating p-4 space-y-3 text-xs"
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
