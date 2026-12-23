import type {
  CvdPoint,
  CvdResetMode,
  CvdSeries,
  TpoSinglePrint,
} from "@/lib/orderflow-types";

export interface OhlcBarInput {
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
  takerBuyBaseVolume?: number;
  takerBuyVolume?: number;
  tradesCount?: number;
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
  ibHigh: number;
  ibLow: number;
  poorHigh: boolean;
  poorLow: boolean;
  singlePrints: TpoSinglePrint[];
  mergedCount: number;
  sessionKey: string;
  isSessionStart: boolean;
  sessionEndIdx?: number;
  lettersByBin?: Array<{
    priceMid: number;
    lowPrice: number;
    highPrice: number;
    letters: string;
    count: number;
    isSinglePrint: boolean;
  }>;
}

export interface TpoComputeOptions {
  sessionMode?: "split" | "merged";
  mergeDays?: number;
}

const TPO_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";

function getTpoLetter(timestamp: number): string {
  const d = new Date(timestamp);
  const slot30m = Math.floor((d.getUTCHours() * 60 + d.getUTCMinutes()) / 30);
  return TPO_ALPHABET[slot30m % TPO_ALPHABET.length] ?? "A";
}

function buildTpoSessionMetrics(
  slice: OhlcBarInput[],
  ibSlice: OhlcBarInput[],
  bins: number
) {
  const sessHi = Math.max(...slice.map((b) => b.high));
  const sessLo = Math.min(...slice.map((b) => b.low));
  const span = Math.max(1e-9, sessHi - sessLo);
  const step = span / bins;

  const bracketLetters = new Array<Set<string>>(bins)
    .fill(null as unknown as Set<string>)
    .map(() => new Set<string>());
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
    if (
      counts[b] > maxCount ||
      (counts[b] === maxCount && Math.abs(b - midBin) < Math.abs(pocBin - midBin))
    ) {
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

  // Find actual lowest & highest traded bins for Poor High/Low and interior Single Prints
  let botBin = 0;
  while (botBin < bins - 1 && counts[botBin] === 0) botBin++;
  let topBin = bins - 1;
  while (topBin > botBin && counts[topBin] === 0) topBin--;

  const poorHigh = counts[topBin] >= 2;
  const poorLow = counts[botBin] >= 2;

  const isSinglePrintBin = new Array<boolean>(bins).fill(false);
  const singlePrints: TpoSinglePrint[] = [];
  let runStart = -1;
  let runLetter = "";
  for (let b = botBin + 1; b < topBin; b++) {
    if (counts[b] === 1) {
      isSinglePrintBin[b] = true;
      const letter = Array.from(bracketLetters[b])[0] ?? "";
      if (runStart === -1) {
        runStart = b;
        runLetter = letter;
      }
    } else if (runStart !== -1) {
      singlePrints.push({
        lowPrice: sessLo + runStart * step,
        highPrice: sessLo + b * step,
        letter: runLetter,
      });
      runStart = -1;
      runLetter = "";
    }
  }
  if (runStart !== -1) {
    singlePrints.push({
      lowPrice: sessLo + runStart * step,
      highPrice: sessLo + topBin * step,
      letter: runLetter,
    });
  }

  // Initial Balance (first 60 minutes of session = slots A + B, falls back to first bar on >=1h TFs)
  const firstBarTs = ibSlice[0]?.timestamp ?? slice[0]?.timestamp ?? 0;
  const ibBars = ibSlice.filter((bar) => bar.timestamp - firstBarTs < 60 * 60_000);
  const effectiveIb = ibBars.length > 0 ? ibBars : ibSlice.slice(0, 1);
  const ibHigh = Math.max(...effectiveIb.map((b) => b.high));
  const ibLow = Math.min(...effectiveIb.map((b) => b.low));

  const poc = sessLo + (pocBin + 0.5) * step;
  const val = sessLo + loVaBin * step;
  const vah = sessLo + (hiVaBin + 1) * step;
  const lettersByBin = bracketLetters.map((s, b) => ({
    priceMid: sessLo + (b + 0.5) * step,
    lowPrice: sessLo + b * step,
    highPrice: sessLo + (b + 1) * step,
    letters: Array.from(s).join(""),
    count: s.size,
    isSinglePrint: isSinglePrintBin[b],
  }));

  return {
    vah,
    poc,
    val,
    ibHigh,
    ibLow,
    poorHigh,
    poorLow,
    singlePrints,
    lettersByBin,
  };
}

function vaOverlapRatio(
  a: { val: number; vah: number },
  b: { val: number; vah: number }
): number {
  const overlap = Math.max(0, Math.min(a.vah, b.vah) - Math.max(a.val, b.val));
  const minSpan = Math.min(
    Math.max(1e-9, a.vah - a.val),
    Math.max(1e-9, b.vah - b.val)
  );
  return overlap / minSpan;
}

/**
 * Compute daily 30-minute letter-binned TPO Market Profile (A, B, C...)
 * with Point of Control (POC), 70% Value Area (VAH / VAL), Initial Balance (IB),
 * interior Single Prints, Poor Highs/Lows, and Split vs. Merged session modes.
 */
export function computeTpoSeries(
  dataList: OhlcBarInput[],
  numBins = 24,
  options?: TpoComputeOptions
): TpoSessionRow[] {
  const bins = Math.max(8, Math.min(48, Math.round(numBins)));
  const sessionMode = options?.sessionMode ?? "split";
  const mergeDays = Math.max(2, Math.round(options?.mergeDays ?? 2));
  const out: TpoSessionRow[] = new Array(dataList.length);
  if (dataList.length === 0) return out;

  const rawSessions: Array<{ key: string; startIdx: number; endIdx: number }> = [];
  let curKey = "";
  let startIdx = 0;
  for (let i = 0; i < dataList.length; i++) {
    const k = new Date(dataList[i].timestamp).toISOString().slice(0, 10);
    if (k !== curKey) {
      if (curKey) rawSessions.push({ key: curKey, startIdx, endIdx: i - 1 });
      curKey = k;
      startIdx = i;
    }
  }
  if (curKey) rawSessions.push({ key: curKey, startIdx, endIdx: dataList.length - 1 });

  type SessionGroup = {
    key: string;
    startIdx: number;
    endIdx: number;
    ibEndIdx: number;
    mergedCount: number;
  };

  let groups: SessionGroup[];
  if (sessionMode === "merged" && rawSessions.length >= 2) {
    const previews = rawSessions.map((s) =>
      buildTpoSessionMetrics(
        dataList.slice(s.startIdx, s.endIdx + 1),
        dataList.slice(s.startIdx, s.endIdx + 1),
        bins
      )
    );
    groups = [];
    let i = 0;
    while (i < rawSessions.length) {
      const first = rawSessions[i];
      let endIdx = first.endIdx;
      let mergedCount = 1;
      let lastKey = first.key;
      let prevVa = { val: previews[i].val, vah: previews[i].vah };
      while (
        i + mergedCount < rawSessions.length &&
        mergedCount < mergeDays &&
        vaOverlapRatio(prevVa, {
          val: previews[i + mergedCount].val,
          vah: previews[i + mergedCount].vah,
        }) >= 0.25
      ) {
        const nextSess = rawSessions[i + mergedCount];
        endIdx = nextSess.endIdx;
        lastKey = nextSess.key;
        prevVa = {
          val: Math.min(prevVa.val, previews[i + mergedCount].val),
          vah: Math.max(prevVa.vah, previews[i + mergedCount].vah),
        };
        mergedCount++;
      }
      groups.push({
        key: mergedCount > 1 ? `${first.key}..${lastKey}` : first.key,
        startIdx: first.startIdx,
        endIdx,
        ibEndIdx: first.endIdx,
        mergedCount,
      });
      i += mergedCount;
    }
  } else {
    groups = rawSessions.map((s) => ({
      ...s,
      ibEndIdx: s.endIdx,
      mergedCount: 1,
    }));
  }

  for (const grp of groups) {
    const slice = dataList.slice(grp.startIdx, grp.endIdx + 1);
    const ibSlice = dataList.slice(grp.startIdx, grp.ibEndIdx + 1);
    const m = buildTpoSessionMetrics(slice, ibSlice, bins);

    for (let idx = grp.startIdx; idx <= grp.endIdx; idx++) {
      out[idx] = {
        vah: m.vah,
        poc: m.poc,
        val: m.val,
        ibHigh: m.ibHigh,
        ibLow: m.ibLow,
        poorHigh: m.poorHigh,
        poorLow: m.poorLow,
        singlePrints: idx === grp.startIdx ? m.singlePrints : [],
        mergedCount: grp.mergedCount,
        sessionKey: grp.key,
        isSessionStart: idx === grp.startIdx,
        sessionEndIdx: grp.endIdx,
        lettersByBin: idx === grp.startIdx ? m.lettersByBin : undefined,
      };
    }
  }

  return out;
}

// ─── Cumulative Volume Delta (CVD) — Crypto-Only Exact Taker Delta ──────────

export interface CvdComputeOptions {
  resetMode?: CvdResetMode;
  visibleFromIdx?: number;
  showDivergence?: boolean;
  pivotLookback?: number;
  isRealFeed?: boolean;
}

function getBarTakerBuyVolume(bar: OhlcBarInput): number | undefined {
  if (typeof bar.takerBuyVolume === "number" && Number.isFinite(bar.takerBuyVolume)) {
    return bar.takerBuyVolume;
  }
  if (
    typeof bar.takerBuyBaseVolume === "number" &&
    Number.isFinite(bar.takerBuyBaseVolume)
  ) {
    return bar.takerBuyBaseVolume;
  }
  return undefined;
}

/**
 * Compute Cumulative Volume Delta (CVD) using exact Binance taker buy volume.
 * Never fabricates synthetic OHLC-direction delta when real taker volume is absent.
 */
export function computeCvdSeries(
  dataList: OhlcBarInput[],
  options?: CvdComputeOptions
): CvdSeries {
  const resetMode: CvdResetMode = options?.resetMode ?? "utc_day";
  const showDivergence = options?.showDivergence ?? true;
  const pivotLookback = Math.max(1, Math.min(20, Math.round(options?.pivotLookback ?? 5)));

  if (options?.isRealFeed === false || dataList.length === 0) {
    return { resetMode, isRealTakerData: false, points: [] };
  }

  let hasAnyRealTaker = false;
  const deltas = dataList.map((bar) => {
    const vol = Math.max(0, Number(bar.volume ?? 0));
    const tbv = getBarTakerBuyVolume(bar);
    if (tbv === undefined) return 0;
    hasAnyRealTaker = true;
    const clampedBuy = Math.max(0, Math.min(vol, tbv));
    return 2 * clampedBuy - vol;
  });

  if (!hasAnyRealTaker) {
    return { resetMode, isRealTakerData: false, points: [] };
  }

  const points: CvdPoint[] = new Array(dataList.length);

  if (resetMode === "visible_range") {
    const anchorIdx = Math.max(
      0,
      Math.min(dataList.length - 1, Math.round(options?.visibleFromIdx ?? 0))
    );
    let running = 0;
    for (let i = anchorIdx; i < dataList.length; i++) {
      const barDelta = deltas[i];
      const cvdOpen = running;
      const cvdClose = cvdOpen + barDelta;
      points[i] = {
        timestamp: dataList[i].timestamp,
        barDelta,
        cvdOpen,
        cvdHigh: Math.max(cvdOpen, cvdClose),
        cvdLow: Math.min(cvdOpen, cvdClose),
        cvdClose,
        sessionReset: i === anchorIdx,
        divergence: null,
      };
      running = cvdClose;
    }
    let back = 0;
    for (let i = anchorIdx - 1; i >= 0; i--) {
      const barDelta = deltas[i];
      const cvdClose = back;
      const cvdOpen = cvdClose - barDelta;
      points[i] = {
        timestamp: dataList[i].timestamp,
        barDelta,
        cvdOpen,
        cvdHigh: Math.max(cvdOpen, cvdClose),
        cvdLow: Math.min(cvdOpen, cvdClose),
        cvdClose,
        sessionReset: false,
        divergence: null,
      };
      back = cvdOpen;
    }
  } else {
    let running = 0;
    let prevDayKey = "";
    for (let i = 0; i < dataList.length; i++) {
      const dayKey = new Date(dataList[i].timestamp).toISOString().slice(0, 10);
      const isNewDay = resetMode === "utc_day" && i > 0 && dayKey !== prevDayKey;
      if (isNewDay) running = 0;
      prevDayKey = dayKey;
      const barDelta = deltas[i];
      const cvdOpen = running;
      const cvdClose = cvdOpen + barDelta;
      points[i] = {
        timestamp: dataList[i].timestamp,
        barDelta,
        cvdOpen,
        cvdHigh: Math.max(cvdOpen, cvdClose),
        cvdLow: Math.min(cvdOpen, cvdClose),
        cvdClose,
        sessionReset: isNewDay,
        divergence: null,
      };
      running = cvdClose;
    }
  }

  if (showDivergence && dataList.length >= pivotLookback * 2 + 1) {
    let prevSwingHighIdx = -1;
    let prevSwingLowIdx = -1;
    for (let i = pivotLookback; i < dataList.length - pivotLookback; i++) {
      const hi = dataList[i].high;
      const lo = dataList[i].low;
      let isHigh = true;
      let isLow = true;
      for (let j = i - pivotLookback; j <= i + pivotLookback; j++) {
        if (j === i) continue;
        if (dataList[j].high >= hi) isHigh = false;
        if (dataList[j].low <= lo) isLow = false;
        if (!isHigh && !isLow) break;
      }
      if (isHigh) {
        if (prevSwingHighIdx >= 0) {
          const span = i - prevSwingHighIdx;
          if (
            span >= 3 &&
            span <= 40 &&
            hi > dataList[prevSwingHighIdx].high &&
            points[i].cvdClose < points[prevSwingHighIdx].cvdClose
          ) {
            points[i].divergence = "bearish";
          }
        }
        prevSwingHighIdx = i;
      }
      if (isLow) {
        if (prevSwingLowIdx >= 0) {
          const span = i - prevSwingLowIdx;
          if (
            span >= 3 &&
            span <= 40 &&
            lo < dataList[prevSwingLowIdx].low &&
            points[i].cvdClose > points[prevSwingLowIdx].cvdClose
          ) {
            points[i].divergence = "bullish";
          }
        }
        prevSwingLowIdx = i;
      }
    }
  }

  return { resetMode, isRealTakerData: true, points };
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

