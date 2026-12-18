"use client";

import * as React from "react";
import {
  Bookmark,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Download,
  Flag,
  Layers,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import {
  detectAssetClass,
  formatAssetPrice,
  formatCompactUsd,
  isDelayedSymbol,
  isWatchlistSectionEntry,
  parseSymbolDescriptor,
  splitSymbolWorkspaceTag,
  stripSymbolWorkspaceTag,
  type TickerView,
} from "@mersadx/shared";
import { WatchlistRow } from "@/components/layout/WatchlistRow";
import { fetchPerpFuturesInfo, type PerpFuturesInfo } from "@/lib/futures";
import { useLocale } from "@/lib/locale";
import { fetchMarketFundamentals, type MarketFundamentals } from "@/lib/market-data";
import { resolvePortfolioQuote } from "@/lib/portfolio-utils";
import type { NamedWatchlist, WatchlistItem } from "@/lib/store";

export function getSymbolSourceLabel(
  sym: string,
  tx: (ar: string, en: string) => string
): string {
  const desc = parseSymbolDescriptor(sym);
  if (desc.isCryptoIndex) return tx("مؤشر مباشر", "Crypto Index");
  const exLabels: Record<string, string> = {
    BINANCE: "Binance",
    BINANCEF: "Binance Fut",
    MEXC: "MEXC",
    MEXCF: "MEXC Perp",
    BYBIT: "Bybit",
    OKX: "OKX",
    GATE: "Gate.io",
    CG: "CoinGecko",
    GT: "GeckoTerminal",
  };
  if (desc.exchange && exLabels[desc.exchange]) return exLabels[desc.exchange];
  if (desc.assetClass === "crypto") {
    return desc.sourceKind === "binance_spot" ? "Binance" : tx("كريبتو", "Crypto");
  }
  return tx("متأخر", "Delayed");
}

interface WatchlistRailTabProps {
  activeSymbol: string;
  setSymbol: (symbol: string) => void;
  watchlist: WatchlistItem[];
  watchlists: NamedWatchlist[];
  activeWatchlistId: string;
  setActiveWatchlistId: (id: string) => void;
  createWatchlist: (name: string) => void;
  renameWatchlist: (id: string, name: string) => void;
  deleteWatchlist: (id: string) => void;
  importWatchlistSymbols: (symbols: string[]) => void;
  removeFromWatchlist: (symbol: string) => void;
  reorderWatchlist: (symbols: string[]) => void;
  symbolFlags: Record<string, string>;
  toggleSymbolFlag: (symbol: string) => void;
  setSymbolSearchOpen: (open: boolean) => void;
  symbolNotes: Record<string, string>;
  setSymbolNote: (symbol: string, note: string) => void;
  tickerMap: Map<string, { lastPrice: number; priceChangePercent: number }>;
  allTickers: TickerView[];
  onCloseMobile?: () => void;
}

export const WatchlistRailTab: React.FC<WatchlistRailTabProps> = ({
  activeSymbol,
  setSymbol,
  watchlist,
  watchlists,
  activeWatchlistId,
  setActiveWatchlistId,
  createWatchlist,
  renameWatchlist,
  deleteWatchlist,
  importWatchlistSymbols,
  removeFromWatchlist,
  reorderWatchlist,
  symbolFlags,
  toggleSymbolFlag,
  setSymbolSearchOpen,
  symbolNotes,
  setSymbolNote,
  tickerMap,
  allTickers,
  onCloseMobile,
}) => {
  const { tx } = useLocale();
  const [dragIndex, setDragIndex] = React.useState<number | null>(null);
  const [detailsOpen, setDetailsOpen] = React.useState(true);
  const [futuresInfo, setFuturesInfo] = React.useState<PerpFuturesInfo | null>(null);
  const [newListPrompt, setNewListPrompt] = React.useState(false);
  const [newListName, setNewListName] = React.useState("");
  const [renamePrompt, setRenamePrompt] = React.useState(false);
  const [renameName, setRenameName] = React.useState("");
  const [sectionPrompt, setSectionPrompt] = React.useState(false);
  const [sectionInput, setSectionInput] = React.useState("");
  const [collapsedSections, setCollapsedSections] = React.useState<Record<string, boolean>>({});
  const importInputRef = React.useRef<HTMLInputElement>(null);
  const [symbolFundamentals, setSymbolFundamentals] = React.useState<MarketFundamentals | null>(null);
  const [watchlistMenuOpen, setWatchlistMenuOpen] = React.useState(false);
  const [wlQuery, setWlQuery] = React.useState("");
  const [wlSort, setWlSort] = React.useState<"custom" | "symbol" | "price" | "change">("custom");
  const [wlSortDir, setWlSortDir] = React.useState<"asc" | "desc">("desc");
  const [wlFlagFilter, setWlFlagFilter] = React.useState<string | null>(null);
  const watchlistMenuRef = React.useRef<HTMLDivElement>(null);

  const symbolNote = symbolNotes[activeSymbol] ?? "";
  const handleNoteChange = (val: string) => setSymbolNote(activeSymbol, val);

  const fullTickerMap = React.useMemo(() => {
    const m = new Map<string, TickerView>();
    for (const t of allTickers) m.set(t.symbol, t);
    return m;
  }, [allTickers]);

  const activeFullTicker =
    fullTickerMap.get(stripSymbolWorkspaceTag(activeSymbol).toUpperCase()) ??
    fullTickerMap.get(activeSymbol);

  React.useEffect(() => {
    if (!watchlistMenuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setWatchlistMenuOpen(false);
    };
    const onDown = (e: MouseEvent) => {
      if (watchlistMenuRef.current && !watchlistMenuRef.current.contains(e.target as Node)) {
        setWatchlistMenuOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onDown);
    };
  }, [watchlistMenuOpen]);

  React.useEffect(() => {
    if (!isDelayedSymbol(activeSymbol)) {
      setSymbolFundamentals(null);
      return;
    }
    const cls = detectAssetClass(activeSymbol);
    if (cls !== "us") {
      setSymbolFundamentals(null);
      return;
    }
    let active = true;
    void fetchMarketFundamentals(activeSymbol).then((f) => {
      if (active) setSymbolFundamentals(f);
    });
    return () => {
      active = false;
    };
  }, [activeSymbol]);

  React.useEffect(() => {
    if (isDelayedSymbol(activeSymbol) || !activeSymbol) {
      setFuturesInfo(null);
      return;
    }
    const ctrl = new AbortController();
    let active = true;
    setFuturesInfo(null);
    void fetchPerpFuturesInfo(activeSymbol, ctrl.signal).then((info) => {
      if (active) setFuturesInfo(info);
    });
    return () => {
      active = false;
      ctrl.abort();
    };
  }, [activeSymbol]);

  return (
    <>
      <div ref={watchlistMenuRef} className="relative flex items-center justify-between gap-1 mb-2 px-1">
        <select
          value={activeWatchlistId}
          onChange={(e) => setActiveWatchlistId(e.target.value)}
          aria-label={tx("قائمة المراقبة", "Select Watchlist")}
          className="flex-1 min-w-0 rounded-md border border-border bg-surface-2 px-2 py-1 text-xs font-medium text-text outline-none"
        >
          {watchlists.map((wl) => (
            <option key={wl.id} value={wl.id}>
              {wl.name} ({wl.symbols.length})
            </option>
          ))}
        </select>
        <button
          className="w-7 h-7 rounded-md border border-border bg-surface-2 text-text hover:border-accent hover:text-accent flex items-center justify-center shrink-0 transition-colors"
          title={tx("إضافة رمز", "Add symbol")}
          aria-label="Add symbol to watchlist"
          onClick={() => setSymbolSearchOpen(true)}
        >
          <Plus className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => setWatchlistMenuOpen((p) => !p)}
          className={`w-7 h-7 rounded-md flex items-center justify-center shrink-0 transition-colors ${
            watchlistMenuOpen ? "bg-surface-2 text-text" : "text-muted hover:text-text hover:bg-surface-2"
          }`}
          title={tx("خيارات القائمة", "Watchlist options")}
          aria-label={tx("خيارات القائمة", "Watchlist options")}
        >
          <MoreHorizontal className="w-3.5 h-3.5" />
        </button>
        <input
          ref={importInputRef}
          type="file"
          accept=".txt,.csv"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            void file.text().then((content) => {
              const items = content.split(/[\s,;]+/).filter(Boolean);
              importWatchlistSymbols(items);
            });
            e.target.value = "";
          }}
        />
        {watchlistMenuOpen && (
          <div className="absolute top-8 end-1 z-30 w-48 rounded-xl border border-border liquid-panel p-1 shadow-2xl text-xs space-y-0.5">
            <button
              type="button"
              onClick={() => {
                setWatchlistMenuOpen(false);
                setNewListPrompt((p) => !p);
                setRenamePrompt(false);
              }}
              className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-surface-2 text-text"
            >
              <Bookmark className="w-3 h-3 text-accent" />
              <span>{tx("قائمة جديدة", "New Watchlist")}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setWatchlistMenuOpen(false);
                const cur = watchlists.find((w) => w.id === activeWatchlistId);
                setRenameName(cur?.name ?? "");
                setRenamePrompt((p) => !p);
                setNewListPrompt(false);
              }}
              className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-surface-2 text-text"
            >
              <Pencil className="w-3 h-3 text-muted" />
              <span>{tx("إعادة تسمية", "Rename List")}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setWatchlistMenuOpen(false);
                setSectionPrompt((p) => !p);
              }}
              className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-surface-2 text-text"
            >
              <Layers className="w-3 h-3 text-muted" />
              <span>{tx("إضافة قسم / #وسم", "Add Section / #Tag")}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setWatchlistMenuOpen(false);
                const txt = watchlist.map((w) => w.symbol).join("\n");
                const blob = new Blob([txt], { type: "text/plain;charset=utf-8;" });
                const url = URL.createObjectURL(blob);
                const a = document.createElement("a");
                a.href = url;
                a.download = `mersadx-watchlist-${activeWatchlistId}.txt`;
                a.click();
                URL.revokeObjectURL(url);
              }}
              className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-surface-2 text-text"
            >
              <Download className="w-3 h-3 text-muted" />
              <span>{tx("تصدير TXT", "Export TXT")}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setWatchlistMenuOpen(false);
                importInputRef.current?.click();
              }}
              className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-surface-2 text-text"
            >
              <Upload className="w-3 h-3 text-muted" />
              <span>{tx("استيراد TXT/CSV", "Import TXT/CSV")}</span>
            </button>
            {watchlists.length > 1 && (
              <button
                type="button"
                onClick={() => {
                  setWatchlistMenuOpen(false);
                  deleteWatchlist(activeWatchlistId);
                }}
                className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-down/10 text-down"
              >
                <Trash2 className="w-3 h-3" />
                <span>{tx("حذف القائمة", "Delete List")}</span>
              </button>
            )}
          </div>
        )}
      </div>
      {sectionPrompt && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const raw = sectionInput.trim();
            if (!raw) return;
            const entry =
              raw.includes("#") || isWatchlistSectionEntry(raw)
                ? raw
                : `--- ${raw.toUpperCase()} ---`;
            importWatchlistSymbols([entry]);
            setSectionInput("");
            setSectionPrompt(false);
          }}
          className="flex items-center gap-1 mb-2 px-1"
        >
          <input
            type="text"
            value={sectionInput}
            onChange={(e) => setSectionInput(e.target.value)}
            placeholder={tx("قسم أو BTCUSDT#SMC…", "Section or BTCUSDT#SMC…")}
            className="flex-1 min-w-0 rounded border border-border bg-surface-2 px-2 py-1 text-xs text-text outline-none focus:border-accent"
            autoFocus
          />
          <button
            type="submit"
            className="px-2.5 py-1 rounded bg-accent text-white text-xs font-medium"
          >
            {tx("إضافة", "Add")}
          </button>
        </form>
      )}
      {newListPrompt && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!newListName.trim()) return;
            createWatchlist(newListName);
            setNewListName("");
            setNewListPrompt(false);
          }}
          className="flex items-center gap-1 mb-2 px-1"
        >
          <input
            type="text"
            value={newListName}
            onChange={(e) => setNewListName(e.target.value)}
            placeholder={tx("اسم القائمة…", "Watchlist name…")}
            className="flex-1 min-w-0 rounded border border-border bg-surface-2 px-2 py-1 text-xs text-text outline-none focus:border-accent"
            autoFocus
          />
          <button
            type="submit"
            className="px-2.5 py-1 rounded bg-accent text-white text-xs font-medium"
          >
            {tx("إنشاء", "Add")}
          </button>
        </form>
      )}
      {renamePrompt && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!renameName.trim()) return;
            renameWatchlist(activeWatchlistId, renameName);
            setRenameName("");
            setRenamePrompt(false);
          }}
          className="flex items-center gap-1 mb-2 px-1"
        >
          <input
            type="text"
            value={renameName}
            onChange={(e) => setRenameName(e.target.value)}
            placeholder={tx("الاسم الجديد…", "New name…")}
            className="flex-1 min-w-0 rounded border border-border bg-surface-2 px-2 py-1 text-xs text-text outline-none focus:border-accent"
            autoFocus
          />
          <button
            type="submit"
            className="px-2.5 py-1 rounded bg-accent text-white text-xs font-medium"
          >
            {tx("حفظ", "Save")}
          </button>
        </form>
      )}
      <div className="mb-2 px-1 space-y-1.5">
        <div className="relative">
          <Search className="w-3.5 h-3.5 absolute start-2 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
          <input
            type="text"
            value={wlQuery}
            onChange={(e) => setWlQuery(e.target.value)}
            placeholder={tx("تصفية الرموز…", "Filter symbols…")}
            aria-label={tx("تصفية قائمة المراقبة", "Filter watchlist")}
            className="w-full rounded border border-border bg-surface-2 ps-7 pe-2 py-1 text-xs text-text outline-none focus:border-accent"
          />
        </div>
        <div className="flex flex-wrap items-center gap-1">
          {([
            ["custom", tx("مخصص", "Custom")],
            ["symbol", tx("الرمز", "Symbol")],
            ["price", tx("السعر", "Price")],
            ["change", "%"],
          ] as const).map(([key, label]) => {
            const active = wlSort === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => {
                  if (active && key !== "custom") {
                    setWlSortDir((d) => (d === "asc" ? "desc" : "asc"));
                  } else {
                    setWlSort(key);
                    setWlSortDir(key === "symbol" ? "asc" : "desc");
                  }
                }}
                className={`px-2 py-0.5 rounded text-xs border transition-colors ${
                  active ? "border-accent text-accent bg-accent/10" : "border-border text-muted hover:text-text"
                }`}
              >
                {label}
                {active && key !== "custom" ? (wlSortDir === "asc" ? " ↑" : " ↓") : ""}
              </button>
            );
          })}
          {Array.from(
            new Set(
              watchlist
                .map((w) => symbolFlags[w.symbol])
                .filter((c): c is string => typeof c === "string" && c.length > 0)
            )
          ).map((color) => (
            <button
              key={color}
              type="button"
              onClick={() => setWlFlagFilter((prev) => (prev === color ? null : color))}
              title={tx("تصفية حسب اللون", "Filter by flag")}
              aria-label={tx("تصفية حسب اللون", "Filter by flag")}
              aria-pressed={wlFlagFilter === color}
              className={`w-6 h-6 rounded flex items-center justify-center border ${
                wlFlagFilter === color ? "border-accent bg-accent/10" : "border-border"
              }`}
            >
              <Flag className="w-3 h-3" style={{ color, fill: color }} />
            </button>
          ))}
        </div>
      </div>
      <div
        className="flex-1 overflow-y-auto space-y-1"
        role="grid"
        aria-label="Watchlist symbols"
      >
        {(() => {
          let currentSectionCollapsed = false;
          const wlProActive = wlSort !== "custom" || wlQuery.trim() !== "" || wlFlagFilter !== null;
          const indexed = watchlist.map((item, idx) => ({ item, idx }));
          const q = wlQuery.trim().toUpperCase();
          const rows = !wlProActive
            ? indexed
            : indexed
                .filter(({ item }) => !isWatchlistSectionEntry(item.symbol))
                .filter(({ item }) => !q || item.symbol.toUpperCase().includes(q))
                .filter(({ item }) => !wlFlagFilter || symbolFlags[item.symbol] === wlFlagFilter)
                .sort((a, b) => {
                  if (wlSort === "custom") return a.idx - b.idx;
                  const dir = wlSortDir === "asc" ? 1 : -1;
                  if (wlSort === "symbol") return a.item.symbol.localeCompare(b.item.symbol) * dir;
                  const qa = resolvePortfolioQuote(a.item.symbol, tickerMap);
                  const qb = resolvePortfolioQuote(b.item.symbol, tickerMap);
                  const va = wlSort === "price" ? qa?.price : qa?.pct;
                  const vb = wlSort === "price" ? qb?.price : qb?.pct;
                  if (va === undefined && vb === undefined) return 0;
                  if (va === undefined) return 1;
                  if (vb === undefined) return -1;
                  return (va - vb) * dir;
                });
          if (wlProActive && rows.length === 0) {
            return (
              <div className="py-6 text-center text-xs text-muted">
                {tx("لا توجد رموز مطابقة", "No matching symbols")}
              </div>
            );
          }
          return rows.map(({ item, idx }) => {
            if (isWatchlistSectionEntry(item.symbol)) {
              const secKey = `${activeWatchlistId}:${item.symbol}:${idx}`;
              const isCollapsed = Boolean(collapsedSections[secKey]);
              currentSectionCollapsed = isCollapsed;
              const cleanTitle = item.symbol.replace(/^[-=\s]+|[-=\s]+$/g, "");
              return (
                <div
                  key={`${item.symbol}-${idx}`}
                  className="flex items-center justify-between px-2 py-1 mt-1 rounded bg-surface-2/80 border border-border/60 text-xs font-bold text-muted cursor-pointer"
                  onClick={() =>
                    setCollapsedSections((prev) => ({ ...prev, [secKey]: !prev[secKey] }))
                  }
                >
                  <span className="inline-flex items-center gap-1 truncate">
                    {isCollapsed ? (
                      <ChevronRight className="w-3.5 h-3.5 shrink-0 rtl:rotate-180" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                    )}
                    {cleanTitle || tx("قسم", "Section")}
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      removeFromWatchlist(item.symbol);
                    }}
                    className="min-w-7 min-h-7 flex items-center justify-center text-muted hover:text-down"
                    aria-label={`Remove section ${cleanTitle}`}
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              );
            }
            if (currentSectionCollapsed) return null;
            const { base: baseSym, tag: wsTag } = splitSymbolWorkspaceTag(item.symbol);
            const t =
              tickerMap.get(baseSym) ??
              tickerMap.get(item.symbol) ??
              (() => {
                const rq = resolvePortfolioQuote(item.symbol, tickerMap);
                return rq ? { lastPrice: rq.price, priceChangePercent: rq.pct } : undefined;
              })();
            const isSelected = item.symbol === activeSymbol;
            return (
              <WatchlistRow
                key={item.symbol}
                symbol={item.symbol}
                baseSymbol={baseSym}
                workspaceTag={wsTag}
                sourceLabel={getSymbolSourceLabel(item.symbol, tx)}
                ticker={t}
                isSelected={isSelected}
                flagColor={symbolFlags[item.symbol]}
                draggable={!wlProActive}
                canRemove={watchlist.length > 1}
                tx={tx}
                onDragStart={() => setDragIndex(idx)}
                onDrop={() => {
                  if (wlProActive || dragIndex === null || dragIndex === idx) return;
                  const next = watchlist.map((w) => w.symbol);
                  const [moved] = next.splice(dragIndex, 1);
                  next.splice(idx, 0, moved);
                  reorderWatchlist(next);
                  setDragIndex(null);
                }}
                onSelect={() => {
                  setSymbol(item.symbol);
                  onCloseMobile?.();
                }}
                onToggleFlag={() => toggleSymbolFlag(item.symbol)}
                onRemove={() => removeFromWatchlist(item.symbol)}
              />
            );
          });
        })()}
      </div>
      {(activeFullTicker ||
        tickerMap.get(stripSymbolWorkspaceTag(activeSymbol)) ||
        tickerMap.get(activeSymbol)) && (
        <div className="mt-2 pt-2 border-t border-border shrink-0 text-xs">
          <button
            type="button"
            onClick={() => setDetailsOpen((p) => !p)}
            className="w-full flex items-center justify-between px-1 py-1 text-muted hover:text-text"
          >
            <span className="font-semibold text-xs font-mono text-text">
              {activeSymbol} · {tx("تفاصيل الرمز", "Details")}
            </span>
            {detailsOpen ? (
              <ChevronDown className="w-3.5 h-3.5" />
            ) : (
              <ChevronUp className="w-3.5 h-3.5" />
            )}
          </button>
          {detailsOpen && (
            <div className="mt-1 p-2 rounded border border-border bg-surface-2/60 space-y-2 text-xs">
              {activeFullTicker ? (
                <>
                  <div dir="ltr">
                    <div className="flex justify-between font-mono text-xs text-muted mb-1">
                      <span>
                        {tx("أدنى 24س:", "L:")} {formatAssetPrice(activeFullTicker.lowPrice, activeSymbol)}
                      </span>
                      <span>
                        {tx("أعلى 24س:", "H:")} {formatAssetPrice(activeFullTicker.highPrice, activeSymbol)}
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-surface border border-border overflow-hidden relative">
                      <div
                        className="h-full bg-accent rounded-full"
                        style={{
                          width: `${Math.min(
                            100,
                            Math.max(
                              4,
                              ((activeFullTicker.lastPrice - activeFullTicker.lowPrice) /
                                Math.max(
                                  1e-9,
                                  activeFullTicker.highPrice - activeFullTicker.lowPrice
                                )) *
                                100
                            )
                          )}%`,
                        }}
                      />
                    </div>
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-muted">{tx("حجم 24س", "24h Vol")}</span>
                    <span dir="ltr" className="font-mono text-text">
                      {formatCompactUsd(activeFullTicker.quoteVolume)}
                    </span>
                  </div>
                </>
              ) : (
                <div className="flex items-center justify-between text-xs">
                  <span className="text-muted">{tx("آخر سعر", "Last Price")}</span>
                  <span dir="ltr" className="font-mono text-text">
                    {formatAssetPrice(
                      (
                        tickerMap.get(stripSymbolWorkspaceTag(activeSymbol)) ??
                        tickerMap.get(activeSymbol)
                      )?.lastPrice ?? 0,
                      activeSymbol
                    )}
                  </span>
                </div>
              )}
              {symbolFundamentals?.marketCap && (
                <div className="grid grid-cols-2 gap-1.5 pt-1 border-t border-border/60 font-mono text-xs">
                  <div className="text-muted">
                    {tx("القيمة:", "MCap:")}{" "}
                    <span dir="ltr" className="text-text">{formatCompactUsd(symbolFundamentals.marketCap)}</span>
                  </div>
                  {symbolFundamentals.trailingPE != null && (
                    <div className="text-muted">
                      {tx("مكرر:", "P/E:")}{" "}
                      <span dir="ltr" className="text-text">{symbolFundamentals.trailingPE.toFixed(1)}</span>
                    </div>
                  )}
                  {symbolFundamentals.trailingEps != null && (
                    <div className="text-muted">
                      {tx("ربحية:", "EPS:")}{" "}
                      <span dir="ltr" className="text-text">${symbolFundamentals.trailingEps.toFixed(2)}</span>
                    </div>
                  )}
                  {symbolFundamentals.nextEarningsDate && (
                    <div className="text-muted">
                      {tx("الأرباح:", "Earn:")}{" "}
                      <span dir="ltr" className="text-text">{symbolFundamentals.nextEarningsDate}</span>
                    </div>
                  )}
                </div>
              )}
              {futuresInfo?.fundingRate !== null && futuresInfo?.fundingRate !== undefined && (
                <div className="flex items-center justify-between text-xs">
                  <span className="text-muted">{tx("معدل التمويل", "Funding Rate")}</span>
                  <span
                    dir="ltr"
                    className={`font-mono ${
                      futuresInfo.fundingRate >= 0 ? "text-up" : "text-down"
                    }`}
                  >
                    {futuresInfo.fundingRate >= 0 ? "+" : ""}
                    {(futuresInfo.fundingRate * 100).toFixed(4)}%
                  </span>
                </div>
              )}
              {futuresInfo?.openInterest !== null && futuresInfo?.openInterest !== undefined && (
                <div className="flex items-center justify-between text-xs">
                  <span className="text-muted">{tx("العقود المفتوحة", "Open Interest")}</span>
                  <span className="font-mono text-text" dir="ltr">
                    {formatCompactUsd(futuresInfo.openInterest)}
                  </span>
                </div>
              )}
              <div className="pt-1 border-t border-border/60">
                <label className="block text-xs text-muted mb-1">
                  {tx("ملاحظاتي على الرمز", "My Notes")}
                </label>
                <textarea
                  rows={2}
                  value={symbolNote}
                  onChange={(e) => handleNoteChange(e.target.value)}
                  placeholder={tx("أضف ملاحظة خاصة…", "Private note for this symbol…")}
                  className="w-full rounded border border-border bg-surface px-1.5 py-1 text-xs text-text placeholder:text-muted outline-none focus:border-accent resize-none"
                />
              </div>
            </div>
          )}
        </div>
      )}
    </>
  );
};
