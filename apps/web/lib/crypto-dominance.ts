/**
 * TradingView-aligned CRYPTOCAP Top-125 dominance & market-cap engine.
 *
 * Pure TypeScript, zero network calls, zero fabricated fallbacks.
 * Returns null whenever real market-cap data is missing or invalid.
 */

export const TV_TOP_N = 125;
export const TV_OTHERS_EXCLUDE_COUNT = 10;

export type DominanceTicker =
  | "BTC.D"
  | "ETH.D"
  | "SOL.D"
  | "USDT.D"
  | "USDC.D"
  | "BNB.D"
  | "XRP.D"
  | "DOGE.D"
  | "ADA.D"
  | "TRX.D"
  | "STABLE.D"
  | "OTHERS.D";

export type MarketCapTicker = "TOTAL" | "TOTAL2" | "TOTAL3" | "OTHERS" | "STABLE.C";

export const DOMINANCE_TICKERS: readonly DominanceTicker[] = [
  "BTC.D",
  "ETH.D",
  "SOL.D",
  "USDT.D",
  "USDC.D",
  "BNB.D",
  "XRP.D",
  "DOGE.D",
  "ADA.D",
  "TRX.D",
  "STABLE.D",
  "OTHERS.D",
] as const;

/** Tickers currently supported by the app's existing crypto-indices routing. */
export const CHARTABLE_DOMINANCE_SYMBOLS = new Set<string>([
  "BTC.D",
  "ETH.D",
  "USDT.D",
  "TOTAL",
  "TOTAL2",
  "TOTAL3",
  "OTHERS",
  "OTHERS.D",
]);

export interface MarketCapCoinRow {
  id: string;
  symbol: string;
  name?: string;
  market_cap: number | null | undefined;
  market_cap_rank?: number | null | undefined;
  market_cap_change_percentage_24h?: number | null | undefined;
}

export interface DominanceMetric {
  ticker: DominanceTicker;
  labelEn: string;
  labelAr: string;
  /** Percentage of Top-125 TOTAL market cap (0..100). */
  value: number;
  /** TradingView-aligned 24h relative % change: ((currDom - prevDom) / prevDom) * 100, or null if unavailable. */
  change24hRelPct: number | null;
  /** Implied 24h dominance change in percentage points (pp): currDom - prevDom, or null if unavailable. */
  change24hPp: number | null;
  /** Underlying market cap in USD. */
  marketCapUsd: number;
  /** 24h market-cap % change from upstream provider, or null if unavailable. */
  marketCapChange24hPct: number | null;
  /** Color token hint for proportional fill bars. */
  color: string;
}

export interface MarketCapMetric {
  ticker: MarketCapTicker;
  labelEn: string;
  labelAr: string;
  valueUsd: number;
  change24hPct: number | null;
}

export interface FearGreedSnapshot {
  value: number;
  classification: string;
  classificationAr?: string;
}

export interface CryptoDominanceSnapshot {
  basis: "tv-top-125";
  source: "coingecko_top125" | "coinpaprika_top125" | "custom";
  coinCount: number;
  /** Number of wrapped / liquid-staked / private-credit RWA constituents excluded before selecting Top 125. */
  excludedCount?: number;
  updatedAt: number;
  stale?: boolean;
  /** Aggregate market-cap indices (USD). */
  totalUsd: number;
  total2Usd: number;
  total3Usd: number;
  othersUsd: number;
  stableCapUsd: number;
  /** 24h % change for aggregate caps (computed only when upstream 24h deltas exist). */
  totalChange24hPct: number | null;
  total2Change24hPct: number | null;
  total3Change24hPct: number | null;
  othersChange24hPct: number | null;
  stableCapChange24hPct: number | null;
  /** Individual dominance percentages (0..100), keyed by ticker. */
  dominance: Record<DominanceTicker, DominanceMetric | null>;
  /** Ordered list of non-null dominance metrics for display. */
  metrics: DominanceMetric[];
  /** Aggregate cap cards summary. */
  caps: Record<MarketCapTicker, MarketCapMetric>;
  /** Optional sentiment indicator attached by API route. */
  fearGreed?: FearGreedSnapshot;
}

/**
 * Explicit maintainable exclusion set matching TradingView `CRYPTOCAP` methodology:
 * excludes wrapped, liquid-staked, restaked, yield-bearing stablecoin wrappers, and
 * non-tradable private-credit RWA tokens so market caps are never double-counted.
 */
export const EXCLUDED_DERIVATIVE_IDS = new Set<string>([
  "staked-ether",
  "lido-staked-ether",
  "wrapped-steth",
  "wrapped-lido-staked-ether",
  "wrapped-bitcoin",
  "weth",
  "wrapped-eeth",
  "ether-fi-staked-eth",
  "coinbase-wrapped-btc",
  "coinbase-wrapped-staked-eth",
  "rocket-pool-eth",
  "mantle-staked-ether",
  "cmeth",
  "kelp-dao-restaked-eth",
  "renzo-restaked-eth",
  "lido-staked-sol",
  "jito-staked-sol",
  "marinade-staked-sol",
  "binance-staked-sol",
  "wrapped-beacon-eth",
  "staked-frax-ether",
  "stakewise-v3-oseth",
  "sweth",
  "pufeth",
  "ankreth",
  "tbtc",
  "ignition-fbtc",
  "solv-btc",
  "lombard-staked-btc",
  "susds",
  "staked-usds",
  "ethena-staked-usde",
  "staked-usde",
  "savings-dai",
  "hashnote-usyc",
  "circle-usyc",
  "blackrock-usd-institutional-digital-liquidity-fund",
  "figure-heloc",
  "figr_heloc",
  "figr-heloc",
]);

/** Fallback derivative symbol exclusions when provider IDs use non-CoinGecko slugs. */
export const EXCLUDED_DERIVATIVE_SYMBOLS = new Set<string>([
  "steth",
  "wsteth",
  "wbtc",
  "weth",
  "weeth",
  "eeth",
  "cbbtc",
  "cbeth",
  "reth",
  "meth",
  "cmeth",
  "rseth",
  "ezeth",
  "stsol",
  "jitosol",
  "msol",
  "bnsol",
  "wbeth",
  "sfrxeth",
  "oseth",
  "sweth",
  "pufeth",
  "ankreth",
  "tbtc",
  "fbtc",
  "solvbtc",
  "lbtc",
  "susds",
  "susde",
  "sdai",
  "usyc",
  "buidl",
  "figr_heloc",
]);

/**
 * Returns true if a coin row represents a wrapped/liquid-staked/staked-stable
 * derivative or excluded non-tradable RWA token that TradingView CRYPTOCAP skips.
 */
export function isExcludedConstituent(
  row: MarketCapCoinRow,
  extraExcludedIds?: ReadonlySet<string>
): boolean {
  const id = (row.id ?? "").trim().toLowerCase();
  const sym = (row.symbol ?? "").trim().toLowerCase();
  if (!id && !sym) return false;
  if (id && (EXCLUDED_DERIVATIVE_IDS.has(id) || extraExcludedIds?.has(id))) return true;
  // CoinPaprika slugs follow "<sym>-<slug>" e.g. "steth-lido-staked-ether"
  const strippedCpId = id.replace(/^[a-z0-9_]+-/, "");
  if (
    strippedCpId &&
    (EXCLUDED_DERIVATIVE_IDS.has(strippedCpId) || extraExcludedIds?.has(strippedCpId))
  ) {
    return true;
  }
  return Boolean(sym && EXCLUDED_DERIVATIVE_SYMBOLS.has(sym));
}

/** Well-known USD-pegged stablecoins (explicit IDs prevent colliding with gold tokens like XAUT). */
const STABLECOIN_IDS = new Set<string>([
  "tether",
  "usd-coin",
  "usds",
  "dai",
  "first-digital-usd",
  "ethena-usde",
  "true-usd",
  "paypal-usd",
  "usdd",
  "ripple-usd",
  "global-dollar",
  "usd1-wlfi",
  "falcon-finance",
  "open-usd",
  "bfusd",
  "usdgo",
  "sofiusd",
  "usual-usd",
  "pax-dollar",
  "frax",
  "crvusd",
  "gho",
  "liquity-usd",
  "gemini-dollar",
  "nusd",
  "susd",
  "usdtb",
  "apxusd",
  "usdk",
  "mkusd",
  "dola-borrowing-right",
  "ondo-us-dollar-yield",
  "mountain-protocol-usdm",
]);

/** Fallback symbol match for stablecoins when provider IDs use non-CoinGecko slugs (e.g. CoinPaprika). */
const STABLECOIN_SYMBOLS = new Set<string>([
  "usdt",
  "usdc",
  "usds",
  "dai",
  "fdusd",
  "usde",
  "tusd",
  "pyusd",
  "usdd",
  "rlusd",
  "usdg",
  "usd1",
  "usdf",
  "ousd",
  "bfusd",
  "usdgo",
  "sofid",
  "usd0",
  "usdp",
  "frax",
  "crvusd",
  "gho",
  "lusd",
  "gusd",
  "susd",
  "usdtb",
  "usdy",
  "apxusd",
]);

interface TrackedAssetDef {
  ticker: DominanceTicker;
  symbol: string;
  /** Accepted canonical CoinGecko / CoinPaprika IDs to avoid ticker collisions. */
  ids: readonly string[];
  labelEn: string;
  labelAr: string;
  color: string;
}

const TRACKED_ASSETS: readonly TrackedAssetDef[] = [
  { ticker: "BTC.D", symbol: "btc", ids: ["bitcoin", "btc-bitcoin"], labelEn: "Bitcoin", labelAr: "بيتكوين", color: "#f7931a" },
  { ticker: "ETH.D", symbol: "eth", ids: ["ethereum", "eth-ethereum"], labelEn: "Ethereum", labelAr: "إيثريوم", color: "#627eea" },
  { ticker: "SOL.D", symbol: "sol", ids: ["solana", "sol-solana"], labelEn: "Solana", labelAr: "سولانا", color: "#14b8a6" },
  { ticker: "USDT.D", symbol: "usdt", ids: ["tether", "usdt-tether"], labelEn: "Tether", labelAr: "تيثر", color: "#26a17b" },
  { ticker: "USDC.D", symbol: "usdc", ids: ["usd-coin", "usdc-usd-coin"], labelEn: "USD Coin", labelAr: "يو إس دي كوين", color: "#2775ca" },
  { ticker: "BNB.D", symbol: "bnb", ids: ["binancecoin", "bnb-binance-coin"], labelEn: "BNB", labelAr: "بي إن بي", color: "#f3ba2f" },
  { ticker: "XRP.D", symbol: "xrp", ids: ["ripple", "xrp-xrp"], labelEn: "XRP", labelAr: "ريبل", color: "#64748b" },
  { ticker: "DOGE.D", symbol: "doge", ids: ["dogecoin", "doge-dogecoin"], labelEn: "Dogecoin", labelAr: "دوجكوين", color: "#c2a633" },
  { ticker: "ADA.D", symbol: "ada", ids: ["cardano", "ada-cardano"], labelEn: "Cardano", labelAr: "كاردانو", color: "#3b82f6" },
  { ticker: "TRX.D", symbol: "trx", ids: ["tron", "trx-tron"], labelEn: "TRON", labelAr: "ترون", color: "#ef4444" },
];

export function isStablecoinRow(row: MarketCapCoinRow): boolean {
  const id = (row.id ?? "").trim().toLowerCase();
  const sym = (row.symbol ?? "").trim().toLowerCase();
  if (!id && !sym) return false;
  // Never count excluded staked/yield-bearing wrappers (e.g. sUSDe, sUSDS, sDAI, USYC, BUIDL)
  if (isExcludedConstituent(row)) return false;
  // Explicitly guard gold-backed tokens whose names/tickers resemble USD stables
  if (sym === "xaut" || sym === "paxg" || id.includes("tether-gold") || id.includes("pax-gold")) {
    return false;
  }
  if (id && STABLECOIN_IDS.has(id)) return true;
  // CoinPaprika slugs follow "<sym>-<slug>" e.g. "usdt-tether", "usdc-usd-coin"
  const strippedCpId = id.replace(/^[a-z0-9]+-/, "");
  if (strippedCpId && STABLECOIN_IDS.has(strippedCpId)) return true;
  return Boolean(sym && STABLECOIN_SYMBOLS.has(sym));
}

function matchesTrackedAsset(row: MarketCapCoinRow, def: TrackedAssetDef): boolean {
  const id = (row.id ?? "").trim().toLowerCase();
  const sym = (row.symbol ?? "").trim().toLowerCase();
  if (id && def.ids.includes(id)) return true;
  return sym === def.symbol;
}

/**
 * Given current market cap and 24h % change, infer 24h-ago market cap.
 * Returns null if delta is missing, non-finite, or <= -100%.
 */
function inferPriorCap(cap: number, chgPct: number | null | undefined): number | null {
  if (!Number.isFinite(cap) || cap <= 0) return null;
  if (chgPct == null || !Number.isFinite(chgPct) || chgPct <= -99) return null;
  const denom = 1 + chgPct / 100;
  if (!Number.isFinite(denom) || denom <= 0) return null;
  return cap / denom;
}

function computeGroupPriorCap(rows: readonly MarketCapCoinRow[]): { priorTotal: number; coverage: number } {
  let priorTotal = 0;
  let coveredNow = 0;
  let totalNow = 0;
  for (const r of rows) {
    const cap = Number(r.market_cap ?? 0);
    if (!Number.isFinite(cap) || cap <= 0) continue;
    totalNow += cap;
    const prev = inferPriorCap(cap, r.market_cap_change_percentage_24h);
    if (prev !== null) {
      priorTotal += prev;
      coveredNow += cap;
    }
  }
  const coverage = totalNow > 0 ? coveredNow / totalNow : 0;
  return { priorTotal, coverage };
}

function computeGroupChange24hPct(
  currentTotal: number,
  rows: readonly MarketCapCoinRow[]
): number | null {
  if (!Number.isFinite(currentTotal) || currentTotal <= 0) return null;
  const { priorTotal, coverage } = computeGroupPriorCap(rows);
  // Require at least 85% market-cap coverage with real 24h delta to avoid skewed percentages
  if (coverage < 0.85 || priorTotal <= 0) return null;
  const scaledPrior = priorTotal / coverage;
  return round2(((currentTotal - scaledPrior) / scaledPrior) * 100);
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

/**
 * Compute full TradingView-aligned Top-125 crypto dominance snapshot from raw coin market-cap rows.
 * Returns null if no valid positive market-cap entries exist.
 */
export function computeTop125Dominance(
  rawRows: readonly MarketCapCoinRow[],
  options?: {
    source?: CryptoDominanceSnapshot["source"];
    updatedAt?: number;
    topN?: number;
    fearGreed?: FearGreedSnapshot;
    /** Optional dynamically fetched CoinGecko category exclusions (liquid-staking, wrapped, bridged). */
    extraExcludedIds?: ReadonlySet<string>;
  }
): CryptoDominanceSnapshot | null {
  if (!Array.isArray(rawRows) || rawRows.length === 0) return null;

  const topN = options?.topN ?? TV_TOP_N;
  const seenIds = new Set<string>();
  let excludedCount = 0;

  const dedupedValid = rawRows
    .filter((r) => {
      const cap = Number(r?.market_cap);
      return Number.isFinite(cap) && cap > 0;
    })
    .map((r) => ({
      ...r,
      market_cap: Number(r.market_cap),
      market_cap_change_percentage_24h:
        r.market_cap_change_percentage_24h != null &&
        Number.isFinite(Number(r.market_cap_change_percentage_24h))
          ? Number(r.market_cap_change_percentage_24h)
          : null,
    }))
    .sort((a, b) => (b.market_cap as number) - (a.market_cap as number))
    .filter((r) => {
      const normId = (r.id ?? "").trim().toLowerCase();
      if (normId) {
        if (seenIds.has(normId)) return false;
        seenIds.add(normId);
      }
      if (isExcludedConstituent(r, options?.extraExcludedIds)) {
        excludedCount += 1;
        return false;
      }
      return true;
    });

  const validRows = dedupedValid.slice(0, topN);

  if (validRows.length === 0) return null;

  const totalUsd = validRows.reduce((sum, r) => sum + (r.market_cap as number), 0);
  if (!Number.isFinite(totalUsd) || totalUsd <= 0) return null;

  // Match canonical assets strictly once (highest cap match wins because rows are sorted desc)
  const findAsset = (def: TrackedAssetDef): MarketCapCoinRow | null => {
    const exactId = validRows.find((r) => def.ids.includes((r.id ?? "").trim().toLowerCase()));
    if (exactId) return exactId;
    return validRows.find((r) => matchesTrackedAsset(r, def)) ?? null;
  };

  const btcRow = findAsset(TRACKED_ASSETS[0]);
  const ethRow = findAsset(TRACKED_ASSETS[1]);
  const btcCap = btcRow ? Number(btcRow.market_cap) : 0;
  const ethCap = ethRow ? Number(ethRow.market_cap) : 0;

  const total2Usd = Math.max(0, totalUsd - btcCap);
  const total3Usd = Math.max(0, totalUsd - btcCap - ethCap);

  const othersRows = validRows.slice(TV_OTHERS_EXCLUDE_COUNT);
  const othersUsd = othersRows.reduce((sum, r) => sum + Number(r.market_cap), 0);

  const stableRows = validRows.filter(isStablecoinRow);
  const stableCapUsd = stableRows.reduce((sum, r) => sum + Number(r.market_cap), 0);

  const total2Rows = validRows.filter((r) => r !== btcRow);
  const total3Rows = validRows.filter((r) => r !== btcRow && r !== ethRow);

  const { priorTotal: rawTotalPrior, coverage: totalCov } = computeGroupPriorCap(validRows);
  const scaledTotalPrior = totalCov >= 0.85 && rawTotalPrior > 0 ? rawTotalPrior / totalCov : null;

  const buildSingleDeltas = (
    cap: number,
    rowChg: number | null | undefined
  ): { pp: number | null; relPct: number | null } => {
    if (!scaledTotalPrior || scaledTotalPrior <= 0) return { pp: null, relPct: null };
    const prevCap = inferPriorCap(cap, rowChg);
    if (prevCap === null) return { pp: null, relPct: null };
    const currPct = (cap / totalUsd) * 100;
    const prevPct = (prevCap / scaledTotalPrior) * 100;
    return {
      pp: round4(currPct - prevPct),
      relPct: prevPct > 0 ? round2(((currPct - prevPct) / prevPct) * 100) : null,
    };
  };

  const buildGroupDeltas = (
    cap: number,
    rows: readonly MarketCapCoinRow[]
  ): { pp: number | null; relPct: number | null } => {
    if (!scaledTotalPrior || scaledTotalPrior <= 0) return { pp: null, relPct: null };
    const { priorTotal, coverage } = computeGroupPriorCap(rows);
    if (coverage < 0.85 || priorTotal <= 0) return { pp: null, relPct: null };
    const scaledPrev = priorTotal / coverage;
    const currPct = (cap / totalUsd) * 100;
    const prevPct = (scaledPrev / scaledTotalPrior) * 100;
    return {
      pp: round4(currPct - prevPct),
      relPct: prevPct > 0 ? round2(((currPct - prevPct) / prevPct) * 100) : null,
    };
  };

  const dominance: Record<DominanceTicker, DominanceMetric | null> = {
    "BTC.D": null,
    "ETH.D": null,
    "SOL.D": null,
    "USDT.D": null,
    "USDC.D": null,
    "BNB.D": null,
    "XRP.D": null,
    "DOGE.D": null,
    "ADA.D": null,
    "TRX.D": null,
    "STABLE.D": null,
    "OTHERS.D": null,
  };

  for (const def of TRACKED_ASSETS) {
    const matched = findAsset(def);
    if (!matched) continue;
    const cap = Number(matched.market_cap);
    if (!Number.isFinite(cap) || cap <= 0) continue;
    const chg24 = matched.market_cap_change_percentage_24h ?? null;
    const deltas = buildSingleDeltas(cap, chg24);
    dominance[def.ticker] = {
      ticker: def.ticker,
      labelEn: def.labelEn,
      labelAr: def.labelAr,
      value: round2((cap / totalUsd) * 100),
      change24hRelPct: deltas.relPct,
      change24hPp: deltas.pp,
      marketCapUsd: cap,
      marketCapChange24hPct: chg24 != null ? round2(chg24) : null,
      color: def.color,
    };
  }

  const stableChange24hPct = computeGroupChange24hPct(stableCapUsd, stableRows);
  const stableDeltas = buildGroupDeltas(stableCapUsd, stableRows);
  dominance["STABLE.D"] =
    stableCapUsd > 0
      ? {
          ticker: "STABLE.D",
          labelEn: "Stablecoins",
          labelAr: "العملات المستقرة",
          value: round2((stableCapUsd / totalUsd) * 100),
          change24hRelPct: stableDeltas.relPct,
          change24hPp: stableDeltas.pp,
          marketCapUsd: stableCapUsd,
          marketCapChange24hPct: stableChange24hPct,
          color: "#10b981",
        }
      : null;

  const othersChange24hPct = computeGroupChange24hPct(othersUsd, othersRows);
  const othersDeltas = buildGroupDeltas(othersUsd, othersRows);
  dominance["OTHERS.D"] =
    othersUsd > 0
      ? {
          ticker: "OTHERS.D",
          labelEn: "Others (Ex. Top 10)",
          labelAr: "باقي العملات (عدا أول 10)",
          value: round2((othersUsd / totalUsd) * 100),
          change24hRelPct: othersDeltas.relPct,
          change24hPp: othersDeltas.pp,
          marketCapUsd: othersUsd,
          marketCapChange24hPct: othersChange24hPct,
          color: "#8b5cf6",
        }
      : null;

  const totalChange24hPct = computeGroupChange24hPct(totalUsd, validRows);
  const total2Change24hPct = computeGroupChange24hPct(total2Usd, total2Rows);
  const total3Change24hPct = computeGroupChange24hPct(total3Usd, total3Rows);

  const metrics: DominanceMetric[] = [];
  for (const ticker of DOMINANCE_TICKERS) {
    const m = dominance[ticker];
    if (m) metrics.push(m);
  }

  const caps: Record<MarketCapTicker, MarketCapMetric> = {
    TOTAL: {
      ticker: "TOTAL",
      labelEn: "Total (Top 125)",
      labelAr: "الإجمالي (أفضل 125)",
      valueUsd: totalUsd,
      change24hPct: totalChange24hPct,
    },
    TOTAL2: {
      ticker: "TOTAL2",
      labelEn: "Total Excl. BTC",
      labelAr: "الإجمالي عدا BTC",
      valueUsd: total2Usd,
      change24hPct: total2Change24hPct,
    },
    TOTAL3: {
      ticker: "TOTAL3",
      labelEn: "Total Excl. BTC & ETH",
      labelAr: "الإجمالي عدا BTC وETH",
      valueUsd: total3Usd,
      change24hPct: total3Change24hPct,
    },
    OTHERS: {
      ticker: "OTHERS",
      labelEn: "Others (Rank 11–125)",
      labelAr: "الأخرى (11–125)",
      valueUsd: othersUsd,
      change24hPct: othersChange24hPct,
    },
    "STABLE.C": {
      ticker: "STABLE.C",
      labelEn: "Stablecoins Cap",
      labelAr: "العملات المستقرة",
      valueUsd: stableCapUsd,
      change24hPct: stableChange24hPct,
    },
  };

  return {
    basis: "tv-top-125",
    source: options?.source ?? "coingecko_top125",
    coinCount: validRows.length,
    excludedCount,
    updatedAt: options?.updatedAt ?? Date.now(),
    totalUsd,
    total2Usd,
    total3Usd,
    othersUsd,
    stableCapUsd,
    totalChange24hPct,
    total2Change24hPct,
    total3Change24hPct,
    othersChange24hPct,
    stableCapChange24hPct: stableChange24hPct,
    dominance,
    metrics,
    caps,
    ...(options?.fearGreed ? { fearGreed: options.fearGreed } : {}),
  };
}

/** Format dominance percentage cleanly (`53.41%`), returning `—` for null/non-finite values. */
export function formatDominancePct(value: number | null | undefined, digits = 2): string {
  if (value == null || !Number.isFinite(value)) return "—";
  return `${value.toFixed(digits)}%`;
}

/** Format signed dominance 24h delta (`+0.34%` / `-0.12%`), returning `null` if unavailable. */
export function formatDominanceDelta(valuePp: number | null | undefined, digits = 2): string | null {
  if (valuePp == null || !Number.isFinite(valuePp)) return null;
  const rounded = Object.is(valuePp, -0) ? 0 : valuePp;
  const abs = Math.abs(rounded).toFixed(digits);
  if (abs === (0).toFixed(digits)) return `0.${"0".repeat(digits)}%`;
  return rounded > 0 ? `+${abs}%` : `-${abs}%`;
}

/** Normalize CoinPaprika `/v1/tickers` rows into `MarketCapCoinRow[]`. */
export function normalizeCoinPaprikaTickers(raw: unknown): MarketCapCoinRow[] {
  if (!Array.isArray(raw)) return [];
  const out: MarketCapCoinRow[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const quotes = (obj.quotes as Record<string, unknown> | undefined)?.USD as
      | Record<string, unknown>
      | undefined;
    const mcap = Number(quotes?.market_cap ?? 0);
    if (!Number.isFinite(mcap) || mcap <= 0) continue;
    const rawChg = quotes?.market_cap_change_24h ?? quotes?.percent_change_24h;
    const chg = rawChg != null && Number.isFinite(Number(rawChg)) ? Number(rawChg) : null;
    out.push({
      id: String(obj.id ?? ""),
      symbol: String(obj.symbol ?? ""),
      name: String(obj.name ?? ""),
      market_cap: mcap,
      market_cap_rank: obj.rank != null ? Number(obj.rank) : null,
      market_cap_change_percentage_24h: chg,
    });
  }
  return out;
}
