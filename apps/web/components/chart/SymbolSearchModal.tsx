"use client";

import * as React from "react";
import { X, Search } from "lucide-react";
import { useChartStore } from "@/lib/store";
import { useLocale } from "@/lib/locale";
import {
  ASSET_CLASSES,
  getCuratedAssets,
  type AssetClass,
} from "@mersadx/shared";

export const SymbolSearchModal: React.FC = () => {
  const { symbolSearchOpen, setSymbolSearchOpen, setSymbol, symbol } = useChartStore();
  const { locale } = useLocale();
  const [activeClass, setActiveClass] = React.useState<AssetClass>("crypto");
  const [query, setQuery] = React.useState("");

  React.useEffect(() => {
    if (!symbolSearchOpen) {
      setQuery("");
    }
  }, [symbolSearchOpen]);

  if (!symbolSearchOpen) return null;

  const assets = getCuratedAssets(activeClass);
  const q = query.trim().toLowerCase();
  const filtered = q
    ? assets.filter(
        (a) =>
          a.symbol.toLowerCase().includes(q) ||
          a.nameEn.toLowerCase().includes(q) ||
          a.nameAr.includes(query.trim())
      )
    : assets;

  const select = (sym: string) => {
    setSymbol(sym);
    setSymbolSearchOpen(false);
  };

  return (
    <div
      className="fixed inset-0 z-[100] flex items-start justify-center bg-black/60 backdrop-blur-sm p-4 pt-[10vh]"
      role="dialog"
      aria-modal="true"
      aria-label="رمز السوق / Symbol search"
      onClick={() => setSymbolSearchOpen(false)}
    >
      <div
        className="w-full max-w-lg rounded-xl border border-border bg-surface shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 px-4 py-3 border-b border-border">
          <Search className="w-4 h-4 text-muted" />
          <input
            autoFocus
            className="flex-1 bg-transparent text-sm text-text outline-none placeholder:text-muted"
            placeholder="بحث عن رمز… / Search symbol"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <button
            className="w-6 h-6 rounded border border-border bg-surface-2 text-muted hover:text-text flex items-center justify-center"
            onClick={() => setSymbolSearchOpen(false)}
            aria-label="إغلاق / Close"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex gap-1 px-3 py-2 overflow-x-auto border-b border-border">
          {ASSET_CLASSES.map((c) => {
            const active = activeClass === c.value;
            return (
              <button
                key={c.value}
                onClick={() => setActiveClass(c.value)}
                className={`whitespace-nowrap px-2.5 py-1 rounded text-xs font-medium transition-colors ${
                  active
                    ? "bg-accent/10 text-accent border border-accent"
                    : "bg-surface-2 text-muted border border-transparent hover:text-text"
                }`}
              >
                {locale === "ar" ? c.labelAr : c.labelEn}
                {c.delayed && <span className="ml-1 text-[9px] text-amber-500">•</span>}
              </button>
            );
          })}
        </div>

        <div className="max-h-[50vh] overflow-y-auto p-2">
          {filtered.map((a) => {
            const active = a.symbol === symbol;
            return (
              <button
                key={a.symbol}
                onClick={() => select(a.symbol)}
                className={`w-full flex items-center justify-between px-3 py-2 rounded text-left transition-colors ${
                  active ? "bg-accent/10 text-accent" : "hover:bg-surface-2 text-text"
                }`}
              >
                <span className="flex flex-col">
                  <span className="text-sm font-medium">{a.symbol}</span>
                  <span className="text-xs text-muted">
                    {locale === "ar" ? a.nameAr : a.nameEn}
                  </span>
                </span>
                {getCuratedAssets(activeClass).length > 0 && (
                  <span className="text-[10px] text-muted">
                    {ASSET_CLASSES.find((c) => c.value === activeClass)?.delayed
                      ? locale === "ar"
                        ? "متأخر"
                        : "Delayed"
                      : locale === "ar"
                        ? "مباشر"
                        : "Live"}
                  </span>
                )}
              </button>
            );
          })}
          {filtered.length === 0 && (
            <div className="py-6 text-center text-xs text-muted">
              لا توجد نتائج / No results
            </div>
          )}
        </div>
      </div>
    </div>
  );
};