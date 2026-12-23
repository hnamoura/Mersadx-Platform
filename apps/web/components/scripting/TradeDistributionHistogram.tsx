"use client";

import * as React from "react";
import type { StrategyTrade } from "@/lib/scripting/mersadscript/evaluator";
import {
  computeTradeDistributionHistogram,
  type HistogramBin,
  type HistogramMode,
} from "@/lib/strategy-analytics";
import { useLocale } from "@/lib/locale";

export interface TradeDistributionHistogramProps {
  trades: readonly StrategyTrade[];
  initialMode?: HistogramMode;
  selectedBinIndex?: number | null;
  onSelectBin?: (bin: HistogramBin | null) => void;
  compact?: boolean;
}

export const TradeDistributionHistogram: React.FC<TradeDistributionHistogramProps> = ({
  trades,
  initialMode = "pnlPct",
  selectedBinIndex = null,
  onSelectBin,
  compact = false,
}) => {
  const { tx } = useLocale();
  const [mode, setMode] = React.useState<HistogramMode>(initialMode);
  const [hoveredBin, setHoveredBin] = React.useState<HistogramBin | null>(null);

  const data = React.useMemo(
    () => computeTradeDistributionHistogram(trades, mode),
    [trades, mode]
  );

  const width = 320;
  const height = compact ? 92 : 112;
  const padX = 12;
  const padTop = 10;
  const padBottom = 18;
  const plotW = width - padX * 2;
  const plotH = height - padTop - padBottom;

  const zeroX = padX + (data.zeroBinPositionPct / 100) * plotW;

  const formatStat = (v: number) => {
    const sign = v > 0 ? "+" : "";
    return mode === "pnlPct" ? `${sign}${v.toFixed(2)}%` : `${sign}${v.toFixed(2)}R`;
  };

  return (
    <div
      data-testid="strategy-trade-histogram"
      className="rounded-lg glass-surface border border-border p-2.5 space-y-2 text-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="font-semibold text-text">
            {tx("توزيع نتائج الصفقات", "Trade Distribution")}
          </span>
          {data.totalTrades > 0 && (
            <span className="text-[11px] text-muted tabular-nums">
              {hoveredBin
                ? `${hoveredBin.label} · ${hoveredBin.count} (${hoveredBin.pctOfTrades.toFixed(1)}%)`
                : `${tx("المتوسط", "Mean")} ${formatStat(data.mean)} · ${tx("الوسيط", "Med")} ${formatStat(data.median)}`}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            data-testid="histogram-mode-pnl"
            aria-pressed={mode === "pnlPct"}
            onClick={() => {
              setMode("pnlPct");
              setHoveredBin(null);
            }}
            className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors ${
              mode === "pnlPct" ? "glass-chip-active" : "glass-chip text-muted hover:text-text"
            }`}
          >
            PnL %
          </button>
          <button
            type="button"
            data-testid="histogram-mode-r"
            aria-pressed={mode === "rMultiple"}
            onClick={() => {
              setMode("rMultiple");
              setHoveredBin(null);
            }}
            className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors ${
              mode === "rMultiple" ? "glass-chip-active" : "glass-chip text-muted hover:text-text"
            }`}
          >
            {tx("مضاعف R", "R-Multiple")}
          </button>
        </div>
      </div>

      {data.totalTrades === 0 ? (
        <div className="py-5 text-center text-muted">
          {tx("لا توجد صفقات مغلقة لعرض التوزيع.", "No closed trades to display distribution.")}
        </div>
      ) : (
        <div className="space-y-1">
          <div dir="ltr">
            <svg
              viewBox={`0 0 ${width} ${height}`}
              className="w-full block overflow-visible"
              style={{ height: `${height}px` }}
              role="img"
              aria-label={tx("مدرج تكراري لتوزيع نتائج الصفقات", "Trade PnL distribution histogram")}
            >
              {/* Baseline */}
              <line
                x1={padX}
                y1={padTop + plotH}
                x2={padX + plotW}
                y2={padTop + plotH}
                stroke="currentColor"
                strokeOpacity="0.2"
                strokeWidth="1"
              />

              {/* Zero reference line */}
              <line
                x1={zeroX}
                y1={padTop - 2}
                x2={zeroX}
                y2={padTop + plotH + 2}
                stroke="currentColor"
                strokeOpacity="0.45"
                strokeDasharray="3 3"
                strokeWidth="1"
              />

              {/* Histogram bars */}
              {data.bins.map((bin, idx) => {
                const count = Math.max(1, data.bins.length);
                const slotW = plotW / count;
                const barW = Math.max(3, slotW - 3);
                const x = padX + idx * slotW + 1.5;
                const h =
                  data.maxBinCount > 0 ? (bin.count / data.maxBinCount) * plotH : 0;
                const y = padTop + plotH - h;
                const isSelected = selectedBinIndex === bin.index;
                const isHovered = hoveredBin?.index === bin.index;
                const fill = bin.isPositive ? "#22c55e" : "#ef4444";
                const opacity =
                  bin.count === 0 ? 0.08 : isSelected || isHovered ? 0.95 : 0.72;

                return (
                  <g key={bin.index}>
                    <rect
                      data-testid={`histogram-bin-${bin.index}`}
                      x={x}
                      y={bin.count > 0 ? y : padTop + plotH - 1}
                      width={barW}
                      height={bin.count > 0 ? Math.max(2, h) : 1}
                      rx={2}
                      fill={fill}
                      fillOpacity={opacity}
                      stroke={isSelected ? "currentColor" : "none"}
                      strokeWidth={isSelected ? 1.2 : 0}
                      className={bin.count > 0 && onSelectBin ? "cursor-pointer transition-opacity" : "transition-opacity"}
                      onMouseEnter={() => setHoveredBin(bin)}
                      onMouseLeave={() => setHoveredBin(null)}
                      onClick={() => {
                        if (!onSelectBin || bin.count === 0) return;
                        onSelectBin(isSelected ? null : bin);
                      }}
                    >
                      <title>{`${bin.label}: ${bin.count} (${bin.pctOfTrades.toFixed(1)}%)`}</title>
                    </rect>
                    {bin.count > 0 && h >= 12 && (
                      <text
                        x={x + barW / 2}
                        y={Math.max(padTop + 8, y - 3)}
                        textAnchor="middle"
                        fill="currentColor"
                        fillOpacity="0.65"
                        fontSize="8"
                        className="tabular-nums pointer-events-none"
                      >
                        {bin.count}
                      </text>
                    )}
                  </g>
                );
              })}

              {/* X-axis min / zero / max labels */}
              <text
                x={padX}
                y={height - 3}
                textAnchor="start"
                fill="currentColor"
                fillOpacity="0.55"
                fontSize="8.5"
                className="tabular-nums"
              >
                {data.bins[0]?.label.split("..")[0] ?? ""}
              </text>
              {data.zeroBinPositionPct > 12 && data.zeroBinPositionPct < 88 && (
                <text
                  x={zeroX}
                  y={height - 3}
                  textAnchor="middle"
                  fill="currentColor"
                  fillOpacity="0.7"
                  fontSize="8.5"
                  className="tabular-nums"
                >
                  {mode === "pnlPct" ? "0%" : "0R"}
                </text>
              )}
              <text
                x={padX + plotW}
                y={height - 3}
                textAnchor="end"
                fill="currentColor"
                fillOpacity="0.55"
                fontSize="8.5"
                className="tabular-nums"
              >
                {data.bins[data.bins.length - 1]?.label.split("..")[1] ?? ""}
              </text>
            </svg>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted tabular-nums">
            <div className="flex flex-wrap items-center gap-3">
              <span>
                {tx("الانحراف:", "StdDev:")}{" "}
                <strong className="text-text">{formatStat(data.stdDev)}</strong>
              </span>
              {mode === "rMultiple" && (
                <span className="text-[10px]">
                  {data.rUnitBasis === "avgLoss"
                    ? tx("1R = متوسط الخسارة", "1R = Avg Loss")
                    : tx("1R = 1% (بدون خسائر)", "1R = 1% (no losses)")}
                </span>
              )}
            </div>
            {onSelectBin && (
              <span className="text-[10px]">
                {tx("انقر على عمود لتصفية الصفقات", "Click a bar to filter trades")}
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
