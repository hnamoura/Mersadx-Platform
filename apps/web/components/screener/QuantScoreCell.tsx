"use client";

import * as React from "react";
import { useLocale } from "@/lib/locale";
import {
  formatNullablePercent,
  formatRankPct,
  formatSignedAtr,
  formatZScore,
  getArchetypeLabel,
  getFeatureLabel,
  getIgnitionBadge,
  getRegimeMeta,
  isFiniteNumber,
  type ScreenerCoinIntelligence,
} from "@/lib/screener-intelligence";

export interface QuantScoreCellProps {
  intel: ScreenerCoinIntelligence | null | undefined;
  onInspectDrivers?: (
    e: React.MouseEvent<HTMLButtonElement>,
    intel: ScreenerCoinIntelligence
  ) => void;
}

export function SignalDirectionProb({
  intel,
}: {
  intel: ScreenerCoinIntelligence | null | undefined;
}) {
  if (!intel) {
    return (
      <span dir="ltr" className="font-mono tabular-nums text-xs text-muted whitespace-nowrap">
        —
      </span>
    );
  }
  const {
    direction,
    is_actionable: isActionable,
    pre_move_stage: preMoveStage,
    building_direction: buildingDirection,
    candidate_direction: candidateDirection,
  } = intel.signal_state;
  const effectiveDir =
    !isActionable && preMoveStage === "building"
      ? buildingDirection ?? candidateDirection ?? direction
      : direction;
  const probPct = isFiniteNumber(intel.quant.win_prob_active)
    ? Math.round(intel.quant.win_prob_active * 100)
    : null;
  const symbol = effectiveDir === "long" ? "▲" : effectiveDir === "short" ? "▼" : "●";
  const colorClass =
    effectiveDir === "long"
      ? "text-up"
      : effectiveDir === "short"
        ? "text-down"
        : "text-muted";

  return (
    <span
      dir="ltr"
      className={`font-mono tabular-nums text-xs font-semibold whitespace-nowrap ${colorClass}`}
    >
      {symbol} {probPct !== null ? `${probPct}%` : "—"}
    </span>
  );
}

export function TransitionBadge({
  transition,
}: {
  transition: ScreenerCoinIntelligence["signal_state"]["transition"] | undefined;
}) {
  const { tx } = useLocale();
  if (transition === "entered") {
    return (
      <span className="px-1.5 py-0.5 rounded border border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 text-[10px] font-bold whitespace-nowrap">
        {tx("جديد", "NEW")}
      </span>
    );
  }
  if (transition === "flipped") {
    return (
      <span className="px-1.5 py-0.5 rounded border border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[10px] font-bold whitespace-nowrap">
        {tx("انقلب", "FLIP")}
      </span>
    );
  }
  return null;
}

export function BuildingBadge({
  symbol,
  stage,
  direction,
}: {
  symbol: string;
  stage: ScreenerCoinIntelligence["signal_state"]["pre_move_stage"] | undefined;
  direction?: "long" | "short" | null;
}) {
  const { tx } = useLocale();
  if (stage !== "building") return null;
  // Strictly amber for watch-only BUILDING so it never looks like confirmed emerald signals
  const colorClass = "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/35";
  const label =
    direction === "long"
      ? tx("▲ شراء · تشكّل", "▲ Long · BUILDING")
      : direction === "short"
        ? tx("▼ بيع · تشكّل", "▼ Short · BUILDING")
        : tx("مراقبة · تشكّل", "WATCH · BUILDING");

  return (
    <span
      data-testid={`building-pill-${symbol}`}
      className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold whitespace-nowrap ${colorClass}`}
    >
      {label}
    </span>
  );
}

export function RegimePill({
  intel,
}: {
  intel: ScreenerCoinIntelligence | null | undefined;
}) {
  const { locale } = useLocale();
  if (!intel) {
    return <span className="text-xs text-muted whitespace-nowrap">—</span>;
  }
  const domKey = intel.signal_state.dominant_regime;
  const meta = getRegimeMeta(domKey);
  const rawProb = intel.regime_probs?.[domKey];
  const probText = isFiniteNumber(rawProb)
    ? formatNullablePercent(rawProb * 100, 0, false)
    : "—";

  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[11px] font-medium whitespace-nowrap ${meta.pillClass}`}
    >
      <span>{locale === "ar" ? meta.labelAr : meta.labelEn}</span>
      <span dir="ltr" className="font-mono tabular-nums text-[10px]">
        {probText}
      </span>
    </span>
  );
}

export function QuantScoreCell({
  intel,
  onInspectDrivers,
}: QuantScoreCellProps) {
  const { locale, tx } = useLocale();
  const [hovered, setHovered] = React.useState(false);

  if (!intel) {
    return (
      <span dir="ltr" className="font-mono tabular-nums text-xs text-muted whitespace-nowrap">
        —
      </span>
    );
  }

  const {
    direction,
    is_actionable: isActionable,
    pre_move_stage: preMoveStage,
    building_direction: buildingDirection,
    candidate_direction: candidateDirection,
    transition,
  } = intel.signal_state;
  const isBuilding = !isActionable && preMoveStage === "building";
  const resolvedBuildingDir: "long" | "short" | null = isBuilding
    ? buildingDirection ?? candidateDirection ?? null
    : null;
  const displayDir = isBuilding && resolvedBuildingDir ? resolvedBuildingDir : direction;
  const ev = intel.quant.expected_value_atr;
  const evClass =
    displayDir === "long"
      ? isActionable
        ? "text-emerald-700 dark:text-emerald-400 font-bold"
        : "text-up"
      : displayDir === "short"
        ? isActionable
          ? "text-rose-700 dark:text-rose-400 font-bold"
          : "text-down"
        : "text-muted";

  const wrapperClass = isActionable
    ? direction === "short"
      ? "border-rose-500/45 bg-rose-500/10"
      : "border-emerald-500/45 bg-emerald-500/10"
    : "border-border bg-surface-2 hover:border-accent/50";

  const sr = intel.setup_ranking ?? null;
  const rankVal =
    sr?.setup_rank ??
    (isFiniteNumber(intel.signal_state.setup_rank) ? intel.signal_state.setup_rank : null);
  const scoreVal =
    sr?.setup_score ??
    (isFiniteNumber(intel.signal_state.setup_score) ? intel.signal_state.setup_score : null);
  const ignStatus = sr?.ignition_status ?? intel.signal_state.ignition_status ?? null;
  const ignBadge = ignStatus ? getIgnitionBadge(ignStatus, locale) : null;
  const archVal = sr?.setup_archetype ?? intel.signal_state.setup_archetype ?? null;
  const top3 = intel.top_drivers.slice(0, 3);

  return (
    <div
      className="relative inline-block"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <button
        type="button"
        data-testid={`quant-score-btn-${intel.symbol}`}
        onClick={(e) => {
          e.stopPropagation();
          onInspectDrivers?.(e, intel);
        }}
        className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md border transition-colors cursor-pointer whitespace-nowrap ${wrapperClass}`}
        aria-label={tx(
          `تقييم ${intel.symbol} الكمي — اضغط لعرض المحركات`,
          `${intel.symbol} quant score — click to inspect drivers`
        )}
      >
        {isActionable && (
          <span
            data-testid={`actionable-pulse-${intel.symbol}`}
            className={`w-1.5 h-1.5 rounded-full shrink-0 animate-pulse ${
              direction === "short" ? "bg-rose-500" : "bg-emerald-500"
            }`}
          />
        )}
        {rankVal !== null && (
          <span
            dir="ltr"
            data-testid={`quant-rank-${intel.symbol}`}
            className={`px-1 py-0.2 rounded border font-mono tabular-nums text-[10px] font-bold whitespace-nowrap ${
              rankVal <= 3
                ? "border-accent/50 bg-accent/15 text-accent"
                : "border-border bg-surface text-muted"
            }`}
          >
            #{rankVal}
          </span>
        )}
        <SignalDirectionProb intel={intel} />
        <span dir="ltr" className={`font-mono tabular-nums text-xs ${evClass}`}>
          {formatSignedAtr(ev)}
        </span>
        {scoreVal !== null && (
          <span
            dir="ltr"
            className="font-mono tabular-nums text-[10px] font-semibold text-muted"
          >
            {Math.round(scoreVal)}
          </span>
        )}
        {ignBadge && (
          <span
            title={ignBadge.label}
            className="text-[10px] leading-none whitespace-nowrap"
          >
            {ignBadge.icon}
          </span>
        )}
        {archVal && (
          <span className="hidden xl:inline text-[10px] text-muted font-medium whitespace-nowrap">
            {getArchetypeLabel(archVal, locale)}
          </span>
        )}
        {isBuilding && (
          <BuildingBadge
            symbol={intel.symbol}
            stage={preMoveStage}
            direction={resolvedBuildingDir}
          />
        )}
        <TransitionBadge transition={transition} />
      </button>

      {hovered && top3.length > 0 && (
        <div
          role="tooltip"
          className="hidden sm:block absolute z-30 top-full mt-1.5 end-0 w-72 rounded-lg bg-surface border border-border shadow-2xl p-2.5 text-start pointer-events-none"
        >
          <div className="text-[10px] font-semibold text-muted mb-1.5">
            {tx("أبرز 3 محركات إحصائية", "Top 3 Statistical Drivers")}
          </div>
          <div className="space-y-1">
            {top3.map((d) => (
              <div
                key={d.feature}
                className="flex items-center justify-between gap-2 text-[11px]"
              >
                <span className="text-text truncate">
                  {getFeatureLabel(d.feature, locale, d)}
                </span>
                <span
                  dir="ltr"
                  className="font-mono tabular-nums text-[10px] text-muted whitespace-nowrap shrink-0"
                >
                  {formatZScore(d.z_score)} · R{formatRankPct(d.market_rank)} ·{" "}
                  <strong
                    className={d.contribution_atr >= 0 ? "text-up" : "text-down"}
                  >
                    {formatSignedAtr(d.contribution_atr, 2)}
                  </strong>
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
