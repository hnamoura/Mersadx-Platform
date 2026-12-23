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
  type TagPerformanceRow,
} from "@/lib/trade-journal";

function formatUsd(val: number): string {
  return `${val >= 0 ? "+" : "-"}$${Math.abs(val).toFixed(2)}`;
}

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

export const JournalAnalyticsCards: React.FC<{ analytics: JournalAnalytics }> = ({ analytics }) => {
  const { tx } = useLocale();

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
    </div>
  );
};
