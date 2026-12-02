"use client";

import * as React from "react";
import { useBinanceTickers } from "@/lib/use-binance-tickers";
import { useChartStore } from "@/lib/store";
import { KLineChartAdapter } from "@/components/chart/KLineChartAdapter";
import { PanelLeft } from "lucide-react";

interface MarketClientProps {
  symbol: string;
}

export default function MarketClient({ symbol }: MarketClientProps) {
  const { tickers } = useBinanceTickers();
  const ticker = tickers.find((t) => t.symbol === symbol);
  const { chartType } = useChartStore();
  const { setSymbol } = useChartStore();

  const volumeStr = ticker?.volume.toLocaleString(undefined, {
    maximumFractionDigits: 2,
  });

  if (!ticker) {    return (
      <div className="flex h-dvh flex-col items-center justify-center">
        <div className="text-center">
          <h1 className="text-2xl font-bold text-text">رمز غير موجود / Symbol not found</h1>
          <p className="text-muted mt-2">{symbol}</p>
        </div>
      </div>
    );
  }

  const up = ticker.priceChangePercent >= 0;

  return (
    <div className="flex h-dvh flex-col overflow-x-clip">
      <header className="h-12 border-b border-border bg-surface flex items-center justify-between px-4 shrink-0">
        <div className="flex items-center gap-2">
          <button
            className="w-8 h-8 rounded border border-border bg-surface-2 flex items-center justify-center text-muted hover:text-text"
            onClick={() => {
              window.location.href = "/markets";
            }}
            aria-label="رجوع / Back"
          >
            <PanelLeft className="w-4 h-4" />
          </button>
          <div className="flex flex-col">
            <span className="font-bold text-text font-mono">{ticker.symbol}</span>
            <span className="text-xs text-muted">Binance Vision &middot; 24h</span>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => {
              setSymbol(ticker.symbol);
              window.location.href = "/chart";
            }}
            className="w-10 h-10 rounded border border-border bg-surface flex items-center justify-center text-muted hover:text-text"
            title="فتح في الرسم البياني / Open in Chart"
            aria-label="Open in Chart"
          >
            <PanelLeft className="w-4 h-4" />
          </button>
        </div>
      </header>

      <div className="flex-1 flex overflow-hidden">
        <aside className="w-80 border-r border-border bg-surface-2 shrink-0 flex flex-col p-4 overflow-y-auto">
          <div className="space-y-4">
            <div>
              <h3 className="text-xs font-semibold text-muted uppercase tracking-wider mb-2">
                السعر الحالي / Current Price
              </h3>
              <div className="flex items-baseline gap-1">
                <span className="text-2xl font-bold text-text font-mono">{ticker.lastPrice.toFixed(4)}</span>
                <span className={`text-lg font-medium ${up ? "text-up" : "text-down"}`}>
                  {up ? "+" : ""}{ticker.priceChangePercent.toFixed(2)}%
                </span>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Stat label="أعلى 24س / 24h High" value={ticker.highPrice.toFixed(4)} />
              <Stat label="أدنى 24س / 24h Low" value={ticker.lowPrice.toFixed(4)} />
              <Stat label="التغيير / Change" value={ticker.priceChange.toFixed(4)} />
              <Stat label="الحجم / Volume" value={volumeStr ?? "0"} />
            </div>
            <div className="pt-3 border-t border-border">
              <h3 className="text-xs font-semibold text-muted uppercase tracking-wider mb-2">
                الخلفية الفنية / Technical Summary
              </h3>
              <div className="space-y-2 text-xs text-muted">
                <div className="flex justify-between">
                  <span>الاتجاه / Trend</span>
                  <span className={`font-medium ${up ? "text-up" : "text-down"}`}>
                    {up ? "صاعد / Bullish" : "هابط / Bearish"}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>زخم / Momentum</span>
                  <span className="font-medium">
                    {Math.abs(ticker.priceChangePercent) > 3 ? "قوي / Strong" : "محايد / Neutral"}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>سيولة / Liquidity</span>
                  <span className="font-medium">
                    {ticker.quoteVolume > 100000000 ? "عالية / High" : "معتدلة / Moderate"}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </aside>

        <main className="flex-1 min-w-0 relative bg-surface">
          <div className="absolute inset-0 flex items-center justify-center p-4">
            <KLineChartAdapter symbol={symbol} interval="1h" height={420} chartType={chartType} />
          </div>
        </main>
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col">
      <span className="text-xs text-muted">{label}</span>
      <span className="text-sm text-text font-mono">{value}</span>
    </div>
  );
}
