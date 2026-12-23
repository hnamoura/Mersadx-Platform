// Pure-TS Real-Tick Orderflow Engine: Footprint Bars & Volume Bubble Clusters
// Zero synthetic ticks — every bucket & bubble originates from real Binance aggTrade prints.

import type {
  AggTradeTick,
  FootprintBar,
  FootprintBucket,
  VolumeBubbleCluster,
} from "@/lib/orderflow-types";

export const MAX_FOOTPRINT_BARS = 200;
export const MAX_BUBBLE_BARS = 200;
export const MAX_BUCKETS_PER_BAR = 24;
export const FOOTPRINT_LOD_BAR_WIDTH_PX = 36;
export const DEFAULT_IMBALANCE_RATIO = 3;
export const DEFAULT_STACK_COUNT = 3;

export interface FootprintAggregationOptions {
  tickStep?: number;
  tickGroupMultiplier?: number;
  imbalanceRatio?: number;
  stackCount?: number;
  maxBuckets?: number;
}

export interface BubbleAggregationOptions {
  tickStep?: number;
  tickGroupMultiplier?: number;
  minSizeUsd?: number;
  maxBuckets?: number;
}

export interface StackedImbalanceRun {
  startPrice: number;
  endPrice: number;
  count: number;
}

/** Computes average trade size per print in a footprint bucket. */
export function computeBucketAvgSize(
  bucket: Pick<FootprintBucket, "totalVol" | "tradesCount">
): number {
  if (!Number.isFinite(bucket.totalVol) || !Number.isFinite(bucket.tradesCount) || bucket.tradesCount <= 0) {
    return 0;
  }
  return bucket.totalVol / bucket.tradesCount;
}

/** Adaptive 60fps LOD threshold: full cell text only at barWidth >= 36px. */
export function shouldRenderFootprintText(barWidthPx: number): boolean {
  return Number.isFinite(barWidthPx) && barWidthPx >= FOOTPRINT_LOD_BAR_WIDTH_PX;
}

/** Aligns an epoch millisecond timestamp to its enclosing bar openTime. */
export function alignToBarTimestamp(timestampMs: number, intervalMs: number): number {
  const safeInterval = Number.isFinite(intervalMs) && intervalMs > 0 ? intervalMs : 60_000;
  return Math.floor(timestampMs / safeInterval) * safeInterval;
}

/** Clean floating-point drift from quantized prices. */
function cleanPrice(value: number, step: number): number {
  if (!Number.isFinite(value) || !Number.isFinite(step) || step <= 0) return value;
  const decimals = Math.max(0, Math.min(10, Math.ceil(-Math.log10(step)) + 2));
  const factor = Math.pow(10, decimals);
  return Math.round(value * factor) / factor;
}

/**
 * Derives a readable price-bucket height from instrument price magnitude
 * multiplied by the user's tickGroupMultiplier (e.g. 1x, 2x, 5x, 10x).
 */
export function computeTickStep(price: number, tickGroupMultiplier = 1): number {
  const mult = Number.isFinite(tickGroupMultiplier) && tickGroupMultiplier > 0 ? tickGroupMultiplier : 1;
  const absP = Math.abs(price);
  let base = 1;
  if (!Number.isFinite(absP) || absP <= 0) {
    base = 1;
  } else if (absP >= 50_000) {
    base = 10;
  } else if (absP >= 10_000) {
    base = 5;
  } else if (absP >= 1_000) {
    base = 1;
  } else if (absP >= 100) {
    base = 0.25;
  } else if (absP >= 10) {
    base = 0.05;
  } else if (absP >= 1) {
    base = 0.01;
  } else if (absP >= 0.1) {
    base = 0.001;
  } else if (absP >= 0.01) {
    base = 0.0001;
  } else {
    base = 0.00001;
  }
  return cleanPrice(base * mult, base * mult * 0.01);
}

/** Quantizes a price into the lower edge of its bucket. */
export function quantizePriceLevel(price: number, tickStep: number): number {
  const step = Number.isFinite(tickStep) && tickStep > 0 ? tickStep : computeTickStep(price, 1);
  const level = Math.floor(price / step + 1e-12) * step;
  return cleanPrice(level, step);
}

/**
 * Parses a raw Binance aggTrade message (WS frame or REST /api/v3/aggTrades item)
 * into a canonical AggTradeTick. Returns null for malformed payloads.
 */
export function parseBinanceAggTrade(raw: unknown): AggTradeTick | null {
  if (!raw || typeof raw !== "object") return null;
  const rec = raw as Record<string, unknown>;
  const aggId = Number(rec.a);
  const price = Number(rec.p);
  const qty = Number(rec.q);
  const timestamp = Number(rec.T);
  const isBuyerMaker = rec.m;
  if (
    !Number.isFinite(aggId) ||
    !Number.isFinite(price) ||
    price <= 0 ||
    !Number.isFinite(qty) ||
    qty <= 0 ||
    !Number.isFinite(timestamp) ||
    timestamp <= 0 ||
    typeof isBuyerMaker !== "boolean"
  ) {
    return null;
  }
  return { aggId, price, qty, timestamp, isBuyerMaker };
}

/**
 * Detects diagonal imbalances (>= ratio) and stacked imbalance runs (>= stackCount
 * consecutive same-side diagonal imbalances) on buckets sorted ascending by priceLevel.
 *
 * Diagonal rules:
 * - Buy imbalance at level k:  askVol[k] >= bidVol[k - 1] * ratio (ask lifted vs bid below)
 * - Sell imbalance at level k: bidVol[k] >= askVol[k + 1] * ratio (bid hit vs ask above)
 */
export function detectStackedImbalances(
  sortedBuckets: FootprintBucket[],
  imbalanceRatio = DEFAULT_IMBALANCE_RATIO,
  stackCount = DEFAULT_STACK_COUNT
): {
  buckets: FootprintBucket[];
  stackedBuyRuns: StackedImbalanceRun[];
  stackedSellRuns: StackedImbalanceRun[];
} {
  const ratio = Number.isFinite(imbalanceRatio) && imbalanceRatio > 0 ? imbalanceRatio : DEFAULT_IMBALANCE_RATIO;
  const minRun = Math.max(2, Math.round(Number.isFinite(stackCount) ? stackCount : DEFAULT_STACK_COUNT));
  const n = sortedBuckets.length;

  for (let i = 0; i < n; i++) {
    const cur = sortedBuckets[i];
    const bidBelow = i > 0 ? sortedBuckets[i - 1].bidVol : -1;
    const askAbove = i < n - 1 ? sortedBuckets[i + 1].askVol : -1;

    const hasBuyDiag =
      i > 0 && cur.askVol > 0 && bidBelow >= 0 && (bidBelow === 0 || cur.askVol >= bidBelow * ratio);
    const hasSellDiag =
      i < n - 1 && cur.bidVol > 0 && askAbove >= 0 && (askAbove === 0 || cur.bidVol >= askAbove * ratio);

    if (hasBuyDiag && !hasSellDiag) {
      cur.imbalance = "buy";
    } else if (hasSellDiag && !hasBuyDiag) {
      cur.imbalance = "sell";
    } else if (hasBuyDiag && hasSellDiag) {
      const buyStrength = bidBelow === 0 ? Infinity : cur.askVol / bidBelow;
      const sellStrength = askAbove === 0 ? Infinity : cur.bidVol / askAbove;
      if (buyStrength === sellStrength) {
        cur.imbalance = cur.askVol >= cur.bidVol ? "buy" : "sell";
      } else {
        cur.imbalance = buyStrength > sellStrength ? "buy" : "sell";
      }
    } else {
      cur.imbalance = null;
    }
    cur.isStackedImbalance = false;
  }

  const stackedBuyRuns: StackedImbalanceRun[] = [];
  const stackedSellRuns: StackedImbalanceRun[] = [];

  let i = 0;
  while (i < n) {
    const side = sortedBuckets[i].imbalance;
    if (!side) {
      i++;
      continue;
    }
    let j = i;
    while (j + 1 < n && sortedBuckets[j + 1].imbalance === side) {
      j++;
    }
    const len = j - i + 1;
    if (len >= minRun) {
      for (let k = i; k <= j; k++) {
        sortedBuckets[k].isStackedImbalance = true;
      }
      const run: StackedImbalanceRun = {
        startPrice: sortedBuckets[i].priceLevel,
        endPrice: sortedBuckets[j].priceLevel,
        count: len,
      };
      if (side === "buy") stackedBuyRuns.push(run);
      else stackedSellRuns.push(run);
    }
    i = j + 1;
  }

  return { buckets: sortedBuckets, stackedBuyRuns, stackedSellRuns };
}

/**
 * Unfinished auction detection on price-sorted ascending buckets:
 * - unfinishedHigh: top bucket has non-zero aggressive sell (bidVol > 0)
 * - unfinishedLow:  bottom bucket has non-zero aggressive buy (askVol > 0)
 */
export function detectUnfinishedAuctions(sortedBuckets: FootprintBucket[]): {
  unfinishedHigh: boolean;
  unfinishedLow: boolean;
} {
  if (sortedBuckets.length === 0) {
    return { unfinishedHigh: false, unfinishedLow: false };
  }
  const bottom = sortedBuckets[0];
  const top = sortedBuckets[sortedBuckets.length - 1];
  return {
    unfinishedHigh: top.bidVol > 0,
    unfinishedLow: bottom.askVol > 0,
  };
}

/**
 * Pure real-tick aggregation into a single FootprintBar.
 * Returns null if ticks array is empty (zero synthetic bars).
 */
export function aggregateFootprintBar(
  barTimestamp: number,
  ticks: AggTradeTick[],
  opts: FootprintAggregationOptions = {}
): FootprintBar | null {
  if (!ticks || ticks.length === 0) return null;

  const maxBuckets = Math.max(4, Math.min(MAX_BUCKETS_PER_BAR, opts.maxBuckets ?? MAX_BUCKETS_PER_BAR));
  const refPrice = ticks[0].price;
  let tickStep =
    opts.tickStep && Number.isFinite(opts.tickStep) && opts.tickStep > 0
      ? opts.tickStep
      : computeTickStep(refPrice, opts.tickGroupMultiplier ?? 1);

  let minP = Infinity;
  let maxP = -Infinity;
  for (let i = 0; i < ticks.length; i++) {
    const p = ticks[i].price;
    if (p < minP) minP = p;
    if (p > maxP) maxP = p;
  }

  // Only auto-widen tickStep when caller didn't supply an explicit fixed tickStep
  if (!opts.tickStep && Number.isFinite(minP) && Number.isFinite(maxP) && maxP > minP) {
    let safety = 0;
    while (Math.floor(maxP / tickStep) - Math.floor(minP / tickStep) + 1 > maxBuckets && safety < 12) {
      tickStep = cleanPrice(tickStep * 2, tickStep * 0.01);
      safety++;
    }
  }

  const map = new Map<number, FootprintBucket>();
  let totalBidVol = 0;
  let totalAskVol = 0;
  let tradesCount = 0;

  for (let i = 0; i < ticks.length; i++) {
    const t = ticks[i];
    if (!Number.isFinite(t.price) || t.price <= 0 || !Number.isFinite(t.qty) || t.qty <= 0) continue;
    const level = quantizePriceLevel(t.price, tickStep);
    let bucket = map.get(level);
    if (!bucket) {
      bucket = {
        priceLevel: level,
        priceMid: cleanPrice(level + tickStep / 2, tickStep),
        bidVol: 0,
        askVol: 0,
        totalVol: 0,
        delta: 0,
        tradesCount: 0,
        isPoc: false,
        imbalance: null,
        isStackedImbalance: false,
      };
      map.set(level, bucket);
    }
    // Exact Binance semantics: m === true => aggressive SELL (hit bid), m === false => aggressive BUY (lifted ask)
    if (t.isBuyerMaker) {
      bucket.bidVol += t.qty;
      totalBidVol += t.qty;
    } else {
      bucket.askVol += t.qty;
      totalAskVol += t.qty;
    }
    bucket.tradesCount += 1;
    tradesCount += 1;
  }

  if (map.size === 0) return null;

  const sorted = Array.from(map.values()).sort((a, b) => a.priceLevel - b.priceLevel);

  // If fixed tickStep produced > maxBuckets, collapse from top/bottom excess isn't acceptable;
  // merge adjacent buckets cleanly into maxBuckets preserving total volume & delta.
  let finalBuckets = sorted;
  if (finalBuckets.length > maxBuckets) {
    const groupFactor = Math.ceil(finalBuckets.length / maxBuckets);
    const merged: FootprintBucket[] = [];
    for (let i = 0; i < finalBuckets.length; i += groupFactor) {
      const slice = finalBuckets.slice(i, i + groupFactor);
      const baseLevel = slice[0].priceLevel;
      const topLevel = slice[slice.length - 1].priceLevel + tickStep;
      let bidVol = 0;
      let askVol = 0;
      let tc = 0;
      for (const s of slice) {
        bidVol += s.bidVol;
        askVol += s.askVol;
        tc += s.tradesCount;
      }
      merged.push({
        priceLevel: baseLevel,
        priceMid: cleanPrice((baseLevel + topLevel) / 2, tickStep),
        bidVol,
        askVol,
        totalVol: bidVol + askVol,
        delta: askVol - bidVol,
        tradesCount: tc,
        isPoc: false,
        imbalance: null,
        isStackedImbalance: false,
      });
    }
    finalBuckets = merged;
    tickStep = cleanPrice(tickStep * groupFactor, tickStep * 0.01);
  }

  let pocIdx = 0;
  let pocVol = -1;
  for (let i = 0; i < finalBuckets.length; i++) {
    const b = finalBuckets[i];
    b.totalVol = b.bidVol + b.askVol;
    b.delta = b.askVol - b.bidVol;
    if (b.totalVol > pocVol) {
      pocVol = b.totalVol;
      pocIdx = i;
    }
  }
  finalBuckets[pocIdx].isPoc = true;

  const { stackedBuyRuns, stackedSellRuns } = detectStackedImbalances(
    finalBuckets,
    opts.imbalanceRatio ?? DEFAULT_IMBALANCE_RATIO,
    opts.stackCount ?? DEFAULT_STACK_COUNT
  );
  const { unfinishedHigh, unfinishedLow } = detectUnfinishedAuctions(finalBuckets);
  const totalVol = totalBidVol + totalAskVol;

  return {
    barTimestamp,
    tickStep,
    buckets: finalBuckets,
    totalBidVol,
    totalAskVol,
    totalVol,
    delta: totalAskVol - totalBidVol,
    tradesCount,
    pocPrice: finalBuckets[pocIdx].priceMid,
    unfinishedHigh,
    unfinishedLow,
    stackedBuyRuns,
    stackedSellRuns,
    isRealTickData: true,
  };
}

/**
 * Pure aggregation of real AggTradeTicks into VolumeBubbleCluster entries
 * for a single bar, filtered by minSizeUsd and capped at MAX_BUCKETS_PER_BAR.
 */
export function aggregateVolumeBubbles(
  barTimestamp: number,
  ticks: AggTradeTick[],
  opts: BubbleAggregationOptions = {}
): VolumeBubbleCluster[] {
  if (!ticks || ticks.length === 0) return [];
  const minSizeUsd = Math.max(0, Number.isFinite(opts.minSizeUsd) ? opts.minSizeUsd! : 0);
  const maxBuckets = Math.max(4, Math.min(MAX_BUCKETS_PER_BAR, opts.maxBuckets ?? MAX_BUCKETS_PER_BAR));
  const refPrice = ticks[0].price;
  const tickStep =
    opts.tickStep && Number.isFinite(opts.tickStep) && opts.tickStep > 0
      ? opts.tickStep
      : computeTickStep(refPrice, opts.tickGroupMultiplier ?? 1);

  const map = new Map<
    number,
    { buyVol: number; sellVol: number; notionalUsd: number; priceWeightedSum: number; totalVol: number }
  >();

  for (let i = 0; i < ticks.length; i++) {
    const t = ticks[i];
    if (!Number.isFinite(t.price) || t.price <= 0 || !Number.isFinite(t.qty) || t.qty <= 0) continue;
    const level = quantizePriceLevel(t.price, tickStep);
    let acc = map.get(level);
    if (!acc) {
      acc = { buyVol: 0, sellVol: 0, notionalUsd: 0, priceWeightedSum: 0, totalVol: 0 };
      map.set(level, acc);
    }
    if (t.isBuyerMaker) acc.sellVol += t.qty;
    else acc.buyVol += t.qty;
    acc.totalVol += t.qty;
    acc.notionalUsd += t.price * t.qty;
    acc.priceWeightedSum += t.price * t.qty;
  }

  const raw: VolumeBubbleCluster[] = [];
  for (const [, acc] of map.entries()) {
    if (acc.notionalUsd < minSizeUsd) continue;
    const delta = acc.buyVol - acc.sellVol;
    const vwapLevel = acc.totalVol > 0 ? acc.priceWeightedSum / acc.totalVol : 0;
    raw.push({
      barTimestamp,
      priceLevel: vwapLevel,
      totalVol: acc.totalVol,
      buyVol: acc.buyVol,
      sellVol: acc.sellVol,
      delta,
      notionalUsd: acc.notionalUsd,
      side: delta >= 0 ? "buy" : "sell",
      intensity: 0,
    });
  }

  raw.sort((a, b) => b.notionalUsd - a.notionalUsd);
  const capped = raw.slice(0, maxBuckets);
  const maxNotional = capped.reduce((m, c) => Math.max(m, c.notionalUsd), 0);
  if (maxNotional > 0) {
    for (const c of capped) {
      c.intensity = Math.max(0, Math.min(1, c.notionalUsd / maxNotional));
    }
  }
  return capped;
}

/**
 * Square-root area-scaled bubble radius in pixels, clamped strictly to [4, maxRadius].
 */
export function computeBubbleRadius(intensity: number, maxRadius = 22): number {
  const safeMax = Math.max(6, Math.min(40, Number.isFinite(maxRadius) ? maxRadius : 22));
  const clamped = Math.max(0, Math.min(1, Number.isFinite(intensity) ? intensity : 0));
  return Math.max(4, Math.min(safeMax, 4 + Math.sqrt(clamped) * (safeMax - 4)));
}

interface RawBucketAccumulator {
  priceLevel: number;
  priceMid: number;
  bidVol: number;
  askVol: number;
  tradesCount: number;
  notionalUsd: number;
  weightedPriceSum: number;
}

interface MutableBarBucketState {
  barTimestamp: number;
  tickStep: number;
  buckets: Map<number, RawBucketAccumulator>;
  totalBidVol: number;
  totalAskVol: number;
  tradesCount: number;
}

/**
 * Bounded O(1)-evicting ring buffer storing real-tick FootprintBars (max 200 bars).
 * Never synthesizes bars for timestamps without real aggTrade prints.
 */
export class FootprintRingBuffer {
  readonly maxBars: number;
  private intervalMs: number;
  private tickGroupMultiplier: number;
  private imbalanceRatio: number;
  private stackCount: number;
  private rawBars = new Map<number, MutableBarBucketState>();
  private builtBars = new Map<number, FootprintBar>();
  private dirtyBars = new Set<number>();

  constructor(opts: {
    maxBars?: number;
    intervalMs?: number;
    tickGroupMultiplier?: number;
    imbalanceRatio?: number;
    stackCount?: number;
  } = {}) {
    this.maxBars = Math.max(1, opts.maxBars ?? MAX_FOOTPRINT_BARS);
    this.intervalMs = opts.intervalMs && opts.intervalMs > 0 ? opts.intervalMs : 60_000;
    this.tickGroupMultiplier =
      opts.tickGroupMultiplier && opts.tickGroupMultiplier > 0 ? opts.tickGroupMultiplier : 1;
    this.imbalanceRatio =
      opts.imbalanceRatio && opts.imbalanceRatio > 0 ? opts.imbalanceRatio : DEFAULT_IMBALANCE_RATIO;
    this.stackCount = Math.max(2, Math.round(opts.stackCount ?? DEFAULT_STACK_COUNT));
  }

  getBarCount(): number {
    return this.rawBars.size;
  }

  getIntervalMs(): number {
    return this.intervalMs;
  }

  setOptions(opts: {
    intervalMs?: number;
    tickGroupMultiplier?: number;
    imbalanceRatio?: number;
    stackCount?: number;
  }): void {
    let needsRebuild = false;
    if (opts.imbalanceRatio && opts.imbalanceRatio !== this.imbalanceRatio) {
      this.imbalanceRatio = opts.imbalanceRatio;
      needsRebuild = true;
    }
    if (opts.stackCount && Math.round(opts.stackCount) !== this.stackCount) {
      this.stackCount = Math.max(2, Math.round(opts.stackCount));
      needsRebuild = true;
    }
    if (opts.intervalMs && opts.intervalMs > 0 && opts.intervalMs !== this.intervalMs) {
      // Bar boundaries changed — callers normally clear/resubscribe; update interval cleanly
      this.intervalMs = opts.intervalMs;
    }
    if (opts.tickGroupMultiplier && opts.tickGroupMultiplier > 0 && opts.tickGroupMultiplier !== this.tickGroupMultiplier) {
      this.tickGroupMultiplier = opts.tickGroupMultiplier;
      needsRebuild = true;
    }
    if (needsRebuild) {
      for (const ts of this.rawBars.keys()) this.dirtyBars.add(ts);
    }
  }

  ingestTick(tick: AggTradeTick): number | null {
    if (!Number.isFinite(tick.price) || tick.price <= 0 || !Number.isFinite(tick.qty) || tick.qty <= 0) {
      return null;
    }
    const barTs = alignToBarTimestamp(tick.timestamp, this.intervalMs);
    let state = this.rawBars.get(barTs);
    if (!state) {
      const tickStep = computeTickStep(tick.price, this.tickGroupMultiplier);
      state = {
        barTimestamp: barTs,
        tickStep,
        buckets: new Map(),
        totalBidVol: 0,
        totalAskVol: 0,
        tradesCount: 0,
      };
      this.rawBars.set(barTs, state);
      this.evictIfNeeded();
    }

    const level = quantizePriceLevel(tick.price, state.tickStep);
    let bucket = state.buckets.get(level);
    if (!bucket) {
      if (state.buckets.size >= MAX_BUCKETS_PER_BAR) {
        // Re-quantize existing buckets into 2x step so bar never exceeds MAX_BUCKETS_PER_BAR
        this.coarsenBar(state);
      }
      const nextLevel = quantizePriceLevel(tick.price, state.tickStep);
      bucket = state.buckets.get(nextLevel);
      if (!bucket) {
        bucket = {
          priceLevel: nextLevel,
          priceMid: cleanPrice(nextLevel + state.tickStep / 2, state.tickStep),
          bidVol: 0,
          askVol: 0,
          tradesCount: 0,
          notionalUsd: 0,
          weightedPriceSum: 0,
        };
        state.buckets.set(nextLevel, bucket);
      }
    }

    if (tick.isBuyerMaker) {
      bucket.bidVol += tick.qty;
      state.totalBidVol += tick.qty;
    } else {
      bucket.askVol += tick.qty;
      state.totalAskVol += tick.qty;
    }
    bucket.tradesCount += 1;
    bucket.notionalUsd += tick.price * tick.qty;
    bucket.weightedPriceSum += tick.price * tick.qty;
    state.tradesCount += 1;
    this.dirtyBars.add(barTs);
    return barTs;
  }

  private coarsenBar(state: MutableBarBucketState): void {
    const newStep = cleanPrice(state.tickStep * 2, state.tickStep * 0.01);
    const nextMap = new Map<number, RawBucketAccumulator>();
    for (const acc of state.buckets.values()) {
      const nl = quantizePriceLevel(acc.priceMid, newStep);
      let dest = nextMap.get(nl);
      if (!dest) {
        dest = {
          priceLevel: nl,
          priceMid: cleanPrice(nl + newStep / 2, newStep),
          bidVol: 0,
          askVol: 0,
          tradesCount: 0,
          notionalUsd: 0,
          weightedPriceSum: 0,
        };
        nextMap.set(nl, dest);
      }
      dest.bidVol += acc.bidVol;
      dest.askVol += acc.askVol;
      dest.tradesCount += acc.tradesCount;
      dest.notionalUsd += acc.notionalUsd;
      dest.weightedPriceSum += acc.weightedPriceSum;
    }
    state.tickStep = newStep;
    state.buckets = nextMap;
  }

  private evictIfNeeded(): void {
    while (this.rawBars.size > this.maxBars) {
      let oldestTs = Infinity;
      for (const ts of this.rawBars.keys()) {
        if (ts < oldestTs) oldestTs = ts;
      }
      if (!Number.isFinite(oldestTs)) break;
      this.rawBars.delete(oldestTs);
      this.builtBars.delete(oldestTs);
      this.dirtyBars.delete(oldestTs);
    }
  }

  private rebuildBar(barTs: number): FootprintBar | null {
    const state = this.rawBars.get(barTs);
    if (!state || state.buckets.size === 0) {
      this.builtBars.delete(barTs);
      return null;
    }

    const sorted: FootprintBucket[] = Array.from(state.buckets.values())
      .sort((a, b) => a.priceLevel - b.priceLevel)
      .map((acc) => {
        const totalVol = acc.bidVol + acc.askVol;
        return {
          priceLevel: acc.priceLevel,
          priceMid: acc.priceMid,
          bidVol: acc.bidVol,
          askVol: acc.askVol,
          totalVol,
          delta: acc.askVol - acc.bidVol,
          tradesCount: acc.tradesCount,
          isPoc: false,
          imbalance: null,
          isStackedImbalance: false,
        };
      });

    let pocIdx = 0;
    let pocVol = -1;
    for (let i = 0; i < sorted.length; i++) {
      if (sorted[i].totalVol > pocVol) {
        pocVol = sorted[i].totalVol;
        pocIdx = i;
      }
    }
    sorted[pocIdx].isPoc = true;

    const { stackedBuyRuns, stackedSellRuns } = detectStackedImbalances(
      sorted,
      this.imbalanceRatio,
      this.stackCount
    );
    const { unfinishedHigh, unfinishedLow } = detectUnfinishedAuctions(sorted);

    const bar: FootprintBar = {
      barTimestamp: barTs,
      tickStep: state.tickStep,
      buckets: sorted,
      totalBidVol: state.totalBidVol,
      totalAskVol: state.totalAskVol,
      totalVol: state.totalBidVol + state.totalAskVol,
      delta: state.totalAskVol - state.totalBidVol,
      tradesCount: state.tradesCount,
      pocPrice: sorted[pocIdx].priceMid,
      unfinishedHigh,
      unfinishedLow,
      stackedBuyRuns,
      stackedSellRuns,
      isRealTickData: true,
    };
    this.builtBars.set(barTs, bar);
    return bar;
  }

  /** Rebuilds any dirty bars and returns the current FootprintBar map. */
  getBarsMap(): Map<number, FootprintBar> {
    if (this.dirtyBars.size > 0) {
      for (const ts of this.dirtyBars) {
        this.rebuildBar(ts);
      }
      this.dirtyBars.clear();
    }
    return this.builtBars;
  }

  getBar(barTimestamp: number): FootprintBar | undefined {
    if (this.dirtyBars.has(barTimestamp)) {
      this.rebuildBar(barTimestamp);
      this.dirtyBars.delete(barTimestamp);
    }
    return this.builtBars.get(barTimestamp);
  }

  /** Extracts VolumeBubbleClusters across all buffered bars filtered by minSizeUsd. */
  getBubbleClusters(minSizeUsd = 0): VolumeBubbleCluster[] {
    const threshold = Math.max(0, Number.isFinite(minSizeUsd) ? minSizeUsd : 0);
    const out: VolumeBubbleCluster[] = [];
    let maxNotional = 0;

    for (const state of this.rawBars.values()) {
      for (const acc of state.buckets.values()) {
        if (acc.notionalUsd < threshold) continue;
        const totalVol = acc.bidVol + acc.askVol;
        if (totalVol <= 0) continue;
        const delta = acc.askVol - acc.bidVol;
        const vwapPrice = acc.weightedPriceSum > 0 ? acc.weightedPriceSum / totalVol : acc.priceMid;
        if (acc.notionalUsd > maxNotional) maxNotional = acc.notionalUsd;
        out.push({
          barTimestamp: state.barTimestamp,
          priceLevel: vwapPrice,
          totalVol,
          buyVol: acc.askVol,
          sellVol: acc.bidVol,
          delta,
          notionalUsd: acc.notionalUsd,
          side: delta >= 0 ? "buy" : "sell",
          intensity: 0,
        });
      }
    }

    if (maxNotional > 0) {
      for (let i = 0; i < out.length; i++) {
        out[i].intensity = Math.max(0, Math.min(1, out[i].notionalUsd / maxNotional));
      }
    }
    return out;
  }

  /**
   * Returns built closed FootprintBars strictly older than `beforeTimestamp`
   * (or excluding the currently forming latest bar when omitted).
   */
  getClosedBars(beforeTimestamp?: number): FootprintBar[] {
    const map = this.getBarsMap();
    if (map.size === 0) return [];
    let cutoff = beforeTimestamp;
    if (cutoff === undefined) {
      let newestTs = -Infinity;
      for (const ts of map.keys()) {
        if (ts > newestTs) newestTs = ts;
      }
      cutoff = newestTs;
    }
    const closed: FootprintBar[] = [];
    for (const [ts, bar] of map.entries()) {
      if (ts < cutoff && bar.isRealTickData && bar.buckets.length > 0) {
        closed.push(bar);
      }
    }
    closed.sort((a, b) => a.barTimestamp - b.barTimestamp);
    return closed;
  }

  /**
   * Hydrates historical/cached FootprintBars without clobbering newer live bars
   * already present in the ring buffer (live tick data always wins on timestamp collisions).
   * Returns the number of newly hydrated bars.
   */
  hydrateBars(bars: readonly FootprintBar[]): number {
    if (!bars || bars.length === 0) return 0;
    let added = 0;
    for (let i = 0; i < bars.length; i++) {
      const bar = bars[i];
      if (!bar || !bar.isRealTickData || !Number.isFinite(bar.barTimestamp)) continue;
      if (!Array.isArray(bar.buckets) || bar.buckets.length === 0) continue;

      const ts = bar.barTimestamp;
      // Preserve live WS ticks already buffered for this barTimestamp
      if (this.rawBars.has(ts) || this.builtBars.has(ts)) continue;

      const clonedBuckets: FootprintBucket[] = bar.buckets.map((b) => ({ ...b }));
      const bucketMap = new Map<number, RawBucketAccumulator>();
      for (let j = 0; j < clonedBuckets.length; j++) {
        const b = clonedBuckets[j];
        const totalVol = b.bidVol + b.askVol;
        bucketMap.set(b.priceLevel, {
          priceLevel: b.priceLevel,
          priceMid: b.priceMid,
          bidVol: b.bidVol,
          askVol: b.askVol,
          tradesCount: b.tradesCount,
          notionalUsd: totalVol * b.priceMid,
          weightedPriceSum: totalVol * b.priceMid,
        });
      }

      const rawState: MutableBarBucketState = {
        barTimestamp: ts,
        tickStep: bar.tickStep,
        buckets: bucketMap,
        totalBidVol: bar.totalBidVol,
        totalAskVol: bar.totalAskVol,
        tradesCount: bar.tradesCount,
      };

      const builtBar: FootprintBar = {
        ...bar,
        buckets: clonedBuckets,
        stackedBuyRuns: (bar.stackedBuyRuns ?? []).map((r) => ({ ...r })),
        stackedSellRuns: (bar.stackedSellRuns ?? []).map((r) => ({ ...r })),
        isRealTickData: true,
      };

      this.rawBars.set(ts, rawState);
      this.builtBars.set(ts, builtBar);
      added += 1;
    }

    if (added > 0) {
      this.evictIfNeeded();
    }
    return added;
  }

  clear(): void {
    this.rawBars.clear();
    this.builtBars.clear();
    this.dirtyBars.clear();
  }
}
