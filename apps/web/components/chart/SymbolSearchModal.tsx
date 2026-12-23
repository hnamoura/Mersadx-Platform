"use client";

import * as React from "react";
import { usePathname, useRouter } from "next/navigation";
import { X, Search, Star, Check, Terminal, Plus, Loader2, ArrowUpRight } from "lucide-react";
import { useChartStore } from "@/lib/store";
import { useLocale } from "@/lib/locale";
import { useBinanceTickers } from "@/lib/use-binance-tickers";
import { fetchMarketSearch, fetchUnifiedQuote, type MarketSearchResult } from "@/lib/market-data";
import {
  VENUE_FILTER_CHIPS,
  filterRowsByVenue,
  findAlternativeListings,
  normalizeVenue,
  type VenueFilterId,
} from "@/lib/symbol-search-helpers";
import { AssetIcon } from "@/components/ui/AssetIcon";
import { registerRuntimeLogoUrl } from "@/lib/logo-manifest";
import { MobileBottomSheet } from "@/components/ui/MobileBottomSheet";
import { useIsMobileViewport } from "@/lib/mobile-chart-ux";
import {
  ASSET_CLASSES,
  CRYPTO_INDEX_ASSETS,
  getCuratedAssets,
  formatAssetPrice,
  formatSignedPercent,
  parseSymbolDescriptor,
  isWatchlistSectionEntry,
  type AssetClass,
} from "@mersadx/shared";

interface PaletteCommand {
  id: string;
  titleAr: string;
  titleEn: string;
  hint: string;
  keywords: string;
  navigate?: string;
  run: () => void;
}

type SearchTab = "all" | AssetClass;

interface DisplayRow {
  symbol: string;
  displaySymbol?: string;
  nameEn: string;
  nameAr: string;
  aliases?: string[];
  logoUrl?: string | null;
  price?: number;
  pct?: number;
  exchange?: string;
  delayed?: boolean;
  isIndex?: boolean;
}

interface CachedPreviewQuote {
  price: number;
  pct: number;
  ts: number;
}

const PREVIEW_QUOTE_TTL_MS = 30_000;
const PREVIEW_QUOTE_DEBOUNCE_MS = 200;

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
  const { locale, dir, tx } = useLocale();
  const isMobileViewport = useIsMobileViewport();
  const router = useRouter();
  const pathname = usePathname();
  const onChartRoute = (pathname ?? "").startsWith("/chart");
  const { allTickers } = useBinanceTickers();
  const [activeTab, setActiveTab] = React.useState<SearchTab>("all");
  const [activeVenue, setActiveVenue] = React.useState<VenueFilterId>("ALL");
  const [query, setQuery] = React.useState("");
  const [commandIdx, setCommandIdx] = React.useState(0);
  const [previewSymbol, setPreviewSymbol] = React.useState<string | null>(null);
  const [previewQuote, setPreviewQuote] = React.useState<CachedPreviewQuote | null>(null);
  const [previewQuoteLoading, setPreviewQuoteLoading] = React.useState(false);
  const previewQuoteCacheRef = React.useRef<Map<string, CachedPreviewQuote>>(new Map());
  const [remoteResults, setRemoteResults] = React.useState<MarketSearchResult[]>([]);
  const [remoteLoading, setRemoteLoading] = React.useState(false);
  const [remoteError, setRemoteError] = React.useState(false);
  const [remoteRetrySeq, setRemoteRetrySeq] = React.useState(0);

  React.useEffect(() => {
    if (!symbolSearchOpen) {
      setQuery("");
      setRemoteResults([]);
      setRemoteError(false);
      setPreviewSymbol(null);
      setActiveVenue("ALL");
      if (symbolSearchPrefill) setSymbolSearchPrefill("");
    } else if (symbolSearchPrefill) {
      setQuery(symbolSearchPrefill);
    }
  }, [symbolSearchOpen, symbolSearchPrefill, setSymbolSearchPrefill]);

  const isCommandMode = query.trim().startsWith(">");

  React.useEffect(() => {
    if (!symbolSearchOpen || isCommandMode) {
      setRemoteResults([]);
      setRemoteLoading(false);
      setRemoteError(false);
      return;
    }
    const cleanQ = query.trim();
    if (!cleanQ) {
      setRemoteResults([]);
      setRemoteLoading(false);
      setRemoteError(false);
      return;
    }
    const ctrl = new AbortController();
    setRemoteLoading(true);
    setRemoteError(false);
    const kind =
      activeTab === "crypto"
        ? "crypto"
        : activeTab === "all"
          ? "all"
          : "traditional";
    const timer = setTimeout(() => {
      void fetchMarketSearch(cleanQ, kind, 24, ctrl.signal)
        .then((rows) => {
          if (!ctrl.signal.aborted) {
            for (const row of rows) {
              if (row.logoUrl) {
                registerRuntimeLogoUrl(row.symbol, row.logoUrl);
              }
            }
            setRemoteResults(rows);
            setRemoteError(false);
          }
        })
        .catch(() => {
          if (!ctrl.signal.aborted) {
            setRemoteError(true);
          }
        })
        .finally(() => {
          if (!ctrl.signal.aborted) setRemoteLoading(false);
        });
    }, 210);
    return () => {
      ctrl.abort();
      clearTimeout(timer);
    };
  }, [symbolSearchOpen, query, activeTab, isCommandMode, remoteRetrySeq]);

  const tickerMap = React.useMemo(() => {
    const m = new Map<string, { price: number; pct: number; quoteVol: number }>();
    for (const t of allTickers) {
      m.set(t.symbol, {
        price: t.lastPrice,
        pct: t.priceChangePercent,
        quoteVol: t.quoteVolume,
      });
    }
    return m;
  }, [allTickers]);

  const { items, allCandidateRows } = React.useMemo<{
    items: DisplayRow[];
    allCandidateRows: DisplayRow[];
  }>(() => {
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

    const indexRows: DisplayRow[] = CRYPTO_INDEX_ASSETS.map((c) => ({
      symbol: c.symbol,
      nameEn: c.nameEn,
      nameAr: c.nameAr,
      aliases: c.aliases,
      exchange: "INDEX",
      delayed: false,
      isIndex: true,
    }));

    const cryptoCurated = getCuratedAssets("crypto");
    const curatedCryptoMap = new Map(cryptoCurated.map((c) => [c.symbol, c]));
    const binanceRows: DisplayRow[] = allTickers.length
      ? [...allTickers]
          .sort((a, b) => b.quoteVolume - a.quoteVolume)
          .map((t) => {
            const c = curatedCryptoMap.get(t.symbol);
            const desc = parseSymbolDescriptor(t.symbol);
            return {
              symbol: t.symbol,
              displaySymbol: desc.quote ? `${desc.base}/${desc.quote}` : t.symbol,
              nameEn: c?.nameEn ?? (desc.quote ? `${desc.base} / ${desc.quote}` : t.symbol),
              nameAr: c?.nameAr ?? desc.base,
              aliases: c?.aliases,
              price: t.lastPrice,
              pct: t.priceChangePercent,
              exchange: "BINANCE",
              delayed: false,
            };
          })
      : cryptoCurated.map((c) => ({
          symbol: c.symbol,
          nameEn: c.nameEn,
          nameAr: c.nameAr,
          aliases: c.aliases,
          exchange: "BINANCE",
          delayed: false,
        }));

    const traditionalCuratedRows: DisplayRow[] = ASSET_CLASSES.filter((c) => c.value !== "crypto").flatMap((cls) =>
      getCuratedAssets(cls.value)
        .filter((a) => !CRYPTO_INDEX_ASSETS.some((ci) => ci.symbol === a.symbol))
        .map((c) => ({
          symbol: c.symbol,
          nameEn: c.nameEn,
          nameAr: c.nameAr,
          aliases: c.aliases,
          exchange: "YAHOO",
          delayed: true,
        }))
    );

    const remoteDisplayRows: DisplayRow[] = remoteResults.map((r) => ({
      symbol: r.symbol,
      displaySymbol: r.displaySymbol,
      nameEn: r.nameEn,
      nameAr: r.nameAr,
      logoUrl: r.logoUrl ?? null,
      price: typeof r.price === "number" ? r.price : undefined,
      pct: typeof r.changePercent === "number" ? r.changePercent : undefined,
      exchange: r.exchange,
      delayed: r.delayed,
      isIndex: parseSymbolDescriptor(r.symbol).isCryptoIndex,
    }));

    const candidatePool: DisplayRow[] = [];
    const seenPool = new Set<string>();
    for (const r of [...indexRows, ...binanceRows, ...traditionalCuratedRows, ...remoteDisplayRows]) {
      const key = `${normalizeVenue(r)}::${r.symbol.toUpperCase()}`;
      if (seenPool.has(key)) continue;
      seenPool.add(key);
      candidatePool.push(r);
    }

    const out: DisplayRow[] = [];
    const seen = new Set<string>();
    const pushUnique = (row: DisplayRow) => {
      const k = row.symbol.toUpperCase();
      if (seen.has(k)) return;
      seen.add(k);
      out.push(row);
    };

    if (activeTab === "all") {
      // Prioritize crypto dominance/index symbols on exact or dominance queries
      const matchedIndices = indexRows.filter(matchesAsset);
      if (q) {
        for (const r of matchedIndices) pushUnique(r);
      } else {
        for (const r of matchedIndices.slice(0, 4)) pushUnique(r);
      }
      for (const r of binanceRows.filter(matchesAsset).slice(0, 45)) pushUnique(r);
      for (const r of traditionalCuratedRows.filter(matchesAsset).slice(0, 25)) pushUnique(r);
    } else if (activeTab === "crypto") {
      // Include matching dominance/cap indices right alongside coins so BTC -> BTC.D, USDT -> USDT.D
      if (q) {
        for (const r of indexRows.filter(matchesAsset)) pushUnique(r);
      }
      for (const r of binanceRows.filter(matchesAsset).slice(0, 60)) pushUnique(r);
      if (q && out.length === 0) {
        for (const r of traditionalCuratedRows.filter(matchesAsset).slice(0, 25)) pushUnique(r);
      }
    } else {
      const curated = getCuratedAssets(activeTab);
      const tabRows: DisplayRow[] = curated.map((c) => {
        const desc = parseSymbolDescriptor(c.symbol);
        return {
          symbol: c.symbol,
          nameEn: c.nameEn,
          nameAr: c.nameAr,
          aliases: c.aliases,
          exchange: desc.isCryptoIndex ? "INDEX" : "YAHOO",
          delayed: desc.delayed,
          isIndex: desc.isCryptoIndex,
        };
      });
      const filtered = q ? tabRows.filter(matchesAsset) : tabRows;
      for (const r of filtered) pushUnique(r);
      if (q && filtered.length === 0) {
        for (const r of [...indexRows, ...binanceRows, ...traditionalCuratedRows].filter(matchesAsset).slice(0, 25)) {
          pushUnique(r);
        }
      }
    }

    // Merge async multi-exchange / CoinGecko / GeckoTerminal / Yahoo results
    for (let i = 0; i < remoteResults.length; i++) {
      const r = remoteResults[i];
      if (activeTab !== "all" && activeTab !== "crypto" && r.assetClass !== activeTab) continue;
      if (activeTab === "crypto" && r.assetClass !== "crypto" && !parseSymbolDescriptor(r.symbol).isCryptoIndex) {
        continue;
      }
      pushUnique(remoteDisplayRows[i]);
    }

    const venueFiltered = filterRowsByVenue(out, activeVenue);
    // If venue filter is active and base list missed matching remote rows, check entire candidatePool
    if (activeVenue !== "ALL" && q) {
      const extraMatches = filterRowsByVenue(
        candidatePool.filter(matchesAsset),
        activeVenue
      );
      const existingKeys = new Set(venueFiltered.map((r) => r.symbol.toUpperCase()));
      for (const extra of extraMatches) {
        if (!existingKeys.has(extra.symbol.toUpperCase())) {
          existingKeys.add(extra.symbol.toUpperCase());
          venueFiltered.push(extra);
        }
      }
    }

    return {
      items: venueFiltered.slice(0, 80),
      allCandidateRows: candidatePool,
    };
  }, [activeTab, activeVenue, query, allTickers, remoteResults]);

  const freeEntryCandidate = React.useMemo(() => {
    if (isCommandMode) return null;
    const raw = query.trim();
    if (!raw || isWatchlistSectionEntry(raw)) return null;
    const desc = parseSymbolDescriptor(raw);
    if (!desc.canonical) return null;
    const alreadyExact = items.some((i) => i.symbol.toUpperCase() === desc.canonical.toUpperCase());
    return {
      symbol: desc.canonical,
      alreadyListed: alreadyExact,
      exchangeLabel: desc.isCryptoIndex
        ? "INDEX"
        : desc.exchange || (desc.assetClass === "crypto" ? "CRYPTO" : desc.assetClass.toUpperCase()),
      delayed: desc.delayed,
    };
  }, [isCommandMode, query, items]);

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
      { id: "nav-chart", titleAr: "الانتقال إلى الرسم البياني", titleEn: "Go to Chart", hint: "Page", keywords: "chart page go navigate terminal", navigate: "/chart", run: () => router.push("/chart") },
      { id: "nav-markets", titleAr: "الانتقال إلى الأسواق", titleEn: "Go to Markets", hint: "Page", keywords: "markets page go navigate overview dominance", navigate: "/markets", run: () => router.push("/markets") },
      { id: "nav-screener", titleAr: "الانتقال إلى الفرص", titleEn: "Go to Screener", hint: "Page", keywords: "screener page go navigate filter scan", navigate: "/screener", run: () => router.push("/screener") },
      { id: "nav-heatmap", titleAr: "الانتقال إلى الخريطة الحرارية", titleEn: "Go to Heatmap", hint: "Page", keywords: "heatmap page go navigate treemap bubble", navigate: "/heatmap", run: () => router.push("/heatmap") },
      { id: "nav-portfolio", titleAr: "الانتقال إلى المحفظة", titleEn: "Go to Portfolio", hint: "Page", keywords: "portfolio page go navigate holdings pnl lots", navigate: "/portfolio", run: () => router.push("/portfolio") },
      { id: "nav-ai", titleAr: "الانتقال إلى الذكاء الاصطناعي", titleEn: "Go to AI Copilot", hint: "Page", keywords: "ai copilot page go navigate briefing analysis", navigate: "/ai", run: () => router.push("/ai") },
      { id: "nav-ideas", titleAr: "الانتقال إلى أفكار التداول", titleEn: "Go to Trade Ideas", hint: "Page", keywords: "ideas page go navigate social setups predictions", navigate: "/ideas", run: () => router.push("/ideas") },
      { id: "nav-store", titleAr: "الانتقال إلى المتجر", titleEn: "Go to Script Store", hint: "Page", keywords: "store page go navigate scripts marketplace", navigate: "/store", run: () => router.push("/store") },
      { id: "nav-challenges", titleAr: "الانتقال إلى التحديات", titleEn: "Go to Challenges", hint: "Page", keywords: "challenges page go navigate leaderboard puzzle", navigate: "/challenges", run: () => router.push("/challenges") },
      { id: "nav-studio", titleAr: "الانتقال إلى استوديو السكربت", titleEn: "Go to Script Studio", hint: "Page", keywords: "studio script page go navigate ide", navigate: "/chart/script", run: () => router.push("/chart/script") },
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
      router,
    ]
  );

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

  const resultsContainerRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    setCommandIdx(0);
    setPreviewSymbol(null);
  }, [query, activeTab, activeVenue]);

  React.useEffect(() => {
    const maxLen = isCommandMode ? filteredCommands.length : items.length;
    setCommandIdx((i) => (maxLen <= 0 ? 0 : Math.min(i, maxLen - 1)));
  }, [isCommandMode, filteredCommands.length, items.length]);

  React.useEffect(() => {
    const el = resultsContainerRef.current?.querySelector(`[data-kbd-idx="${commandIdx}"]`);
    el?.scrollIntoView?.({ block: "nearest" });
  }, [commandIdx]);

  // Active preview row (hovered symbol -> keyboard-focused row -> first row)
  const previewRow = React.useMemo<DisplayRow | null>(() => {
    if (isCommandMode || items.length === 0) return null;
    if (previewSymbol) {
      const match = items.find((r) => r.symbol === previewSymbol);
      if (match) return match;
    }
    return items[commandIdx] ?? items[0] ?? null;
  }, [isCommandMode, items, previewSymbol, commandIdx]);

  // Alternative listings across venues / quote currencies sharing the same base asset
  const alternativeListings = React.useMemo<DisplayRow[]>(() => {
    if (!previewRow) return [];
    return findAlternativeListings(previewRow, allCandidateRows, 5);
  }, [previewRow, allCandidateRows]);

  // Debounced live quote lookup for desktop preview pane:
  // 1) tickerMap (0ms, zero network) -> 2) 30s in-memory cache -> 3) fetchUnifiedQuote (200ms debounce)
  React.useEffect(() => {
    if (!symbolSearchOpen || isMobileViewport || isCommandMode || !previewRow) {
      setPreviewQuote(null);
      setPreviewQuoteLoading(false);
      return;
    }
    const sym = previewRow.symbol;
    const tickerHit = tickerMap.get(sym);
    if (tickerHit) {
      setPreviewQuote((prev) =>
        prev && prev.price === tickerHit.price && prev.pct === tickerHit.pct
          ? prev
          : { price: tickerHit.price, pct: tickerHit.pct, ts: Date.now() }
      );
      setPreviewQuoteLoading(false);
      return;
    }
    const cached = previewQuoteCacheRef.current.get(sym);
    if (cached && Date.now() - cached.ts < PREVIEW_QUOTE_TTL_MS) {
      setPreviewQuote((prev) =>
        prev && prev.price === cached.price && prev.pct === cached.pct ? prev : cached
      );
      setPreviewQuoteLoading(false);
      return;
    }

    let cancelled = false;
    setPreviewQuote(
      typeof previewRow.price === "number" && typeof previewRow.pct === "number"
        ? { price: previewRow.price, pct: previewRow.pct, ts: Date.now() }
        : null
    );
    setPreviewQuoteLoading(true);
    const timer = setTimeout(() => {
      void fetchUnifiedQuote(sym)
        .then((q) => {
          if (cancelled) return;
          if (q) {
            const entry: CachedPreviewQuote = { price: q.price, pct: q.pct, ts: Date.now() };
            previewQuoteCacheRef.current.set(sym, entry);
            setPreviewQuote(entry);
          }
        })
        .catch(() => {
          // ignore network failures gracefully
        })
        .finally(() => {
          if (!cancelled) setPreviewQuoteLoading(false);
        });
    }, PREVIEW_QUOTE_DEBOUNCE_MS);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [symbolSearchOpen, isMobileViewport, isCommandMode, previewRow, tickerMap]);

  if (!symbolSearchOpen) return null;

  const select = (sym: string, logoUrl?: string | null) => {
    if (logoUrl) {
      registerRuntimeLogoUrl(sym, logoUrl);
    }
    setSymbol(sym);
    setSymbolSearchOpen(false);
    if (!onChartRoute) {
      router.push(`/chart?symbol=${encodeURIComponent(sym)}`);
    }
  };

  const runCommand = (cmd: PaletteCommand) => {
    cmd.run();
    setSymbolSearchOpen(false);
    if (!cmd.navigate && !onChartRoute) {
      router.push("/chart");
    }
  };

  const sourceBadgeText = (row: DisplayRow) => {
    if (row.isIndex || parseSymbolDescriptor(row.symbol).isCryptoIndex) {
      return tx("مؤشر مباشر", "Crypto Index");
    }
    if (row.delayed) return tx("متأخر", "Delayed");
    const ex = row.exchange?.toUpperCase();
    if (ex && ex !== "YAHOO") return ex;
    return tx("مباشر", "Live");
  };

  const listInner = (
    <div
      ref={resultsContainerRef}
      className={`${isMobileViewport ? "flex-1 min-h-0" : "max-h-[50vh]"} overflow-y-auto p-2 space-y-0.5 min-w-0`}
    >
      {filteredCommands.length > 0 && (
        <div className="mb-2 pb-2 border-b border-border/60 space-y-0.5">
          <div className="px-2 py-1 text-xs font-semibold text-accent flex items-center gap-1">
            <Terminal className="w-3.5 h-3.5" />
            <span>{tx("أوامر سريعة", "Quick Commands")}</span>
          </div>
          {filteredCommands.map((cmd, idx) => (
            <button
              key={cmd.id}
              type="button"
              data-kbd-idx={isCommandMode ? idx : undefined}
              onClick={() => runCommand(cmd)}
              className={`w-full flex items-center justify-between px-3 py-1.5 rounded text-xs transition-colors ${
                isCommandMode && idx === commandIdx
                  ? "bg-accent/15 text-accent"
                  : "hover:bg-surface-2 text-text"
              }`}
            >
              <span>{locale === "ar" ? cmd.titleAr : cmd.titleEn}</span>
              <kbd className="px-1.5 py-0.5 rounded border border-border bg-surface-2 font-mono text-xs text-muted">
                {cmd.hint}
              </kbd>
            </button>
          ))}
        </div>
      )}

      {freeEntryCandidate && !freeEntryCandidate.alreadyListed && (
        <div className="flex items-center justify-between gap-2 px-3 py-2 mb-1 rounded-lg border border-accent/40 bg-accent/5">
          <div className="min-w-0">
            <div className="text-xs font-mono font-semibold text-text truncate">
              {freeEntryCandidate.symbol}
            </div>
            <div className="text-xs text-muted">
              {tx("إضافة أو فتح رمز مخصص", "Open or add custom symbol")} · {freeEntryCandidate.exchangeLabel}
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                addToWatchlist(freeEntryCandidate.symbol);
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded glass-chip text-xs font-medium"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{tx("للمراقبة", "Watchlist")}</span>
            </button>
            <button
              type="button"
              onClick={() => select(freeEntryCandidate.symbol)}
              className="px-2.5 py-1 rounded bg-accent text-white text-xs font-medium hover:opacity-90"
            >
              {tx("فتح الشارت", "Open Chart")}
            </button>
          </div>
        </div>
      )}

      {!isCommandMode && remoteError && query.trim().length > 0 && (
        <div
          data-testid="symbol-search-error"
          className="flex items-center justify-between gap-2 px-3 py-1.5 mb-1 rounded-lg border border-amber-500/35 bg-amber-500/10 text-amber-800 dark:text-amber-300 text-xs"
        >
          <span>
            {tx(
              "تعذّر تحديث نتائج البحث المباشر.",
              "Unable to reach live symbol search."
            )}
          </span>
          <button
            type="button"
            onClick={() => setRemoteRetrySeq((s) => s + 1)}
            className="underline font-semibold hover:opacity-80 shrink-0"
          >
            {tx("إعادة المحاولة", "Retry")}
          </button>
        </div>
      )}

      {!isCommandMode &&
        items.map((a, rowIdx) => {
          const active = a.symbol === symbol;
          const kbdFocused = rowIdx === commandIdx;
          const inWatchlist = watchlist.some((w) => w.symbol === a.symbol);
          const t = tickerMap.get(a.symbol);
          const price = a.price ?? t?.price;
          const pct = a.pct ?? t?.pct;
          return (
            <div
              key={`${normalizeVenue(a)}:${a.symbol}`}
              data-kbd-idx={rowIdx}
              onMouseEnter={() => {
                setPreviewSymbol(a.symbol);
                setCommandIdx(rowIdx);
              }}
              className={`w-full flex items-center justify-between px-3 py-2 rounded transition-colors ${
                active ? "bg-accent/10 text-accent" : "hover:bg-surface-2 text-text"
              } ${kbdFocused ? "ring-1 ring-accent/50 bg-surface-2/80" : ""}`}
            >
              <button
                onClick={() => select(a.symbol, a.logoUrl)}
                className="flex-1 flex items-center justify-between text-start min-w-0"
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <AssetIcon symbol={a.symbol} logoUrl={a.logoUrl} size={24} />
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
                    <span dir="ltr" className="flex flex-col items-end font-mono text-xs tabular-nums">
                      <span className="text-text">{formatAssetPrice(price, a.symbol)}</span>
                      {pct !== undefined && (
                        <span className={pct >= 0 ? "text-up" : "text-down"}>
                          {formatSignedPercent(pct)}
                        </span>
                      )}
                    </span>
                  )}
                  <span className="text-xs text-muted">{sourceBadgeText(a)}</span>
                </span>
              </button>
              <button
                onClick={() => {
                  if (inWatchlist) {
                    removeFromWatchlist(a.symbol);
                  } else {
                    if (a.logoUrl) registerRuntimeLogoUrl(a.symbol, a.logoUrl);
                    addToWatchlist(a.symbol);
                  }
                }}
                className={`ms-2 min-w-7 min-h-7 rounded flex items-center justify-center hover:bg-surface ${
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
      {!isCommandMode && items.length === 0 && !freeEntryCandidate && (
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
  );

  const previewInWatchlist = previewRow
    ? watchlist.some((w) => w.symbol === previewRow.symbol)
    : false;

  const previewPane = !isMobileViewport && !isCommandMode && (
    <aside
      data-testid="symbol-search-preview-pane"
      className="hidden md:flex flex-col gap-3 glass-surface border-s border-border p-3 max-h-[50vh] overflow-y-auto text-xs"
    >
      {previewRow ? (
        <>
          <div className="flex items-start gap-2.5">
            <AssetIcon symbol={previewRow.symbol} logoUrl={previewRow.logoUrl} size={32} />
            <div className="min-w-0 flex-1">
              <div className="font-mono font-bold text-sm text-text truncate">
                {previewRow.symbol}
              </div>
              <div className="text-xs text-muted truncate">
                {locale === "ar" ? previewRow.nameAr : previewRow.nameEn}
              </div>
              <div className="mt-1 flex items-center flex-wrap gap-1">
                <span className="px-1.5 py-0.5 rounded glass-chip text-[11px] font-mono">
                  {sourceBadgeText(previewRow)}
                </span>
                {previewRow.delayed && (
                  <span className="px-1.5 py-0.5 rounded glass-badge-warn text-[11px]">
                    {tx("متأخر", "Delayed")}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="rounded-xl glass-surface border border-border p-2.5 space-y-1">
            <div className="flex items-center justify-between text-[11px] text-muted">
              <span>{tx("السعر المباشر", "Live Quote")}</span>
              {previewQuoteLoading && <Loader2 className="w-3 h-3 animate-spin text-accent" />}
            </div>
            {previewQuote ? (
              <div dir="ltr" className="flex items-baseline justify-between gap-2 font-mono tabular-nums">
                <span className="text-base font-bold text-text">
                  {formatAssetPrice(previewQuote.price, previewRow.symbol)}
                </span>
                <span
                  className={`px-1.5 py-0.5 rounded text-xs font-semibold ${
                    previewQuote.pct >= 0 ? "glass-badge-bull" : "glass-badge-bear"
                  }`}
                >
                  {formatSignedPercent(previewQuote.pct)}
                </span>
              </div>
            ) : (
              <div className="text-xs text-muted font-mono tabular-nums">
                {previewQuoteLoading ? tx("جارٍ التحميل…", "Loading…") : "—"}
              </div>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => select(previewRow.symbol, previewRow.logoUrl)}
              className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg bg-accent text-white text-xs font-semibold hover:opacity-90 transition-opacity"
            >
              <span>{tx("فتح الشارت", "Open Chart")}</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                if (previewInWatchlist) {
                  removeFromWatchlist(previewRow.symbol);
                } else {
                  if (previewRow.logoUrl) {
                    registerRuntimeLogoUrl(previewRow.symbol, previewRow.logoUrl);
                  }
                  addToWatchlist(previewRow.symbol);
                }
              }}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1 ${
                previewInWatchlist ? "glass-chip-active" : "glass-chip"
              }`}
              aria-label={
                previewInWatchlist
                  ? tx("إزالة من المراقبة", "Remove from watchlist")
                  : tx("إضافة للمراقبة", "Add to watchlist")
              }
            >
              <Star className="w-3.5 h-3.5" fill={previewInWatchlist ? "currentColor" : "none"} />
            </button>
          </div>

          <div className="space-y-1.5 pt-2 border-t border-border/70">
            <div className="text-[11px] font-semibold text-muted">
              {tx("إدراجات بديلة", "Alternative Listings")}
            </div>
            {alternativeListings.length > 0 ? (
              <div className="space-y-1">
                {alternativeListings.map((alt) => {
                  const altTicker = tickerMap.get(alt.symbol);
                  const altPrice = alt.price ?? altTicker?.price;
                  return (
                    <button
                      key={`${normalizeVenue(alt)}:${alt.symbol}`}
                      type="button"
                      onClick={() => select(alt.symbol, alt.logoUrl)}
                      className="w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg glass-surface hover:border-accent transition-colors text-start"
                    >
                      <div className="min-w-0">
                        <div className="font-mono font-semibold text-text truncate">
                          {alt.symbol}
                        </div>
                        <div className="text-[11px] text-muted">{sourceBadgeText(alt)}</div>
                      </div>
                      {altPrice !== undefined && (
                        <span dir="ltr" className="font-mono text-[11px] text-text tabular-nums shrink-0">
                          {formatAssetPrice(altPrice, alt.symbol)}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="text-[11px] text-muted">
                {tx("لا توجد إدراجات أخرى حالياً", "No other venue listings found")}
              </div>
            )}
          </div>
        </>
      ) : (
        <div className="py-8 text-center text-xs text-muted">
          {tx("مرر أو اختر رمزاً لعرض المعاينة", "Hover or select a symbol to preview")}
        </div>
      )}
    </aside>
  );

  const searchInner = (
    <>
        <div className="flex items-center gap-2 px-4 py-3 border-b border-border bg-surface-2/50">
          {isCommandMode ? (
            <Terminal className="w-4 h-4 text-accent shrink-0" />
          ) : (
            <Search className="w-4 h-4 text-muted shrink-0" />
          )}
          <input
            autoFocus
            className="flex-1 bg-transparent text-sm text-text outline-none placeholder:text-muted min-h-9"
            placeholder={tx(
              "ابحث عن رمز (BTC.D, TOTAL, MEXC:KASUSDT) أو > للأوامر…",
              "Search symbol (BTC.D, TOTAL, KAS, MEXC:KASUSDT) or > for commands…"
            )}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                setSymbolSearchOpen(false);
                return;
              }
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setPreviewSymbol(null);
                if (isCommandMode && filteredCommands.length > 0) {
                  setCommandIdx((i) => Math.min(filteredCommands.length - 1, i + 1));
                } else if (items.length > 0) {
                  setCommandIdx((i) => Math.min(items.length - 1, i + 1));
                }
                return;
              }
              if (e.key === "ArrowUp") {
                e.preventDefault();
                setPreviewSymbol(null);
                if (isCommandMode && filteredCommands.length > 0) {
                  setCommandIdx((i) => Math.max(0, i - 1));
                } else if (items.length > 0) {
                  setCommandIdx((i) => Math.max(0, i - 1));
                }
                return;
              }
              if (e.key === "Enter") {
                if (isCommandMode && filteredCommands[commandIdx]) {
                  runCommand(filteredCommands[commandIdx]);
                } else if (items.length > 0) {
                  const chosen = items[commandIdx] ?? items[0];
                  if (chosen) select(chosen.symbol, chosen.logoUrl);
                } else if (freeEntryCandidate) {
                  select(freeEntryCandidate.symbol);
                } else if (filteredCommands[0]) {
                  runCommand(filteredCommands[0]);
                }
              }
            }}
          />
          {remoteLoading && <Loader2 className="w-3.5 h-3.5 text-accent animate-spin shrink-0" />}
          <button
            type="button"
            onClick={() => setQuery(isCommandMode ? "" : "> ")}
            className={`min-w-9 min-h-9 px-2 py-0.5 rounded border text-xs font-mono transition-colors ${
              isCommandMode
                ? "border-accent bg-accent text-white"
                : "border-border bg-surface text-muted hover:text-text"
            }`}
            title={tx("لوحة الأوامر", "Command Palette")}
          >
            &gt;_
          </button>
          {!isMobileViewport && (
            <button
              className="w-7 h-7 rounded border border-border bg-surface text-muted hover:text-text flex items-center justify-center"
              onClick={() => setSymbolSearchOpen(false)}
              aria-label={tx("إغلاق", "Close")}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="flex gap-1.5 px-3 py-2 overflow-x-auto no-scrollbar border-b border-border bg-surface shrink-0">
          <button
            onClick={() => setActiveTab("all")}
            className={`whitespace-nowrap min-h-9 px-3 py-1 rounded-full text-xs font-medium transition-colors ${
              activeTab === "all"
                ? "glass-chip-active"
                : "glass-chip"
            }`}
          >
            {tx("الكل", "All")}
          </button>
          {ASSET_CLASSES.map((c) => {
            const active = activeTab === c.value;
            return (
              <button
                key={c.value}
                onClick={() => setActiveTab(c.value)}
                className={`whitespace-nowrap min-h-9 px-3 py-1 rounded-full text-xs font-medium transition-colors ${
                  active ? "glass-chip-active" : "glass-chip"
                }`}
              >
                {locale === "ar" ? c.labelAr : c.labelEn}
                {c.delayed && <span className="ms-1 text-xs text-amber-500">•</span>}
              </button>
            );
          })}
        </div>

        {!isCommandMode && (
          <div
            data-testid="symbol-search-venue-chips"
            className="flex gap-1.5 px-3 py-1.5 overflow-x-auto no-scrollbar border-b border-border bg-surface-2/40 shrink-0"
            role="group"
            aria-label={tx("تصفية حسب المنصة", "Filter by venue")}
          >
            {VENUE_FILTER_CHIPS.map((chip) => {
              const active = activeVenue === chip.id;
              return (
                <button
                  key={chip.id}
                  type="button"
                  data-testid={`venue-chip-${chip.id}`}
                  aria-pressed={active}
                  onClick={() => setActiveVenue(chip.id)}
                  className={`whitespace-nowrap px-2.5 py-1 rounded-full text-[11px] font-mono font-medium transition-colors ${
                    active ? "glass-chip-active" : "glass-chip"
                  }`}
                >
                  {locale === "ar" ? chip.labelAr : chip.labelEn}
                </button>
              );
            })}
          </div>
        )}

        {isMobileViewport || isCommandMode ? (
          listInner
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-[1fr_260px] min-h-0">
            {listInner}
            {previewPane}
          </div>
        )}
    </>
  );

  if (isMobileViewport) {
    return (
      <MobileBottomSheet
        open={symbolSearchOpen}
        onClose={() => setSymbolSearchOpen(false)}
        title={tx("بحث عن رمز أو أمر", "Symbol Search")}
        fullHeight
        testId="mobile-symbol-search-sheet"
        ariaLabel="Symbol Search Modal"
        dir={dir}
      >
        <div className="flex flex-col h-full">{searchInner}</div>
      </MobileBottomSheet>
    );
  }

  return (
    <div
      className="fixed inset-0 z-[100] flex items-start justify-center glass-backdrop p-4 pt-[10vh]"
      role="dialog"
      aria-modal="true"
      aria-label="Symbol Search Modal"
      onClick={() => setSymbolSearchOpen(false)}
    >
      <div
        className={`w-full ${isCommandMode ? "max-w-lg" : "max-w-3xl"} rounded-2xl glass-floating text-text overflow-hidden`}
        onClick={(e) => e.stopPropagation()}
      >
        {searchInner}
      </div>
    </div>
  );
};
