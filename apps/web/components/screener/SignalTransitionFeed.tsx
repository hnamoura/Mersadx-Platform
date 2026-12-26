"use client";

import * as React from "react";
import {
  Bell,
  BellOff,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Plus,
  Radio,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
} from "lucide-react";
import { useLocale } from "@/lib/locale";
import { useChartStore } from "@/lib/store";
import { useToast } from "@/lib/toast";
import {
  formatNullablePercent,
  formatSignedAtr,
  getArchetypeLabel,
  getConfluenceBadge,
  getFeatureLabel,
  getIgnitionBadge,
  getRegimeMeta,
  isExcludedNonCryptoPerp,
  isFiniteNumber,
  type ConfluenceTier,
  type IgnitionStatus,
  type PositioningTier,
  type RegimeKey,
  type ScreenerCoinIntelligence,
  type SetupArchetype,
  type SignalDirection,
  type SignalTransition,
  type TelegramActivePosition,
  type TelegramHistoryResponse,
} from "@/lib/screener-intelligence";

export const TRANSITION_FEED_STORAGE_KEY = "mersadx:screener-transitions:v1";
export const RESET_EPOCH_STORAGE_KEY = "mersadx:screener-reset-epoch:v1";
export const TRANSITION_CHIME_STORAGE_KEY = "mersadx:screener-transition-chime";
export const MAX_TRANSITION_ENTRIES = 60;

export type TransitionTypeFilter =
  | "new_flip"
  | "all"
  | "entered"
  | "flipped"
  | "exited"
  | "telegram";
export type TransitionDirectionFilter = "all" | "long" | "short";
export type TransitionSortMode = "latest" | "best_rank";
export type TransitionQuantFilter =
  | "actionable"
  | "building"
  | "igniting"
  | "coil"
  | "trend"
  | "squeeze_stress"
  | "chop"
  | "whale_gt_retail"
  | "negative_funding";

export interface SignalTransitionEntry {
  key: string;
  symbol: string;
  timeframe: string;
  transition: Exclude<SignalTransition, "steady">;
  direction: SignalDirection;
  isActionable: boolean;
  expectedValueAtr: number | null;
  evLcb: number | null;
  dominantRegime: RegimeKey;
  dominantRegimeProb: number | null;
  whaleRetailDivergence: number | null;
  fundingRate: number | null;
  positioningTier: PositioningTier | null;
  setupRank?: number | null;
  setupScore?: number | null;
  ignitionStatus?: IgnitionStatus | null;
  confluenceTier?: ConfluenceTier | null;
  setupArchetype?: SetupArchetype | null;
  enteredAt: string | null;
  buildingEnteredAt?: string | null;
  entryPrice: number | null;
  returnSinceEntryPct: number | null;
  activeAgeSeconds: number | null;
  topDriverLabelEn: string | null;
  topDriverLabelAr: string | null;
  topDriverFeature: string | null;
  timestampMs: number;
  coin: ScreenerCoinIntelligence;
}

export function buildTransitionDedupeKey(
  symbol: string,
  timeframe: string,
  transition: SignalTransition,
  direction: SignalDirection,
  timestampMs: number
): string {
  const minuteBucket = Math.floor(timestampMs / 60_000);
  return `${symbol.toUpperCase()}:${timeframe}:${transition}:${direction}:${minuteBucket}`;
}

export function computePlausibleReturnPct(
  entryPrice: number | null | undefined,
  livePrice: number | null | undefined,
  rawReturnPct: number | null | undefined,
  direction: SignalDirection,
  elapsedSeconds: number | null | undefined
): number | null {
  const isEarlyWindow = !isFiniteNumber(elapsedSeconds) || elapsedSeconds < 900;
  const hasEntry = isFiniteNumber(entryPrice) && entryPrice > 0;
  const hasLive = isFiniteNumber(livePrice) && livePrice > 0;

  // Reject impossible single-poll ratio jumps (< 0.2x or > 5.0x within < 15m)
  if (hasEntry && hasLive) {
    const ratio = livePrice / entryPrice;
    if (!Number.isFinite(ratio) || ratio <= 0) return null;
    if (isEarlyWindow && (ratio < 0.2 || ratio > 5.0)) return null;
  }

  if (isFiniteNumber(rawReturnPct)) {
    if (isEarlyWindow) {
      const impliedRatio = 1 + rawReturnPct / 100;
      if (!Number.isFinite(impliedRatio) || impliedRatio < 0.2 || impliedRatio > 5.0) {
        return null;
      }
    }
    return rawReturnPct;
  }

  if (hasEntry && hasLive) {
    const computed =
      direction === "short"
        ? ((entryPrice - livePrice) / entryPrice) * 100
        : ((livePrice - entryPrice) / entryPrice) * 100;
    return Number.isFinite(computed) ? computed : null;
  }

  return null;
}

export function formatActiveDuration(
  seconds: number | null | undefined,
  locale: "ar" | "en"
): string {
  if (!isFiniteNumber(seconds) || seconds < 60) {
    return locale === "ar" ? "الآن" : "now";
  }
  const mins = Math.floor(seconds / 60);
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  if (hrs < 24) return remMins > 0 ? `${hrs}h ${remMins}m` : `${hrs}h`;
  const days = Math.floor(hrs / 24);
  const remHrs = hrs % 24;
  return remHrs > 0 ? `${days}d ${remHrs}h` : `${days}d`;
}

function buildTransitionEntryFromCoin(
  coin: ScreenerCoinIntelligence,
  timeframe: string,
  tr: Exclude<SignalTransition, "steady">,
  nowMs: number
): SignalTransitionEntry {
  const sig = coin.signal_state;
  const isBuilding = tr === "building" || sig.pre_move_stage === "building";
  const dir: SignalDirection =
    !sig.is_actionable && isBuilding
      ? sig.building_direction ?? sig.candidate_direction ?? sig.direction ?? "neutral"
      : sig.direction ?? "neutral";
  const domReg = sig.dominant_regime ?? "chop";
  const domProb = coin.regime_probs?.[domReg];
  const drv = coin.top_drivers?.[0] ?? null;
  const stickyBldEnteredAt = isBuilding
    ? sig.building_entered_at ?? sig.entered_at ?? null
    : null;
  const effEnteredAt = isBuilding && !sig.is_actionable
    ? stickyBldEnteredAt
    : sig.entered_at ?? null;
  const parsedEnteredMs = effEnteredAt ? Date.parse(effEnteredAt) : Number.NaN;
  const effTimestampMs =
    isBuilding && !sig.is_actionable && Number.isFinite(parsedEnteredMs)
      ? parsedEnteredMs
      : nowMs;

  return {
    key: buildTransitionDedupeKey(coin.symbol, timeframe, tr, dir, effTimestampMs),
    symbol: coin.symbol.toUpperCase(),
    timeframe,
    transition: tr,
    direction: dir,
    isActionable: Boolean(sig.is_actionable),
    expectedValueAtr: isFiniteNumber(coin.quant?.expected_value_atr)
      ? coin.quant.expected_value_atr
      : null,
    evLcb: isFiniteNumber(coin.quant?.ev_lcb) ? coin.quant.ev_lcb : null,
    dominantRegime: domReg,
    dominantRegimeProb: isFiniteNumber(domProb) ? domProb : null,
    whaleRetailDivergence: isFiniteNumber(coin.derivatives?.whale_retail_divergence)
      ? coin.derivatives!.whale_retail_divergence
      : null,
    fundingRate: isFiniteNumber(coin.derivatives?.funding_rate)
      ? coin.derivatives!.funding_rate
      : null,
    positioningTier: coin.derivatives?.positioning_tier ?? null,
    setupRank:
      tr === "exited" || dir === "neutral"
        ? null
        : coin.setup_ranking?.setup_rank ??
          (isFiniteNumber(sig.setup_rank) ? sig.setup_rank : null),
    setupScore:
      coin.setup_ranking?.setup_score ??
      (isFiniteNumber(sig.setup_score) ? sig.setup_score : null),
    ignitionStatus: coin.setup_ranking?.ignition_status ?? sig.ignition_status ?? null,
    confluenceTier: coin.setup_ranking?.confluence_tier ?? sig.confluence_tier ?? null,
    setupArchetype: coin.setup_ranking?.setup_archetype ?? sig.setup_archetype ?? null,
    enteredAt: effEnteredAt,
    buildingEnteredAt: stickyBldEnteredAt,
    entryPrice:
      isFiniteNumber(sig.entry_price) && sig.entry_price > 0 ? sig.entry_price : null,
    returnSinceEntryPct: isFiniteNumber(sig.return_since_entry_pct)
      ? sig.return_since_entry_pct
      : null,
    activeAgeSeconds: isFiniteNumber(sig.active_age_seconds)
      ? sig.active_age_seconds
      : null,
    topDriverLabelEn: drv?.label_en ?? null,
    topDriverLabelAr: drv?.label_ar ?? null,
    topDriverFeature: drv?.feature ?? null,
    timestampMs: effTimestampMs,
    coin,
  };
}

export function mergeSignalTransitions(
  existing: SignalTransitionEntry[],
  coins: ScreenerCoinIntelligence[],
  timeframe: string,
  nowMs = Date.now()
): { entries: SignalTransitionEntry[]; newlyActionable: SignalTransitionEntry[] } {
  const cleanedExisting = existing.filter((e) => !isExcludedNonCryptoPerp(e.symbol));
  const seen = new Set(cleanedExisting.map((e) => e.key));
  const added: SignalTransitionEntry[] = [];
  const newlyActionable: SignalTransitionEntry[] = [];

  // Refresh live entry metrics on existing active cards matching latest coin snapshots
  const coinMap = new Map<string, ScreenerCoinIntelligence>();
  for (const c of coins) {
    if (isExcludedNonCryptoPerp(c.symbol)) continue;
    coinMap.set(c.symbol.toUpperCase(), c);
  }

  const activeBuildingKeys = new Set<string>();
  let updatedExisting = cleanedExisting.length !== existing.length;
  const refreshedExisting = cleanedExisting.map((item) => {
    const live = coinMap.get(item.symbol.toUpperCase());
    if (!live || live.timeframe !== item.timeframe) return item;
    if (item.transition === "exited") return item;
    const liveSig = live.signal_state;
    const isBldItem = item.transition === "building";
    if (isBldItem && liveSig.pre_move_stage === "building" && !liveSig.is_actionable) {
      activeBuildingKeys.add(`${item.symbol.toUpperCase()}:${item.timeframe}`);
      // Preserve sticky enteredAt / buildingEnteredAt / entryPrice / timestampMs in place
      const stickyBldAt =
        item.buildingEnteredAt ??
        item.enteredAt ??
        liveSig.building_entered_at ??
        liveSig.entered_at ??
        null;
      const nextEv = isFiniteNumber(live.quant?.expected_value_atr)
        ? live.quant.expected_value_atr
        : item.expectedValueAtr;
      const nextLcb = isFiniteNumber(live.quant?.ev_lcb) ? live.quant.ev_lcb : item.evLcb;
      const nextAge = isFiniteNumber(liveSig.active_age_seconds)
        ? liveSig.active_age_seconds
        : item.activeAgeSeconds;
      const nextRet = isFiniteNumber(liveSig.return_since_entry_pct)
        ? liveSig.return_since_entry_pct
        : item.returnSinceEntryPct;
      const nextDom = liveSig.dominant_regime ?? item.dominantRegime;
      const nextDomProb = isFiniteNumber(live.regime_probs?.[nextDom])
        ? live.regime_probs[nextDom]
        : item.dominantRegimeProb;
      const nextEntryPx = isFiniteNumber(item.entryPrice)
        ? item.entryPrice
        : isFiniteNumber(liveSig.entry_price)
          ? liveSig.entry_price
          : null;
      if (
        nextEv !== item.expectedValueAtr ||
        nextLcb !== item.evLcb ||
        nextAge !== item.activeAgeSeconds ||
        nextRet !== item.returnSinceEntryPct ||
        nextDom !== item.dominantRegime ||
        nextDomProb !== item.dominantRegimeProb ||
        stickyBldAt !== item.buildingEnteredAt ||
        nextEntryPx !== item.entryPrice
      ) {
        updatedExisting = true;
        return {
          ...item,
          enteredAt: item.enteredAt ?? stickyBldAt,
          buildingEnteredAt: stickyBldAt,
          entryPrice: nextEntryPx,
          expectedValueAtr: nextEv,
          evLcb: nextLcb,
          dominantRegime: nextDom,
          dominantRegimeProb: nextDomProb,
          returnSinceEntryPct: nextRet,
          activeAgeSeconds: nextAge,
          coin: live,
        };
      }
      return item;
    }

    const nextRet = isFiniteNumber(liveSig.return_since_entry_pct)
      ? liveSig.return_since_entry_pct
      : item.returnSinceEntryPct;
    const nextAge = isFiniteNumber(liveSig.active_age_seconds)
      ? liveSig.active_age_seconds
      : item.activeAgeSeconds;
    const nextEnteredAt = liveSig.entered_at ?? item.enteredAt;
    const nextEntryPx =
      isFiniteNumber(item.entryPrice) && item.entryPrice > 0
        ? item.entryPrice
        : isFiniteNumber(liveSig.entry_price) && liveSig.entry_price > 0
          ? liveSig.entry_price
          : null;
    if (
      nextRet !== item.returnSinceEntryPct ||
      nextAge !== item.activeAgeSeconds ||
      nextEnteredAt !== item.enteredAt ||
      nextEntryPx !== item.entryPrice
    ) {
      updatedExisting = true;
      return {
        ...item,
        enteredAt: nextEnteredAt,
        entryPrice: nextEntryPx,
        returnSinceEntryPct: nextRet,
        activeAgeSeconds: nextAge,
        coin: live,
      };
    }
    return item;
  });

  for (const coin of coins) {
    if (isExcludedNonCryptoPerp(coin.symbol)) continue;
    const tr = coin.signal_state?.transition;
    if (tr !== "entered" && tr !== "flipped" && tr !== "exited" && tr !== "building") continue;

    // Never duplicate an already-displayed active building card with a fresh timestamp
    if (tr === "building" && activeBuildingKeys.has(`${coin.symbol.toUpperCase()}:${timeframe}`)) {
      continue;
    }

    const entry = buildTransitionEntryFromCoin(coin, timeframe, tr, nowMs);
    if (seen.has(entry.key)) continue;
    seen.add(entry.key);

    added.push(entry);
    if (entry.isActionable && (tr === "entered" || tr === "flipped")) {
      newlyActionable.push(entry);
    }
  }

  if (added.length === 0 && !updatedExisting) {
    return { entries: existing, newlyActionable: [] };
  }

  const merged = [...added, ...refreshedExisting].slice(0, MAX_TRANSITION_ENTRIES);
  return { entries: merged, newlyActionable };
}

function readStoredTransitions(): SignalTransitionEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.sessionStorage.getItem(TRANSITION_FEED_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (e): e is SignalTransitionEntry =>
          Boolean(e) &&
          typeof e === "object" &&
          typeof e.key === "string" &&
          typeof e.symbol === "string" &&
          !isExcludedNonCryptoPerp(e.symbol)
      )
      .map((e) =>
        e.transition === "exited" || e.direction === "neutral"
          ? { ...e, setupRank: null }
          : e
      )
      .slice(0, MAX_TRANSITION_ENTRIES);
  } catch {
    return [];
  }
}

function writeStoredTransitions(entries: SignalTransitionEntry[]): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(
      TRANSITION_FEED_STORAGE_KEY,
      JSON.stringify(entries.slice(0, MAX_TRANSITION_ENTRIES))
    );
  } catch {
    // ignore storage errors
  }
}

function playSoftTransitionChime(): void {
  if (typeof window === "undefined") return;
  try {
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.14);
    gain.gain.setValueAtTime(0.001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.08, ctx.currentTime + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.24);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.25);
    osc.onended = () => {
      void ctx.close().catch(() => {});
    };
  } catch {
    // ignore Web Audio autoplay / jsdom errors
  }
}

const QUANT_FILTER_PILLS: Array<{
  id: TransitionQuantFilter;
  labelAr: string;
  labelEn: string;
}> = [
  { id: "actionable", labelAr: "مؤكدة (EV LCB > 0)", labelEn: "Actionable (EV LCB > 0)" },
  { id: "building", labelAr: "مراقبة · تشكّل", labelEn: "Pre-Move Building" },
  { id: "igniting", labelAr: "⚡ شرارة فورية", labelEn: "⚡ Igniting Now" },
  { id: "coil", labelAr: "ضغط تقلب", labelEn: "Coil" },
  { id: "trend", labelAr: "اتجاه", labelEn: "Trend" },
  { id: "squeeze_stress", labelAr: "ضغط تصفية", labelEn: "Squeeze Stress" },
  { id: "chop", labelAr: "تذبذب", labelEn: "Chop" },
  { id: "whale_gt_retail", labelAr: "الحيتان > التجزئة", labelEn: "Whales > Retail" },
  { id: "negative_funding", labelAr: "تمويل سالب", labelEn: "Negative Funding" },
];

function formatTelegramPrice(price: number | null | undefined): string {
  if (!isFiniteNumber(price) || price <= 0) return "—";
  const ap = Math.abs(price);
  if (ap >= 1000) {
    return `$${price.toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
  }
  if (ap >= 10) {
    return `$${price.toLocaleString("en-US", {
      minimumFractionDigits: 3,
      maximumFractionDigits: 3,
    })}`;
  }
  if (ap >= 1) return `$${price.toFixed(4)}`;
  if (ap >= 0.01) return `$${price.toFixed(5)}`;
  return `$${price.toFixed(7).replace(/\.?0+$/, "")}`;
}

export interface SignalTransitionFeedProps {
  coins: ScreenerCoinIntelligence[];
  timeframe: string;
  telegramHistory?: TelegramHistoryResponse | null;
  onSelectSymbol: (symbol: string) => void;
  onAnalyzeWithAI: (symbol: string, coin: ScreenerCoinIntelligence | null) => void;
}

export function SignalTransitionFeed({
  coins,
  timeframe,
  telegramHistory = null,
  onSelectSymbol,
  onAnalyzeWithAI,
}: SignalTransitionFeedProps) {
  const { locale, tx } = useLocale();
  const { watchlist, addToWatchlist, removeFromWatchlist } = useChartStore();
  const toast = useToast();

  const [entries, setEntries] = React.useState<SignalTransitionEntry[]>(() =>
    readStoredTransitions()
  );
  const [expanded, setExpanded] = React.useState(true);
  const [chimeEnabled, setChimeEnabled] = React.useState(false);
  const chimeRef = React.useRef(false);

  // Full quant-style filter state (defaults: NEW/FLIP + Latest per Symbol)
  const [typeFilter, setTypeFilter] = React.useState<TransitionTypeFilter>("new_flip");
  const [dirFilter, setDirFilter] = React.useState<TransitionDirectionFilter>("all");
  const [sortMode, setSortMode] = React.useState<TransitionSortMode>("latest");
  const [quantFilters, setQuantFilters] = React.useState<Set<TransitionQuantFilter>>(
    () => new Set()
  );
  const [dedupeLatest, setDedupeLatest] = React.useState(true);
  const [searchText, setSearchText] = React.useState("");

  const liveCoinMap = React.useMemo(() => {
    const map = new Map<string, ScreenerCoinIntelligence>();
    for (const c of coins ?? []) {
      if (isExcludedNonCryptoPerp(c.symbol)) continue;
      map.set(c.symbol.toUpperCase(), c);
    }
    return map;
  }, [coins]);

  const watchlistSymbols = React.useMemo(
    () => new Set(watchlist.map((w) => w.symbol.toUpperCase())),
    [watchlist]
  );

  React.useEffect(() => {
    try {
      const saved = window.localStorage.getItem(TRANSITION_CHIME_STORAGE_KEY);
      if (saved === "1") {
        setChimeEnabled(true);
        chimeRef.current = true;
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  React.useEffect(() => {
    const incomingEpoch = telegramHistory?.reset_epoch;
    if (!incomingEpoch || typeof window === "undefined") return;
    try {
      const lastSeen = window.sessionStorage.getItem(RESET_EPOCH_STORAGE_KEY);
      if (lastSeen !== null && lastSeen !== incomingEpoch) {
        setEntries([]);
        writeStoredTransitions([]);
      }
      window.sessionStorage.setItem(RESET_EPOCH_STORAGE_KEY, incomingEpoch);
    } catch {
      // ignore storage errors
    }
  }, [telegramHistory?.reset_epoch]);

  React.useEffect(() => {
    if (!coins || coins.length === 0) return;
    setEntries((prev) => {
      const { entries: next, newlyActionable } = mergeSignalTransitions(
        prev,
        coins,
        timeframe
      );
      if (next !== prev) {
        writeStoredTransitions(next);
        if (chimeRef.current && newlyActionable.length > 0) {
          playSoftTransitionChime();
        }
      }
      return next;
    });
  }, [coins, timeframe]);

  const toggleChime = () => {
    setChimeEnabled((prev) => {
      const next = !prev;
      chimeRef.current = next;
      try {
        window.localStorage.setItem(TRANSITION_CHIME_STORAGE_KEY, next ? "1" : "0");
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const toggleQuantFilter = (id: TransitionQuantFilter) => {
    setQuantFilters((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        // Mutual exclusion between Confirmed Actionable and Watch-Only Pre-Move Building
        if (id === "actionable") next.delete("building");
        if (id === "building") next.delete("actionable");
        next.add(id);
      }
      return next;
    });
  };

  const isFiltered =
    typeFilter !== "new_flip" ||
    dirFilter !== "all" ||
    sortMode !== "latest" ||
    quantFilters.size > 0 ||
    !dedupeLatest ||
    searchText.trim().length > 0;

  const resetFilters = () => {
    setTypeFilter("new_flip");
    setDirFilter("all");
    setSortMode("latest");
    setQuantFilters(new Set());
    setDedupeLatest(true);
    setSearchText("");
  };

  const clearEntries = () => {
    setEntries([]);
    writeStoredTransitions([]);
  };

  const activeBuildingEntries = React.useMemo<SignalTransitionEntry[]>(() => {
    const nowMs = Date.now();
    const existingBldMap = new Map<string, SignalTransitionEntry>();
    for (const item of entries) {
      if (item.transition === "building" || item.coin?.signal_state?.pre_move_stage === "building") {
        existingBldMap.set(`${item.symbol.toUpperCase()}:${item.timeframe}`, item);
      }
    }
    return (coins ?? [])
      .filter(
        (c) =>
          c.signal_state?.pre_move_stage === "building" &&
          !c.signal_state?.is_actionable &&
          !isExcludedNonCryptoPerp(c.symbol)
      )
      .map((c) => {
        const fresh = buildTransitionEntryFromCoin(c, timeframe, "building", nowMs);
        const prev = existingBldMap.get(`${fresh.symbol.toUpperCase()}:${timeframe}`);
        if (!prev) return fresh;
        const stickyAt = prev.buildingEnteredAt ?? prev.enteredAt ?? fresh.buildingEnteredAt ?? fresh.enteredAt;
        return {
          ...fresh,
          key: prev.key,
          enteredAt: stickyAt,
          buildingEnteredAt: stickyAt,
          entryPrice: prev.entryPrice ?? fresh.entryPrice,
          timestampMs: prev.timestampMs,
        };
      })
      .sort((a, b) => (b.evLcb ?? -Infinity) - (a.evLcb ?? -Infinity));
  }, [coins, entries, timeframe]);

  const hydrateEntry = React.useCallback(
    (entry: SignalTransitionEntry): SignalTransitionEntry => {
      const isExitedOrNeutral =
        entry.transition === "exited" || entry.direction === "neutral";
      const live = liveCoinMap.get(entry.symbol.toUpperCase());
      if (!live || live.timeframe !== entry.timeframe) {
        return isExitedOrNeutral && entry.setupRank !== null
          ? { ...entry, setupRank: null }
          : entry;
      }
      const sig = live.signal_state;
      const sr = live.setup_ranking;
      return {
        ...entry,
        isActionable: Boolean(sig.is_actionable),
        setupRank: isExitedOrNeutral
          ? null
          : sr?.setup_rank ??
            (isFiniteNumber(sig.setup_rank) ? sig.setup_rank : entry.setupRank ?? null),
        setupScore:
          sr?.setup_score ??
          (isFiniteNumber(sig.setup_score) ? sig.setup_score : entry.setupScore ?? null),
        ignitionStatus: sr?.ignition_status ?? sig.ignition_status ?? entry.ignitionStatus ?? null,
        confluenceTier: sr?.confluence_tier ?? sig.confluence_tier ?? entry.confluenceTier ?? null,
        setupArchetype: sr?.setup_archetype ?? sig.setup_archetype ?? entry.setupArchetype ?? null,
        coin: live,
      };
    },
    [liveCoinMap]
  );

  const filteredEntries = React.useMemo(() => {
    const buildingSelected = quantFilters.has("building");
    let list = entries.map(hydrateEntry);

    // When Pre-Move Building is selected, surface active building launchpad coins live
    // so users never see 0 / 60 while the table has building setups.
    if (buildingSelected) {
      const seenBld = new Set<string>();
      const combined: SignalTransitionEntry[] = [];
      for (const item of list) {
        if (
          (item.coin?.signal_state?.pre_move_stage === "building" || item.transition === "building") &&
          !item.isActionable
        ) {
          const k = `${item.symbol.toUpperCase()}:${item.timeframe}`;
          if (seenBld.has(k)) continue;
          seenBld.add(k);
          combined.push(item);
        }
      }
      for (const bld of activeBuildingEntries) {
        const k = `${bld.symbol.toUpperCase()}:${bld.timeframe}`;
        if (seenBld.has(k)) continue;
        seenBld.add(k);
        combined.push(hydrateEntry(bld));
      }
      list = combined;
    }

    // 1) Deduplicate latest per symbol (default ON)
    if (dedupeLatest) {
      const seenSyms = new Set<string>();
      const deduped: SignalTransitionEntry[] = [];
      for (const item of list) {
        const key = `${item.symbol.toUpperCase()}:${item.timeframe}`;
        if (seenSyms.has(key)) continue;
        seenSyms.add(key);
        deduped.push(item);
      }
      list = deduped;
    }

    // 2) Transition type filter (bypass default NEW/FLIP hide when Pre-Move Building is active)
    if (!buildingSelected) {
      if (typeFilter === "new_flip") {
        list = list.filter(
          (e) =>
            (e.transition === "entered" || e.transition === "flipped") &&
            (e.transition as string) !== "building"
        );
      } else if (typeFilter === "entered" || typeFilter === "flipped") {
        list = list.filter((e) => e.transition === typeFilter);
      } else if (typeFilter !== "all") {
        list = list.filter((e) => e.transition === typeFilter);
      }
    }

    // 3) Direction filter
    if (dirFilter !== "all") {
      list = list.filter((e) => e.direction === dirFilter);
    }

    // 4) Quant filters (AND across selected active filters; regime pills OR with each other)
    if (quantFilters.size > 0) {
      const regimeTargets: RegimeKey[] = [];
      for (const r of ["coil", "trend", "squeeze_stress", "chop"] as RegimeKey[]) {
        if (quantFilters.has(r)) regimeTargets.push(r);
      }
      list = list.filter((e) => {
        if (quantFilters.has("actionable")) {
          // STRICT separation: NEVER allow unconfirmed BUILDING cards under Actionable even if evLcb > 0
          if (e.transition === "building" || e.isActionable !== true) return false;
        }
        if (buildingSelected) {
          const isBuilding =
            (e.coin?.signal_state?.pre_move_stage === "building" || e.transition === "building") &&
            !e.isActionable;
          if (!isBuilding) return false;
        }
        if (quantFilters.has("igniting")) {
          const ignStatus =
            e.ignitionStatus ??
            e.coin?.setup_ranking?.ignition_status ??
            e.coin?.signal_state?.ignition_status;
          if (ignStatus !== "igniting") return false;
        }
        if (regimeTargets.length > 0 && !regimeTargets.includes(e.dominantRegime)) {
          return false;
        }
        if (quantFilters.has("whale_gt_retail")) {
          const w = e.whaleRetailDivergence ?? e.coin?.derivatives?.whale_retail_divergence;
          if (!isFiniteNumber(w) || w <= 0) return false;
        }
        if (quantFilters.has("negative_funding")) {
          const f = e.fundingRate ?? e.coin?.derivatives?.funding_rate;
          if (!isFiniteNumber(f) || f >= 0) return false;
        }
        return true;
      });
    }

    // 5) Compact symbol search
    const q = searchText.trim().toUpperCase();
    if (q) {
      list = list.filter((e) => e.symbol.toUpperCase().includes(q));
    }

    // 6) Sort mode: Best Rank vs Latest
    if (sortMode === "best_rank") {
      list = [...list].sort((a, b) => {
        const ra = isFiniteNumber(a.setupRank) ? a.setupRank : Number.POSITIVE_INFINITY;
        const rb = isFiniteNumber(b.setupRank) ? b.setupRank : Number.POSITIVE_INFINITY;
        if (ra !== rb) return ra - rb;
        const sa = isFiniteNumber(a.setupScore) ? a.setupScore : -1;
        const sb = isFiniteNumber(b.setupScore) ? b.setupScore : -1;
        if (sa !== sb) return sb - sa;
        return b.timestampMs - a.timestampMs;
      });
    }

    return list;
  }, [
    entries,
    hydrateEntry,
    activeBuildingEntries,
    dedupeLatest,
    typeFilter,
    dirFilter,
    sortMode,
    quantFilters,
    searchText,
  ]);

  const activeTelegramPositions = React.useMemo<TelegramActivePosition[]>(() => {
    const raw = telegramHistory?.active_positions;
    return Array.isArray(raw) ? raw : [];
  }, [telegramHistory]);

  const activeTelegramKeys = React.useMemo(() => {
    const set = new Set<string>();
    for (const pos of activeTelegramPositions) {
      if (!pos?.symbol || !pos?.timeframe) continue;
      set.add(`${pos.symbol.toUpperCase()}:${pos.timeframe.toLowerCase()}`);
    }
    return set;
  }, [activeTelegramPositions]);

  const filteredTelegramPositions = React.useMemo(() => {
    let list = activeTelegramPositions;
    if (dirFilter !== "all") {
      list = list.filter((pos) => pos.direction === dirFilter);
    }
    const q = searchText.trim().toUpperCase();
    if (q) {
      list = list.filter((pos) => pos.symbol.toUpperCase().includes(q));
    }
    return list;
  }, [activeTelegramPositions, dirFilter, searchText]);

  const isTelegramTab = typeFilter === "telegram";

  const totalPoolCount = isTelegramTab
    ? activeTelegramPositions.length
    : quantFilters.has("building")
      ? Math.max(entries.length, filteredEntries.length)
      : entries.length;

  const displayedCount = isTelegramTab
    ? filteredTelegramPositions.length
    : filteredEntries.length;

  const computeElapsedSeconds = (entry: SignalTransitionEntry): number | null => {
    if (isFiniteNumber(entry.activeAgeSeconds)) {
      return entry.activeAgeSeconds;
    }
    if (entry.enteredAt) {
      const parsed = Date.parse(entry.enteredAt);
      if (Number.isFinite(parsed)) {
        return Math.max(0, Math.floor((Date.now() - parsed) / 1000));
      }
    }
    return null;
  };

  return (
    <section
      data-testid="signal-transition-feed"
      aria-label={tx("إشارات حية الآن", "Live Signal Transitions")}
      className="border-b border-border bg-surface px-3 py-1.5 shrink-0"
    >
      <div className="flex items-center justify-between gap-2 text-xs">
        <button
          type="button"
          data-testid="transition-feed-toggle"
          aria-expanded={expanded}
          onClick={() => setExpanded((v) => !v)}
          className="inline-flex items-center gap-1.5 font-semibold text-text hover:text-accent transition-colors whitespace-nowrap"
        >
          <Radio
            className={`w-3.5 h-3.5 ${
              displayedCount > 0 ? "text-emerald-500 animate-pulse" : "text-muted"
            }`}
          />
          <span>{tx("إشارات حية الآن", "Live Signal Transitions")}</span>
          <span
            dir="ltr"
            data-testid="transition-feed-count"
            className={`px-1.5 py-0.5 rounded-full font-mono tabular-nums text-[10px] font-bold ${
              displayedCount > 0
                ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/35"
                : "bg-surface-2 text-muted border border-border"
            }`}
          >
            {isFiltered ? `${displayedCount} / ${totalPoolCount}` : `${displayedCount}`}
          </span>
          {expanded ? (
            <ChevronUp className="w-3.5 h-3.5 text-muted" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5 text-muted" />
          )}
        </button>

        <div className="flex items-center gap-1.5 shrink-0">
          {isFiltered && (
            <button
              type="button"
              data-testid="transition-filter-reset"
              onClick={resetFilters}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-border bg-surface-2 text-[11px] font-medium text-accent hover:border-accent transition-colors whitespace-nowrap"
            >
              <RotateCcw className="w-3 h-3" />
              <span>{tx("إعادة ضبط", "Reset")}</span>
            </button>
          )}
          <button
            type="button"
            data-testid="transition-feed-chime-toggle"
            aria-pressed={chimeEnabled}
            onClick={toggleChime}
            title={tx(
              "تنبيه صوتي ناعم عند دخول/انقلاب إشارة قابلة للتنفيذ",
              "Soft audio chime when a new actionable signal enters or flips"
            )}
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-medium transition-colors whitespace-nowrap ${
              chimeEnabled
                ? "border-accent/45 bg-accent/15 text-accent"
                : "border-border bg-surface-2 text-muted hover:text-text"
            }`}
          >
            {chimeEnabled ? <Bell className="w-3 h-3" /> : <BellOff className="w-3 h-3" />}
            <span className="hidden sm:inline">
              {chimeEnabled ? tx("الصوت مفعّل", "Chime ON") : tx("تنبيه صوتي", "Chime OFF")}
            </span>
          </button>

          {entries.length > 0 && (
            <button
              type="button"
              data-testid="transition-feed-clear"
              onClick={clearEntries}
              title={tx("مسح السجل", "Clear feed")}
              className="inline-flex items-center justify-center p-1 rounded-md border border-border bg-surface-2 text-muted hover:text-down transition-colors"
              aria-label={tx("مسح سجل الإشارات", "Clear signal transitions")}
            >
              <Trash2 className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      {expanded && (
        <div className="mt-1.5 space-y-1.5">
          {/* Full Quant-Style Filter Bar */}
          <div
            data-testid="transition-filter-bar"
            className="flex flex-wrap items-center gap-1.5 text-[10px]"
          >
            {/* Transition Type */}
            <div className="inline-flex items-center rounded-md border border-border bg-surface-2 p-0.5">
              {(
                [
                  { id: "new_flip", ar: "جديد/انقلاب", en: "NEW / FLIP" },
                  { id: "all", ar: "الكل", en: "All" },
                  { id: "entered", ar: "جديد", en: "NEW" },
                  { id: "flipped", ar: "انقلاب", en: "FLIP" },
                  { id: "exited", ar: "خروج", en: "EXIT" },
                ] as const
              ).map((t) => {
                const active = typeFilter === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    data-testid={`transition-type-${t.id}`}
                    aria-pressed={active}
                    onClick={() => setTypeFilter(t.id)}
                    className={`px-1.5 py-0.5 rounded font-semibold transition-colors whitespace-nowrap ${
                      active ? "bg-accent text-white" : "text-muted hover:text-text"
                    }`}
                  >
                    {locale === "ar" ? t.ar : t.en}
                  </button>
                );
              })}
              <button
                type="button"
                data-testid="transition-type-telegram"
                aria-pressed={typeFilter === "telegram"}
                onClick={() => setTypeFilter("telegram")}
                className={`px-1.5 py-0.5 rounded font-semibold transition-colors whitespace-nowrap ${
                  typeFilter === "telegram"
                    ? "bg-sky-500 text-white"
                    : "text-muted hover:text-text"
                }`}
              >
                {locale === "ar"
                  ? `✈️ تيليجرام (${activeTelegramPositions.length})`
                  : `✈️ Telegram (${activeTelegramPositions.length})`}
              </button>
            </div>

            {/* Direction */}
            <div className="inline-flex items-center rounded-md border border-border bg-surface-2 p-0.5">
              {(
                [
                  { id: "all", ar: "الكل", en: "All" },
                  { id: "long", ar: "▲ شراء", en: "▲ Long" },
                  { id: "short", ar: "▼ بيع", en: "▼ Short" },
                ] as const
              ).map((d) => {
                const active = dirFilter === d.id;
                const activeClass =
                  d.id === "long"
                    ? "bg-emerald-500/20 text-emerald-700 dark:text-emerald-400"
                    : d.id === "short"
                      ? "bg-rose-500/20 text-rose-700 dark:text-rose-400"
                      : "bg-accent text-white";
                return (
                  <button
                    key={d.id}
                    type="button"
                    data-testid={`transition-dir-${d.id}`}
                    aria-pressed={active}
                    onClick={() => setDirFilter(d.id)}
                    className={`px-1.5 py-0.5 rounded font-semibold transition-colors whitespace-nowrap ${
                      active ? activeClass : "text-muted hover:text-text"
                    }`}
                  >
                    {locale === "ar" ? d.ar : d.en}
                  </button>
                );
              })}
            </div>

            {/* Deduplication Mode Toggle */}
            <div className="inline-flex items-center rounded-md border border-border bg-surface-2 p-0.5">
              <button
                type="button"
                data-testid="transition-dedupe-latest"
                aria-pressed={dedupeLatest}
                onClick={() => setDedupeLatest(true)}
                className={`px-1.5 py-0.5 rounded font-semibold transition-colors whitespace-nowrap ${
                  dedupeLatest ? "bg-accent text-white" : "text-muted hover:text-text"
                }`}
              >
                {tx("أحدث إشارة لكل عملة", "Latest / Symbol")}
              </button>
              <button
                type="button"
                data-testid="transition-dedupe-timeline"
                aria-pressed={!dedupeLatest}
                onClick={() => setDedupeLatest(false)}
                className={`px-1.5 py-0.5 rounded font-semibold transition-colors whitespace-nowrap ${
                  !dedupeLatest ? "bg-accent text-white" : "text-muted hover:text-text"
                }`}
              >
                {tx("السجل الكامل", "Full Timeline")}
              </button>
            </div>

            {/* Sort Toggle: Best Rank vs Latest */}
            <div className="inline-flex items-center rounded-md border border-border bg-surface-2 p-0.5">
              <button
                type="button"
                data-testid="transition-sort-best_rank"
                aria-pressed={sortMode === "best_rank"}
                onClick={() => setSortMode("best_rank")}
                className={`px-1.5 py-0.5 rounded font-semibold transition-colors whitespace-nowrap ${
                  sortMode === "best_rank" ? "bg-accent text-white" : "text-muted hover:text-text"
                }`}
              >
                {tx("الأقوى ترتيباً", "Best Rank")}
              </button>
              <button
                type="button"
                data-testid="transition-sort-latest"
                aria-pressed={sortMode === "latest"}
                onClick={() => setSortMode("latest")}
                className={`px-1.5 py-0.5 rounded font-semibold transition-colors whitespace-nowrap ${
                  sortMode === "latest" ? "bg-accent text-white" : "text-muted hover:text-text"
                }`}
              >
                {tx("الأحدث", "Latest")}
              </button>
            </div>

            {/* Compact Symbol Search */}
            <div className="relative">
              <Search className="w-2.5 h-2.5 text-muted absolute start-1.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                data-testid="transition-search-input"
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder={tx("رمز…", "Symbol…")}
                aria-label={tx("بحث في التحولات", "Filter transitions by symbol")}
                className="ps-5 pe-2 py-0.5 w-24 sm:w-28 rounded-md border border-border bg-surface-2 text-[10px] font-mono text-text placeholder:text-muted outline-none focus:border-accent"
              />
            </div>

            {/* Quant Filter Pills */}
            <div className="flex items-center gap-1 overflow-x-auto no-scrollbar max-w-full">
              {QUANT_FILTER_PILLS.map((pill) => {
                const active = quantFilters.has(pill.id);
                return (
                  <button
                    key={pill.id}
                    type="button"
                    data-testid={`transition-qfilter-${pill.id}`}
                    aria-pressed={active}
                    onClick={() => toggleQuantFilter(pill.id)}
                    className={`px-2 py-0.5 rounded-full border font-medium whitespace-nowrap transition-colors ${
                      active
                        ? "border-accent bg-accent/15 text-accent font-semibold"
                        : "border-border bg-surface-2 text-muted hover:text-text"
                    }`}
                  >
                    {locale === "ar" ? pill.labelAr : pill.labelEn}
                  </button>
                );
              })}
            </div>
          </div>

          {isTelegramTab ? (
            filteredTelegramPositions.length === 0 ? (
              <p className="text-[11px] text-muted py-1" data-testid="telegram-history-empty">
                {activeTelegramPositions.length === 0
                  ? tx(
                      "لا توجد إشارات تيليجرام نشطة حالياً — الإشارات المغلقة محفوظة كردود داخل تيليجرام.",
                      "No active Telegram signals — closed exits stay archived as replies in Telegram."
                    )
                  : tx(
                      "لا توجد إشارات تيليجرام نشطة مطابقة للفلاتر المحددة.",
                      "No active Telegram signals match the active filters."
                    )}
              </p>
            ) : (
              <div
                data-testid="telegram-history-list"
                className="flex items-stretch gap-2 overflow-x-auto no-scrollbar pb-0.5"
              >
                {filteredTelegramPositions.map((pos) => {
                  const liveCoin = liveCoinMap.get(pos.symbol.toUpperCase()) ?? null;
                  const regMeta = pos.dominant_regime ? getRegimeMeta(pos.dominant_regime) : null;
                  const confBadge = pos.confluence_tier
                    ? getConfluenceBadge(pos.confluence_tier, locale)
                    : null;
                  const inWl = watchlistSymbols.has(pos.symbol.toUpperCase());
                  const sentIso = pos.sent_at ?? pos.entered_at;

                  const sentTimeStr = (() => {
                    if (!sentIso) return "—";
                    const parsed = Date.parse(sentIso);
                    if (!Number.isFinite(parsed)) return "—";
                    return new Date(parsed).toLocaleTimeString(
                      locale === "ar" ? "ar-EG" : "en-US",
                      { hour: "2-digit", minute: "2-digit", hour12: false }
                    );
                  })();

                  const dirBadgeClass =
                    pos.direction === "long"
                      ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/35"
                      : pos.direction === "short"
                        ? "bg-rose-500/15 text-rose-700 dark:text-rose-400 border-rose-500/35"
                        : "bg-surface text-muted border-border";

                  const showRank = isFiniteNumber(pos.setup_rank);
                  const entryPx =
                    isFiniteNumber(pos.entry_price) && pos.entry_price > 0
                      ? pos.entry_price
                      : null;
                  const livePrice =
                    liveCoin && isFiniteNumber(liveCoin.price) && liveCoin.price > 0
                      ? liveCoin.price
                      : isFiniteNumber(pos.current_price) && pos.current_price > 0
                        ? pos.current_price
                        : null;
                  const heldSec = isFiniteNumber(pos.held_sec)
                    ? pos.held_sec
                    : (() => {
                        const parsed = sentIso ? Date.parse(sentIso) : Number.NaN;
                        if (!Number.isFinite(parsed)) return null;
                        return Math.max(0, Math.floor((Date.now() - parsed) / 1000));
                      })();

                  const computedLiveDelta = computePlausibleReturnPct(
                    entryPx,
                    livePrice,
                    null,
                    pos.direction ?? "neutral",
                    heldSec
                  );
                  const displayDeltaPct = isFiniteNumber(pos.delta_pct)
                    ? Math.abs(pos.delta_pct) < 1e-6 && computedLiveDelta !== null
                      ? computedLiveDelta
                      : pos.delta_pct
                    : computedLiveDelta;

                  const peakPct = (() => {
                    const backendPeak = isFiniteNumber(pos.peak_pct) ? pos.peak_pct : null;
                    if (backendPeak !== null && displayDeltaPct !== null) {
                      return Math.max(backendPeak, displayDeltaPct);
                    }
                    return backendPeak ?? displayDeltaPct;
                  })();

                  const effectivePhase =
                    pos.phase ?? (pos.trailing_armed ? "runner" : "developing");
                  const phaseBadgeMeta =
                    effectivePhase === "climax"
                      ? {
                          label: tx("🔥 ذروة إنهاك", "🔥 Climax"),
                          className:
                            "border-rose-500/45 bg-rose-500/15 text-rose-700 dark:text-rose-300",
                        }
                      : effectivePhase === "runner"
                        ? {
                            label: tx("🚀 زخم ممتد", "🚀 Runner"),
                            className:
                              "border-amber-500/45 bg-amber-500/15 text-amber-700 dark:text-amber-300",
                          }
                        : effectivePhase === "free_roll"
                          ? {
                              label: tx("🛡️ تعادل محمي", "🛡️ Free-Roll"),
                              className:
                                "border-sky-500/45 bg-sky-500/15 text-sky-700 dark:text-sky-300",
                            }
                          : {
                              label: tx("⏳ قيد التطوّر", "⏳ Developing"),
                              className:
                                "border-border bg-surface text-muted",
                            };
                  const liveStopPrice =
                    isFiniteNumber(pos.active_stop_price) && pos.active_stop_price > 0
                      ? pos.active_stop_price
                      : isFiniteNumber(pos.trail_stop_price) && pos.trail_stop_price > 0
                        ? pos.trail_stop_price
                        : isFiniteNumber(pos.stop_price) && pos.stop_price > 0
                          ? pos.stop_price
                          : null;
                  const stopLabel =
                    effectivePhase === "runner" || effectivePhase === "climax"
                      ? tx("Trail", "Trail")
                      : tx("SL", "SL");
                  const exhScore = isFiniteNumber(pos.exhaustion_score)
                    ? pos.exhaustion_score
                    : null;
                  const exhPct =
                    exhScore !== null && exhScore > 0 ? Math.round(exhScore * 100) : null;
                  const exhPrefix =
                    pos.direction === "short" ? tx("إنهاك قاع", "Bot Exh") : tx("إنهاك قمة", "Top Exh");

                  return (
                    <div
                      key={`${pos.symbol}:${pos.timeframe}`}
                      data-testid={`telegram-active-entry-${pos.symbol}`}
                      onClick={() => onSelectSymbol(pos.symbol)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          onSelectSymbol(pos.symbol);
                        }
                      }}
                      className="shrink-0 min-w-[260px] max-w-[310px] rounded-lg border border-sky-500/30 bg-surface-2 hover:border-sky-400/70 p-2 text-[11px] space-y-1 cursor-pointer transition-colors"
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <div className="flex items-center gap-1 min-w-0">
                          {showRank && (
                            <span
                              dir="ltr"
                              data-testid={`telegram-rank-${pos.symbol}`}
                              className={`px-1 py-0.2 rounded border font-mono text-[9px] font-bold shrink-0 ${
                                (pos.setup_rank as number) <= 3
                                  ? "border-accent/50 bg-accent/15 text-accent"
                                  : "border-border bg-surface text-muted"
                              }`}
                            >
                              #{pos.setup_rank}
                            </span>
                          )}
                          <span dir="ltr" className="font-mono font-bold text-text truncate">
                            {pos.symbol}
                          </span>
                          <span dir="ltr" className="text-[10px] font-mono text-muted">
                            {pos.timeframe}
                          </span>
                        </div>
                        <span
                          dir="ltr"
                          className="text-[10px] font-mono tabular-nums text-muted shrink-0"
                        >
                          {sentTimeStr}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-1">
                        <span
                          data-testid={`telegram-badge-${pos.symbol}-active`}
                          className="px-1.5 py-0.5 rounded border border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 text-[9px] font-bold whitespace-nowrap"
                        >
                          {tx("✈️ نشطة", "✈️ ACTIVE")}
                        </span>
                        {pos.direction && (
                          <span
                            className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold whitespace-nowrap ${dirBadgeClass}`}
                          >
                            {pos.direction === "long"
                              ? tx("▲ شراء", "▲ Long")
                              : pos.direction === "short"
                                ? tx("▼ بيع", "▼ Short")
                                : tx("● محايد", "● Neutral")}
                          </span>
                        )}
                        <span
                          data-testid={`telegram-phase-${pos.symbol}`}
                          className={`px-1.5 py-0.5 rounded border text-[9px] font-bold whitespace-nowrap ${phaseBadgeMeta.className}`}
                        >
                          {phaseBadgeMeta.label}
                        </span>
                      </div>

                      {(confBadge || pos.setup_archetype || regMeta) && (
                        <div className="flex flex-wrap items-center gap-1 text-[9px]">
                          {confBadge && (
                            <span
                              className={`px-1.5 py-0.5 rounded border font-medium whitespace-nowrap ${confBadge.className}`}
                            >
                              {confBadge.shortLabel}
                            </span>
                          )}
                          {pos.setup_archetype && (
                            <span className="px-1.5 py-0.5 rounded bg-surface border border-border text-text font-medium whitespace-nowrap">
                              {getArchetypeLabel(pos.setup_archetype, locale)}
                            </span>
                          )}
                          {regMeta && (
                            <span
                              className={`px-1.5 py-0.5 rounded-full border font-medium whitespace-nowrap ${regMeta.pillClass}`}
                            >
                              {locale === "ar" ? regMeta.labelAr : regMeta.labelEn}
                            </span>
                          )}
                        </div>
                      )}

                      <div className="flex items-center justify-between gap-2 text-[10px] font-mono tabular-nums text-muted">
                        <span dir="ltr">
                          {tx("الدخول", "Entry")}{" "}
                          <span className="text-text font-semibold">
                            {formatTelegramPrice(entryPx)}
                          </span>
                        </span>
                        <span
                          dir="ltr"
                          data-testid={`telegram-delta-${pos.symbol}`}
                          className={
                            displayDeltaPct === null
                              ? "text-muted"
                              : displayDeltaPct > 0
                                ? "text-up font-semibold"
                                : displayDeltaPct < 0
                                  ? "text-down font-semibold"
                                  : "text-muted"
                          }
                        >
                          {displayDeltaPct !== null
                            ? `${displayDeltaPct > 0 ? "+" : ""}${displayDeltaPct.toFixed(2)}%`
                            : "—"}
                        </span>
                      </div>

                      {(liveStopPrice !== null || exhPct !== null) && (
                        <div className="flex items-center justify-between gap-2 text-[10px] font-mono tabular-nums text-muted">
                          {liveStopPrice !== null ? (
                            <span dir="ltr" data-testid={`telegram-stop-${pos.symbol}`}>
                              {stopLabel}{" "}
                              <span className="text-text font-medium">
                                {formatTelegramPrice(liveStopPrice)}
                              </span>
                            </span>
                          ) : (
                            <span />
                          )}
                          {exhPct !== null && (
                            <span
                              dir="ltr"
                              data-testid={`telegram-exhaustion-${pos.symbol}`}
                              className={
                                exhPct >= 65
                                  ? "text-rose-600 dark:text-rose-400 font-semibold"
                                  : exhPct >= 45
                                    ? "text-amber-600 dark:text-amber-300 font-semibold"
                                    : "text-muted"
                              }
                            >
                              {exhPrefix} {exhPct}%
                            </span>
                          )}
                        </div>
                      )}

                      <div className="flex items-center justify-between gap-2 text-[10px] font-mono tabular-nums text-muted">
                        <span className="inline-flex items-center gap-1.5">
                          <span
                            data-testid={`telegram-hold-${pos.symbol}`}
                            className="inline-flex items-center gap-0.5"
                          >
                            <Clock className="w-2.5 h-2.5" />
                            <span>{formatActiveDuration(heldSec, locale)}</span>
                          </span>
                          {peakPct !== null && peakPct > 0 && (
                            <span
                              dir="ltr"
                              data-testid={`telegram-peak-${pos.symbol}`}
                              className="text-up font-medium"
                            >
                              {tx("قمة", "Peak")} +{peakPct.toFixed(2)}%
                            </span>
                          )}
                        </span>
                        {isFiniteNumber(pos.lcb_atr) ? (
                          <span className={pos.lcb_atr > 0 ? "text-up" : "text-muted"}>
                            LCB {formatSignedAtr(pos.lcb_atr, 2)}
                          </span>
                        ) : isFiniteNumber(pos.ev_atr) ? (
                          <span>EV {formatSignedAtr(pos.ev_atr, 2)}</span>
                        ) : null}
                      </div>

                      <div className="flex items-center justify-end gap-1 pt-0.5 border-t border-border/60">
                        <button
                          type="button"
                          data-testid={`telegram-watchlist-btn-${pos.symbol}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            if (inWl) {
                              removeFromWatchlist(pos.symbol);
                              toast.add({
                                title: tx(
                                  `تمت إزالة ${pos.symbol} من المراقبة`,
                                  `Removed ${pos.symbol} from Watchlist`
                                ),
                                type: "info",
                              });
                            } else {
                              addToWatchlist(pos.symbol);
                              toast.add({
                                title: tx(
                                  `تمت إضافة ${pos.symbol} للمراقبة`,
                                  `Added ${pos.symbol} to Watchlist`
                                ),
                                type: "success",
                              });
                            }
                          }}
                          className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border text-[10px] font-semibold transition-colors ${
                            inWl
                              ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 hover:bg-rose-500/20 hover:text-rose-400 hover:border-rose-500/40"
                              : "border-border bg-surface text-muted hover:text-text hover:border-accent"
                          }`}
                        >
                          {inWl ? (
                            <Check className="w-2.5 h-2.5" />
                          ) : (
                            <Plus className="w-2.5 h-2.5" />
                          )}
                          <span>{inWl ? tx("مراقبة", "Watching") : tx("مراقبة", "Watchlist")}</span>
                        </button>
                        <button
                          type="button"
                          data-testid={`telegram-ai-btn-${pos.symbol}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            onAnalyzeWithAI(pos.symbol, liveCoin);
                          }}
                          className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-accent hover:bg-accent-hover text-white text-[10px] font-semibold transition-colors"
                        >
                          <Sparkles className="w-2.5 h-2.5" />
                          <span>AI</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )
          ) : totalPoolCount === 0 && filteredEntries.length === 0 ? (
            <p className="text-[11px] text-muted py-1">
              {tx(
                "لا توجد تحولات إشارة جديدة في هذه الجلسة بعد — يتم الرصد تلقائياً مع كل تحديث.",
                "No signal state transitions detected in this session yet — monitoring live refreshes automatically."
              )}
            </p>
          ) : filteredEntries.length === 0 ? (
            <p className="text-[11px] text-muted py-1 flex flex-wrap items-center gap-1.5">
              <span>
                {tx(
                  "لا توجد إشارات مطابقة للفلاتر المحددة حالياً.",
                  "No transitions match the active filters."
                )}
              </span>
              {entries.length > 0 && (
                <button
                  type="button"
                  data-testid="transition-show-all-btn"
                  onClick={() => {
                    setTypeFilter("all");
                    setDirFilter("all");
                    setSortMode("latest");
                    setQuantFilters(new Set());
                    setDedupeLatest(false);
                    setSearchText("");
                  }}
                  className="text-accent hover:underline font-semibold whitespace-nowrap cursor-pointer"
                >
                  {tx(
                    `عرض كل ${entries.length} إشارات`,
                    `Show all ${entries.length} transitions`
                  )}
                </button>
              )}
            </p>
          ) : (
            <div className="flex items-stretch gap-2 overflow-x-auto no-scrollbar pb-0.5">
              {filteredEntries.map((entry) => {
                const regMeta = getRegimeMeta(entry.dominantRegime);
                const regPctText = isFiniteNumber(entry.dominantRegimeProb)
                  ? formatNullablePercent(entry.dominantRegimeProb * 100, 0, false)
                  : "—";
                const displayTimestampMs = (() => {
                  const stickyIso =
                    entry.transition === "building"
                      ? entry.buildingEnteredAt ?? entry.enteredAt
                      : entry.enteredAt;
                  if (stickyIso) {
                    const parsed = Date.parse(stickyIso);
                    if (Number.isFinite(parsed)) return parsed;
                  }
                  return entry.timestampMs;
                })();
                const timeStr = new Date(displayTimestampMs).toLocaleTimeString(
                  locale === "ar" ? "ar-EG" : "en-US",
                  { hour: "2-digit", minute: "2-digit", hour12: false }
                );
                const driverLabel = entry.topDriverFeature
                  ? getFeatureLabel(entry.topDriverFeature, locale, {
                      label_ar: entry.topDriverLabelAr ?? undefined,
                      label_en: entry.topDriverLabelEn ?? undefined,
                    })
                  : null;
                const elapsedSec = computeElapsedSeconds(entry);
                const hasEntryPrice = isFiniteNumber(entry.entryPrice) && entry.entryPrice > 0;
                const liveCoinPrice =
                  isFiniteNumber(entry.coin?.price) && entry.coin.price > 0
                    ? entry.coin.price
                    : null;
                const retPct = computePlausibleReturnPct(
                  entry.entryPrice,
                  liveCoinPrice,
                  entry.returnSinceEntryPct,
                  entry.direction,
                  elapsedSec
                );
                const inWl = watchlistSymbols.has(entry.symbol.toUpperCase());

                const dirBadgeClass =
                  entry.direction === "long"
                    ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/35"
                    : entry.direction === "short"
                      ? "bg-rose-500/15 text-rose-700 dark:text-rose-400 border-rose-500/35"
                      : "bg-surface text-muted border-border";

                const trBadgeClass =
                  entry.transition === "entered"
                    ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"
                    : entry.transition === "flipped"
                      ? "border-cyan-500/40 bg-cyan-500/15 text-cyan-700 dark:text-cyan-300"
                      : entry.transition === "building"
                        ? "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/35"
                        : "border-border bg-surface text-muted";

                const trBadgeTitle =
                  entry.transition === "building"
                    ? tx("بانتظار التأكيد — للمراقبة فقط", "Awaiting confirmation — watch only")
                    : undefined;

                const rankVal =
                  entry.transition === "exited" || entry.direction === "neutral"
                    ? null
                    : isFiniteNumber(entry.setupRank)
                      ? entry.setupRank
                      : null;
                const ignStatus = entry.ignitionStatus ?? null;
                const ignBadge = ignStatus ? getIgnitionBadge(ignStatus, locale) : null;
                const archVal = entry.setupArchetype ?? null;
                const confTier = entry.confluenceTier ?? null;
                const confBadge = confTier ? getConfluenceBadge(confTier, locale) : null;

                return (
                  <div
                    key={entry.key}
                    data-testid={`transition-entry-${entry.symbol}-${entry.transition}`}
                    onClick={() => onSelectSymbol(entry.symbol)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        onSelectSymbol(entry.symbol);
                      }
                    }}
                    className="shrink-0 min-w-[255px] max-w-[300px] rounded-lg border border-border bg-surface-2 hover:border-accent/60 p-2 text-[11px] space-y-1 cursor-pointer transition-colors"
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <div className="flex items-center gap-1 min-w-0">
                        {rankVal !== null && (
                          <span
                            dir="ltr"
                            data-testid={`transition-rank-${entry.symbol}`}
                            className={`px-1 py-0.2 rounded border font-mono text-[9px] font-bold shrink-0 ${
                              rankVal <= 3
                                ? "border-accent/50 bg-accent/15 text-accent"
                                : "border-border bg-surface text-muted"
                            }`}
                          >
                            #{rankVal}
                          </span>
                        )}
                        <span dir="ltr" className="font-mono font-bold text-text truncate">
                          {entry.symbol}
                        </span>
                        <span dir="ltr" className="text-[10px] font-mono text-muted">
                          {entry.timeframe}
                        </span>
                        <span
                          title={trBadgeTitle}
                          data-testid={`transition-badge-${entry.symbol}`}
                          className={`px-1 py-0.2 rounded border text-[9px] font-bold whitespace-nowrap ${trBadgeClass}`}
                        >
                          {entry.transition === "entered"
                            ? tx("مؤكد · جديد", "CONFIRMED · NEW")
                            : entry.transition === "flipped"
                              ? tx("انقلاب", "FLIP")
                              : entry.transition === "building"
                                ? tx("مراقبة · تشكّل", "WATCH · BUILDING")
                                : tx("خروج", "EXIT")}
                        </span>
                        {activeTelegramKeys.has(
                          `${entry.symbol.toUpperCase()}:${entry.timeframe.toLowerCase()}`
                        ) && (
                          <span
                            data-testid={`transition-tg-sent-${entry.symbol}`}
                            title={tx(
                              "تم إرسال هذه الإشارة إلى تيليجرام",
                              "Alert sent to Telegram"
                            )}
                            className="px-1 py-0.2 rounded border border-sky-500/35 bg-sky-500/15 text-sky-700 dark:text-sky-300 text-[9px] font-semibold whitespace-nowrap shrink-0"
                          >
                            {tx("✈️ أُرسلت", "✈️ Sent")}
                          </span>
                        )}
                      </div>
                      <span
                        dir="ltr"
                        className="text-[10px] font-mono tabular-nums text-muted shrink-0"
                      >
                        {timeStr}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1">
                      <span
                        className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold whitespace-nowrap ${dirBadgeClass}`}
                      >
                        {entry.direction === "long"
                          ? tx("▲ شراء", "▲ Long")
                          : entry.direction === "short"
                            ? tx("▼ بيع", "▼ Short")
                            : tx("● محايد", "● Neutral")}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded-full border text-[10px] font-medium whitespace-nowrap ${regMeta.pillClass}`}
                      >
                        {locale === "ar" ? regMeta.labelAr : regMeta.labelEn}{" "}
                        <span dir="ltr" className="font-mono">
                          {regPctText}
                        </span>
                      </span>
                      {ignBadge && (
                        <span
                          data-testid={`transition-ignition-${entry.symbol}`}
                          className={`px-1.5 py-0.5 rounded border text-[9px] font-semibold whitespace-nowrap ${ignBadge.className}`}
                        >
                          {ignBadge.label}
                        </span>
                      )}
                    </div>

                    {(archVal || confBadge) && (
                      <div className="flex flex-wrap items-center gap-1 text-[9px]">
                        {archVal && (
                          <span className="px-1.5 py-0.5 rounded bg-surface border border-border text-text font-medium whitespace-nowrap">
                            {getArchetypeLabel(archVal, locale)}
                          </span>
                        )}
                        {confBadge && (
                          <span
                            className={`px-1.5 py-0.5 rounded border font-medium whitespace-nowrap ${confBadge.className}`}
                          >
                            {confBadge.shortLabel}
                          </span>
                        )}
                      </div>
                    )}

                    <div className="flex items-center justify-between gap-2 text-[10px] font-mono tabular-nums">
                      <span
                        className={
                          entry.direction === "short"
                            ? "text-down"
                            : entry.direction === "long"
                              ? "text-up"
                              : "text-muted"
                        }
                      >
                        EV {formatSignedAtr(entry.expectedValueAtr, 2)}
                      </span>
                      <span
                        className={
                          entry.evLcb !== null && entry.evLcb > 0 ? "text-up" : "text-muted"
                        }
                      >
                        LCB {formatSignedAtr(entry.evLcb, 2)}
                      </span>
                    </div>

                    {hasEntryPrice && (
                      <div
                        data-testid={`transition-entry-tracking-${entry.symbol}`}
                        className="flex items-center justify-between gap-2 text-[10px] font-mono tabular-nums text-muted"
                      >
                        <span className="inline-flex items-center gap-0.5">
                          <Clock className="w-2.5 h-2.5" />
                          <span>{formatActiveDuration(elapsedSec, locale)}</span>
                        </span>
                        <span
                          dir="ltr"
                          className={
                            retPct === null
                              ? "text-muted"
                              : retPct > 0
                                ? "text-up font-semibold"
                                : retPct < 0
                                  ? "text-down font-semibold"
                                  : "text-muted"
                          }
                        >
                          {retPct !== null
                            ? `${retPct > 0 ? "+" : ""}${retPct.toFixed(2)}%`
                            : "—"}
                        </span>
                      </div>
                    )}

                    <div className="flex items-center justify-between gap-1.5 pt-0.5 border-t border-border/60">
                      <span className="text-[10px] text-muted truncate flex-1">
                        {driverLabel ?? tx("محرك إحصائي", "Statistical driver")}
                      </span>
                      <div className="inline-flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          data-testid={`transition-watchlist-btn-${entry.symbol}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            if (inWl) {
                              removeFromWatchlist(entry.symbol);
                              toast.add({
                                title: tx(
                                  `تمت إزالة ${entry.symbol} من المراقبة`,
                                  `Removed ${entry.symbol} from Watchlist`
                                ),
                                type: "info",
                              });
                            } else {
                              addToWatchlist(entry.symbol);
                              toast.add({
                                title: tx(
                                  `تمت إضافة ${entry.symbol} للمراقبة`,
                                  `Added ${entry.symbol} to Watchlist`
                                ),
                                type: "success",
                              });
                            }
                          }}
                          title={
                            inWl
                              ? tx("إزالة من قائمة المراقبة", "Remove from watchlist")
                              : tx("+ Watchlist", "+ Watchlist")
                          }
                          aria-label={
                            inWl
                              ? tx("إزالة من قائمة المراقبة", "Remove from watchlist")
                              : tx("إضافة للمراقبة", "+ Watchlist")
                          }
                          className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border text-[10px] font-semibold transition-colors ${
                            inWl
                              ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 hover:bg-rose-500/20 hover:text-rose-400 hover:border-rose-500/40"
                              : "border-border bg-surface text-muted hover:text-text hover:border-accent"
                          }`}
                        >
                          {inWl ? (
                            <Check className="w-2.5 h-2.5" />
                          ) : (
                            <Plus className="w-2.5 h-2.5" />
                          )}
                          <span>{inWl ? tx("مراقبة", "Watching") : tx("مراقبة", "Watchlist")}</span>
                        </button>
                        <button
                          type="button"
                          data-testid={`transition-ai-btn-${entry.symbol}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            onAnalyzeWithAI(entry.symbol, entry.coin);
                          }}
                          className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-accent hover:bg-accent-hover text-white text-[10px] font-semibold transition-colors"
                        >
                          <Sparkles className="w-2.5 h-2.5" />
                          <span>AI</span>
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
