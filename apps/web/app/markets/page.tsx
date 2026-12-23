"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { useBinanceTickers } from "@/lib/use-binance-tickers";
import { useChartStore } from "@/lib/store";
import { useLocale } from "@/lib/locale";
import { Sparkline } from "@/components/markets/Sparkline";
import { MacroGaugesStrip } from "@/components/markets/MacroGaugesStrip";
import { GoldMapPanel } from "@/components/markets/GoldMapPanel";
import { AssetIcon } from "@/components/ui/AssetIcon";
import { MarketingNav } from "@/components/layout/MarketingNav";
import {
  fetchMarketQuotes,
  fetchGlobalCrypto,
  fetchMarketNewsPayload,
  fetchMarketDerivatives,
  fetchMarketCorrelation,
  type MarketQuote,
} from "@/lib/market-data";
import {
  ASSET_CLASSES,
  formatAssetPrice,
  formatCompactUsd,
  formatSignedPercent,
  getAssetDisplayName,
  type AssetClass,
} from "@mersadx/shared";
import { MobileNav } from "@/components/layout/MobileNav";
import { RotateCw, Search } from "lucide-react";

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
  const { locale, tx } = useLocale();
  const { tickers, isLoading, dataUpdatedAt } = useBinanceTickers();
  const [activeClass, setActiveClass] = React.useState<AssetClass>("crypto");
  const [viewMode, setViewMode] = React.useState<"table" | "derivatives" | "correlation">("table");
  const [sortCol, setSortCol] = React.useState<"symbol" | "price" | "change" | "volume">("volume");
  const [sortDir, setSortDir] = React.useState<"asc" | "desc">("desc");
  const [corrDays, setCorrDays] = React.useState<30 | 90>(30);
  const [corrSubMode, setCorrSubMode] = React.useState<"gold" | "multi">("gold");
  const [category, setCategory] = React.useState<Category>("all");
  const [search, setSearch] = React.useState("");
  const [newsLang, setNewsLang] = React.useState<"en" | "ar">("en");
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
    queryKey: ["market-news", newsLang],
    queryFn: () => fetchMarketNewsPayload(undefined, newsLang),
    refetchInterval: 180000,
    retry: 1,
  });

  const derivQuery = useQuery({
    queryKey: ["market-derivatives"],
    queryFn: fetchMarketDerivatives,
    enabled: viewMode === "derivatives",
    refetchInterval: 120000,
    retry: 1,
  });

  const corrQuery = useQuery({
    queryKey: ["market-correlation", corrDays],
    queryFn: () => fetchMarketCorrelation(["BTCUSDT", "ETHUSDT", "SOLUSDT", "BNBUSDT", "SPY", "GLD"], corrDays),
    enabled: viewMode === "correlation" && corrSubMode === "multi",
    staleTime: 300_000,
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
    if (category === "all" && sortCol === "volume" && sortDir === "desc") {
      list.sort((a, b) => a.symbol.localeCompare(b.symbol));
    } else if (category === "gainers") {
      list.sort((a, b) => b.priceChangePercent - a.priceChangePercent);
    } else if (category === "losers") {
      list.sort((a, b) => a.priceChangePercent - b.priceChangePercent);
    } else if (category === "top" || sortCol === "volume") {
      list.sort((a, b) => (sortDir === "desc" ? 1 : -1) * (b.quoteVolume - a.quoteVolume));
    } else {
      const m = sortDir === "desc" ? -1 : 1;
      list.sort((a, b) => {
        if (sortCol === "symbol") return a.symbol.localeCompare(b.symbol) * m;
        if (sortCol === "price") return (a.lastPrice - b.lastPrice) * m;
        return (a.priceChangePercent - b.priceChangePercent) * m;
      });
    }
    return list;
  }, [tickers, category, search, sortCol, sortDir]);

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
    <div className="flex h-dvh flex-col overflow-x-clip bg-bg text-text">
      <MarketingNav activePath="/markets" />
      <div className="border-b border-border bg-surface px-4 py-2 flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-3 min-w-0 flex-wrap">
          <h1 className="text-sm font-bold text-text truncate">
            {tx("متابعة الأسواق الحية", "Live Markets")}
          </h1>
          <div className="flex items-center rounded-lg border border-border bg-surface-2 p-0.5 text-xs">
            {(
              [
                { id: "table", ar: "الجدول", en: "Markets" },
                { id: "derivatives", ar: "المشتقات والتمويل", en: "Derivatives" },
                { id: "correlation", ar: "مصفوفة الارتباط", en: "Correlation" },
              ] as const
            ).map((vm) => (
              <button
                key={vm.id}
                type="button"
                onClick={() => setViewMode(vm.id)}
                className={`px-2 py-0.5 rounded font-medium transition-colors ${
                  viewMode === vm.id ? "bg-accent text-white" : "text-muted hover:text-text"
                }`}
              >
                {tx(vm.ar, vm.en)}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-muted">
            <MacroGaugesStrip />
            {globalQuery.data?.usdtDominance != null && (
              <span className="px-1.5 py-0.5 rounded bg-surface-2 border border-border">
                USDT.D <strong className="text-text">{globalQuery.data.usdtDominance.toFixed(1)}%</strong>
              </span>
            )}
            {globalQuery.data?.fearGreed && (
              <span className="px-1.5 py-0.5 rounded bg-surface-2 border border-border">
                F&G{" "}
                <strong
                  className={
                    globalQuery.data.fearGreed.value >= 55
                      ? "text-up"
                      : globalQuery.data.fearGreed.value <= 40
                        ? "text-down"
                        : "text-amber-400"
                  }
                >
                  {globalQuery.data.fearGreed.value} ({locale === "ar" ? globalQuery.data.fearGreed.classificationAr || globalQuery.data.fearGreed.classification : globalQuery.data.fearGreed.classification})
                </strong>
              </span>
            )}
            <Link href="/ai" className="px-2 py-0.5 rounded bg-accent/15 text-accent border border-accent/30 hover:bg-accent/25 font-sans">
              {tx("إحاطة AI اليوم", "AI Briefing")} →
            </Link>
          </div>
        </div>
        <div className="relative shrink-0">
          <Search className="w-3.5 h-3.5 text-muted absolute start-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            className="ps-8 pe-3 py-1.5 rounded border border-border bg-surface-2 text-xs text-text placeholder:text-muted outline-none focus:border-accent w-44 sm:w-64"
            placeholder={tx("البحث عن رمز…", "Search symbol…")}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label={tx("البحث عن رمز", "Search symbol")}
          />
        </div>
      </div>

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
              {c.delayed && <span className="ms-1 text-xs text-amber-500">•</span>}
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
          <span className="ms-auto whitespace-nowrap px-1.5 text-xs font-mono text-muted">
            {tx(`${secsAgo}ث`, `${secsAgo}s ago`)}
          </span>
        )}
      </div>

      <div className="flex-1 flex overflow-hidden">
        <aside className="hidden md:flex w-60 border-e border-border glass-panel shrink-0 flex-col p-3 overflow-y-auto">
          <h3 className="text-xs font-semibold text-muted mb-3">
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
              <p className="text-xs font-mono text-muted">
                {tx(`محدّث منذ ${secsAgo}ث`, `Updated ${secsAgo}s ago`)}
              </p>
            )}
          </div>
          {globalQuery.data && (
            <div className="mt-3 p-2.5 rounded border border-border bg-surface text-xs space-y-1.5">
              <p className="font-semibold text-accent text-xs">
                {tx("هيمنة السوق العالمي", "Global Crypto Dominance")}
              </p>
              <div className="flex justify-between font-mono text-xs">
                <span className="text-muted">BTC.D</span>
                <span className="text-text font-semibold">{globalQuery.data.btcDominance.toFixed(2)}%</span>
              </div>
              <div className="flex justify-between font-mono text-xs">
                <span className="text-muted">ETH.D</span>
                <span className="text-text font-semibold">{globalQuery.data.ethDominance.toFixed(2)}%</span>
              </div>
              <div className="flex justify-between font-mono text-xs">
                <span className="text-muted">TOTAL</span>
                <span className="text-text font-semibold">
                  ${(globalQuery.data.totalMarketCapUsd / 1e12).toFixed(2)}T
                </span>
              </div>
            </div>
          )}
          {newsQuery.data?.articles && newsQuery.data.articles.length > 0 && (
            <div className="mt-3 p-2.5 rounded border border-border bg-surface text-xs space-y-1.5">
              <div className="flex items-center justify-between gap-1">
                <p className="font-semibold text-muted text-xs">
                  {tx("أحدث الأخبار", "Market Headlines")}
                </p>
                <button
                  type="button"
                  data-testid="markets-news-lang-toggle"
                  aria-pressed={newsLang === "ar"}
                  onClick={() => setNewsLang((l) => (l === "ar" ? "en" : "ar"))}
                  className={`px-1.5 py-0.5 rounded border text-[10px] font-medium transition-colors ${
                    newsLang === "ar"
                      ? "border-accent bg-accent/15 text-accent"
                      : "border-border bg-surface-2 text-muted hover:text-text"
                  }`}
                  title={tx("ترجمة عربية اختيارية للأخبار", "Toggle optional Arabic translation")}
                >
                  {newsLang === "ar" ? tx("عربي", "AR") : "EN→ع"}
                </button>
              </div>
              {newsLang === "ar" && newsQuery.data.translationUnavailable && (
                <p className="text-[10px] text-amber-400">
                  {tx("الترجمة غير متاحة — عرض الأصل.", "Translation unavailable — showing EN.")}
                </p>
              )}
              <div className="space-y-1.5">
                {newsQuery.data.articles.slice(0, 4).map((art, i) => (
                  <a
                    key={`${art.url}-${i}`}
                    href={art.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    dir={newsLang === "ar" && art.titleAr ? "rtl" : undefined}
                    className="block text-[13px] text-text hover:text-accent line-clamp-2 leading-snug"
                  >
                    • {newsLang === "ar" && art.titleAr ? art.titleAr : art.title}
                  </a>
                ))}
              </div>
            </div>
          )}
        </aside>

        <main className="flex-1 min-w-0 overflow-hidden flex flex-col">
          <div className="overflow-y-auto p-3 flex-1 space-y-3">
            {viewMode === "derivatives" ? (
              <div className="space-y-3">
                <div className="text-xs text-muted">
                  {tx("نبض العقود الآجلة الدائمة — معدل التمويل والفائدة المفتوحة ونسبة الشراء/البيع", "Perpetual Futures Pulse — Funding Rates, Open Interest & L/S Ratio")}
                </div>
                <table className="w-full text-start border-collapse text-xs">
                  <thead className="bg-surface-2 border-b border-border text-muted">
                    <tr>
                      <th className="p-2 text-start">{tx("العقد", "Contract")}</th>
                      <th className="p-2 text-end">{tx("السعر المرجعي", "Mark Price")}</th>
                      <th className="p-2 text-end">{tx("التمويل (8س)", "Funding (8h)")}</th>
                      <th className="p-2 text-end">{tx("سنوي APR%", "Annual APR%")}</th>
                      <th className="p-2 text-end">{tx("الفائدة المفتوحة", "Open Interest")}</th>
                      <th className="p-2 text-end">{tx("شراء/بيع L/S", "L/S Ratio")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border font-mono">
                    {(derivQuery.data?.rows ?? []).map((row) => (
                      <tr
                        key={row.symbol}
                        onClick={() => openInChart(row.symbol)}
                        className="hover:bg-surface-2/60 cursor-pointer"
                      >
                        <td className="p-2 font-semibold text-text">{row.symbol}</td>
                        <td dir="ltr" className="p-2 text-end">{formatAssetPrice(row.markPrice, row.symbol)}</td>
                        <td dir="ltr" className={`p-2 text-end ${row.fundingRate >= 0 ? "text-up" : "text-down"}`}>
                          {row.fundingRate >= 0 ? "+" : ""}{(row.fundingRate * 100).toFixed(4)}%
                        </td>
                        <td dir="ltr" className={`p-2 text-end ${row.annualizedFundingPct >= 0 ? "text-up" : "text-down"}`}>
                          {row.annualizedFundingPct >= 0 ? "+" : ""}{row.annualizedFundingPct.toFixed(1)}%
                        </td>
                        <td dir="ltr" className="p-2 text-end">{formatCompactUsd(row.openInterestUsd)}</td>
                        <td dir="ltr" className="p-2 text-end text-text">
                          {row.longShortRatio != null ? `${row.longShortRatio.toFixed(2)}×` : "--"}
                        </td>
                      </tr>
                    ))}
                    {derivQuery.isLoading && (
                      <tr><td colSpan={6} className="p-6 text-center text-muted font-sans">{tx("جاري التحميل…", "Loading derivatives…")}</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            ) : viewMode === "correlation" ? (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1 p-0.5 rounded-lg glass-surface text-xs">
                    <button
                      type="button"
                      data-testid="corr-subtoggle-gold"
                      aria-pressed={corrSubMode === "gold"}
                      onClick={() => setCorrSubMode("gold")}
                      className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                        corrSubMode === "gold"
                          ? "glass-chip-active"
                          : "glass-chip border-transparent text-muted hover:text-text"
                      }`}
                    >
                      {tx("خريطة الذهب والماكرو", "Gold & Macro Map")}
                    </button>
                    <button
                      type="button"
                      data-testid="corr-subtoggle-multi"
                      aria-pressed={corrSubMode === "multi"}
                      onClick={() => setCorrSubMode("multi")}
                      className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                        corrSubMode === "multi"
                          ? "glass-chip-active"
                          : "glass-chip border-transparent text-muted hover:text-text"
                      }`}
                    >
                      {tx("مصفوفة الأصول المتعددة", "Multi-Asset Matrix")}
                    </button>
                  </div>
                  {corrSubMode === "multi" && (
                    <div className="flex gap-1 text-xs">
                      {([30, 90] as const).map((d) => (
                        <button
                          key={d}
                          type="button"
                          onClick={() => setCorrDays(d)}
                          className={`px-2 py-0.5 rounded font-mono tabular-nums ${corrDays === d ? "glass-chip-active" : "glass-chip text-muted"}`}
                        >
                          {d}D
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {corrSubMode === "gold" ? (
                  <GoldMapPanel onOpenChart={openInChart} />
                ) : corrQuery.data ? (
                  <div className="overflow-x-auto glass-panel rounded-xl p-3">
                    <table dir="ltr" className="border-collapse text-xs font-mono tabular-nums">
                      <thead>
                        <tr>
                          <th className="p-2" />
                          {corrQuery.data.symbols.map((s) => (
                            <th key={s} className="p-2 text-center text-muted">{s.replace(/USDT$/, "")}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {corrQuery.data.symbols.map((rowSym, ri) => (
                          <tr key={rowSym}>
                            <td className="p-2 font-semibold text-text">{rowSym.replace(/USDT$/, "")}</td>
                            {corrQuery.data.matrix[ri].map((val, ci) => {
                              const bg =
                                ri === ci
                                  ? "bg-surface-2 text-muted"
                                  : val >= 0.5
                                    ? "bg-up/25 text-up"
                                    : val <= -0.35
                                      ? "bg-down/25 text-down"
                                      : "bg-surface text-text";
                              return (
                                <td key={ci} className={`p-2 text-center border border-border/50 ${bg}`}>
                                  {val.toFixed(2)}
                                </td>
                              );
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="p-6 text-center text-xs text-muted">{tx("جاري حساب المصفوفة…", "Computing correlations…")}</div>
                )}
              </div>
            ) : (
            <>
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
              <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${isCrypto ? "bg-up/15 text-up" : "bg-surface text-muted border border-border/60"}`}>
                {isCrypto ? tx("تحديث مباشر", "Real-Time Stream") : tx("بيانات متأخرة 15د", "15m Delayed")}
              </span>
            </div>

            {isCrypto ? (
              <table className="w-full text-start border-collapse">
                <thead className="sticky top-0 z-10 bg-surface-2">
                  <tr className="border-b border-border text-xs text-muted">
                    <th className="p-2 text-start cursor-pointer hover:text-text" onClick={() => { setSortCol("symbol"); setSortDir((d) => (sortCol === "symbol" && d === "asc" ? "desc" : "asc")); }}>
                      {tx("الرمز", "Symbol")}{sortCol === "symbol" ? (sortDir === "asc" ? " ▲" : " ▼") : ""}
                    </th>
                    <th className="p-2 text-end cursor-pointer hover:text-text" onClick={() => { setSortCol("price"); setSortDir((d) => (sortCol === "price" && d === "desc" ? "asc" : "desc")); }}>
                      {tx("السعر", "Price")}{sortCol === "price" ? (sortDir === "asc" ? " ▲" : " ▼") : ""}
                    </th>
                    <th className="p-2 text-end cursor-pointer hover:text-text" onClick={() => { setSortCol("change"); setSortDir((d) => (sortCol === "change" && d === "desc" ? "asc" : "desc")); }}>
                      {tx("التغيير 24س", "24h Change")}{sortCol === "change" ? (sortDir === "asc" ? " ▲" : " ▼") : ""}
                    </th>
                    <th className="p-2 text-end hidden sm:table-cell cursor-pointer hover:text-text" onClick={() => { setSortCol("volume"); setSortDir((d) => (sortCol === "volume" && d === "desc" ? "asc" : "desc")); }}>
                      {tx("الحجم", "Volume")}{sortCol === "volume" ? (sortDir === "asc" ? " ▲" : " ▼") : ""}
                    </th>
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
                              <span className="text-xs text-muted truncate max-w-[130px]">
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
                <thead className="sticky top-0 z-10 bg-surface-2">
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
                          <span className="text-xs text-amber-500 block">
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
            </>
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
