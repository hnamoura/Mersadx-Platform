"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { useBinanceTickers } from "@/lib/use-binance-tickers";
import { useChartStore } from "@/lib/store";
import { useLocale } from "@/lib/locale";
import { Sparkline } from "@/components/markets/Sparkline";
import { AssetIcon } from "@/components/ui/AssetIcon";
import { BrandLogo } from "@/components/ui/BrandLogo";
import { fetchMarketQuotes, fetchGlobalCrypto, fetchMarketNews, type MarketQuote } from "@/lib/market-data";
import {
  ASSET_CLASSES,
  formatAssetPrice,
  formatCompactUsd,
  formatSignedPercent,
  getAssetDisplayName,
  type AssetClass,
} from "@mersadx/shared";
import { MobileNav } from "@/components/layout/MobileNav";
import { AccountHeaderButton } from "@/components/auth/AccountHeaderButton";
import { Sun, Moon, RotateCw } from "lucide-react";

type Category = "all" | "top" | "gainers" | "losers";

const CATEGORY_LABELS: Record<Category, { ar: string; en: string }> = {
  all: { ar: "الكل", en: "All" },
  top: { ar: "الأعلى حجمًا", en: "Top Volume" },
  gainers: { ar: "الأعلى ارتفاعًا", en: "Top Gainers" },
  losers: { ar: "الأعلى انخفاضًا", en: "Top Losers" },
};

export default function MarketsPage() {
  const router = useRouter();
  const { setSymbol, theme, setTheme } = useChartStore();
  const { locale, setLocale, tx } = useLocale();
  const { tickers, isLoading, dataUpdatedAt } = useBinanceTickers();
  const [activeClass, setActiveClass] = React.useState<AssetClass>("crypto");
  const [category, setCategory] = React.useState<Category>("all");
  const [search, setSearch] = React.useState("");
  const [page, setPage] = React.useState(0);
  const PAGE_SIZE = 25;
  const [nowMs, setNowMs] = React.useState(() => Date.now());

  React.useEffect(() => {
    setPage(0);
  }, [activeClass, category, search]);

  React.useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const isCrypto = activeClass === "crypto";

  const quotesQuery = useQuery({
    queryKey: ["market-quotes", activeClass],
    queryFn: () => fetchMarketQuotes(activeClass as Exclude<AssetClass, "crypto">),
    enabled: !isCrypto,
    refetchInterval: 60000,
    retry: 1,
  });

  const globalQuery = useQuery({
    queryKey: ["market-global"],
    queryFn: fetchGlobalCrypto,
    refetchInterval: 120000,
    retry: 1,
  });

  const newsQuery = useQuery({
    queryKey: ["market-news"],
    queryFn: () => fetchMarketNews(),
    refetchInterval: 180000,
    retry: 1,
  });

  const lastUpdatedAt = isCrypto ? dataUpdatedAt : quotesQuery.dataUpdatedAt;
  const secsAgo = lastUpdatedAt ? Math.max(0, Math.floor((nowMs - lastUpdatedAt) / 1000)) : null;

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
      case "all":
        list.sort((a, b) => a.symbol.localeCompare(b.symbol));
        break;
      case "gainers":
        list.sort((a, b) => b.priceChangePercent - a.priceChangePercent);
        break;
      case "losers":
        list.sort((a, b) => a.priceChangePercent - b.priceChangePercent);
        break;
      case "top":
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
      case "all":
        list.sort((a, b) => a.symbol.localeCompare(b.symbol));
        break;
      case "gainers":
        list.sort((a, b) => b.changePercent - a.changePercent);
        break;
      case "losers":
        list.sort((a, b) => a.changePercent - b.changePercent);
        break;
      case "top":
      default:
        list.sort((a, b) => b.volume - a.volume);
    }
    return list;
  }, [quotesQuery.data, category, search]);

  return (
    <div className="flex h-dvh flex-col overflow-x-clip bg-bg/95 text-text">
      <header className="h-12 border-b border-border liquid-glass flex items-center justify-between px-4 shrink-0 gap-3">
        <div className="flex items-center gap-4 min-w-0">
          <Link href="/" className="shrink-0">
            <BrandLogo compact className="sm:hidden" />
            <BrandLogo className="hidden sm:inline-flex" />
          </Link>
          <div className="hidden sm:flex items-center gap-3 text-xs text-muted">
            <Link href="/chart" className="hover:text-text">
              {tx("الرسم البياني", "Chart")}
            </Link>
            <Link href="/screener" className="hover:text-text">
              {tx("الفرص", "Screener")}
            </Link>
            <Link href="/heatmap" className="hover:text-text">
              {tx("الحرارة", "Heatmap")}
            </Link>
            <Link href="/ai" className="hover:text-text">
              {tx("الذكاء الاصطناعي", "AI")}
            </Link>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <input
            className="px-3 py-1.5 rounded border border-border bg-surface-2 text-xs text-text placeholder:text-muted outline-none focus:border-accent w-36 sm:w-56"
            placeholder={tx("البحث عن رمز…", "Search symbol…")}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label={tx("البحث عن رمز", "Search symbol")}
          />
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
        </div>
      </header>

      <div className="flex gap-1 px-3 py-2 overflow-x-auto no-scrollbar border-b border-border bg-surface shrink-0">
        {ASSET_CLASSES.map((c) => {
          const active = activeClass === c.value;
          return (
            <button
              key={c.value}
              onClick={() => setActiveClass(c.value)}
              className={`whitespace-nowrap px-3 py-1.5 rounded text-xs font-medium transition-colors ${
                active
                  ? "bg-accent/15 text-accent border border-accent"
                  : "bg-surface-2 text-muted border border-transparent hover:text-text"
              }`}
            >
              {locale === "ar" ? c.labelAr : c.labelEn}
              {c.delayed && <span className="ms-1 text-[9px] text-amber-500">•</span>}
            </button>
          );
        })}
      </div>

      {/* Mobile category filter chips */}
      <div className="flex md:hidden items-center gap-1 px-3 py-1.5 overflow-x-auto no-scrollbar border-b border-border bg-surface-2 shrink-0">
        {Object.entries(CATEGORY_LABELS).map(([key, label]) => {
          const active = category === key;
          return (
            <button
              key={key}
              onClick={() => setCategory(key as Category)}
              className={`whitespace-nowrap px-2.5 py-1 rounded text-xs font-medium transition-colors ${
                active
                  ? "bg-accent text-white"
                  : "bg-surface text-muted border border-border hover:text-text"
              }`}
            >
              {label[locale]}
            </button>
          );
        })}
        {secsAgo !== null && (
          <span className="ms-auto whitespace-nowrap px-1.5 text-[10px] font-mono text-muted">
            {tx(`${secsAgo}ث`, `${secsAgo}s ago`)}
          </span>
        )}
      </div>

      <div className="flex-1 flex overflow-hidden">
        <aside className="hidden md:flex w-60 border-e border-border liquid-glass shrink-0 flex-col p-3 overflow-y-auto">
          <h3 className="text-xs font-semibold text-muted uppercase tracking-wider mb-3">
            {tx("الفئات", "Categories")}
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
                      ? "bg-accent/15 text-accent border-accent"
                      : "bg-surface text-muted border-transparent hover:text-text"
                  }`}
                >
                  <span className="text-sm font-medium">{label[locale]}</span>
                </button>
              );
            })}
          </div>
          <div className="mt-6 p-2.5 rounded border border-border bg-surface text-xs text-muted space-y-1">
            <p>{tx("إجمالي الرموز", "Total Pairs")}</p>
            <p className="font-medium text-text font-mono">
              {isCrypto ? sorted.length : quotes.length}
            </p>
            {secsAgo !== null && (
              <p className="text-[11px] font-mono text-muted">
                {tx(`محدّث منذ ${secsAgo}ث`, `Updated ${secsAgo}s ago`)}
              </p>
            )}
          </div>
          {globalQuery.data && (
            <div className="mt-3 p-2.5 rounded border border-border bg-surface text-xs space-y-1.5">
              <p className="font-semibold text-accent text-[11px]">
                {tx("هيمنة السوق العالمي", "Global Crypto Dominance")}
              </p>
              <div className="flex justify-between font-mono text-[11px]">
                <span className="text-muted">BTC.D</span>
                <span className="text-text font-semibold">{globalQuery.data.btcDominance.toFixed(2)}%</span>
              </div>
              <div className="flex justify-between font-mono text-[11px]">
                <span className="text-muted">ETH.D</span>
                <span className="text-text font-semibold">{globalQuery.data.ethDominance.toFixed(2)}%</span>
              </div>
              <div className="flex justify-between font-mono text-[11px]">
                <span className="text-muted">TOTAL</span>
                <span className="text-text font-semibold">
                  ${(globalQuery.data.totalMarketCapUsd / 1e12).toFixed(2)}T
                </span>
              </div>
            </div>
          )}
          {newsQuery.data && newsQuery.data.length > 0 && (
            <div className="mt-3 p-2.5 rounded border border-border bg-surface text-xs space-y-1.5">
              <p className="font-semibold text-muted uppercase text-[10px]">
                {tx("أحدث الأخبار", "Market Headlines")}
              </p>
              <div className="space-y-1.5">
                {newsQuery.data.slice(0, 4).map((art, i) => (
                  <a
                    key={`${art.url}-${i}`}
                    href={art.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block text-[11px] text-text hover:text-accent line-clamp-2 leading-snug"
                  >
                    • {art.title}
                  </a>
                ))}
              </div>
            </div>
          )}
        </aside>

        <main className="flex-1 min-w-0 overflow-hidden flex flex-col">
          <div className="overflow-y-auto p-3 flex-1 space-y-3">
            {/* Compact Market Count Strip */}
            <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl border border-border/70 bg-surface-2/60 text-xs">
              <div className="flex items-center gap-2 text-muted">
                <span className="font-semibold text-text">
                  {locale === "ar"
                    ? ASSET_CLASSES.find((c) => c.value === activeClass)?.labelAr
                    : ASSET_CLASSES.find((c) => c.value === activeClass)?.labelEn}
                </span>
                <span>·</span>
                <span className="font-mono text-text" dir="ltr">
                  {isCrypto ? sorted.length : quotes.length}
                </span>
                <span>{tx("رمزاً", "assets")}</span>
              </div>
              <span className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${isCrypto ? "bg-up/15 text-up" : "bg-surface text-muted border border-border/60"}`}>
                {isCrypto ? tx("تحديث فوري $0", "Real-Time Stream") : tx("بيانات متأخرة 15د", "15m Delayed")}
              </span>
            </div>

            {isCrypto ? (
              <table className="w-full text-start border-collapse">
                <thead className="sticky top-0 z-10 bg-surface-2/95 backdrop-blur">
                  <tr className="border-b border-border text-xs text-muted">
                    <th className="p-2 text-start">{tx("الرمز", "Symbol")}</th>
                    <th className="p-2 text-end">{tx("السعر", "Price")}</th>
                    <th className="p-2 text-end">{tx("التغيير 24س", "24h Change")}</th>
                    <th className="p-2 text-end hidden sm:table-cell">{tx("الحجم", "Volume")}</th>
                    <th className="p-2 text-start">{tx("الرسم البياني", "Chart")}</th>
                  </tr>
                </thead>
                <tbody className="text-sm divide-y divide-border">
                  {sorted.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE).map((t) => {
                    const volStr = formatCompactUsd(t.quoteVolume);
                    const up = t.priceChangePercent >= 0;
                    const name = getAssetDisplayName(t.symbol, locale);
                    return (
                      <tr key={t.symbol} className="hover:bg-surface-2/50 transition-colors">
                        <td className="p-2 text-text">
                          <Link
                            href={`/market/${t.symbol}`}
                            className="flex items-center gap-2 hover:text-accent min-w-0"
                          >
                            <AssetIcon symbol={t.symbol} size={24} />
                            <span className="flex flex-col min-w-0">
                              <span className="font-mono font-semibold text-xs sm:text-sm truncate">
                                {t.symbol}
                              </span>
                              <span className="text-[11px] text-muted truncate max-w-[130px]">
                                {name}
                              </span>
                            </span>
                          </Link>
                        </td>
                        <td dir="ltr" className="p-2 font-mono text-text text-end">
                          {formatAssetPrice(t.lastPrice, t.symbol)}
                        </td>
                        <td dir="ltr" className={`p-2 font-mono text-end ${up ? "text-up" : "text-down"}`}>
                          {formatSignedPercent(t.priceChangePercent)}
                        </td>
                        <td dir="ltr" className="p-2 font-mono text-muted text-end hidden sm:table-cell">
                          {volStr}
                        </td>
                        <td className="p-2">
                          <div className="flex items-center gap-2">
                            <Sparkline symbol={t.symbol} />
                            <button
                              className="py-1 px-2.5 rounded border border-border bg-surface text-xs text-muted hover:bg-accent hover:text-white transition-colors shrink-0"
                              onClick={() => openInChart(t.symbol)}
                            >
                              {tx("فتح في الرسم", "Open Chart")}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {sorted.length === 0 && isLoading &&
                    Array.from({ length: 8 }).map((_, idx) => (
                      <tr key={`csk-${idx}`} className="border-b border-border/50">
                        <td className="p-2"><div className="h-5 w-28 rounded mx-skeleton" /></td>
                        <td className="p-2"><div className="h-4 w-20 rounded mx-skeleton ms-auto" /></td>
                        <td className="p-2"><div className="h-4 w-14 rounded mx-skeleton ms-auto" /></td>
                        <td className="p-2 hidden sm:table-cell"><div className="h-4 w-16 rounded mx-skeleton ms-auto" /></td>
                        <td className="p-2"><div className="h-7 w-32 rounded mx-skeleton" /></td>
                      </tr>
                    ))}
                  {sorted.length === 0 && !isLoading && (
                    <tr>
                      <td colSpan={5} className="py-6 text-center text-xs text-muted">
                        {tx("لا توجد نتائج", "No results")}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            ) : (
              <table className="w-full text-start border-collapse">
                <thead className="sticky top-0 z-10 bg-surface-2/95 backdrop-blur">
                  <tr className="border-b border-border text-xs text-muted">
                    <th className="p-2 text-start">{tx("الرمز", "Symbol")}</th>
                    <th className="p-2 text-end">{tx("السعر", "Price")}</th>
                    <th className="p-2 text-end">{tx("التغيير", "Change")}</th>
                    <th className="p-2 text-start hidden md:table-cell">{tx("الاتجاه", "Trend")}</th>
                    <th className="p-2 text-end hidden sm:table-cell">{tx("الحجم", "Volume")}</th>
                    <th className="p-2 text-start">{tx("الرسم البياني", "Chart")}</th>
                  </tr>
                </thead>
                <tbody className="text-sm divide-y divide-border">
                  {quotes.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE).map((q: MarketQuote) => {
                    const up = q.changePercent >= 0;
                    return (
                      <tr key={q.symbol} className="hover:bg-surface-2/50 transition-colors">
                        <td className="p-2">
                          <Link
                            href={`/market/${encodeURIComponent(q.symbol)}`}
                            className="flex items-center gap-2 hover:text-accent"
                          >
                            <AssetIcon symbol={q.symbol} size={24} />
                            <span className="flex flex-col min-w-0">
                              <span className="font-mono text-text font-semibold text-xs sm:text-sm">
                                {q.symbol}
                              </span>
                              <span className="text-xs text-muted truncate">
                                {locale === "ar" ? q.nameAr : q.nameEn}
                              </span>
                            </span>
                          </Link>
                        </td>
                        <td dir="ltr" className="p-2 font-mono text-text text-end">
                          {formatAssetPrice(q.price, q.symbol)}
                        </td>
                        <td dir="ltr" className={`p-2 font-mono text-end ${up ? "text-up" : "text-down"}`}>
                          {formatSignedPercent(q.changePercent)}
                        </td>
                        <td className="p-2 hidden md:table-cell">
                          <Sparkline symbol={q.symbol} />
                        </td>
                        <td dir="ltr" className="p-2 font-mono text-muted text-end hidden sm:table-cell">
                          {q.volume.toLocaleString(undefined, { maximumFractionDigits: 0 })}
                        </td>
                        <td className="p-2">
                          <span className="text-[10px] text-amber-500 block">
                            {tx("بيانات متأخرة", "Delayed")}
                          </span>
                          <button
                            className="mt-1 w-full py-1 px-2 rounded border border-border bg-surface text-xs text-muted hover:bg-accent hover:text-white transition-colors"
                            onClick={() => openInChart(q.symbol)}
                          >
                            {tx("فتح في الرسم", "Open Chart")}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                  {quotes.length === 0 && quotesQuery.isLoading &&
                    Array.from({ length: 6 }).map((_, idx) => (
                      <tr key={`msk-${idx}`} className="border-b border-border/50">
                        <td className="p-2"><div className="h-5 w-28 rounded mx-skeleton" /></td>
                        <td className="p-2"><div className="h-4 w-20 rounded mx-skeleton ms-auto" /></td>
                        <td className="p-2"><div className="h-4 w-14 rounded mx-skeleton ms-auto" /></td>
                        <td className="p-2 hidden md:table-cell"><div className="h-6 w-24 rounded mx-skeleton" /></td>
                        <td className="p-2 hidden sm:table-cell"><div className="h-4 w-16 rounded mx-skeleton ms-auto" /></td>
                        <td className="p-2"><div className="h-7 w-24 rounded mx-skeleton" /></td>
                      </tr>
                    ))}
                  {quotes.length === 0 && !quotesQuery.isLoading && (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-xs text-muted">
                        {quotesQuery.isError ? (
                          <div className="inline-flex flex-col items-center gap-2 p-4 rounded-lg border border-down/30 bg-down/10 text-down">
                            <span>
                              {tx(
                                "تعذر تحميل البيانات المتأخرة من الخادم.",
                                "Failed to load delayed market quotes from the API server."
                              )}
                            </span>
                            <button
                              onClick={() => void quotesQuery.refetch()}
                              className="inline-flex items-center gap-1.5 px-3 py-1 rounded bg-accent text-white text-xs hover:bg-accent-hover transition-colors"
                            >
                              <RotateCw className="w-3 h-3" />
                              {tx("إعادة المحاولة", "Retry")}
                            </button>
                          </div>
                        ) : (
                          tx("لا توجد نتائج", "No results")
                        )}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            )}
          </div>
          {((isCrypto && sorted.length > PAGE_SIZE) || (!isCrypto && quotes.length > PAGE_SIZE)) && (() => {
            const totalItems = isCrypto ? sorted.length : quotes.length;
            const totalPages = Math.max(1, Math.ceil(totalItems / PAGE_SIZE));
            return (
              <div className="px-3 py-2 border-t border-border bg-surface-2/60 flex items-center justify-between text-xs">
                <button
                  type="button"
                  disabled={page <= 0}
                  onClick={() => setPage((p) => Math.max(0, p - 1))}
                  className="px-3 py-1 rounded border border-border bg-surface hover:border-accent disabled:opacity-40"
                >
                  {tx("السابق", "Previous")}
                </button>
                <span className="font-mono text-muted">
                  {tx("صفحة", "Page")} {page + 1} / {totalPages} · {totalItems} {tx("رمز", "assets")}
                </span>
                <button
                  type="button"
                  disabled={page + 1 >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
                  className="px-3 py-1 rounded border border-border bg-surface hover:border-accent disabled:opacity-40"
                >
                  {tx("التالي", "Next")}
                </button>
              </div>
            );
          })()}
        </main>
      </div>
      <MobileNav />
    </div>
  );
}
