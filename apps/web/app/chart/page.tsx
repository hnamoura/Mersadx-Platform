"use client";

import * as React from "react";
import { useChartStore } from "@/lib/store";
import { useLocale } from "@/lib/locale";
import { KLineChartAdapter } from "@/components/chart/KLineChartAdapter";
import { TopBar, DrawingRail, Watchlist, Footer, MobileNav } from "@/components/layout/shell";
import { ChartNav, FoldChip, CompareBar, ChartSettingsGear } from "@/components/chart/nav";
import { AIAnalysisBanner } from "@/components/chart/AIOverlay";
import { DrawingPropertiesBar } from "@/components/chart/DrawingPropertiesBar";
import { AlertsChecker } from "@/components/chart/AlertsChecker";
import { getSupabaseClient, isSupabaseConfigured } from "@/lib/supabase";
import { getApiBaseUrl } from "@/lib/api";
import { fetchMarketOhlcv } from "@/lib/market-data";
import { useToast } from "@/lib/toast";
import {
  fetchKlines,
  detectAssetClass,
  isDelayedSymbol,
  CRYPTO_ASSETS,
  type NonCryptoAssetClass,
} from "@mersadx/shared";
import { Play, Pause, SkipForward, SkipBack, X } from "lucide-react";

const SPAN_MAP: Record<string, { cols: number; rows: number }> = {
  "1x1": { cols: 1, rows: 1 },
  "1x2": { cols: 2, rows: 1 },
  "2x1": { cols: 1, rows: 2 },
  "2x2": { cols: 2, rows: 2 },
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
    chartType,
    splitLayout,
    compareSymbols,
    addCompareSymbol,
    removeCompareSymbol,
    aiSchool,
    aiAnalysisLoading,
    setAIAnalysisLoading,
    setAIAnalysis,
    setAuthModalOpen,
    setIndicatorsModalOpen,
    setSymbolSearchOpen,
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
    removeDrawing,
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
    chartActionsRef,
  } = useChartStore();
  const { locale, tx } = useLocale();
  const { add } = useToast();
  const [mobileWatchlistOpen, setMobileWatchlistOpen] = React.useState(false);
  const [aiBarsLimit, setAiBarsLimit] = React.useState<30 | 60 | 120>(120);

  // Extra panes state when splitLayout > 1x1
  const [paneSymbols, setPaneSymbols] = React.useState<string[]>([
    "BTCUSDT",
    "ETHUSDT",
    "SOLUSDT",
    "BNBUSDT",
  ]);

  React.useEffect(() => {
    if (typeof window === "undefined") return;
    const q = new URLSearchParams(window.location.search).get("symbol");
    if (q && q !== symbol) setSymbol(q);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
        setIndicatorsModalOpen(false);
        setSymbolSearchOpen(false);
        setAlertsModalOpen(false);
        setShortcutsModalOpen(false);
        setScriptEditorOpen(false);
        setAuthModalOpen(false);
        return;
      }

      if (isEditing) return;

      const lowKey = e.key.toLowerCase();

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
        const altToolMap: Record<string, Parameters<typeof setSelectedTool>[0]> = {
          t: "trendline",
          h: "horizontal-line",
          j: "horizontal-ray",
          v: "vertical-line",
          f: "fib-retracement",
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
      } else if ((e.key === "Delete" || e.key === "Backspace") && selectedDrawingId) {
        e.preventDefault();
        removeDrawing(selectedDrawingId);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    setIndicatorsModalOpen,
    setSymbolSearchOpen,
    setAlertsModalOpen,
    setShortcutsModalOpen,
    setScriptEditorOpen,
    setAuthModalOpen,
    setSelectedTool,
    priceScaleMode,
    setPriceScaleMode,
    drawingsVisible,
    setDrawingsVisible,
    addToWatchlist,
    symbol,
    add,
    tx,
    chartActionsRef,
    undo,
    redo,
    selectedDrawingId,
    removeDrawing,
  ]);

  // Auto-advance replay bar timer scaled by speed (1x / 2x / 5x)
  React.useEffect(() => {
    if (!replayMode || !replayPlaying) return;
    const ms = Math.round(600 / replaySpeed);
    const timer = setInterval(() => {
      setReplayVisibleCount((n) => n + 1);
    }, ms);
    return () => clearInterval(timer);
  }, [replayMode, replayPlaying, replaySpeed, setReplayVisibleCount]);

  const supabase = getSupabaseClient();
  const configured = isSupabaseConfigured();

  const runAIAnalysis = async () => {
    if (!configured || !supabase) {
      add({
        title: tx("خطأ إعداد", "Configuration Error"),
        description: tx(
          "مصادقة Supabase غير مضبوطة في البيئة.",
          "Supabase authentication is not configured."
        ),
        type: "error",
      });
      return;
    }

    const { data: session } = await supabase.auth.getSession();
    const token = session?.session?.access_token;
    if (!token) {
      add({
        title: tx("تسجيل الدخول مطلوب", "Sign-in required"),
        description: tx(
          "سجّل الدخول لتشغيل تحليل الذكاء الاصطناعي على الشارت.",
          "Sign in to run AI technical analysis on the chart."
        ),
        type: "warning",
      });
      setAuthModalOpen(true);
      return;
    }

    setAIAnalysisLoading(true);
    try {
      const delayed = isDelayedSymbol(symbol);
      const candles = delayed
        ? (
            await fetchMarketOhlcv(
              symbol,
              timeframe,
              detectAssetClass(symbol) as NonCryptoAssetClass
            )
          ).slice(-aiBarsLimit)
        : (await fetchKlines(symbol, timeframe, aiBarsLimit)).map((k) => ({
            timestamp: k.openTime,
            open: k.open,
            high: k.high,
            low: k.low,
            close: k.close,
            volume: k.volume,
          }));

      if (candles.length === 0) {
        throw new Error(tx("لا توجد بيانات شموع متاحة للتحليل.", "No candle data available for analysis."));
      }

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
          locale,
          candles,
        }),
      });

      if (!apiResp.ok) {
        const errData = await apiResp.json().catch(() => ({}));
        throw new Error(errData.detail || `AI API error (${apiResp.status})`);
      }

      const data = await apiResp.json();
      setAIAnalysis(
        (data.zones ?? []).map((z: any) => ({
          type: z.type,
          label: z.label,
          price_high: z.price_high,
          price_low: z.price_low,
          time_start: z.time_start,
          time_end: z.time_end,
          color: z.color,
        })),
        data.bias,
        data.summary_ar,
        data.summary_en
      );

      add({
        title: tx("اكتمل تحليل الذكاء الاصطناعي", "AI Analysis Complete"),
        description: `${symbol} (${aiSchool.toUpperCase()}) · ${data.bias} · ${tx("الحصة المتبقية", "Quota left")}: ${data.quota_remaining}`,
        type: "success",
      });
      void refreshProfile();
      void refreshAIHistory();
    } catch (err: any) {
      add({
        title: tx("فشل تحليل الذكاء الاصطناعي", "AI Analysis Failed"),
        description: err?.message || tx("فشل طلب التحليل", "Analysis request failed"),
        type: "error",
      });
    } finally {
      setAIAnalysisLoading(false);
    }
  };

  const count = paneCount(splitLayout);
  const { cols, rows } = SPAN_MAP[splitLayout] ?? SPAN_MAP["1x1"];

  const handleExportImage = () => {
    chartActionsRef.current?.exportImage();
  };

  return (
    <div className="flex h-dvh flex-col overflow-x-clip bg-surface text-text">
      <TopBar
        onAIAnalysis={() => void runAIAnalysis()}
        onExportImage={handleExportImage}
        watchlistMobileOpen={mobileWatchlistOpen}
        onToggleMobileWatchlist={() => setMobileWatchlistOpen((p) => !p)}
      />
      <div className="flex-1 flex overflow-hidden relative">
        <DrawingRail />
        <main className="flex-1 min-w-0 relative bg-surface overflow-hidden">
          <div
            className="absolute inset-0"
            style={{
              display: "grid",
              gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
              gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))`,
              gap: "1px",
              backgroundColor: "var(--border)",
            }}
          >
            {Array.from({ length: count }).map((_, i) => {
              const paneSym = i === 0 ? symbol : paneSymbols[i] || symbol;
              return (
                <div
                  key={i}
                  className="relative bg-surface min-w-0 min-h-0 overflow-hidden"
                >
                  {count > 1 && i > 0 && (
                    <div className="absolute top-2 start-2 z-20 flex items-center gap-1 bg-surface-2/90 border border-border rounded px-2 py-0.5 text-xs">
                      <select
                        value={paneSym}
                        onChange={(e) => {
                          const val = e.target.value;
                          setPaneSymbols((prev) => prev.map((s, idx) => (idx === i ? val : s)));
                        }}
                        className="bg-transparent text-text outline-none font-mono"
                      >
                        {Array.from(
                          new Set([
                            ...watchlist.map((w) => w.symbol),
                            ...CRYPTO_ASSETS.map((a) => a.symbol),
                          ])
                        )
                          .slice(0, 30)
                          .map((s) => (
                            <option key={s} value={s}>
                              {s}
                            </option>
                          ))}
                      </select>
                    </div>
                  )}
                  <KLineChartAdapter
                    paneId={i === 0 ? "mersadx-chart" : `mersadx-chart-${i}`}
                    isPrimary={i === 0}
                    symbol={paneSym}
                    interval={timeframe}
                    chartType={chartType}
                  />
                </div>
              );
            })}
          </div>

          {aiAnalysisLoading && (
            <div className="absolute top-12 left-1/2 -translate-x-1/2 z-30 flex flex-wrap items-center gap-2 max-w-[calc(100%-1rem)] px-3 py-1.5 rounded-lg border border-accent bg-surface/95 text-accent text-xs shadow-lg">
              <span className="animate-spin w-3.5 h-3.5 border-2 border-accent rounded-full border-t-transparent" />
              <span>{tx("تحليل الذكاء الاصطناعي…", "AI Analyzing…")}</span>
            </div>
          )}

          {replayMode && (
            <div className="absolute top-12 left-1/2 -translate-x-1/2 z-30 flex flex-wrap items-center gap-2 max-w-[calc(100%-1rem)] px-3 py-1.5 rounded-lg border border-accent bg-surface/95 backdrop-blur text-xs shadow-lg">
              <span className="font-mono text-accent font-semibold">
                {tx(`الإعادة (${replayVisibleCount} شمعة)`, `Replay (${replayVisibleCount} bars)`)}
              </span>
              <button
                onClick={() => setReplayVisibleCount((n) => Math.max(10, n - 1))}
                className="p-1 rounded hover:bg-surface-2 text-muted hover:text-text"
                title={tx("خطوة للخلف", "Step back")}
              >
                <SkipBack className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => setReplayPlaying(!replayPlaying)}
                className="p-1 rounded bg-accent text-white"
                title={replayPlaying ? tx("إيقاف مؤقت", "Pause") : tx("تشغيل", "Play")}
              >
                {replayPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              </button>
              <button
                onClick={() => setReplayVisibleCount((n) => n + 1)}
                className="p-1 rounded hover:bg-surface-2 text-muted hover:text-text"
                title={tx("خطوة للأمام", "Step forward")}
              >
                <SkipForward className="w-3.5 h-3.5" />
              </button>
              <div className="flex items-center gap-0.5 border-s border-border ps-1.5">
                {([1, 2, 5] as const).map((sp) => (
                  <button
                    key={sp}
                    onClick={() => setReplaySpeed(sp)}
                    className={`px-1.5 py-0.5 rounded font-mono text-[10px] ${
                      replaySpeed === sp
                        ? "bg-accent text-white"
                        : "text-muted hover:text-text"
                    }`}
                  >
                    {sp}x
                  </button>
                ))}
              </div>
              <button
                onClick={() => setReplayMode(false)}
                className="p-1 rounded hover:bg-surface-2 text-muted hover:text-down"
                title={tx("إغلاق الإعادة", "Exit replay")}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <DrawingPropertiesBar />
          <div className="hidden xl:flex items-center gap-1 absolute top-2 left-1/2 -translate-x-1/2 z-20 px-2 py-0.5 rounded border border-border bg-surface-2/85 text-[10px] text-muted">
            <span>{tx("نطاق AI:", "AI Region:")}</span>
            {([30, 60, 120] as const).map((n) => (
              <button
                key={n}
                onClick={() => setAiBarsLimit(n)}
                className={`px-1.5 py-0.5 rounded font-mono ${
                  aiBarsLimit === n ? "bg-accent text-white" : "hover:text-text"
                }`}
              >
                {n}
              </button>
            ))}
          </div>
          <AIAnalysisBanner />
          <ChartNav />
          <FoldChip />
          <CompareBar
            symbols={compareSymbols}
            onAdd={(s) => addCompareSymbol(s)}
            onRemove={(s) => removeCompareSymbol(s)}
            maxSymbols={3}
          />
          <ChartSettingsGear />
        </main>
        <Watchlist
          mobileOpen={mobileWatchlistOpen}
          onCloseMobile={() => setMobileWatchlistOpen(false)}
        />
        <AlertsChecker />
      </div>
      <Footer />
      <MobileNav />
    </div>
  );
}
