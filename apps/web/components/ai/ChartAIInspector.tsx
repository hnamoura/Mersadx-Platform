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
} from "lucide-react";
import { useChartStore } from "@/lib/store";
import { useLocale } from "@/lib/locale";
import { useToast } from "@/lib/toast";
import {
  answerLocalQuestion,
  type SimpleBar,
} from "@/lib/ai/structural-engine";
import type {
  AIElliottCount,
  AILayerVisibility,
  AISchool,
  AITradeSetup,
  AIZone,
} from "@/lib/ai/types";
import { ElliottWaveCard } from "./ElliottWaveCard";
import { TradeSetupCard } from "./TradeSetupCard";

const SCHOOL_OPTIONS: Array<{ id: AISchool; labelEn: string; labelAr: string }> = [
  { id: "confluence", labelEn: "All", labelAr: "الشامل" },
  { id: "elliott", labelEn: "Elliott", labelAr: "إليوت" },
  { id: "smc", labelEn: "SMC", labelAr: "SMC" },
  { id: "ict", labelEn: "ICT", labelAr: "ICT" },
  { id: "fibonacci", labelEn: "Fib", labelAr: "فيبوناتشي" },
  { id: "sr", labelEn: "S/R", labelAr: "دعم/مقاومة" },
];

const LAYER_META: Array<{ key: keyof AILayerVisibility; en: string; ar: string }> = [
  { key: "waves", en: "Waves", ar: "الموجات" },
  { key: "zones", en: "Zones", ar: "المناطق" },
  { key: "fib", en: "Fibs", ar: "فيبوناتشي" },
  { key: "structure", en: "BOS/CHoCH", ar: "الهيكل" },
  { key: "setup", en: "Setup", ar: "الصفقة" },
  { key: "invalidation", en: "Invalid.", ar: "الإلغاء" },
];

interface ChartAIInspectorProps {
  bars?: SimpleBar[];
  onRunLocalScan?: (schoolOverride?: AISchool) => void;
  onEnhanceCloud?: () => void;
  embedded?: boolean;
  docked?: boolean;
}

export function ChartAIInspector({
  bars = [],
  onRunLocalScan,
  onEnhanceCloud,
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
    toggleAIZoneVisibility,
    setAIAnalysisPayload,
    addDrawing,
    setSelectedDrawingId,
    addAlert,
    placePaperOrder,
    setPaperTerminalOpen,
    paperAccount,
    chartActionsRef,
  } = useChartStore();
  const { locale, tx } = useLocale();
  const { add: addToast } = useToast();

  const [collapsed, setCollapsed] = React.useState(false);
  const [qaInput, setQaInput] = React.useState("");
  const [qaReply, setQaReply] = React.useState<string | null>(null);

  const activeSchool = aiAnalysis?.school ?? aiSchool;
  const targetSymbol = aiAnalysis?.symbol || symbol;
  const targetTimeframe = aiAnalysis?.timeframe || timeframe;

  const allowWaves = activeSchool === "elliott" || activeSchool === "confluence" || activeSchool === "general";
  const allowBreaks = activeSchool === "ict" || activeSchool === "smc" || activeSchool === "confluence" || activeSchool === "general";
  const scopedZones = React.useMemo(() => {
    if (activeSchool === "elliott") return [];
    if (activeSchool === "ict") return aiZones.filter((z) => ["FVG", "OTE", "OB", "LIQ"].includes(z.type));
    if (activeSchool === "smc") return aiZones.filter((z) => ["OB", "SUPPLY", "DEMAND"].includes(z.type));
    if (activeSchool === "sr") return aiZones.filter((z) => z.type === "SR");
    if (activeSchool === "fibonacci") return aiZones.filter((z) => z.type === "OTE");
    return aiZones;
  }, [activeSchool, aiZones]);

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
  const fmt = (p: number) => (p >= 100 ? p.toFixed(2) : p.toFixed(4));

  const focusTimestamp = (ts: number) => {
    chartActionsRef.current?.scrollToTimestamp?.(ts);
  };

  const promoteZoneToDrawing = (z: AIZone, idx: number) => {
    const id = `draw-ai-${Date.now()}-${idx}`;
    addDrawing({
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
    setSelectedDrawingId(id);
    addToast({
      title: tx("تمت الترقية لرسم قابل للتعديل", "Promoted to Drawing"),
      description: z.label,
      type: "success",
      duration: 2500,
    });
  };

  const promoteWaveToDrawing = (wave: AIElliottCount) => {
    const id = `draw-ew-${Date.now()}`;
    const isImpulse = wave.pattern === "impulse" || wave.pattern === "forming_impulse";
    addDrawing({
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
    setSelectedDrawingId(id);
    addToast({
      title: tx("تم نسخ العد الموجي للرسم", "Wave Count Promoted to Drawing"),
      description: wave.activeWave,
      type: "success",
      duration: 2500,
    });
  };

  const promoteSetupToDrawing = (setup: AITradeSetup) => {
    const id = `draw-setup-${Date.now()}`;
    addDrawing({
      id,
      tool: "long-short",
      points: [
        { timestamp: setup.timeStart, value: setup.entry },
        { timestamp: setup.timeEnd, value: setup.stopLoss },
        { timestamp: setup.timeEnd, value: setup.tp1 },
      ],
      color: setup.direction === "long" ? "#22c55e" : "#ef4444",
      visible: true,
      label: `R:R 1:${setup.riskReward}`,
      timeframe: targetTimeframe,
    });
    setSelectedDrawingId(id);
    addToast({
      title: tx("تمت إضافة أداة الصفقة للرسم", "Trade Setup Promoted"),
      type: "success",
      duration: 2500,
    });
  };

  const handlePaperTrade = (setup: AITradeSetup) => {
    const riskUsd = Math.max(50, (paperAccount?.balance ?? 100000) * 0.01);
    const slDist = Math.max(1e-6, Math.abs(setup.entry - setup.stopLoss));
    const qty = Number(Math.max(0.001, riskUsd / slDist).toFixed(4));
    placePaperOrder({
      symbol: targetSymbol,
      side: setup.direction === "long" ? "buy" : "sell",
      orderType: "market",
      qty,
      marketPrice: livePrice > 0 ? livePrice : setup.entry,
      sl: setup.stopLoss,
      tp: setup.tp1,
      note: `AI ${activeSchool.toUpperCase()} 1:${setup.riskReward}`,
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
      value: Number(price.toFixed(price >= 100 ? 2 : 4)),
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

  const askQuestion = (q: string) => {
    if (!q.trim()) return;
    const ans = answerLocalQuestion(q, aiAnalysis, bars, locale);
    setQaReply(ans);
    setQaInput("");
  };

  const visibleLayerMeta = LAYER_META.filter((l) => {
    if (activeSchool === "confluence" || activeSchool === "general") return true;
    if (activeSchool === "elliott") return l.key === "waves" || l.key === "setup" || l.key === "invalidation";
    if (activeSchool === "ict") return l.key === "zones" || l.key === "fib" || l.key === "structure" || l.key === "setup" || l.key === "invalidation";
    if (activeSchool === "smc") return l.key === "zones" || l.key === "structure" || l.key === "setup" || l.key === "invalidation";
    if (activeSchool === "fibonacci") return l.key === "fib" || (scopedZones.length > 0 && l.key === "zones") || l.key === "setup" || l.key === "invalidation";
    if (activeSchool === "sr") return l.key === "zones" || l.key === "setup" || l.key === "invalidation";
    return true;
  });

  const qaChips =
    activeSchool === "elliott"
      ? [
          tx("أين الإلغاء؟", "Where is invalidation?"),
          tx("ما هدف الموجة؟", "Next wave target?"),
          tx("السيناريو البديل؟", "Alternate count?"),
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
    ? "w-full rounded-xl border border-border bg-surface/95 flex flex-col overflow-hidden"
    : docked
      ? "fixed inset-x-2 bottom-14 max-h-[62dvh] rounded-xl border border-border/90 xl:rounded-none xl:border-y-0 xl:border-e-0 xl:border-s xl:border-border xl:static xl:inset-auto xl:max-h-none xl:h-full xl:w-[320px] shrink-0 z-30 bg-surface/95 backdrop-blur-xl shadow-2xl xl:shadow-none flex flex-col overflow-hidden"
      : "fixed md:absolute top-14 md:top-3 end-3 bottom-14 md:bottom-auto md:max-h-[calc(100%-4.5rem)] w-[calc(100vw-1.5rem)] sm:w-[355px] z-30 rounded-xl border border-border/90 bg-surface/95 backdrop-blur-xl shadow-2xl flex flex-col overflow-hidden";

  return (
    <aside className={shellClasses} aria-label={tx("لوحة التحليل الذكي التفاعلية", "Interactive Chart AI Inspector")}>
      {/* Header */}
      <div className="px-3 py-2 border-b border-border/80 flex items-center justify-between gap-2 bg-surface-2/60 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: biasColor }} />
          <Waves className="w-3.5 h-3.5 text-accent shrink-0" />
          <span className="text-xs font-bold text-text truncate">
            {tx("محلل مِرصاد التفاعلي", "Chart AI Inspector")}
          </span>
          <span
            className="font-mono text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-bg/70"
            style={{ color: biasColor }}
          >
            {aiBias}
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
              setAIAnalysisPayload(null);
              setQaReply(null);
            }}
            className="p-1 rounded text-muted hover:text-rose-400 hover:bg-surface"
            title={tx("مسح التحليل", "Clear all AI overlays")}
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
                const active = aiSchool === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setAISchool(opt.id);
                      onRunLocalScan?.(opt.id);
                    }}
                    className={`px-2 py-0.5 rounded-md text-[10px] font-medium border transition-colors ${
                      active
                        ? "border-accent bg-accent text-white"
                        : "border-border/70 bg-surface-2/60 text-muted hover:text-text"
                    }`}
                  >
                    {locale === "ar" ? opt.labelAr : opt.labelEn}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-1.5">
              {onRunLocalScan && (
                <button
                  type="button"
                  onClick={() => onRunLocalScan()}
                  className="flex-1 flex items-center justify-center gap-1 rounded-md border border-border bg-surface-2 hover:border-accent/60 px-2 py-1 text-[10px] font-medium text-text transition-colors"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>{tx("تحديث فوري ($0)", "Instant Rescan")}</span>
                </button>
              )}
              {onEnhanceCloud && (
                <button
                  type="button"
                  onClick={onEnhanceCloud}
                  disabled={aiAnalysisLoading}
                  className="flex-1 flex items-center justify-center gap-1 rounded-md bg-accent/15 border border-accent/40 hover:bg-accent/25 px-2 py-1 text-[10px] font-semibold text-accent transition-colors disabled:opacity-50"
                >
                  <Sparkles className="w-3 h-3" />
                  <span>
                    {aiAnalysisLoading
                      ? tx("جاري التحليل...", "Enhancing...")
                      : tx("تعميق سحابي AI", "Cloud AI Thesis")}
                  </span>
                </button>
              )}
            </div>
          </div>

            <div className="flex flex-wrap gap-1 pb-1 border-b border-border/50">
              {visibleLayerMeta.map((layer) => {
              const on = aiLayerVisibility[layer.key];
              return (
                <button
                  key={layer.key}
                  type="button"
                  onClick={() => setAILayerVisibility({ [layer.key]: !on })}
                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] border transition-colors ${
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
            <div className="rounded-lg bg-bg/50 border border-border/60 p-2 text-[11px] text-text/90 leading-relaxed">
              {summary}
            </div>
          )}

          {/* Elliott Wave Card */}
          {allowWaves && aiAnalysis?.primaryWave && (
            <ElliottWaveCard
              primary={aiAnalysis.primaryWave}
              alternate={aiAnalysis.alternateWave}
              showAlternate={aiShowAlternateWave}
              onToggleAlternate={setAIShowAlternateWave}
              onFocusWave={focusTimestamp}
              onPromoteWave={promoteWaveToDrawing}
              onAlertInvalidation={(px) => triggerAlert(px, "Elliott Invalidation")}
              tx={tx}
              locale={locale}
            />
          )}

          {/* Actionable Trade Setup Card */}
          {aiAnalysis?.tradeSetup && (
            <TradeSetupCard
              setup={aiAnalysis.tradeSetup}
              showOnChart={aiLayerVisibility.setup}
              onToggleChart={() => setAILayerVisibility({ setup: !aiLayerVisibility.setup })}
              onPromoteSetup={promoteSetupToDrawing}
              onSendPaperTrade={handlePaperTrade}
              onAlertPrice={(px, lbl, dir) => triggerAlert(px, lbl, dir)}
              tx={tx}
              locale={locale}
            />
          )}

          {/* Interactive Zones List */}
          {scopedZones.length > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-muted px-0.5">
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
                        <span className="font-mono text-[10px] font-bold text-text shrink-0">
                          [{z.type}]
                        </span>
                        <span className="text-[11px] font-medium text-text truncate">{z.label}</span>
                      </div>
                      <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                        {z.status && (
                          <span
                            className={`text-[9px] px-1 rounded ${
                              z.status === "fresh"
                                ? "bg-emerald-500/15 text-emerald-400"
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

                    <div className="flex items-center justify-between text-[10px] font-mono text-muted">
                      <span>
                        {fmt(z.price_low)} – {fmt(z.price_high)}
                      </span>
                      {distPct !== null && (
                        <span className={distPct >= 0 ? "text-emerald-400" : "text-rose-400"}>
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

          {/* Structure Breaks (BOS / CHoCH) */}
          {allowBreaks && aiAnalysis && aiAnalysis.structureBreaks.length > 0 && (
            <div className="space-y-1">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-muted px-0.5">
                {tx("تحولات الهيكل السعري", "Structure Shifts (BOS / CHoCH)")}
              </div>
              <div className="flex flex-wrap gap-1">
                {aiAnalysis.structureBreaks.map((brk) => (
                  <button
                    key={brk.id}
                    type="button"
                    onClick={() => {
                      setSelectedAIOverlayId(brk.id);
                      focusTimestamp(brk.toTime);
                    }}
                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-mono transition-colors ${
                      brk.direction === "bullish"
                        ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-400"
                        : "border-rose-500/30 bg-rose-500/10 text-rose-400"
                    }`}
                  >
                    <Crosshair className="w-2.5 h-2.5" />
                    <span>{brk.kind}</span>
                    <span>{fmt(brk.price)}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Grounded Interactive Q&A */}
          <div className="rounded-xl border border-border/80 bg-bg/50 p-2 space-y-1.5">
            <div className="text-[10px] font-semibold text-muted">
              {tx("اسأل المحلل عن هذا الشارت ($0 فوري)", "Ask About This Chart ($0 Instant)")}
            </div>
            <div className="flex flex-wrap gap-1">
              {qaChips.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => askQuestion(chip)}
                  className="px-1.5 py-0.5 rounded bg-surface-2 hover:border-accent/50 border border-border/60 text-[10px] text-text/90 transition-colors"
                >
                  {chip}
                </button>
              ))}
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                askQuestion(qaInput);
              }}
              className="flex items-center gap-1"
            >
              <input
                type="text"
                value={qaInput}
                onChange={(e) => setQaInput(e.target.value)}
                placeholder={tx("اسأل عن الأهداف، الإلغاء، المناطق...", "Ask about targets, invalidation, zones...")}
                className="flex-1 min-w-0 h-7 px-2 rounded border border-border bg-surface text-[11px] text-text outline-none focus:border-accent"
              />
              <button
                type="submit"
                className="h-7 px-2 rounded bg-accent text-white hover:bg-accent/90 flex items-center justify-center"
                aria-label={tx("إرسال السؤال", "Ask question")}
              >
                <Send className="w-3 h-3 rtl:rotate-180" />
              </button>
            </form>
            {qaReply && (
              <div className="rounded-md bg-surface-2/80 border border-accent/30 p-2 text-[11px] text-text leading-relaxed whitespace-pre-line">
                {qaReply}
              </div>
            )}
          </div>
        </div>
      )}
    </aside>
  );
}
