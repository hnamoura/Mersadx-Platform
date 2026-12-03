"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { useBinanceTickers } from "@/lib/use-binance-tickers";
import { useChartStore } from "@/lib/store";
import { KLineChartAdapter } from "@/components/chart/KLineChartAdapter";
import { fetchMarketQuotes } from "@/lib/market-data";
import { detectAssetClass, isDelayedSymbol, type NonCryptoAssetClass } from "@mersadx/shared";
import { ArrowRight, BarChart3, Loader2 } from "lucide-react";

interface MarketClientProps {
  symbol: string;
}

export default function MarketClient({ symbol }: MarketClientProps) {
  const router = useRouter();
  const decodedSymbol = decodeURIComponent(symbol);
  const delayed = isDelayedSymbol(decodedSymbol);
  const assetClass = detectAssetClass(decodedSymbol);

  const { tickers, isLoading: cryptoLoading } = useBinanceTickers();
  const { chartType, setSymbol } = useChartStore();

  const quotesQuery = useQuery({
    queryKey: ["market-quotes", assetClass],
    queryFn: () => fetchMarketQuotes(assetClass as NonCryptoAssetClass),
    enabled: delayed,
  });

  const cryptoTicker = !delayed
    ? tickers.find((t) => t.symbol === decodedSymbol)
    : undefined;
  const delayedQuote = delayed
    ? quotesQuery.data?.find((q) => q.symbol.toUpperCase() === decodedSymbol.toUpperCase())
    : undefined;

  const isLoading = delayed ? quotesQuery.isLoading : cryptoLoading && tickers.length === 0;

  if (isLoading) {
    return (
      <div className="flex h-dvh flex-col items-center justify-center bg-surface text-muted gap-2">
        <Loader2 className="w-6 h-6 animate-spin text-accent" />
        <span className="text-sm">جاري تحميل بيانات {decodedSymbol}…</span>
      </div>
    );
  }

  const price = cryptoTicker?.lastPrice ?? delayedQuote?.price;
  const pct = cryptoTicker?.priceChangePercent ?? delayedQuote?.changePercent;
  const high = cryptoTicker?.highPrice ?? delayedQuote?.high;
  const low = cryptoTicker?.lowPrice ?? delayedQuote?.low;
  const change = cryptoTicker?.priceChange ?? delayedQuote?.change;
  const volume = cryptoTicker?.volume ?? delayedQuote?.volume;
  const quoteVolume = cryptoTicker?.quoteVolume ?? 0;

  if (price === undefined || pct === undefined) {
    return (
      <div className="flex h-dvh flex-col items-center justify-center bg-surface text-text gap-3">
        <h1 className="text-2xl font-bold">رمز غير موجود / Symbol not found</h1>
        <p className="text-muted font-mono">{decodedSymbol}</p>
        <button
          onClick={() => router.push("/markets")}
          className="px-4 py-2 rounded bg-accent text-white text-xs font-medium"
        >
          العودة للأسواق / Back to Markets
        </button>
      </div>
    );
  }

  const up = pct >= 0;
  const volumeStr = (volume ?? 0).toLocaleString(undefined, { maximumFractionDigits: 2 });

  return (
    <div className="flex h-dvh flex-col overflow-x-clip bg-surface text-text">
      <header className="h-12 border-b border-border bg-surface flex items-center justify-between px-4 shrink-0">
        <div className="flex items-center gap-3">
          <button
            className="w-8 h-8 rounded border border-border bg-surface-2 flex items-center justify-center text-muted hover:text-text"
            onClick={() => router.push("/markets")}
            aria-label="رجوع / Back"
          >
            <ArrowRight className="w-4 h-4" />
          </button>
          <div className="flex flex-col">
            <span className="font-bold text-text font-mono">{decodedSymbol}</span>
            <span className="text-xs text-muted">
              {delayed ? "Market Proxy · Delayed" : "Binance Vision · 24h Live"}
            </span>
          </div>
        </div>
        <button
          onClick={() => {
            setSymbol(decodedSymbol);
            router.push(`/chart?symbol=${encodeURIComponent(decodedSymbol)}`);
          }}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded border border-accent bg-accent/10 text-xs text-accent hover:bg-accent hover:text-white transition-colors"
          title="فتح في الرسم البياني / Open in Chart"
          aria-label="Open in Chart"
        >
          <BarChart3 className="w-4 h-4" />
          <span>فتح في الشارت / Open Chart</span>
        </button>
      </header>

      <div className="flex-1 flex flex-col md:flex-row overflow-hidden">
        <aside className="w-full md:w-80 border-b md:border-b-0 md:border-e border-border bg-surface-2 shrink-0 flex flex-col p-4 overflow-y-auto">
          <div className="space-y-4">
            <div>
              <h3 className="text-xs font-semibold text-muted uppercase tracking-wider mb-2">
                السعر الحالي / Current Price
              </h3>
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-bold text-text font-mono">
                  {price.toFixed(price >= 1 ? 2 : 5)}
                </span>
                <span className={`text-lg font-medium font-mono ${up ? "text-up" : "text-down"}`}>
                  {up ? "+" : ""}
                  {pct.toFixed(2)}%
                </span>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Stat label="أعلى 24س / 24h High" value={(high ?? price).toFixed(4)} />
              <Stat label="أدنى 24س / 24h Low" value={(low ?? price).toFixed(4)} />
              <Stat label="التغيير / Change" value={(change ?? 0).toFixed(4)} />
              <Stat label="الحجم / Volume" value={volumeStr} />
            </div>
            <div className="pt-3 border-t border-border">
              <h3 className="text-xs font-semibold text-muted uppercase tracking-wider mb-2">
                الملخص الفني / Summary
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
                  <span className="font-medium text-text">
                    {Math.abs(pct) > 3 ? "قوي / Strong" : "محايد / Neutral"}
                  </span>
                </div>
                {!delayed && (
                  <div className="flex justify-between">
                    <span>سيولة / Liquidity</span>
                    <span className="font-medium text-text">
                      {quoteVolume > 100000000 ? "عالية / High" : "معتدلة / Moderate"}
                    </span>
                  </div>
                )}
              </div>
            </div>
          </div>
        </aside>

        <main className="flex-1 min-w-0 relative bg-surface min-h-[320px]">
          <KLineChartAdapter
            symbol={decodedSymbol}
            interval="1h"
            chartType={chartType}
          />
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
