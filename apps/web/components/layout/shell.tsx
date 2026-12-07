"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useChartStore, type AlertCondition, type AISchool } from "@/lib/store";
import { useLocale } from "@/lib/locale";
import { useBinanceTickers } from "@/lib/use-binance-tickers";
import type { TickerView } from "@mersadx/shared";
import { IndicatorsModal } from "@/components/indicators/IndicatorsModal";
import { AlertsModal } from "@/components/indicators/AlertsModal";
import { SymbolSearchModal } from "@/components/chart/SymbolSearchModal";
import { DrawingRail } from "@/components/chart/DrawingRail";
import { ScriptEditor } from "@/components/scripting/ScriptEditor";
import { AuthModal } from "@/components/auth/AuthModal";
import { ShortcutsModal } from "@/components/chart/ShortcutsModal";
import { fetchMarketQuotes } from "@/lib/market-data";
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
  LogOut,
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
} from "lucide-react";
import { BINANCE_INTERVALS } from "@mersadx/shared/binance";
import {
  isDelayedSymbol,
  getAssetClassDef,
  detectAssetClass,
} from "@mersadx/shared";

interface TopBarProps {
  onAIAnalysis?: () => void;
  onExportImage?: () => void;
  watchlistMobileOpen?: boolean;
  onToggleMobileWatchlist?: () => void;
}

const CHART_TYPE_LABELS: Record<string, { ar: string; en: string }> = {
  candles: { ar: "شموع", en: "Candles" },
  "hollow-candles": { ar: "مجوفة", en: "Hollow Candles" },
  ohlc: { ar: "أعمدة OHLC", en: "OHLC Bars" },
  area: { ar: "مساحة", en: "Area" },
  line: { ar: "خط", en: "Line" },
  "heikin-ashi": { ar: "هايكن آشي", en: "Heikin Ashi" },
};

const CONDITION_SHORT_LABELS: Record<AlertCondition, { ar: string; en: string }> = {
  priceAbove: { ar: "السعر >", en: "Price >" },
  priceBelow: { ar: "السعر <", en: "Price <" },
  changeAbove: { ar: "التغيير >", en: "Change >" },
  changeBelow: { ar: "التغيير <", en: "Change <" },
};

const PLAN_DAILY_QUOTA: Record<string, string> = {
  free: "10",
  pro: "50",
  premium: "∞",
};

export const TopBar: React.FC<TopBarProps> = ({
  onAIAnalysis,
  onExportImage,
  watchlistMobileOpen,
  onToggleMobileWatchlist,
}) => {
  const {
    symbol,
    theme,
    setTheme,
    timeframe,
    setTimeframe,
    chartType,
    setChartType,
    splitLayout,
    setSplitLayout,
    activeIndicators,
    setIndicatorsModalOpen,
    setAlertsModalOpen,
    alerts,
    profile,
    setProfile,
    signOut,
    authModalOpen,
    setAuthModalOpen,
    setSymbolSearchOpen,
    addCustomScriptToChart,
    aiSchool,
    setAISchool,
    aiZones,
    aiSummaryAr,
    aiSummaryEn,
    aiBannerVisible,
    setAIBannerVisible,
    setShortcutsModalOpen,
    replayMode,
    setReplayMode,
    scriptEditorOpen,
    setScriptEditorOpen,
    setScriptToEdit,
    undo,
    redo,
    canUndo,
    canRedo,
    chartActionsRef,
  } = useChartStore();
  const { locale, setLocale, tx } = useLocale();
  const router = useRouter();

  const isAdmin = profile?.role === "admin";
  const activeAlertsCount = alerts.filter((a) => a.active).length;
  const quotaLimit = PLAN_DAILY_QUOTA[profile?.plan_tier ?? "free"] ?? "10";
  const quotaUsed = profile?.ai_daily_used ?? 0;

  return (
    <>
      <IndicatorsModal />
      <AlertsModal />
      <SymbolSearchModal />
      <ScriptEditor
        open={scriptEditorOpen}
        onClose={() => {
          setScriptEditorOpen(false);
          setScriptToEdit(null);
        }}
        onAddToChart={(payload) => addCustomScriptToChart(payload)}
      />
      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onAuthenticated={(p) => {
          setProfile(p);
          setAuthModalOpen(false);
        }}
      />
      <ShortcutsModal />

      <header className="h-12 border-b border-border bg-surface flex items-center justify-between px-3 gap-2 shrink-0 no-select overflow-x-auto">
        <div className="flex items-center gap-2 shrink-0">
          <Link
            href="/"
            className="flex items-center gap-1.5 font-bold tracking-tight text-accent me-1"
            title={tx("الرئيسية", "Home")}
          >
            <span className="text-xl">M</span>
            <span className="text-sm font-medium hidden sm:inline">ersadX</span>
          </Link>

          <button
            className="flex items-center gap-1.5 rounded border border-border bg-surface-2 px-2.5 py-1 text-xs text-text hover:border-accent transition-colors"
            aria-label="Symbol search"
            onClick={() => setSymbolSearchOpen(true)}
            title={tx("بحث عن رمز (Ctrl+K)", "Symbol Search (Ctrl+K)")}
          >
            <Search className="w-3.5 h-3.5 text-muted" />
            <span className="font-mono font-semibold">{symbol}</span>
          </button>

          {isDelayedSymbol(symbol) && (
            <span
              className="hidden lg:flex items-center gap-1 rounded border border-amber-500/60 bg-amber-500/10 px-2 py-1 text-[10px] font-medium text-amber-500"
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

          <select
            className="rounded border border-border bg-surface-2 px-2 py-1 text-xs text-text outline-none"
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

          <select
            className="hidden sm:block rounded border border-border bg-surface-2 px-2 py-1 text-xs text-text outline-none"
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
            className="flex items-center gap-1.5 rounded border border-border bg-surface-2 px-2.5 py-1 text-xs text-muted hover:text-text transition-colors"
            onClick={() => setIndicatorsModalOpen(true)}
            aria-label={`${tx("المؤشرات", "Indicators")} (${activeIndicators.length})`}
            title={`${tx("المؤشرات", "Indicators")} (${activeIndicators.length})`}
          >
            <Plus className="w-3.5 h-3.5" />
            <span className="hidden md:inline">{tx("المؤشرات", "Indicators")}</span>
            {activeIndicators.length > 0 && (
              <span className="px-1.5 rounded-full bg-accent text-white text-[10px] font-mono">
                {activeIndicators.length}
              </span>
            )}
          </button>

          <button
            className="flex items-center gap-1.5 rounded border border-border bg-surface-2 px-2.5 py-1 text-xs text-muted hover:text-text transition-colors"
            onClick={() => setScriptEditorOpen(true)}
            aria-label={tx("فتح محرر السكربت", "Open Script Editor")}
            title={tx("محرر السكربت", "Script Editor")}
          >
            <Cpu className="w-3.5 h-3.5" />
            <span className="hidden md:inline">{tx("سكريبت", "Script")}</span>
          </button>

          <select
            className="hidden lg:block rounded border border-border bg-surface-2 px-2 py-1 text-xs text-muted outline-none"
            value={splitLayout}
            onChange={(e) => setSplitLayout(e.target.value as any)}
            aria-label="Split layout"
            title={tx("تقسيم الشاشة", "Split layout")}
          >
            <option value="1x1">1x1</option>
            <option value="1x2">1x2</option>
            <option value="2x1">2x1</option>
            <option value="2x2">2x2</option>
          </select>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <div className="hidden xl:flex items-center rounded border border-border bg-surface-2 overflow-hidden">
            <select
              value={aiSchool}
              onChange={(e) => setAISchool(e.target.value as AISchool)}
              className="bg-transparent px-1.5 py-1 text-[11px] text-muted outline-none"
              aria-label="AI School"
            >
              <option value="smc">SMC</option>
              <option value="ict">ICT</option>
              <option value="sr">S/R</option>
              <option value="fibonacci">Fib</option>
            </select>
            <button
              onClick={() => onAIAnalysis?.()}
              className="flex items-center gap-1 px-2 py-1 text-xs text-accent hover:bg-accent/10 transition-colors border-s border-border"
              aria-label={tx("تحليل الذكاء الاصطناعي", "AI Analysis")}
              title={tx("تحليل الذكاء الاصطناعي", "AI Analysis")}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>AI</span>
              <span className="text-[10px] font-mono text-muted">
                {quotaUsed}/{quotaLimit}
              </span>
            </button>
          </div>
          <button
            onClick={() => onAIAnalysis?.()}
            className="xl:hidden rounded border border-border bg-surface-2 p-1.5 text-accent hover:bg-accent/10 transition-colors"
            aria-label={tx("تحليل الذكاء الاصطناعي", "AI Analysis")}
            title={tx("تحليل الذكاء الاصطناعي", "AI Analysis")}
          >
            <Sparkles className="w-3.5 h-3.5" />
          </button>

          {!aiBannerVisible && (aiZones.length > 0 || aiSummaryAr || aiSummaryEn) && (
            <button
              onClick={() => setAIBannerVisible(true)}
              className="hidden md:flex items-center gap-1 rounded border border-accent/40 bg-accent/10 px-2 py-1 text-[11px] text-accent hover:bg-accent/20 transition-colors"
              aria-label={tx("اقرأ آخر تحليل", "Read last analysis")}
              title={tx("اقرأ آخر تحليل", "Read last analysis")}
            >
              <BookOpen className="w-3 h-3" />
              <span className="hidden lg:inline">{tx("آخر تحليل", "Last AI")}</span>
            </button>
          )}

          <button
            onClick={() => setReplayMode(!replayMode)}
            className={`rounded border p-1.5 transition-colors ${
              replayMode
                ? "border-accent bg-accent/15 text-accent"
                : "border-border bg-surface-2 text-muted hover:text-text"
            }`}
            aria-label="Replay mode"
            title={replayMode ? tx("إيقاف الإعادة", "Exit Replay") : tx("وضع الإعادة", "Replay Mode")}
          >
            {replayMode ? <Square className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
          </button>

          <button
            onClick={() => setAlertsModalOpen(true)}
            className="relative rounded border border-border bg-surface-2 p-1.5 text-muted hover:text-text transition-colors"
            aria-label="Open alerts"
            title={tx("تنبيهات السعر", "Price Alerts")}
          >
            <Bell className="w-3.5 h-3.5" />
            {activeAlertsCount > 0 && (
              <span className="absolute -top-1 -end-1 w-3.5 h-3.5 rounded-full bg-accent text-white text-[9px] flex items-center justify-center font-mono">
                {activeAlertsCount}
              </span>
            )}
          </button>

          <button
            onClick={undo}
            disabled={!canUndo}
            className="hidden sm:flex rounded border border-border bg-surface-2 p-1.5 text-muted hover:text-text disabled:opacity-40 transition-colors"
            aria-label="Undo"
            title={tx("تراجع", "Undo")}
          >
            <Undo className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={redo}
            disabled={!canRedo}
            className="hidden sm:flex rounded border border-border bg-surface-2 p-1.5 text-muted hover:text-text disabled:opacity-40 transition-colors"
            aria-label="Redo"
            title={tx("إعادة", "Redo")}
          >
            <Redo className="w-3.5 h-3.5" />
          </button>

          <button
            onClick={() => (onExportImage ? onExportImage() : chartActionsRef.current?.exportImage())}
            className="rounded border border-border bg-surface-2 p-1.5 text-muted hover:text-text transition-colors"
            aria-label={tx("تصدير الصورة", "Export image")}
            title={tx("تصدير الصورة", "Export chart image")}
          >
            <Camera className="w-3.5 h-3.5" />
          </button>

          {onToggleMobileWatchlist && (
            <button
              onClick={onToggleMobileWatchlist}
              className={`md:hidden rounded border p-1.5 transition-colors ${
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
            onClick={() => setShortcutsModalOpen(true)}
            className="hidden md:flex rounded border border-border bg-surface-2 p-1.5 text-muted hover:text-text transition-colors"
            aria-label={tx("الاختصارات", "Keyboard shortcuts")}
            title={tx("الاختصارات (?)", "Shortcuts (?)")}
          >
            <Keyboard className="w-3.5 h-3.5" />
          </button>

          <button
            onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
            className="rounded border border-border bg-surface-2 p-1.5 text-muted hover:text-text transition-colors"
            aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
            title={theme === "dark" ? tx("الوضع الفاتح", "Light mode") : tx("الوضع الداكن", "Dark mode")}
          >
            {theme === "dark" ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
          </button>

          <button
            onClick={() => setLocale(locale === "ar" ? "en" : "ar")}
            className="rounded border border-border bg-surface-2 px-2 py-1 text-xs font-medium text-muted hover:text-text transition-colors"
            aria-label={locale === "ar" ? "Switch to English" : "Switch to Arabic"}
            title={locale === "ar" ? "English" : "العربية"}
          >
            {locale === "ar" ? "EN" : "AR"}
          </button>

          {isAdmin && (
            <button
              onClick={() => router.push("/admin")}
              className="rounded border border-accent/60 bg-accent/10 p-1.5 text-accent hover:bg-accent/20 transition-colors"
              aria-label={tx("لوحة الإدارة", "Admin")}
              title={tx("لوحة الإدارة", "Admin")}
            >
              <Shield className="w-3.5 h-3.5" />
            </button>
          )}

          {profile ? (
            <button
              onClick={() => void signOut()}
              className="flex items-center gap-1 rounded border border-border bg-surface-2 px-2 py-1 text-xs text-muted hover:text-down transition-colors"
              aria-label={tx("تسجيل الخروج", "Sign Out")}
              title={tx("تسجيل الخروج", "Sign Out")}
            >
              <span className="hidden md:inline max-w-20 truncate text-text">
                {profile.display_name || tx("الحساب", "Account")}
              </span>
              <LogOut className="w-3.5 h-3.5" />
            </button>
          ) : (
            <button
              onClick={() => setAuthModalOpen(true)}
              className="flex items-center gap-1 rounded border border-accent/50 bg-accent/10 px-2 py-1 text-xs text-accent hover:bg-accent/20 transition-colors"
              aria-label={tx("تسجيل الدخول", "Sign In")}
              title={tx("تسجيل الدخول", "Sign In")}
            >
              <Lock className="w-3.5 h-3.5" />
              <span className="hidden md:inline">{tx("دخول", "Sign In")}</span>
            </button>
          )}
        </div>
      </header>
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
    removeFromWatchlist,
    reorderWatchlist,
    setSymbolSearchOpen,
    alerts,
    toggleAlert,
    removeAlert,
    setAlertsModalOpen,
    drawings,
    selectedDrawingId,
    setSelectedDrawingId,
    toggleDrawing,
    updateDrawing,
    removeDrawing,
    aiHistory,
    setAIAnalysis,
  } = useChartStore();
  const { locale, tx } = useLocale();
  const { tickers } = useBinanceTickers();
  const [tab, setTab] = React.useState<"watchlist" | "alerts" | "ai" | "objects">("watchlist");
  const [dragIndex, setDragIndex] = React.useState<number | null>(null);
  const [detailsOpen, setDetailsOpen] = React.useState(true);
  const [futuresInfo, setFuturesInfo] = React.useState<{
    fundingRate: number | null;
    openInterest: number | null;
  } | null>(null);
  const [delayedQuotesMap, setDelayedQuotesMap] = React.useState<
    Record<string, { lastPrice: number; priceChangePercent: number }>
  >({});

  React.useEffect(() => {
    if (isDelayedSymbol(activeSymbol) || !activeSymbol) {
      setFuturesInfo(null);
      return;
    }
    const ctrl = new AbortController();
    let active = true;
    setFuturesInfo(null);
    (async () => {
      try {
        const [premRes, oiRes] = await Promise.all([
          fetch(
            `https://fapi.binance.com/fapi/v1/premiumIndex?symbol=${encodeURIComponent(activeSymbol)}`,
            { signal: ctrl.signal }
          ).catch(() => null),
          fetch(
            `https://fapi.binance.com/fapi/v1/openInterest?symbol=${encodeURIComponent(activeSymbol)}`,
            { signal: ctrl.signal }
          ).catch(() => null),
        ]);
        let fundingRate: number | null = null;
        let openInterest: number | null = null;
        if (premRes && premRes.ok) {
          const d = await premRes.json().catch(() => null);
          if (d && d.lastFundingRate !== undefined) {
            const val = Number(d.lastFundingRate);
            if (Number.isFinite(val)) fundingRate = val;
          }
        }
        if (oiRes && oiRes.ok) {
          const d = await oiRes.json().catch(() => null);
          if (d && d.openInterest !== undefined) {
            const val = Number(d.openInterest);
            if (Number.isFinite(val)) openInterest = val;
          }
        }
        if (active && (fundingRate !== null || openInterest !== null)) {
          setFuturesInfo({ fundingRate, openInterest });
        }
      } catch {
        // non-perpetual or aborted
      }
    })();
    return () => {
      active = false;
      ctrl.abort();
    };
  }, [activeSymbol]);

  React.useEffect(() => {
    const delayedClasses = Array.from(
      new Set(
        watchlist
          .filter((w) => isDelayedSymbol(w.symbol))
          .map((w) => detectAssetClass(w.symbol))
          .filter((cls): cls is Exclude<ReturnType<typeof detectAssetClass>, "crypto"> => cls !== "crypto")
      )
    );
    if (delayedClasses.length === 0) return;
    let active = true;
    const loadDelayed = async () => {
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
      if (active && Object.keys(next).length > 0) {
        setDelayedQuotesMap(next);
      }
    };
    void loadDelayed();
    const id = setInterval(() => void loadDelayed(), 60000);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, [watchlist]);

  const tickerMap = React.useMemo(() => {
    const m = new Map<string, { lastPrice: number; priceChangePercent: number }>();
    for (const t of tickers) m.set(t.symbol, t);
    for (const [sym, q] of Object.entries(delayedQuotesMap)) {
      if (!m.has(sym)) m.set(sym, q);
    }
    return m;
  }, [tickers, delayedQuotesMap]);

  const fullTickerMap = React.useMemo(() => {
    const m = new Map<string, TickerView>();
    for (const t of tickers) m.set(t.symbol, t);
    return m;
  }, [tickers]);
  const activeFullTicker = fullTickerMap.get(activeSymbol);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (tab !== "watchlist" || watchlist.length === 0) return;
    const idx = watchlist.findIndex((w) => w.symbol === activeSymbol);
    if (e.key === "ArrowDown") {
      e.preventDefault();
      const next = watchlist[(idx + 1) % watchlist.length];
      setSymbol(next.symbol);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      const prev = watchlist[(idx - 1 + watchlist.length) % watchlist.length];
      setSymbol(prev.symbol);
    }
  };

  return (
    <aside
      className={`${
        mobileOpen
          ? "fixed inset-y-12 end-0 z-40 flex w-[280px] shadow-2xl md:static md:inset-auto md:shadow-none"
          : "hidden md:flex md:w-[280px] lg:w-[300px]"
      } border-s border-border bg-surface shrink-0 flex-col p-2 overflow-hidden`}
      aria-label="Watchlist"
      tabIndex={0}
      onKeyDown={handleKeyDown}
    >
      <div className="flex items-center gap-1 mb-2 border-b border-border pb-1.5 text-[11px]">
        <button
          onClick={() => setTab("watchlist")}
          className={`flex-1 py-1 rounded font-medium transition-colors ${
            tab === "watchlist"
              ? "bg-accent/15 text-accent"
              : "text-muted hover:text-text"
          }`}
        >
          {tx("المراقبة", "Watchlist")}
        </button>
        <button
          onClick={() => setTab("alerts")}
          className={`flex-1 py-1 rounded font-medium transition-colors ${
            tab === "alerts" ? "bg-accent/15 text-accent" : "text-muted hover:text-text"
          }`}
        >
          {tx(`التنبيهات (${alerts.length})`, `Alerts (${alerts.length})`)}
        </button>
        <button
          onClick={() => setTab("ai")}
          className={`flex-1 py-1 rounded font-medium transition-colors ${
            tab === "ai" ? "bg-accent/15 text-accent" : "text-muted hover:text-text"
          }`}
        >
          {tx("سجل AI", "AI Log")}
        </button>
        <button
          onClick={() => setTab("objects")}
          className={`flex-1 py-1 rounded font-medium transition-colors ${
            tab === "objects" ? "bg-accent/15 text-accent" : "text-muted hover:text-text"
          }`}
        >
          {tx(`الرسومات (${drawings.length})`, `Objects (${drawings.length})`)}
        </button>
        {mobileOpen && onCloseMobile && (
          <button
            onClick={onCloseMobile}
            className="md:hidden w-6 h-6 rounded border border-border bg-surface-2 text-muted hover:text-text flex items-center justify-center shrink-0"
            aria-label={tx("إغلاق", "Close")}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {tab === "watchlist" && (
        <>
          <div className="flex items-center justify-between mb-2 px-1">
            <span className="text-xs font-semibold text-muted">{tx("الأزواج", "Pairs")}</span>
            <button
              className="w-6 h-6 rounded border border-border bg-surface-2 text-muted hover:text-text flex items-center justify-center"
              title={tx("إضافة رمز", "Add symbol")}
              aria-label="Add symbol to watchlist"
              onClick={() => setSymbolSearchOpen(true)}
            >
              <Plus className="w-3 h-3" />
            </button>
          </div>
          <div
            className="flex-1 overflow-y-auto space-y-1"
            role="grid"
            aria-label="Watchlist symbols"
          >
            {watchlist.map((item, idx) => {
              const t = tickerMap.get(item.symbol);
              const isSelected = item.symbol === activeSymbol;
              const up = (t?.priceChangePercent ?? 0) >= 0;
              return (
                <div
                  key={item.symbol}
                  draggable
                  role="gridcell"
                  onDragStart={() => setDragIndex(idx)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => {
                    if (dragIndex === null || dragIndex === idx) return;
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
                  className={`flex items-center justify-between px-2 py-1.5 rounded border cursor-pointer text-xs group select-none transition-colors ${
                    isSelected
                      ? "border-accent/60 bg-accent/10"
                      : "border-transparent hover:border-border hover:bg-surface-2"
                  }`}
                >
                  <div className="flex flex-col min-w-0">
                    <span className="text-text font-mono font-semibold truncate">
                      {item.symbol}
                    </span>
                    <span className="text-[10px] text-muted">
                      {isDelayedSymbol(item.symbol) ? tx("متأخر", "Delayed") : "Binance"}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {t ? (
                      <div className="flex flex-col items-end font-mono">
                        <span className="text-text">
                          {t.lastPrice.toFixed(t.lastPrice >= 1 ? 2 : 5)}
                        </span>
                        <span className={`text-[10px] ${up ? "text-up" : "text-down"}`}>
                          {up ? "+" : ""}
                          {t.priceChangePercent.toFixed(2)}%
                        </span>
                      </div>
                    ) : (
                      <span className="text-muted font-mono">--</span>
                    )}
                    {watchlist.length > 1 && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          removeFromWatchlist(item.symbol);
                        }}
                        className="opacity-0 group-hover:opacity-100 w-4 h-4 rounded flex items-center justify-center text-muted hover:text-down"
                        aria-label={`Remove ${item.symbol}`}
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          {activeFullTicker && (
            <div className="mt-2 pt-2 border-t border-border shrink-0 text-xs">
              <button
                type="button"
                onClick={() => setDetailsOpen((p) => !p)}
                className="w-full flex items-center justify-between px-1 py-1 text-muted hover:text-text"
              >
                <span className="font-semibold text-[11px] font-mono text-text">
                  {activeSymbol} · {tx("تفاصيل الرمز", "Details")}
                </span>
                {detailsOpen ? (
                  <ChevronDown className="w-3.5 h-3.5" />
                ) : (
                  <ChevronUp className="w-3.5 h-3.5" />
                )}
              </button>
              {detailsOpen && (
                <div className="mt-1 p-2 rounded border border-border bg-surface-2/60 space-y-2 text-[11px]">
                  <div>
                    <div className="flex justify-between font-mono text-[10px] text-muted mb-1">
                      <span>
                        L: {activeFullTicker.lowPrice.toFixed(activeFullTicker.lowPrice >= 1 ? 2 : 5)}
                      </span>
                      <span>
                        H: {activeFullTicker.highPrice.toFixed(activeFullTicker.highPrice >= 1 ? 2 : 5)}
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
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-muted">{tx("حجم 24س", "24h Vol")}</span>
                    <span className="font-mono text-text">
                      $
                      {activeFullTicker.quoteVolume >= 1e9
                        ? `${(activeFullTicker.quoteVolume / 1e9).toFixed(2)}B`
                        : activeFullTicker.quoteVolume >= 1e6
                        ? `${(activeFullTicker.quoteVolume / 1e6).toFixed(1)}M`
                        : activeFullTicker.quoteVolume.toLocaleString(undefined, {
                            maximumFractionDigits: 0,
                          })}
                    </span>
                  </div>
                  {futuresInfo?.fundingRate !== null && futuresInfo?.fundingRate !== undefined && (
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-muted">{tx("التمويل", "Funding")}</span>
                      <span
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
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-muted">{tx("العقود المفتوحة", "Open Interest")}</span>
                      <span className="font-mono text-text">
                        {futuresInfo.openInterest >= 1e6
                          ? `${(futuresInfo.openInterest / 1e6).toFixed(2)}M`
                          : futuresInfo.openInterest.toLocaleString(undefined, {
                              maximumFractionDigits: 1,
                            })}
                      </span>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </>
      )}

      {tab === "alerts" && (
        <div className="flex-1 flex flex-col overflow-hidden">
          <div className="flex items-center justify-between mb-2 px-1">
            <span className="text-xs font-semibold text-muted">{tx("التنبيهات", "Alerts")}</span>
            <button
              onClick={() => setAlertsModalOpen(true)}
              className="w-6 h-6 rounded border border-border bg-surface-2 text-muted hover:text-text flex items-center justify-center"
              title={tx("تنبيه جديد", "New Alert")}
            >
              <Plus className="w-3 h-3" />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto space-y-1">
            {alerts.length === 0 ? (
              <div className="py-8 text-center text-xs text-muted">
                {tx("لا توجد تنبيهات", "No alerts")}
              </div>
            ) : (
              alerts.map((a) => (
                <div
                  key={a.id}
                  className="flex items-center justify-between p-2 rounded border border-border/50 bg-surface-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-mono text-text font-semibold">{a.symbol}</div>
                    <div className="text-[11px] text-muted">
                      {CONDITION_SHORT_LABELS[a.condition][locale]} {a.value}
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => toggleAlert(a.id)}
                      className={`px-1.5 py-0.5 rounded text-[10px] ${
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
                      className="text-muted hover:text-down"
                      aria-label={tx("حذف", "Delete")}
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {tab === "ai" && (
        <div className="flex-1 overflow-y-auto space-y-1.5">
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
                  setAIAnalysis(
                    Array.isArray(item.zones_json) ? item.zones_json : [],
                    "neutral",
                    item.summary_ar ?? "",
                    item.summary_en ?? ""
                  );
                  onCloseMobile?.();
                }}
                className="w-full text-start p-2 rounded border border-border/50 bg-surface-2 hover:border-accent/50 text-xs space-y-1"
              >
                <div className="flex items-center justify-between font-mono">
                  <span className="text-text font-semibold">
                    {item.symbol} · {item.timeframe}
                  </span>
                  <span className="text-[10px] uppercase text-accent">{item.school}</span>
                </div>
                <p className="text-[11px] text-muted line-clamp-2">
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
        <div className="flex-1 overflow-y-auto space-y-1">
          {drawings.length === 0 ? (
            <div className="py-8 text-center text-xs text-muted px-2">
              {tx("لا توجد رسومات على هذا الشارت", "No drawings on this chart")}
            </div>
          ) : (
            drawings.map((d) => {
              const isSelected = selectedDrawingId === d.id;
              return (
                <div
                  key={d.id}
                  onClick={() => setSelectedDrawingId(d.id)}
                  className={`flex items-center justify-between p-2 rounded border text-xs cursor-pointer ${
                    isSelected
                      ? "border-accent bg-accent/10"
                      : "border-border/50 bg-surface-2 hover:border-border"
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: d.color || "#7c3aed" }}
                    />
                    <span className="truncate font-mono text-text">
                      {d.label || d.tool}
                    </span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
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
            })
          )}
        </div>
      )}
    </aside>
  );
};

const INTERVAL_MS_MAP: Record<string, number> = {
  "1m": 60_000,
  "3m": 180_000,
  "5m": 300_000,
  "15m": 900_000,
  "30m": 1_800_000,
  "1h": 3_600_000,
  "2h": 7_200_000,
  "4h": 14_400_000,
  "6h": 21_600_000,
  "8h": 28_800_000,
  "12h": 43_200_000,
  "1d": 86_400_000,
  "3d": 259_200_000,
  "1w": 604_800_000,
};

function formatCountdown(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${pad(h)}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

export const Footer: React.FC = () => {
  const { symbol, timeframe } = useChartStore();
  const { tx } = useLocale();
  const [countdown, setCountdown] = React.useState("");

  React.useEffect(() => {
    const stepMs = INTERVAL_MS_MAP[timeframe];
    if (!stepMs) {
      setCountdown("");
      return;
    }
    const tick = () => {
      const now = Date.now();
      const rem = stepMs - (now % stepMs);
      setCountdown(formatCountdown(rem));
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [timeframe]);

  return (
    <footer className="h-7 border-t border-border bg-surface shrink-0 flex items-center justify-between px-4 text-xs text-muted">
      <div className="flex items-center gap-3">
        <span>{tx("مرصاد إكس", "MersadX")} &middot; Binance Vision</span>
        <span className="hidden sm:inline font-mono">
          {symbol} ({timeframe})
        </span>
        {countdown && (
          <span
            className="font-mono text-[10px] sm:text-[11px] text-accent"
            title={tx("إغلاق الشمعة", "Bar close")}
          >
            ⏱ {countdown}
          </span>
        )}
      </div>
      <div className="flex items-center gap-3">
        <Link href="/markets" className="hover:text-text hidden sm:inline">
          {tx("الأسواق", "Markets")}
        </Link>
        <Link href="/screener" className="hover:text-text hidden sm:inline">
          {tx("الفرص", "Screener")}
        </Link>
        <Link href="/heatmap" className="hover:text-text hidden sm:inline">
          {tx("الحرارة", "Heatmap")}
        </Link>
        <span id="mersadx-connection" className="text-up">
          {tx("● مباشر", "● Live")}
        </span>
      </div>
    </footer>
  );
};

export { MobileNav } from "@/components/layout/MobileNav";
