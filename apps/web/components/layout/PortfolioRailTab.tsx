"use client";

import * as React from "react";
import Link from "next/link";
import { Download, Trash2 } from "lucide-react";
import { formatAssetPrice } from "@mersadx/shared";
import { AssetIcon } from "@/components/ui/AssetIcon";
import { useLocale } from "@/lib/locale";
import { useChartStore } from "@/lib/store";
import {
  computePortfolioSummary,
  formatPortfolioCsv,
  type SimpleQuote,
} from "@/lib/portfolio-utils";

interface PortfolioRailTabProps {
  activeSymbol: string;
  getQuote: (sym: string) => SimpleQuote | null;
}

export const PortfolioRailTab: React.FC<PortfolioRailTabProps> = ({
  activeSymbol,
  getQuote,
}) => {
  const { tx } = useLocale();
  const {
    portfolioEntries: portfolio,
    addPortfolioEntry,
    removePortfolioEntry,
  } = useChartStore();

  const [pfSymbol, setPfSymbol] = React.useState("");
  const [pfQty, setPfQty] = React.useState("");
  const [pfBuy, setPfBuy] = React.useState("");

  const railSummary = React.useMemo(
    () => computePortfolioSummary(portfolio, getQuote),
    [portfolio, getQuote]
  );
  const openPortfolio = railSummary.openLots;
  const totalVal = railSummary.totalValue;
  const totalPnl = railSummary.unrealizedPnl;
  const totalPct = railSummary.unrealizedPnlPct;
  const realizedPnl = railSummary.realizedPnl;

  // Compute weighted-average summary per symbol when multiple buy lots exist
  const multiLotSymbols = React.useMemo(() => {
    const bySymbol = new Map<string, { qty: number; cost: number; lots: typeof portfolio }>();
    for (const lot of openPortfolio) {
      const prev = bySymbol.get(lot.symbol) ?? { qty: 0, cost: 0, lots: [] };
      prev.qty += lot.qty;
      prev.cost += lot.qty * lot.buyPrice;
      prev.lots.push(lot);
      bySymbol.set(lot.symbol, prev);
    }
    return Array.from(bySymbol.entries()).filter(([, g]) => g.lots.length > 1);
  }, [openPortfolio]);

  return (
    <div className="flex-1 flex flex-col overflow-hidden text-xs space-y-2">
      <div className="flex items-center justify-between px-1">
        <span className="font-semibold text-muted">{tx("محفظتي", "My Portfolio")}</span>
        <div className="flex items-center gap-1">
          <Link
            href="/portfolio"
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-border bg-surface-2 text-xs text-accent hover:border-accent"
          >
            {tx("لوحة المحفظة", "Full view")}
          </Link>
          {portfolio.length > 0 && (
            <button
              type="button"
              onClick={() => {
                const csv = formatPortfolioCsv(portfolio, getQuote);
                const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
                const url = URL.createObjectURL(blob);
                const a = document.createElement("a");
                a.href = url;
                a.download = "mersadx-portfolio.csv";
                a.click();
                URL.revokeObjectURL(url);
              }}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-border bg-surface-2 text-xs text-accent hover:border-accent"
            >
              <Download className="w-3.5 h-3.5" />
              <span>CSV</span>
            </button>
          )}
        </div>
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const sym = (pfSymbol || activeSymbol).trim().toUpperCase();
          const qty = Number(pfQty);
          const buyPrice = Number(pfBuy);
          if (!sym || !Number.isFinite(qty) || qty <= 0 || !Number.isFinite(buyPrice) || buyPrice <= 0) {
            return;
          }
          addPortfolioEntry({ symbol: sym, qty, buyPrice });
          setPfQty("");
          setPfBuy("");
        }}
        className="grid grid-cols-3 gap-1 p-1.5 rounded border border-border bg-surface-2"
      >
        <input
          value={pfSymbol}
          onChange={(e) => setPfSymbol(e.target.value)}
          placeholder={activeSymbol}
          className="rounded border border-border bg-surface px-1.5 py-1 text-xs font-mono outline-none"
        />
        <input
          type="number"
          step="any"
          value={pfQty}
          onChange={(e) => setPfQty(e.target.value)}
          placeholder={tx("الكمية", "Qty")}
          className="rounded border border-border bg-surface px-1.5 py-1 text-xs font-mono outline-none"
        />
        <div className="flex gap-1">
          <input
            type="number"
            step="any"
            value={pfBuy}
            onChange={(e) => setPfBuy(e.target.value)}
            placeholder={tx("سعر", "Buy")}
            className="w-full min-w-0 rounded border border-border bg-surface px-1.5 py-1 text-xs font-mono outline-none"
          />
          <button
            type="submit"
            className="px-2 rounded bg-accent text-white text-xs shrink-0"
          >
            +
          </button>
        </div>
      </form>

      <div className="flex-1 overflow-y-auto space-y-1.5">
        {portfolio.length > 0 && (
          <div dir="ltr" className="p-2 rounded border border-border bg-surface-2 space-y-0.5 font-mono text-xs">
            <div className="flex items-center justify-between">
              <span className="text-text font-semibold">${totalVal.toFixed(2)}</span>
              <span className={totalPnl >= 0 ? "text-up" : "text-down"}>
                {totalPnl >= 0 ? "+" : ""}${totalPnl.toFixed(2)} ({totalPct.toFixed(2)}%)
              </span>
            </div>
            {railSummary.closedLots.length > 0 && (
              <div className="flex items-center justify-between text-muted">
                <span>{tx("محقق", "Realized")}</span>
                <span className={realizedPnl >= 0 ? "text-up" : "text-down"}>
                  {realizedPnl >= 0 ? "+" : ""}${realizedPnl.toFixed(2)}
                </span>
              </div>
            )}
          </div>
        )}
        {multiLotSymbols.length > 0 && (
          <div className="space-y-1">
            {multiLotSymbols.map(([sym, grp]) => {
              const avgBuy = grp.qty > 0 ? grp.cost / grp.qty : 0;
              const cur = getQuote(sym)?.price ?? avgBuy;
              const val = cur * grp.qty;
              const pnlPct = avgBuy > 0 ? ((cur - avgBuy) / avgBuy) * 100 : 0;
              return (
                <div
                  key={`avg-${sym}`}
                  className="px-2 py-1 rounded border border-accent/30 bg-accent/5 flex items-center justify-between text-xs font-mono"
                >
                  <span className="text-text font-semibold">
                    {sym} ({grp.lots.length}× {tx("متوسط", "avg")} @ {formatAssetPrice(avgBuy, sym)})
                  </span>
                  <span dir="ltr" className={pnlPct >= 0 ? "text-up" : "text-down"}>
                    ${val.toFixed(2)} ({pnlPct >= 0 ? "+" : ""}
                    {pnlPct.toFixed(2)}%)
                  </span>
                </div>
              );
            })}
          </div>
        )}
        {openPortfolio.length === 0 ? (
          <div className="py-6 text-center text-muted">
            {tx("أضف ممتلكاتك لمتابعة الربح والخسارة الحية", "Add holdings to track live PnL")}
          </div>
        ) : (
          openPortfolio.map((h) => {
            const cur = getQuote(h.symbol)?.price ?? h.buyPrice;
            const val = cur * h.qty;
            const pnl = (cur - h.buyPrice) * h.qty;
            const pnlPct = h.buyPrice > 0 ? ((cur - h.buyPrice) / h.buyPrice) * 100 : 0;
            const sharePct = totalVal > 0 ? (val / totalVal) * 100 : 0;
            return (
              <div
                key={h.id}
                className="p-2 rounded border border-border/60 bg-surface-2/60 flex items-center justify-between gap-2"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <AssetIcon symbol={h.symbol} size={20} />
                  <div className="min-w-0">
                    <div className="font-mono font-semibold text-text">
                      {h.symbol} · {sharePct.toFixed(0)}%
                    </div>
                    <div dir="ltr" className="text-xs font-mono text-muted">
                      {h.qty} @ {h.buyPrice} → {formatAssetPrice(cur, h.symbol)}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <div dir="ltr" className="text-end font-mono">
                    <div className="text-text">${val.toFixed(2)}</div>
                    <div className={`text-xs ${pnl >= 0 ? "text-up" : "text-down"}`}>
                      {pnl >= 0 ? "+" : ""}
                      {pnlPct.toFixed(2)}%
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => removePortfolioEntry(h.id)}
                    className="min-w-7 min-h-7 flex items-center justify-center text-muted hover:text-down"
                    aria-label={tx("حذف", "Delete")}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
