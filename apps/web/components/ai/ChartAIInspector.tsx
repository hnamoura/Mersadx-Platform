"use client";

import * as React from "react";
import {
  Sparkles,
  X,
  Eye,
  EyeOff,
  Bell,
  PencilRuler,
  Crosshair,
  Send,
  RefreshCw,
  Trash2,
  Waves,
  ChevronDown,
  ChevronUp,
  GripVertical,
  Layers,
  ShieldAlert,
} from "lucide-react";
import { useChartStore } from "@/lib/store";
import { useLocale } from "@/lib/locale";
import { useToast } from "@/lib/toast";
import { getApiBaseUrl } from "@/lib/api";
import { getSupabaseClient } from "@/lib/supabase";
import { fetchMarketCalendar, fetchUnifiedKlines, type LiveMacroEvent } from "@/lib/market-data";
import { formatAIPrice, roundAIPrice } from "@/lib/ai/format";
import { buildAutoDrawingsFromAI } from "@/lib/ai/auto-draw";
import { isDrawingDuplicate, stripDuplicatePriceSuffix } from "@/lib/drawing-helpers";
import { useDrawingStore } from "@/lib/stores/drawing-store";
import {
  answerLocalQuestion,
  computeMtfConfluence,
  type SimpleBar,
} from "@/lib/ai/structural-engine";
import type {
  AIChartPattern,
  AIDivergenceSignal,
  AIElliottCount,
  AIFibLevel,
  AIGannCyclesAnalysis,
  AIHarmonicPattern,
  AILayerVisibility,
  AILiquidityAnalysis,
  AISchool,
  AIStructureBreak,
  AITradeSetup,
  AIVolumeProfileAnalysis,
  AIWyckoffAnalysis,
  AIZone,
  MtfTimeframeSignal,
} from "@/lib/ai/types";
import { ElliottWaveCard } from "./ElliottWaveCard";
import { HarmonicPatternCard } from "./HarmonicPatternCard";
import { TradeSetupCard } from "./TradeSetupCard";
import { ConsensusScorecardCard } from "./ConsensusScorecardCard";
import {
  SELECTABLE_SCHOOLS,
  getAllowedLayerKeysForSchools,
  nextSelectedSchools,
} from "@/lib/ai/types";
import { SetupReviewCard } from "./SetupReviewCard";

const SCHOOL_OPTIONS: Array<{ id: AISchool; labelEn: string; labelAr: string }> = [
  { id: "confluence", labelEn: "All", labelAr: "الشامل" },
  { id: "elliott", labelEn: "Elliott", labelAr: "إليوت" },
  { id: "harmonic", labelEn: "Harmonic", labelAr: "هارمونيك" },
  { id: "wyckoff", labelEn: "Wyckoff", labelAr: "وايكوف" },
  { id: "patterns", labelEn: "Patterns", labelAr: "النماذج" },
  { id: "price_action", labelEn: "S&D / PA", labelAr: "العرض والطلب" },
  { id: "liquidity", labelEn: "Liquidity", labelAr: "السيولة" },
  { id: "divergence", labelEn: "Divergence", labelAr: "الدايفرجنس" },
  { id: "volume_profile", labelEn: "Vol Profile", labelAr: "بروفايل الحجم" },
  { id: "mtf", labelEn: "MTF", labelAr: "الأطر" },
  { id: "regime", labelEn: "Regime", labelAr: "النظام" },
  { id: "gann_cycles", labelEn: "Gann", labelAr: "جان" },
  { id: "smc", labelEn: "SMC", labelAr: "SMC" },
  { id: "ict", labelEn: "ICT", labelAr: "ICT" },
  { id: "fibonacci", labelEn: "Fib", labelAr: "فيبوناتشي" },
  { id: "sr", labelEn: "S/R", labelAr: "دعم/مقاومة" },
];

const LAYER_META: Array<{ key: keyof AILayerVisibility; en: string; ar: string }> = [
  { key: "waves", en: "Waves", ar: "الموجات" },
  { key: "harmonics", en: "Harmonic", ar: "هارمونيك" },
  { key: "wyckoff", en: "Wyckoff", ar: "وايكوف" },
  { key: "patterns", en: "Patterns", ar: "النماذج" },
  { key: "liquidity", en: "Liquidity", ar: "السيولة" },
  { key: "divergences", en: "Divergence", ar: "الدايفرجنس" },
  { key: "volumeProfile", en: "VP / VWAP", ar: "بروفايل الحجم" },
  { key: "cycles", en: "Gann/Cycles", ar: "جان/الدورات" },
  { key: "zones", en: "Zones", ar: "المناطق" },
  { key: "fib", en: "Fibs", ar: "فيبوناتشي" },
  { key: "structure", en: "BOS/CHoCH", ar: "الهيكل" },
  { key: "setup", en: "Setup", ar: "الصفقة" },
  { key: "invalidation", en: "Invalid.", ar: "الإلغاء" },
];

interface ChartAIInspectorProps {
  bars?: SimpleBar[];
  onRunLocalScan?: (
    schoolOverride?: AISchool | readonly AISchool[],
    limitOverride?: 30 | 60 | 120 | 200
  ) => void;
  onEnhanceCloud?: () => void;
  aiBarsLimit?: 30 | 60 | 120 | 200;
  onChangeBarsLimit?: (limit: 30 | 60 | 120 | 200) => void;
  aiRegionMode?: "bars" | "visible" | "custom";
  onChangeRegionMode?: (mode: "bars" | "visible" | "custom") => void;
  customBarRange?: { startIdx: number; endIdx: number };
  onChangeCustomBarRange?: (range: { startIdx: number; endIdx: number }) => void;
  totalAvailableBars?: number;
  mtfSignals?: MtfTimeframeSignal[];
  calendarEvents?: LiveMacroEvent[];
  embedded?: boolean;
  docked?: boolean;
}

export function ChartAIInspector({
  bars = [],
  onRunLocalScan,
  onEnhanceCloud,
  aiBarsLimit,
  onChangeBarsLimit,
  aiRegionMode = "bars",
  onChangeRegionMode,
  customBarRange,
  onChangeCustomBarRange,
  totalAvailableBars = 220,
  mtfSignals: externalMtfSignals,
  calendarEvents: externalCalendarEvents,
  embedded = false,
  docked = false,
}: ChartAIInspectorProps) {
  const {
    symbol,
    timeframe,
    aiZones,
    aiBias,
    aiSummaryAr,
    aiSummaryEn,
    aiSchool,
    setAISchool,
    selectedSchools,
    setSelectedSchools,
    selectAllSchools,
    aiAnalysis,
    aiAnalysisLoading,
    aiBannerVisible,
    setAIBannerVisible,
    aiLayerVisibility,
    setAILayerVisibility,
    selectedAIOverlayId,
    setSelectedAIOverlayId,
    aiShowAlternateWave,
    setAIShowAlternateWave,
    aiShowAlternateHarmonic,
    setAIShowAlternateHarmonic,
    toggleAIZoneVisibility,
    setAIAnalysisPayload,
    drawings,
    addDrawing,
    deleteAiPromotedDrawings,
    setSelectedDrawingId,
    addAlert,
    placePaperOrder,
    setPaperTerminalOpen,
    paperAccount,
    paperOrders,
    chartActionsRef,
  } = useChartStore();
  const { locale, tx } = useLocale();
  const { add: addToast } = useToast();

  const [collapsed, setCollapsed] = React.useState(false);
  const [qaInput, setQaInput] = React.useState("");
  const [qaReply, setQaReply] = React.useState<string | null>(null);
  const [qaHistory, setQaHistory] = React.useState<Array<{ role: "user" | "assistant"; content: string }>>([]);
  const [qaLoading, setQaLoading] = React.useState(false);
  const [localMtf, setLocalMtf] = React.useState<MtfTimeframeSignal[]>([]);
  const [mtfLoading, setMtfLoading] = React.useState(false);
  const [fetchedCalendarEvents, setFetchedCalendarEvents] = React.useState<LiveMacroEvent[]>([]);

  React.useEffect(() => {
    if (externalCalendarEvents) return;
    let active = true;
    void fetchMarketCalendar()
      .then((evs) => {
        if (active && Array.isArray(evs)) setFetchedCalendarEvents(evs);
      })
      .catch(() => {
        // gracefully skip macro calendar when offline
      });
    return () => {
      active = false;
    };
  }, [externalCalendarEvents]);
  const [dockWidth, setDockWidth] = React.useState<number>(() => {
    if (typeof window === "undefined") return 368;
    const saved = Number(window.localStorage.getItem("mersadx:ai-inspector-width"));
    return Number.isFinite(saved) && saved >= 320 && saved <= 440 ? saved : 368;
  });

  React.useEffect(() => {
    if (typeof window !== "undefined") {
      window.localStorage.setItem("mersadx:ai-inspector-width", String(dockWidth));
    }
  }, [dockWidth]);

  const startResize = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = dockWidth;
    const isRtl = typeof document !== "undefined" && document.documentElement.dir === "rtl";
    const onMove = (ev: MouseEvent) => {
      const dx = isRtl ? ev.clientX - startX : startX - ev.clientX;
      setDockWidth(Math.max(320, Math.min(440, startW + dx)));
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const activeSchool = aiAnalysis?.school ?? aiSchool;
  const activeSchools = selectedSchools;
  const isAllSchools = activeSchools.length >= SELECTABLE_SCHOOLS.length;
  const targetSymbol = aiAnalysis?.symbol || symbol;
  const targetTimeframe = aiAnalysis?.timeframe || timeframe;

  const allowWaves = activeSchools.includes("elliott");
  const allowHarmonics = activeSchools.includes("harmonic");
  const allowBreaks = ["ict", "smc", "liquidity", "price_action", "mtf", "regime"].some((s) =>
    activeSchools.includes(s as AISchool)
  );
  const scopedZones = React.useMemo(() => {
    // Multi-school: the engine already scopes aiZones to the union of active schools
    if (activeSchools.length > 1) return aiZones;
    if (
      activeSchool === "elliott" ||
      activeSchool === "harmonic" ||
      activeSchool === "patterns" ||
      activeSchool === "divergence" ||
      activeSchool === "volume_profile" ||
      activeSchool === "regime" ||
      activeSchool === "gann_cycles"
    ) {
      return [];
    }
    if (activeSchool === "ict") return aiZones.filter((z) => ["FVG", "OTE", "OB", "LIQ"].includes(z.type));
    if (activeSchool === "smc") return aiZones.filter((z) => ["OB", "SUPPLY", "DEMAND"].includes(z.type));
    if (activeSchool === "price_action") return aiZones.filter((z) => ["SUPPLY", "DEMAND", "SR_FLIP", "QML"].includes(z.type));
    if (activeSchool === "liquidity") return aiZones.filter((z) => ["FVG", "IFVG", "BREAKER", "MITIGATION", "LIQ"].includes(z.type));
    if (activeSchool === "sr") return aiZones.filter((z) => z.type === "SR");
    if (activeSchool === "fibonacci") return aiZones.filter((z) => z.type === "OTE");
    return aiZones;
  }, [activeSchool, activeSchools, aiZones]);

  const activeBarsForEngines = React.useMemo(() => {
    if (bars.length > 0) return bars;
    const snap = chartActionsRef.current?.getSnapshot?.()?.bars ?? [];
    return snap.map((b) => ({
      timestamp: b.time,
      open: b.open,
      high: b.high,
      low: b.low,
      close: b.close,
      volume: b.volume,
    }));
  }, [bars, chartActionsRef]);

  const hasContent = Boolean(
    aiAnalysis || aiZones.length > 0 || aiSummaryAr || aiSummaryEn
  );
  if (!embedded && (!aiBannerVisible || !hasContent)) return null;

  const snapBars = chartActionsRef.current?.getSnapshot?.()?.bars;
  const livePrice =
    (bars.length > 0 ? bars[bars.length - 1].close : undefined) ??
    (snapBars && snapBars.length > 0 ? snapBars[snapBars.length - 1].close : undefined) ??
    aiAnalysis?.tradeSetup?.entry ??
    0;

  const biasColors: Record<string, string> = {
    bullish: "#22c55e",
    bearish: "#ef4444",
    neutral: "#f59e0b",
  };
  const biasColor = biasColors[aiBias] ?? "#f59e0b";
  const summary = locale === "ar" ? aiSummaryAr || aiSummaryEn : aiSummaryEn || aiSummaryAr;
  const fmt = (p: number) => formatAIPrice(p, targetSymbol);

  const focusTimestamp = (ts: number) => {
    chartActionsRef.current?.scrollToTimestamp?.(ts);
  };

  // Shared helper: tags all AI-promoted drawings, strips duplicate price suffixes, and deduplicates
  const saveAiDrawing = (payload: Omit<Parameters<typeof addDrawing>[0], "source" | "symbol">) => {
    const cleanLabel = payload.label ? stripDuplicatePriceSuffix(payload.label) : undefined;
    const candidate = {
      ...payload,
      symbol: targetSymbol,
      label: cleanLabel,
      source: "ai-promoted" as const,
      timeframe: payload.timeframe ?? targetTimeframe,
    };
    const latestDrawings = useDrawingStore.getState().drawings;
    if (isDrawingDuplicate(latestDrawings, candidate, targetSymbol)) {
      return null;
    }
    addDrawing(candidate);
    return candidate.id;
  };

  const promoteZoneToDrawing = (z: AIZone, idx: number, silent = false) => {
    const id = `draw-ai-${Date.now()}-${idx}`;
    const saved = saveAiDrawing({
      id,
      tool: "rectangle",
      points: [
        { timestamp: z.time_start, value: z.price_high },
        { timestamp: z.time_end, value: z.price_low },
      ],
      color: z.color || "#7c3aed",
      visible: true,
      label: z.label,
      timeframe: targetTimeframe,
    });
    if (saved) setSelectedDrawingId(saved);
    if (!silent) {
      addToast({
        title: saved
          ? tx("تم الحفظ كرسم قابل للتعديل", "Saved as Drawing")
          : tx("المستوى محفوظ مسبقاً", "Already saved as drawing"),
        description: stripDuplicatePriceSuffix(z.label),
        type: saved ? "success" : "info",
        duration: 2400,
      });
    }
    return Boolean(saved);
  };

  const promoteWaveToDrawing = (wave: AIElliottCount, silent = false) => {
    const id = `draw-ew-${Date.now()}`;
    const isImpulse = wave.pattern === "impulse" || wave.pattern === "forming_impulse";
    const saved = saveAiDrawing({
      id,
      tool: isImpulse ? "elliott-wave" : "elliott-abc",
      points: wave.points.slice(0, isImpulse ? 6 : 4).map((pt) => ({
        timestamp: pt.timestamp,
        value: pt.price,
      })),
      color: wave.direction === "bullish" ? "#8b5cf6" : "#f43f5e",
      visible: true,
      label: `${wave.degree} ${wave.activeWave}`,
      degree: wave.degree,
      timeframe: targetTimeframe,
    });
    if (saved) setSelectedDrawingId(saved);
    if (!silent) {
      addToast({
        title: saved
          ? tx("تم نسخ العد الموجي للرسم", "Wave Count Saved as Drawing")
          : tx("الموجة محفوظة مسبقاً", "Wave already saved"),
        description: wave.activeWave,
        type: saved ? "success" : "info",
        duration: 2400,
      });
    }
    return Boolean(saved);
  };

  const promoteHarmonicToDrawing = (pat: AIHarmonicPattern, silent = false) => {
    const id = `draw-harm-${Date.now()}`;
    const isAbcd = pat.pattern === "AB=CD";
    const saved = saveAiDrawing({
      id,
      tool: isAbcd ? "abcd" : "xabcd",
      points: pat.points.slice(0, isAbcd ? 4 : 5).map((pt) => ({
        timestamp: pt.timestamp,
        value: pt.price,
      })),
      color: pat.direction === "bullish" ? "#10b981" : "#f43f5e",
      visible: true,
      label: `${pat.direction === "bullish" ? "Bull" : "Bear"} ${pat.pattern} (${pat.accuracyScore}%)`,
      timeframe: targetTimeframe,
    });
    if (saved) setSelectedDrawingId(saved);
    if (!silent) {
      addToast({
        title: saved
          ? tx("تم نسخ نموذج الهارمونيك للرسم", "Harmonic Pattern Saved")
          : tx("النموذج محفوظ مسبقاً", "Harmonic already saved"),
        description: `${pat.pattern} (${pat.accuracyScore}%)`,
        type: saved ? "success" : "info",
        duration: 2400,
      });
    }
    return Boolean(saved);
  };

  const calendarEvents = externalCalendarEvents ?? fetchedCalendarEvents;

  const promoteSetupToDrawing = (setup: AITradeSetup, silent = false) => {
    const id = `draw-setup-${Date.now()}`;
    const saved = saveAiDrawing({
      id,
      tool: "long-short",
      points: [
        { timestamp: setup.timeStart, value: setup.entry },
        { timestamp: setup.timeEnd, value: setup.tp1 },
        { timestamp: setup.timeEnd, value: setup.stopLoss },
      ],
      color: setup.direction === "long" ? "#22c55e" : "#ef4444",
      visible: true,
      label: `R:R 1:${setup.riskReward}`,
      timeframe: targetTimeframe,
    });
    if (saved) setSelectedDrawingId(saved);
    if (!silent) {
      addToast({
        title: saved
          ? tx("تمت إضافة أداة الصفقة للرسم", "Trade Setup Saved as Drawing")
          : tx("الصفقة محفوظة مسبقاً", "Setup already saved"),
        type: saved ? "success" : "info",
        duration: 2400,
      });
    }
    return Boolean(saved);
  };

  const promoteWaveChannelToDrawing = (wave: AIElliottCount, silent = false) => {
    if (!wave.channel) return false;
    const ch = wave.channel;
    const id = `draw-ew-ch-${Date.now()}`;
    const saved = saveAiDrawing({
      id,
      tool: "parallel-channel",
      points: [
        { timestamp: ch.baseStart.timestamp, value: ch.baseStart.price },
        { timestamp: ch.baseEnd.timestamp, value: ch.baseEnd.price },
        { timestamp: ch.parallelStart.timestamp, value: ch.parallelStart.price },
      ],
      color: wave.direction === "bullish" ? "#8b5cf6" : "#f43f5e",
      lineStyle: "dashed",
      visible: true,
      label: ch.label,
      timeframe: targetTimeframe,
    });
    if (saved) setSelectedDrawingId(saved);
    if (!silent) {
      addToast({
        title: saved
          ? tx("تم حفظ قناة إليوت للرسم", "Elliott Channel Saved")
          : tx("القناة محفوظة مسبقاً", "Channel already saved"),
        description: ch.label,
        type: saved ? "success" : "info",
        duration: 2400,
      });
    }
    return Boolean(saved);
  };

  const promoteFibToDrawing = (levels: AIFibLevel[], silent = false) => {
    if (!levels.length) return false;
    const sorted = [...levels].sort((a, b) => a.ratio - b.ratio);
    const p0 = sorted[0];
    const p1 = sorted[sorted.length - 1];
    const id = `draw-fib-${Date.now()}`;
    const saved = saveAiDrawing({
      id,
      tool: "fib-retracement",
      points: [
        { timestamp: p0.fromTime, value: p0.price },
        { timestamp: p1.toTime, value: p1.price },
      ],
      color: "#f59e0b",
      visible: true,
      label: "AI Fib Retracement",
      timeframe: targetTimeframe,
    });
    if (saved) setSelectedDrawingId(saved);
    if (!silent) {
      addToast({
        title: saved
          ? tx("تم حفظ مستويات فيبوناتشي", "Fibonacci Saved as Drawing")
          : tx("فيبوناتشي محفوظ مسبقاً", "Fib already saved"),
        type: saved ? "success" : "info",
        duration: 2400,
      });
    }
    return Boolean(saved);
  };

  const promotePatternToDrawing = (pat: AIChartPattern, silent = false) => {
    const id = `draw-pat-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const isHS =
      (pat.name === "Head & Shoulders" || pat.name === "Inverse Head & Shoulders") &&
      (pat.points?.length ?? 0) >= 5;
    let saved: string | null = null;
    if (isHS && pat.points) {
      saved = saveAiDrawing({
        id,
        tool: "head-shoulders",
        points: pat.points.slice(0, 7).map((pt) => ({ timestamp: pt.timestamp, value: pt.price })),
        color: pat.bias === "bearish" ? "#ef4444" : "#22c55e",
        visible: true,
        label: pat.name,
        timeframe: targetTimeframe,
      });
    } else if (pat.points && pat.points.length >= 2) {
      saved = saveAiDrawing({
        id,
        tool: "polyline",
        points: pat.points.map((pt) => ({ timestamp: pt.timestamp, value: pt.price })),
        color: pat.bias === "bearish" ? "#ef4444" : pat.bias === "bullish" ? "#22c55e" : "#f59e0b",
        visible: true,
        label: pat.name,
        timeframe: targetTimeframe,
      });
    } else if (pat.upperTrendline || pat.necklineLine) {
      const seg = pat.upperTrendline ?? pat.necklineLine!;
      saved = saveAiDrawing({
        id,
        tool: "trendline",
        points: [
          { timestamp: seg[0].timestamp, value: seg[0].price },
          { timestamp: seg[1].timestamp, value: seg[1].price },
        ],
        color: pat.bias === "bearish" ? "#ef4444" : "#22c55e",
        visible: true,
        label: pat.name,
        timeframe: targetTimeframe,
      });
    } else {
      return false;
    }
    if (saved) setSelectedDrawingId(saved);
    if (!silent) {
      addToast({
        title: saved
          ? tx("تم حفظ النموذج للرسم", "Pattern Saved as Drawing")
          : tx("النموذج محفوظ مسبقاً", "Pattern already saved"),
        description: locale === "ar" ? pat.nameAr : pat.name,
        type: saved ? "success" : "info",
        duration: 2400,
      });
    }
    return Boolean(saved);
  };

  const promoteWyckoffToDrawing = (wy: AIWyckoffAnalysis, silent = false) => {
    const id = `draw-wy-${Date.now()}`;
    const savedRect = saveAiDrawing({
      id,
      tool: "rectangle",
      points: [
        { timestamp: wy.timeStart, value: wy.rangeHigh },
        { timestamp: wy.timeEnd, value: wy.rangeLow },
      ],
      color: wy.direction === "bullish" ? "#10b981" : "#f43f5e",
      visible: true,
      label: `Wyckoff ${wy.schematic} (Phase ${wy.phase})`,
      timeframe: targetTimeframe,
    });
    const savedCreek = saveAiDrawing({
      id: `${id}-creek`,
      tool: "horizontal-line",
      points: [{ timestamp: wy.timeStart, value: wy.creekOrIce }],
      color: "#f59e0b",
      lineStyle: "dashed",
      visible: true,
      label: wy.direction === "bullish" ? "Creek" : "Ice",
      timeframe: targetTimeframe,
    });
    if (savedRect) setSelectedDrawingId(savedRect);
    if (!silent) {
      addToast({
        title: savedRect || savedCreek
          ? tx("تم حفظ نطاق وايكوف", "Wyckoff Range Saved")
          : tx("النطاق محفوظ مسبقاً", "Wyckoff already saved"),
        type: savedRect || savedCreek ? "success" : "info",
        duration: 2400,
      });
    }
    return Boolean(savedRect || savedCreek);
  };

  const promoteLiquidityToDrawing = (liq: AILiquidityAnalysis, silent = false) => {
    let firstId: string | null = null;
    let added = 0;
    liq.equalLevels.slice(0, 4).forEach((eq, idx) => {
      const id = `draw-liq-${Date.now()}-${idx}`;
      const saved = saveAiDrawing({
        id,
        tool: "horizontal-line",
        points: [{ timestamp: eq.timeStart, value: eq.price }],
        color: "#f59e0b",
        lineStyle: "dashed",
        visible: true,
        label: `${eq.kind} ${fmt(eq.price)}`,
        timeframe: targetTimeframe,
      });
      if (saved) {
        added++;
        if (!firstId) firstId = saved;
      }
    });
    const eqSaved = saveAiDrawing({
      id: `draw-liq-eq50-${Date.now()}`,
      tool: "horizontal-line",
      points: [{ timestamp: liq.equilibrium.timeStart, value: liq.equilibrium.eq50 }],
      color: "#06b6d4",
      lineStyle: "dotted",
      visible: true,
      label: "EQ 50%",
      timeframe: targetTimeframe,
    });
    if (eqSaved) {
      added++;
      if (!firstId) firstId = eqSaved;
    }
    if (firstId) setSelectedDrawingId(firstId);
    if (!silent) {
      addToast({
        title: added > 0
          ? tx("تم حفظ مستويات السيولة", "Liquidity Levels Saved")
          : tx("مستويات السيولة محفوظة مسبقاً", "Liquidity levels already saved"),
        type: added > 0 ? "success" : "info",
        duration: 2400,
      });
    }
    return added > 0;
  };

  const promoteDivergenceToDrawing = (div: AIDivergenceSignal, silent = false) => {
    const id = `draw-div-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
    const saved = saveAiDrawing({
      id,
      tool: "trendline",
      points: [
        { timestamp: div.p1.timestamp, value: div.p1.price },
        { timestamp: div.p2.timestamp, value: div.p2.price },
      ],
      color: div.direction === "bullish" ? "#22c55e" : "#ef4444",
      lineStyle: div.kind === "hidden" ? "dashed" : "solid",
      visible: true,
      label: `${div.kind === "hidden" ? "HID" : "REG"} ${div.indicator} Div`,
      timeframe: targetTimeframe,
    });
    if (saved) setSelectedDrawingId(saved);
    if (!silent) {
      addToast({
        title: saved
          ? tx("تم حفظ خط الدايفرجنس", "Divergence Line Saved")
          : tx("الخط محفوظ مسبقاً", "Divergence already saved"),
        type: saved ? "success" : "info",
        duration: 2400,
      });
    }
    return Boolean(saved);
  };

  const promoteVolumeProfileToDrawing = (vp: AIVolumeProfileAnalysis, silent = false) => {
    const levels: Array<{ price: number; label: string; color: string }> = [
      { price: vp.poc, label: "POC", color: "#ec4899" },
      { price: vp.vah, label: "VAH", color: "#3b82f6" },
      { price: vp.val, label: "VAL", color: "#3b82f6" },
    ];
    let firstId: string | null = null;
    let added = 0;
    levels.forEach((lv, idx) => {
      const id = `draw-vp-${Date.now()}-${idx}`;
      const saved = saveAiDrawing({
        id,
        tool: "horizontal-line",
        points: [{ timestamp: vp.timeStart, value: lv.price }],
        color: lv.color,
        lineStyle: lv.label === "POC" ? "solid" : "dashed",
        visible: true,
        label: `${lv.label} ${fmt(lv.price)}`,
        timeframe: targetTimeframe,
      });
      if (saved) {
        added++;
        if (!firstId) firstId = saved;
      }
    });
    if (firstId) setSelectedDrawingId(firstId);
    if (!silent) {
      addToast({
        title: added > 0
          ? tx("تم حفظ مستويات بروفايل الحجم", "Volume Profile Levels Saved")
          : tx("المستويات محفوظة مسبقاً", "VP levels already saved"),
        type: added > 0 ? "success" : "info",
        duration: 2400,
      });
    }
    return added > 0;
  };

  const promoteGannToDrawing = (gc: AIGannCyclesAnalysis, silent = false) => {
    const id = `draw-gann-${Date.now()}`;
    let added = 0;
    const savedCycle = saveAiDrawing({
      id,
      tool: "fib-time",
      points: [
        { timestamp: gc.anchorTime, value: gc.anchorPrice },
        { timestamp: gc.nextCycleTurnTime, value: gc.anchorPrice },
      ],
      color: "#a855f7",
      visible: true,
      label: `Cycle ${gc.dominantCycleBars}b`,
      timeframe: targetTimeframe,
    });
    if (savedCycle) added++;
    gc.squareOf9Levels.slice(0, 2).forEach((sq, idx) => {
      const savedSq = saveAiDrawing({
        id: `${id}-sq-${idx}`,
        tool: "horizontal-line",
        points: [{ timestamp: gc.anchorTime, value: sq.price }],
        color: sq.kind === "support" ? "#22c55e" : "#ef4444",
        lineStyle: "dotted",
        visible: true,
        label: `Sq9 ${sq.label}`,
        timeframe: targetTimeframe,
      });
      if (savedSq) added++;
    });
    if (savedCycle) setSelectedDrawingId(savedCycle);
    if (!silent) {
      addToast({
        title: added > 0
          ? tx("تم حفظ دورات جان للرسم", "Gann Cycles Saved")
          : tx("الدورات محفوظة مسبقاً", "Gann levels already saved"),
        type: added > 0 ? "success" : "info",
        duration: 2400,
      });
    }
    return added > 0;
  };

  const promoteBreakToDrawing = (brk: AIStructureBreak, silent = false) => {
    const id = `draw-brk-${Date.now()}`;
    const saved = saveAiDrawing({
      id,
      tool: "trendline",
      points: [
        { timestamp: brk.fromTime, value: brk.price },
        { timestamp: brk.toTime, value: brk.price },
      ],
      color: brk.direction === "bullish" ? "#22c55e" : "#ef4444",
      lineStyle: brk.kind === "CHoCH" ? "dashed" : "solid",
      visible: true,
      label: `${brk.kind} ${fmt(brk.price)}`,
      timeframe: targetTimeframe,
    });
    if (saved) setSelectedDrawingId(saved);
    if (!silent) {
      addToast({
        title: saved
          ? tx("تم حفظ كسر الهيكل للرسم", "Structure Break Saved")
          : tx("كسر الهيكل محفوظ مسبقاً", "Break already saved"),
        description: brk.kind,
        type: saved ? "success" : "info",
        duration: 2200,
      });
    }
    return Boolean(saved);
  };

  const handleAutoDraw = () => {
    const latestDrawings = useDrawingStore.getState().drawings;
    const payloads = buildAutoDrawingsFromAI(aiAnalysis, scopedZones, latestDrawings, targetSymbol);
    if (payloads.length === 0) {
      addToast({
        title: tx("الرسومات موجودة بالفعل على الشارت", "Already on chart"),
        description: tx("لم تكن هناك مستويات جديدة لإضافتها.", "No new drawings were needed."),
        type: "info",
        duration: 2400,
      });
      return;
    }
    const stamp = Date.now();
    let firstId: string | null = null;
    payloads.forEach((p, idx) => {
      const id = `draw-auto-${stamp}-${idx}`;
      addDrawing({ ...p, id });
      if (!firstId) firstId = id;
    });
    if (firstId) setSelectedDrawingId(firstId);
    addToast({
      title: tx(
        `تمت إضافة ${payloads.length} رسم تلقائياً`,
        `Auto-drew ${payloads.length} drawing${payloads.length === 1 ? "" : "s"}`
      ),
      description: tx(
        "يمكنك تحديدها وسحبها وتعديلها كرسومات عادية.",
        "Selectable, draggable, and editable via standard drawing tools."
      ),
      type: "success",
      duration: 2800,
    });
  };

  const promoteAllActiveOverlays = () => {
    if (!aiAnalysis) return;
    let added = 0;
    let skipped = 0;
    const track = (ok: boolean) => {
      if (ok) added++;
      else skipped++;
    };
    if (aiLayerVisibility.waves && aiAnalysis.primaryWave) {
      track(promoteWaveToDrawing(aiAnalysis.primaryWave, true));
      if (aiAnalysis.primaryWave.channel) {
        track(promoteWaveChannelToDrawing(aiAnalysis.primaryWave, true));
      }
    }
    if (aiLayerVisibility.harmonics && aiAnalysis.primaryHarmonic) {
      track(promoteHarmonicToDrawing(aiAnalysis.primaryHarmonic, true));
    }
    if (aiLayerVisibility.zones && scopedZones.length > 0) {
      scopedZones.forEach((z, idx) => track(promoteZoneToDrawing(z, idx, true)));
    }
    if (aiLayerVisibility.fib && aiAnalysis.fibLevels.length > 0) {
      track(promoteFibToDrawing(aiAnalysis.fibLevels, true));
    }
    if (aiLayerVisibility.patterns && aiAnalysis.chartPatterns?.length) {
      aiAnalysis.chartPatterns.slice(0, 3).forEach((p) => track(promotePatternToDrawing(p, true)));
    }
    if (aiLayerVisibility.wyckoff && aiAnalysis.wyckoff) {
      track(promoteWyckoffToDrawing(aiAnalysis.wyckoff, true));
    }
    if (aiLayerVisibility.liquidity && aiAnalysis.liquidity) {
      track(promoteLiquidityToDrawing(aiAnalysis.liquidity, true));
    }
    if (aiLayerVisibility.divergences && aiAnalysis.divergences?.length) {
      aiAnalysis.divergences.slice(0, 2).forEach((d) => track(promoteDivergenceToDrawing(d, true)));
    }
    if (aiLayerVisibility.volumeProfile && aiAnalysis.volumeProfile) {
      track(promoteVolumeProfileToDrawing(aiAnalysis.volumeProfile, true));
    }
    if (aiLayerVisibility.cycles && aiAnalysis.gannCycles) {
      track(promoteGannToDrawing(aiAnalysis.gannCycles, true));
    }
    if (aiLayerVisibility.setup && aiAnalysis.tradeSetup) {
      track(promoteSetupToDrawing(aiAnalysis.tradeSetup, true));
    }
    if (added > 0) {
      addToast({
        title: tx(
          `تم حفظ ${added} عنصر كرسومات قابلة للتعديل`,
          `Saved ${added} AI levels as editable drawings`
        ),
        description:
          skipped > 0
            ? tx(`تم تخطي ${skipped} مكرر`, `Skipped ${skipped} duplicate${skipped === 1 ? "" : "s"}`)
            : undefined,
        type: "success",
        duration: 2800,
      });
    } else if (skipped > 0) {
      addToast({
        title: tx("جميع المستويات محفوظة مسبقاً", "All active AI levels are already saved"),
        type: "info",
        duration: 2500,
      });
    }
  };

  const handlePaperTrade = (setup: AITradeSetup) => {
    const riskUsd = Math.max(50, (paperAccount?.balance ?? 10000) * 0.01);
    const slDist = Math.max(1e-6, Math.abs(setup.entry - setup.stopLoss));
    const qty = Number(Math.max(0.001, riskUsd / slDist).toFixed(4));
    const invNote = aiAnalysis?.invalidationPrice ? ` | Inv ${fmt(aiAnalysis.invalidationPrice)}` : "";
    placePaperOrder({
      symbol: targetSymbol,
      side: setup.direction === "long" ? "buy" : "sell",
      orderType: "market",
      qty,
      marketPrice: livePrice > 0 ? livePrice : setup.entry,
      sl: setup.stopLoss,
      tp: setup.tp1,
      setupTag: `AI ${activeSchool.toUpperCase()}`,
      note: `[AI ${activeSchool.toUpperCase()}] ${setup.direction.toUpperCase()} R:R 1:${setup.riskReward}${invNote}`,
    });
    setPaperTerminalOpen(true);
    addToast({
      title: tx("تم إرسال صفقة التداول الورقي", "Paper Order Placed"),
      description: `${setup.direction.toUpperCase()} ${qty} ${targetSymbol} @ ${fmt(livePrice || setup.entry)}`,
      type: "success",
      duration: 3000,
    });
  };

  const triggerAlert = (price: number, label: string, dir?: "above" | "below") => {
    const cond = dir
      ? dir === "above"
        ? "priceAbove"
        : "priceBelow"
      : livePrice && price >= livePrice
        ? "priceAbove"
        : "priceBelow";
    addAlert({
      symbol: targetSymbol,
      condition: cond,
      value: roundAIPrice(price, targetSymbol),
      active: true,
      customMessage: label,
      timeframe: targetTimeframe,
    });
    addToast({
      title: tx("تم إنشاء تنبيه سعري", "Alert Created"),
      description: `${targetSymbol} @ ${fmt(price)} (${label})`,
      type: "success",
      duration: 2500,
    });
  };

  const handleAlertBundle = (setup: AITradeSetup) => {
    const entryDir = livePrice && setup.entry < livePrice ? "below" : "above";
    const slDir = setup.direction === "long" ? "below" : "above";
    const tpDir = setup.direction === "long" ? "above" : "below";
    const levels: Array<{ price: number; label: string; dir: "above" | "below" }> = [
      { price: setup.entry, label: tx("نقطة الدخول", "Entry"), dir: entryDir },
      { price: setup.stopLoss, label: tx("وقف الخسارة", "Stop Loss"), dir: slDir },
      { price: setup.tp1, label: "TP1", dir: tpDir },
    ];
    for (const lvl of levels) {
      addAlert({
        symbol: targetSymbol,
        condition: lvl.dir === "above" ? "priceAbove" : "priceBelow",
        value: roundAIPrice(lvl.price, targetSymbol),
        active: true,
        customMessage: lvl.label,
        timeframe: targetTimeframe,
      });
    }
    addToast({
      title: tx("تم إنشاء حزمة التنبيهات (3 مستويات)", "Alert Bundle Armed (Entry / SL / TP1)"),
      description: `${targetSymbol} @ ${fmt(setup.entry)} / ${fmt(setup.stopLoss)} / ${fmt(setup.tp1)}`,
      type: "success",
      duration: 3000,
    });
  };

  const runMtfScan = async () => {
    if (mtfLoading) return;
    setMtfLoading(true);
    try {
      const results = await computeMtfConfluence(targetSymbol, async (sym, tf, lim) => {
        const { klines } = await fetchUnifiedKlines(sym, tf, lim);
        return klines.map((k) => ({
          timestamp: k.openTime,
          open: k.open,
          high: k.high,
          low: k.low,
          close: k.close,
          volume: k.volume,
        }));
      });
      setLocalMtf(results);
    } catch {
      // ignore
    } finally {
      setMtfLoading(false);
    }
  };

  const activeMtf =
    localMtf.length > 0
      ? localMtf
      : externalMtfSignals && externalMtfSignals.length > 0
        ? externalMtfSignals
        : (aiAnalysis?.mtfSignals ?? []);

  const askQuestion = async (q: string) => {
    const clean = q.trim();
    if (!clean) return;
    const localAns = answerLocalQuestion(clean, aiAnalysis, bars, locale);
    setQaReply(localAns);
    setQaInput("");

    const priorTurns = qaHistory.slice(-6);
    setQaHistory((prev) => [...prev.slice(-6), { role: "user", content: clean }]);

    const supabase = getSupabaseClient();
    if (!supabase) return;
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;
      if (!token) return;
      setQaLoading(true);
      const sourceBars = (bars.length > 0 ? bars : snapBars ?? []).slice(-60);
      const payloadBody = JSON.stringify({
        symbol: targetSymbol,
        timeframe: targetTimeframe,
        school: activeSchool,
        selected_schools: activeSchools,
        locale,
        question: clean,
        candles: sourceBars,
        structural_context: aiAnalysis ?? undefined,
        history: priorTurns,
      });
      const headers = {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      };

      // Try SSE token streaming first for instant response rendering
      const streamResp = await fetch(`${getApiBaseUrl()}/api/v1/ai/copilot/stream`, {
        method: "POST",
        headers,
        body: payloadBody,
      });

      if (streamResp.ok && streamResp.body) {
        const reader = streamResp.body.getReader();
        const decoder = new TextDecoder();
        let sseBuf = "";
        let streamedText = "";
        let curEvent = "message";

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          sseBuf += decoder.decode(value, { stream: true });
          const lines = sseBuf.split(/\r?\n/);
          sseBuf = lines.pop() ?? "";
          for (const rawLine of lines) {
            const line = rawLine.trim();
            if (!line) {
              curEvent = "message";
              continue;
            }
            if (line.startsWith("event:")) {
              curEvent = line.slice(6).trim();
            } else if (line.startsWith("data:")) {
              try {
                const evtData = JSON.parse(line.slice(5).trim());
                if (curEvent === "delta" && typeof evtData.text === "string") {
                  streamedText += evtData.text;
                  setQaReply(streamedText);
                } else if (curEvent === "done") {
                  const finalTxt = (evtData.answer || (locale === "ar" ? evtData.answer_ar : evtData.answer_en) || streamedText).trim();
                  if (finalTxt) {
                    setQaReply(finalTxt);
                    setQaHistory((prev) => [...prev.slice(-7), { role: "assistant", content: finalTxt }]);
                  }
                }
              } catch {
                // ignore malformed chunk frame
              }
            }
          }
        }
        if (streamedText.trim()) return;
      }

      const resp = await fetch(`${getApiBaseUrl()}/api/v1/ai/copilot`, {
        method: "POST",
        headers,
        body: payloadBody,
      });
      if (resp.ok) {
        const json = await resp.json();
        const cloudText = locale === "ar" ? json.answer_ar || json.answer_en : json.answer_en || json.answer_ar;
        if (typeof cloudText === "string" && cloudText.trim()) {
          const finalTxt = cloudText.trim();
          setQaReply(finalTxt);
          setQaHistory((prev) => [...prev.slice(-7), { role: "assistant", content: finalTxt }]);
        }
      }
    } catch {
      // Keep instant local fallback
    } finally {
      setQaLoading(false);
    }
  };

  const allowedLayerKeys = getAllowedLayerKeysForSchools(activeSchools);
  const visibleLayerMeta = LAYER_META.filter((l) => {
    if (isAllSchools) {
      return ["waves", "harmonics", "patterns", "liquidity", "divergences", "zones", "fib", "structure", "setup", "invalidation"].includes(l.key);
    }
    if (activeSchools.length === 1 && activeSchools[0] === "fibonacci" && l.key === "zones") {
      return scopedZones.length > 0;
    }
    return allowedLayerKeys.has(l.key);
  });

  const qaChips =
    activeSchools.length > 1
      ? [
          tx("ما إجماع المدارس والتضارب؟", "Consensus & conflicts?"),
          tx("أين الإلغاء؟", "Where is invalidation?"),
          ...(allowWaves ? [tx("ما هدف الموجة؟", "Next wave target?")] : []),
          ...(allowHarmonics ? [tx("ما منطقة الانعكاس PRZ؟", "Where is the PRZ?")] : []),
          tx("أفضل دخول R:R؟", "Best R:R setup?"),
        ]
      : activeSchool === "elliott"
      ? [
          tx("أين الإلغاء؟", "Where is invalidation?"),
          tx("ما هدف الموجة؟", "Next wave target?"),
          tx("السيناريو البديل؟", "Alternate count?"),
          tx("أفضل دخول R:R؟", "Best R:R setup?"),
        ]
      : activeSchool === "harmonic"
        ? [
            tx("ما منطقة الانعكاس PRZ؟", "Where is the PRZ?"),
            tx("أهداف TP1 وTP2؟", "Harmonic targets?"),
            tx("أين الإلغاء؟", "Where is invalidation?"),
            tx("أفضل دخول R:R؟", "Best R:R setup?"),
          ]
        : activeSchool === "wyckoff"
          ? [
              tx("مرحلة وايكوف والأحداث؟", "Wyckoff phase & Spring/UTAD?"),
              tx("أين الإلغاء؟", "Where is invalidation?"),
              tx("أفضل دخول R:R؟", "Best R:R setup?"),
            ]
          : activeSchool === "patterns"
            ? [
                tx("ما النماذج والأهداف؟", "Active patterns & targets?"),
                tx("أين الإلغاء؟", "Where is invalidation?"),
                tx("أفضل دخول R:R؟", "Best R:R setup?"),
              ]
            : activeSchool === "price_action"
              ? [
                  tx("مناطق العرض والطلب QML؟", "Supply/Demand & QML?"),
                  tx("أين الإلغاء؟", "Where is invalidation?"),
                  tx("أفضل دخول R:R؟", "Best R:R setup?"),
                ]
              : activeSchool === "liquidity"
                ? [
                    tx("مناطق EQH/EQL والسحب؟", "EQH/EQL & sweeps?"),
                    tx("مناطق IFVG والتوازن؟", "IFVG & 50% equilibrium?"),
                    tx("أفضل دخول R:R؟", "Best R:R setup?"),
                  ]
                : activeSchool === "divergence"
                  ? [
                      tx("إشارات الدايفرجنس؟", "Active divergences?"),
                      tx("أين الإلغاء؟", "Where is invalidation?"),
                      tx("أفضل دخول R:R؟", "Best R:R setup?"),
                    ]
                  : activeSchool === "volume_profile"
                    ? [
                        tx("أين POC وVAH/VAL؟", "Where are POC & VAH/VAL?"),
                        tx("مستوى VWAP وnPOC؟", "VWAP & nPOC levels?"),
                        tx("أفضل دخول R:R؟", "Best R:R setup?"),
                      ]
                    : activeSchool === "regime"
                      ? [
                          tx("ما نظام السوق الموصى به؟", "Market regime & recommendation?"),
                          tx("أفضل دخول R:R؟", "Best R:R setup?"),
                        ]
                      : activeSchool === "gann_cycles"
                        ? [
                            tx("طول الدورة ومربع التسعة؟", "Cycle length & Square of 9?"),
                            tx("أين الإلغاء؟", "Where is invalidation?"),
                            tx("أفضل دخول R:R؟", "Best R:R setup?"),
                          ]
                        : activeSchool === "ict"
        ? [
            tx("مناطق FVG وOTE؟", "Active FVG & OTE?"),
            tx("أحدث BOS/CHoCH؟", "Latest BOS / CHoCH?"),
            tx("أين الإلغاء؟", "Where is invalidation?"),
            tx("أفضل دخول R:R؟", "Best R:R setup?"),
          ]
        : activeSchool === "smc"
          ? [
              tx("كتل الأوامر OB؟", "Fresh Order Blocks?"),
              tx("أحدث BOS/CHoCH؟", "Latest BOS / CHoCH?"),
              tx("أين الإلغاء؟", "Where is invalidation?"),
              tx("أفضل دخول R:R؟", "Best R:R setup?"),
            ]
          : activeSchool === "fibonacci"
            ? [
                tx("مستويات الجيب الذهبي؟", "Golden Pocket levels?"),
                tx("أين الإلغاء؟", "Where is invalidation?"),
                tx("أفضل دخول R:R؟", "Best R:R setup?"),
              ]
            : activeSchool === "sr"
              ? [
                  tx("أهم الدعوم والمقاومات؟", "Key Support & Resistance?"),
                  tx("أين الإلغاء؟", "Where is invalidation?"),
                  tx("أفضل دخول R:R؟", "Best R:R setup?"),
                ]
              : [
                  tx("أين الإلغاء؟", "Where is invalidation?"),
                  tx("ما هدف الموجة؟", "Next wave target?"),
                  tx("السيناريو البديل؟", "Alternate count?"),
                  tx("أفضل دخول R:R؟", "Best R:R setup?"),
                ];

  const shellClasses = embedded
    ? "w-full rounded-2xl glass-surface flex flex-col overflow-hidden"
    : docked
      ? "fixed inset-x-2 bottom-14 max-h-[62dvh] rounded-2xl xl:rounded-none xl:border-y-0 xl:border-e-0 xl:border-s xl:static xl:inset-auto xl:max-h-none xl:h-full xl:[width:var(--ai-dock-w)] shrink-0 z-30 glass-panel flex flex-col overflow-hidden relative"
      : "fixed md:absolute top-14 md:top-3 end-3 bottom-14 md:bottom-auto md:max-h-[calc(100%-4.5rem)] w-[calc(100vw-1.5rem)] sm:w-[368px] z-30 rounded-2xl glass-floating flex flex-col overflow-hidden";

  return (
    <aside
      className={shellClasses}
      style={docked && !embedded ? ({ "--ai-dock-w": `${dockWidth}px` } as React.CSSProperties) : undefined}
      aria-label={tx("لوحة التحليل الذكي التفاعلية", "Interactive Chart AI Inspector")}
    >
      {docked && !embedded && (
        <button
          type="button"
          onMouseDown={startResize}
          className="hidden xl:flex absolute inset-y-0 start-0 w-1.5 cursor-col-resize items-center justify-center hover:bg-accent/30 text-muted/40 hover:text-accent z-40"
          aria-label={tx("تغيير عرض اللوحة", "Resize inspector panel")}
          title={tx("اسحب لتغيير العرض", "Drag to resize width")}
        >
          <GripVertical className="w-3 h-3" />
        </button>
      )}
      {/* Header */}
      <div className="px-3 py-2 border-b border-border flex items-center justify-between gap-2 bg-white/[0.025] shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: biasColor }} />
          <Waves className="w-3.5 h-3.5 text-accent shrink-0" />
          <span className="text-xs font-bold text-text truncate">
            {tx("محلل مِرصاد التفاعلي", "Chart AI Inspector")}
          </span>
          <span
            className="font-mono text-xs font-bold uppercase px-1.5 py-0.5 rounded bg-bg/70"
            style={{ color: biasColor }}
          >
            {aiAnalysis?.verdictStatus === "mixed" ? (
              <span className="text-amber-400" title={aiAnalysis.consensus?.counterTrendWarning?.[locale === "ar" ? "ar" : "en"] ?? undefined}>
                {tx("متباين", "MIXED")}
              </span>
            ) : (
              aiBias
            )}
            {aiAnalysis?.confidence ? ` · ${aiAnalysis.confidence}%` : ""}
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {!embedded && (
            <button
              type="button"
              onClick={() => {
                if (docked && typeof window !== "undefined" && window.innerWidth >= 1280) {
                  setAIBannerVisible(false);
                } else {
                  setCollapsed((v) => !v);
                }
              }}
              className="p-1 rounded text-muted hover:text-text hover:bg-surface"
              title={collapsed ? tx("توسيع", "Expand") : tx("تصغير", "Collapse")}
            >
              {collapsed ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              const removed = deleteAiPromotedDrawings(targetSymbol);
              setAIAnalysisPayload(null);
              setQaReply(null);
              if (removed.deletedIds.length > 0) {
                addToast({
                  title: tx(
                    `تم مسح التحليل و ${removed.deletedIds.length} رسومات ذكاء محفوظة`,
                    `Cleared AI analysis and ${removed.deletedIds.length} saved AI drawing${removed.deletedIds.length === 1 ? "" : "s"}`
                  ),
                  type: "info",
                  duration: 3000,
                });
              }
            }}
            className="p-1 rounded text-muted hover:text-rose-400 hover:bg-surface"
            title={tx("مسح التحليل والرسومات المحفوظة", "Clear AI overlays & saved AI drawings")}
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
          {!embedded && (
            <button
              type="button"
              onClick={() => setAIBannerVisible(false)}
              className="p-1 rounded text-muted hover:text-text hover:bg-surface"
              aria-label={tx("إغلاق اللوحة", "Hide inspector")}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {!collapsed && (
        <div className="flex-1 overflow-y-auto p-2.5 space-y-2.5 text-xs">
          {/* School Switcher + Scan / Cloud Enhance */}
          <div className="space-y-1.5">
            <div className="flex flex-wrap gap-1">
              {SCHOOL_OPTIONS.map((opt) => {
                const isAllChip = opt.id === "confluence";
                // All chip is active only in full mode; individual chips only in subset mode
                const active = isAllChip
                  ? isAllSchools
                  : !isAllSchools && activeSchools.includes(opt.id);
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      if (isAllChip) {
                        selectAllSchools();
                        onRunLocalScan?.([...SELECTABLE_SCHOOLS]);
                        return;
                      }
                      // All → [that school]; subset → toggle (never 0)
                      const next = nextSelectedSchools(activeSchools, opt.id);
                      setSelectedSchools(next);
                      onRunLocalScan?.(next);
                    }}
                    className={`px-2 py-0.5 rounded-md text-xs font-medium transition-colors ${
                      active
                        ? "glass-chip-active"
                        : "glass-chip"
                    }`}
                  >
                    {locale === "ar" ? opt.labelAr : opt.labelEn}
                    {isAllChip && !isAllSchools && (
                      <span className="ms-1 font-mono text-[10px] opacity-70">
                        {activeSchools.length}/{SELECTABLE_SCHOOLS.length}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {onChangeBarsLimit && (
              <div className="space-y-1.5 text-xs">
                <div className="flex items-center justify-between gap-1.5 flex-wrap">
                  <span className="text-muted shrink-0">{tx("نطاق الشموع", "AI Region")}:</span>
                  <div className="flex flex-wrap items-center gap-1" role="group" aria-label={tx("نطاق الشموع", "AI Region")}>
                    {([30, 60, 120, 200] as const).map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => {
                          onChangeRegionMode?.("bars");
                          onChangeBarsLimit(n);
                          onRunLocalScan?.(undefined, n);
                        }}
                        className={`px-2 py-0.5 rounded-md font-mono tabular-nums text-xs transition-colors ${
                          aiRegionMode === "bars" && aiBarsLimit === n
                            ? "glass-chip-active font-semibold"
                            : "glass-chip"
                        }`}
                      >
                        {n}
                      </button>
                    ))}
                    {onChangeRegionMode && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            onChangeRegionMode("visible");
                            onRunLocalScan?.();
                          }}
                          className={`px-2 py-0.5 rounded border text-xs transition-colors ${
                            aiRegionMode === "visible"
                              ? "border-accent bg-accent/15 text-accent font-semibold"
                              : "border-border/60 bg-surface-2/50 text-muted hover:text-text"
                          }`}
                        >
                          {tx("المرئي", "Visible")}
                        </button>
                        <button
                          type="button"
                          onClick={() => onChangeRegionMode("custom")}
                          className={`px-2 py-0.5 rounded border text-xs transition-colors ${
                            aiRegionMode === "custom"
                              ? "border-accent bg-accent/15 text-accent font-semibold"
                              : "border-border/60 bg-surface-2/50 text-muted hover:text-text"
                          }`}
                        >
                          {tx("مخصص", "Range")}
                        </button>
                      </>
                    )}
                  </div>
                </div>
                {aiRegionMode === "custom" && customBarRange && onChangeCustomBarRange && (
                  <div className="flex items-center gap-1.5 rounded-lg border border-border/70 bg-surface-2/40 px-2 py-1 text-[11px]">
                    <span className="text-muted shrink-0">{tx("من", "Start")}:</span>
                    <input
                      type="number"
                      min={0}
                      max={Math.max(0, totalAvailableBars - 20)}
                      value={customBarRange.startIdx}
                      onChange={(e) => {
                        const nextStart = Math.max(0, Math.min(Number(e.target.value) || 0, customBarRange.endIdx - 20));
                        onChangeCustomBarRange({ startIdx: nextStart, endIdx: customBarRange.endIdx });
                      }}
                      aria-label={tx("بداية نطاق الشموع", "Start bar index")}
                      className="w-14 h-6 px-1.5 rounded border border-border bg-surface font-mono text-text"
                    />
                    <span className="text-muted shrink-0">{tx("إلى", "End")}:</span>
                    <input
                      type="number"
                      min={20}
                      max={Math.max(20, totalAvailableBars)}
                      value={customBarRange.endIdx}
                      onChange={(e) => {
                        const nextEnd = Math.min(
                          Math.max(20, totalAvailableBars),
                          Math.max(customBarRange.startIdx + 20, Number(e.target.value) || totalAvailableBars)
                        );
                        onChangeCustomBarRange({ startIdx: customBarRange.startIdx, endIdx: nextEnd });
                      }}
                      aria-label={tx("نهاية نطاق الشموع", "End bar index")}
                      className="w-14 h-6 px-1.5 rounded border border-border bg-surface font-mono text-text"
                    />
                    <button
                      type="button"
                      onClick={() => onRunLocalScan?.()}
                      className="ms-auto px-2 py-0.5 rounded bg-accent text-white font-semibold"
                    >
                      {tx("تحليل", "Apply")}
                    </button>
                  </div>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-1.5">
              {onRunLocalScan && (
                <button
                  type="button"
                  onClick={() => onRunLocalScan()}
                  className="flex-1 min-w-fit whitespace-nowrap flex items-center justify-center gap-1 rounded-md border border-border bg-surface-2 hover:border-accent/60 px-2 py-1 text-xs font-medium text-text transition-colors"
                >
                  <RefreshCw className="w-3 h-3 shrink-0" />
                  <span>{tx("تحديث فوري", "Instant Rescan")}</span>
                </button>
              )}
              {onEnhanceCloud && (
                <button
                  type="button"
                  onClick={onEnhanceCloud}
                  disabled={aiAnalysisLoading}
                  className="flex-1 min-w-fit whitespace-nowrap flex items-center justify-center gap-1 rounded-md bg-accent/15 border border-accent/40 hover:bg-accent/25 px-2 py-1 text-xs font-semibold text-accent transition-colors disabled:opacity-50"
                >
                  <Sparkles className="w-3 h-3 shrink-0" />
                  <span>
                    {aiAnalysisLoading
                      ? tx("جاري التحليل...", "Enhancing...")
                      : tx("تعميق سحابي AI", "Cloud AI Thesis")}
                  </span>
                </button>
              )}
              {aiAnalysis && (
                <>
                  <button
                    type="button"
                    data-testid="ai-auto-draw-btn"
                    onClick={handleAutoDraw}
                    className="flex-1 min-w-fit whitespace-nowrap px-2 py-1 rounded-md border border-accent/40 bg-accent/15 hover:bg-accent/25 text-xs font-semibold text-accent flex items-center justify-center gap-1"
                    title={tx(
                      "رسم تلقائي للمستويات والمناطق وكسر الهيكل وخطوط الاتجاه والقنوات والدايفرجنس (بدون تكرار، مستقل عن تفعيل الطبقات)",
                      "Auto-draw key S/R levels, zones, BOS/CHoCH, trendlines, channels & divergences (deduplicated, ignores layer toggles)"
                    )}
                  >
                    <Layers className="w-3 h-3 shrink-0" />
                    <span>{tx("رسم المستويات", "Auto-Draw Levels")}</span>
                  </button>
                  <button
                    type="button"
                    onClick={promoteAllActiveOverlays}
                    className="flex-1 min-w-fit whitespace-nowrap px-2 py-1 rounded-md border border-border bg-surface-2 hover:border-accent/60 text-xs font-medium text-text flex items-center justify-center gap-1"
                    title={tx(
                      "حفظ جميع طبقات التحليل المفعّلة حالياً (الموجات، الهارمونيك، فيبوناتشي، المناطق، وايكوف، جان، وصفقة التداول) كرسومات قابلة للتعديل",
                      "Save all currently enabled AI overlay layers (waves, harmonics, fibs, zones, Wyckoff, Gann & setup) as editable chart drawings"
                    )}
                  >
                    <PencilRuler className="w-3 h-3 text-accent shrink-0" />
                    <span>{tx("حفظ كرسومات", "Save as Drawings")}</span>
                  </button>
                </>
              )}
            </div>
          </div>

            <div className="flex flex-wrap gap-1 pb-1 border-b border-border/50">
              {visibleLayerMeta.map((layer) => {
              const on = Boolean(aiLayerVisibility[layer.key]);
              return (
                <button
                  key={layer.key}
                  type="button"
                  onClick={() => setAILayerVisibility({ [layer.key]: !on })}
                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-xs border transition-colors ${
                    on
                      ? "border-accent/40 bg-accent/10 text-text"
                      : "border-border/50 bg-bg/40 text-muted line-through opacity-65"
                  }`}
                >
                  <span>{locale === "ar" ? layer.ar : layer.en}</span>
                </button>
              );
            })}
          </div>

          {/* Thesis Summary */}
          {summary && (
            <div className="rounded-lg bg-bg/50 border border-border/60 p-2.5 text-[13px] text-text/90 leading-relaxed space-y-1.5">
              <div>{summary}</div>
              {typeof aiAnalysis?.riskScore === "number" && (
                <div className="flex items-center justify-between pt-1 border-t border-border/40 text-xs">
                  <span className="inline-flex items-center gap-1 text-muted">
                    <ShieldAlert className="w-3.5 h-3.5 text-amber-500" />
                    {tx("درجة المخاطرة الهيكلية", "Structural Risk Score")}
                  </span>
                  <span className="font-mono font-semibold text-text">{aiAnalysis.riskScore}/100</span>
                </div>
              )}
            </div>
          )}

          {/* Bull vs Bear Scenarios */}
          {aiAnalysis?.bullScenario && aiAnalysis?.bearScenario && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div className="rounded-lg border border-up/35 bg-up/5 p-2 space-y-1 text-xs">
                <div className="flex items-center justify-between font-semibold text-up">
                  <span>{tx("السيناريو الصاعد", "Bull Case")}</span>
                  <span className="font-mono">{aiAnalysis.bullScenario.probability}%</span>
                </div>
                <p className="text-text/85 leading-snug">
                  {locale === "ar" ? aiAnalysis.bullScenario.conditionAr : aiAnalysis.bullScenario.conditionEn}
                </p>
              </div>
              <div className="rounded-lg border border-down/35 bg-down/5 p-2 space-y-1 text-xs">
                <div className="flex items-center justify-between font-semibold text-down">
                  <span>{tx("السيناريو الهابط", "Bear Case")}</span>
                  <span className="font-mono">{aiAnalysis.bearScenario.probability}%</span>
                </div>
                <p className="text-text/85 leading-snug">
                  {locale === "ar" ? aiAnalysis.bearScenario.conditionAr : aiAnalysis.bearScenario.conditionEn}
                </p>
              </div>
            </div>
          )}

          {/* Phase 3C: Multi-School Consensus Scorecard */}
          <ConsensusScorecardCard
            report={aiAnalysis?.consensus ?? null}
            bars={activeBarsForEngines}
            symbol={targetSymbol}
            timeframe={targetTimeframe}
            selectedSchools={activeSchools}
            onToggleSchool={(sc) => {
              const next = nextSelectedSchools(activeSchools, sc);
              setSelectedSchools(next);
              onRunLocalScan?.(next);
            }}
            locale={locale}
            tx={tx}
          />

          {/* Phase 3C: Review My Setup (A-F Trade Critique) */}
          <SetupReviewCard
            bars={activeBarsForEngines}
            symbol={targetSymbol}
            timeframe={targetTimeframe}
            drawings={drawings}
            paperOrders={paperOrders}
            aiSetup={aiAnalysis?.tradeSetup ?? null}
            mtfSignals={activeMtf}
            calendarEvents={calendarEvents}
            locale={locale}
            tx={tx}
          />

          {/* Elliott Wave Card */}
          {allowWaves && aiAnalysis?.primaryWave && (
            <ElliottWaveCard
              primary={aiAnalysis.primaryWave}
              alternate={aiAnalysis.alternateWave}
              showAlternate={aiShowAlternateWave}
              onToggleAlternate={setAIShowAlternateWave}
              onFocusWave={focusTimestamp}
              onPromoteWave={promoteWaveToDrawing}
              onPromoteChannel={promoteWaveChannelToDrawing}
              onAlertInvalidation={(px) => triggerAlert(px, "Elliott Invalidation")}
              symbol={targetSymbol}
              tx={tx}
              locale={locale}
            />
          )}

          {/* Harmonic Pattern Card */}
          {allowHarmonics && aiAnalysis?.primaryHarmonic && (
            <HarmonicPatternCard
              primary={aiAnalysis.primaryHarmonic}
              alternate={aiAnalysis.alternateHarmonic ?? null}
              showAlternate={aiShowAlternateHarmonic}
              onToggleAlternate={setAIShowAlternateHarmonic}
              onFocusPattern={focusTimestamp}
              onPromotePattern={promoteHarmonicToDrawing}
              onAlertPrice={(px, lbl) => triggerAlert(px, lbl)}
              symbol={targetSymbol}
              tx={tx}
              locale={locale}
            />
          )}

          {/* Actionable Trade Setup Card */}
          {aiAnalysis?.tradeSetup && (
            <div className="space-y-1.5">
              {aiAnalysis.verdictStatus === "mixed" && (
                <div className="rounded-md border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-[11px] text-amber-400">
                  {tx(
                    "تنبيه: إشارات المدارس متباينة — تعامل مع الصفقة بحذر وبحجم مركز مخفف.",
                    "Caution: Signals are MIXED — treat this setup as lower-conviction with reduced risk."
                  )}
                </div>
              )}
              <TradeSetupCard
                setup={aiAnalysis.tradeSetup}
                showOnChart={aiLayerVisibility.setup}
                onToggleChart={() => setAILayerVisibility({ setup: !aiLayerVisibility.setup })}
                onPromoteSetup={promoteSetupToDrawing}
                onSendPaperTrade={handlePaperTrade}
                onAlertPrice={(px, lbl, dir) => triggerAlert(px, lbl, dir)}
                onAlertBundle={handleAlertBundle}
                symbol={targetSymbol}
                tx={tx}
                locale={locale}
              />
            </div>
          )}

          {/* Phase 3B: Wyckoff Card */}
          {aiAnalysis?.wyckoff && (
            <div className="rounded-lg border border-border/70 bg-bg/40 p-2 space-y-1.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-text/90 uppercase">
                  Wyckoff · {aiAnalysis.wyckoff.schematic} (Phase {aiAnalysis.wyckoff.phase})
                </span>
                <div className="flex items-center gap-1.5">
                  <span className="font-mono text-accent font-semibold">
                    E/R {aiAnalysis.wyckoff.effortVsResultScore}%
                  </span>
                  <button
                    type="button"
                    onClick={() => promoteWyckoffToDrawing(aiAnalysis.wyckoff!)}
                    className="p-0.5 text-muted hover:text-accent"
                    title={tx("ترقية للرسم", "Promote to drawing")}
                    aria-label={tx("ترقية نطاق وايكوف", "Promote Wyckoff to drawing")}
                  >
                    <PencilRuler className="w-3 h-3" />
                  </button>
                </div>
              </div>
              <div className="flex flex-wrap gap-1">
                {aiAnalysis.wyckoff.events.map((ev) => (
                  <button
                    key={ev.id}
                    type="button"
                    onClick={() => focusTimestamp(ev.timestamp)}
                    className={`px-1.5 py-0.5 rounded border font-mono text-[11px] ${
                      ev.kind === "bullish"
                        ? "border-up/40 bg-up/10 text-up"
                        : ev.kind === "bearish"
                          ? "border-down/40 bg-down/10 text-down"
                          : "border-amber-500/40 bg-amber-500/10 text-amber-400"
                    }`}
                  >
                    {ev.code} @ {fmt(ev.price)}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Phase 3B: Price Action & S&D Card */}
          {aiAnalysis?.priceAction && (
            <div className="rounded-lg border border-border/70 bg-bg/40 p-2 space-y-1.5 text-xs">
              <div className="font-semibold text-text/90">
                {tx("البرايس أكشن والعرض والطلب", "Price Action & Supply/Demand")}
              </div>
              {aiAnalysis.priceAction.quasimodo && (
                <div className="rounded border border-pink-500/35 bg-pink-500/10 px-2 py-1 text-text/90">
                  {locale === "ar"
                    ? aiAnalysis.priceAction.quasimodo.summaryAr
                    : aiAnalysis.priceAction.quasimodo.summaryEn}
                </div>
              )}
              {(aiAnalysis.priceAction.breakouts.length > 0 || aiAnalysis.priceAction.clusters.length > 0) && (
                <div className="flex flex-wrap gap-1">
                  {aiAnalysis.priceAction.breakouts.map((b) => (
                    <span
                      key={b.id}
                      className={`px-1.5 py-0.5 rounded border font-mono text-[11px] ${
                        b.direction === "bullish"
                          ? "border-up/40 bg-up/10 text-up"
                          : "border-down/40 bg-down/10 text-down"
                      }`}
                    >
                      {b.kind}
                    </span>
                  ))}
                  {aiAnalysis.priceAction.clusters.map((cl) => (
                    <span
                      key={cl.id}
                      className="px-1.5 py-0.5 rounded border border-accent/40 bg-accent/10 text-accent text-[11px]"
                    >
                      {locale === "ar" ? cl.labelAr : cl.labelEn}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Phase 3B: Liquidity & Order Flow Card */}
          {aiAnalysis?.liquidity && (
            <div className="rounded-lg border border-border/70 bg-bg/40 p-2 space-y-1.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-text/90">
                  {tx("السيولة وتدفق الأوامر", "Liquidity & Order Flow")}
                </span>
                <div className="flex items-center gap-1">
                  <span className="font-mono uppercase px-1.5 py-0.5 rounded bg-surface-2 text-accent">
                    {aiAnalysis.liquidity.equilibrium.zone} · 50% {fmt(aiAnalysis.liquidity.equilibrium.eq50)}
                  </span>
                  <button
                    type="button"
                    onClick={() => promoteLiquidityToDrawing(aiAnalysis.liquidity!)}
                    className="p-0.5 text-muted hover:text-accent"
                    title={tx("ترقية للرسم", "Promote to drawing")}
                    aria-label={tx("ترقية مستويات السيولة", "Promote liquidity to drawing")}
                  >
                    <PencilRuler className="w-3 h-3" />
                  </button>
                </div>
              </div>
              <div className="flex flex-wrap gap-1">
                {aiAnalysis.liquidity.equalLevels.map((eq) => (
                  <span key={eq.id} className="px-1.5 py-0.5 rounded border border-amber-500/40 bg-amber-500/10 text-amber-400 font-mono text-[11px]">
                    {eq.kind} {fmt(eq.price)}
                  </span>
                ))}
                {aiAnalysis.liquidity.sweeps.map((sw) => (
                  <button
                    key={sw.id}
                    type="button"
                    onClick={() => focusTimestamp(sw.timestamp)}
                    className={`px-1.5 py-0.5 rounded border font-mono text-[11px] ${
                      sw.direction === "bullish"
                        ? "border-up/40 bg-up/10 text-up"
                        : "border-down/40 bg-down/10 text-down"
                    }`}
                  >
                    {sw.kind}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Phase 3B: Divergence Scanner Card */}
          {aiAnalysis?.divergences && aiAnalysis.divergences.length > 0 && (
            <div className="rounded-lg border border-border/70 bg-bg/40 p-2 space-y-1.5 text-xs">
              <div className="font-semibold text-text/90">
                {tx("ماسح الدايفرجنس", "Divergence Scanner")}
              </div>
              <div className="flex flex-wrap gap-1">
                {aiAnalysis.divergences.map((d) => (
                  <div key={d.id} className="inline-flex items-center gap-0.5">
                    <button
                      type="button"
                      onClick={() => focusTimestamp(d.p2.timestamp)}
                      className={`px-2 py-0.5 rounded-s border font-mono text-[11px] ${
                        d.direction === "bullish"
                          ? "border-up/40 bg-up/10 text-up"
                          : "border-down/40 bg-down/10 text-down"
                      }`}
                    >
                      {d.kind === "hidden" ? "HID" : "REG"} {d.direction.toUpperCase()} {d.indicator}
                    </button>
                    <button
                      type="button"
                      onClick={() => promoteDivergenceToDrawing(d)}
                      className="px-1 py-0.5 rounded-e border border-s-0 border-border bg-surface-2 text-muted hover:text-accent"
                      title={tx("ترقية للرسم", "Promote divergence to drawing")}
                    >
                      <PencilRuler className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Phase 3B: Volume Profile / AMT Card */}
          {aiAnalysis?.volumeProfile && (
            <div className="rounded-lg border border-border/70 bg-bg/40 p-2 space-y-1.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-text/90">
                  {tx("بروفايل الحجم / AMT", "Volume Profile & VWAP Bands")}
                </span>
                <button
                  type="button"
                  onClick={() => promoteVolumeProfileToDrawing(aiAnalysis.volumeProfile!)}
                  className="p-0.5 text-muted hover:text-accent"
                  title={tx("ترقية للرسم", "Promote POC/VAH/VAL to drawing")}
                  aria-label={tx("ترقية بروفايل الحجم", "Promote Volume Profile to drawing")}
                >
                  <PencilRuler className="w-3 h-3" />
                </button>
              </div>
              <div className="grid grid-cols-2 gap-1.5 font-mono text-[11px]">
                <div className="rounded bg-surface-2/60 px-2 py-1">POC: {fmt(aiAnalysis.volumeProfile.poc)}</div>
                <div className="rounded bg-surface-2/60 px-2 py-1">VWAP: {fmt(aiAnalysis.volumeProfile.vwap)}</div>
                <div className="rounded bg-surface-2/60 px-2 py-1">VAH: {fmt(aiAnalysis.volumeProfile.vah)}</div>
                <div className="rounded bg-surface-2/60 px-2 py-1">VAL: {fmt(aiAnalysis.volumeProfile.val)}</div>
                <div className="rounded bg-surface-2/60 px-2 py-1">+1σ: {fmt(aiAnalysis.volumeProfile.vwapUpper1)}</div>
                <div className="rounded bg-surface-2/60 px-2 py-1">-1σ: {fmt(aiAnalysis.volumeProfile.vwapLower1)}</div>
              </div>
              {aiAnalysis.volumeProfile.npocs.length > 0 && (
                <div className="text-[11px] font-mono text-pink-400">
                  nPOC: {aiAnalysis.volumeProfile.npocs.map((p) => fmt(p)).join(" · ")}
                </div>
              )}
            </div>
          )}

          {/* Phase 3B: Market Regime Card */}
          {aiAnalysis?.regime && (
            <div className="rounded-lg border border-border/70 bg-bg/40 p-2 space-y-1.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-text/90">
                  {locale === "ar" ? aiAnalysis.regime.labelAr : aiAnalysis.regime.labelEn}
                </span>
                <span className="font-mono text-[11px] text-muted">
                  ADX {aiAnalysis.regime.adx14} · ATR {aiAnalysis.regime.atrPercentile}%ile
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="text-muted">
                  {tx("المدرسة الموصى بها:", "Recommended:")}{" "}
                  <strong className="text-accent uppercase">{aiAnalysis.regime.recommendedSchool}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const rec = aiAnalysis.regime!.recommendedSchool;
                    setAISchool(rec);
                    onRunLocalScan?.(rec);
                  }}
                  className="px-2 py-0.5 rounded border border-accent/40 bg-accent/10 text-accent hover:bg-accent/20 font-medium"
                >
                  {tx("تطبيق", "Switch")}
                </button>
              </div>
            </div>
          )}

          {/* Phase 3B: Gann & Time Cycles Card */}
          {aiAnalysis?.gannCycles && (
            <div className="rounded-lg border border-border/70 bg-bg/40 p-2 space-y-1.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-text/90">
                  {tx("جان والدورات الزمنية", "Gann & Time Cycles")}
                </span>
                <div className="flex items-center gap-1.5">
                  <span className="font-mono text-accent">
                    {aiAnalysis.gannCycles.dominantCycleBars}b ({Math.round(aiAnalysis.gannCycles.cycleStrength * 100)}%)
                  </span>
                  <button
                    type="button"
                    onClick={() => promoteGannToDrawing(aiAnalysis.gannCycles!)}
                    className="p-0.5 text-muted hover:text-accent"
                    title={tx("ترقية للرسم", "Promote Gann cycles to drawing")}
                    aria-label={tx("ترقية دورات جان", "Promote Gann to drawing")}
                  >
                    <PencilRuler className="w-3 h-3" />
                  </button>
                </div>
              </div>
              <div className="flex flex-wrap gap-1 font-mono text-[11px]">
                {aiAnalysis.gannCycles.squareOf9Levels.slice(0, 4).map((sq) => (
                  <span
                    key={sq.label}
                    className={`px-1.5 py-0.5 rounded border ${
                      sq.kind === "support"
                        ? "border-up/40 bg-up/10 text-up"
                        : "border-down/40 bg-down/10 text-down"
                    }`}
                  >
                    {sq.label}: {fmt(sq.price)}
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Patterns & Candle Confirmations */}
          {((aiAnalysis?.chartPatterns?.length ?? 0) > 0 || (aiAnalysis?.candleConfirmations?.length ?? 0) > 0) && (
            <div className="rounded-lg border border-border/70 bg-bg/40 p-2 space-y-1.5 text-xs">
              <div className="font-semibold text-text/85">{tx("النماذج والشموع التأكيدية", "Patterns & Candle Confirmations")}</div>
              <div className="flex flex-wrap gap-1.5">
                {aiAnalysis?.chartPatterns?.map((pat) => (
                  <div key={pat.id} className="inline-flex items-center">
                    <span
                      className={`px-2 py-0.5 rounded-s border font-medium ${
                        pat.bias === "bullish"
                          ? "border-up/40 bg-up/10 text-up"
                          : pat.bias === "bearish"
                            ? "border-down/40 bg-down/10 text-down"
                            : "border-border bg-surface-2 text-muted"
                      }`}
                    >
                      {locale === "ar" ? pat.nameAr : pat.name} · {pat.confidence}%
                    </span>
                    <button
                      type="button"
                      onClick={() => promotePatternToDrawing(pat)}
                      className="px-1 py-0.5 rounded-e border border-s-0 border-border bg-surface-2 text-muted hover:text-accent"
                      title={tx("ترقية النموذج للرسم", "Promote pattern to drawing")}
                    >
                      <PencilRuler className="w-3 h-3" />
                    </button>
                  </div>
                ))}
                {aiAnalysis?.candleConfirmations?.map((c) => (
                  <span
                    key={c.patternKey}
                    className="px-2 py-0.5 rounded border border-accent/40 bg-accent/10 text-accent font-medium"
                  >
                    {locale === "ar" ? c.nameAr : c.nameEn}
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Multi-Timeframe Confluence Matrix */}
          <div className="rounded-lg border border-border/70 bg-bg/40 p-2 space-y-1.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1 font-semibold text-text/85">
                <Layers className="w-3.5 h-3.5 text-accent" />
                {tx("توافق الأطر الزمنية", "MTF Confluence")}
              </span>
              <button
                type="button"
                onClick={() => void runMtfScan()}
                disabled={mtfLoading}
                className="px-2 py-0.5 rounded border border-border bg-surface-2 hover:border-accent/60 text-xs text-muted hover:text-text disabled:opacity-50"
              >
                {mtfLoading ? tx("جاري الفحص…", "Scanning…") : activeMtf.length > 0 ? tx("تحديث", "Refresh") : tx("فحص 15m–1D", "Scan 15m–1D")}
              </button>
            </div>
            {activeMtf.length > 0 && (
              <div className="grid grid-cols-4 gap-1 text-center font-mono">
                {activeMtf.map((m) => (
                  <div key={m.timeframe} className="rounded-md glass-surface p-1">
                    <div className="font-bold text-text">{m.timeframe}</div>
                    <div className={m.bias === "bullish" ? "text-up" : m.bias === "bearish" ? "text-down" : "text-muted"}>
                      {m.bias === "bullish" ? "▲" : m.bias === "bearish" ? "▼" : "•"} {m.rsi14}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Interactive Zones List */}
          {scopedZones.length > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs font-semibold text-muted px-0.5">
                <span>{tx(`المناطق والسيولة (${scopedZones.length})`, `Detected Zones (${scopedZones.length})`)}</span>
                {livePrice > 0 && (
                  <span className="font-mono text-text/80">{tx("السعر:", "Px:")} {fmt(livePrice)}</span>
                )}
              </div>

              {scopedZones.map((z, idx) => {
                const zId = z.id || `z-${idx}`;
                const isSelected = selectedAIOverlayId === zId;
                const hidden = z.visible === false;
                const mid = (z.price_high + z.price_low) / 2;
                const distPct = livePrice > 0 ? ((mid - livePrice) / livePrice) * 100 : null;
                return (
                  <div
                    key={zId}
                    onClick={() => {
                      setSelectedAIOverlayId(zId);
                      focusTimestamp(z.time_start);
                    }}
                    className={`cursor-pointer rounded-lg border p-2 transition-colors space-y-1 ${
                      isSelected
                        ? "border-accent bg-accent/10"
                        : "border-border/70 bg-surface-2/50 hover:border-border"
                    } ${hidden ? "opacity-50" : ""}`}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className="w-2 h-2 rounded-sm shrink-0"
                          style={{ backgroundColor: z.color || "#7c3aed" }}
                        />
                        <span className="font-mono text-xs font-bold text-text shrink-0">
                          [{z.type}]
                        </span>
                        <span className="text-xs font-medium text-text truncate">{z.label}</span>
                      </div>
                      <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                        {z.status && (
                          <span
                            className={`text-xs px-1.5 rounded ${
                              z.status === "fresh"
                                ? "bg-up/15 text-up"
                                : "bg-surface text-muted"
                            }`}
                          >
                            {z.status === "fresh" ? tx("جديد", "Fresh") : tx("مُختبر", "Tested")}
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => toggleAIZoneVisibility(zId)}
                          className="p-0.5 text-muted hover:text-text"
                          title={hidden ? tx("إظهار", "Show") : tx("إخفاء", "Hide")}
                        >
                          {hidden ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => promoteZoneToDrawing(z, idx)}
                          className="p-0.5 text-muted hover:text-accent"
                          title={tx("تحويل لرسم قابل للتعديل", "Promote to drawing")}
                        >
                          <PencilRuler className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => triggerAlert(mid, z.label)}
                          className="p-0.5 text-muted hover:text-amber-400"
                          title={tx("إضافة تنبيه", "Create alert")}
                        >
                          <Bell className="w-3 h-3" />
                        </button>
                      </div>
                    </div>

                    <div className="flex items-center justify-between text-xs font-mono text-muted">
                      <span>
                        {fmt(z.price_low)} – {fmt(z.price_high)}
                      </span>
                      {distPct !== null && (
                        <span className={distPct >= 0 ? "text-up" : "text-down"}>
                          {distPct >= 0 ? "+" : ""}
                          {distPct.toFixed(2)}%
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Fibonacci Ladder Promote Strip */}
          {aiAnalysis && aiAnalysis.fibLevels.length > 0 && aiLayerVisibility.fib && (
            <div className="rounded-lg glass-surface p-2 flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-text/90">
                {tx("مستويات فيبوناتشي", "Fibonacci Retracement")} ({aiAnalysis.fibLevels.length})
              </span>
              <button
                type="button"
                onClick={() => promoteFibToDrawing(aiAnalysis.fibLevels)}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-border bg-surface-2 text-muted hover:text-accent"
              >
                <PencilRuler className="w-3 h-3" />
                <span>{tx("ترقية للرسم", "Promote Fib")}</span>
              </button>
            </div>
          )}

          {/* Structure Breaks (BOS / CHoCH) */}
          {allowBreaks && aiAnalysis && aiAnalysis.structureBreaks.length > 0 && (
            <div className="space-y-1">
              <div className="text-xs font-semibold text-muted px-0.5">
                {tx("تحولات الهيكل السعري", "Structure Shifts (BOS / CHoCH)")}
              </div>
              <div className="flex flex-wrap gap-1">
                {aiAnalysis.structureBreaks.map((brk) => (
                  <div key={brk.id} className="inline-flex items-center">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedAIOverlayId(brk.id);
                        focusTimestamp(brk.toTime);
                      }}
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-s border text-xs font-mono transition-colors ${
                        brk.direction === "bullish"
                          ? "border-up/30 bg-up/10 text-up"
                          : "border-down/30 bg-down/10 text-down"
                      }`}
                    >
                      <Crosshair className="w-2.5 h-2.5" />
                      <span>{brk.kind}</span>
                      <span>{fmt(brk.price)}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => promoteBreakToDrawing(brk)}
                      className="px-1 py-0.5 rounded-e border border-s-0 border-border bg-surface-2 text-muted hover:text-accent"
                      title={tx("ترقية للرسم", "Promote break to drawing")}
                    >
                      <PencilRuler className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Grounded Interactive Q&A */}
          <div className="rounded-xl glass-surface p-2.5 space-y-1.5">
            <div className="text-xs font-semibold text-muted flex items-center justify-between">
              <span>{tx("اسأل مساعد المحلل الذكي", "Ask Chart AI Copilot")}</span>
              {qaLoading && <span className="text-accent">{tx("تحليل سحابي…", "Cloud Copilot…")}</span>}
            </div>
            <div className="flex flex-wrap gap-1">
              {qaChips.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => void askQuestion(chip)}
                  className="px-2 py-0.5 rounded-md glass-chip text-xs text-text/90 transition-colors"
                >
                  {chip}
                </button>
              ))}
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void askQuestion(qaInput);
              }}
              className="flex items-center gap-1"
            >
              <input
                type="text"
                value={qaInput}
                onChange={(e) => setQaInput(e.target.value)}
                placeholder={tx("اسأل عن الأهداف، الإلغاء، المناطق...", "Ask about targets, invalidation, zones...")}
                className="flex-1 min-w-0 h-8 px-2.5 rounded-md glass-input text-xs outline-none"
              />
              <button
                type="submit"
                className="h-8 px-2.5 rounded bg-accent text-white hover:bg-accent/90 flex items-center justify-center"
                aria-label={tx("إرسال السؤال", "Ask question")}
              >
                <Send className="w-3.5 h-3.5 rtl:rotate-180" />
              </button>
            </form>
            {qaReply && (
              <div className="rounded-lg glass-surface-elevated border-accent/30 p-2.5 text-[13px] text-text leading-relaxed whitespace-pre-line">
                {qaReply}
              </div>
            )}
          </div>
        </div>
      )}
    </aside>
  );
}
