"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useChartStore } from "@/lib/store";
import { useLocale } from "@/lib/locale";
import { getSupabaseClient, isSupabaseConfigured } from "@/lib/supabase";
import { getApiBaseUrl } from "@/lib/api";
import { CURATED_ASSETS, type Kline } from "@mersadx/shared";
import { fetchUnifiedKlines } from "@/lib/market-data";
import { analyzeChartLocally } from "@/lib/ai/structural-engine";
import type { AISchool } from "@/lib/ai/types";
import { ChartAIInspector } from "@/components/ai/ChartAIInspector";
import { MobileNav } from "@/components/layout/MobileNav";
import {
  Sparkles,
  Monitor,
  BarChart3,
  ArrowRight,
  Lock,
  LogOut,
  Sun,
  Moon,
} from "lucide-react";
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
    <div className="p-3 rounded border border-border bg-surface-2 hover:border-accent/40 transition-colors">
      <div className="flex items-center justify-between mb-1">
        <span className="text-xs font-mono text-muted">{zone.type}</span>
        <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: zone.color }} />
      </div>
      <div className="flex items-center justify-between text-sm gap-2">
        <span className="font-medium text-text truncate">{zone.label}</span>
        <span className="text-xs text-muted font-mono shrink-0">
          {zone.price_low.toLocaleString()} – {zone.price_high.toLocaleString()}
        </span>
      </div>
      <div className="text-[10px] text-muted mt-1 font-mono">
        {new Date(zone.time_start).toLocaleDateString()} –{" "}
        {new Date(zone.time_end).toLocaleDateString()}
      </div>
    </div>
  );
}

export default function AIPage() {
  const router = useRouter();
  const {
    aiAnalysis,
    aiZones,
    aiBias,
    aiSummaryAr,
    aiSummaryEn,
    aiSchool: school,
    setAISchool: setSchool,
    setAIAnalysis,
    setAIAnalysisPayload,
    setAIAnalysisLoading,
    setSymbol: setStoreSymbol,
    profile,
    signOut,
    setAuthModalOpen,
    theme,
    setTheme,
    aiHistory,
    refreshAIHistory,
    refreshProfile,
    placePaperOrder,
  } = useChartStore();
  const { locale, setLocale, tx } = useLocale();
  const { add } = useToast();

  const supabase = getSupabaseClient();
  const configured = isSupabaseConfigured();

  const [symbol, setSymbol] = React.useState("BTCUSDT");
  const [timeframe, setTimeframe] = React.useState("4h");
  const [loading, setLoading] = React.useState(false);
  const [quotaRemaining, setQuotaRemaining] = React.useState<number | null>(null);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [qaAnswer, setQaAnswer] = React.useState<string | null>(null);
  const [qaLoading, setQaLoading] = React.useState(false);
  const [calcEntry, setCalcEntry] = React.useState("47000");
  const [calcStop, setCalcStop] = React.useState("46200");
  const [calcTarget, setCalcTarget] = React.useState("49000");
  const [calcRisk, setCalcRisk] = React.useState("100");
  const [demoCandles, setDemoCandles] = React.useState<Kline[]>([]);
  const [dragMode, setDragMode] = React.useState(false);
  const [dragStartIdx, setDragStartIdx] = React.useState<number | null>(null);
  const [selectedRange, setSelectedRange] = React.useState<[number, number] | null>(null);
  const [scanSweeping, setScanSweeping] = React.useState(false);
  const [copilotInput, setCopilotInput] = React.useState("");
  const [copilotLoading, setCopilotLoading] = React.useState(false);
  const [copilotSetup, setCopilotSetup] = React.useState<{
    symbol: string;
    side: "buy" | "sell";
    entry: number;
    stop: number;
    target: number;
    thesis: string;
    sourceLabel: string;
  } | null>(null);

  const allAiAssets = React.useMemo(
    () => [
      ...CURATED_ASSETS.crypto,
      ...CURATED_ASSETS.metals,
      ...CURATED_ASSETS.forex,
      ...CURATED_ASSETS.us,
      ...CURATED_ASSETS.indices,
      ...CURATED_ASSETS.egx,
    ],
    []
  );

  const runCopilotPlan = async (queryText: string) => {
    const q = queryText.trim();
    if (!q || demoCandles.length < 15) return;
    const isShortPrompt = /\b(short|sell|bear|bearish)\b|بيع|هبوط|شورت/i.test(q);
    const isLongPrompt = /\b(long|buy|bull|bullish)\b|شراء|صعود|لونج/i.test(q);
    const recent = demoCandles.slice(-30);
    const last = demoCandles[demoCandles.length - 1];
    const recentLo = Math.min(...recent.map((b) => b.low));
    const recentHi = Math.max(...recent.map((b) => b.high));
    const avgTr =
      recent.slice(1).reduce((sum, b, idx) => {
        const prev = recent[idx];
        return sum + Math.max(b.high - b.low, Math.abs(b.high - prev.close), Math.abs(b.low - prev.close));
      }, 0) / Math.max(1, recent.length - 1);
    const riskSpan = Math.max(last.close * 0.006, avgTr * 1.6);

    const session = configured && supabase ? (await supabase.auth.getSession())?.data : null;
    const token = session?.session?.access_token;
    if (token) {
      setCopilotLoading(true);
      try {
        const resp = await fetch(`${getApiBaseUrl()}/api/v1/ai/chart-analyze`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({
            symbol,
            timeframe,
            school: isShortPrompt || isLongPrompt ? school : "smc",
            locale,
            candles: demoCandles.map((k) => ({
              timestamp: k.openTime,
              open: k.open,
              high: k.high,
              low: k.low,
              close: k.close,
              volume: k.volume,
            })),
          }),
        });
        if (resp.ok) {
          const data = await resp.json();
          setQuotaRemaining(data.quota_remaining ?? null);
          const aiBullish = data.bias === "bullish";
          const aiBearish = data.bias === "bearish";
          const side: "buy" | "sell" = isShortPrompt
            ? "sell"
            : isLongPrompt
              ? "buy"
              : aiBearish && !aiBullish
                ? "sell"
                : "buy";
          const zones = Array.isArray(data.zones) ? data.zones : [];
          const primaryZone = zones[0];
          const entry = Number(last.close.toPrecision(6));
          const zoneSl =
            side === "buy"
              ? primaryZone?.price_low
                ? Math.min(entry - riskSpan * 0.6, Number(primaryZone.price_low) - avgTr * 0.3)
                : Math.max(recentLo - avgTr * 0.25, entry - riskSpan)
              : primaryZone?.price_high
                ? Math.max(entry + riskSpan * 0.6, Number(primaryZone.price_high) + avgTr * 0.3)
                : Math.min(recentHi + avgTr * 0.25, entry + riskSpan);
          const stop = Number(zoneSl.toPrecision(6));
          const rDist = Math.max(entry * 0.003, Math.abs(entry - stop));
          const target = Number((side === "buy" ? entry + rDist * 2.2 : entry - rDist * 2.2).toPrecision(6));
          setCalcEntry(String(entry));
          setCalcStop(String(stop));
          setCalcTarget(String(target));
          setCopilotSetup({
            symbol,
            side,
            entry,
            stop,
            target,
            thesis: locale === "ar" ? data.summary_ar : data.summary_en,
            sourceLabel: tx("توصية AI + هيكل السوق", "Live AI Analysis"),
          });
          void refreshProfile();
          return;
        }
      } catch {
        // fallback cleanly to explicit offline structural scan below
      } finally {
        setCopilotLoading(false);
      }
    }

    const side: "buy" | "sell" = isShortPrompt ? "sell" : "buy";
    const entry = Number(last.close.toPrecision(6));
    const stop = Number(
      (side === "buy" ? Math.max(recentLo * 0.998, entry - riskSpan) : Math.min(recentHi * 1.002, entry + riskSpan)).toPrecision(6)
    );
    const target = Number(
      (side === "buy" ? entry + Math.abs(entry - stop) * 2.2 : entry - Math.abs(stop - entry) * 2.2).toPrecision(6)
    );
    setCalcEntry(String(entry));
    setCalcStop(String(stop));
    setCalcTarget(String(target));
    setCopilotSetup({
      symbol,
      side,
      entry,
      stop,
      target,
      thesis:
        side === "sell"
          ? tx(
              `تقدير هيكلي غير متصل (قمة مرجعية ${recentHi.toFixed(2)}): R:R 1:2.2.`,
              `Offline structural estimate anchored above swing high ${recentHi.toFixed(2)} (1:2.2 R:R).`
            )
          : tx(
              `تقدير هيكلي غير متصل (قاع مرجعي ${recentLo.toFixed(2)}): R:R 1:2.2.`,
              `Offline structural estimate anchored below swing low ${recentLo.toFixed(2)} (1:2.2 R:R).`
            ),
      sourceLabel: tx("تقدير هيكلي محلي (بدون اتصال AI)", "Offline Structural Estimate"),
    });
  };

  const runClientZoneAnalysis = React.useCallback(
    (rawKlines: Kline[], chosenSchool: string) => {
      if (rawKlines.length < 10) return;
      const simpleBars = rawKlines.map((k) => ({
        timestamp: k.openTime,
        open: k.open,
        high: k.high,
        low: k.low,
        close: k.close,
        volume: k.volume,
      }));
      const payload = analyzeChartLocally(
        simpleBars,
        (chosenSchool as AISchool) || "confluence",
        symbol,
        timeframe
      );
      setAIAnalysisPayload(payload);
    },
    [symbol, timeframe, setAIAnalysisPayload]
  );

  React.useEffect(() => {
    let active = true;
    void fetchUnifiedKlines(symbol, timeframe, 80)
      .then(({ klines: rows }) => {
        if (active) {
          setDemoCandles(rows);
          setSelectedRange(null);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [symbol, timeframe]);

  const executeAnalyzeRequest = React.useCallback(
    async (rawKlines: Kline[], chosenSchool: string, toastPrefix?: string) => {
      setErrorMsg(null);
      setScanSweeping(true);
      setTimeout(() => setScanSweeping(false), 650);

      const session = configured && supabase ? (await supabase.auth.getSession())?.data : null;
      const token = session?.session?.access_token;
      if (!token) {
        runClientZoneAnalysis(rawKlines, chosenSchool);
        add({
          title: tx("اكتمل المسح الهيكلي", "Zone Structure Scanned"),
          description: toastPrefix || `${symbol} · ${chosenSchool.toUpperCase()}`,
          type: "success",
          duration: 2800,
        });
        return;
      }

      setLoading(true);
      setAIAnalysisLoading(true);
      try {
        const simpleBars = rawKlines.map((k) => ({
          timestamp: k.openTime,
          open: k.open,
          high: k.high,
          low: k.low,
          close: k.close,
          volume: k.volume,
        }));
        const localPayload = analyzeChartLocally(
          simpleBars,
          (chosenSchool as AISchool) || "confluence",
          symbol,
          timeframe
        );
        const candles = simpleBars;

        const apiResp = await fetch(`${getApiBaseUrl()}/api/v1/ai/chart-analyze`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            symbol,
            timeframe,
            school: chosenSchool,
            locale,
            candles,
            structural_context: {
              confidence: localPayload.confidence,
              invalidationPrice: localPayload.invalidationPrice,
              ...(localPayload.primaryWave ? { primaryWave: localPayload.primaryWave } : {}),
              ...(localPayload.alternateWave ? { alternateWave: localPayload.alternateWave } : {}),
              ...(localPayload.tradeSetup ? { tradeSetup: localPayload.tradeSetup } : {}),
              ...(localPayload.structureBreaks.length ? { structureBreaks: localPayload.structureBreaks } : {}),
              ...(localPayload.fibLevels.length ? { fibLevels: localPayload.fibLevels } : {}),
            },
          }),
        });

        if (!apiResp.ok) {
          const errData = await apiResp.json().catch(() => ({}));
          throw new Error(errData.detail || `API error (${apiResp.status})`);
        }

        const data = await apiResp.json();
        setQuotaRemaining(data.quota_remaining ?? null);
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
          source: "cloud",
        });
        add({
          title: tx("اكتمل التحليل", "Analysis Complete"),
          description: toastPrefix ? `${toastPrefix} · ${data.bias}` : `${symbol} · ${data.bias}`,
          type: "success",
          duration: 3000,
        });
        void refreshProfile();
        void refreshAIHistory();
      } catch (err: any) {
        const msg = err?.message || tx("فشل تحليل الذكاء الاصطناعي", "AI analysis failed");
        setErrorMsg(msg);
        add({
          title: tx("فشل التحليل", "Analysis Failed"),
          description: msg,
          type: "error",
          duration: 5000,
        });
      } finally {
        setLoading(false);
        setAIAnalysisLoading(false);
      }
    },
    [
      symbol,
      timeframe,
      locale,
      tx,
      configured,
      supabase,
      setAIAnalysisPayload,
      setAIAnalysisLoading,
      add,
      runClientZoneAnalysis,
      refreshProfile,
      refreshAIHistory,
    ]
  );

  const computeZoneFromRange = React.useCallback(
    async (range: [number, number], chosenSchool = school) => {
      if (demoCandles.length < 10) return;
      const i0 = Math.max(0, Math.min(range[0], range[1]));
      const i1 = Math.min(demoCandles.length - 1, Math.max(range[0], range[1]));
      const startIdx = i1 - i0 + 1 < 15 ? Math.max(0, i1 - 19) : i0;
      const slice = demoCandles.slice(startIdx, Math.max(startIdx + 15, i1 + 1));
      await executeAnalyzeRequest(slice, chosenSchool, `${symbol} (${slice.length} bars)`);
    },
    [demoCandles, school, symbol, executeAnalyzeRequest]
  );

  const runQuickQA = async (question: "trend" | "sr" | "momentum") => {
    setQaLoading(true);
    try {
      const { klines } = await fetchUnifiedKlines(symbol, timeframe, 100);
      if (klines.length < 20) {
        setQaAnswer(tx("لا توجد شموع كافية للقراءة الفورية.", "Not enough candles for quick read."));
        return;
      }
      const last = klines[klines.length - 1];
      const closes = klines.map((k) => k.close);
      const sma20 = closes.slice(-20).reduce((s, v) => s + v, 0) / 20;
      const sma50 =
        closes.slice(-Math.min(50, closes.length)).reduce((s, v) => s + v, 0) /
        Math.min(50, closes.length);
      const recent30 = klines.slice(-30);
      const support = Math.min(...recent30.map((k) => k.low));
      const resistance = Math.max(...recent30.map((k) => k.high));
      let gains = 0;
      let losses = 0;
      for (let i = Math.max(1, klines.length - 14); i < klines.length; i++) {
        const diff = klines[i].close - klines[i - 1].close;
        if (diff > 0) gains += diff;
        else losses -= diff;
      }
      const rsi14 = losses === 0 ? 100 : 100 - 100 / (1 + gains / losses);
      if (question === "trend") {
        const bull = last.close >= sma20 && sma20 >= sma50;
        const bear = last.close < sma20 && sma20 < sma50;
        setQaAnswer(
          tx(
            `الاتجاه (${symbol} ${timeframe}): ${bull ? "صاعد" : bear ? "هابط" : "عرضي"} — الإغلاق ${last.close.toFixed(2)}، المتوسط 20: ${sma20.toFixed(2)}، المتوسط 50: ${sma50.toFixed(2)}.`,
            `Trend (${symbol} ${timeframe}): ${bull ? "Bullish" : bear ? "Bearish" : "Consolidating"} — Close ${last.close.toFixed(2)}, SMA20 ${sma20.toFixed(2)}, SMA50 ${sma50.toFixed(2)}.`
          )
        );
      } else if (question === "sr") {
        setQaAnswer(
          tx(
            `أقرب دعم (30 شمعة): ${support.toFixed(2)} | أقرب مقاومة: ${resistance.toFixed(2)} (الإغلاق الحالي: ${last.close.toFixed(2)}).`,
            `30-bar Support: ${support.toFixed(2)} | Resistance: ${resistance.toFixed(2)} (Current close: ${last.close.toFixed(2)}).`
          )
        );
      } else {
        const zone =
          rsi14 >= 70
            ? tx("تشبع شرائي", "Overbought")
            : rsi14 <= 30
              ? tx("تشبع بيعي", "Oversold")
              : tx("زخم متوازن", "Balanced");
        setQaAnswer(
          tx(
            `قراءة الزخم (RSI 14): ${rsi14.toFixed(1)} — ${zone}.`,
            `Momentum read (RSI 14): ${rsi14.toFixed(1)} — ${zone}.`
          )
        );
      }
    } finally {
      setQaLoading(false);
    }
  };

  const biasColors: Record<string, string> = {
    bullish: "#22c55e",
    bearish: "#ef4444",
    neutral: "#f59e0b",
  };
  const biasColor = biasColors[aiBias] ?? "#f59e0b";

  const runAnalysis = React.useCallback(async () => {
    try {
      const { klines: rawKlines } = await fetchUnifiedKlines(symbol, timeframe, 120);
      await executeAnalyzeRequest(rawKlines, school);
    } catch (err: any) {
      const msg = err?.message || tx("فشل جلب بيانات الشموع للتحليل", "Failed to load candles for analysis");
      setErrorMsg(msg);
    }
  }, [symbol, timeframe, school, executeAnalyzeRequest, tx]);

  const summary = locale === "ar" ? aiSummaryAr || aiSummaryEn : aiSummaryEn || aiSummaryAr;

  return (
    <div className="flex h-dvh flex-col overflow-x-clip bg-surface text-text">
      <header className="h-12 border-b border-border bg-surface flex items-center justify-between px-4 shrink-0">
        <div className="flex items-center gap-3">
          <Link
            href="/chart"
            className="flex items-center gap-1.5 text-xs text-muted hover:text-text border border-border bg-surface-2 px-2.5 py-1 rounded"
          >
            <ArrowRight className="w-3.5 h-3.5 rtl:rotate-0 ltr:rotate-180" />
            <span>{locale === "ar" ? "الرسم البياني" : "Chart"}</span>
          </Link>
          <div className="flex items-center gap-2 font-bold tracking-tight text-accent">
            <Sparkles className="w-5 h-5" />
            <span className="text-sm font-medium">
              {locale === "ar" ? "تحليل الذكاء الاصطناعي" : "AI Chart Analysis"}
            </span>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
            className="rounded border border-border bg-surface-2 p-1.5 text-muted hover:text-text transition-colors"
            aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
            title={theme === "dark" ? tx("الوضع الفاتح", "Light mode") : tx("الوضع الداكن", "Dark mode")}
          >
            {theme === "dark" ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
          <button
            onClick={() => setLocale(locale === "ar" ? "en" : "ar")}
            className="rounded border border-border bg-surface-2 px-2 py-1 text-xs font-medium text-muted hover:text-text transition-colors"
            aria-label={locale === "ar" ? "Switch to English" : "Switch to Arabic"}
            title={locale === "ar" ? "English" : "العربية"}
          >
            {locale === "ar" ? "EN" : "AR"}
          </button>
          {profile ? (
            <button
              onClick={() => void signOut()}
              className="flex items-center gap-1 rounded border border-border bg-surface-2 px-2 py-1 text-xs text-muted hover:text-down"
              aria-label={tx("تسجيل الخروج", "Sign Out")}
            >
              <span>{profile.display_name || tx("الحساب", "Account")}</span>
              <LogOut className="w-3.5 h-3.5" />
            </button>
          ) : (
            <button
              onClick={() => setAuthModalOpen(true)}
              className="flex items-center gap-1 rounded border border-accent/50 bg-accent/10 px-2.5 py-1 text-xs text-accent"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>{tx("تسجيل الدخول", "Sign In")}</span>
            </button>
          )}
        </div>
      </header>

      <div className="flex-1 overflow-y-auto p-4 max-w-6xl w-full mx-auto space-y-4">
        {!profile && (
          <div className="p-3.5 rounded-2xl liquid-panel border border-accent/30 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div className="text-sm">
              <p className="font-semibold text-text">
                {tx(
                  "الماسح التفاعلي للهيكل والمناطق مجاني بدون تسجيل — سجّل للتحليل العميق وحفظ السجل",
                  "Interactive Zone Scanner works free without sign-in — Sign in for Cloud LLM Deep Analysis & Saved History"
                )}
              </p>
            </div>
            <button
              onClick={() => setAuthModalOpen(true)}
              className="px-4 py-1.5 rounded-xl bg-accent text-white text-xs font-medium shrink-0 hover:bg-accent-hover transition-colors"
            >
              {tx("تسجيل الدخول", "Sign In")}
            </button>
          </div>
        )}

        {/* Interactive Zone-Drag Canvas Demo */}
        <section className="rounded-2xl liquid-card p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-text">
                {tx("حلّل أي منطقة على الشارت مباشرة", "Interactive Chart Zone Selection")}
              </h2>
              <p className="text-[11px] text-muted">
                {tx(
                  "اضغط «حلّل منطقة» واسحب فوق الشموع، أو اضغط «شغّل مثال» لرؤية OB وFVG وهيكل السوق.",
                  "Click 'Analyze Zone' and drag across candles, or click 'Run Example' to project OB / FVG / Liquidity zones."
                )}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  if (demoCandles.length >= 25) {
                    const rng: [number, number] = [demoCandles.length - 28, demoCandles.length - 5];
                    setSelectedRange(rng);
                    void computeZoneFromRange(rng, school);
                  }
                }}
                className="px-3 py-1.5 rounded-lg border border-border bg-surface text-xs font-medium hover:border-accent"
              >
                {tx("شغّل مثال", "Run Example")}
              </button>
              <button
                type="button"
                onClick={() => setDragMode((p) => !p)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                  dragMode ? "bg-accent text-white border-accent" : "border-accent/50 bg-accent/10 text-accent"
                }`}
              >
                {dragMode ? tx("اسحب الآن على الشموع…", "Dragging Enabled…") : tx("حلّل منطقة", "Analyze Zone")}
              </button>
            </div>
          </div>

          <div
            className={`relative h-56 rounded-xl border border-border bg-surface p-2 select-none overflow-hidden ${
              dragMode ? "cursor-crosshair" : "cursor-default"
            }`}
            onMouseDown={(e) => {
              if (!dragMode || demoCandles.length === 0) return;
              const rect = e.currentTarget.getBoundingClientRect();
              const idx = Math.floor(((e.clientX - rect.left) / rect.width) * demoCandles.length);
              setDragStartIdx(idx);
              setSelectedRange([idx, idx]);
            }}
            onMouseMove={(e) => {
              if (!dragMode || dragStartIdx === null || demoCandles.length === 0) return;
              const rect = e.currentTarget.getBoundingClientRect();
              const idx = Math.floor(((e.clientX - rect.left) / rect.width) * demoCandles.length);
              setSelectedRange([dragStartIdx, idx]);
            }}
            onMouseUp={() => {
              if (dragMode && selectedRange) {
                void computeZoneFromRange(selectedRange, school);
              }
              setDragStartIdx(null);
            }}
          >
            {scanSweeping && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 left-0 w-1/4 text-accent mx-scan-beam z-20 flex items-center justify-center"
                style={{ background: "linear-gradient(to right, transparent, color-mix(in srgb, currentColor 35%, transparent), transparent)" }}
              >
                <div className="w-2.5 h-2.5 rounded-full bg-accent ring-4 ring-accent/30 animate-ping" />
              </div>
            )}
            {demoCandles.length > 0 ? (() => {
              const mn = Math.min(...demoCandles.map((k) => k.low));
              const mx = Math.max(...demoCandles.map((k) => k.high));
              const sp = Math.max(0.0001, mx - mn);
              return (
                <svg viewBox="0 0 800 200" style={{ direction: "ltr" }} className="w-full h-full">
                  {selectedRange && (() => {
                    const r0 = Math.max(0, Math.min(selectedRange[0], selectedRange[1]));
                    const r1 = Math.min(demoCandles.length - 1, Math.max(selectedRange[0], selectedRange[1]));
                    const x0 = (r0 / demoCandles.length) * 800;
                    const x1 = ((r1 + 1) / demoCandles.length) * 800;
                    return (
                      <rect
                        x={x0}
                        y="4"
                        width={Math.max(8, x1 - x0)}
                        height="192"
                        fill="rgba(124, 58, 237, 0.14)"
                        stroke="#7c3aed"
                        strokeWidth="1.2"
                      />
                    );
                  })()}
                  {aiZones.map((z, idx) => {
                    const yTop = 190 - ((z.price_high - mn) / sp) * 180;
                    const yBot = 190 - ((z.price_low - mn) / sp) * 180;
                    return (
                      <g key={idx}>
                        <rect
                          x="4"
                          y={Math.min(yTop, yBot)}
                          width="792"
                          height={Math.max(4, Math.abs(yBot - yTop))}
                          fill={`${z.color}24`}
                          stroke={z.color}
                          strokeDasharray="4 3"
                        />
                        <text x="12" y={Math.min(yTop, yBot) + 12} textAnchor="start" fill={z.color} fontSize="10" fontFamily="monospace">
                          {z.type}: {z.label}
                        </text>
                      </g>
                    );
                  })}
                  {demoCandles.map((b, i) => {
                    const x = ((i + 0.5) / demoCandles.length) * 800;
                    const yH = 190 - ((b.high - mn) / sp) * 180;
                    const yL = 190 - ((b.low - mn) / sp) * 180;
                    const yO = 190 - ((b.open - mn) / sp) * 180;
                    const yC = 190 - ((b.close - mn) / sp) * 180;
                    const up = b.close >= b.open;
                    const col = up ? "#22c55e" : "#ef4444";
                    return (
                      <g key={b.openTime}>
                        <line x1={x} y1={yH} x2={x} y2={yL} stroke={col} strokeWidth="1.2" />
                        <rect x={x - 3} y={Math.min(yO, yC)} width="6" height={Math.max(2, Math.abs(yC - yO))} fill={col} />
                      </g>
                    );
                  })}
                </svg>
              );
            })() : (
              <div className="h-full flex items-center justify-center text-xs text-muted">
                {tx("جاري تحميل شموع السوق…", "Loading live candles…")}
              </div>
            )}
          </div>
        </section>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <div>
            <label className="text-xs text-muted block mb-1">{tx("الرمز (جميع الأسواق)", "Symbol (All Markets)")}</label>
            <input
              list="ai-multi-assets"
              value={symbol}
              onChange={(e) => setSymbol(e.target.value.toUpperCase())}
              placeholder="BTCUSDT, BTC.D, GC=F, NVDA…"
              className="w-full py-2 px-2.5 rounded border border-border bg-surface-2 text-sm font-mono text-text outline-none focus:border-accent"
            />
            <datalist id="ai-multi-assets">
              {allAiAssets.map((a) => (
                <option key={a.symbol} value={a.symbol}>
                  {locale === "ar" ? a.nameAr : a.nameEn}
                </option>
              ))}
            </datalist>
            <div className="flex flex-wrap gap-1 mt-1.5">
              {["BTCUSDT", "BTC.D", "GC=F", "EURUSD=X", "NVDA", "COMI.CA"].map((quick) => (
                <button
                  key={quick}
                  type="button"
                  onClick={() => setSymbol(quick)}
                  className={`px-1.5 py-0.5 rounded border text-[10px] font-mono ${
                    symbol === quick ? "border-accent bg-accent/15 text-accent" : "border-border bg-surface text-muted hover:text-text"
                  }`}
                >
                  {quick}
                </button>
              ))}
            </div>
          </div>
          <div>
            <label className="text-xs text-muted block mb-1">
              {tx("الإطار الزمني", "Timeframe")}
            </label>
            <select
              className="w-full py-2 px-2.5 rounded border border-border bg-surface-2 text-sm text-text outline-none focus:border-accent"
              value={timeframe}
              onChange={(e) => setTimeframe(e.target.value)}
            >
              {["15m", "1h", "4h", "1d", "1w"].map((tf) => (
                <option key={tf} value={tf}>
                  {tf}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-xs text-muted block mb-1">{tx("المدرسة", "School")}</label>
            <select
              className="w-full py-2 px-2.5 rounded border border-border bg-surface-2 text-sm text-text outline-none focus:border-accent"
              value={school}
              onChange={(e) => setSchool(e.target.value as AISchool)}
            >
              <option value="confluence">{tx("الشامل (Confluence)", "Confluence (All)")}</option>
              <option value="elliott">{tx("موجات إليوت (Elliott Wave)", "Elliott Wave")}</option>
              <option value="smc">SMC</option>
              <option value="ict">ICT</option>
              <option value="sr">{tx("الدعم والمقاومة", "Support / Resistance")}</option>
              <option value="fibonacci">{tx("فيبوناتشي", "Fibonacci")}</option>
            </select>
          </div>
          <div className="flex items-end gap-2">
            <button
              onClick={() => void runAnalysis()}
              disabled={loading}
              className="flex-1 py-2 px-4 rounded bg-accent text-white text-sm font-medium disabled:opacity-50 hover:bg-accent-hover transition-colors"
            >
              {loading ? tx("جاري التحليل…", "Analyzing…") : tx("تحليل", "Analyze")}
            </button>
          </div>
        </div>

        {errorMsg && (
          <div className="p-3 rounded border border-down/30 bg-down/10 text-xs text-down">
            {errorMsg}
          </div>
        )}

        <div className="bg-surface-2/60 border border-border rounded-xl p-4 space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2">
              <Monitor className="w-4 h-4 text-muted" />
              <span className="font-semibold text-text">{tx("النتيجة", "Result")}</span>
              {quotaRemaining !== null && (
                <span className="text-xs text-muted font-mono">
                  ({tx("المتبقي:", "Quota left:")} {quotaRemaining})
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <span
                className="text-xs font-mono font-medium px-2.5 py-0.5 rounded uppercase"
                style={{
                  backgroundColor: `${biasColor}22`,
                  color: biasColor,
                }}
              >
                {aiBias === "bullish"
                  ? tx("صاعد", "Bullish")
                  : aiBias === "bearish"
                    ? tx("هابط", "Bearish")
                    : tx("محايد", "Neutral")}
              </span>
              {(aiAnalysis || aiZones.length > 0 || summary) && (
                <button
                  onClick={() => {
                    setStoreSymbol(symbol);
                    router.push(`/chart?symbol=${encodeURIComponent(symbol)}`);
                  }}
                  className="text-xs px-2.5 py-1 rounded border border-accent text-accent hover:bg-accent/10"
                >
                  {tx("عرض على الشارت", "Open on Chart")}
                </button>
              )}
            </div>
          </div>

          {summary && (
            <p className="text-sm text-text leading-relaxed p-3 rounded bg-surface border border-border">
              {summary}
            </p>
          )}

          {!aiAnalysis && aiZones.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-muted text-center">
              <BarChart3 className="w-8 h-8 text-border mb-2" />
              <span>
                {tx(
                  "اضغط تحليل لتوليد مناطق السعر الحية",
                  "Click Analyze to generate live AI price zones"
                )}
              </span>
            </div>
          ) : aiZones.length === 0 ? (
            <div className="rounded-lg border border-border/70 bg-surface px-4 py-3 text-xs text-muted">
              {tx(
                "تم رصد قراءة المدرسة المختارة (موجات إليوت / مستويات فيبوناتشي) — استعرض التفاصيل الكاملة والتنبيهات في المحلل التفاعلي أدناه.",
                "Methodology read active (Elliott Waves / Fibonacci levels) — inspect interactive rule checks, invalidation, and setup below."
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {aiZones.map((zone, i) => (
                <ZoneCard key={i} zone={zone} />
              ))}
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="bg-surface-2/60 border border-border rounded-xl p-4 space-y-3">
            <h3 className="text-sm font-semibold text-text">
              {tx("اسأل الشارت ومساعد التداول (Copilot)", "Chart Copilot & Instant Q&A")}
            </h3>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void runCopilotPlan(copilotInput);
              }}
              className="flex items-center gap-2"
            >
              <input
                type="text"
                value={copilotInput}
                onChange={(e) => setCopilotInput(e.target.value)}
                placeholder={tx("اطلب خطة صفقة… مثل: صفقـة شراء R:R على BTC", "Ask Copilot… e.g. 'Long BTC setup R:R 2.2'")}
                className="flex-1 rounded border border-border bg-surface px-2.5 py-1.5 text-xs text-text outline-none focus:border-accent"
              />
              <button
                type="submit"
                disabled={copilotLoading}
                className="px-3 py-1.5 rounded bg-accent text-white text-xs font-medium hover:bg-accent-hover disabled:opacity-50"
              >
                {copilotLoading ? tx("جاري…", "Planning…") : tx("اقتراح صفقة", "Build R:R")}
              </button>
            </form>
            {copilotSetup && (
              <div className="p-2.5 rounded border border-accent/50 bg-accent/10 text-xs space-y-2">
                <div className="flex items-center justify-between gap-2 flex-wrap font-mono">
                  <span className={copilotSetup.side === "buy" ? "text-up font-bold" : "text-down font-bold"}>
                    {copilotSetup.symbol} · {copilotSetup.side.toUpperCase()} @ {copilotSetup.entry}
                  </span>
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-surface border border-border text-muted font-sans">
                    {copilotSetup.sourceLabel}
                  </span>
                  <span className="text-muted">SL {copilotSetup.stop} · TP {copilotSetup.target}</span>
                </div>
                <p className="text-[11px] text-muted">{copilotSetup.thesis}</p>
                <button
                  type="button"
                  onClick={() => {
                    const risk = Math.max(10, Number(calcRisk) || 100);
                    const dist = Math.max(1e-9, Math.abs(copilotSetup.entry - copilotSetup.stop));
                    const qty = Number((risk / dist).toPrecision(5));
                    placePaperOrder({
                      symbol: copilotSetup.symbol,
                      side: copilotSetup.side,
                      orderType: "market",
                      qty,
                      marketPrice: copilotSetup.entry,
                      sl: copilotSetup.stop,
                      tp: copilotSetup.target,
                      note: "AI Copilot R:R",
                    });
                    add({
                      title: tx("تم فتح صفقة تجريبية من المساعد", "Copilot Order Placed"),
                      description: `${copilotSetup.symbol} ${copilotSetup.side.toUpperCase()} (${qty})`,
                      type: "success",
                    });
                  }}
                  className="px-3 py-1 rounded bg-accent text-white text-[11px] font-semibold hover:bg-accent-hover"
                >
                  {tx("تحويل إلى صفقة تجريبية بضغطة واحدة", "Convert to 1-Click Paper Order")}
                </button>
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={qaLoading}
                onClick={() => void runQuickQA("trend")}
                className="px-3 py-1.5 rounded border border-border bg-surface text-xs text-text hover:border-accent"
              >
                {tx("ما هو الاتجاه؟", "Trend direction?")}
              </button>
              <button
                type="button"
                disabled={qaLoading}
                onClick={() => void runQuickQA("sr")}
                className="px-3 py-1.5 rounded border border-border bg-surface text-xs text-text hover:border-accent"
              >
                {tx("أهم الدعوم والمقاومات؟", "Key S/R levels?")}
              </button>
              <button
                type="button"
                disabled={qaLoading}
                onClick={() => void runQuickQA("momentum")}
                className="px-3 py-1.5 rounded border border-border bg-surface text-xs text-text hover:border-accent"
              >
                {tx("كيف الزخم (RSI)؟", "How is momentum?")}
              </button>
            </div>
            {qaAnswer && (
              <p className="text-xs text-text p-3 rounded border border-accent/40 bg-accent/10 font-mono leading-relaxed">
                {qaAnswer}
              </p>
            )}
          </div>

          <div className="bg-surface-2/60 border border-border rounded-xl p-4 space-y-3">
            <h3 className="text-sm font-semibold text-text">
              {tx("حاسبة العائد للمخاطرة (R:R)", "Position Risk / Reward Calculator")}
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
              <label className="space-y-1">
                <span className="text-muted block">{tx("الدخول", "Entry")}</span>
                <input
                  type="number"
                  step="any"
                  value={calcEntry}
                  onChange={(e) => setCalcEntry(e.target.value)}
                  className="w-full rounded border border-border bg-surface px-2 py-1 font-mono outline-none"
                />
              </label>
              <label className="space-y-1">
                <span className="text-muted block">{tx("الوقف", "Stop")}</span>
                <input
                  type="number"
                  step="any"
                  value={calcStop}
                  onChange={(e) => setCalcStop(e.target.value)}
                  className="w-full rounded border border-border bg-surface px-2 py-1 font-mono outline-none"
                />
              </label>
              <label className="space-y-1">
                <span className="text-muted block">{tx("الهدف", "Target")}</span>
                <input
                  type="number"
                  step="any"
                  value={calcTarget}
                  onChange={(e) => setCalcTarget(e.target.value)}
                  className="w-full rounded border border-border bg-surface px-2 py-1 font-mono outline-none"
                />
              </label>
              <label className="space-y-1">
                <span className="text-muted block">{tx("المخاطرة $", "Risk $")}</span>
                <input
                  type="number"
                  step="any"
                  value={calcRisk}
                  onChange={(e) => setCalcRisk(e.target.value)}
                  className="w-full rounded border border-border bg-surface px-2 py-1 font-mono outline-none"
                />
              </label>
            </div>
            {(() => {
              const e = Number(calcEntry);
              const s = Number(calcStop);
              const t = Number(calcTarget);
              const r = Number(calcRisk);
              const riskDist = Math.abs(e - s);
              const rewardDist = Math.abs(t - e);
              const rr = riskDist > 0 ? rewardDist / riskDist : 0;
              const stopPct = e > 0 ? (riskDist / e) * 100 : 0;
              const qty = riskDist > 0 ? r / riskDist : 0;
              const expProfit = qty * rewardDist;
              return (
                <div className="grid grid-cols-3 gap-2 p-2.5 rounded border border-border bg-surface text-xs font-mono">
                  <div>
                    <div className="text-muted text-[10px]">{tx("النسبة R:R", "R:R")}</div>
                    <div className="text-accent font-semibold">{rr.toFixed(2)}:1</div>
                  </div>
                  <div>
                    <div className="text-muted text-[10px]">{tx("بُعد الوقف", "Stop Dist")}</div>
                    <div className="text-text">{stopPct.toFixed(2)}%</div>
                  </div>
                  <div>
                    <div className="text-muted text-[10px]">{tx("الربح المتوقع", "Target P/L")}</div>
                    <div className="text-up">+${expProfit.toFixed(2)}</div>
                  </div>
                  <div className="col-span-3 pt-1">
                    <button
                      type="button"
                      disabled={!(e > 0 && s > 0 && t > 0 && qty > 0)}
                      onClick={() => {
                        const side = t >= e ? "buy" : "sell";
                        placePaperOrder({
                          symbol,
                          side,
                          orderType: "market",
                          qty: Number(qty.toPrecision(5)),
                          marketPrice: e,
                          sl: s,
                          tp: t,
                          note: `AI R:R ${rr.toFixed(2)}:1`,
                        });
                        add({
                          title: tx("تم تنفيذ أمر تجريبي", "Paper Order Executed"),
                          description: `${symbol} ${side.toUpperCase()} @ ${e}`,
                          type: "success",
                        });
                      }}
                      className="w-full py-1.5 rounded bg-accent/15 border border-accent/50 text-accent font-sans font-semibold hover:bg-accent hover:text-white transition-colors disabled:opacity-40"
                    >
                      {tx("تنفيذ كصفقة تجريبية الآن", "Execute as 1-Click Paper Order")}
                    </button>
                  </div>
                </div>
              );
            })()}
          </div>
        </div>

        <ChartAIInspector
          embedded
          bars={demoCandles.map((k) => ({
            timestamp: k.openTime,
            open: k.open,
            high: k.high,
            low: k.low,
            close: k.close,
            volume: k.volume,
          }))}
          onRunLocalScan={(s) => runClientZoneAnalysis(demoCandles, s || school)}
          onEnhanceCloud={() => void runAnalysis()}
        />

        {aiHistory.length > 0 && (
          <div className="bg-surface-2/40 border border-border rounded-xl p-4 space-y-3">
            <h3 className="text-sm font-semibold text-text">
              {tx("سجل التحليلات السابقة", "Recent Analyses")}
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {aiHistory.slice(0, 6).map((item) => (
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
                  }}
                  className="text-start p-3 rounded border border-border bg-surface hover:border-accent/50 transition-colors"
                >
                  <div className="flex items-center justify-between text-xs font-mono mb-1">
                    <span className="font-bold text-text">
                      {item.symbol} · {item.timeframe}
                    </span>
                    <span className="text-accent uppercase">{item.school}</span>
                  </div>
                  <p className="text-xs text-muted line-clamp-2">
                    {locale === "ar"
                      ? item.summary_ar || item.summary_en
                      : item.summary_en || item.summary_ar}
                  </p>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
      <MobileNav />
    </div>
  );
}
