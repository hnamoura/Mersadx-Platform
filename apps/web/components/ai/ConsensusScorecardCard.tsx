"use client";

import * as React from "react";
import { AlertTriangle, ChevronDown, ChevronUp, Scale } from "lucide-react";
import { runMultiSchoolConsensus } from "@/lib/ai/consensus-engine";
import type { SimpleBar } from "@/lib/ai/elliott-engine";
import { SELECTABLE_SCHOOLS, type AIConsensusReport, type AISchool } from "@/lib/ai/types";

interface ConsensusScorecardCardProps {
  /** Shared consensus from `aiAnalysis.consensus` (single source of truth). */
  report?: AIConsensusReport | null;
  /** Fallback inputs, only used when `report` is not provided. */
  bars?: SimpleBar[];
  symbol: string;
  timeframe: string;
  selectedSchools: readonly AISchool[];
  onToggleSchool: (school: AISchool) => void;
  locale: "ar" | "en";
  tx: (ar: string, en: string) => string;
}

export function ConsensusScorecardCard({
  report: externalReport,
  bars = [],
  symbol,
  timeframe,
  selectedSchools,
  onToggleSchool,
  locale,
  tx,
}: ConsensusScorecardCardProps) {
  const isAll = selectedSchools.length >= SELECTABLE_SCHOOLS.length;
  const [expanded, setExpanded] = React.useState(isAll);
  React.useEffect(() => {
    setExpanded(isAll);
  }, [isAll]);

  // Fallback computation only when no shared report was supplied.
  const report = React.useMemo<AIConsensusReport | null>(() => {
    if (externalReport) return externalReport;
    if (bars.length < 15) return null;
    return runMultiSchoolConsensus(bars, symbol, timeframe, selectedSchools);
  }, [externalReport, bars, symbol, timeframe, selectedSchools]);

  if (!report) return null;

  const n = report.votes.length;
  const verdict = report.verdictStatus ?? report.overallBias;
  const biasBadgeClass =
    verdict === "bullish"
      ? "bg-up/15 text-up border-up/40"
      : verdict === "bearish"
        ? "bg-down/15 text-down border-down/40"
        : "bg-amber-500/15 text-amber-400 border-amber-500/40";
  const verdictLabel =
    verdict === "mixed" ? tx("متباين", "MIXED") : report.overallBias;
  const title = isAll
    ? tx(`إجماع ${n} مدرسة`, `${n}-School Consensus`)
    : n === 1
      ? tx("إشارة المدرسة", "School Signal")
      : tx(`إجماع ${n} مدارس`, `${n}-School Consensus`);
  const warning = report.counterTrendWarning
    ? locale === "ar"
      ? report.counterTrendWarning.ar
      : report.counterTrendWarning.en
    : null;

  return (
    <div
      className="rounded-xl border border-border/80 bg-bg/50 p-2.5 space-y-2 text-xs"
      data-testid="consensus-scorecard-card"
    >
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="flex items-center gap-1.5 font-semibold text-text hover:text-accent text-start"
        >
          <Scale className="w-3.5 h-3.5 text-accent shrink-0" />
          <span>{title}</span>
          {expanded ? (
            <ChevronUp className="w-3 h-3 text-muted" />
          ) : (
            <ChevronDown className="w-3 h-3 text-muted" />
          )}
        </button>

        <div className="flex items-center gap-1.5 shrink-0">
          <span className="font-mono text-[10px] text-muted">
            {report.elapsedMs.toFixed(0)}ms
          </span>
          <span
            className={`px-1.5 py-0.5 rounded border font-mono text-[11px] font-bold uppercase ${biasBadgeClass}`}
          >
            {verdictLabel} · {report.agreementPct}%
          </span>
        </div>
      </div>

      {/* Bull / Neutral / Bear Distribution Bar */}
      <div className="space-y-1">
        <div className="h-2 w-full rounded-full overflow-hidden flex bg-surface-2">
          {report.bullishWeightPct > 0 && (
            <div
              className="bg-emerald-500 transition-all"
              style={{ width: `${report.bullishWeightPct}%` }}
              title={`Bullish ${report.bullishWeightPct}%`}
            />
          )}
          {report.neutralWeightPct > 0 && (
            <div
              className="bg-amber-500/70 transition-all"
              style={{ width: `${report.neutralWeightPct}%` }}
              title={`Neutral ${report.neutralWeightPct}%`}
            />
          )}
          {report.bearishWeightPct > 0 && (
            <div
              className="bg-rose-500 transition-all"
              style={{ width: `${report.bearishWeightPct}%` }}
              title={`Bearish ${report.bearishWeightPct}%`}
            />
          )}
        </div>
        <div className="flex items-center justify-between text-[11px] font-mono text-muted">
          <span className="text-up">
            {tx("صاعد", "Bull")}: {report.bullishCount} ({report.bullishWeightPct}%)
          </span>
          <span>
            {tx("محايد", "Neut")}: {report.neutralCount}
          </span>
          <span className="text-down">
            {tx("هابط", "Bear")}: {report.bearishCount} ({report.bearishWeightPct}%)
          </span>
        </div>
      </div>

      {warning && (
        <div
          className="rounded-md border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-[11px] text-amber-400"
          data-testid="counter-trend-warning"
        >
          {warning}
        </div>
      )}

      {expanded && (
        <div className="space-y-2 pt-1 border-t border-border/50">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-muted">
              {tx(`${n} مدرسة مفعّلة`, `${n} active schools`)}
            </span>
          </div>

          {/* Matrix Grid — rows are the same multi-select used by the top chips */}
          <div className="grid grid-cols-2 gap-1">
            {report.votes.map((v) => {
              const isSelected = selectedSchools.includes(v.school) && !isAll;
              const pillColor =
                v.bias === "bullish"
                  ? "text-up border-up/30 bg-up/5"
                  : v.bias === "bearish"
                    ? "text-down border-down/30 bg-down/5"
                    : "text-muted border-border/60 bg-surface-2/40";
              return (
                <button
                  key={v.school}
                  type="button"
                  onClick={() => onToggleSchool(v.school)}
                  title={locale === "ar" ? v.signalAr : v.signalEn}
                  className={`flex items-center justify-between gap-1 px-2 py-1 rounded-md border text-start transition-colors ${
                    isSelected ? "ring-1 ring-accent " : ""
                  }${pillColor}`}
                >
                  <span className="truncate font-medium text-[11px] text-text">
                    {locale === "ar" ? v.labelAr : v.labelEn}
                  </span>
                  <span className="font-mono text-[10px] font-bold shrink-0">
                    {v.bias === "bullish" ? "▲" : v.bias === "bearish" ? "▼" : "•"}{" "}
                    {v.confidence}%
                  </span>
                </button>
              );
            })}
          </div>

          {/* Explicit Conflicts (hidden for a single school) */}
          {n > 1 && report.conflicts.length > 0 && (
            <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-2 space-y-1">
              <div className="flex items-center gap-1 text-[11px] font-semibold text-amber-400">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {tx(
                    `تضارب إشارات (${report.conflicts.length})`,
                    `Detected Conflicts (${report.conflicts.length})`
                  )}
                </span>
              </div>
              <ul className="space-y-0.5 text-[11px] text-text/90">
                {report.conflicts.map((c) => (
                  <li key={c.id} className="leading-snug">
                    • {locale === "ar" ? c.titleAr : c.titleEn}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
