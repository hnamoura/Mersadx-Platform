"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, usePathname } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { useBinanceTickers } from "@/lib/use-binance-tickers";
import { useChartStore } from "@/lib/store";
import { useLocale } from "@/lib/locale";
import { fetchMarketQuotes } from "@/lib/market-data";
import { AssetIcon } from "@/components/ui/AssetIcon";
import {
  ASSET_CLASSES,
  SECTOR_OPTIONS,
  SECTOR_SYMBOLS,
  getCryptoSector,
  formatAssetPrice,
  formatCompactUsd,
  formatSignedPercent,
  getAssetDisplayName,
  type AssetClass,
  type SectorKey,
} from "@mersadx/shared";
import { AlertsModal } from "@/components/indicators/AlertsModal";
import { MobileNav } from "@/components/layout/MobileNav";
import { AccountHeaderButton } from "@/components/auth/AccountHeaderButton";
import { ArrowRight, TrendingUp, TrendingDown, Bell, Search, Sun, Moon } from "lucide-react";

const VOL_FILTERS = [
  { labelAr: "لا شيء", labelEn: "None", value: "0" },
  { labelAr: "$1M+", labelEn: "$1M+", value: "1000000" },
  { labelAr: "$10M+", labelEn: "$10M+", value: "10000000" },
  { labelAr: "$100M+", labelEn: "$100M+", value: "100000000" },
];

const FILTER_OPTIONS = [
  { labelAr: "الكل", labelEn: "All", value: "all" },
  { labelAr: "الصاعدون", labelEn: "Gainers", value: "gainers" },
  { labelAr: "الهابطون", labelEn: "Losers", value: "losers" },
  { labelAr: "سيولة عالية", labelEn: "High Liquidity", value: "high-liquidity" },
  { labelAr: "قريب من القمة", labelEn: "Near High", value: "near-high" },
  { labelAr: "قريب من القاع", labelEn: "Near Low", value: "near-low" },
];

type SortKey = "change" | "volume" | "price" | "symbol";

const SORT_OPTIONS: { labelAr: string; labelEn: string; value: SortKey }[] = [
  { labelAr: "التغيير", labelEn: "Change", value: "change" },
  { labelAr: "الحجم", labelEn: "Volume", value: "volume" },
  { labelAr: "السعر", labelEn: "Price", value: "price" },
  { labelAr: "الرمز", labelEn: "Symbol", value: "symbol" },
];

function parseInitialSort(): { sort: SortKey; order: "asc" | "desc" } {
  if (typeof window === "undefined") return { sort: "change", order: "desc" };
  const sp = new URLSearchParams(window.location.search);
  const rawSort = sp.get("sort") || "change";
  const rawOrder = sp.get("order");
  if (rawSort.includes("_")) {
    const [k, dir] = rawSort.split("_");
    return {
      sort: (["change", "volume", "price", "symbol"].includes(k) ? k : "change") as SortKey,
      order: dir === "asc" ? "asc" : "desc",
    };
  }
  return {
    sort: (["change", "volume", "price", "symbol"].includes(rawSort)
      ? rawSort
      : "change") as SortKey,
    order: rawOrder === "asc" ? "asc" : "desc",
  };
}

function readSearchParam(key: string, def: string): string {
  if (typeof window === "undefined") return def;
  return new URLSearchParams(window.location.search).get(key) || def;
}

export default function ScreenerPage() {
  const router = useRouter();
  const pathname = usePathname();
  const { tickers, isLoading } = useBinanceTickers();
  const { setPrefillSymbol, setAlertsModalOpen, theme, setTheme } = useChartStore();
  const { locale, setLocale, tx } = useLocale();

  const initialSort = React.useMemo(() => parseInitialSort(), []);
  const [activeClass, setActiveClass] = React.useState<AssetClass>("crypto");
  const [minVolStr, setMinVolStr] = React.useState(() => readSearchParam("minVol", "0"));
  const [sort, setSort] = React.useState<SortKey>(initialSort.sort);
  const [order, setOrder] = React.useState<"asc" | "desc">(initialSort.order);
  const [filter, setFilter] = React.useState(() => readSearchParam("filter", "all"));
  const [sector, setSector] = React.useState<SectorKey>(() => (readSearchParam("sector", "all") as SectorKey));
  const [queryText, setQueryText] = React.useState("");
  const [lastUpdatedAt, setLastUpdatedAt] = React.useState<number>(Date.now());
  const [secsAgo, setSecsAgo] = React.useState(0);
  const [page, setPage] = React.useState(0);
  const PAGE_SIZE = 25;

  React.useEffect(() => {
    setPage(0);
  }, [activeClass, minVolStr, filter, sector, queryText, sort, order]);

  const isCrypto = activeClass === "crypto";
  const quotesQuery = useQuery({
    queryKey: ["screener-quotes", activeClass],
    queryFn: () => fetchMarketQuotes(activeClass as Exclude<AssetClass, "crypto">),
    enabled: !isCrypto,
    refetchInterval: 60000,
    retry: 1,
  });

  React.useEffect(() => {
    if (isCrypto && tickers.length > 0) setLastUpdatedAt(Date.now());
    else if (!isCrypto && quotesQuery.dataUpdatedAt > 0) setLastUpdatedAt(quotesQuery.dataUpdatedAt);
  }, [isCrypto, tickers, quotesQuery.dataUpdatedAt]);

  React.useEffect(() => {
    const id = setInterval(() => {
      setSecsAgo(Math.max(0, Math.floor((Date.now() - lastUpdatedAt) / 1000)));
    }, 1000);
    return () => clearInterval(id);
  }, [lastUpdatedAt]);

  const minVol = Number(minVolStr || "0");

  const syncUrl = React.useCallback(
    (updates: Partial<{ minVol: string; sort: SortKey; order: "asc" | "desc"; filter: string; sector: SectorKey }>) => {
      const params = new URLSearchParams(window.location.search);
      if (updates.minVol !== undefined) params.set("minVol", updates.minVol);
      if (updates.sort !== undefined) params.set("sort", updates.sort);
      if (updates.order !== undefined) params.set("order", updates.order);
      if (updates.filter !== undefined) params.set("filter", updates.filter);
      if (updates.sector !== undefined) params.set("sector", updates.sector);
      const nextUrl = `${pathname}?${params.toString()}`;
      router.replace(nextUrl);
    },
    [router, pathname]
  );

  const clearAllFilters = () => {
    setMinVolStr("0");
    setFilter("all");
    setSector("all");
    setSort("change");
    setOrder("desc");
    setQueryText("");
    syncUrl({ minVol: "0", filter: "all", sector: "all", sort: "change", order: "desc" });
  };

  const toggleSort = (key: SortKey) => {
    const nextOrder = sort === key && order === "desc" ? "asc" : "desc";
    setSort(key);
    setOrder(nextOrder);
    syncUrl({ sort: key, order: nextOrder });
  };

  const data = React.useMemo(() => {
    const sourceRows = isCrypto
      ? tickers
      : (quotesQuery.data ?? []).map((q) => ({
          symbol: q.symbol,
          lastPrice: q.price,
          priceChange: q.change,
          priceChangePercent: q.changePercent,
          highPrice: q.high,
          lowPrice: q.low,
          volume: q.volume,
          quoteVolume: q.volume,
        }));
    let list = sourceRows.filter((t) => (isCrypto ? t.quoteVolume >= minVol : true));

    if (isCrypto && sector !== "all") {
      list = list.filter((t) => SECTOR_SYMBOLS[sector].has(t.symbol.replace(/USDT$/, "")));
    }

    if (queryText.trim()) {
      const q = queryText.trim().toLowerCase();
      list = list.filter((t) => t.symbol.toLowerCase().includes(q));
    }

    if (filter === "gainers") {
      list = list.filter((t) => t.priceChangePercent > 0);
    } else if (filter === "losers") {
      list = list.filter((t) => t.priceChangePercent < 0);
    } else if (filter === "high-liquidity") {
      list = list.filter((t) => t.quoteVolume >= 50000000);
    } else if (filter === "near-high") {
      list = list.filter((t) => {
        if (!t.highPrice) return false;
        return t.lastPrice / t.highPrice >= 0.95 && t.priceChangePercent > 0;
      });
    } else if (filter === "near-low") {
      list = list.filter((t) => {
        if (!t.lowPrice || t.lowPrice <= 0) return false;
        return t.lastPrice / t.lowPrice <= 1.05 && t.priceChangePercent < 0;
      });
    }

    const dir = order === "desc" ? -1 : 1;
    list = [...list].sort((a, b) => {
      if (sort === "symbol") {
        return a.symbol.localeCompare(b.symbol) * dir;
      }
      const fieldMap: Record<Exclude<SortKey, "symbol">, keyof typeof a> = {
        change: "priceChangePercent",
        volume: "quoteVolume",
        price: "lastPrice",
      };
      const field = fieldMap[sort];
      const va = Number(a[field]);
      const vb = Number(b[field]);
      return (va - vb) * dir;
    });
    return list;
  }, [isCrypto, tickers, quotesQuery.data, minVol, sector, queryText, sort, order, filter]);

  return (
    <div className="flex h-dvh flex-col overflow-x-clip bg-bg/95 text-text">
      <AlertsModal />
      <header className="h-12 border-b border-border bg-surface flex items-center justify-between px-4 shrink-0 gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <Link
            href="/chart"
            className="w-8 h-8 rounded border border-border bg-surface-2 flex items-center justify-center text-muted hover:text-text shrink-0"
            aria-label={tx("رجوع", "Back")}
            title={tx("العودة للرسم البياني", "Back to Chart")}
          >
            <ArrowRight className="w-4 h-4 rtl:rotate-0 ltr:rotate-180" />
          </Link>
          <div className="flex flex-col min-w-0">
            <span className="font-bold text-text text-sm truncate">
              {tx("منصة الفرص", "Screener")}
            </span>
            <span className="text-[11px] text-muted hidden sm:block truncate">
              {tx(
                `مباشر · حُدّث منذ ${secsAgo} ث`,
                `Live · Updated ${secsAgo}s ago`
              )}
            </span>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-muted absolute start-2.5 top-1/2 -translate-y-1/2" />
            <input
              value={queryText}
              onChange={(e) => setQueryText(e.target.value)}
              placeholder={tx("بحث عن رمز…", "Filter symbol…")}
              aria-label={tx("بحث عن رمز", "Filter symbol")}
              className="ps-8 pe-3 py-1 rounded border border-border bg-surface-2 text-xs text-text placeholder:text-muted outline-none focus:border-accent w-32 sm:w-52"
            />
          </div>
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
              onClick={() => {
                setActiveClass(c.value);
                if (c.value !== "crypto") {
                  setMinVolStr("0");
                  setSector("all");
                  if (filter === "high-liquidity") setFilter("all");
                }
              }}
              className={`whitespace-nowrap px-3 py-1 rounded text-xs font-medium transition-colors ${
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

      {/* Mobile filters bar */}
      <div className="flex md:hidden items-center gap-2 px-3 py-2 border-b border-border bg-surface-2 overflow-x-auto no-scrollbar shrink-0">
        {isCrypto && (
          <select
            value={minVolStr}
            onChange={(e) => {
              setMinVolStr(e.target.value);
              syncUrl({ minVol: e.target.value });
            }}
            aria-label={tx("الحد الأدنى للحجم", "Min Volume")}
            className="rounded border border-border bg-surface px-2 py-1 text-xs text-text outline-none"
          >
            {VOL_FILTERS.map((f) => (
              <option key={f.value} value={f.value}>
                {tx("الحجم:", "Vol:")} {locale === "ar" ? f.labelAr : f.labelEn}
              </option>
            ))}
          </select>
        )}
        <select
          value={filter}
          onChange={(e) => {
            setFilter(e.target.value);
            syncUrl({ filter: e.target.value });
          }}
          aria-label={tx("التصفية", "Filter")}
          className="rounded border border-border bg-surface px-2 py-1 text-xs text-text outline-none"
        >
          {(isCrypto ? FILTER_OPTIONS : FILTER_OPTIONS.filter((f) => f.value !== "high-liquidity")).map((f) => (
            <option key={f.value} value={f.value}>
              {locale === "ar" ? f.labelAr : f.labelEn}
            </option>
          ))}
        </select>
        <select
          value={sort}
          onChange={(e) => toggleSort(e.target.value as SortKey)}
          aria-label={tx("الترتيب", "Sort")}
          className="rounded border border-border bg-surface px-2 py-1 text-xs text-text outline-none"
        >
          {SORT_OPTIONS.map((f) => (
            <option key={f.value} value={f.value}>
              {locale === "ar" ? f.labelAr : f.labelEn}
            </option>
          ))}
        </select>
        <span className="text-[11px] font-mono text-muted ms-auto shrink-0">{data.length}</span>
      </div>

      {isCrypto && (
        <div className="flex items-center gap-1 px-3 py-1.5 border-b border-border bg-surface-2/50 overflow-x-auto no-scrollbar shrink-0">
          {SECTOR_OPTIONS.map((opt) => (
            <button
              key={opt.key}
              type="button"
              onClick={() => {
                setSector(opt.key);
                syncUrl({ sector: opt.key });
              }}
              className={`whitespace-nowrap px-2.5 py-0.5 rounded text-[11px] font-medium transition-colors ${
                sector === opt.key
                  ? "bg-accent text-white"
                  : "bg-surface border border-border text-muted hover:text-text"
              }`}
            >
              {locale === "ar" ? opt.ar : opt.en}
            </button>
          ))}
          {(minVolStr !== "0" || filter !== "all" || sector !== "all" || queryText.trim() !== "") && (
            <button
              type="button"
              onClick={clearAllFilters}
              className="ms-auto whitespace-nowrap px-2 py-0.5 rounded border border-border bg-surface text-[11px] text-accent hover:bg-accent/10"
            >
              {tx("مسح الفلاتر", "Clear Filters")}
            </button>
          )}
        </div>
      )}

      <div className="flex-1 flex overflow-hidden">
        <aside className="hidden md:flex w-64 border-e border-border/60 liquid-glass shrink-0 flex-col p-3 overflow-y-auto">
          <div className="space-y-4">
            {isCrypto && (
              <div>
                <h3 className="text-xs font-semibold text-muted uppercase tracking-wider mb-2">
                  {tx("الحد الأدنى للحجم", "Min Volume")}
                </h3>
                <div className="space-y-1">
                  {VOL_FILTERS.map((f) => {
                    const active = String(minVol) === f.value;
                    return (
                      <button
                        key={f.value}
                        onClick={() => {
                          setMinVolStr(f.value);
                          syncUrl({ minVol: f.value });
                        }}
                        className={`w-full py-1.5 px-2.5 rounded border text-start text-xs transition-colors ${
                          active
                            ? "bg-accent/15 text-accent border-accent"
                            : "bg-surface text-muted border-transparent hover:text-text"
                        }`}
                      >
                        {locale === "ar" ? f.labelAr : f.labelEn}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div>
              <h3 className="text-xs font-semibold text-muted uppercase tracking-wider mb-2">
                {tx("التصفية", "Filter")}
              </h3>
              <div className="space-y-1">
                {(isCrypto ? FILTER_OPTIONS : FILTER_OPTIONS.filter((f) => f.value !== "high-liquidity")).map((f) => {
                  const active = filter === f.value;
                  return (
                    <button
                      key={f.value}
                      onClick={() => {
                        setFilter(f.value);
                        syncUrl({ filter: f.value });
                      }}
                      className={`w-full py-1.5 px-2.5 rounded border text-start text-xs transition-colors ${
                        active
                          ? "bg-accent/15 text-accent border-accent"
                          : "bg-surface text-muted border-transparent hover:text-text"
                      }`}
                    >
                      {locale === "ar" ? f.labelAr : f.labelEn}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <h3 className="text-xs font-semibold text-muted uppercase tracking-wider mb-2">
                {tx("الترتيب", "Sort")}
              </h3>
              <div className="space-y-1">
                {SORT_OPTIONS.map((f) => {
                  const active = sort === f.value;
                  return (
                    <button
                      key={f.value}
                      onClick={() => toggleSort(f.value)}
                      className={`w-full py-1.5 px-2.5 rounded border text-start text-xs transition-colors ${
                        active
                          ? "bg-accent/15 text-accent border-accent"
                          : "bg-surface text-muted border-transparent hover:text-text"
                      }`}
                    >
                      <div className="flex justify-between items-center">
                        <span>{locale === "ar" ? f.labelAr : f.labelEn}</span>
                        {active &&
                          (order === "desc" ? (
                            <TrendingDown className="w-3 h-3" />
                          ) : (
                            <TrendingUp className="w-3 h-3" />
                          ))}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="mt-4 p-2.5 rounded border border-border bg-surface text-xs text-muted space-y-2">
            <div>
              <p className="mb-1">{tx("النتائج", "Results")}</p>
              <p className="font-medium text-text font-mono">{data.length}</p>
            </div>
            {(minVolStr !== "0" || filter !== "all" || sector !== "all" || queryText.trim() !== "") && (
              <button
                type="button"
                onClick={clearAllFilters}
                className="w-full py-1 px-2 rounded border border-border bg-surface-2 text-[11px] text-accent hover:bg-accent/10"
              >
                {tx("مسح الفلاتر", "Clear Filters")}
              </button>
            )}
          </div>
        </aside>

        <main className="flex-1 min-w-0 overflow-hidden flex flex-col">
          <div className="overflow-y-auto p-3 flex-1">
            <table className="w-full text-start border-collapse">
              <thead className="border-b border-border/60 text-xs text-muted bg-surface-2/95 backdrop-blur sticky top-0 z-10">
                <tr>
                  <th
                    className="p-2 text-start font-normal cursor-pointer hover:text-text"
                    onClick={() => toggleSort("symbol")}
                  >
                    {tx("الرمز", "Symbol")}{sort === "symbol" ? (order === "asc" ? " ▲" : " ▼") : ""}
                  </th>
                  <th
                    className="p-2 font-normal text-end cursor-pointer hover:text-text"
                    onClick={() => toggleSort("price")}
                  >
                    {tx("السعر", "Price")}{sort === "price" ? (order === "asc" ? " ▲" : " ▼") : ""}
                  </th>
                  <th
                    className="p-2 font-normal text-end cursor-pointer hover:text-text"
                    onClick={() => toggleSort("change")}
                  >
                    {tx("التغيير", "Change")}{sort === "change" ? (order === "asc" ? " ▲" : " ▼") : ""}
                  </th>
                  <th className="p-2 font-normal text-center hidden md:table-cell">
                    {tx("مدى اليوم", "Day Range")}
                  </th>
                  <th
                    className="p-2 font-normal text-end cursor-pointer hover:text-text hidden sm:table-cell"
                    onClick={() => toggleSort("volume")}
                  >
                    {tx("الحجم", "Volume")}{sort === "volume" ? (order === "asc" ? " ▲" : " ▼") : ""}
                  </th>
                  <th className="p-2 text-start font-normal hidden lg:table-cell">
                    {tx("القطاع", "Sector")}
                  </th>
                  <th className="p-2 text-start font-normal">{tx("الإجراء", "Action")}</th>
                </tr>
              </thead>
              <tbody className="text-sm divide-y divide-border">
                {data.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE).map((t) => {
                  const up = t.priceChangePercent >= 0;
                  const volStr = isCrypto
                    ? formatCompactUsd(t.quoteVolume)
                    : t.quoteVolume.toLocaleString(undefined, { maximumFractionDigits: 0 });
                  const rangeSpan = (t.highPrice ?? 0) - (t.lowPrice ?? 0);
                  const rangePct =
                    rangeSpan > 0
                      ? Math.min(100, Math.max(4, ((t.lastPrice - (t.lowPrice ?? 0)) / rangeSpan) * 100))
                      : 50;
                  const secKey = isCrypto ? getCryptoSector(t.symbol) : null;
                  const secOpt = secKey ? SECTOR_OPTIONS.find((o) => o.key === secKey) : null;
                  const displayName = getAssetDisplayName(t.symbol, locale);
                  return (
                    <tr key={t.symbol} className="hover:bg-surface-2/50 transition-colors">
                      <td className="p-2 text-text">
                        <div className="flex items-center gap-2 min-w-0">
                          <AssetIcon symbol={t.symbol} size={24} />
                          <div className="flex flex-col min-w-0">
                            <span className="font-mono font-semibold text-xs sm:text-sm truncate">
                              {t.symbol}
                            </span>
                            <span className="text-[11px] text-muted truncate max-w-[140px]">
                              {displayName}
                            </span>
                          </div>
                        </div>
                      </td>
                      <td dir="ltr" className="p-2 font-mono text-text text-end">
                        {formatAssetPrice(t.lastPrice, t.symbol)}
                      </td>
                      <td
                        dir="ltr"
                        className={`p-2 font-mono text-end ${up ? "text-up" : "text-down"}`}
                      >
                        {formatSignedPercent(t.priceChangePercent)}
                      </td>
                      <td className="p-2 hidden md:table-cell">
                        <div className="w-24 mx-auto">
                          <div className="h-1.5 rounded-full bg-surface-2 border border-border overflow-hidden">
                            <div
                              className="h-full bg-accent rounded-full"
                              style={{ width: `${rangePct}%` }}
                            />
                          </div>
                        </div>
                      </td>
                      <td dir="ltr" className="p-2 font-mono text-muted text-end hidden sm:table-cell">
                        {volStr}
                      </td>
                      <td className="p-2 text-xs text-muted hidden lg:table-cell">
                        {secOpt ? (
                          <span className="px-1.5 py-0.5 rounded bg-surface-2 border border-border text-[10px]">
                            {locale === "ar" ? secOpt.ar : secOpt.en}
                          </span>
                        ) : (
                          <span>—</span>
                        )}
                      </td>
                      <td className="p-2">
                        <div className="flex gap-1">
                          <button
                            className="flex-1 py-1 px-2 rounded border border-border bg-surface text-xs text-muted hover:bg-accent hover:text-white transition-colors"
                            onClick={() => router.push(`/market/${encodeURIComponent(t.symbol)}`)}
                          >
                            {tx("عرض", "View")}
                          </button>
                          <button
                            className="w-8 py-1 rounded border border-border bg-surface text-xs text-muted hover:bg-accent hover:text-white flex items-center justify-center transition-colors"
                            onClick={() => {
                              setPrefillSymbol(t.symbol);
                              setAlertsModalOpen(true);
                            }}
                            title={tx("تنبيه", "Set alert")}
                            aria-label={tx("تنبيه", "Set alert")}
                          >
                            <Bell className="w-3 h-3" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {data.length === 0 && (isCrypto ? isLoading : quotesQuery.isLoading) &&
                  Array.from({ length: 8 }).map((_, idx) => (
                    <tr key={`sk-${idx}`} className="border-b border-border/50">
                      <td className="p-2"><div className="h-4 w-24 rounded mx-skeleton" /></td>
                      <td className="p-2"><div className="h-4 w-16 rounded mx-skeleton ms-auto" /></td>
                      <td className="p-2"><div className="h-4 w-14 rounded mx-skeleton ms-auto" /></td>
                      <td className="p-2 hidden md:table-cell"><div className="h-3 w-20 rounded mx-skeleton mx-auto" /></td>
                      <td className="p-2 hidden sm:table-cell"><div className="h-4 w-16 rounded mx-skeleton ms-auto" /></td>
                      <td className="p-2 hidden lg:table-cell"><div className="h-4 w-14 rounded mx-skeleton" /></td>
                      <td className="p-2"><div className="h-6 w-14 rounded mx-skeleton" /></td>
                    </tr>
                  ))}
                {data.length === 0 && !(isCrypto ? isLoading : quotesQuery.isLoading) && (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-xs text-muted">
                      {!isCrypto && quotesQuery.isError
                        ? tx("تعذر تحميل الأسعار المتأخرة من الخادم.", "Failed to load delayed market quotes.")
                        : tx("لا توجد نتائج", "No results")}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="px-3 py-2 text-[11px] text-muted border-t border-border flex flex-wrap items-center justify-between gap-2">
            <span>
              {isCrypto
                ? tx("بيانات مباشرة من Binance Vision لأزواج USDT · للأغراض التعليمية فقط.", "Live Binance Vision USDT spot data · For information & learning only.")
                : tx("بيانات الأسواق العالمية عبر Yahoo Finance (متأخرة) · للأغراض التعليمية فقط.", "Global market quotes from Yahoo Finance (delayed) · For information & learning only.")}
            </span>
            <div className="flex items-center gap-2">
              {data.length > PAGE_SIZE && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={page <= 0}
                    onClick={() => setPage((p) => Math.max(0, p - 1))}
                    className="px-2 py-0.5 rounded border border-border bg-surface hover:border-accent disabled:opacity-40"
                  >
                    {tx("السابق", "Prev")}
                  </button>
                  <span className="font-mono">
                    {page + 1}/{Math.ceil(data.length / PAGE_SIZE)}
                  </span>
                  <button
                    type="button"
                    disabled={(page + 1) * PAGE_SIZE >= data.length}
                    onClick={() => setPage((p) => p + 1)}
                    className="px-2 py-0.5 rounded border border-border bg-surface hover:border-accent disabled:opacity-40"
                  >
                    {tx("التالي", "Next")}
                  </button>
                </div>
              )}
              <span className="font-mono shrink-0"><span dir="ltr">{data.length}</span> {tx("زوج", "pairs")}</span>
            </div>
          </div>
        </main>
      </div>
      <MobileNav />
    </div>
  );
}
