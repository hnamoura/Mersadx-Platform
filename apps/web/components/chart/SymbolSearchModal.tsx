"use client";

import * as React from "react";
import { X, Search, Star } from "lucide-react";
import { useChartStore } from "@/lib/store";
import { useLocale } from "@/lib/locale";
import { useBinanceTickers } from "@/lib/use-binance-tickers";
import {
  ASSET_CLASSES,
  getCuratedAssets,
  type AssetClass,
} from "@mersadx/shared";

export const SymbolSearchModal: React.FC = () => {
  const {
    symbolSearchOpen,
    setSymbolSearchOpen,
    symbolSearchPrefill,
    setSymbolSearchPrefill,
    setSymbol,
    symbol,
    watchlist,
    addToWatchlist,
    removeFromWatchlist,
  } = useChartStore();
  const { locale, tx } = useLocale();
  const { tickers } = useBinanceTickers();
  const [activeClass, setActiveClass] = React.useState<AssetClass>("crypto");
  const [query, setQuery] = React.useState("");

  React.useEffect(() => {
    if (!symbolSearchOpen) {
      setQuery("");
      if (symbolSearchPrefill) setSymbolSearchPrefill("");
    } else if (symbolSearchPrefill) {
      setQuery(symbolSearchPrefill);
    }
  }, [symbolSearchOpen, symbolSearchPrefill, setSymbolSearchPrefill]);

  const tickerMap = React.useMemo(() => {
    const m = new Map<string, { price: number; pct: number; quoteVol: number }>();
    for (const t of tickers) {
      m.set(t.symbol, {
        price: t.lastPrice,
        pct: t.priceChangePercent,
        quoteVol: t.quoteVolume,
      });
    }
    return m;
  }, [tickers]);

  const items = React.useMemo(() => {
    const curated = getCuratedAssets(activeClass);
    const q = query.trim().toLowerCase();
    const qRaw = query.trim();

    const matchesAsset = (a: {
      symbol: string;
      nameEn: string;
      nameAr: string;
      aliases?: string[];
    }) => {
      if (!q) return true;
      return (
        a.symbol.toLowerCase().includes(q) ||
        a.nameEn.toLowerCase().includes(q) ||
        a.nameAr.includes(qRaw) ||
        Boolean(a.aliases?.some((al) => al.toLowerCase().includes(q) || al.includes(qRaw)))
      );
    };

    if (activeClass === "crypto") {
      const curatedMap = new Map(curated.map((c) => [c.symbol, c]));
      const list = tickers.length
        ? [...tickers]
            .sort((a, b) => b.quoteVolume - a.quoteVolume)
            .map((t) => {
              const c = curatedMap.get(t.symbol);
              return {
                symbol: t.symbol,
                nameEn: c?.nameEn ?? t.symbol.replace(/USDT$/, " / USDT"),
                nameAr: c?.nameAr ?? t.symbol.replace(/USDT$/, ""),
                aliases: c?.aliases,
                price: t.lastPrice,
                pct: t.priceChangePercent,
              };
            })
        : curated.map((c) => ({
            symbol: c.symbol,
            nameEn: c.nameEn,
            nameAr: c.nameAr,
            aliases: c.aliases,
            price: undefined as number | undefined,
            pct: undefined as number | undefined,
          }));

      const filtered = q ? list.filter(matchesAsset) : list;
      if (filtered.length > 0 || !q) return filtered.slice(0, 80);

      // Cross-market fallback so aliases like "US100", "gold", or "cib" match from any tab
      return ASSET_CLASSES.flatMap((cls) =>
        getCuratedAssets(cls.value)
          .filter(matchesAsset)
          .map((c) => ({
            symbol: c.symbol,
            nameEn: c.nameEn,
            nameAr: c.nameAr,
            aliases: c.aliases,
            price: undefined as number | undefined,
            pct: undefined as number | undefined,
          }))
      ).slice(0, 40);
    }

    const filtered = q ? curated.filter(matchesAsset) : curated;
    if (filtered.length > 0 || !q) {
      return filtered.map((c) => ({
        symbol: c.symbol,
        nameEn: c.nameEn,
        nameAr: c.nameAr,
        aliases: c.aliases,
        price: undefined as number | undefined,
        pct: undefined as number | undefined,
      }));
    }

    return ASSET_CLASSES.flatMap((cls) =>
      getCuratedAssets(cls.value)
        .filter(matchesAsset)
        .map((c) => ({
          symbol: c.symbol,
          nameEn: c.nameEn,
          nameAr: c.nameAr,
          aliases: c.aliases,
          price: undefined as number | undefined,
          pct: undefined as number | undefined,
        }))
    ).slice(0, 40);
  }, [activeClass, query, tickers]);

  if (!symbolSearchOpen) return null;

  const select = (sym: string) => {
    setSymbol(sym);
    setSymbolSearchOpen(false);
  };

  return (
    <div
      className="fixed inset-0 z-[100] flex items-start justify-center bg-black/60 backdrop-blur-sm p-4 pt-[10vh]"
      role="dialog"
      aria-modal="true"
      aria-label="Symbol Search Modal"
      onClick={() => setSymbolSearchOpen(false)}
    >
      <div
        className="w-full max-w-lg rounded-xl border border-border bg-surface text-text shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 px-4 py-3 border-b border-border bg-surface-2/50">
          <Search className="w-4 h-4 text-muted shrink-0" />
          <input
            autoFocus
            className="flex-1 bg-transparent text-sm text-text outline-none placeholder:text-muted"
            placeholder={tx("ابحث عن رمز أو اسم شائع (مثل الذهب، US100)…", "Search symbol or alias (e.g. Gold, US100, BTC)…")}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") setSymbolSearchOpen(false);
              if (e.key === "Enter" && items.length > 0) select(items[0].symbol);
            }}
          />
          <button
            className="w-7 h-7 rounded border border-border bg-surface text-muted hover:text-text flex items-center justify-center"
            onClick={() => setSymbolSearchOpen(false)}
            aria-label={tx("إغلاق", "Close")}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex gap-1 px-3 py-2 overflow-x-auto border-b border-border bg-surface">
          {ASSET_CLASSES.map((c) => {
            const active = activeClass === c.value;
            return (
              <button
                key={c.value}
                onClick={() => setActiveClass(c.value)}
                className={`whitespace-nowrap px-2.5 py-1 rounded text-xs font-medium transition-colors ${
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

        <div className="max-h-[50vh] overflow-y-auto p-2 space-y-0.5">
          {items.map((a) => {
            const active = a.symbol === symbol;
            const inWatchlist = watchlist.some((w) => w.symbol === a.symbol);
            const t = tickerMap.get(a.symbol);
            const price = a.price ?? t?.price;
            const pct = a.pct ?? t?.pct;
            const isDelayedClass = ASSET_CLASSES.find((c) => c.value === activeClass)?.delayed;
            return (
              <div
                key={a.symbol}
                className={`w-full flex items-center justify-between px-3 py-2 rounded transition-colors ${
                  active ? "bg-accent/10 text-accent" : "hover:bg-surface-2 text-text"
                }`}
              >
                <button
                  onClick={() => select(a.symbol)}
                  className="flex-1 flex items-center justify-between text-start min-w-0"
                >
                  <span className="flex flex-col min-w-0">
                    <span className="text-sm font-medium font-mono">{a.symbol}</span>
                    <span className="text-xs text-muted truncate">
                      {locale === "ar" ? a.nameAr : a.nameEn}
                    </span>
                  </span>
                  <span className="flex items-center gap-3 ms-3 shrink-0">
                    {price !== undefined && (
                      <span className="flex flex-col items-end font-mono text-xs">
                        <span className="text-text">{price.toFixed(price >= 1 ? 2 : 5)}</span>
                        {pct !== undefined && (
                          <span className={pct >= 0 ? "text-up" : "text-down"}>
                            {pct >= 0 ? "+" : ""}
                            {pct.toFixed(2)}%
                          </span>
                        )}
                      </span>
                    )}
                    <span className="text-[10px] text-muted">
                      {isDelayedClass ? tx("متأخر", "Delayed") : tx("مباشر", "Live")}
                    </span>
                  </span>
                </button>
                <button
                  onClick={() =>
                    inWatchlist ? removeFromWatchlist(a.symbol) : addToWatchlist(a.symbol)
                  }
                  className={`ms-2 p-1 rounded hover:bg-surface ${
                    inWatchlist ? "text-amber-400" : "text-muted hover:text-text"
                  }`}
                  title={
                    inWatchlist
                      ? tx("إزالة من المراقبة", "Remove from watchlist")
                      : tx("إضافة للمراقبة", "Add to watchlist")
                  }
                  aria-label={tx("تبديل قائمة المراقبة", "Toggle watchlist")}
                >
                  <Star className="w-3.5 h-3.5" fill={inWatchlist ? "currentColor" : "none"} />
                </button>
              </div>
            );
          })}
          {items.length === 0 && (
            <div className="py-6 text-center text-xs text-muted">
              {tx("لا توجد نتائج", "No results")}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
