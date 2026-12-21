"use client";

import * as React from "react";
import { Flag, X } from "lucide-react";
import { formatAssetPrice, formatSignedPercent } from "@mersadx/shared";
import { AssetIcon } from "@/components/ui/AssetIcon";
import { Sparkline } from "@/components/markets/Sparkline";

export interface WatchlistRowTicker {
  lastPrice: number;
  priceChangePercent: number;
}

export interface WatchlistRowProps {
  symbol: string;
  baseSymbol: string;
  workspaceTag?: string | null;
  sourceLabel: string;
  ticker?: WatchlistRowTicker;
  isSelected: boolean;
  flagColor?: string;
  draggable: boolean;
  canRemove: boolean;
  tx: (ar: string, en: string) => string;
  onDragStart: () => void;
  onDrop: () => void;
  onSelect: () => void;
  onToggleFlag: () => void;
  onRemove: () => void;
}

export const WatchlistRow: React.FC<WatchlistRowProps> = React.memo(
  function WatchlistRow({
    symbol,
    baseSymbol,
    workspaceTag,
    sourceLabel,
    ticker,
    isSelected,
    flagColor,
    draggable,
    canRemove,
    tx,
    onDragStart,
    onDrop,
    onSelect,
    onToggleFlag,
    onRemove,
  }) {
    const up = (ticker?.priceChangePercent ?? 0) >= 0;

    return (
      <div
        draggable={draggable}
        role="gridcell"
        onDragStart={onDragStart}
        onDragOver={(e) => e.preventDefault()}
        onDrop={onDrop}
        onClick={onSelect}
        className={`relative flex items-center justify-between gap-2 px-2 py-1.5 rounded-md cursor-pointer text-xs group select-none overflow-hidden transition-colors border-s-2 ${
          isSelected
            ? "border-s-accent bg-accent/12"
            : "border-s-transparent hover:border-s-accent/50 hover:bg-white/[0.045]"
        }`}
      >
        <div className="flex items-center gap-1.5 min-w-0 flex-1">
          <div className="relative shrink-0 w-5 h-5">
            <AssetIcon symbol={symbol} size={20} />
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleFlag();
              }}
              title={tx("تمييز الرمز بلون", "Toggle color flag")}
              aria-label={tx(`تمييز ${symbol}`, `Flag ${symbol}`)}
              className={`absolute -top-1 -start-1 w-4 h-4 rounded-full bg-surface border border-border/80 flex items-center justify-center shadow-sm text-muted hover:text-text transition-opacity ${
                flagColor
                  ? "opacity-100"
                  : "opacity-0 group-hover:opacity-100 focus:opacity-100"
              }`}
            >
              <Flag
                className="w-2.5 h-2.5"
                style={flagColor ? { color: flagColor, fill: flagColor } : undefined}
              />
            </button>
          </div>
          <div className="flex flex-col min-w-0 flex-1 overflow-hidden">
            <span className="text-text font-mono font-semibold flex items-center gap-1 min-w-0">
              <span className="truncate" dir="ltr">
                {baseSymbol}
              </span>
              {workspaceTag && (
                <span className="px-1 py-0 rounded bg-accent/15 text-accent text-xs font-bold shrink-0">
                  {workspaceTag}
                </span>
              )}
            </span>
            <span className="text-xs text-muted truncate">{sourceLabel}</span>
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <Sparkline symbol={symbol} compact trendHint={ticker?.priceChangePercent} />
          {ticker ? (
            <div
              className="flex flex-col items-end shrink-0 font-mono tabular-nums min-w-[52px]"
              dir="ltr"
            >
              <span className="text-text tabular-nums whitespace-nowrap">
                {formatAssetPrice(ticker.lastPrice, symbol)}
              </span>
              <span
                className={`text-xs tabular-nums whitespace-nowrap ${
                  up ? "text-up" : "text-down"
                }`}
              >
                {formatSignedPercent(ticker.priceChangePercent)}
              </span>
            </div>
          ) : (
            <span className="text-muted font-mono shrink-0 min-w-[52px] text-end">
              --
            </span>
          )}
          {canRemove && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onRemove();
              }}
              className="opacity-70 md:absolute md:end-1 md:top-1/2 md:-translate-y-1/2 md:opacity-0 md:pointer-events-none md:group-hover:opacity-100 md:group-hover:pointer-events-auto md:group-focus-within:opacity-100 md:group-focus-within:pointer-events-auto md:bg-surface-2/95 md:border md:border-border/60 md:shadow-sm w-7 h-7 rounded flex items-center justify-center shrink-0 text-muted hover:text-down transition-opacity"
              aria-label={`Remove ${symbol}`}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>
    );
  }
);
