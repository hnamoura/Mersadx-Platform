export interface OhlcBarInput {
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
  takerBuyBaseVolume?: number;
}

export type PivotType =
  | "classic"
  | "fibonacci"
  | "camarilla"
  | "woodie"
  | "traditional"
  | "dm";

export type PivotPeriod = "1D" | "1W" | "1M" | "3M" | "1Y";

export interface PivotLevels {
  p: number;
  r1: number;
  s1: number;
  r2?: number;
  s2?: number;
  r3?: number;
  s3?: number;
  r4?: number;
  s4?: number;
  r5?: number;
  s5?: number;
}

const NY_5PM_SHIFT_MS = 2 * 3_600_000;

/** Returns the grouping bucket key for Pivot & TPO sessions. */
export function getSessionBucketKey(
  timestamp: number,
  period: PivotPeriod,
  ny5pmBoundary = false
): string {
  const shifted = ny5pmBoundary ? timestamp + NY_5PM_SHIFT_MS : timestamp;
  const d = new Date(shifted);
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth();

  if (period === "1Y") return `${year}`;
  if (period === "3M") return `${year}-Q${Math.floor(month / 3) + 1}`;
  if (period === "1M") return `${year}-${String(month + 1).padStart(2, "0")}`;
  if (period === "1W") {
    // Anchor week key on UTC Monday 00:00
    const dayOfWeek = (d.getUTCDay() + 6) % 7;
    const mondayMs = Date.UTC(year, month, d.getUTCDate() - dayOfWeek);
    return new Date(mondayMs).toISOString().slice(0, 10);
  }
  return d.toISOString().slice(0, 10);
}

/**
 * Compute Pivot Points (Classic, Fibonacci, Camarilla, Woodie, Traditional, DM)
 * with R1-R5 / S1-S5 support.
 */
export function computePivotLevels(
  high: number,
  low: number,
  close: number,
  mode: PivotType = "classic",
  prevOpen = close
): PivotLevels {
  const range = Math.max(1e-9, high - low);

  if (mode === "dm") {
    const x =
      close < prevOpen
        ? high + 2 * low + close
        : close > prevOpen
          ? 2 * high + low + close
          : high + low + 2 * close;
    return {
      p: x / 4,
      r1: x / 2 - low,
      s1: x / 2 - high,
    };
  }

  const p =
    mode === "woodie"
      ? (high + low + 2 * close) / 4
      : (high + low + close) / 3;

  if (mode === "fibonacci") {
    return {
      p,
      r1: p + 0.382 * range,
      s1: p - 0.382 * range,
      r2: p + 0.618 * range,
      s2: p - 0.618 * range,
      r3: p + range,
      s3: p - range,
      r4: p + 1.272 * range,
      s4: p - 1.272 * range,
      r5: p + 1.618 * range,
      s5: p - 1.618 * range,
    };
  }

  if (mode === "camarilla") {
    return {
      p,
      r1: close + (range * 1.1) / 12,
      s1: close - (range * 1.1) / 12,
      r2: close + (range * 1.1) / 6,
      s2: close - (range * 1.1) / 6,
      r3: close + (range * 1.1) / 4,
      s3: close - (range * 1.1) / 4,
      r4: close + (range * 1.1) / 2,
      s4: close - (range * 1.1) / 2,
      r5: (high / Math.max(1e-9, low)) * close,
      s5: close - ((high / Math.max(1e-9, low)) * close - close),
    };
  }

  if (mode === "traditional") {
    const r1 = 2 * p - low;
    const s1 = 2 * p - high;
    const r2 = p + range;
    const s2 = p - range;
    const r3 = p + 2 * range;
    const s3 = p - 2 * range;
    const r4 = p + 3 * range;
    const s4 = p - 3 * range;
    const r5 = p + 4 * range;
    const s5 = p - 4 * range;
    return { p, r1, s1, r2, s2, r3, s3, r4, s4, r5, s5 };
  }

  // Classic & Woodie share standard 5-tier expansion around their P
  const r1 = 2 * p - low;
  const s1 = 2 * p - high;
  const r2 = p + range;
  const s2 = p - range;
  const r3 = high + 2 * (p - low);
  const s3 = low - 2 * (high - p);
  const r4 = r3 + range;
  const s4 = s3 - range;
  const r5 = r4 + range;
  const s5 = s4 - range;
  return { p, r1, s1, r2, s2, r3, s3, r4, s4, r5, s5 };
}

export function computePivotSeries(
  dataList: OhlcBarInput[],
  mode: PivotType = "classic",
  period: PivotPeriod = "1D",
  ny5pmBoundary = false
): Array<Partial<PivotLevels>> {
  let curKey = "";
  let sHi = -Infinity;
  let sLo = Infinity;
  let sOpen = 0;
  let sClose = 0;
  let active: PivotLevels | null = null;

  return dataList.map((d, i) => {
    const key = getSessionBucketKey(d.timestamp, period, ny5pmBoundary);
    if (key !== curKey) {
      if (curKey) {
        active = computePivotLevels(sHi, sLo, sClose, mode, sOpen);
      }
      curKey = key;
      sHi = d.high;
      sLo = d.low;
      sOpen = d.open;
      sClose = d.close;
    } else {
      sHi = Math.max(sHi, d.high);
      sLo = Math.min(sLo, d.low);
      sClose = d.close;
    }

    if (active) return active;
    if (i === 0) return {};
    const prev = dataList[i - 1];
    return computePivotLevels(prev.high, prev.low, prev.close, mode, prev.open);
  });
}

// ─── True 30-Minute Letter-Binned TPO Market Profile ────────────────────────

export interface TpoSessionRow {
  vah: number;
  poc: number;
  val: number;
  sessionKey: string;
  isSessionStart: boolean;
  lettersByBin?: Array<{ priceMid: number; letters: string }>;
}

const TPO_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";

function getTpoLetter(timestamp: number): string {
  const d = new Date(timestamp);
  const slot30m = Math.floor((d.getUTCHours() * 60 + d.getUTCMinutes()) / 30);
  return TPO_ALPHABET[slot30m % TPO_ALPHABET.length] ?? "A";
}

/**
 * Compute daily 30-minute letter-binned TPO Market Profile (A, B, C...)
 * with exact Point of Control (POC) and 70% Value Area (VAH / VAL).
 */
export function computeTpoSeries(dataList: OhlcBarInput[], numBins = 24): TpoSessionRow[] {
  const bins = Math.max(8, Math.min(48, Math.round(numBins)));
  const out: TpoSessionRow[] = new Array(dataList.length);

  // Split bars into UTC day sessions (or single rolling window if all bars are single-day / sub-day)
  const sessions: Array<{ key: string; startIdx: number; endIdx: number }> = [];
  let curKey = "";
  let startIdx = 0;
  for (let i = 0; i < dataList.length; i++) {
    const k = new Date(dataList[i].timestamp).toISOString().slice(0, 10);
    if (k !== curKey) {
      if (curKey) sessions.push({ key: curKey, startIdx, endIdx: i - 1 });
      curKey = k;
      startIdx = i;
    }
  }
  if (curKey) sessions.push({ key: curKey, startIdx, endIdx: dataList.length - 1 });

  for (const sess of sessions) {
    const slice = dataList.slice(sess.startIdx, sess.endIdx + 1);
    const sessHi = Math.max(...slice.map((b) => b.high));
    const sessLo = Math.min(...slice.map((b) => b.low));
    const span = Math.max(1e-9, sessHi - sessLo);
    const step = span / bins;

    // Group 30-min intervals cleanly within the session
    const bracketLetters = new Array<Set<string>>(bins).fill(null as unknown as Set<string>).map(() => new Set<string>());
    for (const bar of slice) {
      const letter = getTpoLetter(bar.timestamp);
      const loBin = Math.max(0, Math.min(bins - 1, Math.floor((bar.low - sessLo) / step)));
      const hiBin = Math.max(0, Math.min(bins - 1, Math.floor((bar.high - sessLo) / step)));
      for (let b = loBin; b <= hiBin; b++) {
        bracketLetters[b].add(letter);
      }
    }

    const counts = bracketLetters.map((s) => s.size);
    const totalTpo = counts.reduce((acc, c) => acc + c, 0);
    const midBin = Math.floor(bins / 2);
    let pocBin = midBin;
    let maxCount = -1;
    for (let b = 0; b < bins; b++) {
      if (counts[b] > maxCount || (counts[b] === maxCount && Math.abs(b - midBin) < Math.abs(pocBin - midBin))) {
        maxCount = counts[b];
        pocBin = b;
      }
    }

    // 70% Value Area expansion outward from POC
    let vaTpo = counts[pocBin];
    let loVaBin = pocBin;
    let hiVaBin = pocBin;
    const targetTpo = totalTpo * 0.7;
    while (vaTpo < targetTpo && (loVaBin > 0 || hiVaBin < bins - 1)) {
      const lowerCand = loVaBin > 0 ? counts[loVaBin - 1] : -1;
      const upperCand = hiVaBin < bins - 1 ? counts[hiVaBin + 1] : -1;
      if (upperCand >= lowerCand && hiVaBin < bins - 1) {
        hiVaBin += 1;
        vaTpo += counts[hiVaBin];
      } else if (loVaBin > 0) {
        loVaBin -= 1;
        vaTpo += counts[loVaBin];
      } else {
        break;
      }
    }

    const poc = sessLo + (pocBin + 0.5) * step;
    const val = sessLo + loVaBin * step;
    const vah = sessLo + (hiVaBin + 1) * step;
    const lettersByBin = bracketLetters.map((s, b) => ({
      priceMid: sessLo + (b + 0.5) * step,
      letters: Array.from(s).join(""),
    }));

    for (let idx = sess.startIdx; idx <= sess.endIdx; idx++) {
      out[idx] = {
        vah,
        poc,
        val,
        sessionKey: sess.key,
        isSessionStart: idx === sess.startIdx,
        lettersByBin: idx === sess.startIdx ? lettersByBin : undefined,
      };
    }
  }

  return out;
}

// ─── Zoom-Adaptive Footprint Price-Bucket Orderflow Matrix ──────────────────

export interface FootprintPriceBucket {
  low: number;
  high: number;
  priceMid: number;
  buyVol: number;
  sellVol: number;
  totalVol: number;
  delta: number;
  isPoc: boolean;
  imbalance: "buy" | "sell" | null;
}

export interface FootprintBarResult {
  buyVol: number;
  sellVol: number;
  delta: number;
  pocPrice: number;
  buckets: FootprintPriceBucket[];
}

/**
 * Compute price-bucket bid/ask matrix per candle using lower-timeframe bars
 * when available, highlighting PoC box and >= imbalanceRatio imbalances.
 */
export function computeFootprintSeries(
  dataList: OhlcBarInput[],
  levels = 6,
  imbalanceRatio = 3,
  lowerTfBars?: OhlcBarInput[]
): FootprintBarResult[] {
  const numLevels = Math.max(3, Math.min(12, Math.round(levels)));
  const ratio = Math.max(1.5, imbalanceRatio);

  // Pre-index lower-TF bars chronologically for O(N + M) alignment
  let ltfPtr = 0;
  const sortedLtf = lowerTfBars ? [...lowerTfBars].sort((a, b) => a.timestamp - b.timestamp) : [];

  return dataList.map((bar, idx) => {
    const nextTs = idx + 1 < dataList.length ? dataList[idx + 1].timestamp : Infinity;
    const lo = bar.low;
    const hi = Math.max(bar.low + 1e-9, bar.high);
    const step = (hi - lo) / numLevels;

    const bucketBuy = new Array<number>(numLevels).fill(0);
    const bucketSell = new Array<number>(numLevels).fill(0);

    let usedLtf = false;
    while (ltfPtr < sortedLtf.length && sortedLtf[ltfPtr].timestamp < bar.timestamp) {
      ltfPtr++;
    }
    let scan = ltfPtr;
    while (scan < sortedLtf.length && sortedLtf[scan].timestamp < nextTs) {
      usedLtf = true;
      const sub = sortedLtf[scan];
      const v = Math.max(0, sub.volume ?? 0);
      const buyShare =
        typeof sub.takerBuyBaseVolume === "number" && v > 0
          ? Math.max(0, Math.min(v, sub.takerBuyBaseVolume))
          : sub.close >= sub.open
            ? v * 0.65
            : v * 0.35;
      const sellShare = Math.max(0, v - buyShare);
      const subMid = (sub.high + sub.low + sub.close) / 3;
      const bIdx = Math.max(0, Math.min(numLevels - 1, Math.floor((subMid - lo) / step)));
      bucketBuy[bIdx] += buyShare;
      bucketSell[bIdx] += sellShare;
      scan++;
    }
    ltfPtr = scan;

    if (!usedLtf) {
      const v = Math.max(0, bar.volume ?? 0);
      const tbv =
        typeof bar.takerBuyBaseVolume === "number" && bar.takerBuyBaseVolume >= 0
          ? Math.min(v, bar.takerBuyBaseVolume)
          : bar.close >= bar.open
            ? v * 0.62
            : v * 0.38;
      const sv = Math.max(0, v - tbv);
      const closeRatio = (bar.close - lo) / (hi - lo);
      // Distribute volume along bar span tilted smoothly toward close/body
      const weights = new Array<number>(numLevels).fill(0);
      let wSum = 0;
      for (let b = 0; b < numLevels; b++) {
        const bNorm = (b + 0.5) / numLevels;
        const w = Math.max(0.2, 1.3 - Math.abs(bNorm - closeRatio));
        weights[b] = w;
        wSum += w;
      }
      for (let b = 0; b < numLevels; b++) {
        const frac = weights[b] / Math.max(1e-9, wSum);
        const bullTilt = bar.close >= bar.open ? 0.5 + 0.3 * (b / numLevels) : 0.5 - 0.2 * (b / numLevels);
        const bTot = v * frac;
        bucketBuy[b] = Math.min(tbv * frac * 1.4, bTot * Math.max(0.1, Math.min(0.9, bullTilt)));
        bucketSell[b] = Math.max(0, bTot - bucketBuy[b]);
        void sv;
      }
    }

    let pocBin = 0;
    let maxBucketVol = -1;
    let totalBuy = 0;
    let totalSell = 0;
    for (let b = 0; b < numLevels; b++) {
      const tot = bucketBuy[b] + bucketSell[b];
      totalBuy += bucketBuy[b];
      totalSell += bucketSell[b];
      if (tot > maxBucketVol) {
        maxBucketVol = tot;
        pocBin = b;
      }
    }

    const buckets: FootprintPriceBucket[] = [];
    for (let b = 0; b < numLevels; b++) {
      const buyV = bucketBuy[b];
      const sellV = bucketSell[b];
      const tot = buyV + sellV;
      // Check diagonal imbalance: ask[b] vs bid[b-1] or ask[b]/sell[b] ratio
      const diagSell = b > 0 ? bucketSell[b - 1] : sellV;
      const diagBuy = b + 1 < numLevels ? bucketBuy[b + 1] : buyV;
      let imbalance: "buy" | "sell" | null = null;
      if (tot > 0) {
        if (buyV >= Math.max(1e-6, diagSell) * ratio && buyV > sellV) {
          imbalance = "buy";
        } else if (sellV >= Math.max(1e-6, diagBuy) * ratio && sellV > buyV) {
          imbalance = "sell";
        }
      }
      buckets.push({
        low: lo + b * step,
        high: lo + (b + 1) * step,
        priceMid: lo + (b + 0.5) * step,
        buyVol: buyV,
        sellVol: sellV,
        totalVol: tot,
        delta: buyV - sellV,
        isPoc: b === pocBin && tot > 0,
        imbalance,
      });
    }

    return {
      buyVol: totalBuy,
      sellVol: totalSell,
      delta: totalBuy - totalSell,
      pocPrice: lo + (pocBin + 0.5) * step,
      buckets,
    };
  });
}

// ─── Drawing Visibility & Fib Level Helpers ──────────────────────────────────

export interface FibLevelConfig {
  level: number;
  color?: string;
  dashed?: boolean;
  side?: "left" | "right";
}

const TF_ORDER = [
  "5s", "10s", "15s", "30s",
  "1m", "3m", "5m", "15m", "30m",
  "1h", "2h", "4h", "6h", "12h",
  "1d", "3d", "1w", "1M", "1Y",
];

function tfRank(tf?: string): number {
  if (!tf) return -1;
  return TF_ORDER.indexOf(tf);
}

/**
 * Determine whether a drawing configured with visibilityTf should display on currentTf.
 * Supports "all", "current", "above" (currentTf >= originTf), and "below" (currentTf <= originTf).
 */
export function isDrawingVisibleForTimeframe(
  visibilityTf: "all" | "current" | "above" | "below" | undefined,
  originTf: string | undefined,
  currentTf: string
): boolean {
  if (!visibilityTf || visibilityTf === "all" || !originTf) return true;
  if (visibilityTf === "current") return originTf === currentTf;
  const oRank = tfRank(originTf);
  const cRank = tfRank(currentTf);
  if (oRank < 0 || cRank < 0) return originTf === currentTf;
  return visibilityTf === "above" ? cRank >= oRank : cRank <= oRank;
}

