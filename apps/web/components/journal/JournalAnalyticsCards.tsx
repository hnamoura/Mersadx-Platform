"use client";

import * as React from "react";
import { useLocale } from "@/lib/locale";
import {
  EMOTION_TAG_OPTIONS,
  MISTAKE_TAG_OPTIONS,
  SETUP_TAG_OPTIONS,
  getTagLabel,
  type JournalAnalytics,
  type JournalTagOption,
  type JournalTradeEntry,
  type TagPerformanceRow,
} from "@/lib/trade-journal";
import {
  computeEdgeStats,
  fromJournalEntries,
  simulateWhatIf,
  type NormalizedAnalyticsTrade,
  type WhatIfSession,
} from "@/lib/edge-whatif-analytics";

const WEEKDAY_LABELS = [
  { day: 0, ar: "الأحد", en: "Sun" },
  { day: 1, ar: "الإثنين", en: "Mon" },
  { day: 2, ar: "الثلاثاء", en: "Tue" },
  { day: 3, ar: "الأربعاء", en: "Wed" },
  { day: 4, ar: "الخميس", en: "Thu" },
  { day: 5, ar: "الجمعة", en: "Fri" },
  { day: 6, ar: "السبت", en: "Sat" },
] as const;

const SESSION_OPTIONS: readonly { id: WhatIfSession; ar: string; en: string }[] = [
  { id: "all", ar: "كل الجلسات", en: "All Sessions" },
  { id: "asia", ar: "آسيا (00–08 UTC)", en: "Asia" },
  { id: "london", ar: "لندن (08–13 UTC)", en: "London" },
  { id: "new_york", ar: "نيويورك (13–22 UTC)", en: "New York" },
];

function formatUsd(val: number): string {
  return `${val >= 0 ? "+" : "-"}$${Math.abs(val).toFixed(2)}`;
}

export const EdgeWhatIfPanel: React.FC<{
  trades: readonly NormalizedAnalyticsTrade[];
  startingEquity?: number;
  compact?: boolean;
}> = ({ trades, startingEquity = 10_000, compact = false }) => {
  const { tx } = useLocale();
  const [skipWeekdays, setSkipWeekdays] = React.useState<number[]>([]);
  const [removeWorstPct, setRemoveWorstPct] = React.useState(0);
  const [dailyLossCapR, setDailyLossCapR] = React.useState<number | null>(null);
  const [session, setSession] = React.useState<WhatIfSession>("all");

  const edge = React.useMemo(() => computeEdgeStats(trades), [trades]);
  const safeStart = Number.isFinite(startingEquity) && startingEquity > 0 ? startingEquity : 10_000;
  const sim = React.useMemo(
    () =>
      simulateWhatIf(
        trades,
        { skipWeekdays, removeWorstPct, dailyLossCapR, session },
        safeStart
      ),
    [trades, skipWeekdays, removeWorstPct, dailyLossCapR, session, safeStart]
  );

  const toggleWeekday = (day: number) => {
    setSkipWeekdays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day]
    );
  };

  const resetFilters = () => {
    setSkipWeekdays([]);
    setRemoveWorstPct(0);
    setDailyLossCapR(null);
    setSession("all");
  };

  const hasFilters =
    skipWeekdays.length > 0 ||
    removeWorstPct > 0 ||
    dailyLossCapR !== null ||
    session !== "all";

  if (trades.length === 0) return null;

  const maxAbsCellPnl = Math.max(
    1,
    ...edge.dayHourMatrix.map((c) => Math.abs(c.netPnl))
  );

  const buildPolyline = (pts: readonly number[], minV: number, maxV: number) => {
    const span = Math.max(1e-6, maxV - minV);
    const len = Math.max(1, pts.length - 1);
    return pts
      .map((v, i) => {
        const x = 6 + (i / len) * 268;
        const y = 72 - ((v - minV) / span) * 62;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(" ");
  };

  const allCurvePts = [...sim.baselineEquity, ...sim.simulatedEquity];
  const minEq = Math.min(...allCurvePts);
  const maxEq = Math.max(...allCurvePts, minEq + 1);

  return (
    <div
      data-testid="edge-whatif-panel"
      className="space-y-3 rounded-2xl glass-panel p-3.5 text-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-xs font-semibold text-text">
            {tx("إحصائيات الأفضلية ومحاكاة ماذا-لو", "Edge Stats & What-If Simulator")}
          </h3>
          <p className="text-[11px] text-muted">
            {tx(
              "حسابات حقيقية من صفقاتك فقط — بدون قيم افتراضية أو مختلقة.",
              "Strictly computed from real trade fields — zero fabricated values."
            )}
          </p>
        </div>
        {hasFilters && (
          <button
            type="button"
            onClick={resetFilters}
            className="text-[11px] text-accent hover:underline"
          >
            {tx("إعادة ضبط المحاكاة", "Reset Simulation")}
          </button>
        )}
      </div>

      {/* MAE / MFE Real Excursion Summary + Hold-Time vs R */}
      <div className={`grid grid-cols-1 ${compact ? "" : "lg:grid-cols-12"} gap-3`}>
        <div
          data-testid="edge-mae-mfe-card"
          className={`${compact ? "" : "lg:col-span-4"} rounded-xl glass-surface p-3 space-y-2`}
        >
          <div className="text-[11px] font-semibold text-text">
            {tx("الانحراف المعاكس والمواتي (MAE / MFE)", "MAE / MFE Excursion")}
          </div>
          {edge.maeMfe ? (
            <div className="grid grid-cols-3 gap-2 pt-0.5">
              <div>
                <div className="text-[10px] text-muted">MAE</div>
                <div dir="ltr" className="font-mono font-bold tabular-nums text-down">
                  -{edge.maeMfe.avgMaeR.toFixed(2)}R
                </div>
              </div>
              <div>
                <div className="text-[10px] text-muted">MFE</div>
                <div dir="ltr" className="font-mono font-bold tabular-nums text-up">
                  +{edge.maeMfe.avgMfeR.toFixed(2)}R
                </div>
              </div>
              <div>
                <div className="text-[10px] text-muted">{tx("الالتقاط", "Capture")}</div>
                <div dir="ltr" className="font-mono font-bold tabular-nums text-accent">
                  {edge.maeMfe.captureRatio !== null
                    ? `${(edge.maeMfe.captureRatio * 100).toFixed(0)}%`
                    : "--"}
                </div>
              </div>
              <div className="col-span-3 text-[10px] text-muted">
                <span dir="ltr" className="font-mono tabular-nums">
                  {edge.maeMfe.sampleCount}
                </span>{" "}
                {tx("صفقة ببيانات انحراف حقيقية", "trades with real excursion data")}
              </div>
            </div>
          ) : (
            <div
              data-testid="edge-mae-mfe-unavailable"
              className="py-2.5 text-[11px] text-muted leading-relaxed"
            >
              {tx(
                "بيانات MAE/MFE غير متاحة لهذه الصفقات — يتم عرضها فقط عند تسجيل أقصى انحراف فعلي لكل صفقة.",
                "MAE/MFE excursion data is unavailable for these trades — shown only when real excursion fields exist."
              )}
            </div>
          )}
        </div>

        {/* Hold-Time Buckets */}
        <div
          data-testid="edge-hold-buckets"
          className={`${compact ? "" : "lg:col-span-8"} rounded-xl glass-surface p-3 space-y-2`}
        >
          <div className="text-[11px] font-semibold text-text">
            {tx("مدة الاحتفاظ مقابل الأداء", "Hold-Time vs. R / PnL")}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-[11px]">
              <thead className="text-muted border-b border-border/60">
                <tr>
                  <th className="py-1 text-start font-medium">{tx("المدة", "Hold")}</th>
                  <th className="py-1 text-end font-medium">{tx("العدد", "N")}</th>
                  <th className="py-1 text-end font-medium">{tx("النجاح", "WR")}</th>
                  <th className="py-1 text-end font-medium">{tx("متوسط R", "Avg R")}</th>
                  <th className="py-1 text-end font-medium">{tx("الصافي", "Net")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/40 font-mono tabular-nums">
                {edge.holdTimeBuckets.map((row) => (
                  <tr key={row.bucket}>
                    <td dir="ltr" className="py-1 text-start text-text font-sans">
                      {row.bucket}
                    </td>
                    <td dir="ltr" className="py-1 text-end text-muted">
                      {row.trades}
                    </td>
                    <td dir="ltr" className="py-1 text-end text-text">
                      {row.trades > 0 ? `${row.winRate.toFixed(0)}%` : "--"}
                    </td>
                    <td
                      dir="ltr"
                      className={`py-1 text-end ${
                        row.avgR === null
                          ? "text-muted"
                          : row.avgR >= 0
                            ? "text-accent"
                            : "text-down"
                      }`}
                    >
                      {row.avgR === null
                        ? "--"
                        : `${row.avgR >= 0 ? "+" : ""}${row.avgR.toFixed(2)}R`}
                    </td>
                    <td
                      dir="ltr"
                      className={`py-1 text-end font-semibold ${
                        row.trades === 0
                          ? "text-muted"
                          : row.netPnl >= 0
                            ? "text-up"
                            : "text-down"
                      }`}
                    >
                      {row.trades === 0 ? "--" : formatUsd(row.netPnl)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* 7x24 UTC Day × Hour Matrix */}
      <div className="rounded-xl glass-surface p-3 space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold text-text">
            {tx("مصفوفة الأداء (اليوم × الساعة UTC)", "Performance Matrix (Day × Hour UTC)")}
          </span>
          <span className="text-[10px] text-muted" dir="ltr">
            00 → 23 UTC
          </span>
        </div>
        <div className="overflow-x-auto" dir="ltr">
          <div className="min-w-[420px] space-y-0.5">
            {WEEKDAY_LABELS.map(({ day, ar, en }) => (
              <div key={day} className="grid grid-cols-[52px_repeat(24,minmax(0,1fr))] gap-0.5 items-center">
                <span className="text-[9px] text-muted truncate">{tx(ar, en)}</span>
                {Array.from({ length: 24 }, (_, hour) => {
                  const cell = edge.dayHourMatrix[day * 24 + hour];
                  if (!cell || cell.trades === 0) {
                    return (
                      <div
                        key={hour}
                        className="h-3 rounded-[2px] bg-white/[0.04]"
                        title={`${en} ${String(hour).padStart(2, "0")}:00 UTC — 0`}
                      />
                    );
                  }
                  const ratio = Math.min(1, Math.abs(cell.netPnl) / maxAbsCellPnl);
                  const alpha = (0.2 + ratio * 0.72).toFixed(2);
                  const bg =
                    cell.netPnl >= 0
                      ? `rgba(34, 197, 94, ${alpha})`
                      : `rgba(239, 68, 68, ${alpha})`;
                  return (
                    <div
                      key={hour}
                      className="h-3 rounded-[2px]"
                      style={{ backgroundColor: bg }}
                      title={`${en} ${String(hour).padStart(2, "0")}:00 UTC · ${cell.trades}T · ${cell.winRate.toFixed(0)}% WR · ${formatUsd(cell.netPnl)}`}
                    />
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Interactive What-If Simulator */}
      <div
        data-testid="whatif-simulator"
        className="rounded-xl glass-surface p-3 space-y-2.5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] font-semibold text-text">
            {tx("محاكي «ماذا لو» التفاعلي", "Interactive What-If Equity Simulator")}
          </span>
          <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] tabular-nums">
            <span dir="ltr" className="text-muted">
              {tx("مستبعد:", "Removed:")} {sim.removedCount}
            </span>
            <span
              dir="ltr"
              className={`font-bold ${sim.deltaPnl >= 0 ? "text-up" : "text-down"}`}
            >
              Δ {formatUsd(sim.deltaPnl)}
            </span>
          </div>
        </div>

        {/* Filter Controls */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap items-center gap-1">
            {WEEKDAY_LABELS.map(({ day, ar, en }) => {
              const skipped = skipWeekdays.includes(day);
              return (
                <button
                  key={day}
                  type="button"
                  aria-pressed={skipped}
                  onClick={() => toggleWeekday(day)}
                  className={`px-2 py-0.5 rounded-md text-[10px] font-medium transition-colors ${
                    skipped
                      ? "bg-down/20 border border-down/50 text-down line-through"
                      : "glass-chip text-muted hover:text-text"
                  }`}
                  title={tx(`تخطي صفقات ${ar}`, `Skip ${en} trades`)}
                >
                  {tx(ar, en)}
                </button>
              );
            })}
          </div>

          <select
            value={session}
            onChange={(e) => setSession(e.target.value as WhatIfSession)}
            aria-label={tx("جلسة التداول", "Session filter")}
            className="rounded-lg glass-input px-2 py-0.5 text-[11px] text-text outline-none"
          >
            {SESSION_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {tx(opt.ar, opt.en)}
              </option>
            ))}
          </select>

          <label className="inline-flex items-center gap-1.5 text-[11px] text-muted">
            <span>{tx("حذف أسوأ %", "Drop Worst %")}</span>
            <input
              type="range"
              min={0}
              max={25}
              step={5}
              value={removeWorstPct}
              onChange={(e) => setRemoveWorstPct(Number(e.target.value))}
              className="w-20 accent-[var(--accent)]"
            />
            <span dir="ltr" className="font-mono tabular-nums text-text w-7 text-end">
              {removeWorstPct}%
            </span>
          </label>

          <label className="inline-flex items-center gap-1.5 text-[11px] text-muted">
            <span>{tx("سقف خسارة يومي R", "Daily Loss Cap R")}</span>
            <input
              type="number"
              min={0}
              max={20}
              step={0.5}
              value={dailyLossCapR ?? ""}
              placeholder="—"
              onChange={(e) => {
                const raw = e.target.value;
                if (!raw) {
                  setDailyLossCapR(null);
                  return;
                }
                const val = Number(raw);
                setDailyLossCapR(Number.isFinite(val) && val > 0 ? val : null);
              }}
              className="w-14 rounded-lg glass-input px-1.5 py-0.5 text-[11px] font-mono tabular-nums text-text outline-none"
              dir="ltr"
            />
          </label>
        </div>

        {/* Dual-Line SVG Equity Comparison */}
        <div className="rounded-lg bg-bg/40 border border-border/50 p-2" dir="ltr">
          <svg
            viewBox="0 0 280 80"
            className="w-full h-24 block"
            role="img"
            aria-label="Baseline vs What-If equity curve"
          >
            <polyline
              fill="none"
              stroke="#94a3b8"
              strokeWidth="1.4"
              strokeDasharray="4 3"
              points={buildPolyline(sim.baselineEquity, minEq, maxEq)}
            />
            <polyline
              fill="none"
              stroke={sim.simulatedNetPnl >= sim.baselineNetPnl ? "#22c55e" : "#f59e0b"}
              strokeWidth="2"
              points={buildPolyline(sim.simulatedEquity, minEq, maxEq)}
            />
          </svg>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
          <div className="rounded-lg bg-white/[0.03] px-2.5 py-1.5">
            <div className="text-[10px] text-muted">{tx("الأساس الصافي", "Baseline Net")}</div>
            <div
              dir="ltr"
              className={`font-mono font-bold tabular-nums ${
                sim.baselineNetPnl >= 0 ? "text-up" : "text-down"
              }`}
            >
              {formatUsd(sim.baselineNetPnl)}
            </div>
          </div>
          <div className="rounded-lg bg-white/[0.03] px-2.5 py-1.5">
            <div className="text-[10px] text-muted">{tx("المحاكاة الصافية", "What-If Net")}</div>
            <div
              dir="ltr"
              className={`font-mono font-bold tabular-nums ${
                sim.simulatedNetPnl >= 0 ? "text-up" : "text-down"
              }`}
            >
              {formatUsd(sim.simulatedNetPnl)}
            </div>
          </div>
          <div className="rounded-lg bg-white/[0.03] px-2.5 py-1.5">
            <div className="text-[10px] text-muted">{tx("نسبة النجاح", "Simulated WR")}</div>
            <div dir="ltr" className="font-mono font-bold tabular-nums text-text">
              {sim.simulatedWinRate.toFixed(1)}%
            </div>
          </div>
          <div className="rounded-lg bg-white/[0.03] px-2.5 py-1.5">
            <div className="text-[10px] text-muted">{tx("أقصى تراجع", "Simulated DD")}</div>
            <div dir="ltr" className="font-mono font-bold tabular-nums text-down">
              -{sim.simulatedMaxDdPct.toFixed(2)}%
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

function TagBreakdownTable({
  title,
  rows,
  options,
}: {
  title: string;
  rows: readonly TagPerformanceRow[];
  options: readonly JournalTagOption[];
}) {
  const { locale, tx } = useLocale();
  return (
    <div className="rounded-xl glass-surface p-3 space-y-2">
      <h3 className="text-xs font-semibold text-text">{title}</h3>
      {rows.length === 0 ? (
        <p className="text-xs text-muted py-3 text-center">
          {tx("لا توجد صفقات موسومة بعد.", "No tagged trades yet.")}
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="text-[11px] text-muted border-b border-border/60">
              <tr>
                <th className="py-1.5 text-start font-medium">{tx("الوسم", "Tag")}</th>
                <th className="py-1.5 text-end font-medium">{tx("العدد", "N")}</th>
                <th className="py-1.5 text-end font-medium">{tx("النجاح", "WR")}</th>
                <th className="py-1.5 text-end font-medium">{tx("الصافي", "Net")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/40">
              {rows.slice(0, 6).map((row) => (
                <tr key={row.tag}>
                  <td className="py-1.5 text-start font-medium text-text">
                    {getTagLabel(row.tag, options, locale)}
                  </td>
                  <td dir="ltr" className="py-1.5 text-end font-mono tabular-nums text-muted">
                    {row.trades}
                  </td>
                  <td dir="ltr" className="py-1.5 text-end font-mono tabular-nums text-text">
                    {row.winRate.toFixed(0)}%
                  </td>
                  <td
                    dir="ltr"
                    className={`py-1.5 text-end font-mono tabular-nums font-semibold ${
                      row.netPnl >= 0 ? "text-up" : "text-down"
                    }`}
                  >
                    {formatUsd(row.netPnl)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export const JournalAnalyticsCards: React.FC<{
  analytics: JournalAnalytics;
  entries?: readonly JournalTradeEntry[];
  startingEquity?: number;
}> = ({ analytics, entries, startingEquity = 10_000 }) => {
  const { tx } = useLocale();
  const normalizedTrades = React.useMemo(
    () => (entries && entries.length > 0 ? fromJournalEntries(entries) : []),
    [entries]
  );

  const pfLabel =
    analytics.profitFactor === null
      ? "--"
      : analytics.profitFactor === Infinity
      ? "∞"
      : analytics.profitFactor.toFixed(2);

  return (
    <div className="space-y-3" data-testid="journal-analytics-cards">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
        <div className="rounded-xl glass-panel p-3 space-y-1">
          <div className="text-[11px] text-muted">{tx("القيمة المتوقعة $", "Expectancy $")}</div>
          <div
            dir="ltr"
            className={`text-base font-bold font-mono tabular-nums ${
              analytics.totalTrades === 0
                ? "text-muted"
                : analytics.expectancyDollars >= 0
                ? "text-up"
                : "text-down"
            }`}
          >
            {analytics.totalTrades === 0 ? "--" : formatUsd(analytics.expectancyDollars)}
          </div>
        </div>

        <div className="rounded-xl glass-panel p-3 space-y-1">
          <div className="text-[11px] text-muted">{tx("القيمة المتوقعة R", "Expectancy R")}</div>
          <div
            dir="ltr"
            className={`text-base font-bold font-mono tabular-nums ${
              analytics.expectancyR === null
                ? "text-muted"
                : analytics.expectancyR >= 0
                ? "text-accent"
                : "text-down"
            }`}
          >
            {analytics.expectancyR === null
              ? "--"
              : `${analytics.expectancyR >= 0 ? "+" : ""}${analytics.expectancyR.toFixed(2)}R`}
          </div>
        </div>

        <div className="rounded-xl glass-panel p-3 space-y-1">
          <div className="text-[11px] text-muted">{tx("معامل الربح", "Profit Factor")}</div>
          <div dir="ltr" className="text-base font-bold font-mono tabular-nums text-accent">
            {pfLabel}
          </div>
        </div>

        <div className="rounded-xl glass-panel p-3 space-y-1">
          <div className="text-[11px] text-muted">{tx("نسبة النجاح", "Win Rate")}</div>
          <div dir="ltr" className="text-base font-bold font-mono tabular-nums text-text">
            {analytics.totalTrades === 0 ? "--" : `${analytics.winRate.toFixed(1)}%`}
          </div>
          <div dir="ltr" className="text-[10px] font-mono tabular-nums text-muted">
            {analytics.wins}W / {analytics.losses}L
          </div>
        </div>

        <div className="rounded-xl glass-panel p-3 space-y-1">
          <div className="text-[11px] text-muted">{tx("متوسط ربح / خسارة", "Avg Win / Loss")}</div>
          <div dir="ltr" className="text-xs font-bold font-mono tabular-nums leading-snug">
            <span className="text-up">+${analytics.avgWin.toFixed(0)}</span>
            <span className="text-muted mx-1">/</span>
            <span className="text-down">-${analytics.avgLoss.toFixed(0)}</span>
          </div>
        </div>

        <div className="rounded-xl glass-panel p-3 space-y-1">
          <div className="text-[11px] text-muted">{tx("أطول سلسلة", "Max Streaks")}</div>
          <div dir="ltr" className="text-sm font-bold font-mono tabular-nums">
            <span className="text-up">{analytics.maxWinStreak}W</span>
            <span className="text-muted mx-1">/</span>
            <span className="text-down">{analytics.maxLossStreak}L</span>
          </div>
        </div>
      </div>

      {/* Grouped Tag Breakdowns */}
      {analytics.totalTrades > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <TagBreakdownTable
            title={tx("الأداء حسب الإعداد", "Performance by Setup")}
            rows={analytics.bySetup}
            options={SETUP_TAG_OPTIONS}
          />
          <TagBreakdownTable
            title={tx("الأداء حسب الحالة النفسية", "Performance by Emotion")}
            rows={analytics.byEmotion}
            options={EMOTION_TAG_OPTIONS}
          />
          <TagBreakdownTable
            title={tx("تكلفة الأخطاء", "Performance by Mistake")}
            rows={analytics.byMistake}
            options={MISTAKE_TAG_OPTIONS}
          />
        </div>
      )}

      {/* Edge Stats & Interactive What-If Simulator */}
      {normalizedTrades.length > 0 && (
        <EdgeWhatIfPanel trades={normalizedTrades} startingEquity={startingEquity} />
      )}
    </div>
  );
};
