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
  type ScreenerTAResult,
  type ScreenerTimeframe,
} from "@/lib/screener-ta";
import {
  compareNullableNumbers,
  fetchScreenerEngineHealth,
  fetchScreenerIntelligence,
  fetchSymbolIntelligence,
  fetchTelegramHistory,
  formatExchangeChip,
  formatFundingRatePct,
  formatNullablePercent,
  formatRankPct,
  formatRatio,
  formatSignedAtr,
  formatSignedLog,
  formatZScore,
  getArchetypeLabel,
  getFeatureLabel,
  getIgnitionBadge,
  isExcludedNonCryptoPerp,
  isFiniteNumber,
  isQuantFilterValue,
  mapAssetClassToMarket,
  matchesQuantFilter,
  postAdminScreenerReset,
  type ScreenerCoinIntelligence,
} from "@/lib/screener-intelligence";
import { launchQuantAIChatHandoff } from "@/lib/ai-chat/quant-handoff";
import { EngineHealthStrip } from "@/components/screener/EngineHealthStrip";
import {
  RESET_EPOCH_STORAGE_KEY,
  SignalTransitionFeed,
  TRANSITION_FEED_STORAGE_KEY,
} from "@/components/screener/SignalTransitionFeed";
import { ScreenerRowDrawer } from "@/components/screener/ScreenerRowDrawer";
import {
  BuildingBadge,
  QuantScoreCell,
  RegimePill,
  SignalDirectionProb,
  TransitionBadge,
} from "@/components/screener/QuantScoreCell";
import { AssetIcon } from "@/components/ui/AssetIcon";
import {
  ASSET_CLASSES,
  SECTOR_OPTIONS,
  SECTOR_SYMBOLS,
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
  X,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  AlertTriangle,
  Sparkles,
} from "lucide-react";

const SCREENER_TIMEFRAMES: ScreenerTimeframe[] = ["15m", "1h", "4h", "1d"];

export type ViewPreset = "overview" | "derivatives" | "quant" | "flow";

const VIEW_PRESETS: Array<{
  id: ViewPreset;
  labelAr: string;
  labelEn: string;
  cryptoOnly: boolean;
}> = [
  { id: "overview", labelAr: "نظرة عامة", labelEn: "Overview", cryptoOnly: false },
  {
    id: "derivatives",
    labelAr: "المشتقات ونسب L/S",
    labelEn: "Derivatives & L/S",
    cryptoOnly: true,
  },
  {
    id: "quant",
    labelAr: "إشارات ما قبل الحركة",
    labelEn: "Quant Signals",
    cryptoOnly: false,
  },
  {
    id: "flow",
    labelAr: "تدفق السبوت والمشتقات",
    labelEn: "Spot vs. Perp Flow",
    cryptoOnly: true,
  },
];

const DYNAMIC_PILL_FILTERS: Array<{
  value: string;
  labelAr: string;
  labelEn: string;
  cryptoOnly?: boolean;
}> = [
  {
    value: "top-longs",
    labelAr: "▲ أفضل شراء (قاع ← صعود)",
    labelEn: "▲ Top Longs (Dip → Pump)",
  },
  {
    value: "top-shorts",
    labelAr: "▼ أفضل بيع (قمة ← هبوط)",
    labelEn: "▼ Top Shorts (Rip → Dump)",
  },
  {
    value: "igniting",
    labelAr: "⚡ شرارة فورية",
    labelEn: "⚡ Igniting Now",
  },
  {
    value: "actionable",
    labelAr: "إشارات قابلة للتنفيذ",
    labelEn: "Actionable (EV LCB > 0)",
  },
  {
    value: "building",
    labelAr: "تشكّل قبل الحركة",
    labelEn: "Pre-Move Building",
  },
  {
    value: "new-or-flipped",
    labelAr: "دخول جديد / انقلاب",
    labelEn: "New / Flipped",
  },
  { value: "regime-coil", labelAr: "ضغط تقلب (Coil)", labelEn: "Coil" },
  { value: "regime-trend", labelAr: "اتجاه (Trend)", labelEn: "Trend" },
  {
    value: "regime-squeeze_stress",
    labelAr: "ضغط تصفية (Squeeze Stress)",
    labelEn: "Squeeze Stress",
  },
  { value: "regime-chop", labelAr: "تذبذب (Chop)", labelEn: "Chop" },
  {
    value: "whale-gt-retail",
    labelAr: "تباين الحيتان > التجزئة",
    labelEn: "Whales > Retail",
    cryptoOnly: true,
  },
  {
    value: "negative-funding",
    labelAr: "تمويل سالب",
    labelEn: "Negative Funding",
    cryptoOnly: true,
  },
  {
    value: "full-ls",
    labelAr: "بيانات L/S كاملة",
    labelEn: "Full L/S Data",
    cryptoOnly: true,
  },
];

const VOL_FILTERS = [
  { labelAr: "لا شيء", labelEn: "None", value: "0" },
  { labelAr: "$1M+", labelEn: "$1M+", value: "1000000" },
  { labelAr: "$10M+", labelEn: "$10M+", value: "10000000" },
  { labelAr: "$100M+", labelEn: "$100M+", value: "100000000" },
];

// Adaptive Quant sidebar filter list for Crypto Quant mode (ZERO legacy static Strong Buy / Sell)
const CRYPTO_QUANT_FILTER_OPTIONS = [
  { labelAr: "الكل", labelEn: "All", value: "all" },
  { labelAr: "▲ أفضل شراء (قاع ← صعود)", labelEn: "▲ Top Longs (Dip → Pump)", value: "top-longs" },
  { labelAr: "▼ أفضل بيع (قمة ← هبوط)", labelEn: "▼ Top Shorts (Rip → Dump)", value: "top-shorts" },
  { labelAr: "⚡ شرارة فورية", labelEn: "⚡ Igniting Now", value: "igniting" },
  { labelAr: "إشارات قابلة للتنفيذ", labelEn: "Actionable (EV LCB > 0)", value: "actionable" },
  { labelAr: "تشكّل قبل الحركة", labelEn: "Pre-Move Building", value: "building" },
  { labelAr: "دخول جديد / انقلاب", labelEn: "New / Flipped", value: "new-or-flipped" },
  { labelAr: "ضغط تقلب (Coil)", labelEn: "Coil", value: "regime-coil" },
  { labelAr: "اتجاه (Trend)", labelEn: "Trend", value: "regime-trend" },
  { labelAr: "ضغط تصفية (Squeeze Stress)", labelEn: "Squeeze Stress", value: "regime-squeeze_stress" },
  { labelAr: "تذبذب (Chop)", labelEn: "Chop", value: "regime-chop" },
  { labelAr: "تباين الحيتان > التجزئة", labelEn: "Whales > Retail", value: "whale-gt-retail" },
  { labelAr: "تمويل سالب", labelEn: "Negative Funding", value: "negative-funding" },
  { labelAr: "بيانات L/S كاملة", labelEn: "Full L/S Data", value: "full-ls" },
];

const FILTER_OPTIONS = [
  { labelAr: "الكل", labelEn: "All", value: "all" },
  { labelAr: "إشارات قابلة للتنفيذ", labelEn: "Actionable (EV LCB > 0)", value: "actionable" },
  { labelAr: "تشكّل قبل الحركة", labelEn: "Pre-Move Building", value: "building" },
  { labelAr: "دخول جديد / انقلاب", labelEn: "New / Flipped", value: "new-or-flipped" },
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
  { labelAr: "قريب من القمة", labelEn: "Near High", value: "near-high" },
  { labelAr: "قريب من القاع", labelEn: "Near Low", value: "near-low" },
];

type SortKey =
  | "change"
  | "volume"
  | "price"
  | "symbol"
  | "rsi"
  | "rating"
  | "score"
  | "rvol"
  | "setup_rank"
  | "expected_value_atr"
  | "ev_lcb"
  | "win_prob_active"
  | "expected_mfe_atr"
  | "effective_neighbors"
  | "funding_rate"
  | "funding_annualized_pct"
  | "basis_pct"
  | "open_interest_usd"
  | "oi_to_mcap_pct"
  | "oi_change_1h_pct"
  | "oi_change_4h_pct"
  | "oi_change_24h_pct"
  | "global_ls_ratio"
  | "top_accounts_ls_ratio"
  | "top_positions_ls_ratio"
  | "whale_retail_divergence"
  | "taker_buy_sell_ratio"
  | "spot_volume_24h_usd"
  | "perp_volume_24h_usd"
  | "spot_perp_vol_ratio";

const SORT_OPTIONS: { labelAr: string; labelEn: string; value: SortKey }[] = [
  { labelAr: "ترتيب الإعداد #", labelEn: "Setup Rank #", value: "setup_rank" },
  { labelAr: "القيمة المتوقعة EV", labelEn: "EV (ATR)", value: "expected_value_atr" },
  { labelAr: "الحد الأدنى EV LCB", labelEn: "EV LCB", value: "ev_lcb" },
  { labelAr: "احتمال النجاح", labelEn: "Win Prob", value: "win_prob_active" },
  { labelAr: "التغيير", labelEn: "Change", value: "change" },
  { labelAr: "الفائدة المفتوحة OI", labelEn: "Open Interest", value: "open_interest_usd" },
  { labelAr: "تغير OI 4س", labelEn: "OI Δ 4h", value: "oi_change_4h_pct" },
  { labelAr: "التمويل", labelEn: "Funding Rate", value: "funding_rate" },
  { labelAr: "تباين الحيتان", labelEn: "Whale–Retail Div", value: "whale_retail_divergence" },
  { labelAr: "الحجم النسبي RVOL", labelEn: "RVOL", value: "rvol" },
  { labelAr: "الحجم", labelEn: "Volume", value: "volume" },
  { labelAr: "السعر", labelEn: "Price", value: "price" },
  { labelAr: "الرمز", labelEn: "Symbol", value: "symbol" },
];

const VALID_SORT_KEYS: SortKey[] = [
  "change",
  "volume",
  "price",
  "symbol",
  "rsi",
  "rating",
  "score",
  "rvol",
  "setup_rank",
  "expected_value_atr",
  "ev_lcb",
  "win_prob_active",
  "expected_mfe_atr",
  "effective_neighbors",
  "funding_rate",
  "funding_annualized_pct",
  "basis_pct",
  "open_interest_usd",
  "oi_to_mcap_pct",
  "oi_change_1h_pct",
  "oi_change_4h_pct",
  "oi_change_24h_pct",
  "global_ls_ratio",
  "top_accounts_ls_ratio",
  "top_positions_ls_ratio",
  "whale_retail_divergence",
  "taker_buy_sell_ratio",
  "spot_volume_24h_usd",
  "perp_volume_24h_usd",
  "spot_perp_vol_ratio",
];

function parseInitialSort(): { sort: SortKey; order: "asc" | "desc" } {
  if (typeof window === "undefined") return { sort: "ev_lcb", order: "desc" };
  const sp = new URLSearchParams(window.location.search);
  const rawSort = sp.get("sort") || "ev_lcb";
  const rawOrder = sp.get("order");
  if (rawSort.includes("_") && !VALID_SORT_KEYS.includes(rawSort as SortKey)) {
    const parts = rawSort.split("_");
    const maybeOrder = parts[parts.length - 1];
    if (maybeOrder === "asc" || maybeOrder === "desc") {
      const k = parts.slice(0, -1).join("_");
      return {
        sort: (VALID_SORT_KEYS.includes(k as SortKey) ? k : "ev_lcb") as SortKey,
        order: maybeOrder,
      };
    }
  }
  return {
    sort: (VALID_SORT_KEYS.includes(rawSort as SortKey) ? rawSort : "ev_lcb") as SortKey,
    order: rawOrder === "asc" ? "asc" : "desc",
  };
}

function readSearchParam(key: string, def: string): string {
  if (typeof window === "undefined") return def;
  return new URLSearchParams(window.location.search).get(key) || def;
}

const VALID_VIEW_PRESETS: ViewPreset[] = ["overview", "derivatives", "quant", "flow"];

function parseInitialPreset(): ViewPreset {
  const raw = readSearchParam("preset", "overview").toLowerCase();
  return VALID_VIEW_PRESETS.includes(raw as ViewPreset) ? (raw as ViewPreset) : "overview";
}

interface UnifiedRow {
  symbol: string;
  lastPrice: number;
  priceChange: number;
  priceChangePercent: number;
  highPrice: number | null;
  lowPrice: number | null;
  volume: number;
  quoteVolume: number;
  intel: ScreenerCoinIntelligence | null;
}

function getNumericSortValue(
  row: UnifiedRow,
  key: SortKey,
  ta: ScreenerTAResult | undefined
): number | null {
  const intel = row.intel;
  const deriv = intel?.derivatives ?? null;
  const quant = intel?.quant ?? null;

  switch (key) {
    case "change":
      return isFiniteNumber(row.priceChangePercent) ? row.priceChangePercent : null;
    case "volume":
      return isFiniteNumber(row.quoteVolume) ? row.quoteVolume : null;
    case "price":
      return isFiniteNumber(row.lastPrice) ? row.lastPrice : null;
    case "rsi":
      return isFiniteNumber(ta?.rsi14) ? ta!.rsi14 : null;
    case "rating":
    case "score":
      return isFiniteNumber(ta?.score) ? ta!.score : null;
    case "rvol":
      return isFiniteNumber(ta?.rvol) ? ta!.rvol : null;
    case "setup_rank":
      return isFiniteNumber(intel?.setup_ranking?.setup_rank)
        ? intel!.setup_ranking!.setup_rank
        : isFiniteNumber(intel?.signal_state?.setup_rank)
          ? intel!.signal_state!.setup_rank!
          : null;
    case "expected_value_atr":
      return isFiniteNumber(quant?.expected_value_atr) ? quant!.expected_value_atr : null;
    case "ev_lcb":
      return isFiniteNumber(quant?.ev_lcb) ? quant!.ev_lcb : null;
    case "win_prob_active":
      return isFiniteNumber(quant?.win_prob_active) ? quant!.win_prob_active : null;
    case "expected_mfe_atr":
      return isFiniteNumber(quant?.expected_mfe_atr) ? quant!.expected_mfe_atr : null;
    case "effective_neighbors":
      return isFiniteNumber(quant?.effective_neighbors) ? quant!.effective_neighbors : null;
    case "funding_rate":
      return deriv?.funding_rate ?? null;
    case "funding_annualized_pct":
      return deriv?.funding_annualized_pct ?? null;
    case "basis_pct":
      return deriv?.basis_pct ?? null;
    case "open_interest_usd":
      return deriv?.open_interest_usd ?? null;
    case "oi_to_mcap_pct":
      return deriv?.oi_to_mcap_pct ?? null;
    case "oi_change_1h_pct":
      return deriv?.oi_change_1h_pct ?? null;
    case "oi_change_4h_pct":
      return deriv?.oi_change_4h_pct ?? null;
    case "oi_change_24h_pct":
      return deriv?.oi_change_24h_pct ?? null;
    case "global_ls_ratio":
      return deriv?.global_ls_ratio ?? null;
    case "top_accounts_ls_ratio":
      return deriv?.top_accounts_ls_ratio ?? null;
    case "top_positions_ls_ratio":
      return deriv?.top_positions_ls_ratio ?? null;
    case "whale_retail_divergence":
      return deriv?.whale_retail_divergence ?? null;
    case "taker_buy_sell_ratio":
      return deriv?.taker_buy_sell_ratio ?? null;
    case "spot_volume_24h_usd":
      return deriv?.spot_volume_24h_usd ?? null;
    case "perp_volume_24h_usd":
      return deriv?.perp_volume_24h_usd ?? null;
    case "spot_perp_vol_ratio":
      return deriv?.spot_perp_vol_ratio ?? null;
    default:
      return null;
  }
}

function getPresetColSpan(preset: ViewPreset, isCrypto: boolean): number {
  switch (preset) {
    case "derivatives":
      return 15;
    case "quant":
      return 10;
    case "flow":
      return 10;
    case "overview":
    default:
      return isCrypto ? 10 : 8;
  }
}

function fmtUsdOrDash(v: number | null | undefined): string {
  if (!isFiniteNumber(v)) return "—";
  return formatCompactUsd(v);
}

function signedPctClass(v: number | null | undefined): string {
  if (!isFiniteNumber(v)) return "text-muted";
  return v > 0 ? "text-up" : v < 0 ? "text-down" : "text-muted";
}

function ratioBiasClass(v: number | null | undefined): string {
  if (!isFiniteNumber(v)) return "text-muted";
  return v > 1 ? "text-up" : v < 1 ? "text-down" : "text-text";
}

export default function ScreenerPage() {
  const router = useRouter();
  const pathname = usePathname();
  const { tickers, isLoading } = useBinanceTickers();
  const { profile, setPrefillSymbol, setAlertsModalOpen, watchlist, addToWatchlist, removeFromWatchlist } = useChartStore();
  const isAdmin = profile?.role === "admin";
  const [resetModalOpen, setResetModalOpen] = React.useState(false);
  const [resetSubmitting, setResetSubmitting] = React.useState(false);
  const { locale, tx } = useLocale();
  const toast = useToast();

  const initialSort = React.useMemo(() => parseInitialSort(), []);
  const [activeClass, setActiveClass] = React.useState<AssetClass>("crypto");
  const [viewPreset, setViewPreset] = React.useState<ViewPreset>(() => parseInitialPreset());
  const [screenerMode, setScreenerMode] = React.useState<"ta" | "script">(() =>
    readSearchParam("mode", "ta") === "script" ? "script" : "ta"
  );
  const [taTimeframe, setTaTimeframe] = React.useState<ScreenerTimeframe>("1h");
  const [taMap, setTaMap] = React.useState<Record<string, ScreenerTAResult>>({});
  const taCacheRef = React.useRef<Record<string, { lastBarTime: number; result: ScreenerTAResult }>>({});
  const [scanningTa, setScanningTa] = React.useState(false);
  const [scanTrigger, setScanTrigger] = React.useState(0);
  const [expandedSymbol, setExpandedSymbol] = React.useState<string | null>(null);
  const [driverPopover, setDriverPopover] = React.useState<{
    intel: ScreenerCoinIntelligence;
    left: number;
    top: number;
  } | null>(null);

  React.useEffect(() => {
    if (!driverPopover) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDriverPopover(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [driverPopover]);

  const [minVolStr, setMinVolStr] = React.useState(() => readSearchParam("minVol", "0"));
  const [sort, setSort] = React.useState<SortKey>(initialSort.sort);
  const [order, setOrder] = React.useState<"asc" | "desc">(initialSort.order);
  const [filter, setFilter] = React.useState(() => readSearchParam("filter", "all"));
  const [sector, setSector] = React.useState<SectorKey>(
    () => readSearchParam("sector", "all") as SectorKey
  );
  const [queryText, setQueryText] = React.useState("");
  const [lastUpdatedAt, setLastUpdatedAt] = React.useState<number>(Date.now());
  const [secsAgo, setSecsAgo] = React.useState(0);
  const [page, setPage] = React.useState(0);
  const PAGE_SIZE = 25;
  const [savedPresets, setSavedPresets] = React.useState<
    Array<{
      id: string;
      name: string;
      minVol: string;
      filter: string;
      sort: SortKey;
      order: "asc" | "desc";
      sector: SectorKey;
    }>
  >([]);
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

  const [extraIntelMap, setExtraIntelMap] = React.useState<Map<string, ScreenerCoinIntelligence>>(
    () => new Map()
  );
  const [analyzingCount, setAnalyzingCount] = React.useState(0);
  // symbolKey -> nextRetryEpochMs (Infinity after successful Tier-2 fetch, Date.now()+60_000 after failure/timeout/bulk_only)
  const studiedAttemptedRef = React.useRef<Map<string, number>>(new Map());
  const studiedInFlightRef = React.useRef<Set<string>>(new Set());
  const [autoStudyRetryTick, setAutoStudyRetryTick] = React.useState(0);
  const autoStudyRetryTimerRef = React.useRef<number | null>(null);

  const watchlistSymbols = React.useMemo(
    () => new Set(watchlist.map((w) => w.symbol.toUpperCase())),
    [watchlist]
  );

  const watchlistExtraSymbols = React.useMemo(() => {
    if (activeClass !== "crypto") return [];
    return watchlist
      .map((w) => w.symbol.trim().toUpperCase())
      .filter((s) => s && !s.startsWith("---") && !s.startsWith("===") && !isExcludedNonCryptoPerp(s))
      .slice(0, 30);
  }, [watchlist, activeClass]);

  const handleToggleWatchlist = React.useCallback(
    (sym: string) => {
      const upper = sym.toUpperCase();
      if (watchlistSymbols.has(upper)) {
        removeFromWatchlist(sym);
        toast.add({
          title: tx(
            `تمت إزالة ${upper} من المراقبة`,
            `Removed ${upper} from Watchlist`
          ),
          type: "info",
        });
      } else {
        addToWatchlist(sym);
        toast.add({
          title: tx(
            `تمت إضافة ${upper} للمراقبة`,
            `Added ${upper} to Watchlist`
          ),
          type: "success",
        });
      }
    },
    [watchlistSymbols, removeFromWatchlist, addToWatchlist, toast, tx]
  );

  const handleDetailLoaded = React.useCallback((coin: ScreenerCoinIntelligence) => {
    const key = coin.symbol.toUpperCase();
    setExtraIntelMap((prev) => {
      const next = new Map(prev);
      next.set(key, coin);
      return next;
    });
  }, []);

  React.useEffect(() => {
    setPage(0);
  }, [activeClass, minVolStr, filter, sector, queryText, sort, order, viewPreset]);

  const isCrypto = activeClass === "crypto";
  const marketParam = mapAssetClassToMarket(activeClass);

  // Reset per-timeframe on-demand cache attempts when switching market or timeframe
  React.useEffect(() => {
    studiedAttemptedRef.current.clear();
    studiedInFlightRef.current.clear();
    if (autoStudyRetryTimerRef.current !== null) {
      window.clearTimeout(autoStudyRetryTimerRef.current);
      autoStudyRetryTimerRef.current = null;
    }
    setExtraIntelMap(new Map());
  }, [marketParam, taTimeframe]);

  React.useEffect(() => {
    return () => {
      if (autoStudyRetryTimerRef.current !== null) {
        window.clearTimeout(autoStudyRetryTimerRef.current);
        autoStudyRetryTimerRef.current = null;
      }
    };
  }, []);

  // Auto-hide crypto-only presets when switching to non-crypto markets
  React.useEffect(() => {
    if (!isCrypto && (viewPreset === "derivatives" || viewPreset === "flow")) {
      setViewPreset("overview");
    }
  }, [isCrypto, viewPreset]);

  const quotesQuery = useQuery({
    queryKey: ["screener-quotes", activeClass],
    queryFn: () => fetchMarketQuotes(activeClass as Exclude<AssetClass, "crypto">),
    enabled: !isCrypto,
    refetchInterval: 60000,
    retry: 1,
  });

  const extraSymbolsKey = watchlistExtraSymbols.join(",");
  const intelQuery = useQuery({
    queryKey: ["screener-intelligence", marketParam, taTimeframe, extraSymbolsKey],
    queryFn: async ({ signal }) => {
      const controller = new AbortController();
      const onParentAbort = () => controller.abort();
      if (signal.aborted) {
        controller.abort();
      } else {
        signal.addEventListener("abort", onParentAbort, { once: true });
      }
      const timeoutId = window.setTimeout(() => controller.abort(), 60_000);
      try {
        return await fetchScreenerIntelligence({
          timeframe: taTimeframe,
          limit: 500,
          market: marketParam,
          extraSymbols: watchlistExtraSymbols.length > 0 ? watchlistExtraSymbols : undefined,
          signal: controller.signal,
        });
      } finally {
        window.clearTimeout(timeoutId);
        signal.removeEventListener("abort", onParentAbort);
      }
    },
    placeholderData: (prev, prevQuery) => {
      const prevKey = prevQuery?.queryKey;
      if (prevKey && prevKey[1] === marketParam && prevKey[2] === taTimeframe) {
        return prev;
      }
      return undefined;
    },
    refetchInterval: 45000,
    refetchOnReconnect: true,
    staleTime: 25000,
    retry: 2,
  });

  const healthQuery = useQuery({
    queryKey: ["screener-engine-health", marketParam, taTimeframe],
    queryFn: ({ signal }) =>
      fetchScreenerEngineHealth(taTimeframe, marketParam, signal),
    refetchInterval: 60000,
    staleTime: 30000,
    retry: 1,
  });

  const telegramHistoryQuery = useQuery({
    queryKey: ["screener-telegram-history"],
    queryFn: ({ signal }) => fetchTelegramHistory(50, signal),
    refetchInterval: 45000,
    staleTime: 25000,
    retry: 0,
  });

  const intelBySymbol = React.useMemo(() => {
    const tierRank = (c: ScreenerCoinIntelligence | undefined): number => {
      const t = c?.derivatives?.positioning_tier;
      if (t === "full") return 3;
      if (t === "partial_ls") return 2;
      return 1;
    };
    const map = new Map<string, ScreenerCoinIntelligence>();
    for (const coin of intelQuery.data?.coins ?? []) {
      const sym = coin.symbol.toUpperCase();
      if (isCrypto && isExcludedNonCryptoPerp(sym)) continue;
      map.set(sym, coin);
    }
    for (const [sym, coin] of extraIntelMap.entries()) {
      if (isCrypto && isExcludedNonCryptoPerp(sym)) continue;
      const existing = map.get(sym);
      // Prefer richer Tier-2 positioning if a background poll upgraded partial_ls -> full
      if (!existing || tierRank(coin) >= tierRank(existing)) {
        map.set(sym, coin);
      }
    }
    return map;
  }, [intelQuery.data, extraIntelMap, isCrypto]);

  const activeHealth = healthQuery.data ?? intelQuery.data?.engine_health ?? null;
  const isIntelFallback = intelQuery.isError && !intelQuery.data;

  React.useEffect(() => {
    if (intelQuery.dataUpdatedAt > 0) setLastUpdatedAt(intelQuery.dataUpdatedAt);
    else if (isCrypto && tickers.length > 0) setLastUpdatedAt(Date.now());
    else if (!isCrypto && quotesQuery.dataUpdatedAt > 0) setLastUpdatedAt(quotesQuery.dataUpdatedAt);
  }, [intelQuery.dataUpdatedAt, isCrypto, tickers.length, quotesQuery.dataUpdatedAt]);

  React.useEffect(() => {
    const id = setInterval(() => {
      setSecsAgo(Math.max(0, Math.floor((Date.now() - lastUpdatedAt) / 1000)));
    }, 1000);
    return () => clearInterval(id);
  }, [lastUpdatedAt]);

  const minVol = Number(minVolStr || "0");

  const syncUrl = React.useCallback(
    (
      updates: Partial<{
        preset: ViewPreset;
        minVol: string;
        sort: SortKey;
        order: "asc" | "desc";
        filter: string;
        sector: SectorKey;
      }>
    ) => {
      const params = new URLSearchParams(window.location.search);
      if (updates.preset !== undefined) params.set("preset", updates.preset);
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
      preset?: string;
      filter?: string;
      sort?: string;
      order?: "asc" | "desc";
      minVol?: string | number;
      sector?: string;
      mode?: "ta" | "script";
    }) => {
      if (!detail || typeof detail !== "object") return;
      const urlUpdates: Partial<{
        preset: ViewPreset;
        minVol: string;
        sort: SortKey;
        order: "asc" | "desc";
        filter: string;
        sector: SectorKey;
      }> = {};
      if (
        typeof detail.preset === "string" &&
        VALID_VIEW_PRESETS.includes(detail.preset as ViewPreset)
      ) {
        const nextPreset = detail.preset as ViewPreset;
        setViewPreset(nextPreset);
        urlUpdates.preset = nextPreset;
      }
      if (
        typeof detail.filter === "string" &&
        (FILTER_OPTIONS.some((o) => o.value === detail.filter) ||
          DYNAMIC_PILL_FILTERS.some((o) => o.value === detail.filter))
      ) {
        setFilter(detail.filter);
        urlUpdates.filter = detail.filter;
      }
      if (
        typeof detail.sort === "string" &&
        VALID_SORT_KEYS.includes(detail.sort as SortKey)
      ) {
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
      if (
        typeof detail.sector === "string" &&
        SECTOR_OPTIONS.some((o) => o.key === detail.sector)
      ) {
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
      const detail = (
        ev as CustomEvent<{
          preset?: string;
          filter?: string;
          sort?: string;
          order?: "asc" | "desc";
          minVol?: string | number;
          sector?: string;
          mode?: "ta" | "script";
        }>
      ).detail;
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
    setSort("ev_lcb");
    setOrder("desc");
    setQueryText("");
    syncUrl({ minVol: "0", filter: "all", sector: "all", sort: "ev_lcb", order: "desc" });
  };

  const toggleSort = (key: SortKey) => {
    const nextOrder =
      sort === key
        ? order === "desc"
          ? "asc"
          : "desc"
        : key === "setup_rank"
          ? "asc"
          : "desc";
    setSort(key);
    setOrder(nextOrder);
    syncUrl({ sort: key, order: nextOrder });
  };

  const applyFilterSelection = React.useCallback(
    (nextFilter: string) => {
      setFilter(nextFilter);
      setPage(0);
      if (nextFilter === "top-longs" || nextFilter === "top-shorts") {
        setSort("setup_rank");
        setOrder("asc");
        syncUrl({ filter: nextFilter, sort: "setup_rank", order: "asc" });
      } else {
        syncUrl({ filter: nextFilter });
      }
    },
    [syncUrl]
  );

  // Merge live ticker/quote rows with live Slice G1 quant intelligence rows (never fabricating derivatives)
  const mergedRows = React.useMemo<UnifiedRow[]>(() => {
    const seen = new Set<string>();
    const out: UnifiedRow[] = [];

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

    for (const r of sourceRows) {
      const sym = r.symbol.toUpperCase();
      if (isCrypto && isExcludedNonCryptoPerp(sym)) continue;
      seen.add(sym);
      const intel = intelBySymbol.get(sym) ?? null;
      out.push({
        symbol: sym,
        lastPrice: r.lastPrice,
        priceChange: r.priceChange,
        priceChangePercent: r.priceChangePercent,
        highPrice: r.highPrice ?? null,
        lowPrice: r.lowPrice ?? null,
        volume: r.volume,
        quoteVolume: r.quoteVolume,
        intel,
      });
    }

    // Include intel-only coins if present (e.g. when live WS tickers haven't populated yet)
    for (const coin of intelQuery.data?.coins ?? []) {
      const sym = coin.symbol.toUpperCase();
      if (isCrypto && isExcludedNonCryptoPerp(sym)) continue;
      if (seen.has(sym)) continue;
      seen.add(sym);
      out.push({
        symbol: sym,
        lastPrice: coin.price ?? 0,
        priceChange: 0,
        priceChangePercent: coin.price_change_pct ?? 0,
        highPrice: null,
        lowPrice: null,
        volume: coin.derivatives?.perp_volume_24h_usd ?? 0,
        quoteVolume:
          coin.derivatives?.perp_volume_24h_usd ??
          coin.derivatives?.spot_volume_24h_usd ??
          0,
        intel: coin,
      });
    }

    return out;
  }, [isCrypto, tickers, quotesQuery.data, intelBySymbol, intelQuery.data]);

  const data = React.useMemo(() => {
    let list = mergedRows.filter((t) =>
      isCrypto && minVol > 0 ? t.quoteVolume >= minVol : true
    );

    if (isCrypto && sector !== "all") {
      list = list.filter((t) => SECTOR_SYMBOLS[sector].has(t.symbol.replace(/USDT$/, "")));
    }

    if (queryText.trim()) {
      const q = queryText.trim().toLowerCase();
      list = list.filter((t) => t.symbol.toLowerCase().includes(q));
    }

    // Dynamic Phase G quant & positioning filters (zero arbitrary cutoffs)
    if (isQuantFilterValue(filter)) {
      list = list.filter((t) => matchesQuantFilter(t.intel, filter));
    } else if (filter === "gainers") {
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
        const spanPct =
          t.lastPrice > 0 ? (((t.highPrice ?? 0) - (t.lowPrice ?? 0)) / t.lastPrice) * 100 : 0;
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
      const va = getNumericSortValue(a, sort, taMap[`${a.symbol}:${taTimeframe}`]);
      const vb = getNumericSortValue(b, sort, taMap[`${b.symbol}:${taTimeframe}`]);
      const cmp = compareNullableNumbers(va, vb, order);
      if (cmp !== 0) return cmp;
      if (sort === "setup_rank") {
        const sa =
          a.intel?.setup_ranking?.setup_score ?? a.intel?.signal_state?.setup_score ?? null;
        const sb =
          b.intel?.setup_ranking?.setup_score ?? b.intel?.signal_state?.setup_score ?? null;
        const scmp = compareNullableNumbers(sa, sb, "desc");
        if (scmp !== 0) return scmp;
      }
      return a.symbol.localeCompare(b.symbol);
    });
    return list;
  }, [mergedRows, isCrypto, minVol, sector, queryText, sort, order, filter, taMap, taTimeframe]);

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
    const pool = data.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
    return pool.map((r) => r.symbol).join(",");
  }, [data, page]);

  // Auto-study uncached symbols (<= 10 narrowed rows) AND instant auto-Tier-2 for bulk_only crypto rows (<= 5 visible rows)
  // Debounced 350ms, deduplicated per symbol:timeframe, max 3 concurrent.
  const autoStudyCandidateKey = React.useMemo(() => {
    const isNarrowed = queryText.trim().length > 0 || filter !== "all" || sector !== "all";
    if (!isNarrowed || data.length === 0 || screenerMode !== "ta") return "";
    const candidates: string[] = [];
    if (data.length <= 10) {
      for (const r of data) {
        const sym = r.symbol.toUpperCase();
        if (!intelBySymbol.has(sym)) candidates.push(sym);
      }
    }
    if (isCrypto && data.length <= 5) {
      for (const r of data) {
        const sym = r.symbol.toUpperCase();
        const existing = intelBySymbol.get(sym);
        if (existing && existing.derivatives?.positioning_tier === "bulk_only") {
          candidates.push(sym);
        }
      }
    }
    return Array.from(new Set(candidates)).slice(0, 5).join(",");
  }, [data, queryText, filter, sector, screenerMode, intelBySymbol, isCrypto]);

  React.useEffect(() => {
    if (!autoStudyCandidateKey) return;
    const nowMs = Date.now();
    const targets = autoStudyCandidateKey
      .split(",")
      .filter((sym) => {
        if (!sym) return false;
        const key = `${marketParam}:${taTimeframe}:${sym}`;
        if (studiedInFlightRef.current.has(key)) return false;
        const retryAt = studiedAttemptedRef.current.get(key);
        return retryAt === undefined || nowMs >= retryAt;
      });
    if (targets.length === 0) return;

    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      const RETRY_DELAY_MS = 60_000;
      const scheduleRetryTick = () => {
        if (autoStudyRetryTimerRef.current !== null) return;
        autoStudyRetryTimerRef.current = window.setTimeout(() => {
          autoStudyRetryTimerRef.current = null;
          setAutoStudyRetryTick((t) => t + 1);
        }, RETRY_DELAY_MS);
      };
      for (const sym of targets) {
        studiedInFlightRef.current.add(`${marketParam}:${taTimeframe}:${sym}`);
      }
      setAnalyzingCount((c) => c + targets.length);
      const MAX_CONCURRENT = 3;
      let nextIdx = 0;
      const runWorker = async () => {
        while (!cancelled && nextIdx < targets.length) {
          const sym = targets[nextIdx++];
          const key = `${marketParam}:${taTimeframe}:${sym}`;
          try {
            const res = await fetchSymbolIntelligence(sym, taTimeframe, marketParam);
            if (!cancelled && res.coin) {
              handleDetailLoaded(res.coin);
              const tier = res.coin.derivatives?.positioning_tier;
              if (tier === "full" || tier === "partial_ls" || !isCrypto) {
                studiedAttemptedRef.current.set(key, Number.POSITIVE_INFINITY);
              } else {
                // Retry bulk_only lookups cleanly after 60s instead of locking out forever
                studiedAttemptedRef.current.set(key, Date.now() + RETRY_DELAY_MS);
                scheduleRetryTick();
              }
            } else if (!cancelled) {
              studiedAttemptedRef.current.set(key, Date.now() + RETRY_DELAY_MS);
              scheduleRetryTick();
            }
          } catch {
            // Do not permanently dedupe failed/timed-out requests; retry cleanly after 60s
            studiedAttemptedRef.current.set(key, Date.now() + RETRY_DELAY_MS);
            if (!cancelled) scheduleRetryTick();
          } finally {
            studiedInFlightRef.current.delete(key);
            if (!cancelled) {
              setAnalyzingCount((c) => Math.max(0, c - 1));
            }
          }
        }
      };
      const workerCount = Math.min(MAX_CONCURRENT, targets.length);
      void Promise.allSettled(Array.from({ length: workerCount }, () => runWorker()));
    }, 350);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [autoStudyCandidateKey, autoStudyRetryTick, marketParam, taTimeframe, isCrypto, handleDetailLoaded]);

  React.useEffect(() => {
    if (!visibleSymbolsKey || screenerMode !== "ta") return;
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
  }, [visibleSymbolsKey, taTimeframe, scanTrigger, screenerMode]);

  const exportCsv = React.useCallback(() => {
    const headers = [
      "Symbol",
      "Price",
      "Change%",
      "Direction",
      "Actionable",
      "Transition",
      "SetupRank",
      "SetupScore",
      "IgnitionStatus",
      "ConfluenceTier",
      "SetupArchetype",
      "EV_ATR",
      "EV_LCB",
      "WinProbActive",
      "Regime",
      "OpenInterestUSD",
      "OI_Change_4h%",
      "FundingRate",
      "FundingAnn%",
      "Basis%",
      "GlobalLS",
      "TopAccountsLS",
      "TopPositionsLS",
      "WhaleRetailDiv",
      "TakerBS",
      "SpotVol24h",
      "PerpVol24h",
      "SpotPerpRatio",
      "RVOL",
      "Source",
    ];
    const rows = data.map((t) => {
      const ta = taMap[`${t.symbol}:${taTimeframe}`];
      const d = t.intel?.derivatives;
      const q = t.intel?.quant;
      const s = t.intel?.signal_state;
      return [
        t.symbol,
        t.lastPrice,
        t.priceChangePercent.toFixed(2),
        s?.direction ?? "",
        s?.is_actionable ?? "",
        s?.transition ?? "",
        t.intel?.setup_ranking?.setup_rank ?? s?.setup_rank ?? "",
        t.intel?.setup_ranking?.setup_score ?? s?.setup_score ?? "",
        t.intel?.setup_ranking?.ignition_status ?? s?.ignition_status ?? "",
        t.intel?.setup_ranking?.confluence_tier ?? s?.confluence_tier ?? "",
        t.intel?.setup_ranking?.setup_archetype ?? s?.setup_archetype ?? "",
        q ? q.expected_value_atr.toFixed(4) : "",
        q ? q.ev_lcb.toFixed(4) : "",
        q ? q.win_prob_active.toFixed(4) : "",
        s?.dominant_regime ?? "",
        d?.open_interest_usd ?? "",
        d?.oi_change_4h_pct ?? "",
        d?.funding_rate ?? "",
        d?.funding_annualized_pct ?? "",
        d?.basis_pct ?? "",
        d?.global_ls_ratio ?? "",
        d?.top_accounts_ls_ratio ?? "",
        d?.top_positions_ls_ratio ?? "",
        d?.whale_retail_divergence ?? "",
        d?.taker_buy_sell_ratio ?? "",
        d?.spot_volume_24h_usd ?? "",
        d?.perp_volume_24h_usd ?? "",
        d?.spot_perp_vol_ratio ?? "",
        ta?.rvol !== null && ta?.rvol !== undefined ? ta.rvol.toFixed(2) : "",
        d?.exchange_source ?? "",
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

  const handleInspectDrivers = React.useCallback(
    (e: React.MouseEvent<HTMLButtonElement>, intel: ScreenerCoinIntelligence) => {
      const rect = e.currentTarget.getBoundingClientRect();
      const popW = 320;
      const popH = 260;
      const vw = typeof window !== "undefined" ? window.innerWidth : 1280;
      const vh = typeof window !== "undefined" ? window.innerHeight : 720;
      const left = Math.max(8, Math.min(vw - popW - 8, rect.left + rect.width / 2 - popW / 2));
      const top =
        rect.bottom + popH + 10 > vh
          ? Math.max(8, rect.top - popH - 6)
          : Math.min(vh - popH - 8, rect.bottom + 6);
      setDriverPopover({ intel, left, top });
    },
    []
  );

  const renderSortArrow = (key: SortKey) =>
    sort === key ? (order === "asc" ? " ▲" : " ▼") : "";

  const availablePresets = React.useMemo(
    () => VIEW_PRESETS.filter((p) => (isCrypto ? true : !p.cryptoOnly)),
    [isCrypto]
  );

  const availableDynamicPills = React.useMemo(
    () => DYNAMIC_PILL_FILTERS.filter((p) => (isCrypto ? true : !p.cryptoOnly)),
    [isCrypto]
  );

  const colSpan = getPresetColSpan(viewPreset, isCrypto);
  const pageRows = data.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  const isInitialLoading =
    data.length === 0 &&
    (intelQuery.isLoading || (isCrypto ? isLoading : quotesQuery.isLoading));

  const openChart = (symbol: string) => {
    setPrefillSymbol(symbol);
    router.push(`/chart?symbol=${encodeURIComponent(symbol)}&interval=${encodeURIComponent(taTimeframe)}`);
  };

  const handleAnalyzeWithAI = React.useCallback(
    (symbol: string, coin: ScreenerCoinIntelligence | null) => {
      void launchQuantAIChatHandoff({
        symbol,
        timeframe: taTimeframe,
        market: marketParam,
        initialCoin: coin,
        locale,
        navigate: (url) => router.push(url),
        setPrefillSymbol,
      });
    },
    [taTimeframe, marketParam, locale, router, setPrefillSymbol]
  );

  const handleSelectTransitionSymbol = React.useCallback((symbol: string) => {
    setScreenerMode("ta");
    setExpandedSymbol(symbol.toUpperCase());
  }, []);

  return (
    <div className="flex h-dvh flex-col overflow-x-clip bg-bg text-text">
      <AlertsModal />
      <MarketingNav activePath="/screener" />

      {/* Top header toolbar */}
      <div className="border-b border-border bg-surface px-4 py-2 flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <Activity className="w-4 h-4 text-accent shrink-0" />
          <h1 className="font-bold text-text text-sm truncate">
            {tx("الماسح الكمي والفرص", "Quant Screener")}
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
              <span>{tx("كمي / فني", "Quant")}</span>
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
            {tx(`مباشر · حُدّث منذ ${secsAgo} ث`, `Live · Updated ${secsAgo}s ago`)}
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
          {analyzingCount > 0 && (
            <span
              data-testid="auto-study-indicator"
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border border-accent/40 bg-accent/10 text-accent text-[11px] font-medium whitespace-nowrap"
            >
              <RefreshCw className="w-3 h-3 animate-spin" />
              <span>{tx("جاري التحليل...", "Analyzing...")}</span>
            </span>
          )}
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
              void intelQuery.refetch();
              void healthQuery.refetch();
              void telegramHistoryQuery.refetch();
            }}
            disabled={scanningTa || intelQuery.isFetching}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-border bg-surface-2 text-xs text-accent hover:border-accent disabled:opacity-50"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${
                scanningTa || intelQuery.isFetching ? "animate-spin" : ""
              }`}
            />
            <span>
              {scanningTa || intelQuery.isFetching
                ? tx("جاري التحديث…", "Scanning…")
                : tx("تحديث", "Refresh")}
            </span>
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

      {/* Live Engine Edge & Learned IC Weights Transparency Strip */}
      <EngineHealthStrip
        health={activeHealth}
        summaryExchangeSource={intelQuery.data?.market_summary?.exchange_source}
        universeTotal={
          intelQuery.data?.market_summary?.universe_total ?? activeHealth?.universe_total
        }
        universeStudied={
          intelQuery.data?.market_summary?.universe_studied ?? activeHealth?.universe_studied
        }
        fullLsStudied={
          intelQuery.data?.market_summary?.full_ls_studied ?? activeHealth?.full_ls_studied
        }
        lsStudied={
          intelQuery.data?.market_summary?.ls_studied ?? activeHealth?.ls_studied
        }
        fastTrackedCount={
          intelQuery.data?.market_summary?.fast_tracked_count ?? activeHealth?.fast_tracked_count
        }
        isLoading={healthQuery.isLoading || intelQuery.isLoading}
        isFallback={isIntelFallback}
        bgScanner={telegramHistoryQuery.data?.bg_scanner ?? null}
        adminSlot={
          isAdmin ? (
            <button
              type="button"
              data-testid="admin-reset-screener-btn"
              onClick={() => setResetModalOpen(true)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300 text-xs font-medium hover:bg-rose-500/20 transition-colors whitespace-nowrap shrink-0"
            >
              <AlertTriangle className="w-3 h-3" />
              <span>{tx("إعادة ضبط الإشارات و IC", "Reset Signals & IC")}</span>
            </button>
          ) : null
        }
      />

      {/* Live Signal State-Transition Feed */}
      <SignalTransitionFeed
        coins={intelQuery.data?.coins ?? []}
        timeframe={taTimeframe}
        telegramHistory={telegramHistoryQuery.data ?? null}
        onSelectSymbol={handleSelectTransitionSymbol}
        onAnalyzeWithAI={(sym, coin) => handleAnalyzeWithAI(sym, coin)}
      />

      {/* Market class tabs */}
      <div className="flex gap-1 px-3 py-2 overflow-x-auto no-scrollbar border-b border-border bg-surface shrink-0">
        {ASSET_CLASSES.map((c) => {
          const active = activeClass === c.value;
          return (
            <button
              key={c.value}
              type="button"
              data-testid={`market-tab-${c.value}`}
              onClick={() => {
                setActiveClass(c.value);
                setExpandedSymbol(null);
                if (c.value !== "crypto") {
                  setMinVolStr("0");
                  setSector("all");
                  if (
                    filter === "high-liquidity" ||
                    filter === "whale-gt-retail" ||
                    filter === "negative-funding" ||
                    filter === "full-ls"
                  ) {
                    setFilter("all");
                  }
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
          intelBySymbol={intelBySymbol}
          activeFilter={filter}
          onFilterChange={(nextFilter) => {
            setFilter(nextFilter);
            syncUrl({ filter: nextFilter });
          }}
          availableFilters={availableDynamicPills}
          onInspectDrivers={handleInspectDrivers}
          onAnalyzeWithAI={handleAnalyzeWithAI}
        />
      ) : (
        <>
          {/* Fallback notice banner when G1 endpoint is temporarily unreachable */}
          {isIntelFallback && (
            <div
              data-testid="screener-fallback-banner"
              className="flex items-center gap-2 px-3 py-1.5 bg-amber-500/10 border-b border-amber-500/30 text-amber-700 dark:text-amber-300 text-xs shrink-0"
            >
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>
                {tx(
                  "محرك الذكاء الكمي والمشتقات غير متاح مؤقتاً — عرض الصفوف الفنية المباشرة فقط دون أي بيانات مشتقات مصطنعة.",
                  "Quant intelligence & derivatives endpoint temporarily unavailable — showing live TA rows only with — for missing derivatives fields."
                )}
              </span>
            </div>
          )}

          {/* Mobile quick filters */}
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
                applyFilterSelection(e.target.value);
              }}
              aria-label={tx("التصفية", "Filter")}
              className="rounded border border-border bg-surface px-2 py-1 text-xs text-text outline-none"
            >
              {(isCrypto ? CRYPTO_QUANT_FILTER_OPTIONS : FILTER_OPTIONS).map((f) => (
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
            <div className="px-3 py-1.5 border-b border-border bg-surface-2/50 shrink-0">
              <div className="flex items-center gap-1 px-1 overflow-x-auto no-scrollbar">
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
              {(minVolStr !== "0" ||
                filter !== "all" ||
                sector !== "all" ||
                queryText.trim() !== "") && (
                <button
                  type="button"
                  onClick={clearAllFilters}
                  className="ms-auto whitespace-nowrap px-2 py-0.5 rounded border border-border bg-surface text-xs text-accent hover:bg-accent/10"
                >
                  {tx("مسح الفلاتر", "Clear Filters")}
                </button>
              )}
              </div>
            </div>
          )}

          <div className="flex-1 flex overflow-hidden">
            {/* Desktop Sidebar */}
            <aside className="hidden md:flex w-60 border-e border-border glass-panel shrink-0 flex-col p-3 pb-20 overflow-y-auto">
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
                            type="button"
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
                    {(isCrypto ? CRYPTO_QUANT_FILTER_OPTIONS : FILTER_OPTIONS).map((f) => {
                      const active = filter === f.value;
                      return (
                        <button
                          key={f.value}
                          type="button"
                          data-testid={`sidebar-filter-${f.value}`}
                          onClick={() => {
                            applyFilterSelection(f.value);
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
                          type="button"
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
                  <p className="font-medium text-text font-mono tabular-nums">{data.length}</p>
                </div>
                {(minVolStr !== "0" ||
                  filter !== "all" ||
                  sector !== "all" ||
                  queryText.trim() !== "") && (
                  <button
                    type="button"
                    onClick={clearAllFilters}
                    className="w-full py-1 px-2 rounded border border-border bg-surface-2 text-xs text-accent hover:bg-accent/10"
                  >
                    {tx("مسح الفلاتر", "Clear Filters")}
                  </button>
                )}
                <div className="pt-2 border-t border-border/60 space-y-1.5">
                  <div className="font-semibold text-xs text-text">
                    {tx("إعدادات الفرز المحفوظة", "Saved Presets")}
                  </div>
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
                          localStorage.setItem(
                            "mersadx:screener-presets",
                            JSON.stringify(next)
                          );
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
                    <div
                      key={p.id}
                      className="flex items-center justify-between gap-1 px-1.5 py-0.5 rounded bg-surface-2"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setMinVolStr(p.minVol);
                          setFilter(p.filter);
                          setSort(p.sort);
                          setOrder(p.order);
                          setSector(p.sector);
                          syncUrl({
                            minVol: p.minVol,
                            filter: p.filter,
                            sort: p.sort,
                            order: p.order,
                            sector: p.sector,
                          });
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
                            localStorage.setItem(
                              "mersadx:screener-presets",
                              JSON.stringify(next)
                            );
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
              {/* 4 View Presets + Dynamic Sign-Based Filter Pills */}
              <div className="border-b border-border bg-surface px-3 py-2 space-y-2 shrink-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div
                    role="tablist"
                    aria-label={tx("أوضاع العرض", "View presets")}
                    className="flex flex-wrap items-center gap-1"
                  >
                    {availablePresets.map((p) => {
                      const active = viewPreset === p.id;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          data-testid={`preset-tab-${p.id}`}
                          onClick={() => {
                            setViewPreset(p.id);
                            syncUrl({ preset: p.id });
                          }}
                          className={`px-3 py-1 rounded-md text-xs font-medium border transition-colors whitespace-nowrap ${
                            active
                              ? "bg-accent text-white border-accent font-semibold"
                              : "bg-surface-2 text-muted border-border hover:text-text hover:border-accent/50"
                          }`}
                        >
                          {locale === "ar" ? p.labelAr : p.labelEn}
                        </button>
                      );
                    })}
                  </div>

                  {intelQuery.data?.market_summary && (
                    <div className="flex items-center gap-2 text-[11px] text-muted">
                      <span>
                        {tx("إشارات قابلة للتنفيذ:", "Actionable:")}{" "}
                        <span
                          dir="ltr"
                          data-testid="summary-actionable-ratio"
                          className="inline-block font-mono tabular-nums"
                        >
                          <strong className="text-emerald-700 dark:text-emerald-400">
                            {intelQuery.data.market_summary.actionable_count}
                          </strong>
                          {" / "}
                          {intelQuery.data.market_summary.coin_count}
                        </span>
                      </span>
                    </div>
                  )}
                </div>

                {/* Dynamic Quant & Positioning Filter Pills */}
                <div className="flex flex-wrap items-center gap-1.5 pb-0.5">
                  <button
                    type="button"
                    data-testid="filter-pill-all"
                    onClick={() => {
                      applyFilterSelection("all");
                    }}
                    className={`whitespace-nowrap px-2.5 py-0.5 rounded-full border text-[11px] font-medium transition-colors ${
                      filter === "all"
                        ? "bg-accent/15 text-accent border-accent font-semibold"
                        : "bg-surface-2 text-muted border-border hover:text-text"
                    }`}
                  >
                    {tx("الكل", "All")}
                  </button>
                  {availableDynamicPills.map((pill) => {
                    const active = filter === pill.value;
                    return (
                      <button
                        key={pill.value}
                        type="button"
                        data-testid={`filter-pill-${pill.value}`}
                        aria-pressed={active}
                        onClick={() => {
                          const next = active ? "all" : pill.value;
                          applyFilterSelection(next);
                        }}
                        className={`whitespace-nowrap px-2.5 py-0.5 rounded-full border text-[11px] font-medium transition-colors ${
                          active
                            ? "bg-accent/15 text-accent border-accent font-semibold"
                            : "bg-surface-2 text-muted border-border hover:text-text"
                        }`}
                      >
                        {locale === "ar" ? pill.labelAr : pill.labelEn}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="overflow-y-auto p-3 pb-20 flex-1">
                <div className="rounded-lg bg-surface border border-border overflow-x-auto">
                  <table
                    data-testid={`screener-table-${viewPreset}`}
                    className="w-full text-start border-collapse tabular-nums"
                  >
                    <thead className="border-b border-border text-[11px] text-muted bg-surface-2 sticky top-0 z-10">
                      {viewPreset === "overview" && (
                        <tr>
                          <th
                            className="px-2.5 py-2 text-start font-medium cursor-pointer hover:text-text whitespace-nowrap"
                            onClick={() => toggleSort("symbol")}
                          >
                            {tx("الرمز", "Symbol")}{renderSortArrow("symbol")}
                          </th>
                          <th
                            className="px-2 py-2 text-end font-medium cursor-pointer hover:text-text whitespace-nowrap"
                            onClick={() => toggleSort("price")}
                          >
                            {tx("السعر", "Price")}{renderSortArrow("price")}
                          </th>
                          <th
                            className="px-2 py-2 text-end font-medium cursor-pointer hover:text-text whitespace-nowrap"
                            onClick={() => toggleSort("change")}
                          >
                            <span dir="ltr" className="inline-block">
                              {tx("24h%", "24h%")}{renderSortArrow("change")}
                            </span>
                          </th>
                          <th
                            className="px-2.5 py-2 text-center font-medium cursor-pointer hover:text-text whitespace-nowrap"
                            onClick={() => toggleSort("expected_value_atr")}
                          >
                            {tx("تقييم", "Quant")}{" "}
                            <span dir="ltr" className="inline-block">EV</span>{" "}
                            {tx("والاحتمال", "& Prob")}
                            {renderSortArrow("expected_value_atr")}
                          </th>
                          <th className="px-2 py-2 text-center font-medium whitespace-nowrap">
                            {tx("نظام السوق", "Regime")}
                          </th>
                          <th className="px-2 py-2 text-start font-medium whitespace-nowrap">
                            {tx("المحرك الأبرز", "Top Driver")}
                          </th>
                          {isCrypto && (
                            <th
                              className="px-2 py-2 text-end font-medium cursor-pointer hover:text-text whitespace-nowrap"
                              onClick={() => toggleSort("funding_rate")}
                            >
                              {tx("التمويل", "Funding")}{renderSortArrow("funding_rate")}
                            </th>
                          )}
                          {isCrypto && (
                            <th
                              className="px-2 py-2 text-end font-medium cursor-pointer hover:text-text whitespace-nowrap"
                              onClick={() => toggleSort("oi_change_4h_pct")}
                            >
                              <span dir="ltr" className="inline-block">
                                OI Δ 4h{renderSortArrow("oi_change_4h_pct")}
                              </span>
                            </th>
                          )}
                          <th
                            className="px-2 py-2 text-end font-medium cursor-pointer hover:text-text whitespace-nowrap"
                            onClick={() => toggleSort("rvol")}
                          >
                            <span dir="ltr" className="inline-block">
                              RVOL{renderSortArrow("rvol")}
                            </span>
                          </th>
                          <th className="px-2.5 py-2 text-start font-medium whitespace-nowrap">
                            {tx("إجراء", "Action")}
                          </th>
                        </tr>
                      )}

                      {viewPreset === "derivatives" && (
                        <tr>
                          <th
                            className="px-2.5 py-2 text-start font-medium cursor-pointer hover:text-text whitespace-nowrap"
                            onClick={() => toggleSort("symbol")}
                          >
                            {tx("الرمز", "Symbol")}{renderSortArrow("symbol")}
                          </th>
                          <th
                            className="px-2.5 py-2 text-end font-medium cursor-pointer hover:text-text whitespace-nowrap"
                            onClick={() => toggleSort("price")}
                          >
                            {tx("السعر", "Price")}{renderSortArrow("price")}
                          </th>
                          <th
                            className="px-2.5 py-2 text-end font-medium cursor-pointer hover:text-text whitespace-nowrap"
                            onClick={() => toggleSort("open_interest_usd")}
                          >
                            <span dir="ltr" className="inline-block">
                              {tx("OI ($)", "OI ($)")}{renderSortArrow("open_interest_usd")}
                            </span>
                          </th>
                          <th
                            className="px-2.5 py-2 text-end font-medium cursor-pointer hover:text-text whitespace-nowrap"
                            onClick={() => toggleSort("oi_change_1h_pct")}
                          >
                            <span dir="ltr" className="inline-block">
                              OI Δ 1h{renderSortArrow("oi_change_1h_pct")}
                            </span>
                          </th>
                          <th
                            className="px-2.5 py-2 text-end font-medium cursor-pointer hover:text-text whitespace-nowrap"
                            onClick={() => toggleSort("oi_change_4h_pct")}
                          >
                            <span dir="ltr" className="inline-block">
                              OI Δ 4h{renderSortArrow("oi_change_4h_pct")}
                            </span>
                          </th>
                          <th
                            className="px-2.5 py-2 text-end font-medium cursor-pointer hover:text-text whitespace-nowrap"
                            onClick={() => toggleSort("oi_change_24h_pct")}
                          >
                            <span dir="ltr" className="inline-block">
                              OI Δ 24h{renderSortArrow("oi_change_24h_pct")}
                            </span>
                          </th>
                          <th
                            className="px-2.5 py-2 text-end font-medium cursor-pointer hover:text-text whitespace-nowrap"
                            onClick={() => toggleSort("oi_to_mcap_pct")}
                          >
                            <span dir="ltr" className="inline-block">
                              OI/MCap %{renderSortArrow("oi_to_mcap_pct")}
                            </span>
                          </th>
                          <th
                            className="px-2.5 py-2 text-end font-medium cursor-pointer hover:text-text whitespace-nowrap"
                            onClick={() => toggleSort("funding_rate")}
                          >
                            {tx("التمويل (حالي/سنوي)", "Funding (Cur/Ann)")}
                            {renderSortArrow("funding_rate")}
                          </th>
                          <th
                            className="px-2.5 py-2 text-end font-medium cursor-pointer hover:text-text whitespace-nowrap"
                            onClick={() => toggleSort("basis_pct")}
                          >
                            <span dir="ltr" className="inline-block">
                              Basis %{renderSortArrow("basis_pct")}
                            </span>
                          </th>
                          <th
                            className="px-2.5 py-2 text-end font-medium cursor-pointer hover:text-text whitespace-nowrap"
                            onClick={() => toggleSort("global_ls_ratio")}
                          >
                            <span dir="ltr" className="inline-block">
                              {tx("عام L/S", "Global L/S")}{renderSortArrow("global_ls_ratio")}
                            </span>
                          </th>
                          <th
                            className="px-2.5 py-2 text-end font-medium cursor-pointer hover:text-text whitespace-nowrap"
                            onClick={() => toggleSort("top_accounts_ls_ratio")}
                          >
                            <span dir="ltr" className="inline-block">
                              {tx("كبار L/S", "Top Acc L/S")}{renderSortArrow("top_accounts_ls_ratio")}
                            </span>
                          </th>
                          <th
                            className="px-2.5 py-2 text-end font-medium cursor-pointer hover:text-text whitespace-nowrap"
                            onClick={() => toggleSort("top_positions_ls_ratio")}
                          >
                            <span dir="ltr" className="inline-block">
                              {tx("مراكز L/S", "Top Pos L/S")}{renderSortArrow("top_positions_ls_ratio")}
                            </span>
                          </th>
                          <th
                            className="px-2.5 py-2 text-end font-medium cursor-pointer hover:text-text whitespace-nowrap"
                            onClick={() => toggleSort("whale_retail_divergence")}
                          >
                            <span dir="ltr" className="inline-block">
                              {tx("حيتان–أفراد (ln)", "Whale–Retail (ln)")}
                              {renderSortArrow("whale_retail_divergence")}
                            </span>
                          </th>
                          <th
                            className="px-2.5 py-2 text-end font-medium cursor-pointer hover:text-text whitespace-nowrap"
                            onClick={() => toggleSort("taker_buy_sell_ratio")}
                          >
                            <span dir="ltr" className="inline-block">
                              {tx("مبادر B/S", "Taker B/S")}{renderSortArrow("taker_buy_sell_ratio")}
                            </span>
                          </th>
                          <th className="px-2.5 py-2 text-center font-medium whitespace-nowrap">
                            {tx("المصدر", "Src")}
                          </th>
                        </tr>
                      )}

                      {viewPreset === "quant" && (
                        <tr>
                          <th
                            className="p-2 text-start font-medium cursor-pointer hover:text-text whitespace-nowrap"
                            onClick={() => toggleSort("symbol")}
                          >
                            {tx("الرمز", "Symbol")}{renderSortArrow("symbol")}
                          </th>
                          <th className="p-2 text-center font-medium whitespace-nowrap">
                            {tx("حالة الإشارة", "Signal State")}
                          </th>
                          <th
                            className="p-2 text-end font-medium cursor-pointer hover:text-text whitespace-nowrap"
                            onClick={() => toggleSort("expected_value_atr")}
                          >
                            <span dir="ltr" className="inline-block">
                              EV (ATR){renderSortArrow("expected_value_atr")}
                            </span>
                          </th>
                          <th
                            className="p-2 text-end font-medium cursor-pointer hover:text-text whitespace-nowrap"
                            onClick={() => toggleSort("ev_lcb")}
                          >
                            <span dir="ltr" className="inline-block">
                              EV LCB{renderSortArrow("ev_lcb")}
                            </span>
                          </th>
                          <th
                            className="p-2 text-end font-medium cursor-pointer hover:text-text whitespace-nowrap"
                            onClick={() => toggleSort("win_prob_active")}
                          >
                            {tx("احتمال النجاح", "Win Prob")}{renderSortArrow("win_prob_active")}
                          </th>
                          <th
                            className="p-2 text-end font-medium cursor-pointer hover:text-text whitespace-nowrap"
                            onClick={() => toggleSort("expected_mfe_atr")}
                          >
                            <span dir="ltr" className="inline-block">
                              MFE / MAE (ATR){renderSortArrow("expected_mfe_atr")}
                            </span>
                          </th>
                          <th
                            className="p-2 text-end font-medium cursor-pointer hover:text-text whitespace-nowrap"
                            onClick={() => toggleSort("effective_neighbors")}
                          >
                            <span dir="ltr" className="inline-block">
                              N_eff{renderSortArrow("effective_neighbors")}
                            </span>
                          </th>
                          <th className="p-2 text-center font-medium whitespace-nowrap">
                            {tx("النظام الغالب", "Dominant Regime")}
                          </th>
                          <th className="p-2 text-start font-medium whitespace-nowrap">
                            {tx("أبرز محركين", "Top 2 Drivers")}
                          </th>
                          <th className="p-2 text-center font-medium whitespace-nowrap">
                            {tx("الشارت", "Chart")}
                          </th>
                        </tr>
                      )}

                      {viewPreset === "flow" && (
                        <tr>
                          <th
                            className="p-2 text-start font-medium cursor-pointer hover:text-text whitespace-nowrap"
                            onClick={() => toggleSort("symbol")}
                          >
                            {tx("الرمز", "Symbol")}{renderSortArrow("symbol")}
                          </th>
                          <th
                            className="p-2 text-end font-medium cursor-pointer hover:text-text whitespace-nowrap"
                            onClick={() => toggleSort("price")}
                          >
                            {tx("السعر", "Price")}{renderSortArrow("price")}
                          </th>
                          <th
                            className="p-2 text-end font-medium cursor-pointer hover:text-text whitespace-nowrap"
                            onClick={() => toggleSort("change")}
                          >
                            <span dir="ltr" className="inline-block">
                              24h%{renderSortArrow("change")}
                            </span>
                          </th>
                          <th
                            className="p-2 text-end font-medium cursor-pointer hover:text-text whitespace-nowrap"
                            onClick={() => toggleSort("spot_volume_24h_usd")}
                          >
                            {tx("حجم السبوت 24س", "Spot 24h Vol")}
                            {renderSortArrow("spot_volume_24h_usd")}
                          </th>
                          <th
                            className="p-2 text-end font-medium cursor-pointer hover:text-text whitespace-nowrap"
                            onClick={() => toggleSort("perp_volume_24h_usd")}
                          >
                            {tx("حجم العقود 24س", "Perp 24h Vol")}
                            {renderSortArrow("perp_volume_24h_usd")}
                          </th>
                          <th
                            className="p-2 text-end font-medium cursor-pointer hover:text-text whitespace-nowrap"
                            onClick={() => toggleSort("spot_perp_vol_ratio")}
                          >
                            {tx("نسبة سبوت/عقود", "Spot / Perp Ratio")}
                            {renderSortArrow("spot_perp_vol_ratio")}
                          </th>
                          <th
                            className="p-2 text-end font-medium cursor-pointer hover:text-text whitespace-nowrap"
                            onClick={() => toggleSort("basis_pct")}
                          >
                            {tx("الفارق", "")}{" "}
                            <span dir="ltr" className="inline-block">
                              Basis %{renderSortArrow("basis_pct")}
                            </span>
                          </th>
                          <th
                            className="p-2 text-end font-medium cursor-pointer hover:text-text whitespace-nowrap"
                            onClick={() => toggleSort("funding_annualized_pct")}
                          >
                            {tx("التمويل السنوي %", "Funding Ann. %")}
                            {renderSortArrow("funding_annualized_pct")}
                          </th>
                          <th
                            className="p-2 text-end font-medium cursor-pointer hover:text-text whitespace-nowrap"
                            onClick={() => toggleSort("taker_buy_sell_ratio")}
                          >
                            {tx("المبادرين", "Taker")}{" "}
                            <span dir="ltr" className="inline-block">
                              B/S{renderSortArrow("taker_buy_sell_ratio")}
                            </span>
                          </th>
                          <th
                            className="p-2 text-end font-medium cursor-pointer hover:text-text whitespace-nowrap"
                            onClick={() => toggleSort("rvol")}
                          >
                            <span dir="ltr" className="inline-block">
                              RVOL{renderSortArrow("rvol")}
                            </span>
                          </th>
                        </tr>
                      )}
                    </thead>

                    <tbody className="text-xs sm:text-sm divide-y divide-border">
                      {pageRows.map((t) => {
                        const up = t.priceChangePercent >= 0;
                        const displayName = getAssetDisplayName(t.symbol, locale);
                        const ta = taMap[`${t.symbol}:${taTimeframe}`];
                        const intel = t.intel;
                        const d = intel?.derivatives ?? null;
                        const q = intel?.quant ?? null;
                        const s = intel?.signal_state ?? null;
                        const inWl = watchlistSymbols.has(t.symbol);
                        const isExpanded = expandedSymbol === t.symbol;
                        const isActionable = s?.is_actionable === true;
                        const topDriver = intel?.top_drivers?.[0] ?? null;

                        const rowHighlight = isActionable
                          ? s.direction === "short"
                            ? "border-s-2 border-s-rose-500 bg-rose-500/[0.04]"
                            : "border-s-2 border-s-emerald-500 bg-emerald-500/[0.04]"
                          : "border-s-2 border-s-transparent";

                        const symbolCell = (
                          <td className="p-2 text-text whitespace-nowrap">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="text-muted shrink-0">
                                {isExpanded ? (
                                  <ChevronUp className="w-3.5 h-3.5" />
                                ) : (
                                  <ChevronDown className="w-3.5 h-3.5" />
                                )}
                              </span>
                              <AssetIcon symbol={t.symbol} size={22} />
                              <div className="flex flex-col min-w-0">
                                <span dir="ltr" className="font-mono font-semibold text-xs truncate">
                                  {t.symbol}
                                </span>
                                <span className="text-[11px] text-muted truncate max-w-[120px]">
                                  {displayName}
                                </span>
                              </div>
                            </div>
                          </td>
                        );

                        return (
                          <React.Fragment key={t.symbol}>
                            <tr
                              data-testid={`screener-row-${t.symbol}`}
                              onClick={() =>
                                setExpandedSymbol((prev) =>
                                  prev === t.symbol ? null : t.symbol
                                )
                              }
                              className={`group cursor-pointer hover:bg-surface-2 transition-colors ${rowHighlight} ${
                                isExpanded ? "bg-surface-2" : ""
                              }`}
                            >
                              {viewPreset === "overview" && (
                                <>
                                  {symbolCell}
                                  <td
                                    dir="ltr"
                                    className="px-2 py-2 font-mono tabular-nums text-text text-end whitespace-nowrap"
                                  >
                                    {t.lastPrice > 0 ? formatAssetPrice(t.lastPrice, t.symbol) : "—"}
                                  </td>
                                  <td
                                    dir="ltr"
                                    className={`px-2 py-2 font-mono tabular-nums text-end whitespace-nowrap ${
                                      up ? "text-up" : "text-down"
                                    }`}
                                  >
                                    {formatSignedPercent(t.priceChangePercent)}
                                  </td>
                                  <td className="px-2.5 py-2 text-start whitespace-nowrap">
                                    <QuantScoreCell
                                      intel={intel}
                                      onInspectDrivers={handleInspectDrivers}
                                    />
                                  </td>
                                  <td className="px-2 py-2 text-center whitespace-nowrap">
                                    <RegimePill intel={intel} />
                                  </td>
                                  <td className="px-2 py-2 text-start max-w-[170px] overflow-hidden whitespace-nowrap">
                                    {topDriver ? (
                                      <div className="flex items-center gap-1.5 text-[11px] min-w-0 max-w-[170px]">
                                        <span className="truncate text-text">
                                          {getFeatureLabel(topDriver.feature, locale, topDriver)}
                                        </span>
                                        <span
                                          dir="ltr"
                                          className={`font-mono tabular-nums shrink-0 ${
                                            topDriver.contribution_atr >= 0
                                              ? "text-up"
                                              : "text-down"
                                          }`}
                                        >
                                          {formatZScore(topDriver.z_score)}
                                        </span>
                                      </div>
                                    ) : (
                                      <span className="text-xs text-muted">—</span>
                                    )}
                                  </td>
                                  {isCrypto && (
                                    <td
                                      dir="ltr"
                                      className={`px-2 py-2 font-mono tabular-nums text-xs text-end whitespace-nowrap ${signedPctClass(
                                        d?.funding_rate
                                      )}`}
                                    >
                                      {formatFundingRatePct(d?.funding_rate)}
                                    </td>
                                  )}
                                  {isCrypto && (
                                    <td
                                      dir="ltr"
                                      className={`px-2 py-2 font-mono tabular-nums text-xs text-end whitespace-nowrap ${signedPctClass(
                                        d?.oi_change_4h_pct
                                      )}`}
                                    >
                                      {formatNullablePercent(d?.oi_change_4h_pct, 2, true)}
                                    </td>
                                  )}
                                  <td
                                    dir="ltr"
                                    className="px-2 py-2 font-mono tabular-nums text-xs text-end text-muted whitespace-nowrap"
                                  >
                                    {ta?.rvol !== null && ta?.rvol !== undefined
                                      ? `${ta.rvol.toFixed(1)}x`
                                      : "—"}
                                  </td>
                                  <td
                                    className="px-2.5 py-2 whitespace-nowrap"
                                    onClick={(e) => e.stopPropagation()}
                                  >
                                    <div className="flex items-center gap-1">
                                      <button
                                        type="button"
                                        className="py-1 px-2 rounded-md border border-border bg-surface-2 text-xs text-text hover:border-accent transition-colors"
                                        onClick={() => openChart(t.symbol)}
                                        title={tx("فتح الشارت", "Open Chart")}
                                      >
                                        {tx("شارت", "Chart")}
                                      </button>
                                      <button
                                        type="button"
                                        data-testid={`overview-ai-btn-${t.symbol}`}
                                        className="inline-flex items-center gap-0.5 py-1 px-2 rounded-md bg-accent hover:bg-accent-hover text-white text-xs font-semibold transition-colors"
                                        onClick={() => handleAnalyzeWithAI(t.symbol, intel)}
                                        title={tx("تحليل بمرصاد AI", "Analyze with AI")}
                                      >
                                        <Sparkles className="w-3 h-3" />
                                        <span>AI</span>
                                      </button>
                                      <button
                                        type="button"
                                        data-testid={`row-watchlist-btn-${t.symbol}`}
                                        className={`w-7 py-1 rounded-md border text-xs flex items-center justify-center transition-colors ${
                                          inWl
                                            ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 hover:bg-rose-500/20 hover:text-rose-400 hover:border-rose-500/40"
                                            : "border-border bg-surface-2 text-muted hover:text-text"
                                        }`}
                                        onClick={() => handleToggleWatchlist(t.symbol)}
                                        title={
                                          inWl
                                            ? tx("إزالة من قائمة المراقبة", "Remove from watchlist")
                                            : tx("إضافة للمراقبة", "+ Watchlist")
                                        }
                                        aria-label={
                                          inWl
                                            ? tx("إزالة من قائمة المراقبة", "Remove from watchlist")
                                            : tx("إضافة للمراقبة", "+ Watchlist")
                                        }
                                      >
                                        {inWl ? (
                                          <Check className="w-3.5 h-3.5" />
                                        ) : (
                                          <Plus className="w-3.5 h-3.5" />
                                        )}
                                      </button>
                                      <button
                                        type="button"
                                        className="w-7 py-1 rounded-md border border-border bg-surface-2 text-muted hover:text-text text-xs flex items-center justify-center transition-colors"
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
                                </>
                              )}

                              {viewPreset === "derivatives" && (
                                <>
                                  {symbolCell}
                                  <td
                                    dir="ltr"
                                    className="px-2.5 py-2 font-mono tabular-nums text-end whitespace-nowrap"
                                  >
                                    {t.lastPrice > 0 ? formatAssetPrice(t.lastPrice, t.symbol) : "—"}
                                  </td>
                                  <td
                                    dir="ltr"
                                    className="px-2.5 py-2 font-mono tabular-nums text-end text-text whitespace-nowrap"
                                  >
                                    {fmtUsdOrDash(d?.open_interest_usd)}
                                  </td>
                                  <td
                                    dir="ltr"
                                    title={
                                      isFiniteNumber(d?.oi_accel_15m)
                                        ? `15m: ${formatNullablePercent(d.oi_accel_15m, 2, true)}`
                                        : undefined
                                    }
                                    className={`px-2.5 py-2 font-mono tabular-nums text-end whitespace-nowrap ${
                                      isFiniteNumber(d?.oi_change_1h_pct)
                                        ? signedPctClass(d.oi_change_1h_pct)
                                        : signedPctClass(d?.oi_accel_15m)
                                    }`}
                                  >
                                    {isFiniteNumber(d?.oi_change_1h_pct) ? (
                                      formatNullablePercent(d.oi_change_1h_pct, 2, true)
                                    ) : isFiniteNumber(d?.oi_accel_15m) ? (
                                      <span
                                        data-testid={`oi-15m-fallback-${t.symbol}`}
                                        className="text-[11px]"
                                      >
                                        <span className="text-[9px] text-muted me-0.5">15m:</span>
                                        {formatNullablePercent(d.oi_accel_15m, 2, true)}
                                      </span>
                                    ) : (
                                      "—"
                                    )}
                                  </td>
                                  <td
                                    dir="ltr"
                                    className={`px-2.5 py-2 font-mono tabular-nums text-end whitespace-nowrap ${signedPctClass(
                                      d?.oi_change_4h_pct
                                    )}`}
                                  >
                                    {formatNullablePercent(d?.oi_change_4h_pct, 2, true)}
                                  </td>
                                  <td
                                    dir="ltr"
                                    className={`px-2.5 py-2 font-mono tabular-nums text-end whitespace-nowrap ${signedPctClass(
                                      d?.oi_change_24h_pct
                                    )}`}
                                  >
                                    {formatNullablePercent(d?.oi_change_24h_pct, 2, true)}
                                  </td>
                                  <td
                                    dir="ltr"
                                    className="px-2.5 py-2 font-mono tabular-nums text-end text-muted whitespace-nowrap"
                                  >
                                    {formatNullablePercent(d?.oi_to_mcap_pct, 2, false)}
                                  </td>
                                  <td
                                    dir="ltr"
                                    className="px-2.5 py-2 font-mono tabular-nums text-end whitespace-nowrap"
                                  >
                                    <div className={signedPctClass(d?.funding_rate)}>
                                      {formatFundingRatePct(d?.funding_rate)}
                                    </div>
                                    <div className="text-[10px] text-muted">
                                      {formatNullablePercent(d?.funding_annualized_pct, 1, true)}
                                    </div>
                                  </td>
                                  <td
                                    dir="ltr"
                                    className={`px-2.5 py-2 font-mono tabular-nums text-end whitespace-nowrap ${signedPctClass(
                                      d?.basis_pct
                                    )}`}
                                  >
                                    {formatNullablePercent(d?.basis_pct, 3, true)}
                                  </td>
                                  <td
                                    dir="ltr"
                                    className={`px-2.5 py-2 font-mono tabular-nums text-end whitespace-nowrap ${ratioBiasClass(
                                      d?.global_ls_ratio
                                    )}`}
                                  >
                                    {formatRatio(d?.global_ls_ratio, 2)}
                                  </td>
                                  <td
                                    dir="ltr"
                                    className={`px-2.5 py-2 font-mono tabular-nums text-end whitespace-nowrap ${ratioBiasClass(
                                      d?.top_accounts_ls_ratio
                                    )}`}
                                  >
                                    {formatRatio(d?.top_accounts_ls_ratio, 2)}
                                  </td>
                                  <td
                                    dir="ltr"
                                    className={`px-2.5 py-2 font-mono tabular-nums text-end whitespace-nowrap ${ratioBiasClass(
                                      d?.top_positions_ls_ratio
                                    )}`}
                                  >
                                    {formatRatio(d?.top_positions_ls_ratio, 2)}
                                  </td>
                                  <td
                                    dir="ltr"
                                    className={`px-2.5 py-2 font-mono tabular-nums text-end font-semibold whitespace-nowrap ${signedPctClass(
                                      d?.whale_retail_divergence
                                    )}`}
                                  >
                                    {formatSignedLog(d?.whale_retail_divergence, 3)}
                                  </td>
                                  <td
                                    dir="ltr"
                                    className={`px-2.5 py-2 font-mono tabular-nums text-end whitespace-nowrap ${ratioBiasClass(
                                      d?.taker_buy_sell_ratio
                                    )}`}
                                  >
                                    {formatRatio(d?.taker_buy_sell_ratio, 2)}
                                  </td>
                                  <td className="px-2.5 py-2 text-center whitespace-nowrap">
                                    <span
                                      dir="ltr"
                                      className="px-1.5 py-0.5 rounded border border-border bg-surface-2 font-mono text-[10px] font-semibold text-text"
                                    >
                                      {formatExchangeChip(d?.exchange_source)}
                                    </span>
                                  </td>
                                </>
                              )}

                              {viewPreset === "quant" && (
                                <>
                                  {symbolCell}
                                  <td className="p-2 text-center whitespace-nowrap">
                                    {s ? (
                                      <div className="inline-flex items-center gap-1 flex-wrap justify-center">
                                        {(() => {
                                          const rankVal =
                                            intel?.setup_ranking?.setup_rank ??
                                            (isFiniteNumber(s.setup_rank) ? s.setup_rank : null);
                                          const scoreVal =
                                            intel?.setup_ranking?.setup_score ??
                                            (isFiniteNumber(s.setup_score) ? s.setup_score : null);
                                          const ignStatus =
                                            intel?.setup_ranking?.ignition_status ??
                                            s.ignition_status ??
                                            null;
                                          const archVal =
                                            intel?.setup_ranking?.setup_archetype ??
                                            s.setup_archetype ??
                                            null;
                                          const ignBadge = ignStatus
                                            ? getIgnitionBadge(ignStatus, locale)
                                            : null;
                                          return (
                                            <>
                                              {rankVal !== null && (
                                                <span
                                                  dir="ltr"
                                                  data-testid={`quant-table-rank-${t.symbol}`}
                                                  className={`px-1 py-0.5 rounded border font-mono tabular-nums text-[10px] font-bold ${
                                                    rankVal <= 3
                                                      ? "border-accent/50 bg-accent/15 text-accent"
                                                      : "border-border bg-surface-2 text-muted"
                                                  }`}
                                                >
                                                  #{rankVal}
                                                </span>
                                              )}
                                              {s.is_actionable ? (
                                                <span
                                                  className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold ${
                                                    s.direction === "short"
                                                      ? "border-rose-500/45 bg-rose-500/15 text-rose-700 dark:text-rose-400"
                                                      : "border-emerald-500/45 bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"
                                                  }`}
                                                >
                                                  {s.direction === "short"
                                                    ? tx("مؤكد · بيع", "CONFIRMED · Short")
                                                    : tx("مؤكد · شراء", "CONFIRMED · Long")}
                                                </span>
                                              ) : s.pre_move_stage === "building" ? (
                                                <BuildingBadge
                                                  symbol={t.symbol}
                                                  stage={s.pre_move_stage}
                                                  direction={
                                                    s.building_direction ??
                                                    s.candidate_direction ??
                                                    null
                                                  }
                                                />
                                              ) : (
                                                <span className="px-1.5 py-0.5 rounded border border-border bg-surface-2 text-muted text-[10px] font-semibold">
                                                  {tx("محايد", "Neutral")}
                                                </span>
                                              )}
                                              {scoreVal !== null && (
                                                <span
                                                  dir="ltr"
                                                  className="font-mono tabular-nums text-[10px] font-semibold text-text px-1 py-0.5 rounded bg-surface-2 border border-border"
                                                >
                                                  {Math.round(scoreVal)}
                                                </span>
                                              )}
                                              {ignBadge && (
                                                <span
                                                  title={ignBadge.label}
                                                  className={`px-1 py-0.5 rounded border text-[10px] font-semibold ${ignBadge.className}`}
                                                >
                                                  {ignBadge.shortLabel}
                                                </span>
                                              )}
                                              {archVal && (
                                                <span className="text-[10px] text-muted font-medium">
                                                  {getArchetypeLabel(archVal, locale)}
                                                </span>
                                              )}
                                            </>
                                          );
                                        })()}
                                        <TransitionBadge transition={s.transition} />
                                      </div>
                                    ) : (
                                      <span className="text-muted">—</span>
                                    )}
                                  </td>
                                  <td
                                    dir="ltr"
                                    className={`p-2 font-mono tabular-nums text-end font-semibold whitespace-nowrap ${
                                      !s
                                        ? "text-muted"
                                        : s.direction === "long" ||
                                            (s.pre_move_stage === "building" &&
                                              (s.building_direction ?? s.candidate_direction) ===
                                                "long")
                                          ? "text-up"
                                          : s.direction === "short" ||
                                              (s.pre_move_stage === "building" &&
                                                (s.building_direction ?? s.candidate_direction) ===
                                                  "short")
                                            ? "text-down"
                                            : "text-muted"
                                    }`}
                                  >
                                    {formatSignedAtr(q?.expected_value_atr)}
                                  </td>
                                  <td
                                    dir="ltr"
                                    className={`p-2 font-mono tabular-nums text-end whitespace-nowrap ${
                                      q && q.ev_lcb > 0 ? "text-up font-semibold" : "text-muted"
                                    }`}
                                  >
                                    {formatSignedAtr(q?.ev_lcb)}
                                  </td>
                                  <td className="p-2 text-end whitespace-nowrap">
                                    <SignalDirectionProb intel={intel} />
                                  </td>
                                  <td
                                    dir="ltr"
                                    className="p-2 font-mono tabular-nums text-end text-xs whitespace-nowrap"
                                  >
                                    {q &&
                                    isFiniteNumber(q.effective_neighbors) &&
                                    q.effective_neighbors > 0 &&
                                    isFiniteNumber(q.expected_mfe_atr) &&
                                    isFiniteNumber(q.expected_mae_atr) ? (
                                      <span>
                                        <span className="text-up">
                                          {formatSignedAtr(q.expected_mfe_atr, 2).replace(" ATR", "")}
                                        </span>
                                        <span className="text-muted"> / </span>
                                        <span className="text-down">
                                          {formatSignedAtr(q.expected_mae_atr, 2)}
                                        </span>
                                      </span>
                                    ) : (
                                      <span className="text-muted">—</span>
                                    )}
                                  </td>
                                  <td
                                    dir="ltr"
                                    className="p-2 font-mono tabular-nums text-end text-text whitespace-nowrap"
                                  >
                                    {q && isFiniteNumber(q.effective_neighbors)
                                      ? q.effective_neighbors.toFixed(1)
                                      : "—"}
                                  </td>
                                  <td className="p-2 text-center whitespace-nowrap">
                                    <RegimePill intel={intel} />
                                  </td>
                                  <td className="p-2 text-start text-[11px] max-w-[220px] whitespace-nowrap">
                                    {intel && intel.top_drivers.length > 0 ? (
                                      <div className="flex flex-col gap-0.5">
                                        {intel.top_drivers.slice(0, 2).map((drv) => (
                                          <div
                                            key={drv.feature}
                                            className="flex items-center justify-between gap-2"
                                          >
                                            <span className="truncate text-text">
                                              {getFeatureLabel(drv.feature, locale, drv)}
                                            </span>
                                            <span
                                              dir="ltr"
                                              className={`font-mono tabular-nums text-[10px] shrink-0 ${
                                                drv.contribution_atr >= 0
                                                  ? "text-up"
                                                  : "text-down"
                                              }`}
                                            >
                                              {formatZScore(drv.z_score)}
                                            </span>
                                          </div>
                                        ))}
                                      </div>
                                    ) : (
                                      <span className="text-muted">—</span>
                                    )}
                                  </td>
                                  <td
                                    className="p-2 text-center whitespace-nowrap"
                                    onClick={(e) => e.stopPropagation()}
                                  >
                                    <div className="inline-flex items-center gap-1">
                                      <button
                                        type="button"
                                        data-testid={`quant-ai-btn-${t.symbol}`}
                                        onClick={() => handleAnalyzeWithAI(t.symbol, intel)}
                                        title={tx("تحليل بمرصاد AI", "Analyze with AI")}
                                        className="inline-flex items-center gap-0.5 px-2 py-1 rounded-md bg-accent hover:bg-accent-hover text-white text-xs font-semibold transition-colors"
                                      >
                                        <Sparkles className="w-3 h-3" />
                                        <span>AI</span>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => openChart(t.symbol)}
                                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-border bg-surface-2 text-xs text-text hover:border-accent transition-colors"
                                      >
                                        <ExternalLink className="w-3 h-3" />
                                        <span>{tx("فتح", "Open")}</span>
                                      </button>
                                    </div>
                                  </td>
                                </>
                              )}

                              {viewPreset === "flow" && (
                                <>
                                  {symbolCell}
                                  <td
                                    dir="ltr"
                                    className="p-2 font-mono tabular-nums text-end whitespace-nowrap"
                                  >
                                    {t.lastPrice > 0 ? formatAssetPrice(t.lastPrice, t.symbol) : "—"}
                                  </td>
                                  <td
                                    dir="ltr"
                                    className={`p-2 font-mono tabular-nums text-end whitespace-nowrap ${
                                      up ? "text-up" : "text-down"
                                    }`}
                                  >
                                    {formatSignedPercent(t.priceChangePercent)}
                                  </td>
                                  <td
                                    dir="ltr"
                                    className="p-2 font-mono tabular-nums text-end text-text whitespace-nowrap"
                                  >
                                    {fmtUsdOrDash(d?.spot_volume_24h_usd)}
                                  </td>
                                  <td
                                    dir="ltr"
                                    className="p-2 font-mono tabular-nums text-end text-text whitespace-nowrap"
                                  >
                                    {fmtUsdOrDash(d?.perp_volume_24h_usd)}
                                  </td>
                                  <td
                                    dir="ltr"
                                    className="p-2 font-mono tabular-nums text-end font-semibold text-text whitespace-nowrap"
                                  >
                                    {formatRatio(d?.spot_perp_vol_ratio, 2)}
                                  </td>
                                  <td
                                    dir="ltr"
                                    className={`p-2 font-mono tabular-nums text-end whitespace-nowrap ${signedPctClass(
                                      d?.basis_pct
                                    )}`}
                                  >
                                    {formatNullablePercent(d?.basis_pct, 3, true)}
                                  </td>
                                  <td
                                    dir="ltr"
                                    className={`p-2 font-mono tabular-nums text-end whitespace-nowrap ${signedPctClass(
                                      d?.funding_annualized_pct
                                    )}`}
                                  >
                                    {formatNullablePercent(d?.funding_annualized_pct, 1, true)}
                                  </td>
                                  <td
                                    dir="ltr"
                                    className={`p-2 font-mono tabular-nums text-end whitespace-nowrap ${ratioBiasClass(
                                      d?.taker_buy_sell_ratio
                                    )}`}
                                  >
                                    {formatRatio(d?.taker_buy_sell_ratio, 2)}
                                  </td>
                                  <td
                                    dir="ltr"
                                    className="p-2 font-mono tabular-nums text-end text-muted whitespace-nowrap"
                                  >
                                    {ta?.rvol !== null && ta?.rvol !== undefined
                                      ? `${ta.rvol.toFixed(1)}x`
                                      : "—"}
                                  </td>
                                </>
                              )}
                            </tr>

                            {isExpanded && (
                              <ScreenerRowDrawer
                                symbol={t.symbol}
                                timeframe={taTimeframe}
                                market={marketParam}
                                initialCoin={intel}
                                colSpan={colSpan}
                                oosHitRate={activeHealth?.oos_hit_rate ?? null}
                                meanEvAtr={activeHealth?.mean_realized_ev_atr ?? null}
                                onDetailLoaded={handleDetailLoaded}
                              />
                            )}
                          </React.Fragment>
                        );
                      })}

                      {isInitialLoading &&
                        Array.from({ length: 8 }).map((_, idx) => (
                          <tr key={`sk-${idx}`} className="border-b border-border/50">
                            <td colSpan={colSpan} className="p-2.5">
                              <div className="h-5 w-full rounded mx-skeleton" />
                            </td>
                          </tr>
                        ))}

                      {data.length === 0 && !isInitialLoading && (
                        <tr>
                          <td colSpan={colSpan} className="py-8 text-center text-xs text-muted">
                            {!isCrypto && quotesQuery.isError && isIntelFallback
                              ? tx(
                                  "تعذر تحميل الأسعار المتأخرة من الخادم.",
                                  "Failed to load delayed market quotes."
                                )
                              : tx("لا توجد نتائج مطابقة للفلاتر الحالية", "No results match current filters")}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="px-3 py-2.5 ltr:pr-16 rtl:pl-16 pb-4 pb-[max(1rem,env(safe-area-inset-bottom))] text-xs text-muted border-t border-border bg-surface flex flex-wrap items-center justify-between gap-2 shrink-0">
                <span>
                  {isCrypto
                    ? tx(
                        "بيانات مشتقات حية متعددة المنصات (BN / BY / OKX) + محرك Spearman IC و Z-Space KNN · للأغراض البحثية فقط.",
                        "Live multi-exchange derivatives (BN / BY / OKX) + adaptive Spearman IC & Z-Space KNN engine · Research use only."
                      )
                    : tx(
                        "بيانات الأسواق العالمية (متأخرة) + تقييم كمي تكيفي · للأغراض البحثية فقط.",
                        "Global market quotes (delayed) + adaptive quant scoring · Research use only."
                      )}
                </span>
                <div className="flex items-center gap-2">
                  {data.length > PAGE_SIZE && (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={page <= 0}
                        onClick={() => setPage((p) => Math.max(0, p - 1))}
                        className="px-3 py-1 rounded-md border border-border bg-surface-2 text-text font-medium hover:border-accent disabled:opacity-55 disabled:text-muted transition-colors"
                      >
                        {tx("السابق", "Prev")}
                      </button>
                      <span dir="ltr" className="font-mono tabular-nums text-text font-semibold px-1">
                        {page + 1} / {Math.ceil(data.length / PAGE_SIZE)}
                      </span>
                      <button
                        type="button"
                        disabled={(page + 1) * PAGE_SIZE >= data.length}
                        onClick={() => setPage((p) => p + 1)}
                        className="px-3 py-1 rounded-md border border-border bg-surface-2 text-text font-medium hover:border-accent disabled:opacity-55 disabled:text-muted transition-colors"
                      >
                        {tx("التالي", "Next")}
                      </button>
                    </div>
                  )}
                  <span data-testid="screener-pair-count" className="font-mono shrink-0">
                    <span dir="ltr">{data.length}</span>{" "}
                    {data.length === 1 ? tx("زوج", "pair") : tx("أزواج", "pairs")}
                  </span>
                </div>
              </div>
            </main>
          </div>
        </>
      )}

      {/* Opaque Zero-Blur Driver Attribution Click Popover (NO backdrop-filter / .glass-floating) */}
      {driverPopover &&
        typeof document !== "undefined" &&
        createPortal(
          <>
            <div
              className="fixed inset-0 z-[88] bg-transparent"
              onClick={() => setDriverPopover(null)}
            />
            <div
              data-testid="screener-driver-popover"
              style={{ left: driverPopover.left, top: driverPopover.top }}
              className="fixed z-[90] w-[320px] max-w-[calc(100vw-1rem)] rounded-xl bg-surface border border-border shadow-2xl p-3 text-xs space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2 border-b border-border pb-1.5">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span dir="ltr" className="font-mono font-bold text-text truncate">
                    {driverPopover.intel.symbol}
                  </span>
                  <RegimePill intel={driverPopover.intel} />
                </div>
                <button
                  type="button"
                  onClick={() => setDriverPopover(null)}
                  className="text-muted hover:text-text"
                  aria-label={tx("إغلاق", "Close")}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="flex items-center justify-between text-[11px]">
                <span className="text-muted">{tx("القيمة المتوقعة EV:", "Expected Value:")}</span>
                <span
                  dir="ltr"
                  className={`font-mono tabular-nums font-bold ${
                    driverPopover.intel.signal_state.direction === "long"
                      ? "text-up"
                      : driverPopover.intel.signal_state.direction === "short"
                        ? "text-down"
                        : "text-text"
                  }`}
                >
                  {formatSignedAtr(driverPopover.intel.quant.expected_value_atr)}
                </span>
              </div>

              <div className="space-y-1.5">
                <div className="text-[11px] font-semibold text-muted">
                  {tx("أبرز المحركات الإحصائية", "Top Statistical Drivers")}
                </div>
                {driverPopover.intel.top_drivers.length === 0 ? (
                  <p className="text-[11px] text-muted">
                    {tx("لا توجد أوزان IC نشطة حالياً.", "No active IC weights yet.")}
                  </p>
                ) : (
                  driverPopover.intel.top_drivers.slice(0, 3).map((d) => {
                    const isPos = d.contribution_atr >= 0;
                    return (
                      <div
                        key={d.feature}
                        className="rounded-lg bg-surface-2 border border-border p-2 space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="font-medium text-text truncate">
                            {getFeatureLabel(d.feature, locale, d)}
                          </span>
                          <span
                            dir="ltr"
                            className={`font-mono tabular-nums font-semibold whitespace-nowrap ${
                              isPos ? "text-up" : "text-down"
                            }`}
                          >
                            {formatSignedAtr(d.contribution_atr, 3)}
                          </span>
                        </div>
                        <div
                          dir="ltr"
                          className="flex items-center justify-between text-[10px] font-mono tabular-nums text-muted"
                        >
                          <span>Z {formatZScore(d.z_score)}</span>
                          <span>Rank {formatRankPct(d.market_rank)}</span>
                          <span>
                            IC {d.learned_ic_weight >= 0 ? "+" : ""}
                            {d.learned_ic_weight.toFixed(3)}
                          </span>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              <button
                type="button"
                onClick={() => {
                  const sym = driverPopover.intel.symbol;
                  setDriverPopover(null);
                  setExpandedSymbol(sym);
                }}
                className="w-full py-1.5 rounded-md bg-accent hover:bg-accent-hover text-white text-xs font-medium transition-colors"
              >
                {tx("فتح التحليل التفصيلي للزوج", "Expand Deep Positioning Drawer")}
              </button>
            </div>
          </>,
          document.body
        )}

      {resetModalOpen && isAdmin && (
        <div
          data-testid="admin-reset-modal"
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
        >
          <div className="w-full max-w-md rounded-xl border border-border bg-surface p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <h2 className="text-sm font-bold text-text flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 text-rose-500" />
                  <span>{tx("إعادة ضبط الإشارات وأوزان IC", "Reset Signals & Learned IC Weights")}</span>
                </h2>
                <p className="text-xs text-muted leading-relaxed">
                  {tx(
                    "سيؤدي هذا إلى مسح إشارات تيليجرام النشطة، وسجل التحولات، وأوزان Spearman IC المتعلمة (Samples → 0) لبدء تقييم نظيف جديد. سيتم إرسال رسالة فاصل واحدة إلى تيليجرام.",
                    "This resets active Telegram signals, transition history, and Learned IC Weights (Samples → 0) to start a fresh benchmark. One reset divider message will be posted to Telegram."
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setResetModalOpen(false)}
                disabled={resetSubmitting}
                className="text-muted hover:text-text"
                aria-label={tx("إغلاق", "Close")}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setResetModalOpen(false)}
                disabled={resetSubmitting}
                className="px-3 py-1.5 rounded-md border border-border bg-surface-2 text-xs font-medium text-text hover:border-accent disabled:opacity-50"
              >
                {tx("إلغاء", "Cancel")}
              </button>
              <button
                type="button"
                data-testid="admin-reset-confirm-btn"
                disabled={resetSubmitting}
                onClick={async () => {
                  setResetSubmitting(true);
                  try {
                    const res = await postAdminScreenerReset();
                    try {
                      window.sessionStorage.removeItem(TRANSITION_FEED_STORAGE_KEY);
                      if (res.reset_epoch) {
                        window.sessionStorage.setItem(RESET_EPOCH_STORAGE_KEY, res.reset_epoch);
                      }
                    } catch {
                      // ignore storage errors
                    }
                    setResetModalOpen(false);
                    toast.add({
                      title: tx(
                        "تمت إعادة الضبط — بداية تقييم نظيفة",
                        "Reset complete — clean benchmark started"
                      ),
                      type: "success",
                    });
                    await Promise.all([
                      intelQuery.refetch(),
                      healthQuery.refetch(),
                      telegramHistoryQuery.refetch(),
                    ]);
                  } catch (err) {
                    toast.add({
                      title: tx(
                        `فشلت إعادة الضبط: ${err instanceof Error ? err.message : "error"}`,
                        `Reset failed: ${err instanceof Error ? err.message : "error"}`
                      ),
                      type: "error",
                    });
                  } finally {
                    setResetSubmitting(false);
                  }
                }}
                className="px-3 py-1.5 rounded-md bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold disabled:opacity-50"
              >
                {resetSubmitting
                  ? tx("جاري إعادة الضبط…", "Resetting…")
                  : tx("تأكيد إعادة الضبط", "Confirm Reset")}
              </button>
            </div>
          </div>
        </div>
      )}

      <MobileNav />
    </div>
  );
}
