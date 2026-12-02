"use client";

import * as React from "react";
import { useRouter, usePathname } from "next/navigation";
import { useBinanceTickers } from "@/lib/use-binance-tickers";
import { useChartStore } from "@/lib/store";
import { PanelLeft, TrendingUp, TrendingDown, Bell } from "lucide-react";

const VOL_FILTERS = [
  { label: "لا شيء / None", value: "0" },
  { label: "$1M+", value: "1000000" },
  { label: "$10M+", value: "10000000" },
  { label: "$100M+", value: "100000000" },
];

const SORT_OPTIONS = [
  { label: "التغيير / Change", value: "change" },
  { label: "الحجم / Volume", value: "volume" },
  { label: "السعر / Price", value: "price" },
];

function readSearchParam(key: string, def: string): string {
  if (typeof window === "undefined") return def;
  return new URLSearchParams(window.location.search).get(key) || def;
}

export default function ScreenerPage() {
  const router = useRouter();
  const pathname = usePathname();
  const { tickers } = useBinanceTickers();
  const { setPrefillSymbol, setAlertsModalOpen } = useChartStore();

  const [minVolStr, setMinVolStr] = React.useState(() => readSearchParam("minVol", "0"));
  const [sort, setSort] = React.useState(() => readSearchParam("sort", "change"));
  const [order, setOrder] = React.useState(() => readSearchParam("order", "desc"));
  const [filter, setFilter] = React.useState(() => readSearchParam("filter", "all"));

  const [search, setSearch] = React.useState("");

  React.useEffect(() => {
    setSearch(window.location.search);
  }, []);

  const minVol = Number(minVolStr || "0");

  const syncUrl = React.useCallback(
    (updates: Partial<{ minVol: string; sort: string; order: string; filter: string }>) => {
      const params = new URLSearchParams(window.location.search);
      if (updates.minVol !== undefined) params.set("minVol", updates.minVol);
      if (updates.sort !== undefined) params.set("sort", updates.sort);
      if (updates.order !== undefined) params.set("order", updates.order);
      if (updates.filter !== undefined) params.set("filter", updates.filter);
      router.push(`${pathname}?${params.toString()}`);
    },
    [router, pathname]
  );

  const data = React.useMemo(() => {
    let list = tickers.filter((t) => t.quoteVolume >= minVol);

    if (filter === "gainers") {
      list = list.filter((t) => t.priceChangePercent > 0);
    } else if (filter === "losers") {
      list = list.filter((t) => t.priceChangePercent < 0);
    } else if (filter === "high-liquidity") {
      list = list.filter((t) => t.quoteVolume >= 50000000);
    } else if (filter === "near-high") {
      list = list.filter((t) => {
        const near = t.lastPrice / t.highPrice >= 0.95;
        return near && t.priceChangePercent > 0;
      });
    }

    const dir = order === "desc" ? -1 : 1;
    list.sort((a, b) => {
      const va = a[sort as keyof typeof a];
      const vb = b[sort as keyof typeof b];
      if (va < vb) return -1 * dir;
      if (va > vb) return 1 * dir;
      return 0;
    });
    return list;
  }, [tickers, minVol, sort, order, filter]);

  React.useEffect(() => {
    // Persist initial params to URL on mount if not present
    const params = new URLSearchParams(window.location.search);
    const changed: Partial<{ minVol: string; sort: string; order: string; filter: string }> = {};
    if (!params.has("minVol")) changed.minVol = minVolStr;
    if (!params.has("sort")) changed.sort = sort;
    if (!params.has("order")) changed.order = order;
    if (!params.has("filter")) changed.filter = filter;
    if (Object.keys(changed).length > 0) {
      syncUrl(changed);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="flex h-dvh flex-col overflow-x-clip">
      <header className="h-12 border-b border-border bg-surface flex items-center justify-between px-4 shrink-0">
        <div className="flex items-center gap-2">
          <button
            className="w-8 h-8 rounded border border-border bg-surface-2 flex items-center justify-center text-muted hover:text-text"
            onClick={() => {
              window.location.href = "/";
            }}
            aria-label="رجوع / Back"
          >
            <PanelLeft className="w-4 h-4" />
          </button>
          <div className="flex flex-col">
            <span className="font-bold text-text font-mono">منصة الفرص / Screener</span>
            <span className="text-xs text-muted">مرشحات مباشرة على بينايس فيجن</span>
          </div>
        </div>
      </header>

      <div className="flex-1 flex overflow-hidden">
        <aside className="w-72 border-r border-border bg-surface-2 shrink-0 flex flex-col p-3 overflow-y-auto">
          <div className="space-y-3">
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
                      className={`w-full py-1.5 px-2 rounded border border-transparent text-left text-xs transition-colors ${active ? "bg-accent/10 text-accent border-accent" : "bg-surface text-muted hover:text-text hover:bg-surface/50"}`}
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
                      className={`w-full py-1.5 px-2 rounded border border-transparent text-left text-xs transition-colors ${active ? "bg-accent/10 text-accent border-accent" : "bg-surface text-muted hover:text-text hover:bg-surface/50"}`}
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
                      onClick={() => {
                        const nextOrder = sort === f.value && order === "desc" ? "asc" : "desc";
                        setSort(f.value);
                        setOrder(nextOrder);
                        syncUrl({ sort: f.value, order: nextOrder });
                      }}
                      className={`w-full py-1.5 px-2 rounded border border-transparent text-left text-xs transition-colors ${active ? "bg-accent/10 text-accent border-accent" : "bg-surface text-muted hover:text-text hover:bg-surface/50"}`}
                    >
                      <div className="flex justify-between">
                        <span>{f.label}</span>
                        {active && (order === "desc" ? <TrendingDown className="w-3 h-3" /> : <TrendingUp className="w-3 h-3" />)}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
          <div className="mt-4 p-2 rounded border border-border bg-surface text-xs text-muted">
            <p className="mb-1">نتائج / Results</p>
            <p className="font-medium text-text">{data.length}</p>
          </div>
        </aside>

        <main className="flex-1 min-w-0 overflow-hidden flex flex-col">
          <div className="overflow-y-auto p-3">
            <table className="w-full text-left border-collapse">
              <thead className="border-b border-border text-xs text-muted bg-surface-2 sticky top-0 z-10">
                <tr>
                  <th className="py-2 pr-2 font-normal cursor-pointer" onClick={() => {}}>
                    الرمز / Symbol
                  </th>
                  <th className="py-2 pr-2 font-normal text-right">السعر / Price</th>
                  <th className="py-2 pr-2 font-normal text-right">التغيير / Change</th>
                  <th className="py-2 pr-2 font-normal text-right">الحجم / Volume</th>
                  <th className="py-2">الإجراء / Action</th>
                </tr>
              </thead>
              <tbody className="text-sm divide-y divide-border">
                {data.slice(0, 200).map((t) => {
                  const up = t.priceChangePercent >= 0;
                  const volStr = t.quoteVolume.toLocaleString(undefined, {
                    maximumFractionDigits: 0,
                  });
                  return (
                    <tr key={t.symbol} className="hover:bg-surface/50 transition-colors">
                      <td className="py-2 pr-2 font-mono text-text">{t.symbol}</td>
                      <td className="py-2 pr-2 font-mono text-text text-right">{t.lastPrice.toFixed(4)}</td>
                      <td className={`py-2 pr-2 font-mono text-right ${up ? "text-up" : "text-down"}`}>
                        {up ? "+" : ""}{t.priceChangePercent.toFixed(2)}%
                      </td>
                      <td className="py-2 pr-2 font-mono text-muted text-right">{volStr} USDT</td>
                      <td className="py-2 pr-2">
                        <div className="flex gap-1">
                          <button
                            className="flex-1 py-1 rounded border border-border bg-surface text-xs text-muted hover:bg-accent hover:text-white transition-colors"
                            onClick={() => {
                              window.location.href = `/market/${t.symbol}`;
                            }}
                          >
                            عرض / View
                          </button>
                          <button
                            className="w-8 py-1 rounded border border-border bg-surface text-xs text-muted hover:bg-accent hover:text-white transition-colors"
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
                    <td colSpan={5} className="py-4 text-center text-xs text-muted">
                      لا توجد نتائج / No results
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="px-3 py-2 text-xs text-muted border-t border-border">
            <span>استعلام: {search}</span>
          </div>
        </main>
      </div>
    </div>
  );
}
