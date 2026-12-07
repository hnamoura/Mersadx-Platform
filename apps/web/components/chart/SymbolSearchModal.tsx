"use client";

import * as React from "react";
import { X, Search, Star, Check, Terminal } from "lucide-react";
import { useChartStore } from "@/lib/store";
import { useLocale } from "@/lib/locale";
import { useBinanceTickers } from "@/lib/use-binance-tickers";
import {
  ASSET_CLASSES,
  getCuratedAssets,
  formatAssetPrice,
  formatSignedPercent,
  getAssetBadgeInfo,
  type AssetClass,
} from "@mersadx/shared";

interface PaletteCommand {
  id: string;
  titleAr: string;
  titleEn: string;
  hint: string;
  keywords: string;
  run: () => void;
}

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
    setTimeframe,
    setChartType,
    priceScaleMode,
    setPriceScaleMode,
    priceInverted,
    setPriceInverted,
    gridVisible,
    setGridVisible,
    replayMode,
    setReplayMode,
    zenMode,
    setZenMode,
    setIndicatorsModalOpen,
    setScriptEditorOpen,
  } = useChartStore();
  const { locale, tx } = useLocale();
  const { tickers } = useBinanceTickers();
  const [activeClass, setActiveClass] = React.useState<AssetClass>("crypto");
  const [query, setQuery] = React.useState("");
  const [commandIdx, setCommandIdx] = React.useState(0);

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

  const commands = React.useMemo<PaletteCommand[]>(
    () => [
      { id: "cmd-ind", titleAr: "فتح نافذة المؤشرات", titleEn: "Open Indicators", hint: "/", keywords: "indicator indicators rsi ema", run: () => setIndicatorsModalOpen(true) },
      { id: "cmd-script", titleAr: "فتح محرر مرصاد", titleEn: "Open Script Editor", hint: "JS / DSL", keywords: "script editor mersadscript code", run: () => setScriptEditorOpen(true) },
      { id: "cmd-inv", titleAr: "عكس محور السعر", titleEn: "Invert Price Scale", hint: "Alt+I", keywords: "invert reverse flip axis scale", run: () => setPriceInverted(!priceInverted) },
      { id: "cmd-log", titleAr: "تبديل المقياس اللوغاريتمي", titleEn: "Toggle Logarithmic Scale", hint: "Alt+L", keywords: "log logarithmic scale", run: () => setPriceScaleMode(priceScaleMode === "logarithm" ? "normal" : "logarithm") },
      { id: "cmd-pct", titleAr: "تبديل مقياس النسبة %", titleEn: "Toggle Percent Scale", hint: "Alt+P", keywords: "percent percentage scale", run: () => setPriceScaleMode(priceScaleMode === "percentage" ? "normal" : "percentage") },
      { id: "cmd-grid", titleAr: "إظهار/إخفاء الشبكة", titleEn: "Toggle Chart Grid", hint: "Grid", keywords: "grid lines show hide", run: () => setGridVisible(!gridVisible) },
      { id: "cmd-rep", titleAr: "وضع الإعادة (Replay)", titleEn: "Toggle Bar Replay", hint: "Replay", keywords: "replay backtest paper", run: () => setReplayMode(!replayMode) },
      { id: "cmd-zen", titleAr: "وضع التركيز (ملء الشاشة)", titleEn: "Toggle Clean Fullscreen", hint: "Zen", keywords: "fullscreen zen focus", run: () => setZenMode(!zenMode) },
      { id: "cmd-ha", titleAr: "شموع هايكن آشي", titleEn: "Switch to Heikin Ashi", hint: "HA", keywords: "heikin ashi hollow baseline area candles", run: () => setChartType("heikin-ashi") },
      { id: "cmd-base", titleAr: "خط الأساس (Baseline)", titleEn: "Switch to Baseline", hint: "Chart", keywords: "baseline chart type", run: () => setChartType("baseline") },
      { id: "cmd-hup", titleAr: "شموع مجوفة صاعدة", titleEn: "Switch to Hollow Up", hint: "Hollow", keywords: "hollow up candles", run: () => setChartType("hollow-up") },
      { id: "cmd-tf-15m", titleAr: "إطار 15 دقيقة", titleEn: "Timeframe 15m", hint: "15m", keywords: "15m timeframe", run: () => setTimeframe("15m") },
      { id: "cmd-tf-1h", titleAr: "إطار ساعة 1H", titleEn: "Timeframe 1h", hint: "1h", keywords: "1h timeframe", run: () => setTimeframe("1h") },
      { id: "cmd-tf-4h", titleAr: "إطار 4 ساعات", titleEn: "Timeframe 4h", hint: "4h", keywords: "4h timeframe", run: () => setTimeframe("4h") },
      { id: "cmd-tf-1d", titleAr: "إطار يومي 1D", titleEn: "Timeframe 1d", hint: "1d", keywords: "1d daily timeframe", run: () => setTimeframe("1d") },
    ],
    [
      setIndicatorsModalOpen,
      setScriptEditorOpen,
      priceInverted,
      setPriceInverted,
      priceScaleMode,
      setPriceScaleMode,
      gridVisible,
      setGridVisible,
      replayMode,
      setReplayMode,
      zenMode,
      setZenMode,
      setChartType,
      setTimeframe,
    ]
  );

  const isCommandMode = query.trim().startsWith(">");
  const filteredCommands = React.useMemo(() => {
    const raw = query.trim().replace(/^>\s*/, "").toLowerCase();
    if (!raw) return isCommandMode ? commands : [];
    return commands.filter(
      (c) =>
        c.keywords.includes(raw) ||
        c.titleEn.toLowerCase().includes(raw) ||
        c.titleAr.includes(query.trim().replace(/^>\s*/, ""))
    );
  }, [commands, query, isCommandMode]);

  React.useEffect(() => {
    setCommandIdx(0);
  }, [query, activeClass]);

  if (!symbolSearchOpen) return null;

  const select = (sym: string) => {
    setSymbol(sym);
    setSymbolSearchOpen(false);
  };

  const runCommand = (cmd: PaletteCommand) => {
    cmd.run();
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
          {isCommandMode ? (
            <Terminal className="w-4 h-4 text-accent shrink-0" />
          ) : (
            <Search className="w-4 h-4 text-muted shrink-0" />
          )}
          <input
            autoFocus
            className="flex-1 bg-transparent text-sm text-text outline-none placeholder:text-muted"
            placeholder={tx("ابحث عن رمز، أو اكتب > للأوامر السريعة…", "Search symbol or type > for commands…")}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                setSymbolSearchOpen(false);
                return;
              }
              if (e.key === "ArrowDown" && filteredCommands.length > 0) {
                e.preventDefault();
                setCommandIdx((i) => Math.min(filteredCommands.length - 1, i + 1));
                return;
              }
              if (e.key === "ArrowUp" && filteredCommands.length > 0) {
                e.preventDefault();
                setCommandIdx((i) => Math.max(0, i - 1));
                return;
              }
              if (e.key === "Enter") {
                if (isCommandMode && filteredCommands[commandIdx]) {
                  runCommand(filteredCommands[commandIdx]);
                } else if (items.length > 0) {
                  select(items[0].symbol);
                } else if (filteredCommands[0]) {
                  runCommand(filteredCommands[0]);
                }
              }
            }}
          />
          <button
            type="button"
            onClick={() => setQuery(isCommandMode ? "" : "> ")}
            className={`px-1.5 py-0.5 rounded border text-[10px] font-mono transition-colors ${
              isCommandMode
                ? "border-accent bg-accent text-white"
                : "border-border bg-surface text-muted hover:text-text"
            }`}
            title={tx("لوحة الأوامر", "Command Palette")}
          >
            &gt;_
          </button>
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
          {filteredCommands.length > 0 && (
            <div className="mb-2 pb-2 border-b border-border/60 space-y-0.5">
              <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-accent flex items-center gap-1">
                <Terminal className="w-3 h-3" />
                <span>{tx("أوامر سريعة", "Quick Commands")}</span>
              </div>
              {filteredCommands.map((cmd, idx) => (
                <button
                  key={cmd.id}
                  type="button"
                  onClick={() => runCommand(cmd)}
                  className={`w-full flex items-center justify-between px-3 py-1.5 rounded text-xs transition-colors ${
                    isCommandMode && idx === commandIdx
                      ? "bg-accent/15 text-accent"
                      : "hover:bg-surface-2 text-text"
                  }`}
                >
                  <span>{locale === "ar" ? cmd.titleAr : cmd.titleEn}</span>
                  <kbd className="px-1.5 py-0.5 rounded border border-border bg-surface-2 font-mono text-[10px] text-muted">
                    {cmd.hint}
                  </kbd>
                </button>
              ))}
            </div>
          )}
          {!isCommandMode &&
            items.map((a) => {
              const active = a.symbol === symbol;
              const inWatchlist = watchlist.some((w) => w.symbol === a.symbol);
              const t = tickerMap.get(a.symbol);
              const price = a.price ?? t?.price;
              const pct = a.pct ?? t?.pct;
              const isDelayedClass = ASSET_CLASSES.find((c) => c.value === activeClass)?.delayed;
              const badge = getAssetBadgeInfo(a.symbol);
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
                    <span className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="w-6 h-6 rounded-full text-white text-[9px] font-bold flex items-center justify-center shrink-0"
                        style={{ backgroundColor: badge.bg }}
                        aria-hidden="true"
                      >
                        {badge.label}
                      </span>
                      <span className="flex flex-col min-w-0">
                        <span className="text-sm font-medium font-mono flex items-center gap-1.5">
                          {a.symbol}
                          {inWatchlist && (
                            <Check className="w-3 h-3 text-up shrink-0" aria-label="In Watchlist" />
                          )}
                        </span>
                        <span className="text-xs text-muted truncate">
                          {locale === "ar" ? a.nameAr : a.nameEn}
                        </span>
                      </span>
                    </span>
                    <span className="flex items-center gap-3 ms-3 shrink-0">
                      {price !== undefined && (
                        <span dir="ltr" className="flex flex-col items-end font-mono text-xs">
                          <span className="text-text">{formatAssetPrice(price, a.symbol)}</span>
                          {pct !== undefined && (
                            <span className={pct >= 0 ? "text-up" : "text-down"}>
                              {formatSignedPercent(pct)}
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
          {!isCommandMode && items.length === 0 && (
            <div className="py-6 text-center text-xs text-muted">
              {tx("لا توجد نتائج", "No results")}
            </div>
          )}
          {isCommandMode && filteredCommands.length === 0 && (
            <div className="py-6 text-center text-xs text-muted">
              {tx("لا توجد أوامر مطابقة", "No matching commands")}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
