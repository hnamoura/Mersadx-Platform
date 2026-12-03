"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { useChartStore } from "@/lib/store";
import { useLocale } from "@/lib/locale";
import { getSupabaseClient } from "@/lib/supabase";
import { IndicatorsModal } from "@/components/indicators/IndicatorsModal";
import { AlertsModal } from "@/components/indicators/AlertsModal";
import { SymbolSearchModal } from "@/components/chart/SymbolSearchModal";
import { DrawingRail } from "@/components/chart/DrawingRail";
import { ScriptEditor } from "@/components/scripting/ScriptEditor";
import { AuthModal } from "@/components/auth/AuthModal";
import {
  Sun,
  Moon,
  Layout,
  MessageCircle,
  Smartphone,
  Undo,
  Redo,
  PanelLeft,
  Plus,
  Cpu,
  Lock,
  X,
  Sparkles,
  Camera,
  Check,
  Shield,
} from "lucide-react";
import { BINANCE_INTERVALS } from "@mersadx/shared/binance";
import { isDelayedSymbol, getAssetClassDef, detectAssetClass } from "@mersadx/shared";

interface TopBarProps {
  onAIAnalysis?: () => void;
  onExportImage?: () => void;
}

const CHART_TYPE_LABELS: Record<string, string> = {
  "candles": "شموع",
  "hollow-candles": "مجوفة",
  "ohlc": "OHLC",
  "area": "مساحة",
  "line": "خط",
  "heikin-ashi": "Heikin Ashi",
};

export const TopBar: React.FC<TopBarProps> = ({ onAIAnalysis, onExportImage }) => {
  const {
    symbol,
    theme,
    setTheme,
    timeframe,
    setTimeframe,
    chartType,
    setChartType,
    activeIndicators,
    setIndicatorsModalOpen,
    profile,
    setProfile,
    setSymbolSearchOpen,
  } = useChartStore();
  const { locale, setLocale, dir } = useLocale();
  const router = useRouter();

  const [scriptEditorOpen, setScriptEditorOpen] = React.useState(false);
  const [authModalOpen, setAuthModalOpen] = React.useState(false);
  const [isAdmin, setIsAdmin] = React.useState(false);

  // Resolve the current user's role to conditionally reveal the Admin link.
  React.useEffect(() => {
    let active = true;
    (async () => {
      if (!profile) {
        if (active) setIsAdmin(false);
        return;
      }
      if (profile.role === "admin") {
        if (active) setIsAdmin(true);
        return;
      }
      const supabase = getSupabaseClient();
      if (!supabase) return;
      const { data } = await supabase
        .from("profiles")
        .select("role")
        .eq("id", profile.id)
        .single();
      if (active) setIsAdmin(data?.role === "admin");
    })();
    return () => {
      active = false;
    };
  }, [profile]);

  return (
    <>
      <IndicatorsModal />
      <AlertsModal />
      <SymbolSearchModal />
      <ScriptEditor open={scriptEditorOpen} onClose={() => setScriptEditorOpen(false)} onAddToChart={() => {}} />
      <AuthModal open={authModalOpen} onClose={() => setAuthModalOpen(false)} onAuthenticated={(p) => { setProfile(p); setAuthModalOpen(false); }} />
      <AlertsModal />
      <header
        className={`h-12 border-b border-e border-border bg-surface flex items-center justify-between px-4 shrink-0 no-select ${
          dir === "rtl" ? "text-right" : "text-left"
        }`}
      >
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2 font-bold tracking-tight text-accent">
            <span className="text-xl">M</span>
            <span className="text-sm font-medium">ersadX</span>
          </div>
          <div className="flex items-center gap-1 hidden md:flex">
            <button
              className="flex items-center gap-2 rounded border border-border bg-surface-2 px-3 py-1.5 text-sm text-muted hover:text-text transition-colors"
              aria-label="Symbol search"
              onClick={() => setSymbolSearchOpen(true)}
            >
              <MessageCircle className="w-4 h-4" />
              <span>{symbol}</span>
            </button>
            {isDelayedSymbol(symbol) && (
              <span
                className="flex items-center gap-1 rounded border border-amber-500/60 bg-amber-500/10 px-2 py-1 text-[10px] font-medium text-amber-500"
                title={`${getAssetClassDef(detectAssetClass(symbol)).labelEn} — بيانات متأخرة / Delayed Data`}
                aria-label="بيانات متأخرة / Delayed Data"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                بيانات متأخرة / Delayed
              </span>
            )}
            <select
              className="rounded border border-border bg-surface-2 px-2 py-1 text-xs text-muted outline-none"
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
              className="rounded border border-border bg-surface-2 px-2 py-1 text-xs text-muted outline-none"
              value={chartType}
              onChange={(e) => setChartType(e.target.value as any)}
              aria-label="Chart type"
            >
              {Object.entries(CHART_TYPE_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
            <button
              className="flex items-center gap-2 rounded border border-border bg-surface-2 px-3 py-1.5 text-sm text-muted hover:text-text transition-colors"
              onClick={() => setIndicatorsModalOpen(true)}
              aria-label={`المؤشرات / Indicators (${activeIndicators.length})`}
              title={`المؤشرات / Indicators (${activeIndicators.length})`}
            >
              <Plus className="w-4 h-4" />
              <span>{activeIndicators.length > 0 ? activeIndicators.length : "ف"} </span>
            </button>
            <button
              className="flex items-center gap-2 rounded border border-border bg-surface-2 px-3 py-1.5 text-sm text-muted hover:text-text transition-colors"
              onClick={() => setScriptEditorOpen(true)}
              aria-label="محرر السكربت / Script Editor"
              title="محرر السكربت / Script Editor"
            >
              <Cpu className="w-4 h-4" />
              <span>سكريبت</span>
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            className="rounded border border-border bg-surface-2 px-2 text-muted hover:text-text transition-colors"
            aria-label="Replay mode"
            title="Replay mode (deferred)"
          >
            <Smartphone className="w-4 h-4 opacity-50" />
          </button>
          <button
            className="rounded border border-border bg-surface-2 px-2 text-muted hover:text-text transition-colors"
            aria-label="Undo"
            title="Undo"
          >
            <Undo className="w-4 h-4" />
          </button>
          <button
            className="rounded border border-border bg-surface-2 px-2 text-muted hover:text-text transition-colors"
            aria-label="Redo"
            title="Redo"
          >
            <Redo className="w-4 h-4" />
          </button>
          <button
            onClick={() => onExportImage?.()}
            className="rounded border border-border bg-surface-2 px-2 text-muted hover:text-text transition-colors"
            aria-label="تصدير الصورة / Export image"
            title="تصدير الصورة / Export chart image"
          >
            <Camera className="w-4 h-4" />
          </button>
          <button
            onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
            className="rounded border border-border bg-surface-2 px-2 text-muted hover:text-text transition-colors"
            aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
            title={theme === "dark" ? "Light mode" : "Dark mode"}
          >
            {theme === "dark" ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
          <button
            onClick={() => setLocale(locale === "ar" ? "en" : "ar")}
            className="rounded border border-border bg-surface-2 px-2 text-muted hover:text-text transition-colors"
            aria-label={locale === "ar" ? "Switch to English" : "Switch to Arabic"}
            title={locale === "ar" ? "English" : "العربية"}
          >
            {locale === "ar" ? "EN" : "AR"}
          </button>
          {isAdmin && (
            <button
              onClick={() => router.push("/admin")}
              className="rounded border border-accent/60 bg-accent/10 px-2 text-accent hover:bg-accent/20 transition-colors"
              aria-label="لوحة الإدارة / Admin"
              title="لوحة الإدارة / Admin"
            >
              <Shield className="w-4 h-4" />
            </button>
          )}
          <button
            onClick={() => setAuthModalOpen(true)}
            className="rounded border border-border bg-surface-2 px-2 text-muted hover:text-text transition-colors"
            aria-label={profile ? "تسجيل الخروج / Sign Out" : "تسجيل الدخول / Sign In"}
            title={profile ? "تسجيل الخروج / Sign Out" : "تسجيل الدخول / Sign In"}
          >
            {profile ? <X className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
          </button>
          <button
            onClick={() => onAIAnalysis?.()}
            className="rounded border border-border bg-surface-2 px-2 text-muted hover:text-text transition-colors"
            aria-label="تحليل الذكاء الاصطناعي / AI Analysis"
            title="تحليل الذكاء الاصطناعي / AI Analysis"
          >
            <Sparkles className="w-4 h-4" />
          </button>
        </div>
      </header>
    </>
  );
};

export { DrawingRail };

export const ChartImageExport: React.FC = () => {
  const [isCopied, setIsCopied] = React.useState(false);

  const handleExport = async () => {
    const chartEl = document.getElementById("mersadx-chart");
    if (!chartEl) return;

    const chartInstance = (chartEl as any).__chartInstance;
    if (!chartInstance?.getConvertPictureUrl) return;

    try {
      const dataUrl = chartInstance.getConvertPictureUrl(true, "png");
      if (!dataUrl) return;

      // Download
      const link = document.createElement("a");
      link.download = `mersadx-chart-${Date.now()}.png`;
      link.href = dataUrl;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);

      // Copy to clipboard
      try {
        const blob = await (await fetch(dataUrl)).blob();
        await navigator.clipboard.write([new ClipboardItem({ [blob.type]: blob })]);
        setIsCopied(true);
        setTimeout(() => setIsCopied(false), 2000);
      } catch {
        // clipboard may not be available
      }
    } catch {
      // ignore export errors
    }
  };

  return (
    <button
      onClick={handleExport}
      className="rounded border border-border bg-surface-2 px-2 text-muted hover:text-text transition-colors"
      aria-label="تصدير الصورة / Export image"
      title={isCopied ? "تم النسخ / Copied to clipboard" : "تصدير الصورة / Export chart image"}
    >
      {isCopied ? <Check className="w-4 h-4" /> : <Camera className="w-4 h-4" />}
    </button>
  );
};

export const Watchlist: React.FC = () => {
  const { watchlist, addToWatchlist } = useChartStore();

  React.useEffect(() => {
    const symbols = watchlist.map((w) => w.symbol);
    if (symbols.length === 0) return;
    const wsUrl = `wss://data-stream.binance.vision/stream?streams=${symbols
      .map((s) => s.toLowerCase() + "@miniTicker")
      .join("/")}`;

    let delay = 1000;
    let active = true;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const connect = () => {
      if (!active) return;
      const ws = new WebSocket(wsUrl);
      ws.onopen = () => { delay = 1000; };
      ws.onmessage = (event: MessageEvent) => {
        try {
          const msg = JSON.parse(event.data);
          const data = msg.data || msg;
          if (data.s && data.c !== undefined) {
            void data;
          }
        } catch {
          // ignore
        }
      };
      ws.onclose = () => {
        if (!active) return;
        timer = setTimeout(() => {
          delay = Math.min(delay * 2, 30000);
          connect();
        }, delay);
      };
    };

    connect();

    return () => {
      active = false;
      if (timer) clearTimeout(timer);
    };
  }, [watchlist]);

  return (
    <aside className="w-[300px] border-s border-border bg-surface shrink-0 flex flex-col p-2 overflow-hidden" aria-label="Watchlist">
      <div className="flex items-center justify-between mb-2 px-1">
        <span className="text-xs font-semibold text-muted">المراقبة / Watchlist</span>
        <button
          className="w-6 h-6 rounded border border-border bg-surface-2 text-muted hover:text-text flex items-center justify-center"
          title="إضافة رمز / Add symbol"
          onClick={() => addToWatchlist("ETHUSDT")}
        >
          <Plus className="w-3 h-3" />
        </button>
      </div>
      <div className="flex-1 overflow-y-auto space-y-1" role="grid" aria-label="Watchlist symbols">
        {watchlist.map((item) => (
          <div
            key={item.symbol}
            className="flex items-center justify-between px-2 py-1.5 rounded border border-transparent hover:border-border hover:bg-surface-2 cursor-pointer text-sm group select-none"
            draggable
            role="gridcell"
          >
            <span className="text-text truncate">{item.symbol}</span>
            <span className="text-xs text-muted">--</span>
          </div>
        ))}
      </div>
    </aside>
  );
};

export const Footer: React.FC = () => (
  <footer className="h-7 border-t border-border bg-surface shrink-0 flex items-center justify-between px-4 text-xs text-muted">
    <span>MersadX &middot; Binance Vision</span>
    <span id="mersadx-connection">● Live</span>
  </footer>
);

export const MobileNav: React.FC = () => (
  <nav className="h-14 border-t border-border bg-surface flex items-center justify-around px-2 md:hidden">
    <button className="flex flex-col items-center gap-1 text-accent" aria-label="Chart">
      <PanelLeft className="w-5 h-5" />
      <span className="text-[10px]">Chart</span>
    </button>
    <button className="flex flex-col items-center gap-1 text-muted" aria-label="Screener">
      <Layout className="w-5 h-5" />
      <span className="text-[10px]">Screener</span>
    </button>
    <button className="flex flex-col items-center gap-1 text-muted" aria-label="Markets">
      <MessageCircle className="w-5 h-5" />
      <span className="text-[10px]">Markets</span>
    </button>
  </nav>
);
