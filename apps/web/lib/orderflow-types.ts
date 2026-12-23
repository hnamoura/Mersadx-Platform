// Canonical Phase C Orderflow & Market Profile TypeScript Interfaces

export const CRYPTO_ONLY_BADGE_EN = "Crypto-Only · Live Binance Ticks";
export const CRYPTO_ONLY_BADGE_AR = "كريبتو فقط · صفقات بينانس الحية";

export const HISTORICAL_TICKS_BADGE_EN = "No live ticks for historical bars";
export const HISTORICAL_TICKS_BADGE_AR = "لا توجد صفقات حية للشموع التاريخية";

export interface OHLCV {
  timestamp: number;          // Epoch ms (bar open time)
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  takerBuyVolume?: number;    // Real Binance k[9] / ws k.V (undefined on non-crypto)
  tradesCount?: number;       // Real Binance k[8] / ws k.n (undefined on non-crypto)
}

export interface AggTradeTick {
  aggId: number;              // Binance `a`
  price: number;              // Binance `p`
  qty: number;                // Binance `q`
  timestamp: number;          // Binance `T` (epoch ms)
  isBuyerMaker: boolean;      // Binance `m`: true => aggressive SELL (hit bid), false => aggressive BUY (lifted ask)
}

export type FootprintDisplayMode = "bid_ask" | "delta" | "total" | "avg_size";

export interface OrderflowHistoryProgress {
  active: boolean;
  pagesFetched: number;
  maxPages: number;
  ticksLoaded: number;
  oldestLoadedTs: number | null;
  cancelled: boolean;
  error: string | null;
}

export interface FootprintBucket {
  priceLevel: number;         // Quantized lower price of bucket
  priceMid: number;           // Center price for Y-axis mapping
  bidVol: number;             // Aggressive sells (isBuyerMaker === true)
  askVol: number;             // Aggressive buys  (isBuyerMaker === false)
  totalVol: number;           // bidVol + askVol
  delta: number;              // askVol - bidVol
  tradesCount: number;        // Number of aggTrade prints in this bucket
  isPoc: boolean;             // Highest totalVol bucket in bar
  imbalance: "buy" | "sell" | null; // Diagonal >= imbalanceRatio (default 3:1)
  isStackedImbalance: boolean;// Part of >= 3 consecutive same-side diagonal imbalances
}

export interface FootprintBar {
  barTimestamp: number;       // Aligned bar openTime (ms)
  tickStep: number;           // Bucket height in price units
  buckets: FootprintBucket[]; // Sorted ascending by priceLevel
  totalBidVol: number;
  totalAskVol: number;
  totalVol: number;
  delta: number;
  tradesCount: number;
  pocPrice: number;
  unfinishedHigh: boolean;    // Top bucket has non-zero bidVol (contesting high)
  unfinishedLow: boolean;     // Bottom bucket has non-zero askVol (contesting low)
  stackedBuyRuns: Array<{ startPrice: number; endPrice: number; count: number }>;
  stackedSellRuns: Array<{ startPrice: number; endPrice: number; count: number }>;
  isRealTickData: true;       // Discriminant guaranteeing zero synthetic bars
}

export interface DomLevel {
  price: number;
  qty: number;
  total: number;
  notionalUsd: number;
  isWhaleWall: boolean;
  wallRatio: number;          // qty / medianSideQty
}

export interface DomSnapshot {
  timestamp: number;          // Epoch ms of depth20 frame
  bestBid: number;
  bestAsk: number;
  midPrice: number;
  bids: Array<[number, number]>; // [price, qty] sorted desc (max 20)
  asks: Array<[number, number]>; // [price, qty] sorted asc  (max 20)
  totalBidQty: number;
  totalAskQty: number;
  imbalanceRatio: number;     // (totalBidQty - totalAskQty) / (totalBidQty + totalAskQty) in [-1, 1]
}

export interface DomImbalanceMetrics {
  totalBidQty: number;
  totalAskQty: number;
  bidPct: number;             // [0..100]
  askPct: number;             // [0..100]
  imbalanceRatio: number;     // [-1..1]
}

export interface TpoSinglePrint {
  lowPrice: number;
  highPrice: number;
  letter: string;
}

export interface TpoProfile {
  sessionKey: string;         // UTC date "YYYY-MM-DD" or merged range key
  startIdx: number;
  endIdx: number;
  vah: number;
  poc: number;
  val: number;
  ibHigh: number;             // Initial Balance High (first 60m = slots A + B)
  ibLow: number;              // Initial Balance Low  (first 60m = slots A + B)
  poorHigh: boolean;          // >= 2 distinct TPO letters at session top bin
  poorLow: boolean;           // >= 2 distinct TPO letters at session bottom bin
  singlePrints: TpoSinglePrint[]; // Interior bins with exactly 1 TPO letter (excluding top/bottom extremes)
  lettersByBin: Array<{
    priceMid: number;
    lowPrice: number;
    highPrice: number;
    letters: string;
    count: number;
    isSinglePrint: boolean;
  }>;
  mergedCount: number;        // 1 in split mode; >= 2 when merged
}

export type CvdResetMode = "utc_day" | "visible_range" | "none";
export type CvdDivergence = "bullish" | "bearish" | null;

export interface CvdPoint {
  timestamp: number;
  barDelta: number;           // 2 * takerBuyVolume - volume
  cvdOpen: number;
  cvdHigh: number;
  cvdLow: number;
  cvdClose: number;
  sessionReset: boolean;      // True on first bar of a new UTC day / reset boundary
  divergence: CvdDivergence;
}

export interface CvdSeries {
  resetMode: CvdResetMode;
  isRealTakerData: boolean;
  points: CvdPoint[];
}

export interface VolumeBubbleCluster {
  barTimestamp: number;
  priceLevel: number;
  totalVol: number;
  buyVol: number;
  sellVol: number;
  delta: number;
  notionalUsd: number;
  side: "buy" | "sell";       // Aggressive dominance
  intensity: number;          // Normalized [0..1] vs visible max for radius & alpha
}

export interface BarStatsRow {
  timestamp: number;
  volume: number;
  buyVol?: number;
  sellVol?: number;
  delta?: number;
  tradesCount?: number;
  hasRealTakerData: boolean;
}
