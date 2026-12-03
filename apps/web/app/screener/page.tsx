"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, usePathname } from "next/navigation";
import { useBinanceTickers } from "@/lib/use-binance-tickers";
import { useChartStore } from "@/lib/store";
import { AlertsModal } from "@/components/indicators/AlertsModal";
import { ArrowRight, TrendingUp, TrendingDown, Bell, Search } from "lucide-react";

const VOL_FILTERS = [
  { label: "لا شيء / None", value: "0" },
  { label: "$1M+", value: "1000000" },
  { label: "$10M+", value: "10000000" },
  { label: "$100M+", value: "100000000" },
];

type SortKey = "change" | "volume" | "price" | "symbol";

const SORT_OPTIONS: { label: string; value: SortKey }[] = [
  { label: "التغيير / Change", value: "change" },
  { label: "الحجم / Volume", value: "volume" },
  { label: "السعر / Price", value: "price" },
  { label: "الرمز / Symbol", value: "symbol" },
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
  const { setPrefillSymbol, setAlertsModalOpen } = useChartStore();

  const initialSort = React.useMemo(() => parseInitialSort(), []);
  const [minVolStr, setMinVolStr] = React.useState(() => readSearchParam("minVol", "0"));
  const [sort, setSort] = React.useState<SortKey>(initialSort.sort);
  const [order, setOrder] = React.useState<"asc" | "desc">(initialSort.order);
  const [filter, setFilter] = React.useState(() => readSearchParam("filter", "all"));
  const [queryText, setQueryText] = React.useState("");
  const [queryDisplay, setQueryDisplay] = React.useState("");

  React.useEffect(() => {
    setQueryDisplay(window.location.search);
  }, [minVolStr, sort, order, filter]);

  const minVol = Number(minVolStr || "0");

  const syncUrl = React.useCallback(
    (updates: Partial<{ minVol: string; sort: SortKey; order: "asc" | "desc"; filter: string }>) => {
      const params = new URLSearchParams(window.location.search);
      if (updates.minVol !== undefined) params.set("minVol", updates.minVol);
      if (updates.sort !== undefined) params.set("sort", updates.sort);
      if (updates.order !== undefined) params.set("order", updates.order);
      if (updates.filter !== undefined) params.set("filter", updates.filter);
      const nextUrl = `${pathname}?${params.toString()}`;
      setQueryDisplay(`?${params.toString()}`);
      router.replace(nextUrl);
    },
    [router, pathname]
  );

  const toggleSort = (key: SortKey) => {
    const nextOrder = sort === key && order === "desc" ? "asc" : "desc";
    setSort(key);
    setOrder(nextOrder);
    syncUrl({ sort: key, order: nextOrder });
  };

  const data = React.useMemo(() => {
    let list = tickers.filter((t) => t.quoteVolume >= minVol);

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
  }, [tickers, minVol, queryText, sort, order, filter]);

  return (
    <div className="flex h-dvh flex-col overflow-x-clip bg-surface text-text">
      <AlertsModal />
      <header className="h-12 border-b border-border bg-surface flex items-center justify-between px-4 shrink-0 gap-3">
        <div className="flex items-center gap-3">
          <Link
            href="/chart"
            className="w-8 h-8 rounded border border-border bg-surface-2 flex items-center justify-center text-muted hover:text-text"
            aria-label="رجوع / Back"
          >
            <ArrowRight className="w-4 h-4" />
          </Link>
          <div className="flex flex-col">
            <span className="font-bold text-text text-sm">منصة الفرص / Screener</span>
            <span className="text-[11px] text-muted">مرشحات مباشرة على باينانس فيجن</span>
          </div>
        </div>
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-muted absolute start-2.5 top-1/2 -translate-y-1/2" />
          <input
            value={queryText}
            onChange={(e) => setQueryText(e.target.value)}
            placeholder="بحث عن رمز… / Filter symbol"
            className="ps-8 pe-3 py-1 rounded border border-border bg-surface-2 text-xs text-text outline-none focus:border-accent w-44 sm:w-56"
          />
        </div>
      </header>

      <div className="flex-1 flex overflow-hidden">
        <aside className="hidden md:flex w-64 border-e border-border bg-surface-2 shrink-0 flex-col p-3 overflow-y-auto">
          <div className="space-y-4">
            <div>
              <h3 className="text-xs font-semibold text-muted uppercase tracking-wider mb-2">
                الحد الأدنى للحجم / Min Volume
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
                          ? "bg-accent/10 text-accent border-accent"
                          : "bg-surface text-muted border-transparent hover:text-text"
                      }`}
                    >
                      {f.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <h3 className="text-xs font-semibold text-muted uppercase tracking-wider mb-2">
                التصفية / Filter
              </h3>
              <div className="space-y-1">
                {[
                  { label: "الكل / All", value: "all" },
                  { label: "الصاعدون / Gainers", value: "gainers" },
                  { label: "الهابطون / Losers", value: "losers" },
                  { label: "سيولة عالية / High Liquidity", value: "high-liquidity" },
                  { label: "قريب من القمة / Near High", value: "near-high" },
                ].map((f) => {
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
                          ? "bg-accent/10 text-accent border-accent"
                          : "bg-surface text-muted border-transparent hover:text-text"
                      }`}
                    >
                      {f.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <h3 className="text-xs font-semibold text-muted uppercase tracking-wider mb-2">
                الترتيب / Sort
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
                          ? "bg-accent/10 text-accent border-accent"
                          : "bg-surface text-muted border-transparent hover:text-text"
                      }`}
                    >
                      <div className="flex justify-between items-center">
                        <span>{f.label}</span>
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

          <div className="mt-4 p-2.5 rounded border border-border bg-surface text-xs text-muted">
            <p className="mb-1">نتائج / Results</p>
            <p className="font-medium text-text font-mono">{data.length}</p>
          </div>
        </aside>

        <main className="flex-1 min-w-0 overflow-hidden flex flex-col">
          <div className="overflow-y-auto p-3 flex-1">
            <table className="w-full text-start border-collapse">
              <thead className="border-b border-border text-xs text-muted bg-surface-2 sticky top-0 z-10">
                <tr>
                  <th
                    className="p-2 font-normal cursor-pointer hover:text-text"
                    onClick={() => toggleSort("symbol")}
                  >
                    الرمز / Symbol
                  </th>
                  <th
                    className="p-2 font-normal text-end cursor-pointer hover:text-text"
                    onClick={() => toggleSort("price")}
                  >
                    السعر / Price
                  </th>
                  <th
                    className="p-2 font-normal text-end cursor-pointer hover:text-text"
                    onClick={() => toggleSort("change")}
                  >
                    التغيير / Change
                  </th>
                  <th
                    className="p-2 font-normal text-end cursor-pointer hover:text-text hidden sm:table-cell"
                    onClick={() => toggleSort("volume")}
                  >
                    الحجم / Volume
                  </th>
                  <th className="p-2 font-normal">الإجراء / Action</th>
                </tr>
              </thead>
              <tbody className="text-sm divide-y divide-border">
                {data.slice(0, 200).map((t) => {
                  const up = t.priceChangePercent >= 0;
                  const volStr = t.quoteVolume.toLocaleString(undefined, {
                    maximumFractionDigits: 0,
                  });
                  return (
                    <tr key={t.symbol} className="hover:bg-surface-2/50 transition-colors">
                      <td className="p-2 font-mono text-text">{t.symbol}</td>
                      <td className="p-2 font-mono text-text text-end">
                        {t.lastPrice.toFixed(t.lastPrice >= 1 ? 2 : 5)}
                      </td>
                      <td className={`p-2 font-mono text-end ${up ? "text-up" : "text-down"}`}>
                        {up ? "+" : ""}
                        {t.priceChangePercent.toFixed(2)}%
                      </td>
                      <td className="p-2 font-mono text-muted text-end hidden sm:table-cell">
                        {volStr} USDT
                      </td>
                      <td className="p-2">
                        <div className="flex gap-1">
                          <button
                            className="flex-1 py-1 px-2 rounded border border-border bg-surface text-xs text-muted hover:bg-accent hover:text-white transition-colors"
                            onClick={() => router.push(`/market/${t.symbol}`)}
                          >
                            عرض / View
                          </button>
                          <button
                            className="w-8 py-1 rounded border border-border bg-surface text-xs text-muted hover:bg-accent hover:text-white flex items-center justify-center transition-colors"
                            onClick={() => {
                              setPrefillSymbol(t.symbol);
                              setAlertsModalOpen(true);
                            }}
                            title="تنبيه / Set alert"
                            aria-label="Set alert"
                          >
                            <Bell className="w-3 h-3" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {data.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-xs text-muted">
                      {isLoading
                        ? "يتم تحميل أزواج باينانس فيجن… / Loading live pairs…"
                        : "لا توجد نتائج / No results"}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="px-3 py-2 text-xs text-muted border-t border-border font-mono truncate">
            <span>{queryDisplay || "?minVol=0&sort=change&order=desc"}</span>
          </div>
        </main>
      </div>
    </div>
  );
}
