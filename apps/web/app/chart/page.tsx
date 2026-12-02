"use client";

import * as React from "react";
import { useChartStore } from "@/lib/store";
import { KLineChartAdapter } from "@/components/chart/KLineChartAdapter";
import { TopBar, DrawingRail, Watchlist, Footer, MobileNav } from "@/components/layout/shell";
import { ChartNav, FoldChip, CompareBar, ChartSettingsGear } from "@/components/chart/nav";
import { AlertsChecker } from "@/components/chart/AlertsChecker";
import { getSupabaseClient, isSupabaseConfigured } from "@/lib/supabase";

const SPAN_MAP: Record<string, { cols: number; rows: number }> = {
  "1x1": { cols: 1, rows: 1 },
  "1x2": { cols: 2, rows: 1 },
  "2x1": { cols: 1, rows: 2 },
  "2x2": { cols: 2, rows: 2 },
};

function paneCount(splitLayout: string): number {
  const [cols, rows] = splitLayout.split("x").map(Number);
  return cols * rows;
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
    aiAnalysisLoading,
    setAIAnalysisLoading,
    setAIAnalysis,
  } = useChartStore();

  React.useEffect(() => {
    if (typeof window === "undefined") return;
    const q = new URLSearchParams(window.location.search).get("symbol");
    if (q && q !== symbol) setSymbol(q);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const supabase = getSupabaseClient();
  const configured = isSupabaseConfigured();

  const runAIAnalysis = async () => {
    if (!configured || !supabase) return;
    setAIAnalysisLoading(true);
    try {
      const intervalMap: Record<string, string> = {
        "1m": "1m", "3m": "3m", "5m": "5m", "15m": "15m", "30m": "30m",
        "1h": "1h", "2h": "2h", "4h": "4h", "6h": "6h", "8h": "8h", "12h": "12h",
        "1d": "1d", "3d": "3d", "1w": "1w", "1M": "1M",
      };
      const interval = intervalMap[timeframe] ?? "1h";

      const resp = await fetch(
        `https://data-api.binance.vision/api/v3/klines?symbol=${symbol}&interval=${interval}&limit=100`
      );
      if (!resp.ok) throw new Error("Failed to fetch candles");

      const klines: any[] = await resp.json();
      const candles = klines.map((k: any) => ({
        timestamp: Number(k[0]),
        open: Number(k[1]),
        high: Number(k[2]),
        low: Number(k[3]),
        close: Number(k[4]),
        volume: Number(k[5]),
      }));

      const { data: session } = await supabase.auth.getSession();
      const token = session?.session?.access_token;

      if (!token) {
        setAIAnalysis([
          {
            type: "OB",
            label: "Order Block (Mock)",
            price_high: candles[candles.length - 1].close * 1.02,
            price_low: candles[candles.length - 1].close * 0.98,
            time_start: candles[0].timestamp,
            time_end: candles[candles.length - 1].timestamp,
            color: "#22c55e",
          },
        ],
        "bullish");
        return;
      }

      const apiResp = await fetch(
        `${process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000"}/api/v1/ai/chart-analyze`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            symbol,
            timeframe,
            school: "smc",
            locale: "en",
            candles,
          }),
        }
      );

      if (apiResp.ok) {
        const data = await apiResp.json();
        setAIAnalysis(
          data.zones.map((z: any) => ({
            type: z.type,
            label: z.label,
            price_high: z.price_high,
            price_low: z.price_low,
            time_start: z.time_start,
            time_end: z.time_end,
            color: z.color,
          })),
          data.bias
        );
      } else {
        setAIAnalysis([
          {
            type: "SR",
            label: "Support/Resistance (Mock)",
            price_high: candles[candles.length - 1].close * 1.05,
            price_low: candles[candles.length - 1].close * 0.95,
            time_start: candles[0].timestamp,
            time_end: candles[candles.length - 1].timestamp,
            color: "#f59e0b",
          },
        ],
        "neutral");
      }
    } catch (err) {
      console.error("AI Analysis failed:", err);
    } finally {
      setAIAnalysisLoading(false);
    }
  };

  const count = paneCount(splitLayout);
  const { cols, rows } = SPAN_MAP[splitLayout];

  const handleExportImage = () => {
    const chartEl = document.getElementById("mersadx-chart");
    const chartInstance = (chartEl as any)?.__chartInstance;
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
    } catch {
      // ignore
    }
  };

  return (
    <div className="flex h-dvh flex-col overflow-x-clip">
      <TopBar onAIAnalysis={runAIAnalysis} onExportImage={handleExportImage} />
      <div className="flex-1 flex overflow-hidden relative">
        <DrawingRail />
        <main className="flex-1 min-w-0 relative bg-surface">
          <div
            className="absolute inset-0"
            style={{
              display: "grid",
              gridTemplateColumns: `repeat(${cols}, 1fr)`,
              gridTemplateRows: `repeat(${rows}, 1fr)`,
              gap: "1px",
            }}
          >
            {Array.from({ length: count }).map((_, i) => (
              <div
                key={i}
                className="relative bg-surface border border-border/30"
              >
                <KLineChartAdapter
                  key={i}
                  symbol={symbol}
                  interval={timeframe}
                  chartType={chartType}
                />
              </div>
            ))}
          </div>
          {aiAnalysisLoading && (
            <div className="absolute top-4 left-4 z-50 flex items-center gap-2 px-3 py-1.5 rounded-lg border border-accent bg-accent/10 text-accent text-xs">
              <span className="animate-spin w-4 h-4 border-2 border-accent rounded-full border-t-transparent" />
              <span>تحليل الذكاء الاصطناعي… / AI Analyzing…</span>
            </div>
          )}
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
        <Watchlist />
        <AlertsChecker />
      </div>
      <Footer />
      <MobileNav />
    </div>
  );
}
