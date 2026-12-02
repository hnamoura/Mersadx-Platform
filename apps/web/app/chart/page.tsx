"use client";

import * as React from "react";
import { useChartStore } from "@/lib/store";
import { KLineChartAdapter } from "@/components/chart/KLineChartAdapter";
import { TopBar, DrawingRail, Watchlist, Footer, MobileNav } from "@/components/layout/shell";
import { ChartNav, FoldChip, CompareBar, ChartSettingsGear } from "@/components/chart/nav";
import { AlertsChecker } from "@/components/chart/AlertsChecker";
import { AIOverlay } from "@/components/chart/AIOverlay";
import { getSupabaseClient, isSupabaseConfigured } from "@/lib/supabase";

export default function ChartPage() {
  const {
    symbol,
    timeframe,
    aiAnalysisLoading,
    setAIAnalysisLoading,
    setAIAnalysis,
  } = useChartStore();

  const supabase = getSupabaseClient();
  const configured = isSupabaseConfigured();

  const runAIAnalysis = async () => {
    if (!configured || !supabase) return;
    setAIAnalysisLoading(true);
    try {
      // Fetch candles from Binance Vision
      const intervalMap: Record<string, string> = {
        "1m": "1m", "5m": "5m", "15m": "15m", "1h": "1h", "4h": "4h", "1D": "1d", "1W": "1w",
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

      // Get JWT token for API call
      const { data: session } = await supabase.auth.getSession();
      const token = session?.session?.access_token;

      if (!token) {
        // No auth - use local mock zones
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

      // Call Render FastAPI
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
        // Fallback mock zones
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

  return (
    <div className="flex h-dvh flex-col overflow-x-clip">
      <TopBar onAIAnalysis={runAIAnalysis} />
      <div className="flex-1 flex overflow-hidden relative">
        <DrawingRail />
        <main className="flex-1 min-w-0 relative bg-surface">
          <div className="absolute inset-0 flex items-center justify-center">
            <KLineChartAdapter symbol={symbol} interval={timeframe} />
            <AIOverlay />
          </div>
          {aiAnalysisLoading && (
            <div className="absolute top-4 left-4 z-50 flex items-center gap-2 px-3 py-1.5 rounded-lg border border-accent bg-accent/10 text-accent text-xs">
              <span className="animate-spin w-4 h-4 border-2 border-accent rounded-full border-t-transparent" />
              <span>تحليل الذكاء الاصطناعي… / AI Analyzing…</span>
            </div>
          )}
          <ChartNav />
          <FoldChip />
          <CompareBar />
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
