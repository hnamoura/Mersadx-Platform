"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { useBinanceTickers } from "@/lib/use-binance-tickers";
import { useChartStore, type Timeframe } from "@/lib/store";
import { useLocale } from "@/lib/locale";
import { KLineChartAdapter } from "@/components/chart/KLineChartAdapter";
import { OrderBookTape } from "@/components/chart/OrderBookTape";
import { MobileNav } from "@/components/layout/MobileNav";
import { AccountHeaderButton } from "@/components/auth/AccountHeaderButton";
import { AssetIcon } from "@/components/ui/AssetIcon";
import { fetchMarketQuotes, fetchMarketQuoteSingle, fetchMarketFundamentals, fetchMarketNews } from "@/lib/market-data";
import { fetchPerpFuturesInfo, type PerpFuturesInfo } from "@/lib/futures";
import { TechnicalGauge } from "@/components/markets/TechnicalGauge";
import {
  formatAssetPrice,
  formatCompactUsd,
  detectAssetClass,
  isDelayedSymbol,
  getCryptoSector,
  CRYPTO_ASSETS,
  type NonCryptoAssetClass,
} from "@mersadx/shared";
import { ArrowRight, BarChart3, Sun, Moon, RotateCw, Star } from "lucide-react";

interface MarketClientProps {
  symbol: string;
}

const MARKET_TIMEFRAMES: Timeframe[] = ["1m", "5m", "15m", "1h", "4h", "1d", "1w"];

export default function MarketClient({ symbol }: MarketClientProps) {
  const router = useRouter();
  const decodedSymbol = decodeURIComponent(symbol);
  const delayed = isDelayedSymbol(decodedSymbol);
  const assetClass = detectAssetClass(decodedSymbol);

  const { tickers, isLoading: cryptoLoading } = useBinanceTickers();
  const {
    chartType,
    setSymbol,
    theme,
    setTheme,
    watchlist,
    addToWatchlist,
    removeFromWatchlist,
    symbolNotes,
    setSymbolNote,
  } = useChartStore();
  const { locale, setLocale, tx } = useLocale();
  const [interval, setInterval] = React.useState<Timeframe>("1h");
  const [futuresInfo, setFuturesInfo] = React.useState<PerpFuturesInfo | null>(null);
  const [mobileTab, setMobileTab] = React.useState<"chart" | "overview" | "book">("chart");
  const note = symbolNotes[decodedSymbol] ?? "";

  const inWatchlist = watchlist.some((w) => w.symbol === decodedSymbol);

  const updateNote = (val: string) => {
    setSymbolNote(decodedSymbol, val);
  };

  React.useEffect(() => {
    if (delayed || !decodedSymbol) {
      setFuturesInfo(null);
      return;
    }
    const ctrl = new AbortController();
    let active = true;
    void fetchPerpFuturesInfo(decodedSymbol, ctrl.signal).then((info) => {
      if (active) setFuturesInfo(info);
    });
    return () => {
      active = false;
      ctrl.abort();
    };
  }, [delayed, decodedSymbol]);

  const relatedCoins = React.useMemo(() => {
    if (delayed) return [];
    const targetSector = getCryptoSector(decodedSymbol);
    return CRYPTO_ASSETS.filter(
      (a) =>
        a.symbol !== decodedSymbol &&
        (!targetSector || getCryptoSector(a.symbol) === targetSector)
    ).slice(0, 4);
  }, [delayed, decodedSymbol]);

  const quotesQuery = useQuery({
    queryKey: ["market-quotes", assetClass],
    queryFn: () => fetchMarketQuotes(assetClass as NonCryptoAssetClass),
    enabled: delayed,
    retry: 1,
  });

  const cryptoTicker = !delayed
    ? tickers.find((t) => t.symbol === decodedSymbol)
    : undefined;

  const singleQuoteQuery = useQuery({
    queryKey: ["market-quote-single", decodedSymbol, assetClass],
    queryFn: () => fetchMarketQuoteSingle(decodedSymbol, assetClass === "crypto" ? "crypto" : undefined),
    enabled: delayed
      ? !quotesQuery.isLoading && !quotesQuery.data?.some((q) => q.symbol.toUpperCase() === decodedSymbol.toUpperCase())
      : !cryptoTicker && !(cryptoLoading && tickers.length === 0),
    retry: 1,
  });

  const fundQuery = useQuery({
    queryKey: ["market-fundamentals", decodedSymbol],
    queryFn: () => fetchMarketFundamentals(decodedSymbol),
    enabled: delayed && (assetClass === "us" || /^[A-Z]{1,6}$/.test(decodedSymbol)),
    retry: 1,
  });

  const newsQuery = useQuery({
    queryKey: ["market-symbol-news", decodedSymbol],
    queryFn: () => fetchMarketNews(decodedSymbol),
    staleTime: 180_000,
    retry: 1,
  });

  const delayedQuote = delayed
    ? (quotesQuery.data?.find((q) => q.symbol.toUpperCase() === decodedSymbol.toUpperCase()) ?? singleQuoteQuery.data ?? undefined)
    : (!cryptoTicker ? (singleQuoteQuery.data ?? undefined) : undefined);

  const isLoading = delayed
    ? quotesQuery.isLoading || (singleQuoteQuery.isLoading && !delayedQuote)
    : (!cryptoTicker && singleQuoteQuery.isLoading && !delayedQuote) ||
      (cryptoLoading && tickers.length === 0 && !delayedQuote);

  if (isLoading) {
    return (
      <div className="flex h-dvh flex-col overflow-hidden bg-surface text-text">
        <header className="h-12 border-b border-border bg-surface flex items-center justify-between px-4 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded mx-skeleton" />
            <div className="space-y-1.5">
              <div className="h-3.5 w-24 rounded mx-skeleton" />
              <div className="h-2.5 w-32 rounded mx-skeleton" />
            </div>
          </div>
          <div className="h-7 w-40 rounded mx-skeleton" />
        </header>
        <div className="flex-1 flex flex-col lg:flex-row min-h-0">
          <aside className="w-full lg:w-80 border-b lg:border-b-0 lg:border-e border-border bg-surface-2 p-4 space-y-4">
            <div className="h-10 w-44 rounded-lg mx-skeleton" />
            <div className="grid grid-cols-2 gap-3">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={`sks-${i}`} className="h-11 rounded-lg mx-skeleton" />
              ))}
            </div>
            <div className="h-28 rounded-xl mx-skeleton" />
          </aside>
          <main className="flex-1 p-4">
            <div className="w-full h-full min-h-[280px] rounded-xl mx-skeleton" />
          </main>
        </div>
        <MobileNav />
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
      <div className="flex h-dvh flex-col items-center justify-center bg-surface text-text gap-3 p-4 text-center">
        <h1 className="text-2xl font-bold">
          {delayed && quotesQuery.isError
            ? tx("تعذر تحميل بيانات الرمز", "Failed to load market data")
            : tx("رمز غير موجود", "Symbol not found")}
        </h1>
        <p className="text-muted font-mono">{decodedSymbol}</p>
        <div className="flex items-center gap-2">
          {delayed && quotesQuery.isError && (
            <button
              onClick={() => void quotesQuery.refetch()}
              className="px-4 py-2 rounded border border-border bg-surface-2 text-text text-xs font-medium flex items-center gap-1.5 hover:border-accent"
            >
              <RotateCw className="w-3.5 h-3.5" />
              {tx("إعادة المحاولة", "Retry")}
            </button>
          )}
          <button
            onClick={() => router.push("/markets")}
            className="px-4 py-2 rounded bg-accent text-white text-xs font-medium hover:bg-accent-hover transition-colors"
          >
            {tx("العودة للأسواق", "Back to Markets")}
          </button>
        </div>
      </div>
    );
  }

  const up = pct >= 0;
  const volumeStr = (volume ?? 0).toLocaleString(undefined, { maximumFractionDigits: 2 });

  return (
    <div className="flex h-dvh flex-col overflow-x-clip bg-surface text-text">
      <header className="h-12 border-b border-border bg-surface flex items-center justify-between px-4 shrink-0 gap-2">
        <div className="flex items-center gap-3 min-w-0">
          <button
            className="w-8 h-8 rounded border border-border bg-surface-2 flex items-center justify-center text-muted hover:text-text shrink-0"
            onClick={() => router.push("/markets")}
            aria-label={tx("رجوع", "Back")}
            title={tx("العودة للأسواق", "Back to Markets")}
          >
            <ArrowRight className="w-4 h-4 rtl:rotate-0 ltr:rotate-180" />
          </button>
          <div className="flex items-center gap-2.5 min-w-0">
            <AssetIcon symbol={decodedSymbol} size={26} />
            <div className="flex flex-col min-w-0">
              <span className="font-bold text-text font-mono truncate">{decodedSymbol}</span>
              <span className="text-xs text-muted truncate">
                {delayed
                  ? tx("الأسواق العالمية · بيانات متأخرة", "Global Markets · 15m Delayed")
                  : tx("باينانس فيجن · مباشر 24س", "Binance Vision · 24h Live")}
              </span>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <div className="hidden sm:flex items-center rounded-lg border border-border bg-surface-2 p-0.5">
            {MARKET_TIMEFRAMES.map((tf) => (
              <button
                key={tf}
                type="button"
                onClick={() => setInterval(tf)}
                className={`px-2 py-0.5 rounded text-xs font-mono transition-colors ${
                  interval === tf
                    ? "bg-accent text-white font-semibold"
                    : "text-muted hover:text-text"
                }`}
              >
                {tf}
              </button>
            ))}
          </div>
          <select
            value={interval}
            onChange={(e) => setInterval(e.target.value as Timeframe)}
            aria-label="Timeframe"
            className="sm:hidden rounded border border-border bg-surface-2 px-2 py-1 text-xs text-text outline-none"
          >
            {MARKET_TIMEFRAMES.map((tf) => (
              <option key={tf} value={tf}>
                {tf}
              </option>
            ))}
          </select>
          <button
            onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
            className="rounded border border-border bg-surface-2 p-1.5 text-muted hover:text-text transition-colors"
            aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
            title={theme === "dark" ? tx("الوضع الفاتح", "Light mode") : tx("الوضع الداكن", "Dark mode")}
          >
            {theme === "dark" ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
          <button
            onClick={() => setLocale(locale === "ar" ? "en" : "ar")}
            className="rounded border border-border bg-surface-2 px-2 py-1 text-xs font-medium text-muted hover:text-text transition-colors"
            aria-label={locale === "ar" ? "Switch to English" : "Switch to Arabic"}
            title={locale === "ar" ? "English" : "العربية"}
          >
            {locale === "ar" ? "EN" : "AR"}
          </button>
          <AccountHeaderButton />
          <button
            onClick={() =>
              inWatchlist ? removeFromWatchlist(decodedSymbol) : addToWatchlist(decodedSymbol)
            }
            className={`rounded border p-1.5 transition-colors ${
              inWatchlist
                ? "border-amber-400/60 bg-amber-400/10 text-amber-400"
                : "border-border bg-surface-2 text-muted hover:text-text"
            }`}
            aria-label={tx("المفضلة في قائمة المراقبة", "Toggle watchlist star")}
            title={tx("إضافة/إزالة من قائمة المراقبة", "Toggle Watchlist")}
          >
            <Star className="w-4 h-4" fill={inWatchlist ? "currentColor" : "none"} />
          </button>
          <button
            onClick={() => {
              setSymbol(decodedSymbol);
              router.push(`/chart?symbol=${encodeURIComponent(decodedSymbol)}`);
            }}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded border border-accent bg-accent/10 text-xs text-accent hover:bg-accent hover:text-white transition-colors"
            title={tx("فتح في الرسم البياني", "Open in Chart")}
            aria-label={tx("فتح في الشارت", "Open in Chart")}
          >
            <BarChart3 className="w-4 h-4" />
            <span className="hidden sm:inline">{tx("فتح في الشارت", "Open Chart")}</span>
          </button>
        </div>
      </header>

      <div className="flex md:hidden border-b border-border bg-surface-2 px-3 py-1 gap-1 shrink-0">
        {(
          [
            { id: "chart", ar: "الشارت", en: "Chart" },
            { id: "overview", ar: "المقياس والبيانات", en: "Gauge & Info" },
            { id: "book", ar: "الأوامر والأخبار", en: "Book & News" },
          ] as const
        ).map((tb) => (
          <button
            key={tb.id}
            type="button"
            onClick={() => setMobileTab(tb.id)}
            className={`flex-1 py-1.5 rounded text-xs font-medium transition-colors ${
              mobileTab === tb.id ? "bg-accent text-white" : "text-muted hover:text-text"
            }`}
          >
            {tx(tb.ar, tb.en)}
          </button>
        ))}
      </div>

      <div className="flex-1 flex flex-col md:flex-row overflow-hidden min-h-0">
        <aside className={`${mobileTab === "chart" ? "hidden md:flex" : "flex flex-1 md:flex-none"} w-full md:w-80 border-b md:border-b-0 md:border-e border-border bg-surface-2 shrink-0 flex-col p-4 overflow-y-auto`}>
          <div className="space-y-4">
            <div className={mobileTab === "book" ? "hidden md:block space-y-4" : "space-y-4"}>
            <div>
              <h3 className="text-xs font-semibold text-muted mb-2">
                {tx("السعر الحالي", "Current Price")}
              </h3>
              <div className="flex items-baseline gap-2">
                <span dir="ltr" className="text-2xl font-bold text-text font-mono">
                  {formatAssetPrice(price, decodedSymbol)}
                </span>
                <span dir="ltr" className={`text-lg font-medium font-mono ${up ? "text-up" : "text-down"}`}>
                  {up ? "+" : ""}
                  {pct.toFixed(2)}%
                </span>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Stat label={tx("أعلى 24س", "24h High")} value={formatAssetPrice(high ?? price, decodedSymbol)} />
              <Stat label={tx("أدنى 24س", "24h Low")} value={formatAssetPrice(low ?? price, decodedSymbol)} />
              <Stat label={tx("التغيير", "Change")} value={formatAssetPrice(change ?? 0, decodedSymbol)} />
              <Stat label={tx("الحجم", "Volume")} value={volumeStr} />
            </div>
            <div className="pt-3 border-t border-border">
              <h3 className="text-xs font-semibold text-muted mb-2">
                {tx("الملخص الفني", "Summary")}
              </h3>
              <div className="space-y-2 text-xs text-muted">
                <div className="flex justify-between">
                  <span>{tx("الاتجاه", "Trend")}</span>
                  <span className={`font-medium ${up ? "text-up" : "text-down"}`}>
                    {up ? tx("صاعد", "Bullish") : tx("هابط", "Bearish")}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>{tx("الزخم", "Momentum")}</span>
                  <span className="font-medium text-text">
                    {Math.abs(pct) > 3 ? tx("قوي", "Strong") : tx("محايد", "Neutral")}
                  </span>
                </div>
                {!delayed && (
                  <div className="flex justify-between">
                    <span>{tx("السيولة", "Liquidity")}</span>
                    <span className="font-medium text-text">
                      {quoteVolume > 100000000 ? tx("عالية", "High") : tx("معتدلة", "Moderate")}
                    </span>
                  </div>
                )}
                {futuresInfo?.fundingRate !== null && futuresInfo?.fundingRate !== undefined && (
                  <div className="flex justify-between">
                    <span>{tx("معدل التمويل", "Funding Rate")}</span>
                    <span dir="ltr" className={`font-mono ${futuresInfo.fundingRate >= 0 ? "text-up" : "text-down"}`}>
                      {futuresInfo.fundingRate >= 0 ? "+" : ""}
                      {(futuresInfo.fundingRate * 100).toFixed(4)}%
                      {futuresInfo.annualizedFundingPct != null ? ` (${futuresInfo.annualizedFundingPct.toFixed(1)}% APR)` : ""}
                    </span>
                  </div>
                )}
                {futuresInfo?.openInterest !== null && futuresInfo?.openInterest !== undefined && (
                  <div className="flex justify-between">
                    <span>{tx("العقود المفتوحة", "Open Interest")}</span>
                    <span dir="ltr" className="font-mono text-text">
                      {futuresInfo.openInterest.toLocaleString(undefined, { maximumFractionDigits: 0 })}
                    </span>
                  </div>
                )}
                {futuresInfo?.longShortRatio != null && (
                  <div className="flex justify-between">
                    <span>{tx("نسبة الشراء/البيع L/S", "Long / Short Ratio")}</span>
                    <span dir="ltr" className={`font-mono ${futuresInfo.longShortRatio >= 1 ? "text-up" : "text-down"}`}>
                      {futuresInfo.longShortRatio.toFixed(2)}×
                    </span>
                  </div>
                )}
              </div>
            </div>

            <TechnicalGauge symbol={decodedSymbol} />

            <div className="pt-3 border-t border-border">
              <h3 className="text-xs font-semibold text-muted mb-2">
                {tx("ملاحظاتي على الرمز", "My Symbol Notes")}
              </h3>
              <textarea
                rows={3}
                value={note}
                onChange={(e) => updateNote(e.target.value)}
                placeholder={tx("أضف خطتك أو ملاحظاتك على هذا الرمز…", "Write your private notes for this symbol…")}
                className="w-full rounded border border-border bg-surface p-2 text-xs text-text placeholder:text-muted outline-none focus:border-accent resize-none"
              />
            </div>

            {fundQuery.data && fundQuery.data.marketCap && (
              <div className="pt-3 border-t border-border space-y-2 text-xs">
                <h3 className="text-xs font-semibold text-muted">
                  {tx("البيانات الأساسية للشركة", "Company Fundamentals")}
                </h3>
                <div className="grid grid-cols-2 gap-2">
                  <Stat label={tx("القيمة السوقية", "Market Cap")} value={formatCompactUsd(fundQuery.data.marketCap)} />
                  {fundQuery.data.trailingPE != null && (
                    <Stat label="P/E" value={fundQuery.data.trailingPE.toFixed(2)} />
                  )}
                  {fundQuery.data.totalRevenue != null && (
                    <Stat label={tx("الإيرادات", "Revenue")} value={formatCompactUsd(fundQuery.data.totalRevenue)} />
                  )}
                  {fundQuery.data.trailingEps != null && (
                    <Stat label="EPS" value={`$${fundQuery.data.trailingEps.toFixed(2)}`} />
                  )}
                  {fundQuery.data.profitMargins != null && (
                    <Stat label={tx("هامش الربح", "Net Margin")} value={`${(fundQuery.data.profitMargins * 100).toFixed(1)}%`} />
                  )}
                  {fundQuery.data.nextEarningsDate && (
                    <Stat label={tx("الأرباح القادمة", "Next Earnings")} value={fundQuery.data.nextEarningsDate} />
                  )}
                </div>
              </div>
            )}

            {relatedCoins.length > 0 && (
              <div className="pt-3 border-t border-border">
                <h3 className="text-xs font-semibold text-muted mb-2">
                  {tx("عملات مشابهة", "Related Coins")}
                </h3>
                <div className="grid grid-cols-2 gap-1.5">
                  {relatedCoins.map((c) => {
                    const t = tickers.find((x) => x.symbol === c.symbol);
                    return (
                      <button
                        key={c.symbol}
                        type="button"
                        onClick={() => router.push(`/market/${c.symbol}`)}
                        className="p-2 rounded border border-border bg-surface text-start hover:border-accent transition-colors text-xs"
                      >
                        <div className="flex items-center gap-1.5 mb-0.5">
                          <AssetIcon symbol={c.symbol} size={18} />
                          <span className="font-mono font-semibold text-text">
                            {c.symbol.replace(/USDT$/, "")}
                          </span>
                        </div>
                        {t && (
                          <div dir="ltr" className={`text-xs font-mono ${t.priceChangePercent >= 0 ? "text-up" : "text-down"}`}>
                            {t.priceChangePercent >= 0 ? "+" : ""}
                            {t.priceChangePercent.toFixed(2)}%
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            </div>

            <div className={mobileTab === "overview" ? "hidden md:block space-y-4" : "space-y-4"}>
              <div className="pt-3 border-t border-border">
                <h3 className="text-xs font-semibold text-muted mb-2">
                  {tx("دفتر الأوامر والصفقات", "Order Book & Trades")}
                </h3>
                <OrderBookTape symbol={decodedSymbol} compact maxLevels={8} />
              </div>

              {newsQuery.data && newsQuery.data.length > 0 && (
                <div className="pt-3 border-t border-border space-y-2">
                  <h3 className="text-xs font-semibold text-muted">
                    {tx("أخبار الرمز", "Recent News")}
                  </h3>
                  <div className="space-y-1.5">
                    {newsQuery.data.slice(0, 5).map((art, idx) => (
                      <a
                        key={`${art.url}-${idx}`}
                        href={art.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="block p-2 rounded border border-border bg-surface hover:border-accent text-xs transition-colors"
                      >
                        <div className="text-text font-medium line-clamp-2">{art.title}</div>
                        <div className="flex items-center justify-between text-xs text-muted mt-1">
                          <span>{art.source}</span>
                          {art.sentiment && art.sentiment !== "neutral" && (
                            <span className={art.sentiment === "bullish" ? "text-up font-semibold" : "text-down font-semibold"}>
                              {art.sentiment === "bullish" ? tx("إيجابي", "Bullish") : tx("سلبي", "Bearish")}
                            </span>
                          )}
                        </div>
                      </a>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </aside>

        <main className={`${mobileTab === "chart" ? "flex-1" : "hidden md:block md:flex-1"} min-w-0 relative bg-surface min-h-[260px]`}>
          <KLineChartAdapter
            symbol={decodedSymbol}
            interval={interval}
            chartType={chartType}
          />
        </main>
      </div>
      <MobileNav />
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col">
      <span className="text-xs text-muted">{label}</span>
      <span dir="ltr" className="text-sm text-text font-mono">{value}</span>
    </div>
  );
}
