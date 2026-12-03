"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { useBinanceTickers } from "@/lib/use-binance-tickers";
import { useChartStore } from "@/lib/store";
import { useLocale } from "@/lib/locale";
import { Sparkline } from "@/components/markets/Sparkline";
import { fetchMarketQuotes, type MarketQuote } from "@/lib/market-data";
import { ASSET_CLASSES, type AssetClass } from "@mersadx/shared";

type Category = "all" | "top" | "gainers" | "losers";

const CATEGORY_LABELS: Record<Category, { ar: string; en: string }> = {
  all: { ar: "الكل", en: "All" },
  top: { ar: "الأعلى حجمًا", en: "Top Volume" },
  gainers: { ar: "الأعلى ارتفاعًا", en: "Top Gainers" },
  losers: { ar: "الأعلى انخفاضًا", en: "Top Losers" },
};

export default function MarketsPage() {
  const router = useRouter();
  const { setSymbol } = useChartStore();
  const { locale, setLocale } = useLocale();
  const { tickers, isLoading } = useBinanceTickers();
  const [activeClass, setActiveClass] = React.useState<AssetClass>("crypto");
  const [category, setCategory] = React.useState<Category>("all");
  const [search, setSearch] = React.useState("");

  const isCrypto = activeClass === "crypto";

  const quotesQuery = useQuery({
    queryKey: ["market-quotes", activeClass],
    queryFn: () => fetchMarketQuotes(activeClass as Exclude<AssetClass, "crypto">),
    enabled: !isCrypto,
    refetchInterval: 60000,
  });

  const openInChart = (symbol: string) => {
    setSymbol(symbol);
    router.push(`/chart?symbol=${encodeURIComponent(symbol)}`);
  };

  const sorted = React.useMemo(() => {
    let list = [...tickers];
    if (search) {
      const q = search.toLowerCase();
      list = list.filter((t) => t.symbol.toLowerCase().includes(q));
    }
    switch (category) {
      case "gainers":
        list.sort((a, b) => b.priceChangePercent - a.priceChangePercent);
        break;
      case "losers":
        list.sort((a, b) => a.priceChangePercent - b.priceChangePercent);
        break;
      default:
        list.sort((a, b) => b.quoteVolume - a.quoteVolume);
    }
    return list;
  }, [tickers, category, search]);

  const quotes = React.useMemo(() => {
    let list = [...(quotesQuery.data ?? [])];
    if (search) {
      const q = search.toLowerCase();
      list = list.filter(
        (t) =>
          t.symbol.toLowerCase().includes(q) ||
          t.nameEn.toLowerCase().includes(q) ||
          t.nameAr.includes(search)
      );
    }
    switch (category) {
      case "gainers":
        list.sort((a, b) => b.changePercent - a.changePercent);
        break;
      case "losers":
        list.sort((a, b) => a.changePercent - b.changePercent);
        break;
      default:
        list.sort((a, b) => b.volume - a.volume);
    }
    return list;
  }, [quotesQuery.data, category, search]);

  return (
    <div className="flex h-dvh flex-col overflow-x-clip bg-surface text-text">
      <header className="h-12 border-b border-border bg-surface flex items-center justify-between px-4 shrink-0 gap-3">
        <div className="flex items-center gap-4">
          <Link href="/" className="flex items-center gap-2 font-bold tracking-tight text-accent">
            <span className="text-xl">M</span>
            <span className="text-sm font-medium">ersadX</span>
          </Link>
          <div className="hidden sm:flex items-center gap-3 text-xs text-muted">
            <Link href="/chart" className="hover:text-text">
              {locale === "ar" ? "الرسم البياني" : "Chart"}
            </Link>
            <Link href="/screener" className="hover:text-text">
              {locale === "ar" ? "الفرص" : "Screener"}
            </Link>
            <Link href="/heatmap" className="hover:text-text">
              {locale === "ar" ? "الحرارة" : "Heatmap"}
            </Link>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <input
            className="px-3 py-1.5 rounded border border-border bg-surface-2 text-xs text-text outline-none focus:border-accent w-48 sm:w-64"
            placeholder="البحث عن رمز… / Search symbol"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <button
            onClick={() => setLocale(locale === "ar" ? "en" : "ar")}
            className="rounded border border-border bg-surface-2 px-2 py-1 text-xs text-muted hover:text-text"
          >
            {locale === "ar" ? "EN" : "AR"}
          </button>
        </div>
      </header>

      <div className="flex gap-1 px-3 py-2 overflow-x-auto border-b border-border bg-surface shrink-0">
        {ASSET_CLASSES.map((c) => {
          const active = activeClass === c.value;
          return (
            <button
              key={c.value}
              onClick={() => setActiveClass(c.value)}
              className={`whitespace-nowrap px-3 py-1.5 rounded text-xs font-medium transition-colors ${
                active
                  ? "bg-accent/10 text-accent border border-accent"
                  : "bg-surface-2 text-muted border border-transparent hover:text-text"
              }`}
            >
              {locale === "ar" ? c.labelAr : c.labelEn}
              {c.delayed && <span className="ms-1 text-[9px] text-amber-500">•</span>}
            </button>
          );
        })}
      </div>

      <div className="flex-1 flex overflow-hidden">
        <aside className="hidden md:flex w-60 border-e border-border bg-surface-2 shrink-0 flex-col p-3 overflow-y-auto">
          <h3 className="text-xs font-semibold text-muted uppercase tracking-wider mb-3">
            الفئات / Categories
          </h3>
          <div className="space-y-1">
            {Object.entries(CATEGORY_LABELS).map(([key, label]) => {
              const active = category === key;
              return (
                <button
                  key={key}
                  onClick={() => setCategory(key as Category)}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded border text-start transition-colors ${
                    active
                      ? "bg-accent/10 text-accent border-accent"
                      : "bg-surface text-muted border-transparent hover:text-text"
                  }`}
                >
                  <span className="text-sm font-medium">{label.ar}</span>
                  <span className="text-xs text-muted">{label.en}</span>
                </button>
              );
            })}
          </div>
          <div className="mt-6 p-2 rounded border border-border bg-surface text-xs text-muted">
            <p className="mb-1">إجمالي الرموز / Total</p>
            <p className="font-medium text-text font-mono">
              {isCrypto ? sorted.length : quotes.length}
            </p>
          </div>
        </aside>

        <main className="flex-1 min-w-0 overflow-hidden flex flex-col">
          <div className="overflow-y-auto p-3 flex-1">
            {isCrypto ? (
              <table className="w-full text-start border-collapse">
                <thead>
                  <tr className="border-b border-border text-xs text-muted bg-surface-2">
                    <th className="p-2">الرمز / Symbol</th>
                    <th className="p-2">السعر / Price</th>
                    <th className="p-2">التغيير 24س / 24h Change</th>
                    <th className="p-2 hidden sm:table-cell">الحجم / Volume</th>
                    <th className="p-2">الرسم البياني / Chart</th>
                  </tr>
                </thead>
                <tbody className="text-sm divide-y divide-border">
                  {sorted.slice(0, 100).map((t) => {
                    const volStr = t.quoteVolume.toLocaleString(undefined, {
                      maximumFractionDigits: 0,
                    });
                    const up = t.priceChangePercent >= 0;
                    return (
                      <tr key={t.symbol} className="hover:bg-surface-2/50 transition-colors">
                        <td className="p-2 font-mono text-text">
                          <Link href={`/market/${t.symbol}`} className="hover:text-accent">
                            {t.symbol}
                          </Link>
                        </td>
                        <td className="p-2 font-mono text-text">
                          {t.lastPrice.toFixed(t.lastPrice >= 1 ? 2 : 5)}
                        </td>
                        <td className={`p-2 font-mono ${up ? "text-up" : "text-down"}`}>
                          {up ? "+" : ""}
                          {t.priceChangePercent.toFixed(2)}%
                        </td>
                        <td className="p-2 font-mono text-muted hidden sm:table-cell">
                          {volStr} USDT
                        </td>
                        <td className="p-2">
                          <Sparkline symbol={t.symbol} />
                          <button
                            className="mt-1 w-full py-1 px-2 rounded border border-border bg-surface text-xs text-muted hover:bg-accent hover:text-white transition-colors"
                            onClick={() => openInChart(t.symbol)}
                          >
                            فتح في الرسم / Chart
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                  {sorted.length === 0 && !isLoading && (
                    <tr>
                      <td colSpan={5} className="py-6 text-center text-xs text-muted">
                        لا توجد نتائج / No results
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            ) : (
              <table className="w-full text-start border-collapse">
                <thead>
                  <tr className="border-b border-border text-xs text-muted bg-surface-2">
                    <th className="p-2">الرمز / Symbol</th>
                    <th className="p-2">السعر / Price</th>
                    <th className="p-2">التغيير / Change</th>
                    <th className="p-2 hidden sm:table-cell">الحجم / Volume</th>
                    <th className="p-2">الرسم البياني / Chart</th>
                  </tr>
                </thead>
                <tbody className="text-sm divide-y divide-border">
                  {quotes.map((q: MarketQuote) => {
                    const up = q.changePercent >= 0;
                    return (
                      <tr key={q.symbol} className="hover:bg-surface-2/50 transition-colors">
                        <td className="p-2">
                          <Link href={`/market/${encodeURIComponent(q.symbol)}`} className="flex flex-col hover:text-accent">
                            <span className="font-mono text-text">{q.symbol}</span>
                            <span className="text-xs text-muted">
                              {locale === "ar" ? q.nameAr : q.nameEn}
                            </span>
                          </Link>
                        </td>
                        <td className="p-2 font-mono text-text">{q.price.toFixed(4)}</td>
                        <td className={`p-2 font-mono ${up ? "text-up" : "text-down"}`}>
                          {up ? "+" : ""}
                          {q.changePercent.toFixed(2)}%
                        </td>
                        <td className="p-2 font-mono text-muted hidden sm:table-cell">
                          {q.volume.toLocaleString(undefined, { maximumFractionDigits: 0 })}
                        </td>
                        <td className="p-2">
                          <span className="text-[10px] text-amber-500 block">
                            بيانات متأخرة / Delayed
                          </span>
                          <button
                            className="mt-1 w-full py-1 px-2 rounded border border-border bg-surface text-xs text-muted hover:bg-accent hover:text-white transition-colors"
                            onClick={() => openInChart(q.symbol)}
                          >
                            فتح في الرسم / Chart
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                  {quotes.length === 0 && !quotesQuery.isLoading && (
                    <tr>
                      <td colSpan={5} className="py-6 text-center text-xs text-muted">
                        {quotesQuery.isError
                          ? "تعذر تحميل البيانات من الخادم / Failed to load market quotes"
                          : "لا توجد نتائج / No results"}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            )}
          </div>
          {((isCrypto && isLoading) || (!isCrypto && quotesQuery.isLoading)) && (
            <div className="px-3 py-2 text-xs text-muted border-t border-border">
              يتم تحميل البيانات… / Loading live market data…
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
