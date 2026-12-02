"use client";

import * as React from "react";
import { useChartStore } from "@/lib/store";
import { getSupabaseClient, isSupabaseConfigured } from "@/lib/supabase";
import { X, Sparkles, Monitor, BarChart3 } from "lucide-react";
import { useToast } from "@/lib/toast";

interface ZoneCardProps {
  zone: {
    type: string;
    label: string;
    price_high: number;
    price_low: number;
    time_start: number;
    time_end: number;
    color: string;
  };
}

function ZoneCard({ zone }: ZoneCardProps) {
  return (
    <div className="p-3 rounded border border-border bg-surface-2 hover:bg-surface/50 transition-colors">
      <div className="flex items-center justify-between mb-1">
        <span className="text-xs font-mono text-muted">{zone.type}</span>
        <span className="w-2 h-2 rounded-full" style={{ backgroundColor: zone.color }} />
      </div>
      <div className="flex items-center justify-between text-sm">
        <span className="font-medium text-text">{zone.label}</span>
        <span className="text-xs text-muted">{zone.price_low.toLocaleString()} – {zone.price_high.toLocaleString()}</span>
      </div>
      <div className="text-[10px] text-muted mt-1">
        {new Date(zone.time_start).toLocaleDateString()} – {new Date(zone.time_end).toLocaleDateString()}
      </div>
    </div>
  );
}

export default function AIPage() {
   const { aiZones, aiBias, setAIAnalysis, setAIAnalysisLoading, setProfile } = useChartStore();
  const { add } = useToast();

  const supabase = getSupabaseClient();
  const configured = isSupabaseConfigured();

  const [symbol, setSymbol] = React.useState("BTCUSDT");
  const [timeframe, setTimeframe] = React.useState("4h");
  const [school, setSchool] = React.useState("smc");
  const [loading, setLoading] = React.useState(false);

  const biasColors: Record<string, string> = {
    bullish: "#22c55e",
    bearish: "#ef4444",
    neutral: "#f59e0b",
  };

  const runAnalysis = React.useCallback(async () => {
    setLoading(true);
    setAIAnalysisLoading(true);
    try {
      const resp = await fetch(
        `https://data-api.binance.vision/api/v3/klines?symbol=${symbol}&interval=${timeframe}&limit=100`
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

      let token: string | undefined;
      if (configured && supabase) {
        const { data: session } = await supabase.auth.getSession();
        token = session?.session?.access_token;
      }

      if (token) {
        const apiResp = await fetch(
          `${process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000"}/api/v1/ai/chart-analyze`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ symbol, timeframe, school, locale: "en", candles }),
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
          add({
            title: "التحليل المكتمل / Analysis Complete",
            description: `الميل: ${data.bias} / Bias: ${data.bias}`,
            type: "success",
            duration: 3000,
          });
        } else {
          throw new Error("API error");
        }
      } else {
        setAIAnalysis([
          {
            type: "OB",
            label: "Bullish Order Block",
            price_high: candles[candles.length - 1].close * 1.02,
            price_low: candles[candles.length - 1].close * 0.98,
            time_start: candles[0].timestamp,
            time_end: candles[candles.length - 1].timestamp,
            color: "#22c55e",
          },
          {
            type: "SR",
            label: "Resistance",
            price_high: candles[candles.length - 1].close * 1.05,
            price_low: candles[candles.length - 1].close * 1.03,
            time_start: candles[0].timestamp,
            time_end: candles[candles.length - 1].timestamp,
            color: "#ef4444",
          },
        ],
        "bullish");
        add({
          title: "التحليل التجريبي / Demo Analysis",
          description: "Supabase غير مضبط — عرض بيانات تجريبية / Supabase not configured — demo data",
          type: "info",
          duration: 3000,
        });
      }
    } catch (err: any) {
      add({
        title: "فشل التحليل / Analysis Failed",
        description: err.message,
        type: "error",
        duration: 5000,
      });
    } finally {
      setLoading(false);
      setAIAnalysisLoading(false);
    }
  }, [symbol, timeframe, school, configured, supabase, setAIAnalysis, add, setLoading, setAIAnalysisLoading]);

  React.useEffect(() => {
    runAnalysis();
  }, [runAnalysis]);

  return (
    <div className="flex h-dvh flex-col overflow-x-clip bg-surface">
      <header className="h-12 border-b border-border bg-surface flex items-center justify-between px-4 shrink-0">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2 font-bold tracking-tight text-accent">
            <Sparkles className="w-6 h-6" />
            <span className="text-sm font-medium">تحليل الذكاء الاصطناعي / AI Analysis</span>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setProfile(null)}
            className="rounded border border-border bg-surface-2 px-2 text-muted hover:text-text"
            aria-label="تسجيل الخروج / Sign Out"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          {[
            { label: "الرمز / Symbol", options: ["BTCUSDT", "ETHUSDT", "SOLUSDT", "BNBUSDT", "XRPUSDT", "ADAUSDT"], value: symbol, onChange: setSymbol, type: "symbol" },
            { label: "الإطار الزمني / Timeframe", options: ["1h", "4h", "1D", "1W"], value: timeframe, onChange: setTimeframe, type: "timeframe" },
            { label: "المدرسة / School", options: ["smc", "ict", "sr", "fibonacci"], value: school, onChange: setSchool, type: "school" },
          ].map((field) => (
            <div key={field.type}>
              <label className="text-xs text-muted block mb-1">{field.label}</label>
              <select
                className="w-full py-1.5 px-2 rounded border border-border bg-surface-2 text-sm text-text outline-none focus:border-accent"
                value={field.value}
                onChange={(e) => field.onChange(e.target.value)}
              >
                {field.options.map((opt) => (
                  <option key={opt} value={opt}>{opt}</option>
                ))}
              </select>
            </div>
          ))}
          <div className="flex items-end">
            <button
              onClick={runAnalysis}
              disabled={loading}
              className="w-full py-1.5 px-4 rounded bg-accent text-white text-sm font-medium disabled:opacity-50"
            >
              {loading ? "جاري التحليل… / Analyzing…" : "تحليل / Analyze"}
            </button>
          </div>
        </div>

        <div className="bg-surface-2 border border-border rounded-xl p-4">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <Monitor className="w-4 h-4 text-muted" />
              <span className="font-semibold text-text">النتيجة / Result</span>
            </div>
            <span className={`text-xs font-mono font-medium px-2 py-0.5 rounded bg-${biasColors[aiBias] ?? "f59e0b"}/20 text-${biasColors[aiBias] ?? "f59e0b"}`}>
              {aiBias}
            </span>
          </div>
          {aiZones.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-muted">
              <BarChart3 className="w-8 h-8 text-border mb-2" />
              <span>لا توجد مناطق / No zones yet</span>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {aiZones.map((zone, i) => (
                <ZoneCard key={i} zone={zone} />
              ))}
            </div>
          )}
        </div>

        {!configured && (
          <div className="p-3 rounded bg-amber-900/20 border border-amber-500/30">
            <div className="flex items-start gap-2 text-xs">
              <span className="text-amber-300">
                Supabase غير مضبط — باستخدام بيانات تجريبية / Supabase not configured — using demo data
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
