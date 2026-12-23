"use client";

import * as React from "react";
import { ShieldAlert, AlertTriangle, Sparkles, Brain } from "lucide-react";
import { useLocale } from "@/lib/locale";
import type { HabitCoachInsight } from "@/lib/trade-journal";

export interface HabitCoachPanelProps {
  insights: readonly HabitCoachInsight[];
  totalTrades: number;
}

export const HabitCoachPanel: React.FC<HabitCoachPanelProps> = ({ insights, totalTrades }) => {
  const { tx } = useLocale();

  return (
    <section
      data-testid="habit-coach-panel"
      className="rounded-2xl glass-panel p-4 space-y-3 flex flex-col"
      aria-label={tx("مدرب العادات السلوكي", "Habit Coach")}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Brain className="w-4 h-4 text-accent" />
          <h2 className="text-sm font-semibold text-text">
            {tx("مدرب العادات (حسابات حتمية)", "Deterministic Habit Coach")}
          </h2>
        </div>
        <span className="px-2 py-0.5 rounded-full glass-chip text-[10px] font-mono tabular-nums text-muted">
          {tx("0% ذكاء اصطناعي", "Rule-based")}
        </span>
      </div>

      {totalTrades === 0 ? (
        <div
          data-testid="habit-coach-empty"
          className="flex-1 rounded-xl glass-surface p-6 flex flex-col items-center justify-center text-center gap-2"
        >
          <Brain className="w-7 h-7 text-muted opacity-50" />
          <p className="text-xs font-medium text-text">
            {tx("لا توجد بيانات تداول حقيقية بعد", "No real trade data yet")}
          </p>
          <p className="text-[11px] text-muted max-w-xs leading-relaxed">
            {tx(
              "تظهر تحليلات المدرب فقط من صفقاتك المغلقة الفعلية — لا يتم توليد أي صفقات أو نصائح وهمية.",
              "Habit Coach insights are computed strictly from your closed trades — zero mock trades or placeholder tips."
            )}
          </p>
        </div>
      ) : insights.length === 0 ? (
        <div className="flex-1 rounded-xl glass-surface p-6 flex flex-col items-center justify-center text-center gap-2">
          <Sparkles className="w-6 h-6 text-up opacity-70" />
          <p className="text-xs font-medium text-text">
            {tx("لا توجد أنماط تحذيرية في صفقاتك الحالية", "No behavioral patterns flagged yet")}
          </p>
          <p className="text-[11px] text-muted max-w-xs leading-relaxed">
            {tx(
              "استمر في تسجيل الصفقات مع وسوم الإعداد والمشاعر والأخطاء لكشف الفرص ونقاط التحسين تلقائياً.",
              "Keep tagging setups, emotions, and mistakes to surface actionable edges and cost drivers."
            )}
          </p>
        </div>
      ) : (
        <ul className="space-y-2.5 overflow-y-auto">
          {insights.map((ins) => {
            const isCrit = ins.severity === "critical";
            const isPos = ins.severity === "positive";
            const toneClass = isCrit
              ? "border-rose-500/40 bg-rose-500/10"
              : isPos
              ? "border-emerald-500/40 bg-emerald-500/10"
              : "border-amber-500/40 bg-amber-500/10";
            const badgeClass = isCrit
              ? "bg-rose-500/20 text-rose-700 dark:text-rose-300"
              : isPos
              ? "bg-emerald-500/20 text-emerald-700 dark:text-emerald-400"
              : "bg-amber-500/20 text-amber-700 dark:text-amber-300";
            const Icon = isCrit ? ShieldAlert : isPos ? Sparkles : AlertTriangle;
            const iconColor = isCrit
              ? "text-rose-600 dark:text-rose-400"
              : isPos
              ? "text-emerald-600 dark:text-emerald-400"
              : "text-amber-600 dark:text-amber-400";

            return (
              <li
                key={ins.id}
                data-testid={`coach-insight-${ins.id}`}
                className={`rounded-xl border p-3 space-y-1.5 ${toneClass}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <Icon className={`w-4 h-4 shrink-0 ${iconColor}`} />
                    <span className="text-xs font-semibold text-text">
                      {tx(ins.titleAr, ins.titleEn)}
                    </span>
                  </div>
                  <span
                    dir="ltr"
                    className={`shrink-0 px-2 py-0.5 rounded-full text-[10px] font-mono font-bold tabular-nums ${badgeClass}`}
                  >
                    {ins.metricBadge}
                  </span>
                </div>
                <p className="text-xs text-muted leading-relaxed">
                  {tx(ins.detailAr, ins.detailEn)}
                </p>
                <div className="text-[10px] font-mono tabular-nums text-muted/80">
                  {tx(`حجم العينة: ${ins.sampleSize} صفقة`, `Sample: n=${ins.sampleSize}`)}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
};
