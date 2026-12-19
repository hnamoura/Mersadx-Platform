"use client";

import * as React from "react";
import { X } from "lucide-react";
import {
  formatAssetPrice,
  formatSignedPercent,
  stripSymbolWorkspaceTag,
  type TickerView,
} from "@mersadx/shared";
import { useLocale } from "@/lib/locale";

interface ChartFloatingPipProps {
  pipSymbols: string[];
  symbol: string;
  liveFloatPrice: number | null;
  allTickers: TickerView[];
  setSymbol: (sym: string) => void;
  addPipSymbol: (sym: string) => void;
  removePipSymbol: (sym: string) => void;
  onClose: () => void;
}

export const ChartFloatingPip: React.FC<ChartFloatingPipProps> = ({
  pipSymbols,
  symbol,
  liveFloatPrice,
  allTickers,
  setSymbol,
  addPipSymbol,
  removePipSymbol,
  onClose,
}) => {
  const { tx } = useLocale();
  const [pipDraftSym, setPipDraftSym] = React.useState("");

  return (
    <div
      data-testid="floating-pip-card"
      className="fixed bottom-12 end-6 z-50 w-64 rounded-xl border border-accent/60 bg-surface/95 backdrop-blur p-3 shadow-2xl space-y-2 text-xs"
    >
      <div className="flex items-center justify-between border-b border-border/70 pb-1">
        <span className="font-semibold text-text">
          {tx("نافذة الأسعار العائمة", "Floating Price PiP")} ({pipSymbols.length}/5)
        </span>
        <button
          type="button"
          onClick={onClose}
          className="text-muted hover:text-down"
          aria-label={tx("إغلاق", "Close")}
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
      <div className="space-y-1">
        {pipSymbols.slice(0, 5).map((ps) => {
          const clean = stripSymbolWorkspaceTag(ps).toUpperCase();
          const ticker = allTickers.find((x) => x.symbol === ps || x.symbol === clean);
          const px = ps === symbol ? liveFloatPrice ?? ticker?.lastPrice : ticker?.lastPrice;
          const pct = ticker?.priceChangePercent;
          return (
            <div
              key={ps}
              className="flex items-center justify-between gap-2 px-1.5 py-1 rounded bg-surface-2/60 hover:bg-surface-2"
            >
              <button
                type="button"
                onClick={() => setSymbol(ps)}
                className="font-mono font-semibold text-text hover:text-accent truncate"
              >
                {clean}
              </button>
              <div dir="ltr" className="flex items-center gap-1.5 font-mono tabular-nums shrink-0">
                <span className="text-text font-semibold">
                  {typeof px === "number" ? formatAssetPrice(px, ps) : "--"}
                </span>
                {typeof pct === "number" && (
                  <span className={pct >= 0 ? "text-up" : "text-down"}>
                    {formatSignedPercent(pct)}
                  </span>
                )}
                {pipSymbols.length > 1 && (
                  <button
                    type="button"
                    onClick={() => removePipSymbol(ps)}
                    className="text-muted hover:text-down"
                    aria-label={`Remove ${clean} from PiP`}
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
      {pipSymbols.length < 5 && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!pipDraftSym.trim()) return;
            addPipSymbol(pipDraftSym.trim().toUpperCase());
            setPipDraftSym("");
          }}
          className="flex items-center gap-1 pt-1"
        >
          <input
            type="text"
            value={pipDraftSym}
            onChange={(e) => setPipDraftSym(e.target.value.toUpperCase())}
            placeholder={tx("إضافة رمز (حتى 5)…", "Add symbol (up to 5)…")}
            className="flex-1 min-w-0 rounded border border-border bg-surface-2 px-2 py-1 text-xs font-mono text-text outline-none focus:border-accent"
          />
          <button type="submit" className="px-2 py-1 rounded bg-accent text-white text-xs">
            +
          </button>
        </form>
      )}
    </div>
  );
};
