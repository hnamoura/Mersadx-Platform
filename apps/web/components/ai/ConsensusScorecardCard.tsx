"use client";

import * as React from "react";
import { AlertTriangle, ChevronDown, ChevronUp, Scale } from "lucide-react";
import {
  CONSENSUS_SCHOOLS,
  runMultiSchoolConsensus,
} from "@/lib/ai/consensus-engine";
import type { SimpleBar } from "@/lib/ai/elliott-engine";
import type { AISchool } from "@/lib/ai/types";

interface ConsensusScorecardCardProps {
  bars: SimpleBar[];
  symbol: string;
  timeframe: string;
  activeSchool: AISchool;
  onSelectSchool: (school: AISchool) => void;
  locale: "ar" | "en";
  tx: (ar: string, en: string) => string;
}

export function ConsensusScorecardCard({
  bars,
  symbol,
  timeframe,
  activeSchool,
  onSelectSchool,
  locale,
  tx,
}: ConsensusScorecardCardProps) {
  const [expanded, setExpanded] = React.useState(
    activeSchool === "confluence" || activeSchool === "general"
  );
  React.useEffect(() => {
    setExpanded(activeSchool === "confluence" || activeSchool === "general");
  }, [activeSchool]);
  const [enabledSchools, setEnabledSchools] = React.useState<AISchool[]>([
    ...CONSENSUS_SCHOOLS,
  ]);
  const [filterOpen, setFilterOpen] = React.useState(false);

  const report = React.useMemo(() => {
    if (bars.length < 15) return null;
    return runMultiSchoolConsensus(bars, symbol, timeframe, enabledSchools);
  }, [bars, symbol, timeframe, enabledSchools]);

  if (!report) return null;

  const toggleSchool = (s: AISchool) => {
    setEnabledSchools((prev) => {
      if (prev.includes(s)) {
        return prev.length <= 2 ? prev : prev.filter((x) => x !== s);
      }
      return [...prev, s];
    });
  };

  const biasBadgeClass =
    report.overallBias === "bullish"
      ? "bg-up/15 text-up border-up/40"
      : report.overallBias === "bearish"
        ? "bg-down/15 text-down border-down/40"
        : "bg-amber-500/15 text-amber-400 border-amber-500/40";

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
          <span>{tx("إجماع المدارس التحليلية", "Multi-School Consensus")}</span>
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
            {report.overallBias} · {report.agreementPct}%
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

      {expanded && (
        <div className="space-y-2 pt-1 border-t border-border/50">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-muted">
              {tx(
                `${report.votes.length} مدرسة مفعّلة`,
                `${report.votes.length} active schools`
              )}
            </span>
            <button
              type="button"
              onClick={() => setFilterOpen((v) => !v)}
              className="text-accent hover:underline"
            >
              {filterOpen
                ? tx("إخفاء التخصيص", "Done")
                : tx("تخصيص المدارس", "Configure")}
            </button>
          </div>

          {filterOpen && (
            <div className="flex flex-wrap gap-1 p-1.5 rounded-lg bg-surface-2/60 border border-border/60">
              {CONSENSUS_SCHOOLS.map((s) => {
                const on = enabledSchools.includes(s);
                return (
                  <button
                    key={s}
                    type="button"
                    onClick={() => toggleSchool(s)}
                    className={`px-1.5 py-0.5 rounded text-[10px] font-mono uppercase border ${
                      on
                        ? "border-accent/50 bg-accent/15 text-accent"
                        : "border-border/50 text-muted opacity-60"
                    }`}
                  >
                    {s}
                  </button>
                );
              })}
            </div>
          )}

          {/* Matrix Grid */}
          <div className="grid grid-cols-2 gap-1">
            {report.votes.map((v) => {
              const isSelected = activeSchool === v.school;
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
                  onClick={() => onSelectSchool(v.school)}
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

          {/* Explicit Conflicts */}
          {report.conflicts.length > 0 && (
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
