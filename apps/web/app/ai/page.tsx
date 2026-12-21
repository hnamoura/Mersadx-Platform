"use client";

import * as React from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { useChartStore, type Timeframe } from "@/lib/store";
import { useLocale } from "@/lib/locale";
import { getSupabaseClient } from "@/lib/supabase";
import { getApiBaseUrl } from "@/lib/api";
import { CURATED_ASSETS, type Kline } from "@mersadx/shared";
import { fetchUnifiedKlines } from "@/lib/market-data";
import { formatAIPrice, formatAIPricePlain } from "@/lib/ai/format";
import {
  analyzeChartLocally,
  computeMtfConfluence,
  type SimpleBar,
} from "@/lib/ai/structural-engine";
import { evaluateAIHistoryOutcomes } from "@/lib/ai/outcome-tracker";
import { SELECTABLE_SCHOOLS } from "@/lib/ai/types";
import type {
  AIAnalysisPayload,
  AISchool,
  MtfTimeframeSignal,
} from "@/lib/ai/types";
import { ChartAIInspector } from "@/components/ai/ChartAIInspector";
import { KLineChartAdapter } from "@/components/chart/KLineChartAdapter";
import { MobileNav } from "@/components/layout/MobileNav";
import { useToast } from "@/lib/toast";
import {
  ArrowRight,
  Calculator,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  History,
  Layers,
  LogIn,
  LogOut,
  Moon,
  RefreshCw,
  Search,
  Sparkles,
  Sun,
  Trash2,
  Waves,
} from "lucide-react";

const TIMEFRAMES: Timeframe[] = ["15m", "1h", "4h", "1d"];
const QUICK_SYMBOLS = ["BTCUSDT", "ETHUSDT", "SOLUSDT", "GC=F", "EURUSD=X", "NVDA"];
const SCHOOL_OPTIONS: Array<{ id: AISchool; labelEn: string; labelAr: string }> = [
  { id: "confluence", labelEn: "Confluence", labelAr: "الشامل" },
  { id: "elliott", labelEn: "Elliott Wave", labelAr: "موجات إليوت" },
  { id: "harmonic", labelEn: "Harmonic", labelAr: "الهارمونيك" },
  { id: "wyckoff", labelEn: "Wyckoff", labelAr: "وايكوف" },
  { id: "patterns", labelEn: "Patterns", labelAr: "النماذج الكلاسيكية" },
  { id: "price_action", labelEn: "Price Action / S&D", labelAr: "البرايس أكشن والعرض والطلب" },
  { id: "liquidity", labelEn: "Liquidity & Flow", labelAr: "السيولة وتدفق الأوامر" },
  { id: "divergence", labelEn: "Divergence", labelAr: "الدايفرجنس" },
  { id: "volume_profile", labelEn: "Volume Profile", labelAr: "بروفايل الحجم" },
  { id: "mtf", labelEn: "MTF Confluence", labelAr: "توافق الأطر" },
  { id: "regime", labelEn: "Market Regime", labelAr: "نظام السوق" },
  { id: "gann_cycles", labelEn: "Gann & Cycles", labelAr: "جان والدورات" },
  { id: "smc", labelEn: "SMC", labelAr: "الأموال الذكية" },
  { id: "ict", labelEn: "ICT", labelAr: "ICT السيولة" },
  { id: "fibonacci", labelEn: "Fibonacci", labelAr: "فيبوناتشي" },
  { id: "sr", labelEn: "S/R", labelAr: "الدعم والمقاومة" },
];

export default function AIPage() {
  const {
    symbol,
    setSymbol: setStoreSymbol,
    timeframe,
    setTimeframe: setStoreTimeframe,
    aiSchool: school,
    selectedSchools,
    selectAllSchools,
    setAISchool,
    aiAnalysis,
    aiAnalysisLoading,
    setAIAnalysisPayload,
    setAIAnalysisLoading,
    profile,
    signOut,
    setAuthModalOpen,
    theme,
    setTheme,
    aiHistory,
    refreshAIHistory,
    deleteAIHistoryItem,
    refreshProfile,
    placePaperOrder,
    setPaperTerminalOpen,
  } = useChartStore();

  const { locale, setLocale, tx } = useLocale();
  // Stable identity keyed by content so scan effects don't loop on equal selections
  const schoolsKey = selectedSchools.join("|");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const stableSchools = React.useMemo(() => selectedSchools, [schoolsKey]);
  const { add: addToast } = useToast();

  const [symbolInput, setSymbolInput] = React.useState(symbol);
  const [barsLimit, setBarsLimit] = React.useState<30 | 60 | 120 | 200>(120);
  const [aiRegionMode, setAiRegionMode] = React.useState<"bars" | "visible" | "custom">("bars");
  const [customBarRange, setCustomBarRange] = React.useState<{ startIdx: number; endIdx: number }>({
    startIdx: 0,
    endIdx: 120,
  });
  const [candles, setCandles] = React.useState<Kline[]>([]);
  const [historyBarsBySymbol, setHistoryBarsBySymbol] = React.useState<Record<string, SimpleBar[]>>({});
  const [mtfSignals, setMtfSignals] = React.useState<MtfTimeframeSignal[]>([]);
  const [mtfLoading, setMtfLoading] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  // Position R:R Sizer synced cleanly to live price / tradeSetup
  const [sizerOpen, setSizerOpen] = React.useState(true);
  const [calcEntry, setCalcEntry] = React.useState("");
  const [calcStop, setCalcStop] = React.useState("");
  const [calcTarget, setCalcTarget] = React.useState("");
  const [calcRisk, setCalcRisk] = React.useState("100");

  // Full searchable / filterable history state
  const [historyQuery, setHistoryQuery] = React.useState("");
  const [historySchoolFilter, setHistorySchoolFilter] = React.useState<string>("all");
  const [deletingId, setDeletingId] = React.useState<string | null>(null);
  const apiBaseUrl = getApiBaseUrl();
  const { data: aiBriefing = null } = useQuery<{
    symbol: string;
    bias: string;
    brief: string;
    source: string;
    metrics?: { rsi14?: number; change_pct?: number };
  } | null>({
    queryKey: ["ai", "briefing", symbol.toUpperCase(), locale],
    enabled: Boolean(apiBaseUrl),
    queryFn: async ({ signal }) => {
      const res = await fetch(
        `${apiBaseUrl}/api/v1/ai/briefing?symbol=${encodeURIComponent(symbol)}&locale=${locale}`,
        { signal }
      );
      if (!res.ok) return null;
      const data = await res.json();
      return data && typeof data.brief === "string" ? data : null;
    },
    staleTime: 2 * 60_000,
    gcTime: 10 * 60_000,
    retry: 0,
  });

  React.useEffect(() => {
    setSymbolInput(symbol);
  }, [symbol]);

  const toSimpleBars = React.useCallback(
    (rows: Kline[], limit: number, mode: "bars" | "visible" | "custom" = "bars"): SimpleBar[] => {
      const mapped = rows.map((k) => ({
        timestamp: k.openTime,
        open: k.open,
        high: k.high,
        low: k.low,
        close: k.close,
        volume: k.volume,
      }));
      if (mode === "custom") {
        const s = Math.max(0, Math.min(customBarRange.startIdx, Math.max(0, mapped.length - 20)));
        const e = Math.min(mapped.length, Math.max(s + 20, customBarRange.endIdx));
        return mapped.slice(s, e);
      }
      return mapped.slice(-limit);
    },
    [customBarRange.endIdx, customBarRange.startIdx]
  );

  // Fetch workstation candles & seed local structural scan automatically
  React.useEffect(() => {
    let active = true;
    setErrorMsg(null);
    void fetchUnifiedKlines(symbol, timeframe, 220)
      .then(({ klines: rows }) => {
        if (!active || rows.length === 0) return;
        setCandles(rows);
        const mappedAll: SimpleBar[] = rows.map((k) => ({
          timestamp: k.openTime,
          open: k.open,
          high: k.high,
          low: k.low,
          close: k.close,
          volume: k.volume,
        }));
        setHistoryBarsBySymbol((prev) => ({
          ...prev,
          [symbol.split("#")[0].trim().toUpperCase()]: mappedAll,
        }));
        const simple = toSimpleBars(rows, barsLimit, aiRegionMode);
        const localPayload = analyzeChartLocally(simple, stableSchools, symbol, timeframe);
        setAIAnalysisPayload(localPayload);
      })
      .catch(() => {
        if (active) setErrorMsg(tx("تعذر تحميل بيانات الشموع لهذا الرمز.", "Failed to load candles for this symbol."));
      });
    return () => {
      active = false;
    };
  }, [symbol, timeframe, barsLimit, aiRegionMode, stableSchools, toSimpleBars, setAIAnalysisPayload, tx]);

  // Fetch subsequent price bars for saved history symbols to evaluate past AI outcomes
  React.useEffect(() => {
    if (aiHistory.length === 0) return;
    let active = true;
    const seen = new Set<string>();
    const targets: Array<{ sym: string; tf: string }> = [];
    for (const item of aiHistory.slice(0, 12)) {
      const sym = item.symbol.split("#")[0].trim().toUpperCase();
      if (!sym || seen.has(sym) || historyBarsBySymbol[sym]?.length) continue;
      seen.add(sym);
      targets.push({ sym, tf: item.timeframe || "1h" });
    }
    if (targets.length === 0) return;
    void (async () => {
      for (const t of targets.slice(0, 5)) {
        try {
          const { klines: rows } = await fetchUnifiedKlines(t.sym, t.tf, 220);
          if (!active || rows.length === 0) continue;
          const mapped: SimpleBar[] = rows.map((k) => ({
            timestamp: k.openTime,
            open: k.open,
            high: k.high,
            low: k.low,
            close: k.close,
            volume: k.volume,
          }));
          setHistoryBarsBySymbol((prev) => ({ ...prev, [t.sym]: mapped }));
        } catch {
          // ignore offline symbol fetch
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [aiHistory, historyBarsBySymbol]);

  // Compute live MTF confluence strip on symbol change
  const loadMtfStrip = React.useCallback(async (sym: string) => {
    setMtfLoading(true);
    try {
      const results = await computeMtfConfluence(sym, async (s, tf, lim) => {
        const { klines } = await fetchUnifiedKlines(s, tf, lim);
        return klines.map((k) => ({
          timestamp: k.openTime,
          open: k.open,
          high: k.high,
          low: k.low,
          close: k.close,
          volume: k.volume,
        }));
      });
      setMtfSignals(results);
    } catch {
      // ignore MTF partial error
    } finally {
      setMtfLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void loadMtfStrip(symbol);
  }, [symbol, loadMtfStrip]);

  // Auto-sync Position R:R Sizer from active tradeSetup or latest candle close
  React.useEffect(() => {
    const setup = aiAnalysis?.symbol === symbol ? aiAnalysis.tradeSetup : null;
    if (setup) {
      setCalcEntry(formatAIPricePlain(setup.entry, symbol));
      setCalcStop(formatAIPricePlain(setup.stopLoss, symbol));
      setCalcTarget(formatAIPricePlain(setup.tp1, symbol));
      return;
    }
    const lastBar = candles[candles.length - 1];
    if (lastBar && lastBar.close > 0) {
      const c = lastBar.close;
      setCalcEntry(formatAIPricePlain(c, symbol));
      setCalcStop(formatAIPricePlain(c * 0.985, symbol));
      setCalcTarget(formatAIPricePlain(c * 1.03, symbol));
    }
  }, [aiAnalysis?.id, aiAnalysis?.symbol, aiAnalysis?.tradeSetup, symbol, candles]);

  const simpleBars = React.useMemo(
    () => toSimpleBars(candles, barsLimit, aiRegionMode),
    [candles, barsLimit, aiRegionMode, toSimpleBars]
  );

  const runLocalScan = React.useCallback(
    async (schoolOverride?: AISchool | readonly AISchool[], limitOverride?: 30 | 60 | 120 | 200) => {
      const activeSch = schoolOverride ?? stableSchools;
      const activeLim = limitOverride ?? barsLimit;
      const effMode = limitOverride ? "bars" : aiRegionMode;
      let sourceRows = candles;
      if (sourceRows.length < 20) {
        const fetched = await fetchUnifiedKlines(symbol, timeframe, 220);
        sourceRows = fetched.klines;
        setCandles(sourceRows);
      }
      if (sourceRows.length < 20) {
        setErrorMsg(tx("الشموع غير كافية للتحليل (الحد الأدنى 20).", "At least 20 candles are required to analyze."));
        return;
      }
      const sliced = toSimpleBars(sourceRows, activeLim, effMode);
      const payload = analyzeChartLocally(sliced, activeSch, symbol, timeframe);
      payload.analysisRange = {
        mode: effMode,
        startTime: sliced[0]?.timestamp,
        endTime: sliced[sliced.length - 1]?.timestamp,
        barCount: sliced.length,
      };
      setAIAnalysisPayload(payload);
    },
    [candles, stableSchools, barsLimit, aiRegionMode, symbol, timeframe, toSimpleBars, setAIAnalysisPayload, tx]
  );

  const runCloudEnhance = React.useCallback(async () => {
    setErrorMsg(null);
    const localBars = simpleBars.length >= 20 ? simpleBars : toSimpleBars((await fetchUnifiedKlines(symbol, timeframe, 220)).klines, barsLimit);
    if (localBars.length < 20) {
      setErrorMsg(tx("الشموع غير كافية للتحليل السحابي.", "Not enough candles for analysis."));
      return;
    }

    const localPayload = analyzeChartLocally(localBars, stableSchools, symbol, timeframe);
    setAIAnalysisPayload(localPayload);

    const supabase = getSupabaseClient();
    if (!supabase || !profile) {
      addToast({
        title: tx("تم التحليل البنيوي بنجاح", "Structural Scan Complete"),
        description: tx("سجّل الدخول لتفعيل التعزيز السحابي والحفظ في السجل.", "Sign in to unlock Cloud AI enhancement and history sync."),
        type: "info",
        duration: 3000,
      });
      return;
    }

    setAIAnalysisLoading(true);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;
      if (!token) return;

      const resp = await fetch(`${getApiBaseUrl()}/api/v1/ai/chart-analyze`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          symbol,
          timeframe,
          school,
          selected_schools: stableSchools,
          locale,
          candles: localBars,
          structural_context: localPayload,
        }),
      });
      const json = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        const errTxt = typeof json.detail === "string" ? json.detail : tx("تعذر التعزيز السحابي", "Cloud AI unavailable");
        setErrorMsg(errTxt);
        addToast({ title: tx("التحليل المحلي جاهز", "Local Structural Scan Ready"), description: errTxt, type: "info", duration: 3500 });
        return;
      }

      const cloudBias = (json.bias === "bullish" || json.bias === "bearish" ? json.bias : "neutral") as "bullish" | "bearish" | "neutral";
      const setupBias = localPayload.tradeSetup ? (localPayload.tradeSetup.direction === "long" ? "bullish" : "bearish") : null;
      const keepSetup = Boolean(localPayload.tradeSetup && (cloudBias === "neutral" || cloudBias === setupBias));
      const cloudZones = Array.isArray(json.zones) ? json.zones : [];

      setAIAnalysisPayload({
        ...localPayload,
        id: json.analysis_id || localPayload.id,
        bias: cloudBias,
        confidence: typeof json.confidence === "number" ? json.confidence : localPayload.confidence,
        invalidationPrice: typeof json.invalidation_price === "number" ? json.invalidation_price : localPayload.invalidationPrice,
        summaryAr: json.summary_ar || localPayload.summaryAr,
        summaryEn: json.summary_en || localPayload.summaryEn,
        zones: cloudZones.length > 0 ? cloudZones : localPayload.zones,
        tradeSetup: keepSetup ? localPayload.tradeSetup : null,
        bullScenario: json.bull_scenario ?? localPayload.bullScenario,
        bearScenario: json.bear_scenario ?? localPayload.bearScenario,
        keyLevels: Array.isArray(json.key_levels) ? json.key_levels : localPayload.keyLevels,
        riskScore: typeof json.risk_score === "number" ? json.risk_score : localPayload.riskScore,
        source: "cloud",
      });
      await Promise.all([refreshProfile(), refreshAIHistory()]);
      addToast({
        title: tx("تم التحليل بالذكاء الاصطناعي السحابي", "Cloud AI Analysis Ready"),
        description: `${symbol} (${timeframe})`,
        type: "success",
        duration: 2800,
      });
    } catch {
      setErrorMsg(tx("حدث خطأ بالشبكة، تم عرض التحليل الهيكلي المحلي.", "Network error; displaying local structural analysis."));
    } finally {
      setAIAnalysisLoading(false);
    }
  }, [simpleBars, toSimpleBars, symbol, timeframe, barsLimit, stableSchools, school, setAIAnalysisPayload, profile, setAIAnalysisLoading, locale, addToast, tx, refreshProfile, refreshAIHistory]);

  const applySymbolSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const nextSym = symbolInput.trim().toUpperCase();
    if (!nextSym) return;
    setStoreSymbol(nextSym);
  };

  const outcomeSummary = React.useMemo(
    () => evaluateAIHistoryOutcomes(aiHistory, historyBarsBySymbol),
    [aiHistory, historyBarsBySymbol]
  );

  const outcomeById = React.useMemo(() => {
    const map = new Map<string, (typeof outcomeSummary.outcomes)[number]>();
    for (const o of outcomeSummary.outcomes) map.set(o.id, o);
    return map;
  }, [outcomeSummary]);

  const filteredHistory = React.useMemo(() => {
    const q = historyQuery.trim().toLowerCase();
    return aiHistory.filter((item) => {
      if (historySchoolFilter !== "all" && (item.school || "confluence") !== historySchoolFilter) return false;
      if (!q) return true;
      return (
        item.symbol.toLowerCase().includes(q) ||
        (item.summary_en || "").toLowerCase().includes(q) ||
        (item.summary_ar || "").toLowerCase().includes(q)
      );
    });
  }, [aiHistory, historyQuery, historySchoolFilter]);

  const handleRestoreHistory = (item: (typeof aiHistory)[number]) => {
    setStoreSymbol(item.symbol);
    setStoreTimeframe(item.timeframe as Timeframe);
    const restoredSchool = (item.school as AISchool) || "confluence";
    setAISchool(restoredSchool);
    const rawMeta = item.zones_json;
    const isWrapped = Boolean(rawMeta && !Array.isArray(rawMeta) && typeof rawMeta === "object");
    const zonesList = Array.isArray(rawMeta) ? rawMeta : Array.isArray(rawMeta?.zones) ? rawMeta.zones : [];
    const savedBias = (isWrapped && typeof rawMeta.bias === "string" ? rawMeta.bias : "neutral") as "bullish" | "bearish" | "neutral";

    const restoredPayload: AIAnalysisPayload = {
      id: item.id,
      symbol: item.symbol,
      timeframe: item.timeframe,
      school: restoredSchool,
      bias: savedBias,
      confidence: isWrapped && typeof rawMeta.confidence === "number" ? rawMeta.confidence : 72,
      summaryAr: item.summary_ar ?? "",
      summaryEn: item.summary_en ?? "",
      zones: zonesList,
      primaryWave: isWrapped ? (rawMeta.primaryWave ?? null) : null,
      alternateWave: isWrapped ? (rawMeta.alternateWave ?? null) : null,
      primaryHarmonic: isWrapped ? (rawMeta.primaryHarmonic ?? null) : null,
      alternateHarmonic: isWrapped ? (rawMeta.alternateHarmonic ?? null) : null,
      harmonicPatterns: isWrapped && Array.isArray(rawMeta.harmonicPatterns) ? rawMeta.harmonicPatterns : undefined,
      wyckoff: isWrapped ? (rawMeta.wyckoff ?? null) : null,
      priceAction: isWrapped ? (rawMeta.priceAction ?? null) : null,
      liquidity: isWrapped ? (rawMeta.liquidity ?? null) : null,
      divergences: isWrapped && Array.isArray(rawMeta.divergences) ? rawMeta.divergences : undefined,
      volumeProfile: isWrapped ? (rawMeta.volumeProfile ?? null) : null,
      regime: isWrapped ? (rawMeta.regime ?? null) : null,
      gannCycles: isWrapped ? (rawMeta.gannCycles ?? null) : null,
      mtfSignals: isWrapped && Array.isArray(rawMeta.mtfSignals) ? rawMeta.mtfSignals : undefined,
      structureBreaks: isWrapped && Array.isArray(rawMeta.structureBreaks) ? rawMeta.structureBreaks : [],
      fibLevels: isWrapped && Array.isArray(rawMeta.fibLevels) ? rawMeta.fibLevels : [],
      tradeSetup: isWrapped ? (rawMeta.tradeSetup ?? null) : null,
      invalidationPrice: isWrapped && typeof rawMeta.invalidationPrice === "number" ? rawMeta.invalidationPrice : null,
      bullScenario: isWrapped ? (rawMeta.bullScenario ?? null) : null,
      bearScenario: isWrapped ? (rawMeta.bearScenario ?? null) : null,
      keyLevels: isWrapped && Array.isArray(rawMeta.keyLevels) ? rawMeta.keyLevels : undefined,
      riskScore: isWrapped && typeof rawMeta.riskScore === "number" ? rawMeta.riskScore : undefined,
      source: "cloud",
      createdAt: item.created_at,
    };
    setAIAnalysisPayload(restoredPayload);
  };

  const handleDeleteHistory = async (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    setDeletingId(id);
    const ok = await deleteAIHistoryItem(id);
    setDeletingId(null);
    if (ok) {
      addToast({ title: tx("تم حذف التحليل من السجل", "Analysis removed from history"), type: "info", duration: 2200 });
    } else {
      addToast({ title: tx("تعذر حذف التحليل", "Failed to delete history entry"), type: "error", duration: 2600 });
    }
  };

  // Computed R:R metrics for Position Sizer
  const sizerEntry = Number(calcEntry);
  const sizerStop = Number(calcStop);
  const sizerTarget = Number(calcTarget);
  const sizerRiskUsd = Number(calcRisk);
  const riskDist = Math.abs(sizerEntry - sizerStop);
  const rewardDist = Math.abs(sizerTarget - sizerEntry);
  const rrRatio = riskDist > 0 ? rewardDist / riskDist : 0;
  const stopDistPct = sizerEntry > 0 ? (riskDist / sizerEntry) * 100 : 0;
  const posQty = riskDist > 0 && sizerRiskUsd > 0 ? sizerRiskUsd / riskDist : 0;
  const expProfit = posQty * rewardDist;

  return (
    <div className="min-h-dvh flex flex-col bg-bg text-text overflow-x-clip">
      {/* Workstation Header */}
      <header className="h-12 border-b border-border bg-surface/95 backdrop-blur-md flex items-center justify-between px-3 sm:px-5 shrink-0 gap-2 sticky top-0 z-30">
        <div className="flex items-center gap-2.5 min-w-0">
          <Link
            href={`/chart?symbol=${encodeURIComponent(symbol)}&interval=${encodeURIComponent(timeframe)}`}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-muted hover:text-text border border-border bg-surface-2 px-2.5 py-1.5 rounded-lg shrink-0"
          >
            <ArrowRight className="w-3.5 h-3.5 rtl:rotate-0 ltr:rotate-180" />
            <span className="hidden sm:inline">{tx("العودة للشارت", "Back to Chart")}</span>
          </Link>
          <div className="flex items-center gap-2 min-w-0">
            <Waves className="w-4 h-4 text-accent shrink-0" />
            <h1 className="text-sm font-bold truncate">{tx("محطة التحليل الذكي", "AI Market Workstation")}</h1>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Link
            href={`/chart?symbol=${encodeURIComponent(symbol)}&interval=${encodeURIComponent(timeframe)}`}
            className="hidden md:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-accent/40 bg-accent/10 text-xs font-medium text-accent hover:bg-accent/20"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>{tx("فتح على الشارت", "Open on Chart")}</span>
          </Link>
          <button
            type="button"
            onClick={() => setLocale(locale === "ar" ? "en" : "ar")}
            className="h-8 px-2.5 rounded-lg border border-border bg-surface-2 text-xs font-medium text-muted hover:text-text"
          >
            {locale === "ar" ? "EN" : "AR"}
          </button>
          <button
            type="button"
            onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
            className="w-8 h-8 rounded-lg border border-border bg-surface-2 flex items-center justify-center text-muted hover:text-text"
            aria-label={tx("تبديل المظهر", "Toggle Theme")}
          >
            {theme === "dark" ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
          </button>
          {profile ? (
            <button
              type="button"
              onClick={() => void signOut()}
              className="flex items-center gap-1 rounded-lg border border-border bg-surface-2 px-2.5 h-8 text-xs text-muted hover:text-down"
              aria-label={tx("تسجيل الخروج", "Sign Out")}
            >
              <span className="max-w-[96px] truncate">{profile.display_name || tx("الحساب", "Account")}</span>
              <LogOut className="w-3.5 h-3.5" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setAuthModalOpen(true)}
              className="flex items-center gap-1 rounded-lg border border-accent/50 bg-accent/10 px-3 h-8 text-xs font-medium text-accent hover:bg-accent/20"
            >
              <LogIn className="w-3.5 h-3.5" />
              <span>{tx("دخول", "Sign In")}</span>
            </button>
          )}
        </div>
      </header>

      <main className="flex-1 w-full max-w-[1600px] mx-auto px-3 sm:px-5 py-4 space-y-4">
        {/* Controls Toolbar */}
        <section className="rounded-xl border border-border bg-surface p-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <form onSubmit={applySymbolSearch} className="flex items-center gap-1">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-muted absolute start-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  dir="ltr"
                  value={symbolInput}
                  onChange={(e) => setSymbolInput(e.target.value.toUpperCase())}
                  list="ai-workstation-symbols"
                  aria-label={tx("رمز السوق", "Market symbol")}
                  placeholder="BTCUSDT"
                  className="h-8 w-36 sm:w-44 ps-8 pe-2 rounded-lg border border-border bg-surface-2 text-xs font-mono font-semibold text-text outline-none focus:border-accent"
                />
                <datalist id="ai-workstation-symbols">
                  {Object.values(CURATED_ASSETS)
                    .flat()
                    .map((a) => (
                      <option key={a.symbol} value={a.symbol}>
                        {a.nameEn}
                      </option>
                    ))}
                </datalist>
              </div>
              <button
                type="submit"
                className="h-8 px-2.5 rounded-lg border border-border bg-surface-2 hover:border-accent text-xs font-medium text-text"
              >
                {tx("تطبيق", "Go")}
              </button>
            </form>

            <div className="flex flex-wrap items-center gap-1">
              {QUICK_SYMBOLS.map((sym) => (
                <button
                  key={sym}
                  type="button"
                  onClick={() => setStoreSymbol(sym)}
                  className={`px-2 py-1 rounded-md text-xs font-mono border transition-colors ${
                    symbol === sym
                      ? "border-accent bg-accent/15 text-accent font-semibold"
                      : "border-border/70 bg-surface-2/60 text-muted hover:text-text"
                  }`}
                >
                  {sym}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 rounded-lg border border-border bg-surface-2 p-0.5">
              {TIMEFRAMES.map((tf) => (
                <button
                  key={tf}
                  type="button"
                  onClick={() => setStoreTimeframe(tf)}
                  className={`px-2 py-1 rounded-md text-xs font-mono transition-colors ${
                    timeframe === tf ? "bg-accent text-white font-semibold" : "text-muted hover:text-text"
                  }`}
                >
                  {tf}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => {
                selectAllSchools();
                void runLocalScan([...SELECTABLE_SCHOOLS]);
              }}
              aria-label={tx("المدارس التحليلية", "Analysis schools")}
              title={tx("اضغط للعودة إلى الشامل", "Click to reset to All schools")}
              className="h-8 px-2.5 rounded-lg border border-border bg-surface-2 text-xs font-medium text-text hover:border-accent"
            >
              {selectedSchools.length >= SELECTABLE_SCHOOLS.length
                ? tx(`الشامل (${SELECTABLE_SCHOOLS.length})`, `All (${SELECTABLE_SCHOOLS.length})`)
                : tx(
                    `${selectedSchools.length}/${SELECTABLE_SCHOOLS.length} مدارس · إعادة للشامل`,
                    `${selectedSchools.length}/${SELECTABLE_SCHOOLS.length} schools · reset to All`
                  )}
            </button>

            <button
              type="button"
              onClick={() => void runCloudEnhance()}
              disabled={aiAnalysisLoading}
              className="h-8 px-3.5 rounded-lg bg-accent hover:bg-accent-hover text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
            >
              <Sparkles className={`w-3.5 h-3.5 ${aiAnalysisLoading ? "animate-spin" : ""}`} />
              <span>{aiAnalysisLoading ? tx("جاري التحليل…", "Analyzing…") : tx("تحليل ذكي شامل", "Run AI Analysis")}</span>
            </button>
          </div>
        </section>

        {errorMsg && (
          <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-400">
            {errorMsg}
          </div>
        )}

        {aiBriefing && aiBriefing.symbol === symbol.toUpperCase() && (
          <div className="rounded-xl border border-accent/25 bg-accent/5 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-start gap-2 min-w-0 flex-1">
              <Sparkles className="w-4 h-4 text-accent shrink-0 mt-0.5" />
              <div className="min-w-0">
                <span className="font-semibold text-accent me-1.5">
                  {tx("موجز الجلسة الذكي", "Session Briefing")}:
                </span>
                <span className="text-text leading-relaxed">{aiBriefing.brief}</span>
              </div>
            </div>
            {aiBriefing.metrics && (
              <div dir="ltr" className="flex items-center gap-2 font-mono text-xs shrink-0 text-muted">
                <span>24h: {(aiBriefing.metrics.change_pct ?? 0) >= 0 ? "+" : ""}{aiBriefing.metrics.change_pct ?? 0}%</span>
                <span>RSI: {aiBriefing.metrics.rsi14 ?? "--"}</span>
              </div>
            )}
          </div>
        )}

        {/* Two-Column Workstation */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Left / Main: MTF Matrix + Live Interactive Chart */}
          <div className="lg:col-span-8 space-y-3 min-w-0">
            {/* MTF Confluence Strip */}
            <div className="rounded-xl border border-border bg-surface p-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-text">
                <Layers className="w-4 h-4 text-accent" />
                <span>{tx("توافق الأطر الزمنية المتعددة", "Multi-Timeframe Confluence")}</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {mtfSignals.map((sig) => (
                  <div
                    key={sig.timeframe}
                    className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-border bg-surface-2 text-xs font-mono"
                  >
                    <span className="font-bold text-text">{sig.timeframe}</span>
                    <span className={sig.bias === "bullish" ? "text-up" : sig.bias === "bearish" ? "text-down" : "text-muted"}>
                      {sig.bias === "bullish" ? tx("صاعد", "BULL") : sig.bias === "bearish" ? tx("هابط", "BEAR") : tx("محايد", "NEUT")}
                    </span>
                    <span className="text-muted">RSI {sig.rsi14}</span>
                  </div>
                ))}
                <button
                  type="button"
                  onClick={() => void loadMtfStrip(symbol)}
                  disabled={mtfLoading}
                  className="h-7 px-2 rounded-lg border border-border bg-surface-2 hover:border-accent text-xs text-muted hover:text-text flex items-center gap-1"
                >
                  <RefreshCw className={`w-3 h-3 ${mtfLoading ? "animate-spin" : ""}`} />
                  <span>{tx("تحديث", "Refresh")}</span>
                </button>
              </div>
            </div>

            {/* Live Chart */}
            <div className="rounded-xl border border-border bg-surface overflow-hidden h-[480px] sm:h-[560px]">
              <KLineChartAdapter
                isPrimary
                paneId="ai-workstation-chart"
                symbol={symbol}
                interval={timeframe}
                chartType="candles"
                height="100%"
                width="100%"
              />
            </div>
          </div>

          {/* Right Column: Unified ChartAIInspector + Auto-Synced Position Sizer */}
          <div className="lg:col-span-4 space-y-3 min-w-0">
            <ChartAIInspector
              embedded
              bars={simpleBars}
              onRunLocalScan={(s, l) => void runLocalScan(s, l)}
              onEnhanceCloud={() => void runCloudEnhance()}
              aiBarsLimit={barsLimit}
              onChangeBarsLimit={setBarsLimit}
              aiRegionMode={aiRegionMode}
              onChangeRegionMode={setAiRegionMode}
              customBarRange={customBarRange}
              onChangeCustomBarRange={setCustomBarRange}
              totalAvailableBars={Math.max(20, candles.length)}
              mtfSignals={mtfSignals}
            />

            {/* Collapsible Position R:R Sizer */}
            <div className="rounded-xl border border-border bg-surface overflow-hidden">
              <button
                type="button"
                onClick={() => setSizerOpen((v) => !v)}
                className="w-full px-3 py-2.5 bg-surface-2/60 border-b border-border/70 flex items-center justify-between text-xs font-semibold text-text"
              >
                <span className="inline-flex items-center gap-1.5">
                  <Calculator className="w-3.5 h-3.5 text-accent" />
                  {tx("حاسبة حجم الصفقة والمخاطرة", "Position R:R Sizer")}
                </span>
                {sizerOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>
              {sizerOpen && (
                <div className="p-3 space-y-2.5 text-xs">
                  <div className="grid grid-cols-2 gap-2">
                    <label className="space-y-1">
                      <span className="text-muted block">{tx("الدخول", "Entry")}</span>
                      <input
                        type="number"
                        step="any"
                        value={calcEntry}
                        onChange={(e) => setCalcEntry(e.target.value)}
                        className="w-full rounded-lg border border-border bg-surface-2 px-2.5 py-1.5 font-mono text-text outline-none focus:border-accent"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-muted block">{tx("الوقف", "Stop Loss")}</span>
                      <input
                        type="number"
                        step="any"
                        value={calcStop}
                        onChange={(e) => setCalcStop(e.target.value)}
                        className="w-full rounded-lg border border-border bg-surface-2 px-2.5 py-1.5 font-mono text-text outline-none focus:border-down"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-muted block">{tx("الهدف", "Target")}</span>
                      <input
                        type="number"
                        step="any"
                        value={calcTarget}
                        onChange={(e) => setCalcTarget(e.target.value)}
                        className="w-full rounded-lg border border-border bg-surface-2 px-2.5 py-1.5 font-mono text-text outline-none focus:border-up"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-muted block">{tx("المخاطرة ($)", "Risk ($)")}</span>
                      <input
                        type="number"
                        step="any"
                        value={calcRisk}
                        onChange={(e) => setCalcRisk(e.target.value)}
                        className="w-full rounded-lg border border-border bg-surface-2 px-2.5 py-1.5 font-mono text-text outline-none focus:border-accent"
                      />
                    </label>
                  </div>
                  <div className="grid grid-cols-3 gap-2 p-2.5 rounded-lg border border-border bg-surface-2/60 font-mono text-xs">
                    <div>
                      <div className="text-muted font-sans">R:R</div>
                      <div className="text-accent font-bold">1 : {rrRatio.toFixed(2)}</div>
                    </div>
                    <div>
                      <div className="text-muted font-sans">{tx("بُعد الوقف", "Stop Dist")}</div>
                      <div className="text-text">{stopDistPct.toFixed(2)}%</div>
                    </div>
                    <div>
                      <div className="text-muted font-sans">{tx("الكمية / الربح", "Qty / Est")}</div>
                      <div className="text-up truncate" title={`${posQty.toFixed(4)} / +$${expProfit.toFixed(2)}`}>
                        {posQty > 0 ? posQty.toFixed(sizerEntry >= 100 ? 4 : 2) : "0"} (+${expProfit.toFixed(0)})
                      </div>
                    </div>
                  </div>
                  {sizerEntry > 0 && posQty > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        const isLong = sizerTarget >= sizerEntry;
                        placePaperOrder({
                          symbol,
                          side: isLong ? "buy" : "sell",
                          orderType: "market",
                          qty: Number(posQty.toFixed(6)),
                          marketPrice: sizerEntry,
                          sl: sizerStop > 0 ? sizerStop : undefined,
                          tp: sizerTarget > 0 ? sizerTarget : undefined,
                          setupTag: `AI ${school.toUpperCase()}`,
                          note: `Workstation R:R 1:${rrRatio.toFixed(2)}`,
                        });
                        setPaperTerminalOpen(true);
                        addToast({
                          title: tx("تم إرسال الصفقة الورقية", "Paper Trade Submitted"),
                          description: `${symbol} @ ${formatAIPrice(sizerEntry, symbol)}`,
                          type: "success",
                          duration: 2800,
                        });
                      }}
                      className="w-full py-2 rounded-lg bg-accent hover:bg-accent-hover text-white font-semibold text-xs"
                    >
                      {tx("تنفيذ كصفقة ورقية الآن", "Send to Paper Trading")}
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Full Searchable / Filterable AI History Manager */}
        <section className="rounded-xl border border-border bg-surface p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-bold text-text">
              <History className="w-4 h-4 text-accent" />
              <h2>{tx("سجل التحليلات الذكية", "AI Analysis History")}</h2>
              <span className="text-xs font-mono text-muted">({filteredHistory.length})</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-muted absolute start-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={historyQuery}
                  onChange={(e) => setHistoryQuery(e.target.value)}
                  placeholder={tx("بحث بالرمز أو الملخص…", "Filter by symbol or thesis…")}
                  className="h-8 ps-8 pe-2.5 rounded-lg border border-border bg-surface-2 text-xs text-text outline-none focus:border-accent"
                />
              </div>
              <select
                value={historySchoolFilter}
                onChange={(e) => setHistorySchoolFilter(e.target.value)}
                aria-label={tx("تصفية حسب المدرسة", "Filter by school")}
                className="h-8 px-2.5 rounded-lg border border-border bg-surface-2 text-xs text-text outline-none focus:border-accent"
              >
                <option value="all">{tx("كل المدارس", "All Schools")}</option>
                {SCHOOL_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {locale === "ar" ? opt.labelAr : opt.labelEn}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {aiHistory.length > 0 && (
            <div
              className="rounded-xl border border-border/80 bg-surface-2/50 p-3 space-y-2 text-xs"
              data-testid="ai-accuracy-summary"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-text">
                  {tx("أداء ودقة التحليلات السابقة", "Past AI Accuracy & Outcome Review")}
                </span>
                <div className="flex items-center gap-3 font-mono">
                  <span className="text-up font-bold">
                    {tx("نسبة الإصابة:", "Hit Rate:")} {outcomeSummary.overallHitRatePct}%
                  </span>
                  <span className="text-accent font-semibold">
                    {tx("متوسط العائد:", "Avg R:R:")} 1:{outcomeSummary.overallAvgRR}
                  </span>
                  <span className="text-muted">
                    {tx("المقيّمة:", "Resolved:")} {outcomeSummary.resolvedCount}/{aiHistory.length}
                  </span>
                </div>
              </div>
              {outcomeSummary.bySchoolTimeframe.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {outcomeSummary.bySchoolTimeframe.slice(0, 6).map((stat) => (
                    <span
                      key={`${stat.school}-${stat.timeframe ?? ""}`}
                      className="px-2 py-0.5 rounded-md border border-border/70 bg-surface font-mono text-[11px] text-text/90"
                    >
                      <strong className="uppercase text-accent">{stat.school}</strong>{" "}
                      {stat.timeframe ? `${stat.timeframe}: ` : ""}
                      {stat.resolved > 0
                        ? `${stat.hitRatePct}% hit TP1, avg R:R ${stat.avgRR}`
                        : `${stat.pending} ${tx("قيد الانتظار", "Pending")}`}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}

          {filteredHistory.length === 0 ? (
            <div className="py-8 text-center text-xs text-muted">
              {profile
                ? tx("لا توجد تحليلات مطابقة في السجل.", "No matching saved analyses in your history.")
                : tx("سجّل الدخول لحفظ واسترجاع تحليلاتك السحابية.", "Sign in to save and manage cloud AI analyses.")}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
              {filteredHistory.map((item) => {
                const textSummary = locale === "ar" ? item.summary_ar || item.summary_en : item.summary_en || item.summary_ar;
                const outcome = outcomeById.get(item.id);
                const outcomeBadgeCls =
                  outcome?.status === "Hit TP2" || outcome?.status === "Hit TP1"
                    ? "border-up/40 bg-up/15 text-up"
                    : outcome?.status === "Invalidated"
                      ? "border-down/40 bg-down/15 text-down"
                      : "border-border bg-surface text-muted";
                return (
                  <div
                    key={item.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => handleRestoreHistory(item)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        handleRestoreHistory(item);
                      }
                    }}
                    className="rounded-xl border border-border bg-surface-2/60 hover:border-accent/60 p-3 space-y-1.5 text-start cursor-pointer transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                        <span className="font-mono font-bold text-xs text-text">{item.symbol}</span>
                        <span className="font-mono text-xs text-accent px-1.5 py-0.5 rounded bg-accent/10">
                          {item.timeframe}
                        </span>
                        <span className="text-xs text-muted uppercase">{item.school}</span>
                        {outcome && (
                          <span className={`px-1.5 py-0.5 rounded border font-mono text-[10px] font-semibold ${outcomeBadgeCls}`}>
                            {outcome.status}
                            {outcome.realizedRR !== null ? ` (${outcome.realizedRR > 0 ? "+" : ""}${outcome.realizedRR}R)` : ""}
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={(e) => void handleDeleteHistory(e, item.id)}
                        disabled={deletingId === item.id}
                        className="w-7 h-7 rounded-md border border-border/70 bg-surface flex items-center justify-center text-muted hover:text-down hover:border-down/50 disabled:opacity-40"
                        aria-label={tx("حذف التحليل", "Delete saved analysis")}
                        title={tx("حذف التحليل", "Delete saved analysis")}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <p className="text-[13px] text-text/85 line-clamp-2 leading-relaxed">{textSummary}</p>
                    <div className="text-xs text-muted font-mono">
                      {new Date(item.created_at).toLocaleString(locale === "ar" ? "ar-EG" : "en-US")}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </main>
      <MobileNav />
    </div>
  );
}
