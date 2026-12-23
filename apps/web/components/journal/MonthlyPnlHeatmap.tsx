"use client";

import * as React from "react";
import { ChevronLeft, ChevronRight, CalendarDays, X } from "lucide-react";
import { useLocale } from "@/lib/locale";
import {
  buildMonthlyCalendarHeatmap,
  type HeatmapIntensity,
  type JournalTradeEntry,
} from "@/lib/trade-journal";

const WEEKDAYS_AR = ["أحد", "إثنين", "ثلاثاء", "أربعاء", "خميس", "جمعة", "سبت"] as const;
const WEEKDAYS_EN = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

function intensityClass(intensity: HeatmapIntensity, hasTrades: boolean): string {
  if (!hasTrades) return "bg-surface/40 border-border/40 text-muted";
  switch (intensity) {
    case 3:
      return "bg-emerald-500/35 border-emerald-500/60 text-emerald-100 dark:text-emerald-100";
    case 2:
      return "bg-emerald-500/22 border-emerald-500/45 text-emerald-800 dark:text-emerald-200";
    case 1:
      return "bg-emerald-500/12 border-emerald-500/30 text-emerald-700 dark:text-emerald-300";
    case -1:
      return "bg-rose-500/12 border-rose-500/30 text-rose-700 dark:text-rose-300";
    case -2:
      return "bg-rose-500/22 border-rose-500/45 text-rose-800 dark:text-rose-200";
    case -3:
      return "bg-rose-500/35 border-rose-500/60 text-rose-100 dark:text-rose-100";
    default:
      return "glass-surface border-border/60 text-text";
  }
}

export interface MonthlyPnlHeatmapProps {
  entries: readonly JournalTradeEntry[];
  selectedDateKey: string | null;
  onSelectDateKey: (dateKey: string | null) => void;
  /** Optional controlled initial month (useful for deterministic unit tests). */
  initialYear?: number;
  initialMonth?: number;
}

export const MonthlyPnlHeatmap: React.FC<MonthlyPnlHeatmapProps> = ({
  entries,
  selectedDateKey,
  onSelectDateKey,
  initialYear,
  initialMonth,
}) => {
  const { locale, tx } = useLocale();
  const [view, setView] = React.useState<{ year: number; month: number } | null>(() =>
    typeof initialYear === "number" && typeof initialMonth === "number"
      ? { year: initialYear, month: initialMonth }
      : null
  );

  // SSR-safe clock hydration inside useEffect
  React.useEffect(() => {
    if (view !== null) return;
    const now = new Date();
    setView({ year: now.getFullYear(), month: now.getMonth() });
  }, [view]);

  const data = React.useMemo(() => {
    if (!view) return null;
    return buildMonthlyCalendarHeatmap(entries, view.year, view.month);
  }, [entries, view]);

  const monthLabel = React.useMemo(() => {
    if (!view) return "";
    const d = new Date(view.year, view.month, 1);
    return d.toLocaleDateString(locale === "ar" ? "ar-EG" : "en-US", {
      month: "long",
      year: "numeric",
    });
  }, [view, locale]);

  const shiftMonth = (delta: number) => {
    setView((prev) => {
      if (!prev) return prev;
      const d = new Date(prev.year, prev.month + delta, 1);
      return { year: d.getFullYear(), month: d.getMonth() };
    });
  };

  const weekdays = locale === "ar" ? WEEKDAYS_AR : WEEKDAYS_EN;

  if (!view || !data) {
    return (
      <section className="rounded-2xl glass-panel p-4 space-y-3" aria-busy="true">
        <div className="h-6 w-48 rounded bg-surface-2 animate-pulse" />
        <div className="grid grid-cols-7 gap-1.5">
          {Array.from({ length: 35 }).map((_, i) => (
            <div key={i} className="h-14 rounded-lg bg-surface-2/60 animate-pulse" />
          ))}
        </div>
      </section>
    );
  }

  return (
    <section
      data-testid="monthly-pnl-heatmap"
      className="rounded-2xl glass-panel p-4 space-y-3"
      aria-label={tx("خريطة الأرباح والخسائر الشهرية", "Monthly P&L Calendar Heatmap")}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <CalendarDays className="w-4 h-4 text-accent" />
          <h2 className="text-sm font-semibold text-text">
            {tx("تقويم الأداء الشهري", "Monthly P&L Heatmap")}
          </h2>
          {selectedDateKey && (
            <button
              type="button"
              onClick={() => onSelectDateKey(null)}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full glass-chip-active text-[11px] font-mono tabular-nums"
              dir="ltr"
            >
              <span>{selectedDateKey}</span>
              <X className="w-3 h-3" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => shiftMonth(-1)}
            aria-label={tx("الشهر السابق", "Previous month")}
            className="p-1.5 rounded-lg glass-chip text-muted hover:text-text"
          >
            {locale === "ar" ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
          </button>
          <span className="min-w-[130px] text-center text-xs font-semibold text-text">
            {monthLabel}
          </span>
          <button
            type="button"
            onClick={() => shiftMonth(1)}
            aria-label={tx("الشهر التالي", "Next month")}
            className="p-1.5 rounded-lg glass-chip text-muted hover:text-text"
          >
            {locale === "ar" ? <ChevronLeft className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Month Summary Strip */}
      <div className="flex flex-wrap items-center gap-3 text-xs font-mono tabular-nums">
        <span className="text-muted font-sans">
          {tx("صافي الشهر:", "Month Net:")}{" "}
          <strong dir="ltr" className={data.monthNetPnl >= 0 ? "text-up" : "text-down"}>
            {data.monthNetPnl >= 0 ? "+" : "-"}${Math.abs(data.monthNetPnl).toFixed(2)}
          </strong>
        </span>
        <span className="text-muted font-sans">
          {tx("الصفقات:", "Trades:")}{" "}
          <strong dir="ltr" className="text-text">{data.monthTradeCount}</strong>
        </span>
        <span className="text-muted font-sans">
          {tx("أيام خضراء/حمراء:", "Green/Red Days:")}{" "}
          <strong dir="ltr" className="text-up">{data.greenDays}</strong>
          <span className="mx-1 text-muted">/</span>
          <strong dir="ltr" className="text-down">{data.redDays}</strong>
        </span>
      </div>

      {/* Weekday headers */}
      <div className="grid grid-cols-7 gap-1.5 text-center text-[11px] font-medium text-muted">
        {weekdays.map((wd) => (
          <div key={wd} className="py-1">
            {wd}
          </div>
        ))}
      </div>

      {/* Calendar cells */}
      <div className="grid grid-cols-7 gap-1.5">
        {data.cells.map((cell) => {
          const isSelected = selectedDateKey === cell.dateKey;
          const hasTrades = cell.inMonth && cell.tradeCount > 0;
          return (
            <button
              key={cell.dateKey}
              type="button"
              disabled={!cell.inMonth}
              data-testid={`heatmap-day-${cell.dateKey}`}
              aria-pressed={isSelected}
              onClick={() => {
                if (!cell.inMonth) return;
                onSelectDateKey(isSelected ? null : cell.dateKey);
              }}
              className={`min-h-[60px] sm:min-h-[68px] rounded-xl border p-1.5 flex flex-col justify-between text-start transition-all ${
                !cell.inMonth
                  ? "opacity-25 border-transparent bg-transparent cursor-default"
                  : `${intensityClass(cell.intensity, hasTrades)} hover:border-accent/70 cursor-pointer`
              } ${isSelected ? "ring-2 ring-accent ring-offset-1 ring-offset-transparent" : ""}`}
            >
              <div className="flex items-center justify-between gap-1">
                <span dir="ltr" className="text-[11px] font-mono tabular-nums font-semibold">
                  {cell.dayOfMonth}
                </span>
                {hasTrades && (
                  <span dir="ltr" className="text-[10px] font-mono tabular-nums opacity-80">
                    {cell.tradeCount}
                  </span>
                )}
              </div>
              {hasTrades && (
                <div
                  dir="ltr"
                  className="text-[10px] sm:text-[11px] font-mono tabular-nums font-bold leading-tight truncate"
                >
                  {cell.netPnl >= 0 ? "+" : "-"}${Math.abs(cell.netPnl).toFixed(0)}
                </div>
              )}
            </button>
          );
        })}
      </div>

      {/* Legend */}
      <div className="flex items-center justify-between gap-2 text-[11px] text-muted pt-1">
        <span>{tx("اضغط على أي يوم لتصفية جدول الصفقات", "Click any day to filter the trade log")}</span>
        <div className="flex items-center gap-1" dir="ltr">
          <span>-</span>
          <span className="w-3 h-3 rounded-sm bg-rose-500/35 border border-rose-500/60" />
          <span className="w-3 h-3 rounded-sm bg-rose-500/20 border border-rose-500/40" />
          <span className="w-3 h-3 rounded-sm glass-surface border border-border/60" />
          <span className="w-3 h-3 rounded-sm bg-emerald-500/20 border border-emerald-500/40" />
          <span className="w-3 h-3 rounded-sm bg-emerald-500/35 border border-emerald-500/60" />
          <span>+</span>
        </div>
      </div>
    </section>
  );
};
