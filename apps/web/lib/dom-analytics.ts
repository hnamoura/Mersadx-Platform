import type {
  DomImbalanceMetrics,
  DomLevel,
  DomSnapshot,
} from "@/lib/orderflow-types";

export const MAX_DOM_SNAPSHOTS = 150;
export const WHALE_MIN_NOTIONAL_USD = 10_000;

export function computeDomImbalance(
  bids: Array<[number, number]>,
  asks: Array<[number, number]>
): DomImbalanceMetrics {
  let totalBidQty = 0;
  for (const [, qty] of bids) {
    if (Number.isFinite(qty) && qty > 0) totalBidQty += qty;
  }
  let totalAskQty = 0;
  for (const [, qty] of asks) {
    if (Number.isFinite(qty) && qty > 0) totalAskQty += qty;
  }
  const sum = totalBidQty + totalAskQty;
  if (sum <= 0) {
    return {
      totalBidQty: 0,
      totalAskQty: 0,
      bidPct: 50,
      askPct: 50,
      imbalanceRatio: 0,
    };
  }
  const bidPct = (totalBidQty / sum) * 100;
  const askPct = 100 - bidPct;
  const imbalanceRatio = (totalBidQty - totalAskQty) / sum;
  return {
    totalBidQty,
    totalAskQty,
    bidPct,
    askPct,
    imbalanceRatio,
  };
}

function computeMedian(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid];
  return (sorted[mid - 1] + sorted[mid]) / 2;
}

export function detectWhaleWalls(
  levels: Array<{ price: number; qty: number; total: number }>,
  multiplier = 4,
  minNotionalUsd = WHALE_MIN_NOTIONAL_USD
): DomLevel[] {
  if (levels.length === 0) return [];
  const validQtys = levels
    .map((l) => l.qty)
    .filter((q) => Number.isFinite(q) && q > 0);
  const medianQty = computeMedian(validQtys);
  const safeMult = Math.max(1.1, multiplier);

  return levels.map((lvl) => {
    const notionalUsd = Math.max(0, lvl.price * lvl.qty);
    const wallRatio = medianQty > 0 ? lvl.qty / medianQty : 0;
    const isWhaleWall =
      medianQty > 0 &&
      lvl.qty >= medianQty * safeMult &&
      notionalUsd >= minNotionalUsd;
    return {
      price: lvl.price,
      qty: lvl.qty,
      total: lvl.total,
      notionalUsd,
      isWhaleWall,
      wallRatio,
    };
  });
}

export function buildDomSnapshot(
  rawAsks: Array<[string | number, string | number]>,
  rawBids: Array<[string | number, string | number]>,
  timestamp = Date.now()
): DomSnapshot | null {
  const bids: Array<[number, number]> = rawBids
    .slice(0, 20)
    .map(([p, q]) => [Number(p), Number(q)] as [number, number])
    .filter(([p, q]) => Number.isFinite(p) && p > 0 && Number.isFinite(q) && q > 0)
    .sort((a, b) => b[0] - a[0]);

  const asks: Array<[number, number]> = rawAsks
    .slice(0, 20)
    .map(([p, q]) => [Number(p), Number(q)] as [number, number])
    .filter(([p, q]) => Number.isFinite(p) && p > 0 && Number.isFinite(q) && q > 0)
    .sort((a, b) => a[0] - b[0]);

  if (bids.length === 0 && asks.length === 0) return null;

  const bestBid = bids[0]?.[0] ?? 0;
  const bestAsk = asks[0]?.[0] ?? 0;
  const midPrice =
    bestBid > 0 && bestAsk > 0 ? (bestBid + bestAsk) / 2 : bestBid || bestAsk;
  const imb = computeDomImbalance(bids, asks);

  return {
    timestamp,
    bestBid,
    bestAsk,
    midPrice,
    bids,
    asks,
    totalBidQty: imb.totalBidQty,
    totalAskQty: imb.totalAskQty,
    imbalanceRatio: imb.imbalanceRatio,
  };
}

/**
 * Fixed-capacity FIFO ring buffer for L2 DOM heatmap snapshots (O(1) push).
 * Hard-capped at MAX_DOM_SNAPSHOTS (150) to guarantee bounded memory.
 */
export class DomHeatmapRingBuffer {
  readonly capacity: number;
  private readonly slots: Array<DomSnapshot | null>;
  private head = 0;
  private count = 0;
  public version = 0;

  constructor(capacity = MAX_DOM_SNAPSHOTS) {
    this.capacity = Math.max(1, Math.min(MAX_DOM_SNAPSHOTS, Math.floor(capacity)));
    this.slots = new Array<DomSnapshot | null>(this.capacity).fill(null);
  }

  get length(): number {
    return this.count;
  }

  push(snapshot: DomSnapshot): void {
    this.slots[this.head] = snapshot;
    this.head = (this.head + 1) % this.capacity;
    if (this.count < this.capacity) {
      this.count += 1;
    }
    this.version += 1;
  }

  getOrderedSnapshots(): DomSnapshot[] {
    if (this.count === 0) return [];
    const out: DomSnapshot[] = new Array(this.count);
    const start = (this.head - this.count + this.capacity) % this.capacity;
    for (let i = 0; i < this.count; i++) {
      out[i] = this.slots[(start + i) % this.capacity]!;
    }
    return out;
  }

  getLatest(): DomSnapshot | null {
    if (this.count === 0) return null;
    const idx = (this.head - 1 + this.capacity) % this.capacity;
    return this.slots[idx];
  }

  clear(): void {
    this.slots.fill(null);
    this.head = 0;
    this.count = 0;
    this.version += 1;
  }
}

export function formatCompactNotionalUsd(val: number): string {
  if (!Number.isFinite(val) || val <= 0) return "$0";
  if (val >= 1_000_000) return `$${(val / 1_000_000).toFixed(1)}M`;
  if (val >= 1_000) return `$${Math.round(val / 1_000)}k`;
  return `$${Math.round(val)}`;
}
