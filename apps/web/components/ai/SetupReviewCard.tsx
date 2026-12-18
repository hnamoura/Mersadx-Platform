"use client";

import * as React from "react";
import {
  AlertCircle,
  CheckCircle2,
  ClipboardCheck,
  MinusCircle,
  XCircle,
} from "lucide-react";
import {
  extractSetupCandidates,
  reviewTradeSetup,
} from "@/lib/ai/setup-review-engine";
import type { SimpleBar } from "@/lib/ai/elliott-engine";
import type { Drawing } from "@/lib/store";
import type { PaperOrder } from "@/lib/paper-trading";
import type { LiveMacroEvent } from "@/lib/market-data";
import type {
  AITradeSetup,
  MtfTimeframeSignal,
} from "@/lib/ai/types";

interface SetupReviewCardProps {
  bars: SimpleBar[];
  symbol: string;
  timeframe: string;
  drawings: Drawing[];
  paperOrders: PaperOrder[];
  aiSetup?: AITradeSetup | null;
  mtfSignals?: MtfTimeframeSignal[];
  calendarEvents?: LiveMacroEvent[];
  locale: "ar" | "en";
  tx: (ar: string, en: string) => string;
}

export function SetupReviewCard({
  bars,
  symbol,
  timeframe,
  drawings,
  paperOrders,
  aiSetup,
  mtfSignals,
  calendarEvents,
  locale,
  tx,
}: SetupReviewCardProps) {
  const candidates = React.useMemo(
    () =>
      extractSetupCandidates({
        symbol,
        drawings,
        paperOrders,
        aiSetup,
        bars,
      }),
    [symbol, drawings, paperOrders, aiSetup, bars]
  );

  const [selectedId, setSelectedId] = React.useState<string>("");
  const [reviewOpen, setReviewOpen] = React.useState(false);

  React.useEffect(() => {
    if (candidates.length > 0 && !candidates.some((c) => c.id === selectedId)) {
      setSelectedId(candidates[0].id);
    }
  }, [candidates, selectedId]);

  const activeCandidate =
    candidates.find((c) => c.id === selectedId) ?? candidates[0] ?? null;

  const review = React.useMemo(() => {
    if (!reviewOpen || !activeCandidate || bars.length < 15) return null;
    return reviewTradeSetup({
      candidate: activeCandidate,
      bars,
      symbol,
      timeframe,
      mtfSignals,
      calendarEvents,
    });
  }, [reviewOpen, activeCandidate, bars, symbol, timeframe, mtfSignals, calendarEvents]);

  const gradeBadgeStyle = (grade: string) => {
    if (grade === "A" || grade === "B") {
      return "border-up/50 bg-up/15 text-up";
    }
    if (grade === "C") {
      return "border-amber-500/50 bg-amber-500/15 text-amber-400";
    }
    return "border-down/50 bg-down/15 text-down";
  };

  return (
    <div
      className="rounded-xl border border-border/80 bg-bg/50 p-2.5 space-y-2 text-xs"
      data-testid="setup-review-card"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 font-semibold text-text">
          <ClipboardCheck className="w-3.5 h-3.5 text-accent" />
          {tx("مراجعة صفقتي بالذكاء", "Review My Setup")}
        </span>
        <button
          type="button"
          disabled={!activeCandidate || bars.length < 15}
          onClick={() => setReviewOpen((v) => !v)}
          className="px-2 py-0.5 rounded-md border border-accent/40 bg-accent/15 text-accent hover:bg-accent/25 font-semibold disabled:opacity-40"
        >
          {reviewOpen
            ? tx("تحديث التقييم", "Re-Grade")
            : tx("قيّم الصفقة (A–F)", "Grade Setup")}
        </button>
      </div>

      {candidates.length === 0 ? (
        <p className="text-[11px] text-muted leading-snug">
          {tx(
            "ارسم أداة Long/Short أو منطقة أو افتح صفقة ورقية ليتم تقييمها تلقائياً من A إلى F.",
            "Draw a Long/Short tool, zone, horizontal levels, or open a paper order to grade it A–F."
          )}
        </p>
      ) : (
        <div className="flex items-center gap-1.5">
          <select
            value={activeCandidate?.id ?? ""}
            onChange={(e) => {
              setSelectedId(e.target.value);
              setReviewOpen(true);
            }}
            aria-label={tx("اختر الصفقة للمراجعة", "Select setup to review")}
            className="flex-1 min-w-0 h-7 px-2 rounded border border-border bg-surface-2 text-[11px] text-text outline-none focus:border-accent"
          >
            {candidates.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label} ({c.direction.toUpperCase()})
              </option>
            ))}
          </select>
        </div>
      )}

      {review && (
        <div className="space-y-2 pt-1.5 border-t border-border/50">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span
                className={`w-8 h-8 rounded-lg border flex items-center justify-center font-mono text-base font-extrabold ${gradeBadgeStyle(
                  review.grade
                )}`}
                data-testid="setup-review-grade"
              >
                {review.grade}
              </span>
              <div>
                <div className="font-semibold text-text">
                  {tx(`النتيجة: ${review.score}/100`, `Score: ${review.score}/100`)}
                </div>
                <div className="font-mono text-[11px] text-muted">
                  R:R 1:{review.riskReward} · SL {review.slAtrMultiple}×ATR
                </div>
              </div>
            </div>
          </div>

          <div className="space-y-1">
            {review.checks.map((chk) => {
              const Icon =
                chk.status === "pass"
                  ? CheckCircle2
                  : chk.status === "warn"
                    ? AlertCircle
                    : chk.status === "fail"
                      ? XCircle
                      : MinusCircle;
              const color =
                chk.status === "pass"
                  ? "text-up"
                  : chk.status === "warn"
                    ? "text-amber-400"
                    : chk.status === "fail"
                      ? "text-down"
                      : "text-muted";
              return (
                <div
                  key={chk.id}
                  className="rounded-md border border-border/60 bg-surface-2/40 px-2 py-1 space-y-0.5"
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className={`inline-flex items-center gap-1 font-semibold text-[11px] ${color}`}>
                      <Icon className="w-3 h-3 shrink-0" />
                      {locale === "ar" ? chk.titleAr : chk.titleEn}
                    </span>
                    <span className="font-mono text-[10px] text-muted">
                      {chk.status === "skipped"
                        ? tx("متخطى", "Skipped")
                        : `${chk.score}/${chk.maxScore}`}
                    </span>
                  </div>
                  <div className="text-[11px] text-text/85 leading-snug">
                    {locale === "ar" ? chk.detailAr : chk.detailEn}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="rounded-md border border-accent/30 bg-accent/5 p-2 space-y-1">
            <div className="text-[11px] font-semibold text-accent">
              {tx("قائمة التحسينات المقترحة", "Actionable Checklist")}
            </div>
            <ul className="space-y-0.5 text-[11px] text-text/90">
              {(locale === "ar" ? review.checklistAr : review.checklistEn).map(
                (item, i) => (
                  <li key={i} className="leading-snug">
                    • {item}
                  </li>
                )
              )}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}
