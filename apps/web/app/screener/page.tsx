"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import { useRouter, usePathname } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { useBinanceTickers } from "@/lib/use-binance-tickers";
import { useChartStore } from "@/lib/store";
import { useAIChatStore } from "@/lib/stores/ai-chat-store";
import { useLocale } from "@/lib/locale";
import { fetchMarketQuotes, fetchUnifiedKlines } from "@/lib/market-data";
import {
  computeScreenerTA,
  type ScreenerRating,
  type ScreenerTAResult,
  type ScreenerTimeframe,
} from "@/lib/screener-ta";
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
import { ScriptScreenerPanel } from "@/components/screener/ScriptScreenerPanel";
import { MarketingNav } from "@/components/layout/MarketingNav";
import { MobileNav } from "@/components/layout/MobileNav";
import { useToast } from "@/lib/toast";
import {
  TrendingUp,
  TrendingDown,
  Bell,
  Search,
  Download,
  RefreshCw,
  Plus,
  Check,
  Activity,
  Code2,
  HelpCircle,
  X,
} from "lucide-react";

const SCREENER_TIMEFRAMES: ScreenerTimeframe[] = ["15m", "1h", "4h", "1d"];

const VOL_FILTERS = [
  { labelAr: "لا شيء", labelEn: "None", value: "0" },
  { labelAr: "$1M+", labelEn: "$1M+", value: "1000000" },
  { labelAr: "$10M+", labelEn: "$10M+", value: "10000000" },
  { labelAr: "$100M+", labelEn: "$100M+", value: "100000000" },
];

const FILTER_OPTIONS = [
  { labelAr: "الكل", labelEn: "All", value: "all" },
  { labelAr: "شراء قوي", labelEn: "Strong Buy", value: "strong-buy" },
  { labelAr: "بيع قوي", labelEn: "Strong Sell", value: "strong-sell" },
  { labelAr: "حجم نسبي مرتفع (>2x)", labelEn: "High RVOL (>2x)", value: "high-rvol" },
  { labelAr: "أعلى VWAP + اتجاه صاعد", labelEn: "Above VWAP + Bull Trend", value: "above-vwap-bull" },
  { labelAr: "تدفق سيولة متشبع بيعياً", labelEn: "MFI Oversold", value: "mfi-oversold" },
  { labelAr: "الصاعدون", labelEn: "Gainers", value: "gainers" },
  { labelAr: "الهابطون", labelEn: "Losers", value: "losers" },
  { labelAr: "تشبع بيعي (RSI < 30)", labelEn: "RSI < 30", value: "rsi-oversold" },
  { labelAr: "تشبع شرائي (RSI > 70)", labelEn: "RSI > 70", value: "rsi-overbought" },
  { labelAr: "تشبع Stoch (%K < 20)", labelEn: "Stoch %K < 20", value: "stoch-oversold" },
  { labelAr: "اتجاه قوي (ADX > 25)", labelEn: "Strong Trend (ADX > 25)", value: "adx-trend" },
  { labelAr: "ضغط بولنجر (BB Squeeze)", labelEn: "BB Squeeze", value: "bb-squeeze" },
  { labelAr: "تقاطع MACD إيجابي", labelEn: "MACD Bull Cross", value: "macd-bull" },
  { labelAr: "تقاطع ذهبي", labelEn: "Golden Cross", value: "golden-cross" },
  { labelAr: "تذبذب مرتفع (ATR%)", labelEn: "High Vol (ATR%)", value: "high-vol" },
  { labelAr: "سيولة عالية", labelEn: "High Liquidity", value: "high-liquidity" },
  { labelAr: "قريب من القمة", labelEn: "Near High", value: "near-high" },
  { labelAr: "قريب من القاع", labelEn: "Near Low", value: "near-low" },
];

type SortKey = "change" | "volume" | "price" | "symbol" | "rsi" | "rating" | "score" | "rvol";

const SORT_OPTIONS: { labelAr: string; labelEn: string; value: SortKey }[] = [
  { labelAr: "التغيير", labelEn: "Change", value: "change" },
  { labelAr: "النقاط", labelEn: "Score", value: "score" },
  { labelAr: "التقييم الفني", labelEn: "TA Rating", value: "rating" },
  { labelAr: "الحجم النسبي RVOL", labelEn: "RVOL", value: "rvol" },
  { labelAr: "مؤشر RSI", labelEn: "RSI(14)", value: "rsi" },
  { labelAr: "الحجم", labelEn: "Volume", value: "volume" },
  { labelAr: "السعر", labelEn: "Price", value: "price" },
  { labelAr: "الرمز", labelEn: "Symbol", value: "symbol" },
];

const VALID_SORT_KEYS: SortKey[] = ["change", "volume", "price", "symbol", "rsi", "rating", "score", "rvol"];

function formatRegimeLabel(regime: ScreenerTAResult["regime"], tx: (ar: string, en: string) => string): string {
  switch (regime) {
    case "trending":
      return tx("اتجاهي", "Trending");
    case "squeeze":
      return tx("انضغاط", "Squeeze");
    case "stretched":
      return tx("متشبع", "Stretched");
    default:
      return tx("تذبذب عرضي", "Chop");
  }
}

function regimeBadgeClass(regime: ScreenerTAResult["regime"]): string {
  switch (regime) {
    case "trending":
      return "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/35";
    case "squeeze":
      return "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/35";
    case "stretched":
      return "bg-rose-500/15 text-rose-700 dark:text-rose-400 border-rose-500/35";
    default:
      return "bg-surface-2 text-muted border-border";
  }
}

function formatRatingLabel(rating: ScreenerRating, tx: (ar: string, en: string) => string): string {
  switch (rating) {
    case "strong_buy":
      return tx("شراء قوي", "Strong Buy");
    case "buy":
      return tx("شراء", "Buy");
    case "sell":
      return tx("بيع", "Sell");
    case "strong_sell":
      return tx("بيع قوي", "Strong Sell");
    default:
      return tx("محايد", "Neutral");
  }
}

function ratingBadgeClass(rating: ScreenerRating): string {
  switch (rating) {
    case "strong_buy":
      return "bg-emerald-500/20 text-emerald-700 dark:text-emerald-400 border-emerald-500/40";
    case "buy":
      return "bg-up/15 text-up border-up/35";
    case "sell":
      return "bg-down/15 text-down border-down/35";
    case "strong_sell":
      return "bg-rose-500/20 text-rose-700 dark:text-rose-400 border-rose-500/40";
    default:
      return "bg-surface-2 text-muted border-border";
  }
}

function parseInitialSort(): { sort: SortKey; order: "asc" | "desc" } {
  if (typeof window === "undefined") return { sort: "change", order: "desc" };
  const sp = new URLSearchParams(window.location.search);
  const rawSort = sp.get("sort") || "change";
  const rawOrder = sp.get("order");
  if (rawSort.includes("_")) {
    const [k, dir] = rawSort.split("_");
    return {
      sort: (VALID_SORT_KEYS.includes(k as SortKey) ? k : "change") as SortKey,
      order: dir === "asc" ? "asc" : "desc",
    };
  }
  return {
    sort: (VALID_SORT_KEYS.includes(rawSort as SortKey) ? rawSort : "change") as SortKey,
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
  const { setPrefillSymbol, setAlertsModalOpen, watchlist, addToWatchlist } = useChartStore();
  const { locale, tx } = useLocale();
  const toast = useToast();

  const initialSort = React.useMemo(() => parseInitialSort(), []);
  const [activeClass, setActiveClass] = React.useState<AssetClass>("crypto");
  const [screenerMode, setScreenerMode] = React.useState<"ta" | "script">(() =>
    readSearchParam("mode", "ta") === "script" ? "script" : "ta"
  );
  const [taTimeframe, setTaTimeframe] = React.useState<ScreenerTimeframe>("1h");
  const [taMap, setTaMap] = React.useState<Record<string, ScreenerTAResult>>({});
  const taCacheRef = React.useRef<Record<string, { lastBarTime: number; result: ScreenerTAResult }>>({});
  const [scanningTa, setScanningTa] = React.useState(false);
  const [scanTrigger, setScanTrigger] = React.useState(0);
  const [ratingHelpOpen, setRatingHelpOpen] = React.useState(false);
  const [popoverState, setPopoverState] = React.useState<{
    symbol: string;
    ta: ScreenerTAResult;
    left: number;
    top: number;
  } | null>(null);

  React.useEffect(() => {
    if (!popoverState && !ratingHelpOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setPopoverState(null);
        setRatingHelpOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [popoverState, ratingHelpOpen]);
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
  const [savedPresets, setSavedPresets] = React.useState<Array<{ id: string; name: string; minVol: string; filter: string; sort: SortKey; order: "asc" | "desc"; sector: SectorKey }>>([]);
  const [presetName, setPresetName] = React.useState("");

  React.useEffect(() => {
    try {
      const raw = localStorage.getItem("mersadx:screener-presets");
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) setSavedPresets(parsed.slice(0, 12));
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  const watchlistSymbols = React.useMemo(
    () => new Set(watchlist.map((w) => w.symbol)),
    [watchlist]
  );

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

  const applyScreenerFilterDetail = React.useCallback(
    (detail: {
      filter?: string;
      sort?: string;
      order?: "asc" | "desc";
      minVol?: string | number;
      sector?: string;
      mode?: "ta" | "script";
    }) => {
      if (!detail || typeof detail !== "object") return;
      const urlUpdates: Partial<{ minVol: string; sort: SortKey; order: "asc" | "desc"; filter: string; sector: SectorKey }> = {};
      if (typeof detail.filter === "string" && FILTER_OPTIONS.some((o) => o.value === detail.filter)) {
        setFilter(detail.filter);
        urlUpdates.filter = detail.filter;
      }
      if (typeof detail.sort === "string" && VALID_SORT_KEYS.includes(detail.sort as SortKey)) {
        const nextSort = detail.sort as SortKey;
        setSort(nextSort);
        urlUpdates.sort = nextSort;
      }
      if (detail.order === "asc" || detail.order === "desc") {
        setOrder(detail.order);
        urlUpdates.order = detail.order;
      }
      if (detail.minVol !== undefined && detail.minVol !== null) {
        const nextMinVol = String(detail.minVol);
        setMinVolStr(nextMinVol);
        urlUpdates.minVol = nextMinVol;
      }
      if (typeof detail.sector === "string" && SECTOR_OPTIONS.some((o) => o.key === detail.sector)) {
        const nextSector = detail.sector as SectorKey;
        setSector(nextSector);
        urlUpdates.sector = nextSector;
      }
      if (detail.mode === "ta" || detail.mode === "script") {
        setScreenerMode(detail.mode);
      }
      if (Object.keys(urlUpdates).length > 0) {
        syncUrl(urlUpdates);
      }
    },
    [syncUrl]
  );

  // Consume any queued AI screener filter emitted before /screener finished mounting
  const pendingScreenerFilter = useAIChatStore((s) => s.pendingScreenerFilter);
  React.useEffect(() => {
    if (!pendingScreenerFilter) return;
    const consumed = useAIChatStore.getState().consumePendingScreenerFilter();
    if (consumed) {
      applyScreenerFilterDetail(consumed);
    }
  }, [pendingScreenerFilter, applyScreenerFilterDetail]);

  React.useEffect(() => {
    const onApplyFilter = (ev: Event) => {
      const detail = (ev as CustomEvent<{
        filter?: string;
        sort?: string;
        order?: "asc" | "desc";
        minVol?: string | number;
        sector?: string;
        mode?: "ta" | "script";
      }>).detail;
      if (!detail || typeof detail !== "object") return;
      if (useAIChatStore.getState().pendingScreenerFilter) {
        useAIChatStore.getState().consumePendingScreenerFilter();
      }
      applyScreenerFilterDetail(detail);
    };
    window.addEventListener("mersadx:screener-apply-filter", onApplyFilter);
    return () => window.removeEventListener("mersadx:screener-apply-filter", onApplyFilter);
  }, [applyScreenerFilterDetail]);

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
          quoteVolume: q.price * q.volume,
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
    } else if (filter === "strong-buy") {
      list = list.filter((t) => taMap[`${t.symbol}:${taTimeframe}`]?.rating === "strong_buy");
    } else if (filter === "strong-sell") {
      list = list.filter((t) => taMap[`${t.symbol}:${taTimeframe}`]?.rating === "strong_sell");
    } else if (filter === "high-rvol") {
      list = list.filter((t) => {
        const ta = taMap[`${t.symbol}:${taTimeframe}`];
        return ta?.rvol !== null && ta?.rvol !== undefined && ta.rvol >= 2;
      });
    } else if (filter === "above-vwap-bull") {
      list = list.filter((t) => {
        const ta = taMap[`${t.symbol}:${taTimeframe}`];
        return ta?.aboveVwap === true && ta?.superTrendDir === "bull";
      });
    } else if (filter === "mfi-oversold") {
      list = list.filter((t) => {
        const ta = taMap[`${t.symbol}:${taTimeframe}`];
        return ta?.mfi14 !== null && ta?.mfi14 !== undefined && ta.mfi14 < 25;
      });
    } else if (filter === "rsi-oversold") {
      list = list.filter((t) => {
        const ta = taMap[`${t.symbol}:${taTimeframe}`];
        return ta?.rsi14 !== null && ta?.rsi14 !== undefined && ta.rsi14 < 30;
      });
    } else if (filter === "rsi-overbought") {
      list = list.filter((t) => {
        const ta = taMap[`${t.symbol}:${taTimeframe}`];
        return ta?.rsi14 !== null && ta?.rsi14 !== undefined && ta.rsi14 > 70;
      });
    } else if (filter === "golden-cross") {
      list = list.filter((t) => Boolean(taMap[`${t.symbol}:${taTimeframe}`]?.goldenCross));
    } else if (filter === "stoch-oversold") {
      list = list.filter((t) => {
        const ta = taMap[`${t.symbol}:${taTimeframe}`];
        return ta?.stochK !== null && ta?.stochK !== undefined && ta.stochK < 20;
      });
    } else if (filter === "adx-trend") {
      list = list.filter((t) => {
        const ta = taMap[`${t.symbol}:${taTimeframe}`];
        return ta?.adx14 !== null && ta?.adx14 !== undefined && ta.adx14 >= 25;
      });
    } else if (filter === "bb-squeeze") {
      list = list.filter((t) => Boolean(taMap[`${t.symbol}:${taTimeframe}`]?.bbSqueeze));
    } else if (filter === "macd-bull") {
      list = list.filter((t) => taMap[`${t.symbol}:${taTimeframe}`]?.macdCross === "bull");
    } else if (filter === "high-vol") {
      list = list.filter((t) => {
        const ta = taMap[`${t.symbol}:${taTimeframe}`];
        if (ta?.atrPct !== null && ta?.atrPct !== undefined) return ta.atrPct >= 2.5;
        const spanPct = t.lastPrice > 0 ? (((t.highPrice ?? 0) - (t.lowPrice ?? 0)) / t.lastPrice) * 100 : 0;
        return spanPct >= 5;
      });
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
      if (sort === "rsi") {
        const ra = taMap[`${a.symbol}:${taTimeframe}`]?.rsi14 ?? (order === "desc" ? -999 : 999);
        const rb = taMap[`${b.symbol}:${taTimeframe}`]?.rsi14 ?? (order === "desc" ? -999 : 999);
        return (ra - rb) * dir;
      }
      if (sort === "rating" || sort === "score") {
        const sa = taMap[`${a.symbol}:${taTimeframe}`]?.score ?? (order === "desc" ? -999 : 999);
        const sb = taMap[`${b.symbol}:${taTimeframe}`]?.score ?? (order === "desc" ? -999 : 999);
        return (sa - sb) * dir;
      }
      if (sort === "rvol") {
        const ra = taMap[`${a.symbol}:${taTimeframe}`]?.rvol ?? (order === "desc" ? -999 : 999);
        const rb = taMap[`${b.symbol}:${taTimeframe}`]?.rvol ?? (order === "desc" ? -999 : 999);
        return (ra - rb) * dir;
      }
      const fieldMap: Record<"change" | "volume" | "price", keyof typeof a> = {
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
  }, [isCrypto, tickers, quotesQuery.data, minVol, sector, queryText, sort, order, filter, taMap, taTimeframe]);

  const baseCandidates = React.useMemo(() => {
    const sourceRows = isCrypto
      ? tickers
      : (quotesQuery.data ?? []).map((q) => ({
          symbol: q.symbol,
          quoteVolume: q.price * q.volume,
        }));
    let list = sourceRows.filter((t) => (isCrypto ? t.quoteVolume >= minVol : true));
    if (isCrypto && sector !== "all") {
      list = list.filter((t) => SECTOR_SYMBOLS[sector].has(t.symbol.replace(/USDT$/, "")));
    }
    if (queryText.trim()) {
      const q = queryText.trim().toLowerCase();
      list = list.filter((t) => t.symbol.toLowerCase().includes(q));
    }
    return [...list].sort((a, b) => Number(b.quoteVolume || 0) - Number(a.quoteVolume || 0));
  }, [isCrypto, tickers, quotesQuery.data, minVol, sector, queryText]);

  const scriptCandidates = React.useMemo(() => {
    const sourceRows = isCrypto
      ? tickers
      : (quotesQuery.data ?? []).map((q) => ({
          symbol: q.symbol,
          lastPrice: q.price,
          priceChangePercent: q.changePercent,
          quoteVolume: q.price * q.volume,
        }));
    let list = sourceRows.filter((t) => (isCrypto ? t.quoteVolume >= minVol : true));
    if (isCrypto && sector !== "all") {
      list = list.filter((t) => SECTOR_SYMBOLS[sector].has(t.symbol.replace(/USDT$/, "")));
    }
    if (queryText.trim()) {
      const q = queryText.trim().toLowerCase();
      list = list.filter((t) => t.symbol.toLowerCase().includes(q));
    }
    return [...list].sort((a, b) => Number(b.quoteVolume || 0) - Number(a.quoteVolume || 0));
  }, [isCrypto, tickers, quotesQuery.data, minVol, sector, queryText]);

  const visibleSymbolsKey = React.useMemo(() => {
    const isTaFilter =
      filter === "strong-buy" ||
      filter === "strong-sell" ||
      filter === "high-rvol" ||
      filter === "above-vwap-bull" ||
      filter === "mfi-oversold" ||
      filter === "rsi-oversold" ||
      filter === "rsi-overbought" ||
      filter === "golden-cross" ||
      filter === "stoch-oversold" ||
      filter === "adx-trend" ||
      filter === "bb-squeeze" ||
      filter === "macd-bull" ||
      filter === "high-vol";
    const pool = isTaFilter
      ? baseCandidates.slice(0, 40)
      : data.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
    return pool.map((r) => r.symbol).join(",");
  }, [filter, baseCandidates, data, page]);

  React.useEffect(() => {
    if (!visibleSymbolsKey) return;
    const syms = visibleSymbolsKey.split(",").filter(Boolean);
    const missing = syms.filter((sym) => !taCacheRef.current[`${sym}:${taTimeframe}`]);
    if (missing.length === 0) return;

    let active = true;
    setScanningTa(true);

    void (async () => {
      const BATCH_SIZE = 5;
      for (let i = 0; i < missing.length && active; i += BATCH_SIZE) {
        const batch = missing.slice(i, i + BATCH_SIZE);
        const batchEntries: Array<[string, number, ScreenerTAResult]> = [];
        await Promise.all(
          batch.map(async (sym) => {
            try {
              const { klines } = await fetchUnifiedKlines(sym, taTimeframe, 220);
              if (klines && klines.length >= 20) {
                const lastBarTime = Number(klines[klines.length - 1]?.openTime ?? 0);
                const cacheKey = `${sym}:${taTimeframe}`;
                const cached = taCacheRef.current[cacheKey];
                if (cached && cached.lastBarTime === lastBarTime) {
                  batchEntries.push([cacheKey, lastBarTime, cached.result]);
                } else {
                  const ta = computeScreenerTA(klines);
                  batchEntries.push([cacheKey, lastBarTime, ta]);
                }
              }
            } catch {
              // ignore unavailable symbol history cleanly
            }
          })
        );
        if (!active) break;
        if (batchEntries.length > 0) {
          for (const [k, lastBarTime, v] of batchEntries) {
            taCacheRef.current[k] = { lastBarTime, result: v };
          }
          setTaMap((prev) => {
            const next = { ...prev };
            for (const [k, , v] of batchEntries) next[k] = v;
            return next;
          });
        }
      }
      if (active) setScanningTa(false);
    })();

    return () => {
      active = false;
    };
  }, [visibleSymbolsKey, taTimeframe, scanTrigger]);

  const exportCsv = React.useCallback(() => {
    const headers = [
      "Symbol",
      "Price",
      "Change%",
      "Volume",
      "Score",
      "RVOL",
      "SuperTrend",
      "VWAP",
      "RSI14",
      "EMA_Trend",
      "MACD",
      "ATR%",
      "Rating",
    ];
    const rows = data.map((t) => {
      const ta = taMap[`${t.symbol}:${taTimeframe}`];
      return [
        t.symbol,
        t.lastPrice,
        t.priceChangePercent.toFixed(2),
        Math.round(t.quoteVolume),
        ta?.score ?? "",
        ta?.rvol !== null && ta?.rvol !== undefined ? ta.rvol.toFixed(2) : "",
        ta?.superTrendDir ?? "",
        ta?.vwap !== null && ta?.vwap !== undefined ? ta.vwap.toFixed(4) : "",
        ta?.rsi14 !== null && ta?.rsi14 !== undefined ? ta.rsi14.toFixed(1) : "",
        ta?.emaTrend ?? "",
        ta?.macdCross ?? "",
        ta?.atrPct !== null && ta?.atrPct !== undefined ? ta.atrPct.toFixed(2) : "",
        ta?.rating ?? "",
      ].join(",");
    });
    const csv = [headers.join(","), ...rows].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `mersadx-screener-${activeClass}-${taTimeframe}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }, [data, taMap, taTimeframe, activeClass]);

  return (
    <div className="flex h-dvh flex-col overflow-x-clip bg-bg text-text">
      <AlertsModal />
      <MarketingNav activePath="/screener" />
      <div className="border-b border-border bg-surface px-4 py-2 flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <Activity className="w-4 h-4 text-accent shrink-0" />
          <h1 className="font-bold text-text text-sm truncate">
            {tx("الماسح الفني والفرص", "Technical Screener")}
          </h1>
          <div className="inline-flex items-center rounded border border-border bg-surface-2 p-0.5 ms-1">
            <button
              type="button"
              onClick={() => setScreenerMode("ta")}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium transition-colors ${
                screenerMode === "ta"
                  ? "bg-accent text-white"
                  : "text-muted hover:text-text"
              }`}
            >
              <Activity className="w-3 h-3" />
              <span>{tx("فني", "TA")}</span>
            </button>
            <button
              type="button"
              onClick={() => setScreenerMode("script")}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium transition-colors ${
                screenerMode === "script"
                  ? "bg-accent text-white"
                  : "text-muted hover:text-text"
              }`}
            >
              <Code2 className="w-3 h-3" />
              <span>MersadScript</span>
            </button>
          </div>
          <span className="text-xs text-muted hidden sm:inline truncate">
            {tx(
              `مباشر · حُدّث منذ ${secsAgo} ث`,
              `Live · Updated ${secsAgo}s ago`
            )}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-muted absolute start-2.5 top-1/2 -translate-y-1/2" />
            <input
              value={queryText}
              onChange={(e) => setQueryText(e.target.value)}
              placeholder={tx("بحث عن رمز…", "Filter symbol…")}
              aria-label={tx("بحث عن رمز", "Filter symbol")}
              className="ps-8 pe-3 py-1 rounded border border-border bg-surface-2 text-xs text-text placeholder:text-muted outline-none focus:border-accent w-32 sm:w-48"
            />
          </div>
          <div className="inline-flex items-center rounded border border-border bg-surface-2 p-0.5">
            {SCREENER_TIMEFRAMES.map((tf) => (
              <button
                key={tf}
                type="button"
                onClick={() => setTaTimeframe(tf)}
                className={`px-2 py-0.5 rounded text-xs font-mono transition-colors ${
                  taTimeframe === tf
                    ? "bg-accent text-white font-semibold"
                    : "text-muted hover:text-text"
                }`}
              >
                {tf}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => {
              const syms = visibleSymbolsKey.split(",").filter(Boolean);
              for (const sym of syms) {
                delete taCacheRef.current[`${sym}:${taTimeframe}`];
              }
              setScanTrigger((c) => c + 1);
            }}
            disabled={scanningTa}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-border bg-surface-2 text-xs text-accent hover:border-accent disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${scanningTa ? "animate-spin" : ""}`} />
            <span>{scanningTa ? tx("جاري المسح…", "Scanning…") : tx("مسح فني", "Scan TA")}</span>
          </button>
          <button
            type="button"
            onClick={exportCsv}
            disabled={data.length === 0}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-border bg-surface-2 text-xs text-muted hover:text-text hover:border-accent disabled:opacity-40"
            title={tx("تصدير CSV", "Export CSV")}
          >
            <Download className="w-3.5 h-3.5" />
            <span>CSV</span>
          </button>
        </div>
      </div>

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
              className={`whitespace-nowrap px-3 py-1 rounded-md text-xs font-medium transition-colors ${
                active ? "glass-chip-active" : "glass-chip"
              }`}
            >
              {locale === "ar" ? c.labelAr : c.labelEn}
              {c.delayed && <span className="ms-1 text-xs text-amber-500">•</span>}
            </button>
          );
        })}
      </div>

      {screenerMode === "script" ? (
        <ScriptScreenerPanel
          candidates={scriptCandidates}
          timeframe={taTimeframe}
          onTimeframeChange={setTaTimeframe}
          onOpenSymbol={(sym) => {
            setPrefillSymbol(sym);
            router.push(`/chart?symbol=${encodeURIComponent(sym)}`);
          }}
        />
      ) : (
      <>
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
        <span className="text-xs font-mono text-muted ms-auto shrink-0">{data.length}</span>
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
              className={`whitespace-nowrap px-2.5 py-0.5 rounded-md text-xs font-medium transition-colors ${
                sector === opt.key ? "glass-chip-active" : "glass-chip"
              }`}
            >
              {locale === "ar" ? opt.ar : opt.en}
            </button>
          ))}
          {(minVolStr !== "0" || filter !== "all" || sector !== "all" || queryText.trim() !== "") && (
            <button
              type="button"
              onClick={clearAllFilters}
              className="ms-auto whitespace-nowrap px-2 py-0.5 rounded border border-border bg-surface text-xs text-accent hover:bg-accent/10"
            >
              {tx("مسح الفلاتر", "Clear Filters")}
            </button>
          )}
        </div>
      )}

      <div className="flex-1 flex overflow-hidden">
        <aside className="hidden md:flex w-64 border-e border-border glass-panel shrink-0 flex-col p-3 pb-20 overflow-y-auto">
          <div className="space-y-4">
            {isCrypto && (
              <div>
                <h3 className="text-xs font-semibold text-muted mb-2">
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
                        className={`w-full py-1.5 px-2.5 rounded-md text-start text-xs transition-colors ${
                          active
                            ? "glass-chip-active font-medium"
                            : "border border-transparent text-muted hover:text-text hover:bg-white/[0.045]"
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
              <h3 className="text-xs font-semibold text-muted mb-2">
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
                      className={`w-full py-1.5 px-2.5 rounded-md text-start text-xs transition-colors ${
                        active
                          ? "glass-chip-active font-medium"
                          : "border border-transparent text-muted hover:text-text hover:bg-white/[0.045]"
                      }`}
                    >
                      {locale === "ar" ? f.labelAr : f.labelEn}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <h3 className="text-xs font-semibold text-muted mb-2">
                {tx("الترتيب", "Sort")}
              </h3>
              <div className="space-y-1">
                {SORT_OPTIONS.map((f) => {
                  const active = sort === f.value;
                  return (
                    <button
                      key={f.value}
                      onClick={() => toggleSort(f.value)}
                      className={`w-full py-1.5 px-2.5 rounded-md text-start text-xs transition-colors ${
                        active
                          ? "glass-chip-active font-medium"
                          : "border border-transparent text-muted hover:text-text hover:bg-white/[0.045]"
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

          <div className="mt-4 p-2.5 rounded-lg glass-surface text-xs text-muted space-y-2">
            <div>
              <p className="mb-1">{tx("النتائج", "Results")}</p>
              <p className="font-medium text-text font-mono">{data.length}</p>
            </div>
            {(minVolStr !== "0" || filter !== "all" || sector !== "all" || queryText.trim() !== "") && (
              <button
                type="button"
                onClick={clearAllFilters}
                className="w-full py-1 px-2 rounded border border-border bg-surface-2 text-xs text-accent hover:bg-accent/10"
              >
                {tx("مسح الفلاتر", "Clear Filters")}
              </button>
            )}
            <div className="pt-2 border-t border-border/60 space-y-1.5">
              <div className="font-semibold text-xs text-text">{tx("إعدادات الفرز المحفوظة", "Saved Presets")}</div>
              <div className="flex gap-1">
                <input
                  type="text"
                  value={presetName}
                  onChange={(e) => setPresetName(e.target.value)}
                  placeholder={tx("اسم الفلتر…", "Preset name…")}
                  className="flex-1 min-w-0 rounded border border-border bg-surface-2 px-1.5 py-0.5 text-xs text-text outline-none"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!presetName.trim()) return;
                    const entry = {
                      id: `sp-${Date.now()}`,
                      name: presetName.trim(),
                      minVol: minVolStr,
                      filter,
                      sort,
                      order,
                      sector,
                    };
                    const next = [entry, ...savedPresets].slice(0, 12);
                    setSavedPresets(next);
                    setPresetName("");
                    try {
                      localStorage.setItem("mersadx:screener-presets", JSON.stringify(next));
                    } catch {
                      // ignore
                    }
                  }}
                  className="px-2 py-0.5 rounded bg-accent text-white text-xs"
                >
                  {tx("حفظ", "Save")}
                </button>
              </div>
              {savedPresets.map((p) => (
                <div key={p.id} className="flex items-center justify-between gap-1 px-1.5 py-0.5 rounded bg-surface-2">
                  <button
                    type="button"
                    onClick={() => {
                      setMinVolStr(p.minVol);
                      setFilter(p.filter);
                      setSort(p.sort);
                      setOrder(p.order);
                      setSector(p.sector);
                      syncUrl({ minVol: p.minVol, filter: p.filter, sort: p.sort, order: p.order, sector: p.sector });
                    }}
                    className="truncate text-text hover:text-accent text-start flex-1"
                  >
                    {p.name}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const next = savedPresets.filter((x) => x.id !== p.id);
                      setSavedPresets(next);
                      try {
                        localStorage.setItem("mersadx:screener-presets", JSON.stringify(next));
                      } catch {
                        // ignore
                      }
                    }}
                    className="text-muted hover:text-down"
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          </div>
        </aside>

        <main className="flex-1 min-w-0 overflow-hidden flex flex-col">
          <div className="overflow-y-auto p-3 pb-20 flex-1">
            <div className="rounded-lg glass-surface overflow-x-auto">
            <table className="w-full text-start border-collapse tabular-nums">
              <thead className="border-b border-border/70 text-xs text-muted bg-surface/90 sticky top-0 z-10">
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
                  <th
                    className="p-2 font-normal text-end cursor-pointer hover:text-text hidden sm:table-cell"
                    onClick={() => toggleSort("rsi")}
                  >
                    {tx("RSI(14)", "RSI(14)")}{sort === "rsi" ? (order === "asc" ? " ▲" : " ▼") : ""}
                  </th>
                  <th className="p-2 font-normal text-center hidden lg:table-cell">
                    {tx("اتجاه EMA", "EMA 20/50/200")}
                  </th>
                  <th className="p-2 font-normal text-center hidden xl:table-cell">
                    MACD
                  </th>
                  <th
                    className="p-2 font-normal text-center cursor-pointer hover:text-text hidden md:table-cell whitespace-nowrap"
                    onClick={() => toggleSort("rating")}
                  >
                    <div className="inline-flex items-center gap-1 justify-center">
                      <span>{tx("التقييم", "Rating")}{sort === "rating" ? (order === "asc" ? " ▲" : " ▼") : ""}</span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setRatingHelpOpen((v) => !v);
                        }}
                        className="text-muted hover:text-accent p-0.5"
                        aria-label={tx("شرح أوزان التقييم", "Explain rating weights")}
                        title={tx(
                          "محرك 4 ركائز: الاتجاه 35% · الزخم 30% · الحجم والسيولة 20% (يعاد توزيعه تلقائياً للفوركس والمؤشرات) · التقلب 15%",
                          "4-Pillar Engine: Trend 35% · Momentum 30% · Volume & Flow 20% (auto re-weighted if 0 volume) · Volatility 15%"
                        )}
                      >
                        <HelpCircle className="w-3 h-3" />
                      </button>
                    </div>
                  </th>
                  <th
                    className="p-2 font-normal text-end cursor-pointer hover:text-text hidden md:table-cell whitespace-nowrap"
                    onClick={() => toggleSort("score")}
                  >
                    {tx("النقاط", "Score")}{sort === "score" ? (order === "asc" ? " ▲" : " ▼") : ""}
                  </th>
                  <th
                    className="p-2 font-normal text-end cursor-pointer hover:text-text hidden xl:table-cell whitespace-nowrap"
                    onClick={() => toggleSort("rvol")}
                  >
                    RVOL{sort === "rvol" ? (order === "asc" ? " ▲" : " ▼") : ""}
                  </th>
                  <th className="p-2 font-normal text-center hidden xl:table-cell whitespace-nowrap">
                    ST/VWAP
                  </th>
                  <th className="p-2 font-normal text-end hidden xl:table-cell">
                    ATR%
                  </th>
                  <th className="p-2 font-normal text-end hidden 2xl:table-cell">
                    Stoch%K
                  </th>
                  <th className="p-2 font-normal text-end hidden 2xl:table-cell">
                    ADX
                  </th>
                  <th className="p-2 font-normal text-center hidden 2xl:table-cell">
                    BB Sqz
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
                  const ta = taMap[`${t.symbol}:${taTimeframe}`];
                  const inWl = watchlistSymbols.has(t.symbol);
                  return (
                    <tr key={t.symbol} className="group border-s-2 border-s-transparent hover:border-s-accent hover:bg-white/[0.04] transition-colors">
                      <td className="p-2 text-text">
                        <div className="flex items-center gap-2 min-w-0">
                          <AssetIcon symbol={t.symbol} size={24} />
                          <div className="flex flex-col min-w-0">
                            <span className="font-mono font-semibold text-xs sm:text-sm truncate">
                              {t.symbol}
                            </span>
                            <span className="text-xs text-muted truncate max-w-[140px]">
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
                      <td
                        dir="ltr"
                        className={`p-2 font-mono text-end text-xs hidden sm:table-cell ${
                          ta?.rsi14 !== null && ta?.rsi14 !== undefined
                            ? ta.rsi14 <= 30
                              ? "text-up font-semibold"
                              : ta.rsi14 >= 70
                                ? "text-down font-semibold"
                                : "text-text"
                            : "text-muted"
                        }`}
                      >
                        {ta?.rsi14 !== null && ta?.rsi14 !== undefined ? ta.rsi14.toFixed(1) : "--"}
                      </td>
                      <td className="p-2 text-center hidden lg:table-cell">
                        {ta ? (
                          <span
                            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-xs font-medium border whitespace-nowrap ${
                              ta.emaTrend === "bullish"
                                ? "bg-up/15 text-up border-up/30"
                                : ta.emaTrend === "bearish"
                                  ? "bg-down/15 text-down border-down/30"
                                  : "bg-surface-2 text-muted border-border"
                            }`}
                          >
                            {ta.emaTrend === "bullish"
                              ? tx("صاعد", "Bull")
                              : ta.emaTrend === "bearish"
                                ? tx("هابط", "Bear")
                                : tx("متداخل", "Mixed")}
                            {ta.goldenCross && (
                              <span title={tx("تقاطع ذهبي", "Golden Cross")}>★</span>
                            )}
                          </span>
                        ) : (
                          <span className="text-xs text-muted">--</span>
                        )}
                      </td>
                      <td className="p-2 text-center hidden xl:table-cell text-xs font-mono">
                        {ta ? (
                          <span
                            className={
                              ta.macdCross === "bull"
                                ? "text-up font-semibold"
                                : ta.macdCross === "bear"
                                  ? "text-down font-semibold"
                                  : "text-muted"
                            }
                          >
                            {ta.macdCross === "bull"
                              ? tx("إيجابي", "Bull")
                              : ta.macdCross === "bear"
                                ? tx("سلبي", "Bear")
                                : "—"}
                          </span>
                        ) : (
                          <span className="text-muted">--</span>
                        )}
                      </td>
                      <td className="p-2 text-center hidden md:table-cell whitespace-nowrap">
                        {ta ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              const rect = e.currentTarget.getBoundingClientRect();
                              const popW = 300;
                              const popH = 310;
                              const vw = typeof window !== "undefined" ? window.innerWidth : 1280;
                              const vh = typeof window !== "undefined" ? window.innerHeight : 720;
                              const left = Math.max(8, Math.min(vw - popW - 8, rect.left + rect.width / 2 - popW / 2));
                              const top =
                                rect.bottom + popH + 10 > vh
                                  ? Math.max(8, rect.top - popH - 6)
                                  : Math.min(vh - popH - 8, rect.bottom + 6);
                              setPopoverState({ symbol: t.symbol, ta, left, top });
                            }}
                            className={`inline-block px-2 py-0.5 rounded border text-xs font-semibold whitespace-nowrap cursor-pointer hover:brightness-110 transition-all ${ratingBadgeClass(ta.rating)}`}
                            title={tx("اضغط لعرض تفصيل الركائز الأربع", "Click for 4-pillar breakdown")}
                          >
                            {formatRatingLabel(ta.rating, tx)}
                          </button>
                        ) : (
                          <span className="text-xs text-muted">--</span>
                        )}
                      </td>
                      <td
                        dir="ltr"
                        className={`p-2 font-mono text-end text-xs font-semibold tabular-nums hidden md:table-cell whitespace-nowrap ${
                          ta
                            ? ta.score >= 20
                              ? "text-up"
                              : ta.score <= -20
                                ? "text-down"
                                : "text-muted"
                            : "text-muted"
                        }`}
                      >
                        {ta ? `${ta.score > 0 ? "+" : ""}${ta.score}` : "--"}
                      </td>
                      <td
                        dir="ltr"
                        className={`p-2 font-mono text-end text-xs tabular-nums hidden xl:table-cell whitespace-nowrap ${
                          ta?.rvol !== null && ta?.rvol !== undefined && ta.rvol >= 2
                            ? "text-amber-400 font-semibold"
                            : "text-muted"
                        }`}
                      >
                        {ta?.rvol !== null && ta?.rvol !== undefined ? `${ta.rvol.toFixed(1)}x` : "N/A"}
                      </td>
                      <td className="p-2 text-center hidden xl:table-cell text-[11px] font-mono whitespace-nowrap">
                        {ta ? (
                          <div className="inline-flex items-center gap-1">
                            <span
                              className={`px-1 py-0.5 rounded border ${
                                ta.superTrendDir === "bull"
                                  ? "border-up/35 bg-up/15 text-up"
                                  : ta.superTrendDir === "bear"
                                    ? "border-down/35 bg-down/15 text-down"
                                    : "border-border bg-surface-2 text-muted"
                              }`}
                            >
                              {ta.superTrendDir === "bull" ? "ST▲" : ta.superTrendDir === "bear" ? "ST▼" : "ST—"}
                            </span>
                            <span
                              className={`px-1 py-0.5 rounded border ${
                                ta.aboveVwap === true
                                  ? "border-up/35 bg-up/15 text-up"
                                  : ta.aboveVwap === false
                                    ? "border-down/35 bg-down/15 text-down"
                                    : "border-border bg-surface-2 text-muted"
                              }`}
                            >
                              {ta.aboveVwap === true ? "VW▲" : ta.aboveVwap === false ? "VW▼" : "VW—"}
                            </span>
                          </div>
                        ) : (
                          <span className="text-muted">--</span>
                        )}
                      </td>
                      <td dir="ltr" className="p-2 font-mono text-end text-xs text-muted hidden xl:table-cell">
                        {ta?.atrPct !== null && ta?.atrPct !== undefined ? `${ta.atrPct.toFixed(2)}%` : "--"}
                      </td>
                      <td dir="ltr" className="p-2 font-mono text-end text-xs text-muted hidden 2xl:table-cell">
                        {ta?.stochK !== null && ta?.stochK !== undefined ? ta.stochK.toFixed(0) : "--"}
                      </td>
                      <td dir="ltr" className="p-2 font-mono text-end text-xs text-muted hidden 2xl:table-cell">
                        {ta?.adx14 !== null && ta?.adx14 !== undefined ? ta.adx14.toFixed(0) : "--"}
                      </td>
                      <td className="p-2 text-center hidden 2xl:table-cell text-xs">
                        {ta?.bbSqueeze ? (
                          <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-400 border border-amber-500/30 font-mono">SQZ</span>
                        ) : (
                          <span className="text-muted">—</span>
                        )}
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
                      <td className="p-2 text-xs text-muted hidden lg:table-cell whitespace-nowrap">
                        {secOpt ? (
                          <span className="inline-block px-1.5 py-0.5 rounded bg-surface-2 border border-border text-xs whitespace-nowrap">
                            {locale === "ar" ? secOpt.ar : secOpt.en}
                          </span>
                        ) : (
                          <span>—</span>
                        )}
                      </td>
                      <td className="p-2">
                        <div className="flex gap-1">
                          <button
                            className="flex-1 py-1 px-2 rounded-md glass-chip text-xs hover:text-text transition-colors"
                            onClick={() => router.push(`/market/${encodeURIComponent(t.symbol)}`)}
                          >
                            {tx("عرض", "View")}
                          </button>
                          <button
                            type="button"
                            className={`w-8 py-1 rounded-md text-xs flex items-center justify-center transition-colors ${
                              inWl ? "glass-badge-bull" : "glass-chip"
                            }`}
                            onClick={() => {
                              if (!inWl) {
                                addToWatchlist(t.symbol);
                                toast.add({
                                  title: tx(`تمت إضافة ${t.symbol} للمراقبة`, `Added ${t.symbol} to Watchlist`),
                                  type: "success",
                                });
                              }
                            }}
                            title={inWl ? tx("في المراقبة", "In Watchlist") : tx("إضافة للمراقبة", "+ Watchlist")}
                            aria-label={inWl ? tx("في المراقبة", "In Watchlist") : tx("إضافة للمراقبة", "+ Watchlist")}
                          >
                            {inWl ? <Check className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                          </button>
                          <button
                            className="w-8 py-1 rounded-md glass-chip text-xs flex items-center justify-center transition-colors"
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
                      <td className="p-2 hidden sm:table-cell"><div className="h-4 w-10 rounded mx-skeleton ms-auto" /></td>
                      <td className="p-2 hidden lg:table-cell"><div className="h-4 w-14 rounded mx-skeleton mx-auto" /></td>
                      <td className="p-2 hidden xl:table-cell"><div className="h-4 w-12 rounded mx-skeleton mx-auto" /></td>
                      <td className="p-2 hidden md:table-cell"><div className="h-4 w-16 rounded mx-skeleton mx-auto" /></td>
                      <td className="p-2 hidden xl:table-cell"><div className="h-4 w-10 rounded mx-skeleton ms-auto" /></td>
                      <td className="p-2 hidden md:table-cell"><div className="h-3 w-20 rounded mx-skeleton mx-auto" /></td>
                      <td className="p-2 hidden sm:table-cell"><div className="h-4 w-16 rounded mx-skeleton ms-auto" /></td>
                      <td className="p-2 hidden lg:table-cell"><div className="h-4 w-14 rounded mx-skeleton" /></td>
                      <td className="p-2"><div className="h-6 w-20 rounded mx-skeleton" /></td>
                    </tr>
                  ))}
                {data.length === 0 && !(isCrypto ? isLoading : quotesQuery.isLoading) && (
                  <tr>
                    <td colSpan={12} className="py-8 text-center text-xs text-muted">
                      {!isCrypto && quotesQuery.isError
                        ? tx("تعذر تحميل الأسعار المتأخرة من الخادم.", "Failed to load delayed market quotes.")
                        : tx("لا توجد نتائج", "No results")}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
            </div>
          </div>
          <div className="px-3 py-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] text-xs text-muted border-t border-border glass-bar flex flex-wrap items-center justify-between gap-2 shrink-0">
            <span>
              {isCrypto
                ? tx("بيانات مباشرة من Binance Vision لأزواج USDT · للأغراض التعليمية فقط.", "Live Binance Vision USDT spot data · For information & learning only.")
                : tx("بيانات الأسواق العالمية من Yahoo Finance (متأخرة) · للأغراض التعليمية فقط.", "Global market quotes from Yahoo Finance (delayed) · For information & learning only.")}
            </span>
            <div className="flex items-center gap-2">
              {data.length > PAGE_SIZE && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={page <= 0}
                    onClick={() => setPage((p) => Math.max(0, p - 1))}
                    className="px-3 py-1 rounded-md border border-border/90 bg-surface-2 text-text font-medium hover:border-accent hover:bg-surface-3 disabled:opacity-55 disabled:text-muted transition-colors"
                  >
                    {tx("السابق", "Prev")}
                  </button>
                  <span className="font-mono tabular-nums text-text font-semibold px-1">
                    {page + 1}/{Math.ceil(data.length / PAGE_SIZE)}
                  </span>
                  <button
                    type="button"
                    disabled={(page + 1) * PAGE_SIZE >= data.length}
                    onClick={() => setPage((p) => p + 1)}
                    className="px-3 py-1 rounded-md border border-border/90 bg-surface-2 text-text font-medium hover:border-accent hover:bg-surface-3 disabled:opacity-55 disabled:text-muted transition-colors"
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
      </>
      )}
      {ratingHelpOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <>
            <div
              className="fixed inset-0 z-[88] bg-transparent"
              onClick={() => setRatingHelpOpen(false)}
            />
            <div className="fixed top-24 left-1/2 -translate-x-1/2 z-[90] w-80 max-w-[calc(100vw-1.5rem)] rounded-xl glass-floating p-3 text-xs space-y-2">
              <div className="flex items-center justify-between border-b border-border/70 pb-1.5">
                <span className="font-semibold text-text">
                  {tx("محرك التقييم المؤسسي (4 ركائز)", "Institutional 4-Pillar Engine")}
                </span>
                <button
                  type="button"
                  onClick={() => setRatingHelpOpen(false)}
                  className="text-muted hover:text-text"
                  aria-label={tx("إغلاق", "Close")}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <ul className="space-y-1 text-muted">
                <li><strong className="text-text">35%</strong> {tx("الاتجاه والهيكل: EMA 20/50/200، SuperTrend، VWAP، ADX/DI", "Trend & Structure: EMA 20/50/200, SuperTrend, VWAP, ADX/DI")}</li>
                <li><strong className="text-text">30%</strong> {tx("الزخم ومنع التشبع: MACD، RSI، Stoch/StochRSI، MFI", "Momentum & Exhaustion: MACD, RSI, Stoch/StochRSI, MFI")}</li>
                <li><strong className="text-text">20%</strong> {tx("الحجم والسيولة: RVOL، OBV، CMF (يعاد توزيع الوزن للفوركس/المؤشرات)", "Volume & Flow: RVOL, OBV, CMF (auto re-weighted if zero volume)")}</li>
                <li><strong className="text-text">15%</strong> {tx("التقلب والانفجار: BB/Keltner Squeeze، Donchian، كبح ADX < 18", "Volatility & Regime: BB/KC Squeeze, Donchian, ADX < 18 chop dampener")}</li>
              </ul>
            </div>
          </>,
          document.body
        )}

      {popoverState &&
        typeof document !== "undefined" &&
        createPortal(
          <>
            <div
              className="fixed inset-0 z-[88] bg-transparent"
              onClick={() => setPopoverState(null)}
            />
            <div
              data-testid="screener-rating-popover"
              style={{ left: popoverState.left, top: popoverState.top }}
              className="fixed z-[90] w-[300px] max-w-[calc(100vw-1rem)] rounded-xl glass-floating p-3 text-xs space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2 border-b border-border/70 pb-1.5">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="font-mono font-bold text-text truncate">{popoverState.symbol}</span>
                  <span className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold whitespace-nowrap ${regimeBadgeClass(popoverState.ta.regime)}`}>
                    {formatRegimeLabel(popoverState.ta.regime, tx)}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <span dir="ltr" className={`font-mono font-bold tabular-nums ${popoverState.ta.score >= 20 ? "text-up" : popoverState.ta.score <= -20 ? "text-down" : "text-muted"}`}>
                    {popoverState.ta.score > 0 ? "+" : ""}{popoverState.ta.score} / 100
                  </span>
                  <button
                    type="button"
                    onClick={() => setPopoverState(null)}
                    className="text-muted hover:text-text"
                    aria-label={tx("إغلاق", "Close")}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                {(
                  [
                    [tx("الاتجاه والهيكل", "Trend & Structure"), popoverState.ta.pillars.trend],
                    [tx("الزخم والإنهاك", "Momentum & Exhaustion"), popoverState.ta.pillars.momentum],
                    [tx("الحجم والسيولة", "Volume & Flow"), popoverState.ta.pillars.volume],
                    [tx("التقلب والنظام", "Volatility & Regime"), popoverState.ta.pillars.volatility],
                  ] as const
                ).map(([label, p]) => {
                  const pct = p.available ? Math.round(((p.score + 100) / 200) * 100) : 50;
                  const barColor = !p.available
                    ? "bg-border"
                    : p.score >= 20
                      ? "bg-up"
                      : p.score <= -20
                        ? "bg-down"
                        : "bg-amber-400";
                  return (
                    <div key={p.id} className="space-y-0.5">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-text font-medium truncate">
                          {label}{" "}
                          <span className="text-muted font-mono">
                            ({p.available ? `${Math.round(p.activeWeight * 100)}%` : tx("غير متاح", "N/A")})
                          </span>
                        </span>
                        <span dir="ltr" className="font-mono tabular-nums text-muted">
                          {p.available ? `${p.score > 0 ? "+" : ""}${p.score}` : "—"}
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-surface-2 overflow-hidden">
                        <div className={`h-full rounded-full ${barColor}`} style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>

              {popoverState.ta.conflicts.length > 0 && (
                <div className="rounded-lg bg-amber-500/10 border border-amber-500/30 px-2 py-1 text-[10px] text-amber-700 dark:text-amber-300">
                  {popoverState.ta.conflicts[0]}
                </div>
              )}

              <div className="flex flex-wrap gap-1 pt-1 border-t border-border/60">
                {popoverState.ta.indicatorBadges.map((b) => (
                  <span
                    key={b.id}
                    className={`px-1.5 py-0.5 rounded border text-[10px] font-mono ${
                      b.state === "bull"
                        ? "border-up/35 bg-up/15 text-up"
                        : b.state === "bear"
                          ? "border-down/35 bg-down/15 text-down"
                          : "border-border bg-surface-2 text-muted"
                    }`}
                  >
                    {b.label}{b.value ? ` ${b.value}` : ""}
                  </span>
                ))}
              </div>
            </div>
          </>,
          document.body
        )}
      <MobileNav />
    </div>
  );
}
