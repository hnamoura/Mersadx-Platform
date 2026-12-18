"use client";

import * as React from "react";
import { useLocale } from "@/lib/locale";
import { useChartStore } from "@/lib/store";
import { CURATED_STORE_ITEMS } from "@/lib/store-catalog";
import { formatAssetPrice } from "@mersadx/shared";
import type { Candle } from "@/lib/scripting/mersadscript/evaluator";
import {
  BUILTIN_REPLAY_TEST_SCRIPTS,
  evaluateReplayStep,
  filterCandlesByDateRange,
  type ReplayScriptOrigin,
  type ReplayTesterScriptOption,
} from "@/lib/replay-tester";
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  RotateCcw,
  FastForward,
  X,
  FlaskConical,
  TrendingUp,
} from "lucide-react";

interface ReplayIndicatorTesterProps {
  open: boolean;
  onClose: () => void;
  candles: Candle[];
  symbol: string;
  speed?: number;
  onSyncChartBarCount?: (countInAllBars: number) => void;
}

function toIsoDate(ts: number): string {
  try {
    return new Date(ts).toISOString().slice(0, 10);
  } catch {
    return "";
  }
}

export function ReplayIndicatorTester({
  open,
  onClose,
  candles,
  symbol,
  speed = 2,
  onSyncChartBarCount,
}: ReplayIndicatorTesterProps) {
  const { locale, tx } = useLocale();
  const { customScripts } = useChartStore();

  const [originFilter, setOriginFilter] = React.useState<"all" | ReplayScriptOrigin>("all");
  const [catalogBuiltins, setCatalogBuiltins] = React.useState<ReplayTesterScriptOption[]>([]);
  const [selectedId, setSelectedId] = React.useState<string>(BUILTIN_REPLAY_TEST_SCRIPTS[0].id);
  const [startDate, setStartDate] = React.useState<string>("");
  const [endDate, setEndDate] = React.useState<string>("");
  const [stepCount, setStepCount] = React.useState<number>(25);
  const [playing, setPlaying] = React.useState<boolean>(false);
  const [initialCapital, setInitialCapital] = React.useState<number>(10000);

  // Optionally load extra built-in studies from /catalog/studies.json when opened
  React.useEffect(() => {
    if (!open || catalogBuiltins.length > 0) return;
    let active = true;
    fetch("/catalog/studies.json")
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (!active || !Array.isArray(json?.studies)) return;
        const extra: ReplayTesterScriptOption[] = json.studies
          .filter((s: any) => typeof s?.code === "string" && s.code.trim())
          .slice(0, 12)
          .map((s: any) => ({
            id: `study-${s.id}`,
            origin: "builtin" as const,
            titleEn: String(s.titleEn || s.id),
            titleAr: String(s.titleAr || s.titleEn || s.id),
            kind: s.kind === "strategy" || s.kind === "tool" ? s.kind : "indicator",
            language: "mersadscript" as const,
            source: String(s.code),
          }));
        setCatalogBuiltins(extra);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [open, catalogBuiltins.length]);

  const allScripts = React.useMemo<ReplayTesterScriptOption[]>(() => {
    const customOpts: ReplayTesterScriptOption[] = customScripts
      .filter((s) => !s.isPrivateRuntime && s.language === "mersadscript" && Boolean(s.source?.trim()))
      .map((s) => ({
        id: `custom-${s.id}`,
        origin: "custom" as const,
        titleEn: s.title,
        titleAr: s.title,
        kind: s.scriptKind === "strategy" || s.scriptKind === "expert" ? "strategy" : "indicator",
        language: "mersadscript" as const,
        source: s.source ?? "",
        inputs: s.inputs,
      }));

    const storeOpts: ReplayTesterScriptOption[] = CURATED_STORE_ITEMS.filter(
      (item) => !item.isPrivateRuntime && item.language === "mersadscript" && item.source.trim()
    ).map((item) => ({
      id: `store-${item.slug}`,
      origin: "store",
      titleEn: item.titleEn,
      titleAr: item.titleAr,
      kind: item.kind,
      language: item.language,
      source: item.source,
    }));

    return [...BUILTIN_REPLAY_TEST_SCRIPTS, ...catalogBuiltins, ...customOpts, ...storeOpts];
  }, [customScripts, catalogBuiltins]);

  const visibleScripts = React.useMemo(
    () => (originFilter === "all" ? allScripts : allScripts.filter((s) => s.origin === originFilter)),
    [allScripts, originFilter]
  );

  const selectedScript = React.useMemo(
    () =>
      visibleScripts.find((s) => s.id === selectedId) ??
      allScripts.find((s) => s.id === selectedId) ??
      visibleScripts[0] ??
      BUILTIN_REPLAY_TEST_SCRIPTS[0],
    [visibleScripts, allScripts, selectedId]
  );

  // Initialize date range from loaded chart bars
  React.useEffect(() => {
    if (!open || candles.length === 0) return;
    if (!startDate) setStartDate(toIsoDate(candles[0].time));
    if (!endDate) setEndDate(toIsoDate(candles[candles.length - 1].time));
  }, [open, candles, startDate, endDate]);

  const rangeCandles = React.useMemo(
    () => filterCandlesByDateRange(candles, startDate || undefined, endDate || undefined),
    [candles, startDate, endDate]
  );

  const minStartStep = Math.min(25, Math.max(1, rangeCandles.length));

  React.useEffect(() => {
    setStepCount((prev) => {
      if (rangeCandles.length === 0) return 0;
      return Math.max(1, Math.min(prev || minStartStep, rangeCandles.length));
    });
  }, [rangeCandles.length, minStartStep]);

  // Sync chart Replay bar position when stepping
  React.useEffect(() => {
    if (!open || !onSyncChartBarCount || rangeCandles.length === 0) return;
    const curBar = rangeCandles[Math.max(0, Math.min(stepCount - 1, rangeCandles.length - 1))];
    if (!curBar) return;
    const idxInAll = candles.findIndex((c) => c.time >= curBar.time);
    if (idxInAll >= 0) {
      onSyncChartBarCount(Math.max(10, idxInAll + 1));
    }
  }, [open, stepCount, rangeCandles, candles, onSyncChartBarCount]);

  // Auto-step timer when playing
  React.useEffect(() => {
    if (!open || !playing || rangeCandles.length === 0) return;
    const stepBy = speed >= 25 ? 2 : 1;
    const ms = Math.max(50, Math.round(550 / Math.max(1, speed)));
    const timer = setInterval(() => {
      setStepCount((prev) => {
        const next = prev + stepBy;
        if (next >= rangeCandles.length) {
          setPlaying(false);
          return rangeCandles.length;
        }
        return next;
      });
    }, ms);
    return () => clearInterval(timer);
  }, [open, playing, speed, rangeCandles.length]);

  const snapshot = React.useMemo(
    () => evaluateReplayStep(rangeCandles, stepCount, selectedScript, initialCapital),
    [rangeCandles, stepCount, selectedScript, initialCapital]
  );

  if (!open) return null;

  const eqPoints = snapshot.equityCurve;
  const eqValues = eqPoints.map((p) => p.equity);
  const minEq = eqValues.length > 0 ? Math.min(...eqValues, initialCapital) : initialCapital;
  const maxEq = eqValues.length > 0 ? Math.max(...eqValues, initialCapital + 1) : initialCapital + 1;
  const spanEq = Math.max(1e-6, maxEq - minEq);
  const svgPts =
    eqPoints.length > 1
      ? eqPoints
          .map((p, idx) => {
            const x = (idx / Math.max(1, eqPoints.length - 1)) * 320;
            const y = 70 - ((p.equity - minEq) / spanEq) * 62;
            return `${x.toFixed(1)},${y.toFixed(1)}`;
          })
          .join(" ")
      : `0,39 320,39`;

  const currentEquity = eqPoints[eqPoints.length - 1]?.equity ?? initialCapital;
  const reversedTrades = [...snapshot.trades].reverse();

  return (
    <div
      data-testid="replay-indicator-tester"
      className="pointer-events-auto w-[min(94vw,680px)] rounded-xl border border-accent/60 bg-surface/95 backdrop-blur p-3 shadow-2xl space-y-2.5 text-xs"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-border/70 pb-2">
        <div className="flex items-center gap-2 font-semibold text-text">
          <FlaskConical className="w-4 h-4 text-accent" />
          <span>{tx("اختبار المؤشر في الإعادة", "Replay Indicator Tester")}</span>
          <span className="px-1.5 py-0.5 rounded bg-surface-2 font-mono text-[11px] text-muted">
            {symbol}
          </span>
          <span className="px-1.5 py-0.5 rounded bg-accent/15 text-accent text-[11px]">
            {snapshot.mode === "strategy"
              ? tx("محرك الاستراتيجية", "Strategy Engine")
              : tx("محاكاة الإشارات", "Signal Sim")}
          </span>
        </div>
        <button
          type="button"
          onClick={() => {
            setPlaying(false);
            onClose();
          }}
          className="p-1 rounded text-muted hover:text-down hover:bg-surface-2"
          aria-label={tx("إغلاق", "Close")}
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Script Source + Date Range */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-2">
        <div className="md:col-span-6 space-y-1">
          <div className="flex items-center gap-1 flex-wrap">
            {(
              [
                { id: "all", ar: "الكل", en: "All" },
                { id: "builtin", ar: "مدمج", en: "Built-in" },
                { id: "custom", ar: "مخصص", en: "Custom" },
                { id: "store", ar: "المتجر", en: "Store" },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setOriginFilter(f.id)}
                className={`px-2 py-0.5 rounded border text-[11px] ${
                  originFilter === f.id
                    ? "border-accent bg-accent/15 text-accent font-semibold"
                    : "border-border bg-surface-2 text-muted hover:text-text"
                }`}
              >
                {tx(f.ar, f.en)}
              </button>
            ))}
          </div>
          <select
            aria-label={tx("اختر السكربت", "Select script")}
            value={selectedScript.id}
            onChange={(e) => {
              setPlaying(false);
              setSelectedId(e.target.value);
              setStepCount(minStartStep);
            }}
            className="w-full rounded border border-border bg-surface-2 px-2 py-1.5 text-xs text-text outline-none focus:border-accent"
          >
            {visibleScripts.map((s) => (
              <option key={s.id} value={s.id}>
                [{s.origin.toUpperCase()}] {locale === "ar" ? s.titleAr : s.titleEn}
              </option>
            ))}
          </select>
        </div>

        <div className="md:col-span-6 grid grid-cols-3 gap-1.5 items-end">
          <label className="space-y-0.5">
            <span className="text-[11px] text-muted block">{tx("من تاريخ", "From Date")}</span>
            <input
              type="date"
              aria-label={tx("تاريخ البداية", "Start date")}
              value={startDate}
              onChange={(e) => {
                setPlaying(false);
                setStartDate(e.target.value);
                setStepCount(1);
              }}
              className="w-full rounded border border-border bg-surface-2 px-1.5 py-1 font-mono text-xs text-text outline-none focus:border-accent"
            />
          </label>
          <label className="space-y-0.5">
            <span className="text-[11px] text-muted block">{tx("إلى تاريخ", "To Date")}</span>
            <input
              type="date"
              aria-label={tx("تاريخ النهاية", "End date")}
              value={endDate}
              onChange={(e) => {
                setPlaying(false);
                setEndDate(e.target.value);
              }}
              className="w-full rounded border border-border bg-surface-2 px-1.5 py-1 font-mono text-xs text-text outline-none focus:border-accent"
            />
          </label>
          <label className="space-y-0.5">
            <span className="text-[11px] text-muted block">{tx("رأس المال", "Capital ($)")}</span>
            <input
              type="number"
              min={100}
              step={1000}
              value={initialCapital}
              onChange={(e) => setInitialCapital(Math.max(100, Number(e.target.value) || 10000))}
              className="w-full rounded border border-border bg-surface-2 px-1.5 py-1 font-mono text-xs text-text outline-none focus:border-accent"
            />
          </label>
        </div>
      </div>

      {/* Closed-Bar Step Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface-2/60 px-2.5 py-1.5">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => {
              setPlaying(false);
              setStepCount(minStartStep);
            }}
            className="p-1 rounded border border-border bg-surface hover:border-accent text-muted hover:text-text"
            title={tx("إعادة للبداية", "Reset to start")}
            aria-label={tx("إعادة للبداية", "Reset")}
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setPlaying(false);
              setStepCount((n) => Math.max(1, n - 1));
            }}
            className="p-1 rounded border border-border bg-surface hover:border-accent text-muted hover:text-text"
            title={tx("شمعة للخلف", "Step back 1 bar")}
            aria-label={tx("شمعة للخلف", "Step back")}
          >
            <SkipBack className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setPlaying((p) => !p)}
            disabled={rangeCandles.length === 0}
            className="px-2.5 py-1 rounded bg-accent text-white font-semibold flex items-center gap-1 disabled:opacity-40"
          >
            {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            <span>{playing ? tx("إيقاف", "Pause") : tx("تشغيل", "Play")}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setPlaying(false);
              setStepCount((n) => Math.min(rangeCandles.length, n + 1));
            }}
            className="px-2 py-1 rounded border border-border bg-surface hover:border-accent text-text flex items-center gap-1"
            title={tx("تقدم شمعة مغلقة", "Step +1 closed bar")}
            aria-label={tx("تقدم شمعة", "Step +1 bar")}
          >
            <SkipForward className="w-3.5 h-3.5" />
            <span>+1</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setPlaying(false);
              setStepCount((n) => Math.min(rangeCandles.length, n + 5));
            }}
            className="px-2 py-1 rounded border border-border bg-surface hover:border-accent text-muted hover:text-text font-mono"
            title={tx("تقدم 5 شمعات", "Step +5 bars")}
          >
            +5
          </button>
          <button
            type="button"
            onClick={() => {
              setPlaying(false);
              setStepCount(rangeCandles.length);
            }}
            className="px-2 py-1 rounded border border-border bg-surface hover:border-accent text-muted hover:text-text flex items-center gap-1"
            title={tx("تشغيل كامل النطاق", "Run all bars")}
          >
            <FastForward className="w-3.5 h-3.5" />
            <span>{tx("الكل", "All")}</span>
          </button>
        </div>

        <div dir="ltr" className="flex items-center gap-2 font-mono text-xs text-muted">
          <span>
            Bar {snapshot.stepCount}/{rangeCandles.length}
          </span>
          {snapshot.currentBar && (
            <span className="text-text font-semibold">
              {toIsoDate(snapshot.currentBar.time)} · {formatAssetPrice(snapshot.currentBar.close, symbol)}
            </span>
          )}
        </div>
      </div>

      {snapshot.error && (
        <div className="rounded border border-down/50 bg-down/10 px-2.5 py-1.5 text-down">
          {snapshot.error}
        </div>
      )}

      {/* Live KPIs + Equity Curve */}
      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
        <div className="sm:col-span-7 rounded-lg border border-border bg-bg/60 p-2">
          <div className="flex items-center justify-between text-[11px] text-muted mb-1">
            <span className="flex items-center gap-1">
              <TrendingUp className="w-3 h-3 text-accent" />
              {tx("منحنى العائد المباشر", "Live Equity Curve")}
            </span>
            <span dir="ltr" className="font-mono text-text font-semibold">
              ${currentEquity.toLocaleString(undefined, { maximumFractionDigits: 2 })}
            </span>
          </div>
          <svg
            viewBox="0 0 320 76"
            className="w-full h-20 overflow-visible"
            aria-label="Replay equity curve"
          >
            <polyline
              fill="none"
              stroke={snapshot.netProfit >= 0 ? "#22c55e" : "#ef4444"}
              strokeWidth="2"
              points={svgPts}
            />
          </svg>
        </div>

        <div className="sm:col-span-5 grid grid-cols-2 gap-1.5 font-mono">
          <div className="rounded-lg border border-border bg-surface-2/50 p-2">
            <div className="text-[11px] text-muted font-sans">{tx("صافي الربح", "Net Profit")}</div>
            <div dir="ltr" className={`font-semibold ${snapshot.netProfit >= 0 ? "text-up" : "text-down"}`}>
              {snapshot.netProfit >= 0 ? "+" : ""}${snapshot.netProfit.toFixed(2)} ({snapshot.netProfitPct >= 0 ? "+" : ""}
              {snapshot.netProfitPct}%)
            </div>
          </div>
          <div className="rounded-lg border border-border bg-surface-2/50 p-2">
            <div className="text-[11px] text-muted font-sans">{tx("نسبة الفوز", "Win Rate")}</div>
            <div dir="ltr" className="font-semibold text-text">
              {snapshot.winRate.toFixed(1)}%
            </div>
          </div>
          <div className="rounded-lg border border-border bg-surface-2/50 p-2">
            <div className="text-[11px] text-muted font-sans">{tx("أقصى تراجع", "Max DD")}</div>
            <div dir="ltr" className="font-semibold text-down">
              -{snapshot.maxDrawdownPct.toFixed(2)}%
            </div>
          </div>
          <div className="rounded-lg border border-border bg-surface-2/50 p-2">
            <div className="text-[11px] text-muted font-sans">{tx("الصفقات", "Trades")}</div>
            <div dir="ltr" className="font-semibold text-accent">
              {snapshot.trades.length}
            </div>
          </div>
        </div>
      </div>

      {/* Live Trade Log */}
      <div className="rounded-lg border border-border bg-bg/50 max-h-36 overflow-y-auto">
        {reversedTrades.length === 0 ? (
          <div className="py-4 text-center text-muted">
            {tx(
              "لا توجد صفقات مسجلة حتى هذه الشمعة. اضغط +1 أو تشغيل للتقدم.",
              "No trades triggered up to this closed bar yet. Step +1 or Play to advance."
            )}
          </div>
        ) : (
          <table className="w-full text-start font-mono text-[11px]">
            <thead className="border-b border-border text-muted font-sans sticky top-0 bg-surface">
              <tr>
                <th className="py-1 px-2 text-start">{tx("النوع", "Side")}</th>
                <th className="py-1 px-2 text-end">{tx("الدخول", "Entry")}</th>
                <th className="py-1 px-2 text-end">{tx("الخروج", "Exit")}</th>
                <th className="py-1 px-2 text-end">{tx("الربح/الخسارة", "PnL")}</th>
                <th className="py-1 px-2 text-end">{tx("الحالة", "Status")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/50">
              {reversedTrades.slice(0, 40).map((t) => (
                <tr key={t.id}>
                  <td className={`py-1 px-2 font-semibold ${t.side === "buy" ? "text-up" : "text-down"}`}>
                    {t.side === "buy" ? "LONG" : "SHORT"}
                  </td>
                  <td dir="ltr" className="py-1 px-2 text-end">
                    {formatAssetPrice(t.entryPrice, symbol)}
                  </td>
                  <td dir="ltr" className="py-1 px-2 text-end">
                    {t.exitPrice !== undefined ? formatAssetPrice(t.exitPrice, symbol) : "--"}
                  </td>
                  <td dir="ltr" className={`py-1 px-2 text-end font-semibold ${t.pnl >= 0 ? "text-up" : "text-down"}`}>
                    {t.pnl >= 0 ? "+" : ""}${t.pnl.toFixed(2)} ({t.pnlPct >= 0 ? "+" : ""}
                    {t.pnlPct}%)
                  </td>
                  <td className="py-1 px-2 text-end text-muted font-sans">
                    {t.status === "open" ? tx("مفتوحة", "Open") : t.reason}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
